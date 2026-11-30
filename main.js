// PDF Studio – Windows shell around the same page the Claude version uses.
const {app, BrowserWindow, protocol, net, ipcMain, dialog, shell, Menu} = require('electron');
const path = require('path');
const fs = require('fs/promises');
const fss = require('fs');
const os = require('os');
const {pathToFileURL} = require('url');

let autoUpdater = null;
try { ({autoUpdater} = require('electron-updater')); } catch (e) {}

protocol.registerSchemesAsPrivileged([{scheme: 'app', privileges: {standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true}}]);

let win = null, forceClose = false;
const pending = [];   // files asked for before the window was ready

const pdfArg = argv => argv.slice(1).filter(a => /\.pdf$/i.test(a) && !a.startsWith('--')).map(a => path.resolve(a)).filter(a => fss.existsSync(a));

if (!app.requestSingleInstanceLock()) { app.quit(); }
else {
  app.on('second-instance', (_e, argv) => {
    const files = pdfArg(argv);
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); files.forEach(f => win.webContents.send('open-path', f)); }
    else pending.push(...files);
  });

  app.whenReady().then(() => {
    const root = path.join(__dirname, 'ui');
    protocol.handle('app', req => {
      const u = new URL(req.url);
      let p = decodeURIComponent(u.pathname); if (p === '/' || !p) p = '/index.html';
      const file = path.normalize(path.join(root, p));
      if (!file.startsWith(root)) return new Response('Not found', {status: 404});
      return net.fetch(pathToFileURL(file).toString());
    });
    Menu.setApplicationMenu(null);
    pending.push(...pdfArg(process.argv));
    createWindow();
    setupUpdater();
  });
  app.on('window-all-closed', () => app.quit());
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360, height: 880, minWidth: 900, minHeight: 600, show: false, backgroundColor: '#16181d',
    title: 'PDF Studio', icon: path.join(__dirname, 'ui', 'icon.png'),
    webPreferences: {preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false, spellcheck: false}
  });
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.webContents.setWindowOpenHandler(({url}) => { if (/^https:/.test(url)) shell.openExternal(url); return {action: 'deny'}; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://')) { e.preventDefault(); if (/^https:/.test(url)) shell.openExternal(url); } });
  win.on('page-title-updated', (e, t) => { e.preventDefault(); win.setTitle(t); });
  win.on('close', e => { if (!forceClose) { e.preventDefault(); win.webContents.send('close-request'); } });
  win.loadURL('app://pdfstudio/index.html');
}

/* ---- IPC used by preload.js ---- */
const norm = p => p.replace(/\\/g, '/');
ipcMain.handle('ready', () => { const f = pending.splice(0); return f.map(norm); });
ipcMain.handle('fs', async (_e, op, a, b) => {
  switch (op) {
    case 'exists': try { await fs.access(a); return true; } catch (e) { return false; }
    case 'readdir': return (await fs.readdir(a, {withFileTypes: true})).map(d => ({name: d.name, isFile: d.isFile(), isDirectory: d.isDirectory(), isSymbolicLink: d.isSymbolicLink()}));
    case 'readFile': return new Uint8Array(await fs.readFile(a));
    case 'writeFile': await fs.writeFile(a, Buffer.from(b)); return true;
    case 'homedir': return norm(os.homedir());
  }
  throw new Error('EINVAL: unknown op');
});
ipcMain.handle('dialog', async (_e, kind, o = {}) => {
  if (kind === 'save') {
    const r = await dialog.showSaveDialog(win, {title: 'Save as', defaultPath: o.defaultPath, filters: [{name: o.zip ? 'Zip file' : 'PDF', extensions: [o.zip ? 'zip' : 'pdf']}]});
    return r.canceled ? null : norm(r.filePath);
  }
  if (kind === 'open') {
    const r = await dialog.showOpenDialog(win, {title: 'Open', defaultPath: o.defaultPath, properties: [o.multi ? 'multiSelections' : 'openFile', 'openFile'], filters: [{name: 'PDF', extensions: ['pdf']}]});
    return r.canceled ? [] : r.filePaths.map(norm);
  }
  if (kind === 'folder') {
    const r = await dialog.showOpenDialog(win, {title: o.title || 'Choose a folder', defaultPath: o.defaultPath, properties: ['openDirectory', 'createDirectory']});
    return r.canceled ? null : norm(r.filePaths[0]);
  }
});
ipcMain.handle('shell', (_e, op, p) => op === 'show' ? shell.showItemInFolder(path.normalize(p)) : shell.openPath(path.normalize(p)));
ipcMain.handle('print', (_e, o = {}) => new Promise(res => {
  const opts = {silent: !o.system, printBackground: true, margins: {marginType: 'none'}, landscape: false};
  if (o.deviceName) opts.deviceName = o.deviceName;
  if (o.copies) opts.copies = o.copies;
  if (o.duplexMode) opts.duplexMode = o.duplexMode;
  if (typeof o.color === 'boolean') opts.color = o.color;
  if (o.pageSize) opts.pageSize = o.pageSize;
  win.webContents.print(opts, (ok, reason) => res({ok, reason}));
}));
ipcMain.handle('printers', async () => (await win.webContents.getPrintersAsync()).map(p => ({name: p.name, displayName: p.displayName, isDefault: !!(p.isDefault || p.options?.['is-default'] === 'true' || p.options?.isDefault === 'true')})));
ipcMain.handle('version', () => app.getVersion());
ipcMain.handle('force-close', () => { forceClose = true; win?.close(); });

/* ---- updates (GitHub releases) ---- */
let updState = {state: 'idle'};
const sendUpd = s => { updState = s; win?.webContents.send('update', s); };
function setupUpdater() {
  if (!autoUpdater || !app.isPackaged) return;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  const notesOf = r => (Array.isArray(r) ? r.map(x => x.note || '').join('\n') : String(r || '')).replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|li|h\d)>/gi, '\n').replace(/<li>/gi, '• ').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\n{3,}/g, '\n\n').trim();
  autoUpdater.on('update-available', i => sendUpd({state: 'available', version: i.version, notes: notesOf(i.releaseNotes)}));
  autoUpdater.on('update-not-available', () => sendUpd({state: 'none'}));
  autoUpdater.on('download-progress', p => sendUpd({state: 'downloading', percent: Math.round(p.percent), version: updState.version, notes: updState.notes}));
  autoUpdater.on('update-downloaded', i => sendUpd({state: 'ready', version: i.version}));
  autoUpdater.on('error', e => sendUpd({state: 'error', message: String(e?.message || e).split('\n')[0]}));
  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, 4000);
  setInterval(check, 4 * 3600 * 1000);
}
ipcMain.handle('update', async (_e, op) => {
  if (!autoUpdater || !app.isPackaged) return {state: 'none'};
  if (op === 'state') return updState;
  if (op === 'check') { try { await autoUpdater.checkForUpdates(); } catch (e) { sendUpd({state: 'error', message: e.message}); } return updState; }
  if (op === 'download') { autoUpdater.downloadUpdate().catch(e => sendUpd({state: 'error', message: e.message})); return true; }
  if (op === 'install') { forceClose = true; setImmediate(() => autoUpdater.quitAndInstall(true, true)); return true; }
});

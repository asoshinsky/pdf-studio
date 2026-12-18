// Plain PDF – Windows shell around the same page the web version uses.
const {app, BrowserWindow, protocol, net, ipcMain, dialog, shell, Menu} = require('electron');
const path = require('path');
const fs = require('fs/promises');
const fss = require('fs');
const os = require('os');
const {pathToFileURL} = require('url');

let autoUpdater = null;
try { ({autoUpdater} = require('electron-updater')); } catch (e) {}

// Settings, recent files, printer setups and the AI connector live in the folder the app used
// under its first name, so the renames (Neat PDF, then Plain PDF) keep all of them.
app.setPath('userData', path.join(app.getPath('appData'), 'PDF Studio'));

// Microsoft Store (MSIX) install: its package name, for starting the app and for Windows' default-app settings.
const STORE = (() => { if (!process.windowsStore) return null; const m = process.execPath.match(/WindowsApps\\([^\\]+)\\/i); if (!m) return null;
  const name = m[1].split('_')[0], hash = m[1].split('__')[1]; if (!hash) return null; const pfn = name + '_' + hash; return {pfn, aumid: pfn + '!PlainPDF'}; })();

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
    if (fss.existsSync(aiFlag())) startApi();
    try { fss.writeFileSync(path.join(app.getPath('userData'), 'app.json'), JSON.stringify({exe: process.execPath, version: app.getVersion()})); } catch (e) {}
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => { try { if (apiServer) fss.unlinkSync(apiFile()); } catch (e) {} });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360, height: 880, minWidth: 900, minHeight: 600, show: false, backgroundColor: '#16181d',
    title: 'Plain PDF', icon: path.join(__dirname, 'ui', 'icon.png'),
    webPreferences: {preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false, spellcheck: false}
  });
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.webContents.setWindowOpenHandler(({url}) => { if (/^(https?|mailto):/.test(url) || /^ms-windows-store:\/\/(review|pdp)\/\?ProductId=9NLKW2K5RRPV$/.test(url)) shell.openExternal(url); return {action: 'deny'}; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://')) { e.preventDefault(); if (/^https:/.test(url)) shell.openExternal(url); } });
  win.on('page-title-updated', (e, t) => { e.preventDefault(); win.setTitle(t); });
  win.on('close', e => { if (!forceClose) { e.preventDefault(); win.webContents.send('close-request'); } });
  win.loadURL('app://pdfstudio/index.html');
}

/* ---- IPC used by preload.js ---- */
const norm = p => p.replace(/\\/g, '/');
let markReady; const rendererReady = new Promise(r => { markReady = r; });
ipcMain.handle('ready', () => { markReady(); const f = pending.splice(0); return f.map(norm); });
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
    const r = await dialog.showSaveDialog(win, {title: 'Save as', defaultPath: o.defaultPath, filters: o.filters || [{name: o.zip ? 'Zip file' : 'PDF', extensions: [o.zip ? 'zip' : 'pdf']}]});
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
// --- printer's own settings (driver "Printing Preferences") and printing with them, via a small PowerShell/C# helper ---
const HELPER_VER = 1;
async function helperFiles() {
  const dir = path.join(app.getPath('userData'), 'print-helper');
  await fs.mkdir(dir, {recursive: true});
  const cs = path.join(dir, `PdfStudioPrint-${HELPER_VER}.cs`), ps1 = path.join(dir, `print-${HELPER_VER}.ps1`);
  for (const [src, dst] of [['PdfStudioPrint.cs', cs], ['print.ps1', ps1]]) if (!fss.existsSync(dst)) await fs.writeFile(dst, await fs.readFile(path.join(__dirname, 'native', src)));
  return {dir, cs, ps1, dll: path.join(dir, `PdfStudioPrint-${HELPER_VER}-${process.arch}.dll`)};
}
async function runHelper(env, timeoutMs) {
  if (process.platform !== 'win32') return {error: 'Printer settings are only available on Windows.'};
  const f = await helperFiles();
  const {spawn} = require('child_process');
  return new Promise(res => {
    const ps = spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', '-'],
      {windowsHide: true, env: {...process.env, PSP_CS: f.cs, PSP_DLL: f.dll, ...env}});
    let out = '', err = '';
    const t = setTimeout(() => { try { ps.kill(); } catch (e) {} res({error: 'The printer did not respond in time.'}); }, timeoutMs);
    ps.stdout.on('data', d => { out += d; }); ps.stderr.on('data', d => { err += d; });
    ps.on('error', e => { clearTimeout(t); res({error: 'Could not start Windows PowerShell: ' + e.message}); });
    ps.on('close', () => {
      clearTimeout(t);
      const m = out.match(/\{[\s\S]*\}\s*$/);
      try { res(m ? JSON.parse(m[0]) : {error: (err || out || 'No answer from the print helper.').trim().slice(0, 400)}); }
      catch (e) { res({error: 'Unexpected answer from the print helper.'}); }
    });
    ps.stdin.end(`iex ([IO.File]::ReadAllText('${f.ps1.replace(/'/g, "''")}'))\n`);
  });
}
async function devFile(dir, b64) { if (!b64) return ''; const p = path.join(dir, `dev-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`); await fs.writeFile(p, b64); return p; }
ipcMain.handle('printer-props', async (_e, printer, devmode) => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'pdfstudio-'));
  try {
    const h = win.getNativeWindowHandle(), hwnd = (h.length >= 8 ? h.readBigUInt64LE(0) : BigInt(h.readUInt32LE(0))).toString();
    return await runHelper({PSP_MODE: 'props', PSP_PRINTER: printer, PSP_HWND: hwnd, PSP_DEVFILE: await devFile(tmp, devmode)}, 15 * 60e3);
  } finally { fs.rm(tmp, {recursive: true, force: true}).catch(() => {}); }
});
ipcMain.handle('print-native', async (_e, job) => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'pdfstudio-print-'));
  try {
    const n = v => (Math.round(v * 1000) / 1000).toFixed(3), lines = [`${n(job.sheet[0])}|${n(job.sheet[1])}|${Math.max(1, job.copies | 0)}`];
    for (let i = 0; i < job.pages.length; i++) {
      const p = job.pages[i], f = path.join(tmp, `p${i + 1}.png`);
      await fs.writeFile(f, Buffer.from(p.png));
      lines.push([f, n(p.cx), n(p.cy), n(p.w), n(p.h), p.rot ? 1 : 0].join('|'));
    }
    const jf = path.join(tmp, 'job.txt'); await fs.writeFile(jf, lines.join('\r\n'));
    return await runHelper({PSP_MODE: 'print', PSP_PRINTER: job.printer, PSP_DEVFILE: await devFile(tmp, job.devmode), PSP_JOB: jf, PSP_DOC: job.name || 'Plain PDF'}, 30 * 60e3);
  } finally { setTimeout(() => fs.rm(tmp, {recursive: true, force: true}).catch(() => {}), 60e3); }
});
// --- Store rating: Microsoft's own "Rate and review" window, shown over the app (Store version only) ---
ipcMain.handle('store-rate', async () => {
  if (process.platform !== 'win32' || !process.windowsStore) return {error: 'not-store'};
  const dir = path.join(app.getPath('userData'), 'print-helper'); await fs.mkdir(dir, {recursive: true});
  const ps1 = path.join(dir, `rate-${HELPER_VER}.ps1`);
  if (!fss.existsSync(ps1)) await fs.writeFile(ps1, await fs.readFile(path.join(__dirname, 'native', 'rate.ps1')));
  const h = win.getNativeWindowHandle(), hwnd = (h.length >= 8 ? h.readBigUInt64LE(0) : BigInt(h.readUInt32LE(0))).toString();
  const {spawn} = require('child_process');
  return new Promise(res => {
    const ps = spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-Command', '-'], {windowsHide: true, env: {...process.env, PSP_HWND: hwnd}});
    let out = '';
    const t = setTimeout(() => { try { ps.kill(); } catch (e) {} res({error: 'timeout'}); }, 10 * 60e3);
    ps.stdout.on('data', d => { out += d; });
    ps.on('error', e => { clearTimeout(t); res({error: e.message}); });
    ps.on('close', () => { clearTimeout(t); const m = out.match(/\{[\s\S]*\}\s*$/); try { res(m ? JSON.parse(m[0]) : {error: 'no answer'}); } catch (e) { res({error: 'bad answer'}); } });
    ps.stdin.end(`iex ([IO.File]::ReadAllText('${ps1.replace(/'/g, "''")}'))\n`);
  });
});
// --- AI connector: a local, token-protected API that the Plain PDF MCP server (mcp/server.js) talks to ---
const http = require('http'), crypto = require('crypto');
// In the Store version Windows keeps the app's AppData private, so the connection file goes where the AI app can read it.
const apiFile = () => { if (!process.windowsStore) return path.join(app.getPath('userData'), 'api.json'); const d = path.join(os.homedir(), '.plainpdf'); try { fss.mkdirSync(d, {recursive: true}); } catch (e) {} return path.join(d, 'api.json'); },
      aiFlag = () => path.join(app.getPath('userData'), 'ai-connector-on');
let apiServer = null;
function startApi() {
  if (apiServer) return;
  const token = crypto.randomBytes(24).toString('hex');
  apiServer = http.createServer((req, res) => {
    const send = (code, obj) => { res.writeHead(code, {'Content-Type': 'application/json'}); res.end(JSON.stringify(obj)); };
    if (!/^127\.0\.0\.1:\d+$/.test(req.headers.host || '') || req.headers.authorization !== 'Bearer ' + token) return send(401, {ok: false, error: 'Not allowed'});
    if (req.method === 'GET' && req.url === '/ping') return send(200, {ok: true, version: app.getVersion()});
    if (req.method !== 'POST' || req.url !== '/call') return send(404, {ok: false, error: 'Not found'});
    let body = ''; req.setEncoding('utf8');
    req.on('data', d => { body += d; if (body.length > 5e6) req.destroy(); });
    req.on('end', async () => {
      try {
        const {tool, args} = JSON.parse(body);
        if (!win) return send(503, {ok: false, error: 'Plain PDF is starting – try again in a moment.'});
        await rendererReady;
        if (win.isMinimized()) win.restore();
        send(200, await win.webContents.executeJavaScript(`window.__api(${JSON.stringify(String(tool))}, ${JSON.stringify(args || {})})`, true));
      } catch (e) { send(500, {ok: false, error: String(e.message || e)}); }
    });
  });
  apiServer.listen(0, '127.0.0.1', () => { try { fss.writeFileSync(apiFile(), JSON.stringify({port: apiServer.address().port, token, pid: process.pid}), {mode: 0o600}); } catch (e) {} });
}
function stopApi() { if (apiServer) { apiServer.close(); apiServer = null; } try { fss.unlinkSync(apiFile()); } catch (e) {} }
function mcpEntry() {
  const js = app.isPackaged ? path.join(process.resourcesPath, 'app.asar.unpacked', 'mcp', 'server.js') : path.join(__dirname, 'mcp', 'server.js');
  return {command: process.execPath, args: [js], env: {ELECTRON_RUN_AS_NODE: '1', PDFSTUDIO_API_FILE: apiFile(), PDFSTUDIO_EXE: process.execPath}};
}
function claudeConfigs() {   // config files of desktop AI apps that use the classic MCP config (normal and Microsoft Store installs)
  const out = [], ad = process.env.APPDATA, la = process.env.LOCALAPPDATA;
  if (ad && fss.existsSync(path.join(ad, 'Claude'))) out.push(path.join(ad, 'Claude', 'claude_desktop_config.json'));
  if (la) { try { for (const d of fss.readdirSync(path.join(la, 'Packages'))) if (/^(AnthropicPBC\.)?Claude/i.test(d)) { const c = path.join(la, 'Packages', d, 'LocalCache', 'Roaming', 'Claude'); if (fss.existsSync(c)) out.push(path.join(c, 'claude_desktop_config.json')); } } catch (e) {} }
  return out;
}
function readJson(p) { try { return JSON.parse(fss.readFileSync(p, 'utf8')); } catch (e) { return fss.existsSync(p) ? undefined : {}; } }
async function buildBundle() {   // an .mcpb connector package (MCP Bundle) that desktop AI apps install with a double-click
  const JSZip = require(path.join(__dirname, 'ui', 'jszip.min.js'));
  const src = path.join(__dirname, 'mcp', 'server.js'), zip = new JSZip();
  const tools = (await fs.readFile(src, 'utf8')).match(/\{name: '[a-z_]+', description: '[^']*'/g).map(m => { const [, name, description] = m.match(/name: '([^']+)', description: '([^']*)'/); return {name, description}; });
  zip.file('manifest.json', JSON.stringify({
    manifest_version: '0.3', name: 'pdf-studio', display_name: 'Plain PDF', version: app.getVersion(),
    description: 'Work in Plain PDF: open, read and look at PDFs, add clouds, text and measurements, find and replace, save, export and print.',
    author: {name: 'Anton Soshinskii', url: 'https://github.com/asoshinsky/plain-pdf'}, icon: 'icon.png',
    server: {type: 'node', entry_point: 'server/index.js', mcp_config: {command: 'node', args: ['${__dirname}/server/index.js'], env: {PDFSTUDIO_EXE: process.execPath, PDFSTUDIO_API_FILE: apiFile(), ...(STORE ? {PDFSTUDIO_LAUNCH: 'shell:AppsFolder\\' + STORE.aumid} : {})}}},
    tools, compatibility: {platforms: ['win32'], runtimes: {node: '>=16.0.0'}}
  }, null, 2));
  zip.file('server/index.js', await fs.readFile(src));
  try { zip.file('icon.png', await fs.readFile(path.join(__dirname, 'ui', 'icon.png'))); } catch (e) {}
  const out = path.join(app.getPath('downloads'), 'Plain PDF.mcpb');
  await fs.writeFile(out, await zip.generateAsync({type: 'nodebuffer', compression: 'DEFLATE'}));
  return out;
}
function dropOldConfigEntry() {   // 1.3.0 wrote a classic config entry; the bundle replaces it
  if (process.windowsStore) return;
  for (const p of claudeConfigs()) { const j = readJson(p); if (j?.mcpServers?.['pdf-studio']) { try { fss.copyFileSync(p, p + '.bak'); delete j.mcpServers['pdf-studio']; fss.writeFileSync(p, JSON.stringify(j, null, 2)); } catch (e) {} } }
}
ipcMain.handle('ai-connector', async (_e, op) => {
  if (op === 'on') { fss.writeFileSync(aiFlag(), '1'); startApi(); }
  if (op === 'off') { try { fss.unlinkSync(aiFlag()); } catch (e) {} stopApi(); }
  let bundle = null, opened = false;
  if (op === 'install') {
    fss.writeFileSync(aiFlag(), '1'); startApi(); dropOldConfigEntry();
    bundle = await buildBundle();
    const err = await shell.openPath(bundle); opened = !err;
    if (!opened) shell.showItemInFolder(bundle);
  }
  return {on: !!apiServer, bundle, opened, snippet: JSON.stringify({mcpServers: {'pdf-studio': mcpEntry()}}, null, 2)};
});
ipcMain.handle('printers', async () => (await win.webContents.getPrintersAsync()).map(p => ({name: p.name, displayName: p.displayName, isDefault: !!(p.isDefault || p.options?.['is-default'] === 'true' || p.options?.isDefault === 'true')})));
ipcMain.handle('version', () => app.getVersion());
ipcMain.handle('sys-info', () => ({version: app.getVersion(), os: `Windows ${require('os').release()}`, arch: process.arch, store: !!process.windowsStore}));

/* ---- fonts installed on this PC (for text markups; embedded into saved PDFs) ---- */
const FAMILIES = [
  ['DINPro', /^dinpro([-_ ]?regular)?[-_ 0-9]*\.(otf|ttf)$/i, /^dinpro[-_ ]?bold[-_ 0-9]*\.(otf|ttf)$/i, /^dinpro[-_ ]?italic[-_ 0-9]*\.(otf|ttf)$/i, /^dinpro[-_ ]?bold[-_ ]?italic[-_ 0-9]*\.(otf|ttf)$/i],
  ['DINPro Medium', /^dinpro[-_ ]?medium[-_ 0-9]*\.(otf|ttf)$/i, null, /^dinpro[-_ ]?medium[-_ ]?italic[-_ 0-9]*\.(otf|ttf)$/i, null],
  ['Arial', /^arial\.ttf$/i, /^arialbd\.ttf$/i, /^ariali\.ttf$/i, /^arialbi\.ttf$/i],
  ['Arial Narrow', /^arialn\.ttf$/i, /^arialnb\.ttf$/i, /^arialni\.ttf$/i, /^arialnbi\.ttf$/i],
  ['Calibri', /^calibri\.ttf$/i, /^calibrib\.ttf$/i, /^calibrii\.ttf$/i, /^calibriz\.ttf$/i],
  ['Century Gothic', /^gothic\.ttf$/i, /^gothicb\.ttf$/i, /^gothici\.ttf$/i, /^gothicbi\.ttf$/i],
  ['Segoe UI', /^segoeui\.ttf$/i, /^segoeuib\.ttf$/i, /^segoeuii\.ttf$/i, /^segoeuiz\.ttf$/i],
  ['ISOCPEUR', /^isocpeur\.ttf$/i, null, /^isocpeui\.ttf$/i, null],
  ['Times New Roman', /^times\.ttf$/i, /^timesbd\.ttf$/i, /^timesi\.ttf$/i, /^timesbi\.ttf$/i],
  ['Courier New', /^cour\.ttf$/i, /^courbd\.ttf$/i, /^couri\.ttf$/i, /^courbi\.ttf$/i]
];
let fontList = null;
ipcMain.handle('fonts', async () => {
  if (fontList) return fontList;
  const dirs = [path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts'), path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'Windows', 'Fonts')];
  const files = [];
  for (const d of dirs) { try { for (const f of await fs.readdir(d)) files.push(path.join(d, f)); } catch (e) {} }
  const find = re => re && files.find(f => re.test(path.basename(f)));
  fontList = [];
  for (const [fam, r, b, i, bi] of FAMILIES) { const rf = find(r); if (rf) fontList.push({fam, files: {r: rf, b: find(b) || null, i: find(i) || null, bi: find(bi) || null}}); }
  return fontList;
});
ipcMain.handle('font-bytes', async (_e, p) => {
  if (!fontList?.some(f => Object.values(f.files).includes(p))) throw new Error('EPERM: not a listed font');
  return new Uint8Array(await fs.readFile(p));
});

/* ---- default PDF app (Windows) ---- */
const {execFile} = require('child_process');
const regGet = (key, val) => new Promise(res => execFile('reg', ['query', key, '/v', val], {windowsHide: true}, (err, out) => { const m2 = !err && String(out).match(new RegExp(val + '\\s+REG_\\w+\\s+(.*)')); res(m2 ? m2[1].trim() : null); }));
const PROG_NAMES = {'Acrobat.Document.DC': 'Adobe Acrobat', 'AcroExch.Document.DC': 'Adobe Acrobat', 'MSEdgePDF': 'Microsoft Edge', 'ChromePDF': 'Google Chrome', 'ChromeHTML': 'Google Chrome', 'FirefoxPDF': 'Firefox', 'Bluebeam.Revu.pdf': 'Bluebeam Revu'};
const regDef = key => new Promise(res => execFile('reg', ['query', key, '/ve'], {windowsHide: true}, (err, out) => { const m2 = !err && String(out).match(/\sREG_\w+\s+(.*)/)  /* the "(Default)" label is translated on non-English Windows */; res(m2 ? m2[1].trim() : null); }));
// What actually opens a ProgId: its open command (desktop apps) or its package app id (Store apps).
// Empty when the ProgId no longer exists – e.g. Windows still remembers the uninstalled GitHub
// version's "PDF Document" but has fallen back to another app.
const progTarget = async prog => /^AppX/i.test(prog)
  ? ((await regGet('HKCR\\' + prog + '\\Application', 'AppUserModelID')) || '')
  : ((await regDef('HKCR\\' + prog + '\\shell\\open\\command')) || '');
const progName = prog => prog ? (PROG_NAMES[prog] || Object.entries(PROG_NAMES).find(([k]) => prog.startsWith(k.split('.')[0]))?.[1] || prog.replace(/^Applications\\/, '').replace(/\.exe$/i, '')) : null;
ipcMain.handle('default-app', async (_e, op) => {
  if (process.platform !== 'win32') return null;
  if (op === 'open') { try { await shell.openExternal(STORE ? 'ms-settings:defaultapps?registeredAUMID=' + encodeURIComponent(STORE.aumid) : 'ms-settings:defaultapps?registeredAppUser=Plain%20PDF'); } catch (e) { await shell.openExternal('ms-settings:defaultapps'); } return true; }
  const base = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.pdf\\';
  let prog = (await regGet(base + 'UserChoiceLatest', 'ProgId')) || (await regGet(base + 'UserChoice', 'ProgId'));
  if (!STORE && prog && /^Applications\\Plain PDF\.exe$/i.test(prog)) return {isDefault: true, prog, name: 'Plain PDF'};   // chosen through "Open with"
  let target = prog ? await progTarget(prog) : '';
  if (prog && !target) {   // stale choice: Windows uses the .pdf file type's own app instead
    prog = await regDef('HKCR\\.pdf'); target = prog ? await progTarget(prog) : '';
  }
  const exe = process.execPath.toLowerCase();
  const ours = !!target && (STORE
    ? /^AppX/i.test(prog) && (target.toLowerCase().startsWith(STORE.pfn.toLowerCase() + '!') || /PlainPDF/i.test(target))
    : !/^AppX/i.test(prog) && target.toLowerCase().includes(exe));
  // The Store version is a different app from the old GitHub install: "PDF Document" is never us there.
  const name = ours ? 'Plain PDF' : (prog === 'PDF Document' || /PlainPDF/i.test(target)) ? 'another copy of Plain PDF' : progName(prog);
  return {isDefault: ours, prog, name};
});
ipcMain.handle('force-close', () => { forceClose = true; win?.close(); });

/* ---- updates (GitHub releases) ---- */
let updState = {state: 'idle'};
const sendUpd = s => { updState = s; win?.webContents.send('update', s); };
function setupUpdater() {
  if (!autoUpdater || !app.isPackaged || process.windowsStore) return;   // the Store updates its own installs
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
  if (process.windowsStore) {   // the Store updates its own installs; "Check for updates" opens its Downloads page
    if (op === 'check') { try { await shell.openExternal('ms-windows-store://downloadsandupdates'); } catch (e) {} return {state: 'store'}; }
    return {state: 'none'};
  }
  if (!autoUpdater || !app.isPackaged) return {state: 'none'};
  if (op === 'state') return updState;
  if (op === 'check') { try { await autoUpdater.checkForUpdates(); } catch (e) { sendUpd({state: 'error', message: e.message}); } return updState; }
  if (op === 'download') { autoUpdater.downloadUpdate().catch(e => sendUpd({state: 'error', message: e.message})); return true; }
  if (op === 'install') { forceClose = true; setImmediate(() => autoUpdater.quitAndInstall(true, true)); return true; }
});

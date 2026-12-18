// Gives the page the same window.claude.use('desktop') API it has inside the Claude app,
// backed by Electron, plus native dialogs, file-open events and updates.
const {contextBridge, ipcRenderer, webUtils} = require('electron');
const inv = (...a) => ipcRenderer.invoke(...a);

const desktop = {
  native: {
    saveDialog: o => inv('dialog', 'save', o),
    openDialog: o => inv('dialog', 'open', o),
    folderDialog: o => inv('dialog', 'folder', o),
    pathFor: f => { try { return (webUtils.getPathForFile(f) || '').replace(/\\/g, '/'); } catch (e) { return ''; } },
    onOpenPath: cb => ipcRenderer.on('open-path', (_e, p) => cb(p.replace(/\\/g, '/'))),
    ready: () => inv('ready'),
    version: () => inv('version'),
    sysInfo: () => inv('sys-info'),
    storeRate: () => inv('store-rate'),
    forceClose: () => inv('force-close'),
    onCloseRequest: cb => ipcRenderer.on('close-request', () => cb()),
    printers: () => inv('printers'),
    printerProps: (printer, devmode) => inv('printer-props', printer, devmode),
    printNative: job => inv('print-native', job),
    aiConnector: op => inv('ai-connector', op),
    fonts: () => inv('fonts'),
    fontBytes: f => inv('font-bytes', f),
    defaultApp: op => inv('default-app', op),
    print: o => inv('print', o),
    update: {
      state: () => inv('update', 'state'),
      check: () => inv('update', 'check'),
      download: () => inv('update', 'download'),
      install: () => inv('update', 'install'),
      on: cb => ipcRenderer.on('update', (_e, s) => cb(s))
    }
  },
  window: {
    setOptions: async () => ({applied: 'now', reloading: false, options: {}}),
    print: () => inv('print', {system: true}).then(r => r.ok)
  },
  app: {dock: {setIcon: async () => ({written: false})}},
  permissions: {
    state: async n => n ? 'granted' : {'full-access': 'granted', overlay: 'unavailable', shortcuts: 'unavailable', notifications: 'unavailable', 'menu-bar': 'unavailable'},
    request: async () => ({'full-access': 'granted'}),
    manage: async () => {}
  },
  os: {homedir: () => inv('fs', 'homedir'), platform: async () => process.platform},
  fs: {
    exists: p => inv('fs', 'exists', p),
    readdir: p => inv('fs', 'readdir', p),
    readFile: p => inv('fs', 'readFile', p),
    writeFile: (p, d) => inv('fs', 'writeFile', p, d)
  },
  shell: {showItemInFolder: p => inv('shell', 'show', p), openPath: p => inv('shell', 'open', p)},
  install: {state: async () => 'installed', request: async () => 'installed'}
};

contextBridge.exposeInMainWorld('claude', {use: async name => (name === 'desktop' ? desktop : null)});

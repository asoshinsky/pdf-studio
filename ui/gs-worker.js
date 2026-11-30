// Runs Ghostscript (AGPL-3.0, https://github.com/jsscheller/ghostscript-wasm) off the main thread.
let wasmMod = null;
function engine() {
  if (!wasmMod) wasmMod = fetch('gs.wasm').then(r => {
    if (!r.ok) throw new Error('engine download failed (' + r.status + ')');
    return r.arrayBuffer();
  }).then(b => WebAssembly.compile(b));
  return wasmMod;
}
importScripts('gs.js');
// gs.js writes its progress to console.log, so route that through a per-job handler
let onLine = () => {};
console.log = line => onLine(String(line));
console.warn = console.error = () => {};

onmessage = async ({data}) => {
  const {id, bytes, args} = data;
  if (data.type === 'warm') { engine().then(() => postMessage({type: 'ready'}), e => postMessage({type: 'fail', message: String(e && e.message || e)})); return; }
  try {
    const mod = await engine();
    let total = 0;
    onLine = line => {
      let m = /Processing pages \d+ through (\d+)/.exec(line);
      if (m) total = +m[1];
      m = /^Page (\d+)/.exec(line);
      if (m) postMessage({id, type: 'progress', page: +m[1], total});
    };
    const gs = await Module({
      noInitialRun: true,
      instantiateWasm: (imports, cb) => { WebAssembly.instantiate(mod, imports).then(inst => cb(inst)); return {}; }
    });
    gs.FS.writeFile('/in.pdf', new Uint8Array(bytes));
    let rc;
    try { rc = gs.callMain([...args, '-sOutputFile=/out.pdf', '/in.pdf']); } catch (e) { rc = e && e.status !== undefined ? e.status : -1; }
    let out = null;
    try { out = gs.FS.readFile('/out.pdf'); } catch (e) {}
    if (!out || out.length < 100) throw new Error(rc ? 'the file could not be processed (it may be damaged or password-protected)' : 'no output was produced');
    postMessage({id, type: 'done', out}, [out.buffer]);
  } catch (e) {
    postMessage({id, type: 'error', message: String(e && e.message || e)});
  }
};

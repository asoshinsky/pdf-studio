#!/usr/bin/env node
// Plain PDF connector for AI assistants (Model Context Protocol, stdio).
// Started by a desktop AI app: from the Plain PDF.mcpb bundle (with the app's own Node), or from a classic MCP config
// that runs Plain PDF's executable in Node mode (ELECTRON_RUN_AS_NODE=1).
// It forwards each tool call to the running Plain PDF app over a local, token-protected connection,
// starting the app first if it isn't open.
'use strict';
const fs = require('fs'), path = require('path'), http = require('http'), {spawn} = require('child_process');

const VERSION = '1.6.0';
const API_FILE = process.env.PDFSTUDIO_API_FILE || path.join(process.env.APPDATA || '', 'PDF Studio', 'api.json');
const EXE = process.env.PDFSTUDIO_EXE || (() => { try { return JSON.parse(fs.readFileSync(path.join(path.dirname(API_FILE), 'app.json'), 'utf8')).exe; } catch (e) { return process.execPath; } })();

const pt = {type: 'array', items: {type: 'number'}, minItems: 2, maxItems: 2, description: '[x, y] in millimetres from the top-left corner of the page as shown'};
const file = {type: 'string', description: 'Full path of the PDF (e.g. C:\\\\Projects\\\\A-100.pdf). Opens it if needed. Leave out to use the document currently shown in Plain PDF.'};
const pageN = {type: 'integer', minimum: 1, description: 'Page number, starting at 1'};
const TOOLS = [
  {name: 'list_documents', description: 'List the PDFs open in Plain PDF (tabs).', inputSchema: {type: 'object', properties: {}}},
  {name: 'open_document', description: 'Open a PDF in Plain PDF and make it the current document.', inputSchema: {type: 'object', properties: {file}, required: ['file']}},
  {name: 'get_document_info', description: 'Pages of a document with paper size (mm), sheet name (from bookmarks), drawing scale used for measuring, and number of markups.', inputSchema: {type: 'object', properties: {file}}},
  {name: 'get_page_text', description: 'Text on a page. with_positions=true returns each text run with its position in mm (top-left origin).', inputSchema: {type: 'object', properties: {file, page: pageN, with_positions: {type: 'boolean'}}, required: ['page']}},
  {name: 'find_text', description: 'Find text in every page; returns page numbers and positions (mm).', inputSchema: {type: 'object', properties: {file, query: {type: 'string'}, match_case: {type: 'boolean'}, whole_word: {type: 'boolean'}}, required: ['query']}},
  {name: 'render_page', description: 'Look at a page: returns a PNG image of it (with markups). Use low dpi (40–80) for an overview, higher to read small text.', inputSchema: {type: 'object', properties: {file, page: pageN, dpi: {type: 'number', minimum: 20, maximum: 200}, include_markups: {type: 'boolean'}}, required: ['page']}},
  {name: 'list_markups', description: 'All markups with page, index, type, measured value, text, colour, status, comment and bounding box (mm).', inputSchema: {type: 'object', properties: {file}}},
  {name: 'add_markup', description: 'Draw a markup on a page. Positions are [x, y] in mm from the top-left of the page as shown (see get_document_info for page size). ' +
    'Types and points: cloud/rectangle/ellipse/highlight/link/redaction = 2 opposite corners (cloud with 3+ points = polygon); line/length = 2 points; radius = 2 points (centre then edge); arrow = tail, any bends, then the point (2+ points, points at the last); ' +
    'area/perimeter/freehand = 3+ points; count = one point per item; angle = point, corner, point; text = 1 point (top-left) + text; callout = arrow tip, bends…, last point where the text goes + text; stamp = centre + text (e.g. APPROVED). ' +
    'Measurements use the page scale. Not saved until save_document.',
    inputSchema: {type: 'object', properties: {file, page: pageN, type: {type: 'string', enum: ['cloud', 'rectangle', 'ellipse', 'line', 'arrow', 'text', 'callout', 'stamp', 'highlight', 'length', 'area', 'perimeter', 'count', 'angle', 'radius', 'freehand', 'link', 'redaction']},
      points: {type: 'array', items: pt}, text: {type: 'string'}, color: {type: 'string', description: 'red, blue, green, orange, black… or #rrggbb'}, line_weight: {type: 'string', enum: ['thin', 'medium', 'thick']},
      font_size: {type: 'number', description: 'Text size in points'}, bold: {type: 'boolean'}, comment: {type: 'string'}, status: {type: 'string', enum: ['Open', 'Done', 'Rejected']},
      closed: {type: 'boolean', description: 'perimeter: close the loop'}, to_page: {type: 'integer', description: 'link: page to jump to'}, url: {type: 'string', description: 'link: web address'}}, required: ['page', 'type', 'points']}},
  {name: 'update_markup', description: 'Change a markup (page + index from list_markups): comment, status, colour, line weight or text.', inputSchema: {type: 'object', properties: {file, page: pageN, index: {type: 'integer', minimum: 1}, comment: {type: 'string'}, status: {type: 'string', enum: ['Open', 'Done', 'Rejected', 'none']}, color: {type: 'string'}, line_weight: {type: 'string', enum: ['thin', 'medium', 'thick']}, text: {type: 'string'}}, required: ['page', 'index']}},
  {name: 'delete_markup', description: 'Delete a markup (page + index from list_markups).', inputSchema: {type: 'object', properties: {file, page: pageN, index: {type: 'integer', minimum: 1}}, required: ['page', 'index']}},
  {name: 'replace_text', description: 'Find and replace text in the PDF itself (the old text is covered and rewritten in the same font, size and colour).', inputSchema: {type: 'object', properties: {file, find: {type: 'string'}, replace: {type: 'string'}, match_case: {type: 'boolean'}, whole_word: {type: 'boolean'}}, required: ['find', 'replace']}},
  {name: 'set_scale', description: 'Set the drawing scale used for measurements, e.g. "1:50", or "auto" to read it from the dimensions on the sheet.', inputSchema: {type: 'object', properties: {file, pages: {type: 'array', items: pageN}, scale: {type: 'string'}}, required: ['scale']}},
  {name: 'edit_pages', description: 'Rotate (angle 90/-90/180), delete or duplicate pages.', inputSchema: {type: 'object', properties: {file, action: {type: 'string', enum: ['rotate', 'delete', 'duplicate']}, pages: {type: 'array', items: pageN}, angle: {type: 'number'}}, required: ['action', 'pages']}},
  {name: 'save_document', description: 'Save the document (to its own file, or to "path" to save a copy). flatten=true merges all markups into the drawing.', inputSchema: {type: 'object', properties: {file, path: {type: 'string'}, flatten: {type: 'boolean'}}}},
  {name: 'list_printers', description: 'Printers on this PC.', inputSchema: {type: 'object', properties: {}}},
  {name: 'print_document', description: 'Print the document. If the printer has settings saved from its Properties window in Plain PDF (e.g. plotter roll), those are used.', inputSchema: {type: 'object', properties: {file, printer: {type: 'string'}, pages: {type: 'string', description: 'e.g. "1-3, 5" (all if left out)'}, copies: {type: 'integer', minimum: 1, maximum: 99}, paper: {type: 'string', description: 'A4, A3, A2, A1, A0 or "match" (each page on its own size)'}, fit: {type: 'string', enum: ['fit', 'actual']}, grayscale: {type: 'boolean'}, include_markups: {type: 'boolean'}}}},
  {name: 'export_images', description: 'Save pages as PNG or JPG images into a folder.', inputSchema: {type: 'object', properties: {file, pages: {type: 'array', items: pageN}, format: {type: 'string', enum: ['png', 'jpg']}, dpi: {type: 'number'}, folder: {type: 'string'}}, required: ['folder']}},
  {name: 'combine_pdfs', description: 'Combine several PDF files into one new PDF.', inputSchema: {type: 'object', properties: {paths: {type: 'array', items: {type: 'string'}}, output_path: {type: 'string'}}, required: ['paths', 'output_path']}},
];

function readApi() { try { return JSON.parse(fs.readFileSync(API_FILE, 'utf8')); } catch (e) { return null; } }
function request(api, method, url, body, timeout) {
  return new Promise((resolve, reject) => {
    const data = body ? Buffer.from(JSON.stringify(body)) : null;
    const req = http.request({host: '127.0.0.1', port: api.port, method, path: url, timeout, headers: {Authorization: 'Bearer ' + api.token, 'Content-Type': 'application/json', ...(data ? {'Content-Length': data.length} : {})}}, res => {
      let b = ''; res.setEncoding('utf8'); res.on('data', d => { b += d; }); res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(new Error('Bad answer from Plain PDF')); } });
    });
    req.on('error', reject); req.on('timeout', () => req.destroy(new Error('Plain PDF did not answer in time')));
    if (data) req.write(data); req.end();
  });
}
async function ping(api) { try { return (await request(api, 'GET', '/ping', null, 3000)).ok === true; } catch (e) { return false; } }
let launching = null;
async function connect() {
  let api = readApi(); if (api && await ping(api)) return api;
  if (!launching) launching = (async () => {
    const env = {...process.env}; delete env.ELECTRON_RUN_AS_NODE;
    try { if (process.env.PDFSTUDIO_LAUNCH) spawn('explorer.exe', [process.env.PDFSTUDIO_LAUNCH], {detached: true, stdio: 'ignore'}).unref(); else spawn(EXE, [], {detached: true, stdio: 'ignore', env}).unref(); } catch (e) {}
    for (let i = 0; i < 60; i++) { await new Promise(r => setTimeout(r, 500)); api = readApi(); if (api && await ping(api)) return api; }
    throw new Error('Could not reach Plain PDF. Open Plain PDF and check that Settings → AI connector is turned on.');
  })().finally(() => { launching = null; });
  return launching;
}
async function callTool(name, args) {
  const api = await connect();
  const r = await request(api, 'POST', '/call', {tool: name, args}, 10 * 60e3);
  if (!r.ok) return {content: [{type: 'text', text: r.error || 'Plain PDF could not do that.'}], isError: true};
  const res = r.result;
  if (res && res.__image) return {content: [{type: 'image', data: res.__image, mimeType: 'image/png'}, {type: 'text', text: res.text || ''}]};
  return {content: [{type: 'text', text: typeof res === 'string' ? res : JSON.stringify(res, null, 1)}]};
}

// --- JSON-RPC over stdio (one message per line) ---
const send = m => process.stdout.write(JSON.stringify(m) + '\n');
async function handle(msg) {
  const {id, method, params} = msg;
  if (id === undefined) return;   // notifications
  try {
    if (method === 'initialize') return send({jsonrpc: '2.0', id, result: {protocolVersion: params?.protocolVersion || '2025-06-18', capabilities: {tools: {}}, serverInfo: {name: 'pdf-studio', title: 'Plain PDF', version: VERSION},
      instructions: 'Plain PDF is the user\'s PDF viewer for drawings. Positions are millimetres from the top-left corner of the page as shown. Changes are not written to disk until save_document. Use render_page to look at a page.'}});
    if (method === 'ping') return send({jsonrpc: '2.0', id, result: {}});
    if (method === 'tools/list') return send({jsonrpc: '2.0', id, result: {tools: TOOLS}});
    if (method === 'tools/call') { const t = TOOLS.find(t => t.name === params?.name); if (!t) return send({jsonrpc: '2.0', id, error: {code: -32602, message: 'Unknown tool ' + params?.name}}); return send({jsonrpc: '2.0', id, result: await callTool(t.name, params.arguments || {})}); }
    if (method === 'resources/list') return send({jsonrpc: '2.0', id, result: {resources: []}});
    if (method === 'prompts/list') return send({jsonrpc: '2.0', id, result: {prompts: []}});
    send({jsonrpc: '2.0', id, error: {code: -32601, message: 'Method not found: ' + method}});
  } catch (e) {
    if (method === 'tools/call') send({jsonrpc: '2.0', id, result: {content: [{type: 'text', text: String(e.message || e)}], isError: true}});
    else send({jsonrpc: '2.0', id, error: {code: -32603, message: String(e.message || e)}});
  }
}
let buf = '';
process.stdin.setEncoding('utf8');
let busy = 0, ended = false;
process.stdin.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line) continue; let m; try { m = JSON.parse(line); } catch (e) { continue; } busy++; handle(m).finally(() => { busy--; if (ended && !busy) process.exit(0); }); } });
process.stdin.on('end', () => { ended = true; if (!busy) process.exit(0); });

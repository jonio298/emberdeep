/* Emberdeep standalone server: serves the game AND the co-op WebSocket on one port.
 * No Redis needed (rooms live in memory, which is correct for a single running instance).
 *   npm start                 -> http://localhost:3000   (phones on the same Wi-Fi: http://<PC-IP>:3000)
 * Works as-is on Render / Railway / Fly.io / any Node host (it honours PORT).
 * Set REDIS_URL only if you ever run several instances.
 */
import { createServer } from 'node:http';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';
import { wss } from './api/ws.js';
import { handleStats, recordView, statsKeyNote } from './stats.js';
import { handleFeedback } from './feedback.js';

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)));
const PORT = Number(process.env.PORT) || 3000;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.webp': 'image/webp' };
// Only the game's own files are served: never dotfiles, server code, node_modules or tests.
const BLOCKED = /^\/(\.|node_modules\/|api\/|tests\/|data\/|server\.js|stats\.js|feedback\.js|package(-lock)?\.json|vercel\.json)/;

const server = createServer(async (req, res) => {
  try {
    if (req.method === 'POST' && (req.url || '').split('?')[0] === '/api/town-layout') { // the town painter's "Save to project" (this PC only)
      if (!/^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress || '')) { res.statusCode = 403; return res.end('Local only'); }
      let body = ''; for await (const c of req) { body += c; if (body.length > 12e6) { res.statusCode = 413; return res.end('Too big'); } }
      const j = JSON.parse(body); if (j.v !== 1 || !Array.isArray(j.walk) || !Array.isArray(j.front)) { res.statusCode = 400; return res.end('Bad layout'); }
      if (j.room !== undefined && !/^[a-z]{2,20}$/.test(j.room)) { res.statusCode = 400; return res.end('Bad room'); } // a shop interior's layout goes next to its picture
      await writeFile(j.room ? join(ROOT, 'assets', 'town', 'interiors', j.room + '_layout.json') : join(ROOT, 'assets', 'town', 'town_layout.json'), JSON.stringify(j)); res.setHeader('Content-Type', 'application/json'); return res.end('{"ok":true}');
    }
    if (req.method === 'POST' && (req.url || '').split('?')[0] === '/api/town-life') { // the painter's Move-things positions (this PC only)
      if (!/^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress || '')) { res.statusCode = 403; return res.end('Local only'); }
      let body = ''; for await (const c of req) { body += c; if (body.length > 1e5) { res.statusCode = 413; return res.end('Too big'); } }
      const j = JSON.parse(body); if (j.v !== 1 || !Array.isArray(j.fire) || !Array.isArray(j.falls)) { res.statusCode = 400; return res.end('Bad'); }
      await writeFile(join(ROOT, 'assets', 'town', 'town_life.json'), JSON.stringify(j, null, 1)); res.setHeader('Content-Type', 'application/json'); return res.end('{"ok":true}');
    }
    if (req.method === 'POST' && (req.url || '').split('?')[0] === '/api/hero-mask') { // sprite_editor.html: save a hero's painted mask and rebuild the sprites (this PC only)
      if (!/^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress || '')) { res.statusCode = 403; return res.end('Local only'); }
      let body = ''; for await (const c of req) { body += c; if (body.length > 40e6) { res.statusCode = 413; return res.end('Too big'); } }
      const j = JSON.parse(body), m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(j.png || '');
      res.setHeader('Content-Type', 'application/json');
      if (!['swordsman', 'wizard', 'necromancer', 'thief', 'npc_scout', 'npc_barkeep', 'npc_elder', 'npc_peddler', 'npc_farmhand', 'npc_maid'].includes(j.cls) || !m) { res.statusCode = 400; return res.end('{"ok":false,"error":"bad class or picture"}'); }
      const sm = j.sheet ? /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(j.sheet) : null;
      if (j.sheet && !sm) { res.statusCode = 400; return res.end('{"ok":false,"error":"bad sheet picture"}'); }
      if (sm) { // colour was painted onto the picture itself: keep the untouched original once, then save the painted one
        const sheetPath = join(ROOT, 'art_source', 'heroes', j.cls + '_sheet.png'), keep = join(ROOT, 'art_source', 'heroes', j.cls + '_sheet_original.png');
        if (!(await stat(keep).catch(() => null))) await writeFile(keep, await readFile(sheetPath));
        await writeFile(sheetPath, Buffer.from(sm[1], 'base64'));
      }
      await writeFile(join(ROOT, 'art_source', 'heroes', j.cls + '_mask.png'), Buffer.from(m[1], 'base64'));
      const { execFile } = await import('node:child_process');
      const run = (py) => new Promise((ok) => execFile(py, [join(ROOT, 'art_source', 'heroes', 'build_heroes.py')], { cwd: ROOT, timeout: 300000, maxBuffer: 8e6 }, (err, out, errOut) => ok({ err, log: String(out || '') + String(errOut || '') })));
      let r = await run('python'); if (r.err && r.err.code === 'ENOENT') r = await run('py');
      return res.end(JSON.stringify({ ok: !r.err, error: r.err ? String(r.err.message).slice(0, 300) : undefined, log: r.log }));
    }
    if (handleFeedback(req, res)) return; // the beta tester notepad: POST /api/feedback (saved, and emailed when configured)
    if (handleStats(req, res, () => wss.clients.size)) return; // /stats, /api/stats (private, needs the key) and the /api/hit beacon
    let path = decodeURIComponent((req.url || '/').split('?')[0]);
    if (path.endsWith('/')) path += 'index.html';
    if (path === '/index.html' && req.method === 'GET') recordView(req); // one count per load of the game page
    if (BLOCKED.test(path) || path.includes('\u0000')) { res.statusCode = 404; return res.end('Not found'); }
    const file = normalize(join(ROOT, path));
    if (!file.startsWith(ROOT)) { res.statusCode = 403; return res.end('Forbidden'); }
    if (!(await stat(file)).isFile()) throw new Error('not a file');
    res.setHeader('Content-Type', TYPES[extname(file).toLowerCase()] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.end(await readFile(file));
  } catch { res.statusCode = 404; res.end('Not found'); }
});
server.on('upgrade', (req, socket, head) => {
  if ((req.url || '').split('?')[0] !== '/api/ws') return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});
server.listen(PORT, '0.0.0.0', () => {
  console.log(statsKeyNote());
  console.log('Emberdeep is running:  http://localhost:' + PORT);
  for (const list of Object.values(networkInterfaces()))
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) console.log('  on your network (phones): http://' + a.address + ':' + PORT);
});

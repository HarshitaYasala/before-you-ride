// Runs the demo on this computer with live traffic. Start: node server.js   Try without a key: node server.js --sample
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const T = require('./traffic.js');

const PORT = 8000, WAIT = 2 * 60000;       // at least 2 minutes between checks
const MONTHLY = 18000;                     // stay under TomTom's free 20,000 a month
const FILES = { '/': ['index.html', 'text/html'], '/index.html': ['index.html', 'text/html'], '/alerts.html': ['alerts.html', 'text/html'], '/style.css': ['style.css', 'text/css'], '/engine.js': ['engine.js', 'text/javascript'], '/roads-data.js': ['roads-data.js', 'text/javascript'] };
const sample = process.argv.includes('--sample'), here = f => path.join(__dirname, f), USED = here('.traffic-usage.json');

// Read each time, so a newly pasted key works without a restart.
const readKey = () => { try { return (fs.readFileSync(here('.env'), 'utf8').match(/^\s*TOMTOM_KEY\s*=\s*["']?([^\s"']+)/m) || [])[1] || ''; } catch { return ''; } };
const month = () => new Date().toISOString().slice(0, 7);
let used = { month: month(), count: 0 }, last = 0, busy = false;
try { used = JSON.parse(fs.readFileSync(USED, 'utf8')); } catch { /* first run */ }

async function traffic() {
  const key = readKey(), need = T.points().length;
  if (sample) return { sample: true, ...await T.check('sample', { get: T.sampleGet() }) };
  if (!key) return { error: 'No TomTom key yet. Paste it into the .env file after TOMTOM_KEY= and save.' };
  if (used.month !== month()) used = { month: month(), count: 0 };
  if (used.count + need > MONTHLY) return { error: 'This month’s free checks are used up.' };
  const wait = last + WAIT - Date.now();
  if (busy || wait > 0) return { error: busy ? 'A check is already running.' : `Checked just now. Try again in ${Math.ceil(wait / 1000)} seconds.` };
  busy = true;
  try {
    const result = await T.check(key, { asked: () => used.count++ });
    last = Date.now();
    return { ...result, left: Math.floor((MONTHLY - used.count) / need) };
  } catch (e) {
    if (!e.friendly) console.error('Traffic check failed:', e.message);
    return { error: e.friendly ? e.message : 'The traffic check failed. Try again.' };
  } finally { busy = false; fs.writeFileSync(USED, JSON.stringify(used)); }
}

http.createServer(async (req, res) => {
  const send = (code, type, body) => { res.writeHead(code, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(body); };
  const host = req.headers.host, from = req.headers.origin, mine = [`localhost:${PORT}`, `127.0.0.1:${PORT}`];
  // Only this computer's own page may use the key.
  if (!mine.includes(host) || (from && !mine.includes(from.replace('http://', '')))) return send(403, 'text/plain', 'Not allowed');
  const url = req.url.split('?')[0];
  if (url === '/api/traffic') {
    if (req.method === 'GET') return send(200, 'application/json', JSON.stringify({ sample, ready: sample || !!readKey() }));
    if (req.method === 'POST') return send(200, 'application/json', JSON.stringify(await traffic()));
  }
  const f = req.method === 'GET' && FILES[url];   // a fixed list, so .env can never be served
  return f ? send(200, f[1], fs.readFileSync(here(f[0]))) : send(404, 'text/plain', 'Not found');
}).on('error', e => { console.error(e.code === 'EADDRINUSE' ? 'Already running? Port ' + PORT + ' is in use.' : e.message); process.exit(1); })
  .listen(PORT, '127.0.0.1', () => console.log(`Rider page: http://localhost:${PORT}\nAlert page: http://localhost:${PORT}/alerts.html${sample ? '  (made-up sample traffic)' : ''}\nPress Ctrl+C to stop.`));

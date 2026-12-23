// Live traffic: asks TomTom how fast each road is moving and picks out the ones worth an alert.
// Nothing here sends an alert. A person checks every suggestion first.
// TomTom's terms don't allow keeping results, so they are never written to disk.
const E = require('./engine.js');

const SLOW_AT = 0.5;      // slow = moving at half the road's usual rush-hour speed or less
const MIN_TRUST = 0.5;    // skip readings TomTom itself is unsure about (0 to 1)
const NEAR = 45;          // metres: a reading further than this from our road is for some other road
const KEEP_LEFT = 8;      // metres: ask about the left side of the road, where this direction drives
const AT_ONCE = 5;        // questions sent at the same time
const M = [110600, 106200];   // metres per degree of latitude and longitude here

const xy = ([la, lo]) => [lo * M[1], la * M[0]];

// Where to ask for each direction of each road: about one point every 2 km.
function points() {
  return Object.keys(E.links).flatMap(link => {
    const g = E.shape(link).map(xy), len = g.slice(1).map((p, i) => Math.hypot(p[0] - g[i][0], p[1] - g[i][1]));
    const total = len.reduce((a, b) => a + b, 0), n = Math.max(1, Math.round(total / 2000));
    return Array.from({ length: n }, (_, k) => {
      let d = total * (k + 0.5) / n, i = 0;
      while (i < len.length - 1 && d > len[i]) d -= len[i++];
      const [a, b] = [g[i], g[i + 1]], ux = (b[0] - a[0]) / len[i], uy = (b[1] - a[1]) / len[i];
      const x = a[0] + ux * d - uy * KEEP_LEFT, y = a[1] + uy * d + ux * KEEP_LEFT;
      return { link, lat: y / M[0], lon: x / M[1], dir: [ux, uy] };
    });
  });
}

// Is this reading for our road, in our direction? TomTom answers for the closest road it knows, which may be another one.
function matches(p, seg) {
  const g = (seg.coordinates?.coordinate || []).map(c => xy([c.latitude, c.longitude])), [x, y] = xy([p.lat, p.lon]);
  let best = null;
  for (let i = 1; i < g.length; i++) {
    const [a, b] = [g[i - 1], g[i]], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
    if (!L) continue;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L / L)), d = Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
    if (!best || d < best.d) best = { d, along: (dx * p.dir[0] + dy * p.dir[1]) / L };
  }
  return !!best && best.d <= NEAR && best.along > 0.5;
}

// readings: [{ point, seg }] -> { read, total, slow: [{ place, way, level, speed, usual }] }
function judge(readings) {
  const by = {};
  for (const { point, seg } of readings) if (seg && seg.confidence >= MIN_TRUST && matches(point, seg)) (by[point.link] = by[point.link] || []).push(seg);
  const found = {};
  for (const link in by) {
    const r = E.links[link], segs = by[link], way = link === r.a + '>' + r.b ? 'ab' : 'ba';
    const speed = segs.length / segs.reduce((s, g) => s + 1 / Math.max(1, g.currentSpeed), 0);   // average over distance
    const level = segs.some(g => g.roadClosure) ? 'closed' : speed <= r.kmh * SLOW_AT ? 'slow' : null;
    if (level) (found[r.i] = found[r.i] || []).push({ place: 'r:' + r.i, way, level, speed: Math.round(speed), usual: r.kmh });
  }
  const slow = Object.values(found).flatMap(f => f.length === 2 && f[0].level === f[1].level ? [{ ...f[0], way: 'both', speed: Math.min(f[0].speed, f[1].speed) }] : f);
  const rank = s => (s.level === 'closed' ? 0 : 1 + s.speed / s.usual);
  return { read: Object.keys(by).length, total: Object.keys(E.links).length, slow: slow.sort((a, b) => rank(a) - rank(b)) };
}

const problem = (message, stop = true) => Object.assign(new Error(message), { friendly: true, stop });

// One question to TomTom. Errors never include the address, because the address holds the key.
async function ask(p, key, get = fetch) {
  let r;
  try {
    r = await get(`https://api.tomtom.com/traffic/services/4/flowSegmentData/absolute/16/json?point=${p.lat.toFixed(6)},${p.lon.toFixed(6)}&unit=kmph&key=${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(10000) });
  } catch { throw problem('Couldn’t reach TomTom. Check your internet connection.', false); }
  if (r.status === 401 || r.status === 403) throw problem('TomTom didn’t accept the key. Check TOMTOM_KEY in the .env file.');
  if (r.status === 429) throw problem('TomTom’s request limit was reached. Try again later.');
  if (!r.ok) return null;        // no reading for this spot
  return (await r.json()).flowSegmentData || null;
}

// Check every road once. `asked` is called before each question so the server can count them.
async function check(key, { get, asked = () => {} } = {}) {
  const todo = points(), readings = [];
  let failed = null, lost = 0;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (todo.length && !failed) {
      const point = todo.shift();
      asked();
      try { readings.push({ point, seg: await ask(point, key, get) }); }
      catch (e) { if (e.stop !== false || ++lost >= 5) failed = failed || e; }
    }
  }));
  if (failed) throw failed;
  return judge(readings);
}

// Made-up answers in TomTom's format, for trying the page without a key.
const SAMPLE = { 'mnd>bio': { currentSpeed: 7 }, 'cyb>mad': { currentSpeed: 6 }, 'mad>cyb': { currentSpeed: 8 }, 'sha>tol': { currentSpeed: 0, roadClosure: true } };
function sampleGet(change = SAMPLE) {
  const all = points();
  return async url => {
    const [lat, lon] = new URL(url).searchParams.get('point').split(',').map(Number);
    const p = all.reduce((m, q) => Math.hypot(q.lat - lat, q.lon - lon) < Math.hypot(m.lat - lat, m.lon - lon) ? q : m);
    const end = k => ({ latitude: p.lat + p.dir[1] * k / M[0], longitude: p.lon + p.dir[0] * k / M[1] });
    const flowSegmentData = { currentSpeed: E.links[p.link].kmh, freeFlowSpeed: 45, confidence: 0.9, roadClosure: false, coordinates: { coordinate: [end(-100), end(100)] }, ...change[p.link] };
    return { ok: true, status: 200, json: async () => ({ flowSegmentData }) };
  };
}

module.exports = { points, matches, judge, check, sampleGet };

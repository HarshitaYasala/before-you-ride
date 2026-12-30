// Builds roads-data.js: real junction positions, distances and road shapes from OpenStreetMap.
// Run: node tools/build-roads.js            (downloads the map data)
//      node tools/build-roads.js saved.json (uses a saved download)
const fs = require('node:fs'), path = require('node:path');

// Junctions, placed by hand on the crossing itself after checking OpenStreetMap.
const J = {
  miy: [17.49586, 78.35838], jnt: [17.4986, 78.3889], haf: [17.48421, 78.36019], kot: [17.45892, 78.36598],
  cyb: [17.4514, 78.38116], mad: [17.43941, 78.39618], mnd: [17.43945, 78.37693], ino: [17.43319, 78.38566],
  bio: [17.4288, 78.37494], gac: [17.43944, 78.36378], iii: [17.44501, 78.35272], wip: [17.42588, 78.34068],
  nan: [17.41695, 78.34607], kha: [17.42265, 78.38173], r45: [17.42764, 78.40554], ped: [17.43065, 78.40837],
  chk: [17.42656, 78.41555], sha: [17.40788, 78.40129], tol: [17.39876, 78.41561], meh: [17.3947, 78.43954],
  pun: [17.42673, 78.45261],
  kuk: [17.48402, 78.41253], moo: [17.47558, 78.42364], err: [17.45614, 78.4341], amp: [17.4367, 78.44411],
  bal: [17.4668, 78.44588], idp: [17.48795, 78.45027], bow: [17.46386, 78.47267], beg: [17.44478, 78.46681],
  par: [17.4432, 78.48742], sec: [17.4345, 78.5000], mar: [17.44816, 78.50869], tar: [17.42684, 78.53117]
};
const PAIRS = ['miy-jnt', 'miy-haf', 'haf-kot', 'jnt-cyb', 'kot-cyb', 'kot-gac', 'cyb-mad', 'cyb-mnd', 'mnd-bio', 'mnd-ino', 'ino-r45',
  'r45-chk', 'mad-ped', 'ped-chk', 'iii-gac', 'gac-bio', 'bio-kha', 'kha-sha', 'sha-tol', 'tol-meh', 'iii-wip', 'wip-nan',
  'nan-kha', 'sha-chk', 'chk-pun', 'pun-meh',
  'jnt-kuk', 'kuk-moo', 'moo-err', 'err-amp', 'amp-pun', 'moo-bal', 'bal-idp', 'bal-bow', 'bal-amp', 'bow-par', 'amp-beg', 'beg-par',
  'par-sec', 'par-mar', 'sec-mar', 'sec-tar', 'mar-tar'].map(p => p.split('-'));
const SNAP = 90;            // metres: carriageways this close to a junction count as part of it
const WIDE = { kha: 150 };  // junctions spread over a larger area
// Prefer bigger roads. Expressways are left out: two-wheelers are banned on them.
const COST = { trunk: 1, primary: 1, secondary: 1.05, tertiary: 1.3, unclassified: 1.8 };

const metres = (a, b) => Math.hypot((a[0] - b[0]) * 110600, (a[1] - b[1]) * 106200);

async function load() {
  if (process.argv[2]) return JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const q = '[out:json][timeout:50];way[highway~"^(trunk|primary|secondary|tertiary|unclassified)(_link)?$"](17.385,78.325,17.515,78.555);out body;>;out skel qt;';
  const r = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: q }), headers: { 'User-Agent': 'road-data-build/1.0' } });
  if (!r.ok) throw new Error('OpenStreetMap download failed: ' + r.status);
  return r.json();
}

// Drop points that barely change the shape (Douglas-Peucker).
function simplify(p, tol) {
  if (p.length < 3) return p;
  const [a, b] = [p[0], p.at(-1)], L = metres(a, b) || 1;
  let far = 0, at = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const h = Math.abs((b[1] - a[1]) * 106200 * (a[0] - p[i][0]) * 110600 - (a[1] - p[i][1]) * 106200 * (b[0] - a[0]) * 110600) / L;
    if (h > far) { far = h; at = i; }
  }
  return far <= tol ? [a, b] : [...simplify(p.slice(0, at + 1), tol).slice(0, -1), ...simplify(p.slice(at), tol)];
}

load().then(({ elements }) => {
  const pos = new Map(), out = new Map();
  for (const e of elements) if (e.type === 'node') pos.set(e.id, [e.lat, e.lon]);
  const link = (a, b, c, name) => { const d = metres(pos.get(a), pos.get(b)); (out.get(a) || out.set(a, []).get(a)).push([b, d, d * c, name]); };
  for (const w of elements) {
    if (w.type !== 'way') continue;
    const t = w.tags, c = COST[t.highway.replace('_link', '')];
    if (!c || t.motorcycle === 'no' || t.motor_vehicle === 'no' || /^(no|private)$/.test(t.access || '')) continue;
    const one = t.oneway === 'yes' || t.oneway === '1' || t.junction === 'roundabout', back = t.oneway === '-1';
    for (let i = 1; i < w.nodes.length; i++) {
      const [a, b] = [w.nodes[i - 1], w.nodes[i]];
      if (!pos.has(a) || !pos.has(b)) continue;
      if (!back) link(a, b, c, t.name);
      if (!one) link(b, a, c, t.name);
    }
  }
  const near = id => [...out.keys()].filter(n => metres(pos.get(n), J[id]) <= (WIDE[id] || SNAP));
  const shortest = (from, to) => {
    const cost = new Map(), prev = new Map(), heap = [], goal = new Set(near(to));
    const push = x => { heap.push(x); for (let i = heap.length - 1; i;) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], x = heap.pop(); if (heap.length) { heap[0] = x; for (let i = 0; ;) { let k = 2 * i + 1; if (k >= heap.length) break; if (k + 1 < heap.length && heap[k + 1][0] < heap[k][0]) k++; if (heap[i][0] <= heap[k][0]) break; [heap[k], heap[i]] = [heap[i], heap[k]]; i = k; } } return top; };
    for (const n of near(from)) { const c = metres(pos.get(n), J[from]); cost.set(n, c); push([c, n]); }
    while (heap.length) {
      const [c, n] = pop();
      if (c > cost.get(n)) continue;
      if (goal.has(n)) {
        const nodes = [n], names = {};
        let m = 0;
        while (prev.has(nodes[0])) { const [p, d, name] = prev.get(nodes[0]); m += d; names[name] = (names[name] || 0) + d; nodes.unshift(p); }
        const pts = [J[from], ...nodes.map(x => pos.get(x)), J[to]];
        return { m: m + metres(pts[0], pts[1]) + metres(pts.at(-2), pts.at(-1)), pts, names };
      }
      for (const [b, d, w, name] of out.get(n) || []) if (!cost.has(b) || c + w < cost.get(b)) { cost.set(b, c + w); prev.set(b, [n, d, name]); push([c + w, b]); }
    }
    return null;
  };
  const stretches = {};
  for (const [a, b] of PAIRS) for (const [x, y] of [[a, b], [b, a]]) {
    const r = shortest(x, y);
    if (!r) { console.log(`${x}>${y}  NO ROUTE`); process.exitCode = 1; continue; }
    stretches[x + '>' + y] = { km: +(r.m / 1000).toFixed(2), line: simplify(r.pts, 12).map(p => p.map(v => +v.toFixed(5))) };
    const via = Object.keys(J).filter(j => j !== x && j !== y && r.pts.some(p => metres(p, J[j]) < 60));
    const top = Object.entries(r.names).sort((p, q) => q[1] - p[1]).slice(0, 3).map(([n, d]) => `${n} ${Math.round(d)}m`).join(', ');
    console.log(`${x}>${y}  ${(r.m / 1000).toFixed(2)} km (${(r.m / metres(J[x], J[y])).toFixed(2)}x)${via.length ? '  PASSES ' + via : ''}  ${top}`);
  }
  const data = { junctions: J, stretches };
  fs.writeFileSync(path.join(__dirname, '..', 'roads-data.js'),
    '// Made by tools/build-roads.js. Map data © OpenStreetMap contributors, available under the Open Database Licence (ODbL).\n' +
    'const RoadData = ' + JSON.stringify(data).replace(/("\w+>\w+":)/g, '\n$1') + ';\nif (typeof module !== \'undefined\') module.exports = RoadData;\n');
});

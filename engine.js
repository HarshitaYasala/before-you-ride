// Route-alert engine: road network, sample commuters, alert reading, matching and rerouting.
// Times are minutes after midnight. No DOM here, so test.js can run it in Node.
// Older phone browsers lack .at()
if (![].at) Object.defineProperty(Array.prototype, "at", { value(i) { return this[i < 0 ? this.length + i : i]; } });
const Engine = (() => {
  // ---- Settings worth tuning ----
  const MIN_SAVING = 3;     // suggest another road only if it saves at least this many minutes
  const SLOW = { car: 3, bike: 1.5 };   // a "slow" road takes this many times as long; bikes get through more easily
  const LEAD = 10;          // phone alerts go out this many minutes before someone's usual leaving time
  const MIN_DELAY = 5;      // with no better road, a delay shorter than this isn't worth a message
  const BOARD_LEAD = 5;     // minutes assumed to get a board or officer working at a junction
  const LOAD = 0.05;        // each commuter sent onto a detour adds 5% to its time, so detours get shared out

  // Real positions, distances and road shapes, from OpenStreetMap (see tools/build-roads.js).
  const DATA = typeof RoadData !== 'undefined' ? RoadData : require('./roads-data.js');

  // ---- Junctions: id, name, label side on the map, words that identify it in an alert ----
  const NODES = [
    ['miy', 'Miyapur', 'l', ['miyapur']],
    ['jnt', 'JNTU', 'r', ['jntu', 'kphb']],
    ['haf', 'Hafeezpet', 'l', ['hafeezpet']],
    ['kot', 'Kothaguda', 'l', ['kothaguda', 'kondapur']],
    ['cyb', 'Cyber Towers', 'ar', ['cyber towers', 'cyber tower', 'hitec city', 'hitech city']],
    ['mad', 'Madhapur', 'r', ['madhapur']],
    ['mnd', 'Mindspace', 'l', ['mindspace', 'mind space']],
    ['ino', 'Inorbit', 'b', ['inorbit']],
    ['bio', 'Biodiversity', 'l', ['biodiversity', 'bio diversity', 'bio-diversity']],
    ['gac', 'Gachibowli', 'b', ['gachibowli']],
    ['iii', 'IIIT', 'a', ['iiit']],
    ['wip', 'Wipro Circle', 'a', ['wipro']],
    ['nan', 'Nanakramguda', 'b', ['nanakramguda', 'financial district']],
    ['kha', 'Khajaguda', 'r', ['khajaguda']],
    ['r45', 'Road No. 45', 'b', ['road no 45', 'road no. 45', 'road number 45']],
    ['ped', 'Peddamma Temple', 'ar', ['peddamma']],
    ['chk', 'Check Post', 'r', ['check post', 'checkpost', 'jubilee hills']],
    ['sha', 'Shaikpet', 'l', ['shaikpet', 'shaikpeta']],
    ['tol', 'Tolichowki', 'b', ['tolichowki', 'toli chowki']],
    ['meh', 'Mehdipatnam', 'b', ['mehdipatnam']],
    ['pun', 'Punjagutta', 'b', ['punjagutta', 'panjagutta']],
    ['kuk', 'Kukatpally', 'r', ['kukatpally']],
    ['moo', 'Moosapet', 'l', ['moosapet', 'y junction']],
    ['err', 'Erragadda', 'l', ['erragadda']],
    ['amp', 'Ameerpet', 'l', ['ameerpet', 'sr nagar', 's r nagar']],
    ['bal', 'Balanagar', 'a', ['balanagar', 'bala nagar']],
    ['idp', 'IDPL', 'r', ['idpl']],
    ['bow', 'Bowenpally', 'a', ['bowenpally', 'bowenpalli', 'bowinpally']],
    ['beg', 'Begumpet', 'b', ['begumpet']],
    ['par', 'Paradise', 'a', ['paradise']],
    ['sec', 'Secunderabad', 'b', ['secunderabad']],
    ['mar', 'Marredpally', 'r', ['marredpally', 'maredpally', 'marredpalli', 'marredpaly']],
    ['tar', 'Tarnaka', 'b', ['tarnaka']]
  ].map(([id, name, side, words]) => ({ id, name, side, words, lat: DATA.junctions[id][0], lon: DATA.junctions[id][1] }));

  // ---- Roads: from, to, name, usual rush-hour speed (km/h), words that identify the road itself ----
  const ROADS = [
    ['miy', 'jnt', 'Mumbai Highway (NH 65)', 26],
    ['miy', 'haf', 'Hafeezpet Road', 24],
    ['haf', 'kot', 'Kondapur Road', 22],
    ['jnt', 'cyb', 'JNTU–HITEC City Road', 22],
    ['kot', 'cyb', 'HITEC City Main Road', 20],
    ['kot', 'gac', 'Kondapur–Gachibowli Road', 22],
    ['cyb', 'mad', 'Madhapur Main Road', 18],
    ['cyb', 'mnd', 'Mindspace Road', 20],
    ['mnd', 'bio', 'Raidurg Road', 24, ['raidurg', 'raidurgam']],
    ['mnd', 'ino', 'Inorbit Mall Road', 20],
    ['ino', 'r45', 'Durgam Cheruvu Cable Bridge', 28, ['cable bridge', 'durgam cheruvu']],
    ['r45', 'chk', 'Jubilee Hills Road No. 45', 22],
    ['mad', 'ped', 'Jubilee Hills Road No. 36', 20, ['road no 36', 'road no. 36', 'road number 36']],
    ['ped', 'chk', 'Jubilee Hills Road No. 36', 20],
    ['iii', 'gac', 'Old Mumbai Highway', 28],
    ['gac', 'bio', 'Old Mumbai Highway', 28],
    ['bio', 'kha', 'Old Mumbai Highway', 28],
    ['kha', 'sha', 'Old Mumbai Highway', 28],
    ['sha', 'tol', 'Old Mumbai Highway', 24],
    ['tol', 'meh', 'Old Mumbai Highway', 22],
    ['iii', 'wip', 'ISB Road', 26],
    ['wip', 'nan', 'Financial District Road', 26],
    ['nan', 'kha', 'Khajaguda Road', 24],
    ['sha', 'chk', 'Film Nagar Road', 18, ['film nagar', 'filmnagar']],
    ['chk', 'pun', 'Banjara Hills roads', 20, ['banjara hills']],
    ['pun', 'meh', 'Masab Tank Road', 20, ['masab tank']],
    // Added later. Keep adding at the end: saved alerts remember a road by its position in this list.
    ['jnt', 'kuk', 'Mumbai Highway (NH 65)', 22],
    ['kuk', 'moo', 'Mumbai Highway (NH 65)', 22],
    ['moo', 'err', 'Mumbai Highway (NH 65)', 24],
    ['err', 'amp', 'Mumbai Highway (NH 65)', 20],
    ['amp', 'pun', 'Ameerpet–Punjagutta Road', 18],
    ['moo', 'bal', 'Moosapet–Balanagar Road', 22],
    ['bal', 'idp', 'Jeedimetla Main Road', 22],
    ['bal', 'bow', 'Balanagar Main Road', 24],
    ['bal', 'amp', 'Fatehnagar Road', 18, ['fatehnagar', 'fateh nagar', 'balkampet']],
    ['bow', 'par', 'Bowenpally–Paradise Road', 24],
    ['amp', 'beg', 'Ameerpet–Begumpet Road', 20],
    ['beg', 'par', 'Sardar Patel Road', 24, ['rasoolpura']],
    ['par', 'sec', 'Sarojini Devi Road', 18, ['sarojini devi', 'sd road', 's d road']],
    ['par', 'mar', 'Sardar Patel Road', 20],
    ['sec', 'mar', 'Secunderabad–Marredpally Road', 18],
    ['sec', 'tar', 'Chilkalguda Road', 20, ['chilkalguda', 'chilakalguda', 'sitaphalmandi']],
    ['mar', 'tar', 'Rail Nilayam Road', 20, ['rail nilayam']]
  ].map(([a, b, name, kmh, words = []], i) => ({ i, a, b, name, kmh, words }));

  const node = Object.fromEntries(NODES.map(n => [n.id, n]));
  const links = {};            // 'a>b' -> road
  const mins = {};             // 'a>b' -> usual minutes; the two directions can differ
  const next = {};             // a -> [b, ...]
  for (const r of ROADS) {
    for (const l of [r.a + '>' + r.b, r.b + '>' + r.a]) mins[l] = DATA.stretches[l].km / r.kmh * 60;
    links[r.a + '>' + r.b] = links[r.b + '>' + r.a] = r;
    (next[r.a] ||= []).push(r.b);
    (next[r.b] ||= []).push(r.a);
  }

  // ---- Sample commuters (invented): name, from, to, leaves at ----
  const T = (h, m) => h * 60 + m;
  const BIKES = ['Ravi', 'Sowmya', 'Imran', 'Kiran', 'Naveen', 'Suresh', 'Farah', 'Teja', 'Mahesh', 'Yusuf', 'Swathi', 'Vamsi', 'Zainab', 'Nikhil', 'Arjun', 'Kavya', 'Sameer', 'Deepa'];
  const PEOPLE = [
    ['Ravi', 'jnt', 'bio', T(8, 25)], ['Sowmya', 'cyb', 'sha', T(8, 32)], ['Imran', 'meh', 'mnd', T(8, 10)],
    ['Lakshmi', 'miy', 'gac', T(8, 15)], ['Kiran', 'jnt', 'nan', T(8, 20)], ['Ayesha', 'tol', 'cyb', T(8, 22)],
    ['Naveen', 'kot', 'wip', T(8, 30)], ['Divya', 'chk', 'mnd', T(8, 28)], ['Suresh', 'mad', 'gac', T(8, 35)],
    ['Farah', 'meh', 'cyb', T(8, 40)], ['Teja', 'miy', 'cyb', T(8, 18)], ['Anjali', 'pun', 'gac', T(8, 5)],
    ['Mahesh', 'sha', 'mnd', T(8, 38)], ['Priya', 'haf', 'nan', T(8, 26)], ['Yusuf', 'pun', 'cyb', T(8, 24)],
    ['Swathi', 'cyb', 'tol', T(8, 45)], ['Rahul', 'iii', 'mnd', T(8, 33)], ['Keerthi', 'gac', 'chk', T(8, 36)],
    ['Vamsi', 'jnt', 'chk', T(8, 12)], ['Zainab', 'tol', 'wip', T(8, 30)], ['Bhargav', 'miy', 'bio', T(9, 0)],
    ['Meena', 'mnd', 'meh', T(8, 50)], ['Harish', 'mad', 'pun', T(8, 34)], ['Nikhil', 'mnd', 'sha', T(8, 24)],
    ['Arjun', 'idp', 'amp', T(8, 36)], ['Kavya', 'mar', 'beg', T(8, 42)], ['Sameer', 'sec', 'bal', T(8, 25)],
    ['Deepa', 'kuk', 'pun', T(8, 38)], ['Joseph', 'tar', 'amp', T(8, 30)], ['Lavanya', 'bow', 'cyb', T(8, 20)]
  ].map(([name, from, to, leaves], id) => ({ id, name, from, to, leaves, by: BIKES.includes(name) ? 'bike' : 'car' }));

  // ---- Travel time ----
  // An alert can be for everyone ('all'), or only for 'bike' or 'car'.
  const applies = (jam, by) => !jam.who || jam.who === 'all' || jam.who === by;

  // ctx: { load: detours already given out per road, slow: how much a slow road holds this person up, by: their vehicle }.
  // Minutes to get along a>b when entering at time t. A closed road means waiting for it to open.
  function cost(a, b, t, jams, { load = {}, slow = SLOW.car, by = 'car' } = {}) {
    const r = links[a + '>' + b];
    const base = mins[a + '>' + b] * (1 + LOAD * (load[r.i] || 0));
    let worst = base;
    for (const j of jams) {
      if (!applies(j, by) || !j.links.has(a + '>' + b) || t < j.start || t >= j.end) continue;
      const wait = j.end - t + base;
      worst = Math.max(worst, j.level === 'closed' ? wait : Math.min(base * slow, wait));
    }
    return worst;
  }

  // Quickest path from a junction, leaving at time t, given the jams known now.
  function quickest(from, to, t, jams = [], ctx = {}) {
    const at = { [from]: t }, prev = {}, done = new Set();
    for (;;) {
      let u = null;
      for (const k in at) if (!done.has(k) && (u === null || at[k] < at[u])) u = k;
      if (u === null) return null;
      if (u === to) break;
      done.add(u);
      for (const v of next[u]) {
        const w = at[u] + cost(u, v, at[u], jams, ctx);
        if (!(v in at) || w < at[v]) { at[v] = w; prev[v] = u; }
      }
    }
    const path = [to];
    while (path[0] !== from) path.unshift(prev[path[0]]);
    return path;
  }

  // Arrival time at each junction of a path.
  function walk(path, t, jams = [], ctx = {}) {
    const at = [t];
    for (let i = 1; i < path.length; i++) at.push(at[i - 1] + cost(path[i - 1], path[i], at[i - 1], jams, ctx));
    return at;
  }

  const pairs = path => path.slice(1).map((b, i) => path[i] + '>' + b);

  // Where a commuter is at time t.
  function locate(plan, t) {
    const { path, at } = plan, last = path.length - 1;
    if (t < at[0]) return { state: 'home', i: 0, f: 0 };
    if (t >= at[last]) return { state: 'arrived', i: last, f: 0 };
    let i = 0;
    while (at[i + 1] <= t) i++;
    return { state: 'driving', i, f: (t - at[i]) / (at[i + 1] - at[i]) };
  }

  // ---- Alerts ----
  // place: 'r:<road index>', 'n:<junction id>' or 'p:<id>-<id>-...' (a stretch). way: 'both' | 'ab' | 'ba'
  function placeLinks(place, way = 'both') {
    const [kind, v] = [place[0], place.slice(2)];
    if (kind === 'n') return new Set(next[v].map(u => u + '>' + v));
    const path = placePath(place), out = new Set();
    if (way !== 'ba') pairs(path).forEach(l => out.add(l));
    if (way !== 'ab') pairs([...path].reverse()).forEach(l => out.add(l));
    return out;
  }
  function placePath(place) {
    const v = place.slice(2);
    return place[0] === 'r' ? [ROADS[v].a, ROADS[v].b] : v.split('-');
  }
  function placeName(place) {
    if (place[0] === 'n') return node[place.slice(2)].name + ' junction';
    const path = placePath(place), names = [...new Set(pairs(path).map(l => links[l].name))];
    // Some roads have several stretches, so say which one.
    if (path.length === 2 && ROADS.filter(r => r.name === names[0]).length > 1) return names[0] + ' (' + node[path[0]].name + '–' + node[path[1]].name + ')';
    return names.length === 1 ? names[0] : node[path[0]].name + ' to ' + node[path.at(-1)].name;
  }

  const clock = t => {
    t = Math.round(t);
    const h = Math.floor(t / 60) % 24;
    return (h % 12 || 12) + ':' + String(t % 60).padStart(2, '0') + (h < 12 ? ' am' : ' pm');
  };

  // Read a police alert written in plain words. Anything it can't tell is left null for a person to fill in.
  function readAlert(text, now) {
    const s = ' ' + text.toLowerCase().replace(/\s+/g, ' ') + ' ';
    const find = words => {
      let best = -1;
      for (const w of words) {
        const m = new RegExp('(^|[^a-z0-9])' + w.replace(/[.\-]/g, '\\$&') + '(?![a-z0-9])').exec(s);
        if (m && (best < 0 || m.index < best)) best = m.index;
      }
      return best;
    };
    // Advice such as "use X instead" or "take diversion via X" names good roads, not the bad one.
    const cut = s.search(/\b(please use|use |take |divert|alternate|alternative|instead)/);
    const seen = i => i >= 0 && (cut < 0 || i < cut);
    const spots = NODES.map(n => ({ id: n.id, i: find(n.words) })).filter(o => seen(o.i)).sort((x, y) => x.i - y.i);
    const road = ROADS.find(r => r.words.length && seen(find(r.words)));

    let place = null, way = 'both';
    const oneWay = /\btowards?\b|\bfrom\b[^.]*\bto\b/.test(s) && !/both (sides|directions|ways)/.test(s);
    if (road) {
      place = 'r:' + road.i;
      const ends = spots.filter(o => o.id === road.a || o.id === road.b);
      const toward = /\btowards?\b/.exec(s);
      if (oneWay && ends.length === 2) way = ends[0].id === road.a ? 'ab' : 'ba';
      else if (oneWay && ends.length === 1 && toward) {
        const isTarget = ends[0].i > toward.index;
        way = (ends[0].id === road.b) === isTarget ? 'ab' : 'ba';
      }
    } else if (spots.length >= 2) {
      const [a, b] = spots.map(o => o.id), r = links[a + '>' + b];
      if (r) { place = 'r:' + r.i; if (oneWay) way = r.a === a ? 'ab' : 'ba'; }
      else { place = 'p:' + quickest(a, b, 0).join('-'); if (oneWay) way = 'ab'; }
    } else if (spots.length === 1) place = 'n:' + spots[0].id;

    // Who it is for. "Two-wheelers not allowed" is bikes only; "closed except two-wheelers" is cars only.
    const BIKE = '(?:(?:two|2)[- ]?wheelers?|motor ?cycles?|motor ?bikes?|bikes?)', CAR = '(?:(?:four|4)[- ]?wheelers?|cars?)';
    const BAN = '(?:not allowed|not permitted|banned|prohibited|barred)';
    const barred = v => new RegExp(`\\b(?:closed|shut|banned|prohibited|no entry|not allowed) (?:only )?(?:for|to) ${v}\\b|\\b${v} (?:are |is |will be )?${BAN}|\\bno ${v}\\b`).test(s);
    const spared = v => new RegExp(`\\bexcept(?: for)? ${v}\\b|\\bonly ${v} (?:are |will be )?allowed|\\b${v} only allowed`).test(s);
    const who = barred(BIKE) && !barred(CAR) ? 'bike' : barred(CAR) && !barred(BIKE) ? 'car' : spared(BIKE) ? 'car' : spared(CAR) ? 'bike' : 'all';
    // A ban on lorries is not a closure for the people here, so leave that for a person to decide.
    const lorries = who === 'all' && new RegExp(`\\b(?:heavy|goods|lorry|lorries|trucks?)\\b[^.]*${BAN}|${BAN}[^.]*\\b(?:heavy|goods|lorry|lorries|trucks?)\\b`).test(s);

    const level = lorries ? null : who !== 'all' ? 'closed' : /\b(closed|blocked|block|closure|no entry|not allowed|banned|prohibited|shut|impassable|stopped)\b/.test(s) ? 'closed'
      : /\b(slow|heavy|congestion|congested|water ?logging|water ?logged|breakdown|broken down|break down|accident|moving slowly|delay|delays|jam)\b/.test(s) ? 'slow' : null;

    let mins = null, m;
    if ((m = /(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)\b/.exec(s))) mins = Math.round(m[1] * 60);
    else if ((m = /(\d+)\s*(?:minutes?|mins?)\b/.exec(s))) mins = +m[1];
    else if ((m = /\b(?:till|until|upto|up to)\s+(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?/.exec(s))) {
      let end = (+m[1] % 12) * 60 + +(m[2] || 0) + (m[3] === 'pm' ? 720 : 0);
      if (!m[3] && end <= now) end += 720;
      if (end > now) mins = end - now;
    }
    return { place, way, level, mins, who };
  }

  // ---- Who gets told ----
  // Turn-by-turn words for the part of the new path that differs from the old one.
  function directions(oldPath, newPath) {
    let i = 0;
    while (oldPath[i + 1] && oldPath[i + 1] === newPath[i + 1]) i++;
    const roads = [];
    let k = i, rejoin = null;
    while (k < newPath.length - 1) {
      const name = links[newPath[k] + '>' + newPath[k + 1]].name;
      if (roads.at(-1) !== name) roads.push(name);
      k++;
      if (oldPath.indexOf(newPath[k]) > i) { rejoin = newPath[k]; break; }
    }
    return { turnAt: newPath[i], roads, rejoin: rejoin && rejoin !== newPath.at(-1) ? rejoin : null };
  }

  // Replay every event up to `now`. events: {id, t, type:'alert', place, way, level, mins, who} or {t, type:'clear', alert:id}
  // The rule throughout: a phone is only used before its owner sets off. It stays silent once they are moving.
  // Each alert gets one row per commuter: reroute | stay (told by phone), due (will be told before leaving),
  // road (affected but already moving, so not messaged) or none (not affected).
  function run(events, now) {
    const plans = PEOPLE.map(p => {
      const path = quickest(p.from, p.to, p.leaves), at = walk(path, p.leaves);
      return { path, at, usual: path, usualEta: at.at(-1) };
    });
    const jams = [], results = {}, messages = [], boards = {};
    const queue = events.map(e => ({ ...e }));

    // Travel conditions for one person: detours handed to others, and how a slow road affects their vehicle.
    const conditions = id => {
      const load = {};
      plans.forEach((pl, other) => {
        if (other === id) return;
        const usual = new Set(pairs(pl.usual));
        for (const l of pairs(pl.path)) if (!usual.has(l)) load[links[l].i] = (load[links[l].i] || 0) + 1;
      });
      return { load, slow: SLOW[PEOPLE[id].by], by: PEOPLE[id].by };
    };

    // What is still ahead of a commuter, and when they'd get to each junction by keeping to their route.
    const ahead = (id, t, freed) => {
      const pl = plans[id], pos = locate(pl, t), ctx = conditions(id);
      if (pos.state === 'arrived') return null;
      let k = 0, start = pl.at[0], caught = null;
      if (pos.state === 'driving') {
        k = pos.i + 1;
        const a = pl.path[pos.i], b = pl.path[k];
        caught = jams.find(j => applies(j, ctx.by) && j.links.has(a + '>' + b) && t >= j.start && t < j.end) || null;
        start = caught || freed ? t + (1 - pos.f) * cost(a, b, t, jams, ctx) : pl.at[k];
      }
      const rest = pl.path.slice(k);
      return { pos, k, caught, rest, start, ctx, stay: walk(rest, start, jams, ctx) };
    };
    const commit = (id, a, rest = a.rest, at = a.stay) => {
      const pl = plans[id];
      pl.path = [...pl.path.slice(0, a.k), ...rest];
      pl.at = [...pl.at.slice(0, a.k), ...at];
    };
    const firstHit = (a, jam) => pairs(a.rest).findIndex((l, i) => jam.links.has(l) && a.stay[i] >= jam.start && a.stay[i] < jam.end);

    // Which junction would let the most people already on the road turn off before the jam?
    const bestBoard = (t, onRoad) => {
      const spots = {};
      for (const { id, a, first } of onRoad) for (let i = 0; i <= first; i++) {
        if (a.stay[i] < t + BOARD_LEAD) continue;
        const here = a.rest[i], prev = i ? a.rest[i - 1] : plans[id].path[a.k - 1];
        const path = quickest(here, a.rest.at(-1), a.stay[i], jams, a.ctx);
        const saving = a.stay.at(-1) - walk(path, a.stay[i], jams, a.ctx).at(-1);
        if (path[1] === a.rest[i + 1] || path[1] === prev || saving < MIN_SAVING) continue;
        const s = spots[here] ||= { node: here, ids: [], saving: 0 };
        s.ids.push(id);
        s.saving += saving;
      }
      return Object.values(spots).sort((x, y) => y.ids.length - x.ids.length || y.saving - x.saving)[0] || null;
    };

    for (;;) {
      // Earliest event next; alerts and clearances come before phone checks due at the same minute.
      const e = queue.filter(q => q.t <= now).sort((x, y) => x.t - y.t || (x.type === 'check') - (y.type === 'check'))[0];
      if (!e) break;
      queue.splice(queue.indexOf(e), 1);

      if (e.type === 'alert') {
        const jam = { id: e.id, links: placeLinks(e.place, e.way), level: e.level, who: e.who || 'all', start: e.t, end: e.t + e.mins };
        jams.push(jam);
        const rows = results[e.id] = [], onRoad = [];
        for (const { id, leaves, by } of PEOPLE) {
          const pl = plans[id], a = ahead(id, e.t), row = { id, kind: 'none', why: '' };
          rows.push(row);
          if (!applies(jam, by)) { row.why = jam.who === 'bike' ? 'Applies to bikes only' : 'Applies to cars only'; continue; }
          if (!a) { row.why = 'Already arrived'; continue; }
          if (a.caught === jam) { row.kind = 'road'; row.stuck = true; commit(id, a); continue; }
          const first = firstHit(a, jam);
          if (first < 0) {
            const has = f => pairs(pl.path).some(l => jam.links.has(f(l)));
            row.why = pairs(a.rest).some(l => jam.links.has(l)) ? 'Gets there after it clears' : has(l => l) ? 'Already past it'
              : has(l => l.split('>').reverse().join('>')) ? 'Going the other way' : 'Route doesn’t go there';
          } else if (a.pos.state === 'home') {
            row.kind = 'due';
            row.at = Math.max(e.t, leaves - LEAD);
            queue.push({ type: 'check', t: row.at, id, row, jam });
          } else {
            row.kind = 'road';
            onRoad.push({ id, a, first });
            commit(id, a);
          }
        }
        boards[e.id] = bestBoard(e.t, onRoad);
      } else if (e.type === 'check') {
        const { id, row, jam } = e;
        if (row.kind !== 'due') continue;
        const pl = plans[id], a = ahead(id, e.t);
        if (firstHit(a, jam) < 0) { Object.assign(row, { kind: 'none', why: 'Already sent a route that avoids it' }); continue; }
        const path = quickest(a.rest[0], a.rest.at(-1), a.start, jams, a.ctx), at = walk(path, a.start, jams, a.ctx);
        const stayEta = a.stay.at(-1), saving = stayEta - at.at(-1), delay = stayEta - pl.usualEta;
        const msg = { id, t: e.t, alert: jam.id, stayEta, usualEta: pl.usualEta };
        if (path.join() !== a.rest.join() && saving >= MIN_SAVING) {
          Object.assign(msg, { kind: 'reroute', eta: at.at(-1), saving, dir: directions(a.rest, path) });
          commit(id, a, path, at);
        } else {
          commit(id, a);
          if (delay < MIN_DELAY) { Object.assign(row, { kind: 'none', why: 'Delay is under ' + MIN_DELAY + ' min' }); continue; }
          Object.assign(msg, { kind: 'stay', eta: stayEta, saving: 0 });
        }
        msg.after = pl.path;
        messages.push(msg);
        Object.assign(row, msg);
      } else {
        const jam = jams.find(j => j.id === e.alert);
        if (!jam || jam.end <= e.t) continue;
        const wasIn = PEOPLE.map(p => ahead(p.id, e.t)?.caught === jam);
        jam.end = e.t;
        for (const row of results[e.alert]) if (row.kind === 'due') Object.assign(row, { kind: 'none', why: 'Cleared before they were due to leave' });
        const told = new Set(messages.filter(m => m.alert === e.alert).map(m => m.id));
        for (const { id } of PEOPLE) {
          const a = ahead(id, e.t, wasIn[id]);
          if (!a) continue;
          // Only someone still at home can be told the road is open again.
          if (told.has(id) && a.pos.state === 'home') {
            const path = quickest(a.rest[0], a.rest.at(-1), a.start, jams, a.ctx), at = walk(path, a.start, jams, a.ctx);
            const saving = a.stay.at(-1) - at.at(-1);
            if (path.join() !== a.rest.join() && saving >= 1) {
              commit(id, a, path, at);
              messages.push({ id, t: e.t, alert: e.alert, kind: 'clear', eta: at.at(-1), stayEta: a.stay.at(-1), saving, dir: directions(a.rest, path), after: path });
              continue;
            }
          }
          if (a.pos.state === 'driving' || told.has(id)) commit(id, a);
        }
      }
    }
    return { plans, jams, results, messages, boards };
  }

  // One real trip, checked before setting off. trip: { from, to, leaves, by }
  // kind: clear | small (affected, but not worth changing) | reroute | stay (delayed, and no other road is quicker)
  function advise(trip, events) {
    const cleared = id => Math.min(Infinity, ...events.filter(e => e.type === 'clear' && e.alert === id).map(e => e.t));
    const alerts = events.filter(e => e.type === 'alert');
    const jams = alerts.map(e => ({ event: e, links: placeLinks(e.place, e.way), level: e.level, who: e.who || 'all', start: e.t, end: Math.min(e.t + e.mins, cleared(e.id)) }));
    const ctx = { slow: SLOW[trip.by], by: trip.by }, usual = quickest(trip.from, trip.to, trip.leaves);
    const usualEta = walk(usual, trip.leaves).at(-1), stay = walk(usual, trip.leaves, jams, ctx), stayEta = stay.at(-1);
    const hit = (l, t) => jams.filter(j => applies(j, trip.by) && j.links.has(l) && t >= j.start && t < j.end);
    const hits = [...new Set(pairs(usual).flatMap((l, i) => hit(l, stay[i])))];
    const out = { kind: 'clear', usual, after: usual, usualEta, stayEta, eta: stayEta, hits: hits.map(j => j.event), jams };
    if (!hits.length) return out;
    const path = quickest(trip.from, trip.to, trip.leaves, jams, ctx), eta = walk(path, trip.leaves, jams, ctx).at(-1);
    if (path.join() !== usual.join() && stayEta - eta >= MIN_SAVING) return { ...out, kind: 'reroute', after: path, eta, saving: stayEta - eta, dir: directions(usual, path) };
    return { ...out, kind: stayEta - usualEta < MIN_DELAY ? 'small' : 'stay' };
  }

  // The alert both pages start with.
  const SAMPLE = [{ id: 1, t: T(8, 30), type: 'alert', place: 'r:' + links['mnd>bio'].i, way: 'ab', level: 'closed', mins: 60, who: 'all' }];

  const roadNames = path => pairs(path).map(l => links[l].name).filter((n, i, all) => n !== all[i - 1]);

  // The words on the phone, read before setting off. The full route is included because it has to be remembered.
  function wording(m, event) {
    const spot = placeName(event.place), closed = event.level === 'closed', to = event.who === 'bike' ? ' to bikes' : event.who === 'car' ? ' to cars' : '';
    const full = 'Full route: ' + roadNames(m.after).join(', ') + '.';
    if (m.kind === 'clear') return { title: spot + ' is open again', body: 'You can go back to your quicker route.', full, foot: 'Arrive about ' + clock(m.eta) };
    const title = spot + (closed ? ' is closed' + to : ' is slow');
    if (m.kind === 'stay') return {
      title, body: 'No other road is quicker today. Expect about ' + Math.round(m.eta - m.usualEta) + ' min extra on your usual route.', full,
      foot: 'Arrive about ' + clock(m.eta)
    };
    const d = m.dir;
    return {
      title,
      body: (d.turnAt === m.after[0] ? 'Set off on ' : 'At ' + node[d.turnAt].name + ', take ') + d.roads[0] + ' instead.' +
        (d.rejoin ? ' You rejoin your usual route at ' + node[d.rejoin].name + '.' : ''),
      full, foot: 'Arrive about ' + clock(m.eta) + ', not ' + clock(m.stayEta)
    };
  }

  const shape = l => DATA.stretches[l].line;   // [[lat, lon], ...] along the real road

  return { shape, NODES, ROADS, PEOPLE, node, links, quickest, walk, pairs, locate, placeLinks, placePath, placeName, readAlert, run, advise, SAMPLE, roadNames, wording, directions, clock, MIN_SAVING, MIN_DELAY, LEAD, BOARD_LEAD };
})();
if (typeof module !== 'undefined') module.exports = Engine;

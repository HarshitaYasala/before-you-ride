// Run with: node --test test.js
const test = require('node:test');
const assert = require('node:assert');
const E = require('./engine.js');

const roadId = (a, b) => 'r:' + E.links[a + '>' + b].i;
const alert = (o = {}) => ({ id: 1, t: 510, type: 'alert', place: roadId('mnd', 'bio'), way: 'both', level: 'closed', mins: 60, ...o });

test('every commuter has a sensible usual route', () => {
  for (const p of E.run([], 400).plans) {
    const mins = p.at.at(-1) - p.at[0];
    assert(mins > 3 && mins < 75, String(mins));
  }
});

const everyAlert = f => {
  for (const r of E.ROADS) for (const level of ['closed', 'slow']) for (const t of [480, 510, 540]) {
    const ev = alert({ place: 'r:' + r.i, level, t });
    f(ev, E.run([ev], 640));
  }
};

test('nobody is ever messaged after they set off', () => {
  everyAlert((ev, out) => out.messages.forEach(m => assert(m.t <= E.PEOPLE[m.id].leaves && m.t >= E.PEOPLE[m.id].leaves - E.LEAD)));
  for (const c of [512, 520, 535]) E.run([alert(), { t: c, type: 'clear', alert: 1 }], 640).messages.forEach(m => assert(m.t < E.PEOPLE[m.id].leaves));
});

test('only people whose remaining route hits the road count as affected', () => {
  everyAlert((ev, full) => {
    const t = ev.t, before = E.run([], t).plans, rows = E.run([ev], t).results[1], bad = E.placeLinks(ev.place);
    assert.equal(rows.length, E.PEOPLE.length);
    for (const row of rows) {
      const p = before[row.id], pos = E.locate(p, t), from = pos.state === 'home' ? 0 : pos.i + 1;
      const hits = pos.state !== 'arrived' && E.pairs(p.path.slice(from)).some((l, i) => bad.has(l) && p.at[from + i] < t + ev.mins);
      if (row.kind === 'none') assert(!hits || row.why.startsWith('Delay'), row.why);
      else assert(hits || row.stuck);
      if (row.kind === 'road') assert.equal(pos.state, 'driving');
    }
    assert(full.results[1].every(r => r.kind !== 'due'));
  });
});

test('people leaving later are told ten minutes before, not straight away', () => {
  const meena = t => E.run([alert()], t).results[1].find(r => E.PEOPLE[r.id].name === 'Meena').kind;
  assert.equal(meena(511), 'due');
  assert.equal(meena(519), 'due');
  assert.equal(meena(520), 'reroute');
});

test('a board only counts people already moving who can still turn off', () => {
  let found = 0;
  everyAlert((ev, out) => {
    const b = out.boards[1];
    if (!b) return;
    found++;
    const road = new Set(out.results[1].filter(r => r.kind === 'road' && !r.stuck).map(r => r.id));
    b.ids.forEach(id => { assert(road.has(id)); assert(E.PEOPLE[id].leaves <= ev.t); assert(out.plans[id].path.includes(b.node)); });
    assert(b.saving >= E.MIN_SAVING);
  });
  assert(found > 5);
});

test('small delays are not worth a message, and bikes get fewer slow-road alerts', () => {
  const n = { bike: 0, car: 0 }, all = { bike: 0, car: 0 };
  everyAlert((ev, out) => {
    out.messages.filter(m => m.kind === 'stay').forEach(m => assert(m.eta - m.usualEta >= E.MIN_DELAY));
    if (ev.level === 'slow') out.results[1].forEach(r => {
      const by = E.PEOPLE[r.id].by;
      if (['reroute', 'stay'].includes(r.kind)) n[by]++;
      if (r.kind !== 'road' && (r.kind !== 'none' || r.why.startsWith('Delay'))) all[by]++;
    });
  });
  assert(n.bike / all.bike < n.car / all.car, JSON.stringify({ n, all }));
});

test('a suggested route saves time and never loses the destination', () => {
  for (const r of E.ROADS) for (const level of ['closed', 'slow']) {
    const out = E.run([alert({ place: 'r:' + r.i, level })], 640);
    for (const m of out.messages) {
      assert.equal(m.after.at(-1), E.PEOPLE[m.id].to);
      assert.equal(m.after[0], E.PEOPLE[m.id].from);
      E.pairs(m.after).forEach(l => assert(E.links[l], l));
      if (m.kind === 'reroute') assert(m.saving >= E.MIN_SAVING);
      else assert(m.eta >= m.usualEta);
    }
  }
});

test('one-way alerts leave the other direction alone', () => {
  const r = E.run([alert({ way: 'ab' })], 510);
  assert(r.results[1].some(x => x.why === 'Going the other way'));
});

test('alerts later than the clock have not happened yet', () => {
  assert.equal(E.run([alert({ t: 520 })], 515).messages.length, 0);
});

test('clearing the road early only messages people it helps', () => {
  const r = E.run([alert(), { t: 512, type: 'clear', alert: 1 }], 512);
  const told = new Set(r.messages.filter(m => m.kind !== 'clear').map(m => m.id));
  const cleared = r.messages.filter(m => m.kind === 'clear');
  assert(cleared.length > 0);
  cleared.forEach(m => { assert(told.has(m.id)); assert(m.eta < m.stayEta); });
});

test('two alerts at once: a new route avoids both', () => {
  const a = alert({ mins: 90 }), b = alert({ id: 2, t: 512, place: roadId('gac', 'bio'), mins: 90 });
  const r = E.run([a, b], 600), bad = [a, b].map(e => [E.placeLinks(e.place), e.t + e.mins]);
  const moved = r.messages.filter(m => m.t >= 512 && m.kind === 'reroute');
  assert(moved.length > 0);
  for (const m of moved) E.pairs(m.after).forEach((l, i) => bad.forEach(([set, end]) => assert(!set.has(l) || r.plans[m.id].at[i] >= end)));
});

test('times along every plan always move forward', () => {
  for (const r of E.ROADS) for (const c of [515, 530]) {
    const out = E.run([alert({ place: 'r:' + r.i }), { t: c, type: 'clear', alert: 1 }], c);
    out.plans.forEach(p => p.at.forEach((t, i) => i && assert(t > p.at[i - 1])));
  }
});

test('reads plain-word alerts', () => {
  const read = s => E.readAlert(s, 510);
  assert.equal(read('Khajaguda closed for 1 hour').place, 'n:kha');
  assert.deepEqual(read('Road closed from Mindspace towards Biodiversity junction due to pipeline work for 1 hour.'),
    { place: roadId('mnd', 'bio'), way: 'ab', level: 'closed', mins: 60, who: 'all' });
  assert.deepEqual(read('Vehicle breakdown on Cable Bridge towards Inorbit. Slow movement, 40 minutes.'),
    { place: roadId('ino', 'r45'), way: 'ba', level: 'slow', mins: 40, who: 'all' });
  assert.deepEqual(read('Waterlogging at Gachibowli, traffic moving slowly till 10 am'),
    { place: 'n:gac', way: 'both', level: 'slow', mins: 90, who: 'all' });
  const detour = read('Shaikpet to Tolichowki blocked both sides. Please use Film Nagar road.');
  assert.equal(detour.place, roadId('sha', 'tol'));
  assert.equal(detour.way, 'both');
  assert.equal(read('Gachibowli to Shaikpet closed').place, 'p:gac-bio-kha-sha');
  assert.deepEqual(read('Wear a helmet'), { place: null, way: 'both', level: null, mins: null, who: 'all' });
});

test('a bikes-only closure alerts riders and leaves car drivers alone', () => {
  for (const r of E.ROADS) for (const who of ['bike', 'car']) {
    const place = 'r:' + r.i, base = E.run([], 640), only = E.run([alert({ place, who })], 640), everyone = E.run([alert({ place })], 640);
    for (const p of E.PEOPLE) {
      const row = only.results[1][p.id];
      if (p.by !== who) {
        assert.equal(row.kind, 'none');
        assert(!only.messages.some(m => m.id === p.id));
        assert.deepEqual(only.plans[p.id], base.plans[p.id]);
      } else if (everyone.results[1][p.id].kind === 'road') assert.equal(row.kind, 'road');
    }
  }
});

test('works out who an alert is for', () => {
  const who = s => { const a = E.readAlert(s, 510); return a.who + ' ' + a.level; };
  assert.equal(who('Two-wheelers not allowed on Durgam Cheruvu Cable Bridge tonight'), 'bike closed');
  assert.equal(who('Gachibowli flyover closed for 2 wheelers'), 'bike closed');
  assert.equal(who('Motorcycles are prohibited at Mindspace'), 'bike closed');
  assert.equal(who('Film Nagar Road closed to cars'), 'car closed');
  assert.equal(who('Film Nagar Road closed for all vehicles except two-wheelers'), 'car closed');
  assert.equal(who('Two-wheeler accident at Gachibowli, slow traffic'), 'all slow');
  assert.equal(who('Road closed at Mindspace after a bike accident'), 'all closed');
  assert.equal(who('Heavy vehicles not allowed at Gachibowli'), 'all null');
});

test('every stretch has a real distance and shape, both ways', () => {
  const metres = (p, q) => Math.hypot((p[0] - q[0]) * 110600, (p[1] - q[1]) * 106200);
  for (const l in E.links) {
    const [a, b] = l.split('>').map(id => [E.node[id].lat, E.node[id].lon]), line = E.shape(l);
    const drawn = line.slice(1).reduce((s, p, i) => s + metres(line[i], p), 0) / 1000, km = require('./roads-data.js').stretches[l].km;
    assert(metres(line[0], a) < 5 && metres(line.at(-1), b) < 5, l);
    assert(km >= metres(a, b) / 1000 * 0.98 && km < metres(a, b) / 1000 * 2.1, l + ' ' + km);
    assert(Math.abs(drawn - km) / km < 0.08, l + ' drawn ' + drawn + ' measured ' + km);
  }
});

// ---- Live traffic ----
const T = require('./traffic.js');
const flow = change => T.check('test-key', { get: T.sampleGet(change) });

test('normal traffic suggests nothing, and every road direction is read', async () => {
  const r = await flow({});
  assert.deepEqual(r, { read: Object.keys(E.links).length, total: Object.keys(E.links).length, slow: [] });
});

test('slow and closed roads are suggested, closed first', async () => {
  const road = l => 'r:' + E.links[l].i, r = await flow();
  assert.deepEqual(r.slow.map(s => [s.place, s.way, s.level]), [[road('sha>tol'), 'ab', 'closed'], [road('mnd>bio'), 'ab', 'slow'], [road('cyb>mad'), 'both', 'slow']]);
});

test('unsure readings, other roads and the opposite direction are ignored', async () => {
  const bad = { currentSpeed: 2 };
  assert.equal((await flow({ 'mnd>bio': { ...bad, confidence: 0.2 } })).slow.length, 0);
  const p = T.points().find(q => q.link === 'mnd>bio');
  const seg = (dLat, from, to) => ({ coordinates: { coordinate: [from, to].map(k => ({ latitude: p.lat + dLat + p.dir[1] * k / 110600, longitude: p.lon + p.dir[0] * k / 106200 })) } });
  assert.equal(T.matches(p, seg(0, -100, 100)), true);
  assert.equal(T.matches(p, seg(0, 100, -100)), false);
  assert.equal(T.matches({ ...p, lat: p.lat + 0.01 }, seg(0, -100, 100)), false);
  assert.equal(T.matches(p, {}), false);
});

test('a refused key stops the check, and no error shows the key', async () => {
  let calls = 0;
  await assert.rejects(T.check('secret-key', { get: async () => { calls++; return { ok: false, status: 403 }; } }), e => e.friendly && !/secret-key/.test(e.message));
  assert(calls <= 5);
  await assert.rejects(T.check('secret-key', { get: async url => { throw new Error('failed ' + url); } }), e => e.friendly && !/secret-key/.test(e.message));
});

// ---- One rider's own trip ----
test('trip advice is never worse than the usual way, for every trip', () => {
  const kinds = {};
  for (const place of [...E.ROADS.map(r => 'r:' + r.i), 'n:gac', 'n:cyb']) for (const level of ['closed', 'slow']) {
    const ev = [alert({ place, level, t: 510 })];
    for (const from of E.NODES) for (const to of E.NODES) {
      if (from === to) continue;
      const a = E.advise({ from: from.id, to: to.id, leaves: 515, by: 'bike' }, ev);
      kinds[a.kind] = (kinds[a.kind] || 0) + 1;
      assert(a.eta <= a.stayEta + 1e-9);
      if (a.kind === 'clear') { assert.equal(a.hits.length, 0); assert.equal(a.eta, a.usualEta); } else assert(a.hits.length);
      if (a.kind === 'reroute') assert(a.saving >= E.MIN_SAVING && a.after.join() !== a.usual.join());
      if (a.kind === 'small') assert(a.eta - a.usualEta < E.MIN_DELAY);
    }
  }
  for (const k of ['clear', 'small', 'reroute', 'stay']) assert(kinds[k] > 0, k);
});

test('trip advice respects time, vehicle and a road that reopened', () => {
  const kind = (t, ev) => E.advise({ from: 'cyb', to: 'sha', leaves: 515, by: 'bike', ...t }, ev).kind, s = E.SAMPLE;
  assert.equal(kind({}, s), 'reroute');
  assert.equal(kind({ leaves: 600 }, s), 'clear');
  assert.equal(kind({}, [{ ...s[0], who: 'car' }]), 'clear');
  assert.equal(kind({ by: 'car' }, [{ ...s[0], who: 'car' }]), 'reroute');
  assert.equal(kind({}, [...s, { type: 'clear', alert: 1, t: 512 }]), 'clear');
  assert.equal(kind({}, []), 'clear');
});

test('the newer places connect to everywhere and are understood in alerts', () => {
  const added = ['kuk', 'moo', 'err', 'amp', 'bal', 'idp', 'bow', 'beg', 'par', 'sec', 'mar', 'tar'];
  for (const a of added) for (const n of E.NODES) if (n.id !== a) for (const [from, to] of [[a, n.id], [n.id, a]]) {
    const trip = E.advise({ from, to, leaves: 510, by: 'bike' }, []);
    assert(trip.usual[0] === from && trip.usual.at(-1) === to && trip.eta > 510 && trip.eta < 640, from + '>' + to + ' ' + trip.eta);
  }
  const read = s => { const a = E.readAlert(s, 510); return [a.place, a.level]; };
  assert.deepEqual(read('Road closed at Marredpally for 1 hour'), ['n:mar', 'closed']);
  assert.deepEqual(read('Kukatpally slow traffic'), ['n:kuk', 'slow']);
  assert.deepEqual(read('Balanagar to IDPL road blocked, 2 hours'), ['r:' + E.links['bal>idp'].i, 'closed']);
  assert.deepEqual(read('Waterlogging from Paradise to Secunderabad'), ['r:' + E.links['par>sec'].i, 'slow']);
});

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
  assert.deepEqual(read('Road closed from Mindspace towards Biodiversity junction due to pipeline work for 1 hour.'),
    { place: roadId('mnd', 'bio'), way: 'ab', level: 'closed', mins: 60 });
  assert.deepEqual(read('Vehicle breakdown on Cable Bridge towards Inorbit. Slow movement, 40 minutes.'),
    { place: roadId('ino', 'r45'), way: 'ba', level: 'slow', mins: 40 });
  assert.deepEqual(read('Waterlogging at Gachibowli, traffic moving slowly till 10 am'),
    { place: 'n:gac', way: 'both', level: 'slow', mins: 90 });
  const detour = read('Shaikpet to Tolichowki blocked both sides. Please use Film Nagar road.');
  assert.equal(detour.place, roadId('sha', 'tol'));
  assert.equal(detour.way, 'both');
  assert.equal(read('Gachibowli to Shaikpet closed').place, 'p:gac-bio-sha');
  assert.deepEqual(read('Wear a helmet'), { place: null, way: 'both', level: null, mins: null });
});

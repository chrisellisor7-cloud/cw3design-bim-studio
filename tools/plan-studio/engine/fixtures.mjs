// The fixture layer: tubs, showers, toilets, vanities, kitchen counters and appliances, the washer
// and dryer, and the air handler. Fixtures are placed against walls, clear of every door's swing
// and approach, so the review can check that no door swings into a fixture. Sizes are common
// rough-in sizes in feet; front clearances follow the CRC/IRC bath minimums.

import { rect, overlaps, subtractIntervals, edges, dist, width, depth } from './geometry.mjs';

const BATH = {
  tub: { len: 5, deep: 2.5, clear: 2.5 },
  shower: { len: 5, deep: 3.5, clear: 2.5 },
  toilet: { len: 2.5, deep: 2.42, clear: 2 },
  vanity: { len: 2.5, deep: 1.75, clear: 2.5 },
  vanity2: { len: 5, deep: 1.83, clear: 2.5 },
  washerDryer: { len: 5.25, deep: 2.5, clear: 3 },
  airHandler: { len: 2.5, deep: 2.5, clear: 0 },
};
const PLAN = {
  bath: ['tub', 'toilet', 'vanity'],
  pbath: ['shower', 'vanity2', 'toilet'],
  laundry: ['washerDryer'],
  storage: ['airHandler'],
};

const inward = { front: [0, 1], back: [0, -1], left: [1, 0], right: [-1, 0] };

/** Strip of floor along a room edge from t0 to t1, `deep` into the room, starting `off` ft from the wall. */
function strip(e, t0, t1, deep, off = 0) {
  const [ix, iy] = inward[e.side];
  if (e.axis === 'h') {
    const a = e.at + iy * off;
    return rect(t0, a, t1, a + iy * deep);
  }
  const a = e.at + ix * off;
  return rect(a, t0, a + ix * deep, t1);
}

/** Wall runs of a room that can take a fixture: its edges minus openings and door openings. */
function wallRuns(room, plan) {
  const runs = [];
  for (const e of edges(room.rect)) {
    const cuts = [];
    for (const o of plan.opens) {
      if (!o.a || ![o.a, o.b].includes(room.name)) continue;
      if (o.seg.axis === e.axis && Math.abs(o.seg.at - e.at) < 1e-6) cuts.push(o.gap);
    }
    for (const d of plan.doors) {
      if (!d.rooms.includes(room.name)) continue;
      if (d.seg.axis === e.axis && Math.abs(d.seg.at - e.at) < 1e-6) cuts.push([d.c - d.w / 2, d.c + d.w / 2]);
    }
    for (const [from, to] of subtractIntervals(e.from, e.to, cuts)) {
      const exterior = (plan.runsByRoom[room.name] || []).some((q) => q.axis === e.axis && Math.abs(q.at - e.at) < 1e-6 && q.from < to - 1e-6 && from < q.to - 1e-6);
      runs.push({ ...e, from, to, exterior });
    }
  }
  return runs;
}

function placeOne(room, kind, size, runs, blocked, placed) {
  // A tub or shower spans the end wall it fits best; other fixtures take the longest walls first.
  const order = kind === 'tub' || kind === 'shower'
    ? [...runs].filter((r) => r.to - r.from >= size.len - 1e-6).sort((u, v) => (u.to - u.from) - (v.to - v.from))
    : runs;
  for (const run of order) {
    for (let s = run.from; s + size.len <= run.to + 1e-9; s += 0.25) {
      const body = strip(run, s, s + size.len, size.deep);
      if (!within(body, room.rect)) continue;
      const front = size.clear ? strip(run, s, s + size.len, size.clear, size.deep) : null;
      if (front && !within(front, room.rect)) continue;
      if (blocked.some((z) => overlaps(z, body))) continue;
      if (placed.some((f) => overlaps(f.rect, body) || (front && overlaps(f.rect, front)) || (f.front && overlaps(f.front, body)))) continue;
      return { room: room.name, kind, rect: body, front, wall: run };
    }
  }
  return null;
}

const within = (a, r) => a.x0 >= r.x0 - 1e-6 && a.x1 <= r.x1 + 1e-6 && a.y0 >= r.y0 - 1e-6 && a.y1 <= r.y1 + 1e-6;

export function placeFixtures(rooms, plan) {
  const fixtures = [];
  const problems = [];
  for (const room of rooms) {
    const blocked = plan.zones.filter((z) => z.room === room.name).map((z) => z.rect);
    const runs = wallRuns(room, plan).sort((u, v) => (v.to - v.from) - (u.to - u.from));
    if (room.type === 'kitchen') {
      const k = placeKitchen(room, runs, blocked);
      fixtures.push(...k.fixtures);
      if (k.problem) problems.push({ code: 'kitchen-fit', room: room.name, detail: k.problem });
      continue;
    }
    const list = PLAN[room.type];
    if (!list) continue;
    const placed = [];
    for (const kind of list) {
      const f = placeOne(room, kind, BATH[kind], runs, blocked, placed);
      if (f) placed.push(f);
      else problems.push({ code: 'fixture-fit', room: room.name, detail: `No wall in ${room.name} takes the ${kind} clear of the door swings and the other fixtures.` });
    }
    fixtures.push(...placed);
  }
  return { fixtures, problems };
}

/** Counters 2 ft deep along the kitchen walls, then fridge, sink and range on them. */
function placeKitchen(room, runs, blocked) {
  const pieces = [];
  const ordered = [...runs].sort((u, v) => (v.exterior - u.exterior) || ((v.to - v.from) - (u.to - u.from)));
  for (const run of ordered) {
    const strip2 = strip(run, run.from, run.to, 2);
    const cuts = [];
    for (const z of blocked) {
      if (!overlaps(z, strip2)) continue;
      cuts.push(run.axis === 'h' ? [z.x0, z.x1] : [z.y0, z.y1]);
    }
    for (const p of pieces) {
      if (!overlaps(p.rect, strip2)) continue;
      cuts.push(run.axis === 'h' ? [p.rect.x0, p.rect.x1] : [p.rect.y0, p.rect.y1]);
    }
    for (const [a, b] of subtractIntervals(run.from, run.to, cuts)) {
      if (b - a >= 2) pieces.push({ run, from: a, to: b, rect: strip(run, a, b, 2) });
    }
  }
  // An island parallel to the main wall counter, with a 42 in work aisle (NKBA) and at least
  // 36 in of walkway on its far side, when the kitchen is deep enough to take one.
  const main = pieces.filter((p) => p.run.exterior).sort((u, v) => (v.to - v.from) - (u.to - u.from))[0] || pieces[0];
  if (main) {
    const [ix, iy] = inward[main.run.side];
    const span = main.run.axis === 'h' ? depth(room.rect) : width(room.rect);
    const len = Math.min(8, main.to - main.from - 2);
    if (span >= 2 + 3.5 + 3 + 3 && len >= 4) {
      const mid = (main.from + main.to) / 2;
      const off0 = 2 + 3.5;
      const r = main.run.axis === 'h'
        ? rect(mid - len / 2, main.run.at + iy * off0, mid + len / 2, main.run.at + iy * (off0 + 3))
        : rect(main.run.at + ix * off0, mid - len / 2, main.run.at + ix * (off0 + 3), mid + len / 2);
      if (!blocked.some((z) => overlaps(z, r)) && !pieces.some((p) => overlaps(p.rect, r))) {
        pieces.push({ run: { ...main.run, at: main.run.at + (main.run.axis === 'h' ? iy : ix) * (off0 + 0.5) }, from: mid - len / 2, to: mid + len / 2, rect: r, island: true });
      }
    }
  }
  const fixtures = pieces.map((p) => ({ room: room.name, kind: p.island ? 'island' : 'counter', rect: p.rect, front: null, wall: p.run }));
  const frontage = pieces.reduce((s, p) => s + (p.to - p.from), 0);
  if (frontage < 12) return { fixtures, problem: `Only ${frontage.toFixed(1)} ft of counter fits along the kitchen walls; the layout needs at least 12 ft for the fridge, sink, range and landing space.` };
  // Station points stand 1 ft out from the wall (the middle of a wall counter), as the meal test
  // does; on an island they sit on its middle line.
  const pt = (p, t) => { const [ix, iy] = inward[p.run.side]; return p.run.axis === 'h' ? [t, p.run.at + iy] : [p.run.at + ix, t]; };
  const sinks = []; const ranges = []; const fridges = [];
  for (const p of pieces) {
    const len = p.to - p.from;
    if (len >= 3) sinks.push({ p, at: pt(p, (p.from + p.to) / 2), ext: p.run.exterior && !p.island });
    if (len >= 2.5) for (let t = p.from + 1.25; t <= p.to - 1.25 + 1e-9; t += 0.5) ranges.push({ p, at: pt(p, t) });
    if (len >= 3 && !p.island) { fridges.push({ p, at: pt(p, p.from + 1.5) }); fridges.push({ p, at: pt(p, p.to - 1.5) }); }
  }
  let best = null;
  for (const s of sinks) for (const r of ranges) for (const f of fridges) {
    if (r.p === s.p && Math.abs(dist(r.at, s.at)) < 4) continue;
    const a = dist(f.at, s.at); const b = dist(s.at, r.at); const c = dist(r.at, f.at);
    if (Math.min(a, b, c) < 4 || Math.max(a, b, c) > 9 || a + b + c > 26) continue;
    const score = (s.ext ? 0 : 10) + (a + b + c);
    if (!best || score < best.score) best = { score, sink: s.at, range: r.at, fridge: f.at, legs: [a, b, c] };
  }
  if (!best) return { fixtures, problem: 'No fridge, sink and range placement on the counters keeps every work triangle leg between 4 and 9 ft.' };
  fixtures.push({ room: room.name, kind: 'stations', sink: best.sink, range: best.range, fridge: best.fridge, legs: best.legs, frontage });
  return { fixtures, problem: null };
}

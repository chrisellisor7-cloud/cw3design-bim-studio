// Step 5, doors and windows, and the walls they sit in. Walls are centerlines and come from the
// room edges: every edge two rooms share is an interior wall unless the adjacency graph opens it,
// and every edge no other room touches is an exterior wall.

import { sharedEdge, exteriorRuns, subtractIntervals, overlaps, rect, depth, width, area } from './geometry.mjs';

export const HEAD = 6.833;       // door and window head height, ft (6'-10")
export const RETURN = 4 / 12;    // wall left beside a door so trim and the hinge fit (4 in)
export const APPROACH = 1.5;     // clear floor in front of a door on its pull side, ft
export const WALL = { exterior: 0.5, interior: 0.375, garage: 0.5 };

const isHouse = (r) => r.zone !== 'garage';

/** Which side of a wall line a room lies on: +1 when the room is at larger x or y. */
export function sideOf(seg, r) {
  return seg.axis === 'h' ? (r.y0 >= seg.at - 1e-6 ? 1 : -1) : (r.x0 >= seg.at - 1e-6 ? 1 : -1);
}

/** Rectangle of floor the door needs: the swing square on one side, the approach on the other. */
export function doorZones(d, byName) {
  const lo = d.c - d.w / 2;
  const hi = d.c + d.w / 2;
  const zones = [];
  const zoneOn = (room, deep) => {
    const r = byName[room].rect;
    const s = sideOf(d.seg, r);
    const a = d.seg.at;
    const z = d.seg.axis === 'h' ? rect(lo, a, hi, a + s * deep) : rect(a, lo, a + s * deep, hi);
    zones.push({ room, rect: z, kind: room === d.swingInto ? 'swing' : 'approach' });
  };
  for (const room of d.rooms) {
    if (room === 'outside') continue;
    zoneOn(room, room === d.swingInto ? d.w : APPROACH);
  }
  return zones;
}

function pairEdges(rooms) {
  const out = [];
  for (let i = 0; i < rooms.length; i++) {
    for (let j = i + 1; j < rooms.length; j++) {
      const seg = sharedEdge(rooms[i].rect, rooms[j].rect);
      if (seg) out.push({ a: rooms[i].name, b: rooms[j].name, seg });
    }
  }
  return out;
}

/**
 * Door centers along a wall, in the order they are tried. A door near a corner leaves the longest
 * stretch of unbroken wall for furniture and fixtures, so corner positions come first, on the
 * preferred end, unless `middle` is asked for.
 */
export function centersAlong(seg, w, ret = RETURN, prefer = 'lo') {
  const lo = seg.from + ret + w / 2;
  const hi = seg.to - ret - w / 2;
  if (hi < lo - 1e-9) return [];
  const cs = [];
  for (let c = lo; c <= hi + 1e-9; c += 0.25) cs.push(c);
  const mid0 = (seg.from + seg.to) / 2;
  if (mid0 >= lo - 1e-9 && mid0 <= hi + 1e-9) cs.push(mid0);
  if (!cs.length) cs.push(lo);
  if (prefer === 'middle') {
    const mid = (seg.from + seg.to) / 2;
    return cs.sort((p, q) => Math.abs(p - mid) - Math.abs(q - mid));
  }
  const key = (c) => Math.min(c - lo, hi - c) * 2 + ((prefer === 'lo' ? c - lo <= hi - c : hi - c <= c - lo) ? 0 : 1);
  return cs.sort((p, q) => key(p) - key(q));
}

export function buildOpenings(rooms, adjacency, options = {}) {
  const prefer = options.doorEnd || 'lo';
  const byName = Object.fromEntries(rooms.map((r) => [r.name, r]));
  const pairs = pairEdges(rooms);
  const pairOf = (a, b) => pairs.find((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a));
  const problems = [];
  const opens = [];
  const doors = [];
  // Floor reserved before any door: the stair landings (IRC R311.7.6).
  const takenZones = (options.reserve || []).map((z) => ({ ...z })); // { room, rect }

  // Openings first: they decide where walls are missing.
  for (const l of adjacency.filter((e) => e.kind === 'open')) {
    const p = pairOf(l.a, l.b);
    if (!p) {
      if (l.need === 'required') problems.push({ code: 'link-missing', link: l, detail: `${l.a} and ${l.b} do not touch, so they cannot share an opening.` });
      continue;
    }
    const w = l.width == null ? p.seg.len : Math.min(l.width, p.seg.len);
    const mid = (p.seg.from + p.seg.to) / 2;
    opens.push({ a: l.a, b: l.b, seg: p.seg, gap: [mid - w / 2, mid + w / 2], link: l });
  }

  // Interior doors, most constrained (shortest shared edge) first.
  const doorLinks = adjacency
    .filter((e) => e.kind === 'door')
    .map((l) => ({ l, p: pairOf(l.a, l.b) }))
    .sort((u, v) => (u.p ? u.p.seg.len : 0) - (v.p ? v.p.seg.len : 0));
  for (const { l, p } of doorLinks) {
    if (!p) {
      if (l.need === 'required') problems.push({ code: 'link-missing', link: l, detail: `${l.a} and ${l.b} do not touch, so there is no wall for their door.` });
      continue;
    }
    const cands = centersAlong(p.seg, l.width, RETURN, prefer);
    if (!cands.length) {
      problems.push({ code: 'door-no-room', link: l, detail: `The wall between ${l.a} and ${l.b} is ${(p.seg.len * 12).toFixed(0)} in, too short for a ${(l.width * 12).toFixed(0)} in door with 4 in returns.` });
      continue;
    }
    let chosen = null;
    for (const c of cands) {
      const d = { kind: 'door', rooms: [l.a, l.b], seg: p.seg, c, w: l.width, swingInto: l.swingInto, link: l };
      const zs = doorZones(d, byName);
      const clash = zs.some((z) => takenZones.some((t) => t.room === z.room && overlaps(t.rect, z.rect)));
      if (!clash) { chosen = { d, zs }; break; }
    }
    if (!chosen) {
      const c = cands[0];
      const d = { kind: 'door', rooms: [l.a, l.b], seg: p.seg, c, w: l.width, swingInto: l.swingInto, link: l };
      chosen = { d, zs: doorZones(d, byName) };
    }
    const { d, zs } = chosen;
    d.hingeAt = d.c - d.seg.from < d.seg.to - d.c ? 'lo' : 'hi';
    doors.push(d);
    takenZones.push(...zs);
  }

  // Walls.
  const walls = [];
  const addWall = (seg, from, to, rooms2, exterior, garage) => {
    walls.push({
      id: `W${walls.length + 1}`, axis: seg.axis, at: seg.at, from, to, rooms: rooms2, exterior, garage,
      thickness: exterior ? WALL.exterior : garage ? WALL.garage : WALL.interior,
    });
  };
  for (const p of pairs) {
    const gaps = opens.filter((o) => (o.a === p.a && o.b === p.b) || (o.a === p.b && o.b === p.a)).map((o) => o.gap);
    const garage = (byName[p.a].zone === 'garage') !== (byName[p.b].zone === 'garage');
    for (const [from, to] of subtractIntervals(p.seg.from, p.seg.to, gaps)) addWall(p.seg, from, to, [p.a, p.b], false, garage);
  }
  const runsByRoom = {};
  for (const r of rooms) {
    runsByRoom[r.name] = exteriorRuns(r.rect, rooms.map((q) => q.rect));
    for (const run of runsByRoom[r.name]) addWall(run, run.from, run.to, [r.name, 'outside'], true, false);
  }

  // Exterior doors.
  const extDoor = (roomName, side, w, kind, swingInto, prefer = 'middle') => {
    const runs = (runsByRoom[roomName] || []).filter((q) => q.side === side).sort((u, v) => (v.to - v.from) - (u.to - u.from));
    const run = runs[0];
    if (!run) return null;
    const seg = { axis: run.axis, at: run.at, from: run.from, to: run.to, len: run.to - run.from };
    const cands = centersAlong(seg, w, kind === 'garage' ? 1 : RETURN, prefer);
    if (!cands.length) return null;
    for (const c of cands) {
      const d = { kind, rooms: [roomName, 'outside'], seg, c, w, swingInto, exterior: true };
      const zs = kind === 'door' ? doorZones(d, byName) : [];
      if (!zs.some((z) => takenZones.some((t) => t.room === z.room && overlaps(t.rect, z.rect)))) {
        d.hingeAt = d.c - seg.from < seg.to - d.c ? 'lo' : 'hi';
        doors.push(d);
        takenZones.push(...zs);
        return d;
      }
    }
    return null;
  };
  if (byName.Entry && !extDoor('Entry', 'front', 3, 'door', 'Entry')) problems.push({ code: 'front-door', detail: 'The entry has no front wall for a 36 in front door.' });
  // The guest entry (Chris, 2026-12-02): the front door carries a glass lite so the foyer is lit by
  // day. Glass in a door is safety glazing (IRC R308.4.1), so it is tempered.
  for (const d of doors) if (d.exterior && d.rooms[0] === 'Entry' && d.kind === 'door') { d.lite = 'tempered glass lite'; d.tempered = true; }
  const living = byName.Living;
  // The patio slider sits toward the dining room, so the far end of the living room keeps a solid
  // TV wall with the seating in front of it and the walk to the patio passes behind the seating.
  const dining = byName.Dining;
  const towardDining = dining && (dining.rect.x0 + dining.rect.x1) / 2 < (living?.rect.x0 + living?.rect.x1) / 2 ? 'lo' : 'hi';
  if (living && !extDoor('Living', 'back', width(living.rect) >= 14 ? 8 : 6, 'slider', null, dining ? towardDining : 'middle')) {
    problems.push({ code: 'rear-door', detail: 'The living room has no back wall for a door to the patio.' });
  }
  if (byName.Garage && !extDoor('Garage', 'front', 16, 'garage', null)) problems.push({ code: 'garage-door', detail: 'The garage has no front wall wide enough for a 16 ft overhead door.' });

  // Windows.
  const repairs = [];
  const windows = placeWindows(rooms, runsByRoom, doors, repairs, options.fireplace ? fireplaceWall(living, runsByRoom, doors) : null);

  // Patio sliders are glazed doors: safety glass (IRC R308.4.1).
  for (const d of doors) if (d.kind === 'slider') d.tempered = true;
  // Every bath gets an exhaust fan ducted outside, 50 cfm intermittent (IRC M1505.4.4; CHOSEN even
  // where the window alone would meet R303.3).
  const fans = rooms.filter((r) => r.type === 'bath' || r.type === 'pbath' || r.type === 'laundry').map((r) => ({ room: r.name, cfm: 50, to: 'outside' }));
  return { walls, doors, opens, windows, zones: takenZones, runsByRoom, problems, fans, repairs };
}

// open: the share of the glass that opens for ventilation (IRC R303.1). Casements and awnings open
// nearly their whole sash; a two-panel slider opens one panel (CHOSEN typical frame allowances).
export const WINDOW = {
  egress: { w: 3, sill: 2, head: HEAD, op: 'casement', open: 0.85 },   // bedroom egress casement
  std: { w: 3, sill: 3, head: HEAD, op: 'casement', open: 0.85 },
  wide: { w: 4, sill: 3, head: HEAD, op: 'slider', open: 0.45 },
  sink: { w: 4, sill: 3.5, head: HEAD, op: 'slider', open: 0.45 },
  bath: { w: 2.5, sill: 4.5, head: HEAD, op: 'awning', open: 0.85 },
};
export const SLIDER_OPEN = 0.45; // a patio slider opens one of its two panels
// Glazing for IRC R303.1 is the glass, not the rough opening: frame and sash take about a fifth of
// a residential window or patio door (CHOSEN; the schedule and design review use the same share).
export const GLASS_SHARE = 0.8;
export const glassOf = (w, h) => w * h * GLASS_SHARE;
export const MAX_WINDOW = 8; // widest single window unit the generator draws, ft (CHOSEN)

/** Floor depth a window wall daylights, measured into the room. */
export const runDepth = (run, r) => (run.axis === 'h' ? depth(r) : width(r));

// Fireplace option (Chris 2026-12-02): the living room's longest outside wall with no door on it
// keeps 8 ft solid at its middle for a direct-vent fireplace with the TV above it. Windows may
// flank it where the wall is long enough.
export const FIREPLACE_WALL = 8;
function fireplaceWall(living, runsByRoom, doors) {
  if (!living) return null;
  const runs = (runsByRoom[living.name] || []).filter((q) => q.to - q.from >= FIREPLACE_WALL);
  const free = runs.filter((q) => !doors.some((d) => d.seg.axis === q.axis && Math.abs(d.seg.at - q.at) < 1e-6 && d.c + d.w / 2 > q.from && d.c - d.w / 2 < q.to));
  const run = (free.length ? free : runs).sort((u, v) => (v.to - v.from) - (u.to - u.from))[0];
  if (!run) return null;
  const mid = (run.from + run.to) / 2;
  return { room: living.name, run, span: [mid - FIREPLACE_WALL / 2, mid + FIREPLACE_WALL / 2] };
}

function placeWindows(rooms, runsByRoom, doors, repairs = [], hearth = null) {
  const out = [];
  const doorSpans = (run) => doors
    .filter((d) => d.seg.axis === run.axis && Math.abs(d.seg.at - run.at) < 1e-6)
    .map((d) => [d.c - d.w / 2 - 0.5, d.c + d.w / 2 + 0.5]);
  const used = new Map(); // run -> occupied intervals
  if (hearth) used.set(hearth.run, [hearth.span]);
  const tryPlace = (room, run, kind) => {
    const spec = WINDOW[kind];
    const busy = [...doorSpans(run), ...(used.get(run) || [])];
    const lo = run.from + 1.0 + spec.w / 2;
    const hi = run.to - 1.0 - spec.w / 2;
    if (hi < lo) return null;
    const mid = (run.from + run.to) / 2;
    const cands = [];
    for (let c = lo; c <= hi + 1e-9; c += 0.25) cands.push(c);
    cands.sort((p, q) => Math.abs(p - mid) - Math.abs(q - mid));
    for (const c of cands) {
      const span = [c - spec.w / 2, c + spec.w / 2];
      if (busy.some(([a, b]) => span[0] < b + 0.5 && a - 0.5 < span[1])) continue;
      const win = { kind: 'window', room: room.name, run, seg: { ...run, len: run.to - run.from }, c, w: spec.w, sill: spec.sill, head: spec.head, type: kind, op: spec.op, open: spec.open };
      win.tempered = temperedNeeded(win, doors, room);
      used.set(run, [...(used.get(run) || []), span]);
      out.push(win);
      return win;
    }
    return null;
  };
  for (const room of rooms) {
    if (room.zone === 'garage' || ['hall', 'storage', 'wic', 'pantry', 'entry', 'stair'].includes(room.type)) continue;
    const runs = (runsByRoom[room.name] || []).filter((q) => q.to - q.from >= 3);
    if (!runs.length) continue;
    const r = room.rect;
    // Daylight reach: windows on the wall that lights the room most deeply come first.
    runs.sort((u, v) => runDepth(u, r) - runDepth(v, r) || (v.to - v.from) - (u.to - u.from));
    if (room.type === 'bath' || room.type === 'pbath') { tryPlace(room, runs[0], 'bath'); continue; }
    if (room.type === 'laundry' || room.type === 'mudroom') { tryPlace(room, runs[0], 'std'); continue; }
    if (!room.habitable) continue;
    const need = 0.08 * area(r);
    const glazed = () => out.filter((w) => w.room === room.name).reduce((s, w) => s + glassOf(w.w, w.head - w.sill), 0)
      + doors.filter((d) => d.kind === 'slider' && d.rooms.includes(room.name)).reduce((s, d) => s + glassOf(d.w, HEAD), 0);
    const first = room.type === 'bed' || room.type === 'primary' ? 'egress' : room.type === 'kitchen' ? 'sink' : room.type === 'living' || room.type === 'dining' ? 'wide' : 'std';
    tryPlace(room, runs[0], first);
    // A room deeper than twice the head height gets a second window on another wall when it has one.
    if (runDepth(runs[0], r) > 2 * HEAD && runs[1]) tryPlace(room, runs[1], first === 'egress' ? 'std' : first);
    let guard = 0;
    while (glazed() < need && guard++ < 6) {
      const run = runs[guard % runs.length];
      if (!tryPlace(room, run, first === 'egress' ? 'std' : first)) {
        if (!runs.some((q) => tryPlace(room, q, 'std'))) break;
      }
    }
    // Still short of 8 percent glass: widen the room's windows 6 in at a time, keeping 12 in of wall
    // at each corner and clear of doors and other windows, up to MAX_WINDOW.
    if (glazed() < need - 1e-6) {
      const before = glazed();
      let grew = true;
      while (glazed() < need - 1e-6 && grew) {
        grew = false;
        const mine = out.filter((w) => w.room === room.name).sort((a, b) => a.w - b.w);
        for (const w of mine) {
          if (w.w + 0.5 > MAX_WINDOW + 1e-9) continue;
          const others = [...doorSpans(w.run), ...(used.get(w.run) || []).filter(([a, b]) => !(Math.abs(a - (w.c - w.w / 2)) < 1e-6 && Math.abs(b - (w.c + w.w / 2)) < 1e-6))];
          const nw = w.w + 0.5;
          // keep the centre if it fits, else slide up to 3 in either way
          const fit = [0, 0.25, -0.25].map((dc) => w.c + dc).find((c) => c - nw / 2 >= w.run.from + 1.0 - 1e-9 && c + nw / 2 <= w.run.to - 1.0 + 1e-9
            && !others.some(([a, b]) => c - nw / 2 < b + 0.5 && a - 0.5 < c + nw / 2));
          if (fit === undefined) continue;
          const spans = used.get(w.run) || [];
          const i = spans.findIndex(([a, b]) => Math.abs(a - (w.c - w.w / 2)) < 1e-6 && Math.abs(b - (w.c + w.w / 2)) < 1e-6);
          w.c = fit; w.w = nw;
          if (i >= 0) spans[i] = [w.c - w.w / 2, w.c + w.w / 2];
          w.tempered = temperedNeeded(w, doors, room);
          grew = true;
          break;
        }
      }
      if (glazed() > before + 1e-6) repairs.push({ what: `${room.name} windows widened to ${glazed().toFixed(1)} sf of glass`, why: `glass under 8 percent of the floor (${need.toFixed(1)} sf needed)`, code: 'IRC R303.1 (2023 ORSC)' });
    }
    // Code repair: when the sliders leave too little openable glass for IRC R303.1 (4 percent of
    // the floor), change them to casements, which open almost their whole sash.
    const mine = out.filter((w) => w.room === room.name);
    const opens = () => mine.reduce((s, w) => s + w.w * (w.head - w.sill) * w.open, 0)
      + doors.filter((d) => d.kind === 'slider' && d.rooms.includes(room.name)).reduce((s, d) => s + d.w * HEAD * SLIDER_OPEN, 0);
    for (const w of mine) {
      if (opens() >= 0.04 * area(r) - 1e-6) break;
      if (w.op !== 'slider') continue;
      w.op = 'casement'; w.open = WINDOW.std.open;
      repairs.push({ what: `${room.name} ${w.type} window changed from a slider to a casement pair`, why: 'openable glass under 4 percent of the floor', code: 'IRC R303.1 (2023 ORSC)' });
    }
  }
  return out;
}

/** IRC R308.4: glass within 24 in of a door edge, or in a wet area, is safety glass. */
function temperedNeeded(win, doors, room) {
  if ((room.type === 'bath' || room.type === 'pbath') && win.sill < 5) return true;
  const a = win.c - win.w / 2;
  const b = win.c + win.w / 2;
  for (const d of doors) {
    if (d.seg.axis !== win.seg.axis || Math.abs(d.seg.at - win.seg.at) > 1e-6) continue;
    const da = d.c - d.w / 2;
    const db = d.c + d.w / 2;
    const gap = Math.max(da - b, a - db, 0);
    if (gap <= 2) return true;
  }
  return false;
}

/**
 * Laundry sound treatment (Chris, 2026-12-02, statistical preference): the laundry's interior walls
 * get two layers of gypsum and cavity insulation, and its doors are solid core. Walls between the
 * house and the garage keep their fire separation whatever this adds.
 */
export function laundrySpec(rooms, plan) {
  const laundry = rooms.filter((r) => r.type === 'laundry').map((r) => r.name);
  for (const w of plan.walls) {
    if (!w.exterior && w.rooms.some((n) => laundry.includes(n))) w.assembly = 'sound: double 5/8 in gypsum, cavity insulation';
  }
  for (const d of plan.doors) {
    if (d.kind === 'door' && d.rooms.some((n) => laundry.includes(n))) d.core = 'solid';
  }
}

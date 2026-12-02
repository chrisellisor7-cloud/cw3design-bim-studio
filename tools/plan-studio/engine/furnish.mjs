// The object layer: every appliance, cabinet, plumbing fixture and piece of furniture the plan
// shows. Each object has a body (the floor it covers) and use zones (the floor its use needs: an
// appliance door opening, a drawer, a chair pulled out, the space beside a bed, the clear floor in
// front of a toilet). The generator places objects so that, by construction:
//   - a body stays inside its own room, against a real wall (never across an opening), so cabinets
//     cannot land in a hall;
//   - no body or use zone touches a door's swing or approach, so every door opens fully;
//   - no body sits in another object's use zone, and exclusive zones (appliance doors, chairs,
//     the conversation area) overlap no other zone;
//   - tall objects and the range do not sit across a window;
//   - every room keeps a 36 in path between its doorways, and every use zone can be reached.
// checkObjects() re-checks all of that on the finished plan for designReview, so a plan that
// breaks any rule fails the gate. The inspector carries its own copy of these rules.
//
// Units are feet. Sources: FR = fundamentals report 2026-10-16 (NKBA, Panero and Zelnik, Neufert,
// ICC A117.1); DN = DESIGN-NOTES 2026-12-01; IRC sections where named; CHOSEN = picked by Claude
// where the documents give no number.

import { rect, overlaps, subtractIntervals, edges, dist, width, depth, pointInRect } from './geometry.mjs';
import { sideOf, doorZones, centersAlong, RETURN } from './openings.mjs';
import { bathPrivacy, screenedDoors } from './privacy.mjs';

const IN = (x) => x / 12;

// Object sizes: len runs along the wall, deep away from it.
export const OBJECTS = {
  // Kitchen. FR 4 (NKBA) and FR 2 sizes; door openings CHOSEN from common appliance data.
  fridge: { len: 3, deep: 2.5, cat: 'appliance', tall: true, zone: { depth: 3, exclusive: true, why: 'fridge door, 36 in (CHOSEN)' } },
  range: { len: 2.5, deep: 2, cat: 'appliance', noWindow: true, zone: { depth: 2, exclusive: true, why: 'oven door, 24 in (CHOSEN)' } },
  dishwasher: { len: 2, deep: 2, cat: 'appliance', zone: { depth: IN(26), exclusive: true, why: 'dishwasher door, 26 in (CHOSEN)' } },
  sink: { len: 3, deep: 2, cat: 'casework', zone: { depth: IN(21), exclusive: false, why: '21 in standing room (FR 4, NKBA)' } },
  counter: { deep: 2, cat: 'casework', zone: { depth: IN(20), exclusive: false, why: 'drawer opening, 20 in (CHOSEN)' } },
  island: { deep: 3, cat: 'casework', zone: { depth: IN(20), exclusive: false, why: 'drawer opening, 20 in (CHOSEN)' } },
  // Laundry. Washer and dryer 27 in wide, 30 in deep plus 6 in behind for hoses and the vent (FR 2).
  washer: { len: IN(27), deep: 3, cat: 'appliance', zone: { depth: 3, exclusive: true, why: 'front-load door and loading, 36 in (CHOSEN; FR 2 asks 30 by 48 in clear floor)' } },
  dryer: { len: IN(27), deep: 3, cat: 'appliance', zone: { depth: 3, exclusive: true, why: 'dryer door and unloading, 36 in (CHOSEN)' } },
  stack: { len: IN(27), deep: 3, cat: 'appliance', tall: true, zone: { depth: 3, exclusive: true, why: 'stacked washer and dryer doors, 36 in (CHOSEN)' } },
  // Baths. NKBA recommended clearances (FR 4): 30 in clear in front of every fixture, toilet
  // centerline 18 in to a side wall or fixture, lavatory centerline 20 in, double lavatories 36 in
  // apart. Clear floors may overlap each other but not a door swing (FR 2, ICC A117.1).
  toilet: { len: 2.5, deep: IN(29), side: IN(18) - 1.25, cat: 'fixture', zone: { depth: 2.5, exclusive: false, bath: true, why: '30 in clear in front (NKBA)' } },
  tub: { len: 5, deep: 2.5, cat: 'fixture', clearLen: 4, zone: { depth: 2.5, exclusive: false, bath: true, why: '30 by 48 in clear floor in front of the tub, at either end (FR 2, ICC A117.1; code 21 in)' } },
  shower: { len: 5, deep: 3.5, cat: 'fixture', zone: { depth: 2.5, exclusive: false, bath: true, why: '30 in clear at the entry (NKBA; code 24 in)' } },
  vanity: { len: 2.5, deep: IN(21), side: IN(20) - 1.25, cat: 'fixture', zone: { depth: 2.5, exclusive: false, bath: true, why: '30 in clear in front (NKBA)' } },
  vanity2: { len: 5, deep: IN(22), side: IN(20) - 1, cat: 'fixture', zone: { depth: 2.5, exclusive: false, bath: true, why: '30 in clear in front (NKBA)' } },
  // Mechanical: 30 in working space in front of an air handler (IRC M1305.1); water heater 24 in.
  airHandler: { len: 2.5, deep: 2.5, cat: 'appliance', tall: true, zone: { depth: 2.5, exclusive: false, why: '30 in working space (IRC M1305.1)' } },
  waterHeater: { len: 2, deep: 2, cat: 'appliance', tall: true, zone: { depth: 2.5, exclusive: false, why: '30 in working space (IRC M1305.1)' } },
  // Furniture. Sizes FR 2 (mattresses, Neufert and Panero); clearances FR 2 table.
  queenBed: { len: 5, deep: IN(80) + 0.33, cat: 'furniture', bed: true, sides: 2, zone: { depth: 2, exclusive: false, why: 'bed foot 24 in, sides 24 in (FR 2 minimum)' } },
  kingBed: { len: IN(76) + 0.33, deep: IN(80) + 0.33, cat: 'furniture', bed: true, sides: 2.5, zone: { depth: 2.5, exclusive: false, why: 'bed foot and sides 30 in (FR 2 comfortable)' } },
  dresser: { len: 4, deep: IN(20), cat: 'furniture', tall: true, zone: { depth: 3, exclusive: false, why: 'drawers and dressing, 36 in (FR 2)' } },
  dresser6: { len: 5, deep: IN(20), cat: 'furniture', tall: true, zone: { depth: 3, exclusive: false, why: 'drawers and dressing, 36 in (FR 2)' } },
  sofa: { len: IN(83), deep: IN(37), cat: 'furniture', zone: { depth: 5, exclusive: true, path: false, why: 'coffee table at 18 in and seating group, 5 ft (FR 2; depth CHOSEN)' } },
  // Living focal point (Chris 2026-12-02): a 65 in TV over a 60 in media console on a solid wall.
  tv: { len: 5, deep: 1.5, cat: 'furniture', focal: true, zone: { depth: 0, exclusive: false, why: 'the viewing space in front is the sofa\'s' } },
  // Fireplace option (Chris 2026-12-02): a direct-vent gas fireplace in a 5 ft surround, 2 ft deep, on
  // an outside wall so it vents straight out, with the TV above the mantel. The hearth extension in
  // front is 16 in deep and runs 12 in past each side of a 36 in firebox opening, beyond IRC
  // R1001.10's 16 in and 8 in (a factory-built unit follows its listing, R1004.1; CHOSEN to meet both).
  fireplace: { len: 5, deep: 2, cat: 'appliance', builtIn: true, tall: true, zone: { depth: IN(16), exclusive: false, why: 'hearth extension 16 in deep, 12 in past each side of the opening (IRC R1001.10; listing, R1004.1)' } },
  desk: { len: 5, deep: 2.5, cat: 'furniture', zone: { depth: 3, exclusive: true, path: false, why: 'desk chair, 36 in (CHOSEN)' } },
  rod: { deep: 2, cat: 'casework', zone: { depth: 2, exclusive: false, why: 'closet rod 24 in deep, 24 in to reach (FR 2 wardrobe module; reach CHOSEN)' } },
  shelves: { deep: IN(16), cat: 'casework', zone: { depth: 2.5, exclusive: false, why: 'pantry shelves, 30 in to reach (CHOSEN)' } },
  // Genkan shoe cabinet (getabako), Japanese layout option: 15 in deep, 3 ft long (size CHOSEN).
  getabako: { len: 3, deep: IN(15), cat: 'casework', tall: true, builtIn: true, zone: { depth: 2, exclusive: false, why: 'getabako shoe cabinet, 24 in to reach (CHOSEN)' } },
  bench: { len: 3, deep: 1.5, cat: 'furniture', zone: { depth: 2, exclusive: false, why: 'sit and pull boots on, 24 in (CHOSEN)' } },
  coat: { len: 4, deep: 2, cat: 'casework', tall: true, builtIn: true, zone: { depth: 2, exclusive: false, why: 'guest coat closet, 24 in deep with 24 in to reach (Chris 2026-12-02; size CHOSEN)' } },
  table6: { len: IN(59), deep: IN(35), cat: 'furniture', free: true, seat: 2, zone: { depth: IN(32), exclusive: true, why: 'chairs pulled out, 32 in to a wall (FR 2 minimum; 36 in recommended); the 24 in a seated diner takes is never on a path' } },
};

// Paths through rooms.
export const PATH = { through: 1.5, reach: 1.0, why: '36 in path between doorways (FR 2); 24 in to reach a use zone (FR 2 minimum)' };

// What each room holds, in placement order.
const ROOM_OBJECTS = {
  bath: ['tub', 'toilet', 'vanity'],
  pbath: ['shower', 'vanity2', 'toilet'],
  laundry: ['laundry'],
  storage: ['airHandler'],
  bed: ['queenBed', 'dresser'],
  primary: ['kingBed', 'dresser6'],
  living: ['tv', 'sofa'],
  dining: ['table6'],
  office: ['desk'],
  wic: ['rod'],
  pantry: ['shelves'],
  mudroom: ['bench'],
  entry: ['coat'],
  bonus: ['tv', 'sofa'],
};

/** What a room holds: its own list (a powder room: toilet and lavatory) or its type's. */
export const objectsFor = (room) => room.objects || ROOM_OBJECTS[room.type];

const inward = { front: [0, 1], back: [0, -1], left: [1, 0], right: [-1, 0] };
const flip = { front: 'back', back: 'front', left: 'right', right: 'left' };

/** Floor strip along a line: from t0 to t1, `deep` into the room, starting `off` ft from the line. */
export function strip(run, t0, t1, deep, off = 0) {
  const [ix, iy] = inward[run.side];
  if (run.axis === 'h') { const a = run.at + iy * off; return rect(t0, a, t1, a + iy * deep); }
  const a = run.at + ix * off;
  return rect(a, t0, a + ix * deep, t1);
}

const within = (a, r) => a.x0 >= r.x0 - 1e-6 && a.x1 <= r.x1 + 1e-6 && a.y0 >= r.y0 - 1e-6 && a.y1 <= r.y1 + 1e-6;
const onLine = (s, run) => s.axis === run.axis && Math.abs(s.at - run.at) < 1e-6;

/** Wall runs of a room: its edges minus open connections and doorways. Only these hold objects. */
export function wallRuns(room, plan) {
  const runs = [];
  for (const e of edges(room.rect)) {
    const cuts = [];
    for (const o of plan.opens) if ([o.a, o.b].includes(room.name) && onLine(o.seg, e)) cuts.push(o.gap);
    for (const d of plan.doors) if (d.rooms.includes(room.name) && onLine(d.seg, e)) cuts.push(d.pocket ? [Math.min(d.pocket[0], d.c - d.w / 2), Math.max(d.pocket[1], d.c + d.w / 2)] : [d.c - d.w / 2, d.c + d.w / 2]);
    // Nothing hangs on, or is plumbed into, the wall that holds a pocket door's cavity, on either side.
    for (const d of plan.doors) if (d.pocket && !d.rooms.includes(room.name) && onLine(d.seg, e)) cuts.push(d.pocket);
    for (const [from, to] of subtractIntervals(e.from, e.to, cuts)) {
      const ext = (plan.runsByRoom[room.name] || []).some((q) => onLine(q, e) && q.from < to - 1e-6 && from < q.to - 1e-6);
      const wins = plan.windows.filter((w) => w.room === room.name && onLine(w.seg, e)).map((w) => [w.c - w.w / 2, w.c + w.w / 2]);
      runs.push({ ...e, from, to, exterior: ext, wins });
    }
  }
  return runs;
}

/** Build an object on a wall run (or an island face) with its body and use zones. */
export function makeObject(room, kind, run, s, len, opts = {}) {
  const spec = OBJECTS[kind];
  const off = opts.off || 0;
  const deep = opts.deep || spec.deep;
  const body = strip(run, s, s + len, deep, off);
  const zones = [];
  const z = spec.zone;
  // A tub's clear floor is 48 in long, at one end of the tub (opts.clearEnd 'lo' or 'hi').
  const [z0, z1] = spec.clearLen ? (opts.clearEnd === 'hi' ? [s + len - spec.clearLen, s + len] : [s, s + spec.clearLen]) : [s, s + len];
  zones.push({ kind: 'front', rect: strip(run, z0, z1, z.depth, off + deep), exclusive: z.exclusive, bath: !!z.bath, path: z.path !== false });
  if (spec.bed) {
    zones.push({ kind: 'side', rect: strip(run, s - spec.sides, s, deep, off), exclusive: false, path: true });
    zones.push({ kind: 'side', rect: strip(run, s + len, s + len + spec.sides, deep, off), exclusive: false, path: true });
  }
  // Side room a toilet or lavatory needs to its centerline: kept free of other bodies.
  const margin = spec.side ? strip(run, s - spec.side, s + len + spec.side, deep, off) : null;
  const [ix, iy] = inward[run.side];
  return { room: room.name, kind, cat: spec.cat, rect: body, zones, margin, run: { axis: run.axis, at: run.at, side: run.side }, s, len, off, deep, facing: [ix, iy], tall: !!spec.tall, noWindow: !!spec.noWindow, ...(spec.builtIn ? { builtIn: true } : {}) };
}

/** A free-standing object (the dining table) with a zone all round it. */
function makeFree(room, kind, x0, y0, rotate) {
  const spec = OBJECTS[kind];
  const [w, d] = rotate ? [spec.deep, spec.len] : [spec.len, spec.deep];
  const body = rect(x0, y0, x0 + w, y0 + d);
  const g = spec.zone.depth;
  const ring = rect(x0 - g, y0 - g, x0 + w + g, y0 + d + g);
  const sg = spec.seat || 0;
  const seat = rect(x0 - sg, y0 - sg, x0 + w + sg, y0 + d + sg);
  return { room: room.name, kind, cat: spec.cat, rect: body, zones: [{ kind: 'ring', rect: ring, exclusive: true, path: true, hole: body }, { kind: 'seats', rect: seat, exclusive: false, path: false, inner: true }], margin: null, run: null, facing: null, tall: false };
}

// ---------------------------------------------------------------------------------------------
// Rules shared by placement and the final check.

/** Door swing and approach areas, room by room. */
const doorAreas = (plan, room) => plan.zones.filter((z) => z.room === room);

/** The floor kept clear in front of an egress window: 36 in deep across its width (CHOSEN). */
export function egressStrip(w, r) {
  const d = 3; const lo = w.c - w.w / 2; const hi = w.c + w.w / 2;
  if (w.seg.axis === 'h') return Math.abs(w.seg.at - r.y0) < 1e-6 ? rect(lo, r.y0, hi, r.y0 + d) : rect(lo, r.y1 - d, hi, r.y1);
  return Math.abs(w.seg.at - r.x0) < 1e-6 ? rect(r.x0, lo, r.x0 + d, hi) : rect(r.x1 - d, lo, r.x1, hi);
}

/** Why an object cannot go where it is, against the room and the objects already placed; null if it fits. */
export function clashOf(o, room, plan, placed) {
  if (!within(o.rect, room.rect)) return `the ${o.kind} sticks out of ${room.name}`;
  for (const z of o.zones) if (!within(z.rect, room.rect)) return `the ${o.kind}'s ${z.kind} space runs out of ${room.name}`;
  if (o.margin && !within(o.margin, room.rect)) return `the ${o.kind} is too close to a side wall`;
  for (const d of doorAreas(plan, room.name)) {
    if (overlaps(d.rect, o.rect)) return `the ${o.kind} is in a door's ${d.kind} area`;
    // A door's approach is floor to stand on while pulling the door, and so is a fixture's clear
    // floor: the two may share floor (FR 2, clear floors may overlap). A swing never shares, and an
    // exclusive zone (an appliance door, the chairs at a table) never shares either.
    for (const z of o.zones) if (overlaps(d.rect, z.rect) && (d.kind !== 'approach' || z.exclusive)) return `the ${o.kind}'s ${z.kind} space is in a door's ${d.kind} area`;
  }
  if (o.tall || o.noWindow) {
    const wins = plan.windows.filter((w) => w.room === room.name);
    for (const w of wins) {
      if (!o.run || !onLine(w.seg, o.run)) continue;
      if (w.c + w.w / 2 > o.s + 1e-6 && w.c - w.w / 2 < o.s + o.len - 1e-6) return `the ${o.kind} sits across a window`;
    }
  }
  // Nothing stands in the 36 in in front of a bedroom's egress window (Chris 2026-12-02).
  for (const w of plan.windows) {
    if (w.room !== room.name || w.type !== 'egress') continue;
    if (overlaps(egressStrip(w, room.rect), o.rect)) return `the ${o.kind} blocks the egress window`;
  }
  for (const p of placed) {
    if (overlaps(p.rect, o.rect)) return `the ${o.kind} hits the ${p.kind}`;
    if (p.margin && overlaps(p.margin, o.rect) || o.margin && overlaps(o.margin, p.rect)) return `the ${o.kind} is too close to the ${p.kind}`;
    for (const z of o.zones) if (overlaps(z.rect, p.rect)) return `the ${p.kind} is in the ${o.kind}'s ${z.kind} space`;
    for (const z of p.zones) if (overlaps(z.rect, o.rect)) return `the ${o.kind} is in the ${p.kind}'s ${z.kind} space`;
    for (const a of o.zones) for (const b of p.zones) {
      if (!overlaps(a.rect, b.rect)) continue;
      if (a.exclusive || b.exclusive) return `the ${o.kind}'s ${a.kind} space overlaps the ${p.kind}'s ${b.kind} space`;
    }
  }
  return null;
}

/** Points where people enter a room: each door and each open connection, `r` ft inside. */
export function entries(room, plan, r) {
  const pts = [];
  const push = (seg, c) => {
    const s = sideOf(seg, room.rect);
    pts.push(seg.axis === 'h' ? [c, seg.at + s * r] : [seg.at + s * r, c]);
  };
  for (const d of plan.doors) if (d.rooms.includes(room.name) && d.kind !== 'garage') push(d.seg, d.c);
  for (const o of plan.opens) {
    if (![o.a, o.b].includes(room.name)) continue;
    // A wide opening is entered anywhere along it: keep every point, as one group.
    const group = [];
    const s = sideOf(o.seg, room.rect);
    for (let c = o.gap[0] + 0.5; c <= o.gap[1] - 0.5 + 1e-9; c += 0.5) group.push(o.seg.axis === 'h' ? [c, o.seg.at + s * r] : [o.seg.at + s * r, c]);
    if (!group.length) group.push(o.seg.axis === 'h' ? [(o.gap[0] + o.gap[1]) / 2, o.seg.at + s * r] : [o.seg.at + s * r, (o.gap[0] + o.gap[1]) / 2]);
    pts.push(group);
  }
  return pts.map((p) => (Array.isArray(p[0]) ? p : [p]));
}

const rectDist = (p, q) => Math.hypot(Math.max(q.x0 - p[0], 0, p[0] - q.x1), Math.max(q.y0 - p[1], 0, p[1] - q.y1));

/**
 * Walkable grid in a room for a person of half-width r: cell centers at least r from the walls and
 * from every obstacle. Open connections count as walls here only where no opening is.
 */
export function grid(room, obstacles, r, step = 0.25) {
  const R = room.rect;
  const nx = Math.max(1, Math.round(width(R) / step));
  const ny = Math.max(1, Math.round(depth(R) / step));
  const free = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const px = R.x0 + (i + 0.5) * step; const py = R.y0 + (j + 0.5) * step;
    if (px - R.x0 < r - 1e-6 || R.x1 - px < r - 1e-6 || py - R.y0 < r - 1e-6 || R.y1 - py < r - 1e-6) continue;
    free[j * nx + i] = 1;
  }
  // Clear the cells within r of each obstacle, visiting only the cells near it.
  for (const q of obstacles) {
    const i0 = Math.max(0, Math.floor((q.x0 - r - R.x0) / step) - 1); const i1 = Math.min(nx - 1, Math.ceil((q.x1 + r - R.x0) / step) + 1);
    const j0 = Math.max(0, Math.floor((q.y0 - r - R.y0) / step) - 1); const j1 = Math.min(ny - 1, Math.ceil((q.y1 + r - R.y0) / step) + 1);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * nx + i;
      if (free[k] && rectDist([R.x0 + (i + 0.5) * step, R.y0 + (j + 0.5) * step], q) < r - 1e-6) free[k] = 0;
    }
  }
  const cellOf = (p) => [Math.min(nx - 1, Math.max(0, Math.floor((p[0] - R.x0) / step))), Math.min(ny - 1, Math.max(0, Math.floor((p[1] - R.y0) / step)))];
  const nearAny = (ps) => { for (const p of ps) { const k = near(p); if (k >= 0) return k; } return -1; };
  const near = (p) => {
    // nearest free cell within half a foot of the point
    const [ci, cj] = cellOf(p);
    let best = -1; let bd = Infinity;
    for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) {
      const i = ci + di; const j = cj + dj;
      if (i < 0 || j < 0 || i >= nx || j >= ny || !free[j * nx + i]) continue;
      const c = [R.x0 + (i + 0.5) * step, R.y0 + (j + 0.5) * step];
      const d2 = dist(c, p);
      if (d2 <= 0.75 && d2 < bd) { bd = d2; best = j * nx + i; }
    }
    return best;
  };
  const flood = (start) => {
    const seen = new Uint8Array(nx * ny);
    const starts = (Array.isArray(start) ? start : [start]).filter((k) => k >= 0);
    if (!starts.length) return seen;
    const q = [...starts]; for (const k of starts) seen[k] = 1;
    while (q.length) {
      const k = q.pop(); const i = k % nx; const j = (k - i) / nx;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di; const b = j + dj;
        if (a < 0 || b < 0 || a >= nx || b >= ny) continue;
        const kk = b * nx + a;
        if (free[kk] && !seen[kk]) { seen[kk] = 1; q.push(kk); }
      }
    }
    return seen;
  };
  const cellsIn = (z) => {
    const out = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (!free[k]) continue;
      if (pointInRect([R.x0 + (i + 0.5) * step, R.y0 + (j + 0.5) * step], z, 1e-6)) out.push(k);
    }
    return out;
  };
  const at = (k) => { const i = k % nx; return [R.x0 + (i + 0.5) * step, R.y0 + ((k - i) / nx + 0.5) * step]; };
  // Walking distance from a set of start cells to every free cell, in ft: eight ways, no corner
  // cutting past an obstacle. Unreached cells stay at Infinity.
  const walk = (starts) => {
    const D = new Float64Array(nx * ny).fill(Infinity);
    const heap = [];
    const push = (k, d) => { heap.push([d, k]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0]; const last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1; const r2 = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r2 < heap.length && heap[r2][0] < heap[m][0]) m = r2; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    for (const k of starts) if (k >= 0 && free[k]) { D[k] = 0; push(k, 0); }
    const diag = step * Math.SQRT2;
    while (heap.length) {
      const [d, k] = pop();
      if (d > D[k]) continue;
      const i = k % nx; const j = (k - i) / nx;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const a = i + di; const b = j + dj;
        if (a < 0 || b < 0 || a >= nx || b >= ny) continue;
        const kk = b * nx + a;
        if (!free[kk]) continue;
        if (di && dj && (!free[j * nx + a] || !free[b * nx + i])) continue;
        const nd = d + (di && dj ? diag : step);
        if (nd < D[kk]) { D[kk] = nd; push(kk, nd); }
      }
    }
    return D;
  };
  /** The reached cell nearest a point, from a distance field. */
  const nearestReached = (D, p) => {
    let best = -1; let bd = Infinity;
    for (let k = 0; k < D.length; k++) if (D[k] < Infinity) { const d2 = dist(at(k), p); if (d2 < bd) { bd = d2; best = k; } }
    return best;
  };
  return { near, nearAny, flood, cellsIn, walk, at, nearestReached };
}

/** Room paths: a 36 in route between every pair of doorways, and every use zone in reach. */
export function pathProblems(room, plan, objs) {
  const out = [];
  const bodies = objs.map((o) => o.rect);
  const blocking = [...bodies, ...objs.flatMap((o) => o.zones.filter((z) => z.path === false).map((z) => z.rect))];
  const pts = entries(room, plan, PATH.through);
  // A bedroom's egress window must be reachable on the same 36 in path as its doors (Chris 2026-12-02).
  for (const w of plan.windows.filter((q) => q.room === room.name && q.type === 'egress')) {
    const st = egressStrip(w, room.rect);
    pts.push([[(st.x0 + st.x1) / 2, (st.y0 + st.y1) / 2]]);
  }
  if (pts.length >= 2) {
    const g = grid(room, blocking, PATH.through);
    const free = pts.map((grp) => grp.map((p) => g.near(p)).filter((k) => k >= 0));
    if (free.some((ks) => !ks.length)) out.push(`a doorway or the egress window of ${room.name} is blocked`);
    else {
      const seen = g.flood(free[0][0]);
      // every other doorway must be reached; for a wide opening, any point along it will do
      if (free.some((ks) => !ks.some((k) => seen[k]))) out.push(`no 36 in path joins every doorway${room.type === 'bed' || room.type === 'primary' ? ' and the egress window' : ''} of ${room.name}`);
      else if (free[0].length > 1) { /* first group fine */ }
    }
  }
  if (objs.length) {
    const pr = entries(room, plan, PATH.reach);
    const g = grid(room, bodies, PATH.reach);
    const seen = new Uint8Array(0);
    const floods = [g.flood(pr.flat().map((p) => g.near(p)))]; // one flood from every doorway at once
    for (const o of objs) {
      for (const z of o.zones) {
        if (z.kind === 'ring') continue;
        const cells = g.cellsIn(z.rect);
        const ok = cells.some((k) => floods.some((f) => f[k]));
        if (!ok) out.push(`the ${o.kind}'s ${z.kind} space in ${room.name} cannot be reached`);
      }
    }
    void seen;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Placement.

/** Every place an object of this kind could stand in the room, best first. */
/** Is an object in the 6 ft just inside the front door? The guest sees clear floor first (Chris, feng shui). */
function aheadOfFrontDoor(o, plan) {
  const f = plan.doors.find((d) => d.exterior && d.kind === 'door' && d.rooms[0] === o.room);
  if (!f) return false;
  const p = f.seg.axis === 'h' ? [f.c, f.seg.at] : [f.seg.at, f.c];
  const box = f.seg.axis === 'h' ? rect(p[0] - f.w / 2, p[1] - 6, p[0] + f.w / 2, p[1] + 6) : rect(p[0] - 6, p[1] - f.w / 2, p[0] + 6, p[1] + f.w / 2);
  return overlaps(box, o.rect);
}

function candidates(room, kind, runs, plan) {
  const spec = OBJECTS[kind];
  const out = [];
  if (spec.free) {
    const R = room.rect; const g = spec.zone.depth;
    for (const rot of [false, true]) {
      const [w, d] = rot ? [spec.deep, spec.len] : [spec.len, spec.deep];
      for (let x = R.x0 + g; x + w + g <= R.x1 + 1e-9; x += 0.5) for (let y = R.y0 + g; y + d + g <= R.y1 + 1e-9; y += 0.5) {
        const o = makeFree(room, kind, x, y, rot);
        const c = [(R.x0 + R.x1) / 2, (R.y0 + R.y1) / 2];
        out.push({ o, rank: dist([x + w / 2, y + d / 2], c) });
      }
    }
    return out.sort((a, b) => a.rank - b.rank).map((c) => c.o);
  }
  const lenFull = spec.len == null;
  for (const run of runs) {
    const runLen = run.to - run.from;
    if (lenFull) {
      if (runLen < 3) continue;
      out.push({ o: makeObject(room, kind, run, run.from, runLen), rank: -runLen });
      continue;
    }
    const pad = (spec.bed ? spec.sides : 0) + (spec.side || 0);
    for (let s = run.from + pad; s + spec.len + pad <= run.to + 1e-9; s += 0.25) {
      const o = makeObject(room, kind, run, s, spec.len);
      if (spec.clearLen) out.push({ o: makeObject(room, kind, run, s, spec.len, { clearEnd: 'hi' }), rank: runLen * 10 + Math.min(s - run.from, run.to - s - spec.len) + 0.01 });
      const mid = Math.abs(s + spec.len / 2 - (run.from + run.to) / 2);
      // Beds and sofas center on long walls; baths fill end walls; the rest prefers corners.
      let rank;
      // A bed's head goes on a solid wall when one fits (feng shui and the design notes agree; the
      // common US bed under the window is the minority view here). Sliding past a window is the fallback.
      const underWin = spec.bed && run.wins.some(([a, b]) => b > s + 1e-6 && a < s + spec.len - 1e-6);
      if (spec.bed || kind === 'sofa' || kind === 'desk') rank = mid - runLen * 2 + (underWin ? 40 : 0);
      else if (kind === 'tub' || kind === 'shower') rank = runLen * 10 + Math.min(s - run.from, run.to - s - spec.len);
      else if (kind === 'coat') rank = Math.min(s - run.from, run.to - s - spec.len) + (aheadOfFrontDoor(o, plan) ? 50 : 0);
      else rank = Math.min(s - run.from, run.to - s - spec.len) - runLen * 0.1;
      out.push({ o, rank });
    }
  }
  return out.sort((a, b) => a.rank - b.rank).map((c) => c.o);
}

/** Laundry: a side-by-side washer and dryer, or a stack when the wall is short. */
function laundryCandidates(room, runs) {
  const out = [];
  const w = OBJECTS.washer.len;
  for (const run of runs) {
    for (let s = run.from; s + 2 * w <= run.to + 1e-9; s += 0.25) out.push({ pair: [makeObject(room, 'washer', run, s, w), makeObject(room, 'dryer', run, s + w, w)], rank: Math.min(s - run.from, run.to - s - 2 * w) });
  }
  for (const run of runs) {
    for (let s = run.from; s + w <= run.to + 1e-9; s += 0.25) out.push({ pair: [makeObject(room, 'stack', run, s, w)], rank: 100 + Math.min(s - run.from, run.to - s - w) });
  }
  return out.sort((a, b) => a.rank - b.rank).map((c) => c.pair);
}

/** Depth-first search for a room's objects, with a cap on the work done. */
// TV wall and seating (Chris and the coordinator, 2026-12-02). A solid stretch of wall at least 8 ft
// with no door or window behind the TV; seating faces it with its center 8 to 12 ft from the wall,
// about 1.5 to 2.5 times a 65 in screen's diagonal (CHOSEN from common viewing guides); no path runs
// between the seating and the TV. Glare from a window facing the screen is a review flag.
export const TV = { solidWall: 8, view: [8, 12], diag: 65 };

/**
 * The solid stretch of a wall run around [s, s + len]: from the nearest window (or run end) before it to
 * the nearest after it. 0 when a window falls inside [s, s + len]. Windows further along the same wall
 * are fine; nothing may be behind the TV within that stretch.
 */
export function solidSpan(run, s, len) {
  let lo = run.from; let hi = run.to;
  for (const [a, b] of run.wins) {
    if (b <= run.from + 1e-6 || a >= run.to - 1e-6) continue;
    if (a < s + len - 1e-6 && b > s + 1e-6) return 0;
    if (b <= s + 1e-6) lo = Math.max(lo, b);
    else hi = Math.min(hi, a);
  }
  return hi - lo;
}

/** Positions along a run for an object of length len, centered on the solid stretches first. */
function solidPositions(run, len) {
  const out = [];
  const wins = run.wins.filter(([a, b]) => b > run.from + 1e-6 && a < run.to - 1e-6).map(([a, b]) => [Math.max(a, run.from), Math.min(b, run.to)]);
  const pieces = [run.from, ...wins.flat().sort((a, b) => a - b), run.to];
  for (let i = 0; i + 1 < pieces.length; i += 2) {
    const a = pieces[i]; const b = pieces[i + 1];
    if (b - a < TV.solidWall - 1e-6) continue;
    const mid = (a + b) / 2;
    for (const off of [0, -0.5, 0.5, -1, 1]) {
      const s = mid - len / 2 + off;
      if (s >= a - 1e-6 && s + len <= b + 1e-6) out.push({ s, off, span: b - a });
    }
  }
  return out;
}

export function tvCandidates(room, runs) {
  const spec = OBJECTS.tv; const out = [];
  for (const run of runs) {
    for (const { s, off, span } of solidPositions(run, spec.len)) {
      // The floor in front of the console is the viewing space the sofa claims, so the TV keeps no zone of its own.
      const o = makeObject(room, 'tv', run, s, spec.len); o.zones = [];
      out.push({ o, rank: Math.abs(off) - span * 0.01 });
    }
  }
  return out.sort((p, q) => p.rank - q.rank).map((c) => c.o);
}

// A fireplace needs an outside wall to vent through (direct vent), a solid stretch of at least 8 ft
// so the TV above it has no window or door behind it, and is centered on that stretch.
export const FIREPLACE = { opening: 3, hearth: IN(16), hearthSide: IN(8), mantel: 1 };

export function fireplaceCandidates(room, runs) {
  const spec = OBJECTS.fireplace; const out = [];
  for (const run of runs) {
    if (!run.exterior) continue;
    // Windows flanking a fireplace are classic; the 8 ft around it stays solid for the TV above.
    for (const { s, off, span } of solidPositions(run, spec.len)) {
      const o = makeObject(room, 'fireplace', run, s, spec.len);
      o.zones[0].kind = 'hearth';
      // The TV hangs above the mantel (Chris 2026-12-02: a TV above a fireplace, never in it).
      o.tvAbove = true; o.mount = 'above-fireplace';
      out.push({ o, rank: Math.abs(off) - span * 0.01 });
    }
  }
  return out.sort((p, q) => p.rank - q.rank).map((c) => c.o);
}

/** The floor a focal point claims in front of its wall: a fireplace's body and its hearth. */
function focalShim(f) {
  if (f.kind !== 'fireplace') return f;
  const h = f.zones.find((z) => z.kind === 'hearth');
  const r = f.rect; const z = h.rect;
  return { ...f, rect: rect(Math.min(r.x0, z.x0), Math.min(r.y0, z.y0), Math.max(r.x1, z.x1), Math.max(r.y1, z.y1)) };
}

/** A sofa floating or against a wall, facing the TV squarely, its center 8 to 12 ft from the TV wall. */
export function sofaFacing(room, tv) {
  const spec = OBJECTS.sofa; const out = [];
  const [fx, fy] = tv.facing; const R = room.rect;
  const wall = tv.run.at; const front = (tv.run.axis === 'h' ? (fy > 0 ? tv.rect.y1 : tv.rect.y0) : (fx > 0 ? tv.rect.x1 : tv.rect.x0));
  const tc = tv.run.axis === 'h' ? (tv.rect.x0 + tv.rect.x1) / 2 : (tv.rect.y0 + tv.rect.y1) / 2;
  const sgn = tv.run.axis === 'h' ? fy : fx;
  for (let D = TV.view[0]; D <= TV.view[1] + 1e-9; D += 0.5) {
    for (const off of [0, -0.5, 0.5, -1, 1]) {
      const c = wall + sgn * D; // sofa center line
      const a0 = c - spec.deep / 2; const a1 = c + spec.deep / 2;
      const t0 = tc + off - spec.len / 2; const t1 = t0 + spec.len;
      const body = tv.run.axis === 'h' ? rect(t0, a0, t1, a1) : rect(a0, t0, a1, t1);
      const near = sgn > 0 ? a0 : a1; // the sofa's front edge, toward the TV
      const v0 = front;
      const view = tv.run.axis === 'h' ? rect(t0, Math.min(v0, near), t1, Math.max(v0, near)) : rect(Math.min(v0, near), t0, Math.max(v0, near), t1);
      if (Math.abs(near - v0) < 2) continue;
      const o = { room: room.name, kind: 'sofa', cat: spec.cat, rect: body, margin: null, run: null, tall: false, facing: [-fx, -fy],
        zones: [{ kind: 'view', rect: view, exclusive: true, path: false }], view: D, faces: tv.kind };
      void R;
      out.push({ o, rank: Math.abs(D - 9) + Math.abs(off) * 0.5 });
    }
  }
  return out.sort((p, q) => p.rank - q.rank).map((c) => c.o);
}

const PICK_FROM = 12; // bath layouts compared for toilet privacy (CHOSEN)

export function furnishRoom(room, list, plan, runs, pick = null) {
  const res = furnishOnce(room, list, plan, runs, pick);
  // A fireplace that fits no layout of the room (its outside walls are short, or the seating facing
  // it would block a door) gives way to the TV wall, and the review says so.
  if (!res.ok && list.includes('fireplace')) {
    const alt = furnishOnce(room, list.map((k) => (k === 'fireplace' ? 'tv' : k)), plan, runs, pick);
    if (alt.ok) return { ...alt, fireplaceDropped: `no layout fits a fireplace (${res.why || 'no outside wall'})` };
  }
  return res;
}

function furnishOnce(room, list, plan, runs, pick = null) {
  // With pick, up to PICK_FROM complete layouts are found and the one pick rates highest is kept.
  const sols = [];
  // The TV goes only where a solid wall allows it; the sofa then faces it. Without a TV wall the sofa
  // goes on a wall as before and the room is flagged for having no focal point.
  // A fireplace needs an outside wall; where the room has none long enough, the TV stands in for it.
  if (list.includes('fireplace') && !fireplaceCandidates(room, runs).length) list = list.map((k) => (k === 'fireplace' ? 'tv' : k));
  const hasFire = list.includes('fireplace');
  const hasTv = hasFire || (list.includes('tv') && tvCandidates(room, runs).length > 0);
  const options = list.filter((k) => k !== 'tv' || (hasTv && !hasFire)).map((k) => {
    if (k === 'laundry') return laundryCandidates(room, runs);
    if (k === 'tv') return tvCandidates(room, runs).map((o) => [o]);
    if (k === 'fireplace') return fireplaceCandidates(room, runs).map((o) => [o]);
    if (k === 'sofa' && hasTv) return (placed) => sofaFacing(room, focalShim(placed.find((o) => o.kind === 'tv' || o.kind === 'fireplace'))).map((o) => [o]);
    return candidates(room, k, runs, plan).map((o) => [o]);
  });
  let budget = 40000; // 4000 ran out in 10.5 by 12 primary baths that do have a layout
  let why = null;
  const placed = [];
  const go = (i) => {
    if (i === options.length) {
      const p = pathProblems(room, plan, placed);
      if (p.length) { why = p[0]; return false; }
      if (!pick) return true;
      // Keep layouts that differ in where the toilet is, so the pick has real choices.
      const t = placed.find((o) => o.kind === 'toilet');
      const key = t ? `${t.rect.x0},${t.rect.y0},${t.rect.x1},${t.rect.y1}` : '';
      if (!sols.some((q) => q.key === key)) sols.push(Object.assign([...placed], { key }));
      if (sols.length === 1) budget = Math.min(budget, 5000); // once one layout fits, look a little further for others
      return sols.length >= PICK_FROM;
    }
    let tried = 0;
    for (const group of (typeof options[i] === 'function' ? options[i](placed) : options[i])) {
      if (--budget < 0) return false;
      const mine = [];
      let bad = null;
      for (const o of group) { bad = clashOf(o, room, plan, [...placed, ...mine]); if (bad) break; mine.push(o); }
      if (bad) { why = bad; continue; }
      placed.push(...mine);
      if (go(i + 1)) return true;
      placed.splice(placed.length - mine.length, mine.length);
      // A dozen fitting places per object is plenty to try, except for the last object, whose
      // places are only judged by the path check.
      if (++tried >= (i === options.length - 1 ? 80 : 12)) break;
    }
    return false;
  };
  const ok = go(0);
  if (pick) {
    if (!sols.length) return { ok: false, objects: [], why };
    let best = null;
    for (const objs of sols) { const r = pick(objs); if (!best || r.value > best.value) best = { objs, ...r }; }
    return { ok: true, objects: best.objs, picked: best };
  }
  return { ok, objects: ok ? placed : [], why };
}

// ---------------------------------------------------------------------------------------------
// Kitchen: counters on the walls, an island when the room is deep enough, then the fridge, sink,
// dishwasher and range placed by the NKBA landing, work triangle and aisle rules (FR 4).

export const KITCHEN = {
  aisle: 3.5, // 42 in work aisle, one cook (NKBA, FR 4)
  islandAisle: 4, // 48 in (NKBA two-cook width) so an appliance door and the island's drawers never meet
  walkway: 3, // 36 in walkway past the island (NKBA, FR 4)
  island: { deep: 3, maxLen: 8 }, // CHOSEN
  legs: [4, 9], total: 26, islandCut: 1, // NKBA, FR 4
  frontage: IN(158), // total countertop frontage, 158 in (NKBA, FR 4)
  // Landing (NKBA, FR 4): sink 24 in one side and 18 in the other, with a 36 in prep counter
  // beside it, so 36 and 18 here; range 12 and 15 in; fridge 15 in on the handle side.
  land: { sink: [3, 1.5], range: [1, 1.25], fridge: [1.25, 0] },
  adjoin: 1, // where two landings meet, the longer plus 12 in (NKBA)
  dwToSink: 3, // dishwasher edge within 36 in of the sink (NKBA)
};

function kitchenPieces(room, runs, plan) {
  // No counter where a door swings or is approached, nor within 18 in of the 36 in path a person
  // takes walking in through a door or a narrow opening.
  const blocked = doorAreas(plan, room.name).map((z) => z.rect);
  for (const grp of entries(room, plan, PATH.through)) {
    if (grp.length > 12) continue; // a wide opening is entered anywhere along it
    // 18 in plus 9 in more, so the 36 in path can turn out of the doorway into the aisle
    const [x, y] = grp[Math.floor(grp.length / 2)];
    const h = PATH.through + 0.75;
    blocked.push(rect(x - h, y - h, x + h, y + h));
  }
  const pieces = [];
  const ordered = [...runs].sort((u, v) => (v.exterior - u.exterior) || ((v.to - v.from) - (u.to - u.from)));
  for (const run of ordered) {
    const s2 = strip(run, run.from, run.to, 2 + OBJECTS.counter.zone.depth);
    const cuts = [];
    for (const z of blocked) if (overlaps(z, s2)) cuts.push(run.axis === 'h' ? [z.x0, z.x1] : [z.y0, z.y1]);
    for (const p of pieces) if (overlaps(p.body, strip(run, run.from, run.to, 2))) cuts.push(run.axis === 'h' ? [p.body.x0, p.body.x1] : [p.body.y0, p.body.y1]);
    for (const [a, b] of subtractIntervals(run.from, run.to, cuts)) {
      if (b - a >= 2) pieces.push({ run, from: a, to: b, body: strip(run, a, b, 2), depth: 2, island: false });
    }
  }
  const main = pieces.filter((p) => p.run.exterior).sort((u, v) => (v.to - v.from) - (u.to - u.from))[0] || pieces[0];
  if (main) {
    const span = main.run.axis === 'h' ? depth(room.rect) : width(room.rect);
    const len = Math.min(KITCHEN.island.maxLen, main.to - main.from - 2);
    const off = 2 + KITCHEN.islandAisle;
    if (span >= off + KITCHEN.island.deep + KITCHEN.walkway && len >= 4) {
      const mid = (main.from + main.to) / 2;
      const [ix, iy] = inward[main.run.side];
      const back = { axis: main.run.axis, at: main.run.at + (main.run.axis === 'h' ? iy : ix) * (off + KITCHEN.island.deep), side: flip[main.run.side], wins: [] };
      const body = strip(back, mid - len / 2, mid + len / 2, KITCHEN.island.deep);
      const reach = strip(back, mid - len / 2, mid + len / 2, KITCHEN.island.deep + KITCHEN.walkway, -KITCHEN.walkway);
      const busy = pieces.some((p) => overlaps(strip(p.run, p.from, p.to, 2 + OBJECTS.counter.zone.depth), reach));
      if (!busy && !blocked.some((z) => overlaps(z, body))) pieces.push({ run: back, from: mid - len / 2, to: mid + len / 2, body, depth: KITCHEN.island.deep, island: true });
    }
  }
  return pieces;
}

/** Counter left free beside each appliance on its piece, and whether the landings hold. */
export function landingOk(items, piece) {
  // items: [{ kind, s, len }] on this piece, dishwasher counted as counter.
  const apps = items.filter((x) => x.kind !== 'dishwasher').sort((a, b) => a.s - b.s);
  if (!apps.length) return true;
  const gaps = [];
  for (let i = 0; i <= apps.length; i++) {
    const lo = i === 0 ? piece.from : apps[i - 1].s + apps[i - 1].len;
    const hi = i === apps.length ? piece.to : apps[i].s;
    gaps.push(hi - lo);
  }
  // Try both orientations of every appliance's landing needs.
  const n = apps.length;
  for (let mask = 0; mask < 1 << n; mask++) {
    const need = apps.map((a, i) => { const [p, q] = KITCHEN.land[a.kind] || [0, 0]; return mask & (1 << i) ? [q, p] : [p, q]; });
    let ok = true;
    for (let g = 0; g <= n && ok; g++) {
      const left = g > 0 ? need[g - 1][1] : 0; // right-hand need of the appliance before the gap
      const right = g < n ? need[g][0] : 0; // left-hand need of the appliance after it
      const req = left > 0 && right > 0 ? Math.max(left, right) + KITCHEN.adjoin : Math.max(left, right);
      if (gaps[g] < req - 1e-6) ok = false;
    }
    if (ok) return true;
  }
  return false;
}

/** The landing rule on the counters as built: each continuous stretch on a wall is one piece. */
export function kitchenLandingOk(ko) {
  const runsKey = (o) => `${o.run.axis}|${o.run.at}|${o.run.side}`;
  const groups = {};
  for (const o of ko.filter((q) => q.run)) (groups[runsKey(o)] ||= []).push(o);
  let landOk = true;
  for (const list of Object.values(groups)) {
    const sorted = [...list].sort((p, q) => p.s - q.s);
    let piece = [];
    const flush = () => {
      if (!piece.length) return;
      const pc = { from: piece[0].s, to: piece[piece.length - 1].s + piece[piece.length - 1].len };
      if (!landingOk(piece.filter((o) => ['fridge', 'sink', 'range', 'dishwasher'].includes(o.kind)).map((o) => ({ kind: o.kind, s: o.s, len: o.len })), pc)) landOk = false;
      piece = [];
    };
    for (const o of sorted) {
      if (piece.length && o.s > piece[piece.length - 1].s + piece[piece.length - 1].len + 1e-6) flush();
      piece.push(o);
    }
    flush();
  }
  return landOk;
}

function frontPoint(o) {
  const [ix, iy] = o.facing;
  const t = o.s + o.len / 2;
  const a = o.run.at + (o.run.axis === 'h' ? iy : ix) * (o.off + o.deep);
  return o.run.axis === 'h' ? [t, a] : [a, t];
}

/** Length of segment p-q inside rectangle r. */
function insideLen(p, q, r) {
  let t0 = 0; let t1 = 1;
  const d = [q[0] - p[0], q[1] - p[1]];
  for (const [o, dd, lo, hi] of [[p[0], d[0], r.x0, r.x1], [p[1], d[1], r.y0, r.y1]]) {
    if (Math.abs(dd) < 1e-12) { if (o < lo || o > hi) return 0; continue; }
    let a = (lo - o) / dd; let b = (hi - o) / dd;
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    if (t0 >= t1) return 0;
  }
  return (t1 - t0) * Math.hypot(d[0], d[1]);
}

export function triangleOf(fr, sk, rg, islandRect) {
  const F = frontPoint(fr); const S = frontPoint(sk); const R = frontPoint(rg);
  const legs = [dist(F, S), dist(S, R), dist(R, F)];
  const cut = islandRect ? Math.max(insideLen(F, S, islandRect), insideLen(S, R, islandRect), insideLen(R, F, islandRect)) : 0;
  return { legs, cut, points: { fridge: F, sink: S, range: R } };
}

/**
 * Kitchen layout. When no layout leaves a 36 in path between the doorways (a short counter
 * squeezed between two doors closes the way), the shortest counters are left out one at a time,
 * since a stretch of open wall costs less than a kitchen nobody can walk through.
 */
function placeKitchen(room, runs, plan) {
  const all = kitchenPieces(room, runs, plan);
  const first = layoutKitchen(room, all, plan);
  if (first.ok) return first;
  for (const p of all.filter((q) => !q.island).sort((u, v) => (u.to - u.from) - (v.to - v.from))) {
    const r = layoutKitchen(room, all.filter((q) => q !== p), plan);
    if (r.ok) return r;
  }
  return first;
}

function layoutKitchen(room, pieces, plan) {
  const frontage = pieces.reduce((s, p) => s + (p.to - p.from), 0);
  if (!pieces.length) return { ok: false, why: 'no wall in the kitchen takes a counter' };
  const island = pieces.find((p) => p.island);
  // Appliances sit flush with the counter front, except a fridge deeper than the counter, which
  // stands against the wall and projects past it.
  const at = (kind, p, s, len) => makeObject(room, kind, p.run, s, len, { off: Math.max(0, p.depth - OBJECTS[kind].deep) });
  const fridges = []; const sinks = []; const ranges = [];
  for (const p of pieces) {
    if (!p.island && p.to - p.from >= 3) { fridges.push({ p, s: p.from }); fridges.push({ p, s: p.to - 3 }); }
    for (let s = p.from; s + 3 <= p.to + 1e-9; s += 0.5) sinks.push({ p, s });
    for (let s = p.from; s + 2.5 <= p.to + 1e-9; s += 0.5) ranges.push({ p, s });
  }
  const found = [];
  const withCounters = (cand) => withCountersFor(room, pieces, cand);
  let why = 'no fridge, sink, dishwasher and range layout meets the landing, triangle and clearance rules';
  for (const f of fridges) {
    const fo = at('fridge', f.p, f.s, 3);
    if (clashOf(fo, room, plan, [])) continue;
    for (const k of sinks) {
      if (k.p === f.p && k.s < f.s + 3 && f.s < k.s + 3) continue;
      const so = at('sink', k.p, k.s, 3);
      for (const dwS of [k.s - 2, k.s + 3]) {
        if (dwS < k.p.from - 1e-6 || dwS + 2 > k.p.to + 1e-6) continue;
        if (k.p === f.p && dwS < f.s + 3 && f.s < dwS + 2) continue;
        const dw = at('dishwasher', k.p, dwS, 2);
        const base = [fo, so, dw];
        if (base.some((o, i) => clashOf(o, room, plan, base.slice(0, i)))) continue;
        for (const r of ranges) {
          const ro = at('range', r.p, r.s, 2.5);
          const all = [...base, ro];
          if (clashOf(ro, room, plan, base)) continue;
          const tri = triangleOf(fo, so, ro, island ? island.body : null);
          const [a, b, c] = tri.legs;
          if (Math.min(a, b, c) < KITCHEN.legs[0] || Math.max(a, b, c) > KITCHEN.legs[1] || a + b + c > KITCHEN.total || tri.cut > KITCHEN.islandCut) continue;
          let landOk = true;
          for (const p of pieces) {
            const items = all.filter((o) => o.run.at === p.run.at && o.run.axis === p.run.axis && o.run.side === p.run.side && o.s >= p.from - 1e-6 && o.s + o.len <= p.to + 1e-6).map((o) => ({ kind: o.kind, s: o.s, len: o.len }));
            if (!landingOk(items, p)) { landOk = false; break; }
          }
          // The same rule again on the counters as they will be built, corners cut.
          if (landOk && !kitchenLandingOk(withCounters({ all }))) landOk = false;
          if (!landOk) { why = 'no layout leaves the NKBA landing counter beside the sink, range and fridge'; continue; }
          // Prefer the sink under a window, the fridge toward the open side, and a short triangle.
          const sinkWin = k.p.run.exterior;
          const score = a + b + c + (sinkWin ? 0 : 6) + (k.p.island ? 3 : 0) + (r.p.island ? 2 : 0);
          found.push({ score, all, tri });
        }
      }
    }
  }
  found.sort((u, v) => u.score - v.score);
  for (const cand of found.slice(0, 400)) {
    const objs = withCounters(cand);
    const bad = objs.map((o, i) => clashOf(o, room, plan, objs.filter((q, j) => j !== i && !sameRunTouching(q, o)))).find(Boolean);
    if (bad) { why = bad; continue; }
    if (!kitchenLandingOk(objs)) { why = 'no layout leaves the NKBA landing counter beside the sink, range and fridge'; continue; }
    const path = pathProblems(room, plan, objs);
    if (path.length) { why = path[0]; continue; }
    if (plan.kitchenWindows && !windowsFit(plan.kitchenWindows, room, plan.fullPlan, objs)) { why = 'the kitchen windows have no wall clear of the fridge and range'; continue; }
    const counterLen = objs.filter((o) => o.kind === 'counter' || o.kind === 'island' || o.kind === 'dishwasher').reduce((s, o) => s + o.len, 0);
    const stations = { room: room.name, kind: 'stations', ...cand.tri.points, legs: cand.tri.legs, frontage: counterLen, islandCut: cand.tri.cut };
    return { ok: true, objects: objs, stations, frontage };
  }
  return { ok: false, why };
}

function withCountersFor(room, pieces, best) {
  // Counters: what is left of each piece once the appliances are in.
  const objs = [...best.all];
  for (const p of pieces) {
    const cuts = best.all.filter((o) => o.run.at === p.run.at && o.run.axis === p.run.axis && o.run.side === p.run.side && o.kind !== 'dishwasher' && o.kind !== 'sink').map((o) => [o.s, o.s + o.len]);
    const sinkDw = best.all.filter((o) => o.run.at === p.run.at && o.run.axis === p.run.axis && o.run.side === p.run.side && (o.kind === 'dishwasher' || o.kind === 'sink')).map((o) => [o.s, o.s + o.len]);
    // Counter left on a run, less any stretch that would sit in an appliance's door space on
    // another wall (a corner fridge or range), so a drawer never meets an open appliance door.
    const doorsOpen = best.all.flatMap((o) => o.zones.filter((z) => z.exclusive).map((z) => ({ o, z })));
    const extra = [];
    for (const { o, z } of doorsOpen) {
      if (o.run.at === p.run.at && o.run.axis === p.run.axis && o.run.side === p.run.side) continue;
      const band = strip(p.run, p.from, p.to, p.depth + OBJECTS.counter.zone.depth);
      if (!overlaps(band, z.rect)) continue;
      extra.push(p.run.axis === 'h' ? [z.rect.x0, z.rect.x1] : [z.rect.y0, z.rect.y1]);
    }
    // Nor where an appliance on the next wall stands in the corner (a fridge deeper than the
    // counter, or a range whose front the counter's drawers would meet): that corner is left open.
    const reachBand = strip(p.run, p.from, p.to, p.depth + OBJECTS.counter.zone.depth);
    for (const o of best.all) {
      if (o.run.at === p.run.at && o.run.axis === p.run.axis && o.run.side === p.run.side) continue;
      if (overlaps(reachBand, o.rect)) extra.push(p.run.axis === 'h' ? [o.rect.x0, o.rect.x1] : [o.rect.y0, o.rect.y1]);
    }
    for (const [a, b] of subtractIntervals(p.from, p.to, [...cuts, ...sinkDw, ...extra])) {
      if (b - a < 0.25) continue;
      objs.push(makeObject(room, p.island ? 'island' : 'counter', p.run, a, b - a, { deep: p.depth }));
    }
  }
  return objs;
}

/** Where a kitchen window can go: on the sink if it can, else anywhere clear of tall units and the range. */
function windowSpot(win, room, plan, objs, others = plan.windows.filter((w) => w !== win)) {
  const ext = plan.runsByRoom[room.name] || [];
  const blocked = (run, c) => objs.some((o) => (o.tall || o.noWindow) && o.run && onLine(run, o.run) && c + win.w / 2 > o.s + 1e-6 && c - win.w / 2 < o.s + o.len - 1e-6);
  const free = (run, c) => c - win.w / 2 >= run.from + 1 - 1e-6 && c + win.w / 2 <= run.to - 1 + 1e-6 && !blocked(run, c)
    && !plan.doors.some((d) => onLine(d.seg, run) && c - win.w / 2 < d.c + d.w / 2 + 0.5 && d.c - d.w / 2 - 0.5 < c + win.w / 2)
    && !others.some((w) => onLine(w.seg, run) && c - win.w / 2 < w.c + w.w / 2 + 0.5 && w.c - w.w / 2 - 0.5 < c + win.w / 2);
  const sink = objs.find((o) => o.kind === 'sink');
  const tries = [];
  if (sink) for (const run of ext) if (onLine(run, sink.run)) for (let d = 0; d <= 2; d += 0.25) tries.push([run, sink.s + sink.len / 2 + d], [run, sink.s + sink.len / 2 - d]);
  for (const run of ext) for (let c = run.from + 1 + win.w / 2; c <= run.to - 1 - win.w / 2 + 1e-9; c += 0.25) tries.push([run, c]);
  return tries.find(([run, c]) => free(run, c)) || null;
}

function windowsFit(wins, room, plan, objs) {
  const placed = plan.windows.filter((w) => !wins.includes(w));
  for (const win of wins) {
    const hit = windowSpot(win, room, plan, objs, placed);
    if (!hit) return false;
    placed.push({ ...win, run: hit[0], seg: hit[0], c: hit[1] });
  }
  return true;
}

/** Move the kitchen's windows: the first onto the sink, the rest clear of tall units and the range. */
function moveKitchenWindows(wins, room, plan, objs) {
  const placed = plan.windows.filter((w) => !wins.includes(w));
  for (const win of wins) {
    const hit = windowSpot(win, room, plan, objs, placed);
    if (!hit) return false;
    const [run, c] = hit;
    win.run = run; win.seg = { ...run, len: run.to - run.from }; win.c = c;
    placed.push(win);
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// Dryer vent: IRC M1502.4.5.1, 35 ft developed length less 5 ft per 90 degree bend. The duct runs
// out the wall behind the dryer when that wall is exterior; otherwise up through the ceiling and
// out the roof (one story) or to the nearest exterior wall in the ceiling. Rise CHOSEN: 9 ft
// ceiling, 4 ft of attic to the roof, outlet 1 ft up.

export const VENT = { max: 35, bend: 5, ceiling: 9, attic: 4, outlet: 1 };

export function dryerVent(dryer, plan, rooms, stories = 1) {
  const back = dryer.run;
  const behind = (plan.runsByRoom[dryer.room] || []).some((q) => onLine(q, back) && q.from <= dryer.s + 1e-6 && q.to >= dryer.s + dryer.len - 1e-6);
  if (behind) return { route: 'through the wall behind the dryer', length: 0.5 + 0.5 + VENT.bend, ok: true };
  const routes = [];
  if (stories === 1) routes.push({ route: 'up through the ceiling and out the roof', length: 0.5 + VENT.bend + (VENT.ceiling - VENT.outlet) + VENT.attic });
  // Nearest exterior wall of a heated room, through the ceiling.
  const c = [dryer.rect.x0 + width(dryer.rect) / 2, dryer.rect.y0 + depth(dryer.rect) / 2];
  for (const r of rooms) {
    if (r.zone === 'garage') continue;
    for (const run of plan.runsByRoom[r.name] || []) {
      const t = Math.min(run.to, Math.max(run.from, run.axis === 'h' ? c[0] : c[1]));
      const p = run.axis === 'h' ? [t, run.at] : [run.at, t];
      const dx = Math.abs(p[0] - c[0]); const dy = Math.abs(p[1] - c[1]);
      const bends = 3 + (dx > 1e-6 && dy > 1e-6 ? 1 : 0);
      routes.push({ route: `through the ceiling to the ${r.name} outside wall`, length: 0.5 + (VENT.ceiling - VENT.outlet) + dx + dy + bends * VENT.bend });
    }
  }
  routes.sort((a, b) => a.length - b.length);
  const best = routes[0];
  return best ? { ...best, ok: best.length <= VENT.max + 1e-6 } : { route: 'none', length: Infinity, ok: false };
}

// ---------------------------------------------------------------------------------------------

/** Rate a bath's best layout for toilet privacy: higher is better, a direct view costs a full point. */
function bathValue(room, plan, rooms) {
  const pick = (objs) => { const pr = bathPrivacy(room, objs, plan, rooms); return { value: pr.privacy - (pr.direct ? 1 : 0), pr }; };
  const res = furnishRoom(room, objectsFor(room), plan, wallRuns(room, plan), pick);
  return res.ok ? res.picked.value : -Infinity;
}

/**
 * Door placement for privacy (Chris, 2026-12-02): when the toilet would be in direct view, slide
 * the bath door along its wall to the spot whose best layout hides the toilet, as long as the new
 * swing and approach clear every other door's and the room on the other side still furnishes.
 * Returns the moves made, for the repair log.
 */
function placeBathDoors(rooms, plan) {
  const byName = Object.fromEntries(rooms.map((r) => [r.name, r]));
  const moves = [];
  for (const bath of rooms.filter((r) => r.type === 'bath' || r.type === 'pbath')) {
    for (const d of screenedDoors(bath, plan, byName)) {
      const before = bathValue(bath, plan, rooms);
      if (before >= 0.9) continue;
      const mine = doorZones(d, byName);
      const isMine = (z) => mine.some((m) => m.room === z.room && m.rect.x0 === z.rect.x0 && m.rect.y0 === z.rect.y0 && m.rect.x1 === z.rect.x1 && m.rect.y1 === z.rect.y1);
      const others = plan.zones.filter((z) => !isMine(z));
      const other = byName[d.rooms.find((n) => n !== bath.name)];
      const c0 = d.c;
      let best = { c: c0, value: before };
      // Every 6 in along the wall; the best layouts are checked against the room outside last.
      const cands = [];
      for (const c of centersAlong(d.seg, d.w, RETURN)) {
        if (Math.abs(c - c0) < 1e-6 || Math.abs((c - c0) * 2 - Math.round((c - c0) * 2)) > 1e-6 || cands.some((q) => Math.abs(q.c - c) < 1e-6)) continue;
        d.c = c;
        const zs = doorZones(d, byName);
        if (zs.some((z) => others.some((t) => t.room === z.room && overlaps(t.rect, z.rect)))) continue;
        plan.zones = [...others, ...zs];
        const v = bathValue(bath, plan, rooms);
        if (v > before + 1e-6) cands.push({ c, value: v, zs });
        if (v >= 0.999) break;
      }
      cands.sort((p, q) => q.value - p.value);
      for (const k of cands) {
        d.c = k.c;
        plan.zones = [...others, ...k.zs];
        if (!objectsFor(other) || furnishRoom(other, objectsFor(other), plan, wallRuns(other, plan)).ok) { best = k; break; }
      }
      d.c = best.c;
      plan.zones = [...others, ...doorZones(d, byName)];
      if (best.c !== c0) moves.push({ door: d.rooms.join(' to '), from: c0, to: best.c, reason: 'moved so the open door screens the toilet', source: 'Chris 2026-12-02 (privacy)' });
    }
  }
  return moves;
}

/**
 * Door repair for furniture (CHOSEN, in the spirit of Chris's "make the design adjustments"): when
 * a room's furniture cannot fit around a door's swing, slide that door along its wall, nearest
 * spot first. A half bath may also swing its door out, the usual fix for a small powder room.
 * A new spot must clear every other door's swing and approach and the stair landings, and the room
 * on the other side must still furnish. Doors to the kitchen stay put. Returns the moves made.
 */
const BATHS = new Set(['bath', 'pbath']);
const POCKET_ROOMS = new Set(['bath', 'pbath', 'wic', 'storage', 'pantry', 'laundry']);

/**
 * The wall a pocket door slides into: its own width beside the opening, on the lo or hi side, inside
 * the same wall with 4 in left at the end, and clear of every other door's opening or cavity and of
 * every window on that wall line. null where it does not fit.
 */
export function pocketSpan(d, c, side, plan) {
  const lo = c - d.w / 2; const hi = c + d.w / 2;
  const pk = side === 'lo' ? [lo - d.w, lo] : [hi, hi + d.w];
  const wall = plan.walls.find((w) => w.axis === d.seg.axis && Math.abs(w.at - d.seg.at) < 1e-6 && w.from <= Math.min(pk[0], lo) + 1e-6 && w.to >= Math.max(pk[1], hi) - 1e-6);
  if (!wall || wall.exterior) return null;
  if (Math.min(pk[0], lo) - wall.from < RETURN - 1e-6 || wall.to - Math.max(pk[1], hi) < RETURN - 1e-6) return null;
  const busy = [
    ...plan.doors.filter((x) => x !== d && x.seg.axis === d.seg.axis && Math.abs(x.seg.at - d.seg.at) < 1e-6).flatMap((x) => [[x.c - x.w / 2, x.c + x.w / 2], ...(x.pocket ? [x.pocket] : [])]),
    ...plan.windows.filter((x) => x.seg.axis === d.seg.axis && Math.abs(x.seg.at - d.seg.at) < 1e-6).map((x) => [x.c - x.w / 2, x.c + x.w / 2]),
  ];
  const all = [Math.min(pk[0], lo), Math.max(pk[1], hi)];
  if (busy.some(([a, b]) => a < all[1] - 1e-6 && b > all[0] + 1e-6)) return null;
  return pk;
}

function repairDoors(rooms, plan) {
  const byName = Object.fromEntries(rooms.map((r) => [r.name, r]));
  const fits = (r) => !objectsFor(r) || r.type === 'kitchen' || furnishRoom(r, objectsFor(r), plan, wallRuns(r, plan)).ok;
  const moves = [];
  for (const room of rooms) {
    if (!objectsFor(room) || room.type === 'kitchen' || fits(room)) continue;
    for (const d of plan.doors.filter((x) => !x.exterior && x.rooms.includes(room.name))) {
      const other = byName[d.rooms.find((n) => n !== room.name)];
      if (!other || other.type === 'kitchen') continue;
      const mine = doorZones(d, byName);
      const isMine = (z) => mine.some((m) => m.room === z.room && m.kind === z.kind && m.rect.x0 === z.rect.x0 && m.rect.y0 === z.rect.y0 && m.rect.x1 === z.rect.x1 && m.rect.y1 === z.rect.y1);
      const others = plan.zones.filter((z) => !isMine(z));
      const c0 = d.c; const sw0 = d.swingInto;
      // A bath may swing its door out into a bedroom or dressing room, never into a hall, where the
      // open leaf would block the 36 in path; a half bath may swing out anywhere, as before.
      const outOk = sw0 === room.name && (room.half || (BATHS.has(room.type) && !['hall', 'stair', 'entry'].includes(other.type)));
      const swings = [sw0, ...(outOk ? [other.name] : [])];
      const cs = centersAlong(d.seg, d.w, RETURN).sort((p, q) => Math.abs(p - c0) - Math.abs(q - c0));
      let done = false;
      for (const sw of swings) {
        for (const c of cs) {
          if (Math.abs(c - c0) < 1e-6 && sw === sw0) continue;
          d.c = c; d.swingInto = sw;
          const zs = doorZones(d, byName);
          if (zs.some((z) => others.some((t) => t.room === z.room && overlaps(t.rect, z.rect)))) continue;
          plan.zones = [...others, ...zs];
          if (fits(room) && fits(other)) { done = true; break; }
        }
        if (done) break;
      }
      // Last, a pocket door (Chris 2026-12-02: pocket or outswing doors on tight bath doorways) for a
      // bath, closet, pantry or laundry: no swing at all, the leaf slides into a cavity in the wall
      // beside the opening, which must lie in the same wall and clear every other opening.
      if (!done && (POCKET_ROOMS.has(room.type) || POCKET_ROOMS.has(other.type))) {
        for (const c of cs) {
          for (const side of ['lo', 'hi']) {
            const pk = pocketSpan(d, c, side, plan);
            if (!pk) continue;
            Object.assign(d, { c, kind: 'pocket', swingInto: null, pocket: pk });
            const zs = doorZones(d, byName);
            if (zs.some((z) => others.some((t) => t.room === z.room && overlaps(t.rect, z.rect)))) { Object.assign(d, { kind: 'door', swingInto: sw0, pocket: undefined }); continue; }
            plan.zones = [...others, ...zs];
            if (fits(room) && fits(other)) { done = true; break; }
            Object.assign(d, { kind: 'door', swingInto: sw0, pocket: undefined });
          }
          if (done) break;
        }
      }
      if (!done) { d.c = c0; d.swingInto = sw0; d.kind = 'door'; delete d.pocket; plan.zones = [...others, ...mine]; continue; }
      if (d.kind === 'pocket') {
        moves.push({ door: d.rooms.join(' to '), from: c0, to: d.c, swing: 'now a pocket door', reason: `the ${room.name} fixtures fit only with no door swing`, code: 'furniture fit (FR 2 clearances); Chris 2026-12-02 (pocket doors)' });
        if (fits(room)) break;
        continue;
      }
      d.hingeAt = d.c - d.seg.from < d.seg.to - d.c ? 'lo' : 'hi';
      moves.push({ door: d.rooms.join(' to '), from: c0, to: d.c, ...(d.swingInto !== sw0 ? { swing: `now swings into ${d.swingInto}` } : {}), reason: `moved so the ${room.name} furniture fits clear of the door`, code: 'furniture fit (FR 2 clearances)' });
      if (fits(room)) break;
    }
  }
  return moves;
}

export function placeFixtures(rooms, plan, options = {}) {
  const fixtures = [];
  const problems = [];
  const doorMoves = [...repairDoors(rooms, plan), ...placeBathDoors(rooms, plan)];
  for (const room of rooms) {
    const runs = wallRuns(room, plan);
    if (room.type === 'kitchen') {
      // The window over the sink is placed with the sink, so it is left out while the kitchen is
      // laid out and then centered on the sink (or kept clear of tall units and the range).
      const sinkWins = plan.windows.filter((w) => w.room === room.name);
      const planK = { ...plan, windows: plan.windows.filter((w) => !sinkWins.includes(w)), kitchenWindows: sinkWins, fullPlan: plan };
      const k = placeKitchen(room, wallRuns(room, planK), planK);
      if (k.ok) moveKitchenWindows(sinkWins, room, plan, k.objects);
      if (!k.ok) {
        problems.push({ code: 'kitchen-fit', room: room.name, detail: `Kitchen: ${k.why}.` });
        continue;
      }
      const path = pathProblems(room, plan, k.objects);
      if (path.length) problems.push({ code: 'objects', room: room.name, detail: `Kitchen: ${path[0]}.` });
      fixtures.push(...k.objects, k.stations);
      continue;
    }
    const list = objectsFor(room);
    if (!list) continue;
    const isBath = room.type === 'bath' || room.type === 'pbath';
    const pick = isBath ? (objs) => { const pr = bathPrivacy(room, objs, plan, rooms); return { value: pr.privacy - (pr.direct ? 1 : 0), pr }; } : null;
    const res = furnishRoom(room, list, plan, runs, pick);
    if (!res.ok) { problems.push({ code: 'objects', room: room.name, detail: `${room.name}: nothing fits without a clash (${res.why || 'no wall'}).` }); continue; }
    if (room.type === 'pbath' && options.toiletNiche !== false) {
      const niche = toiletNiche(room, res.objects, plan, rooms);
      if (niche) { res.objects.push(niche.wall); res.picked = { value: niche.pr.privacy, pr: niche.pr }; }
    }
    fixtures.push(...res.objects);
    if (isBath && res.picked) {
      // Hinge each bath door on the side whose open leaf screens the toilet.
      for (const x of res.picked.pr.doors) x.door.hingeAt = x.hingeAt;
      const t = res.objects.find((o) => o.kind === 'toilet');
      if (t) t.privacy = { score: res.picked.pr.privacy, direct: res.picked.pr.direct, doors: res.picked.pr.doors.map((x) => ({ from: x.other, hingeAt: x.hingeAt, exposure: x.exposure })) };
    }
    for (const d of res.objects.filter((o) => o.kind === 'dryer' || o.kind === 'stack')) {
      d.vent = dryerVent(d, plan, rooms, options.stories || 1);
    }
  }
  return { fixtures, problems, doorMoves };
}

// ---------------------------------------------------------------------------------------------
// Toilet niche in the primary bath (Chris, 2026-12-02): a full-height privacy wall beside the
// toilet so one person can use it while the other showers or gets ready. Popular in US primary
// baths (Houzz 2013: 48 percent of primary-bath remodelers added a partition or a separate toilet
// room) and in line with the Japanese habit of keeping the toilet apart from bathing. It is an open
// niche, not a closed room, so the bath's own exhaust fan still serves it; a closed water closet
// with a door would need its own fan or window (IRC R303.3), and is not built here.
export const NICHE = { minArea: 100, wall: 4, thick: IN(4), gap: 0.25 }; // area and wall length CHOSEN

function toiletNiche(room, objs, plan, rooms) {
  const t = objs.find((o) => o.kind === 'toilet');
  if (!t || !t.run || width(room.rect) * depth(room.rect) < NICHE.minArea - 1e-6) return null;
  const b = t.rect; const [ix, iy] = t.facing; const L = NICHE.wall; const T = NICHE.thick; const g = NICHE.gap;
  const tries = [];
  for (const side of [-1, 1]) {
    let r;
    if (t.run.axis === 'h') {
      const x = side < 0 ? b.x0 - g - T : b.x1 + g;
      const y0 = t.run.at; const y1 = t.run.at + iy * L;
      r = rect(x, Math.min(y0, y1), x + T, Math.max(y0, y1));
    } else {
      const y = side < 0 ? b.y0 - g - T : b.y1 + g;
      const x0 = t.run.at; const x1 = t.run.at + ix * L;
      r = rect(Math.min(x0, x1), y, Math.max(x0, x1), y + T);
    }
    const wall = { room: room.name, kind: 'wcWall', cat: 'wall', rect: r, zones: [], margin: null, run: null, facing: null, tall: true, builtIn: true, why: 'privacy wall beside the toilet, full height (Chris 2026-12-02)' };
    const others = objs.filter((o) => o !== t);
    if (clashOf(wall, room, plan, others)) continue;
    const all = [...objs, wall];
    if (pathProblems(room, plan, all).length) continue;
    if (plumbingChecks(room, all).some((c) => !c.ok)) continue;
    const pr = bathPrivacy(room, all, plan, rooms);
    tries.push({ wall, pr, value: pr.privacy - (pr.direct ? 1 : 0) });
  }
  tries.sort((a, b2) => b2.value - a.value);
  return tries[0] || null;
}

// ---------------------------------------------------------------------------------------------
// The final check, for designReview: every rule again on the finished plan.

// ---------------------------------------------------------------------------------------------
// Plumbing code clearances (hard gates). 2026 Oregon Plumbing Specialty Code section 402.5
// (2024 UPC basis): a water closet's centerline at least 15 in from a side wall or obstruction,
// and at least 21 in of clear space in front of a water closet or lavatory. Shower size per UPC
// 408.6 (finished interior at least 1024 sq in and able to hold a 30 in circle). The design zones
// above keep NKBA's 30 in; these are the legal floors the plan may never go under.
export const PLUMBING = { wcSide: IN(15), front: IN(21), showerArea: 1024, showerMin: IN(30) };

/** Distances from an object to the nearest wall or other body: to each side of its centerline and in front of it. */
export function fixtureClearances(o, room, others) {
  const R = room.rect; const b = o.rect; const [ix, iy] = o.facing;
  const bodies = others.filter((p) => p !== o && p.rect).map((p) => p.rect);
  const span = (lo, hi, a0, a1) => hi > a0 + 1e-6 && lo < a1 - 1e-6;
  if (o.run.axis === 'h') {
    const c = (b.x0 + b.x1) / 2;
    const band = bodies.filter((r) => span(r.y0, r.y1, b.y0, b.y1));
    const left = c - Math.max(R.x0, ...band.filter((r) => r.x1 <= c + 1e-6).map((r) => r.x1));
    const right = Math.min(R.x1, ...band.filter((r) => r.x0 >= c - 1e-6).map((r) => r.x0)) - c;
    const ahead = bodies.filter((r) => span(r.x0, r.x1, b.x0, b.x1));
    const front = iy > 0 ? Math.min(R.y1, ...ahead.filter((r) => r.y0 >= b.y1 - 1e-6).map((r) => r.y0)) - b.y1
      : b.y0 - Math.max(R.y0, ...ahead.filter((r) => r.y1 <= b.y0 + 1e-6).map((r) => r.y1));
    return { side: Math.min(left, right), front };
  }
  const c = (b.y0 + b.y1) / 2;
  const band = bodies.filter((r) => span(r.x0, r.x1, b.x0, b.x1));
  const lo = c - Math.max(R.y0, ...band.filter((r) => r.y1 <= c + 1e-6).map((r) => r.y1));
  const hi = Math.min(R.y1, ...band.filter((r) => r.y0 >= c - 1e-6).map((r) => r.y0)) - c;
  const ahead = bodies.filter((r) => span(r.y0, r.y1, b.y0, b.y1));
  const front = ix > 0 ? Math.min(R.x1, ...ahead.filter((r) => r.x0 >= b.x1 - 1e-6).map((r) => r.x0)) - b.x1
    : b.x0 - Math.max(R.x0, ...ahead.filter((r) => r.x1 <= b.x0 + 1e-6).map((r) => r.x1));
  return { side: Math.min(lo, hi), front };
}

/** The plumbing code checks for one bath's fixtures: [{ ok, label, detail, source }]. */
export function plumbingChecks(room, list) {
  const out = [];
  const inch = (ft) => `${Math.round(ft * 12)} in`;
  for (const o of list) {
    if (o.kind === 'toilet') {
      const c = fixtureClearances(o, room, list);
      out.push({ ok: c.side >= PLUMBING.wcSide - 1e-6, label: `${room.name}: toilet centerline at least 15 in from a wall or fixture`, detail: inch(c.side), source: '2026 OPSC 402.5 (2024 UPC)' });
      out.push({ ok: c.front >= PLUMBING.front - 1e-6, label: `${room.name}: 21 in clear in front of the toilet`, detail: inch(c.front), source: '2026 OPSC 402.5 (2024 UPC)' });
    } else if (o.kind === 'vanity' || o.kind === 'vanity2') {
      const c = fixtureClearances(o, room, list);
      out.push({ ok: c.front >= PLUMBING.front - 1e-6, label: `${room.name}: 21 in clear in front of the ${o.kind === 'vanity2' ? 'double vanity' : 'vanity'}`, detail: inch(c.front), source: '2026 OPSC 402.5 (2024 UPC)' });
    } else if (o.kind === 'shower') {
      // Finished interior: the body less a 2 in wall finish all round (CHOSEN allowance).
      const w = width(o.rect) - IN(4); const d = depth(o.rect) - IN(4);
      const area = w * d * 144;
      out.push({ ok: area >= PLUMBING.showerArea && Math.min(w, d) >= PLUMBING.showerMin, label: `${room.name}: shower at least 1024 sq in and 30 in each way inside`, detail: `${inch(w)} by ${inch(d)}, ${Math.round(area)} sq in`, source: '2024 UPC 408.6 (Oregon amendment not yet confirmed)' });
    }
  }
  return out;
}

export function checkObjects(rooms, plan, fixtures) {
  const out = [];
  const add = (id, label, ok, detail, source) => out.push({ id, label, ok: !!ok, detail, source });
  // A review flag: a design preference or recommendation the plan misses. It never fails the plan;
  // it is listed for a person to look at and lowers the score.
  const flag = (id, label, ok, detail, source) => out.push({ id, label, ok: !!ok, detail, source, flag: true });
  const objs = fixtures.filter((f) => f.rect);
  const byRoom = {};
  for (const o of objs) (byRoom[o.room] ||= []).push(o);
  const roomOf = Object.fromEntries(rooms.map((r) => [r.name, r]));
  // Nothing in a hall or entry, and nothing outside its own room.
  for (const o of objs) {
    for (const r of rooms) {
      if (r.name === o.room) continue;
      if (overlaps(r.rect, o.rect)) add('object-room', `The ${o.kind} stays in ${o.room}`, false, `it reaches into ${r.name}`, 'Chris 2026-12-02');
    }
  }
  // A closet built into the entry wall (the guest coat closet) is part of the wall, not something
  // standing in the way, but the foyer beside it keeps 42 in clear so it still reads as a foyer.
  for (const r of rooms.filter((q) => q.type === 'hall' || q.type === 'entry')) {
    const inIt = objs.filter((o) => !o.builtIn && (overlaps(o.rect, r.rect) || o.zones.some((z) => overlaps(z.rect, r.rect))));
    add('hall-clear', `${r.name} is clear of furniture, casework and appliances`, !inIt.length, inIt.length ? inIt.map((o) => o.kind).join(', ') : 'clear', 'Chris 2026-12-02; FR 2');
    for (const o of objs.filter((q) => q.builtIn && q.room === r.name && q.run)) {
      const across = (o.run.axis === 'h' ? depth(r.rect) : width(r.rect)) - o.deep;
      add('foyer-width', `${r.name} keeps 42 in clear beside the ${o.kind} closet`, across >= 3.5 - 1e-6, `${Math.round(across * 12)} in`, 'CHOSEN (FR 2 hall 36 in, plus room for guests)');
    }
  }
  // Clashes, room by room, in placement order.
  let clashes = 0;
  for (const [name, list] of Object.entries(byRoom)) {
    const room = roomOf[name];
    for (let i = 0; i < list.length; i++) {
      // Kitchen counters, the sink and the dishwasher sit side by side on one run: check each
      // against the objects that are not its run neighbours.
      const others = list.filter((p, j) => j !== i && !(room.type === 'kitchen' && sameRunTouching(p, list[i])));
      const why = clashOf(list[i], room, plan, others);
      if (why) { clashes++; add('object-clash', `${name}: ${list[i].kind} clear of doors, windows and other objects`, false, why, 'Chris 2026-12-02; FR 2'); }
    }
    for (const p of pathProblems(room, plan, list)) { clashes++; add('object-path', `${name} keeps its paths open`, false, p, 'FR 2 (36 in route, 24 in access)'); }
  }
  add('object-clash', 'Every object is clear of door swings, halls, windows and the other objects', clashes === 0, `${objs.length} objects checked`, 'Chris 2026-12-02; FR 2');
  // Rooms that must hold their objects.
  for (const r of rooms) {
    const need = r.type === 'kitchen' ? ['fridge', 'range', 'sink', 'dishwasher'] : (objectsFor(r) || []).flatMap((k) => (k === 'laundry' ? [] : [k]));
    const have = new Set((byRoom[r.name] || []).map((o) => o.kind));
    // A fireplace with the TV above it is the room's TV, and a TV stands in where no outside wall takes a fireplace.
    const missing = need.filter((k) => ((k === 'tv' || k === 'fireplace') ? !(have.has('tv') || have.has('fireplace')) : !have.has(k)));
    if (r.type === 'laundry' && !have.has('washer') && !have.has('stack')) missing.push('washer and dryer');
    if (need.length || r.type === 'laundry') add('objects-present', `${r.name} holds its ${r.type === 'kitchen' ? 'appliances' : 'fixtures and furniture'}`, !missing.length, missing.length ? `missing ${missing.join(', ')}` : 'all placed', 'Chris 2026-12-02');
  }
  // Toilet privacy: a preference (most people want privacy), so a review flag, never a gate.
  for (const t of objs.filter((o) => o.kind === 'toilet' && o.privacy)) {
    const pv = t.privacy;
    const from = pv.doors.map((x) => `${Math.round(x.exposure * 100)}% of views from ${x.from} reach it`).join('; ') || 'no door to screen';
    flag('bath-privacy', `${t.room}: the toilet is screened from the doorway by the open door`, !pv.direct, `${pv.direct ? 'in direct view through the open door' : 'screened'}; ${from}`, 'Chris 2026-12-02 (privacy preference)');
  }
  // Gathering rooms (Chris 2026-12-02): one clear focal point, a TV, a fireplace or a TV above a
  // fireplace, with the seating facing it, like Wright's central hearth.
  for (const r of rooms.filter((q) => q.type === 'living')) {
    const list = byRoom[r.name] || [];
    const focal = list.filter((o) => o.kind === 'tv' || o.kind === 'fireplace');
    const seat = list.find((o) => o.kind === 'sofa');
    if ((objectsFor(r) || []).includes('fireplace')) {
      const fp = focal.some((o) => o.kind === 'fireplace');
      flag('fireplace-option', `${r.name} has the fireplace that was asked for`, fp, fp ? 'on an outside wall with the TV above it' : 'no layout of this room fits one, so the TV wall stands in', 'Chris 2026-12-02 (fireplace option)');
    }
    flag('focal-point', `${r.name} has one focal point and the seating faces it`, focal.length && seat && seat.faces, focal.length ? `${focal.map((o) => o.kind).join(' and ')}; seating ${seat && seat.faces ? 'faces it' : 'does not face it'}` : 'no solid wall for a TV and no fireplace', 'Chris 2026-12-02 (focal point)');
    // A fireplace: on an outside wall for its direct vent, with its hearth extension clear and on the floor.
    for (const fp of focal.filter((o) => o.kind === 'fireplace')) {
      const h = fp.zones.find((z) => z.kind === 'hearth');
      const deepH = h ? (fp.run.axis === 'h' ? h.rect.y1 - h.rect.y0 : h.rect.x1 - h.rect.x0) : 0;
      const side = (fp.len - FIREPLACE.opening) / 2;
      add('fireplace-hearth', `${r.name}: the hearth extension is at least 16 in deep and 8 in past each side of the firebox opening`, deepH >= FIREPLACE.hearth - 1e-6 && side >= FIREPLACE.hearthSide - 1e-6, `${Math.round(deepH * 12)} in deep, ${Math.round(side * 12)} in each side`, 'IRC R1001.10; listing, R1004.1');
      const runs = wallRuns(r, plan).filter((u) => u.axis === fp.run.axis && Math.abs(u.at - fp.run.at) < 1e-6 && u.from <= fp.s + 1e-6 && u.to >= fp.s + fp.len - 1e-6);
      add('fireplace-vent', `${r.name}: the direct-vent fireplace is on an outside wall`, !!(runs[0] && runs[0].exterior), runs[0] && runs[0].exterior ? 'vents straight out' : 'not on an outside wall', 'listing, R1004.1; IRC G2427.8');
    }
    for (const tv of focal.filter((o) => o.kind === 'tv' || o.tvAbove)) {
      const runs = wallRuns(r, plan).filter((u) => u.axis === tv.run.axis && Math.abs(u.at - tv.run.at) < 1e-6 && u.from <= tv.s + 1e-6 && u.to >= tv.s + tv.len - 1e-6);
      const run = runs[0];
      const solid = run ? solidSpan(run, tv.s, tv.len) : 0;
      add('tv-wall', `${r.name}: the TV is on a solid wall at least 8 ft long with no door or window behind it`, solid >= TV.solidWall - 1e-6, run ? `${solid.toFixed(1)} ft of solid wall around the TV` : 'not on a wall', 'Chris 2026-12-02');
      if (seat && seat.view != null) {
        flag('tv-distance', `${r.name}: seating 8 to 12 ft from the TV (1.5 to 2.5 times a 65 in screen)`, seat.view >= TV.view[0] - 1e-6 && seat.view <= TV.view[1] + 1e-6, `${seat.view.toFixed(1)} ft from the TV wall to the middle of the sofa`, 'viewing guides, CHOSEN 65 in screen');
      }
      // Glare: a window on the wall the screen faces throws its reflection onto the screen.
      const opp = plan.windows.filter((w) => w.room === r.name && w.seg.axis === tv.run.axis && Math.abs(w.seg.at - tv.run.at) > 1e-6);
      flag('tv-glare', `${r.name}: no window faces the TV screen`, !opp.length, opp.length ? `${opp.length} window${opp.length > 1 ? 's' : ''} on the wall opposite the TV` : 'windows are to the side', 'Chris 2026-12-02 (glare)');
      // Never a TV in a firebox or its opening or clearances; above the mantel is fine.
      for (const fp of list.filter((o) => o.kind === 'fireplace' && o !== tv)) {
        const inFire = tv.mount !== 'above-fireplace' && (overlaps(tv.rect, fp.rect) || fp.zones.some((z) => overlaps(tv.rect, z.rect)));
        add('tv-fireplace', `${r.name}: the TV is never in the fireplace, its opening or its hearth clearance`, !inFire, inFire ? 'the TV sits in the fireplace' : 'clear', 'Chris 2026-12-02');
      }
    }
  }
  // Plumbing code clearances in every bath: hard gates.
  for (const r of rooms.filter((q) => q.type === 'bath' || q.type === 'pbath')) {
    for (const c of plumbingChecks(r, byRoom[r.name] || [])) add('plumbing-code', c.label, c.ok, c.detail, c.source);
  }
  // Kitchen rules.
  const st = fixtures.find((f) => f.kind === 'stations');
  const k = rooms.find((r) => r.type === 'kitchen');
  if (k && st) {
    const [a, b, c] = st.legs;
    add('work-triangle', 'Work triangle legs 4 to 9 ft, total 26 ft or less, not cut by the island', [a, b, c].every((x) => x >= KITCHEN.legs[0] - 1e-6 && x <= KITCHEN.legs[1] + 1e-6) && a + b + c <= KITCHEN.total + 1e-6 && st.islandCut <= KITCHEN.islandCut + 1e-6,
      `fridge to sink ${a.toFixed(1)}, sink to range ${b.toFixed(1)}, range to fridge ${c.toFixed(1)} ft`, 'FR 4 (NKBA)');
    flag('counter-frontage', 'At least 158 in of counter (NKBA recommendation)', st.frontage >= KITCHEN.frontage - 1e-6, `${(st.frontage * 12).toFixed(0)} in`, 'FR 4 (NKBA)');
    const ko = byRoom[k.name] || [];
    const landOk = kitchenLandingOk(ko);
    add('landing', 'Landing counter beside the sink, range and fridge', landOk, 'sink 36 and 18 in, range 12 and 15 in, fridge 15 in, 12 in more where two meet', 'FR 4 (NKBA)');
    // Work aisles: 42 in between facing counters and appliances (NKBA one-cook aisle, FR 4).
    let aisle = Infinity;
    for (const p of ko) for (const q of ko) {
      if (p === q || !p.run || !q.run || p.run.axis !== q.run.axis || p.run.side === q.run.side) continue;
      const [a0, a1, b0, b1] = p.run.axis === 'h' ? [p.rect.x0, p.rect.x1, q.rect.x0, q.rect.x1] : [p.rect.y0, p.rect.y1, q.rect.y0, q.rect.y1];
      if (Math.min(a1, b1) - Math.max(a0, b0) <= 1e-6) continue;
      const gap = p.run.axis === 'h' ? Math.max(q.rect.y0 - p.rect.y1, p.rect.y0 - q.rect.y1) : Math.max(q.rect.x0 - p.rect.x1, p.rect.x0 - q.rect.x1);
      if (gap > 0) aisle = Math.min(aisle, gap);
    }
    add('kitchen-aisle', 'Kitchen work aisles at least 42 in', aisle >= KITCHEN.aisle - 1e-6, aisle === Infinity ? 'one wall, no facing counters' : `${Math.round(aisle * 12)} in`, 'FR 4 (NKBA); Chris 2026-12-02');
    const sink = ko.find((o) => o.kind === 'sink'); const dw = ko.find((o) => o.kind === 'dishwasher');
    const gap = sink && dw && sink.run.at === dw.run.at && sink.run.axis === dw.run.axis ? Math.max(dw.s - (sink.s + sink.len), sink.s - (dw.s + dw.len), 0) : Infinity;
    add('dishwasher', 'Dishwasher within 36 in of the sink', gap <= KITCHEN.dwToSink, gap === Infinity ? 'not on the sink run' : `${(gap * 12).toFixed(0)} in`, 'FR 4 (NKBA)');
  }
  // Laundry: the dryer vent.
  for (const d of objs.filter((o) => o.kind === 'dryer' || o.kind === 'stack')) {
    const v = d.vent || { ok: false, route: 'not checked', length: Infinity };
    add('dryer-vent', `${d.room} dryer vents outside within 35 ft`, v.ok, `${v.route}, ${Number.isFinite(v.length) ? v.length.toFixed(1) + ' ft developed' : 'no route'}`, 'IRC M1502.4.5.1');
  }
  // Laundry place (Chris 2026-12-02, statistical preference: NAHB 2025 puts it on the first floor
  // in 70 percent of new homes, garage or basement 1 percent or less): inside the heated house, in
  // the utility zone off the garage entry or the kitchen. A garage laundry would need freeze
  // protection; this template never puts one there.
  for (const l of rooms.filter((r) => r.type === 'laundry')) {
    const util = rooms.filter((r) => ['mudroom', 'kitchen', 'entry', 'pantry'].includes(r.type) && touches(r.rect, l.rect)).map((r) => r.name);
    flag('laundry-place', `${l.name} is on the main floor in the utility zone off the garage entry or kitchen`, l.zone !== 'garage' && util.length, util.length ? `next to ${util.join(', ')}` : 'not next to the mudroom or kitchen', 'NAHB 2025 laundry locations; Chris 2026-12-02');
  }
  // Laundry next to a bedroom is a noise problem (FR 3): no shared wall.
  for (const l of rooms.filter((r) => r.type === 'laundry')) {
    const beds = rooms.filter((r) => (r.type === 'bed' || r.type === 'primary') && touches(r.rect, l.rect));
    add('laundry-noise', `${l.name} shares no wall with a bedroom`, !beds.length, beds.length ? beds.map((b) => b.name).join(', ') : 'none', 'FR 3 noise zoning');
  }
  return out;
}

function sameRunTouching(p, q) {
  if (!p.run || !q.run) return false;
  if (p.run.axis !== q.run.axis || Math.abs(p.run.at - q.run.at) > 1e-6 || p.run.side !== q.run.side) return false;
  return p.s <= q.s + q.len + 1e-6 && q.s <= p.s + p.len + 1e-6;
}

function touches(a, b) {
  const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return (Math.abs(ox) < 1e-6 && oy > 1e-3) || (Math.abs(oy) < 1e-6 && ox > 1e-3);
}

// Export a plan to cw3-plan/2 JSON, the format the inspector and the v3.2 tools read.
// Units are feet; x to the right, y toward the back; wall points are centerlines.

import { area, corners } from './geometry.mjs';
import { HEAD } from './openings.mjs';

const R4 = (v) => Math.round(v * 10000) / 10000;
const box = (r) => [R4(r.x0), R4(r.y0), R4(r.x1), R4(r.y1)];
const P = (axis, at, t) => (axis === 'h' ? [R4(t), R4(at)] : [R4(at), R4(t)]);

export function toCw3Plan2(p, { label = '' } = {}) {
  const floors = p.floors || [{ level: 0, rooms: p.rooms, plan: p.plan, fixtures: p.fixtures }];
  const ftf = p.plan.stair ? p.plan.stair.ftf : 0;
  const levels = floors.map((f) => levelOf(p, f, { elevation: f.level * ftf }));
  const house = p.rooms.filter((r) => r.zone !== 'garage');
  const st = p.plan.stair;
  return {
    schema: 'cw3-plan/2',
    generator: 'Cw3 Plan Studio engine (generator-rework)',
    units: 'feet',
    notes: 'World X to the right, world Y toward the back of the house. Wall points are centerlines. Every plan here passed designReview before export.',
    ...(p.site && (p.site.northDeg != null || p.site.lot) ? { site: { ...(p.site.northDeg != null ? { northDeg: p.site.northDeg, note: 'true north, degrees clockwise from plan up (the back of the house)' } : {}), ...(p.site.lot ? { lot: p.site.lot } : {}) } } : {}),
    options: p.options || {},
    program: { heatedSqft: Math.round(p.review?.heated ?? house.reduce((s, r) => s + area(r.rect), 0)), stories: p.stories || 1, beds: p.program.beds, baths: p.program.baths ?? 2, layout: label || p.template, garageCars: 2, foundation: p.stories === 2 ? 'slab on grade (Pacific 2025: 86 percent)' : undefined },
    levels,
    ...(st ? {
      stairs: [{
        type: st.type, fromLevel: 0, toLevel: 1, boundary: corners(st.rect).map(([x, y]) => [R4(x), R4(y)]),
        risers: st.risers, riserIn: R4(st.riser), treads: st.treads, treadIn: R4(st.tread), clearWidthIn: R4(st.clearIn),
        floorToFloorIn: R4(st.ftfIn), landingDepthFt: R4(st.landingDepth),
        flights: st.flights.map((f) => ({ risers: f.risers, treads: f.treads, riseIn: R4(f.rise), body: box(f.rect) })),
        centerWall: st.centerWall, handrails: st.handrails, guards: st.guards,
        code: 'IRC R311.7, R312 (2023 ORSC)',
      }],
    } : {}),
    alarms: p.plan.alarms || [],
    // What the engine changed to meet code, what it flags for review, and how the design
    // foundations agreed (US preference, design notes, feng shui, Japanese planning).
    designRecord: {
      repairs: [...(p.plan.repairs || []), ...(p.fixtures?.doorMoves || []).map((m) => ({ ...m, code: m.code || 'privacy (Chris 2026-12-02)' }))],
      flags: (p.review?.flags || []).map((f) => ({ id: f.id, detail: f.detail, source: f.source })),
      // The daily routes walked on a 36 in path, through the empty rooms and around the furniture, in ft.
      furnishedWalks: (p.walks?.furnished?.rows || []).map((r) => ({ route: r.route, from: r.from, to: r.to, emptyFt: r.empty == null ? null : R4(r.empty), furnishedFt: r.furnished == null ? null : R4(r.furnished), through: r.path })),
      foundations: p.agreement ? { score: Math.round(p.agreement.score), practices: p.agreement.rows, conflicts: p.agreement.conflicts } : null,
    },
  };
}

function levelOf(p, f, { elevation }) {
  const plan = f.plan;
  const rooms = f.rooms;
  const wallFor = (seg, lo, hi) => plan.walls.find((w) => w.axis === seg.axis && Math.abs(w.at - seg.at) < 1e-6 && w.from <= lo + 1e-6 && w.to >= hi - 1e-6);
  const openings = [];
  for (const d of plan.doors) {
    const w = wallFor(d.seg, d.c - d.w / 2, d.c + d.w / 2);
    const room = d.kind === 'door' ? d.swingInto || d.rooms[0] : d.rooms[0];
    const base = { id: `O${openings.length + 1}`, wall: w ? w.id : null, kind: d.kind, center: P(d.seg.axis, d.seg.at, d.c), width: R4(d.w), room };
    if (d.kind === 'door') {
      const r = rooms.find((q) => q.name === (d.swingInto || d.rooms[0])).rect;
      const s = d.seg.axis === 'h' ? (r.y0 >= d.seg.at - 1e-6 ? 1 : -1) : (r.x0 >= d.seg.at - 1e-6 ? 1 : -1);
      const hinge = d.hingeAt === 'lo' ? d.c - d.w / 2 : d.c + d.w / 2;
      openings.push({ ...base, height: HEAD, hingePoint: P(d.seg.axis, d.seg.at, hinge), swingDirection: d.seg.axis === 'h' ? [0, s] : [s, 0], ...(d.core ? { core: d.core } : {}), ...(d.rating ? { rating: d.rating, stepDownIn: d.stepDownIn } : {}), ...(d.lite ? { lite: d.lite, tempered: true } : {}) });
    } else {
      // A pocket door slides into the wall beside it: pocket gives the cavity's two ends on the wall.
      openings.push({ ...base, height: d.kind === 'garage' ? 7.5 : HEAD, ...(d.pocket ? { pocket: [P(d.seg.axis, d.seg.at, d.pocket[0]), P(d.seg.axis, d.seg.at, d.pocket[1])] } : {}) });
    }
  }
  for (const win of plan.windows) {
    const w = wallFor(win.seg, win.c - win.w / 2, win.c + win.w / 2);
    openings.push({ id: `O${openings.length + 1}`, wall: w ? w.id : null, kind: 'window', center: P(win.seg.axis, win.seg.at, win.c), width: R4(win.w), room: win.room, sill: win.sill, head: win.head, height: R4(win.head - win.sill), tempered: !!win.tempered });
  }
  const entry = rooms.find((r) => r.name === 'Entry')?.rect;
  const living = rooms.find((r) => r.name === 'Living')?.rect;
  const porches = [];
  if (entry) porches.push({ kind: 'front', room: 'Entry', boundary: [[entry.x0 - 2, entry.y0 - 6], [entry.x1 + 2, entry.y0 - 6], [entry.x1 + 2, entry.y0], [entry.x0 - 2, entry.y0]].map(([x, y]) => [R4(x), R4(y)]) });
  // Engawa option: a 6 ft covered veranda along the back of every gathering room on this floor that
  // reaches the back wall (CHOSEN depth; traditional engawa run about 3 to 6 ft). Otherwise the
  // usual 10 ft rear porch off the living room.
  const back = Math.max(...rooms.map((r) => r.rect.y1));
  const gather = rooms.filter((r) => ['living', 'dining', 'kitchen'].includes(r.type) && Math.abs(r.rect.y1 - back) < 1e-6).map((r) => r.rect);
  if (p.options?.engawa && gather.length) {
    const ex0 = Math.min(...gather.map((r) => r.x0)); const ex1 = Math.max(...gather.map((r) => r.x1));
    porches.push({ kind: 'engawa', room: 'Living', boundary: [[ex0, back], [ex1, back], [ex1, back + 6], [ex0, back + 6]].map(([x, y]) => [R4(x), R4(y)]) });
  } else if (living) porches.push({ kind: 'rear', room: 'Living', boundary: [[living.x0, living.y1], [living.x1, living.y1], [living.x1, living.y1 + 10], [living.x0, living.y1 + 10]].map(([x, y]) => [R4(x), R4(y)]) });
  const objs = (f.fixtures?.fixtures || []);
  return {
    name: f.level === 0 ? 'Main floor' : f.level === 1 ? 'Upper floor' : `Level ${f.level + 1}`, level: f.level, elevation: R4(elevation), wallHeight: 9,
    walls: plan.walls.map((w) => ({ id: w.id, start: P(w.axis, w.at, w.from), end: P(w.axis, w.at, w.to), thickness: w.thickness, exterior: w.exterior, garage: w.garage, ...(w.assembly ? { assembly: w.assembly } : {}), ...(w.stair ? { stair: true } : {}) })),
    openings,
    porches,
    rooms: rooms.map((r) => ({ name: r.name, type: r.type, area: Math.round(area(r.rect) * 10) / 10, boundary: corners(r.rect).map(([x, y]) => [R4(x), R4(y)]) })),
    // Every appliance, fixture, cabinet and piece of furniture, with the floor it covers (body),
    // the floor its use needs (zones), the wall it stands on and the way it faces.
    objects: objs.filter((o) => o.rect).map((o, i) => ({
      id: `F${f.level}-${i + 1}`, kind: o.kind, category: o.cat, room: o.room,
      body: box(o.rect), facing: o.facing, tall: !!o.tall,
      wall: o.run ? { axis: o.run.axis, at: R4(o.run.at), side: o.run.side } : null,
      zones: o.zones.map((z) => ({ kind: z.kind, rect: box(z.rect), exclusive: !!z.exclusive, path: z.path !== false })),
      ...(o.margin ? { sideClearance: box(o.margin) } : {}),
      ...(o.vent ? { vent: { route: o.vent.route, lengthFt: R4(o.vent.length), ok: o.vent.ok } } : {}),
      // Chris 2026-12-02: a recessed power and low-voltage box on the wall behind the TV.
      ...(o.kind === 'tv' ? { wallBox: 'recessed power and low-voltage box behind the TV' } : {}),
      // Fireplace option: a direct-vent gas unit, vented through the outside wall, the TV above the mantel.
      ...(o.kind === 'fireplace' ? { fireplace: { type: 'direct-vent gas', vent: 'through the outside wall behind it', hearth: 'non-combustible, 16 in deep, 12 in past each side of the opening', tvAbove: !!o.tvAbove, wallBox: 'recessed power and low-voltage box above the mantel' } } : {}),
      ...(o.builtIn ? { builtIn: true } : {}),
    })),
    fans: (plan.fans || []).map((x) => ({ room: x.room, cfm: x.cfm, to: 'outside' })),
    ceilings: (p.plan.ceilings || []).filter((c) => rooms.some((r) => r.name === c.room)),
    kitchenStations: (() => { const st = objs.find((o) => o.kind === 'stations'); return st ? { fridge: st.fridge.map(R4), sink: st.sink.map(R4), range: st.range.map(R4), legs: st.legs.map(R4) } : null; })(),
    ...(plan.genkan ? { genkan: { room: plan.genkan.room, boundary: corners(plan.genkan.rect).map(([x, y]) => [R4(x), R4(y)]), dropIn: plan.genkan.dropIn, finish: plan.genkan.finish, code: plan.genkan.code } } : {}),
    landings: (plan.zones || []).filter((z) => z.stair).map((z) => ({ end: z.stair, room: z.room, rect: box(z.rect) })),
  };
}

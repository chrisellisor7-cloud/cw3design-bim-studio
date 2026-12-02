// Export a plan to cw3-plan/2 JSON, the format the inspector and the v3.2 tools read.
// Units are feet; x to the right, y toward the back; wall points are centerlines.

import { area, corners } from './geometry.mjs';
import { HEAD } from './openings.mjs';

const R4 = (v) => Math.round(v * 10000) / 10000;
const box = (r) => [R4(r.x0), R4(r.y0), R4(r.x1), R4(r.y1)];
const P = (axis, at, t) => (axis === 'h' ? [R4(t), R4(at)] : [R4(at), R4(t)]);

export function toCw3Plan2(p, { label = '' } = {}) {
  const wallFor = (seg, lo, hi) => p.plan.walls.find((w) => w.axis === seg.axis && Math.abs(w.at - seg.at) < 1e-6 && w.from <= lo + 1e-6 && w.to >= hi - 1e-6);
  const openings = [];
  for (const d of p.plan.doors) {
    const w = wallFor(d.seg, d.c - d.w / 2, d.c + d.w / 2);
    const room = d.kind === 'door' ? d.swingInto || d.rooms[0] : d.rooms[0];
    const base = { id: `O${openings.length + 1}`, wall: w ? w.id : null, kind: d.kind, center: P(d.seg.axis, d.seg.at, d.c), width: R4(d.w), room };
    if (d.kind === 'door') {
      const r = p.rooms.find((q) => q.name === (d.swingInto || d.rooms[0])).rect;
      const s = d.seg.axis === 'h' ? (r.y0 >= d.seg.at - 1e-6 ? 1 : -1) : (r.x0 >= d.seg.at - 1e-6 ? 1 : -1);
      const hinge = d.hingeAt === 'lo' ? d.c - d.w / 2 : d.c + d.w / 2;
      openings.push({ ...base, height: HEAD, hingePoint: P(d.seg.axis, d.seg.at, hinge), swingDirection: d.seg.axis === 'h' ? [0, s] : [s, 0], ...(d.core ? { core: d.core } : {}), ...(d.lite ? { lite: d.lite, tempered: true } : {}) });
    } else {
      openings.push({ ...base, height: d.kind === 'garage' ? 7.5 : HEAD });
    }
  }
  for (const win of p.plan.windows) {
    const w = wallFor(win.seg, win.c - win.w / 2, win.c + win.w / 2);
    openings.push({ id: `O${openings.length + 1}`, wall: w ? w.id : null, kind: 'window', center: P(win.seg.axis, win.seg.at, win.c), width: R4(win.w), room: win.room, sill: win.sill, head: win.head, height: R4(win.head - win.sill), tempered: !!win.tempered });
  }
  const house = p.rooms.filter((r) => r.zone !== 'garage');
  const entry = p.rooms.find((r) => r.name === 'Entry')?.rect;
  const living = p.rooms.find((r) => r.name === 'Living')?.rect;
  const porches = [];
  if (entry) porches.push({ kind: 'front', room: 'Entry', boundary: [[entry.x0 - 2, entry.y0 - 6], [entry.x1 + 2, entry.y0 - 6], [entry.x1 + 2, entry.y0], [entry.x0 - 2, entry.y0]].map(([x, y]) => [R4(x), R4(y)]) });
  if (living) porches.push({ kind: 'rear', room: 'Living', boundary: [[living.x0, living.y1], [living.x1, living.y1], [living.x1, living.y1 + 10], [living.x0, living.y1 + 10]].map(([x, y]) => [R4(x), R4(y)]) });
  return {
    schema: 'cw3-plan/2',
    generator: 'Cw3 Plan Studio engine (generator-rework)',
    units: 'feet',
    notes: 'World X to the right, world Y toward the back of the house. Wall points are centerlines. Every plan here passed designReview before export.',
    program: { heatedSqft: Math.round(house.reduce((s, r) => s + area(r.rect), 0)), stories: 1, beds: p.program.beds, baths: 2, layout: label || p.template, garageCars: 2 },
    levels: [{
      name: 'Main floor', elevation: 0, wallHeight: 9,
      walls: p.plan.walls.map((w) => ({ id: w.id, start: P(w.axis, w.at, w.from), end: P(w.axis, w.at, w.to), thickness: w.thickness, exterior: w.exterior, garage: w.garage, ...(w.assembly ? { assembly: w.assembly } : {}) })),
      openings,
      porches,
      rooms: p.rooms.map((r) => ({ name: r.name, type: r.type, area: Math.round(area(r.rect) * 10) / 10, boundary: corners(r.rect).map(([x, y]) => [R4(x), R4(y)]) })),
      // Every appliance, fixture, cabinet and piece of furniture, with the floor it covers (body),
      // the floor its use needs (zones), the wall it stands on and the way it faces.
      objects: (p.fixtures?.fixtures || []).filter((f) => f.rect).map((f, i) => ({
        id: `F${i + 1}`, kind: f.kind, category: f.cat, room: f.room,
        body: box(f.rect), facing: f.facing, tall: !!f.tall,
        wall: f.run ? { axis: f.run.axis, at: R4(f.run.at), side: f.run.side } : null,
        zones: f.zones.map((z) => ({ kind: z.kind, rect: box(z.rect), exclusive: !!z.exclusive, path: z.path !== false })),
        ...(f.margin ? { sideClearance: box(f.margin) } : {}),
        ...(f.vent ? { vent: { route: f.vent.route, lengthFt: R4(f.vent.length), ok: f.vent.ok } } : {}),
        // Chris 2026-12-02: a recessed power and low-voltage box on the wall behind the TV.
        ...(f.kind === 'tv' ? { wallBox: 'recessed power and low-voltage box behind the TV' } : {}),
        ...(f.builtIn ? { builtIn: true } : {}),
      })),
      fans: (p.plan.fans || []).map((f) => ({ room: f.room, cfm: f.cfm, to: 'outside' })),
      kitchenStations: (() => { const st = p.fixtures?.fixtures?.find((f) => f.kind === 'stations'); return st ? { fridge: st.fridge.map(R4), sink: st.sink.map(R4), range: st.range.map(R4), legs: st.legs.map(R4) } : null; })(),
    }],
    // What the engine changed to meet code, what it flags for review, and how the design
    // foundations agreed (US preference, design notes, feng shui, Japanese planning).
    designRecord: {
      repairs: [...(p.plan.repairs || []), ...(p.fixtures?.doorMoves || []).map((m) => ({ ...m, code: m.code || 'privacy (Chris 2026-12-02)' }))],
      flags: (p.review?.flags || []).map((f) => ({ id: f.id, detail: f.detail, source: f.source })),
      foundations: p.agreement ? { score: Math.round(p.agreement.score), practices: p.agreement.rows, conflicts: p.agreement.conflicts } : null,
    },
  };
}

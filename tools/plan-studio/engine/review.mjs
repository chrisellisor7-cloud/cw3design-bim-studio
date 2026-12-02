// designReview: the hard gate. Every check here must pass or the plan is not scored, priced or
// drawn. Each check names the rule it enforces and where the rule comes from: the fundamentals
// report (FR), DESIGN-NOTES 2026-12-01 (DN), the VLM review checklist gate IDs the inspector uses
// (D4, D6, D11, A4, A12, A14), Chris's spec of 2026-12-02 (SPEC), and the IRC where it applies.

import { area, minDim, aspect, overlaps, width, depth } from './geometry.mjs';
import { shortest, neighbors } from './graph.mjs';
import { HEAD, RETURN, runDepth } from './openings.mjs';
import { checkObjects } from './furnish.mjs';

const FR = 'fundamentals report 2026-10-16';
const DN = 'DESIGN-NOTES 2026-12-01';
const SPEC = 'Chris spec 2026-12-02';
const CL = 'VLM review checklist';

export const LIMITS = {
  hallMin: 3.0,            // 36 in, SPEC and IRC R311.6
  aspect: 1.62,            // every habitable room up to the golden ratio, about 1 to 1.618 (Chris, 2026-12-02)
  habitableArea: 70,       // A4, IRC R304
  habitableDim: 7,         // A4, IRC R304
  doorMin: 3.0,            // 36 in doors on the main floor (FR 8, DN)
  egressSill: 44 / 12,     // IRC R310.2.2
  egressClear: 5.7,        // IRC R310.2.1, net clear sf
  daylight: 0.08,          // glazing at least 8 percent of floor area (IRC R303.1)
  daylightDepth: 2 * HEAD, // a window wall lights about twice the head height into a room (FR)
  circulationShare: 0.15,  // FR 2: circulation about 10 to 15 percent
};

const BEDS = new Set(['bed', 'primary']);
const SKIP_D11 = new Set(['storage', 'wic', 'bath', 'pbath', 'pantry']);

export function designReview(ctx) {
  const { program, adjacency, rooms, plan, fixtures, graph: g } = ctx;
  const checks = [];
  const add = (id, rule, ok, detail, source) => checks.push({ id, rule, ok: !!ok, detail, source });
  const byName = Object.fromEntries(rooms.map((r) => [r.name, r]));
  const house = rooms.filter((r) => r.zone !== 'garage');
  const heated = house.reduce((s, r) => s + area(r.rect), 0);

  // Program: every room is there, inside its size range, and wide enough.
  for (const s of program.rooms) {
    const r = byName[s.name];
    if (!r) { add('program', `${s.name} is in the plan`, false, 'missing', SPEC); continue; }
    const a = area(r.rect);
    const ok = a >= s.lo - 0.05 && a <= s.hi + 0.05 && minDim(r.rect) >= s.minDim - 1e-6;
    add('program', `${s.name} size`, ok, `${a.toFixed(0)} sf (range ${s.lo} to ${s.hi}), narrowest ${minDim(r.rect).toFixed(2)} ft (at least ${s.minDim})`, SPEC);
  }

  // Circulation.
  for (const r of rooms.filter((q) => q.type === 'hall')) {
    add('hall-width', `${r.name} at least 36 in wide`, minDim(r.rect) >= LIMITS.hallMin - 1e-6, `${(minDim(r.rect) * 12).toFixed(0)} in`, `${SPEC}; IRC R311.6`);
  }
  const circ = house.filter((r) => r.zone === 'circulation').reduce((s, r) => s + area(r.rect), 0);
  add('circulation-share', 'Circulation is no more than 15 percent of the floor', circ / heated <= LIMITS.circulationShare + 1e-9,
    `${((circ / heated) * 100).toFixed(1)} percent (${circ.toFixed(0)} of ${heated.toFixed(0)} sf)`, `${FR} 2`);

  // Room shape and size.
  for (const r of rooms) {
    if (!r.habitable) continue;
    const lim = LIMITS.aspect;
    const q = aspect(r.rect);
    add('D4', `${r.name} proportion`, q <= lim + 1e-6, `long side over short side ${q.toFixed(2)} (limit ${lim})`, `${CL} D4; ${SPEC}`);
    add('A4', `${r.name} minimum size`, area(r.rect) >= LIMITS.habitableArea && minDim(r.rect) >= LIMITS.habitableDim,
      `${area(r.rect).toFixed(0)} sf, narrowest ${minDim(r.rect).toFixed(1)} ft`, `${CL} A4; IRC R304; ${SPEC}`);
  }
  const beds = rooms.filter((r) => BEDS.has(r.type));
  const prim = rooms.find((r) => r.type === 'primary');
  if (prim) {
    const bigger = beds.filter((b) => b !== prim && area(b.rect) >= area(prim.rect) - 1e-6);
    add('primary-largest', 'The primary bedroom is the largest bedroom', !bigger.length,
      bigger.length ? `${bigger.map((b) => b.name).join(', ')} is as large or larger` : `${area(prim.rect).toFixed(0)} sf`, SPEC);
  }

  // Adjacency: required links exist as doors or openings, keep-aparts never connect.
  const connected = (a, b) => neighbors(g, a).includes(b);
  for (const l of adjacency) {
    if (l.need === 'required') {
      add('adjacency', `${l.a} ${l.kind === 'open' ? 'opens to' : 'has a door to'} ${l.b}`, connected(l.a, l.b),
        connected(l.a, l.b) ? 'present' : (plan.problems.find((p) => p.link === l)?.detail || 'not connected'), `adjacency graph: ${l.reason}`);
    } else if (l.need === 'avoid') {
      add('keep-apart', `No door or opening between ${l.a} and ${l.b}`, !connected(l.a, l.b), connected(l.a, l.b) ? 'they connect' : 'apart', `adjacency graph: ${l.reason}`);
    }
  }

  // Routes.
  const others = Object.keys(g.nodes).filter((n) => n !== 'outside');
  for (const x of rooms.filter((r) => r.type === 'living' || BEDS.has(r.type))) {
    const cut = [];
    const pool = others.filter((n) => n !== x.name && !SKIP_D11.has(g.nodes[n].type));
    for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) {
      if (shortest(g, pool[i], pool[j]) && !shortest(g, pool[i], pool[j], (n) => n !== x.name)) cut.push(`${pool[i]} to ${pool[j]}`);
    }
    add('D11', `${x.name} is never the only way between two rooms`, !cut.length, cut.length ? `only route for ${cut.slice(0, 3).join(', ')}` : 'no route depends on it', `${CL} D11; ${SPEC}`);
  }
  const gar = rooms.find((r) => r.zone === 'garage');
  if (gar) {
    const into = neighbors(g, gar.name).filter((n) => n !== 'outside');
    const bad = into.filter((n) => !['mudroom', 'laundry'].includes(g.nodes[n].type));
    add('A12', 'The garage door into the house opens into a service room', into.length && !bad.length,
      into.length ? `opens into ${into.join(', ')}` : 'no door into the house', `${CL} A12; ${SPEC}`);
  }
  const baths = rooms.filter((r) => r.type === 'bath' || r.type === 'pbath');
  for (const b of beds) {
    const routes = baths.map((t) => shortest(g, b.name, t.name, (n) => !['living', 'kitchen', 'dining', 'bed', 'primary'].includes(g.nodes[n].type))).filter(Boolean);
    add('A14', `${b.name} reaches a bath without crossing a living space or another bedroom`, routes.length,
      routes.length ? `via ${routes.sort((p, q) => p.len - q.len)[0].path.join(' > ')}` : 'no such route', `${CL} A14`);
    const viaCirc = neighbors(g, b.name).some((n) => g.nodes[n].zone === 'circulation');
    add('bed-door', `${b.name} opens off the hall or the entry`, viaCirc, viaCirc ? 'yes' : 'its doors lead only to other rooms', `${SPEC}; ${FR} 2`);
  }
  for (const b of rooms.filter((r) => r.type === 'bath')) {
    const p = shortest(g, 'Entry', b.name, (n) => !BEDS.has(g.nodes[n].type));
    add('bath-access', `${b.name} is reached without going through a bedroom`, p, p ? `via ${p.path.join(' > ')}` : 'only through a bedroom', `${FR} 2`);
  }
  const carry = shortest(g, 'Kitchen', 'Dining');
  add('D6', 'Kitchen and dining share an opening and the hot carry crosses no room', connected('Kitchen', 'Dining') && carry && !carry.crossed.length,
    carry ? `route ${carry.path.join(' > ')}` : 'no route', `${CL} D6; ${FR} 4`);

  // Exterior doors.
  const ext = plan.doors.filter((d) => d.exterior);
  const front = ext.find((d) => d.kind === 'door' && d.rooms[0] === 'Entry');
  add('front-door', 'The front door opens into the entry', front, front ? `${(front.w * 12).toFixed(0)} in front door` : 'none', SPEC);
  const garIn = plan.doors.find((d) => d.rooms.includes('Garage') && d.rooms.includes('Mudroom'));
  const sideIn = ext.find((d) => d.kind === 'door' && d.rooms[0] === 'Mudroom');
  add('service-door', 'The garage or a side door opens into the mudroom', garIn || sideIn, garIn ? 'garage door into the mudroom' : sideIn ? 'side door into the mudroom' : 'none', SPEC);

  // Doors: width, returns, swings.
  for (const d of plan.doors.filter((q) => q.kind === 'door')) {
    const closet = d.rooms.some((n) => byName[n]?.type === 'storage');
    if (!closet) add('door-width', `Door ${d.rooms.join(' to ')} is 36 in`, d.w >= LIMITS.doorMin - 1e-6, `${(d.w * 12).toFixed(0)} in`, `${FR} 8; ${DN}`);
    const wall = plan.walls.find((w) => w.axis === d.seg.axis && Math.abs(w.at - d.seg.at) < 1e-6 && w.from <= d.c - d.w / 2 + 1e-6 && w.to >= d.c + d.w / 2 - 1e-6);
    const ret = wall ? Math.min(d.c - d.w / 2 - wall.from, wall.to - (d.c + d.w / 2)) : -1;
    add('door-returns', `Door ${d.rooms.join(' to ')} has 4 in of wall each side`, wall && ret >= RETURN - 1e-6,
      wall ? `${(ret * 12).toFixed(1)} in` : 'not inside one wall', 'v3.2 plan_fixes door returns; ' + DN);
  }
  const zones = plan.zones;
  for (let i = 0; i < zones.length; i++) {
    for (let j = i + 1; j < zones.length; j++) {
      if (zones[i].room !== zones[j].room || !overlaps(zones[i].rect, zones[j].rect)) continue;
      if (zones[i].kind === 'approach' && zones[j].kind === 'approach') continue;
      add('door-swing', `Two door swings collide in ${zones[i].room}`, false, 'the swing of one door hits another door or its approach', `${FR} 2`);
    }
  }
  const bodies = fixtures.fixtures.filter((f) => f.rect);
  let swingHits = 0;
  for (const z of zones) for (const f of bodies) {
    if (f.room === z.room && overlaps(z.rect, f.rect)) {
      swingHits++;
      add('door-swing', `A door in ${z.room} clears the ${f.kind}`, false, `the door ${z.kind} area overlaps the ${f.kind}`, `${FR} 2; ${SPEC}`);
    }
  }
  if (!swingHits) add('door-swing', 'No door swings into a fixture or another door', true, `${zones.length} door areas checked against ${bodies.length} fixtures`, `${FR} 2; ${SPEC}`);
  for (const p of fixtures.problems) add(p.code === 'kitchen-fit' ? 'kitchen' : 'objects', p.detail, false, p.detail, FR);
  // Every appliance, fixture, cabinet and piece of furniture: in its room, clear of halls, door
  // swings, windows and each other, with its use space reachable; kitchen, laundry and bath rules.
  const flags = [];
  for (const c of checkObjects(rooms, plan, fixtures.fixtures)) {
    if (c.flag) { if (!c.ok) flags.push({ id: c.id, rule: c.label, detail: c.detail, source: c.source }); continue; }
    add(c.id, c.label, c.ok, c.detail, c.source);
  }

  // Windows.
  for (const r of rooms.filter((q) => q.habitable)) {
    const wins = plan.windows.filter((w) => w.room === r.name);
    const glass = wins.reduce((s, w) => s + w.w * (w.head - w.sill), 0) + plan.doors.filter((d) => d.kind === 'slider' && d.rooms.includes(r.name)).reduce((s, d) => s + d.w * HEAD, 0);
    const need = LIMITS.daylight * area(r.rect);
    add('daylight', `${r.name} glazing is at least 8 percent of its floor`, glass >= need - 1e-6, `${glass.toFixed(1)} sf of glass, needs ${need.toFixed(1)}`, 'IRC R303.1; v3.2 plan_fixes daylight');
    const glassWalls = [...wins.map((w) => w.run), ...plan.doors.filter((d) => d.kind === 'slider' && d.rooms.includes(r.name)).map((d) => d.seg)];
    const lit = glassWalls.map((q) => runDepth(q, r.rect));
    const walls = new Set(glassWalls.map((q) => `${q.axis}${q.at}`)).size;
    const okDepth = lit.some((x) => x <= LIMITS.daylightDepth + 1e-6) || walls >= 2;
    add('daylight-depth', `${r.name} is lit within twice the window head height`, okDepth,
      lit.length ? `deepest reach ${Math.min(...lit).toFixed(1)} ft from a window wall, windows on ${walls} wall(s)` : 'no window', FR);
    if (BEDS.has(r.type)) {
      const eg = wins.find((w) => w.sill <= LIMITS.egressSill + 1e-6 && (w.w - 4 / 12) * (w.head - w.sill - 4 / 12) >= LIMITS.egressClear && w.w * 12 >= 20 && (w.head - w.sill) * 12 >= 24);
      add('egress', `${r.name} has an egress window`, eg, eg ? `${(eg.w * 12).toFixed(0)} in wide, sill ${(eg.sill * 12).toFixed(0)} in` : 'none', 'IRC R310');
    }
  }
  for (const w of plan.windows) {
    const near = plan.doors.some((d) => d.seg.axis === w.seg.axis && Math.abs(d.seg.at - w.seg.at) < 1e-6 && Math.max(d.c - d.w / 2 - (w.c + w.w / 2), w.c - w.w / 2 - (d.c + d.w / 2), 0) <= 2);
    const wet = (byName[w.room]?.type === 'bath' || byName[w.room]?.type === 'pbath') && w.sill < 5;
    if ((near || wet) && !w.tempered) add('tempered', `${w.room} window is safety glass`, false, near ? 'within 24 in of a door' : 'in a wet area', 'IRC R308.4; v3.2 plan_fixes');
  }
  for (const p of plan.problems.filter((q) => !q.link)) add(p.code, p.detail, false, p.detail, SPEC);

  const failures = checks.filter((c) => !c.ok);
  return { pass: failures.length === 0, checks, failures, flags, heated };
}

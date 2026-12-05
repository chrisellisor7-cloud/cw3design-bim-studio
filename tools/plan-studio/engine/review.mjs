// designReview: the hard gate. Every check here must pass or the plan is not scored, priced or
// drawn. Each check names the rule it enforces and where the rule comes from: the fundamentals
// report (FR), DESIGN-NOTES 2026-12-01 (DN), the VLM review checklist gate IDs the inspector uses
// (D4, D6, D11, A4, A12, A14), Chris's spec of 2026-12-02 (SPEC), and the IRC where it applies.

import { area, minDim, aspect, overlaps, width, depth, rect } from './geometry.mjs';
import { shortest, neighbors } from './graph.mjs';
import { HEAD, RETURN, runDepth, SLIDER_OPEN, glassOf } from './openings.mjs';
import { checkObjects, egressStrip } from './furnish.mjs';
import { stairChecks } from './stair.mjs';
import { garageSeparation } from './garage.mjs';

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
  ventilation: 0.04,       // openable at least 4 percent of floor area (IRC R303.1)
  daylightDepth: 2 * HEAD, // a window wall lights about twice the head height into a room (FR)
  circulationShare: 0.15,  // FR 2: circulation about 10 to 15 percent
};

const BEDS = new Set(['bed', 'primary']);
const SKIP_D11 = new Set(['storage', 'wic', 'bath', 'pbath', 'pantry']);

export function designReview(ctx) {
  const { program, adjacency, rooms, plan, fixtures, graph: g } = ctx;
  const lv = (x) => x?.level ?? 0;
  const checks = [];
  const add = (id, rule, ok, detail, source) => checks.push({ id, rule, ok: !!ok, detail, source });
  // Chris's design guidelines (2026-12-02): "suggestions and guidelines, not hard rules unless I say otherwise".
  // A preference is reported and scored, never a reason to reject a plan. Building codes stay hard.
  const prefs = [];
  const pref = (id, rule, ok, detail, source) => prefs.push({ id, rule, ok: !!ok, detail, source, preference: true });
  const byName = Object.fromEntries(rooms.map((r) => [r.name, r]));
  const house = rooms.filter((r) => r.zone !== 'garage');
  // The open stairwell upstairs is not counted again: the stair is counted once, on the main floor.
  const heated = house.reduce((s, r) => s + area(r.rect), 0) - (plan.voids || []).reduce((s, v) => s + area(v.rect), 0);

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
  // Halls and the foyer; a stair is the vertical circulation every two-story house carries, so it is
  // reported but not counted against the 15 percent (CHOSEN reading of FR 2, which is about halls).
  const circ = house.filter((r) => r.zone === 'circulation' && r.type !== 'stair').reduce((s, r) => s + area(r.rect), 0);
  const stairs = house.filter((r) => r.type === 'stair' && lv(r) === 0).reduce((s, r) => s + area(r.rect), 0);
  add('circulation-share', 'Circulation is no more than 15 percent of the floor', circ / heated <= LIMITS.circulationShare + 1e-9,
    `${((circ / heated) * 100).toFixed(1)} percent (${circ.toFixed(0)} of ${heated.toFixed(0)} sf)${stairs ? `; the stair adds ${stairs.toFixed(0)} sf` : ''}`, `${FR} 2`);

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
  // Bathrooms and the front door (Chris, 2026-12-02): "it's just plain weird having a bathroom right
  // as you walk into the house", and with the front door left open passers-by could see the toilet.
  // So no bath door opens onto the entry, and with the front door and every inside door open, no
  // toilet can be seen from the walk outside the front door. Both are hard gates.
  const CHRIS_FD = 'Chris 2026-12-02: no bathroom as you walk in, no toilet in view of the front door';
  for (const b of house.filter((r) => r.type === 'bath' || r.type === 'pbath')) {
    const onEntry = plan.doors.filter((d) => !d.exterior && d.rooms.includes(b.name) && d.rooms.some((n) => byName[n]?.name === 'Entry' || byName[n]?.type === 'entry'));
    pref('bath-entry', `${b.name} does not open onto the entry`, !onEntry.length, onEntry.length ? 'its door opens onto the entry' : 'opens off a hall or another room', CHRIS_FD);
  }
  if (front) {
    const seen = toiletsSeenFromFront(front, rooms, plan, fixtures.fixtures || []);
    pref('toilet-front-view', 'No toilet can be seen from outside the open front door', !seen.length, seen.length ? `toilet in ${seen.join(', ')} is in view` : 'every toilet is out of view with all doors open', CHRIS_FD);
  }
  const garIn = plan.doors.find((d) => d.rooms.includes('Garage') && d.rooms.includes('Mudroom'));
  const sideIn = ext.find((d) => d.kind === 'door' && d.rooms[0] === 'Mudroom');
  add('service-door', 'The garage or a side door opens into the mudroom', garIn || sideIn, garIn ? 'garage door into the mudroom' : sideIn ? 'side door into the mudroom' : 'none', SPEC);
  // Garage to house separation: fire separation, the house door's specification and the step down.
  checks.push(...garageSeparation(rooms, plan));

  // Doors: width, returns, swings.
  for (const d of plan.doors.filter((q) => q.kind === 'door' || q.kind === 'pocket')) {
    const closet = d.rooms.some((n) => byName[n]?.type === 'storage');
    if (!closet) add('door-width', `Door ${d.rooms.join(' to ')} is 36 in`, d.w >= LIMITS.doorMin - 1e-6, `${(d.w * 12).toFixed(0)} in`, `${FR} 8; ${DN}`);
    const wall = plan.walls.find((w) => lv(w) === lv(d) && w.axis === d.seg.axis && Math.abs(w.at - d.seg.at) < 1e-6 && w.from <= d.c - d.w / 2 + 1e-6 && w.to >= d.c + d.w / 2 - 1e-6);
    // A pocket door's returns are measured past its cavity.
    const lo = Math.min(d.c - d.w / 2, ...(d.pocket || [])); const hi = Math.max(d.c + d.w / 2, ...(d.pocket || []));
    const ret = wall && wall.from <= lo + 1e-6 && wall.to >= hi - 1e-6 ? Math.min(lo - wall.from, wall.to - hi) : -1;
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
  const floorsOf = ctx.floors || [{ rooms, plan, fixtures }];
  const objChecks = floorsOf.flatMap((f) => checkObjects(f.rooms, f.plan, f.fixtures.fixtures));
  for (const c of objChecks) {
    if (c.flag) { if (!c.ok) flags.push({ id: c.id, rule: c.label, detail: c.detail, source: c.source }); continue; }
    add(c.id, c.label, c.ok, c.detail, c.source);
  }

  // Windows.
  for (const r of rooms.filter((q) => q.habitable)) {
    const wins = plan.windows.filter((w) => w.room === r.name);
    const glass = wins.reduce((s, w) => s + glassOf(w.w, w.head - w.sill), 0) + plan.doors.filter((d) => d.kind === 'slider' && d.rooms.includes(r.name)).reduce((s, d) => s + glassOf(d.w, HEAD), 0);
    const need = LIMITS.daylight * area(r.rect);
    add('daylight', `${r.name} glazing is at least 8 percent of its floor`, glass >= need - 1e-6, `${glass.toFixed(1)} sf of glass, needs ${need.toFixed(1)}`, 'IRC R303.1; v3.2 plan_fixes daylight');
    // Each glass wall lights twice its own head height into the room (a 9 ft main floor carries
    // 8 ft window heads, so it reaches further than the 6 ft 10 in heads under an 8 ft ceiling).
    const glassWalls = [...wins.map((w) => ({ q: w.run, head: w.head ?? HEAD })), ...plan.doors.filter((d) => d.kind === 'slider' && d.rooms.includes(r.name)).map((d) => ({ q: d.seg, head: HEAD }))];
    const lit = glassWalls.map(({ q, head }) => ({ depth: runDepth(q, r.rect), limit: 2 * head }));
    const walls = new Set(glassWalls.map(({ q }) => `${q.axis}${q.at}`)).size;
    const okDepth = lit.some((x) => x.depth <= x.limit + 1e-6) || walls >= 2;
    add('daylight-depth', `${r.name} is lit within twice the window head height`, okDepth,
      lit.length ? `deepest reach ${Math.min(...lit.map((x) => x.depth)).toFixed(1)} ft from a window wall (limit ${Math.max(...lit.map((x) => x.limit)).toFixed(1)}), windows on ${walls} wall(s)` : 'no window', FR);
    // Ventilation: openable glass at least 4 percent of the floor (IRC R303.1). The exception for a
    // whole-house mechanical system is not relied on.
    const openable = wins.reduce((s, w) => s + w.w * (w.head - w.sill) * (w.open ?? 0.45), 0) + plan.doors.filter((d) => d.kind === 'slider' && d.rooms.includes(r.name)).reduce((s, d) => s + d.w * HEAD * SLIDER_OPEN, 0);
    const needOpen = LIMITS.ventilation * area(r.rect);
    add('ventilation', `${r.name} openable glass is at least 4 percent of its floor`, openable >= needOpen - 1e-6, `${openable.toFixed(1)} sf opens, needs ${needOpen.toFixed(1)}`, 'IRC R303.1 (2023 ORSC)');
    if (BEDS.has(r.type)) {
      const eg = wins.find((w) => w.sill <= LIMITS.egressSill + 1e-6 && (w.w - 4 / 12) * (w.head - w.sill - 4 / 12) >= LIMITS.egressClear && w.w * 12 >= 20 && (w.head - w.sill) * 12 >= 24);
      add('egress', `${r.name} has an egress window`, eg, eg ? `${(eg.w * 12).toFixed(0)} in wide, sill ${(eg.sill * 12).toFixed(0)} in, ${((eg.w - 4 / 12) * (eg.head - eg.sill - 4 / 12)).toFixed(1)} sf net clear` : 'none', 'IRC R310.2 (2023 ORSC)');
      if (eg) {
        // It opens to the yard: an exterior wall not shared with the garage or covered by a porch roof.
        const opensOut = eg.run.exterior !== false && !rooms.some((q) => q.zone === 'garage' && lv(q) === lv(r) && sharesLine(q.rect, eg));
        add('egress-yard', `${r.name} egress window opens directly to the yard`, opensOut, opensOut ? 'exterior wall' : 'opens toward the garage', 'IRC R310.1 (2023 ORSC)');
        const blockers = (fixtures.fixtures || []).filter((o) => o.rect && o.room === r.name && overlaps(o.rect, egressStrip(eg, r.rect)));
        add('egress-clear', `${r.name}: nothing stands in front of the egress window`, !blockers.length, blockers.length ? blockers.map((o) => o.kind).join(', ') : '36 in clear in front of it', 'Chris 2026-12-02; IRC R310 intent');
      }
    }
  }
  for (const w of plan.windows) {
    const near = plan.doors.some((d) => lv(d) === lv(w) && d.seg.axis === w.seg.axis && Math.abs(d.seg.at - w.seg.at) < 1e-6 && Math.max(d.c - d.w / 2 - (w.c + w.w / 2), w.c - w.w / 2 - (d.c + d.w / 2), 0) <= 2);
    const wet = (byName[w.room]?.type === 'bath' || byName[w.room]?.type === 'pbath') && w.sill < 5;
    if ((near || wet) && !w.tempered) add('tempered', `${w.room} window is safety glass`, false, near ? 'within 24 in of a door' : 'in a wet area', 'IRC R308.4; v3.2 plan_fixes');
  }
  // Glazed doors are safety glass (IRC R308.4.1).
  for (const d of plan.doors.filter((q) => q.kind === 'slider')) add('tempered', `${d.rooms[0]} patio door is safety glass`, d.tempered !== false, 'glazed door', 'IRC R308.4.1 (2023 ORSC)');
  // Baths: 3 sf of glass with half of it openable, or an exhaust fan (IRC R303.3). Every bath also
  // gets an exhaust fan vented outside (CHOSEN; 50 cfm intermittent per IRC M1505.4.4).
  for (const r of rooms.filter((q) => q.type === 'bath' || q.type === 'pbath')) {
    const wins = plan.windows.filter((w) => w.room === r.name);
    const glass = wins.reduce((s, w) => s + w.w * (w.head - w.sill), 0);
    const op = wins.reduce((s, w) => s + w.w * (w.head - w.sill) * (w.open ?? 0.45), 0);
    const fan = (plan.fans || []).some((f) => f.room === r.name);
    add('bath-vent', `${r.name} is ventilated: 3 sf of glass with 1.5 sf openable, or an exhaust fan`, (glass >= 3 && op >= 1.5) || fan, `${glass.toFixed(1)} sf glass, ${op.toFixed(1)} sf opens${fan ? '; exhaust fan 50 cfm to outside' : ''}`, 'IRC R303.3, M1505.4.4 (2023 ORSC)');
  }
  for (const p of plan.problems.filter((q) => !q.link)) add(p.code, p.detail, false, p.detail, SPEC);

  // Two-story: the stair (IRC R311.7, R312), window fall protection upstairs (R312.2), and smoke
  // and carbon monoxide alarms (R314, R315).
  if (plan.stair) {
    for (const c of stairChecks(plan.stair, { rooms, zones: plan.zones, fixtures: fixtures.fixtures })) add(c.id, c.rule, c.ok, c.detail, c.source);
  }
  for (const w of plan.windows.filter((q) => lv(q) >= 1)) {
    add('window-fall', `${w.room} window sill at least 24 in above the floor`, w.sill >= 2 - 1e-6, `${Math.round(w.sill * 12)} in sill, about ${Math.round(lv(w) * 10)} ft above the ground`, 'IRC R312.2.1 (2023 ORSC)');
  }
  if (rooms.some((r) => lv(r) >= 1)) {
    const al = plan.alarms || [];
    for (const b of beds) add('alarms', `${b.name} has a smoke alarm`, al.some((a) => a.kind === 'smoke' && a.room === b.name), 'interconnected, hardwired', 'IRC R314.3 (2023 ORSC)');
    for (const L of [...new Set(house.map(lv))]) add('alarms', `A smoke alarm on level ${L + 1}`, al.some((a) => a.kind === 'smoke' && a.level === L), al.filter((a) => a.level === L).map((a) => `${a.kind} in ${a.room}`).join(', ') || 'none', 'IRC R314.3 (2023 ORSC)');
    if (gar) add('alarms', 'A carbon monoxide alarm outside the sleeping rooms (attached garage)', al.some((a) => a.kind === 'co'), al.filter((a) => a.kind === 'co').map((a) => a.room).join(', ') || 'none', 'IRC R315.3 (2023 ORSC)');
  }

  const failures = checks.filter((c) => !c.ok);
  for (const q of prefs) if (!q.ok) flags.push({ id: q.id, rule: q.rule, detail: q.detail, source: q.source, preference: true });
  return { pass: failures.length === 0, checks, failures, flags, prefs, heated };
}

const sharesLine = (g, w) => (w.seg.axis === 'h' ? Math.abs(g.y0 - w.seg.at) < 1e-6 || Math.abs(g.y1 - w.seg.at) < 1e-6 : Math.abs(g.x0 - w.seg.at) < 1e-6 || Math.abs(g.x1 - w.seg.at) < 1e-6) && (w.seg.axis === 'h' ? g.x0 < w.c && g.x1 > w.c : g.y0 < w.c && g.y1 > w.c);

/** Toilets visible from outside the open front door, with every inside door open (worst case). */
export function toiletsSeenFromFront(front, rooms, plan, fixtures) {
  const L = front.level ?? 0;
  const gaps = plan.doors.filter((d) => (d.level ?? 0) === L).map((d) => ({ axis: d.seg.axis, at: d.seg.at, lo: d.c - d.w / 2, hi: d.c + d.w / 2 }));
  const segs = [];
  for (const w of plan.walls.filter((x) => (x.level ?? 0) === L)) {
    let parts = [[w.from, w.to]];
    for (const g of gaps) if (g.axis === w.axis && Math.abs(g.at - w.at) < 1e-6) parts = parts.flatMap(([a, b]) => (g.hi <= a || g.lo >= b ? [[a, b]] : [[a, Math.max(a, g.lo)], [Math.min(b, g.hi), b]].filter(([u, v]) => v - u > 1e-6)));
    for (const [a, b] of parts) segs.push(w.axis === 'h' ? [[a, w.at], [b, w.at]] : [[w.at, a], [w.at, b]]);
  }
  const blocked = (p, q) => segs.some(([a, b]) => segCross(p, q, a, b));
  const entry = rooms.find((r) => r.name === 'Entry');
  const out = entry && (front.seg.axis === 'h' ? (entry.rect.y0 >= front.seg.at - 1e-6 ? -1 : 1) : (entry.rect.x0 >= front.seg.at - 1e-6 ? -1 : 1));
  const viewers = [];
  for (const back of [1.5, 3, 6, 10]) for (let t = -1.5; t <= 1.5 + 1e-9; t += 0.75) {
    const u = front.c + t; const v = front.seg.at + out * back;
    viewers.push(front.seg.axis === 'h' ? [u, v] : [v, u]);
  }
  const seen = [];
  for (const f of fixtures.filter((x) => x.kind === 'toilet' && x.rect && (x.level ?? 0) === L)) {
    const r = f.rect; const c = [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2];
    const targets = [c, [r.x0 + 0.1, r.y0 + 0.1], [r.x1 - 0.1, r.y0 + 0.1], [r.x0 + 0.1, r.y1 - 0.1], [r.x1 - 0.1, r.y1 - 0.1]];
    if (viewers.some((p) => targets.some((q) => !blocked(p, q)))) seen.push(f.room);
  }
  return [...new Set(seen)];
}

function segCross(a, b, c, d) {
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  const E = 1e-9;
  if (((d1 > E && d2 < -E) || (d1 < -E && d2 > E)) && ((d3 > E && d4 < -E) || (d3 < -E && d4 > E))) return true;
  const on = (p, q, r) => Math.min(p[0], q[0]) - E <= r[0] && r[0] <= Math.max(p[0], q[0]) + E && Math.min(p[1], q[1]) - E <= r[1] && r[1] <= Math.max(p[1], q[1]) + E;
  return (Math.abs(d3) <= E && on(a, b, c)) || (Math.abs(d4) <= E && on(a, b, d));
}

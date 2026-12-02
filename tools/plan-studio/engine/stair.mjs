// Stairs for the two-story house. One stair type is built: a switchback (U) stair with a center
// wall, its half landing against the front wall and its bottom and top at the back of the stair,
// so a person climbs toward the front, turns on the landing, and arrives upstairs facing back.
// That keeps the stair one rectangle on each floor and puts a window on the landing possible.
// The numbers come from IRC R311.7 and R312 as adopted in the 2023 Oregon Residential Specialty
// Code (ORSC); each check below names its section.

import { rect } from './geometry.mjs';

const IN = (x) => x / 12;

export const STAIR_CODE = {
  riserMax: 7.75,      // in, R311.7.5.1
  treadMin: 10,        // in, R311.7.5.2
  widthMin: 36,        // in, R311.7.1, clear above the handrail
  headroomMin: 80,     // in, 6 ft 8 in, R311.7.2
  landingMin: 36,      // in, R311.7.6: at least the stair width in the direction of travel, 36 in minimum
  flightRiseMax: 151,  // in, R311.7.3: vertical rise of one flight between floors or landings
  handrailRisers: 4,   // R311.7.8: a handrail on at least one side of a flight with four or more risers
  handrail: [34, 38],  // in above the tread nosings, R311.7.8.1
  guardDrop: 30,       // in, R312.1.1: an open side more than 30 in above the floor below gets a guard
  guardMin: 36,        // in, R312.1.2
  guardGap: 4,         // in, R312.1.3: a 4 in sphere may not pass
};

// Built choices (CHOSEN): 9 ft ceilings, a floor system of 11 7/8 in I-joists, 3/4 in subfloor
// and finish, 10.5 in treads, 42 in flights on centerlines with a 4.5 in center wall.
export const STAIR_BUILD = { ceiling: 9, floorSystem: IN(12.875), tread: IN(10.5), flight: 3.5, centerWall: IN(4.5) };

/**
 * Design the stair: risers, treads, flights and the plan rectangle.
 * x0 is the stair's left edge, y0 the front wall it stands against. lower is which half holds the
 * lower flight ('lo' = the left half).
 */
export function designStair({ x0, y0 = 0, lower = 'lo', build = STAIR_BUILD } = {}) {
  const ftf = build.ceiling + build.floorSystem;           // floor to floor, ft
  const ftfIn = ftf * 12;
  const risers = Math.ceil(ftfIn / 7.6);                    // CHOSEN target near 7.5 in
  const riser = ftfIn / risers;                             // in
  const r1 = Math.ceil(risers / 2);
  const r2 = risers - r1;
  const treads1 = r1 - 1;                                   // the landing is the top of flight 1
  const treads2 = r2 - 1;                                   // the upper floor is the top of flight 2
  const run = Math.max(treads1, treads2) * build.tread;     // ft
  const landing = build.flight;                             // square half landing
  const width = 2 * build.flight;
  const depth = landing + run;
  const r = rect(x0, y0, x0 + width, y0 + depth);
  const halfLo = rect(x0, y0 + landing, x0 + build.flight, y0 + depth);
  const halfHi = rect(x0 + build.flight, y0 + landing, x0 + width, y0 + depth);
  const lowerRect = lower === 'lo' ? halfLo : halfHi;
  const upperRect = lower === 'lo' ? halfHi : halfLo;
  // Walking line: up flight 1 toward the front, across the landing, up flight 2 toward the back.
  const slope = (n) => Math.hypot((n - 1) * build.tread, (n * riser) / 12);
  const walk = slope(r1) + landing + slope(r2);
  const clearIn = build.flight * 12 - (build.centerWall * 12) / 2; // between the outer wall and the center wall
  return {
    type: 'switchback',
    rect: r, width, depth, landingDepth: landing, run, ftf, ftfIn,
    risers, riser, treads: treads1 + treads2, tread: build.tread * 12,
    flights: [
      { risers: r1, treads: treads1, rise: r1 * riser, rect: lowerRect, from: 0, dir: -1 },
      { risers: r2, treads: treads2, rise: r2 * riser, rect: upperRect, from: r1 * riser, dir: 1 },
    ],
    clearIn,
    walk,
    // The bottom and top are both at the back edge of the stair (y0 + depth).
    bottom: { x: [lowerRect.x0, lowerRect.x1], y: y0 + depth },
    top: { x: [upperRect.x0, upperRect.x1], y: y0 + depth },
    // A full-height wall between the flights, so neither flight has an open side on the main floor.
    centerWall: { axis: 'v', at: x0 + build.flight, from: y0 + landing, to: y0 + depth, thickness: build.centerWall },
    handrails: [
      { flight: 1, side: 'outer wall', height: 36, grippable: 'round 1.25 to 2 in (R311.7.8.5)', continuous: true },
      { flight: 2, side: 'outer wall', height: 36, grippable: 'round 1.25 to 2 in (R311.7.8.5)', continuous: true },
    ],
    // Upstairs, the floor at the top edge of the stairwell is open over the lower flight: a guard.
    guards: [{ level: 1, axis: 'h', at: y0 + depth, from: lowerRect.x0, to: lowerRect.x1, height: 36, gapIn: 3.875, drop: ftfIn }],
    ceilingIn: build.ceiling * 12,
  };
}

/**
 * Headroom along both flights (R311.7.2): measured plumb from the sloped line of the nosings to
 * the ceiling or any soffit above. Over the stair the upper floor is open, so the ceiling is the
 * upper floor's ceiling, unless an upstairs room other than the stairwell sits over that spot.
 */
export function headroom(stair, upperRooms) {
  let min = Infinity;
  for (const f of stair.flights) {
    const n = f.risers;
    for (let i = 0; i <= n; i++) {
      // Along the flight, 0 at its bottom; flight 1 climbs toward the front (-y), flight 2 toward the back.
      const t = i / n;
      const yBottom = f.dir < 0 ? f.rect.y1 : f.rect.y0;
      const y = yBottom + f.dir * t * (f.rect.y1 - f.rect.y0);
      const x = (f.rect.x0 + f.rect.x1) / 2;
      const nosing = f.from + i * stair.riser;
      const covered = upperRooms.some((r) => r.type !== 'stair' && x > r.rect.x0 + 1e-6 && x < r.rect.x1 - 1e-6 && y > r.rect.y0 + 1e-6 && y < r.rect.y1 - 1e-6);
      const ceiling = covered ? stair.ceilingIn : stair.ftfIn + stair.ceilingIn;
      min = Math.min(min, ceiling - nosing);
    }
  }
  return min;
}

/** The R311.7 and R312 checks for a stair, each { id, rule, ok, detail, source }. */
export function stairChecks(stair, { rooms = [], zones = [], fixtures = [], ftfIn = stair.ftfIn } = {}) {
  const C = STAIR_CODE;
  const out = [];
  const add = (id, rule, ok, detail, source) => out.push({ id, rule, ok: !!ok, detail, source });
  const ORSC = '2023 ORSC';
  add('stair-riser', `Stair risers ${C.riserMax} in or less`, stair.riser <= C.riserMax + 1e-6, `${stair.risers} risers of ${stair.riser.toFixed(2)} in over ${ftfIn.toFixed(1)} in floor to floor`, `IRC R311.7.5.1 (${ORSC})`);
  add('stair-tread', `Stair treads ${C.treadMin} in or more`, stair.tread >= C.treadMin - 1e-6, `${stair.tread.toFixed(1)} in treads`, `IRC R311.7.5.2 (${ORSC})`);
  add('stair-width', `Stair at least ${C.widthMin} in wide`, stair.clearIn >= C.widthMin - 1e-6, `${stair.clearIn.toFixed(1)} in between the walls`, `IRC R311.7.1 (${ORSC})`);
  const upper = rooms.filter((r) => (r.level || 0) === 1);
  const head = headroom(stair, upper);
  add('stair-headroom', 'Stair headroom at least 6 ft 8 in', head >= C.headroomMin - 1e-6, `${(head / 12).toFixed(1)} ft at the lowest point`, `IRC R311.7.2 (${ORSC})`);
  for (const [i, f] of stair.flights.entries()) {
    add('stair-flight', `Flight ${i + 1} rises no more than 151 in`, f.rise <= C.flightRiseMax + 1e-6, `${f.rise.toFixed(1)} in`, `IRC R311.7.3 (${ORSC})`);
    add('stair-handrail', `Flight ${i + 1} has a handrail 34 to 38 in high`, f.risers < C.handrailRisers || stair.handrails.some((h) => h.flight === i + 1 && h.height >= C.handrail[0] && h.height <= C.handrail[1]),
      `${f.risers} risers; handrail ${stair.handrails.find((h) => h.flight === i + 1)?.height ?? 'none'} in`, `IRC R311.7.8 (${ORSC})`);
  }
  add('stair-landing', 'The half landing is at least as deep as the stair is wide', stair.landingDepth * 12 >= Math.max(C.landingMin, stair.clearIn) - 1e-6, `${(stair.landingDepth * 12).toFixed(0)} in`, `IRC R311.7.6 (${ORSC})`);
  // Top and bottom: clear floor at least 36 in deep in the direction of travel, kept clear of door
  // swings and of every object.
  for (const end of ['bottom', 'top']) {
    const z = zones.find((q) => q.stair === end);
    if (!z) { add('stair-landing', `Floor at the ${end} of the stair`, false, 'no landing reserved', `IRC R311.7.6 (${ORSC})`); continue; }
    const room = rooms.find((r) => r.name === z.room);
    const deep = z.rect.y1 - z.rect.y0;
    const inRoom = room && z.rect.x0 >= room.rect.x0 - 1e-6 && z.rect.x1 <= room.rect.x1 + 1e-6 && z.rect.y0 >= room.rect.y0 - 1e-6 && z.rect.y1 <= room.rect.y1 + 1e-6;
    const hits = fixtures.filter((o) => o.rect && o.room === z.room && overlapsOpen(o.rect, z.rect));
    add('stair-landing', `Clear floor at the ${end} of the stair, 36 in deep`, inRoom && deep * 12 >= C.landingMin - 1e-6 && !hits.length,
      `${Math.round(deep * 12)} in deep in ${z.room}${hits.length ? `, blocked by ${hits.map((o) => o.kind).join(', ')}` : ''}`, `IRC R311.7.6 (${ORSC})`);
  }
  for (const g of stair.guards) {
    const need = g.drop > C.guardDrop;
    add('stair-guard', 'A guard at the open edge of the stairwell upstairs', !need || (g.height >= C.guardMin - 1e-6 && g.gapIn < C.guardGap), `${g.height} in high, balusters ${g.gapIn} in apart, over a ${(g.drop / 12).toFixed(1)} ft drop`, `IRC R312.1.2, R312.1.3 (${ORSC})`);
  }
  return out;
}

const overlapsOpen = (a, b) => a.x0 < b.x1 - 1e-4 && b.x0 < a.x1 - 1e-4 && a.y0 < b.y1 - 1e-4 && b.y0 < a.y1 - 1e-4;

/** Smoke and carbon monoxide alarms for a house (IRC R314.3, R315.3). */
export function alarms(rooms, { attachedGarage = true } = {}) {
  const out = [];
  const beds = rooms.filter((r) => r.type === 'bed' || r.type === 'primary');
  for (const b of beds) out.push({ kind: 'smoke', room: b.name, level: b.level || 0, why: 'each sleeping room (IRC R314.3)' });
  const levels = [...new Set(rooms.filter((r) => r.zone !== 'garage').map((r) => r.level || 0))].sort();
  for (const L of levels) {
    const halls = rooms.filter((r) => (r.level || 0) === L && r.type === 'hall');
    const sleeps = beds.some((b) => (b.level || 0) === L);
    const at = halls[0] || rooms.find((r) => (r.level || 0) === L && r.zone === 'circulation');
    if (!at) continue;
    out.push({ kind: 'smoke', room: at.name, level: L, why: sleeps ? 'outside the sleeping rooms (IRC R314.3)' : 'every story (IRC R314.3)' });
    if (attachedGarage && sleeps) out.push({ kind: 'co', room: at.name, level: L, why: 'attached garage: outside the sleeping rooms (IRC R315.3)' });
  }
  return out.map((a) => ({ ...a, interconnected: true, power: 'hardwired with battery backup (IRC R314.6)' }));
}

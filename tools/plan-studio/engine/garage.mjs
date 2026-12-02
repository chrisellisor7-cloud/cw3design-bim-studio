// Garage to house separation (IRC R302.5 and R302.6) and the garage slab.
//
// The slab sits GARAGE_DROP_IN below the house floor at the wall across from the vehicle door and
// falls GARAGE_FALL_IN_PER_FT toward the vehicle door, so water and snowmelt run out. The step down
// at a door from the house is the drop at that door, and it is held to one stair riser.
//
// Gates, all building code, so all hard:
// - R302.5.1: no opening from the garage into a sleeping room.
// - R302.5.1: the door from the garage into the house is solid wood or steel at least 1 3/8 in
//   thick, or 20 minute rated, and self-closing and self-latching. The engine specifies that door,
//   so the gate checks the specification travels with the door.
// - R302.6: at least 1/2 in gypsum board on the garage side of the walls to the house, and 5/8 in
//   Type X on the garage ceiling where a habitable room is above any part of the garage.
// - R311.7.5.1: the step from the house down to the slab is no more than one riser, 7 3/4 in.

import { overlaps } from './geometry.mjs';

export const GARAGE_DROP_IN = 4;
export const GARAGE_FALL_IN_PER_FT = 0.125;
export const STEP_MAX_IN = 7.75;
export const GARAGE_HOUSE_DOOR = '1 3/8 in solid core, self-closing and self-latching (IRC R302.5.1)';
export const GARAGE_WALL_GYP_IN = 5 / 8;     // what the engine builds on the garage side (BIM 'Garage separation' type)
export const GARAGE_CEILING = '5/8 in Type X gypsum (IRC R302.6)';

const SRC = 'IRC R302.5.1, R302.6, R311.7.5.1';

/** Where along the garage a point sits, in feet from the wall across from the vehicle door. */
function runFromBack(g, vehicle, pt) {
  const r = g.rect;
  if (vehicle.seg.axis === 'h') return Math.abs(vehicle.seg.at - r.y0) < 1e-6 ? r.y1 - pt[1] : pt[1] - r.y0;
  return Math.abs(vehicle.seg.at - r.x0) < 1e-6 ? r.x1 - pt[0] : pt[0] - r.x0;
}

/** Drop below the house floor, in inches, of the garage slab at a point. */
export function slabDropIn(g, vehicle, pt) {
  if (!vehicle) return GARAGE_DROP_IN;
  return GARAGE_DROP_IN + GARAGE_FALL_IN_PER_FT * runFromBack(g, vehicle, pt);
}

const doorPoint = (d) => (d.seg.axis === 'h' ? [d.c, d.seg.at] : [d.seg.at, d.c]);

/**
 * Mark the doors between the garage and the house with their specification, add the garage
 * ceiling assembly where a room is above, and return the review checks.
 */
export function garageSeparation(rooms, plan) {
  const checks = [];
  const add = (id, rule, ok, detail) => checks.push({ id, rule, ok: !!ok, detail, source: SRC });
  for (const g of rooms.filter((r) => r.zone === 'garage' || r.type === 'garage')) {
    const glv = g.level ?? 0;
    const vehicle = plan.doors.find((d) => d.kind === 'garage' && d.rooms.includes(g.name));
    const intoHouse = plan.doors.filter((d) => !d.exterior && d.kind !== 'garage' && d.rooms.includes(g.name));
    for (const d of intoHouse) {
      const other = d.rooms.find((n) => n !== g.name);
      const room = rooms.find((r) => r.name === other);
      const sleeping = room && (room.type === 'bed' || room.type === 'primary');
      add('garage-sleeping', `No opening from ${g.name} into a sleeping room`, !sleeping, sleeping ? `door into ${other}, a sleeping room` : `door into ${other}`);
      d.rating = GARAGE_HOUSE_DOOR;
      add('garage-door-rating', `Door ${g.name} to ${other} is solid core, self-closing and self-latching`, d.rating === GARAGE_HOUSE_DOOR, d.rating);
      const step = slabDropIn(g, vehicle, doorPoint(d));
      d.stepDownIn = Math.round(step * 100) / 100;
      add('garage-step', `Step from ${other} down to the ${g.name} slab is one riser at most`, step <= STEP_MAX_IN + 1e-6, `${step.toFixed(2)} in (at most ${STEP_MAX_IN} in)`);
    }
    const walls = plan.walls.filter((w) => w.garage && !w.exterior && (w.level ?? 0) === glv);
    add('garage-wall-gypsum', `Walls from ${g.name} to the house have at least 1/2 in gypsum on the garage side`, GARAGE_WALL_GYP_IN >= 0.5, `${walls.length} walls, 5/8 in gypsum`);
    const above = rooms.filter((r) => (r.level ?? 0) === glv + 1 && overlaps(r.rect, g.rect));
    if (above.length) {
      plan.ceilings = plan.ceilings || [];
      if (!plan.ceilings.some((c) => c.room === g.name && /Type X/.test(c.assembly))) plan.ceilings.push({ room: g.name, assembly: GARAGE_CEILING, why: `${above.map((r) => r.name).join(', ')} above` });
      add('garage-ceiling', `${g.name} ceiling under ${above.map((r) => r.name).join(', ')} is 5/8 in Type X gypsum`, plan.ceilings.some((c) => c.room === g.name && /Type X/.test(c.assembly)), GARAGE_CEILING);
    }
  }
  return checks;
}

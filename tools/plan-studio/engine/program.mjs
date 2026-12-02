// Step 1, the program: every room the house needs, its target size, the size range it may fall in,
// the narrowest it may be, and why it is there. Room names are fixed because the inspector's
// meal test and morning rush look rooms up by name.

export const HABITABLE_TYPES = new Set(['living', 'dining', 'kitchen', 'office', 'bed', 'primary', 'family', 'den', 'bonus']);

// Sources the reasons cite.
const FR = 'fundamentals report 2026-10-16';
const DN = 'DESIGN-NOTES 2026-12-01';
const NW = 'Northwest report 2026-12-02';
const AR = 'room adjacency research 2026-10-16';

function spec(name, type, zone, target, lo, hi, minDim, reason) {
  return { name, type, zone, target, lo, hi, minDim, reason, habitable: HABITABLE_TYPES.has(type) };
}

export function buildProgram(brief = {}) {
  const beds = brief.beds ?? 3;
  const heated = brief.heatedTarget ?? 1850;
  if (beds !== 3) {
    return { ok: false, rooms: [], notes: [], error: 'This version designs the three bedroom, two bath house only. Other bedroom counts are not built yet.' };
  }
  const rooms = [
    spec('Entry', 'entry', 'circulation', 85, 50, 105, 5.5,
      `Front door opens here; the kitchen and the hall both open off it so leaving the house crosses no room (${FR} 2).`),
    spec('Hall', 'hall', 'circulation', 140, 60, 210, 3.5,
      `The circulation spine, laid out before any room. 42 to 48 in wide; bedrooms and the hall bath open off it (${FR} 2, 8).`),
    spec('Kitchen', 'kitchen', 'public', 140, 120, 156, 10.5,
      `About 12 by 12 so the work triangle legs stay 4 to 9 ft (${FR} 4); 7 to 10 percent of the floor area (${AR}).`),
    spec('Pantry', 'pantry', 'service', 45, 24, 52, 4.5, `Walk-in pantry with a 36 in door off the kitchen (${DN}).`),
    spec('Dining', 'dining', 'public', 140, 110, 170, 10, `Open to the kitchen so the hot carry crosses no room (${FR} 4).`),
    spec('Living', 'living', 'public', 240, 215, 320, 12,
      `About half the total bedroom area (${AR}); open to dining and to the hall, never the way into a bedroom (${FR} 2).`),
    spec('Office', 'office', 'public', 108, 90, 140, 8.5,
      `Flex room with a door, off the entry on the public side, away from the bedroom hall (${NW}).`),
    spec('Mudroom', 'mudroom', 'service', 50, 36, 75, 5.5,
      `Garage to mudroom to kitchen, so groceries and dogs come in without crossing a living space (${DN} pets).`),
    spec('Laundry', 'laundry', 'service', 50, 40, 90, 5,
      `Off the mudroom on the main floor, so sleep, bath, cooking and laundry are on one floor (${FR} 8).`),
    spec('Mech Closet', 'storage', 'service', 38, 14, 48, 3,
      `Mechanical closet inside the heated space for the air handler, opening off the hall (${NW}).`),
    spec('Hall Bath', 'bath', 'private', 62, 45, 80, 5,
      `Full bath off the hall for bedrooms 2 and 3 and guests, at least 5 ft wide for a 60 in tub (${FR} 2).`),
    spec('Bedroom 2', 'bed', 'private', 145, 110, 165, 10, `Secondary bedroom off the hall with an egress window (IRC R310).`),
    spec('Bedroom 3', 'bed', 'private', 145, 110, 165, 10, `Secondary bedroom off the hall with an egress window (IRC R310).`),
    spec('Primary Bedroom', 'primary', 'private', 215, 180, 260, 13.5,
      `The largest bedroom, at least 13.5 ft the narrow way so a king bed, 24 in each side and a dog bed fit (${DN} pets).`),
    spec('Primary Bath', 'pbath', 'private', 120, 90, 160, 7,
      `Two to three times the hall bath (${AR}); sits between the living room and the primary bedroom as a sound buffer.`),
    spec('Primary Closet', 'wic', 'private', 50, 30, 75, 4, `Walk-in closet reached through the primary bath (${DN}).`),
    spec('Garage', 'garage', 'garage', 528, 440, 640, 20, `Two-car garage; its house door opens into the mudroom only (A12).`),
  ];
  const notes = [
    `Whole-house ventilation target ${Math.round((0.01 * heated + 7.5 * (beds + 1)) * 10) / 10} cfm (${NW} rule: 0.01 x floor area + 7.5 x (bedrooms + 1)).`,
  ];
  return { ok: true, beds, heatedTarget: heated, rooms, notes };
}

export function roomSpec(program, name) {
  return program.rooms.find((r) => r.name === name) || null;
}

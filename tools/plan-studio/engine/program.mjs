// Step 1, the program: every room the house needs, its target size, the size range it may fall in,
// the narrowest it may be, and why it is there. Room names are fixed because the inspector's
// meal test and morning rush look rooms up by name.

export const HABITABLE_TYPES = new Set(['living', 'dining', 'kitchen', 'office', 'bed', 'primary', 'family', 'den', 'bonus']);

// Sources the reasons cite.
const FR = 'fundamentals report 2026-10-16';
const DN = 'DESIGN-NOTES 2026-12-01';
const NW = 'Northwest report 2026-12-02';
const AR = 'room adjacency research 2026-10-16';

function spec(name, type, zone, target, lo, hi, minDim, reason, extra = {}) {
  return { name, type, zone, target, lo, hi, minDim, reason, habitable: HABITABLE_TYPES.has(type), level: 0, ...extra };
}
const up = { level: 1 };

const CEN = 'Census SOC 2025 and Q3 2026; NAHB Eye on Housing 2026';

export function buildProgram(brief = {}) {
  const beds = brief.beds ?? 3;
  if (beds !== 3) {
    return { ok: false, rooms: [], notes: [], error: 'This version designs the three bedroom house only. Other bedroom counts are not built yet.' };
  }
  if ((brief.stories ?? 2) === 2) return twoStoryProgram(brief);
  const heated = brief.heatedTarget ?? 1850;
  const rooms = [
    spec('Entry', 'entry', 'circulation', 85, 50, 105, 5.5,
      `Front door opens here; the kitchen and the hall both open off it so leaving the house crosses no room (${FR} 2).`),
    spec('Hall', 'hall', 'circulation', 140, 60, 210, 3.5,
      `The circulation spine, laid out before any room. 42 to 48 in wide; bedrooms and the hall bath open off it (${FR} 2, 8).`),
    spec('Kitchen', 'kitchen', 'public', 155, 120, 170, 10.5,
      `About 12 by 12 so the work triangle legs stay 4 to 9 ft (${FR} 4); 7 to 10 percent of the floor area (${AR}).`),
    spec('Pantry', 'pantry', 'service', 45, 24, 60, 4.5, `Walk-in pantry with a 36 in door off the kitchen (${DN}).`),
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
    spec('Hall Bath', 'bath', 'private', 70, 45, 85, 5,
      `Full bath off the hall for bedrooms 2 and 3 and guests, at least 5 ft wide for a 60 in tub (${FR} 2).`),
    spec('Bedroom 2', 'bed', 'private', 150, 110, 180, 10, `Secondary bedroom off the hall with an egress window (IRC R310).`),
    spec('Bedroom 3', 'bed', 'private', 150, 110, 170, 10, `Secondary bedroom off the hall with an egress window (IRC R310).`),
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
  return { ok: true, beds, stories: 1, baths: 2, heatedTarget: heated, rooms, notes };
}

/**
 * The two-story program (the default): about 2,150 sf, 3 bedrooms, 2.5 baths, attached two-car
 * garage. Main floor: guest foyer, powder room, great room, office, mudroom and laundry. Upstairs:
 * the bedrooms, the hall bath, the primary suite and a loft. Kitchen, dining and living run larger
 * than the ranch's because the main floor carries the whole day zone (CHOSEN ranges).
 */
function twoStoryProgram(brief) {
  const beds = 3;
  const heated = brief.heatedTarget ?? 2150;
  const rooms = [
    spec('Entry', 'entry', 'circulation', 90, 60, 105, 6,
      `Guest entry (Chris 2026-12-02): the front door opens to a foyer with a coat closet; the hall to the great room starts here.`),
    spec('Hall', 'hall', 'circulation', 70, 40, 120, 3.5, `Main hall from the foyer and the stair to the great room and the office.`),
    spec('Stair', 'stair', 'circulation', 67, 55, 80, 6.5, `Switchback stair, IRC R311.7: risers 7.75 in or less, treads 10 in or more, 36 in wide, 6 ft 8 in headroom.`),
    spec('Powder', 'bath', 'private', 30, 24, 40, 5,
      `Powder room for guests off the back hall, out of sight of the front door (Chris 2026-12-02): toilet and lavatory (NAHB 2025: 44 percent of new homes have a half bath).`, { objects: ['toilet', 'vanity'], half: true }),
    spec('Pantry', 'pantry', 'service', 30, 24, 60, 4, `Walk-through pantry between the mudroom and the kitchen, where groceries are dropped on the way in (Chris 2026-12-02).`),
    spec('Back Hall', 'hall', 'circulation', 21, 15, 30, 3.5, `42 in hall from the mudroom to the kitchen beside the pantry, so leaving for the garage crosses no room (Chris 2026-12-09).`),
    spec('Kitchen', 'kitchen', 'public', 180, 140, 215, 11.5, `Kitchen across the back next to the mudroom; groceries come in from the garage (${DN}).`),
    spec('Dining', 'dining', 'public', 150, 110, 185, 10, `Open to the kitchen so the hot carry crosses no room (${FR} 4).`),
    spec('Living', 'living', 'public', 260, 215, 330, 12, `Great room living area, open to dining and to the hall (${AR}).`),
    spec('Office', 'office', 'public', 150, 100, 170, 9.5, `Flex room with a door off the hall, on the public side (${NW}).`),
    spec('Mudroom', 'mudroom', 'service', 55, 36, 75, 5.5,
      `Family entry (Chris 2026-12-02): garage to mudroom to kitchen, with a bench, hooks and boot storage.`),
    spec('Laundry', 'laundry', 'service', 45, 36, 70, 5, `Main floor laundry off the mudroom (Chris 2026-12-02: the statistical preference; NAHB 2025).`),
    spec('Garage', 'garage', 'garage', 528, 440, 640, 20, `Two-car garage (Census 2025: 64 percent of new homes); its house door opens into the mudroom only (A12).`),
    spec('Stairwell', 'stair', 'circulation', 75, 55, 95, 6.5, `The stair's upper floor: open to the stair below, with the top landing.`, up),
    spec('Upper Hall', 'hall', 'circulation', 140, 90, 170, 3.5, `Upstairs hall, 42 in wide, the length of the house; every bedroom, the hall bath and the loft open off it.`, up),
    spec('Bedroom 2', 'bed', 'private', 150, 110, 180, 10, `Secondary bedroom off the hall with an egress window (IRC R310).`, up),
    spec('Bedroom 3', 'bed', 'private', 130, 100, 170, 10, `Secondary bedroom off the hall with an egress window (IRC R310).`, up),
    spec('Hall Bath', 'bath', 'private', 65, 45, 85, 5, `Full bath off the upstairs hall for bedrooms 2 and 3 (Pacific 2025: 55 percent of new homes have two full baths).`, up),
    spec('Mech Closet', 'storage', 'service', 38, 14, 48, 3, `Air handler closet off the upstairs hall, inside the heated space (${NW}).`, up),
    spec('Loft', 'bonus', 'public', 150, 100, 220, 10, `Upstairs loft or bonus room open to the hall (CHOSEN: fills the floor above the great room).`, up),
    spec('Primary Bedroom', 'primary', 'private', 220, 180, 260, 13.5,
      `The largest bedroom, at least 13.5 ft the narrow way so a king bed, 24 in each side and a dog bed fit (${DN} pets).`, up),
    spec('Primary Bath', 'pbath', 'private', 125, 100, 160, 8, `Primary bath with a toilet niche (Chris 2026-12-02).`, up),
    spec('Primary Closet', 'wic', 'private', 60, 30, 75, 4, `Walk-in closet reached through the primary bath (${DN}).`, up),
  ];
  const notes = [
    `Two stories, about ${heated} sf: the most common new house in the Pacific division (${CEN}).`,
    `Slab on grade assumed for the main floor (Pacific 2025: 86 percent of new homes on a slab, ${CEN}).`,
    `Whole-house ventilation target ${Math.round((0.01 * heated + 7.5 * (beds + 1)) * 10) / 10} cfm (${NW} rule: 0.01 x floor area + 7.5 x (bedrooms + 1)).`,
  ];
  return { ok: true, beds, stories: 2, baths: 2.5, heatedTarget: heated, rooms, notes };
}

export function roomSpec(program, name) {
  return program.rooms.find((r) => r.name === name) || null;
}

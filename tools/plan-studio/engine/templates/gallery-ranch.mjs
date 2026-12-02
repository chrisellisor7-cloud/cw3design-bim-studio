// Gallery ranch template: one story, garage on one side, a public wing next to it, and a
// bedroom wing reached by a hall that starts at the entry. The template is parametric, the way
// Higharc templates are: a handful of dimensions decide every room, and the generator searches
// over them. Circulation is placed first (entry and hall), then every room is fitted around it.

import { rect } from '../geometry.mjs';

// The dimension choices the generator searches, in feet. Hall widths are 42 and 48 in.
export const RANGES = {
  front: [11.5, 12],            // front band depth (bedrooms 2 and 3, hall bath, mech closet); 12.5 made bedrooms over 170 sf
  hall: [4],                    // hall width: 48 in, so the 36 in door at the hall's end keeps 4 in returns
  back: [12],                   // back band depth: living stays at least 12 ft the narrow way; 12.5 squeezed the kitchen side wall below the NKBA landings
  service: [9, 9.5, 10],        // service column width (office, laundry, mudroom, pantry)
  entry: [6],                   // entry width: 6.5 ft made the entry over 105 sf
  kitchen: [13, 13.5],         // kitchen width: at 12.5 ft or less the side wall doors leave too little counter for the NKBA landings (measured: 0 of 53 plans fit)
  dining: [10.5, 11, 11.5],     // dining width; kept narrow because the kitchen is 12 ft or more
  livingArea: [218, 225, 232], // target living area; bedroom widths are solved from it
  bedSplit: [0, 0.5, 1],        // how much wider bedroom 2 is than bedroom 3, ft
  hallBath: [6, 6.5],           // 6 ft so the vanity beside the tub clears the tub's 48 in clear floor
  mech: [3.5],                  // 4 ft made the mech closet over its 48 sf cap
  primary: [15, 15.5],          // primary suite width; 14.5 left the closet 3.5 ft wide (4 ft minimum)
  primaryBath: [10.5, 11],
  laundry: [5.5],               // 5.5 ft takes a washer and dryer with 3 ft in front; 6 ft left the pantry 4 ft wide
  mudroom: [5.5, 6],            // the pantry gets what is left of the service column
  garageW: [22, 23],
  garageD: [24],
};

// Tatami option (Japanese layout, off by default): a 12 ft front band, so the front bedrooms are
// 12 ft deep (4 half-mats).
export const TATAMI_RANGES = { front: [12] };

export const FRONT_ORDERS = [
  ['Bedroom 2', 'Hall Bath', 'Bedroom 3', 'Mech Closet'],
  ['Mech Closet', 'Bedroom 2', 'Hall Bath', 'Bedroom 3'],
  ['Bedroom 2', 'Mech Closet', 'Hall Bath', 'Bedroom 3'],
  ['Hall Bath', 'Bedroom 2', 'Bedroom 3', 'Mech Closet'],
  ['Bedroom 2', 'Bedroom 3', 'Hall Bath', 'Mech Closet'],
];

export function sampleParams(rand, options = {}) {
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const p = {};
  for (const [k, v] of Object.entries(RANGES)) p[k] = pick(options.tatami && TATAMI_RANGES[k] ? TATAMI_RANGES[k] : v);
  p.frontOrder = pick(FRONT_ORDERS);
  p.suiteOrder = pick(['bath-closet', 'closet-bath']);
  p.mirror = rand() < 0.5;
  p.doorEnd = pick(['lo', 'hi']);
  return p;
}

/**
 * Build the room rectangles for one set of dimensions.
 * Returns { rooms: [{ name, rect }], circulation: [names placed first], params, footprint }.
 */
export function layout(params) {
  const p = { ...params };
  const F = p.front;
  const H = p.hall;
  const B = p.back;
  const D = F + H + B; // house depth
  const xS = p.garageW; // the house starts east of the garage
  const xE = xS + p.service;
  // Fit: the back band (kitchen, dining, living) and the front band (bedrooms, hall bath, mech)
  // end at the same line, so solve the bedroom widths from the living room's target area.
  if (p.bed2 == null || p.bed3 == null) {
    let living = Math.round((p.livingArea / B) * 4) / 4;
    const others = p.kitchen + p.dining - p.entry - p.hallBath - p.mech;
    // Keep the larger bedroom at or under 168 sf by giving up living width, but never below
    // the 215 sf living minimum; the program check catches anything still over.
    const bedCap = Math.floor((168 / F) * 4) / 4;
    const livingMin = Math.ceil((215 / B) * 4) / 4;
    const over = (others + living) / 2 + (p.bedSplit || 0) / 2 - bedCap;
    if (over > 0) living = Math.max(livingMin, living - Math.ceil(over * 2 * 4) / 4);
    const beds = others + living;
    const half = Math.round((beds / 2) * 4) / 4;
    p.bed2 = half + (p.bedSplit || 0) / 2;
    p.bed3 = beds - p.bed2;
  }
  const widths = { 'Bedroom 2': p.bed2, 'Bedroom 3': p.bed3, 'Hall Bath': p.hallBath, 'Mech Closet': p.mech };
  const frontRun = p.frontOrder.reduce((s, n) => s + widths[n], 0);
  const xP = xE + p.entry + frontRun; // where the hall ends and the primary suite begins
  const placed = [];
  const put = (name, r) => placed.push({ name, rect: r });

  // 1. Circulation first: the entry runs from the front door back past the hall line, and the
  //    hall runs from the entry to the primary suite.
  put('Entry', rect(xE, 0, xE + p.entry, F + H));
  put('Hall', rect(xE + p.entry, F, xP, F + H));
  const circulation = ['Entry', 'Hall'];

  // 2. Rooms fitted around the circulation.
  //    Front band, above the hall: bedrooms 2 and 3, hall bath, mech closet, in the chosen order.
  let x = xE + p.entry;
  for (const n of p.frontOrder) {
    put(n, rect(x, 0, x + widths[n], F));
    x += widths[n];
  }
  //    Back band, behind the hall: kitchen right behind the entry, then dining, then living to the suite.
  const xK1 = xE + p.kitchen;
  const xD1 = xK1 + p.dining;
  put('Kitchen', rect(xE, F + H, xK1, D));
  put('Dining', rect(xK1, F + H, xD1, D));
  put('Living', rect(xD1, F + H, xP, D));
  //    Primary suite at the end of the hall: bedroom in front, bath and closet behind it.
  put('Primary Bedroom', rect(xP, 0, xP + p.primary, F + H));
  const xB1 = xP + (p.suiteOrder === 'bath-closet' ? p.primaryBath : p.primary - p.primaryBath);
  if (p.suiteOrder === 'bath-closet') {
    put('Primary Bath', rect(xP, F + H, xB1, D));
    put('Primary Closet', rect(xB1, F + H, xP + p.primary, D));
  } else {
    put('Primary Closet', rect(xP, F + H, xB1, D));
    put('Primary Bath', rect(xB1, F + H, xP + p.primary, D));
  }
  //    Service column between the garage and the entry: office in front, then laundry, mudroom, pantry.
  put('Office', rect(xS, 0, xE, F));
  const yM = F + p.laundry;
  const yP = yM + p.mudroom;
  put('Laundry', rect(xS, F, xE, yM));
  put('Mudroom', rect(xS, yM, xE, yP));
  put('Pantry', rect(xS, yP, xE, D));
  //    Garage on the far side, flush with the back wall so the house steps forward of it.
  const gy0 = Math.max(0, D - p.garageD);
  put('Garage', rect(0, gy0, xS, gy0 + p.garageD));

  const W = xP + p.primary;
  if (p.mirror) {
    for (const r of placed) r.rect = rect(W - r.rect.x1, r.rect.y0, W - r.rect.x0, r.rect.y1);
  }
  return { rooms: placed, circulation, params: { ...p }, footprint: { width: W, depth: D } };
}

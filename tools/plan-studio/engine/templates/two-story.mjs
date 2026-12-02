// Two-story template, the default (Chris, 2026-12-02: start from the most common house built).
// In the Pacific division 52.5 percent of new single-family homes finished in 2025 had two or more
// stories (NAHB from the Census Survey of Construction), and the West's median new home is about
// 2,150 sf (Census quarterly, Q3 2026 preliminary). So: a two-story, three-bedroom house with an
// attached two-car garage, about 2,150 sf.
//
// Main floor: the family comes in from the garage through the mudroom to the kitchen; guests come
// in the front door to a foyer with a coat closet and a powder room, then a short hall to the
// great room (kitchen, dining, living across the back). A switchback stair stands behind the
// foyer, against the front wall, so its bottom and top both open onto the halls at its back.
// Upstairs: bedrooms 2 and 3 and the hall bath across the front, the primary suite and a loft
// across the back, all off one hall that runs the width of the house.
//
// Coordinates: feet, x to the right, y toward the back, the garage on the left (x below the house),
// unless mirrored. Every room carries its level: 0 main floor, 1 upstairs.

import { rect } from '../geometry.mjs';
import { designStair } from '../stair.mjs';

export const RANGES = {
  depth: [29, 29.5],              // house depth, both floors: deep enough for a 13.5 ft primary bedroom upstairs, shallow enough that the 8 ft main floor window heads light the great room
  hallMain: [4, 4.25],           // main hall depth behind the foyer and stair (45 to 51 in)
  service: [7.5, 8],             // laundry and mudroom column beside the garage
  laundry: [5.5, 6],             // laundry depth: washer and dryer with 36 in in front
  powderW: [6, 6.5],             // powder and pantry column: toilet and lavatory side by side on one wall need 6.5 ft (18 and 20 in to their centerlines)
  powder: [5.5, 6],              // powder depth
  foyer: [9, 9.5, 10],           // foyer width
  office: [11, 11.5],            // office width; bedroom 3 above it is the same width (11 ft lets the queen bed clear the door swing)
  kitchen: [12, 12.5, 13],
  dining: [10.5, 11, 11.5],
  upperFront: [11.75, 12],     // upstairs front band depth (bedrooms 2 and 3, hall bath); at 11.5 ft or less an 11 ft bedroom 3 found no bed layout clear of the door and the egress window
  hallBath: [6, 6.5, 7],         // a 60 in tub across the front, toilet and lavatory along the side walls
  mech: [3.25, 3.5],             // mech closet: a 30 in door with 4 in returns needs 38 in
  loft: [10.5, 11, 11.5, 12],
  closet: [4.5, 5],
  primaryBath: [8.5, 9, 9.5, 10],
  garageW: [22, 23],
  garageD: [22, 23, 24],
};

export const UPPER_ORDERS = [
  ['Bedroom 2', 'Hall Bath', 'Mech Closet'],
  ['Bedroom 2', 'Mech Closet', 'Hall Bath'],
  ['Hall Bath', 'Bedroom 2', 'Mech Closet'],
];

export const circulation = ['Entry', 'Hall', 'Stair', 'Stairwell', 'Upper Hall'];

export function sampleParams(rand) {
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const p = {};
  for (const [k, v] of Object.entries(RANGES)) p[k] = pick(v);
  p.upperOrder = pick(UPPER_ORDERS);
  p.suite = pick(['loft-left', 'loft-right']);
  p.lower = pick(['lo', 'hi']);
  p.mirror = rand() < 0.5;
  p.doorEnd = pick(['lo', 'hi']);
  return p;
}

/** Build the room rectangles for one set of dimensions. */
export function layout(params) {
  const p = { ...params };
  const xS = p.garageW;                         // the house starts at the garage's right side
  const D = p.depth;
  const s0 = xS + p.service + p.powderW + p.foyer; // the stair's left edge
  const stair = designStair({ x0: s0, y0: 0, lower: p.lower });
  const SD = stair.depth;
  const F = SD + p.hallMain;                    // main front band depth
  const W = p.service + p.powderW + p.foyer + stair.width + p.office;
  const xE = xS + W;
  const placed = [];
  const put = (name, r, level) => placed.push({ name, rect: r, level });

  // Main floor, front band: laundry and mudroom, powder and pantry, foyer, stair, office.
  const x1 = xS + p.service;
  const x2 = x1 + p.powderW;
  put('Laundry', rect(xS, 0, x1, p.laundry), 0);
  put('Mudroom', rect(xS, p.laundry, x1, F), 0);
  put('Powder', rect(x1, 0, x2, p.powder), 0);
  put('Pantry', rect(x1, p.powder, x2, F), 0);
  put('Entry', rect(x2, 0, s0, SD), 0);
  put('Stair', stair.rect, 0);
  put('Hall', rect(x2, SD, s0 + stair.width, F), 0);
  put('Office', rect(s0 + stair.width, 0, xE, F), 0);
  // Back band: the great room, kitchen next to the mudroom.
  const xK = xS + p.kitchen;
  const xD = xK + p.dining;
  put('Kitchen', rect(xS, F, xK, D), 0);
  put('Dining', rect(xK, F, xD, D), 0);
  put('Living', rect(xD, F, xE, D), 0);
  // Garage, flush with the back wall so the house steps forward of it.
  const gy0 = Math.max(0, D - p.garageD);
  put('Garage', rect(0, gy0, xS, gy0 + p.garageD), 0);

  // Upstairs. The front band runs to the stairwell; bedroom 3 stands over the office.
  const U = p.upperFront;
  const widths = { 'Hall Bath': p.hallBath, 'Mech Closet': p.mech };
  widths['Bedroom 2'] = s0 - xS - p.hallBath - p.mech;
  let x = xS;
  for (const n of p.upperOrder) { put(n, rect(x, 0, x + widths[n], U), 1); x += widths[n]; }
  put('Stairwell', rect(s0, 0, s0 + stair.width, U), 1);
  put('Bedroom 3', rect(s0 + stair.width, 0, xE, U), 1);
  put('Upper Hall', rect(xS, U, xE, U + 3.5), 1);
  const yB = U + 3.5;
  const back = p.suite === 'loft-left'
    ? [['Loft', p.loft], ['Primary Closet', p.closet], ['Primary Bath', p.primaryBath], ['Primary Bedroom', null]]
    : [['Primary Bedroom', null], ['Primary Bath', p.primaryBath], ['Primary Closet', p.closet], ['Loft', p.loft]];
  const fixedW = back.reduce((s, [, w]) => s + (w || 0), 0);
  x = xS;
  for (const [n, w0] of back) { const w = w0 ?? W - fixedW; put(n, rect(x, yB, x + w, D), 1); x += w; }

  // Stair landings: 36 in of clear floor at the bottom (main hall) and at the top (stairwell strip
  // and upper hall), reserved before any door or object is placed.
  const landings = [
    { room: 'Hall', rect: rect(stair.bottom.x[0], SD, stair.bottom.x[1], SD + 3), kind: 'approach', stair: 'bottom', level: 0 },
    { room: 'Upper Hall', rect: rect(stair.top.x[0], U, stair.top.x[1], U + Math.min(3, 3.5)), kind: 'approach', stair: 'top', level: 1, also: { room: 'Stairwell', rect: rect(stair.top.x[0], SD, stair.top.x[1], U) } },
  ];

  if (p.mirror) {
    const m = (r) => rect(xS + xE - r.x1, r.y0, xS + xE - r.x0, r.y1);
    for (const r of placed) r.rect = r.name === 'Garage' ? rect(xE + (xS - r.rect.x1), r.rect.y0, xE + (xS - r.rect.x0), r.rect.y1) : m(r.rect);
    // Mirror the house about its own center and move the garage to the other side.
    const shift = -xS; // put the house back at x = 0 so the garage sits at xE - xS .. xE
    for (const r of placed) r.rect = rect(r.rect.x0 + shift, r.rect.y0, r.rect.x1 + shift, r.rect.y1);
    for (const l of landings) { l.rect = m(l.rect); l.rect = rect(l.rect.x0 + shift, l.rect.y0, l.rect.x1 + shift, l.rect.y1); if (l.also) { l.also.rect = m(l.also.rect); l.also.rect = rect(l.also.rect.x0 + shift, l.also.rect.y0, l.also.rect.x1 + shift, l.also.rect.y1); } }
    mirrorStair(stair, (v) => xS + xE - v + shift);
  }
  return { rooms: placed, circulation, params: { ...p, stairDepth: SD, frontBand: F, width: W }, footprint: { width: W, depth: D }, stair, landings, levels: 2 };
}

/** Mirror the stair's x coordinates with f(x). */
function mirrorStair(st, f) {
  const mr = (r) => rect(f(r.x1), r.y0, f(r.x0), r.y1);
  st.rect = mr(st.rect);
  for (const fl of st.flights) fl.rect = mr(fl.rect);
  st.bottom.x = [f(st.bottom.x[1]), f(st.bottom.x[0])];
  st.top.x = [f(st.top.x[1]), f(st.top.x[0])];
  st.centerWall.at = f(st.centerWall.at);
  for (const g of st.guards) [g.from, g.to] = [f(g.to), f(g.from)];
}

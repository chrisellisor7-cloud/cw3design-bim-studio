// Two-story template, the default (Chris, 2026-12-02: start from the most common house built).
// In the Pacific division 52.5 percent of new single-family homes finished in 2025 had two or more
// stories (NAHB from the Census Survey of Construction), and the West's median new home is about
// 2,150 sf (Census quarterly, Q3 2026 preliminary). So: a two-story, three-bedroom house with an
// attached two-car garage, about 2,150 sf.
//
// Main floor: the family comes in from the garage through the mudroom, dropping groceries in a
// walk-through pantry on the way to the kitchen, and leaves by a back hall beside it; guests come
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

// Trimmed 2026-12-02 (Chris: "Trim them") toward the 2,150 sf Pacific median: narrower service,
// powder, foyer and office columns, a smaller loft, and 3 to 4 ft of the upstairs back band left
// unbuilt past the loft.
export const RANGES = {
  depth: [29, 29.5],              // house depth, both floors: deep enough for a 13.5 ft primary bedroom upstairs, shallow enough that the 8 ft main floor window heads light the great room
  hallMain: [4.25],              // main hall depth behind the foyer and stair (45 to 51 in)
  service: [8.5],                 // mudroom, back hall and walk-through pantry column beside the garage; 8.5 ft so a 5 ft pantry takes 16 in shelves beside its 36 in way through, next to the 42 in back hall (Chris 2026-12-09)
  pantry: [6],                   // depth of the band behind the mudroom that holds the pantry and the back hall
  backHall: [3.5],               // back hall width, mudroom to kitchen: 42 in (Chris 2026-12-09: the kitchen reaches the mudroom without walking through the pantry)
  powderW: [6],                  // powder and pantry column; trimmed to 6 ft, the narrowest that passed every powder room check
  powder: [6.5],                 // powder depth: 6.5 ft lets the toilet sit clear of the door and out of view; the laundry in front takes the rest of the band
  foyer: [9, 9.5],               // foyer width
  office: [10.5, 11],            // office width; bedroom 3 above it is the same width. A 10.5 ft office takes the 12 ft upstairs front band (see sampleParams)
  kitchen: [12, 12.5, 13],
  dining: [10.5, 11, 11.5],
  upperFront: [11.75, 12],     // upstairs front band depth (bedrooms 2 and 3, hall bath); at 11.5 ft or less an 11 ft bedroom 3 found no bed layout clear of the door and the egress window
  hallBath: [6, 6.5, 7],         // a 60 in tub across the front, toilet and lavatory along the side walls
  mech: [3.25, 3.5],             // mech closet: a 30 in door with 4 in returns needs 38 in
  loft: [10, 10.5],               // trimmed (Chris 2026-12-02: bring the two-story toward the 2,150 sf median)
  upperCut: [3, 4],               // feet of the upstairs back band left unbuilt past the loft: a one-story roof over the kitchen or living room
  closet: [4.5],
  primaryBath: [8.5, 9],
  garageW: [22, 23],
  garageD: [26],                 // 26 ft deep so the garage wall reaches the shorter mudroom with room for a 36 in door
};

// Tatami option (Japanese layout, off by default): the sizes that put bedroom 3 and the office on
// 3 ft steps, 12 by 12 ft (8 mats), and the front bedrooms 12 ft deep. It adds about 1 ft to the
// office column, so the house grows a little past the trim target.
export const TATAMI_RANGES = { office: [12], upperFront: [12] };

// Narrowest primary bedroom and loft the back band may be squeezed to.
export const PRIMARY_MIN_W = 14;
export const LOFT_MIN_W = 9;

export const UPPER_ORDERS = [
  ['Bedroom 2', 'Hall Bath', 'Mech Closet'],
  ['Bedroom 2', 'Mech Closet', 'Hall Bath'],
  ['Hall Bath', 'Bedroom 2', 'Mech Closet'],
];

export const circulation = ['Entry', 'Hall', 'Back Hall', 'Stair', 'Stairwell', 'Upper Hall'];

export function sampleParams(rand, options = {}) {
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const p = {};
  for (const [k, v] of Object.entries(RANGES)) p[k] = pick(options.tatami && TATAMI_RANGES[k] ? TATAMI_RANGES[k] : v);
  // Bedroom 3 sits over the office. At 10.5 by 11.75 ft no queen bed layout clears the door swing
  // (every one of 16 such samples failed, 2026-12-02), so a 10.5 ft office takes the 12 ft band.
  if (p.office < 11) p.upperFront = Math.max(p.upperFront, 12);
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

  // Main floor, front band (Chris 2026-12-02: no bathroom as you walk in, no toilet in view of the
  // front door). Service column: the mudroom off the garage at the front, then a walk-through pantry
  // into the kitchen. Next column: the laundry off the mudroom, and the powder room behind it
  // opening off the back hall, out of sight of the front door.
  // Behind the mudroom the band splits (Chris 2026-12-09): the walk-through pantry against the garage
  // wall, where groceries are dropped on the way in, and a 42 in back hall beside it, so the family
  // leaves the kitchen for the garage without walking through the pantry.
  const x1 = xS + p.service;
  const x2 = x1 + p.powderW;
  const xP = x1 - p.backHall;
  put('Mudroom', rect(xS, 0, x1, F - p.pantry), 0);
  put('Pantry', rect(xS, F - p.pantry, xP, F), 0);
  put('Back Hall', rect(xP, F - p.pantry, x1, F), 0);
  put('Laundry', rect(x1, 0, x2, F - p.powder), 0);
  put('Powder', rect(x1, F - p.powder, x2, F), 0);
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
  // The primary bedroom takes what is left of the back band. Keep it at least PRIMARY_MIN_W wide
  // (13.5 ft deep by 14 ft gives about 190 sf, inside the 180 to 260 sf program): give back the
  // unbuilt cut first, then narrow the loft, never below LOFT_MIN_W.
  let cut = p.upperCut || 0;                    // the upstairs back band stops short of the house end at the loft
  const sumW = () => back.reduce((s, [, w]) => s + (w || 0), 0);
  const shortBy = () => PRIMARY_MIN_W - (W - cut - sumW());
  if (shortBy() > 0) cut = Math.max(0, cut - shortBy());
  if (shortBy() > 0) {
    const loft = back.find(([n]) => n === 'Loft');
    loft[1] = Math.max(LOFT_MIN_W, loft[1] - shortBy());
  }
  p.upperCut = cut;
  const fixedW = sumW();
  x = p.suite === 'loft-left' ? xS + cut : xS;
  for (const [n, w0] of back) { const w = w0 ?? W - cut - fixedW; put(n, rect(x, yB, x + w, D), 1); x += w; }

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

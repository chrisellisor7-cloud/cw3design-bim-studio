// Build a BIM Studio (BIMCraft) model from a passing plan. Takes the cw3-plan/2 JSON that
// export.mjs writes and turns it into a BIMCraft command script: one `ID {json}` per line, run
// with `bimcraft-cli run --script <file> --save house.bimc --save house.ifc`. The script makes the
// levels, the wall, door, window, floor and roof types, then the walls, doors, windows, room
// separation lines, rooms, ceilings, floors, porches, the stair and its guards, the furniture and
// fixtures, and the roofs. Every length in BIMCraft is millimetres; the plan's are feet.
// Plan x runs right and plan y toward the back of the house, the same as BIMCraft's x and y.

import { spawnSync } from 'node:child_process';
import { writeFileSync, existsSync } from 'node:fs';
import { GARAGE_DROP_IN, GARAGE_FALL_IN_PER_FT } from './garage.mjs';

export const MM_PER_FT = 304.8;
const mm = (ft) => Math.round(ft * MM_PER_FT * 10) / 10;
const P = ([x, y]) => [mm(x), mm(y)];
const inch = (ft) => Math.round(ft * 12 * 100) / 100;
const fmtIn = (ft) => {
  const v = inch(ft);
  return Number.isInteger(v) ? `${v}` : `${v}`.replace(/\.?0+$/, '');
};
const EPS = 1e-6;
const ROOF_SLOPE_DEG = +(Math.atan(5 / 12) * 180 / Math.PI).toFixed(2); // 5:12, the common Pacific Northwest pitch
export const EAVE_FT = 1.5; // 18 in overhang
// The garage slab sits 4 in below the house floor where it meets the house and falls 1/8 in a foot
// toward the vehicle door, so spills run out (IRC R309.1; the step stays under R311.3.2's 7 3/4 in).

const line = (id, params, ref) => `${ref ? `@${ref} = ` : ''}${id} ${JSON.stringify(params)}`;

// ---------- small geometry ----------
const polyArea = (pts) => pts.reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
function inside(pt, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
// A point inside a polygon: its centroid if that is inside, else the middle of a grid cell inside it.
function interiorPoint(poly) {
  const A = polyArea(poly);
  let cx = 0, cy = 0;
  poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length]; const f = p[0] * q[1] - q[0] * p[1]; cx += (p[0] + q[0]) * f; cy += (p[1] + q[1]) * f; });
  const c = [cx / (6 * A), cy / (6 * A)];
  if (inside(c, poly)) return c;
  const xs = [...new Set(poly.map((p) => p[0]))].sort((a, b) => a - b), ys = [...new Set(poly.map((p) => p[1]))].sort((a, b) => a - b);
  for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < ys.length; j++) {
    const m = [(xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2];
    if (inside(m, poly)) return m;
  }
  return poly[0];
}

// The union of axis-aligned polygons as loops, outer loops counter-clockwise and holes clockwise.
// Each loop edge carries `tag`, what lies on its other side ('in' when `other` covers it), so a
// roof can tell its eaves from where it meets a taller wall.
export function unionLoops(polys, other = []) {
  const xs = [...new Set(polys.flat().map((p) => +p[0].toFixed(4)))].sort((a, b) => a - b);
  const ys = [...new Set(polys.flat().map((p) => +p[1].toFixed(4)))].sort((a, b) => a - b);
  if (xs.length < 2 || ys.length < 2) return [];
  const filled = (i, j) => {
    if (i < 0 || j < 0 || i >= xs.length - 1 || j >= ys.length - 1) return false;
    const m = [(xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2];
    return polys.some((p) => inside(m, p));
  };
  const cover = (pt) => other.some((p) => inside(pt, p));
  const grid = [];
  for (let i = 0; i < xs.length - 1; i++) { grid[i] = []; for (let j = 0; j < ys.length - 1; j++) grid[i][j] = filled(i, j); }
  const at = (i, j) => (i >= 0 && j >= 0 && i < xs.length - 1 && j < ys.length - 1 ? grid[i][j] : false);
  // Directed boundary edges with the filled cell on their left.
  const edges = [];
  const probe = 0.01;
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < ys.length - 1; j++) {
    if (!grid[i][j]) continue;
    const [x0, x1, y0, y1] = [xs[i], xs[i + 1], ys[j], ys[j + 1]];
    if (!at(i, j - 1)) edges.push({ a: [x0, y0], b: [x1, y0], tag: cover([(x0 + x1) / 2, y0 - probe]) ? 'in' : 'out' });
    if (!at(i + 1, j)) edges.push({ a: [x1, y0], b: [x1, y1], tag: cover([x1 + probe, (y0 + y1) / 2]) ? 'in' : 'out' });
    if (!at(i, j + 1)) edges.push({ a: [x1, y1], b: [x0, y1], tag: cover([(x0 + x1) / 2, y1 + probe]) ? 'in' : 'out' });
    if (!at(i - 1, j)) edges.push({ a: [x0, y1], b: [x0, y0], tag: cover([x0 - probe, (y0 + y1) / 2]) ? 'in' : 'out' });
  }
  const key = (p) => `${p[0].toFixed(4)},${p[1].toFixed(4)}`;
  const from = new Map();
  for (const e of edges) { const k = key(e.a); if (!from.has(k)) from.set(k, []); from.get(k).push(e); }
  const used = new Set();
  const loops = [];
  for (const e0 of edges) {
    if (used.has(e0)) continue;
    const chain = [];
    let e = e0;
    while (e && !used.has(e)) {
      used.add(e);
      chain.push(e);
      const nexts = (from.get(key(e.b)) || []).filter((n) => !used.has(n));
      if (nexts.length <= 1) { e = nexts[0]; continue; }
      // At a pinch point, turn as far left as possible so loops stay simple.
      const d = [e.b[0] - e.a[0], e.b[1] - e.a[1]];
      const turn = (n) => { const q = [n.b[0] - n.a[0], n.b[1] - n.a[1]]; return Math.atan2(d[0] * q[1] - d[1] * q[0], d[0] * q[0] + d[1] * q[1]); };
      e = nexts.sort((p, q) => turn(q) - turn(p))[0];
    }
    // Merge collinear edges that share a tag.
    const pts = [], tags = [];
    for (const c of chain) {
      const n = pts.length;
      if (n >= 1) {
        const prevDir = [c.a[0] - pts[n - 1][0], c.a[1] - pts[n - 1][1]];
        const dir = [c.b[0] - c.a[0], c.b[1] - c.a[1]];
        if (Math.abs(prevDir[0] * dir[1] - prevDir[1] * dir[0]) < EPS && tags[n - 1] === c.tag) continue;
      }
      pts.push(c.a); tags.push(c.tag);
    }
    // The first and last edges may be collinear too.
    if (pts.length > 3) {
      const n = pts.length, a = pts[n - 1], b = pts[0], c = pts[1];
      const d1 = [b[0] - a[0], b[1] - a[1]], d2 = [c[0] - b[0], c[1] - b[1]];
      if (Math.abs(d1[0] * d2[1] - d1[1] * d2[0]) < EPS && tags[n - 1] === tags[0]) { pts.shift(); tags.shift(); }
    }
    if (pts.length >= 3) loops.push({ pts, tags, area: polyArea(pts) });
  }
  return loops;
}

// Push each edge of a rectilinear loop out by its own distance (counter-clockwise loop: out is right of each edge).
export function offsetLoop(pts, dists) {
  const n = pts.length;
  const normal = (i) => { const a = pts[i], b = pts[(i + 1) % n]; const len = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[1] - a[1]) / len, -(b[0] - a[0]) / len]; };
  return pts.map((p, i) => {
    const prev = (i - 1 + n) % n;
    const n0 = normal(prev), n1 = normal(i);
    return [p[0] + n0[0] * dists[prev] + n1[0] * dists[i], p[1] + n0[1] * dists[prev] + n1[1] * dists[i]];
  });
}

// ---------- the parts of a house in BIMCraft terms ----------
const OPERATION = { door: 'swing', slider: 'sliding', garage: 'sectional', pocket: 'sliding' };
const DEFAULT_HEIGHT = { door: 6.833, slider: 6.833, garage: 7, pocket: 6.833 };

// Families BIMCraft's library has, sized by type; the rest are boxes made here.
const LIBRARY = {
  queenBed: { family: 'Bed', size: (w, d) => ({ Width: w, Length: d }) },
  kingBed: { family: 'Bed', size: (w, d) => ({ Width: w, Length: d }) },
  twinBed: { family: 'Bed', size: (w, d) => ({ Width: w, Length: d }) },
  fullBed: { family: 'Bed', size: (w, d) => ({ Width: w, Length: d }) },
  bed: { family: 'Bed', size: (w, d) => ({ Width: w, Length: d }) },
  sofa: { family: 'Sofa', size: (w, d) => ({ Width: w, Depth: d }) },
  desk: { family: 'Desk', size: (w, d) => ({ Width: w, Depth: d }) },
  counter: { family: 'Base Cabinet', size: (w, d) => ({ Width: w, Depth: d }) },
  vanity: { family: 'Base Cabinet', size: (w, d) => ({ Width: w, Depth: d, Height: 864, Worktop: 'Ceramic tile' }), label: 'Vanity' },
  vanity2: { family: 'Base Cabinet', size: (w, d) => ({ Width: w, Depth: d, Height: 864, Worktop: 'Ceramic tile' }), label: 'Vanity, 2 sinks' },
  sink: { family: 'Kitchen Sink', size: (w, d) => ({ Width: w, Depth: d }) },
  tub: { family: 'Bathtub', size: (w, d) => ({ Length: w, Width: d }) },
  shower: { family: 'Shower', size: (w, d) => ({ Width: w, Depth: d }) },
  toilet: { family: 'WC', size: null },
};
// Boxes: category, height (in), and where they start above the floor (in).
const BOXES = {
  range: { name: 'Range', cat: 'generic', h: 36 },
  fridge: { name: 'Refrigerator', cat: 'generic', h: 70 },
  dishwasher: { name: 'Dishwasher', cat: 'generic', h: 34.5 },
  washer: { name: 'Washer', cat: 'generic', h: 38 },
  dryer: { name: 'Dryer', cat: 'generic', h: 38 },
  stack: { name: 'Washer Dryer Stack', cat: 'generic', h: 76 },
  airHandler: { name: 'Air Handler', cat: 'generic', h: 60 },
  tv: { name: 'TV', cat: 'furniture', h: 30, from: 40 },
  fireplace: { name: 'Gas Fireplace, direct vent', cat: 'generic', h: 54 },
  tvAbove: { name: 'TV above mantel', cat: 'furniture', h: 32, from: 62 },
  dresser: { name: 'Dresser', cat: 'furniture', h: 34 },
  dresser6: { name: 'Dresser', cat: 'furniture', h: 34 },
  nightstand: { name: 'Nightstand', cat: 'furniture', h: 26 },
  shelves: { name: 'Shelving', cat: 'casework', h: 84 },
  rod: { name: 'Closet Rod and Shelf', cat: 'casework', h: 1, from: 66 },
  coat: { name: 'Coat Hooks', cat: 'casework', h: 2, from: 60 },
  bench: { name: 'Bench', cat: 'furniture', h: 18 },
  getabako: { name: 'Shoe Cabinet', cat: 'casework', h: 72 },
};
const CHAIR_FT = 1.5;

// A wall-backed object's local frame: `facing` is its front; BIMCraft's families face -y at angle 0
// with the middle of their back at their insertion point (a table and a chair at their centre).
function placement(o) {
  const [x0, y0, x1, y1] = o.body;
  const c = [(x0 + x1) / 2, (y0 + y1) / 2];
  const f = o.facing || [0, -1];
  const along = Math.abs(f[0]) > 0.5 ? 'x' : 'y';
  const depth = along === 'x' ? x1 - x0 : y1 - y0; // front to back
  const width = along === 'x' ? y1 - y0 : x1 - x0;
  const back = [c[0] - f[0] * depth / 2, c[1] - f[1] * depth / 2];
  const angle = Math.round(Math.atan2(f[1], f[0]) * 180 / Math.PI + 90);
  return { c, back, width, depth, angle: ((angle + 540) % 360) - 180 };
}

export function bimScript(plan, { name } = {}) {
  const L = [];
  const levels = plan.levels.slice().sort((a, b) => a.elevation - b.elevation);
  const top = levels[levels.length - 1];
  const levelName = (lv) => lv.name || `Level ${lv.level + 1}`;
  const byIndex = new Map(levels.map((lv) => [lv.level, lv]));
  const count = { walls: 0, doors: 0, windows: 0, rooms: 0, separators: 0, floors: 0, ceilings: 0, stairs: 0, railings: 0, components: 0, roofs: 0 };

  L.push(`# ${name || plan.program?.layout || 'Cw3 plan'}: built from cw3-plan/2 by tools/plan-studio/engine/bim.mjs`);
  L.push(line('new', { name: name || `Cw3 ${plan.program?.layout || 'plan'}` }));
  L.push(line('units', { length: 'ft-in' }));

  // Levels: BIMCraft starts with two; the first becomes the main floor and the second the next floor
  // up, or the roof of a one-story house.
  L.push(line('elements', { category: 'levels' }, 'lv'));
  L.push(line('modify', { id: '@lv.elements.0.id', name: levelName(levels[0]), elevation: 0 }));
  const roofElev = top.elevation + top.wallHeight;
  if (levels.length > 1) {
    L.push(line('modify', { id: '@lv.elements.1.id', name: levelName(levels[1]), elevation: mm(levels[1].elevation) }));
    for (const lv of levels.slice(2)) L.push(line('level', { elevation: mm(lv.elevation), name: levelName(lv) }));
    L.push(line('level', { elevation: mm(roofElev), name: 'Roof' }));
  } else {
    L.push(line('modify', { id: '@lv.elements.1.id', name: 'Roof', elevation: mm(roofElev) }));
  }
  const lowerRoofLevel = levels.length > 1 ? 'Main roof' : 'Roof';
  if (levels.length > 1) L.push(line('level', { elevation: mm(levels[0].elevation + levels[0].wallHeight), name: 'Main roof' }));

  // ---------- types ----------
  const wallTypes = new Map();
  const wallType = (w) => {
    const t = w.thickness || 0.375;
    const kind = w.exterior ? 'Exterior' : w.garage ? 'Garage separation' : 'Interior';
    const nm = `${kind}, ${fmtIn(t)} in`;
    if (!wallTypes.has(nm)) {
      const total = mm(t), gyp = 15.9; // 5/8 in gypsum
      const layers = w.exterior
        ? [{ function: 'finish', material: 'Wood', thickness: 19 }, { function: 'structure', material: 'Timber', thickness: +(total - 19 - gyp).toFixed(1) }, { function: 'finish', material: 'Gypsum board', thickness: gyp }]
        : [{ function: 'finish', material: 'Gypsum board', thickness: gyp }, { function: 'structure', material: 'Timber', thickness: +(total - 2 * gyp).toFixed(1) }, { function: 'finish', material: 'Gypsum board', thickness: gyp }];
      wallTypes.set(nm, { category: 'wall', name: nm, layers });
    }
    return nm;
  };
  const openingTypes = new Map();
  const openingType = (o) => {
    const isDoor = o.kind !== 'window';
    const w = o.width, h = o.height || DEFAULT_HEIGHT[o.kind] || 6.833;
    let nm;
    if (isDoor) nm = `${o.kind === 'garage' ? 'Garage door' : o.kind === 'slider' ? 'Sliding door' : o.kind === 'pocket' ? 'Pocket door' : 'Door'} ${fmtIn(w)} x ${fmtIn(h)}${o.rating ? ', solid core, self-closing' : ''}`;
    else nm = `Window ${fmtIn(w)} x ${fmtIn(h)}, sill ${fmtIn(o.sill)}${o.tempered ? ', tempered' : ''}`;
    if (!openingTypes.has(nm)) {
      openingTypes.set(nm, isDoor
        ? { category: 'door', name: nm, width: mm(w), height: mm(h), operation: OPERATION[o.kind] || 'swing' }
        : { category: 'window', name: nm, width: mm(w), height: mm(h), sill: mm(o.sill || 3) });
    }
    return nm;
  };
  for (const lv of levels) for (const w of lv.walls) wallType(w);
  // Sliding doors come from BIMCraft's Sliding Door family, sized by a type of their own, so the plan
  // draws their panels; swing and garage doors and the windows are project types.
  // Windows come from its Casement Window family (the egress window of a US house), so they glaze.
  const sliderTypes = {}, windowTypes = {};
  for (const lv of levels) for (const o of lv.openings) {
    const nm = openingType(o);
    if (o.kind === 'slider') sliderTypes[nm] = { Width: mm(o.width), Height: mm(o.height || DEFAULT_HEIGHT.slider) };
    if (o.kind === 'window') windowTypes[nm] = { Width: mm(o.width), Height: mm(o.height), 'Sill Height': mm(o.sill || 3) };
  }
  for (const t of [...wallTypes.values(), ...[...openingTypes.values()].filter((t) => !sliderTypes[t.name] && !windowTypes[t.name])]) L.push(line('type', t));
  if (Object.keys(sliderTypes).length) L.push(line('family', { name: 'Sliding Door', types: sliderTypes }));
  if (Object.keys(windowTypes).length) L.push(line('family', { name: 'Casement Window', types: windowTypes }));
  // The stair and guard rules of IRC R311.7 and R312 (the 2023 Oregon residential code follows them),
  // on BIMCraft's IBC row, so its stair check measures the stair the way the plan's review did.
  L.push(line('building_code', { set: 'ibc', rules: { stairs: { riser: 196.85, riser_max: 196.85, going: 254, going_min: 254, width_min: 914.4, headroom: 2032, landing_length: 914.4, guard_min: 914.4, handrail_min: 863.6, handrail_max: 965.2, winder_going_min: 254, winder_narrow_min: 152.4 } } }));

  const framingFt = levels.length > 1 ? Math.max(0.5, levels[1].elevation - levels[0].elevation - levels[0].wallHeight) : 1;
  L.push(line('type', { category: 'floor', name: 'Slab on grade, 4 in', layers: [{ function: 'structure', material: 'Concrete', thickness: 101.6 }] }));
  L.push(line('type', { category: 'floor', name: `Wood floor framing, ${fmtIn(framingFt)} in`, layers: [{ function: 'finish', material: 'Wood', thickness: 19 }, { function: 'structure', material: 'Timber', thickness: +(mm(framingFt) - 19).toFixed(1) }] }));
  L.push(line('type', { category: 'floor', name: 'Garage slab, 4 in', layers: [{ function: 'structure', material: 'Concrete', thickness: 101.6 }] }));
  L.push(line('type', { category: 'floor', name: 'Porch slab, 4 in', layers: [{ function: 'structure', material: 'Concrete', thickness: 101.6 }] }));
  L.push(line('type', { category: 'floor', name: 'Engawa deck', layers: [{ function: 'finish', material: 'Wood', thickness: 25 }, { function: 'structure', material: 'Timber', thickness: 140 }] }));
  L.push(line('type', { category: 'roof', name: 'Asphalt shingles on trusses', layers: [{ function: 'finish', material: 'Roof tiles', thickness: 12 }, { function: 'substrate', material: 'Timber', thickness: 16 }, { function: 'structure', material: 'Timber', thickness: 140 }] }));
  L.push(line('type', { category: 'ceiling', name: 'Gypsum, 5/8 in', thickness: 15.9 }));
  L.push(line('type', { category: 'railing', name: 'Guard 36 in', height: 914.4, spacing: 101.6 }));
  const floorType = (lv) => (lv === levels[0] ? 'Slab on grade, 4 in' : `Wood floor framing, ${fmtIn(framingFt)} in`);
  // Each garage's slab: 4 in down at its back, falling toward its vehicle door, and how far down it is
  // at the door, where the garage's outside walls and the door stand.
  const garageSlabs = new Map();
  for (const r of levels[0].rooms.filter((q) => q.type === 'garage')) {
    const door = levels[0].openings.find((o) => o.kind === 'garage' && o.room === r.name);
    const xs = r.boundary.map((p) => p[0]); const ys = r.boundary.map((p) => p[1]);
    const box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    if (!door) { garageSlabs.set(r.name, { room: r, tail: null, atDoorIn: GARAGE_DROP_IN }); continue; }
    const [cx, cy] = door.center;
    // The tail is the point across the garage from the door.
    const tail = Math.abs(cy - box.y0) < 1e-6 ? [cx, box.y1] : Math.abs(cy - box.y1) < 1e-6 ? [cx, box.y0] : Math.abs(cx - box.x0) < 1e-6 ? [box.x1, cy] : [box.x0, cy];
    const run = Math.hypot(tail[0] - cx, tail[1] - cy);
    garageSlabs.set(r.name, { room: r, tail, head: [cx, cy], run, atDoorIn: GARAGE_DROP_IN + GARAGE_FALL_IN_PER_FT * run });
  }
  const onBox = (pt, poly) => { const xs = poly.map((p) => p[0]); const ys = poly.map((p) => p[1]); const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]; return pt[0] >= x0 - 1e-6 && pt[0] <= x1 + 1e-6 && pt[1] >= y0 - 1e-6 && pt[1] <= y1 + 1e-6 && (Math.abs(pt[0] - x0) < 1e-6 || Math.abs(pt[0] - x1) < 1e-6 || Math.abs(pt[1] - y0) < 1e-6 || Math.abs(pt[1] - y1) < 1e-6); };
  // A garage's outside walls stand on its slab at the door, so the vehicle door meets the slab.
  const garageBase = (lv, w) => {
    if (lv !== levels[0] || !w.exterior) return 0;
    for (const g of garageSlabs.values()) if (onBox(w.start, g.room.boundary) && onBox(w.end, g.room.boundary)) return -mm(g.atDoorIn / 12);
    return 0;
  };

  // ---------- walls ----------
  // A wall's exterior is to the left of its start to its end in BIMCraft, so exterior walls are
  // drawn with the outside on their left.
  const roomPolys = (lv) => lv.rooms.map((r) => r.boundary);
  const wallDir = new Map(); // `${level}:${id}` -> [a, b] as drawn
  for (const lv of levels) {
    const polys = roomPolys(lv);
    for (const w of lv.walls) {
      let a = w.start, b = w.end;
      if (w.exterior) {
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const left = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
        const mid = [(a[0] + b[0]) / 2 + left[0], (a[1] + b[1]) / 2 + left[1]];
        if (polys.some((p) => inside(mid, p))) [a, b] = [b, a];
      }
      wallDir.set(`${lv.level}:${w.id}`, [a, b]);
      // An exterior wall under another floor runs up past the floor framing to the next floor, as its
      // sheathing does over the rim joist; every other wall stops at its plate height.
      const next = levels[levels.indexOf(lv) + 1];
      // Only a wall with the next floor on it: a garage or a one-story wing stops at its own plate,
      // under its own roof, and never pokes up through that roof.
      const mid = [(w.start[0] + w.end[0]) / 2, (w.start[1] + w.end[1]) / 2];
      const under = next && next.rooms.some((r) => inside(mid, r.boundary) || onBox(mid, r.boundary));
      const h = w.exterior && under ? next.elevation - lv.elevation : lv.wallHeight;
      const base = garageBase(lv, w);
      L.push(line('wall', { points: [P(a), P(b)], type: wallType(w), level: levelName(lv), height: mm(h) - base, location: 'centre', ...(base ? { base_offset: base } : {}) }));
      count.walls++;
    }
  }
  // The wall between a switchback's flights, and the privacy wall beside a toilet.
  for (const s of plan.stairs || []) {
    const cw = s.centerWall;
    if (!cw) continue;
    const lv = byIndex.get(s.fromLevel);
    const a = cw.axis === 'v' ? [cw.at, cw.from] : [cw.from, cw.at];
    const b = cw.axis === 'v' ? [cw.at, cw.to] : [cw.to, cw.at];
    const dup = lv.walls.some((w) => Math.hypot(w.start[0] - a[0], w.start[1] - a[1]) < 0.01 && Math.hypot(w.end[0] - b[0], w.end[1] - b[1]) < 0.01);
    if (!dup) { L.push(line('wall', { points: [P(a), P(b)], type: wallType({ thickness: cw.thickness }), level: levelName(lv), height: mm(lv.wallHeight), location: 'centre' })); count.walls++; }
  }
  for (const lv of levels) for (const o of lv.objects.filter((x) => x.kind === 'wcWall')) {
    const [x0, y0, x1, y1] = o.body;
    const horiz = x1 - x0 >= y1 - y0;
    const a = horiz ? [x0, (y0 + y1) / 2] : [(x0 + x1) / 2, y0];
    const b = horiz ? [x1, (y0 + y1) / 2] : [(x0 + x1) / 2, y1];
    L.push(line('wall', { points: [P(a), P(b)], type: wallType({ thickness: horiz ? y1 - y0 : x1 - x0 }), level: levelName(lv), height: mm(lv.wallHeight), location: 'centre' }));
    count.walls++;
  }
  // Types made after the first pass (a stair's or a toilet's wall of another thickness).
  const typeLines = [];
  for (const [nm, t] of wallTypes) if (!L.some((l) => l.startsWith('type ') && l.includes(`"name":"${nm}"`))) typeLines.push(line('type', t));
  if (typeLines.length) L.splice(L.findIndex((l) => l.startsWith('wall ')), 0, ...typeLines);

  // ---------- doors and windows ----------
  for (const lv of levels) {
    for (const o of lv.openings) {
      const t = openingType(o);
      const [a, b] = wallDir.get(`${lv.level}:${o.wall}`) || [null, null];
      // Marks carry the floor, since the plan numbers each floor's openings from 1.
      const p = { at: P(o.center), type: t, level: levelName(lv), mark: `${lv.level + 1}-${o.id}` };
      if (o.kind === 'slider') p.family = 'Sliding Door';
      if (o.kind === 'window') { p.family = 'Casement Window'; p.sill = mm(o.sill || 3); }
      if (o.kind === 'door' && a && o.hingePoint && o.swingDirection) {
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const tdir = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
        const left = [-tdir[1], tdir[0]];
        // BIMCraft swings a door to its wall's left and hangs it on the jamb toward the wall's start.
        p.flip_facing = o.swingDirection[0] * left[0] + o.swingDirection[1] * left[1] < 0;
        p.flip_hand = (o.hingePoint[0] - o.center[0]) * tdir[0] + (o.hingePoint[1] - o.center[1]) * tdir[1] > 0;
      }
      if (o.kind === 'garage' && a) {
        // A sectional door's panels and tracks go up and over on the side it opens to: the garage, never outside.
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const left = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
        const probe = [o.center[0] + left[0], o.center[1] + left[1]];
        p.flip_facing = !lv.rooms.some((r) => inside(probe, r.boundary));
      }
      if (o.kind === 'window') { L.push(line('window', p)); count.windows++; } else { L.push(line('door', p)); count.doors++; }
    }
  }

  // ---------- room separation lines, rooms and ceilings ----------
  for (const lv of levels) {
    const segs = new Map();
    for (const r of lv.rooms) {
      const pts = r.boundary;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        const horiz = Math.abs(a[1] - b[1]) < EPS, vert = Math.abs(a[0] - b[0]) < EPS;
        if (!horiz && !vert) continue;
        const ax = horiz ? 0 : 1, at = horiz ? a[1] : a[0];
        let lo = Math.min(a[ax], b[ax]), hi = Math.max(a[ax], b[ax]);
        // What the walls along this line cover.
        const covered = lv.walls
          .filter((w) => (horiz ? Math.abs(w.start[1] - at) < 0.01 && Math.abs(w.end[1] - at) < 0.01 : Math.abs(w.start[0] - at) < 0.01 && Math.abs(w.end[0] - at) < 0.01))
          .map((w) => [Math.min(w.start[ax], w.end[ax]), Math.max(w.start[ax], w.end[ax])])
          .sort((p, q) => p[0] - q[0]);
        const free = [];
        let cur = lo;
        for (const [s, e] of covered) { if (e <= cur || s >= hi) continue; if (s > cur + 0.05) free.push([cur, Math.min(s, hi)]); cur = Math.max(cur, e); }
        if (hi > cur + 0.05) free.push([cur, hi]);
        for (const [s, e] of free) {
          const p0 = horiz ? [s, at] : [at, s], p1 = horiz ? [e, at] : [at, e];
          segs.set(`${p0.map((v) => v.toFixed(3))}|${p1.map((v) => v.toFixed(3))}`, [p0, p1]);
        }
      }
    }
    for (const [p0, p1] of segs.values()) { L.push(line('room_separator', { points: [P(p0), P(p1)], level: levelName(lv) })); count.separators++; }
    lv.rooms.forEach((r, i) => {
      const number = `${lv.level + 1}${String(i + 1).padStart(2, '0')}`;
      L.push(line('room', { point: P(interiorPoint(r.boundary)), level: levelName(lv), name: r.name, number }));
      count.rooms++;
      if (!/stair/i.test(r.name)) {
        L.push(line('ceiling', { boundary: r.boundary.map(P), level: levelName(lv), type: 'Gypsum, 5/8 in', offset: mm(lv.wallHeight) }));
        count.ceilings++;
      }
    });
  }

  // ---------- floors and porches ----------
  for (const lv of levels) {
    const loops = unionLoops(lv === levels[0] ? lv.rooms.filter((r) => !garageSlabs.has(r.name)).map((r) => r.boundary) : roomPolys(lv));
    const outers = loops.filter((l) => l.area > 0), holes = loops.filter((l) => l.area < 0);
    for (const o of outers) {
      const mine = holes.filter((h) => inside(interiorPoint(h.pts.slice().reverse()), o.pts));
      const p = { boundary: o.pts.map(P), level: levelName(lv), type: floorType(lv) };
      if (mine.length) p.openings = mine.map((h) => h.pts.map(P));
      L.push(line('floor', p, `floor${lv.level}`));
      count.floors++;
    }
    if (lv === levels[0]) for (const g of garageSlabs.values()) {
      const p = { boundary: g.room.boundary.map(P), level: levelName(lv), type: 'Garage slab, 4 in', offset: -mm(GARAGE_DROP_IN / 12) };
      if (g.tail) Object.assign(p, { slope: -+(Math.atan(GARAGE_FALL_IN_PER_FT / 12) * 180 / Math.PI).toFixed(3), arrow: [P(g.tail), P(g.head)] });
      L.push(line('floor', p));
      count.floors++;
    }
    for (const po of lv.porches || []) {
      const engawa = po.kind === 'engawa';
      L.push(line('floor', { boundary: po.boundary.map(P), level: levelName(lv), type: engawa ? 'Engawa deck' : 'Porch slab, 4 in', offset: engawa ? 0 : -101.6 }));
      count.floors++;
    }
  }

  // ---------- stairs and guards ----------
  (plan.stairs || []).forEach((s, si) => {
    const from = byIndex.get(s.fromLevel), to = byIndex.get(s.toLevel);
    if (!from || !to || !s.flights?.length) return;
    const f1 = s.flights[0].body;
    const f1c = [(f1[0] + f1[2]) / 2, (f1[1] + f1[3]) / 2];
    const alongY = f1[3] - f1[1] >= f1[2] - f1[0];
    const width = alongY ? f1[2] - f1[0] : f1[3] - f1[1];
    const ends = alongY ? [[f1c[0], f1[1]], [f1c[0], f1[3]]] : [[f1[0], f1c[1]], [f1[2], f1c[1]]];
    // The foot of the stair is the end of the first flight nearest the bottom landing (or, with no
    // landing given, the end away from the turn).
    const bottom = (from.landings || []).find((l) => l.end === 'bottom');
    let target;
    if (bottom) target = [(bottom.rect[0] + bottom.rect[2]) / 2, (bottom.rect[1] + bottom.rect[3]) / 2];
    else if (s.flights[1]) { const b2 = s.flights[1].body; target = [2 * f1c[0] - (b2[0] + b2[2]) / 2, 2 * f1c[1] - (b2[1] + b2[3]) / 2]; }
    else target = ends[0];
    const d0 = Math.hypot(ends[0][0] - target[0], ends[0][1] - target[1]), d1 = Math.hypot(ends[1][0] - target[0], ends[1][1] - target[1]);
    const [start, end] = d0 <= d1 ? [ends[0], ends[1]] : [ends[1], ends[0]];
    const height = mm(to.elevation - from.elevation);
    const riser = Math.ceil((height / s.risers) * 10 + 1) / 10; // just over the true riser, so BIMCraft counts the same risers
    const p = { start: P(start), end: P(end), level: levelName(from), top_level: levelName(to), width: mm(width), riser, tread: +(s.treadIn * 25.4).toFixed(1), railings: true };
    if (s.flights.length > 1) {
      const dir = [end[0] - start[0], end[1] - start[1]];
      const b2 = s.flights[1].body;
      const off = [(b2[0] + b2[2]) / 2 - f1c[0], (b2[1] + b2[3]) / 2 - f1c[1]];
      const leftSide = -dir[1] * off[0] + dir[0] * off[1] > 0;
      p.landings = [{ at: s.flights[0].risers, turn: leftSide ? 180 : -180, length: mm(s.landingDepthFt || width) }];
    }
    L.push(line('stair', p, `stair${si}`));
    L.push(line('stair_opening', { id: `@stair${si}.id` }));
    count.stairs++;
    for (const g of s.guards || []) {
      const lv = byIndex.get(g.level) || to;
      const path = g.axis === 'h' ? [[g.from, g.at], [g.to, g.at]] : [[g.at, g.from], [g.at, g.to]];
      L.push(line('railing', { path: path.map(P), level: levelName(lv), type: 'Guard 36 in' }));
      count.railings++;
    }
  });

  // ---------- furniture, fixtures and appliances ----------
  const familyTypes = new Map(); // family -> {typeName: params}
  const boxFamilies = new Map();
  const comps = [];
  for (const lv of levels) for (const o of lv.objects) {
    if (o.kind === 'wcWall' || !o.body) continue;
    const pl = placement(o);
    const W = mm(pl.width), D = mm(pl.depth);
    if (/^table/.test(o.kind)) {
      // A table at its centre with its chairs round it: (seats - 2) / 2 down each long side and one at each end.
      const [x0, y0, x1, y1] = o.body;
      const tw = Math.max(x1 - x0, y1 - y0), td = Math.min(x1 - x0, y1 - y0), longX = x1 - x0 >= y1 - y0;
      const seats = Number(o.kind.replace(/\D/g, '')) || 4;
      const typeName = `${fmtIn(tw)} x ${fmtIn(td)}`;
      if (!familyTypes.has('Table')) familyTypes.set('Table', {});
      familyTypes.get('Table')[typeName] = { Width: mm(tw), Depth: mm(td) };
      comps.push({ family: 'Table', type: typeName, at: P(pl.c), level: levelName(lv), angle: longX ? 0 : 90 });
      const side = Math.max(0, Math.round((seats - 2) / 2));
      for (const sgn of [-1, 1]) {
        for (let k = 0; k < side; k++) {
          const u = -tw / 2 + (tw * (k + 0.5)) / side;
          const v = sgn * (td / 2 + CHAIR_FT / 2 - 0.4);
          const at = longX ? [pl.c[0] + u, pl.c[1] + v] : [pl.c[0] + v, pl.c[1] + u];
          // A chair faces -y at angle 0 with its back to +y; turn it to face the table.
          const angle = longX ? (sgn < 0 ? 180 : 0) : (sgn < 0 ? 90 : -90);
          comps.push({ family: 'Chair', at: P(at), level: levelName(lv), angle });
        }
        if (seats >= 4 && seats % 2 === 0 && side < seats / 2) {
          const v = sgn * (tw / 2 + CHAIR_FT / 2 - 0.4);
          const at = longX ? [pl.c[0] + v, pl.c[1]] : [pl.c[0], pl.c[1] + v];
          const angle = longX ? (sgn < 0 ? -90 : 90) : (sgn < 0 ? 180 : 0);
          comps.push({ family: 'Chair', at: P(at), level: levelName(lv), angle });
        }
      }
      continue;
    }
    const lib = LIBRARY[o.kind];
    if (lib) {
      const c = { family: lib.family, at: P(pl.back), level: levelName(lv), angle: pl.angle };
      if (lib.size) {
        const typeName = `${lib.label ? `${lib.label} ` : ''}${fmtIn(pl.width)} x ${fmtIn(pl.depth)}`;
        if (!familyTypes.has(lib.family)) familyTypes.set(lib.family, {});
        familyTypes.get(lib.family)[typeName] = lib.size(W, D);
        c.type = typeName;
      }
      comps.push(c);
      continue;
    }
    const box = BOXES[o.kind] || { name: `${o.kind[0].toUpperCase()}${o.kind.slice(1)}`, cat: o.category === 'casework' ? 'casework' : o.category === 'furniture' ? 'furniture' : 'generic', h: o.tall ? 72 : 34 };
    if (!boxFamilies.has(box.name)) boxFamilies.set(box.name, { ...box, types: {} });
    const typeName = `${fmtIn(pl.width)} x ${fmtIn(pl.depth)}`;
    boxFamilies.get(box.name).types[typeName] = { Width: W, Depth: D };
    comps.push({ family: box.name, type: typeName, at: P(pl.back), level: levelName(lv), angle: pl.angle });
    // A 65 in screen hung above the mantel, 57 in wide and 3 in off the wall (Chris 2026-12-02).
    if (o.kind === 'fireplace' && o.fireplace && o.fireplace.tvAbove) {
      const tb = BOXES.tvAbove;
      if (!boxFamilies.has(tb.name)) boxFamilies.set(tb.name, { ...tb, types: {} });
      const tn = `${fmtIn(57 / 12)} x ${fmtIn(3 / 12)}`;
      boxFamilies.get(tb.name).types[tn] = { Width: mm(57 / 12), Depth: mm(3 / 12) };
      comps.push({ family: tb.name, type: tn, at: P(pl.back), level: levelName(lv), angle: pl.angle });
    }
  }
  const famLines = [];
  for (const [nm, b] of boxFamilies) {
    const z0 = mm((b.from || 0) / 12), z1 = mm(((b.from || 0) + b.h) / 12);
    famLines.push(line('family', {
      name: nm,
      category: b.cat,
      parameters: [{ name: 'Width', kind: 'length', value: 600 }, { name: 'Depth', kind: 'length', value: 600 }, { name: 'Material', kind: 'material', value: b.cat === 'generic' ? 'Metal' : 'Timber' }],
      types: b.types,
      forms: [{ profile: [['-Width / 2', '-Depth'], ['Width / 2', '-Depth'], ['Width / 2', 0], ['-Width / 2', 0]], from: z0, to: z1, material: 'Material' }],
    }));
  }
  for (const [fam, types] of familyTypes) famLines.push(line('family', { name: fam, types }));
  L.push(...famLines);
  for (const c of comps) { L.push(line('component', c)); count.components++; }

  // ---------- roofs ----------
  // The top floor's walls carry a hipped roof. Below it, what the floors under reach past the top
  // floor (a garage, a one-story wing) and the covered porches get roofs of their own at the main
  // wall plate, hipped at their eaves and upright where they meet the taller walls.
  L.push(line('roof', { level: 'Roof', slope: ROOF_SLOPE_DEG, overhang: mm(EAVE_FT), type: 'Asphalt shingles on trusses' }));
  count.roofs++;
  const topPolys = roomPolys(top);
  const lowerPolys = [];
  for (const lv of levels) if (lv !== top) lowerPolys.push(...roomPolys(lv));
  const roofedPorches = [];
  for (const lv of levels) for (const po of lv.porches || []) if (po.kind !== 'rear') roofedPorches.push(po.boundary);
  const below = unionLoops([...lowerPolys, ...roofedPorches]);
  if (below.length) {
    // Cells of the lower roof are those not under the top floor.
    const region = [];
    const xs = [...new Set([...lowerPolys, ...roofedPorches, ...topPolys].flat().map((p) => p[0]))].sort((a, b) => a - b);
    const ys = [...new Set([...lowerPolys, ...roofedPorches, ...topPolys].flat().map((p) => p[1]))].sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < ys.length; j++) {
      const m = [(xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2];
      const low = [...lowerPolys, ...roofedPorches].some((p) => inside(m, p));
      // Under the top floor (on a one-story house, under the main roof) there is nothing to roof here.
      const high = topPolys.some((p) => inside(m, p));
      if (low && !high) region.push([[xs[i], ys[j]], [xs[i + 1], ys[j]], [xs[i + 1], ys[j + 1]], [xs[i], ys[j + 1]]]);
    }
    const loops = unionLoops(region, topPolys).filter((l) => l.area > 0);
    const abutFt = Math.max(0, ...top.walls.filter((w) => w.exterior).map((w) => w.thickness || 0.375)) / 2;
    for (const lp of loops) {
      // Where it meets a taller wall the roof stops at that wall's face, not its centre line, so it
      // never runs into the wall (or, with its eave, into the wall beside it).
      const dists = lp.tags.map((t) => (t === 'in' ? -abutFt : EAVE_FT));
      const pts = offsetLoop(lp.pts, dists);
      const gables = lp.tags.map((t, i) => (t === 'in' ? i : -1)).filter((i) => i >= 0);
      const p = { level: lowerRoofLevel, boundary: pts.map(P), slope: ROOF_SLOPE_DEG, overhang: 0, type: 'Asphalt shingles on trusses' };
      if (gables.length) p.gables = gables;
      L.push(line('roof', p));
      count.roofs++;
    }
  }

  L.push(line('tag', {}));
  L.push(line('stair_check', {}));
  return { script: L.join('\n') + '\n', count };
}

// Run BIMCraft's command line on a plan: writes `<prefix>.bimcraft.txt` (the script) and saves
// `<prefix>.bimc` and `<prefix>.ifc` when it builds. With `renders` (the default) it also draws each
// floor plan (`<prefix>-plan-<n>.png`, main floor first) and two 3D views (`<prefix>-3d-front.png`
// from the south-east and `<prefix>-3d-back.png` from the north-west). Returns what BIMCraft
// reported: element counts and warnings from `info`, the stair check, the files, and any error.
export function buildModel(plan, prefix, { cli = process.env.BIMCRAFT_CLI, name, saves = ['bimc', 'ifc'], renders = true } = {}) {
  const { script, count } = bimScript(plan, { name });
  const scriptPath = `${prefix}.bimcraft.txt`;
  writeFileSync(scriptPath, script);
  if (!cli || !existsSync(cli)) return { ok: false, scriptPath, count, error: 'no BIMCraft command line given (set BIMCRAFT_CLI or pass --bimcraft)' };
  const exts = saves.includes('bimc') ? saves : ['bimc', ...saves];
  const args = ['run', '--script', scriptPath, ...exts.flatMap((e) => ['--save', `${prefix}.${e}`])];
  const run = spawnSync(cli, args, { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (run.status !== 0) return { ok: false, scriptPath, count, error: (run.stderr || run.stdout || '').trim().slice(0, 2000) };
  const out = run.stdout.trim().split('\n');
  let stairCheck = null;
  for (const l of out) { try { const j = JSON.parse(l); if (j && 'count' in j && Array.isArray(j.stairs)) stairCheck = j; } catch { /* not JSON */ } }
  const info = spawnSync(cli, ['info', `${prefix}.bimc`], { encoding: 'utf8', maxBuffer: 1 << 28 });
  let summary = null;
  try { summary = JSON.parse(info.stdout); } catch { /* keep null */ }
  const files = exts.map((e) => `${prefix}.${e}`);
  const renderErrors = [];
  if (renders) {
    const views = [];
    plan.levels.forEach((lv, i) => views.push({ view: lv.name || `Level ${i + 1}`, path: `${prefix}-plan-${i + 1}.png`, width: 1800, height: 1400 }));
    views.push({ view: '{3D}', path: `${prefix}-3d-front.png`, width: 1600, height: 1000, azimuth: -50, elevation: 28 });
    views.push({ view: '{3D}', path: `${prefix}-3d-back.png`, width: 1600, height: 1000, azimuth: 130, elevation: 28 });
    const r = spawnSync(cli, ['run', `${prefix}.bimc`, ...views.flatMap((v) => ['--cmd', `render ${JSON.stringify(v)}`])], { encoding: 'utf8', maxBuffer: 1 << 28 });
    for (const v of views) (existsSync(v.path) ? files : renderErrors).push(v.path);
    if (r.status !== 0) renderErrors.push((r.stderr || r.stdout || '').trim().slice(0, 500));
  }
  return { ok: true, scriptPath, count, files, counts: summary?.counts || null, warnings: summary?.warnings || [], stairCheck, renderErrors };
}

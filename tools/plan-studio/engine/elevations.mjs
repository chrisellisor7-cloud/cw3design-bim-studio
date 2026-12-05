// Exterior elevations of a cw3-plan/2 plan, for the human drafting set: front, back, left and right,
// two to a sheet (A-201, A-202), drawn as the house would be built by bim.mjs: lap-sided walls on a
// concrete stem, the garage on its lowered slab, windows and doors at their sills and heads, posts
// under the covered porches, and 5:12 hipped roofs with an 18 in overhang over the top floor, and
// over what reaches past it (garage, one-story wing, porches), upright where they meet a taller wall.
//
//   elevationSheets(plan2, { title, date }) -> [{ number, name, svg }]
//
// Each view is a painter's drawing: every visible face is projected onto the view plane and drawn
// from the farthest to the nearest, so a nearer wall or roof hides what is behind it.

import { unionLoops, offsetLoop, EAVE_FT } from './bim.mjs';

export const SLOPE = 5 / 12;
const S = 24;                     // pixels per foot
const INK = '#141414';
const PAPER = '#ffffff';
const FONT = 'DejaVu Sans, Verdana, Arial, sans-serif';
export const GRADE = -0.67;              // finished grade 8 in below the main floor
export const STEM_GARAGE = -4 / 12;      // garage slab, 4 in below the floor
const PANEL = 560;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n2 = (v) => Math.round(v * 100) / 100;

export function ftin(v) {
  const h = Math.round(v * 24); const sign = h < 0 ? '-' : ''; const a = Math.abs(h);
  const ft = Math.floor(a / 24); const rem = a - ft * 24; const inch = Math.floor(rem / 2);
  return `${sign}${ft}'-${inch}${rem % 2 ? ' 1/2' : ''}"`;
}
function inside(pt, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1]; const L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
// Distance from a point to an eave, measured the way a hipped roof rises from it. For a square-cornered
// roof every plane has the same pitch, so the height is the Chebyshev distance to the eaves: past the end
// of an eave the larger of the two offsets counts, which puts a straight valley at an inside corner and a
// straight hip at an outside one. A slanted eave falls back to the plain distance.
function eaveDist(p, a, b) {
  if (Math.abs(a[1] - b[1]) < 1e-9) { const lo = Math.min(a[0], b[0]), hi = Math.max(a[0], b[0]); return Math.max(Math.abs(p[1] - a[1]), lo - p[0], p[0] - hi, 0); }
  if (Math.abs(a[0] - b[0]) < 1e-9) { const lo = Math.min(a[1], b[1]), hi = Math.max(a[1], b[1]); return Math.max(Math.abs(p[0] - a[0]), lo - p[1], p[1] - hi, 0); }
  return segDist(p, a, b);
}
// Interval breaks: the given coordinates, with extra cuts so no piece is longer than `step`.
function breaks(vals, step) {
  const v = [...new Set(vals.map((x) => +x.toFixed(4)))].sort((a, b) => a - b); const out = [];
  for (let i = 0; i + 1 < v.length; i++) { const n = Math.max(1, Math.ceil((v[i + 1] - v[i]) / step)); for (let k = 0; k < n; k++) out.push(v[i] + (v[i + 1] - v[i]) * k / n); }
  out.push(v[v.length - 1]); return out;
}

// ---------- the house as faces in 3D ----------
// A face is { pts: [[x, y, z], ...], kind, normal: [nx, ny] (outward, horizontal; null for a roof cell), ... }.
export function elevationScene(plan) {
  const levels = plan.levels || [];
  const faces = [];
  const top = levels[levels.length - 1];
  const roomsAt = (lv, x, y) => lv && lv.rooms.some((r) => inside([x, y], r.boundary));
  const garageAt = (lv, x, y) => lv && lv.rooms.some((r) => r.type === 'garage' && inside([x, y], r.boundary));

  // Walls: the outside face of each exterior wall, split where the floor above starts or stops.
  levels.forEach((lv, li) => {
    const up = levels[li + 1];
    for (const w of lv.walls) {
      if (!(w.exterior || w.garage)) continue;
      const horiz = Math.abs(w.start[1] - w.end[1]) < 1e-6; const t = w.thickness / 2;
      const a = horiz ? Math.min(w.start[0], w.end[0]) : Math.min(w.start[1], w.end[1]);
      const b = horiz ? Math.max(w.start[0], w.end[0]) : Math.max(w.start[1], w.end[1]);
      const c = horiz ? w.start[1] : w.start[0];
      const pt = (s, n) => (horiz ? [s, c + n] : [c + n, s]);
      const mid = (a + b) / 2;
      const roomPlus = roomsAt(lv, ...pt(mid, 0.4)), roomMinus = roomsAt(lv, ...pt(mid, -0.4));
      if (roomPlus === roomMinus) continue;               // a wall with rooms on both sides (or none) has no outside face here
      const side = roomPlus ? -1 : 1;                      // the outside is where there is no room
      const normal = horiz ? [0, side] : [side, 0];
      const f = c + side * t;
      // Pieces along the wall, cut every half foot and merged where the top stays the same.
      const cuts = breaks([a - t, b + t], 0.5); const pieces = [];
      for (let i = 0; i + 1 < cuts.length; i++) {
        const s = (cuts[i] + cuts[i + 1]) / 2;
        const inward = pt(s, -side * 0.6);
        const over = up && roomsAt(up, ...inward);
        const garage = garageAt(lv, ...inward);
        const z1 = over ? up.elevation : lv.elevation + lv.wallHeight;
        const z0 = li === 0 ? (garage ? STEM_GARAGE : 0) : lv.elevation;
        const last = pieces[pieces.length - 1];
        if (last && last.z1 === z1 && last.z0 === z0) last.s1 = cuts[i + 1]; else pieces.push({ s0: cuts[i], s1: cuts[i + 1], z0, z1, over });
      }
      for (const p of pieces) {
        const q = (s, z) => (horiz ? [s, f, z] : [f, s, z]);
        faces.push({ kind: 'wall', normal, pts: [q(p.s0, p.z0), q(p.s1, p.z0), q(p.s1, p.z1), q(p.s0, p.z1)] });
        if (li === 0) faces.push({ kind: 'stem', normal, pts: [q(p.s0, GRADE), q(p.s1, GRADE), q(p.s1, p.z0), q(p.s0, p.z0)] });
        if (p.over) faces.push({ kind: 'band', normal, pts: [q(p.s0, lv.elevation + lv.wallHeight), q(p.s1, lv.elevation + lv.wallHeight), q(p.s1, up.elevation + 0.1), q(p.s0, up.elevation + 0.1)] });
      }
      // Openings in this wall, a hair in front of it.
      for (const o of lv.openings.filter((o) => o.wall === w.id)) {
        const s = horiz ? o.center[0] : o.center[1]; const hw = o.width / 2; const fo = f + side * 0.02;
        const q = (ss, z) => (horiz ? [ss, fo, z] : [fo, ss, z]);
        const e = lv.elevation;
        const garage = garageAt(lv, ...pt(s, -side * 0.6));
        const base = li === 0 && garage ? STEM_GARAGE : e;
        let z0, z1;
        if (o.kind === 'window') { z0 = e + (o.sill ?? 3); z1 = e + (o.head ?? 8); }
        else { z0 = o.kind === 'garage' ? base : e; z1 = z0 + (o.height || (o.kind === 'garage' ? 7 : 6.833)); }
        faces.push({ kind: o.kind, normal, opening: o, pts: [q(s - hw, z0), q(s + hw, z0), q(s + hw, z1), q(s - hw, z1)] });
      }
    }
  });

  mergeFaces(faces);

  // Roofs. Top floor: hipped over its outside walls with the eave overhang. Below it: what reaches
  // past the top floor and the covered porches, hipped at their eaves and upright against taller walls.
  const extT = Math.max(0.375, ...levels.flatMap((lv) => lv.walls.filter((w) => w.exterior).map((w) => w.thickness))) / 2;
  const topPolys = top.rooms.map((r) => r.boundary);
  const roofs = [];
  for (const lp of unionLoops(topPolys).filter((l) => l.area > 0)) {
    const plate = top.elevation + top.wallHeight;
    roofs.push({ pts: offsetLoop(lp.pts, lp.pts.map(() => extT + EAVE_FT)), eaves: lp.pts.map(() => true), base: plate - EAVE_FT * SLOPE, cap: Infinity });
  }
  if (levels.length > 1) {
    const lower = levels.slice(0, -1).flatMap((lv) => lv.rooms.map((r) => r.boundary));
    const porches = levels.flatMap((lv) => (lv.porches || []).filter((p) => p.kind !== 'rear').map((p) => p.boundary));
    const all = [...lower, ...porches, ...topPolys];
    const xs = [...new Set(all.flat().map((p) => p[0]))].sort((a, b) => a - b), ys = [...new Set(all.flat().map((p) => p[1]))].sort((a, b) => a - b);
    const region = [];
    for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < ys.length; j++) {
      const m = [(xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2];
      if ([...lower, ...porches].some((p) => inside(m, p)) && !topPolys.some((p) => inside(m, p))) region.push([[xs[i], ys[j]], [xs[i + 1], ys[j]], [xs[i + 1], ys[j + 1]], [xs[i], ys[j + 1]]]);
    }
    const L0 = levels[0];
    for (const lp of unionLoops(region, topPolys).filter((l) => l.area > 0)) {
      roofs.push({ pts: offsetLoop(lp.pts, lp.tags.map((t) => (t === 'in' ? -extT : EAVE_FT))), eaves: lp.tags.map((t) => t !== 'in'), base: L0.elevation + L0.wallHeight, cap: top.elevation + top.wallHeight });
    }
  } else {
    // A one-story house: the porches get roofs of their own against the house wall.
    const lv = levels[0];
    const porches = (lv.porches || []).filter((p) => p.kind !== 'rear').map((p) => p.boundary);
    for (const lp of unionLoops(porches, topPolys).filter((l) => l.area > 0)) {
      roofs.push({ pts: offsetLoop(lp.pts, lp.tags.map((t) => (t === 'in' ? -extT : EAVE_FT))), eaves: lp.tags.map((t) => t !== 'in'), base: lv.elevation + lv.wallHeight - 1, cap: lv.elevation + lv.wallHeight + 0.5 });
    }
  }
  for (const r of roofs) roofFaces(r, faces);

  // Porch posts at the outside corners of each covered porch, from the porch floor to its roof.
  for (const lv of levels) for (const p of lv.porches || []) {
    if (p.kind === 'rear') continue;
    const xs = p.boundary.map((q) => q[0]), ys = p.boundary.map((q) => q[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const roofZ = levels.length > 1 ? levels[0].elevation + levels[0].wallHeight : lv.elevation + lv.wallHeight - 1;
    for (const [cx, cy] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) {
      if (lv.rooms.some((r) => inside([cx + Math.sign((x0 + x1) / 2 - cx) * 0.3, cy + Math.sign((y0 + y1) / 2 - cy) * 0.3], r.boundary))) continue;
      const px = cx + Math.sign((x0 + x1) / 2 - cx) * 0.5, py = cy + Math.sign((y0 + y1) / 2 - cy) * 0.5; const h = 0.25;
      for (const normal of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        const f = normal[1] ? py + normal[1] * h : px + normal[0] * h;
        const q = (s, z) => (normal[1] ? [s, f, z] : [f, s, z]);
        const c = normal[1] ? px : py;
        faces.push({ kind: 'post', normal, pts: [q(c - h, -0.17), q(c + h, -0.17), q(c + h, roofZ), q(c - h, roofZ)] });
      }
    }
    // the porch slab's edge
    for (const [normal, f, a, b] of [[[0, -1], y0, x0, x1], [[0, 1], y1, x0, x1], [[-1, 0], x0, y0, y1], [[1, 0], x1, y0, y1]]) {
      const q = (s, z) => (normal[1] ? [s, f, z] : [f, s, z]);
      faces.push({ kind: p.kind === 'engawa' ? 'deck' : 'slab', normal, pts: [q(a, GRADE), q(b, GRADE), q(b, -0.17), q(a, -0.17)] });
    }
  }
  const zs = faces.flatMap((f) => f.pts.map((p) => p[2]));
  return { faces, roofs, zTop: Math.max(...zs), levels: levels.map((lv) => ({ name: lv.name, elevation: lv.elevation, plate: lv.elevation + lv.wallHeight })) };
}

// Wall, stem and trim pieces on one plane at the same heights become one face, so the siding has no
// seams where the plan's walls happen to be cut; only a real step in the wall top shows a line.
function mergeFaces(faces) {
  const keep = [], groups = new Map();
  for (const f of faces) {
    if (!['wall', 'stem', 'band'].includes(f.kind)) { keep.push(f); continue; }
    const horiz = f.normal[1] !== 0; const ax = horiz ? 0 : 1;
    const plane = horiz ? f.pts[0][1] : f.pts[0][0];
    const key = [f.kind, f.normal.join(), plane.toFixed(3), f.pts[0][2].toFixed(3), f.pts[2][2].toFixed(3)].join('|');
    const s0 = Math.min(f.pts[0][ax], f.pts[1][ax]), s1 = Math.max(f.pts[0][ax], f.pts[1][ax]);
    if (!groups.has(key)) groups.set(key, { f, horiz, plane, z0: f.pts[0][2], z1: f.pts[2][2], spans: [] });
    groups.get(key).spans.push([s0, s1]);
  }
  for (const g of groups.values()) {
    g.spans.sort((a, b) => a[0] - b[0]); const out = [];
    for (const sp of g.spans) { const last = out[out.length - 1]; if (last && sp[0] <= last[1] + 1e-3) last[1] = Math.max(last[1], sp[1]); else out.push([...sp]); }
    for (const [a, b] of out) {
      const q = (ss, z) => (g.horiz ? [ss, g.plane, z] : [g.plane, ss, z]);
      keep.push({ ...g.f, pts: [q(a, g.z0), q(b, g.z0), q(b, g.z1), q(a, g.z1)] });
    }
  }
  faces.length = 0; faces.push(...keep);
}

// A hipped roof as a mesh of small cells; each cell's height is the slope times its distance to the
// nearest eave, and it remembers which eave that is, so each roof plane can take its own shade.
// A roof's surface: h(p) is its height over a plan point, and key(p) names the roof plane the point is
// on (the same key for every point of one plane, 'cap' where a lower roof is cut off flat), so the roof
// plan can find its ridges, hips and valleys where the key changes.
export function roofField(r) {
  const n = r.pts.length;
  const edges = r.pts.map((a, i) => ({ a, b: r.pts[(i + 1) % n], eave: r.eaves[i], i })).filter((e) => e.eave);
  const h = (p) => { let best = Infinity; for (const e of edges) best = Math.min(best, eaveDist(p, e.a, e.b)); return Math.min(r.cap, r.base + SLOPE * best); };
  // The active term of the nearest eave's distance is linear in p: value = gx*x + gy*y + k.
  const key = (p) => {
    let best = Infinity, term = null;
    for (const e of edges) {
      const { a, b } = e; let d, t;
      if (Math.abs(a[1] - b[1]) < 1e-9) {
        const lo = Math.min(a[0], b[0]), hi = Math.max(a[0], b[0]); const sg = p[1] >= a[1] ? 1 : -1;
        const c = [[Math.abs(p[1] - a[1]), [0, sg, -sg * a[1]]], [lo - p[0], [-1, 0, lo]], [p[0] - hi, [1, 0, -hi]]];
        [d, t] = c.reduce((m, x) => (x[0] > m[0] ? x : m));
      } else if (Math.abs(a[0] - b[0]) < 1e-9) {
        const lo = Math.min(a[1], b[1]), hi = Math.max(a[1], b[1]); const sg = p[0] >= a[0] ? 1 : -1;
        const c = [[Math.abs(p[0] - a[0]), [sg, 0, -sg * a[0]]], [lo - p[1], [0, -1, lo]], [p[1] - hi, [0, 1, -hi]]];
        [d, t] = c.reduce((m, x) => (x[0] > m[0] ? x : m));
      } else { d = segDist(p, a, b); t = ['seg', e.i]; }
      if (d < best - 1e-9) { best = d; term = t; }
    }
    if (r.base + SLOPE * best >= r.cap) return 'cap';
    return term[0] === 'seg' ? `seg${term[1]}` : `${term[0]},${term[1]},${term[2].toFixed(3)}`;
  };
  return { h, key, edges };
}

function roofFaces(r, faces) {
  const { h, edges } = roofField(r);
  const outN = (e) => { const dx = e.b[0] - e.a[0], dy = e.b[1] - e.a[1], L = Math.hypot(dx, dy); return [dy / L, -dx / L]; };
  const xs = breaks(r.pts.map((p) => p[0]), 1), ys = breaks(r.pts.map((p) => p[1]), 1);
  // Downhill direction at a point, scaled so a full-pitch plane reads 1; it sets the cell's shade.
  const fall = (p) => { const e = 0.01; return [-(h([p[0] + e, p[1]]) - h([p[0] - e, p[1]])) / (2 * e * SLOPE), -(h([p[0], p[1] + e]) - h([p[0], p[1] - e])) / (2 * e * SLOPE)]; };
  const cell = (x0, x1, y0, y1) => {
    const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; const z = corners.map(h);
    const mid = [(x0 + x1) / 2, (y0 + y1) / 2];
    // A cell that a hip, valley or ridge crosses is split until it is planar or a quarter foot square.
    const flat = Math.abs(h(mid) - (z[0] + z[1] + z[2] + z[3]) / 4) < 1e-3
      && [[0, 1], [1, 2], [2, 3], [3, 0]].every(([k, l]) => Math.abs(h([(corners[k][0] + corners[l][0]) / 2, (corners[k][1] + corners[l][1]) / 2]) - (z[k] + z[l]) / 2) < 1e-3);
    if (!flat && x1 - x0 > 0.3) {
      const xm = (x0 + x1) / 2, ym = (y0 + y1) / 2;
      for (const [a0, a1, b0, b1] of [[x0, xm, y0, ym], [xm, x1, y0, ym], [xm, x1, ym, y1], [x0, xm, ym, y1]]) if (inside([(a0 + a1) / 2, (b0 + b1) / 2], r.pts)) cell(a0, a1, b0, b1);
      return;
    }
    faces.push({ kind: 'roof', normal: null, plane: fall(mid), pts: corners.map((c, k) => [c[0], c[1], z[k]]) });
  };
  for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < ys.length; j++) {
    if (inside([(xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2], r.pts)) cell(xs[i], xs[i + 1], ys[j], ys[j + 1]);
  }
  // Fascia under each eave.
  for (const e of edges) {
    const nn = outN(e); const z = r.base;
    faces.push({ kind: 'fascia', normal: nn, pts: [[...e.a, z - 0.75], [...e.b, z - 0.75], [...e.b, z], [...e.a, z]] });
  }
}

// ---------- views ----------
const VIEWS = {
  front: { name: 'FRONT ELEVATION', toward: [0, -1], u: (p) => p[0], d: (p) => p[1] },
  back: { name: 'BACK ELEVATION', toward: [0, 1], u: (p) => -p[0], d: (p) => -p[1] },
  left: { name: 'LEFT ELEVATION', toward: [-1, 0], u: (p) => -p[1], d: (p) => p[0] },
  right: { name: 'RIGHT ELEVATION', toward: [1, 0], u: (p) => p[1], d: (p) => -p[0] },
};

function projectView(scene, key) {
  const v = VIEWS[key]; const items = [];
  for (const f of scene.faces) {
    if (f.normal && f.normal[0] * v.toward[0] + f.normal[1] * v.toward[1] < 0.5) continue;   // faces turned away, or edge-on
    const pts = f.pts.map((p) => [v.u(p), p[2], v.d(p)]);
    if (f.kind === 'roof') {   // a roof cell seen edge-on draws only a stray line; leave it out
      let a2 = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a2 += p[0] * q[1] - q[0] * p[1]; }
      if (Math.abs(a2) < 0.01) continue;
    }
    const depth = pts.reduce((s, p) => s + p[2], 0) / pts.length;
    let shade = null;
    if (f.kind === 'roof') {
      const dot = Math.max(-1, Math.min(1, f.plane[0] * v.toward[0] + f.plane[1] * v.toward[1]));
      const g = Math.round(196 + 32 * dot); const hx = g.toString(16).padStart(2, '0');
      shade = `#${hx}${hx}${hx}`;
    }
    // Wall faces lie behind what sits on them: openings, bands and fascia in front win ties.
    const order = { stem: 0, wall: 0, band: 1, window: 2, door: 2, slider: 2, garage: 2, pocket: 2, post: 3, slab: 0, deck: 0, fascia: 1, roof: 0 }[f.kind] ?? 0;
    items.push({ f, pts, depth, shade, order });
  }
  items.sort((a, b) => (b.depth - a.depth) || (a.order - b.order));
  const us = items.flatMap((it) => it.pts.map((p) => p[0]));
  return { items, u0: Math.min(...us), u1: Math.max(...us) };
}

function drawView(out, view, key, scene, ox, oy, u0) {
  const P = (u, z) => [ox + (u - u0) * S, oy - z * S];
  const poly = (pts, fill, stroke = INK, w = 1, extra = '') => out.push(`<polygon points="${pts.map((p) => P(p[0], p[1]).map(n2).join(',')).join(' ')}" fill="${fill}" stroke="${stroke}" stroke-width="${w}"${extra}/>`);
  const line = (a, b, w = 1, extra = '') => { const p = P(...a), q = P(...b); out.push(`<line x1="${n2(p[0])}" y1="${n2(p[1])}" x2="${n2(q[0])}" y2="${n2(q[1])}" stroke="${INK}" stroke-width="${w}"${extra}/>`); };
  for (const it of view.items) {
    const k = it.f.kind; const pts = it.pts;
    const U = pts.map((p) => p[0]), Z = pts.map((p) => p[1]);
    const ua = Math.min(...U), ub = Math.max(...U), za = Math.min(...Z), zb = Math.max(...Z);
    if (k === 'roof') { out.push(`<path d="M${pts.map((p) => P(p[0], p[1]).map((v) => Math.round(v * 10) / 10).join(' ')).join('L')}Z" fill="${it.shade}" stroke="${it.shade}"/>`); continue; }
    if (k === 'wall') { poly(pts, 'url(#lap)', INK, 1.2); continue; }
    if (k === 'stem' || k === 'slab') { poly(pts, '#d6d6d6', INK, 1); continue; }
    if (k === 'deck') { poly(pts, '#c9b79c', INK, 1); continue; }
    if (k === 'band' || k === 'fascia') { poly(pts, PAPER, INK, 1.2); continue; }
    if (k === 'post') { poly(pts, PAPER, INK, 1.2); continue; }
    if (k === 'window') {
      const c = 0.29;   // 3 1/2 in casing
      poly([[ua - c, za - c], [ub + c, za - c], [ub + c, zb + c], [ua - c, zb + c]], PAPER, INK, 1.4);
      poly([[ua, za], [ub, za], [ub, zb], [ua, zb]], '#e9f0f5', INK, 1);
      if (zb - za > 3) line([ua, (za + zb) / 2], [ub, (za + zb) / 2], 1.6);       // meeting rail, single hung
      if (ub - ua > 4.5) line([(ua + ub) / 2, za], [(ua + ub) / 2, zb], 1.6);     // two units side by side
      line([ua - c - 0.1, za - c], [ub + c + 0.1, za - c], 2);                     // sill
      continue;
    }
    if (k === 'garage') {
      poly([[ua, za], [ub, za], [ub, zb], [ua, zb]], PAPER, INK, 1.4);
      for (let i = 1; i < 4; i++) line([ua, za + (zb - za) * i / 4], [ub, za + (zb - za) * i / 4], 0.9);
      continue;
    }
    if (k === 'slider') {
      poly([[ua, za], [ub, za], [ub, zb], [ua, zb]], '#e9f0f5', INK, 1.4);
      line([(ua + ub) / 2, za], [(ua + ub) / 2, zb], 1.6);
      continue;
    }
    // swing and pocket doors that show on the outside: a slab with two panels and a knob
    const c = 0.29;
    poly([[ua - c, za], [ub + c, za], [ub + c, zb + c], [ua - c, zb + c]], PAPER, INK, 1.4);
    poly([[ua, za], [ub, za], [ub, zb], [ua, zb]], PAPER, INK, 1);
    const ix = 0.4;
    poly([[ua + ix, za + 0.5], [ub - ix, za + 0.5], [ub - ix, za + (zb - za) * 0.45], [ua + ix, za + (zb - za) * 0.45]], 'none', INK, 0.8);
    poly([[ua + ix, za + (zb - za) * 0.55], [ub - ix, za + (zb - za) * 0.55], [ub - ix, zb - 0.5], [ua + ix, zb - 0.5]], it.f.opening?.room === 'Entry' ? '#e9f0f5' : 'none', INK, 0.8);
    const kx = P(ub - 0.35, za + 3); out.push(`<circle cx="${n2(kx[0])}" cy="${n2(kx[1])}" r="2.5" fill="${INK}"/>`);
  }
  // Grade, levels and the ridge, with a 5:12 pitch mark.
  const [g0x, gy] = P(view.u0 - 4, GRADE), [g1x] = P(view.u1 + 4, GRADE);
  out.push(`<line x1="${n2(g0x)}" y1="${n2(gy)}" x2="${n2(g1x)}" y2="${n2(gy)}" stroke="${INK}" stroke-width="3"/>`);
  const marks = [['FIN. GRADE', GRADE]];
  scene.levels.forEach((lv) => { marks.push([`${lv.name.toUpperCase()}`, lv.elevation], [`${lv.name.toUpperCase()} PLATE`, lv.plate]); });
  marks.push(['RIDGE', scene.zTop]);
  const mx = view.u1 + 2;
  let lastY = Infinity;
  for (const [s, z] of marks.sort((a, b) => a[1] - b[1])) {
    const [x, y] = P(mx, z);
    if (Math.abs(lastY - y) < 26 && s !== 'RIDGE') continue;
    lastY = y;
    out.push(`<line x1="${n2(x - 12)}" y1="${n2(y)}" x2="${n2(x + 150)}" y2="${n2(y)}" stroke="${INK}" stroke-width="0.8" stroke-dasharray="8 4"/>`);
    out.push(`<polygon points="${n2(x)},${n2(y)} ${n2(x - 7)},${n2(y - 9)} ${n2(x + 7)},${n2(y - 9)}" fill="${INK}"/>`);
    out.push(`<text x="${n2(x + 14)}" y="${n2(y - 4)}" font-size="11" fill="${INK}">${esc(s)}</text>`);
    out.push(`<text x="${n2(x + 14)}" y="${n2(y + 12)}" font-size="11" fill="${INK}">${esc(ftin(z))}</text>`);
  }
  // pitch symbol over the roof
  const [px, py] = P(view.u0 + (view.u1 - view.u0) * 0.2, scene.zTop + 1.5);
  out.push(`<polyline points="${n2(px)},${n2(py + 20)} ${n2(px + 48)},${n2(py)} ${n2(px + 48)},${n2(py + 20)} ${n2(px)},${n2(py + 20)}" fill="none" stroke="${INK}" stroke-width="1"/>`);
  out.push(`<text x="${n2(px + 24)}" y="${n2(py + 34)}" font-size="11" text-anchor="middle" fill="${INK}">12</text><text x="${n2(px + 56)}" y="${n2(py + 14)}" font-size="11" fill="${INK}">5</text>`);
  // view title
  const [tx, ty] = P(view.u0, GRADE - 2.2);
  out.push(`<text x="${n2(tx)}" y="${n2(ty)}" font-size="19" font-weight="bold" fill="${INK}">${VIEWS[key].name}</text>`);
  out.push(`<line x1="${n2(tx)}" y1="${n2(ty + 6)}" x2="${n2(tx + 260)}" y2="${n2(ty + 6)}" stroke="${INK}" stroke-width="2"/>`);
  out.push(`<text x="${n2(tx)}" y="${n2(ty + 22)}" font-size="11" fill="${INK}">GRAPHIC SCALE: ${S} PX = 1 FT ON SCREEN; PRINT TO FIT</text>`);
}

export function elevationSheets(plan, opts = {}) {
  const scene = opts.scene || elevationScene(plan);
  const title = opts.title || 'Floor plan';
  const date = opts.date || new Date().toISOString().slice(0, 10);
  const views = Object.fromEntries(Object.keys(VIEWS).map((k) => [k, projectView(scene, k)]));
  const pairs = [['A-201', ['front', 'back']], ['A-202', ['left', 'right']]];
  const zSpan = scene.zTop - GRADE;
  return pairs.map(([number, keys]) => {
    const maxW = Math.max(...keys.map((k) => views[k].u1 - views[k].u0));
    const viewH = (zSpan + 7) * S;
    const W = Math.round((maxW + 14) * S) + PANEL; const H = Math.max(Math.round(90 + 2 * viewH + 60), 1100);
    const out = [];
    out.push(`<defs><pattern id="lap" patternUnits="userSpaceOnUse" width="${S}" height="${n2(0.583 * S)}"><rect width="${S}" height="${n2(0.583 * S)}" fill="${PAPER}"/><line x1="0" y1="${n2(0.583 * S - 0.5)}" x2="${S}" y2="${n2(0.583 * S - 0.5)}" stroke="#9a9a9a" stroke-width="0.7"/></pattern></defs>`);
    out.push(`<rect width="${W}" height="${H}" fill="${PAPER}"/>`);
    keys.forEach((k, i) => {
      const oy = 90 + i * viewH + (scene.zTop + 3) * S;
      drawView(out, views[k], k, scene, 40 + 2 * S, oy, views[k].u0);
    });
    // frame, panel, notes and title block
    const m = 14, px = W - PANEL, x = px + 24;
    out.push(`<rect x="${m}" y="${m}" width="${W - 2 * m}" height="${H - 2 * m}" fill="none" stroke="${INK}" stroke-width="3"/>`);
    out.push(`<line x1="${px}" y1="${m}" x2="${px}" y2="${H - m}" stroke="${INK}" stroke-width="2"/>`);
    out.push(`<text x="${m + 30}" y="${m + 20}" font-size="34" font-weight="bold" dominant-baseline="hanging" fill="${INK}">EXTERIOR ELEVATIONS</text>`);
    let y = m + 24;
    out.push(`<text x="${x}" y="${y}" font-size="19" font-weight="bold" dominant-baseline="hanging" fill="${INK}">ELEVATION NOTES</text>`); y += 32;
    const notes = ['1. ROOF: ASPHALT SHINGLES ON TRUSSES, 5:12, HIPPED,', '   18 IN OVERHANG. LOWER ROOFS ARE UPRIGHT (GABLE)', '   WHERE THEY MEET A TALLER WALL.',
      '2. WALLS: LAP SIDING, 7 IN EXPOSURE, ON A CONCRETE', '   STEM WALL. FINISHED GRADE 8 IN BELOW THE FLOOR.',
      '3. WINDOWS: SINGLE HUNG, 3 1/2 IN CASING. SEE THE', '   WINDOW SCHEDULE ON THE FLOOR PLANS FOR SIZES.',
      '4. HEIGHTS ARE FROM THE MAIN FLOOR, 0\'-0".', '5. GENERATED DESIGN. NOT FOR CONSTRUCTION UNTIL', '   REVIEWED BY A LICENSED DESIGNER.'];
    if (plan.levels.some((lv) => lv.rooms.some((r) => r.type === 'garage'))) notes.push('6. GARAGE SLAB AND DOOR 4 IN BELOW THE FLOOR.');
    for (const s of notes) { out.push(`<text x="${x}" y="${y}" font-size="11" dominant-baseline="hanging" fill="${INK}" xml:space="preserve">${esc(s)}</text>`); y += 17; }
    const tb = H - m - 190; let ty = tb + 14;
    out.push(`<line x1="${px}" y1="${tb}" x2="${W - m}" y2="${tb}" stroke="${INK}" stroke-width="2"/>`);
    for (const [s, size, bold] of [['CW3DESIGN PLAN STUDIO', 19, true], [title, 13], [keys.map((k) => VIEWS[k].name).join(' AND '), 13], [`RIDGE ${ftin(scene.zTop)} ABOVE THE MAIN FLOOR`, 13], [`DATE: ${date}`, 13]]) {
      out.push(`<text x="${x}" y="${ty}" font-size="${size}"${bold ? ' font-weight="bold"' : ''} dominant-baseline="hanging" fill="${INK}">${esc(s)}</text>`); ty += 25;
    }
    out.push(`<rect x="${W - m - 130}" y="${tb + 14}" width="114" height="106" fill="none" stroke="${INK}" stroke-width="1.5"/>`);
    out.push(`<text x="${W - m - 73}" y="${tb + 40}" font-size="11" text-anchor="middle" dominant-baseline="central" fill="${INK}">SHEET</text>`);
    out.push(`<text x="${W - m - 73}" y="${tb + 80}" font-size="34" font-weight="bold" text-anchor="middle" dominant-baseline="central" fill="${INK}">${number}</text>`);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="${FONT}">${out.join('')}</svg>`;
    return { number, name: keys.map((k) => VIEWS[k].name).join(' and '), svg };
  });
}

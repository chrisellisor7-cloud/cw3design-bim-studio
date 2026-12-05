// The roof plan and the building section of a cw3-plan/2 plan, for the human drafting set.
//
//   roofPlanSheet(plan2, { title, date, number }) -> { number, name, svg }
//   sectionSheet(plan2, { title, date })          -> { number: 'A-301', name, svg }
//   sectionCut(plan2)                             -> { axis, c, facing, s0, s1 }
//
// Both are drawn from the same roofs as the elevations (elevations.mjs), so the three agree: 5:12 hipped
// roofs with an 18 in overhang over the top floor, and lower roofs over what reaches past it.
//
// The roof plan is seen from above: each roof's eaves, its ridges and hips (solid) and valleys (dashed),
// found where one roof plane meets the next, a 5:12 arrow down each plane of any size, and the outside
// walls below dashed.
//
// The section is cut through the stair when there is one (along its run, so the flights show), or else
// across the house at its middle. What the cut passes through is drawn solid: footings and stem, the
// slab, the walls with their windows and doors, the floor framing, the ceilings with their insulation,
// the roof, and the stair. The flight beyond the cut is drawn in outline. The floor plans carry the cut
// line with its A / A-301 marks.

import { elevationScene, roofField, ftin, SLOPE, GRADE, STEM_GARAGE } from './elevations.mjs';
import { unionLoops } from './bim.mjs';

const INK = '#141414';
const PAPER = '#ffffff';
const POCHE = '#2d2d2d';
const POCHE_INT = '#969696';
const FONT = 'DejaVu Sans, Verdana, Arial, sans-serif';
const PANEL = 560;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n2 = (v) => Math.round(v * 100) / 100;

function inside(pt, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const bbox = (pts) => ({ x0: Math.min(...pts.map((p) => p[0])), x1: Math.max(...pts.map((p) => p[0])), y0: Math.min(...pts.map((p) => p[1])), y1: Math.max(...pts.map((p) => p[1])) });
const isStairRoom = (r) => /stair/i.test(r.name || '') || r.type === 'stair';

// Where a cut line (x = c for axis 'x', y = c for axis 'y') runs inside a polygon, as [s0, s1] pieces of
// the other coordinate.
function lineIntervals(poly, axis, c) {
  const q = axis === 'x' ? 0 : 1, o = 1 - q; const ss = [];
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j], b = poly[i];
    if ((a[q] > c) !== (b[q] > c)) ss.push(a[o] + ((c - a[q]) / (b[q] - a[q])) * (b[o] - a[o]));
  }
  ss.sort((u, v) => u - v); const out = [];
  for (let i = 0; i + 1 < ss.length; i += 2) if (ss[i + 1] - ss[i] > 1e-6) out.push([ss[i], ss[i + 1]]);
  return out;
}

// The sheet's border, notes panel and title block, the same as the elevation sheets.
function frame(out, W, H, heading, noteHead, notes, tbLines, number) {
  const m = 14, px = W - PANEL, x = px + 24;
  out.push(`<rect x="${m}" y="${m}" width="${W - 2 * m}" height="${H - 2 * m}" fill="none" stroke="${INK}" stroke-width="3"/>`);
  out.push(`<line x1="${px}" y1="${m}" x2="${px}" y2="${H - m}" stroke="${INK}" stroke-width="2"/>`);
  out.push(`<text x="${m + 30}" y="${m + 20}" font-size="34" font-weight="bold" dominant-baseline="hanging" fill="${INK}">${esc(heading)}</text>`);
  let y = m + 24;
  out.push(`<text x="${x}" y="${y}" font-size="19" font-weight="bold" dominant-baseline="hanging" fill="${INK}">${esc(noteHead)}</text>`); y += 32;
  for (const s of notes) { out.push(`<text x="${x}" y="${y}" font-size="11" dominant-baseline="hanging" fill="${INK}" xml:space="preserve">${esc(s)}</text>`); y += 17; }
  const tb = H - m - 190; let ty = tb + 14;
  out.push(`<line x1="${px}" y1="${tb}" x2="${W - m}" y2="${tb}" stroke="${INK}" stroke-width="2"/>`);
  tbLines.forEach((s, i) => { out.push(`<text x="${x}" y="${ty}" font-size="${i ? 13 : 19}"${i ? '' : ' font-weight="bold"'} dominant-baseline="hanging" fill="${INK}">${esc(s)}</text>`); ty += 25; });
  out.push(`<rect x="${W - m - 130}" y="${tb + 14}" width="114" height="106" fill="none" stroke="${INK}" stroke-width="1.5"/>`);
  out.push(`<text x="${W - m - 73}" y="${tb + 40}" font-size="11" text-anchor="middle" dominant-baseline="central" fill="${INK}">SHEET</text>`);
  out.push(`<text x="${W - m - 73}" y="${tb + 80}" font-size="34" font-weight="bold" text-anchor="middle" dominant-baseline="central" fill="${INK}">${number}</text>`);
}
const wrapSvg = (W, H, out, defs = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="${FONT}">${defs}<rect width="${W}" height="${H}" fill="${PAPER}"/>${out.join('')}</svg>`;

// ---------- roof lines ----------
// Ridges, hips and valleys of one roof: sample its plane key on a quarter-foot grid, take the midpoints
// between neighbors on different planes, and fit one straight segment to each pair of planes (two
// planes meet in one line). Ends near a roof corner snap to it; ends near each other meet.
export function roofLines(r) {
  const { h, key } = roofField(r);
  const g = 0.25, ox = 0.1093, oy = 0.0417;
  const b = bbox(r.pts);
  const nx = Math.ceil((b.x1 - b.x0) / g) + 1, ny = Math.ceil((b.y1 - b.y0) / g) + 1;
  const keys = new Array(nx * ny).fill(null);
  const at = (i, j) => [b.x0 + ox + i * g, b.y0 + oy + j * g];
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const p = at(i, j); if (inside(p, r.pts)) keys[i * ny + j] = key(p); }
  const pairs = new Map(); const planes = new Map();
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const k = keys[i * ny + j]; if (k === null) continue;
    const p = at(i, j);
    if (!planes.has(k)) planes.set(k, []); planes.get(k).push(p);
    for (const [di, dj] of [[1, 0], [0, 1]]) {
      if (i + di >= nx || j + dj >= ny) continue;
      const k2 = keys[(i + di) * ny + j + dj]; if (k2 === null || k2 === k) continue;
      const q = at(i + di, j + dj); const id = [k, k2].sort().join('|');
      if (!pairs.has(id)) pairs.set(id, []); pairs.get(id).push([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
    }
  }
  const segs = [];
  for (const [id, ps] of pairs) {
    if (ps.length < 3) continue;
    const cx = ps.reduce((s, p) => s + p[0], 0) / ps.length, cy = ps.reduce((s, p) => s + p[1], 0) / ps.length;
    let sxx = 0, sxy = 0, syy = 0; for (const [x, y] of ps) { sxx += (x - cx) ** 2; sxy += (x - cx) * (y - cy); syy += (y - cy) ** 2; }
    const th = 0.5 * Math.atan2(2 * sxy, sxx - syy); const t = [Math.cos(th), Math.sin(th)];
    const proj = ps.map((p) => (p[0] - cx) * t[0] + (p[1] - cy) * t[1]).sort((u, v) => u - v);
    // Split where the samples have a gap, so two pieces of one line stay two segments.
    let start = proj[0];
    for (let k = 1; k <= proj.length; k++) {
      if (k === proj.length || proj[k] - proj[k - 1] > 0.8) {
        const s0 = start, s1 = proj[k - 1];
        if (s1 - s0 > 0.4) segs.push({ id, a: [cx + t[0] * s0, cy + t[1] * s0], b: [cx + t[0] * s1, cy + t[1] * s1], kinds: id.split('|') });
        if (k < proj.length) start = proj[k];
      }
    }
  }
  // Snap the ends: a roof corner within half a foot wins; otherwise ends that are close meet at their mean.
  const ends = segs.flatMap((s) => [s.a, s.b]);
  for (const p of ends) {
    let best = null, bd = 0.5;
    for (const v of r.pts) { const d = Math.hypot(v[0] - p[0], v[1] - p[1]); if (d < bd) { bd = d; best = v; } }
    if (best) { p[0] = best[0]; p[1] = best[1]; p.snapped = true; }
  }
  const free = ends.filter((p) => !p.snapped); const used = new Set();
  for (let i = 0; i < free.length; i++) {
    if (used.has(i)) continue; const grp = [i];
    for (let j = i + 1; j < free.length; j++) if (!used.has(j) && Math.hypot(free[i][0] - free[j][0], free[i][1] - free[j][1]) < 0.5) grp.push(j);
    if (grp.length < 2) continue;
    const mx = grp.reduce((s, k) => s + free[k][0], 0) / grp.length, my = grp.reduce((s, k) => s + free[k][1], 0) / grp.length;
    for (const k of grp) { used.add(k); free[k][0] = mx; free[k][1] = my; }
  }
  // What each line is: where a lower roof is cut off flat, an edge; level, a ridge; a crease that
  // stands above both sides, a hip; one that sits below them, a valley.
  for (const s of segs) {
    if (s.kinds.includes('cap')) { s.type = 'edge'; continue; }
    const m = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2];
    const L = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]); const nrm = [-(s.b[1] - s.a[1]) / L, (s.b[0] - s.a[0]) / L];
    const e = 0.3; const p1 = [m[0] + nrm[0] * e, m[1] + nrm[1] * e], p2 = [m[0] - nrm[0] * e, m[1] - nrm[1] * e];
    const conv = h(m) - (h(p1) + h(p2)) / 2;
    if (conv < -1e-3) s.type = 'valley';
    else s.type = Math.abs(h(s.a) - h(s.b)) < 0.08 ? 'ridge' : 'hip';
    s.length = L;
  }
  const arrows = [];
  for (const [k, ps] of planes) {
    if (k === 'cap' || ps.length * g * g < 15) continue;
    const cx = ps.reduce((s, p) => s + p[0], 0) / ps.length, cy = ps.reduce((s, p) => s + p[1], 0) / ps.length;
    const p = ps.reduce((m, q) => (Math.hypot(q[0] - cx, q[1] - cy) < Math.hypot(m[0] - cx, m[1] - cy) ? q : m));
    const [gx, gy] = k.startsWith('seg') ? [0, 0] : k.split(',').map(Number);
    if (!gx && !gy) continue;
    arrows.push({ at: p, down: [-gx, -gy] });
  }
  return { segs, arrows, h };
}

// ---------- roof plan ----------
export function roofPlanSheet(plan, opts = {}) {
  const scene = opts.scene || elevationScene(plan);
  const S = 24;
  const levels = plan.levels || [];
  const roofs = [...scene.roofs].sort((a, b) => a.base - b.base);
  const all = roofs.flatMap((r) => r.pts);
  const B = bbox(all); const marg = 7;
  const X0 = B.x0 - marg, X1 = B.x1 + marg, Y0 = B.y0 - marg - 2, Y1 = B.y1 + marg;
  const W = Math.round((X1 - X0) * S) + PANEL; const H = Math.max(Math.round(90 + (Y1 - Y0) * S + 60), 1100);
  const P = (x, y) => [n2((x - X0) * S), n2(90 + (Y1 - y) * S)];
  const out = [];
  const pl = (pts, w, o = {}) => out.push(`<polyline points="${pts.map((p) => P(...p).join(',')).join(' ')}" fill="${o.fill || 'none'}" stroke="${o.color || INK}" stroke-width="${w}"${o.dash ? ` stroke-dasharray="${o.dash}"` : ''}/>`);
  const pg = (pts, fill, w = 0, stroke = 'none') => out.push(`<polygon points="${pts.map((p) => P(...p).join(',')).join(' ')}" fill="${fill}" stroke="${stroke}" stroke-width="${w}"/>`);
  const tx = (x, y, s, size = 11, o = {}) => {
    const [px, py] = P(x, y); const base = `x="${px}" y="${py}" font-size="${size}"${o.bold ? ' font-weight="bold"' : ''} text-anchor="${o.anchor || 'middle'}" dominant-baseline="central"${o.rot ? ` transform="rotate(${o.rot} ${px} ${py})"` : ''}`;
    if (o.halo) out.push(`<text ${base} fill="${PAPER}" stroke="${PAPER}" stroke-width="5" stroke-linejoin="round">${esc(s)}</text>`);
    out.push(`<text ${base} fill="${INK}">${esc(s)}</text>`);
  };

  // Roofs, lowest first, so a higher overhang covers what is under it.
  const ridgeZ = [];
  for (const r of roofs) {
    pg(r.pts, PAPER);
    const { segs, arrows, h } = roofLines(r);
    for (const s of segs) {
      if (s.type === 'valley') pl([s.a, s.b], 1.6, { dash: '12 5' });
      else pl([s.a, s.b], s.type === 'edge' ? 1 : 1.6);
      if (s.type === 'ridge') ridgeZ.push(h([(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2]));
    }
    r.pts.forEach((a, i) => { const b = r.pts[(i + 1) % r.pts.length]; pl([a, b], r.eaves[i] ? 2.4 : 1.4); });
    for (const a of arrows) {
      const L = Math.hypot(...a.down); const d = [a.down[0] / L, a.down[1] / L];
      const p0 = [a.at[0] - d[0] * 1.2, a.at[1] - d[1] * 1.2], p1 = [a.at[0] + d[0] * 1.2, a.at[1] + d[1] * 1.2];
      pl([p0, p1], 1.2);
      const side = [-d[1] * 0.35, d[0] * 0.35];
      pg([p1, [p1[0] - d[0] * 0.6 + side[0], p1[1] - d[1] * 0.6 + side[1]], [p1[0] - d[0] * 0.6 - side[0], p1[1] - d[1] * 0.6 - side[1]]], INK);
      tx(a.at[0] + d[1] * 0.75, a.at[1] - d[0] * 0.75, '5:12', 11, { halo: true });
    }
  }
  // The outside walls below, dashed over the roofs: every level's outline.
  levels.forEach((lv) => {
    for (const lp of unionLoops(lv.rooms.map((r) => r.boundary)).filter((l) => l.area > 0)) pl([...lp.pts, lp.pts[0]], 1, { dash: '10 6', color: '#555555' });
  });
  // Overall size of the top roof, eave to eave, under it and to its left.
  const top = roofs[roofs.length - 1] ? bbox(roofs.reduce((m, r) => (r.cap === Infinity ? r : m), roofs[roofs.length - 1]).pts) : B;
  const dim = (a, b, label, vertical) => {
    pl([a, b], 1);
    for (const p of [a, b]) { const [x, y] = P(...p); out.push(`<line x1="${x - 6}" y1="${y + 6}" x2="${x + 6}" y2="${y - 6}" stroke="${INK}" stroke-width="1.6"/>`); }
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (vertical) tx(m[0] - 0.55, m[1], label, 13, { rot: -90 }); else tx(m[0], m[1] + 0.55, label, 13);
  };
  dim([top.x0, B.y0 - 3], [top.x1, B.y0 - 3], `${ftin(top.x1 - top.x0)} EAVE TO EAVE`);
  dim([B.x0 - 3, top.y0], [B.x0 - 3, top.y1], `${ftin(top.y1 - top.y0)} EAVE TO EAVE`, true);
  // view title
  const [vx, vy] = P(X0 + 1.5, Y0 + 1.6);
  out.push(`<text x="${vx}" y="${vy}" font-size="19" font-weight="bold" fill="${INK}">ROOF PLAN</text><line x1="${vx}" y1="${vy + 6}" x2="${vx + 160}" y2="${vy + 6}" stroke="${INK}" stroke-width="2"/>`);
  out.push(`<text x="${vx}" y="${vy + 22}" font-size="11" fill="${INK}">GRAPHIC SCALE: ${S} PX = 1 FT ON SCREEN; PRINT TO FIT. FRONT OF THE HOUSE AT THE BOTTOM.</text>`);
  const ridge = ridgeZ.length ? Math.max(...ridgeZ) : scene.zTop;
  const notes = ['1. ROOFING: ASPHALT SHINGLES ON 7/16 IN SHEATHING', '   ON TRUSSES AT 24 IN O.C. 5:12 SLOPE THROUGHOUT.',
    '2. EAVES: 18 IN OVERHANG WITH A 1X8 FASCIA AND', '   VENTED SOFFIT. HEAVY LINE = EAVE.',
    '3. RIDGES AND HIPS SOLID; VALLEYS DASHED, WITH', '   ICE BARRIER AND METAL VALLEY FLASHING.',
    '4. OUTSIDE WALLS BELOW SHOWN DASHED.',
    '5. GUTTERS AT EVERY EAVE; DOWNSPOUTS TO DRAIN', '   AWAY FROM THE FOUNDATION.',
    '6. ATTIC VENTING: NET FREE AREA OF 1/300 OF THE', '   ATTIC FLOOR, HALF HIGH AND HALF LOW (IRC R806).',
    '7. GENERATED DESIGN. NOT FOR CONSTRUCTION UNTIL', '   REVIEWED BY A LICENSED DESIGNER.'];
  const number = opts.number || `A-${101 + levels.length}`;
  frame(out, W, H, 'ROOF PLAN', 'ROOF NOTES', notes, ['CW3DESIGN PLAN STUDIO', opts.title || 'Floor plan', 'ROOF PLAN', `RIDGE ${ftin(ridge)} ABOVE THE MAIN FLOOR`, `DATE: ${opts.date || new Date().toISOString().slice(0, 10)}`], number);
  return { number, name: 'Roof plan', svg: wrapSvg(W, H, out) };
}

// ---------- the section cut ----------
// Through the first flight of the stair along its run when there is a stair; otherwise across the
// house's shorter way at the middle of the top floor. It looks toward the second flight, so that
// flight shows beyond the cut, or else toward the back of the house's left side.
export function sectionCut(plan) {
  const levels = plan.levels || [];
  const allPts = levels.flatMap((lv) => lv.rooms.flatMap((r) => r.boundary));
  const B = bbox(allPts);
  let axis, c, facing;
  const st = (plan.stairs || []).find((s) => s.flights?.length);
  if (st) {
    const f = st.flights[0].body; const alongY = f[3] - f[1] >= f[2] - f[0];
    axis = alongY ? 'x' : 'y';
    c = alongY ? (f[0] + f[2]) / 2 : (f[1] + f[3]) / 2;
    const f2 = st.flights[1]?.body;
    if (f2) { const c2 = alongY ? (f2[0] + f2[2]) / 2 : (f2[1] + f2[3]) / 2; facing = c2 > c ? 1 : -1; } else facing = alongY ? -1 : 1;
  } else {
    const top = levels[levels.length - 1] || levels[0];
    const T = bbox(top.rooms.flatMap((r) => r.boundary));
    axis = B.x1 - B.x0 >= B.y1 - B.y0 ? 'x' : 'y';
    c = axis === 'x' ? (T.x0 + T.x1) / 2 : (T.y0 + T.y1) / 2;
    facing = axis === 'x' ? -1 : 1;
  }
  // Keep the cut off any wall that runs along it, so it passes through rooms and not down a wall.
  const onWall = (v) => levels.some((lv) => lv.walls.some((w) => {
    const q = axis === 'x' ? 0 : 1;
    return Math.abs(w.start[q] - w.end[q]) < 1e-6 && Math.abs(w.start[q] - v) < w.thickness / 2 + 0.3;
  }));
  for (const d of [0, 0.5, -0.5, 1, -1, 1.5, -1.5]) if (!onWall(c + d)) { c += d; break; }
  const s0 = axis === 'x' ? B.y0 : B.x0, s1 = axis === 'x' ? B.y1 : B.x1;
  return { axis, c, facing, s0, s1 };
}

// A stair's flights in order, each with the height it starts at, the end it starts from and its rise.
function stairFlights(plan, st) {
  const levels = plan.levels || [];
  const from = levels[st.fromLevel], to = levels[st.toLevel];
  if (!from || !to || !st.flights?.length) return [];
  const flights = []; let z = from.elevation; let prevTop = null;
  const riser = (to.elevation - from.elevation) / st.risers;
  st.flights.forEach((f, k) => {
    const b = f.body; const alongY = b[3] - b[1] >= b[2] - b[0];
    const ends = alongY ? [[(b[0] + b[2]) / 2, b[1]], [(b[0] + b[2]) / 2, b[3]]] : [[b[0], (b[1] + b[3]) / 2], [b[2], (b[1] + b[3]) / 2]];
    let target;
    if (k === 0) {
      const bottom = (from.landings || []).find((l) => l.end === 'bottom');
      if (bottom) target = [(bottom.rect[0] + bottom.rect[2]) / 2, (bottom.rect[1] + bottom.rect[3]) / 2];
      else if (st.flights[1]) { const b2 = st.flights[1].body; const c1 = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; target = [2 * c1[0] - (b2[0] + b2[2]) / 2, 2 * c1[1] - (b2[1] + b2[3]) / 2]; }
      else target = ends[0];
    } else target = prevTop;
    const d0 = Math.hypot(ends[0][0] - target[0], ends[0][1] - target[1]), d1 = Math.hypot(ends[1][0] - target[0], ends[1][1] - target[1]);
    const [start, end] = d0 <= d1 ? [ends[0], ends[1]] : [ends[1], ends[0]];
    flights.push({ body: b, alongY, start, end, z0: z, risers: f.risers, riser, tread: (st.treadIn || 10.5) / 12 });
    z += f.risers * riser; prevTop = end;
  });
  return flights;
}

export function sectionSheet(plan, opts = {}) {
  const scene = opts.scene || elevationScene(plan);
  const levels = plan.levels || [];
  const cut = sectionCut(plan);
  const { axis, c, facing } = cut;
  const S = 24;
  const ptAt = (s) => (axis === 'x' ? [c, s] : [s, c]);
  const sOf = (p) => (axis === 'x' ? p[1] : p[0]);
  const qOf = (p) => (axis === 'x' ? p[0] : p[1]);
  // u runs left to right across the sheet; facing +x puts +y on the left.
  const usign = axis === 'x' ? -facing : facing;
  const U = (s) => usign * s;
  const beyond = (q) => (q - c) * facing > 0;

  // Everything the cut passes through, by level.
  const ext = []; for (const lv of levels) for (const r of lv.rooms) for (const iv of lineIntervals(r.boundary, axis, c)) ext.push(...iv);
  for (const r of scene.roofs) for (const iv of lineIntervals(r.pts, axis, c)) ext.push(...iv);
  for (const lv of levels) for (const po of lv.porches || []) for (const iv of lineIntervals(po.boundary, axis, c)) ext.push(...iv);
  const us = ext.map(U);
  const u0 = Math.min(...us) - 6, u1 = Math.max(...us) + 6;
  const zTop = scene.zTop;
  const W = Math.round((u1 - u0 + 14) * S) + PANEL; const H = Math.max(Math.round(90 + (zTop - GRADE + 9) * S + 80), 1100);
  const ox = 40 + 2 * S, oy = 110 + (zTop + 2.5) * S;
  const P = (u, z) => [n2(ox + (u - u0) * S), n2(oy - z * S)];
  const out = [];
  const box = (sa, sb, za, zb, fill, o = {}) => {
    const [x0, y0] = P(Math.min(U(sa), U(sb)), Math.max(za, zb)), [x1, y1] = P(Math.max(U(sa), U(sb)), Math.min(za, zb));
    out.push(`<rect x="${x0}" y="${y0}" width="${n2(x1 - x0)}" height="${n2(y1 - y0)}" fill="${fill}" stroke="${o.stroke || 'none'}" stroke-width="${o.w || 0}"/>`);
  };
  const pl = (pts, w, o = {}) => out.push(`<polyline points="${pts.map(([s, z]) => P(U(s), z).join(',')).join(' ')}" fill="${o.fill || 'none'}" stroke="${o.color || INK}" stroke-width="${w}"${o.dash ? ` stroke-dasharray="${o.dash}"` : ''}/>`);
  const pg = (pts, fill, w = 0, stroke = 'none') => out.push(`<polygon points="${pts.map(([s, z]) => P(U(s), z).join(',')).join(' ')}" fill="${fill}" stroke="${stroke}" stroke-width="${w}"/>`);
  const tx = (u, z, s, size = 11, o = {}) => {
    const [px, py] = P(u, z); const base = `x="${px}" y="${py}" font-size="${size}"${o.bold ? ' font-weight="bold"' : ''} text-anchor="${o.anchor || 'middle'}" dominant-baseline="central"${o.rot ? ` transform="rotate(${o.rot} ${px} ${py})"` : ''}`;
    if (o.halo) out.push(`<text ${base} fill="${PAPER}" stroke="${PAPER}" stroke-width="5" stroke-linejoin="round">${esc(s)}</text>`);
    out.push(`<text ${base} fill="${INK}">${esc(s)}</text>`);
  };

  const L0 = levels[0];
  const rooms0 = L0.rooms.flatMap((r) => lineIntervals(r.boundary, axis, c).map((iv) => ({ r, iv })));
  const house = bbox(rooms0.flatMap(({ iv }) => [[iv[0], 0], [iv[1], 0]]));
  const hs0 = house.x0, hs1 = house.x1;

  // Earth: below grade outside, below the slab inside.
  const footBot = GRADE - 1.0;
  box(u0 * usign, u1 * usign, footBot - 1.2, GRADE, 'url(#earth)');
  box(hs0, hs1, footBot - 1.2, -0.66, 'url(#earth)');
  const uL = Math.min(U(hs0), U(hs1)) - 0.4, uR = Math.max(U(hs0), U(hs1)) + 0.4;
  pl([[usign * u0, GRADE], [usign * uL, GRADE]], 2.5); pl([[usign * uR, GRADE], [usign * u1, GRADE]], 2.5);

  // Slabs: 4 in on 4 in of gravel; the garage 4 in lower.
  for (const { r, iv } of rooms0) {
    const top = r.type === 'garage' ? STEM_GARAGE : 0;
    box(iv[0], iv[1], top - 0.33, top - 0.66, 'url(#gravel)', { stroke: INK, w: 0.6 });
    box(iv[0], iv[1], top, top - 0.33, '#cfcfcf', { stroke: INK, w: 1 });
  }

  // Covered porch slabs the cut crosses, 2 in below the floor.
  for (const po of L0.porches || []) for (const [a, b] of lineIntervals(po.boundary, axis, c)) box(a, b, -0.17, -0.5, po.kind === 'engawa' ? '#c9b79c' : '#cfcfcf', { stroke: INK, w: 1 });

  // Walls the cut crosses, with their openings, and footings under the outside ones.
  const cutWalls = (lv) => lv.walls.filter((w) => {
    const along = axis === 'x' ? 0 : 1; // the wall must run across the cut: constant s, spanning c
    const runs = Math.abs(w.start[1 - along] - w.end[1 - along]) < 1e-6;
    const lo = Math.min(w.start[along], w.end[along]) - w.thickness / 2, hi = Math.max(w.start[along], w.end[along]) + w.thickness / 2;
    return runs && c >= lo && c <= hi;
  });
  const wallList = [];
  levels.forEach((lv, li) => {
    const up = levels[li + 1];
    const plate = lv.elevation + lv.wallHeight;
    for (const w of cutWalls(lv)) {
      const s = sOf(w.start); const t = w.thickness / 2; const extw = w.exterior || w.garage;
      const garageSide = lv.rooms.some((r) => r.type === 'garage' && lineIntervals(r.boundary, axis, c).some((iv) => s >= iv[0] - t - 0.05 && s <= iv[1] + t + 0.05));
      const z0 = li === 0 ? (garageSide && extw ? STEM_GARAGE : 0) : lv.elevation;
      const zTopW = plate;
      // Openings in this wall that the cut passes through.
      const ops = lv.openings.filter((o) => o.wall === w.id && Math.abs(qOf(o.center) - c) <= o.width / 2);
      const gaps = ops.map((o) => (o.kind === 'window' ? [lv.elevation + (o.sill ?? 3), lv.elevation + (o.head ?? 8), o] : [z0, z0 + (o.height || (o.kind === 'garage' ? 7 : 6.833)), o]));
      gaps.sort((a, b) => a[0] - b[0]);
      let z = z0; const fill = extw ? POCHE : POCHE_INT;
      for (const [ga, gb] of gaps) { if (ga > z) box(s - t, s + t, z, ga, fill); z = Math.max(z, gb); }
      if (zTopW > z) box(s - t, s + t, z, zTopW, fill);
      for (const [ga, gb, o] of gaps) {
        box(s - t, s + t, ga, gb, PAPER, { stroke: INK, w: 1 });
        if (o.kind === 'window' || o.kind === 'slider') pl([[s, ga], [s, gb]], 1.4);
        if (o.kind === 'window') pl([[s - t - 0.15, ga], [s + t + 0.1, ga]], 2);
      }
      wallList.push({ s, t, li, extw, z0, plate });
      // footing and stem under an outside wall of the main floor
      if (li === 0 && extw) {
        box(s - 0.33, s + 0.33, footBot + 0.67, z0, '#b5b5b5', { stroke: INK, w: 1 });
        box(s - 0.67, s + 0.67, footBot, footBot + 0.67, '#b5b5b5', { stroke: INK, w: 1 });
      }
      // the rim and floor framing over a wall that has a floor above it
      if (up && up.rooms.some((r) => lineIntervals(r.boundary, axis, c).some((iv) => s > iv[0] - t - 0.05 && s < iv[1] + t + 0.05))) box(s - t, s + t, plate, up.elevation, fill);
    }
  });

  // Floor framing under each upper level (open over the stairwell), with the subfloor line on top.
  levels.forEach((lv, li) => {
    if (li === 0) return;
    const below = levels[li - 1]; const zb = below.elevation + below.wallHeight;
    for (const r of lv.rooms) {
      if (isStairRoom(r)) continue;
      for (const iv of lineIntervals(r.boundary, axis, c)) {
        box(iv[0], iv[1], zb, lv.elevation, 'url(#joist)', { stroke: INK, w: 0.8 });
        pl([[iv[0], lv.elevation], [iv[1], lv.elevation]], 2);
      }
    }
  });

  // Roofs: a band the depth of the top chord and sheathing under the roof surface, fascia at the eaves.
  const roofTopAt = (s) => {
    let z = -Infinity; const p = ptAt(s);
    for (const r of scene.roofs) if (inside(p, r.pts)) z = Math.max(z, roofField(r).h(p));
    return z;
  };
  for (const r of scene.roofs) {
    const { h } = roofField(r);
    for (const [a, b] of lineIntervals(r.pts, axis, c)) {
      const n = Math.max(2, Math.ceil((b - a) / 0.25)); const top = [];
      for (let k = 0; k <= n; k++) { const s = a + ((b - a) * k) / n; top.push([s, h(ptAt(Math.min(b - 1e-6, Math.max(a + 1e-6, s))))]); }
      pg([...top, ...top.slice().reverse().map(([s, z]) => [s, z - 0.55])], POCHE);
      // fascia at an eave end (not where the roof dies into a taller wall)
      for (const s of [a, b]) {
        const z = h(ptAt(s === a ? a + 1e-6 : b - 1e-6));
        if (Math.abs(z - r.base) < 0.05) box(s - (s === a ? 0 : 0.12), s + (s === a ? 0.12 : 0), z - 0.75, z, PAPER, { stroke: INK, w: 1.2 });
      }
    }
  }

  // Ceilings: gypsum at the plate of each room with roof over it, insulation above, up to the roof.
  levels.forEach((lv, li) => {
    const up = levels[li + 1]; const plate = lv.elevation + lv.wallHeight;
    for (const r of lv.rooms) for (const [a, b] of lineIntervals(r.boundary, axis, c)) {
      // pieces of this room with no room of the next level over them
      const covered = up ? up.rooms.flatMap((q) => lineIntervals(q.boundary, axis, c)) : [];
      let pieces = [[a, b]];
      for (const [ca, cb] of covered) pieces = pieces.flatMap(([pa, pb]) => (cb <= pa || ca >= pb ? [[pa, pb]] : [[pa, Math.max(pa, ca)], [Math.min(pb, cb), pb]].filter(([x, y]) => y - x > 0.05)));
      for (const [pa, pb] of pieces) {
        if (r.type === 'garage' && !up) { pl([[pa, plate], [pb, plate]], 2); continue; }
        const n = Math.max(2, Math.ceil((pb - pa) / 0.25)); const topL = [];
        for (let k = 0; k <= n; k++) { const s = pa + ((pb - pa) * k) / n; topL.push([s, Math.max(plate, Math.min(plate + 1.17, roofTopAt(s) - 0.6))]); }
        pg([[pa, plate], ...topL, [pb, plate]], 'url(#insul)', 0.6, INK);
        pl([[pa, plate], [pb, plate]], 2);
      }
    }
  });

  // Stairs: the flight the cut passes through, solid; one beyond it, in outline; landings between.
  for (const st of plan.stairs || []) {
    const fl = stairFlights(plan, st);
    fl.forEach((f, k) => {
      const runsAlong = axis === 'x' ? f.alongY : !f.alongY; if (!runsAlong) return;
      const b = f.body; const qlo = axis === 'x' ? b[0] : b[1], qhi = axis === 'x' ? b[2] : b[3];
      const isCut = c >= qlo && c <= qhi; const isBeyond = !isCut && beyond((qlo + qhi) / 2);
      if (!isCut && !isBeyond) return;
      const sa = sOf(f.start), sb = sOf(f.end); const dir = Math.sign(sb - sa);
      const pts = [[sa, f.z0]]; let s = sa, z = f.z0;
      for (let i = 0; i < f.risers; i++) { z += f.riser; pts.push([s, z]); if (i < f.risers - 1) { s += dir * f.tread; pts.push([s, z]); } }
      // the stringer under it, 10 in deep square to the pitch
      const pitch = Math.atan2(f.riser, f.tread); const dz = (10 / 12) / Math.cos(pitch);
      const outline = [...pts, [sb, z - dz], [sa + dir * f.tread * 0.2, f.z0], [sa, f.z0]];
      if (isCut) pg(outline, POCHE, 1, INK); else pg(outline, 'none', 1, '#555555');
      if (isCut) { // handrail 36 in over the nosings
        const nose0 = [sa + dir * f.tread, f.z0 + f.riser], nose1 = [sb, z];
        pl([[nose0[0], nose0[1] + 3], [nose1[0], nose1[1] + 3]], 1.4);
      }
      // the landing at the top of a flight that another flight follows
      if (k < fl.length - 1) {
        const bd = bbox(st.boundary); const qlo2 = axis === 'x' ? bd.x0 : bd.y0, qhi2 = axis === 'x' ? bd.x1 : bd.y1;
        if (c >= qlo2 && c <= qhi2) {
          const slo = axis === 'x' ? bd.y0 : bd.x0, shi = axis === 'x' ? bd.y1 : bd.x1;
          const [la, lb] = dir > 0 ? [sb, shi] : [slo, sb];
          if (lb - la > 0.3) box(la, lb, z, z - 0.75, POCHE);
        }
      }
    });
  }

  // Room names on each level, at eye height.
  levels.forEach((lv) => {
    for (const r of lv.rooms) for (const [a, b] of lineIntervals(r.boundary, axis, c)) {
      if (b - a < 3.2) continue;
      tx(U((a + b) / 2), lv.elevation + 4.6, r.name.toUpperCase(), 13, { bold: true, halo: true });
      if (!isStairRoom(r)) tx(U((a + b) / 2), lv.elevation + 3.8, `${ftin(lv.wallHeight)} CLG.`, 11, { halo: true });
    }
  });
  const top = levels[levels.length - 1]; const topIv = top.rooms.flatMap((r) => lineIntervals(r.boundary, axis, c));
  if (topIv.length) {
    const tb = bbox(topIv.flatMap(([a, b]) => [[a, 0], [b, 0]])); const mid = (tb.x0 + tb.x1) / 2;
    const zr = roofTopAt(mid); const plate = top.elevation + top.wallHeight;
    if (zr - plate > 3) tx(U(mid), plate + (zr - plate) * 0.55, 'VENTED ATTIC', 12, { halo: true });
  }

  // Level marks on the right, and a dimension chain on the left.
  const marks = [['FIN. GRADE', GRADE]];
  levels.forEach((lv) => { marks.push([lv.name.toUpperCase(), lv.elevation], [`${lv.name.toUpperCase()} PLATE`, lv.elevation + lv.wallHeight]); });
  marks.push(['RIDGE', zTop]);
  const mu = u1 - 0.5; let lastY = Infinity;
  for (const [s, z] of marks.sort((a, b) => a[1] - b[1])) {
    const [x, y] = P(mu, z);
    // A mark too close to the one below it puts its words on the other side of the line.
    const flip = Math.abs(lastY - y) < 30; lastY = flip ? Infinity : y;
    const lx = flip ? x - 16 : x + 14, anchor = flip ? 'end' : 'start';
    out.push(`<line x1="${n2(x - (flip ? 160 : 12))}" y1="${y}" x2="${n2(x + 150)}" y2="${y}" stroke="${INK}" stroke-width="0.8" stroke-dasharray="8 4"/>`);
    out.push(`<polygon points="${x},${y} ${n2(x - 7)},${n2(y - 9)} ${n2(x + 7)},${n2(y - 9)}" fill="${INK}"/>`);
    out.push(`<text x="${n2(lx)}" y="${n2(y - 4)}" font-size="11" text-anchor="${anchor}" fill="${INK}">${esc(s)}</text><text x="${n2(lx)}" y="${n2(y + 12)}" font-size="11" text-anchor="${anchor}" fill="${INK}">${esc(ftin(z))}</text>`);
  }
  const chain = [0]; levels.forEach((lv) => { chain.push(lv.elevation, lv.elevation + lv.wallHeight); });
  const zs = [...new Set(chain.map((z) => +z.toFixed(4)))].sort((a, b) => a - b);
  const du = u0 + 2;
  const [dx] = P(du, 0);
  for (let i = 0; i < zs.length; i++) {
    const [, y] = P(du, zs[i]);
    out.push(`<line x1="${n2(dx - 6)}" y1="${n2(y + 6)}" x2="${n2(dx + 6)}" y2="${n2(y - 6)}" stroke="${INK}" stroke-width="1.6"/>`);
    if (i + 1 < zs.length) {
      const [, y2] = P(du, zs[i + 1]); out.push(`<line x1="${dx}" y1="${y}" x2="${dx}" y2="${y2}" stroke="${INK}" stroke-width="1"/>`);
      const ym = (y + y2) / 2; out.push(`<text x="${n2(dx - 8)}" y="${n2(ym)}" font-size="12" text-anchor="middle" transform="rotate(-90 ${n2(dx - 8)} ${n2(ym)})" fill="${INK}">${esc(ftin(zs[i + 1] - zs[i]))}</text>`);
    }
  }

  // view title
  const [vx, vy] = P(u0 + 1, footBot - 3);
  out.push(`<text x="${vx}" y="${vy}" font-size="19" font-weight="bold" fill="${INK}">BUILDING SECTION A-A</text><line x1="${vx}" y1="${vy + 6}" x2="${vx + 250}" y2="${vy + 6}" stroke="${INK}" stroke-width="2"/>`);
  out.push(`<text x="${vx}" y="${vy + 22}" font-size="11" fill="${INK}">CUT AT ${axis.toUpperCase()} = ${esc(ftin(c))}, LOOKING ${facing > 0 ? (axis === 'x' ? 'TOWARD THE RIGHT SIDE' : 'TOWARD THE BACK') : (axis === 'x' ? 'TOWARD THE LEFT SIDE' : 'TOWARD THE FRONT')}. SEE THE FLOOR PLANS FOR THE CUT LINE. ${S} PX = 1 FT ON SCREEN.</text>`);

  // Notes that apply to this house only, numbered in order.
  const garage = levels.some((lv) => lv.rooms.some((r) => r.type === 'garage'));
  const groups = [['FOUNDATION: CONTINUOUS FOOTING 16 IN WIDE BY', '8 IN DEEP, 12 IN BELOW FINISHED GRADE, UNDER AN', '8 IN STEM WALL.'],
    ['FLOOR: 4 IN CONCRETE SLAB ON A VAPOR RETARDER', `ON 4 IN OF GRAVEL.${garage ? ' GARAGE SLAB 4 IN LOWER.' : ''}`],
    ['WALLS: 2X6 STUDS AT 16 IN O.C., LAP SIDING ON', 'SHEATHING OUTSIDE, 1/2 IN GYPSUM INSIDE.'],
    levels.length > 1 && ['UPPER FLOOR: WOOD FLOOR FRAMING WITH 3/4 IN', 'SUBFLOOR, OPEN AT THE STAIR WITH A 36 IN GUARD.'],
    ['ROOF: TRUSSES AT 24 IN O.C., 5:12, ASPHALT', 'SHINGLES; GYPSUM CEILING AT THE PLATE WITH', 'INSULATION ABOVE, AS THE ENERGY CODE REQUIRES.'],
    (plan.stairs || []).length > 0 && ['STAIR: SEE THE FLOOR PLANS FOR RISERS, TREADS,', 'HEADROOM, HANDRAILS AND GUARDS (IRC R311.7).'],
    ['GENERATED DESIGN. NOT FOR CONSTRUCTION UNTIL', 'REVIEWED BY A LICENSED DESIGNER.']].filter(Boolean);
  const notes = groups.flatMap((g, i) => g.map((l, k) => (k ? `   ${l}` : `${i + 1}. ${l}`)));
  frame(out, W, H, 'BUILDING SECTION', 'SECTION NOTES', notes, ['CW3DESIGN PLAN STUDIO', opts.title || 'Floor plan', 'BUILDING SECTION A-A', `RIDGE ${ftin(zTop)} ABOVE THE MAIN FLOOR`, `DATE: ${opts.date || new Date().toISOString().slice(0, 10)}`], 'A-301');
  const defs = `<defs>` +
    `<pattern id="earth" patternUnits="userSpaceOnUse" width="16" height="16"><path d="M0 16 L16 0" stroke="#8a8a8a" stroke-width="0.8"/><path d="M-4 4 L4 -4 M12 20 L20 12" stroke="#8a8a8a" stroke-width="0.8"/></pattern>` +
    `<pattern id="gravel" patternUnits="userSpaceOnUse" width="10" height="8"><rect width="10" height="8" fill="#f2f2f2"/><circle cx="3" cy="3" r="1.4" fill="none" stroke="#777" stroke-width="0.6"/><circle cx="8" cy="6" r="1.1" fill="none" stroke="#777" stroke-width="0.6"/></pattern>` +
    `<pattern id="joist" patternUnits="userSpaceOnUse" width="${S * 1.33}" height="${S}"><rect width="${S * 1.33}" height="${S}" fill="#ececec"/><line x1="0" y1="0" x2="0" y2="${S}" stroke="#9a9a9a" stroke-width="1"/></pattern>` +
    `<pattern id="insul" patternUnits="userSpaceOnUse" width="14" height="14"><rect width="14" height="14" fill="#fafafa"/><path d="M0 10 Q3.5 2 7 10 T14 10" fill="none" stroke="#9a9a9a" stroke-width="0.8"/></pattern>` +
    `</defs>`;
  return { number: 'A-301', name: 'Building section', svg: wrapSvg(W, H, out, defs), cut };
}
export { frame as sheetFrame, wrapSvg };

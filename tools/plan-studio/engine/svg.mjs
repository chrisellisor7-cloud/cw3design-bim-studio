// Plan drawing for a plan that passed review: rooms, walls, doors with swings, windows,
// fixtures and labels. North (the back of the house) is up.

import { area, width, depth, center } from './geometry.mjs';

const FILL = { public: '#f4efe6', private: '#eaf0f6', service: '#eef3ea', circulation: '#ffffff', garage: '#ececec' };
const ftin = (v) => { const f = Math.floor(v + 1e-6); const i = Math.round((v - f) * 12); return i === 12 ? `${f + 1}'-0"` : `${f}'-${i}"`; };

export function planSVG(p, { scale = 12, title = '' } = {}) {
  if (!p.review?.pass) throw new Error('Only plans that passed designReview are drawn.');
  const xs = p.rooms.flatMap((r) => [r.rect.x0, r.rect.x1]);
  const ys = p.rooms.flatMap((r) => [r.rect.y0, r.rect.y1]);
  const pad = 4;
  const X0 = Math.min(...xs) - pad; const X1 = Math.max(...xs) + pad;
  const Y0 = Math.min(...ys) - pad - 4; const Y1 = Math.max(...ys) + pad;
  // A two-story plan draws its floors side by side, the main floor on the left.
  const nLev = Math.max(1, ...p.rooms.map((r) => (r.level ?? 0) + 1));
  const GAP = 6; const span = X1 - X0;
  let cur = 0; // the level being drawn
  const W = (span * nLev + GAP * (nLev - 1)) * scale; const H = (Y1 - Y0) * scale + (title ? 30 : 0);
  const top = title ? 30 : 0;
  const sx = (x) => ((x - X0 + cur * (span + GAP)) * scale).toFixed(1);
  const sy = (y) => (top + (Y1 - y) * scale).toFixed(1);
  const L = [];
  L.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W.toFixed(0)}" height="${H.toFixed(0)}" viewBox="0 0 ${W.toFixed(0)} ${H.toFixed(0)}" font-family="Helvetica, Arial, sans-serif">`);
  L.push(`<rect width="100%" height="100%" fill="#fff"/>`);
  if (title) L.push(`<text x="10" y="20" font-size="14" font-weight="bold">${esc(title)}</text>`);
  for (let lv = 0; lv < nLev && nLev > 1; lv++) { cur = lv; L.push(`<text x="${sx(X0 + 1)}" y="${(top + 14).toFixed(0)}" font-size="12" font-weight="bold">${lv === 0 ? 'MAIN FLOOR' : 'UPPER FLOOR'}</text>`); }
  for (const r of p.rooms) {
    cur = r.level ?? 0;
    const q = r.rect;
    L.push(`<rect x="${sx(q.x0)}" y="${sy(q.y1)}" width="${(width(q) * scale).toFixed(1)}" height="${(depth(q) * scale).toFixed(1)}" fill="${FILL[r.zone] || '#fff'}"/>`);
  }
  // Stair treads: both flights on the main floor, the upper flight seen from upstairs.
  if (p.plan.stair) {
    for (const [lv, fl] of [[0, p.plan.stair.flights[0]], [0, p.plan.stair.flights[1]], [1, p.plan.stair.flights[1]]]) {
      if (nLev < 2 && lv) continue;
      cur = lv; const q = fl.rect; const n = fl.treads;
      for (let i = 0; i <= n; i++) { const y = q.y0 + (q.y1 - q.y0) * i / n; L.push(`<line x1="${sx(q.x0)}" y1="${sy(y)}" x2="${sx(q.x1)}" y2="${sy(y)}" stroke="#b7a46a" stroke-width="0.8"/>`); }
    }
    cur = 1;
    for (const g of p.plan.stair.guards || []) L.push(`<line x1="${sx(g.from)}" y1="${sy(g.at)}" x2="${sx(g.to)}" y2="${sy(g.at)}" stroke="#2a7fb8" stroke-width="3"/>`);
  }
  for (const f of p.fixtures.fixtures.filter((x) => x.rect)) {
    cur = f.level ?? 0;
    const q = f.rect;
    L.push(`<rect x="${sx(q.x0)}" y="${sy(q.y1)}" width="${(width(q) * scale).toFixed(1)}" height="${(depth(q) * scale).toFixed(1)}" fill="none" stroke="#8a8a8a" stroke-width="0.8"/>`);
  }
  const st = p.fixtures.fixtures.find((f) => f.kind === 'stations');
  cur = 0;
  if (st) for (const [k, pt] of [['F', st.fridge], ['S', st.sink], ['R', st.range]]) {
    L.push(`<circle cx="${sx(pt[0])}" cy="${sy(pt[1])}" r="7" fill="#fff" stroke="#555"/><text x="${sx(pt[0])}" y="${(+sy(pt[1]) + 3.5).toFixed(1)}" font-size="9" text-anchor="middle">${k}</text>`);
  }
  for (const w of p.plan.walls) {
    cur = w.level ?? 0;
    const [a, b] = w.axis === 'h' ? [[w.from, w.at], [w.to, w.at]] : [[w.at, w.from], [w.at, w.to]];
    L.push(`<line x1="${sx(a[0])}" y1="${sy(a[1])}" x2="${sx(b[0])}" y2="${sy(b[1])}" stroke="#222" stroke-width="${(w.thickness * scale).toFixed(1)}" stroke-linecap="square"/>`);
  }
  for (const win of p.plan.windows) {
    cur = win.level ?? 0;
    const s = win.seg;
    const [a, b] = s.axis === 'h' ? [[win.c - win.w / 2, s.at], [win.c + win.w / 2, s.at]] : [[s.at, win.c - win.w / 2], [s.at, win.c + win.w / 2]];
    L.push(`<line x1="${sx(a[0])}" y1="${sy(a[1])}" x2="${sx(b[0])}" y2="${sy(b[1])}" stroke="#fff" stroke-width="${(0.4 * scale).toFixed(1)}"/>`);
    L.push(`<line x1="${sx(a[0])}" y1="${sy(a[1])}" x2="${sx(b[0])}" y2="${sy(b[1])}" stroke="#2a7fb8" stroke-width="2"/>`);
  }
  for (const d of p.plan.doors) {
    cur = d.level ?? 0;
    const s = d.seg;
    const lo = d.c - d.w / 2; const hi = d.c + d.w / 2;
    const [a, b] = s.axis === 'h' ? [[lo, s.at], [hi, s.at]] : [[s.at, lo], [s.at, hi]];
    L.push(`<line x1="${sx(a[0])}" y1="${sy(a[1])}" x2="${sx(b[0])}" y2="${sy(b[1])}" stroke="#fff" stroke-width="${(0.55 * scale).toFixed(1)}"/>`);
    if (d.kind === 'pocket' && d.pocket) {
      // Pocket door: the leaf half out of its cavity, the cavity dashed inside the wall.
      const pt = (t) => (s.axis === 'h' ? [t, s.at] : [s.at, t]);
      const inLo = d.pocket[1] <= lo + 1e-6;
      const [c0, c1] = [pt(d.pocket[0]), pt(d.pocket[1])];
      const [l0, l1] = inLo ? [pt(lo - d.w / 2), pt(d.c)] : [pt(d.c), pt(hi + d.w / 2)];
      L.push(`<line x1="${sx(c0[0])}" y1="${sy(c0[1])}" x2="${sx(c1[0])}" y2="${sy(c1[1])}" stroke="#777" stroke-width="1" stroke-dasharray="3 2"/>`);
      L.push(`<line x1="${sx(l0[0])}" y1="${sy(l0[1])}" x2="${sx(l1[0])}" y2="${sy(l1[1])}" stroke="#333" stroke-width="2.2"/>`);
      continue;
    }
    if (d.kind !== 'door') {
      L.push(`<line x1="${sx(a[0])}" y1="${sy(a[1])}" x2="${sx(b[0])}" y2="${sy(b[1])}" stroke="#555" stroke-width="2" stroke-dasharray="4 3"/>`);
      continue;
    }
    const room = p.rooms.find((r) => r.name === (d.swingInto || d.rooms[0])).rect;
    const sg = s.axis === 'h' ? (room.y0 >= s.at - 1e-6 ? 1 : -1) : (room.x0 >= s.at - 1e-6 ? 1 : -1);
    const hinge = d.hingeAt === 'lo' ? a : b;
    const jamb = d.hingeAt === 'lo' ? b : a;
    const tip = s.axis === 'h' ? [hinge[0], hinge[1] + sg * d.w] : [hinge[0] + sg * d.w, hinge[1]];
    L.push(`<line x1="${sx(hinge[0])}" y1="${sy(hinge[1])}" x2="${sx(tip[0])}" y2="${sy(tip[1])}" stroke="#333" stroke-width="1.2"/>`);
    const r = (d.w * scale).toFixed(1);
    const cross = (tip[0] - hinge[0]) * (jamb[1] - hinge[1]) - (tip[1] - hinge[1]) * (jamb[0] - hinge[0]);
    L.push(`<path d="M ${sx(tip[0])} ${sy(tip[1])} A ${r} ${r} 0 0 ${cross > 0 ? 1 : 0} ${sx(jamb[0])} ${sy(jamb[1])}" fill="none" stroke="#777" stroke-width="0.8"/>`);
  }
  for (const r of p.rooms) {
    if (r.type === 'hall') continue;
    cur = r.level ?? 0;
    const [cx, cy] = center(r.rect);
    const small = width(r.rect) < 7 || depth(r.rect) < 6;
    L.push(`<text x="${sx(cx)}" y="${sy(cy)}" font-size="${small ? 8 : 11}" text-anchor="middle" font-weight="bold">${esc(r.name.toUpperCase())}</text>`);
    L.push(`<text x="${sx(cx)}" y="${(+sy(cy) + (small ? 10 : 13)).toFixed(1)}" font-size="${small ? 7 : 9}" text-anchor="middle" fill="#444">${ftin(width(r.rect))} x ${ftin(depth(r.rect))}</text>`);
  }
  cur = 0;
  L.push(`<text x="${sx(X0 + 1)}" y="${sy(Y0 + 1)}" font-size="9" fill="#666">FRONT (street) at bottom. Heated ${Math.round(p.review.heated)} sf. Passed designReview: ${p.review.checks.length} checks.</text>`);
  L.push('</svg>');
  return L.join('\n');
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

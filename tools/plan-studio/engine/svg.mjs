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
  const W = (X1 - X0) * scale; const H = (Y1 - Y0) * scale + (title ? 30 : 0);
  const top = title ? 30 : 0;
  const sx = (x) => ((x - X0) * scale).toFixed(1);
  const sy = (y) => (top + (Y1 - y) * scale).toFixed(1);
  const L = [];
  L.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W.toFixed(0)}" height="${H.toFixed(0)}" viewBox="0 0 ${W.toFixed(0)} ${H.toFixed(0)}" font-family="Helvetica, Arial, sans-serif">`);
  L.push(`<rect width="100%" height="100%" fill="#fff"/>`);
  if (title) L.push(`<text x="10" y="20" font-size="14" font-weight="bold">${esc(title)}</text>`);
  for (const r of p.rooms) {
    const q = r.rect;
    L.push(`<rect x="${sx(q.x0)}" y="${sy(q.y1)}" width="${(width(q) * scale).toFixed(1)}" height="${(depth(q) * scale).toFixed(1)}" fill="${FILL[r.zone] || '#fff'}"/>`);
  }
  for (const f of p.fixtures.fixtures.filter((x) => x.rect)) {
    const q = f.rect;
    L.push(`<rect x="${sx(q.x0)}" y="${sy(q.y1)}" width="${(width(q) * scale).toFixed(1)}" height="${(depth(q) * scale).toFixed(1)}" fill="none" stroke="#8a8a8a" stroke-width="0.8"/>`);
  }
  const st = p.fixtures.fixtures.find((f) => f.kind === 'stations');
  if (st) for (const [k, pt] of [['F', st.fridge], ['S', st.sink], ['R', st.range]]) {
    L.push(`<circle cx="${sx(pt[0])}" cy="${sy(pt[1])}" r="7" fill="#fff" stroke="#555"/><text x="${sx(pt[0])}" y="${(+sy(pt[1]) + 3.5).toFixed(1)}" font-size="9" text-anchor="middle">${k}</text>`);
  }
  for (const w of p.plan.walls) {
    const [a, b] = w.axis === 'h' ? [[w.from, w.at], [w.to, w.at]] : [[w.at, w.from], [w.at, w.to]];
    L.push(`<line x1="${sx(a[0])}" y1="${sy(a[1])}" x2="${sx(b[0])}" y2="${sy(b[1])}" stroke="#222" stroke-width="${(w.thickness * scale).toFixed(1)}" stroke-linecap="square"/>`);
  }
  for (const win of p.plan.windows) {
    const s = win.seg;
    const [a, b] = s.axis === 'h' ? [[win.c - win.w / 2, s.at], [win.c + win.w / 2, s.at]] : [[s.at, win.c - win.w / 2], [s.at, win.c + win.w / 2]];
    L.push(`<line x1="${sx(a[0])}" y1="${sy(a[1])}" x2="${sx(b[0])}" y2="${sy(b[1])}" stroke="#fff" stroke-width="${(0.4 * scale).toFixed(1)}"/>`);
    L.push(`<line x1="${sx(a[0])}" y1="${sy(a[1])}" x2="${sx(b[0])}" y2="${sy(b[1])}" stroke="#2a7fb8" stroke-width="2"/>`);
  }
  for (const d of p.plan.doors) {
    const s = d.seg;
    const lo = d.c - d.w / 2; const hi = d.c + d.w / 2;
    const [a, b] = s.axis === 'h' ? [[lo, s.at], [hi, s.at]] : [[s.at, lo], [s.at, hi]];
    L.push(`<line x1="${sx(a[0])}" y1="${sy(a[1])}" x2="${sx(b[0])}" y2="${sy(b[1])}" stroke="#fff" stroke-width="${(0.55 * scale).toFixed(1)}"/>`);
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
    const [cx, cy] = center(r.rect);
    const small = width(r.rect) < 7 || depth(r.rect) < 6;
    L.push(`<text x="${sx(cx)}" y="${sy(cy)}" font-size="${small ? 8 : 11}" text-anchor="middle" font-weight="bold">${esc(r.name.toUpperCase())}</text>`);
    L.push(`<text x="${sx(cx)}" y="${(+sy(cy) + (small ? 10 : 13)).toFixed(1)}" font-size="${small ? 7 : 9}" text-anchor="middle" fill="#444">${ftin(width(r.rect))} x ${ftin(depth(r.rect))}</text>`);
  }
  L.push(`<text x="${sx(X0 + 1)}" y="${sy(Y0 + 1)}" font-size="9" fill="#666">FRONT (street) at bottom. Heated ${Math.round(p.review.heated)} sf. Passed designReview: ${p.review.checks.length} checks.</text>`);
  L.push('</svg>');
  return L.join('\n');
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

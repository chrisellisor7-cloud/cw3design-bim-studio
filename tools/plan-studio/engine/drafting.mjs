// Human drafting copy of a cw3-plan/2 plan, in the browser: one floor plan sheet per level as SVG,
// drawn to standard architectural drafting conventions (Chris, 2026-12-02: "The human copy should
// follow standard drafting conventions"). This is the JS twin of scripts/render_drafting.py, so the
// app can hand out the same sheets without Python.
//
//   draftingSheets(plan2, { title }) -> { sheets: [{ number, name, svg }], html }
//
// The set opens with the site plan A-001 from site.mjs. After the floor plans (A-101 up) come the roof plan (the next A-10x) and the building section
// A-301 from sections.mjs, with the exterior elevations between them, A-201 front and back and A-202
// left and right, from elevations.mjs. Last come the interior elevations of the kitchen and baths,
// A-401 up, from interiors.mjs, then the whole-house door and window schedules A-501 from
// schedules.mjs. The floor plans carry the section's cut line and an interior
// elevation mark in each kitchen and bath, its arrows pointing at the walls that have a view.
//
// html is one page with every sheet, set up so the browser's Print to PDF gives one sheet a page.
// Conventions: cut walls heaviest, exterior poche solid and interior gray; doors open 90 degrees
// with a thin swing arc and numbered circle tags; windows with lettered hexagon tags; stairs with
// a break line at the cut plane and UP or DN with the riser count; three exterior dimension
// strings a side with slash ticks; room tags, plan north, graphic scale, legend, door and window
// schedules, notes and a title block. Sizes are in feet and inches.

import { elevationSheets, elevationScene } from './elevations.mjs';
import { roofPlanSheet, sectionSheet, sectionCut } from './sections.mjs';
import { sitePlanSheet } from './site.mjs';
import { interiorSheets, interiorMarks } from './interiors.mjs';
import { scheduleSheet } from './schedules.mjs';

const S = 30;                     // pixels per foot on the sheet
const INK = '#141414';
const PAPER = '#ffffff';
const POCHE_EXT = '#2d2d2d';
const POCHE_INT = '#969696';
const FONT = 'DejaVu Sans, Verdana, Arial, sans-serif';
const PANEL = 560;
const TOP = 90;
const DIM0 = 2, DIMSTEP = 2;

export function ftin(v) {
  const h = Math.round(v * 24); const ft = Math.floor(h / 24); const rem = h - ft * 24;
  const inch = Math.floor(rem / 2); const half = rem % 2;
  return `${ft}'-${inch}${half ? ' 1/2' : ''}"`;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n2 = (v) => Math.round(v * 100) / 100;
// Rough text width: DejaVu Sans averages about 0.62 em a character, bold about 0.68.
const textW = (s, px, bold) => String(s).length * px * (bold ? 0.68 : 0.62);
const F = { sheet: [34, true], room: [19, true], size: [15, false], dim: [14, false], tag: [12, true], note: [13, false], small: [11, false] };

export function draftingSheets(plan, opts = {}) {
  const title = opts.title || (Array.isArray(plan.notes) && plan.notes[0]) || 'Floor plan';
  const levels = plan.levels || [];
  const pts = [];
  for (const L of levels) {
    for (const r of L.rooms) pts.push(...r.boundary);
    for (const p of L.porches || []) pts.push(...p.boundary);
  }
  const gx0 = Math.min(...pts.map((p) => p[0])), gx1 = Math.max(...pts.map((p) => p[0]));
  const gy0 = Math.min(...pts.map((p) => p[1])), gy1 = Math.max(...pts.map((p) => p[1]));
  const MARG = DIM0 + 3 * DIMSTEP + 2.5;
  const X0 = gx0 - MARG, X1 = gx1 + MARG, Y0 = gy0 - MARG, Y1 = gy1 + MARG;
  const SHEET_W = Math.round((X1 - X0) * S) + PANEL;
  const SHEET_H = Math.max(TOP + Math.round((Y1 - Y0) * S) + 150, 1500);
  const P = (x, y) => [(x - X0) * S, TOP + (Y1 - y) * S];
  const hasGarage = levels.some((L) => L.rooms.some((r) => r.type === 'garage'));
  const date = (plan.generator && typeof plan.generator === 'object' && plan.generator.date) || new Date().toISOString().slice(0, 10);
  const north = plan.site?.northDeg;
  const cut = levels.length ? sectionCut(plan) : null;
  const elevMarks = levels.length ? interiorMarks(plan) : {};

  const sheets = levels.map((L, li) => {
    const out = [];
    // ---- primitives, in sheet pixels ----
    const line = (q, w = 1.2, o = {}) => out.push(`<polyline points="${q.map((p) => `${n2(p[0])},${n2(p[1])}`).join(' ')}" fill="none" stroke="${o.color || INK}" stroke-width="${w}"${o.dash ? ` stroke-dasharray="${o.dash}"` : ''} stroke-linecap="butt"/>`);
    const polygon = (q, w = 1.2, fill = 'none', stroke = INK) => out.push(`<polygon points="${q.map((p) => `${n2(p[0])},${n2(p[1])}`).join(' ')}" fill="${fill}" stroke="${stroke}" stroke-width="${w}"/>`);
    const rect = (x0, y0, x1, y1, o = {}) => out.push(`<rect x="${n2(Math.min(x0, x1))}" y="${n2(Math.min(y0, y1))}" width="${n2(Math.abs(x1 - x0))}" height="${n2(Math.abs(y1 - y0))}"${o.rx ? ` rx="${o.rx}"` : ''} fill="${o.fill || 'none'}" stroke="${o.stroke || (o.w === 0 ? 'none' : INK)}" stroke-width="${o.w ?? 1.2}"/>`);
    const circle = (x, y, r, w = 1.2, fill = PAPER) => out.push(`<circle cx="${n2(x)}" cy="${n2(y)}" r="${n2(r)}" fill="${fill}" stroke="${INK}" stroke-width="${w}"/>`);
    const text = (x, y, s, f = F.small, o = {}) => {
      const [px, bold] = f; const anchor = o.anchor || 'mm';
      const ta = anchor[0] === 'm' ? 'middle' : anchor[0] === 'r' ? 'end' : 'start';
      const db = anchor[1] === 'm' ? 'central' : 'hanging';
      const rot = o.rotate ? ` transform="rotate(${o.rotate} ${n2(x)} ${n2(y)})"` : '';
      const base = `x="${n2(x)}" y="${n2(y)}" font-size="${px}"${bold ? ' font-weight="bold"' : ''} text-anchor="${ta}" dominant-baseline="${db}"${rot}`;
      // The halo is its own white-stroked copy under the text, so it shows the same in every SVG viewer.
      if (o.halo) out.push(`<text ${base} fill="${PAPER}" stroke="${PAPER}" stroke-width="${o.halo * 2}" stroke-linejoin="round">${esc(s)}</text>`);
      out.push(`<text ${base} fill="${INK}">${esc(s)}</text>`);
    };
    // in feet
    const lineF = (q, w, o) => line(q.map((p) => P(...p)), w, o);
    const dashedF = (a, b, w = 1, dash = 0.45, gap = 0.3, color) => lineF([a, b], w, { dash: `${n2(dash * S)} ${n2(gap * S)}`, color });
    const rectF = (x0, y0, x1, y1, o) => { const a = P(x0, y0), b = P(x1, y1); rect(a[0], a[1], b[0], b[1], o); };

    const walls = Object.fromEntries(L.walls.map((w) => [w.id, w]));
    const wallRect = (w, grow = 0) => {
      const [ax, ay] = w.start, [bx, by] = w.end; const t = w.thickness / 2 + grow;
      if (Math.abs(ay - by) < 1e-6) return [Math.min(ax, bx) - t, ay - t, Math.max(ax, bx) + t, ay + t];
      return [ax - t, Math.min(ay, by) - t, ax + t, Math.max(ay, by) + t];
    };
    const inRooms = (x, y) => L.rooms.find((r) => {
      const xs = r.boundary.map((p) => p[0]), ys = r.boundary.map((p) => p[1]);
      return Math.min(...xs) < x && x < Math.max(...xs) && Math.min(...ys) < y && y < Math.max(...ys);
    });

    // ---- porches, engawa, genkan ----
    for (const p of L.porches || []) {
      const b = p.boundary; polygon(b.map((q) => P(...q)), 1.2);
      const xs = b.map((q) => q[0]), ys = b.map((q) => q[1]);
      const [cx, cy] = P(xs.reduce((a, v) => a + v, 0) / b.length, ys.reduce((a, v) => a + v, 0) / b.length);
      if (p.kind === 'engawa') {
        for (let k = 1; k < Math.floor((Math.max(...xs) - Math.min(...xs)) / 0.5); k++) {
          const x = Math.min(...xs) + k * 0.5; lineF([[x, Math.min(...ys)], [x, Math.max(...ys)]], 0.6, { color: '#aaaaaa' });
        }
        text(cx, cy, 'ENGAWA (COVERED VERANDA)', F.size, { halo: 3 });
      } else text(cx, cy, 'PORCH', F.size);
    }
    if (L.genkan) {
      const b = L.genkan.boundary; const x0 = Math.min(...b.map((q) => q[0])), x1 = Math.max(...b.map((q) => q[0]));
      const y0 = Math.min(...b.map((q) => q[1])), y1 = Math.max(...b.map((q) => q[1]));
      for (let x = x0; x <= x1 + 1e-6; x += 1) lineF([[x, y0], [x, y1]], 0.6, { color: '#a5a5a5' });
      for (let y = y0; y <= y1 + 1e-6; y += 1) lineF([[x0, y], [x1, y]], 0.6, { color: '#a5a5a5' });
      rectF(x0, y0, x1, y1, { w: 1.2 });
      const [cx, cy] = P((x0 + x1) / 2, (y0 + y1) / 2); text(cx, cy, 'GENKAN, TILE, FLUSH', F.small, { halo: 2 });
    }

    // ---- stairs, objects, walls ----
    for (const st of plan.stairs || []) drawStair(st);
    for (const o of L.objects || []) drawObject(o);
    for (const w of L.walls) { const [x0, y0, x1, y1] = wallRect(w, 1.6 / S); rectF(x0, y0, x1, y1, { fill: INK, w: 0 }); }
    for (const w of L.walls) { const [x0, y0, x1, y1] = wallRect(w); rectF(x0, y0, x1, y1, { fill: (w.exterior || w.garage) ? POCHE_EXT : POCHE_INT, w: 0 }); }

    // ---- openings ----
    const doorTags = [], winTags = [];
    for (const o of L.openings) { const w = walls[o.wall]; if (w) drawOpening(w, o); }

    // ---- ceiling symbols, then room tags clear of them ----
    const ceil = [];
    const ceilingSymbol = (r, s, slot, square) => {
      const xs = r.boundary.map((p) => p[0]), ys = r.boundary.map((p) => p[1]);
      let cx = Math.min(...xs) + 1.2 + slot * 1.4; const cy = Math.max(...ys) - 1.2;
      if (cx > Math.max(...xs) - 0.8) cx = Math.max(...xs) - 0.8;
      ceil.push([cx - 0.6, cy - 0.6, cx + 0.6, cy + 0.6]);
      const [x, y] = P(cx, cy); const rr = 0.55 * S;
      if (square) { rect(x - rr, y - rr, x + rr, y + rr, { fill: PAPER, w: 1.2 }); circle(x, y, rr * 0.7, 1, 'none'); } else circle(x, y, rr, 1.2);
      text(x, y, s, F.small);
    };
    for (const a of plan.alarms || []) {
      if ((a.level || 0) !== li) continue;
      const r = L.rooms.find((q) => q.name === a.room);
      if (r) ceilingSymbol(r, a.kind === 'smoke' ? 'SD' : 'CO', a.kind === 'smoke' ? 0 : 1);
    }
    for (const f of L.fans || []) { const r = L.rooms.find((q) => q.name === f.room); if (r) ceilingSymbol(r, 'EF', 2, true); }

    const tagBoxes = [];
    const nameW2 = (name, size) => (Math.max(textW(name, ...F.room), textW(size, ...F.size)) / S + 0.4) / 2;
    for (const r of L.rooms) {
      const xs = r.boundary.map((p) => p[0]), ys = r.boundary.map((p) => p[1]);
      const rw = Math.max(...xs) - Math.min(...xs), rh = Math.max(...ys) - Math.min(...ys);
      const name = r.name.toUpperCase(); const size = `${ftin(rw)} x ${ftin(rh)}`;
      const rotated = textW(name, ...F.room) > (rw - 0.4) * S && rh > rw;
      const [cx, cy] = tagSpot(r, (Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2, xs, ys, name, size, rotated);
      const [x, y] = P(cx, cy);
      tagBoxes.push(rotated ? [cx - 0.8, cy - nameW2(name, size), cx + 0.8, cy + nameW2(name, size)] : [cx - nameW2(name, size), cy - 0.9, cx + nameW2(name, size), cy + 0.9]);
      if (r.type === 'hall') { if (rw * rh >= 20) text(x, y, 'HALL', F.size, { halo: 3 }); continue; }
      if (rotated) { text(x - 10, y, name, F.room, { rotate: -90, halo: 3 }); text(x + 10, y, size, F.size, { rotate: -90, halo: 3 }); continue; }
      text(x, y - 11, name, F.room, { halo: 3 });
      text(x, y + 10, size, F.size, { halo: 3 });
      if (r.type === 'garage') text(x, y + 28, 'CONC. SLAB', F.small, { halo: 3 });
    }
    dimensions();
    if (cut) sectionMark();
    for (const m of elevMarks[li] || []) elevationMark(m);
    sheetFurniture();
    const area = L.rooms.filter((r) => r.type !== 'garage').reduce((s, r) => s + (r.area || 0), 0);
    const number = `A-${101 + li}`;
    titleBlock(number, area);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SHEET_W} ${SHEET_H}" width="${SHEET_W}" height="${SHEET_H}" font-family="${FONT}">` +
      `<rect width="${SHEET_W}" height="${SHEET_H}" fill="${PAPER}"/>${out.join('')}</svg>`;
    return { number, name: L.name || `Level ${li + 1}`, svg };

    // ===== drawing parts (hoisted) =====
    // The building section's cut line, dash-dot across the plan, with a mark at each end: a circle
    // split by a line, A over A-301, and an arrow the way the section looks.
    function sectionMark() {
      const { axis, c, facing } = cut;
      const s0 = axis === 'x' ? gy0 : gx0, s1 = axis === 'x' ? gy1 : gx1;   // past the porches and the dimension strings
      const at = (s) => (axis === 'x' ? [c, s] : [s, c]);
      const out0 = MARG - 1.0;
      lineF([at(s0 - out0 + 0.9), at(s1 + out0 - 0.9)], 1.8, { dash: `${n2(1.2 * S)} ${n2(0.25 * S)} ${n2(0.2 * S)} ${n2(0.25 * S)}` });
      for (const s of [s0 - out0, s1 + out0]) {
        const [x, y] = P(...at(s)); const r = 0.9 * S;
        const look = axis === 'x' ? [facing, 0] : [0, facing];
        const tip = P(at(s)[0] + look[0] * 1.6, at(s)[1] + look[1] * 1.6);
        const L = Math.hypot(tip[0] - x, tip[1] - y); const side = [-(tip[1] - y) / L * r * 0.8, (tip[0] - x) / L * r * 0.8];
        polygon([[tip[0], tip[1]], [x + side[0], y + side[1]], [x - side[0], y - side[1]]], 1, INK);
        circle(x, y, r, 1.6);
        line([[x - r, y], [x + r, y]], 1);
        text(x, y - r * 0.45, 'A', F.tag);
        text(x, y + r * 0.45, 'A-301', F.small);
      }
    }
    // Interior elevation mark: a circle with the sheet number and, for each wall with a view, a
    // pointer at that wall carrying the view number. Placed clear of fixtures and the room tag.
    function elevationMark(m) {
      const r = L.rooms.find((q) => q.name === m.room); if (!r) return;
      const xs = r.boundary.map((p) => p[0]), ys = r.boundary.map((p) => p[1]);
      const bx0 = Math.min(...xs), bx1 = Math.max(...xs), by0 = Math.min(...ys), by1 = Math.max(...ys);
      const R = 1.15;                                  // ft, circle, pointers and view numbers
      const bodies = [...(L.objects || []).map((o) => o.body), ...tagBoxes, ...ceil];
      const cx0 = (bx0 + bx1) / 2, cy0 = (by0 + by1) / 2; let best = null;
      for (let i = -24; i <= 24; i++) for (let j = -24; j <= 24; j++) {
        const x = cx0 + j * 0.25, y = cy0 + i * 0.25;
        if (x - R < bx0 + 0.15 || x + R > bx1 - 0.15 || y - R < by0 + 0.15 || y + R > by1 - 0.15) continue;
        const hit = bodies.reduce((n, q) => n + (x - R < q[2] && q[0] < x + R && y - R < q[3] && q[1] < y + R ? 1 : 0), 0);
        const d = hit * 1000 + (x - cx0) ** 2 + (y - cy0) ** 2;
        if (!best || d < best[0]) best = [d, x, y];
      }
      if (!best) return;
      const [x, y] = P(best[1], best[2]); const rr = 0.42 * S;
      const dirs = { back: [0, -1], front: [0, 1], left: [-1, 0], right: [1, 0] };   // sheet pixels, y down
      for (const vw of m.views) {
        const [dx, dy] = dirs[vw.side]; const px = -dy, py = dx;
        const tip = [x + dx * rr * 1.6, y + dy * rr * 1.6];
        polygon([[x + px * rr * 0.75, y + py * rr * 0.75], tip, [x - px * rr * 0.75, y - py * rr * 0.75]], 1.2, INK);
        text(x + dx * rr * 2.25, y + dy * rr * 2.25, String(vw.num), [11, true], { halo: 2 });
      }
      circle(x, y, rr, 1.3);
      text(x, y, m.sheet, [9, false]);
    }
    function tagSpot(r, cx, cy, xs, ys, name, size, rotated) {
      const nameW = Math.max(textW(name, ...F.room), textW(size, ...F.size)) / S + 0.4;
      let hw = nameW / 2, hh = 0.85;
      if (rotated) { hw = 0.75; hh = nameW / 2; }
      const bodies = (L.objects || []).map((o) => o.body);
      for (const o of L.objects || []) if (o.kind.startsWith('table')) for (const z of o.zones || []) if (z.kind === 'seats') bodies.push(z.rect);
      for (const st of plan.stairs || []) for (const f of st.flights) bodies.push(f.body);
      bodies.push(...ceil);
      let best = null;
      for (let i = -12; i <= 12; i++) for (let j = -16; j <= 16; j++) {
        const dx = j * 0.5, dy = i * 0.5; const x = cx + dx, y = cy + dy;
        if (x - hw < Math.min(...xs) + 0.3 || x + hw > Math.max(...xs) - 0.3 || y - hh < Math.min(...ys) + 0.3 || y + hh > Math.max(...ys) - 0.3) continue;
        if (bodies.some((q) => x - hw < q[2] && q[0] < x + hw && y - hh < q[3] && q[1] < y + hh)) continue;
        const d = dx * dx + dy * dy;
        if (!best || d < best[0]) best = [d, x, y];
      }
      return best ? [best[1], best[2]] : [cx, cy];
    }

    function frame(o) {
      const [x0, y0, x1, y1] = o.body; const f = o.facing || [0, 1];
      if (f[0] === 0 && f[1] === 1) return [(u, v) => [x0 + u * (x1 - x0), y0 + v * (y1 - y0)], x1 - x0, y1 - y0];
      if (f[0] === 0 && f[1] === -1) return [(u, v) => [x1 - u * (x1 - x0), y1 - v * (y1 - y0)], x1 - x0, y1 - y0];
      if (f[0] === 1 && f[1] === 0) return [(u, v) => [x0 + v * (x1 - x0), y1 - u * (y1 - y0)], y1 - y0, x1 - x0];
      return [(u, v) => [x1 - v * (x1 - x0), y0 + u * (y1 - y0)], y1 - y0, x1 - x0];
    }

    function drawObject(o) {
      const k = o.kind; const [Fr, w, dp] = frame(o);
      const thin = 1, med = 1.4;
      const poly = (uv, wd = med, close = true) => { const q = uv.map(([u, v]) => P(...Fr(u, v))); close ? polygon(q, wd) : line(q, wd); };
      const R = (u0, v0, u1, v1) => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
      const ell = (cx, cy, rx, ry, n = 40) => Array.from({ length: n }, (_, i) => [cx + rx * Math.cos(2 * Math.PI * i / n), cy + ry * Math.sin(2 * Math.PI * i / n)]);
      const label = (u, v, s, f = F.small) => { const [x, y] = P(...Fr(u, v)); text(x, y, s, f); };
      const dashUV = (a, b, dash = 0.3, gap = 0.2) => dashedF(Fr(...a), Fr(...b), thin, dash, gap);
      if (k === 'wcWall') { const [x0, y0, x1, y1] = o.body; rectF(x0, y0, x1, y1, { fill: POCHE_INT, w: 2 }); return; }
      if (k === 'toilet') {
        poly(R(0.18, 0, 0.82, 0.28));
        poly(ell(0.5, 0.5, 0.5, 0.5).map(([u, v]) => [(u - 0.5) * 0.66 + 0.5, (v - 0.5) * 0.66 + 0.62]));
        poly(ell(0.5, 0.5, 0.5, 0.5).map(([u, v]) => [(u - 0.5) * 0.42 + 0.5, (v - 0.5) * 0.5 + 0.64]), thin); return;
      }
      if (k === 'sink' || k === 'vanity' || k === 'vanity2') {
        poly(R(0, 0, 1, 1));
        for (const c of k === 'vanity2' ? [0.27, 0.73] : [0.5]) {
          const rx = k === 'vanity2' ? Math.min(0.3, 0.75 / Math.max(w, 0.1)) : 0.32;
          poly(ell(c, 0.55, rx, 0.3), thin); poly([[c, 0.08], [c, 0.22]], thin, false);
        }
        return;
      }
      if (k === 'tub') { poly(R(0, 0, 1, 1)); poly(R(0.06, 0.12, 0.94, 0.88), thin); poly(ell(0.12, 0.5, 0.025, 0.05), thin); return; }
      if (k === 'shower') {
        poly(R(0, 0, 1, 1)); poly([[0, 0], [1, 1]], thin, false); poly([[1, 0], [0, 1]], thin, false);
        poly(ell(0.5, 0.5, 0.04, 0.06), thin); poly([[0, 1], [1, 1]], 2.2, false); return;   // curb
      }
      if (k === 'range') { poly(R(0, 0, 1, 1)); for (const [cu, cv] of [[0.28, 0.3], [0.72, 0.3], [0.28, 0.7], [0.72, 0.7]]) poly(ell(cu, cv, 0.15, 0.13), thin); return; }
      if (k === 'fridge') { poly(R(0, 0, 1, 1)); poly([[0, 0.88], [1, 0.88]], thin, false); label(0.5, 0.45, 'REF'); return; }
      if (k === 'dishwasher') { const c = R(0, 0, 1, 1); for (let i = 0; i < 4; i++) dashUV(c[i], c[(i + 1) % 4]); label(0.5, 0.5, 'DW'); return; }
      if (k === 'washer' || k === 'dryer' || k === 'stack') {
        poly(R(0, 0, 1, 1)); poly(ell(0.5, 0.52, 0.32, 0.32), thin); label(0.5, 0.52, k === 'washer' ? 'W' : k === 'dryer' ? 'D' : 'W/D'); return;
      }
      if (k === 'counter') { poly(R(0, 0, 1, 1)); const cut = Math.min(1, 1 / Math.max(dp, 0.1)); dashUV([0, cut], [1, cut]); return; }   // uppers 12 in deep
      if (['queenBed', 'kingBed', 'bed', 'twinBed'].includes(k)) {
        poly(R(0, 0, 1, 1)); poly(R(0.08, 0.04, 0.46, 0.16), thin); poly(R(0.54, 0.04, 0.92, 0.16), thin);
        poly([[0, 0.28], [1, 0.28]], thin, false); poly([[0, 0.28], [0.18, 0.4], [1, 0.4]], thin, false); return;
      }
      if (k === 'sofa') {
        poly(R(0, 0, 1, 1)); poly(R(0, 0, 1, 0.28), thin); poly(R(0, 0.28, 0.1, 1), thin); poly(R(0.9, 0.28, 1, 1), thin);
        for (const c of [0.367, 0.633]) poly([[c, 0.28], [c, 1]], thin, false);
        return;
      }
      if (k.startsWith('table')) {
        const [x0, y0, x1, y1] = o.body; rectF(x0, y0, x1, y1, { w: med });
        const longX = (x1 - x0) >= (y1 - y0); const n = k === 'table6' ? 3 : 2; const c = 1.5;
        for (let i = 0; i < n; i++) {
          if (longX) { const cx = x0 + (x1 - x0) * (i + 0.5) / n; for (const yy of [y0 - 0.25 - c, y1 + 0.25]) rectF(cx - c / 2, yy, cx + c / 2, yy + c, { w: thin, rx: 3 }); }
          else { const cy = y0 + (y1 - y0) * (i + 0.5) / n; for (const xx of [x0 - 0.25 - c, x1 + 0.25]) rectF(xx, cy - c / 2, xx + c, cy + c / 2, { w: thin, rx: 3 }); }
        }
        return;
      }
      if (k === 'desk') {
        poly(R(0, 0, 1, 1)); const cw = Math.min(0.45, 1.6 / Math.max(w, 0.1)); const cd = 1.6 / Math.max(dp, 0.1);
        poly([[0.5 - cw / 2, 1.08], [0.5 + cw / 2, 1.08], [0.5 + cw / 2, 1.08 + cd], [0.5 - cw / 2, 1.08 + cd]], thin); return;
      }
      if (k === 'fireplace') {
        // Surround, firebox and the non-combustible hearth in front, dashed (IRC R1001.10).
        poly(R(0, 0, 1, 1)); poly([[0.28, 0.15], [0.72, 0.15], [0.8, 0.9], [0.2, 0.9]], thin);
        const hv = 1 + (16 / 12) / Math.max(dp, 0.1);
        for (const [a, b] of [[[0, 1], [0, hv]], [[0, hv], [1, hv]], [[1, hv], [1, 1]]]) dashUV(a, b, 0.6, 0.15);
        label(0.5, 0.55, 'FP');
        if (o.fireplace?.tvAbove) label(0.5, hv + 1 / Math.max(dp, 0.1), 'TV ABOVE');
        return;
      }
      if (k === 'tv') { poly(R(0.05, 0, 0.95, 0.2)); label(0.5, 0.6, 'TV'); return; }
      if (k === 'rod' || k === 'coat') { poly(R(0, 0, 1, 1), thin); dashUV([0, 0.5], [1, 0.5], 0.6, 0.15); label(0.5, 0.5, k === 'rod' ? 'SH & ROD' : 'HOOKS'); return; }
      if (k === 'shelves') { poly(R(0, 0, 1, 1)); const n = Math.max(2, Math.floor(w / 0.6)); for (let i = 0; i < n; i++) poly([[i / n, 0], [(i + 1) / n, 1]], thin, false); return; }
      if (k === 'airHandler' || k === 'getabako') { poly(R(0, 0, 1, 1)); poly([[0, 0], [1, 1]], thin, false); label(0.5, k === 'airHandler' ? 0.3 : 0.5, k === 'airHandler' ? 'AH' : 'SHOE'); return; }
      if (k.startsWith('dresser') || k === 'bench') { poly(R(0, 0, 1, 1)); if (k.startsWith('dresser')) poly([[0, 0.85], [1, 0.85]], thin, false); return; }
      poly(R(0, 0, 1, 1), thin);
    }

    function drawOpening(w, o) {
      const horiz = Math.abs(w.start[1] - w.end[1]) < 1e-6; const t = w.thickness / 2;
      const [cx, cy] = o.center; const hw = o.width / 2;
      const [a0, a1, c] = horiz ? [cx - hw, cx + hw, cy] : [cy - hw, cy + hw, cx];
      const pt = horiz ? (s, n) => [s, c + n] : (s, n) => [c + n, s];
      // cut the wall, then jambs
      { const q0 = P(...pt(a0, -t - 0.06)), q1 = P(...pt(a1, t + 0.06)); rect(q0[0], q0[1], q1[0], q1[1], { fill: PAPER, w: 0 }); }
      for (const s of [a0, a1]) lineF([pt(s, -t), pt(s, t)], 2.2);
      const insideSign = inRooms(...pt((a0 + a1) / 2, t + 0.4)) ? 1 : -1;
      const k = o.kind;
      if (k === 'window') {
        for (const n of [-t, t]) lineF([pt(a0, n), pt(a1, n)], 1);
        lineF([pt(a0, -0.03), pt(a1, -0.03)], 1); lineF([pt(a0, 0.03), pt(a1, 0.03)], 1);
        const tag = winTags.length < 26 ? String.fromCharCode(65 + winTags.length) : `A${winTags.length - 25}`;
        winTags.push([tag, o]);
        const [tx, ty] = P(...pt((a0 + a1) / 2, -insideSign * (t + 1.1)));
        hexagon(tx, ty, 0.48 * S, tag);
        return;
      }
      if (k === 'slider') {
        const m = (a0 + a1) / 2;
        lineF([pt(a0, -0.07), pt(m + 0.15, -0.07)], 2); lineF([pt(m - 0.15, 0.07), pt(a1, 0.07)], 2);
        for (const n of [-t, t]) lineF([pt(a0, n), pt(a1, n)], 0.8);
      } else if (k === 'pocket') {
        // leaf drawn half open; its part hidden in the wall cavity dashed
        const [p0, p1] = horiz ? [o.pocket[0][0], o.pocket[1][0]] : [o.pocket[0][1], o.pocket[1][1]];
        const c0 = Math.min(p0, p1), c1 = Math.max(p0, p1);
        const jamb = (c0 + c1) / 2 < (a0 + a1) / 2 ? a0 : a1;
        lineF([pt(jamb, 0), pt((a0 + a1) / 2, 0)], 2);
        dashedF(pt(c0, 0), pt(c1, 0), 1.2, 0.35, 0.2);
      } else if (k === 'garage') {
        lineF([pt(a0, 0), pt(a1, 0)], 1.4);
        const depth = (o.height || 7) + 0.5;
        for (const s of [a0, a1]) dashedF(pt(s, insideSign * t), pt(s, insideSign * (t + depth)), 1);
        dashedF(pt(a0, insideSign * (t + depth)), pt(a1, insideSign * (t + depth)), 1);
        dashedF(pt(a0, insideSign * (t + 0.6)), pt(a1, insideSign * (t + 0.6)), 1);
      } else if (k === 'door') {
        const [sx, sy] = o.swingDirection; const wd = o.width;
        const hx = o.hingePoint[0] + sx * t, hy = o.hingePoint[1] + sy * t;   // hinge at the wall face on the swing side
        const tip = [hx + sx * wd, hy + sy * wd];
        const far = horiz
          ? [Math.abs(o.hingePoint[0] - a0) < Math.abs(o.hingePoint[0] - a1) ? a1 : a0, hy]
          : [hx, Math.abs(o.hingePoint[1] - a0) < Math.abs(o.hingePoint[1] - a1) ? a1 : a0];
        lineF([[hx, hy], tip], 2);
        const h = P(hx, hy), a = P(...tip), b = P(...far); const r = wd * S;
        const ux = b[0] - h[0], uy = b[1] - h[1]; const ul = Math.hypot(ux, uy) || 1;
        const e = [h[0] + ux / ul * r, h[1] + uy / ul * r];
        const cross = (a[0] - h[0]) * (e[1] - h[1]) - (a[1] - h[1]) * (e[0] - h[0]);
        out.push(`<path d="M${n2(a[0])},${n2(a[1])} A${n2(r)},${n2(r)} 0 0 ${cross > 0 ? 1 : 0} ${n2(e[0])},${n2(e[1])}" fill="none" stroke="${INK}" stroke-width="1"/>`);
      } else return;
      const num = doorTags.length + 1; doorTags.push([num, o]);
      let side = k === 'door' && (horiz ? o.swingDirection[1] : o.swingDirection[0]) > 0 ? -1 : 1;
      if (k !== 'door') side = (w.exterior || w.garage) ? -insideSign : 1;
      const [tx, ty] = P(...pt((a0 + a1) / 2, side * (t + 0.9)));
      circle(tx, ty, 0.42 * S, 1.2); text(tx, ty, String(num), F.tag);
    }

    function hexagon(x, y, r, s) {
      polygon(Array.from({ length: 6 }, (_, i) => [x + r * Math.cos(Math.PI / 3 * i), y + r * Math.sin(Math.PI / 3 * i)]), 1.2, PAPER);
      text(x, y, s, F.tag);
    }

    function drawStair(st) {
      if (li !== (st.fromLevel ?? 0) && li !== (st.toLevel ?? 1)) return;
      const b = st.boundary; const by0 = Math.min(...b.map((p) => p[1])), by1 = Math.max(...b.map((p) => p[1]));
      const bx0 = Math.min(...b.map((p) => p[0])), bx1 = Math.max(...b.map((p) => p[0]));
      const up = li === (st.fromLevel ?? 0); const fl = st.flights; const cutFrac = 0.72;
      const dash = (a, c) => dashedF(a, c, 1, 0.3, 0.2);
      rectF(bx0, by0, bx1, by1, { w: 1 });
      if (fl.length === 2) {
        const f0 = fl[0].body; const lo = (f0[1] - by0) > 0.1;
        const [ly0, ly1] = lo ? [by0, f0[1]] : [f0[3], by1];
        const cs = [[bx0, ly0], [bx1, ly0], [bx1, ly1], [bx0, ly1], [bx0, ly0]];
        for (let i = 0; i < 4; i++) up ? dash(cs[i], cs[i + 1]) : lineF([cs[i], cs[i + 1]], 1);
      }
      fl.forEach((f, i) => {
        const [x0, y0, x1, y1] = f.body; const n = f.treads + 1;
        const landLow = (y0 - by0) > 0.1;
        const towardsLow = i === 0 ? landLow : !landLow;   // flight 1 runs toward the landing, flight 2 away
        for (let j = 0; j <= n; j++) {
          const y = y0 + (y1 - y0) * j / n;
          const frac = towardsLow ? (y1 - y) / (y1 - y0) : (y - y0) / (y1 - y0);
          if (up && (i > 0 || frac > cutFrac)) dash([x0, y], [x1, y]); else lineF([[x0, y], [x1, y]], 1);
        }
        for (const x of [x0, x1]) (up && i > 0) ? dash([x, y0], [x, y1]) : lineF([[x, y0], [x, y1]], 1.2);
        if (up && i === 0) {
          const yc = towardsLow ? (y1 - (y1 - y0) * cutFrac) : (y0 + (y1 - y0) * cutFrac);
          const mx = (x0 + x1) / 2;
          lineF([[x0, yc - 0.35], [mx - 0.25, yc - 0.1], [mx, yc + 0.35], [mx + 0.05, yc - 0.35], [mx + 0.3, yc + 0.1], [x1, yc + 0.35]], 1.4);
        }
      });
      // arrow on the walking line
      const f0 = fl[0].body; const landLow = (f0[1] - by0) > 0.1; const mx = (f0[0] + f0[2]) / 2;
      const [ys, ye] = landLow ? [f0[3] - 0.4, f0[1] + 0.4] : [f0[1] + 0.4, f0[3] - 0.4];
      let q = [[mx, ys], [mx, ye]];
      if (fl.length === 2) {
        const f1 = fl[1].body; const mx2 = (f1[0] + f1[2]) / 2; const ly = landLow ? (by0 + f0[1]) / 2 : (f0[3] + by1) / 2;
        q = [[mx, ys], [mx, ly], [mx2, ly], [mx2, landLow ? f1[3] - 0.4 : f1[1] + 0.4]];
      }
      if (up) { const cutY = landLow ? (f0[3] - (f0[3] - f0[1]) * cutFrac) : (f0[1] + (f0[3] - f0[1]) * cutFrac); q = [[mx, ys], [mx, cutY + (landLow ? 0.45 : -0.45)]]; }
      else q = q.slice().reverse();
      lineF(q, 1.2);
      const [ax, ay] = q[q.length - 2], [bx, by] = q[q.length - 1]; const ang = Math.atan2(by - ay, bx - ax);
      for (const s of [-1, 1]) { const a2 = ang + Math.PI + s * 25 * Math.PI / 180; lineF([[bx, by], [bx + 0.6 * Math.cos(a2), by + 0.6 * Math.sin(a2)]], 1.2); }
      const [sx, sy] = q[0]; const sp = P(sx, sy); circle(sp[0], sp[1], 3, 0, INK);
      const lp = P(sx, sy + (landLow && up ? -0.55 : 0.55)); text(lp[0], lp[1], `${up ? 'UP' : 'DN'} ${st.risers ?? ''}R`, F.tag, { halo: 2 });
      if (!up) for (const g of st.guards || []) {
        if (g.level != null && g.level !== li) continue;
        for (const off of [-0.08, 0.08]) {
          if (g.axis === 'v') lineF([[g.at + off, g.from], [g.at + off, g.to]], 1);
          else lineF([[g.from, g.at + off], [g.to, g.at + off]], 1);
        }
      }
    }

    function dimensions() {
      const ext = L.walls.filter((w) => w.exterior || w.garage);
      if (!ext.length) return;
      const rects = ext.map((w) => wallRect(w));
      const fx0 = Math.min(...rects.map((r) => r[0])), fx1 = Math.max(...rects.map((r) => r[2]));
      const fy0 = Math.min(...rects.map((r) => r[1])), fy1 = Math.max(...rects.map((r) => r[3]));
      const all = [...L.rooms.flatMap((r) => r.boundary), ...(L.porches || []).flatMap((p) => p.boundary)];
      const ex0 = Math.min(...all.map((q) => q[0]), fx0), ex1 = Math.max(...all.map((q) => q[0]), fx1);
      const ey0 = Math.min(...all.map((q) => q[1]), fy0), ey1 = Math.max(...all.map((q) => q[1]), fy1);
      const H = ext.filter((w) => Math.abs(w.start[1] - w.end[1]) < 1e-6), V = ext.filter((w) => Math.abs(w.start[0] - w.end[0]) < 1e-6);
      const lo = (w, i) => Math.min(w.start[i], w.end[i]), hi = (w, i) => Math.max(w.start[i], w.end[i]);
      for (const side of ['front', 'back', 'left', 'right']) {
        const along = side === 'front' || side === 'back' ? 0 : 1; const across = 1 - along;
        const ws = along === 0 ? H : V; const pick = side === 'front' || side === 'left' ? Math.min : Math.max;
        const facing = (s) => { const c = ws.filter((w) => lo(w, along) - 1e-6 <= s && s <= hi(w, along) + 1e-6).map((w) => w.start[across]); return c.length ? pick(...c) : null; };
        const faceLo = along === 0 ? fx0 : fy0, faceHi = along === 0 ? fx1 : fy1;
        const wallPts = new Set([faceLo, faceHi]);
        for (const w of ws) for (const s of [lo(w, along), hi(w, along)]) {
          const f = facing(s); if (f != null && Math.abs(f - w.start[across]) < 1e-6 && faceLo + 0.6 < s && s < faceHi - 0.6) wallPts.add(s);
        }
        for (const w of L.walls) {
          if (ext.includes(w)) continue;
          if (!(Math.abs(w.start[along] - w.end[along]) < 1e-6)) continue;
          const s = w.start[along]; const f = facing(s); if (f == null) continue;
          for (const e of [w.start[across], w.end[across]]) if (Math.abs(e - f) < 0.6) wallPts.add(s);
        }
        const openPts = new Set([faceLo, faceHi]); const wid = new Set(ws.map((w) => w.id));
        for (const o of L.openings) {
          if (!wid.has(o.wall)) continue; const w = walls[o.wall]; const s = o.center[along]; const f = facing(s);
          if (f != null && Math.abs(f - w.start[across]) < 1e-6) openPts.add(s);
        }
        const srt = (st) => [...st].sort((a, b) => a - b);
        let tiers = [srt(openPts), srt(wallPts), [faceLo, faceHi]];
        if (tiers[0].length <= 2) tiers = tiers.slice(1);
        const edge = { front: ey0, back: ey1, left: ex0, right: ex1 }[side]; const sgn = side === 'front' || side === 'left' ? -1 : 1;
        tiers.forEach((tp, ti) => dimString(tp, edge + sgn * (DIM0 + ti * DIMSTEP), along, sgn, edge));
      }
    }

    function dimString(tp, off, along, sgn, edge) {
      const q = (s, n) => along === 0 ? P(s, n) : P(n, s);
      line([q(tp[0] - 0.25, off), q(tp[tp.length - 1] + 0.25, off)], 0.9);
      for (const s of tp) {
        line([q(s, edge + sgn * 0.6), q(s, off + sgn * 0.3)], 0.7);   // extension line
        const t = 0.22;   // 45 degree tick
        lineF(along === 0 ? [[s - t, off - t], [s + t, off + t]] : [[off - t, s - t], [off + t, s + t]], 2.2);
      }
      for (let i = 0; i + 1 < tp.length; i++) {
        const len = tp[i + 1] - tp[i]; if (len < 0.05) continue;
        const txt = ftin(len); const mid = (tp[i] + tp[i + 1]) / 2;
        const fits = textW(txt, ...F.dim) + 6 < len * S;
        const p = q(mid, off);
        if (along === 0) {
          const y = p[1] - (fits ? 0.38 * S : 0.95 * S);
          if (!fits) line([p, [p[0], y + 0.25 * S]], 0.6);
          text(p[0], y, txt, F.dim, { halo: 2 });
        } else text(p[0] - (fits ? 0.38 * S : 0.95 * S), p[1], txt, F.dim, { rotate: -90, halo: 2 });
      }
    }

    function sheetFurniture() {
      const m = 14; const px = SHEET_W - PANEL;
      rect(m, m, SHEET_W - m, SHEET_H - m, { w: 3 });
      line([[px, m], [px, SHEET_H - m]], 2);
      const name = (L.name || `Level ${li + 1}`).toUpperCase();
      text(m + 30, m + 20, `${name} PLAN`, F.sheet, { anchor: 'la' });
      // graphic scale and north arrow under the drawing
      const gy = TOP + (Y1 - Y0) * S + 30, gx = m + 40; const seg = [0, 2, 4, 8, 16];
      for (let i = 0; i + 1 < seg.length; i++) rect(gx + seg[i] * S, gy, gx + seg[i + 1] * S, gy + 0.35 * S, { fill: i % 2 === 0 ? INK : PAPER, w: 1 });
      for (const s of seg) text(gx + s * S, gy + 0.9 * S, String(s), F.small);
      text(gx + 18 * S, gy + 0.2 * S, 'GRAPHIC SCALE IN FEET', F.note, { anchor: 'lm' });
      const nx = gx + 32 * S, ny = gy + 0.2 * S, R = 0.9 * S; const a = (north || 0) * Math.PI / 180;
      const rot = (u, v) => [nx + u * Math.cos(a) - v * Math.sin(a), ny + u * Math.sin(a) + v * Math.cos(a)];
      circle(nx, ny, R, 1.4, 'none');
      polygon([rot(0, -R * 1.3), rot(-R * 0.45, R * 0.55), rot(0, R * 0.2)], 1, INK);
      polygon([rot(0, -R * 1.3), rot(R * 0.45, R * 0.55), rot(0, R * 0.2)], 1, PAPER);
      const nl = rot(0, -R * 1.75); text(nl[0], nl[1], 'N', F.tag);
      text(nx + R * 2, ny, north != null ? 'TRUE NORTH' : 'PLAN NORTH (set true north from the site)', F.note, { anchor: 'lm' });
      // right panel: schedules, legend, notes
      const x = px + 24; let y = m + 24; const rowh = 19; const right = SHEET_W - m - 20;
      const heading = (s) => { text(x, y, s, F.room, { anchor: 'la' }); y += 30; };
      const row = (cells, widths, bold) => { let cx = x; cells.forEach((c, i) => { text(cx, y, String(c), bold ? F.tag : F.small, { anchor: 'la' }); cx += widths[i]; }); y += rowh; };
      heading('DOOR SCHEDULE (SEE A-501)');
      const dw = [44, 120, 110, 200];
      row(['NO.', 'SIZE (W x H)', 'TYPE', 'ROOM'], dw, true); line([[x, y - 4], [right, y - 4]], 1);
      for (const [num, o] of doorTags) {
        const w = walls[o.wall] || {}; const ext = w.exterior || w.garage;
        let typ = { garage: 'OVERHEAD', slider: 'SLIDING GLASS', pocket: 'POCKET' }[o.kind] || (ext ? 'EXT. SWING' : 'SWING');
        if (o.kind === 'door' && o.room === 'Entry' && ext) typ = 'EXT. ENTRY';
        if (o.rating) typ = 'S.C. SELF-CLOSE';
        row([num, `${ftin(o.width)} x ${ftin(o.height || 6.667)}`, typ, o.room || ''], dw);
      }
      y += 16; heading('WINDOW SCHEDULE');
      const ww = [44, 120, 70, 70, 200];
      row(['TAG', 'SIZE (W x H)', 'SILL', 'HEAD', 'ROOM / NOTE'], ww, true); line([[x, y - 4], [right, y - 4]], 1);
      for (const [tag, o] of winTags) {
        const note = (o.room || '') + (o.tempered ? ', TEMPERED' : '') + (o.egress ? ', EGRESS' : '');
        row([tag, `${ftin(o.width)} x ${ftin(o.height || 4)}`, ftin(o.sill ?? 3), ftin(o.head ?? 8), note], ww);
      }
      y += 16; heading('LEGEND');
      const leg = (draw, s) => { draw(x + 16, y + 9); text(x + 44, y + 9, s, F.small, { anchor: 'lm' }); y += 26; };
      leg((a, b) => rect(a - 12, b - 6, a + 12, b + 6, { fill: POCHE_EXT, w: 1 }), 'EXTERIOR / GARAGE WALL');
      leg((a, b) => rect(a - 12, b - 4, a + 12, b + 4, { fill: POCHE_INT, w: 1 }), 'INTERIOR WALL');
      leg((a, b) => { circle(a, b, 10); text(a, b, '1', F.tag); }, 'DOOR TAG, SEE DOOR SCHEDULE');
      leg((a, b) => hexagon(a, b, 11, 'A'), 'WINDOW TAG, SEE WINDOW SCHEDULE');
      leg((a, b) => { circle(a, b, 11); text(a, b, 'SD', F.small); }, 'SMOKE ALARM, HARDWIRED, INTERCONNECTED');
      leg((a, b) => { circle(a, b, 11); text(a, b, 'CO', F.small); }, 'CARBON MONOXIDE ALARM');
      leg((a, b) => { rect(a - 11, b - 11, a + 11, b + 11, { fill: PAPER }); text(a, b, 'EF', F.small); }, 'EXHAUST FAN, DUCTED TO OUTSIDE');
      leg((a, b) => line([[a - 12, b], [a + 12, b]], 1, { dash: '4 3' }), 'ABOVE THE CUT PLANE (UPPER CABINETS, STAIR)');
      y += 8; heading('NOTES');
      const notes = ['1. EXTERIOR DIMENSIONS RUN TO THE OUTSIDE FACE OF', '   WALL AT THE ENDS, AND TO WALL AND OPENING', '   CENTERLINES BETWEEN.',
        '2. ROOM SIZES ARE INSIDE CLEAR DIMENSIONS.', '3. CODE BASIS: 2023 ORSC. VERIFY ALL DIMENSIONS', '   IN THE FIELD.', '4. GENERATED DESIGN. NOT FOR CONSTRUCTION UNTIL', '   REVIEWED BY A LICENSED DESIGNER.'];
      if (hasGarage) notes.push('5. GARAGE TO HOUSE DOOR: 1 3/8 IN SOLID CORE,', '   SELF-CLOSING, SELF-LATCHING. 5/8 IN GYPSUM ON', '   THE GARAGE SIDE OF WALLS TO THE HOUSE.',
        '6. GARAGE SLAB 4 IN BELOW THE FLOOR, SLOPED 1/8 IN', '   PER FT TO THE OVERHEAD DOOR.');
      for (const s of notes) { out.push(`<text x="${x}" y="${y}" font-size="11" dominant-baseline="hanging" fill="${INK}" xml:space="preserve">${esc(s)}</text>`); y += 17; }
    }

    function titleBlock(number, area) {
      const m = 14; const px = SHEET_W - PANEL; const x = px + 24; const tb = SHEET_H - m - 190;
      line([[px, tb], [SHEET_W - m, tb]], 2);
      let ty = tb + 14; const name = (L.name || `Level ${li + 1}`).toUpperCase();
      for (const [s, f] of [['CW3DESIGN PLAN STUDIO', F.room], [title, F.note], [`${name} PLAN`, F.note],
        [`LEVEL AREA (HEATED): ${Math.round(area).toLocaleString('en-US')} SF`, F.note], [`DATE: ${date}`, F.note]]) { text(x, ty, s, f, { anchor: 'la' }); ty += 25; }
      rect(SHEET_W - m - 130, tb + 14, SHEET_W - m - 16, tb + 120, { w: 1.5 });
      text(SHEET_W - m - 73, tb + 40, 'SHEET', F.small);
      text(SHEET_W - m - 73, tb + 80, number, F.sheet);
    }
  });

  // Then the roof plan, the elevations and the building section, all from one model of the house;
  // the site plan, drawn from the same roofs, goes in front of the floor plans as A-001.
  if (levels.length) {
    const scene = elevationScene(plan);
    sheets.unshift(sitePlanSheet(plan, { title, date, scene }));
    sheets.push(roofPlanSheet(plan, { title, date, scene, number: `A-${101 + levels.length}` }));
    sheets.push(...elevationSheets(plan, { title, date, scene }));
    sheets.push(sectionSheet(plan, { title, date, scene }));
    sheets.push(...interiorSheets(plan, { title, date }));
    const sch = scheduleSheet(plan, { title, date }); if (sch) sheets.push(sch);
  }

  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)} drafting sheets</title>
<style>@page { size: landscape; margin: 0.25in; } body { margin: 0; background: #ddd; font-family: ${FONT}; }
.sheet { background: #fff; margin: 16px auto; max-width: 100%; page-break-after: always; break-after: page; }
.sheet svg { width: 100%; height: auto; display: block; } .hint { text-align: center; color: #444; padding: 8px; }
@media print { body { background: #fff; } .sheet { margin: 0; } .hint { display: none; } }</style></head><body>
<p class="hint">${esc(title)}: ${sheets.length} sheet${sheets.length === 1 ? '' : 's'}. Use Print, then Save as PDF, for one sheet a page.</p>
${sheets.map((s) => `<div class="sheet">${s.svg}</div>`).join('\n')}
</body></html>`;
  return { sheets, html };
}

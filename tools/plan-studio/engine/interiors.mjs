// Interior elevations of the kitchen and the baths, the A-400 sheets of the human drafting set.
//
//   interiorViews(plan2) -> [{ num, sheet, li, room, side, len, height, items, opens, returns, ... }]
//   interiorSheets(plan2, { title, date }) -> [{ number: 'A-401', name, svg }]
//   interiorMarks(plan2) -> { [li]: [{ room, sheet, views: [{ side, num }] }] }
//
// Each view looks at one wall of a kitchen or bath from inside the room, as standing in it: u runs
// along the wall from the viewer's left, v up from the finish floor. A wall gets a view when it holds
// casework, an appliance or a fixture. Objects on the wall are drawn face on; objects on the walls to
// either side that run into this one are drawn in profile at the ends. Doors and windows in the wall
// carry the door number and window letter of the floor plan.
//
// Heights (feet above the finish floor). CHOSEN, from common practice and FR 4 (NKBA):
//   kitchen: toe kick 4 in, base cabinets 34 1/2 in with a 1 1/2 in top (counter at 36 in), uppers
//   18 in above the counter and 42 in tall (4'-6" to 8'-0"), a cabinet over the fridge from 6'-0",
//   an under-cabinet hood 30 in over the cooktop (5'-6"), a full backsplash to the uppers.
//   baths: vanity top at 34 in (36 in for a double vanity), mirror 3'-8" to 6'-8", tub apron 20 in,
//   tub surround tile to 7'-0", shower tile to 8'-0", shower curb 4 in, shower head 6'-8".
// Code: counter receptacles so no point on the wall line is over 24 in from one (IRC E3901.4.1), a
// space between a range, fridge or sink counted on its own (E3901.4.4); a receptacle within 36 in of
// each basin (E3901.6); nonabsorbent wall finish to 6 ft over a tub with a shower and in a shower
// (R307.2); safety glazing in tub and shower enclosures (R308.4.5).

import { sheetFrame, wrapSvg } from './sections.mjs';

const INK = '#141414';
const PAPER = '#ffffff';
const GRAY = '#9a9a9a';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n2 = (v) => Math.round(v * 100) / 100;
const IN = (x) => x / 12;

export function ftin(v) {
  const h = Math.round(v * 24); const ft = Math.floor(h / 24); const rem = h - ft * 24;
  const inch = Math.floor(rem / 2); const half = rem % 2;
  return `${ft}'-${inch}${half ? ' 1/2' : ''}"`;
}

export const H = {
  toe: IN(4), base: IN(34.5), counter: 3, upperBot: 4.5, upperTop: 8, fridge: IN(70), fridgeCab: 6,
  hoodBot: 5.5, hoodTop: 6, vanity: IN(34), vanity2: 3, mirrorBot: IN(44), mirrorTop: IN(80),
  tub: IN(20), tubTile: 7, showerTile: 8, curb: IN(4), head: IN(80), tubValve: IN(34), showerValve: 4,
  door: 6.833, outlet: IN(42), bathOutlet: IN(40), base6: IN(5.5),
};
const S = 36;                    // pixels per foot in a view
const ROOMS = new Set(['kitchen', 'bath', 'pbath']);
const KIT = new Set(['counter', 'sink', 'dishwasher', 'range', 'fridge']);
const BATH = new Set(['vanity', 'vanity2', 'toilet', 'tub', 'shower']);
const NORMAL = { back: [0, 1], front: [0, -1], left: [-1, 0], right: [1, 0] };
const SIDE_NAME = { back: 'BACK WALL', front: 'FRONT WALL', left: 'LEFT WALL', right: 'RIGHT WALL' };

const bbox = (pts) => ({ x0: Math.min(...pts.map((p) => p[0])), x1: Math.max(...pts.map((p) => p[0])), y0: Math.min(...pts.map((p) => p[1])), y1: Math.max(...pts.map((p) => p[1])) });

/** The four walls of a room, each with the frame of a viewer standing in the room facing it. */
function roomWalls(r) {
  const b = bbox(r.boundary);
  const wall = (side) => {
    const [nx, ny] = NORMAL[side]; const R = [ny, -nx];
    const line = side === 'back' ? { axis: 'h', at: b.y1 } : side === 'front' ? { axis: 'h', at: b.y0 } : side === 'left' ? { axis: 'v', at: b.x0 } : { axis: 'v', at: b.x1 };
    const ends = line.axis === 'h' ? [[b.x0, line.at], [b.x1, line.at]] : [[line.at, b.y0], [line.at, b.y1]];
    const O = ends[0][0] * R[0] + ends[0][1] * R[1] <= ends[1][0] * R[0] + ends[1][1] * R[1] ? ends[0] : ends[1];
    const u = (x, y) => (x - O[0]) * R[0] + (y - O[1]) * R[1];
    const dist = (x, y) => line.axis === 'h' ? Math.abs(y - line.at) : Math.abs(x - line.at);
    return { side, ...line, len: line.axis === 'h' ? b.x1 - b.x0 : b.y1 - b.y0, u, dist };
  };
  return ['back', 'right', 'front', 'left'].map(wall);
}

const span = (W, body) => { const [x0, y0, x1, y1] = body; const us = [W.u(x0, y0), W.u(x1, y0), W.u(x0, y1), W.u(x1, y1)]; return [Math.min(...us), Math.max(...us)]; };
const onWall = (o, W) => o.wall && o.wall.axis === W.axis && Math.abs(o.wall.at - W.at) < 1e-3;
const touches = (o, W) => { const [x0, y0, x1, y1] = o.body; return W.axis === 'h' ? Math.min(Math.abs(y0 - W.at), Math.abs(y1 - W.at)) < 0.05 : Math.min(Math.abs(x0 - W.at), Math.abs(x1 - W.at)) < 0.05; };

/** Door numbers and window letters as the floor plan sheets give them, per level. */
export function openingTags(L) {
  const tags = new Map(); let d = 0, w = 0;
  for (const o of L.openings || []) {
    if (o.kind === 'window') { tags.set(o.id, w < 26 ? String.fromCharCode(65 + w) : `A${w - 25}`); w++; }
    else if (['door', 'slider', 'pocket', 'garage'].includes(o.kind)) tags.set(o.id, String(++d));
  }
  return tags;
}

/** Counter receptacles on one wall: split at a range, fridge or sink; every point within 2 ft of one. */
function counterOutlets(items) {
  const pts = []; let seg = null;
  const flush = () => { if (seg && seg[1] - seg[0] >= 1 - 1e-6) { const n = Math.ceil((seg[1] - seg[0]) / 4 - 1e-9); for (let i = 0; i < n; i++) pts.push(seg[0] + (i + 0.5) * (seg[1] - seg[0]) / n); } seg = null; };
  for (const it of [...items].sort((a, b) => a.u0 - b.u0)) {
    if (it.kind === 'counter' || it.kind === 'dishwasher') {
      if (seg && Math.abs(it.u0 - seg[1]) < 0.05) seg[1] = it.u1; else { flush(); seg = [it.u0, it.u1]; }
    } else flush();
  }
  flush();
  return pts;
}

export function interiorViews(plan) {
  const views = [];
  (plan.levels || []).forEach((L, li) => {
    const tags = openingTags(L);
    const ceiling = L.wallHeight || 9;
    for (const r of L.rooms) {
      if (!ROOMS.has(r.type)) continue;
      const objs = (L.objects || []).filter((o) => o.room === r.name);
      for (const W of roomWalls(r)) {
        const items = objs.filter((o) => onWall(o, W) && (KIT.has(o.kind) || BATH.has(o.kind)))
          .map((o) => { const [u0, u1] = span(W, o.body); return { kind: o.kind, id: o.id, u0, u1 }; });
        if (!items.length) continue;
        const returns = objs.filter((o) => !onWall(o, W) && touches(o, W) && (KIT.has(o.kind) || BATH.has(o.kind) || o.kind === 'wcWall'))
          .map((o) => { const [u0, u1] = span(W, o.body); return { kind: o.kind, id: o.id, u0: Math.max(0, u0), u1: Math.min(W.len, u1) }; })
          .filter((o) => o.u1 - o.u0 > 0.05);
        const opens = (L.openings || []).filter((o) => W.dist(...o.center) < 0.3)
          .map((o) => { const c = W.u(...o.center); return { kind: o.kind, id: o.id, tag: tags.get(o.id), u0: c - o.width / 2, u1: c + o.width / 2, sill: o.kind === 'window' ? o.sill ?? 3 : 0, head: o.kind === 'window' ? o.head ?? 8 : o.height || H.door, tempered: !!o.tempered };
          })
          .filter((o) => o.u1 > 0.05 && o.u0 < W.len - 0.05);
        const kitchen = r.type === 'kitchen';
        const outlets = kitchen ? counterOutlets(items).map((u) => ({ u, v: H.outlet })) : [];
        if (!kitchen) for (const it of items.filter((q) => q.kind === 'vanity' || q.kind === 'vanity2')) {
          const u = it.u1 - 0.35 < W.len - 0.3 ? it.u1 - 0.35 : it.u0 + 0.35;
          outlets.push({ u, v: (it.kind === 'vanity2' ? H.vanity2 : H.vanity) + IN(6) });
        }
        views.push({ li, level: L.name, room: r.name, type: r.type, side: W.side, len: W.len, height: ceiling, items, returns, opens, outlets, kitchen });
      }
    }
  });
  // Number the views in order, kitchen first on each level, then the baths; six to a sheet.
  views.sort((a, b) => a.li - b.li || (b.kitchen - a.kitchen) || a.room.localeCompare(b.room));
  views.forEach((v, i) => { v.num = i + 1; v.sheet = `A-${401 + Math.floor(i / PER_SHEET)}`; });
  return views;
}
const PER_SHEET = 6;

export function interiorMarks(plan) {
  const marks = {};
  for (const v of interiorViews(plan)) {
    const m = ((marks[v.li] ||= []).find((q) => q.room === v.room)) || (marks[v.li].push({ room: v.room, sheet: v.sheet, views: [] }), marks[v.li].at(-1));
    m.views.push({ side: v.side, num: v.num, sheet: v.sheet });
  }
  return marks;
}

// ---------- drawing one view ----------
function drawView(v, ox, oy) {
  // ox, oy: sheet pixels of the view's floor at u = 0.
  const out = [];
  const X = (u) => ox + u * S, Y = (h) => oy - h * S;
  const rect = (u0, h0, u1, h1, o = {}) => out.push(`<rect x="${n2(X(Math.min(u0, u1)))}" y="${n2(Y(Math.max(h0, h1)))}" width="${n2(Math.abs(u1 - u0) * S)}" height="${n2(Math.abs(h1 - h0) * S)}" fill="${o.fill || 'none'}" stroke="${o.stroke || INK}" stroke-width="${o.w ?? 1.1}"${o.dash ? ` stroke-dasharray="${o.dash}"` : ''}/>`);
  const line = (u0, h0, u1, h1, w = 1, o = {}) => out.push(`<line x1="${n2(X(u0))}" y1="${n2(Y(h0))}" x2="${n2(X(u1))}" y2="${n2(Y(h1))}" stroke="${o.color || INK}" stroke-width="${w}"${o.dash ? ` stroke-dasharray="${o.dash}"` : ''}/>`);
  const text = (u, h, s, px = 11, o = {}) => {
    const base = `x="${n2(X(u))}" y="${n2(Y(h))}" font-size="${px}"${o.bold ? ' font-weight="bold"' : ''} text-anchor="${o.anchor || 'middle'}" dominant-baseline="central"${o.rotate ? ` transform="rotate(${o.rotate} ${n2(X(u))} ${n2(Y(h))})"` : ''}`;
    // the halo is its own white-stroked copy under the text, so it shows the same in every SVG viewer
    if (o.halo) out.push(`<text ${base} fill="${PAPER}" stroke="${PAPER}" stroke-width="4" stroke-linejoin="round">${esc(s)}</text>`);
    out.push(`<text ${base} fill="${INK}">${esc(s)}</text>`);
  };
  const tile = (u0, h0, u1, h1) => {
    rect(u0, h0, u1, h1, { fill: 'url(#tile)', w: 0.6 });
  };
  const doors = (u0, u1, h0, h1) => {          // cabinet doors about 18 in wide
    const n = Math.max(1, Math.round((u1 - u0) / 1.5));
    for (let i = 1; i < n; i++) line(u0 + (i * (u1 - u0)) / n, h0, u0 + (i * (u1 - u0)) / n, h1, 0.8);
  };
  const L = v.len, Hc = v.height;
  const heights = new Set([0, Hc]);
  const blocked = [];                           // spans of the wall face that hold something, for the base
  // Parts of [u0, u1] clear of the windows and their casings, for upper cabinets.
  const clearOfWindows = (u0, u1) => {
    let parts = [[u0, u1]];
    for (const o of v.opens) if (o.kind === 'window' && o.sill < H.upperTop) {
      const a = o.u0 - IN(5.5), b = o.u1 + IN(5.5);
      parts = parts.flatMap(([p, q]) => (b <= p || a >= q) ? [[p, q]] : [[p, Math.min(q, a)], [Math.max(p, b), q]].filter(([x, y]) => y - x > 1e-6));
    }
    return parts.filter(([p, q]) => q - p >= 0.75);
  };

  // backsplash and tile first, under everything
  if (v.kitchen) {
    const runs = v.items.filter((it) => ['counter', 'sink', 'dishwasher', 'range'].includes(it.kind));
    for (const it of runs) tile(it.u0, H.counter, it.u1, H.upperBot);
    if (runs.length) heights.add(H.upperBot);
  }
  for (const it of [...v.items, ...v.returns]) {
    if (it.kind === 'tub') { tile(it.u0, H.tub, it.u1, H.tubTile); heights.add(H.tubTile); }
    if (it.kind === 'shower') { tile(it.u0, 0, it.u1, H.showerTile); heights.add(H.showerTile); }
  }

  // ---- objects on the wall, face on ----
  for (const it of v.items) {
    const { u0, u1 } = it; const w = u1 - u0; const c = (u0 + u1) / 2;
    blocked.push([u0, u1]);
    const base = (top = H.base) => { rect(u0, H.toe, u1, top, { fill: PAPER }); line(u0 + IN(3), 0, u1 - IN(3), 0, 1); line(u0 + IN(3), 0, u0 + IN(3), H.toe, 0.8); line(u1 - IN(3), 0, u1 - IN(3), H.toe, 0.8); };
    const top = () => rect(u0, H.base, u1, H.counter, { fill: '#e6e6e6' });
    const upper = (h0 = H.upperBot) => { for (const [p, q] of clearOfWindows(u0, u1)) { rect(p, h0, q, H.upperTop, { fill: PAPER }); doors(p, q, h0, H.upperTop); heights.add(h0); heights.add(H.upperTop); } };
    switch (it.kind) {
      case 'counter':
        base(); line(u0, H.base - IN(6), u1, H.base - IN(6), 0.8); doors(u0, u1, H.toe, H.base - IN(6)); top(); upper(); heights.add(H.counter);
        if (w >= 1.2) text(c, (H.toe + H.base) / 2 - 0.2, 'BASE', 9);
        break;
      case 'sink':
        base(); line(u0, H.base - IN(6), u1, H.base - IN(6), 0.8); doors(u0, u1, H.toe, H.base - IN(6)); top(); upper(); heights.add(H.counter);
        rect(c - 1, H.counter - IN(9), c + 1, H.counter, { dash: '5 3', w: 0.8 });                 // bowl below the top, hidden
        out.push(`<path d="M${n2(X(c))},${n2(Y(H.counter))} L${n2(X(c))},${n2(Y(H.counter + 1.05))} Q${n2(X(c))},${n2(Y(H.counter + 1.25))} ${n2(X(c + 0.35))},${n2(Y(H.counter + 1.2))} L${n2(X(c + 0.4))},${n2(Y(H.counter + 0.95))}" fill="none" stroke="${INK}" stroke-width="1.4"/>`);
        text(c, (H.toe + H.base) / 2 - 0.2, 'SINK BASE', 9);
        break;
      case 'dishwasher':
        rect(u0, H.toe, u1, H.base, { fill: PAPER }); line(u0, H.base - IN(4), u1, H.base - IN(4), 0.8); top(); upper(); heights.add(H.counter);
        text(c, (H.toe + H.base) / 2, 'DW', 10, { bold: true });
        break;
      case 'range':
        rect(u0, 0, u1, H.counter, { fill: PAPER, w: 1.3 });
        rect(u0 + IN(3), IN(6), u1 - IN(3), H.counter - IN(8), { w: 0.9 });
        rect(u0 + IN(6), IN(14), u1 - IN(6), H.counter - IN(14), { w: 0.6 });
        for (let i = 0; i < 4; i++) out.push(`<circle cx="${n2(X(u0 + (i + 1) * w / 5))}" cy="${n2(Y(H.counter - IN(3)))}" r="3" fill="none" stroke="${INK}" stroke-width="0.8"/>`);
        out.push(`<polygon points="${n2(X(u0 - IN(1)))},${n2(Y(H.hoodBot))} ${n2(X(u1 + IN(1)))},${n2(Y(H.hoodBot))} ${n2(X(u1 - IN(1)))},${n2(Y(H.hoodTop))} ${n2(X(u0 + IN(1)))},${n2(Y(H.hoodTop))}" fill="${PAPER}" stroke="${INK}" stroke-width="1.1"/>`);
        text(c, (H.hoodBot + H.hoodTop) / 2, 'HOOD', 9, { bold: true });
        for (const [p, q] of clearOfWindows(u0, u1)) { rect(p, H.hoodTop, q, H.upperTop, { fill: PAPER }); doors(p, q, H.hoodTop, H.upperTop); heights.add(H.upperTop); }
        heights.add(H.counter); heights.add(H.hoodBot);
        text(c, IN(10), `${Math.round(w * 12)}" RANGE`, 9);
        break;
      case 'fridge':
        rect(u0, 0, u1, H.fridge, { fill: PAPER, w: 1.3 });
        line(u0, 2.25, u1, 2.25, 0.9); line(c, 2.25, c, H.fridge, 0.9);
        line(c - IN(2), 3, c - IN(2), 5, 2); line(c + IN(2), 3, c + IN(2), 5, 2); line(u0 + IN(6), 1.95, u1 - IN(6), 1.95, 2);
        rect(u0, H.fridgeCab, u1, H.upperTop, { fill: PAPER }); doors(u0, u1, H.fridgeCab, H.upperTop);
        text(c, 1.1, `REF. ${Math.round(w * 12)}"`, 9, { bold: true });
        heights.add(H.fridgeCab); heights.add(H.upperTop);
        break;
      case 'vanity': case 'vanity2': {
        const vt = it.kind === 'vanity2' ? H.vanity2 : H.vanity;
        rect(u0, H.toe, u1, vt - IN(1.5), { fill: PAPER }); line(u0 + IN(3), 0, u1 - IN(3), 0, 1);
        line(u0 + IN(3), 0, u0 + IN(3), H.toe, 0.8); line(u1 - IN(3), 0, u1 - IN(3), H.toe, 0.8);
        doors(u0, u1, H.toe, vt - IN(1.5)); rect(u0, vt - IN(1.5), u1, vt, { fill: '#e6e6e6' });
        rect(u0, vt, u1, vt + IN(4), { w: 0.8 });                                   // backsplash
        const basins = it.kind === 'vanity2' ? [u0 + w / 4, u0 + 3 * w / 4] : [c];
        for (const b of basins) {
          rect(b - IN(9), vt - IN(6), b + IN(9), vt, { dash: '5 3', w: 0.8 });
          out.push(`<path d="M${n2(X(b))},${n2(Y(vt))} L${n2(X(b))},${n2(Y(vt + IN(8)))} L${n2(X(b + IN(5)))},${n2(Y(vt + IN(8)))}" fill="none" stroke="${INK}" stroke-width="1.3"/>`);
        }
        const mw = it.kind === 'vanity2' ? w - IN(8) : Math.min(w - IN(8), IN(24));
        // The mirror keeps clear of a window over the vanity; the widest clear part holds it.
        const mp = clearOfWindows(c - mw / 2, c + mw / 2).sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0];
        if (mp && mp[1] - mp[0] >= 1.25) {
          const [m0, m1] = mp; const mc = (m0 + m1) / 2;
          rect(m0, H.mirrorBot, m1, H.mirrorTop, { fill: '#f3f3f3' });
          line(m0 + IN(4), H.mirrorTop - IN(4), m0 + IN(10), H.mirrorTop - IN(10), 0.6, { color: GRAY });
          text(mc, (H.mirrorBot + H.mirrorTop) / 2, 'MIRROR', 9);
          rect(m0 + IN(2), H.mirrorTop + IN(3), m1 - IN(2), H.mirrorTop + IN(8), { w: 0.9 });
          text(mc, H.mirrorTop + IN(14), 'LIGHT', 8);
          heights.add(H.mirrorBot); heights.add(H.mirrorTop);
        } else text(c, H.mirrorBot + 0.4, 'NO MIRROR: WINDOW OVER THE VANITY', 8, { halo: true });
        text(c, (H.toe + vt) / 2 - 0.2, it.kind === 'vanity2' ? 'DOUBLE VANITY' : 'VANITY', 9);
        heights.add(vt);
        break;
      }
      case 'toilet': {
        out.push(`<path d="M${n2(X(c - IN(5)))},${n2(Y(0))} L${n2(X(c + IN(5)))},${n2(Y(0))} L${n2(X(c + IN(7)))},${n2(Y(IN(14)))} L${n2(X(c - IN(7)))},${n2(Y(IN(14)))} Z" fill="${PAPER}" stroke="${INK}" stroke-width="1.1"/>`);
        rect(c - IN(8), IN(14), c + IN(8), IN(16), { fill: PAPER });                // seat
        rect(c - IN(9), IN(16), c + IN(9), IN(29), { fill: PAPER });                // tank
        rect(c - IN(9.5), IN(29), c + IN(9.5), IN(30.5), { fill: PAPER });          // lid
        line(c - IN(7), IN(26), c - IN(4), IN(26), 2);                                // lever
        text(c, IN(22), 'WC', 9, { bold: true });
        line(c, -IN(3), c, IN(32), 0.5, { dash: '8 3 2 3', color: GRAY });            // centerline
        break;
      }
      case 'tub': {
        rect(u0, 0, u1, H.tub, { fill: PAPER, w: 1.3 }); line(u0, H.tub - IN(2), u1, H.tub - IN(2), 0.7);
        const ve = u0 + 0.75;                                                        // plumbing end, to suit
        line(ve, H.tub + IN(2), ve, H.tub + IN(4), 2); line(ve, H.tub + IN(4), ve + IN(5), H.tub + IN(4), 2);
        out.push(`<circle cx="${n2(X(ve))}" cy="${n2(Y(H.tubValve))}" r="7" fill="${PAPER}" stroke="${INK}" stroke-width="1"/>`);
        line(ve, H.head, ve + IN(6), H.head - IN(3), 2);
        line(u0, H.head - IN(2), u1, H.head - IN(2), 0.8, { dash: '6 4' });
        text(c, H.tub / 2, 'TUB', 10, { bold: true });
        text(c, H.head + IN(4), 'CURTAIN ROD', 8, { halo: true });
        heights.add(H.tub); heights.add(H.head);
        break;
      }
      case 'shower': {
        rect(u0, 0, u1, H.curb, { fill: PAPER, w: 1.2 });
        out.push(`<circle cx="${n2(X(c))}" cy="${n2(Y(H.showerValve))}" r="7" fill="${PAPER}" stroke="${INK}" stroke-width="1"/>`);
        line(c, H.head + IN(4), c, H.head, 1.5); line(c, H.head, c + IN(5), H.head - IN(3), 2.5);
        rect(c - IN(6), 3.5 + IN(18), c + IN(6), 3.5 + IN(30), { w: 0.9, fill: PAPER });   // niche
        text(c, 3.5 + IN(24), 'NICHE', 7);
        rect(u0 + IN(1), H.curb, u1 - IN(1), H.head, { w: 0.9, dash: '10 3 2 3' });          // glass, in front
        text(c, 1.2, 'SHOWER', 10, { bold: true, halo: true });
        text(c, 0.75, 'TEMPERED GLASS', 8, { halo: true });
        heights.add(H.curb); heights.add(H.head);
        break;
      }
      default: break;
    }
  }

  // ---- objects on the side walls, in profile at the ends ----
  for (const it of v.returns) {
    const { u0, u1 } = it;
    const k = it.kind;
    if (k === 'wcWall') { rect(u0, 0, u1, Hc, { fill: '#969696', w: 1.4 }); continue; }
    if (k === 'counter' || k === 'sink' || k === 'dishwasher') {
      rect(u0, H.toe, u1, H.base, { fill: PAPER, w: 1.3 }); rect(u0, H.base, u1, H.counter, { fill: '#e6e6e6', w: 1.3 });
      const back = (u0 < L / 2) ? u0 : u1; const fr = back === u0 ? u1 : u0;   // the cabinet's back is on the corner
      line(fr - (fr > back ? IN(3) : -IN(3)), 0, fr - (fr > back ? IN(3) : -IN(3)), H.toe, 0.8);
      const ud = back + (fr > back ? 1 : -1);                                    // uppers 12 in deep
      rect(back, H.upperBot, ud, H.upperTop, { fill: PAPER, w: 1.3 });
    } else if (k === 'range') rect(u0, 0, u1, H.counter, { fill: PAPER, w: 1.3 });
    else if (k === 'fridge') rect(u0, 0, u1, H.fridge, { fill: PAPER, w: 1.3 });
    else if (k === 'vanity' || k === 'vanity2') rect(u0, H.toe, u1, k === 'vanity2' ? H.vanity2 : H.vanity, { fill: PAPER, w: 1.3 });
    else if (k === 'tub') { rect(u0, 0, u1, H.tub, { fill: PAPER, w: 1.3 }); tile(u0, H.tub, u1, H.tubTile); heights.add(H.tubTile); }
    else if (k === 'shower') {
      rect(u0, 0, u1, H.curb, { fill: PAPER, w: 1.2 });
      const g = (u0 < L / 2) ? u1 : u0;                                          // glass at the open side
      line(g, H.curb, g, H.head, 2, { color: '#5a5a5a' });
    } else if (k === 'toilet') {
      const back = (u0 < L / 2) ? u0 : u1; const s = back === u0 ? 1 : -1;
      out.push(`<path d="M${n2(X(back + s * IN(9)))},${n2(Y(0))} L${n2(X(back + s * IN(20)))},${n2(Y(0))} L${n2(X(back + s * IN(28)))},${n2(Y(IN(15)))} L${n2(X(back + s * IN(7)))},${n2(Y(IN(15)))} Z" fill="${PAPER}" stroke="${INK}" stroke-width="1"/>`);
      rect(back, IN(15), back + s * IN(8), IN(30), { fill: PAPER });
    }
    blocked.push([u0, u1]);
  }

  // ---- doors and windows ----
  for (const o of v.opens) {
    const u0 = Math.max(o.u0, 0), u1 = Math.min(o.u1, L); const c = (u0 + u1) / 2; const cs = IN(3.5);
    if (o.kind === 'window') {
      rect(u0 - cs, o.sill - IN(1), u1 + cs, o.head + cs, { fill: PAPER, w: 1 });
      rect(u0, o.sill, u1, o.head, { fill: '#f5f8fa', w: 1.3 });
      rect(u0 + IN(2), o.sill + IN(2), u1 - IN(2), o.head - IN(2), { w: 0.7 });
      if (u1 - u0 >= 3.5) line(c, o.sill + IN(2), c, o.head - IN(2), 0.9);
      out.push(`<polygon points="${[0, 1, 2, 3, 4, 5].map((i) => { const a = Math.PI / 3 * i; return `${n2(X(c) + 11 * Math.cos(a))},${n2(Y(o.head + 0.75) + 11 * Math.sin(a))}`; }).join(' ')}" fill="${PAPER}" stroke="${INK}" stroke-width="1.1"/>`);
      text(c, o.head + 0.75, o.tag || '', 10, { bold: true });
      if (o.tempered) text(c, o.sill + 0.35, 'TEMPERED', 8, { halo: true });
      heights.add(o.sill); heights.add(o.head);
    } else {
      rect(u0 - cs, 0, u1 + cs, o.head + cs, { fill: PAPER, w: 1 });
      rect(u0, 0, u1, o.head, { fill: PAPER, w: 1.3 });
      if (o.kind === 'pocket') { rect(u0 + IN(1), 0, u1 - IN(1), o.head - IN(1), { w: 0.7 }); text(c, o.head / 2, 'POCKET', 8); }
      else if (o.kind === 'door') {
        rect(u0 + IN(1), 0, u1 - IN(1), o.head - IN(1), { w: 0.7 });
        out.push(`<polyline points="${n2(X(u0 + IN(1)))},${n2(Y(0))} ${n2(X(u1 - IN(1)))},${n2(Y(o.head / 2))} ${n2(X(u0 + IN(1)))},${n2(Y(o.head - IN(1)))}" fill="none" stroke="${GRAY}" stroke-width="0.7" stroke-dasharray="6 4"/>`);
        out.push(`<circle cx="${n2(X(u1 - IN(4)))}" cy="${n2(Y(3))}" r="2.5" fill="${INK}"/>`);
      } else text(c, o.head / 2, o.kind === 'slider' ? 'SLIDING GLASS DOOR' : 'OPENING', 8);
      out.push(`<circle cx="${n2(X(c))}" cy="${n2(Y(o.head + 0.6))}" r="10" fill="${PAPER}" stroke="${INK}" stroke-width="1.1"/>`);
      text(c, o.head + 0.6, o.tag || '', 10, { bold: true });
      heights.add(o.head);
      blocked.push([o.u0 - cs, o.u1 + cs]);
    }
  }

  // ---- base trim along the open wall, receptacles ----
  const free = []; { let s = 0; for (const [a, b] of blocked.map(([a, b]) => [Math.max(0, a), Math.min(L, b)]).sort((p, q) => p[0] - q[0])) { if (a > s + 0.05) free.push([s, a]); s = Math.max(s, b); } if (s < L - 0.05) free.push([s, L]); }
  for (const [a, b] of free) if (!v.items.some((it) => it.kind === 'shower' && it.u0 < b && a < it.u1)) line(a, H.base6, b, H.base6, 0.8);
  for (const p of v.outlets) {
    rect(p.u - IN(1.5), p.v - IN(2.25), p.u + IN(1.5), p.v + IN(2.25), { fill: PAPER, w: 0.9 });
    text(p.u, p.v + IN(6), 'GFCI', 7, { halo: true });
  }

  // ---- the wall itself: floor, ceiling and the cut walls at the ends ----
  rect(-0.25, -0.5, L + 0.25, 0, { fill: '#2d2d2d', w: 0 });
  rect(-0.25, Hc, L + 0.25, Hc + 0.5, { fill: '#2d2d2d', w: 0 });
  rect(-0.25, 0, 0, Hc, { fill: '#2d2d2d', w: 0 }); rect(L, 0, L + 0.25, Hc, { fill: '#2d2d2d', w: 0 });
  rect(0, 0, L, Hc, { w: 1.6 });

  // ---- dimensions: along the wall under it, heights on the right ----
  const ticks = new Set([0, L]);
  for (const it of v.items) { ticks.add(Math.max(0, it.u0)); ticks.add(Math.min(L, it.u1)); }
  for (const o of v.opens) { ticks.add(Math.max(0, o.u0)); ticks.add(Math.min(L, o.u1)); }
  const tk = [...ticks].map((t) => Math.round(t * 48) / 48).sort((a, b) => a - b).filter((t, i, a) => !i || t - a[i - 1] > 0.04);
  const dimRow = (pts, dy) => {
    const y = oy + dy;
    out.push(`<line x1="${n2(X(pts[0]))}" y1="${y}" x2="${n2(X(pts.at(-1)))}" y2="${y}" stroke="${INK}" stroke-width="0.8"/>`);
    for (const t of pts) out.push(`<line x1="${n2(X(t) - 4)}" y1="${y + 4}" x2="${n2(X(t) + 4)}" y2="${y - 4}" stroke="${INK}" stroke-width="1.3"/><line x1="${n2(X(t))}" y1="${y - 7}" x2="${n2(X(t))}" y2="${y + 7}" stroke="${INK}" stroke-width="0.6"/>`);
    for (let i = 0; i + 1 < pts.length; i++) { const d = pts[i + 1] - pts[i]; if (d * S >= 34) out.push(`<text x="${n2(X((pts[i] + pts[i + 1]) / 2))}" y="${y - 6}" font-size="10" text-anchor="middle" fill="${INK}">${ftin(d)}</text>`); }
  };
  dimRow(tk, 34);
  dimRow([0, L], 58);
  const hs = [...heights].filter((h) => h >= 0 && h <= Hc + 1e-6).map((h) => Math.round(h * 48) / 48).sort((a, b) => a - b).filter((t, i, a) => !i || t - a[i - 1] > 0.04);
  { const x = X(L) + 34;
    out.push(`<line x1="${x}" y1="${n2(Y(0))}" x2="${x}" y2="${n2(Y(Hc))}" stroke="${INK}" stroke-width="0.8"/>`);
    for (const h of hs) out.push(`<line x1="${x - 4}" y1="${n2(Y(h) + 4)}" x2="${x + 4}" y2="${n2(Y(h) - 4)}" stroke="${INK}" stroke-width="1.3"/><line x1="${x - 7}" y1="${n2(Y(h))}" x2="${x + 7}" y2="${n2(Y(h))}" stroke="${INK}" stroke-width="0.6"/>`);
    for (let i = 0; i + 1 < hs.length; i++) { const d = hs[i + 1] - hs[i]; if (d * S >= 30) out.push(`<text x="${x + 6}" y="${n2(Y((hs[i] + hs[i + 1]) / 2))}" font-size="10" text-anchor="middle" fill="${INK}" transform="rotate(-90 ${x + 6} ${n2(Y((hs[i] + hs[i + 1]) / 2))})" dy="-4">${ftin(d)}</text>`); }
    // heights above the floor as a list at the far right
    let ly = Y(Hc) + 4;
    out.push(`<text x="${x + 22}" y="${n2(ly)}" font-size="9" font-weight="bold" fill="${INK}" dominant-baseline="hanging">A.F.F.</text>`); ly += 13;
    for (const h of hs.slice(1).reverse()) { out.push(`<text x="${x + 22}" y="${n2(ly)}" font-size="9" fill="${INK}" dominant-baseline="hanging">${ftin(h)}</text>`); ly += 12; }
  }

  // ---- view title ----
  { const ty = oy + 96; const cx = ox + 22;
    out.push(`<circle cx="${cx}" cy="${ty}" r="20" fill="${PAPER}" stroke="${INK}" stroke-width="1.4"/><line x1="${cx - 20}" y1="${ty}" x2="${cx + 20}" y2="${ty}" stroke="${INK}" stroke-width="1"/>`);
    out.push(`<text x="${cx}" y="${ty - 9}" font-size="13" font-weight="bold" text-anchor="middle" dominant-baseline="central" fill="${INK}">${v.num}</text><text x="${cx}" y="${ty + 10}" font-size="9" text-anchor="middle" dominant-baseline="central" fill="${INK}">${v.sheet}</text>`);
    out.push(`<text x="${cx + 32}" y="${ty - 6}" font-size="16" font-weight="bold" fill="${INK}">${esc(`${v.room.toUpperCase()}: ${SIDE_NAME[v.side]}`)}</text>`);
    out.push(`<line x1="${cx + 32}" y1="${ty + 1}" x2="${n2(Math.max(cx + 260, X(L)))}" y2="${ty + 1}" stroke="${INK}" stroke-width="1.6"/>`);
    out.push(`<text x="${cx + 32}" y="${ty + 16}" font-size="10" fill="${INK}">${esc(`${v.level.toUpperCase()}, CEILING ${ftin(Hc)}`)}</text>`);
  }
  return out;
}

const VIEW_PAD_X = 140, VIEW_PAD_Y = 170;
const viewW = (v) => Math.max(v.len * S + VIEW_PAD_X, 430);
const viewH = (v) => v.height * S + VIEW_PAD_Y + 40;

export function interiorSheets(plan, opts = {}) {
  const views = interiorViews(plan);
  if (!views.length) return [];
  const bySheet = new Map();
  for (const v of views) { if (!bySheet.has(v.sheet)) bySheet.set(v.sheet, []); bySheet.get(v.sheet).push(v); }
  const sheets = [];
  const defs = `<defs><pattern id="tile" width="${S / 2}" height="${S / 2}" patternUnits="userSpaceOnUse"><rect width="${S / 2}" height="${S / 2}" fill="#fbfbfb"/><path d="M0,0 L${S / 2},0 M0,0 L0,${S / 2}" stroke="#c4c4c4" stroke-width="0.7"/></pattern></defs>`;
  for (const [number, vs] of bySheet) {
    const out = [];
    const AREA_W = 2000, PANEL = 560, M0 = 60, TOP = 130;
    // flow the views in rows across the drawing area
    let x = M0, y = TOP, rowH = 0; const placed = [];
    for (const v of vs) {
      const w = viewW(v), h = viewH(v);
      if (x > M0 && x + w > AREA_W) { x = M0; y += rowH; rowH = 0; }
      placed.push([v, x + 40, y + 30 + v.height * S]);
      x += w; rowH = Math.max(rowH, h);
    }
    const W = AREA_W + PANEL, Hs = Math.max(y + rowH + 40, 1300);
    for (const [v, ox, oy] of placed) out.push(...drawView(v, ox, oy));
    const rooms = [...new Set(vs.map((v) => v.room))];
    const notes = [
      '1. HEIGHTS ARE ABOVE THE FINISH FLOOR (A.F.F.).',
      '   SCALE 36 PX = 1 FT ON SCREEN; PRINT TO FIT.',
      '2. KITCHEN: BASE CABINETS 34 1/2 IN, 1 1/2 IN TOP,',
      '   COUNTER AT 36 IN; 4 IN TOE KICK. UPPERS 42 IN',
      '   TALL, 18 IN ABOVE THE COUNTER, 12 IN DEEP.',
      '   FULL TILE BACKSPLASH TO THE UPPERS (CHOSEN).',
      '3. RANGE HOOD DUCTED TO OUTSIDE, 100 CFM MIN',
      '   (IRC M1505.4); OVER 400 CFM NEEDS MAKEUP',
      '   AIR (IRC M1503.6). HOOD 30 IN OVER THE COOKTOP',
      '   OR PER THE HOOD MAKER.',
      '4. COUNTER RECEPTACLES: GFCI; NO POINT ALONG THE',
      '   WALL LINE OVER 24 IN FROM ONE (IRC E3901.4.1).',
      '   SPACES SPLIT BY A RANGE, FRIDGE OR SINK COUNT',
      '   ON THEIR OWN (E3901.4.4). GFCI (E3902).',
      '5. BATHS: A GFCI RECEPTACLE WITHIN 36 IN OF EACH',
      '   BASIN (IRC E3901.6).',
      '6. TUB WITH SHOWER AND SHOWER WALLS: TILE OR',
      '   OTHER NONABSORBENT FINISH TO 6 FT MIN',
      '   (IRC R307.2); DRAWN TO 7 FT AT THE TUB AND',
      '   8 FT IN THE SHOWER.',
      '7. GLASS IN TUB AND SHOWER ENCLOSURES AND WALLS',
      '   IS SAFETY GLAZING (IRC R308.4.5).',
      '8. SHOWER AND TUB VALVES: PRESSURE BALANCE OR',
      '   THERMOSTATIC, 120 F MAX (IRC P2708.4).',
      '9. 2X BLOCKING IN THE WALLS AT THE TOILET, TUB',
      '   AND SHOWER FOR GRAB BARS LATER (CHOSEN).',
      '10. VERIFY APPLIANCE AND FIXTURE SIZES AND',
      '   ROUGH-INS WITH THE MAKER\'S DATA.',
      '11. GENERATED DESIGN. NOT FOR CONSTRUCTION UNTIL',
      '   REVIEWED BY A LICENSED DESIGNER.',
      '',
      'LEGEND',
      '   CIRCLE: DOOR NUMBER, SEE THE FLOOR PLAN',
      '   HEXAGON: WINDOW LETTER, SEE THE FLOOR PLAN',
      '   GRID: TILE   DASHED: BELOW THE TOP OR BEHIND',
      '   GLASS   GRAY BAND: WALL CUT AT THE ROOM ENDS',
    ];
    out.push(`<text x="${M0}" y="${TOP - 30}" font-size="12" fill="${INK}">${esc(`VIEWS ${vs[0].num} TO ${vs.at(-1).num}: ${rooms.join(', ').toUpperCase()}. ELEVATION MARKS ON THE FLOOR PLANS POINT AT EACH WALL.`)}</text>`);
    sheetFrame(out, W, Hs, 'INTERIOR ELEVATIONS', 'NOTES', notes,
      ['CW3DESIGN PLAN STUDIO', opts.title || 'Floor plan', 'INTERIOR ELEVATIONS', rooms.join(', ').slice(0, 44), `DATE: ${opts.date || new Date().toISOString().slice(0, 10)}`], number);
    sheets.push({ number, name: 'Interior elevations', svg: wrapSvg(W, Hs, out, defs), views: vs.map((v) => v.num) });
  }
  return sheets;
}

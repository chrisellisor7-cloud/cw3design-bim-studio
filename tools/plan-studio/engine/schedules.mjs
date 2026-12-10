// Whole-house door and window schedules, sheet A-501.
//
// The floor plan sheets carry a short schedule per level. This sheet lists every door and window in
// the house on one page, in the order and with the tags the floor plans use (doors numbered and
// windows lettered per level), with what a builder orders and inspects:
//   doors: size, type, construction, hardware and the code notes that apply (fire separation at the
//     garage, IRC R302.5.1; landings, R311.3; the egress door, R311.2; safety glazing, R308.4.1);
//   windows: size, sill and head, operation, glazing, and for sleeping rooms the emergency escape
//     opening worked out (IRC R310.2: 5.7 sf net clear, 5.0 sf at grade floor; 24 in clear high,
//     20 in clear wide, sill 44 in max), and window opening control devices on upper floors where
//     the sill is under 24 in (R312.2.1);
//   natural light and ventilation for each habitable room (R303.1: glazing 8 % of the floor area,
//     openable 4 %; the code allows artificial light and mechanical ventilation instead, so a
//     shortfall is flagged, not failed).
// Operation and construction are chosen by room type and marked CHOSEN in the notes.

import { sheetFrame, wrapSvg } from './sections.mjs';
import { openingTags, ftin } from './interiors.mjs';
import { GLASS_SHARE as GLASS } from './openings.mjs'; // glass share of a window's rough opening (CHOSEN)

const INK = '#141414';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const r1 = (v) => Math.round(v * 10) / 10;

const SLEEP = new Set(['bed', 'primary']);
const BATHS = new Set(['bath', 'pbath']);
const HABITABLE = new Set(['bed', 'primary', 'living', 'dining', 'kitchen', 'office', 'bonus', 'family', 'den']);
const FRAME = 4 / 12;          // window frame and sash, both sides together, for net clear (CHOSEN)

/** Net clear opening of a window by its operation (ft, ft, sf). */
function clearOpening(o, op) {
  const w = o.width - FRAME, h = (o.height ?? 4) - FRAME;
  if (op === 'CASEMENT') return { w, h, a: w * h };
  if (op === 'SINGLE HUNG') return { w, h: h / 2, a: w * h / 2 };
  if (op === 'SLIDER') return { w: w / 2, h, a: w * h / 2 };
  if (op === 'AWNING') return { w, h: h * 0.6, a: w * h * 0.6 };
  return { w: 0, h: 0, a: 0 };
}

function egressCheck(o, op, atGrade) {
  const c = clearOpening(o, op); const sill = o.sill ?? 3;
  const need = atGrade ? 5.0 : 5.7;
  const fails = [];
  if (c.a + 1e-6 < need) fails.push(`NET ${r1(c.a)} SF < ${need}`);
  if (c.h + 1e-6 < 2) fails.push('CLEAR H < 24 IN');
  if (c.w + 1e-6 < 20 / 12) fails.push('CLEAR W < 20 IN');
  if (sill > 44 / 12 + 1e-6) fails.push('SILL > 44 IN');
  return { ...c, ok: !fails.length, fails };
}

/** Every door and window of the house with what the schedule sheet prints. */
export function houseSchedule(plan) {
  const doors = [], windows = [], light = [], flags = [];
  (plan.levels || []).forEach((L, li) => {
    const tags = openingTags(L);
    const walls = Object.fromEntries((L.walls || []).map((w) => [w.id, w]));
    const roomType = Object.fromEntries((L.rooms || []).map((r) => [r.name, r.type]));
    const level = L.name || `Level ${li + 1}`;
    const atGrade = li === 0 && (L.elevation ?? 0) < 1;
    // windows: pick the operation, then the egress window of each sleeping room
    const wins = (L.openings || []).filter((o) => o.kind === 'window');
    const op = new Map();
    for (const o of wins) {
      const t = roomType[o.room];
      let k = 'SINGLE HUNG';
      if (BATHS.has(t)) k = 'AWNING';
      else if (SLEEP.has(t) && egressCheck(o, 'CASEMENT', atGrade).ok) k = 'CASEMENT';
      else if (t === 'kitchen') k = 'CASEMENT';
      else if (o.width >= 4 && (o.height ?? 4) <= 4.5) k = 'SLIDER';
      op.set(o.id, k);
    }
    const egressOf = new Map();
    for (const r of L.rooms || []) {
      if (!SLEEP.has(r.type)) continue;
      const cands = wins.filter((o) => o.room === r.name).map((o) => ({ o, e: egressCheck(o, op.get(o.id), atGrade) }));
      const best = cands.filter((c) => c.e.ok).sort((a, b) => b.e.a - a.e.a)[0];
      if (best) egressOf.set(best.o.id, best.e);
      else flags.push(`${r.name.toUpperCase()} (${level.toUpperCase()}): NO WINDOW MEETS EMERGENCY ESCAPE (IRC R310)`);
    }
    for (const o of L.openings || []) {
      const tag = tags.get(o.id); if (!tag) continue;
      const w = walls[o.wall] || {}; const ext = !!(w.exterior || w.garage); const t = roomType[o.room];
      if (o.kind === 'window') {
        const k = op.get(o.id); const notes = [];
        const e = egressOf.get(o.id);
        if (e) notes.push(`EGRESS: ${ftin(e.w)} x ${ftin(e.h)} CLEAR, ${r1(e.a)} SF`);
        if (o.tempered) notes.push(BATHS.has(t) ? 'TEMPERED, OBSCURE (R308.4.5)' : 'TEMPERED (R308.4)');
        else if (BATHS.has(t)) notes.push('OBSCURE');
        if (li > 0 && (o.sill ?? 3) < 2 - 1e-6 && k !== 'FIXED') notes.push('WOCD (R312.2.1)');
        windows.push({ level, li, tag, id: o.id, room: o.room || '', width: o.width, height: o.height ?? 4, sill: o.sill ?? 3, head: o.head ?? 8, op: k, tempered: !!o.tempered, egress: !!e, notes });
        continue;
      }
      let type, build, hw; const notes = [];
      if (o.kind === 'garage') { type = 'OVERHEAD SECTIONAL'; build = 'INSUL. STEEL'; hw = 'OPENER, AUTO-REVERSE (UL 325)'; }
      else if (o.kind === 'slider') { type = 'SLIDING GLASS'; build = 'VINYL, LOW-E'; hw = 'MORTISE LOCK, FOOT BOLT'; notes.push('TEMPERED (R308.4.1)'); }
      else if (o.kind === 'pocket') { type = 'POCKET'; build = 'HOLLOW CORE'; hw = BATHS.has(t) || SLEEP.has(t) ? 'POCKET PRIVACY' : 'POCKET PULL'; }
      else if (o.rating) { type = 'SWING'; build = '1 3/8 IN SOLID CORE'; hw = 'ENTRY SET, DEADBOLT, SELF-CLOSING HINGES'; notes.push('GARAGE SEPARATION (R302.5.1)'); }
      else if (ext) {
        type = o.room === 'Entry' ? 'EXT. ENTRY' : 'EXT. SWING'; build = 'INSUL. FIBERGLASS'; hw = 'ENTRY SET, DEADBOLT';
        if (o.tempered || o.lite) notes.push('GLASS LITE, TEMPERED (R308.4.1)');
        if (o.room === 'Entry') notes.push(`EGRESS DOOR, ${Math.round((o.width - 1.75 / 12 - 0.75 / 12) * 12)} IN CLEAR (R311.2)`);
      } else {
        type = 'SWING'; build = o.core === 'solid' ? 'SOLID CORE' : 'HOLLOW CORE';
        hw = BATHS.has(t) || SLEEP.has(t) ? 'PRIVACY' : 'PASSAGE';
        if (o.core === 'solid' && t === 'laundry') notes.push('SOLID CORE FOR SOUND (CHOSEN)');
      }
      if ((ext || o.rating) && o.kind !== 'garage') notes.push('LANDING EACH SIDE (R311.3)');
      if (o.stepDownIn) notes.push(`STEP DOWN ${r1(o.stepDownIn)} IN`);
      doors.push({ level, li, tag, id: o.id, room: o.room || '', width: o.width, height: o.height ?? 6.833, type, build, hw, notes });
    }
    // light and ventilation per habitable room
    for (const r of L.rooms || []) {
      if (!HABITABLE.has(r.type)) continue;
      let glass = 0, open = 0;
      for (const o of L.openings || []) {
        if (o.room !== r.name) continue;
        if (o.kind === 'window') { const g = o.width * (o.height ?? 4) * GLASS; glass += g; open += clearOpening(o, op.get(o.id)).a; }
        else if (o.kind === 'slider') { const g = o.width * (o.height ?? 6.833) * GLASS; glass += g; open += g / 2; }
      }
      const area = r.area ?? 0;
      const okL = glass + 1e-6 >= 0.08 * area, okV = open + 1e-6 >= 0.04 * area;
      light.push({ level, room: r.name, area, glass, open, okL, okV });
      if (!okL || !okV) flags.push(`${r.name.toUpperCase()}: ${!okL ? 'GLAZING UNDER 8 %' : ''}${!okL && !okV ? ', ' : ''}${!okV ? 'OPENABLE UNDER 4 %' : ''}; ARTIFICIAL LIGHT AND MECHANICAL VENTILATION REQUIRED (R303.1 EXC.)`);
    }
  });
  return { doors, windows, light, flags };
}

// ---------- drawing ----------
const ROW = 21;

function table(out, x, y, title, heads, widths, rows) {
  out.push(`<text x="${x}" y="${y}" font-size="19" font-weight="bold" dominant-baseline="hanging" fill="${INK}">${esc(title)}</text>`);
  y += 34;
  const total = widths.reduce((a, b) => a + b, 0);
  let cx = x;
  heads.forEach((h, i) => { out.push(`<text x="${cx + 4}" y="${y}" font-size="11" font-weight="bold" dominant-baseline="hanging" fill="${INK}">${esc(h)}</text>`); cx += widths[i]; });
  y += 18;
  out.push(`<line x1="${x}" y1="${y}" x2="${x + total}" y2="${y}" stroke="${INK}" stroke-width="1.5"/>`);
  let prevLevel = null;
  for (const row of rows) {
    if (row.level !== prevLevel && prevLevel !== null) out.push(`<line x1="${x}" y1="${y + 2}" x2="${x + total}" y2="${y + 2}" stroke="${INK}" stroke-width="1"/>`);
    prevLevel = row.level;
    cx = x; y += 6;
    row.cells.forEach((c, i) => {
      out.push(`<text x="${cx + 4}" y="${y}" font-size="11"${row.bold?.[i] ? ' font-weight="bold"' : ''} dominant-baseline="hanging" fill="${INK}">${esc(c)}</text>`);
      cx += widths[i];
    });
    y += ROW - 6;
  }
  out.push(`<line x1="${x}" y1="${y + 3}" x2="${x + total}" y2="${y + 3}" stroke="${INK}" stroke-width="1.5"/>`);
  // column rules
  cx = x;
  for (const w of widths.slice(0, -1)) { cx += w; out.push(`<line x1="${cx}" y1="${y - rows.length * ROW - 18}" x2="${cx}" y2="${y + 3}" stroke="#bdbdbd" stroke-width="0.7"/>`); }
  return y + 40;
}

export function scheduleSheet(plan, opts = {}) {
  const s = houseSchedule(plan);
  if (!s.doors.length && !s.windows.length) return null;
  const out = []; const AREA_W = 2000, PANEL = 560, X = 60;
  let y = 110;
  y = table(out, X, y, 'DOOR SCHEDULE', ['LEVEL', 'NO.', 'ROOM', 'SIZE (W x H)', 'TYPE', 'CONSTRUCTION', 'HARDWARE', 'NOTES'],
    [130, 50, 170, 130, 170, 170, 300, 800],
    s.doors.map((d) => ({ level: d.level, cells: [d.level.toUpperCase(), d.tag, d.room.toUpperCase(), `${ftin(d.width)} x ${ftin(d.height)}`, d.type, d.build, d.hw, d.notes.join('; ')], bold: [false, true] })));
  y = table(out, X, y, 'WINDOW SCHEDULE', ['LEVEL', 'TAG', 'ROOM', 'SIZE (W x H)', 'SILL', 'HEAD', 'OPERATION', 'NOTES'],
    [130, 50, 170, 130, 80, 80, 130, 1150],
    s.windows.map((w) => ({ level: w.level, cells: [w.level.toUpperCase(), w.tag, w.room.toUpperCase(), `${ftin(w.width)} x ${ftin(w.height)}`, ftin(w.sill), ftin(w.head), w.op, w.notes.join('; ')], bold: [false, true] })));
  const yLight = y;
  y = table(out, X, y, 'NATURAL LIGHT AND VENTILATION (IRC R303.1)', ['LEVEL', 'ROOM', 'FLOOR', 'GLAZING', '8 % NEEDED', 'OPENABLE', '4 % NEEDED', 'RESULT'],
    [130, 170, 90, 90, 100, 100, 100, 160],
    s.light.map((l) => ({ level: l.level, cells: [l.level.toUpperCase(), l.room.toUpperCase(), `${Math.round(l.area)} SF`, `${r1(l.glass)} SF`, `${r1(0.08 * l.area)} SF`, `${r1(l.open)} SF`, `${r1(0.04 * l.area)} SF`, l.okL && l.okV ? 'OK' : 'SEE NOTE 9'] })));
  // totals beside the light table
  const tx = X + 1040; let ty = yLight;
  const glazing = s.windows.reduce((a, w) => a + w.width * w.height, 0) + s.doors.filter((d) => d.type === 'SLIDING GLASS').reduce((a, d) => a + d.width * d.height, 0);
  const heated = (plan.levels || []).reduce((a, L) => a + (L.rooms || []).filter((r) => r.type !== 'garage').reduce((b, r) => b + (r.area || 0), 0), 0);
  const lines = [
    'TOTALS', '',
    `DOORS: ${s.doors.length}   WINDOWS: ${s.windows.length}`,
    `EGRESS WINDOWS: ${s.windows.filter((w) => w.egress).length}   TEMPERED: ${s.windows.filter((w) => w.tempered).length + s.doors.filter((d) => d.type === 'SLIDING GLASS').length}`,
    `FENESTRATION (ROUGH OPENING): ${Math.round(glazing)} SF`,
    `ROOM FLOOR AREA (NOT GARAGE): ${Math.round(heated)} SF`,
    `FENESTRATION / FLOOR: ${heated ? r1(100 * glazing / heated) : 0} %`,
  ];
  if (s.flags.length) lines.push('', 'FLAGS', ...s.flags);
  lines.forEach((l, i) => { out.push(`<text x="${tx}" y="${ty}" font-size="${i === 0 || l === 'FLAGS' ? 19 : 12}"${i === 0 || l === 'FLAGS' ? ' font-weight="bold"' : ''} dominant-baseline="hanging" fill="${INK}">${esc(l)}</text>`); ty += i === 0 || l === 'FLAGS' ? 34 : 20; });
  y = Math.max(y, ty + 30);
  const notes = [
    '1. DOOR NUMBERS AND WINDOW LETTERS MATCH THE',
    '   FLOOR PLANS AND START OVER ON EACH LEVEL.',
    '2. SIZES ARE NOMINAL DOOR AND WINDOW SIZES',
    '   (W x H). ROUGH OPENINGS PER THE MAKER.',
    '3. WINDOWS AND GLAZED DOORS: LOW-E, U-0.27 MAX',
    '   (CHOSEN; VERIFY WITH THE LOCAL ENERGY CODE).',
    '4. EMERGENCY ESCAPE: ONE OPENING PER SLEEPING',
    '   ROOM, 5.7 SF NET CLEAR (5.0 AT GRADE FLOOR),',
    '   24 IN CLEAR HIGH, 20 IN CLEAR WIDE, SILL 44 IN',
    '   MAX (IRC R310.2). NET CLEAR FIGURED WITH A',
    '   4 IN FRAME; CONFIRM WITH THE MAKER.',
    '5. UPPER FLOORS: OPERABLE WINDOWS WITH A SILL',
    '   UNDER 24 IN NEED AN OPENING CONTROL DEVICE',
    '   (IRC R312.2.1).',
    '6. SAFETY GLAZING: DOORS, BATH AND SHOWER',
    '   WALLS, AND GLASS NEAR DOORS (IRC R308.4).',
    '7. GARAGE TO HOUSE DOOR: 1 3/8 IN SOLID CORE,',
    '   SELF-CLOSING AND SELF-LATCHING (IRC R302.5.1).',
    '8. LANDING EACH SIDE OF EXTERIOR DOORS, 36 IN',
    '   DEEP MIN (IRC R311.3).',
    '9. LIGHT 8 % AND OPENABLE 4 % OF FLOOR AREA',
    '   (IRC R303.1); GLAZING FIGURED AT 80 % OF THE',
    '   WINDOW. A SHORT ROOM NEEDS ARTIFICIAL LIGHT',
    '   AND MECHANICAL VENTILATION.',
    '10. OPERATION, CONSTRUCTION AND HARDWARE ARE',
    '   CHOSEN BY ROOM: CASEMENT AT EGRESS AND THE',
    '   KITCHEN, AWNING AND OBSCURE GLASS IN BATHS,',
    '   PRIVACY SETS AT BATHS AND BEDROOMS.',
    '11. GENERATED DESIGN. NOT FOR CONSTRUCTION UNTIL',
    '   REVIEWED BY A LICENSED DESIGNER.',
  ];
  const W = AREA_W + PANEL, Hs = Math.max(y + 40, 1300);
  sheetFrame(out, W, Hs, 'DOOR AND WINDOW SCHEDULES', 'NOTES', notes,
    ['CW3DESIGN PLAN STUDIO', opts.title || 'Floor plan', 'DOOR AND WINDOW SCHEDULES', `${s.doors.length} DOORS, ${s.windows.length} WINDOWS`, `DATE: ${opts.date || new Date().toISOString().slice(0, 10)}`], 'A-501');
  return { number: 'A-501', name: 'Door and window schedules', svg: wrapSvg(W, Hs, out), schedule: s };
}

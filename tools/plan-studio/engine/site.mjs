// The site plan of a cw3-plan/2 plan, the first sheet of the human drafting set (A-001).
//
//   siteLayout(plan2, { scene }) -> { lot, assumed, house, drive, walk, setbacks, fits, areas }
//   sitePlanSheet(plan2, { title, date, scene }) -> { number: 'A-001', name, svg, layout }
//
// The site stays blank until the user enters it (model.mjs), so the lot comes from plan.site.lot when
// it is there: { width, depth, front, side, rear } in feet, the front on the street. Without it the
// sheet draws the smallest lot, in 5 ft steps, that fits the house inside placeholder setbacks
// (front 20 ft, sides 5 ft, rear 20 ft) and says plainly that the lot and setbacks are assumed.
//
// The house sits at the front setback, centered across the lot, seen from above as its roof plan,
// with the walls below dashed. Setbacks are measured to the outside face of the walls and porches.
// The driveway runs from the garage door to the curb; a side-loaded door gets a 24 ft turning apron
// first. The front walk, 4 ft wide, runs from the front porch (or the front door) to the sidewalk.

import { roofLines, sheetFrame, wrapSvg } from './sections.mjs';
import { elevationScene, ftin } from './elevations.mjs';
import { unionLoops } from './bim.mjs';

const INK = '#141414';
const PAPER = '#ffffff';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n2 = (v) => Math.round(v * 100) / 100;
const up5 = (v) => Math.ceil(v / 5 - 1e-9) * 5;
const PLACEHOLDER = { front: 20, side: 5, rear: 20 };
const WALK = 4;                // front walk width, ft
const SIDEWALK = 5, PLANTER = 4, CURB = 0.5, STREET = 14;
const APRON = 24;              // turning apron in front of a side-loaded garage door

function inside(pt, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const rect = (x0, y0, x1, y1) => [[Math.min(x0, x1), Math.min(y0, y1)], [Math.max(x0, x1), Math.min(y0, y1)], [Math.max(x0, x1), Math.max(y0, y1)], [Math.min(x0, x1), Math.max(y0, y1)]];
const loopsArea = (polys) => unionLoops(polys).reduce((s, l) => s + l.area, 0);
const clipY = (poly, y) => { const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]); return Math.max(...ys) <= y ? null : rect(Math.min(...xs), Math.max(Math.min(...ys), y), Math.max(...xs), Math.max(...ys)); };

export function siteLayout(plan, opts = {}) {
  const levels = plan.levels || [];
  const scene = opts.scene || elevationScene(plan);
  const extT = Math.max(0.375, ...levels.flatMap((lv) => lv.walls.filter((w) => w.exterior).map((w) => w.thickness))) / 2;
  // The house's outside faces: every level's rooms, grown by half the outside wall, and its porches.
  const pts = [];
  for (const lv of levels) {
    for (const r of lv.rooms) for (const [x, y] of r.boundary) pts.push([x, y]);
    for (const p of lv.porches || []) pts.push(...p.boundary.map((q) => [q[0], q[1]]));
  }
  const roomPts = levels.flatMap((lv) => lv.rooms.flatMap((r) => r.boundary));
  const hx0 = Math.min(Math.min(...roomPts.map((p) => p[0])) - extT, ...pts.map((p) => p[0]));
  const hx1 = Math.max(Math.max(...roomPts.map((p) => p[0])) + extT, ...pts.map((p) => p[0]));
  const hy0 = Math.min(Math.min(...roomPts.map((p) => p[1])) - extT, ...pts.map((p) => p[1]));
  const hy1 = Math.max(Math.max(...roomPts.map((p) => p[1])) + extT, ...pts.map((p) => p[1]));
  const given = plan.site && plan.site.lot && plan.site.lot.width > 0 && plan.site.lot.depth > 0 ? plan.site.lot : null;
  const sb = { front: given?.front ?? PLACEHOLDER.front, side: given?.side ?? PLACEHOLDER.side, rear: given?.rear ?? PLACEHOLDER.rear };
  const bw = hx1 - hx0, bd = hy1 - hy0;
  const width = given ? given.width : Math.max(50, up5(bw + 2 * sb.side));
  const depth = given ? given.depth : Math.max(100, up5(bd + sb.front + sb.rear));
  const cx = (hx0 + hx1) / 2;
  const lot = { x0: cx - width / 2, x1: cx + width / 2, y0: hy0 - sb.front, y1: hy0 - sb.front + depth, width, depth };
  const setbacks = { front: hy0 - lot.y0, rear: lot.y1 - hy1, left: hx0 - lot.x0, right: lot.x1 - hx1 };
  const fits = setbacks.front >= sb.front - 1e-6 && setbacks.rear >= sb.rear - 1e-6 && setbacks.left >= sb.side - 1e-6 && setbacks.right >= sb.side - 1e-6;

  // The street in front: sidewalk at the property line, then the planter strip and the curb.
  const curbY = lot.y0 - SIDEWALK - PLANTER;
  // Driveway, from the garage door to the curb.
  const L0 = levels[0];
  const drive = [];
  const gd = L0 ? L0.openings.find((o) => o.kind === 'garage') : null;
  if (gd) {
    const w = L0.walls.find((x) => x.id === gd.wall);
    const horiz = w ? Math.abs(w.start[1] - w.end[1]) < 1e-6 : true;
    const t = (w ? w.thickness : 0.5) / 2;
    const inRoom = (p) => L0.rooms.some((r) => inside(p, r.boundary));
    const dw = Math.max(10, gd.width + 2);
    if (horiz) {
      const out = inRoom([gd.center[0], gd.center[1] - 0.5]) ? 1 : -1;
      const face = gd.center[1] + out * t;
      if (out < 0) drive.push(rect(gd.center[0] - dw / 2, curbY, gd.center[0] + dw / 2, face));
      else { // a garage door facing the back: down the side of the house
        drive.push(rect(gd.center[0] - dw / 2, face, gd.center[0] + dw / 2, face + APRON));
        const sx = gd.center[0] < cx ? Math.max(lot.x0 + 1, hx0 - dw - 1) : Math.min(lot.x1 - 1 - dw, hx1 + 1);
        drive.push(rect(Math.min(sx, gd.center[0] - dw / 2), face + APRON - dw, Math.max(sx + dw, gd.center[0] + dw / 2), face + APRON));
        drive.push(rect(sx, curbY, sx + dw, face + APRON));
      }
    } else {
      const out = inRoom([gd.center[0] - 0.5, gd.center[1]]) ? 1 : -1;
      const face = gd.center[0] + out * t;
      const ax = face + out * APRON;
      drive.push(rect(face, gd.center[1] - dw / 2, ax, gd.center[1] + dw / 2));
      const sx = out > 0 ? ax - dw : ax;
      drive.push(rect(sx, curbY, sx + dw, gd.center[1] + dw / 2));
    }
  }
  // Front walk: from the front porch's front edge, or the front door, to the sidewalk.
  const walk = [];
  const porch = levels.flatMap((lv) => lv.porches || []).find((p) => p.kind === 'front');
  let wx = null, wy = null;
  if (porch) {
    const xs = porch.boundary.map((p) => p[0]), ys = porch.boundary.map((p) => p[1]);
    wx = (Math.min(...xs) + Math.max(...xs)) / 2; wy = Math.min(...ys);
  } else if (L0) {
    const door = L0.openings.find((o) => o.kind === 'door' && /entry|foyer|genkan/i.test(o.room || '') && L0.walls.find((w) => w.id === o.wall && w.exterior));
    if (door) { wx = door.center[0]; wy = door.center[1] - extT; }
  }
  if (wx != null) walk.push(rect(wx - WALK / 2, lot.y0, wx + WALK / 2, wy));

  const footprint = L0 ? [...L0.rooms.map((r) => r.boundary), ...(L0.porches || []).map((p) => p.boundary)] : [];
  const covered = loopsArea(footprint);
  const paved = loopsArea([...drive, ...walk].map((p) => clipY(p, lot.y0)).filter(Boolean));
  const lotArea = width * depth;
  return {
    lot, assumed: !given, required: sb, setbacks, fits, house: { x0: hx0, x1: hx1, y0: hy0, y1: hy1 }, extT,
    curbY, drive, walk, garageDoor: gd || null, scene,
    areas: { lot: lotArea, covered, paved, coverage: covered / lotArea, impervious: (covered + paved) / lotArea },
  };
}

export function sitePlanSheet(plan, opts = {}) {
  const scene = opts.scene || elevationScene(plan);
  const lay = siteLayout(plan, { scene });
  const { lot } = lay;
  const levels = plan.levels || [];
  const S = 12;
  const X0 = lot.x0 - 16, X1 = lot.x1 + 16, Y0 = lay.curbY - STREET - 4, Y1 = lot.y1 + 10;
  const W = Math.round((X1 - X0) * S) + 560; const H = Math.max(Math.round(90 + (Y1 - Y0) * S + 40), 1100);
  const P = (x, y) => [n2((x - X0) * S), n2(90 + (Y1 - y) * S)];
  const out = [];
  const pl = (pts, w, o = {}) => out.push(`<polyline points="${pts.map((p) => P(...p).join(',')).join(' ')}" fill="${o.fill || 'none'}" stroke="${o.color || INK}" stroke-width="${w}"${o.dash ? ` stroke-dasharray="${o.dash}"` : ''}/>`);
  const pg = (pts, fill, w = 0, stroke = 'none', dash) => out.push(`<polygon points="${pts.map((p) => P(...p).join(',')).join(' ')}" fill="${fill}" stroke="${stroke}" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`);
  const tx = (x, y, s, size = 11, o = {}) => {
    const [px, py] = P(x, y); const base = `x="${px}" y="${py}" font-size="${size}"${o.bold ? ' font-weight="bold"' : ''} text-anchor="${o.anchor || 'middle'}" dominant-baseline="central"${o.rot ? ` transform="rotate(${o.rot} ${px} ${py})"` : ''}`;
    if (o.halo) out.push(`<text ${base} fill="${PAPER}" stroke="${PAPER}" stroke-width="5" stroke-linejoin="round">${esc(s)}</text>`);
    out.push(`<text ${base} fill="${INK}">${esc(s)}</text>`);
  };
  const dim = (a, b, label, vertical, side = 1) => {
    pl([a, b], 1);
    for (const p of [a, b]) { const [x, y] = P(...p); out.push(`<line x1="${x - 5}" y1="${y + 5}" x2="${x + 5}" y2="${y - 5}" stroke="${INK}" stroke-width="1.5"/>`); }
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (vertical) tx(m[0] - side * 1.1, m[1], label, 12, { rot: -90, halo: true }); else tx(m[0], m[1] + side * 1.1, label, 12, { halo: true });
  };
  const defs = `<defs><pattern id="conc" width="9" height="9" patternUnits="userSpaceOnUse"><rect width="9" height="9" fill="#f1f1f1"/><circle cx="2" cy="3" r="0.8" fill="#8a8a8a"/><circle cx="6.5" cy="7" r="0.6" fill="#8a8a8a"/></pattern>`
    + `<pattern id="grass" width="14" height="14" patternUnits="userSpaceOnUse"><path d="M3 10 l1.5 -4 M5 10 l0 -4.5 M7 10 l-1.5 -4" stroke="#9a9a9a" stroke-width="0.7"/></pattern>`
    + `<pattern id="asph" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="#d9d9d9"/><circle cx="3" cy="3" r="0.5" fill="#777"/></pattern></defs>`;

  // Street, curb, planter strip and public sidewalk across the whole drawing.
  pg(rect(X0, lay.curbY - STREET, X1, lay.curbY - CURB), 'url(#asph)');
  pl([[X0, lay.curbY], [X1, lay.curbY]], 2.2); pl([[X0, lay.curbY - CURB], [X1, lay.curbY - CURB]], 1);
  pg(rect(X0, lay.curbY, X1, lot.y0 - SIDEWALK), 'url(#grass)');
  pg(rect(X0, lot.y0 - SIDEWALK, X1, lot.y0), 'url(#conc)', 0.8, INK);
  tx((X0 + lot.x0) / 2 + 2, lay.curbY - STREET / 2, 'STREET', 15, { bold: true, anchor: 'lm' });
  tx(lot.x1 + 2, lot.y0 - SIDEWALK / 2, 'PUBLIC SIDEWALK', 10, { anchor: 'lm', halo: true });
  tx(lot.x1 + 2, lay.curbY + PLANTER / 2, 'PLANTER STRIP', 10, { anchor: 'lm', halo: true });
  tx(lot.x1 + 2, lay.curbY - 1.2, 'CURB AND GUTTER', 10, { anchor: 'lm', halo: true });

  // Lot: lawn inside the property lines, which are drawn long dash, two short dashes.
  pg(rect(lot.x0, lot.y0, lot.x1, lot.y1), 'url(#grass)');
  pg(rect(lot.x0, lot.y0, lot.x1, lot.y1), 'none', 2.4, INK, '28 6 4 6 4 6');
  for (const [x, y] of [[lot.x0, lot.y0], [lot.x1, lot.y0], [lot.x1, lot.y1], [lot.x0, lot.y1]]) { const [px, py] = P(x, y); out.push(`<circle cx="${px}" cy="${py}" r="5" fill="${PAPER}" stroke="${INK}" stroke-width="1.5"/>`); }
  // Setback lines, thin dashed.
  const r = lay.required;
  pg(rect(lot.x0 + r.side, lot.y0 + r.front, lot.x1 - r.side, lot.y1 - r.rear), 'none', 0.9, '#555555', '8 5');
  tx((lot.x0 + lot.x1) / 2, lot.y1 - r.rear - 1.3, `${lay.assumed ? 'ASSUMED ' : ''}SETBACK LINE`, 10, { halo: true });

  // Driveway and walk, with a curb cut where the drive meets the street.
  for (const p of [...lay.drive, ...lay.walk]) pg(p, 'url(#conc)');
  for (const lp of unionLoops([...lay.drive, ...lay.walk]).filter((l) => l.area > 0)) pl([...lp.pts, lp.pts[0]], 1.4);
  const dr = lay.drive.find((p) => Math.min(...p.map((q) => q[1])) <= lay.curbY + 1e-6);
  if (dr) {
    const xs = dr.map((p) => p[0]); const a = Math.min(...xs), b = Math.max(...xs);
    pl([[a - 3, lay.curbY], [a, lay.curbY + 2]], 1); pl([[b + 3, lay.curbY], [b, lay.curbY + 2]], 1);
    const top = Math.max(...dr.map((q) => q[1]));
    tx((a + b) / 2, (lot.y0 + 4 + Math.min(top, lot.y0 + 30)) / 2 + 2, 'CONCRETE DRIVEWAY', 11, { bold: true, halo: true, rot: -90 });
    dim([a, lot.y0 + 2], [b, lot.y0 + 2], ftin(b - a), false, -1);
  }
  if (lay.walk[0]) { const xs = lay.walk[0].map((p) => p[0]); tx((xs[0] + xs[1]) / 2, lot.y0 + 3, `${WALK}'-0" WALK`, 10, { rot: -90, halo: true }); }

  // The house from above: roofs with ridges, hips and valleys, and the walls below dashed.
  const roofs = [...lay.scene.roofs].sort((a, b) => a.base - b.base);
  for (const rf of roofs) {
    pg(rf.pts, '#e4e4e4');
    for (const s of roofLines(rf).segs) if (s.type !== 'edge') pl([s.a, s.b], 1.1, s.type === 'valley' ? { dash: '8 4' } : {});
    rf.pts.forEach((a, i) => pl([a, rf.pts[(i + 1) % rf.pts.length]], rf.eaves[i] ? 1.8 : 1.1));
  }
  for (const lv of levels.slice(0, 1)) {
    for (const lp of unionLoops(lv.rooms.map((x) => x.boundary)).filter((l) => l.area > 0)) pl([...lp.pts, lp.pts[0]], 1, { dash: '7 5', color: '#444444' });
    for (const p of lv.porches || []) pl([...p.boundary, p.boundary[0]], 0.9, { dash: '4 4', color: '#444444' });
  }
  const h = lay.house;
  tx((h.x0 + h.x1) / 2, (h.y0 + h.y1) / 2 + 1.5, 'RESIDENCE', 15, { bold: true, halo: true });
  tx((h.x0 + h.x1) / 2, (h.y0 + h.y1) / 2 - 1.5, `${levels.length > 1 ? `${levels.length}-STORY, ` : '1-STORY, '}${(plan.program?.heatedSqft ?? 0).toLocaleString('en-US')} SF HEATED`, 11, { halo: true });
  if (lay.garageDoor) tx(lay.garageDoor.center[0], lay.garageDoor.center[1] + 4, 'GARAGE', 11, { bold: true, halo: true });

  // Dimensions: the lot, and the house to each property line.
  dim([lot.x0, lot.y1 + 4], [lot.x1, lot.y1 + 4], `${ftin(lot.width)} LOT WIDTH`);
  dim([lot.x1 + 6, lot.y0], [lot.x1 + 6, lot.y1], `${ftin(lot.depth)} LOT DEPTH`, true, -1);
  const midY = (h.y0 + h.y1) / 2, sx = h.x1 - 3;
  dim([sx, lot.y0], [sx, h.y0], `${ftin(lay.setbacks.front)} FRONT`, true);
  dim([sx, h.y1], [sx, lot.y1], `${ftin(lay.setbacks.rear)} REAR`, true);
  dim([lot.x0, midY], [h.x0, midY], ftin(lay.setbacks.left));
  dim([h.x1, midY], [lot.x1, midY], ftin(lay.setbacks.right));
  if (!lay.fits) tx((lot.x0 + lot.x1) / 2, lot.y1 - 4, 'CHECK: THE HOUSE DOES NOT FIT INSIDE THE SETBACKS', 14, { bold: true, halo: true });

  // North arrow: true north when the site has it, plan north otherwise.
  const north = plan.site?.northDeg;
  { const [ax, ay] = P(X0 + 6, lot.y1 - 4); const rot = north ?? 0;
    out.push(`<g transform="rotate(${rot} ${ax} ${ay})"><circle cx="${ax}" cy="${ay}" r="26" fill="none" stroke="${INK}" stroke-width="1.5"/><polygon points="${ax},${ay - 26} ${ax + 9},${ay + 10} ${ax},${ay + 3} ${ax - 9},${ay + 10}" fill="${INK}"/><text x="${ax}" y="${ay - 34}" font-size="15" font-weight="bold" text-anchor="middle" fill="${INK}">N</text></g>`);
    out.push(`<text x="${ax}" y="${ay + 46}" font-size="10" text-anchor="middle" fill="${INK}">${north != null ? 'TRUE NORTH' : 'PLAN NORTH'}</text>`); }
  const [vx, vy] = P(X0 + 1.5, Y0 + 2.5);
  out.push(`<text x="${vx}" y="${vy}" font-size="19" font-weight="bold" fill="${INK}">SITE PLAN</text><line x1="${vx}" y1="${vy + 6}" x2="${vx + 140}" y2="${vy + 6}" stroke="${INK}" stroke-width="2"/>`);
  out.push(`<text x="${vx}" y="${vy + 22}" font-size="11" fill="${INK}">GRAPHIC SCALE: ${S} PX = 1 FT ON SCREEN; PRINT TO FIT.</text>`);

  const A = lay.areas; const pct = (v) => `${(v * 100).toFixed(1)}%`;
  const sf = (v) => `${Math.round(v).toLocaleString('en-US')} SF`;
  const notes = [
    lay.assumed ? '1. LOT AND SETBACKS ARE ASSUMED: THE SITE IS BLANK.' : `1. LOT FROM THE SITE: ${ftin(lot.width)} X ${ftin(lot.depth)}.`,
    lay.assumed ? '   PLACEHOLDER SETBACKS FRONT 20 FT, SIDES 5 FT, REAR' : `   SETBACKS: FRONT ${ftin(r.front)}, SIDES ${ftin(r.side)}, REAR ${ftin(r.rear)}.`,
    lay.assumed ? '   20 FT. ENTER THE LOT, SETBACKS AND NORTH FROM THE' : '   CONFIRM WITH THE ZONING CODE AND THE SURVEY.',
    ...(lay.assumed ? ['   SURVEY AND THE LOCAL ZONING CODE.'] : []),
    '2. SETBACKS MEASURED TO THE WALL AND PORCH FACES.',
    '   EAVES PROJECT 18 IN PAST THE WALLS; CHECK THE',
    '   PROJECTION THE ZONING CODE ALLOWS.',
    '3. GRADE: FALL 6 IN MIN WITHIN 10 FT OF THE',
    '   FOUNDATION, AWAY FROM THE HOUSE (IRC R401.3).',
    '4. DRIVEWAY: 4 IN CONCRETE ON COMPACTED BASE,',
    '   SLOPED TO DRAIN AWAY FROM THE GARAGE.',
    `5. FRONT WALK: ${WALK} FT CONCRETE, 2% MAX CROSS SLOPE.`,
    '6. DOWNSPOUTS TO SPLASH BLOCKS OR DRAIN LINE;',
    '   STORMWATER PER THE CITY\'S STANDARDS.',
    '7. UTILITIES: LOCATE WATER, SEWER, POWER AND GAS',
    '   FROM THE SURVEY. CALL 811 BEFORE DIGGING.',
    '8. GENERATED DESIGN. NOT FOR CONSTRUCTION UNTIL',
    '   REVIEWED BY A LICENSED DESIGNER.',
    '',
    'SITE AREAS',
    `   LOT                       ${sf(A.lot)}`,
    `   BUILDING FOOTPRINT        ${sf(A.covered)}  (${pct(A.coverage)})`,
    `   DRIVE AND WALK ON LOT     ${sf(A.paved)}`,
    `   IMPERVIOUS TOTAL          ${sf(A.covered + A.paved)}  (${pct(A.impervious)})`,
  ];
  sheetFrame(out, W, H, 'SITE PLAN', 'SITE NOTES', notes,
    ['CW3DESIGN PLAN STUDIO', opts.title || 'Floor plan', 'SITE PLAN', lay.assumed ? 'LOT ASSUMED: ENTER THE SITE' : `LOT ${ftin(lot.width)} X ${ftin(lot.depth)}`, `DATE: ${opts.date || new Date().toISOString().slice(0, 10)}`], 'A-001');
  return { number: 'A-001', name: 'Site plan', svg: wrapSvg(W, H, out, defs), layout: lay };
}

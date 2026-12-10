// Design foundations and their agreement (Chris, 2026-12-02). The houses are American homes. Feng
// shui and Japanese planning are influences and measuring sticks, never literal styles. Among plans
// that already pass every gate (code, clashes, paths, daylight), a decision that more foundations
// favor earns more weight, and the score says which ones agreed. Where the foundations disagree, the
// conflict is listed for Chris instead of being settled quietly.
//
// The four foundations:
//   us     US statistical preference (NAHB buyer and new-home surveys, as cited per practice)
//   notes  the fundamentals report and Chris's design notes (FR, DN, and his messages)
//   fs     feng shui (form school rules and the bagua; the compass school uses the site's north
//          when the model has one, model.site.northDeg)
//   jp     Japanese planning principles (genkan, split bath, tatami module, engawa)
//
// Feng shui and Japanese rules only score here; they never move a wall. The Japanese layout options
// that change the layout are separate toggles in model.options, off by default: genkan (flush tile
// genkan and shoe cabinet), engawa (covered veranda along the back) and tatami (rooms sized to whole
// tatami). A separate closed toilet room is not built: the primary bath's toilet niche stands in for
// it, because a closed room needs its own door clearances and exhaust fan (IRC R303.3).

import { overlaps, rect, width, depth } from './geometry.mjs';
import { shortest } from './graph.mjs';

export const FOUNDATIONS = { us: 'US statistical preference', notes: 'design notes', fs: 'feng shui', jp: 'Japanese planning' };
export const DEFAULT_LAYERS = { fengShui: true, japanese: true }; // scoring influence on; layout options stay off

const center = (r) => [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2];
const inSpan = (v, a, b) => v > a + 1e-6 && v < b - 1e-6;

/** The bagua: a 3 by 3 grid over the house (garage left out), rows counted from the front door wall. */
export function bagua(rooms) {
  const house = rooms.filter((r) => r.zone !== 'garage');
  const x0 = Math.min(...house.map((r) => r.rect.x0)); const x1 = Math.max(...house.map((r) => r.rect.x1));
  const y0 = Math.min(...house.map((r) => r.rect.y0)); const y1 = Math.max(...house.map((r) => r.rect.y1));
  const names = [['knowledge', 'career', 'helpful people'], ['family', 'center', 'children'], ['wealth', 'fame', 'relationships']];
  const cells = [];
  for (let row = 0; row < 3; row++) for (let col = 0; col < 3; col++) {
    cells.push({ name: names[row][col], row, col, rect: rect(x0 + (col * (x1 - x0)) / 3, y0 + (row * (y1 - y0)) / 3, x0 + ((col + 1) * (x1 - x0)) / 3, y0 + ((row + 1) * (y1 - y0)) / 3) });
  }
  return { bounds: rect(x0, y0, x1, y1), cells };
}

// Compass school (Eight Mansions): eight 45 degree sectors around the center of the house, read
// from true north. Each carries its life area; the center is health.
export const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const COMPASS_AREAS = { N: 'career', NE: 'knowledge', E: 'family', SE: 'wealth', S: 'fame', SW: 'relationships', W: 'children', NW: 'helpful people' };

/** True bearing (degrees clockwise from north) of a plan direction, given site north. */
export function bearing(dx, dy, northDeg) {
  return (((Math.atan2(dx, dy) * 180) / Math.PI - northDeg) % 360 + 360) % 360;
}

/** The compass bagua: the house center and, for each room, the sector it sits in. Null without north. */
export function compassBagua(rooms, northDeg) {
  if (northDeg == null || !Number.isFinite(northDeg)) return null;
  const house = rooms.filter((r) => r.zone !== 'garage' && (r.level || 0) === 0);
  const x0 = Math.min(...house.map((r) => r.rect.x0)); const x1 = Math.max(...house.map((r) => r.rect.x1));
  const y0 = Math.min(...house.map((r) => r.rect.y0)); const y1 = Math.max(...house.map((r) => r.rect.y1));
  const c = [(x0 + x1) / 2, (y0 + y1) / 2];
  const core = Math.min(x1 - x0, y1 - y0) / 6; // the middle ninth is the center (health)
  const sectorOf = (p) => {
    if (Math.abs(p[0] - c[0]) < core && Math.abs(p[1] - c[1]) < core) return 'center';
    return COMPASS[Math.floor(((bearing(p[0] - c[0], p[1] - c[1], northDeg) + 22.5) % 360) / 45)];
  };
  return { center: c, northDeg, sectorOf, rooms: Object.fromEntries(rooms.filter((r) => r.zone !== 'garage').map((r) => [r.name, sectorOf(center(r.rect))])) };
}

// Tatami option: about 3 by 6 ft a mat (the Edoma mat is 2.9 by 5.8 ft; the US module rounds it).
// A room fits when both sides come within 3 in of whole half-mats (3 ft steps).
export const TATAMI = { step: 3, tol: 0.25, weight: 6, types: ['bed', 'primary', 'office'] };
export function tatamiFit(rooms) {
  const near = (v) => Math.abs(v - TATAMI.step * Math.round(v / TATAMI.step)) <= TATAMI.tol + 1e-6;
  const list = rooms.filter((r) => TATAMI.types.includes(r.type)).map((r) => ({ name: r.name, w: width(r.rect), d: depth(r.rect), fits: near(width(r.rect)) && near(depth(r.rect)), mats: Math.round((width(r.rect) * depth(r.rect)) / 18 * 2) / 2 }));
  return { share: list.length ? list.filter((x) => x.fits).length / list.length : 0, rooms: list };
}

const cellAt = (bg, p) => bg.cells.find((c) => p[0] >= c.rect.x0 - 1e-6 && p[0] <= c.rect.x1 + 1e-6 && p[1] >= c.rect.y0 - 1e-6 && p[1] <= c.rect.y1 + 1e-6);

/** Is a door of the room in front of the object and not in line with it (commanding position)? */
function commanding(o, room, plan) {
  const doors = plan.doors.filter((d) => d.rooms.includes(room.name) && d.kind === 'door');
  if (!doors.length || !o.facing) return null;
  const [fx, fy] = o.facing; const c = center(o.rect);
  let sees = false; let inLine = false;
  for (const d of doors) {
    const p = d.seg.axis === 'h' ? [d.c, d.seg.at] : [d.seg.at, d.c];
    if ((p[0] - c[0]) * fx + (p[1] - c[1]) * fy > 0) sees = true;
    const lateral = fx === 0 ? inSpan(p[0], o.rect.x0, o.rect.x1) : inSpan(p[1], o.rect.y0, o.rect.y1);
    if (lateral && (p[0] - c[0]) * fx + (p[1] - c[1]) * fy > 0) inLine = true;
  }
  return { sees, inLine };
}

/** Windows on the wall behind an object, over its width. */
function windowBehind(o, plan) {
  if (!o.run) return false;
  return plan.windows.some((w) => w.room === o.room && w.seg.axis === o.run.axis && Math.abs(w.seg.at - o.run.at) < 1e-6 && w.c + w.w / 2 > o.s + 1e-6 && w.c - w.w / 2 < o.s + o.len - 1e-6);
}

/**
 * Every practice the plan is measured against. Each names the foundations that favor it (+1) or
 * oppose it (-1), with a short source, and a test that says whether the plan follows it (true or
 * false) or that it does not apply (null).
 */
export const PRACTICES = [
  {
    id: 'toilet-hidden', what: 'Toilets out of view from the front door and the next room',
    favor: { us: 'privacy preference (Chris)', notes: 'Chris 2026-12-02', fs: 'toilet not seen from the front door', jp: 'toilet in its own room' },
    test: ({ fixtures, sight }) => {
      const ts = fixtures.filter((f) => f.kind === 'toilet' && f.privacy);
      if (!ts.length) return null;
      return ts.every((t) => !t.privacy.direct) && !(sight?.privateDoorsSeen || []).some((n) => /Bath/.test(n));
    },
  },
  {
    id: 'toilet-not-center', what: 'No toilet in the center of the house',
    favor: { fs: 'bagua center is health; keep it open' },
    test: ({ fixtures, bg }) => !fixtures.some((f) => f.kind === 'toilet' && f.rect && cellAt(bg, center(f.rect))?.name === 'center'),
  },
  {
    id: 'center-open', what: 'The center of the house is open: circulation or a gathering room, not a closet or bath',
    favor: { fs: 'bagua center open', notes: 'circulation hub (FR 2)' },
    test: ({ rooms, bg }) => {
      const c = bg.cells.find((q) => q.name === 'center').rect;
      const area = (r) => Math.max(0, Math.min(r.x1, c.x1) - Math.max(r.x0, c.x0)) * Math.max(0, Math.min(r.y1, c.y1) - Math.max(r.y0, c.y0));
      const open = rooms.filter((r) => (r.level || 0) === 0 && ['hall', 'entry', 'living', 'dining', 'kitchen'].includes(r.type)).reduce((s, r) => s + area(r.rect), 0);
      return open / (width(c) * depth(c)) >= 0.5;
    },
  },
  {
    id: 'kitchen-back', what: 'Kitchen toward the back or side, not at the front door',
    favor: { fs: 'kitchen away from the entry', notes: 'kitchen open to dining and living (FR 4)' },
    oppose: { us: 'open plans that show the kitchen from the entry are common in new US homes (NAHB)' },
    test: ({ rooms }) => { const k = rooms.find((r) => r.type === 'kitchen'); return k ? k.rect.y0 > 1e-6 : null; },
  },
  {
    id: 'doors-not-aligned', what: 'Front door not in a straight line with the back door',
    favor: { fs: 'energy should not rush straight through', notes: 'entry sightline lands on a wall or view, not a door (FR 2)' },
    test: ({ plan }) => {
      const f = plan.doors.find((d) => d.exterior && d.rooms[0] === 'Entry');
      const b = plan.doors.find((d) => d.kind === 'slider');
      if (!f || !b || f.seg.axis !== b.seg.axis) return null;
      return Math.abs(f.c - b.c) > (f.w + b.w) / 2;
    },
  },
  {
    id: 'hall-short', what: 'No long straight corridor (25 ft or less in one run)',
    favor: { fs: 'gently turning flow' },
    oppose: { us: 'the straight central hall of the US ranch is the common, efficient plan' },
    test: ({ rooms }) => { const h = rooms.find((r) => r.type === 'hall'); return h ? Math.max(width(h.rect), depth(h.rect)) <= 25 : null; },
  },
  {
    id: 'public-to-private', what: 'Public rooms near the entry, private rooms deeper in',
    favor: { us: 'split-bedroom ranch plans', notes: 'public, then private zoning (FR 2)', fs: 'public near the door', jp: 'genkan, then living, then sleeping' },
    test: ({ graph }) => {
      if (!graph?.nodes) return null;
      const d = (n) => shortest(graph, 'Entry', n)?.len ?? NaN;
      const pub = ['Kitchen', 'Dining', 'Living', 'Office'].map(d).filter(Number.isFinite);
      const pri = ['Bedroom 2', 'Bedroom 3', 'Primary Bedroom'].map(d).filter(Number.isFinite);
      if (!pub.length || !pri.length) return null;
      return Math.max(...pub) <= Math.max(...pri);
    },
  },
  {
    id: 'bedrooms-from-street', what: 'Bedrooms away from the street',
    favor: { fs: 'bedrooms back, away from the street and front door; upstairs counts when not over the garage', jp: 'sleeping rooms deepest in the house, or upstairs in a two-story house' },
    oppose: { us: 'secondary bedrooms on the street side are standard in US ranch plans' },
    test: ({ rooms, bg }) => {
      const beds = rooms.filter((r) => r.type === 'bed' || r.type === 'primary');
      const garages = rooms.filter((r) => r.zone === 'garage');
      const away = (r) => ((r.level || 0) > 0 ? !garages.some((g) => overlaps(g.rect, r.rect)) : center(r.rect)[1] > bg.bounds.y0 + depth(bg.bounds) / 3);
      return beds.length ? beds.every(away) : null;
    },
  },
  {
    id: 'primary-back-corner', what: 'Primary suite in a back corner (wealth or relationships)',
    favor: { fs: 'bagua back corners', us: 'primary suite apart from the other bedrooms (split plan)' },
    test: ({ rooms, bg }) => {
      const suite = rooms.filter((r) => ['primary', 'pbath', 'wic'].includes(r.type));
      if (!suite.length) return null;
      return suite.some((r) => ['wealth', 'relationships'].includes(cellAt(bg, center(r.rect))?.name) && r.type === 'primary');
    },
  },
  {
    id: 'bed-commanding', what: 'Beds see the door without lying in line with it, on a solid wall',
    favor: { fs: 'commanding position', us: 'bed wall facing the door is the common furniture plan', notes: 'bed clearances on a long wall (FR 2)' },
    test: ({ fixtures, rooms, plan }) => {
      const beds = fixtures.filter((f) => f.kind === 'queenBed' || f.kind === 'kingBed');
      if (!beds.length) return null;
      return beds.every((b) => { const c = commanding(b, rooms.find((r) => r.name === b.room), plan); return !c || (c.sees && !c.inLine); });
    },
  },
  {
    id: 'bed-not-under-window', what: 'No bed under a window',
    favor: { fs: 'solid wall behind the bed', notes: 'egress window kept clear (Chris)' },
    oppose: { us: 'the bed centered under a window on the main wall is a common US layout' },
    test: ({ fixtures, plan }) => { const beds = fixtures.filter((f) => f.kind === 'queenBed' || f.kind === 'kingBed'); return beds.length ? beds.every((b) => !windowBehind(b, plan)) : null; },
  },
  {
    id: 'desk-commanding', what: 'The desk faces into the room and sees the door',
    favor: { fs: 'commanding position' },
    test: ({ fixtures, rooms, plan }) => { const d = fixtures.find((f) => f.kind === 'desk'); if (!d) return null; const c = commanding(d, rooms.find((r) => r.name === d.room), plan); return c ? c.sees : null; },
  },
  {
    id: 'stove-sink-apart', what: 'Range and sink do not face each other across the aisle',
    favor: { fs: 'fire and water should not face' },
    oppose: { notes: 'a galley with the range opposite the sink keeps a tight work triangle (NKBA, FR 4)' },
    test: ({ fixtures }) => {
      const s = fixtures.find((f) => f.kind === 'sink'); const r = fixtures.find((f) => f.kind === 'range');
      if (!s || !r || !s.run || !r.run) return null;
      if (s.run.axis !== r.run.axis || s.run.side === r.run.side) return true;
      return !overlaps(s.run.axis === 'h' ? rect(s.rect.x0, -1e9, s.rect.x1, 1e9) : rect(-1e9, s.rect.y0, 1e9, s.rect.y1), r.rect);
    },
  },
  {
    id: 'focal-point', what: 'The gathering room has one focal point and the seating faces it',
    favor: { notes: 'Chris 2026-12-02 (Wright\'s hearth)', us: 'TV wall or fireplace as the living room focus', fs: 'seating in a supported, facing group' },
    test: ({ fixtures }) => { const sofa = fixtures.find((f) => f.kind === 'sofa'); return sofa ? !!sofa.faces : null; },
  },
  // Two entries (Chris, 2026-12-02): the family comes in through the garage, guests through the front
  // door. The family entry is the genkan-like drop zone; the guest entry is the one feng shui judges.
  {
    id: 'family-entry', what: 'Family entry runs garage, mudroom with a bench, then kitchen',
    favor: { us: 'mudroom off the garage (NAHB most-wanted)', notes: 'Chris 2026-12-02: family through the garage', jp: 'genkan: a place to sit, shed shoes and store them' },
    test: ({ graph, fixtures }) => {
      const w = graph?.nodes?.Garage ? shortest(graph, 'Garage', 'Kitchen') : null;
      if (!w) return null;
      return w.crossed.includes('Mudroom') && w.crossed.every((n) => ['Mudroom', 'Laundry', 'Pantry', 'Back Hall'].includes(n)) && fixtures.some((f) => f.kind === 'bench');
    },
  },
  {
    id: 'guest-entry', what: 'Guests go from the front door to the gathering room without passing bedroom doors',
    favor: { notes: 'Chris 2026-12-02: a formal, welcoming foyer to the gathering room', us: 'front foyer open to the great room', fs: 'the front door leads to the heart of the home' },
    test: ({ graph, plan }) => {
      if (!graph?.nodes?.Living) return null;
      // A guest route exists that passes no bedroom or bath door, and it is no more than 25 percent
      // longer than the shortest walk.
      const privateDoor = (n) => plan.doors.some((d) => d.rooms.includes(n) && d.rooms.some((m) => /Bedroom|Bath/.test(m)));
      const best = shortest(graph, 'Entry', 'Living');
      const guest = shortest(graph, 'Entry', 'Living', (n) => !privateDoor(n));
      return !!(best && guest && guest.len <= best.len * 1.25);
    },
  },
  {
    id: 'coat-closet', what: 'A coat closet at the guest entry',
    favor: { us: 'front coat closet is standard', notes: 'Chris 2026-12-02', jp: 'storage at the entry' },
    test: ({ fixtures }) => fixtures.some((f) => f.kind === 'coat'),
  },
  {
    id: 'entry-clear-lit', what: 'The front door opens to clear floor and the foyer gets daylight',
    favor: { fs: 'clear, bright entry', notes: 'welcoming foyer (Chris)', us: 'bright entry' },
    test: ({ plan, fixtures }) => {
      const f = plan.doors.find((d) => d.exterior && d.rooms[0] === 'Entry');
      if (!f) return null;
      const lit = !!f.lite || plan.windows.some((w) => w.room === 'Entry');
      const p = f.seg.axis === 'h' ? [f.c, f.seg.at] : [f.seg.at, f.c];
      const ahead = f.seg.axis === 'h' ? rect(p[0] - f.w / 2, p[1], p[0] + f.w / 2, p[1] + 6) : rect(p[0], p[1] - f.w / 2, p[0] + 6, p[1] + f.w / 2);
      return lit && !fixtures.some((o) => o.room === 'Entry' && o.rect && overlaps(o.rect, ahead));
    },
  },
  {
    id: 'laundry-main-floor', what: 'Laundry on the main floor off the utility entry',
    favor: { us: 'NAHB 2025: 70 percent first floor', notes: 'Chris 2026-12-02' },
    test: ({ rooms }) => rooms.some((r) => r.type === 'laundry' && r.zone !== 'garage'),
  },
  {
    id: 'toilet-niche', what: 'The primary bath toilet sits behind a privacy wall, apart from bathing',
    favor: { us: 'Houzz 2013: 48 percent of primary-bath remodelers added a toilet partition or room', jp: 'toilet kept apart from the bath', notes: 'Chris 2026-12-02: one can use it while the other bathes' },
    test: ({ rooms, fixtures }) => (rooms.some((r) => r.type === 'pbath') ? fixtures.some((f) => f.kind === 'wcWall') : null),
  },
  // Japanese layout options (model.options). Each scores only through the foundations that hold it.
  {
    id: 'genkan', what: 'A genkan inside the front door: a tiled shoes-off floor with a shoe cabinet',
    favor: { jp: 'genkan with getabako' },
    test: ({ fixtures, options }) => (options?.genkan ? fixtures.some((f) => f.kind === 'getabako') : false),
  },
  {
    id: 'genkan-flush', onlyWith: 'genkan', what: 'The genkan is flush with the front door threshold, with no step up into the house',
    favor: { notes: 'IRC R311.3.1 (2023 ORSC): the floor inside the required egress door within 1.5 in of the threshold' },
    oppose: { jp: 'a traditional genkan sits a step below the house floor (agari-kamachi)' },
    test: ({ options }) => (options?.genkan ? true : null),
  },
  {
    id: 'engawa', what: 'An engawa: a covered veranda along the back of the gathering rooms',
    favor: { jp: 'engawa joins the main rooms to the garden', us: 'covered outdoor living (NAHB most-wanted features)' },
    test: ({ options }) => !!options?.engawa,
  },
  {
    id: 'tatami-module', what: 'Bedrooms and the office come to whole tatami (3 ft steps)',
    favor: { jp: 'rooms planned in tatami mats' },
    test: ({ rooms, options }) => (options?.tatami ? tatamiFit(rooms).share >= 0.5 : null),
  },
  // Compass school and sun, only when the site's north is known.
  {
    id: 'kitchen-not-nw', what: 'The kitchen is not in the northwest sector',
    favor: { fs: 'compass school: fire in the northwest burns "heaven\'s gate"' },
    test: ({ rooms, cb }) => { if (!cb) return null; const k = rooms.find((r) => r.type === 'kitchen'); return k ? cb.rooms[k.name] !== 'NW' : null; },
  },
  {
    id: 'primary-sw-nw', what: 'The primary bedroom sits in the southwest or northwest sector',
    favor: { fs: 'compass school: the head of the household in the southwest (earth) or northwest (heaven)' },
    test: ({ rooms, cb }) => { if (!cb) return null; const b = rooms.find((r) => r.type === 'primary'); return b ? ['SW', 'NW'].includes(cb.rooms[b.name]) : null; },
  },
  {
    id: 'living-south', what: 'The living room has windows facing south, east or west, not only north',
    favor: { jp: 'minami-muki: living rooms face the sun', notes: 'daylight first (FR 3)' },
    test: ({ plan, rooms, northDeg }) => {
      if (northDeg == null) return null;
      const L = rooms.find((r) => r.name === 'Living')?.rect;
      if (!L) return null;
      const ws = plan.windows.filter((w) => w.room === 'Living');
      const sl = plan.doors.filter((d) => d.kind === 'slider' && d.rooms.includes('Living'));
      const all = [...ws, ...sl];
      if (!all.length) return null;
      // Outward normal of each opening, then its true bearing; north is 315 to 45 degrees.
      const faces = all.map((o) => (o.seg.axis === 'h' ? (Math.abs(o.seg.at - L.y0) < 1e-6 ? [0, -1] : [0, 1]) : (Math.abs(o.seg.at - L.x0) < 1e-6 ? [-1, 0] : [1, 0])));
      return faces.some(([dx, dy]) => { const b = bearing(dx, dy, northDeg); return b > 45 && b < 315; });
    },
  },
];

/**
 * Score a passing plan against the practices. Each followed practice adds its favoring foundations
 * and subtracts its opposing ones; a missed practice does the reverse. Returns 0 to 100, the list of
 * practices with who agreed, and the conflicts found.
 */
export function agreement(p, layers = DEFAULT_LAYERS) {
  const on = { us: true, notes: true, fs: layers.fengShui !== false, jp: layers.japanese !== false };
  const ctx = { rooms: p.rooms, plan: p.plan, fixtures: (p.fixtures?.fixtures || []).filter((f) => f.kind !== 'stations'), sight: p.sight, graph: p.graph, bg: bagua(p.rooms), options: p.options || {}, northDeg: p.northDeg ?? null, cb: compassBagua(p.rooms, p.northDeg ?? null) };
  const rows = [];
  let got = 0; let max = 0;
  for (const pr of PRACTICES) {
    const favor = Object.keys(pr.favor || {}).filter((k) => on[k]);
    const oppose = Object.keys(pr.oppose || {}).filter((k) => on[k]);
    if (!favor.length) continue;
    let res = null;
    try { res = pr.test(ctx); } catch { res = null; }
    if (res == null) continue;
    const weight = favor.length - oppose.length; // net agreement of the foundations
    max += Math.abs(weight) + oppose.length;
    const pts = res ? weight : -weight;
    got += pts;
    rows.push({ id: pr.id, what: pr.what, follows: res, agree: favor.map((k) => FOUNDATIONS[k]), disagree: oppose.map((k) => FOUNDATIONS[k]), points: pts });
  }
  const score = max ? Math.max(0, Math.min(100, 50 + (50 * got) / max)) : 50;
  return { score, rows, conflicts: conflicts(on, ctx.options) };
}

/** Practices where US preference or the design notes pull against feng shui or Japanese planning. */
export function conflicts(on = { us: true, notes: true, fs: true, jp: true }, options = {}) {
  const out = [];
  for (const pr of PRACTICES) {
    if (pr.onlyWith && !options[pr.onlyWith]) continue; // a layout option's conflict, only when it is on
    const f = Object.keys(pr.favor || {}).filter((k) => on[k]);
    const o = Object.keys(pr.oppose || {}).filter((k) => on[k]);
    if (!f.length || !o.length) continue;
    out.push({ id: pr.id, practice: pr.what, for: f.map((k) => `${FOUNDATIONS[k]}: ${pr.favor[k]}`), against: o.map((k) => `${FOUNDATIONS[k]}: ${pr.oppose[k]}`) });
  }
  return out;
}

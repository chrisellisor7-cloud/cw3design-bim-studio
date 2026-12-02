// Toilet privacy (Chris, 2026-12-02): most people want privacy while using the bathroom, so a
// toilet in plain view from the next room through an open bath door is flagged for review and
// scored down. It is a preference, not code, so it never fails a plan by itself. Door placement
// and swing matter most here: the open door leaf is the screen, so the hinge goes on the side
// that hides the toilet.
//
// Method: people stand in the room outside the bath door, 18 and 36 in back from the wall and up
// to 4 ft either side of the door. A sightline reaches the toilet when it passes through the door
// opening and does not cross the open door leaf. Every view from every standing point to five
// points on the toilet (corners and center) is tested; the share that is blocked is the score.
// A direct view is the person standing square in front of the door seeing the toilet's center.

const EPS = 1e-9;

/** Do segments ab and cd cross (touching counts)? */
function cross(a, b, c, d) {
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(c, d, a); const d2 = o(c, d, b); const d3 = o(a, b, c); const d4 = o(a, b, d);
  if (((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS))) return true;
  return false;
}

/** The open door leaf, from the hinge into the room it swings into, for a hinge side. */
export function doorLeaf(d, rooms, hingeAt = d.hingeAt) {
  const s = d.seg;
  const into = rooms.find((r) => r.name === (d.swingInto || d.rooms[0])).rect;
  const sg = s.axis === 'h' ? (into.y0 >= s.at - 1e-6 ? 1 : -1) : (into.x0 >= s.at - 1e-6 ? 1 : -1);
  const h = hingeAt === 'lo' ? d.c - d.w / 2 : d.c + d.w / 2;
  const hinge = s.axis === 'h' ? [h, s.at] : [s.at, h];
  const tip = s.axis === 'h' ? [h, s.at + sg * d.w] : [s.at + sg * d.w, h];
  return [hinge, tip];
}

/** Standing points in the other room, looking at the door. */
function viewers(d, other) {
  const s = d.seg; const R = other.rect;
  const out = [];
  // Which way the other room lies from the wall.
  const sg = s.axis === 'h' ? (R.y0 >= s.at - 1e-6 ? 1 : -1) : (R.x0 >= s.at - 1e-6 ? 1 : -1);
  const deep = s.axis === 'h' ? R.y1 - R.y0 : R.x1 - R.x0;
  const [lo, hi] = s.axis === 'h' ? [R.x0, R.x1] : [R.y0, R.y1];
  for (const back of [1.5, 3]) {
    const b = Math.min(back, deep - 0.25);
    if (b <= 0.25) continue;
    for (let t = d.c - 4; t <= d.c + 4 + EPS; t += 0.5) {
      if (t < lo + 0.25 || t > hi - 0.25) continue;
      out.push({ p: s.axis === 'h' ? [t, s.at + sg * b] : [s.at + sg * b, t], direct: Math.abs(t - d.c) < 0.26 });
    }
  }
  return out;
}

/** How exposed a toilet is through one bath door, for a hinge side. */
export function toiletExposure(d, bath, other, toilet, rooms, hingeAt = d.hingeAt, blockers = []) {
  const t = toilet.rect;
  const cx = (t.x0 + t.x1) / 2; const cy = (t.y0 + t.y1) / 2;
  const targets = [[t.x0, t.y0], [t.x1, t.y0], [t.x0, t.y1], [t.x1, t.y1], [cx, cy]];
  const s = d.seg;
  const lo = d.c - d.w / 2 + 0.05; const hi = d.c + d.w / 2 - 0.05;
  const leaf = d.swingInto === bath.name ? doorLeaf(d, rooms, hingeAt) : null; // an outswing leaf is outside the bath
  let seen = 0; let total = 0; let direct = false;
  for (const v of viewers(d, other)) {
    for (const [i, q] of targets.entries()) {
      total++;
      const p = v.p;
      // Where the sightline crosses the door's wall line.
      const [a0, a1, b0, b1] = s.axis === 'h' ? [p[1], q[1], p[0], q[0]] : [p[0], q[0], p[1], q[1]];
      if (Math.abs(a1 - a0) < EPS) continue;
      const k = (s.at - a0) / (a1 - a0);
      if (k < 0 || k > 1) continue;
      const at = b0 + k * (b1 - b0);
      if (at < lo || at > hi) continue; // the wall blocks it
      if (leaf && cross(p, q, leaf[0], leaf[1])) continue; // the open door blocks it
      if (blockers.some(([a, b]) => cross(p, q, a, b))) continue; // a privacy wall blocks it
      seen++;
      if (v.direct && i === 4) direct = true;
    }
  }
  return { exposure: total ? seen / total : 0, direct };
}

/** The bath doors worth screening: every door into the bath except one from a closet behind it. */
export function screenedDoors(bath, plan, byName) {
  return plan.doors.filter((d) => (d.kind === 'door' || d.kind === 'pocket') && d.rooms.includes(bath.name) && !d.exterior)
    .filter((d) => { const o = byName[d.rooms.find((n) => n !== bath.name)]; return o && o.type !== 'wic'; });
}

/**
 * Pick the hinge side of every screened bath door that hides the toilet best, and rate the bath.
 * Ties go to the hinge nearer the toilet (the leaf then rests between the doorway and the toilet).
 * Returns { privacy: 0..1, direct: bool, doors: [{ door, hingeAt, exposure }] }; the caller sets the hinges.
 */
export function bathPrivacy(bath, objs, plan, rooms) {
  const toilet = objs.find((o) => o.kind === 'toilet' && o.room === bath.name);
  const byName = Object.fromEntries(rooms.map((r) => [r.name, r]));
  if (!toilet) return { privacy: 1, direct: false, doors: [] };
  // A privacy wall beside the toilet blocks views along both of its long faces.
  const blockers = objs.filter((o) => o.kind === 'wcWall' && o.room === bath.name).flatMap(({ rect: r }) => [[[r.x0, r.y0], [r.x1, r.y1]], [[r.x0, r.y1], [r.x1, r.y0]]]);
  const out = [];
  let worst = 0; let direct = false;
  for (const d of screenedDoors(bath, plan, byName)) {
    const other = byName[d.rooms.find((n) => n !== bath.name)];
    const tc = d.seg.axis === 'h' ? (toilet.rect.x0 + toilet.rect.x1) / 2 : (toilet.rect.y0 + toilet.rect.y1) / 2;
    const near = Math.abs(tc - (d.c - d.w / 2)) <= Math.abs(tc - (d.c + d.w / 2)) ? 'lo' : 'hi';
    const opts = ['lo', 'hi'].map((h) => ({ h, ...toiletExposure(d, bath, other, toilet, rooms, h, blockers) }));
    opts.sort((a, b) => (a.exposure - b.exposure) || ((a.h === near ? 0 : 1) - (b.h === near ? 0 : 1)));
    const best = opts[0];
    out.push({ door: d, hingeAt: best.h, exposure: best.exposure, direct: best.direct, other: other.name });
    worst = Math.max(worst, best.exposure);
    direct = direct || best.direct;
  }
  return { privacy: 1 - worst, direct, doors: out };
}

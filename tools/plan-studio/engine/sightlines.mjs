// Sightlines, the second score: isovists (the floor you can see from a standing point) cast
// against the walls as built, with doors shut. Open gaps between rooms let the view through.

import { raySeg, polygonArea, center } from './geometry.mjs';

const segsOf = (plan) => plan.walls.map((w) => (w.axis === 'h' ? [[w.from, w.at], [w.to, w.at]] : [[w.at, w.from], [w.at, w.to]]));

export function isovist(plan, p, rays = 360) {
  const segs = segsOf(plan);
  const pts = [];
  let longest = 0;
  for (let i = 0; i < rays; i++) {
    const t = (2 * Math.PI * i) / rays;
    const d = [Math.cos(t), Math.sin(t)];
    let best = 200;
    for (const [a, b] of segs) best = Math.min(best, raySeg(p, d, a, b));
    longest = Math.max(longest, best);
    pts.push([p[0] + d[0] * best, p[1] + d[1] * best]);
  }
  return { area: polygonArea(pts), longest, polygon: pts };
}

export function visible(plan, p, q) {
  const d = [q[0] - p[0], q[1] - p[1]];
  const L = Math.hypot(d[0], d[1]);
  if (L < 1e-9) return true;
  const u = [d[0] / L, d[1] / L];
  for (const [a, b] of segsOf(plan)) if (raySeg(p, u, a, b) < L - 1e-6) return false;
  return true;
}

export function sightlines(rooms, plan, fixtures) {
  const byName = Object.fromEntries(rooms.map((r) => [r.name, r]));
  const front = plan.doors.find((d) => d.exterior && d.kind === 'door' && d.rooms[0] === 'Entry');
  const out = { entryView: 0, entryLongest: 0, kitchenWatch: 0, privateDoorsSeen: [] };
  if (front) {
    const s = byName.Entry.rect.y0 >= front.seg.at - 1e-6 ? 1 : -1;
    const p = front.seg.axis === 'h' ? [front.c, front.seg.at + s * 2] : [front.seg.at + s * 2, front.c];
    const iso = isovist(plan, p);
    out.entryView = iso.area;
    out.entryLongest = iso.longest;
    out.entryPoint = p;
    for (const d of plan.doors.filter((q) => q.kind === 'door' && !q.exterior)) {
      const priv = d.rooms.find((n) => ['bath', 'pbath', 'bed', 'primary'].includes(byName[n]?.type));
      if (!priv) continue;
      const other = d.rooms.find((n) => n !== priv);
      const r = byName[other].rect;
      const s2 = d.seg.axis === 'h' ? (r.y0 >= d.seg.at - 1e-6 ? 1 : -1) : (r.x0 >= d.seg.at - 1e-6 ? 1 : -1);
      const q = d.seg.axis === 'h' ? [d.c, d.seg.at + s2 * 0.3] : [d.seg.at + s2 * 0.3, d.c];
      if (visible(plan, p, q)) out.privateDoorsSeen.push(priv);
    }
  }
  const st = fixtures.fixtures.find((f) => f.kind === 'stations');
  if (st) {
    let seen = 0; let all = 0;
    for (const n of ['Living', 'Dining']) {
      const r = byName[n]?.rect;
      if (!r) continue;
      for (let x = r.x0 + 0.5; x < r.x1; x += 1) for (let y = r.y0 + 0.5; y < r.y1; y += 1) {
        all++;
        if (visible(plan, st.sink, [x, y])) seen++;
      }
    }
    out.kitchenWatch = all ? seen / all : 0;
  }
  return out;
}

export { center };

// Rectangle and segment helpers. Units are feet. x runs to the right, y runs toward the back
// of the house, so the front wall sits at the smallest y.

export const EPS = 1e-6;

export const rect = (x0, y0, x1, y1) => ({ x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1) });
export const width = (r) => r.x1 - r.x0;
export const depth = (r) => r.y1 - r.y0;
export const area = (r) => width(r) * depth(r);
export const minDim = (r) => Math.min(width(r), depth(r));
export const aspect = (r) => Math.max(width(r), depth(r)) / Math.max(EPS, minDim(r));
export const center = (r) => [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2];
export const corners = (r) => [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]];
export const near = (a, b, tol = 1e-4) => Math.abs(a - b) <= tol;

export function overlaps(a, b, tol = 1e-4) {
  return a.x0 < b.x1 - tol && b.x0 < a.x1 - tol && a.y0 < b.y1 - tol && b.y0 < a.y1 - tol;
}

/**
 * The edge two rectangles share, if any.
 * Returns { axis, at, from, to, len }: axis 'h' is a horizontal edge at y = at running from x = from to x = to;
 * axis 'v' is a vertical edge at x = at running in y.
 */
export function sharedEdge(a, b) {
  const pairs = [
    ['v', a.x1, b.x0, a.y0, a.y1, b.y0, b.y1],
    ['v', a.x0, b.x1, a.y0, a.y1, b.y0, b.y1],
    ['h', a.y1, b.y0, a.x0, a.x1, b.x0, b.x1],
    ['h', a.y0, b.y1, a.x0, a.x1, b.x0, b.x1],
  ];
  for (const [axis, p, q, a0, a1, b0, b1] of pairs) {
    if (!near(p, q)) continue;
    const from = Math.max(a0, b0);
    const to = Math.min(a1, b1);
    if (to - from > 1e-3) return { axis, at: p, from, to, len: to - from };
  }
  return null;
}

/** The four edges of a rectangle as segments, with the side of the rectangle each faces out to. */
export function edges(r) {
  return [
    { axis: 'h', at: r.y0, from: r.x0, to: r.x1, side: 'front' },
    { axis: 'h', at: r.y1, from: r.x0, to: r.x1, side: 'back' },
    { axis: 'v', at: r.x0, from: r.y0, to: r.y1, side: 'left' },
    { axis: 'v', at: r.x1, from: r.y0, to: r.y1, side: 'right' },
  ];
}

/** Subtract intervals [[lo, hi], ...] from [from, to]; returns what is left. */
export function subtractIntervals(from, to, cuts) {
  let parts = [[from, to]];
  for (const [lo, hi] of cuts) {
    const next = [];
    for (const [a, b] of parts) {
      if (hi <= a + 1e-6 || lo >= b - 1e-6) { next.push([a, b]); continue; }
      if (lo > a + 1e-6) next.push([a, lo]);
      if (hi < b - 1e-6) next.push([hi, b]);
    }
    parts = next;
  }
  return parts.filter(([a, b]) => b - a > 1e-3);
}

/** Parts of an edge of room r that no other room touches: these are exterior wall runs. */
export function exteriorRuns(r, others) {
  const out = [];
  for (const e of edges(r)) {
    const cuts = [];
    for (const o of others) {
      if (o === r) continue;
      for (const f of edges(o)) {
        if (f.axis !== e.axis || !near(f.at, e.at)) continue;
        const lo = Math.max(e.from, f.from);
        const hi = Math.min(e.to, f.to);
        if (hi - lo > 1e-3) cuts.push([lo, hi]);
      }
    }
    for (const [from, to] of subtractIntervals(e.from, e.to, cuts)) out.push({ axis: e.axis, at: e.at, from, to, side: e.side });
  }
  return out;
}

export const segPoint = (seg, t) => (seg.axis === 'h' ? [t, seg.at] : [seg.at, t]);
export const segEnds = (seg) => [segPoint(seg, seg.from), segPoint(seg, seg.to)];
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Distance from point p to segment ab. */
export function pointSegDist(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L2 = dx * dx + dy * dy;
  if (L2 < EPS) return dist(p, a);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
  return dist(p, [a[0] + t * dx, a[1] + t * dy]);
}

export function boundaryDist(p, r) {
  const c = corners(r);
  let best = Infinity;
  for (let i = 0; i < 4; i++) best = Math.min(best, pointSegDist(p, c[i], c[(i + 1) % 4]));
  return best;
}

/** Ray from o in direction d against segment ab: distance along the ray, or Infinity. */
export function raySeg(o, d, a, b) {
  const ex = b[0] - a[0];
  const ey = b[1] - a[1];
  const den = d[0] * ey - d[1] * ex;
  if (Math.abs(den) < 1e-12) return Infinity;
  const wx = a[0] - o[0];
  const wy = a[1] - o[1];
  const t = (wx * ey - wy * ex) / den;
  const u = (wx * d[1] - wy * d[0]) / den;
  return t > 1e-9 && u >= -1e-9 && u <= 1 + 1e-9 ? t : Infinity;
}

export function polygonArea(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % pts.length];
    s += x0 * y1 - x1 * y0;
  }
  return Math.abs(s) / 2;
}

export function pointInRect(p, r, tol = 0) {
  return p[0] >= r.x0 - tol && p[0] <= r.x1 + tol && p[1] >= r.y0 - tol && p[1] <= r.y1 + tol;
}

/** Small seeded random generator so a given seed always gives the same plans. */
export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

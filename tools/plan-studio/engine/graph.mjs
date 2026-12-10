// The room graph: rooms are nodes, doors and openings are edges. It is built the same way the
// inspector's plan_to_graph.py builds it (room center to opening to room center), so walk lengths
// here and in the inspector agree.

import { center, dist } from './geometry.mjs';

export function buildGraph(rooms, plan) {
  const byName = Object.fromEntries(rooms.map((r) => [r.name, r]));
  const nodes = Object.fromEntries(rooms.map((r) => [r.name, { name: r.name, type: r.type, zone: r.zone, center: center(r.rect) }]));
  nodes.outside = { name: 'outside', type: 'outside', zone: 'outside', center: [0, 0] };
  const adj = Object.fromEntries(Object.keys(nodes).map((k) => [k, []]));
  const add = (a, b, via, clearIn, point, passable = true) => {
    const ca = a === 'outside' ? point : nodes[a].center;
    const cb = b === 'outside' ? point : nodes[b].center;
    const len = dist(ca, point) + dist(point, cb) + (a === 'outside' || b === 'outside' ? 2 : 0);
    const e = { a, b, via, clearIn, point, len, passable };
    if (passable) { adj[a].push({ to: b, e }); adj[b].push({ to: a, e }); }
    return e;
  };
  const edgesOut = [];
  for (const d of plan.doors) {
    const pt = d.seg.axis === 'h' ? [d.c, d.seg.at] : [d.seg.at, d.c];
    const [a, b] = d.rooms;
    if (d.kind === 'garage') { edgesOut.push(add(a, 'outside', 'garage door', d.w * 12, pt, false)); continue; }
    const clear = d.kind === 'slider' ? (d.w * 12) / 2 : d.w * 12;
    edgesOut.push(add(a, b, d.kind, clear, pt));
  }
  for (const o of plan.opens) {
    const t = (o.gap[0] + o.gap[1]) / 2;
    const pt = o.seg.axis === 'h' ? [t, o.seg.at] : [o.seg.at, t];
    const gapW = o.gap[1] - o.gap[0];
    if (o.seg.len >= 3 && gapW >= 2.5) edgesOut.push(add(o.a, o.b, 'open', Math.min(gapW, 8) * 12, pt));
  }
  // Stairs join the floors: one edge per stair, as long as the walk up it.
  for (const st of plan.stairs || []) {
    const e = { a: st.a, b: st.b, via: 'stair', clearIn: st.clearIn, point: st.point, len: st.len, passable: true, stair: true };
    adj[st.a].push({ to: st.b, e }); adj[st.b].push({ to: st.a, e });
    edgesOut.push(e);
  }
  return { nodes, adj, edges: edgesOut, byName };
}

/** Shortest walk between two rooms. Outside is a destination, never a shortcut. */
export function shortest(g, from, to, ok = () => true) {
  if (!g.nodes[from] || !g.nodes[to]) return null;
  const d = { [from]: 0 };
  const prev = {};
  const done = new Set();
  for (;;) {
    let cur = null;
    for (const k of Object.keys(d)) if (!done.has(k) && (cur === null || d[k] < d[cur])) cur = k;
    if (cur === null) return null;
    if (cur === to) break;
    done.add(cur);
    if (cur === 'outside') continue;
    for (const { to: nx, e } of g.adj[cur]) {
      if (nx === 'outside' && to !== 'outside') continue;
      if (nx !== to && !ok(nx)) continue;
      const nd = d[cur] + e.len;
      if (d[nx] === undefined || nd < d[nx]) { d[nx] = nd; prev[nx] = { from: cur, e }; }
    }
  }
  const path = [to];
  const es = [];
  let c = to;
  while (c !== from) { es.unshift(prev[c].e); c = prev[c].from; path.unshift(c); }
  const minClear = es.length ? Math.min(...es.map((e) => e.clearIn)) : Infinity;
  return { len: d[to], path, edges: es, minClear, crossed: path.slice(1, -1) };
}

export const neighbors = (g, n) => (g.adj[n] || []).map((x) => x.to);

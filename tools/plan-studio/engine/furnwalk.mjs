// Furnished walks (Chris 2026-12-02: walk checks on the furnished plan). The room graph measures a
// walk from room center to doorway to room center in straight lines, as if the rooms were empty.
// Here each room is walked the way a person would with the furniture in place: on a 36 in path
// (FR 2), around the beds, sofas, tables, counters and appliances, from doorway to doorway. The
// legs are the ones the meal test and the morning rush use, so the two can be set side by side.

import { center } from './geometry.mjs';
import { grid, PATH } from './furnish.mjs';
import { viaPantry } from './walks.mjs';

const R = PATH.through;
const STEP = 0.25;

/** A graph of doorway points, walked through each furnished room. */
export function furnishedGraph(rooms, plan, fixtures, anchorAt = null) {
  const objs = fixtures.filter((f) => f.rect);
  const byRoom = {};
  for (const o of objs) (byRoom[o.room] ||= []).push(o);
  // Portals: every door but the garage door, and every open connection wide enough to walk.
  const portals = [];
  plan.doors.forEach((d, i) => { if (d.kind !== 'garage' && !d.exterior) portals.push({ id: `d${i}`, rooms: d.rooms, seg: d.seg, c: d.c, gap: null, clearIn: d.kind === 'slider' ? (d.w * 12) / 2 : d.w * 12 }); });
  // A wide opening is crossed anywhere along it, and on a slant: points a foot apart, each side its
  // own point `R` in from the opening, joined across to the points on the other side within 2 ft.
  // So a walk cannot enter at one end of a long opening and leave the other room from the far end.
  plan.opens.forEach((o, i) => {
    const gw = o.gap[1] - o.gap[0];
    if (o.seg.len < 3 || gw < 2.5) return;
    const n = Math.max(1, Math.floor(gw - 2 * R) + 1);
    const lead = (gw - (n - 1)) / 2;
    for (let k = 0; k < n; k++) portals.push({ id: `o${i}.${k}`, open: i, rooms: [o.a, o.b], seg: o.seg, c: o.gap[0] + lead + k });
  });
  const adj = {};
  const link = (a, b, len, room) => { (adj[a] ||= []).push({ to: b, len, room }); (adj[b] ||= []).push({ to: a, len, room }); };
  const anchors = {};
  const sides = {};
  for (const room of rooms) {
    const list = byRoom[room.name] || [];
    const blocking = [...list.map((o) => o.rect), ...list.flatMap((o) => o.zones.filter((z) => z.path === false).map((z) => z.rect))];
    const g = grid(room, blocking, R, STEP);
    const mine = portals.filter((p) => p.rooms.includes(room.name));
    // Where each portal lands inside the room, `R` in from the wall; an open connection lands anywhere along it.
    const inner = (p) => {
      const s = (p.seg.axis === 'h' ? (room.rect.y0 >= p.seg.at - 1e-6 ? 1 : -1) : (room.rect.x0 >= p.seg.at - 1e-6 ? 1 : -1));
      return [p.seg.axis === 'h' ? [p.c, p.seg.at + s * R] : [p.seg.at + s * R, p.c]];
    };
    // A door is one point in its opening, `R` from where the walk turns in each room; an open
    // connection has a point on each side.
    const fields = mine.map((p) => {
      const ks = inner(p).map((q) => g.near(q)).filter((k) => k >= 0);
      const id = p.open === undefined ? p.id : `${p.id}|${room.name}`;
      return { p, id, off: p.open === undefined ? R : 0, ks, D: ks.length ? g.walk(ks) : null };
    });
    for (const f of fields) if (f.p.open !== undefined && f.ks.length) (sides[f.p.open] ||= []).push({ room: room.name, c: f.p.c, id: f.id });
    // The room's own point, for a walk that starts or ends here: the reachable spot nearest its center
    // (or nearest the point given for it).
    const reach = fields.find((f) => f.D);
    const aKey = `@${room.name}`;
    if (reach) {
      const ak = g.nearestReached(reach.D, anchorAt?.[room.name] || center(room.rect));
      anchors[room.name] = { cell: ak, point: g.at(ak) };
      for (const f of fields) if (f.D && f.D[ak] < Infinity) link(aKey, f.id, f.D[ak] + f.off, room.name);
    } else anchors[room.name] = null;
    for (let i = 0; i < fields.length; i++) for (let j = i + 1; j < fields.length; j++) {
      const a = fields[i]; const b = fields[j];
      if (!a.D || !b.ks.length) continue;
      const d = Math.min(...b.ks.map((k) => a.D[k]));
      if (d < Infinity) link(a.id, b.id, d + a.off + b.off, room.name);
    }
  }
  for (const list of Object.values(sides)) for (const a of list) for (const b of list) {
    if (a.room < b.room && Math.abs(a.c - b.c) <= 2 + 1e-6) link(a.id, b.id, Math.hypot(2 * R, a.c - b.c), 'opening');
  }
  for (const st of plan.stairs || []) link(`@${st.a}`, `@${st.b}`, st.len, 'stair');
  const through = new Set(rooms.filter((r) => r.type === 'stair').map((r) => `@${r.name}`));
  return { adj, anchors, portals, through };
}

/** Shortest furnished walk from one room's own point to another's. */
export function furnishedShortest(fg, from, to) {
  const s = `@${from}`; const t = `@${to}`;
  if (!fg.adj[s] || !fg.adj[t]) return null;
  const D = { [s]: 0 }; const prev = {}; const done = new Set();
  for (;;) {
    let cur = null;
    for (const k of Object.keys(D)) if (!done.has(k) && (cur === null || D[k] < D[cur])) cur = k;
    if (cur === null) return null;
    if (cur === t) break;
    done.add(cur);
    // A room's own point is a start or an end, never a stop on the way, except the stair's, where the
    // walk changes floors.
    if (cur.startsWith('@') && cur !== s && !fg.through.has(cur)) continue;
    for (const { to: nx, len, room } of fg.adj[cur] || []) {
      const nd = D[cur] + len;
      if (D[nx] === undefined || nd < D[nx]) { D[nx] = nd; prev[nx] = { from: cur, room }; }
    }
  }
  const through = [];
  for (let c = t; c !== s; c = prev[c].from) if (!through.length || through[0] !== prev[c].room) through.unshift(prev[c].room);
  return { len: D[t], path: [...new Set(through.filter((r) => r !== 'stair' && r !== 'opening'))] };
}

/**
 * The meal-test and morning-rush legs, each walked on the same 36 in path twice: through the empty
 * rooms and around the furniture. The difference is what the furniture costs the walk.
 */
export function furnishedWalks(graph, rooms, plan, fixtures) {
  const fg = furnishedGraph(rooms, plan, fixtures);
  // The empty walk starts and ends where the furnished one does, so only the furniture differs.
  const fg0 = furnishedGraph(rooms, plan, [], Object.fromEntries(Object.entries(fg.anchors).filter(([, a]) => a).map(([n, a]) => [n, a.point])));
  const has = (n) => !!graph.nodes[n];
  const out = has('Garage') ? 'Garage' : 'Entry';
  const legs = [
    // Groceries go through a walk-through pantry when there is one (Chris 2026-12-02).
    ...(viaPantry(graph) ? [['grocery', 'Garage', 'Pantry'], ['grocery', 'Pantry', 'Kitchen']] : [['grocery', 'Garage', 'Kitchen']]),
    ['gather', 'Pantry', 'Kitchen'],
    ['hot carry', 'Kitchen', 'Dining'],
    ['guest', 'Entry', has('Powder') ? 'Powder' : 'Hall Bath'],
    ['morning A', 'Primary Bedroom', 'Primary Bath'], ['morning A', 'Primary Bath', 'Kitchen'],
    ['morning B', 'Bedroom 2', 'Hall Bath'], ['morning B', 'Hall Bath', 'Kitchen'],
    ['morning C', 'Bedroom 3', 'Kitchen'],
    ['leaving', 'Kitchen', out],
  ].filter(([, a, b]) => has(a) && has(b));
  const rows = legs.map(([route, a, b]) => {
    const e = furnishedShortest(fg0, a, b);
    const f = furnishedShortest(fg, a, b);
    const empty = e ? e.len : null;
    const furnished = f ? f.len : null;
    return { route, from: a, to: b, empty, furnished, extra: empty != null && furnished != null ? furnished - empty : null, path: f ? f.path : [] };
  });
  const flags = [];
  for (const r of rows) {
    if (r.empty != null && r.furnished == null) flags.push(`With the furniture in, there is no 36 in walk from ${r.from} to ${r.to}.`);
    else if (r.extra != null && r.extra > 5 && r.furnished > 1.25 * r.empty) flags.push(`The furniture adds ${Math.round(r.extra)} ft to the walk from ${r.from} to ${r.to} (${Math.round(r.empty)} ft empty, ${Math.round(r.furnished)} ft furnished).`);
  }
  const ok = rows.filter((r) => r.empty && r.furnished);
  const fit = ok.length ? ok.reduce((s, r) => s + Math.min(1, r.empty / r.furnished), 0) / ok.length : 0;
  return { rows, flags, fit, morning: ['morning A', 'morning B', 'morning C', 'leaving'].reduce((s, k) => s + rows.filter((r) => r.route === k).reduce((t, r) => t + (r.furnished || 0), 0), 0) };
}


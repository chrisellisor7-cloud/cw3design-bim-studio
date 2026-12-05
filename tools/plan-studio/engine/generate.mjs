// The generator, in the order the spec sets: program, adjacency, circulation, rooms, doors and
// windows, then the designReview gate, then scoring of the plans that passed. A plan that fails
// review keeps its failures so the app can say why, but it is never scored, priced or drawn.
// A two-story house runs doors, windows and furnishing one floor at a time, then joins the floors
// at the stair for the walks.

import { buildProgram } from './program.mjs';
import { buildAdjacency } from './adjacency.mjs';
import * as ranch from './templates/gallery-ranch.mjs';
import * as twoStory from './templates/two-story.mjs';
import { buildOpenings, laundrySpec } from './openings.mjs';
import { placeFixtures } from './furnish.mjs';
import { buildGraph } from './graph.mjs';
import { designReview } from './review.mjs';
import { mealTest, morningRush } from './walks.mjs';
import { furnishedWalks } from './furnwalk.mjs';
import { sightlines } from './sightlines.mjs';
import { daylight } from './daylight.mjs';
import { scorePlan } from './score.mjs';
import { agreement, tatamiFit, TATAMI } from './foundations.mjs';
import { alarms } from './stair.mjs';
import { rng, area, overlaps } from './geometry.mjs';

// two-story is the default (Chris, 2026-12-02: the most common house built in the Pacific
// division); the one-story gallery ranch is the second option.
export const MAIN_HEAD = 8; // window head height on a 9 ft main floor, ft

export const TEMPLATES = {
  'two-story': { layout: twoStory.layout, sampleParams: twoStory.sampleParams, stories: 2, label: 'Two-story' },
  'gallery-ranch': { layout: ranch.layout, sampleParams: ranch.sampleParams, stories: 1, label: 'One-story ranch' },
};

/** Run every step for one set of template dimensions. */
export function buildPlan(model, params) {
  const tpl = TEMPLATES[model.template];
  if (!tpl) return { ok: false, error: `Unknown template ${model.template}.` };
  const brief = { ...model.brief, stories: tpl.stories };
  const program = model.program || buildProgram(brief);
  if (!program.ok) return { ok: false, error: program.error };
  const adjacency = model.adjacency || buildAdjacency(tpl.stories);
  const lay = tpl.layout(params);
  const specs = Object.fromEntries(program.rooms.map((s) => [s.name, s]));
  const rooms = lay.rooms.map((r) => ({ ...(specs[r.name] || { type: 'room', zone: 'private', habitable: false }), name: r.name, rect: r.rect, level: r.level ?? 0 }));
  const levels = [...new Set(rooms.map((r) => r.level))].sort((a, b) => a - b);
  const options = model.options || {};
  // Genkan option: the entry also holds a shoe cabinet.
  if (options.genkan) for (const r of rooms.filter((q) => q.type === 'entry')) r.objects = [...(r.objects || ['coat']), 'getabako'];
  // Fireplace option: a direct-vent gas fireplace with the TV above it, in place of the TV wall.
  if (options.fireplace) for (const r of rooms.filter((q) => q.type === 'living')) r.objects = ['fireplace', 'sofa'];

  // Doors, windows and objects, one floor at a time.
  const floors = levels.map((L) => {
    const rl = rooms.filter((r) => r.level === L);
    const names = new Set(rl.map((r) => r.name));
    const adjL = adjacency.filter((l) => names.has(l.a) && names.has(l.b));
    const reserve = (lay.landings || []).filter((z) => z.level === L).map(({ also, ...z }) => z);
    const plan = buildOpenings(rl, adjL, { doorEnd: lay.params.doorEnd, reserve, fireplace: !!options.fireplace });
    laundrySpec(rl, plan);
    // A two-story house has a 9 ft main floor (the stair is drawn for it), and 9 ft ceilings carry
    // 8 ft window and slider heads in common US practice (CHOSEN). Sills stay where they were, so
    // each window only grows taller. Upstairs keeps 8 ft ceilings and 6 ft 10 in heads.
    if (tpl.stories === 2 && L === 0) for (const w of plan.windows) w.head = MAIN_HEAD;
    if (L === 0 && lay.stair) {
      const c = lay.stair.centerWall;
      plan.walls.push({ id: 'stair', axis: c.axis, at: c.at, from: c.from, to: c.to, rooms: ['Stair', 'Stair'], exterior: false, garage: false, thickness: c.thickness, stair: true });
    }
    const fixtures = placeFixtures(rl, plan, { stories: tpl.stories, toiletNiche: options.toiletNiche });
    for (const x of [...plan.walls, ...plan.doors, ...plan.windows, ...plan.opens, ...plan.zones]) x.level = L;
    for (const f of fixtures.fixtures) f.level = L;
    return { level: L, rooms: rl, plan, fixtures };
  });
  const plan = mergePlans(floors);
  // A bedroom over the laundry: the laundry ceiling gets sound insulation too (FR 3 noise zoning).
  for (const l of rooms.filter((r) => r.type === 'laundry')) {
    const over = rooms.filter((r) => r.level === l.level + 1 && ['bed', 'primary'].includes(r.type) && overlaps(r.rect, l.rect));
    if (over.length) plan.ceilings.push({ room: l.name, assembly: 'sound: insulated joist bay, resilient channel, 5/8 in gypsum', why: `${over.map((r) => r.name).join(', ')} above` });
  }
  if (lay.stair) {
    const st = lay.stair;
    const lower = rooms.find((r) => r.type === 'stair' && r.level === 0);
    const upper = rooms.find((r) => r.type === 'stair' && r.level === 1);
    const mid = (st.bottom.x[0] + st.bottom.x[1]) / 2;
    const yIn = (r) => (r.rect.y0 + r.rect.y1) / 2;
    const len = Math.max(1, st.walk - Math.abs(st.bottom.y - yIn(lower)) - Math.abs(st.top.y - yIn(upper)));
    plan.stairs = [{ a: lower.name, b: upper.name, clearIn: st.clearIn, point: [mid, st.bottom.y], len, walk: st.walk }];
    plan.stair = st;
    plan.voids = [{ level: 1, room: upper.name, rect: st.rect, why: 'open to the stair below; the stair is counted once, on the main floor' }];
  }
  plan.alarms = alarms(rooms, { attachedGarage: rooms.some((r) => r.zone === 'garage') });
  const fixtures = { fixtures: floors.flatMap((f) => f.fixtures.fixtures), problems: floors.flatMap((f) => f.fixtures.problems), doorMoves: floors.flatMap((f) => f.fixtures.doorMoves) };
  const graph = buildGraph(rooms, plan);
  const review = designReview({ program, adjacency, rooms, plan, fixtures, graph, floors });
  if (options.genkan) for (const f of floors) {
    const g = genkanZone(f.rooms, f.plan);
    if (g) { f.plan.genkan = g; plan.genkan = g; }
  }
  const out = { ok: true, options, site: model.site || null, template: model.template, stories: tpl.stories, params: lay.params, footprint: lay.footprint, circulation: lay.circulation, program, adjacency, rooms, plan, floors, fixtures, graph, review, score: null };
  if (!review.pass) return out;
  const main = floors[0];
  const meal = mealTest(graph, fixtures.fixtures);
  const rush = morningRush(graph);
  // The same routes walked around the furniture (Chris 2026-12-02). A route the furniture closes is a
  // hard failure, like a blocked doorway; one it only lengthens is scored.
  const furnished = furnishedWalks(graph, rooms, plan, fixtures.fixtures);
  const closed = furnished.rows.filter((r) => r.empty != null && r.furnished == null);
  for (const r of closed) review.checks.push({ id: 'furnished-walk', rule: `With the furniture in, a 36 in walk from ${r.from} to ${r.to}`, ok: false, detail: 'no route', source: 'FR 2 (36 in route); Chris 2026-12-02' });
  review.checks.push({ id: 'furnished-walk', rule: 'Every daily route still walks on a 36 in path with the furniture in', ok: !closed.length, detail: `${furnished.rows.length} routes walked`, source: 'FR 2 (36 in route); Chris 2026-12-02' });
  if (closed.length) { review.pass = false; review.failures.push(...review.checks.filter((c) => c.id === 'furnished-walk' && !c.ok)); out.walks = { meal: null, rush: null, furnished }; return out; }
  for (const f of furnished.flags) review.flags.push({ id: 'furnished-walk', rule: 'Furniture keeps the daily routes short', detail: f, source: 'Chris 2026-12-02 (furnished walk checks)' });
  const sight = sightlines(main.rooms, main.plan, main.fixtures);
  const light = daylight(rooms, plan);
  out.walks = { meal, rush, furnished };
  out.sight = sight;
  out.light = light;
  out.agreement = agreement({ rooms, plan, fixtures, sight, graph, options, northDeg: model.site?.northDeg ?? null, floors }, model.layers);
  out.score = scorePlan({ meal, rush, furnished, sight, light, heated: review.heated, rooms, fixtures: fixtures.fixtures, agreement: out.agreement, prefs: review.prefs });
  // Tatami option: rank plans whose bedrooms and office come to whole tatami ahead of the rest.
  if (options.tatami) {
    const fit = tatamiFit(rooms);
    out.score.parts.tatami = fit;
    out.score.total += TATAMI.weight * fit.share;
  }
  return out;
}

/** One plan from the floors: every list joined, each item tagged with its level, walls renumbered. */
export function mergePlans(floors) {
  const plan = { walls: [], doors: [], opens: [], windows: [], zones: [], runsByRoom: {}, problems: [], fans: [], repairs: [], ceilings: [], levels: floors.map((f) => f.plan) };
  for (const f of floors) {
    for (const k of ['walls', 'doors', 'opens', 'windows', 'zones', 'problems', 'fans', 'repairs']) plan[k].push(...(f.plan[k] || []));
    Object.assign(plan.runsByRoom, f.plan.runsByRoom);
  }
  plan.walls.forEach((w, i) => { w.id = `W${i + 1}`; });
  return plan;
}

/** Heated floor area: every room but the garage, less the open stairwell over the stair. */
export function heatedArea(rooms, plan) {
  const house = rooms.filter((r) => r.zone !== 'garage').reduce((s, r) => s + area(r.rect), 0);
  return house - (plan.voids || []).reduce((s, v) => s + area(v.rect), 0);
}

const signature = (p) => JSON.stringify(p.upperOrder
  ? [p.upperOrder.join('/'), p.suite, p.lower, p.mirror, p.depth, p.foyer, p.kitchen, p.dining, p.upperFront]
  : [p.frontOrder.join('/'), p.suiteOrder, p.mirror, p.front, p.back, p.hall, Math.round(p.kitchen), Math.round(p.dining)]);

/**
 * Search the template's dimensions and return the best passing plans.
 * stats.rejected counts why candidates failed, so the app can show what the gate is doing.
 */
export function generateOptions(model, { count = 3, tries = 600, seed = 1 } = {}) {
  const tpl = TEMPLATES[model.template];
  if (!tpl) return { options: [], stats: { tried: 0, passed: 0, rejected: {} }, error: `Unknown template ${model.template}.` };
  const rand = rng(seed);
  const passing = [];
  const rejected = {};
  let tried = 0;
  for (; tried < tries; tried++) {
    const plan = buildPlan(model, tpl.sampleParams(rand, model.options || {}));
    if (!plan.ok) return { options: [], stats: { tried, passed: 0, rejected }, error: plan.error };
    if (!plan.review.pass) {
      for (const f of plan.review.failures) rejected[f.id] = (rejected[f.id] || 0) + 1;
      continue;
    }
    passing.push(plan);
  }
  passing.sort((a, b) => b.score.total - a.score.total);
  const seen = new Set();
  const options = [];
  for (const p of passing) {
    const s = signature(p.params);
    if (seen.has(s)) continue;
    seen.add(s);
    options.push(p);
    if (options.length >= count) break;
  }
  return { options, stats: { tried, passed: passing.length, rejected } };
}

// Genkan (Japanese layout option): the floor just inside the front door, tiled for shoes off. It is
// built flush with the threshold, because IRC R311.3.1 (2023 ORSC) keeps the floor inside the
// required egress door within 1.5 in of the threshold; the traditional step up into the house
// (agari-kamachi) is listed as a conflict for Chris instead. 4 ft deep (CHOSEN), across the entry.
export const GENKAN = { depth: 4, drop: 0 };
export function genkanZone(rooms, plan) {
  const d = plan.doors.find((q) => q.exterior && q.kind === 'door' && rooms.find((r) => r.name === q.rooms[0])?.type === 'entry');
  if (!d) return null;
  const e = rooms.find((r) => r.name === d.rooms[0]).rect;
  const deep = Math.min(GENKAN.depth, (d.seg.axis === 'h' ? e.y1 - e.y0 : e.x1 - e.x0) / 2);
  let r;
  if (d.seg.axis === 'h') r = Math.abs(d.seg.at - e.y0) < 1e-6 ? { x0: e.x0, y0: e.y0, x1: e.x1, y1: e.y0 + deep } : { x0: e.x0, y0: e.y1 - deep, x1: e.x1, y1: e.y1 };
  else r = Math.abs(d.seg.at - e.x0) < 1e-6 ? { x0: e.x0, y0: e.y0, x1: e.x0 + deep, y1: e.y1 } : { x0: e.x1 - deep, y0: e.y0, x1: e.x1, y1: e.y1 };
  return { room: d.rooms[0], rect: r, dropIn: GENKAN.drop, finish: 'tile, flush with the threshold', code: 'IRC R311.3.1 (2023 ORSC)' };
}

// The generator, in the order the spec sets: program, adjacency, circulation, rooms, doors and
// windows, then the designReview gate, then scoring of the plans that passed. A plan that fails
// review keeps its failures so the app can say why, but it is never scored, priced or drawn.

import { buildProgram } from './program.mjs';
import { buildAdjacency } from './adjacency.mjs';
import { layout, sampleParams } from './templates/gallery-ranch.mjs';
import { buildOpenings, laundrySpec } from './openings.mjs';
import { placeFixtures } from './furnish.mjs';
import { buildGraph } from './graph.mjs';
import { designReview } from './review.mjs';
import { mealTest, morningRush } from './walks.mjs';
import { sightlines } from './sightlines.mjs';
import { daylight } from './daylight.mjs';
import { scorePlan } from './score.mjs';
import { agreement } from './foundations.mjs';
import { rng } from './geometry.mjs';

export const TEMPLATES = { 'gallery-ranch': { layout, sampleParams } };

/** Run every step for one set of template dimensions. */
export function buildPlan(model, params) {
  const program = model.program || buildProgram(model.brief);
  if (!program.ok) return { ok: false, error: program.error };
  const adjacency = model.adjacency || buildAdjacency();
  const tpl = TEMPLATES[model.template];
  if (!tpl) return { ok: false, error: `Unknown template ${model.template}.` };
  const lay = tpl.layout(params);
  const specs = Object.fromEntries(program.rooms.map((s) => [s.name, s]));
  const rooms = lay.rooms.map((r) => ({ ...(specs[r.name] || { type: 'room', zone: 'private', habitable: false }), name: r.name, rect: r.rect }));
  const plan = buildOpenings(rooms, adjacency, { doorEnd: lay.params.doorEnd });
  laundrySpec(rooms, plan);
  const fixtures = placeFixtures(rooms, plan);
  const graph = buildGraph(rooms, plan);
  const review = designReview({ program, adjacency, rooms, plan, fixtures, graph });
  const out = { ok: true, template: model.template, params: lay.params, footprint: lay.footprint, circulation: lay.circulation, program, adjacency, rooms, plan, fixtures, graph, review, score: null };
  if (!review.pass) return out;
  const meal = mealTest(graph, fixtures.fixtures);
  const rush = morningRush(graph);
  const sight = sightlines(rooms, plan, fixtures);
  const light = daylight(rooms, plan);
  out.walks = { meal, rush };
  out.sight = sight;
  out.light = light;
  out.agreement = agreement({ rooms, plan, fixtures, sight, graph }, model.layers);
  out.score = scorePlan({ meal, rush, sight, light, heated: review.heated, rooms, fixtures: fixtures.fixtures, agreement: out.agreement });
  return out;
}

const signature = (p) => JSON.stringify([p.frontOrder.join('/'), p.suiteOrder, p.mirror, p.front, p.back, p.hall, Math.round(p.kitchen), Math.round(p.dining)]);

/**
 * Search the template's dimensions and return the best passing plans.
 * stats.rejected counts why candidates failed, so the app can show what the gate is doing.
 */
export function generateOptions(model, { count = 3, tries = 600, seed = 1 } = {}) {
  const tpl = TEMPLATES[model.template];
  const rand = rng(seed);
  const passing = [];
  const rejected = {};
  let tried = 0;
  for (; tried < tries; tried++) {
    const plan = buildPlan(model, tpl.sampleParams(rand));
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

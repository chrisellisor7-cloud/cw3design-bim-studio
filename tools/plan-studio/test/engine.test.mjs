// Engine tests: run with `node --test test/` from tools/plan-studio.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createHouseModel } from '../engine/model.mjs';
import { buildProgram, HABITABLE_TYPES } from '../engine/program.mjs';
import { rect, aspect, sharedEdge, overlaps } from '../engine/geometry.mjs';
import { generateOptions, buildPlan } from '../engine/generate.mjs';
import { LIMITS } from '../engine/review.mjs';
import { proportionFit, IDEAL_ASPECT } from '../engine/score.mjs';
import { toCw3Plan2 } from '../engine/export.mjs';
import { planSVG } from '../engine/svg.mjs';

const model = createHouseModel();
const run = generateOptions(model, { count: 3, tries: 400, seed: 1 });
const best = run.options[0];

test('the house model starts blank, with no site baked in', () => {
  assert.equal(model.schema, 'cw3-house/1');
  assert.equal(model.site, null);
  assert.equal(model.plan, null);
});

test('program lists every room with a reason and the primary bedroom is the largest bedroom', () => {
  const p = buildProgram(model.brief);
  assert.ok(p.ok);
  const beds = p.rooms.filter((r) => r.type === 'bed' || r.type === 'primary');
  const primary = beds.find((r) => r.type === 'primary');
  for (const b of beds) assert.ok(primary.target >= b.target);
  for (const r of p.rooms) assert.ok(r.reason, `${r.name} has no reason`);
});

test('geometry finds shared edges and overlaps', () => {
  const a = rect(0, 0, 10, 10), b = rect(10, 2, 20, 8);
  assert.equal(sharedEdge(a, b).len, 6);
  assert.ok(!overlaps(a, b));
  assert.equal(aspect(rect(0, 0, 13, 10)), 1.3);
});

test('the generator returns passing plans only', () => {
  assert.ok(run.options.length >= 1, 'no plan passed');
  for (const o of run.options) {
    assert.ok(o.review.pass);
    assert.ok(o.score && o.score.total > 0);
  }
});

test('circulation is laid out and halls are at least 36 in', () => {
  const halls = best.rooms.filter((r) => r.type === 'hall');
  assert.ok(halls.length >= 1);
  for (const h of halls) assert.ok(Math.min(h.rect.x1 - h.rect.x0, h.rect.y1 - h.rect.y0) >= 3);
});

test('every habitable room is within the golden-ratio cap, at least 7 ft and 70 sf', () => {
  assert.equal(LIMITS.aspect, 1.62);
  for (const o of run.options)
    for (const r of o.rooms.filter((x) => HABITABLE_TYPES.has(x.type))) {
      const w = r.rect.x1 - r.rect.x0, d = r.rect.y1 - r.rect.y0;
      assert.ok(aspect(r.rect) <= 1.62 + 1e-9, `${r.name} ${aspect(r.rect)}`);
      assert.ok(Math.min(w, d) >= 7 && w * d >= 70, r.name);
    }
});

test('the review rejects a plan with a bath too small for its fixtures', () => {
  const broken = buildPlan(model, { ...best.params, hallBath: 4.5 });
  assert.equal(broken.review.pass, false);
  assert.equal(broken.score, null);
});

test('a failing plan cannot be drawn', () => {
  const broken = buildPlan(model, { ...best.params, hallBath: 4.5 });
  assert.throws(() => planSVG(broken));
});

test('proportion score peaks at 1:1.3 and eases toward square and the cap', () => {
  assert.equal(proportionFit(IDEAL_ASPECT), 1);
  assert.ok(proportionFit(1.0) < 1 && proportionFit(1.0) > 0);
  assert.ok(proportionFit(1.62) < 1 && proportionFit(1.62) > 0);
  assert.ok(proportionFit(1.2) > proportionFit(1.0));
  assert.ok(proportionFit(1.4) > proportionFit(1.6));
});

test('export writes cw3-plan/2 with rooms, walls and openings', () => {
  const j = toCw3Plan2(best, { label: 'test' });
  assert.equal(j.schema, 'cw3-plan/2');
  const L = j.levels[0];
  assert.ok(L.rooms.length >= 15 && L.walls.length > 0 && L.openings.length > 0);
});

const INSPECTOR = process.env.CW3_INSPECTOR;
test('the Python inspector passes the best plan', { skip: !(INSPECTOR && existsSync(INSPECTOR)) && 'set CW3_INSPECTOR to layout_checks.py' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'cw3-'));
  const file = join(dir, 'plan.json');
  writeFileSync(file, JSON.stringify(toCw3Plan2(best, { label: 'test' })));
  execFileSync('python3', [INSPECTOR, file, join(dir, 'out.json')], { cwd: join(INSPECTOR, '..'), stdio: 'pipe' });
});

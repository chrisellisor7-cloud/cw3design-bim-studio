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
import { LIMITS, toiletsSeenFromFront } from '../engine/review.mjs';
import { proportionFit, IDEAL_ASPECT } from '../engine/score.mjs';
import { toCw3Plan2 } from '../engine/export.mjs';
import { planSVG } from '../engine/svg.mjs';
import { plumbingChecks, makeObject } from '../engine/furnish.mjs';
import { toiletExposure } from '../engine/privacy.mjs';
import { draftingSheets, ftin as draftFtin } from '../engine/drafting.mjs';

const model = createHouseModel();
const run = generateOptions(model, { count: 3, tries: 60, seed: 1 });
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

test('plumbing code: a toilet 12 in from a wall and 18 in from the far wall fails 402.5', () => {
  const room = { name: 'Bath', type: 'bath', rect: rect(0, 0, 5, 5) };
  const run = { axis: 'h', at: 0, side: 'front', from: 0, to: 5 };
  const ok = makeObject(room, 'toilet', run, 1.5, 2.5);
  assert.ok(plumbingChecks(room, [ok]).every((c) => c.ok));
  const tight = makeObject(room, 'toilet', run, -0.25, 2.5); // centerline 12 in from the side wall
  assert.ok(plumbingChecks(room, [tight]).some((c) => !c.ok && /15 in/.test(c.label)));
  const shallow = { name: 'Bath', type: 'bath', rect: rect(0, 0, 5, 2.42 + 1.5) }; // 18 in in front
  assert.ok(plumbingChecks(shallow, [makeObject(shallow, 'toilet', run, 1.5, 2.5)]).some((c) => !c.ok && /21 in/.test(c.label)));
});

test('privacy: the open door leaf screens a toilet on its hinge side, and passing plans flag none in direct view', () => {
  // Bath above a hall; 3 ft door at x 0.5 to 3.5 swinging into the bath; toilet on the left wall behind the leaf.
  const bath = { name: 'Bath', type: 'bath', rect: rect(0, 4, 8, 12) };
  const hall = { name: 'Hall', type: 'hall', rect: rect(0, 0, 8, 4) };
  const rooms = [bath, hall];
  const d = { kind: 'door', rooms: ['Hall', 'Bath'], seg: { axis: 'h', at: 4, from: 0, to: 8 }, c: 2, w: 3, swingInto: 'Bath' };
  const toilet = { kind: 'toilet', room: 'Bath', rect: rect(0, 7.6, 2.42, 10.1) };
  const behind = toiletExposure(d, bath, hall, toilet, rooms, 'lo');
  const open = toiletExposure(d, bath, hall, toilet, rooms, 'hi');
  assert.ok(behind.exposure < open.exposure);
  for (const p of run.options) for (const t of p.fixtures.fixtures.filter((o) => o.kind === 'toilet')) assert.equal(t.privacy.direct, false);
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
  assert.equal(j.levels.length, 2);
  for (const L of j.levels) assert.ok(L.walls.length > 0 && L.openings.length > 0);
  assert.ok(j.levels.reduce((s, L) => s + L.rooms.length, 0) >= 20);
  assert.equal(j.stairs.length, 1);
  assert.equal(j.program.stories, 2);
});

test('the default house is two stories; the one-story ranch is the second option', () => {
  assert.equal(model.template, 'two-story');
  assert.ok(run.options.length >= 3, 'three passing two-story options from 60 tries');
  const ranch = generateOptions(createHouseModel({ template: 'gallery-ranch' }), { count: 1, tries: 60, seed: 1 });
  assert.ok(ranch.options.length >= 1 && ranch.options[0].stories === 1);
});

test('stair and two-story code gates: R311.7, R312.2, R314 and R315', async () => {
  const { STAIR_CODE, designStair, stairChecks } = await import('../engine/stair.mjs');
  const ids = Object.fromEntries(best.review.checks.map((c) => [c.id, c]));
  for (const id of ['stair-riser', 'stair-tread', 'stair-width', 'stair-headroom', 'stair-landing', 'stair-guard', 'stair-handrail', 'window-fall', 'alarms']) {
    assert.ok(ids[id], `${id} is checked`);
    assert.ok(best.review.checks.filter((c) => c.id === id).every((c) => c.ok), `${id} passes`);
  }
  const st = best.plan.stair;
  assert.ok(st.riser <= STAIR_CODE.riserMax && st.tread * 12 >= STAIR_CODE.treadMin && st.clearIn >= STAIR_CODE.widthMin);
  // A stair squeezed under a bedroom floor fails headroom, and a 32 in flight fails width.
  const s2 = designStair({ x0: 0 });
  const low = stairChecks(s2, { rooms: [{ name: 'Over', type: 'bed', level: 1, rect: s2.rect }], zones: [], fixtures: [] });
  assert.ok(low.some((c) => c.id === 'stair-headroom' && !c.ok));
  const narrow = { ...s2, clearIn: 32 };
  assert.ok(stairChecks(narrow, { rooms: [], zones: [], fixtures: [] }).some((c) => c.id === 'stair-width' && !c.ok));
  // Every upstairs window sill is at least 24 in, every bedroom has a smoke alarm, and the
  // sleeping floor has CO with the attached garage.
  for (const w of best.plan.windows.filter((q) => q.level === 1)) assert.ok(w.sill * 12 >= 24 - 1e-6);
  const al = best.plan.alarms;
  for (const r of best.rooms.filter((q) => q.type === 'bed' || q.type === 'primary')) assert.ok(al.some((a) => a.room === r.name && a.kind.includes('smoke')));
  assert.ok(al.some((a) => a.kind === 'co' && a.level === 1));
});

const INSPECTOR = process.env.CW3_INSPECTOR;
test('the Python inspector passes the best plan', { skip: !(INSPECTOR && existsSync(INSPECTOR)) && 'set CW3_INSPECTOR to layout_checks.py' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'cw3-'));
  const file = join(dir, 'plan.json');
  writeFileSync(file, JSON.stringify(toCw3Plan2(best, { label: 'test' })));
  execFileSync('python3', [INSPECTOR, file, join(dir, 'out.json')], { cwd: join(INSPECTOR, '..'), stdio: 'pipe' });
});

test('foundations: agreement score, conflict list, two entries and the primary-bath toilet niche', async () => {
  const { agreement, conflicts, bagua } = await import('../engine/foundations.mjs');
  const { buildPlan, TEMPLATES } = await import('../engine/generate.mjs');
  const { createHouseModel } = await import('../engine/model.mjs');
  const { rng } = await import('../engine/geometry.mjs');
  const rand = rng(3); let p = null;
  for (let i = 0; i < 20 && !(p && p.review.pass); i++) p = buildPlan(createHouseModel({ template: 'gallery-ranch' }), TEMPLATES['gallery-ranch'].sampleParams(rand));
  assert.ok(p.review.pass);
  const a = agreement(p);
  assert.ok(a.score > 0 && a.score <= 100);
  const ids = Object.fromEntries(a.rows.map((r) => [r.id, r.follows]));
  assert.equal(ids['family-entry'], true);
  assert.equal(ids['coat-closet'], true);
  assert.ok(conflicts().every((c) => c.for.length && c.against.length));
  assert.ok(!conflicts().some((c) => /genkan|garage/i.test(c.practice)), 'entry conflict resolved by two entries');
  assert.equal(bagua(p.rooms).cells.length, 9);
  // Feng shui off: its rows drop out but gates and the plan are unchanged.
  const off = agreement(p, { fengShui: false, japanese: false });
  assert.ok(off.rows.every((r) => !r.agree.includes('feng shui') || r.agree.length > 1));
});

test('front-door bath preference: no bath off the entry, no toilet in view of the open front door (Chris 2026-12-02)', () => {
  for (const template of ['two-story', 'gallery-ranch']) {
    const res = generateOptions(createHouseModel({ template }), { count: 1, tries: 60, seed: 1 });
    const p = res.options[0];
    const ids = p.review.prefs.filter((c) => c.id === 'bath-entry' || c.id === 'toilet-front-view');
    // A guideline, not a hard rule: never among the failures, always scored.
    assert.ok(!p.review.checks.some((c) => c.id === 'bath-entry' || c.id === 'toilet-front-view'), 'kept out of the hard gates');
    assert.ok('frontDoorBath' in p.score.parts.sightParts, `${template}: scored in sightlines`);
    assert.ok(ids.some((c) => c.id === 'toilet-front-view'), `${template}: the front door view is checked`);
    assert.ok(ids.every((c) => c.ok), `${template}: ${ids.filter((c) => !c.ok).map((c) => c.detail).join('; ')}`);
    const powder = p.plan.doors.find((d) => d.rooms.includes('Powder'));
    if (powder) assert.ok(!powder.rooms.includes('Entry'), 'the powder room opens off the hall');
  }
  // A toilet straight inside the open front door, with no wall between, is in view.
  const front = { exterior: true, kind: 'door', rooms: ['Entry', 'outside'], seg: { axis: 'h', at: 0, from: 0, to: 10 }, c: 5, w: 3, level: 0 };
  const rooms = [{ name: 'Entry', rect: rect(0, 0, 10, 10) }];
  const plan = { doors: [front], walls: [{ axis: 'h', at: 0, from: 0, to: 10, level: 0 }] };
  assert.deepEqual(toiletsSeenFromFront(front, rooms, plan, [{ kind: 'toilet', room: 'Entry', rect: rect(4, 6, 6, 8.5), level: 0 }]), ['Entry']);
  plan.walls.push({ axis: 'h', at: 5, from: 0, to: 10, level: 0 });
  assert.deepEqual(toiletsSeenFromFront(front, rooms, plan, [{ kind: 'toilet', room: 'Entry', rect: rect(4, 6, 6, 8.5), level: 0 }]), []);
});

test('both drawing copies render: drafting sheets for people, flat colors for the AI checks', async () => {
  const { dirname } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  try { execFileSync('python3', ['-c', 'import PIL']); } catch { return; }   // Pillow not installed here
  const here = dirname(fileURLToPath(import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), 'sheets-'));
  const p = generateOptions(createHouseModel({ template: 'two-story' }), { count: 1, tries: 60, seed: 1 }).options[0];
  writeFileSync(join(dir, 'plan.json'), JSON.stringify(toCw3Plan2(p, { label: 'test' })));
  execFileSync('python3', [join(here, '../scripts/render_drafting.py'), join(dir, 'plan.json'), join(dir, 'h')]);
  execFileSync('python3', [join(here, '../scripts/render_png.py'), join(dir, 'plan.json'), join(dir, 'ai.png')]);
  for (const f of ['h-A101.png', 'h-A102.png', 'h.pdf', 'ai.png']) assert.ok(existsSync(join(dir, f)), f);
});

test('Japanese layout options: off by default; genkan, engawa and tatami each change the plan (Chris 2026-12-02)', async () => {
  const { compassBagua, bearing, tatamiFit } = await import('../engine/foundations.mjs');
  const m0 = createHouseModel();
  assert.deepEqual([m0.options.genkan, m0.options.engawa, m0.options.tatami], [false, false, false]);
  assert.equal(m0.site, null);
  const off = generateOptions(m0, { count: 1, tries: 40, seed: 1 }).options[0];
  assert.ok(!off.plan.genkan && !off.fixtures.fixtures.some((f) => f.kind === 'getabako'));
  // With no site north, the compass rules sit out.
  assert.ok(!off.agreement.rows.some((r) => ['kitchen-not-nw', 'primary-sw-nw', 'living-south'].includes(r.id)));
  const on = generateOptions(createHouseModel({ options: { genkan: true, engawa: true, tatami: true }, site: { northDeg: 0 } }), { count: 1, tries: 40, seed: 1 }).options[0];
  assert.ok(on, 'a plan with every Japanese option passes review');
  assert.ok(on.review.pass);
  assert.ok(on.fixtures.fixtures.some((f) => f.kind === 'getabako'), 'shoe cabinet in the genkan');
  assert.equal(on.plan.genkan.dropIn, 0, 'genkan is flush with the threshold (IRC R311.3.1)');
  const j = toCw3Plan2(on, { label: 'jp' });
  assert.ok(j.levels[0].genkan && j.levels[0].porches.some((q) => q.kind === 'engawa'));
  assert.equal(j.site.northDeg, 0);
  assert.ok(tatamiFit(on.rooms).share >= 0.5, 'bedrooms on the tatami module');
  assert.ok(on.agreement.conflicts.some((c) => c.id === 'genkan-flush'), 'the step-up genkan is listed as a conflict');
  for (const id of ['kitchen-not-nw', 'primary-sw-nw', 'living-south']) assert.ok(on.agreement.rows.some((r) => r.id === id), id);
  // Compass: plan up is north at 0, south at 180; a room at the back is N when north is up.
  assert.equal(bearing(0, 1, 0), 0); assert.equal(bearing(0, 1, 180), 180); assert.equal(bearing(1, 0, 0), 90);
  const cb = compassBagua(on.rooms, 0);
  const back = on.rooms.filter((r) => (r.level || 0) === 0 && r.zone !== 'garage').sort((a, b) => b.rect.y1 - a.rect.y1)[0];
  assert.ok(['N', 'NE', 'NW'].includes(cb.rooms[back.name]), `${back.name} is ${cb.rooms[back.name]}`);
});

// BIM Studio: the command script always; a real build when BIMCRAFT_CLI names the command line.
import { bimScript, buildModel } from '../engine/bim.mjs';
import { readFileSync } from 'node:fs';

test('a generated plan becomes a BIM Studio command script with every room, door, window, floor, stair and roof', () => {
  const plan = toCw3Plan2(best, { label: 'test' });
  const { script, count } = bimScript(plan, { name: 'test' });
  const rooms = plan.levels.reduce((s, L) => s + L.rooms.length, 0);
  const openings = plan.levels.reduce((s, L) => s + L.openings.length, 0);
  assert.equal(count.rooms, rooms);
  assert.equal((count.doors || 0) + (count.windows || 0), openings);
  assert.ok(count.walls > 0 && count.floors >= plan.levels.length && count.roofs >= 1 && count.stairs === 1);
  assert.match(script, /^new /m);
  assert.match(script, /^stair_check \{\}$/m);
  for (const l of script.trim().split('\n')) if (!l.startsWith('#') && l.includes('{')) JSON.parse(l.slice(l.indexOf('{')));
});

const CLI = process.env.BIMCRAFT_CLI;
test('BIM Studio builds the plan: room areas match, every opening is placed and the stair passes', { skip: !(CLI && existsSync(CLI)) && 'set BIMCRAFT_CLI to the bimcraft-cli binary' }, () => {
  const plan = toCw3Plan2(best, { label: 'test' });
  const dir = mkdtempSync(join(tmpdir(), 'bim-'));
  const r = buildModel(plan, join(dir, 'plan'), { cli: CLI, renders: false });
  assert.ok(r.ok, r.error);
  assert.deepEqual(r.warnings, []);
  const rooms = plan.levels.reduce((s, L) => s + L.rooms.length, 0);
  assert.equal(r.counts.room, rooms);
  const openings = plan.levels.reduce((s, L) => s + L.openings.length, 0);
  assert.equal((r.counts.door || 0) + (r.counts.window || 0), openings);
  assert.equal(r.stairCheck.count, 0);
  const sched = JSON.parse(execFileSync(CLI, ['run', join(dir, 'plan.bimc'), '--cmd', 'schedule {"category":"rooms","fields":["Name","Area"]}'], { encoding: 'utf8', maxBuffer: 1 << 26 }).trim().split('\n').find((l) => l.includes('"rows"')));
  assert.ok(readFileSync(join(dir, 'plan.ifc'), 'utf8').startsWith('ISO-10303-21'));
  assert.equal(sched.rows.length, rooms);
  const want = plan.levels.flatMap((L) => L.rooms.map((rm) => rm.area * 0.09290304)).sort((a, b) => a - b);
  const got = sched.rows.map((row) => row[1]).sort((a, b) => a - b);
  want.forEach((a, i) => assert.ok(Math.abs(a - got[i]) < 0.05, `room area ${got[i]} m² vs plan ${a.toFixed(2)} m²`));
});

test('fireplace option: a direct-vent fireplace on an outside wall, hearth clear, TV above, seating facing it', () => {
  const model = createHouseModel({ options: { fireplace: true } });
  const res = generateOptions(model, { count: 1, tries: 80, seed: 2 });
  assert.ok(res.options.length, 'a passing plan with the fireplace option');
  const plan = res.options[0];
  const fp = plan.fixtures.fixtures.find((o) => o.kind === 'fireplace');
  assert.ok(fp, 'the living room has a fireplace');
  assert.equal(fp.tvAbove, true);
  assert.ok(!plan.fixtures.fixtures.some((o) => o.kind === 'tv' && o.room === fp.room), 'no second TV in the living room');
  const ids = Object.fromEntries(plan.review.checks.filter((c) => c.id.startsWith('fireplace') || c.id === 'tv-wall').map((c) => [c.id, c.ok]));
  assert.deepEqual(ids, { 'fireplace-hearth': true, 'fireplace-vent': true, 'tv-wall': true });
  // No window within the 8 ft solid stretch around the fireplace.
  const wins = plan.plan.windows.filter((w) => w.room === fp.room && w.seg.axis === fp.run.axis && Math.abs(w.seg.at - fp.run.at) < 1e-6);
  const mid = fp.s + fp.len / 2;
  for (const w of wins) assert.ok(Math.abs(w.c - mid) - w.w / 2 >= 4 - 1e-6, 'window clear of the fireplace wall');
  const out = toCw3Plan2(plan);
  const ex = out.levels[0].objects.find((o) => o.kind === 'fireplace');
  assert.equal(ex.fireplace.tvAbove, true);
});

import { pocketSpan } from '../engine/furnish.mjs';

test('pocket doors: the cavity sits in the same inside wall, clear of the ends, other doors and windows (Chris 2026-12-02)', () => {
  const seg = { axis: 'v', at: 10, from: 0, to: 12 };
  const wall = { axis: 'v', at: 10, from: 0, to: 12, exterior: false };
  const d = { seg, c: 6, w: 2.5, rooms: ['Bath', 'Bedroom'], kind: 'door' };
  const plan = { walls: [wall], doors: [d], windows: [] };
  assert.deepEqual(pocketSpan(d, 6, 'lo', plan), [2.25, 4.75]);
  assert.deepEqual(pocketSpan(d, 6, 'hi', plan), [7.25, 9.75]);
  // Too near the wall's end to leave a 4 in return.
  assert.equal(pocketSpan(d, 2.6, 'lo', plan), null);
  // Never in an outside wall.
  assert.equal(pocketSpan(d, 6, 'lo', { ...plan, walls: [{ ...wall, exterior: true }] }), null);
  // Another door's opening on the same wall line blocks that side only.
  const other = { seg, c: 3, w: 2, rooms: ['Bedroom', 'Hall'], kind: 'door' };
  const busy = { ...plan, doors: [d, other] };
  assert.equal(pocketSpan(d, 6, 'lo', busy), null);
  assert.deepEqual(pocketSpan(d, 6, 'hi', busy), [7.25, 9.75]);
  // So does a window there.
  assert.equal(pocketSpan(d, 6, 'hi', { ...plan, windows: [{ seg, c: 9, w: 2 }] }), null);
});

test('a pocket door exports its cavity, builds as a sliding door and draws in both copies', () => {
  const res = generateOptions(createHouseModel(), { count: 1, tries: 60, seed: 3 });
  const p = res.options[0];
  const cand = p.plan.doors.filter((d) => !d.exterior && d.kind === 'door');
  let d = null; let pk = null;
  for (const x of cand) {
    for (const side of ['lo', 'hi']) { pk = pocketSpan(x, x.c, side, p.plan); if (pk) { d = x; break; } }
    if (d) break;
  }
  assert.ok(d, 'some inside door has room for a pocket');
  Object.assign(d, { kind: 'pocket', swingInto: null, pocket: pk });
  const op = toCw3Plan2(p).levels.flatMap((l) => l.openings).find((o) => o.pocket);
  assert.ok(op && op.pocket.length === 2, 'export carries the cavity ends');
  const ex = toCw3Plan2(p);
  const { script } = bimScript(ex);
  assert.match(script, /sliding/);
  assert.match(planSVG(p), /stroke-dasharray="3 2"/);
  if (CLI && existsSync(CLI)) {
    const r = buildModel(ex, join(mkdtempSync(join(tmpdir(), 'bim-')), 'pk'), { cli: CLI, renders: false });
    assert.ok(r.ok, r.error);
    assert.deepEqual(r.warnings, []);
  }
});

import { furnishedWalks } from '../engine/furnwalk.mjs';

test('furnished walks: the daily routes are walked around the furniture on a 36 in path (Chris 2026-12-02)', () => {
  for (const template of ['two-story', 'gallery-ranch']) {
    const p = generateOptions(createHouseModel({ template }), { count: 1, tries: 60, seed: 3 }).options[0];
    const fw = p.walks.furnished;
    assert.ok(fw.rows.length >= 8, `${template}: routes walked`);
    for (const r of fw.rows) {
      assert.ok(r.empty > 0 && r.furnished > 0, `${template}: ${r.from} to ${r.to} has a route`);
      assert.ok(r.furnished >= r.empty - 0.5, `${template}: furniture never shortens ${r.from} to ${r.to}`);
    }
    assert.ok(p.review.checks.some((c) => c.id === 'furnished-walk' && c.ok));
    assert.ok(toCw3Plan2(p).designRecord.furnishedWalks.length === fw.rows.length);
    // Fill the kitchen wall to wall: every route into it closes.
    const k = p.rooms.find((r) => r.name === 'Kitchen');
    const blocked = furnishedWalks(p.graph, p.rooms, p.plan, [...p.fixtures.fixtures, { room: 'Kitchen', kind: 'test', rect: k.rect, zones: [] }]);
    assert.ok(blocked.rows.filter((r) => r.to === 'Kitchen' || r.from === 'Kitchen').every((r) => r.furnished == null));
    assert.ok(blocked.flags.some((f) => /no 36 in walk/.test(f)));
  }
});

test('garage in BIM Studio: slab 4 in down and falling to the door, walls stop under the garage roof, roof stops at the house wall face', () => {
  const plan = toCw3Plan2(best, { label: 'test' });
  const { script } = bimScript(plan, { name: 'test' });
  const lines = script.split('\n');
  const slab = lines.find((l) => l.startsWith('floor ') && l.includes('Garage slab'));
  assert.ok(slab, 'a garage slab of its own');
  const s = JSON.parse(slab.slice(slab.indexOf('{')));
  assert.equal(s.offset, -101.6);
  assert.ok(s.slope < 0 && s.arrow, 'falls toward the vehicle door');
  const main = plan.levels.find((l) => l.level === 0);
  const g = main.rooms.find((r) => r.type === 'garage');
  const xs = g.boundary.map((p) => p[0] * 304.8); const ys = g.boundary.map((p) => p[1] * 304.8);
  const on = (p) => p[0] >= Math.min(...xs) - 1 && p[0] <= Math.max(...xs) + 1 && p[1] >= Math.min(...ys) - 1 && p[1] <= Math.max(...ys) + 1;
  const garageWalls = lines.filter((l) => l.startsWith('wall ')).map((l) => JSON.parse(l.slice(l.indexOf('{')))).filter((w) => w.level === 'Main floor' && w.base_offset && w.points.every(on));
  assert.ok(garageWalls.length >= 3, 'the garage outside walls stand on the slab');
  for (const w of garageWalls) assert.ok(Math.abs(w.height + w.base_offset - main.wallHeight * 304.8) < 1, 'and stop at the garage plate');
  // The lower roofs meeting a taller wall stop short of its centre line.
  for (const l of lines.filter((q) => q.startsWith('roof ') && q.includes('gables'))) {
    const r = JSON.parse(l.slice(l.indexOf('{')));
    for (const i of r.gables) {
      const a = r.boundary[i]; const b = r.boundary[(i + 1) % r.boundary.length];
      const onWall = plan.levels.at(-1).walls.some((w) => w.exterior && [[a, b]].every(() => (Math.abs(w.start[0] - w.end[0]) < 1e-6 ? Math.abs(w.start[0] * 304.8 - a[0]) < 1 && Math.abs(w.start[0] * 304.8 - b[0]) < 1 : Math.abs(w.start[1] * 304.8 - a[1]) < 1 && Math.abs(w.start[1] * 304.8 - b[1]) < 1)));
      assert.ok(!onWall, 'a roof edge against a taller wall is not on its centre line');
    }
  }
});

import * as twoStoryTpl from '../engine/templates/two-story.mjs';

test('two-story sizes: primary bedroom at least 14 ft wide in every size mix, and a 10.5 ft office always gets the 12 ft front band', () => {
  const R = twoStoryTpl.RANGES;
  const combos = (keys) => keys.reduce((acc, k) => acc.flatMap((o) => R[k].map((v) => ({ ...o, [k]: v }))), [{}]);
  const base = Object.fromEntries(Object.entries(R).map(([k, v]) => [k, v[0]]));
  for (const c of combos(['foyer', 'office', 'loft', 'upperCut', 'primaryBath', 'depth', 'upperFront'])) {
    for (const suite of ['loft-left', 'loft-right']) {
      const L = twoStoryTpl.layout({ ...base, ...c, suite, lower: 'lo', mirror: false, upperOrder: twoStoryTpl.UPPER_ORDERS[0] });
      const pr = L.rooms.find((r) => r.name === 'Primary Bedroom').rect;
      assert.ok(pr.x1 - pr.x0 >= twoStoryTpl.PRIMARY_MIN_W - 1e-9, `primary ${pr.x1 - pr.x0} ft wide`);
      assert.ok((pr.x1 - pr.x0) * (pr.y1 - pr.y0) >= 180, 'primary at least 180 sf');
      const loft = L.rooms.find((r) => r.name === 'Loft').rect;
      assert.ok(loft.x1 - loft.x0 >= twoStoryTpl.LOFT_MIN_W - 1e-9);
    }
  }
  let s = 3; const rand = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < 200; i++) { const p = twoStoryTpl.sampleParams(rand); if (p.office < 11) assert.ok(p.upperFront >= 12); }
});

import { garageSeparation, slabDropIn, STEP_MAX_IN } from '../engine/garage.mjs';

test('garage separation gates: no garage door into a bedroom, the house door is specified, the step down is one riser', () => {
  const g = { name: 'Garage', type: 'garage', zone: 'garage', level: 0, rect: rect(0, 0, 22, 24) };
  const mud = { name: 'Mudroom', type: 'mudroom', level: 0, rect: rect(22, 0, 30, 10) };
  const bed = { name: 'Bedroom 4', type: 'bed', level: 0, rect: rect(22, 10, 34, 22) };
  const over = { name: 'Bonus', type: 'bonus', level: 1, rect: rect(0, 4, 22, 20) };
  const vehicle = { kind: 'garage', exterior: true, rooms: ['Garage'], seg: { axis: 'h', at: 0 }, c: 11, w: 16 };
  const door = (y, other) => ({ kind: 'door', rooms: ['Garage', other], seg: { axis: 'v', at: 22 }, c: y, w: 3 });
  // The slab is 4 in down at the back wall and falls toward the vehicle door at the front.
  assert.equal(slabDropIn(g, vehicle, [11, 24]), 4);
  assert.equal(slabDropIn(g, vehicle, [11, 0]), 4 + 24 / 8);
  const plan = { doors: [vehicle, door(5, 'Mudroom')], walls: [{ garage: true, exterior: false, level: 0 }], ceilings: [] };
  const ok = garageSeparation([g, mud], plan);
  assert.ok(ok.every((c) => c.ok), JSON.stringify(ok.filter((c) => !c.ok)));
  assert.match(plan.doors[1].rating, /self-closing/);
  assert.ok(plan.doors[1].stepDownIn <= STEP_MAX_IN);
  const bad = garageSeparation([g, bed], { doors: [vehicle, door(12, 'Bedroom 4')], walls: [], ceilings: [] });
  assert.ok(bad.some((c) => c.id === 'garage-sleeping' && !c.ok));
  // A room above the garage puts a Type X ceiling on it.
  const up = { doors: [vehicle], walls: [], ceilings: [] };
  const c = garageSeparation([g, over], up);
  assert.ok(c.some((x) => x.id === 'garage-ceiling' && x.ok));
  assert.ok(up.ceilings.some((x) => x.room === 'Garage' && /Type X/.test(x.assembly)));
  // A deep garage whose house door is far from the back wall steps down more than one riser.
  const deep = { ...g, rect: rect(0, 0, 22, 40) };
  const far = garageSeparation([deep, mud], { doors: [vehicle, door(1, 'Mudroom')], walls: [], ceilings: [] });
  assert.ok(far.some((x) => x.id === 'garage-step' && !x.ok));
});

test('drafting sheets: one per level, every door and window tagged and scheduled, garage notes', () => {
  const p = generateOptions(createHouseModel({ template: 'two-story' }), { count: 1, tries: 60, seed: 1 }).options[0];
  const plan = toCw3Plan2(p, { label: 'test' });
  const { sheets, html } = draftingSheets(plan, { title: 'Two-story, test' });
  const nInt = interiorSheets(plan).length;
  assert.ok(nInt >= 1, 'interior elevations of the kitchen and baths');
  assert.equal(sheets.length, plan.levels.length + 6 + nInt);
  assert.deepEqual(sheets.map((s) => s.number), ['A-001', ...plan.levels.map((_, i) => `A-${101 + i}`), `A-${101 + plan.levels.length}`, 'A-201', 'A-202', 'A-301', ...Array.from({ length: nInt }, (_, i) => `A-${401 + i}`), 'A-501']);
  plan.levels.forEach((L, i) => {
    const svg = sheets[i + 1].svg;
    assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
    assert.ok(!/NaN|undefined/.test(svg), 'no NaN or undefined in the drawing');
    for (const h of ['DOOR SCHEDULE', 'WINDOW SCHEDULE', 'LEGEND', 'NOTES', 'CW3DESIGN PLAN STUDIO', '>A-301<']) assert.ok(svg.includes(h), h);
    const doors = L.openings.filter((o) => o.kind !== 'window').length;
    const wins = L.openings.filter((o) => o.kind === 'window').length;
    // Each door's number shows twice (tag and schedule row); each window letter too.
    for (let n = 1; n <= doors; n++) assert.ok((svg.match(new RegExp(`>${n}</text>`, 'g')) || []).length >= 2, `door ${n}`);
    assert.ok(wins > 0);
    for (const r of L.rooms.filter((r) => r.type !== 'hall')) assert.ok(svg.includes(r.name.toUpperCase().replace(/&/g, '&amp;')), r.name);
  });
  const garage = plan.levels.some((L) => L.rooms.some((r) => r.type === 'garage'));
  assert.equal(sheets[1].svg.includes('GARAGE SLAB 4 IN BELOW'), garage);
  if (garage) assert.ok(sheets.some((s) => s.svg.includes('S.C. SELF-CLOSE')), 'garage to house door scheduled as solid core');
  assert.equal((html.match(/class="sheet"/g) || []).length, sheets.length);
  assert.equal(draftFtin(10.5), `10'-6"`);
  assert.equal(draftFtin(3.0417), `3'-0 1/2"`);
});

test('exterior elevations: four views on A-201 and A-202, every outside opening shown once, hipped 5:12 roof', async () => {
  const { elevationScene, elevationSheets } = await import('../engine/elevations.mjs');
  const p = generateOptions(createHouseModel({ template: 'two-story' }), { count: 1, tries: 60, seed: 1 }).options[0];
  const plan = toCw3Plan2(p, { label: 'test' });
  const sc = elevationScene(plan);
  // Every opening in an outside wall is drawn once, on the face that looks out.
  const outside = plan.levels.flatMap((L) => L.openings.filter((o) => L.walls.find((w) => w.id === o.wall && (w.exterior || w.garage))));
  const drawn = sc.faces.filter((f) => f.opening);
  assert.ok(outside.length > 0);
  for (const o of outside.filter((o) => o.kind === 'window')) assert.equal(drawn.filter((f) => f.opening === o).length, 1, `window ${o.id}`);
  assert.ok(drawn.some((f) => f.opening.kind === 'garage'), 'garage door on an elevation');
  // Ridge: the top plate, less the 18 in overhang's drop, plus 5:12 over half the narrower side of the top floor.
  const top = plan.levels[plan.levels.length - 1];
  const plate = top.elevation + top.wallHeight;
  assert.ok(sc.zTop > plate + 3 && sc.zTop < plate + 12, `ridge ${sc.zTop}`);
  for (const f of sc.faces.filter((f) => f.kind === 'roof')) for (const q of f.pts) assert.ok(q[2] <= sc.zTop + 1e-9 && q[2] >= 8.5, 'roof between the lower eaves and the ridge');
  const sheets = elevationSheets(plan, { title: 'test', date: '2026-12-02' });
  assert.deepEqual(sheets.map((s) => s.number), ['A-201', 'A-202']);
  for (const [s, names] of [[sheets[0], ['FRONT ELEVATION', 'BACK ELEVATION']], [sheets[1], ['LEFT ELEVATION', 'RIGHT ELEVATION']]]) {
    assert.ok(!/NaN|undefined|Infinity/.test(s.svg), `${s.number} has no bad numbers`);
    for (const n of [...names, 'RIDGE', 'FIN. GRADE', 'ELEVATION NOTES', 'CW3DESIGN PLAN STUDIO']) assert.ok(s.svg.includes(n), `${s.number} ${n}`);
  }
});

test('roof plan and building section: ridges, hips and valleys where the planes meet, a section through the stair', async () => {
  const { roofLines, roofPlanSheet, sectionSheet, sectionCut } = await import('../engine/sections.mjs');
  const { elevationScene, SLOPE } = await import('../engine/elevations.mjs');
  // A plain 40 by 28 ft box: one hipped roof, eaves 1 ft 9 in out from the wall centers (half a 6 in
  // wall and the 18 in overhang), so a ridge 43.5 - 31.5 = 12 ft long and four hips, no valley.
  const box = [[0, 0], [40, 0], [40, 28], [0, 28]];
  const walls = box.map((a, i) => ({ id: `W${i}`, start: a, end: box[(i + 1) % 4], thickness: 0.5, exterior: true }));
  const one = { levels: [{ name: 'Main floor', elevation: 0, wallHeight: 9, walls, openings: [], porches: [], rooms: [{ name: 'Great room', type: 'living', area: 1120, boundary: box }] }], stairs: [] };
  const sc = elevationScene(one);
  assert.equal(sc.roofs.length, 1);
  const { segs, arrows } = roofLines(sc.roofs[0]);
  const ridges = segs.filter((s) => s.type === 'ridge'), hips = segs.filter((s) => s.type === 'hip');
  assert.equal(ridges.length, 1); assert.equal(hips.length, 4); assert.equal(segs.filter((s) => s.type === 'valley').length, 0);
  assert.ok(Math.abs(ridges[0].length - 12) < 0.3, `ridge ${ridges[0].length}`);
  for (const h of hips) assert.ok(Math.abs(h.length - Math.hypot(15.75, 15.75)) < 0.4, `hip ${h.length}`);
  assert.equal(arrows.length, 4, 'a 5:12 arrow down each of the four planes');
  assert.ok(Math.abs(sc.zTop - (9 - 1.5 * SLOPE + 15.75 * SLOPE)) < 0.05, `ridge height ${sc.zTop}`);
  const cut1 = sectionCut(one);
  assert.equal(cut1.axis, 'x'); assert.ok(Math.abs(cut1.c - 20) < 1e-9);
  const s1 = sectionSheet(one, { title: 'box', date: '2026-12-03' });
  assert.ok(!/NaN|undefined|Infinity/.test(s1.svg));

  // The generated two-story: the cut runs through the stair's first flight, and both sheets draw clean.
  const p = generateOptions(createHouseModel({ template: 'two-story' }), { count: 1, tries: 60, seed: 1 }).options[0];
  const plan = toCw3Plan2(p, { label: 'test' });
  const cut = sectionCut(plan);
  const f = plan.stairs[0].flights[0].body;
  const [lo, hi] = cut.axis === 'x' ? [f[0], f[2]] : [f[1], f[3]];
  assert.ok(cut.c >= lo && cut.c <= hi, 'the section passes through the first flight');
  const rp = roofPlanSheet(plan, { title: 'test', date: '2026-12-03' });
  const sec = sectionSheet(plan, { title: 'test', date: '2026-12-03' });
  assert.equal(rp.number, `A-${101 + plan.levels.length}`); assert.equal(sec.number, 'A-301');
  for (const [s, names] of [[rp, ['ROOF PLAN', 'ROOF NOTES', '5:12', 'EAVE TO EAVE']], [sec, ['BUILDING SECTION A-A', 'SECTION NOTES', 'RIDGE', 'FIN. GRADE', 'VENTED ATTIC']]]) {
    assert.ok(!/NaN|undefined|Infinity/.test(s.svg), `${s.number} has no bad numbers`);
    for (const n of names) assert.ok(s.svg.includes(n), `${s.number} ${n}`);
  }
  const topRoof = elevationScene(plan).roofs.find((r) => r.cap === Infinity);
  const tl = roofLines(topRoof).segs;
  assert.ok(tl.some((s) => s.type === 'ridge') && tl.filter((s) => s.type === 'hip').length >= 4, 'the top roof has a ridge and at least four hips');
});

import { siteLayout, sitePlanSheet } from '../engine/site.mjs';

test('site plan: the house inside the setbacks, the drive from the garage door to the curb, a walk to the sidewalk', () => {
  const p = generateOptions(createHouseModel({ template: 'two-story' }), { count: 1, tries: 60, seed: 1 }).options[0];
  const plan = toCw3Plan2(p, { label: 'test' });
  // No site: an assumed lot, said so, that fits the house inside the placeholder setbacks.
  const a = siteLayout(plan);
  assert.equal(a.assumed, true); assert.equal(a.fits, true);
  assert.ok(Math.abs(a.setbacks.front - 20) < 1e-6, 'the house sits at the front setback');
  assert.ok(a.setbacks.left >= 5 && a.setbacks.right >= 5 && a.setbacks.rear >= 20);
  assert.equal(a.lot.width % 5, 0); assert.equal(a.lot.depth % 5, 0);
  const gd = plan.levels[0].openings.find((o) => o.kind === 'garage');
  const dr = a.drive[0]; const xs = dr.map((q) => q[0]), ys = dr.map((q) => q[1]);
  assert.ok(Math.min(...xs) <= gd.center[0] - gd.width / 2 && Math.max(...xs) >= gd.center[0] + gd.width / 2, 'the drive is as wide as the garage door');
  assert.ok(Math.abs(Math.min(...ys) - a.curbY) < 1e-6, 'the drive reaches the curb');
  assert.ok(Math.max(...ys) - a.lot.y0 >= 20, 'a parked car fits between the garage door and the sidewalk');
  assert.equal(a.walk.length, 1);
  assert.ok(a.areas.coverage > 0.1 && a.areas.coverage < 0.6 && a.areas.impervious > a.areas.coverage);
  const s = sitePlanSheet(plan, { title: 'test', date: '2026-12-03' });
  assert.equal(s.number, 'A-001');
  assert.ok(!/NaN|undefined|Infinity/.test(s.svg));
  for (const n of ['SITE PLAN', 'SITE NOTES', 'LOT WIDTH', 'LOT DEPTH', 'ASSUMED', 'CONCRETE DRIVEWAY', 'R401.3', '811']) assert.ok(s.svg.includes(n), n);
  // A lot from the site is used as given; one too narrow for the house is flagged, not stretched.
  const given = siteLayout({ ...plan, site: { lot: { width: 80, depth: 120, front: 25, side: 6, rear: 25 } } });
  assert.equal(given.assumed, false); assert.equal(given.lot.width, 80); assert.ok(Math.abs(given.setbacks.front - 25) < 1e-6);
  const narrow = sitePlanSheet({ ...plan, site: { lot: { width: 30, depth: 100 } } }, { title: 'narrow' });
  assert.equal(narrow.layout.fits, false); assert.ok(narrow.svg.includes('DOES NOT FIT'));
});

import { interiorViews, interiorSheets, interiorMarks, openingTags, H as IH } from '../engine/interiors.mjs';

test('interior elevations: every kitchen and bath wall with fixtures gets a view, marked on the plan, with code heights', () => {
  for (const template of ['two-story', 'gallery-ranch']) {
    const p = generateOptions(createHouseModel({ template }), { count: 1, tries: 60, seed: 1 }).options[0];
    const plan = toCw3Plan2(p, { label: 'test' });
    const views = interiorViews(plan);
    // Every kitchen and bath fixture or appliance on a wall shows in exactly one view, face on.
    plan.levels.forEach((L, li) => {
      for (const o of L.objects.filter((o) => o.wall && ['fridge', 'range', 'sink', 'dishwasher', 'counter', 'toilet', 'tub', 'shower', 'vanity', 'vanity2'].includes(o.kind))) {
        const r = L.rooms.find((q) => q.name === o.room);
        if (!['kitchen', 'bath', 'pbath'].includes(r.type)) continue;
        const n = views.filter((v) => v.li === li && v.room === o.room && v.items.some((it) => it.id === o.id)).length;
        assert.equal(n, 1, `${o.room} ${o.kind} in one view`);
      }
    });
    assert.ok(views.some((v) => v.kitchen), 'a kitchen view');
    assert.ok(views.some((v) => v.type === 'bath' || v.type === 'pbath'), 'a bath view');
    for (const v of views) for (const it of v.items) assert.ok(it.u0 >= -1e-6 && it.u1 <= v.len + 1e-6, 'items inside the wall');
    // Counter receptacles: no point on a counter space over 2 ft from one (IRC E3901.4.1).
    for (const v of views.filter((q) => q.kitchen)) {
      const segs = []; let seg = null;
      for (const it of [...v.items].sort((a, b) => a.u0 - b.u0)) {
        if (it.kind === 'counter' || it.kind === 'dishwasher') { if (seg && Math.abs(it.u0 - seg[1]) < 0.05) seg[1] = it.u1; else { if (seg) segs.push(seg); seg = [it.u0, it.u1]; } }
        else { if (seg) segs.push(seg); seg = null; }
      }
      if (seg) segs.push(seg);
      for (const [a, b] of segs.filter(([a, b]) => b - a >= 1)) for (let u = a; u <= b + 1e-9; u += 0.25) assert.ok(v.outlets.some((o) => Math.abs(o.u - u) <= 2 + 1e-6), `outlet within 2 ft at ${u}`);
    }
    // A bath basin has a receptacle within 3 ft (IRC E3901.6).
    for (const v of views.filter((q) => !q.kitchen)) for (const it of v.items.filter((q) => q.kind.startsWith('vanity'))) assert.ok(v.outlets.some((o) => o.u >= it.u0 - 3 && o.u <= it.u1 + 3));
    assert.ok(IH.counter === 3 && IH.tubTile >= 6 && IH.showerTile >= 6, 'counter at 36 in; wet wall finish to 6 ft min (R307.2)');
    // Sheets: numbered A-401 up, six views a sheet, each view titled; marks cover every view.
    const sheets = interiorSheets(plan, { title: 'test', date: '2026-12-04' });
    assert.equal(sheets.length, Math.ceil(views.length / 6));
    sheets.forEach((s, i) => { assert.equal(s.number, `A-${401 + i}`); assert.ok(!/NaN|undefined|Infinity/.test(s.svg)); for (const n of ['INTERIOR ELEVATIONS', 'E3901.4', 'R307.2', 'R308.4.5', 'A.F.F.']) assert.ok(s.svg.includes(n), n); });
    for (const v of views) assert.ok(sheets.find((s) => s.number === v.sheet).svg.includes(`${v.room.toUpperCase()}: `), v.room);
    const marked = Object.values(interiorMarks(plan)).flat().flatMap((m) => m.views.map((x) => x.num)).sort((a, b) => a - b);
    assert.deepEqual(marked, views.map((v) => v.num));
    // Window letters and door numbers match the floor plan's.
    const tags = openingTags(plan.levels[0]);
    const firstWin = plan.levels[0].openings.find((o) => o.kind === 'window');
    assert.equal(tags.get(firstWin.id), 'A');
    const { sheets: set } = draftingSheets(plan, { title: 'test' });
    assert.ok(set[1].svg.includes('>A-401<') || set[2]?.svg.includes('>A-40'), 'the floor plan carries an interior elevation mark');
  }
});

import { houseSchedule, scheduleSheet } from '../engine/schedules.mjs';

test('door and window schedules: every opening once with the plan tags, egress for each sleeping room, garage door rated', () => {
  for (const template of ['two-story', 'gallery-ranch']) {
    const p = generateOptions(createHouseModel({ template }), { count: 1, tries: 60, seed: 1 }).options[0];
    const plan = toCw3Plan2(p, { label: 'test' });
    const s = houseSchedule(plan);
    const nOpen = plan.levels.reduce((a, L) => a + L.openings.filter((o) => ['door', 'slider', 'pocket', 'garage', 'window'].includes(o.kind)).length, 0);
    assert.equal(s.doors.length + s.windows.length, nOpen, 'every opening scheduled once');
    plan.levels.forEach((L, li) => {
      const tags = openingTags(L);
      for (const o of L.openings) {
        const row = [...s.doors, ...s.windows].find((r) => r.li === li && r.id === o.id);
        if (row) assert.equal(row.tag, tags.get(o.id), 'tag matches the floor plan');
      }
      // Every sleeping room has an emergency escape window that meets R310.2.
      for (const r of L.rooms.filter((q) => q.type === 'bed' || q.type === 'primary')) {
        const eg = s.windows.filter((w) => w.li === li && w.room === r.name && w.egress);
        assert.equal(eg.length, 1, `${r.name} egress window`);
      }
      for (const w of s.windows.filter((q) => q.li === li && q.egress)) assert.ok(w.sill <= 44 / 12 + 1e-6 && w.op === 'CASEMENT');
    });
    assert.ok(!s.flags.some((f) => /NO WINDOW MEETS/.test(f)));
    const rated = s.doors.filter((d) => /R302\.5\.1/.test(d.notes.join(' ')));
    assert.equal(rated.length, 1, 'one rated garage to house door');
    assert.ok(/SELF-CLOSING/.test(rated[0].hw));
    assert.ok(s.doors.filter((d) => /BATH/i.test(d.room)).every((d) => /PRIVACY/.test(d.hw)));
    assert.ok(s.light.length >= 3 && s.light.every((l) => l.area > 0 && Number.isFinite(l.glass)));
    // The generator sizes windows so every habitable room has glass of 8 percent of its floor and
    // openable area of 4 percent, counted the same way as the schedule (IRC R303.1, no exception).
    for (const l of s.light) assert.ok(l.okL && l.okV, `${template} ${l.room}: ${l.glass.toFixed(1)} sf glass for ${Math.round(l.area)} sf`);
    assert.ok(!s.flags.some((f) => /R303\.1/.test(f)), 'no light or ventilation flag');
    const sheet = scheduleSheet(plan, { title: 'test', date: '2026-12-04' });
    assert.equal(sheet.number, 'A-501');
    assert.ok(!/NaN|undefined|Infinity/.test(sheet.svg));
    for (const n of ['DOOR SCHEDULE', 'WINDOW SCHEDULE', 'R310.2', 'R302.5.1', 'R303.1', 'R312.2.1']) assert.ok(sheet.svg.includes(n), n);
  }
});

test('morning rush: the mudroom is the family way out, not a detour; any other room on the way out is flagged', () => {
  const ranch = generateOptions(createHouseModel({ template: 'gallery-ranch' }), { count: 1, tries: 60, seed: 1 }).options[0];
  assert.ok(ranch.walks.rush.flags.every((f) => !/crosses.*Mudroom/.test(f)), 'the mudroom alone is never flagged');
  assert.ok(ranch.walks.rush.ok, `ranch leaves through the mudroom cleanly: ${ranch.walks.rush.flags.join(' ')}`);
  // The two-story's walk-through pantry (Chris 2026-12-02) still sits on the way out, and the check says so.
  // The two-story leaves by the back hall beside the walk-through pantry (Chris 2026-12-09), and its
  // groceries still go garage, mudroom, pantry, kitchen.
  const two = generateOptions(createHouseModel({ template: 'two-story' }), { count: 1, tries: 60, seed: 1 }).options[0];
  assert.ok(two.walks.rush.ok, `two-story leaves cleanly by the back hall: ${two.walks.rush.flags.join(' ')}`);
  assert.deepEqual(two.walks.meal.groceryPath, ['Garage', 'Mudroom', 'Pantry', 'Kitchen']);
  const back = two.rooms.find((r) => r.name === 'Back Hall');
  assert.ok(back && Math.min(back.rect.x1 - back.rect.x0, back.rect.y1 - back.rect.y0) >= 3.5, 'the back hall is at least 42 in wide');
});

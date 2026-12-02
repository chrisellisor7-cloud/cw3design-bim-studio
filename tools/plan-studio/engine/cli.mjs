#!/usr/bin/env node
// Generate plan options from a blank house model and write, for each passing option, its
// cw3-plan/2 JSON, its drawing, and its review. Usage:
//   node engine/cli.mjs <out-dir> [--template two-story|gallery-ranch] [--count 3] [--tries 600] [--seed 1]
//        [--genkan] [--engawa] [--tatami] [--north <degrees clockwise from plan up>]

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHouseModel } from './model.mjs';
import { generateOptions } from './generate.mjs';
import { toCw3Plan2 } from './export.mjs';
import { planSVG } from './svg.mjs';

const args = process.argv.slice(2);
const tIdx = args.indexOf('--template');
const template = tIdx >= 0 ? args[tIdx + 1] : undefined;
const VALUED = new Set(['--template', '--count', '--tries', '--seed', '--north']);
const out = args.find((a, i) => !a.startsWith('--') && !(i > 0 && VALUED.has(args[i - 1]))) || 'out';
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? Number(args[i + 1]) : d; };
mkdirSync(out, { recursive: true });
const flag = (k) => args.includes(`--${k}`);
const nIdx = args.indexOf('--north');
// Japanese layout options and site north: --genkan --engawa --tatami --north <degrees>
const model = createHouseModel({
  ...(template ? { template } : {}),
  options: { genkan: flag('genkan'), engawa: flag('engawa'), tatami: flag('tatami') },
  ...(nIdx >= 0 ? { site: { northDeg: Number(args[nIdx + 1]) } } : {}),
});
const res = generateOptions(model, { count: opt('count', 3), tries: opt('tries', 600), seed: opt('seed', 1) });
const summary = { stats: res.stats, options: [] };
res.options.forEach((p, i) => {
  const n = i + 1;
  const label = `Option ${n}`;
  writeFileSync(join(out, `option-${n}.cw3-plan2.json`), JSON.stringify(toCw3Plan2(p, { label }), null, 2));
  writeFileSync(join(out, `option-${n}.svg`), planSVG(p, { title: `${label}: score ${p.score.total.toFixed(1)} (walks ${p.score.walks.toFixed(0)}, sightlines ${p.score.sightlines.toFixed(0)}, daylight ${p.score.daylight.toFixed(0)})` }));
  writeFileSync(join(out, `option-${n}.review.json`), JSON.stringify({ pass: p.review.pass, checks: p.review.checks, walks: p.walks, sight: { ...p.sight, entryPoint: undefined }, light: p.light, score: p.score, params: p.params }, null, 2));
  summary.options.push({ option: n, score: p.score, heated: Math.round(p.review.heated), params: p.params });
});
writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ tried: res.stats.tried, passed: res.stats.passed, rejected: res.stats.rejected, options: summary.options.map((o) => ({ option: o.option, total: +o.score.total.toFixed(1), walks: +o.score.walks.toFixed(1), sight: +o.score.sightlines.toFixed(1), daylight: +o.score.daylight.toFixed(1), heated: o.heated })) }, null, 1));

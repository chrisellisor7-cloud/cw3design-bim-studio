#!/usr/bin/env node
// Generate plan options from a blank house model and write, for each passing option, its
// cw3-plan/2 JSON, its drawing, its drafting sheets (option-N-drafting.html and one SVG a level) and its review. Usage:
//   node engine/cli.mjs <out-dir> [--template two-story|gallery-ranch] [--count 3] [--tries 600] [--seed 1]
//        [--genkan] [--engawa] [--tatami] [--fireplace] [--north <degrees clockwise from plan up>]
//        [--lot <width>x<depth>] [--setbacks <front>,<side>,<rear>]   (feet; the street is at the front)
//        [--bim] [--bimcraft <path to bimcraft-cli>]
// --bim also writes each option's BIM Studio command script (option-N.bimcraft.txt). With --bimcraft, or the
// BIMCRAFT_CLI environment variable, it builds each option in BIM Studio: option-N.bimc and .ifc, each floor
// plan and two 3D views as PNGs, and option-N.bim.json with BIM Studio's counts, warnings and stair check.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHouseModel } from './model.mjs';
import { generateOptions } from './generate.mjs';
import { toCw3Plan2 } from './export.mjs';
import { planSVG } from './svg.mjs';
import { bimScript, buildModel } from './bim.mjs';
import { draftingSheets } from './drafting.mjs';

const args = process.argv.slice(2);
const tIdx = args.indexOf('--template');
const template = tIdx >= 0 ? args[tIdx + 1] : undefined;
const VALUED = new Set(['--template', '--count', '--tries', '--seed', '--north', '--bimcraft', '--lot', '--setbacks']);
const out = args.find((a, i) => !a.startsWith('--') && !(i > 0 && VALUED.has(args[i - 1]))) || 'out';
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? Number(args[i + 1]) : d; };
mkdirSync(out, { recursive: true });
const flag = (k) => args.includes(`--${k}`);
const nIdx = args.indexOf('--north');
const lIdx = args.indexOf('--lot'), sIdx = args.indexOf('--setbacks');
const lot = lIdx >= 0 ? (() => { const [w, d] = args[lIdx + 1].split(/x/i).map(Number); const [f, s, r] = sIdx >= 0 ? args[sIdx + 1].split(',').map(Number) : []; return { width: w, depth: d, ...(f >= 0 ? { front: f } : {}), ...(s >= 0 ? { side: s } : {}), ...(r >= 0 ? { rear: r } : {}) }; })() : null;
const site = nIdx >= 0 || lot ? { ...(nIdx >= 0 ? { northDeg: Number(args[nIdx + 1]) } : {}), ...(lot ? { lot } : {}) } : null;
// Japanese layout options and site north: --genkan --engawa --tatami --north <degrees>
const model = createHouseModel({
  ...(template ? { template } : {}),
  options: { genkan: flag('genkan'), engawa: flag('engawa'), tatami: flag('tatami'), fireplace: flag('fireplace') },
  ...(site ? { site } : {}),
});
const bIdx = args.indexOf('--bimcraft');
const bimcraft = bIdx >= 0 ? args[bIdx + 1] : process.env.BIMCRAFT_CLI;
const bim = flag('bim') || bIdx >= 0;
const res = generateOptions(model, { count: opt('count', 3), tries: opt('tries', 600), seed: opt('seed', 1) });
const summary = { stats: res.stats, options: [] };
res.options.forEach((p, i) => {
  const n = i + 1;
  const label = `Option ${n}`;
  writeFileSync(join(out, `option-${n}.cw3-plan2.json`), JSON.stringify(toCw3Plan2(p, { label }), null, 2));
  { // human copy: standard drafting sheets, one per level, in a page that prints to PDF
    const d = draftingSheets(toCw3Plan2(p, { label }), { title: `${template || "two-story"}, ${label}` });
    writeFileSync(join(out, `option-${n}-drafting.html`), d.html);
    for (const s of d.sheets) writeFileSync(join(out, `option-${n}-${s.number.replace('-', '')}.svg`), s.svg);
  }
  writeFileSync(join(out, `option-${n}.svg`), planSVG(p, { title: `${label}: score ${p.score.total.toFixed(1)} (walks ${p.score.walks.toFixed(0)}, sightlines ${p.score.sightlines.toFixed(0)}, daylight ${p.score.daylight.toFixed(0)})` }));
  writeFileSync(join(out, `option-${n}.review.json`), JSON.stringify({ pass: p.review.pass, checks: p.review.checks, walks: p.walks, sight: { ...p.sight, entryPoint: undefined }, light: p.light, score: p.score, params: p.params }, null, 2));
  const entry = { option: n, score: p.score, heated: Math.round(p.review.heated), params: p.params };
  if (bim) {
    const plan = toCw3Plan2(p, { label });
    const prefix = join(out, `option-${n}`);
    if (bimcraft) {
      const r = buildModel(plan, prefix, { cli: bimcraft, name: label });
      writeFileSync(`${prefix}.bim.json`, JSON.stringify(r, null, 2));
      entry.bim = r.ok ? { ok: true, warnings: r.warnings.length, stairFindings: r.stairCheck ? r.stairCheck.count : null } : { ok: false, error: r.error };
    } else {
      writeFileSync(`${prefix}.bimcraft.txt`, bimScript(plan, { name: label }).script);
      entry.bim = { ok: null, script: `${prefix}.bimcraft.txt` };
    }
  }
  summary.options.push(entry);
});
writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ tried: res.stats.tried, passed: res.stats.passed, rejected: res.stats.rejected, options: summary.options.map((o) => ({ option: o.option, total: +o.score.total.toFixed(1), walks: +o.score.walks.toFixed(1), sight: +o.score.sightlines.toFixed(1), daylight: +o.score.daylight.toFixed(1), heated: o.heated, ...(o.bim ? { bim: o.bim } : {}) })) }, null, 1));

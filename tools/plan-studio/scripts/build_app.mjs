#!/usr/bin/env node
// Builds dist/cw3-plan-studio.html: app/studio.html with every engine module embedded, so the app
// opens straight from a disk or a drive in any current browser, with no server and no install.
//
//   node scripts/build_app.mjs [out.html]
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2] || join(root, 'dist', 'cw3-plan-studio.html');

const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? walk(p) : (f.endsWith('.mjs') && f !== 'cli.mjs' ? [p] : []);
});
const sources = {};
for (const p of walk(join(root, 'engine'))) sources[relative(root, p).split('\\').join('/')] = readFileSync(p, 'utf8');

const page = readFileSync(join(root, 'app', 'studio.html'), 'utf8');
const mark = '/*__ENGINE_SOURCES__*/';
if (!page.includes(mark)) throw new Error('app/studio.html has no engine placeholder');
// Inside a <script> block, "</" would end it early; escape it in the JSON.
const json = JSON.stringify(sources).replace(/<\//g, '<\\/').replace(/<!--/g, '<\\!--');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, page.replace(mark, () => json));
console.log(JSON.stringify({ out, modules: Object.keys(sources).length, bytes: Buffer.byteLength(readFileSync(out)) }));

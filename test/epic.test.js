// The Epic graphics setting: the models and textures its code asks for exist, are small enough to ship,
// and the world generator still records what Epic needs (without changing the street itself).
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { genWorld } from '../shared/world.js';
import { MODELS, TEXTURES } from '../scripts/epic-sources.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'public', 'assets', 'epic');
const man = JSON.parse(fs.readFileSync(path.join(DIR, 'index.json'), 'utf8'));

// every file the manifest lists is there, and the whole set stays a reasonable download
let total = 0;
for (const [k, m] of Object.entries(man.models)) { const f = path.join(DIR, m.file); assert.ok(fs.existsSync(f), `model file for ${k}`); total += fs.statSync(f).size; assert.ok(m.max[1] > m.min[1], `${k} has a size`); }
for (const [k, t] of Object.entries(man.tex)) for (const c of ['col', 'nor', 'arm']) if (t[c]) { const f = path.join(DIR, t[c]); assert.ok(fs.existsSync(f), `${c} texture for ${k}`); total += fs.statSync(f).size; }
assert.ok(man.hdri && fs.existsSync(path.join(DIR, man.hdri)), 'night sky');
assert.ok(total < 30 * 1048576, `Epic assets are ${(total / 1048576).toFixed(1)} MB: keep them under 30`);
// what the sources promise is what was built
for (const k of Object.keys(MODELS)) assert.ok(man.models[k], `${k} was built (run scripts/fetch-epic-assets.mjs)`);
for (const k of Object.keys(TEXTURES)) assert.ok(man.tex[k], `texture set ${k} was built`);
assert.ok(fs.readFileSync(path.join(DIR, 'CREDITS.md'), 'utf8').includes('CC0'), 'credits');

// every model epic.js names (in its furniture rules and street/clutter code) is in the manifest
const src = fs.readFileSync(path.join(ROOT, 'public', 'js', 'epic.js'), 'utf8');
const named = new Set([...src.matchAll(/m: '([A-Za-z0-9_]+)'/g)].map((x) => x[1]));
for (const x of src.matchAll(/'([A-Za-z0-9_]+_(?:0\d|01|02|03|lamp_01|car|hydrant|barrier|unit|can|bag|box_01|torch|pistol))'/g)) named.add(x[1]);
for (const k of named) assert.ok(man.models[k], `epic.js uses ${k}, which is not in the manifest`);

// the generator gives Epic its frames and fixtures, and the street is the same street
const W = genWorld(20261130);
const furn = Object.values(W.brk).filter((e) => e.kind === 'furn');
assert.ok(furn.filter((e) => e.lf).length > furn.length * 0.9, 'furniture records its frame');
for (const e of furn.filter((e) => e.lf)) { const L = e.lf; assert.ok(Math.abs(Math.hypot(...L.a) - 1) < 1e-6 && Math.abs(Math.hypot(...L.b) - 1) < 1e-6 && Math.abs(L.a[0] * L.b[0] + L.a[1] * L.b[1]) < 1e-6, 'frame axes are unit and square'); }
assert.ok(W.fixtures.some((f) => f.kind === 'chandelier') && W.fixtures.some((f) => f.kind === 'barrier'), 'fixtures');
assert.ok(Object.values(W.brk).some((e) => e.item === 'car'), 'cars are marked');
const again = genWorld(20261130);
assert.strictEqual(JSON.stringify(again.boxes), JSON.stringify(W.boxes), 'deterministic');
console.log(`epic: ${Object.keys(man.models).length} models, ${Object.keys(man.tex).length} texture sets, ${(total / 1048576).toFixed(1)} MB; ${named.size} models referenced, all present`);

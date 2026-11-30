#!/usr/bin/env node
// Builds public/assets/epic/ for the Epic graphics setting: Poly Haven models, PBR textures and a night HDRI
// (all CC0, listed in scripts/epic-sources.mjs), shrunk for the web.
//
//   npm i --no-save @gltf-transform/core@4 @gltf-transform/extensions@4 @gltf-transform/functions@4 sharp meshoptimizer
//   node scripts/fetch-epic-assets.mjs [--force]
//
// The result is committed to the repository, so neither Render nor GitHub Pages runs this. It needs git and
// network access to github.com. Mirrors are cloned without file contents (--filter=blob:none) and only the
// 1k files that are used are checked out, into .cache/epic (ignored by git).
// EPIC_TOOLS=<dir> resolves the tools above from another node_modules folder.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MODELS, TEXTURES, HDRI } from './epic-sources.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public', 'assets', 'epic');
const CACHE = process.env.EPIC_CACHE ? path.resolve(process.env.EPIC_CACHE) : path.join(ROOT, '.cache', 'epic');
const FORCE = process.argv.includes('--force');
const MIRROR = 'https://github.com/zuujis-cc0/';

async function need(name) {
  try { return await import(name); } catch { /* fall through */ }
  if (process.env.EPIC_TOOLS) {
    const req = createRequire(path.join(path.resolve(process.env.EPIC_TOOLS), 'x.js'));
    return import(pathToFileURL(req.resolve(name)).href);
  }
  console.error(`Missing ${name}. Install the tools first:\n  npm i --no-save @gltf-transform/core@4 @gltf-transform/extensions@4 @gltf-transform/functions@4 sharp meshoptimizer`);
  process.exit(1);
}
const { NodeIO, getBounds } = await need('@gltf-transform/core');
const { ALL_EXTENSIONS } = await need('@gltf-transform/extensions');
const { dedup, prune, weld, flatten, join, simplify, textureCompress, meshopt } = await need('@gltf-transform/functions');
const sharp = (await need('sharp')).default;
const { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } = await need('meshoptimizer');

const git = (args, cwd) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
const repos = new Map();   // repo -> list of paths it holds
function repo(name) {
  const dir = path.join(CACHE, name);
  if (!fs.existsSync(path.join(dir, '.git'))) {
    fs.mkdirSync(CACHE, { recursive: true });
    console.log('clone', name);
    git(['clone', '-q', '--filter=blob:none', '--no-checkout', '--depth', '1', MIRROR + name, dir], CACHE);
  }
  if (!repos.has(name)) repos.set(name, git(['ls-tree', '-r', '--name-only', 'HEAD'], dir).split('\n').filter(Boolean));
  return dir;
}
function checkout(name, paths) {
  const dir = repo(name), missing = paths.filter((p) => !fs.existsSync(path.join(dir, p)));
  if (missing.length) git(['checkout', '-q', 'HEAD', '--', ...missing], dir);
  return dir;
}
const files = (name, prefix) => { repo(name); return repos.get(name).filter((f) => f.startsWith(prefix)); };

fs.mkdirSync(path.join(OUT, 'models'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'tex'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'hdri'), { recursive: true });
const manifestPath = path.join(OUT, 'index.json');
const old = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {};
const manifest = { version: 1, models: {}, tex: {}, hdri: null };
const credits = [];

await MeshoptEncoder.ready; await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

// ---- models
for (const [key, [rp, id, opt = {}]] of Object.entries(MODELS)) {
  const out = path.join(OUT, 'models', key + '.glb');
  credits.push(`| ${key} | model | [${id}](https://polyhaven.com/a/${id}) |`);
  if (!FORCE && fs.existsSync(out) && old.models && old.models[key]) { manifest.models[key] = old.models[key]; continue; }
  const list = files(rp, `${id}/1k/`);
  const gltf = list.find((f) => f.endsWith('.gltf'));
  if (!gltf) { console.warn('no 1k glTF for', id); continue; }
  const dir = checkout(rp, list);
  const doc = await io.read(path.join(dir, gltf));
  if (opt.keep) { const re = new RegExp(opt.keep); for (const n of doc.getRoot().listNodes()) if (n.getMesh() && !re.test(n.getName())) n.dispose(); }
  const count = () => { let n = 0; for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) n += (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3; return n; };
  const before = count(), maxTris = opt.tris || 5000;   // many of them stand in every flat: keep them light
  const steps = [dedup(), flatten(), join(), weld(), prune()];
  // a big cut needs a looser error bound, or the simplifier stops early
  if (before > maxTris) steps.push(simplify({ simplifier: MeshoptSimplifier, ratio: maxTris / before, error: maxTris / before < 0.5 ? 0.012 : 0.004, lockBorder: false }));
  steps.push(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [opt.tex || 512, opt.tex || 512], quality: 82 }));
  steps.push(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await doc.transform(...steps);
  const scene = doc.getRoot().getDefaultScene() || doc.getRoot().listScenes()[0];
  const b = getBounds(scene);
  await io.write(out, doc);
  const bytes = fs.statSync(out).size;
  manifest.models[key] = { file: `models/${key}.glb`, bytes, tris: Math.round(count()), min: b.min.map((v) => +v.toFixed(4)), max: b.max.map((v) => +v.toFixed(4)) };
  console.log(`model ${key.padEnd(28)} ${String(Math.round(before)).padStart(7)} -> ${String(manifest.models[key].tris).padStart(6)} tris  ${(bytes / 1024).toFixed(0).padStart(5)} KB`);
}

// ---- textures: colour, OpenGL normal, and AO/roughness/metal packed in one
for (const [key, [rp, id, metres]] of Object.entries(TEXTURES)) {
  credits.push(`| ${key} | texture | [${id}](https://polyhaven.com/a/${id}) |`);
  const outs = { col: `tex/${key}_col.webp`, nor: `tex/${key}_nor.webp`, arm: `tex/${key}_arm.webp` };
  if (!FORCE && Object.values(outs).every((f) => fs.existsSync(path.join(OUT, f))) && old.tex && old.tex[key]) { manifest.tex[key] = old.tex[key]; continue; }
  const list = files(rp, `${id}/1k/`);
  const pick = (re) => list.find((f) => re.test(f));
  const src = { col: pick(/_(diff|diffuse|col|color)_1k\.(jpg|png)$/i), nor: pick(/_nor_gl_1k\.(jpg|png)$/i), arm: pick(/_arm_1k\.(jpg|png)$/i) };
  if (!src.col || !src.nor) { console.warn('incomplete texture set', id, Object.keys(src).filter((k) => !src[k])); continue; }
  const dir = checkout(rp, Object.values(src).filter(Boolean));
  for (const k of ['col', 'nor', 'arm']) {
    if (!src[k]) continue;
    const px = k === 'arm' ? 512 : 1024;   // occlusion/roughness/metal is soft detail: half the size, a quarter of the memory
    await sharp(path.join(dir, src[k])).resize(px, px, { fit: 'fill' }).webp({ quality: k === 'nor' ? 90 : 80 }).toFile(path.join(OUT, outs[k]));
  }
  manifest.tex[key] = { col: outs.col, nor: outs.nor, arm: src.arm ? outs.arm : null, m: metres };
  console.log(`texture ${key.padEnd(12)} ${id}`);
}

// ---- night sky for reflections
{
  const [rp, id] = HDRI, f = `${id}/${id}_1k.hdr`, out = path.join(OUT, 'hdri', `${id}_1k.hdr`);
  credits.push(`| sky | HDRI | [${id}](https://polyhaven.com/a/${id}) |`);
  if (FORCE || !fs.existsSync(out)) { const dir = checkout(rp, [f]); fs.copyFileSync(path.join(dir, f), out); }
  manifest.hdri = `hdri/${id}_1k.hdr`;
}

let total = 0;
const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else total += fs.statSync(p).size; } };
walk(OUT);
manifest.bytes = total;
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 1) + '\n');
fs.writeFileSync(path.join(OUT, 'CREDITS.md'), `# Epic graphics assets

Every model, texture and sky here is from [Poly Haven](https://polyhaven.com) and is released under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (public domain): no attribution is required,
but the artists deserve it, so each asset links to its page. They were fetched from the CC0 mirrors at
https://github.com/zuujis-cc0 and resized/compressed by \`scripts/fetch-epic-assets.mjs\`.

| Used as | Kind | Poly Haven asset |
|---|---|---|
${credits.join('\n')}
`);
console.log(`done: ${Object.keys(manifest.models).length} models, ${Object.keys(manifest.tex).length} texture sets, ${(total / 1048576).toFixed(1)} MB in ${path.relative(ROOT, OUT)}`);

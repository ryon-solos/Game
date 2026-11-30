// The Epic graphics setting: real models and photographed materials from Poly Haven (CC0), loaded on demand
// from assets/epic/ (built by scripts/fetch-epic-assets.mjs). Everything here is optional: when the files are
// missing or fail to load, the game simply keeps its own procedural look.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { ws } from './textures.js';

const BASE = './assets/epic/';
let assets = null, loading = null;
export const epicAssets = () => assets;

// Fetch everything once per page; later Game instances reuse it. onProgress(0..1, label)
export function loadEpic(onProgress) {
  if (assets) return Promise.resolve(assets);
  if (loading) return loading;
  loading = (async () => {
    const res = await fetch(BASE + 'index.json');
    if (!res.ok) throw new Error('Epic assets are not on this server');
    const man = await res.json();
    const jobs = [];
    const out = { man, models: {}, tex: {}, hdr: null, bytes: man.bytes || 0 };
    const gl = new GLTFLoader(); gl.setMeshoptDecoder(MeshoptDecoder);
    const tl = new THREE.TextureLoader();
    for (const [k, m] of Object.entries(man.models)) jobs.push(() => gl.loadAsync(BASE + m.file).then((g) => {
      g.scene.updateMatrixWorld(true);
      out.models[k] = { scene: g.scene, min: new THREE.Vector3(...m.min), max: new THREE.Vector3(...m.max) };
    }));
    for (const [k, t] of Object.entries(man.tex)) {
      const set = out.tex[k] = { m: t.m };
      for (const c of ['col', 'nor', 'arm']) if (t[c]) jobs.push(() => tl.loadAsync(BASE + t[c]).then((tx) => {
        tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.colorSpace = c === 'col' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        set[c] = tx;
      }));
    }
    if (man.hdri) jobs.push(() => new RGBELoader().loadAsync(BASE + man.hdri).then((t) => { t.mapping = THREE.EquirectangularReflectionMapping; out.hdr = t; }));
    let done = 0, failed = 0;
    const total = jobs.length;
    // a few at a time: the browser would queue them anyway, and progress stays honest
    const worker = async () => { while (jobs.length) { const j = jobs.shift(); try { await j(); } catch (e) { failed++; console.warn('Epic asset failed', e); } done++; if (onProgress) onProgress(done / total); } };
    await Promise.all(Array.from({ length: 6 }, worker));
    if (failed > total / 2) throw new Error('Most Epic assets failed to load');
    return (assets = out);
  })();
  loading.catch(() => { loading = null; });
  return loading;
}

// Free what the current renderer uploaded (the images stay in memory, so a later renderer can upload them again).
export function releaseEpicGPU() {
  if (!assets) return;
  for (const s of Object.values(assets.tex)) for (const c of ['col', 'nor', 'arm']) if (s[c]) s[c].dispose();
  for (const m of Object.values(assets.models)) m.scene.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    for (const mat of [].concat(o.material || [])) { for (const v of Object.values(mat)) if (v && v.isTexture) v.dispose(); mat.dispose(); }
  });
  if (assets.hdr) assets.hdr.dispose();
}

// ---------------------------------------------------------------- photographed materials
// game material -> [texture set, colour tint, extra]
const SURF = {
  brick: ['brick'], brick2: ['brick2'], brick3: ['brick3'], stucco1: ['stucco1'], stucco2: ['stucco2'], stucco3: ['stucco3'],
  panel: ['panel'], concrete: ['concrete'], stone: ['stone'], walk: ['walk'], roof: ['roof'],
  floorwood: ['floorwood', 0xd8ccc0], floorwood2: ['floorwood2', 0xc8c0b8], floortile: ['floortile', 0xc8c4bc], lino: ['lino', 0xc0bcb4], carpet: ['carpet'], ceil: ['ceil', 0x9a968e],
  wood: ['wood'], wooddark: ['wooddark'], trimw: ['trimw'], bark: ['wooddark', 0x6a6058],
  metal: ['metal'], rail: ['metal', 0x55595e], rust: ['rust'], paint: ['plaster', 0xb0aa9c], wall8: ['damaged', 0x8a8279],
};
export function epicMaterials(M, T, A, aniso) {
  const tex = A.tex;
  const prep = (t) => { if (t) t.anisotropy = aniso; return t; };
  for (const [k, [set, tint = 0xffffff]] of Object.entries(SURF)) {
    const s = tex[set];
    if (!s || !s.col || !M[k]) continue;
    const old = M[k], col = old.userData.col;
    const p = { map: prep(s.col), normalMap: prep(s.nor), color: tint, roughness: 1, metalness: 0 };
    if (s.arm) { p.aoMap = prep(s.arm); p.aoMapIntensity = 1; p.roughnessMap = s.arm; p.metalnessMap = s.arm; p.metalness = 1; }
    M[k] = ws(p, s.m, 'map');
    M[k].userData.col = col;
    old.dispose();
  }
  // the street: photographed asphalt, wet in patches (the procedural puddle map decides where it shines)
  const a = tex.asphalt;
  if (a && a.col) {
    const col = M.asphalt.userData.col; M.asphalt.dispose();
    M.asphalt = ws({ map: prep(a.col), normalMap: prep(a.nor), aoMap: a.arm ? prep(a.arm) : undefined, roughnessMap: T.puddle, roughness: 1, metalness: 0.04, color: 0xd0d4d8 }, a.m, 'puddle');
    M.asphalt.userData.col = col;
  }
  // wallpapers keep their printed patterns, over real plaster relief
  const pl = tex.plaster;
  if (pl && pl.nor) for (let i = 0; i < 8; i++) {
    const m = M['wall' + i];
    if (!m) continue;
    m.normalMap = prep(pl.nor); m.normalScale = new THREE.Vector2(0.8, 0.8); m.bumpMap = null;
    if (pl.arm) { m.aoMap = pl.arm; }
    m.needsUpdate = true;
  }
  // doors and wardrobe fronts: dark wood grain on the whole leaf
  const wd = tex.wooddark;
  if (wd && wd.col) {
    M.door.dispose();
    M.door = new THREE.MeshStandardMaterial({ map: prep(wd.col), normalMap: prep(wd.nor), roughnessMap: wd.arm, aoMap: wd.arm, roughness: 1, color: 0xc8b8a8 });
    M.door.userData.col = 0x5d4a3c;
  }
  const cr = tex.concrete;
  if (cr && cr.col) { M.rubble.map = cr.col; M.rubble.normalMap = cr.nor; M.rubble.bumpMap = null; M.rubble.needsUpdate = true; }
}

// ---------------------------------------------------------------- real furniture
// For each piece of furniture the world generator makes: ways to dress it in models. Each way is a list of parts:
//   m: model, at: [a0, a1, b0, b1] the part's rectangle in the piece's frame (a along the wall, b out from it;
//   default the whole footprint), h: exact height, hmax: tallest it may be, y: height it stands at,
//   face: which way its front looks ('b' out into the room, '-b' at the wall, 'a', '-a'), keep: never stretch.
const RULES = {
  bed: [[{ m: 'GothicBed_01' }], [{ m: 'old_bed_frame', hmax: 1.25 }]],
  sofa: [[{ m: 'Sofa_01', hmax: 0.95 }], [{ m: 'sofa_02', hmax: 0.9 }], [{ m: 'sofa_03', hmax: 1.0 }]],
  armchair: [[{ m: 'ArmChair_01', hmax: 1.15 }], [{ m: 'GreenChair_01', hmax: 1.12 }], [{ m: 'Rockingchair_01', hmax: 1.12 }], [{ m: 'modern_arm_chair_01', hmax: 1.1 }]],
  coffee: [[{ m: 'industrial_coffee_table', at: [0, 1.1, 0.3, 0.9], h: 0.44 }], [{ m: 'gothic_coffee_table', at: [0.05, 1.05, 0.25, 0.95], h: 0.44 }]],
  table: [
    [{ m: 'wooden_table_02', at: [0.5, 1.9, 0.05, 0.95], h: 0.78 }, { m: 'dining_chair_02', at: [0, 0.5, 0.25, 0.75], face: 'a', hmax: 1.0 }, { m: 'dining_chair_02', at: [1.9, 2.4, 0.25, 0.75], face: '-a', hmax: 1.0 }],
    [{ m: 'painted_wooden_table', at: [0.5, 1.9, 0.05, 0.95], h: 0.78 }, { m: 'painted_wooden_chair_02', at: [0, 0.5, 0.25, 0.75], face: 'a', hmax: 1.05 }, { m: 'painted_wooden_chair_02', at: [1.9, 2.4, 0.25, 0.75], face: '-a', hmax: 1.05 }],
  ],
  rtable: [[{ m: 'round_wooden_table_01', at: [0.35, 1.55, 0.05, 1.25], h: 0.78, keep: true }, { m: 'wooden_stool_01', at: [0, 0.42, 0.44, 0.86], h: 0.46, keep: true }, { m: 'wooden_stool_01', at: [1.48, 1.9, 0.44, 0.86], h: 0.46, keep: true }]],
  shelf: [[{ m: 'Shelf_01', h: 1.8 }], [{ m: 'worn_metal_rack', h: 1.8 }], [{ m: 'steel_frame_shelves_02', h: 1.8 }]],
  bookcase: [[{ m: 'wooden_bookshelf_worn', h: 2.08 }], [{ m: 'vintage_cabinet_01', h: 2.1 }]],
  dresser: [[{ m: 'GothicCommode_01', h: 0.95 }], [{ m: 'painted_wooden_cabinet', h: 0.95 }]],
  tv: [[{ m: 'small_wooden_table_01', at: [0, 1.2, 0, 0.45], h: 0.5 }, { m: 'Television_01', at: [0.25, 0.95, 0.02, 0.43], y: 0.5, hmax: 0.5, keep: true }],
    [{ m: 'small_wooden_table_01', at: [0, 1.2, 0, 0.45], h: 0.5 }, { m: 'television_02', at: [0.3, 0.9, 0.02, 0.43], y: 0.5, hmax: 0.45, keep: true }]],
  barrel: [[{ m: 'wine_barrel_01', h: 0.95 }], [{ m: 'barrel_03', h: 0.95 }], [{ m: 'Barrel_01', h: 0.95 }]],
  stool: [[{ m: 'wooden_stool_01', h: 0.5, keep: true }], [{ m: 'painted_wooden_stool', h: 0.5, keep: true }]],
  nightstand: [[{ m: 'ClassicNightstand_01', h: 0.5 }], [{ m: 'painted_wooden_nightstand', h: 0.5 }]],
  desk: [[{ m: 'small_wooden_table_01', at: [0, 1.3, 0, 0.6], h: 0.76 }, { m: 'SchoolChair_01', at: [0.3, 0.82, 0.62, 1.2], face: '-b', hmax: 0.95 }],
    [{ m: 'SchoolDesk_01', at: [0.25, 1.05, 0, 0.6], h: 0.76 }, { m: 'WoodenChair_01', at: [0.36, 0.84, 0.62, 1.2], face: '-b', hmax: 1.25, keep: true }]],
  clock: [[{ m: 'vintage_grandfather_clock_01', h: 2.05 }]],
  wheelchair: [[{ m: 'wheelchair_01', hmax: 1.0 }]],
  crates: [[{ m: 'wooden_crate_01', at: [0, 0.75, 0.1, 0.7], keep: true }, { m: 'wooden_crate_01', at: [0.75, 1.5, 0.1, 0.7], keep: true }, { m: 'wooden_crate_02', at: [0.15, 1.35, 0.1, 0.7], y: 0.34, face: 'a', keep: true }]],
  boxes: [[{ m: 'cardboard_box_01', at: [0, 0.55, 0.05, 0.7], keep: true }, { m: 'cardboard_box_01', at: [0.55, 1.1, 0.05, 0.7], keep: true }, { m: 'cardboard_box_01', at: [0.15, 0.7, 0.05, 0.7], y: 0.44, keep: true }, { m: 'cardboard_box_01', at: [0.45, 1.0, 0.05, 0.7], y: 0.88, keep: true }]],
  picture: [[{ m: 'hanging_picture_frame_01', wall: true }], [{ m: 'hanging_picture_frame_02', wall: true }], [{ m: 'fancy_picture_frame_01', wall: true }]],
  mirror: [[{ m: 'ornate_mirror_01', wall: true }]],
};

const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const _m = new THREE.Matrix4(), _t = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

// Places every model the street needs and hides the boxes they stand in for. Built into the WorldView.
export class EpicModels {
  constructor(view, A) {
    this.view = view; this.A = A;
    this.byG = new Map();          // breakable group -> [{ mesh, index }] model instances to hide when it breaks
    this.batches = new Map();      // model|chunk|io -> placements
    this.hidden = 0; this.placed = 0;
  }
  // a model, fitted into a box: centre (x, z), base y, footprint dims (along the face direction / across it),
  // turned so its front (+z in the file) looks along (fx, fz)
  add(key, g, x, y, z, fx, fz, sx, sy, sz, io, ch) {
    const md = this.A.models[key];
    if (!md) return false;
    const bk = key + '|' + ch + '|' + io;
    let b = this.batches.get(bk);
    if (!b) this.batches.set(bk, (b = { key, ch, io, list: [] }));
    const c = md.min.clone().add(md.max).multiplyScalar(0.5);
    _q.setFromAxisAngle(UP, Math.atan2(fx, fz));
    _m.compose(_v.set(x, y, z), _q, _s.set(sx, sy, sz)).multiply(_t.makeTranslation(-c.x, -md.min.y, -c.z));
    b.list.push({ mat: _m.clone(), g });
    this.placed++;
    return true;
  }
  size(key) { const md = this.A.models[key]; return md ? md.max.clone().sub(md.min) : null; }

  // furniture: fit the parts of the first way whose models all loaded
  furniture(g, e, io, ch) {
    const ways = RULES[e.name];
    if (!ways || !e.lf) return false;
    const L = e.lf, way = ways[hash(g) % ways.length];
    if (way.some((p) => !this.A.models[p.m])) return false;
    for (const p of way) {
      const sz = this.size(p.m), [a0, a1, b0, b1] = p.at || [0, L.w, 0, L.d];
      const face = p.face || 'b';
      const dir = face === 'b' ? L.b : face === '-b' ? [-L.b[0], -L.b[1]] : face === 'a' ? L.a : [-L.a[0], -L.a[1]];
      const across = face === 'b' || face === '-b';
      // the rectangle's size seen from the model: its width (model x) and its depth (model z)
      const rw = across ? a1 - a0 : b1 - b0, rd = across ? b1 - b0 : a1 - a0;
      let y = L.y + (p.y || 0), sx, sy, sz2;
      if (p.wall) {
        const grp = this.view.W.brk[g], hh = Math.max(0.3, grp.y1 - grp.y0 - 0.04), s = Math.min(rw / sz.x, hh / sz.y);
        sx = sy = sz2 = s; y = (grp.y0 + grp.y1) / 2 - sz.y * s / 2;
      } else {
        const s = p.h ? p.h / sz.y : Math.min(rw / sz.x, rd / sz.z, (p.hmax || 9) / sz.y);
        sy = s;
        if (p.keep) { const k = Math.min(s, rw / sz.x * 1.05, rd / sz.z * 1.15); sx = sz2 = p.h ? Math.max(k, s * 0.8) : k; if (!p.h) sy = sx; }
        else { sx = Math.min(Math.max(rw / sz.x, s * 0.75), s * 1.35); sz2 = Math.min(Math.max(rd / sz.z, s * 0.75), s * 1.35); }
      }
      // centred along the wall; its back against the wall end of the rectangle (or the middle, for chairs and the like)
      const depth = sz.z * sz2, am = (a0 + a1) / 2;
      let bm = (b0 + b1) / 2;
      if (face === 'b') bm = b0 + depth / 2; else if (face === '-b') bm = b1 - depth / 2;
      const am2 = face === 'a' ? (a0 + a1) / 2 : face === '-a' ? (a0 + a1) / 2 : am;
      const x = L.o[0] + L.a[0] * am2 + L.b[0] * bm, z = L.o[1] + L.a[1] * am2 + L.b[1] * bm;
      this.add(p.m, g, x, y, z, dir[0], dir[1], sx, sy, sz2, io, ch);
    }
    return true;
  }

  // street things: lamps, cars, clutter
  street(g, e, ch) {
    const at = (key, x, y, z, fx, fz, s) => this.add(key, g, x, y, z, fx, fz, s, s, s, 'o', ch);
    if (e.lamp !== undefined) {
      const l = this.view.W.lamps.find((q) => q.g === g), side = Math.sign((e.z0 + e.z1) / 2) || 1;
      const h = 5.0, s = h / this.size('street_lamp_01').y;
      if (!at('street_lamp_01', (e.x0 + e.x1) / 2, 0, side * 5.5, 0, -side, s)) return false;
      if (l) { l.z = side * 5.5; l.y = h * 0.86; }   // the light sits in its lantern now
      return true;
    }
    if (e.item === 'car') {
      const sz = this.size('covered_car'); if (!sz) return false;
      const len = e.x1 - e.x0, s = Math.min(len / sz.z, (e.z1 - e.z0) / sz.x * 1.05);
      return at('covered_car', (e.x0 + e.x1) / 2, 0, (e.z0 + e.z1) / 2, hash(g) & 1 ? 1 : -1, 0, s);
    }
    const out = -e.side;   // facing the road
    if (e.item === 'dumpster') {
      const sz = this.size('metal_trash_can'), tb = this.size('trashbag'); if (!sz) return false;
      at('metal_trash_can', e.cx, 0.12, e.cz, 0, out, 0.95 / sz.y);
      if (tb) { at('trashbag', e.cx + 1.15, 0.12, e.cz, 0.5, out, 0.62 / tb.y); at('trashbag', e.cx - 1.2, 0.12, e.cz - out * 0.1, -0.6, out, 0.5 / tb.y); at('trashbag', e.cx + 1.4, 0.12, e.cz + out * 0.35, 0.2, -out, 0.45 / tb.y); }
      return true;
    }
    if (e.item === 'drum') { const k = hash(g) & 1 ? 'Barrel_01' : 'barrel_03', sz = this.size(k); return !!sz && at(k, e.cx, 0.12, e.cz, 0, out, 0.88 / sz.y); }
    if (e.item === 'hydrant') { const sz = this.size('fire_hydrant'); return !!sz && at('fire_hydrant', e.cx, 0.12, e.cz, 0, out, 0.8 / sz.y); }
    if (e.item === 'crate') {
      const sz = this.size('wooden_crate_01'); if (!sz) return false;
      const s = 0.8 / sz.x;
      at('wooden_crate_01', e.cx, 0.12, e.cz, 0, out, s); at('wooden_crate_01', e.cx + 0.04, 0.12 + sz.y * s, e.cz, 0.15, out, s * 0.95);
      return true;
    }
    return false;
  }

  // Build the instanced meshes. hide(e) hides one of the WorldView's box/prop instances.
  build(hide) {
    const V = this.view, W = V.W, shadows = V.q.shadow > 0, inner = V.q.pshadow > 0 || V.q.torchShadow;
    const chunkOf = (x) => Math.max(-1, Math.min(5, Math.floor(x / 24)));
    for (const [g, e] of Object.entries(W.brk)) {
      const parts = V.fac.get(g) || [];
      let ok = false;
      if (e.kind === 'furn' && e.lf) ok = this.furniture(g, e, 'i', chunkOf(e.lf.o[0]));
      else if (e.kind === 'street') ok = this.street(g, e, chunkOf((e.x0 + e.x1) / 2));
      if (!ok) continue;
      for (const p of parts) if (p.mesh && (e.kind === 'street' || p.b.body)) { hide(p); this.hidden++; }
    }
    // fixtures: chandeliers, road blocks
    const fxParts = new Map();
    for (const list of [V.boxEntries, V.propEntries]) for (const p of list) if (p.b.fx) { let l = fxParts.get(p.b.fx); if (!l) fxParts.set(p.b.fx, (l = [])); l.push(p); }
    for (const f of W.fixtures) {
      let ok = false;
      if (f.kind === 'chandelier') { const sz = this.size('Chandelier_02'); if (sz) { const s = 0.75 / sz.y; ok = this.add('Chandelier_02', null, f.x, f.y - sz.y * s - 0.02, f.z, 0, 1, s, s, s, 'i', chunkOf(f.x)); } }
      else if (f.kind === 'barrier') { const sz = this.size('concrete_road_barrier'); if (sz) { const s = 1.6 / sz.x; ok = this.add('concrete_road_barrier', null, f.x, 0, f.z, 1, 0, s, 0.9 / sz.y, s, 'o', chunkOf(f.x)); } }
      if (ok) for (const p of fxParts.get(f.id) || []) if (p.mesh) { hide(p); this.hidden++; }
    }
    // a few air-conditioning units hung on the fronts (they go when that piece of wall goes)
    for (const [g, e] of Object.entries(W.brk)) {
      if (e.kind !== 'facade' || e.open !== undefined || e.x1 - e.x0 < 1.1 || e.y1 - e.y0 < 2 || e.y0 < 2 || hash(g) % 6) continue;
      const side = Math.sign(e.z0 + e.z1) || 1, zf = side > 0 ? e.z0 : e.z1, sz = this.size('exterior_aircon_unit');
      if (!sz) break;
      const s = Math.min(0.55, (e.x1 - e.x0 - 0.1) / sz.x);
      this.add('exterior_aircon_unit', g, (e.x0 + e.x1) / 2, e.y0 + 0.5, zf - side * (sz.z * s / 2 + 0.02), 0, -side, s, s, s, 'o', chunkOf(e.x0));
    }
    // instanced meshes: one per model part per stretch of street
    for (const b of this.batches.values()) {
      const meshes = [];
      this.A.models[b.key].scene.traverse((o) => { if (o.isMesh) meshes.push(o); });
      for (const src of meshes) {
        const im = new THREE.InstancedMesh(src.geometry, src.material, b.list.length);
        b.list.forEach((pl, i) => {
          im.setMatrixAt(i, _m.multiplyMatrices(pl.mat, src.matrixWorld));
          if (pl.g) { let l = this.byG.get(pl.g); if (!l) this.byG.set(pl.g, (l = [])); l.push({ mesh: im, index: i }); }
        });
        const glass = src.material.transparent;
        im.castShadow = shadows && !glass && (b.io === 'o' || inner); im.receiveShadow = true;
        im.computeBoundingSphere(); im.frustumCulled = true;
        if (b.io === 'i') V.detail[b.ch + 1].add(im); else V.group.add(im);
      }
    }
  }
}

// first-person torch and pistol (null when the model did not load)
export function epicHeld(key, length) {
  const md = assets && assets.models[key];
  if (!md) return null;
  const g = md.scene.clone(true), sz = md.max.clone().sub(md.min), c = md.min.clone().add(md.max).multiplyScalar(0.5);
  const s = length / Math.max(sz.x, sz.y, sz.z);
  g.position.copy(c).multiplyScalar(-s); g.scale.setScalar(s);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  const wrap = new THREE.Group(); wrap.add(g);
  return wrap;
}

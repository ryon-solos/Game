// Post-processing (ambient occlusion, bloom, colour grade, grain, anti-aliasing) and the rubble physics.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';

export const FX_LAYER = 1;   // sprites, light shafts, decals: drawn, but left out of the occlusion pass

// Epic: light hanging in the fog. For every nearby light the scattered light along each view ray is added in closed
// form (inverse-square falloff integrated along the ray, up to the first surface the depth buffer shows), and the
// torch's cone is ray-marched through slowly drifting dust. Drawn on the linear image, before tone mapping and bloom.
export const VOL_LIGHTS = 8;
const Volumetric = {
  uniforms: {
    tDiffuse: { value: null }, tDepth: { value: null }, projInv: { value: new THREE.Matrix4() }, camWorld: { value: new THREE.Matrix4() },
    camPos: { value: new THREE.Vector3() }, time: { value: 0 }, scatter: { value: 1 }, fogB: { value: 0.085 },
    lPos: { value: Array.from({ length: VOL_LIGHTS }, () => new THREE.Vector4()) }, lCol: { value: Array.from({ length: VOL_LIGHTS }, () => new THREE.Vector3()) },
    tPos: { value: new THREE.Vector3() }, tDir: { value: new THREE.Vector3(0, 0, -1) }, tCol: { value: new THREE.Vector3() }, tCos: { value: new THREE.Vector2(0.8, 0.95) }, tRange: { value: 30 },
    rain: { value: 0 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse, tDepth; uniform mat4 projInv, camWorld; uniform vec3 camPos; uniform float time, scatter, fogB, tRange, rain;
    uniform vec4 lPos[${VOL_LIGHTS}]; uniform vec3 lCol[${VOL_LIGHTS}];
    uniform vec3 tPos, tDir, tCol; uniform vec2 tCos;
    varying vec2 vUv;
    float hash3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
    float noise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
                 mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z); }
    void main(){
      vec4 base = texture2D(tDiffuse, vUv);
      float d = texture2D(tDepth, vUv).x;
      vec4 v = projInv * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); v /= v.w;
      vec3 wp = (camWorld * vec4(v.xyz, 1.0)).xyz, rd = wp - camPos;
      float T = length(rd); rd /= max(T, 1e-4); T = d >= 0.99999 ? 90.0 : min(T, 90.0);
      vec3 acc = vec3(0.0);
      // lamps, candles, the thing's glow: closed-form in-scattering, denser low down where the fog lies
      for (int i = 0; i < ${VOL_LIGHTS}; i++) {
        vec4 L = lPos[i]; vec3 c = lCol[i];
        if (dot(c, c) < 1e-6) continue;
        vec3 op = L.xyz - camPos; float s0 = dot(op, rd); float h = max(length(op - rd * s0), 0.45);
        float I = (atan((T - s0) / h) - atan(-s0 / h)) / h;
        float win = clamp(1.0 - h / L.w, 0.0, 1.0); win *= win;
        acc += c * I * win * exp(-max(L.y, 0.0) * fogB);
      }
      // the torch: a cone of light through dust that drifts
      if (dot(tCol, tCol) > 1e-6) {
        const int N = 20;
        float len = min(T, tRange), stp = len / float(N);
        float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + time * 7.13);
        vec3 sum = vec3(0.0);
        for (int k = 0; k < N; k++) {
          float t = (float(k) + j) * stp; vec3 x = camPos + rd * t, q = x - tPos;
          float dq = length(q), ca = dot(q, tDir) / max(dq, 1e-3);
          float cone = smoothstep(tCos.x, tCos.y, ca);
          if (cone <= 0.0) continue;
          float dust = 0.35 + 0.9 * noise(x * 1.7 + vec3(time * 0.11, -time * 0.05, time * 0.07)) * noise(x * 0.45 - vec3(0.0, time * 0.03, 0.0));
          float fall = 1.0 - dq / tRange; fall = max(fall, 0.0); fall *= fall;
          sum += vec3(cone * dust * fall / (dq * dq + 0.35));
        }
        acc += tCol * sum * stp * (1.0 + rain * 0.8);
      }
      acc *= scatter;
      float m = max(acc.r, max(acc.g, acc.b));
      acc /= 1.0 + m * 0.8;          // soft ceiling: a glow, never a white-out
      gl_FragColor = vec4(base.rgb + acc, base.a);
    }`,
};

const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }';
const Grade = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, hurt: { value: 0 }, fear: { value: 0 }, gamma: { value: 1 }, dead: { value: 0 }, aspect: { value: 1 }, warp: { value: 0 }, sharpen: { value: 0 }, texel: { value: new THREE.Vector2(1 / 1024, 1 / 1024) } },
  vertexShader: VS,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float time, hurt, fear, gamma, dead, aspect, warp, sharpen; uniform vec2 texel; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec2 uv = vUv;
      // dread: the picture breathes and tears a little
      uv += warp * 0.004 * vec2(sin(uv.y * 40.0 + time * 9.0), cos(uv.x * 34.0 + time * 7.0));
      vec2 c = uv - 0.5; float r2 = dot(c, c);
      float ca = 0.0022 + fear * 0.006 + hurt * 0.01 + warp * 0.01;
      vec2 dir = c * r2;
      vec3 col;
      col.r = texture2D(tDiffuse, uv + dir * ca * 4.0).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - dir * ca * 4.0).b;
      // contrast-adaptive sharpening: brings back texture detail lost to anti-aliasing and a scaled render,
      // and backs off on edges that are already hard so it does not ring
      if (sharpen > 0.0) {
        vec3 n = texture2D(tDiffuse, uv + vec2(0.0, texel.y)).rgb, s = texture2D(tDiffuse, uv - vec2(0.0, texel.y)).rgb;
        vec3 e = texture2D(tDiffuse, uv + vec2(texel.x, 0.0)).rgb, w = texture2D(tDiffuse, uv - vec2(texel.x, 0.0)).rgb;
        vec3 mn = min(col, min(min(n, s), min(e, w))), mx = max(col, max(max(n, s), max(e, w)));
        vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, 1e-4), 0.0, 1.0));
        vec3 wt = -amp * sharpen * 0.2;
        col = clamp((col + (n + s + e + w) * wt) / (1.0 + 4.0 * wt), 0.0, 1.0);
      }
      // teal shadows / warm highlights, gentle filmic contrast
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      vec3 shadow = vec3(0.84, 1.02, 1.12), high = vec3(1.08, 1.0, 0.9);
      col *= mix(shadow, high, smoothstep(0.0, 0.6, l));
      col = mix(vec3(l), col, 1.1 - fear * 0.35 - dead * 0.8);
      col = col * col * (3.0 - 2.0 * col) * 0.35 + col * 0.65;
      col = pow(max(col, 0.0), vec3(1.0 / gamma));
      // vignette, pulsing with fear
      float v = smoothstep(0.85, 0.15, sqrt(r2) * (1.25 + fear * 0.35 * (0.8 + 0.2 * sin(time * 6.0))));
      col *= mix(0.3, 1.0, v);
      col += vec3(0.42, 0.0, 0.0) * hurt * hurt * (1.0 - v + 0.06);
      col = mix(col, col * vec3(1.0, 0.25, 0.2), dead * 0.6);
      float g = hash(vUv * vec2(aspect, 1.0) * 900.0 + fract(time) * 100.0) - 0.5;
      col += g * (0.02 + fear * 0.03) * (0.4 + l);
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export class Post {
  // q: the quality tier from game.js
  constructor(renderer, scene, camera, q) {
    this.renderer = renderer; this.scene = scene; this.camera = camera;
    // Epic reads the scene's depth: give the composer render targets a depth texture
    let rt;
    if (q.vol) {
      rt = new THREE.WebGLRenderTarget(256, 256, { type: THREE.HalfFloatType });
      rt.depthTexture = new THREE.DepthTexture(256, 256); rt.depthTexture.type = THREE.UnsignedIntType;
    }
    this.composer = new EffectComposer(renderer, rt);
    // (the composer clones the target for ping-pong, and a cloned depth texture shares its image with the original:
    // one GL texture for both, sampled while drawn into. Give the second one its own)
    if (rt) { const d2 = new THREE.DepthTexture(256, 256); d2.type = THREE.UnsignedIntType; this.composer.renderTarget2.depthTexture = d2; }
    this.composer.addPass(new RenderPass(scene, camera));
    this.vol = null;
    if (q.vol) {
      const vol = this.vol = new ShaderPass(Volumetric);
      const render = vol.render.bind(vol);
      vol.render = (r, write, read, dt, mask) => { vol.uniforms.tDepth.value = read.depthTexture; render(r, write, read, dt, mask); };
      vol.material.depthTest = false; vol.material.depthWrite = false;
      this.composer.addPass(vol);
    }
    if (q.ao) {
      try {
        const ao = this.ao = new GTAOPass(scene, camera, 256, 256);
        // at half resolution: a quarter of the cost, and ambient occlusion is soft anyway
        if (q.aoHalf) { const set = ao.setSize.bind(ao); ao.setSize = (w, h) => set(Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2))); }
        ao.updateGtaoMaterial({ radius: 0.55, distanceExponent: 1.4, thickness: 1.2, scale: 1.25, samples: 12, distanceFallOff: 1, screenSpaceRadius: false });
        ao.blendIntensity = 1;
        const render = ao.render.bind(ao);
        ao.render = (...a) => { camera.layers.disable(FX_LAYER); try { render(...a); } finally { camera.layers.enable(FX_LAYER); } };
        this.composer.addPass(ao);
      } catch (e) { console.warn('ambient occlusion unavailable', e); }
    }
    // one invalid (NaN / infinite) pixel would be smeared over the whole frame by the bloom blur: scrub them first
    this.composer.addPass(new ShaderPass({
      uniforms: { tDiffuse: { value: null } }, vertexShader: VS,
      fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
        void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb;
          if (!(c.r >= 0.0 && c.r < 1e4) || !(c.g >= 0.0 && c.g < 1e4) || !(c.b >= 0.0 && c.b < 1e4)) c = vec3(0.0);
          gl_FragColor = vec4(min(c, vec3(24.0)), 1.0); }`,
    }));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.7, 0.75, 0.8);
    if (q.bloom) this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    if (q.smaa) { try { this.smaa = new SMAAPass(256, 256); this.composer.addPass(this.smaa); } catch (e) { console.warn('SMAA unavailable', e); } }
    this.grade = new ShaderPass(Grade);          // graded in display space, after tone mapping
    this.grade.uniforms.sharpen.value = q.sharpen || 0;
    this.composer.addPass(this.grade);
  }
  size(w, h, pr) {
    this.composer.setPixelRatio(pr); this.composer.setSize(w, h);
    this.grade.uniforms.aspect.value = w / h; this.grade.uniforms.texel.value.set(1 / Math.max(1, w * pr), 1 / Math.max(1, h * pr));
  }
  dispose() {
    for (const p of this.composer.passes) if (p.dispose) p.dispose();
    this.composer.dispose();
  }
  render(dt, u) {
    const g = this.grade.uniforms;
    g.time.value += dt; g.hurt.value = u.hurt; g.fear.value = u.fear; g.gamma.value = u.gamma; g.dead.value = u.dead; g.warp.value = u.warp || 0;
    if (this.vol) {
      const v = this.vol.uniforms, c = this.camera;
      c.updateMatrixWorld(); v.time.value += dt; v.projInv.value.copy(c.projectionMatrixInverse); v.camWorld.value.copy(c.matrixWorld); c.getWorldPosition(v.camPos.value);
    }
    this.composer.render(dt);
  }
}

// ---------------------------------------------------------------- rubble
// Broken things become real pieces: each chunk is a small rigid body that flies, bounces off the
// building's colliders, tumbles, and comes to rest lying on a face.
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _ax = new THREE.Vector3(), _c = new THREE.Color();
const QX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2), QZ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2), YUP = new THREE.Vector3(0, 1, 0);

export class Debris {
  constructor(scene, mat, softTex, col, max = 500, geo = null) {
    this.col = col; this.max = max; this.next = 0;
    this.mesh = new THREE.InstancedMesh(geo || new THREE.BoxGeometry(1, 1, 1), mat, max);
    this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.frustumCulled = false;
    this.parts = Array.from({ length: max }, () => ({ on: false, rest: true, x: 0, y: -50, z: 0, vx: 0, vy: 0, vz: 0, q: new THREE.Quaternion(), tq: new THREE.Quaternion(), wx: 0, wy: 0, wz: 0, sx: 0.1, sy: 0.1, sz: 0.1, r: 0.1, settle: 0, age: 0 }));
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) { this.mesh.setMatrixAt(i, zero); this.mesh.setColorAt(i, _c.set(0xffffff)); }
    scene.add(this.mesh);
    this.scene = scene;
    // dust puffs
    this.dust = [];
    for (let i = 0; i < 90; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, color: 0x8a8580, transparent: true, opacity: 0, depthWrite: false }));
      s.visible = false; s.layers.set(FX_LAYER); scene.add(s); this.dust.push({ s, t: 1, life: 1, vx: 0, vy: 0, vz: 0, size: 1, a: 0.5 });
    }
    this.dn = 0;
  }

  chunk(x, y, z, vx, vy, vz, sx, sy, sz, color = 0x9a9a9a) {
    const i = this.next, p = this.parts[i]; this.next = (this.next + 1) % this.max;
    p.on = true; p.rest = false; p.settle = 0; p.age = 0; p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz;
    p.sx = sx; p.sy = sy === undefined ? sx : sy; p.sz = sz === undefined ? sx : sz; p.r = (p.sx + p.sy + p.sz) / 6;
    p.q.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
    const sp = 2 + Math.hypot(vx, vy, vz) * 0.9;
    p.wx = (Math.random() - 0.5) * sp; p.wy = (Math.random() - 0.5) * sp; p.wz = (Math.random() - 0.5) * sp;
    const k = 0.75 + Math.random() * 0.4;
    this.mesh.setColorAt(i, _c.set(color).multiplyScalar(k)); this.mesh.instanceColor.needsUpdate = true;
    return p;
  }
  puff(x, y, z, size, n = 1, spread = 1, color = 0x4a4642, alpha = 0.34) {
    for (let i = 0; i < n; i++) {
      const d = this.dust[this.dn]; this.dn = (this.dn + 1) % this.dust.length;
      d.s.position.set(x + (Math.random() - 0.5) * spread, y + (Math.random() - 0.5) * spread * 0.6, z + (Math.random() - 0.5) * spread);
      d.vx = (Math.random() - 0.5) * 1.5; d.vy = 0.3 + Math.random() * 0.8; d.vz = (Math.random() - 0.5) * 1.5;
      d.s.material.color.setHex(color); d.t = 0; d.life = 2.5 + Math.random() * 2.5; d.size = size * (0.6 + Math.random() * 0.8); d.a = alpha; d.s.visible = true;
    }
  }
  sparks(x, y, z, n = 10) {
    for (let i = 0; i < n; i++) this.chunk(x, y, z, (Math.random() - 0.5) * 6, 1 + Math.random() * 5, (Math.random() - 0.5) * 6, 0.03, 0.03, 0.09, 0xfff0a0);
    this.puff(x, y, z, 0.8, 3, 0.5, 0xffe0a0, 0.9);
  }

  // Break real parts into pieces. parts: [{x,y,z,sx,sy,sz,color,whole}] (boxes; `whole` = keep in one piece).
  // hit: where it was struck; dir: which way; power: how hard.
  shatter(parts, hit, dir, power = 7, budget = 140) {
    let vol = 0;
    for (const b of parts) vol += b.whole ? 0.1 : Math.max(0.004, b.sx * b.sy * b.sz);
    // piece size so the whole event stays within budget
    const cell = Math.max(0.22, Math.cbrt(vol / Math.max(20, budget)) * 1.25);
    const fling = (x, y, z, sx, sy, sz, color) => {
      const dx = x - hit.x, dy = y - hit.y, dz = z - hit.z, d = Math.hypot(dx, dy, dz) + 0.001, f = 1 / (1 + d * 0.55);
      const j = () => (Math.random() - 0.5) * 2.4;
      this.chunk(x, y, z,
        dir[0] * power * f * (0.4 + Math.random()) + (dx / d) * 1.6 * f + j() * f,
        dir[1] * power * f + Math.random() * 3.5 * f + 0.5,
        dir[2] * power * f * (0.4 + Math.random()) + (dz / d) * 1.6 * f + j() * f,
        sx, sy, sz, color);
    };
    for (const b of parts) {
      if (b.whole || (b.sx <= cell * 1.5 && b.sy <= cell * 1.5 && b.sz <= cell * 1.5)) { fling(b.x, b.y, b.z, Math.max(0.03, b.sx), Math.max(0.03, b.sy), Math.max(0.03, b.sz), b.color); continue; }
      const nx = Math.max(1, Math.round(b.sx / cell)), ny = Math.max(1, Math.round(b.sy / cell)), nz = Math.max(1, Math.round(b.sz / cell));
      const cx = b.sx / nx, cy = b.sy / ny, cz = b.sz / nz;
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
        const jit = 0.75 + Math.random() * 0.25;
        fling(b.x - b.sx / 2 + (i + 0.5) * cx, b.y - b.sy / 2 + (j + 0.5) * cy, b.z - b.sz / 2 + (k + 0.5) * cz, Math.max(0.03, cx * jit), Math.max(0.03, cy * jit), Math.max(0.03, cz * jit), b.color);
      }
    }
  }

  update(dt, cam = null) {
    let dirty = false;
    const col = this.col;
    for (let i = 0; i < this.max; i++) {
      const p = this.parts[i];
      if (!p.on || p.rest) continue;
      dirty = true; p.age += dt;
      if (p.settle > 0) {             // coming to rest: roll onto a face
        p.settle -= dt;
        p.q.slerp(p.tq, Math.min(1, dt * 14));
        if (p.settle <= 0) { p.q.copy(p.tq); p.rest = true; }
      } else {
        p.vy -= 18 * dt;
        const r = Math.min(0.12, p.r), nx = p.x + p.vx * dt, nz = p.z + p.vz * dt;
        if (col.test(nx - r, p.y - r, p.z - r, nx + r, p.y + r, p.z + r)) { p.vx *= -0.3; p.wy += (Math.random() - 0.5) * 6; } else p.x = nx;
        if (col.test(p.x - r, p.y - r, nz - r, p.x + r, p.y + r, nz + r)) { p.vz *= -0.3; p.wy += (Math.random() - 0.5) * 6; } else p.z = nz;
        p.y += p.vy * dt;
        const w = Math.hypot(p.wx, p.wy, p.wz);
        if (w > 0.01) { _ax.set(p.wx / w, p.wy / w, p.wz / w); p.q.premultiply(_q.setFromAxisAngle(_ax, w * dt)); }
        if (p.vy < 0) {
          const fl = col.floorBelow(p.x, p.y + 0.25, p.z), half = Math.min(p.sx, p.sy, p.sz) / 2 + 0.01;
          if (p.y - half <= fl) {
            p.y = fl + half;
            const hs = Math.hypot(p.vx, p.vz);
            if (Math.abs(p.vy) < 2.2 && hs < 1.2 || p.age > 6) {
              // lie flat: thinnest side down, any heading
              p.settle = 0.16;
              const yaw = _q.setFromAxisAngle(YUP, Math.random() * 6.28);
              if (p.sy <= p.sx && p.sy <= p.sz) p.tq.copy(yaw); else if (p.sx <= p.sz) p.tq.copy(yaw).multiply(QZ); else p.tq.copy(yaw).multiply(QX);
            } else {
              p.vy *= -0.3; p.vx *= 0.62; p.vz *= 0.62;
              p.wx = (Math.random() - 0.5) * hs * 5; p.wz = (Math.random() - 0.5) * hs * 5; p.wy *= 0.5;
            }
          }
        }
        if (p.y < -3) { p.on = false; p.y = -50; }
      }
      _m.compose(_p.set(p.x, p.y, p.z), p.q, _s.set(p.sx, p.sy, p.sz));
      this.mesh.setMatrixAt(i, _m);
    }
    if (dirty) this.mesh.instanceMatrix.needsUpdate = true;
    for (const d of this.dust) {
      if (d.t >= d.life) { if (d.s.visible) d.s.visible = false; continue; }
      d.t += dt;
      const k = d.t / d.life;
      d.s.position.x += d.vx * dt; d.s.position.y += d.vy * dt; d.s.position.z += d.vz * dt;
      d.vx *= 0.98; d.vz *= 0.98;
      d.s.scale.setScalar(d.size * (0.5 + k * 1.6));
      // dust is not lit, so it must stay thin, and thinner still right in front of the eye, or it whites the whole view out
      const near = cam ? Math.min(1, Math.max(0, (d.s.position.distanceTo(cam) - 0.7) / 3)) : 1;
      d.s.material.opacity = Math.sin(Math.min(1, k * 4) * Math.PI / 2) * (1 - k) * d.a * near;
    }
  }

  dispose() { this.scene.remove(this.mesh); for (const d of this.dust) this.scene.remove(d.s); }
}

// ---------------------------------------------------------------- rain (Epic)
// Streaks in a box that follows the camera, placed in world space so they do not swim as you turn. They never fall
// inside a building (below its roof, behind its front wall), and they catch the light of the lamps near them and of
// the torch beam: the same light list the volumetric pass uses.
export class Rain {
  constructor(scene, vol, K, roofs, n = 7000) {
    const B = 36, H = 26, pos = new Float32Array(n * 2 * 3), end = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const x = Math.random() * B, y = Math.random() * H, z = Math.random() * B;
      for (let k = 0; k < 2; k++) { pos.set([x, y, z], (i * 2 + k) * 3); end[i * 2 + k] = k; }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('tip', new THREE.BufferAttribute(end, 1));
    const u = vol.uniforms;
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        time: { value: 0 }, cam: { value: new THREE.Vector3() }, box: { value: new THREE.Vector3(B, H, B) }, roofs: { value: roofs },
        lPos: u.lPos, lCol: u.lCol, tPos: u.tPos, tDir: u.tDir, tCol: u.tCol, tCos: u.tCos, amount: { value: 1 }, flash: { value: 0 },
      },
      vertexShader: `
        attribute float tip; uniform float time, amount; uniform vec3 cam, box; uniform float roofs[${roofs.length}];
        uniform vec4 lPos[${VOL_LIGHTS}]; uniform vec3 lCol[${VOL_LIGHTS}]; uniform vec3 tPos, tDir, tCol; uniform vec2 tCos; uniform float flash;
        varying float vA; varying vec3 vC;
        void main(){
          vec3 p = position;
          float speed = 9.0 + fract(p.x * 7.13 + p.z * 3.7) * 3.0;
          p.y = mod(p.y - time * speed, box.y);
          vec3 w = cam + mod(p - cam + box * 0.5, box) - box * 0.5;   // wrapped round the camera, fixed in the world
          w.y = cam.y - box.y * 0.35 + p.y;
          vec3 vel = vec3(0.9, -speed, 0.4);
          w += normalize(vel) * tip * 0.55;
          // not inside the buildings
          float az = abs(w.z);
          int bi = int(clamp(floor(w.x / ${K.BW.toFixed(1)}), 0.0, ${(K.NB - 1).toFixed(1)})) * 2 + (w.z > 0.0 ? 0 : 1);
          float roof = 0.0;
          for (int i = 0; i < ${roofs.length}; i++) if (i == bi) roof = roofs[i];
          bool hidden = (az > ${(K.FRONT + 0.05).toFixed(2)} && w.y < roof + 0.9) || w.y < 0.0 || amount <= 0.0;
          // light it: nearby lamps (inverse square) and the torch cone
          vec3 c = vec3(0.05, 0.06, 0.07) + vec3(0.5, 0.6, 0.75) * flash;
          for (int i = 0; i < ${VOL_LIGHTS}; i++) { vec3 d = lPos[i].xyz - w; float dd = dot(d, d); c += lCol[i] * 26.0 / (dd + 0.6) * max(0.0, 1.0 - sqrt(dd) / lPos[i].w); }
          vec3 q = w - tPos; float dq = length(q); c += tCol * 40.0 * smoothstep(tCos.x, tCos.y, dot(q, tDir) / max(dq, 1e-3)) / (dq * dq + 0.5);
          vC = c; vA = (0.12 + 0.3 * tip) * amount * smoothstep(box.x * 0.5, box.x * 0.3, length(w.xz - cam.xz));
          vec4 mv = modelViewMatrix * vec4(w, 1.0);
          gl_Position = hidden ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
        }`,
      fragmentShader: 'varying float vA; varying vec3 vC; void main(){ gl_FragColor = vec4(vC, vA); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    });
    this.mesh = new THREE.LineSegments(g, this.mat); this.mesh.frustumCulled = false; this.mesh.layers.set(FX_LAYER);
    this.scene = scene; scene.add(this.mesh);
  }
  update(dt, cam, flash) { const u = this.mat.uniforms; u.time.value += dt; u.cam.value.copy(cam); u.flash.value = flash; }
  dispose() { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mat.dispose(); }
}

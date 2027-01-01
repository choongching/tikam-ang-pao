// The "table": one WebGL renderer, a top-down camera, a spot light with soft shadows,
// a lit ground pool, and simple 2D rigid-body physics for flat objects on the table.
import * as THREE from 'three';
import { PMREMGenerator } from 'three';
import { ctx2d, noise, rr, clamp, RM, COARSE, SMALL } from './paint.js';

const DPR = Math.min(typeof devicePixelRatio !== 'undefined' ? devicePixelRatio : 1, 2);

// ---------- shader patches (applied once, globally) ----------
// 1. Triangular dither so dark gradients don't band.
THREE.ShaderChunk.dithering_pars_fragment = `
#ifdef DITHERING
float triNoise( vec2 p ) { return rand( p ) + rand( p + vec2( 17.13, 5.71 ) ) - 1.0; }
vec3 dithering( vec3 color ) { return color + triNoise( gl_FragCoord.xy ) / 255.0; }
#endif
`;
// 2. Soft shadows that get softer with distance (PCSS, "percentage-closer soft shadows"), for the sun light. A real
//    light isn't a single point, so a shadow is crisp right where an object meets the surface and blurs the further
//    it falls. For each point: look around it in the shadow map for whatever blocks the light, see how far above
//    the point that blocker is, and blur the shadow by that much. The blur is done with a rotated spiral of taps
//    and a receiver-plane depth bias, so a wide blur doesn't make thin paper shadow itself.
//    SUN_SHADOW describes the sun's shadow camera (see applySunlight), so distances here come out in cm.
export const SUN_SHADOW = { near: 30, far: 140, fov: 1.24, k: 0.11, minCm: 0.012, searchCm: 0.7 };
{
  const src = THREE.ShaderChunk.shadowmap_pars_fragment;
  const a = src.indexOf('#if defined( SHADOWMAP_TYPE_PCF )');
  const b = src.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )', a);
  const usesSize = src.slice(a, b).includes('shadowMapSize');
  const S = SUN_SHADOW, f = (v) => v.toFixed(5), NB = SMALL ? 10 : 16, NF = SMALL ? 14 : 24;
  if (a > 0 && b > a && usesSize && src.slice(a, b).includes('texture2DCompare') && src.includes('unpackRGBAToDepth')) {
    THREE.ShaderChunk.shadowmap_pars_fragment = src.slice(0, a) + `#if defined( SHADOWMAP_TYPE_PCF )
      vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
      #define SS_LIN( d ) ( ${f(S.near * S.far)} / ( ${f(S.far)} - ( d ) * ${f(S.far - S.near)} ) )
      float zR = SS_LIN( shadowCoord.z );
      float uvPerCm = 1.0 / ( 2.0 * zR * ${f(Math.tan(S.fov / 2))} );
      float spA = 6.2831853 * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
      mat2 spR = mat2( cos( spA ), sin( spA ), - sin( spA ), cos( spA ) );
      vec3 spDx = dFdx( shadowCoord.xyz ), spDy = dFdy( shadowCoord.xyz );
      float spDet = spDx.x * spDy.y - spDx.y * spDy.x;
      vec2 spDz = abs( spDet ) > 1e-12 ? vec2( spDy.y * spDx.z - spDx.y * spDy.z, spDx.x * spDy.z - spDy.x * spDx.z ) / spDet : vec2( 0.0 );
      // 1. what blocks the light near this point, and how far away it is
      float bSum = 0.0, bN = 0.0, sUV = ${f(S.searchCm)} * uvPerCm;
      for ( int i = 0; i < ${NB}; i ++ ) {
        float fi = float( i ) + 0.5;
        vec2 o = spR * vec2( cos( fi * 2.3999632 ), sin( fi * 2.3999632 ) ) * sqrt( fi / ${NB}.0 ) * sUV;
        float d = unpackRGBAToDepth( texture2D( shadowMap, shadowCoord.xy + o ) );
        // the receiver's own surface, tilted toward or away from the light, is not a blocker: compare against the
        // plane it lies in (wide enough for a packet tipped on its edge), and only count what is clearly above it
        if ( d < shadowCoord.z + clamp( dot( o, spDz ), - 0.015, 0.015 ) && SS_LIN( d ) < zR - 0.03 ) { bSum += SS_LIN( d ); bN += 1.0; }
      }
      if ( bN < 0.5 ) {
        shadow = texture2DCompare( shadowMap, shadowCoord.xy, shadowCoord.z );
      } else {
        // 2. blur by how far the blocker is above the point: crisp where it touches, soft where it's high
        float wCm = ${f(S.minCm)} + ${f(S.k)} * max( zR - bSum / bN, 0.0 );
        float rUV = max( 0.5 * wCm * uvPerCm, 0.75 * texelSize.x );
        shadow = 0.0;
        for ( int i = 0; i < ${NF}; i ++ ) {
          float fi = float( i ) + 0.5;
          vec2 o = spR * vec2( cos( fi * 2.3999632 ), sin( fi * 2.3999632 ) ) * sqrt( fi / ${NF}.0 ) * rUV;
          shadow += texture2DCompare( shadowMap, shadowCoord.xy + o, shadowCoord.z + clamp( dot( o, spDz ), - 0.015, 0.015 ) );
        }
        shadow *= ( 1.0 / ${NF}.0 );
      }
    ` + src.slice(b);
  }
}
const seen = new WeakSet();
function dither(obj) {
  if (!obj.material) return;
  for (const m of [].concat(obj.material)) { if (seen.has(m)) continue; seen.add(m); if (!m.dithering) { m.dithering = true; m.needsUpdate = true; } }
}

// ---------- shared renderer and environment ----------
let R = null, ENV = null, maxW = 0, maxH = 0, ENV_KIND = 'studio', TONE = null;
// call before the first Stage: look = { env: 'day' | 'studio', tone: 'neutral' | 'aces', exposure }
export function setLook(look = {}) { ENV_KIND = look.env || ENV_KIND; TONE = look; }
function renderer() {
  if (R) return R;
  R = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  R.setPixelRatio(1);
  R.outputColorSpace = THREE.SRGBColorSpace;
  R.toneMapping = TONE && TONE.tone === 'neutral' ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping;
  R.toneMappingExposure = (TONE && TONE.exposure) || 1;
  R.shadowMap.enabled = true;
  R.shadowMap.type = THREE.PCFShadowMap;
  R.setClearColor(0, 0);
  R.setScissorTest(true);
  R.domElement.addEventListener('webglcontextlost', (e) => e.preventDefault());
  // A small room turned into the reflection map. "studio": dark room with softboxes (card pack).
  // "day": a bright, warm room with a big window, for the red packet.
  const room = new THREE.Scene();
  const quad = new THREE.PlaneGeometry(1, 1);
  const panel = (w, h, x, y, z, k, col = 0xffffff) => {
    const m = new THREE.Mesh(quad, new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(k), side: THREE.DoubleSide }));
    m.scale.set(w, h, 1); m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m);
  };
  if (ENV_KIND === 'day') {
    room.add(new THREE.Mesh(new THREE.BoxGeometry(40, 40, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.30, 0.26, 0.22), side: THREE.BackSide })));
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.55, 0.47, 0.38) }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -19.9; room.add(floor);
    panel(16, 11, -10, 14, -10, 4.2, 0xfff6ea);  // big window, upper left (the sun side)
    panel(18, 12, -2, 19, -2, 1.3, 0xfff4e4);    // bright ceiling, straight overhead (what flat gold mirrors)
    panel(6, 10, 9, 19, 5, 1.1, 0xffeedd);       // second ceiling patch, so moving gold shows an edge sweep
    panel(5, 14, 17, 6, -2, 1.2, 0xffe8d0);      // warm wall bounce, right
    panel(22, 4, 0, 4, 18, 0.9, 0xfff0e4);       // near wall, low
    panel(20, 3, 0, 8, -18, 1.4, 0xeef4ff);      // far window strip, cooler sky
  } else {
    room.add(new THREE.Mesh(new THREE.BoxGeometry(40, 40, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.006, 0.006, 0.007), side: THREE.BackSide })));
    panel(14, 9, -3, 19, -4, 3, 0xfff3e6);
    panel(3, 14, -15, 6, 1, 1.5, 0xf2f4ff);
    panel(2.4, 10, 15, 5, -6, 0.55);
    panel(20, 3, 0, 9, -16, 0.5);
    panel(18, 2, 0, 2, 16, 0.18);
  }
  const pm = new PMREMGenerator(R);
  ENV = pm.fromScene(room, 0.035).texture;
  pm.dispose();
  return R;
}
function ensureSize(w, h) { if (w > maxW || h > maxH) { maxW = Math.max(maxW, w); maxH = Math.max(maxH, h); R.setSize(maxW, maxH, false); } }

// ---------- one global animation loop ----------
const stages = new Set();
let raf = 0, last = 0, mx = 0, my = 0, mouseHooked = false;
function loop(t) {
  raf = stages.size ? requestAnimationFrame(loop) : 0;
  const dt = Math.min(0.05, (t - (last || t)) / 1000); last = t;
  for (const s of stages) if (s.visible && !document.hidden) s.tick(dt, t / 1000);
}
function onMouse(e) { mx = e.clientX / innerWidth * 2 - 1; my = e.clientY / innerHeight * 2 - 1; }

// ---------- table physics ----------
const V3 = new THREE.Vector3(), RAY = new THREE.Raycaster(), NDC = new THREE.Vector2(), PLANE = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const QA = new THREE.Quaternion(), QB = new THREE.Quaternion(), QC = new THREE.Quaternion(), EU = new THREE.Euler();
const AX = new THREE.Vector3(1, 0, 0), AY = new THREE.Vector3(0, 1, 0), AZ = new THREE.Vector3(0, 0, 1);

function corners(b) {
  const c = Math.cos(b.a), s = Math.sin(b.a), hw = b.w / 2, hd = b.d / 2, ax = [c, -s], az = [s, c];
  return { ax, az, pts: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [b.p.x + ax[0] * hw * i + az[0] * hd * j, b.p.y + ax[1] * hw * i + az[1] * hd * j]) };
}
// Do two rotated rectangles overlap (separating axis test)?
function overlaps(a, b, pad = 0) {
  if (Math.hypot(a.p.x - b.p.x, a.p.y - b.p.y) > (Math.hypot(a.w, a.d) + Math.hypot(b.w, b.d)) / 2 + pad) return false;
  const A = corners(a), B = corners(b);
  for (const ax of [A.ax, A.az, B.ax, B.az]) {
    let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
    for (const p of A.pts) { const v = p[0] * ax[0] + p[1] * ax[1]; a0 = Math.min(a0, v); a1 = Math.max(a1, v); }
    for (const p of B.pts) { const v = p[0] * ax[0] + p[1] * ax[1]; b0 = Math.min(b0, v); b1 = Math.max(b1, v); }
    if (a1 < b0 + 0.15 - pad || b1 < a0 + 0.15 - pad) return false;
  }
  return true;
}

// Soft rounded-rectangle shadow texture under each object (blob shadow), cached by aspect.
const blobCache = {};
function blobTex(aspect) {
  const k = aspect.toFixed(2);
  if (blobCache[k]) return blobCache[k];
  const hh = Math.max(32, Math.round(256 / aspect)), x = ctx2d(336, hh + 80);
  x.fillStyle = '#000'; x.fillRect(0, 0, 336, hh + 80);
  x.filter = 'blur(14px)'; x.fillStyle = '#fff'; rr(x, 46, 46, 244, hh - 12, 18); x.fill();
  const t = new THREE.CanvasTexture(x.canvas);
  t.userData = { padX: 336 / 256, padY: (hh + 80) / hh };
  return (blobCache[k] = t);
}

export class Body {
  constructor(stage, root, { w, d, t, lift = 1.6, shadow = true, flipAxis = 'x' }) {
    Object.assign(this, { stage, root, w, d, t, lift, flipAxis });
    root.userData.owner = this;
    this.p = new THREE.Vector2(); this.v = new THREE.Vector2();
    this.a = 0; this.av = 0;            // angle on the table and its speed
    this.y = 0; this.vy = 0; this.rest = 0;
    this.tx = 0; this.tz = 0; this.vtx = 0; this.vtz = 0; // tilt while moving
    this.f = 0; this.F = 0; this.vf = 0;                   // flip angle, target, speed
    this.grabbed = false; this.kin = false;
    this.gl = new THREE.Vector2(); this.target = new THREE.Vector2();
    this.I = (w * w + d * d) / 12; this.asleep = false; this.layer = 0;
    stage.add(root); stage.addBody(this);
    if (shadow) {
      const tx = blobTex(w / d);
      this.cs = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0, alphaMap: tx, transparent: true, depthWrite: false, opacity: 0.6 }));
      this.cs.rotation.x = -Math.PI / 2; this.cs.renderOrder = -1; this.csPad = tx.userData;
      stage.add(this.cs);
    }
  }
  place(x, z, a = 0, flipped = false) { this.p.set(x, z); this.a = a; this.f = this.F = flipped ? Math.PI : 0; this.v.set(0, 0); this.av = 0; this.asleep = false; return this; }
  drop(h, wait = 0) { this.y = h; this.vy = 0; this.wait = wait; this.tx = (Math.random() - 0.5) * 0.5; this.tz = (Math.random() - 0.5) * 0.5; this.asleep = false; }
  grab(point, ev, st) {
    // objects lying on top of this one ride along
    const riders = st.bodies.filter((b) => b !== this && b.layer > this.layer && b.layer < 1e8 && !b.grabbed && overlaps(this, b)).sort((a, b) => a.layer - b.layer);
    this.grabbed = true; this.asleep = false; this.layer = ++st.layerTop;
    for (const b of riders) b.layer = ++st.layerTop;
    for (const b of st.bodies) if (b.on === this) b.on = null;
    for (const b of riders) b.on = this;
    const dx = point.x - this.p.x, dz = point.z - this.p.y, c = Math.cos(this.a), s = Math.sin(this.a);
    this.gl.set(dx * c - dz * s, dx * s + dz * c);
    this.target.set(point.x, point.z);
  }
  dragTo(ev, st) {
    if (st.onPlane(ev, this.rest + this.lift, V3)) this.target.set(clamp(V3.x, st.cx - 1.1 * st.bx, st.cx + 1.1 * st.bx), clamp(V3.z, st.cz - 1.25 * st.bz, st.cz + 1.25 * st.bz));
  }
  release() { this.grabbed = false; }
  tap() { this.grabbed = false; this.flip(); }
  flip() { this.F = this.F > Math.PI / 2 ? 0 : Math.PI; this.asleep = false; this.vy = Math.max(this.vy, 30); }
  support(st, pad = 0) {
    let top = 0;
    for (const b of st.bodies) {
      if (b === this || b.layer > this.layer || !b.root.visible) continue;
      if (b.grabbed && this.on !== b) continue;
      if (overlaps(this, b, pad)) top = Math.max(top, (b.grabbed ? Math.max(b.y, b.rest) : b.rest) + b.t);
    }
    return top;
  }
  step(dt, st) {
    if (this.wait > 0) { this.wait -= dt; return; }
    const c = Math.cos(this.a), s = Math.sin(this.a);
    if (this.grabbed || this.kin) {
      if (this.kin && performance.now() > this.kinUntil) this.kin = false;
      // spring the grab point (offset gl in body space) towards the pointer target
      const ox = this.gl.x * c + this.gl.y * s, oz = -this.gl.x * s + this.gl.y * c;
      const gx = this.p.x + ox, gz = this.p.y + oz;
      const vx = this.v.x + this.av * oz, vz = this.v.y - this.av * ox;
      const k = this.kin ? 70 : 520, cd = this.kin ? 16 : 34;
      const fx = k * (this.target.x - gx) - cd * vx, fz = k * (this.target.y - gz) - cd * vz;
      this.v.x += fx * dt; this.v.y += fz * dt;
      this.av += (oz * fx - ox * fz) / this.I * dt * 0.32; // torque makes it swing round the grab point
      if (this.kin && this.kinA != null) { let e = this.kinA - this.a; e = Math.atan2(Math.sin(e), Math.cos(e)); this.av += (40 * e - 9 * this.av) * dt; }
      this.av *= Math.exp(-7 * dt);
    } else {
      const air = this.y - this.rest > 0.25;
      this.v.multiplyScalar(Math.exp(-(air ? 0.8 : 5.5) * dt));
      this.av *= Math.exp(-(air ? 1.2 : 6.5) * dt);
    }
    this.p.x += this.v.x * dt; this.p.y += this.v.y * dt; this.a += this.av * dt;
    // keep inside the table bounds, with a soft bounce
    const ex = (Math.abs(c) * this.w + Math.abs(s) * this.d) / 2, ez = (Math.abs(s) * this.w + Math.abs(c) * this.d) / 2;
    const bx = Math.max(0, st.bx - 0.9 * ex), bz = Math.max(0, st.bz - 0.9 * ez);
    if (this.p.x < st.cx - bx) { this.p.x = st.cx - bx; this.v.x = 0.3 * Math.abs(this.v.x); }
    if (this.p.x > st.cx + bx) { this.p.x = st.cx + bx; this.v.x = -0.3 * Math.abs(this.v.x); }
    if (this.p.y < st.cz - bz) { this.p.y = st.cz - bz; this.v.y = 0.3 * Math.abs(this.v.y); }
    if (this.p.y > st.cz + bz) { this.p.y = st.cz + bz; this.v.y = -0.3 * Math.abs(this.v.y); }
    const sup = this.support(st);
    this.gap = Math.abs(sup - this.rest);
    this.rest += (sup - this.rest) * Math.min(1, 60 * dt);
    const want = this.rest + (this.grabbed || this.kin ? this.lift : 0);
    if (this.grabbed || this.kin) {
      const ahead = this.support(st, 0.4 + Math.min(2.5, 0.08 * this.v.length()));
      this.vy += (260 * (Math.max(want, ahead + this.lift) - this.y) - 28 * this.vy) * dt;
      this.y += this.vy * dt;
      const floor = sup + Math.abs(Math.sin(this.tx)) * this.d / 2 + Math.abs(Math.sin(this.tz)) * this.w / 2;
      if (this.y < floor) { this.y = floor; if (this.vy < 0) this.vy = 0; }
    } else {
      this.vy -= 980 * dt; this.y += this.vy * dt;
      if (this.y <= want) {
        this.y = want;
        if (this.vy < -40) { this.vy = -0.22 * this.vy; this.vtx += (Math.random() - 0.5) * 6; this.vtz += (Math.random() - 0.5) * 6; }
        else this.vy = 0;
      }
      if (this.y < sup) { this.y = sup; if (this.vy < 0) this.vy = 0; }
    }
    // lean into the direction of travel while held or in the air
    const lean = this.grabbed || this.kin || this.y - this.rest > 0.3;
    const ttx = lean ? clamp(-0.0032 * this.v.y, -0.3, 0.3) : 0, ttz = lean ? clamp(0.0032 * this.v.x, -0.3, 0.3) : 0;
    this.vtx += (240 * (ttx - this.tx) - 15 * this.vtx) * dt; this.tx += this.vtx * dt;
    this.vtz += (240 * (ttz - this.tz) - 15 * this.vtz) * dt; this.tz += this.vtz * dt;
    // flip spring
    this.vf += (150 * (this.F - this.f) - 21 * this.vf) * dt; this.f += this.vf * dt;
  }
  update() {
    const busy = this.grabbed || this.kin || this.wait > 0 || this.gap > 1e-4 || this.v.lengthSq() > 1e-4 || Math.abs(this.av) > 1e-3 || Math.abs(this.vy) > 1e-3 ||
      Math.abs(this.y - this.rest) > 1e-3 || Math.abs(this.F - this.f) > 1e-3 || Math.abs(this.vf) > 1e-3 || Math.abs(this.tx) + Math.abs(this.tz) > 1e-4 || Math.abs(this.vtx) + Math.abs(this.vtz) > 1e-3;
    this.asleep = !busy;
  }
  apply() {
    const fz = this.flipAxis === 'z', flipUp = Math.abs(Math.sin(this.f)) * (fz ? this.w : this.d) / 2;
    const tiltUp = Math.abs(Math.sin(this.tx)) * this.d / 2 + Math.abs(Math.sin(this.tz)) * this.w / 2;
    // tipped, its low edge drops by tiltUp: near the table the whole thing rides up by that much, and however high
    // it is, the low corner is never let through the table (or it would be cut off by it)
    const y = Math.max(this.y + this.t / 2 + flipUp + (this.y - this.rest < 0.3 ? tiltUp : 0), this.rest + this.t / 2 + flipUp + tiltUp);
    this.root.position.set(this.p.x, y, this.p.y);
    const lifted = COARSE ? clamp((this.y - this.rest) / Math.max(0.5, this.lift)) : 0;
    if (COARSE) this.root.scale.setScalar(1 + 0.06 * lifted); // on phones a lifted object grows a little, so the finger doesn't hide it
    QA.setFromEuler(EU.set(this.tx, 0, this.tz)); QB.setFromAxisAngle(AY, this.a); QC.setFromAxisAngle(fz ? AZ : AX, this.f);
    this.root.quaternion.copy(QA).multiply(QB).multiply(QC);
    if (this.cs) {
      const h = Math.max(0, y - this.t / 2 - (this.rest > 0.01 ? this.rest : 0)), L = this.stage.lightDir, k = COARSE ? 0.45 + 0.6 * lifted : 0.45;
      this.cs.position.set(this.p.x + L.x * h * k, (this.rest > 0.01 ? this.rest : 0) + 0.004, this.p.y + L.y * h * k);
      this.cs.rotation.z = this.a;
      const g = 1 + 0.05 * h;
      this.cs.scale.set((fz ? Math.max(0.2, this.w * Math.abs(Math.cos(this.f))) : this.w) * this.csPad.padX * g, (fz ? this.d : Math.max(0.2, this.d * Math.abs(Math.cos(this.f)))) * this.csPad.padY * g, 1);
      this.cs.material.opacity = 0.92 * clamp(1 - h / 3);
      this.cs.visible = this.root.visible;
    }
  }
}


// ---------- the stage ----------
export class Stage {
  constructor(el, { box = null, frame = [20, 15], framePortrait = null, height = 3, elev = 90, fov = 16, light = {}, center = [0, 0], ground = 0x1f1f21, groundEnv = 0.04, groundRough = 0.94, groundFade = true } = {}) {
    Object.assign(this, { el, box, frame, framePortrait, height, elev, fov, center });
    this.cx = center[0]; this.cz = center[1];
    this.bodies = []; this.things = []; this.surfaces = []; this.layerTop = 0;
    this.visible = false; this.dirty = true; this.started = false; this.az = 0; this.el2 = 0;
    this.renderer = renderer();
    const cv = (this.cv = document.createElement('canvas'));
    this.ctx = cv.getContext('2d');
    el.appendChild(cv);
    Object.assign(cv.style, { display: 'block', width: '100%', height: '100%', touchAction: 'pan-y pinch-zoom' });
    this.scene = new THREE.Scene();
    this.scene.environment = ENV;
    this.camera = new THREE.PerspectiveCamera(fov, 1, 1, 600);
    this.camera.up.set(0, 0, -1); // screen-up is -z, so "top of the pack" is negative z
    const L = (this.L = Object.assign({ x: -24, y: 64, z: -20, I: 3.2, angle: 1.1, pen: 0.35 }, light));
    const spot = (this.spot = new THREE.SpotLight(L.color ?? 0xfffaf5, L.I, 0, L.angle, L.pen, 0));
    spot.position.set(L.x, L.y, L.z); spot.castShadow = true;
    spot.shadow.mapSize.set(SMALL ? 2048 : 4096, SMALL ? 2048 : 4096); // fine enough that a packet lying on the table throws a thin, crisp shadow
    spot.shadow.camera.near = 30; spot.shadow.camera.far = 140;
    spot.shadow.bias = -8e-4; spot.shadow.normalBias = SMALL ? 0.2 : 0.08;
    spot.shadow.radius = 5; spot.shadow.blurSamples = 12;
    this.scene.add(spot, spot.target);
    this.lightDir = new THREE.Vector2(L.x, L.z).normalize().multiplyScalar(-1);
    // ground: a dark matte table whose edges fade to transparent (the page shows through)
    const g = ctx2d(256, 256), grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    grad.addColorStop(0, '#fff'); grad.addColorStop(0.3, 'rgb(235,235,235)'); grad.addColorStop(0.62, 'rgb(120,120,120)'); grad.addColorStop(0.86, 'rgb(25,25,25)'); grad.addColorStop(1, '#000');
    g.fillStyle = grad; g.fillRect(0, 0, 256, 256);
    const fade = new THREE.CanvasTexture(g.canvas);
    const bump = new THREE.CanvasTexture(noise('paper', 256)); bump.wrapS = bump.wrapT = THREE.RepeatWrapping; bump.repeat.set(30, 30);
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ color: ground, roughness: groundRough, metalness: 0, envMapIntensity: groundEnv, transparent: true, alphaMap: groundFade ? fade : null, depthWrite: false, opacity: 0, bumpMap: bump, bumpScale: 0.015 }));
    this.ground.rotation.x = -Math.PI / 2; this.ground.receiveShadow = true; this.ground.renderOrder = -2;
    this.scene.add(this.ground);
    // pointer
    this._down = (e) => this.down(e); this._move = (e) => this.move(e); this._up = (e) => this.up(e); this._cancel = (e) => this.up(e, true);
    cv.addEventListener('pointerdown', this._down); cv.addEventListener('pointermove', this._move);
    cv.addEventListener('pointerup', this._up); cv.addEventListener('pointercancel', this._cancel);
    cv.addEventListener('pointerleave', () => { if (!this.drag) cv.style.cursor = ''; });
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener('touchmove', (e) => { const gs = this.gest; if (gs && !gs.mode && e.touches.length === 1) { const t0 = e.changedTouches[0]; if (this.decide(gs, e.timeStamp, t0.clientX, t0.clientY)) this.settle(gs, null); } if (gs && gs.mode === 'scroll') return; if (this.drag) e.preventDefault(); }, { passive: false });
    this.ro = new ResizeObserver(() => this.fit()); this.ro.observe(el); if (box) this.ro.observe(box);
    this.io = new IntersectionObserver((es) => { for (const e of es) { this.visible = e.isIntersecting; if (this.visible) { this.dirty = true; if (!this.started) this.start(); } } }, { rootMargin: '120px' });
    this.io.observe(el);
    stages.add(this);
    if (!mouseHooked) { addEventListener('pointermove', onMouse, { passive: true }); mouseHooked = true; }
    if (!raf) raf = requestAnimationFrame(loop);
    this.fit();
  }
  add(o) { this.scene.add(o); return o; }
  addBody(b) { this.bodies.push(b); b.layer = ++this.layerTop; this.things.push(b); return b; }
  addThing(t) { this.things.push(t); return t; }
  fit() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h) return;
    const bw = (this.box && this.box.clientWidth) || w, bh = (this.box && this.box.clientHeight) || h;
    this.W = Math.round(w * DPR); this.H = Math.round(h * DPR);
    if (this.cv.width !== this.W || this.cv.height !== this.H) { this.cv.width = this.W; this.cv.height = this.H; }
    ensureSize(this.W, this.H);
    const cam = this.camera;
    cam.aspect = bw / bh;
    // the canvas bleeds past the layout box; frame the scene in the box, draw the bleed too
    if (w !== bw || h !== bh) cam.setViewOffset(bw, bh, -(w - bw) / 2, -(h - bh) / 2, w, h); else cam.clearViewOffset();
    const portrait = bw < 620 || bw / bh < 0.95;
    const changed = portrait !== this.portrait;
    this.portrait = portrait;
    const [fw, fd] = (portrait && this.framePortrait) || this.frame;
    const el = THREE.MathUtils.degToRad(this.elev), tn = Math.tan(THREE.MathUtils.degToRad(this.fov) / 2);
    const needD = fd * Math.sin(el) + this.height * Math.cos(el), needW = fw / (2 * tn * cam.aspect);
    this.dist = Math.max(needD / (2 * tn), needW) + 0.5 * fd * Math.cos(el) * 0.15;
    cam.updateProjectionMatrix();
    const visW = (this.visW = 2 * this.dist * tn * cam.aspect), pxPer = bw / visW;
    const mX = (w - bw) / 2, mY = (h - bh) / 2;
    this.bx = Math.min(visW / 2 * 0.94, fw / 2 * 1.25) + Math.max(0, mX - Math.min(64, 0.6 * mX)) / pxPer;
    this.bz = fd / 2 * 1.02 + Math.max(0, mY - 0.6 * mY) / pxPer;
    this.spot.position.set(this.L.x + this.cx, this.L.y, this.L.z + this.cz);
    this.spot.target.position.set(this.cx, 0, this.cz);
    this.placeCamera(true);
    cam.updateMatrixWorld();
    // size the ground to the visible area
    const hit = (x, y) => { RAY.setFromCamera(NDC.set(x, y), cam); PLANE.constant = 0; return RAY.ray.intersectPlane(PLANE, new THREE.Vector3()); };
    const top = hit(0, 0.98), bot = hit(0, -0.98), lf = hit(-0.98, -0.2), rt = hit(0.98, -0.2);
    if (top && bot && lf && rt) { const tl = hit(-1.02, 1.02), tr = hit(1.02, 1.02), wTop = tl && tr ? tr.x - tl.x : 0; this.ground.scale.set(Math.max(rt.x - lf.x, wTop) * 1.7, (bot.z - top.z) * 1.8, 1); this.ground.position.set((lf.x + rt.x) / 2, 0, (top.z + bot.z) / 2); }
    if (changed && this.onLayout) this.onLayout(portrait);
    this.dirty = true;
  }
  placeCamera(snap) {
    // tiny parallax: the camera leans a few degrees toward the mouse (off on touch and reduced motion)
    const az = COARSE || RM ? 0 : 0.045 * mx, el2 = COARSE || RM ? 0 : -0.03 * my;
    if (snap) { this.az = az; this.el2 = el2; }
    const da = (az - this.az) * 0.06, de = (el2 - this.el2) * 0.06;
    this.az += da; this.el2 += de;
    const n = THREE.MathUtils.degToRad(this.elev) + this.el2, d = this.dist;
    this.camera.position.set(this.cx + Math.sin(this.az) * Math.cos(n) * d, Math.sin(n) * d, this.cz + Math.cos(this.az) * Math.cos(n) * d);
    this.camera.lookAt(this.cx, 0, this.cz);
    return Math.abs(da) + Math.abs(de) > 1e-5;
  }
  start() { this.started = true; if (this.onStart) this.onStart(); }
  tick(dt, now) {
    let draw = this.dirty;
    const gm = this.ground.material;
    if (gm.opacity < 1) { gm.opacity = Math.min(1, gm.opacity + dt * (RM ? 99 : 1.6)); draw = true; }
    if (this.placeCamera(false)) draw = true;
    const n = Math.max(1, Math.ceil(dt * 120)), sub = dt / n;
    if (this.things.some((t) => t.step && !t.asleep)) {
      for (let i = 0; i < n; i++) {
        const held = this.things.filter((t) => t.step && t.root.visible && (t.grabbed || t.kin));
        for (const t of held) t.step(sub, this);
        for (const t of this.things) if (t.step && t.root.visible && !held.includes(t)) t.step(sub, this);
      }
    }
    for (const t of this.things) { if (t.update) t.update(dt, now, this); if (!t.asleep) draw = true; if (t.apply) t.apply(this); }
    if (this.onTick && this.onTick(dt, now)) draw = true;
    if (draw || this.dirty) { this.render(); this.dirty = false; }
  }
  render() {
    const r = this.renderer, W = this.W, H = this.H;
    if (!W || !H) return;
    const cam = this.camera, nr = Math.max(1, 0.08 * this.dist), fr = 1.5 * this.dist + 40;
    if (cam.near !== nr || cam.far !== fr) { cam.near = nr; cam.far = fr; cam.updateProjectionMatrix(); }
    this.scene.traverse(dither);
    r.setViewport(0, maxH - H, W, H); r.setScissor(0, maxH - H, W, H);
    const now = performance.now(), fdt = this._lastDraw ? Math.min(0.1, (now - this._lastDraw) / 1000) : 1 / 60; this._lastDraw = now;
    this.fdtAvg = (this.fdtAvg || 1 / 60) * 0.9 + fdt * 0.1; // smoothed frame time, so the game can draw fewer blur steps on a slow machine
    // motion blur (game), done like a camera shutter: with subN > 1 the scene is drawn several times at moments
    // spread across the last part of the frame (onSub moves things there) and the pictures are averaged, so a
    // fast packet smears smoothly along its path instead of showing as separate copies
    const N = this.subN > 1 && this.onSub ? this.subN : 1;
    if (N > 1) {
      for (let k = 0; k < N; k++) {
        this.onSub(k, N, fdt);
        r.render(this.scene, cam);
        if (k === 0) { this.ctx.clearRect(0, 0, W, H); this.ctx.drawImage(r.domElement, 0, 0, W, H, 0, 0, W, H); }
        else { this.ctx.globalAlpha = 1 / (k + 1); this.ctx.drawImage(r.domElement, 0, 0, W, H, 0, 0, W, H); this.ctx.globalAlpha = 1; }
      }
    } else {
      r.render(this.scene, cam);
      this.ctx.clearRect(0, 0, W, H); this.ctx.drawImage(r.domElement, 0, 0, W, H, 0, 0, W, H);
    }
  }
  ndc(e) { const b = this.cv.getBoundingClientRect(); return NDC.set((e.clientX - b.left) / b.width * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1); }
  rayAt(e) { RAY.setFromCamera(this.ndc(e), this.camera); return RAY; }
  onPlane(e, y, out) { const ray = this.rayAt(e); PLANE.constant = -y; return ray.ray.intersectPlane(PLANE, out); }
  pick(e) {
    const ray = this.rayAt(e), roots = this.things.filter((t) => t.pickable !== false && t.root && t.root.visible).map((t) => t.root);
    for (const hit of ray.intersectObjects(roots, true)) { let o = hit.object; while (o && !o.userData.owner) o = o.parent; if (o) return { owner: o.userData.owner, point: hit.point }; }
    return null;
  }
  // Mouse: grab at once. Touch: wait to see if the finger means "scroll the page"
  // (mostly vertical move), "drag sideways", or "hold" (260 ms), then grab.
  down(e) {
    if ((e.button && e.button !== 0) || this.pend || this.drag) return;
    if (this.onDownAny && this.onDownAny(e)) return;
    const hit = this.pick(e);
    if (!hit || hit.owner.locked) return;
    const g = { id: e.pointerId, hit, e: { clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId, pointerType: e.pointerType }, x0: e.clientX, y0: e.clientY, ts: e.timeStamp, mode: null };
    if (e.pointerType === 'touch' && hit.owner.claims && hit.owner.claims(hit.point)) {
      // this object wants the finger right away (a peel or a pull runs up the screen, which would otherwise scroll the page)
      this.gest = g; g.mode = 'claim'; e.preventDefault(); this.begin(g); return;
    }
    if (e.pointerType === 'touch') {
      this.pend = this.gest = g;
      g.timer = setTimeout(() => { if (this.pend === g && !g.mode) { this.begin(g, true); if (navigator.vibrate) navigator.vibrate(8); } }, 260);
      return;
    }
    e.preventDefault(); g.mode = 'mouse'; this.begin(g);
  }
  decide(g, ts, x, y) {
    if (g.mode) return g.mode;
    const dx = x - g.x0, dy = y - g.y0;
    if (ts - g.ts >= 260) g.mode = 'hold';
    else if (Math.hypot(dx, dy) > 8) g.mode = Math.abs(dx) > 1.2 * Math.abs(dy) ? 'side' : 'scroll';
    return g.mode;
  }
  settle(g, e) {
    const d = this.drag;
    if (this.pend === g) {
      if (g.mode === 'scroll') { clearTimeout(g.timer); this.pend = null; return; }
      this.begin(g); if (g.mode === 'side') this.drag.moved = true;
      if (e && this.drag && this.drag.o.dragTo) this.drag.o.dragTo(e, this, this.drag);
    } else if (d && d.g === g && d.prov) {
      d.prov = false;
      if (g.mode === 'scroll') { this.drag = null; if (d.o.release) d.o.release(this); this.dirty = true; }
      else if (g.mode === 'side') { d.held = false; d.moved = true; }
    }
  }
  begin(g, provisional = false) {
    if (g.timer) clearTimeout(g.timer);
    if (this.pend === g) this.pend = null;
    try { this.cv.setPointerCapture(g.id); } catch {}
    this.drag = { id: g.id, g, o: g.hit.owner, x0: g.x0, y0: g.y0, moved: false, ts: g.ts, prov: provisional, held: provisional || g.mode === 'hold' };
    if (g.hit.owner.grab) g.hit.owner.grab(g.hit.point, g.e, this);
    this.cv.style.cursor = 'grabbing'; this.dirty = true;
    if (this.onTouch) this.onTouch();
  }
  move(e) {
    const gs = this.gest;
    if (gs && e.pointerId === gs.id && !gs.mode) {
      const list = (e.getCoalescedEvents && e.getCoalescedEvents()) || [];
      for (const ce of list.length ? list : [e]) if (this.decide(gs, ce.timeStamp, ce.clientX, ce.clientY)) break;
      if (gs.mode) { const was = this.pend === gs; this.settle(gs, e); if (was) return; }
    }
    if (this.pend && e.pointerId === this.pend.id) return;
    const d = this.drag;
    if (!d) { if (e.pointerType === 'mouse') { const h = this.pick(e); this.cv.style.cursor = h && !h.owner.locked ? h.owner.cursor || 'grab' : h && h.owner.lockedCursor ? h.owner.lockedCursor : ''; } return; }
    if (e.pointerId !== d.id) return;
    if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 6) d.moved = true;
    if (d.o.dragTo) d.o.dragTo(e, this, d);
  }
  up(e, cancel) {
    if (this.gest && e.pointerId === this.gest.id) this.gest = null;
    const p = this.pend;
    if (p && e.pointerId === p.id) { clearTimeout(p.timer); this.pend = null; if (!cancel) { this.begin(p); this.up(e); } return; }
    const d = this.drag;
    if (d && e.pointerId === d.id) {
      this.drag = null;
      if (!cancel && !d.moved && e.timeStamp - d.ts < 500 && d.o.tap) d.o.tap(this); else if (d.o.release) d.o.release(this);
      this.cv.style.cursor = e.pointerType === 'mouse' ? d.o.cursor || 'grab' : '';
    }
  }
}

// Drop objects onto the table one by one when the stage first scrolls into view.
export function reveal(stage, bodies, { h = 8, gap = 0.12 } = {}) {
  const go = () => bodies.forEach((b, i) => { b.root.visible = true; if (!RM) b.drop(h + 0.4 * i, i * gap); stage.dirty = true; });
  bodies.forEach((b) => { b.root.visible = false; });
  if (stage.started) go(); else stage.onStart = go;
}

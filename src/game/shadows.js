// The room's shade under one red packet: the part of its shadow that no shadow map gives.
//
// The sun's shadow comes from the light itself (the soft-with-distance shadow in stage.js), for the packets, the
// note and the scraps alike. But a table is also lit by the whole room: the sky through the window and the light
// bouncing around. A packet blocks some of that too, and that shade is what makes it sit on the table instead of
// hovering over it. It is worked out here from where the packet really is: every frame its outline is taken from
// its pose (lifted, tipped on one edge, turning over) as eight points around its edge, each with its own height.
//
// 1. Room shade: soft, straight under the packet, spreading wider and paler as it rises. In a shaft of sun it is
//    weaker, because there the sun is most of the light and the room's share is small.
// 2. Contact: the tight dark seam where the paper sits a millimetre or two off the table, gone once it lifts.
//
// The shade multiplies what is underneath, so a red table goes a deeper red, not grey. When the packet is up in
// the air the shade is drawn a few millimetres up, above the other packets, so it falls across them too.
import * as THREE from 'three';
import { warp } from '../packet/body.js';

const N = 8;
const VERT = `varying vec3 vW; uniform mat4 sm; varying vec4 vG;
void main() { vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; vG = sm * wp; gl_Position = projectionMatrix * viewMatrix * wp; }`;
const FRAG = `
uniform vec3 pts[${N}]; uniform vec3 skyDir; uniform float baseY;
uniform sampler2D gobo; uniform float hasGobo; uniform float opacity;
uniform vec3 skyTint; uniform vec3 seamTint;
varying vec3 vW; varying vec4 vG;
// signed distance from p to the outline pushed along dir onto the plane y = baseY (negative inside),
// and the height above that plane of the nearest bit of edge
vec2 outline(vec2 p, vec3 dir) {
  vec2 q[${N}]; float h[${N}];
  for (int i = 0; i < ${N}; i++) { float hy = max(pts[i].y - baseY, 0.0); h[i] = hy; q[i] = pts[i].xz - dir.xz * (hy / dir.y); }
  float d = 1e9, hh = 0.0, s = 1.0;
  for (int i = 0; i < ${N}; i++) {
    int j = i == ${N - 1} ? 0 : i + 1;
    vec2 a = q[i], e = q[j] - a, w = p - a;
    float t = clamp(dot(w, e) / max(dot(e, e), 1e-6), 0.0, 1.0);
    vec2 r = w - e * t; float dd = dot(r, r);
    if (dd < d) { d = dd; hh = mix(h[i], h[j], t); }
    bool c1 = p.y >= a.y, c2 = p.y < q[j].y, c3 = e.x * w.y > e.y * w.x;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
  }
  return vec2(s * sqrt(d), hh);
}
void main() {
  vec2 p = vW.xz;
  // how much sun reaches this spot (the window's shafts): there the room's share of the light, and its shade, is smaller
  float sun = 0.0;
  if (hasGobo > 0.5) { vec2 g = vG.xy / vG.w; sun = clamp((texture2D(gobo, g).r - 0.08) / 0.32, 0.0, 1.0); }
  vec2 K = outline(p, skyDir);
  float penK = 0.2 + 0.45 * K.y;
  float fadeK = 1.0 / (1.0 + 0.3 * K.y);
  float skyOcc = (1.0 - smoothstep(-0.6 * penK, penK, K.x)) * fadeK * (1.0 - 0.45 * sun);
  float seam = exp(-max(K.x, 0.0) / (0.04 + 0.35 * K.y)) * clamp(1.0 - (K.y - 0.12) / 0.45, 0.0, 1.0);
  vec3 c = mix(vec3(1.0), skyTint, skyOcc) * mix(vec3(1.0), seamTint, seam);
  gl_FragColor = vec4(mix(vec3(1.0), c, opacity), 1.0);
}`;

// the packet's outline in its own frame: corners and the middle of each side, along the folded edge
export function outlinePoints(w, d) {
  const xs = [-w / 2, 0, w / 2, w / 2, w / 2, 0, -w / 2, -w / 2], zs = [-d / 2, -d / 2, -d / 2, 0, d / 2, d / 2, d / 2, 0];
  return xs.map((x, i) => new THREE.Vector3(x, warp(x, zs[i]), zs[i]));
}

export function makePacketShadow(stage, w, d) {
  const spot = stage.spot, local = outlinePoints(w, d), pts = local.map(() => new THREE.Vector3());
  const sunDir = new THREE.Vector3(), skyDir = new THREE.Vector3(); // the sun's way, and the room light's
  const m = new THREE.ShaderMaterial({
    uniforms: {
      pts: { value: pts }, skyDir: { value: skyDir }, baseY: { value: 0 },
      gobo: { value: spot.map || null }, hasGobo: { value: spot.map ? 1 : 0 }, sm: { value: spot.shadow.matrix },
      opacity: { value: 1 },
      // display colours the table is multiplied by: a red table in shade keeps its warmth and goes deeper
      skyTint: { value: new THREE.Color(0.7, 0.58, 0.58) },
      seamTint: { value: new THREE.Color(0.5, 0.38, 0.38) },
    },
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.MultiplyBlending, premultipliedAlpha: true,
  });
  m.toneMapped = false;
  const o = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
  o.rotation.x = -Math.PI / 2; o.renderOrder = -1; o.frustumCulled = false;
  stage.scene.add(o);
  const lo = new THREE.Vector2(), hi = new THREE.Vector2();
  return {
    // root: the packet's group, already posed for this frame; show: drawn at all
    update(root, show) {
      o.visible = show;
      if (!show) return;
      if (spot.map && !m.uniforms.gobo.value) { m.uniforms.gobo.value = spot.map; m.uniforms.hasGobo.value = 1; }
      // the room's light comes mostly from straight above, leaning a little toward the window
      sunDir.subVectors(spot.position, spot.target.position).normalize();
      skyDir.set(sunDir.x * 0.28, 1, sunDir.z * 0.28).normalize();
      root.updateMatrixWorld(true);
      let hmin = 1e9;
      for (let i = 0; i < N; i++) { pts[i].copy(local[i]).applyMatrix4(root.matrixWorld); hmin = Math.min(hmin, pts[i].y); }
      // up in the air, the shadow is drawn just above the packets lying on the table, so it falls over them too
      // (always below this packet's own lowest edge)
      const base = THREE.MathUtils.clamp((hmin - 0.2) * 1.2, 0.003, 0.4);
      m.uniforms.baseY.value = base; o.position.y = base;
      // the plane covers the outline as the room's light pushes it, plus room for the softest edges
      lo.set(1e9, 1e9); hi.set(-1e9, -1e9);
      let hmax = 0;
      for (const p of pts) {
        const h = Math.max(0, p.y - base); hmax = Math.max(hmax, h);
        { const dir = skyDir, x = p.x - dir.x * h / dir.y, z = p.z - dir.z * h / dir.y; lo.x = Math.min(lo.x, x); lo.y = Math.min(lo.y, z); hi.x = Math.max(hi.x, x); hi.y = Math.max(hi.y, z); }
      }
      const pad = 0.9 + 1.1 * hmax;
      o.position.x = (lo.x + hi.x) / 2; o.position.z = (lo.y + hi.y) / 2;
      o.scale.set(hi.x - lo.x + 2 * pad, hi.y - lo.y + 2 * pad, 1);
    },
  };
}

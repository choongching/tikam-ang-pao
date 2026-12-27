// Shadows for a packet lying on the sunlit table, built the way a photo of paper on paper looks:
// 1. contact: a thin, dark line hugging the edge, where the packet meets the table and no light gets in;
// 2. cast: the sun's own shadow, pushed away from the window a few millimetres (the packet's edges sit a
//    hair off the table) and soft at the edges. It is strong in the shafts of sun and nearly gone in the
//    shade bands between them, because there it is the window that makes the shadow;
// 3. occlusion: a wide, faint darkening around the whole packet, from the room's light being blocked.
// The shadows are a deep warm red, the colour of the red table in shade, not grey.
import * as THREE from 'three';
import { ctx2d } from '../engine/paint.js';

const cache = {};
// a white rounded rectangle on black, blurred; the plane it sits on is pad times the packet's size
function rectTex(aspect, blurFrac, pad) {
  const key = aspect.toFixed(3) + blurFrac + pad;
  if (cache[key]) return cache[key];
  const W = 512, H = Math.round(W / aspect), cw = Math.round(W * pad), ch = Math.round(H * pad), x = ctx2d(cw, ch);
  x.fillStyle = '#000'; x.fillRect(0, 0, cw, ch);
  x.filter = `blur(${Math.max(0.5, blurFrac * W)}px)`; x.fillStyle = '#fff';
  const r = 0.012 * W, x0 = (cw - W) / 2, y0 = (ch - H) / 2;
  x.beginPath(); x.moveTo(x0 + r, y0); x.arcTo(x0 + W, y0, x0 + W, y0 + H, r); x.arcTo(x0 + W, y0 + H, x0, y0 + H, r); x.arcTo(x0, y0 + H, x0, y0, r); x.arcTo(x0, y0, x0 + W, y0, r); x.closePath(); x.fill();
  const t = new THREE.CanvasTexture(x.canvas); t.colorSpace = THREE.NoColorSpace;
  return (cache[key] = t);
}

const VERT = `uniform mat4 sm; varying vec2 vUv; varying vec4 vG;
void main() { vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vG = sm * wp; gl_Position = projectionMatrix * viewMatrix * wp; }`;
const FRAG = `uniform sampler2D tex; uniform sampler2D gobo; uniform vec3 col; uniform float op; uniform float sunMix; uniform float hasGobo;
varying vec2 vUv; varying vec4 vG;
void main() {
  float a = texture2D(tex, vUv).r;
  float k = 1.0;
  if (hasGobo > 0.5) {
    vec2 g = vG.xy / vG.w;
    float sun = texture2D(gobo, g).r;
    k = mix(1.0, 0.18 + 0.82 * clamp((sun - 0.06) / 0.34, 0.0, 1.0), sunMix);
  }
  gl_FragColor = vec4(col, a * op * k);
}`;

export function makePacketShadow(stage, w, d) {
  const spot = stage.spot;
  const layer = (blurFrac, pad, colHex, sunMix, order) => {
    const m = new THREE.ShaderMaterial({
      uniforms: { tex: { value: rectTex(w / d, blurFrac, pad) }, gobo: { value: spot.map || null }, sm: { value: spot.shadow.matrix }, col: { value: new THREE.Color(colHex) }, op: { value: 0 }, sunMix: { value: sunMix }, hasGobo: { value: spot.map ? 1 : 0 } },
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
    });
    m.toneMapped = false;
    const o = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
    o.rotation.x = -Math.PI / 2; o.renderOrder = -1 + order * 0.01; o.userData.pad = pad; o.frustumCulled = false;
    stage.scene.add(o);
    return o;
  };
  // colours are display colours: deep, warm reds
  const ao = layer(0.05, 1.5, 0x5a1410, 0.0, 0);
  const cast = layer(0.02, 1.15, 0x3c0907, 1.0, 1);
  const contact = layer(0.003, 1.03, 0x2a0505, 0.35, 2);
  const L = stage.lightDir; // on the table, the way from the light (shadows fall this way)
  return {
    // x, z: centre on the table; a: angle; h: height of the packet's underside above the table;
    // sx, sz: how much of the packet's footprint shows (it narrows while turning over); show: visible
    update(x, z, a, h, sx, sz, show) {
      for (const o of [ao, cast, contact]) { o.visible = show; o.rotation.z = a; }
      if (!show) return;
      if (spot.map && !ao.material.uniforms.gobo.value) for (const o of [ao, cast, contact]) { o.material.uniforms.gobo.value = spot.map; o.material.uniforms.hasGobo.value = 1; }
      const lift = Math.max(0, h);
      // the cast shadow slides away from the window and spreads and fades as the packet rises
      const off = 0.27 + 0.55 * lift, spread = 1 + 0.06 * lift;
      cast.position.set(x + L.x * off, 0.003, z + L.y * off);
      cast.scale.set(w * sx * cast.userData.pad * spread, d * sz * cast.userData.pad * spread, 1);
      // once it's off the table, the light's own (softer) shadow takes over, so this one fades fast: two shadows on top of each other read as a hard drop shadow
      cast.material.uniforms.op.value = 0.6 * Math.max(0, 1 - lift / 0.5);
      // the contact line only while it's touching
      const touch = Math.max(0, 1 - lift / 0.35);
      contact.position.set(x + L.x * 0.08, 0.004, z + L.y * 0.08); // tucked to the shade side, so the sunny edge shows no dark outline
      contact.scale.set(w * sx * contact.userData.pad, d * sz * contact.userData.pad, 1);
      contact.material.uniforms.op.value = 0.72 * touch;
      ao.position.set(x, 0.002, z);
      ao.scale.set(w * sx * ao.userData.pad * spread, d * sz * ao.userData.pad * spread, 1);
      ao.material.uniforms.op.value = 0.32 * Math.max(0, 1 - lift / 4);
    },
  };
}

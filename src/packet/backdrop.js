// The table's surface: a soft, slightly crinkled paper with a faint wave pattern worked into it
// (textured red paper with a seigaiha-like wave print). Painted once on the CPU as a
// seamless tile, then laid on the ground in world units so it stays put as the view reframes.
import * as THREE from 'three';
import { SUN_SHADOW } from '../engine/stage.js';
import { ctx2d, clamp, smooth } from '../engine/paint.js';

const S = 1024;        // tile size in pixels
export const PERIOD = 15; // tile size on the table, cm

// seamless value noise on a lattice of n cells
function lattice(n, seed) {
  const h = new Float32Array(n * n);
  let s = seed >>> 0;
  for (let i = 0; i < n * n; i++) { s = (s * 1664525 + 1013904223) >>> 0; h[i] = s / 4294967296; }
  return (u, v) => { // u, v in [0, 1)
    const x = u * n, y = v * n, i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
    const i0 = ((i % n) + n) % n, j0 = ((j % n) + n) % n, i1 = (i0 + 1) % n, j1 = (j0 + 1) % n;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = h[j0 * n + i0], b = h[j0 * n + i1], c = h[j1 * n + i0], d = h[j1 * n + i1];
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}

// the wave print: rows of overlapping scallops of fine concentric arcs, drawn so the tile repeats
function waves() {
  const x = ctx2d(S, S), R = 128;
  x.fillStyle = '#000'; x.fillRect(0, 0, S, S);
  x.lineCap = 'round';
  const rows = S / (R / 2);
  for (let r = -2; r <= rows + 1; r++) {
    const cy = r * (R / 2), off = (r & 1) ? R : 0;
    for (let cx = -2 * R + off; cx <= S + 2 * R; cx += 2 * R) {
      for (const [ox, oy] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]]) {
        x.save(); x.translate(cx + ox, cy + oy);
        // cover what's behind, then the arcs
        x.fillStyle = '#000'; x.beginPath(); x.arc(0, 0, R, Math.PI, 2 * Math.PI); x.closePath(); x.fill();
        x.strokeStyle = '#fff';
        for (let k = 1; k <= 7; k++) {
          x.lineWidth = k === 7 ? 2.2 : 1.4;
          x.globalAlpha = k === 7 ? 0.9 : 0.55 + 0.05 * k;
          x.beginPath(); x.arc(0, 0, R * k / 7.2, Math.PI * 1.02, Math.PI * 1.98); x.stroke();
        }
        x.restore();
      }
    }
  }
  return x.getImageData(0, 0, S, S).data;
}

export function makeBackdrop() {
  const low = lattice(3, 11), mid = lattice(6, 23), patch = lattice(4, 91);
  const g1 = lattice(96, 5), g2 = lattice(192, 7), g3 = lattice(256, 13), g4 = lattice(512, 17);
  const W = waves();
  const H = new Float32Array(S * S);
  const col = ctx2d(S, S), img = col.createImageData(S, S), d = img.data;
  for (let j = 0; j < S; j++) {
    const v = j / S;
    for (let i = 0; i < S; i++) {
      const u = i / S, k = j * S + i;
      // crinkle: ridged noise makes a network of soft creases, fine noise is the tooth of the paper
      const r1 = 1 - Math.abs(2 * g1(u, v) - 1), r2 = 1 - Math.abs(2 * g2(u, v) - 1);
      const crinkle = 0.35 * r1 * r1 + 0.25 * r2 * r2 + 0.2 * g3(u, v) + 0.14 * g4(u, v);
      // the print fades in and out in patches, never sharp
      const show = smooth(0.32, 0.78, 0.65 * patch(u, v) + 0.35 * mid(u, v));
      const wave = (W[4 * k] / 255) * show;
      H[k] = crinkle + 0.5 * wave;
      // colour: near white (the material colour tints it), soft mottling, a warm gold-ish tint on the print
      const m = 1 + 0.035 * (low(u, v) - 0.5) + 0.02 * (mid(u, v) - 0.5) - 0.03 * (crinkle - 0.6);
      // the base sits below white so the print can show lighter: a pale gold on the soft red
      const t = 0.5 * wave, b = 212 * m;
      d[4 * k] = clamp(b + (255 * m - b) * t, 0, 255);
      d[4 * k + 1] = clamp(b + (238 * m - b) * t, 0, 255);
      d[4 * k + 2] = clamp(b + (175 * m - b) * t, 0, 255);
      d[4 * k + 3] = 255;
    }
  }
  col.putImageData(img, 0, 0);
  // normal map, wrapping at the edges so the tile has no seams
  const nrm = ctx2d(S, S), ni = nrm.createImageData(S, S), nd = ni.data, st = 5.5;
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const l = H[j * S + ((i - 1 + S) % S)], r = H[j * S + ((i + 1) % S)], up = H[((j - 1 + S) % S) * S + i], dn = H[((j + 1) % S) * S + i];
    const nx = -(r - l) * st, ny = -(up - dn) * st, len = Math.hypot(nx, ny, 1), p = 4 * (j * S + i);
    nd[p] = (nx / len * 0.5 + 0.5) * 255; nd[p + 1] = (ny / len * 0.5 + 0.5) * 255; nd[p + 2] = (1 / len * 0.5 + 0.5) * 255; nd[p + 3] = 255;
  }
  nrm.putImageData(ni, 0, 0);
  const mk = (c, srgb) => {
    const t = new THREE.CanvasTexture(c.canvas);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    return t;
  };
  return { map: mk(col, true), normalMap: mk(nrm, false) };
}

// put the tile on the stage's ground and keep it fixed to the table as the ground is resized
export function applyBackdrop(stage) {
  const { map, normalMap } = makeBackdrop();
  const m = stage.ground.material;
  m.map = map; m.normalMap = normalMap; m.normalScale = new THREE.Vector2(0.16, 0.16);
  m.bumpMap = null; m.needsUpdate = true;
  return () => {
    const g = stage.ground, sx = g.scale.x, sy = g.scale.y;
    for (const t of [map, normalMap]) {
      t.repeat.set(sx / PERIOD, sy / PERIOD);
      t.offset.set((g.position.x - sx / 2) / PERIOD, -(g.position.z + sy / 2) / PERIOD);
    }
  };
}

// Sunlight through a window: the key light carries a soft "gobo" (a picture of the light it casts), so the
// table and everything on it sit in broad diagonal shafts of sun with soft window-frame shadow bands between them.
// The spot light projects this picture over its cone, so the packet and notes get lit by the same pattern.
export function sunlightGobo() {
  const N = 1024, x = ctx2d(N, N), c = N / 2;
  x.fillStyle = 'rgb(70,70,70)'; x.fillRect(0, 0, N, N);    // shade: the room's light only
  x.save(); x.translate(c, c); x.rotate(-0.72);
  // a soft-edged band across the picture (u: across the band, centre and width in px, value 0-255)
  const band = (u, w, soft, val, op = 'lighter') => {
    const g = x.createLinearGradient(u - w / 2 - soft, 0, u + w / 2 + soft, 0);
    const a = soft / (w + 2 * soft), col = `rgba(${val},${val},${val},`;
    g.addColorStop(0, col + '0)'); g.addColorStop(a, col + '1)'); g.addColorStop(1 - a, col + '1)'); g.addColorStop(1, col + '0)');
    x.globalCompositeOperation = op; x.fillStyle = g; x.fillRect(u - w / 2 - soft, -N, w + 2 * soft, 2 * N);
  };
  // two window panes of sun, the wide one through the middle
  band(-20, 120, 34, 185);
  band(130, 70, 28, 165);
  band(-150, 44, 30, 130);
  band(250, 60, 40, 120);
  // the mullion between panes, and the soft shadow of a sash bar running the other way
  x.globalCompositeOperation = 'source-over';
  band(58, 12, 12, 80, 'multiply');
  x.rotate(Math.PI / 2 - 0.25);
  band(-60, 10, 14, 120, 'multiply');
  x.restore();
  // the window light is brighter where it falls nearest, and the far corner of the room stays in shade
  x.globalCompositeOperation = 'multiply';
  const v = x.createRadialGradient(c * 0.95, c * 0.9, N * 0.05, c, c, N * 0.62);
  v.addColorStop(0, '#fff'); v.addColorStop(0.55, 'rgb(225,225,225)'); v.addColorStop(1, 'rgb(120,120,120)');
  x.fillStyle = v; x.fillRect(0, 0, N, N);
  const t = new THREE.CanvasTexture(x.canvas);
  t.colorSpace = THREE.SRGBColorSpace; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
export function applySunlight(stage, { angle = 0.62, penumbra = 0.55, boost = 1.35 } = {}) {
  const s = stage.spot;
  s.map = sunlightGobo(); s.angle = angle; s.penumbra = penumbra; s.intensity *= boost;
  // the shadow map covers the cone of light (the window picture is projected through it too), and the shadow
  // shader works out its blur in cm from these same numbers (SUN_SHADOW in stage.js)
  s.shadow.focus = SUN_SHADOW.fov / (2 * angle);
  s.shadow.camera.near = SUN_SHADOW.near; s.shadow.camera.far = SUN_SHADOW.far;
  s.shadow.camera.fov = THREE.MathUtils.radToDeg(SUN_SHADOW.fov); s.shadow.camera.updateProjectionMatrix();
  s.shadow.bias = -1.2e-4; s.shadow.normalBias = 0.02;
}

// Sun and shade: the sky lights the shade a little cooler, and the red table throws a warm red glow up
// onto the undersides of the flap and notes.
export function applySkyAndBounce(stage) {
  const h = new THREE.HemisphereLight(0xc6d6ff, 0xc0463a, 0.42);
  h.position.set(0, 1, 0); stage.scene.add(h);
}

// Soft focus: the camera looks down at an angle, so the table further from (and nearer than) the packet
// goes softly out of focus, like a photo with a shallow depth of field. Cheap: the table's textures are
// sampled from blurrier mip levels the further they are from the focus distance.
export function applySoftFocus(stage, { k = 0.11, max = 4.5 } = {}) {
  const m = stage.ground.material, U = { focusD: { value: 60 }, dofK: { value: k }, dofMax: { value: max } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.fragmentShader = 'uniform float focusD; uniform float dofK; uniform float dofMax;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `
        float dofBias = clamp(abs(-vViewPosition.z - focusD) * dofK, 0.0, dofMax);
        #ifdef USE_MAP
          vec4 sampledDiffuseColor = texture( map, vMapUv, dofBias );
          diffuseColor *= sampledDiffuseColor;
        #endif`)
      .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps
        .replace('texture2D( normalMap, vNormalMapUv )', 'texture( normalMap, vNormalMapUv, dofBias )'));
  };
  m.needsUpdate = true;
  // focus on the middle of the table, where the packet lives
  return () => { U.focusD.value = stage.camera.position.distanceTo(new THREE.Vector3(stage.cx || 0, 0, stage.cz || 0)); };
}

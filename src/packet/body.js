// The packet's body: the gently warped front and back faces, the rolled edges, and the glossy paper
// material. The game builds its three packets from these (see src/game/gpacket.js).
import * as THREE from 'three';
import { smooth, specAA } from '../engine/paint.js';
import { W, D } from './art.js';

const E = 0.012;          // half the gap between front and back paper at the edges
const AMP = 0.035;        // how much the notes inside push the faces apart in the middle
const COLS = 48, ROWS = 100;
const WARP_MAX = 0.085;  // corners lift this much; the body is thick enough that a turned-over packet never dips below the table
export const T = 2 * (E + AMP + WARP_MAX);

// The whole sheet is not perfectly flat: the long edges curl up a hair and the ends lift a little.
export const warp = (x, z) => 0.05 * Math.pow(2 * x / W, 2) + 0.035 * Math.pow(2 * z / D, 2);
// Notes inside bulge the middle; nothing at the folded edges.
let AMPV = AMP;
const bulge = (x, z) => AMPV * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(2 * x / W), 4)), 0.7) * smooth(-D / 2, -D / 2 + 2.6, z) * smooth(D / 2, D / 2 - 1.3, z);
export const frontY = (x, z) => warp(x, z) + E + bulge(x, z);
export const backY = (x, z) => warp(x, z) - E - 0.8 * bulge(x, z);

export function grid(cols, rows, fn, wind) {
  const pos = [], uv = [], idx = [];
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) { const [x, y, z, u, v] = fn(c / cols, r / rows, r, c); pos.push(x, y, z); uv.push(u, v); }
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const a = r * (cols + 1) + c, b = a + 1, d = a + cols + 1, e = d + 1;
    if (wind > 0) idx.push(a, d, b, b, d, e); else idx.push(a, b, d, b, e, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// Front face (looks up), back face (looks down; its texture is painted as seen from the back).
export const frontGeo = () => grid(COLS, ROWS, (s, t) => { const x = (s - 0.5) * W, z = (t - 0.5) * D; return [x, frontY(x, z), z, s, 1 - t]; }, 1);
export const backGeo = () => grid(COLS, ROWS, (s, t) => { const x = (s - 0.5) * W, z = (t - 0.5) * D; return [x, backY(x, z), z, 1 - s, 1 - t]; }, -1);

// Thin folded edges down both sides and along the bottom (half rounds between the faces).
export function rimGeo() {
  const pos = [], idx = [], n = 5, add = (pts) => {
    const base = pos.length / 3, m = pts.length;
    for (const [x, z, ox, oz] of pts) for (let j = 0; j <= n; j++) {
      const th = Math.PI * j / n, yf = frontY(x, z), yb = backY(x, z), mid = (yf + yb) / 2, rad = (yf - yb) / 2;
      pos.push(x + ox * rad * Math.sin(th), mid + rad * Math.cos(th), z + oz * rad * Math.sin(th));
    }
    for (let i = 0; i < m - 1; i++) for (let j = 0; j < n; j++) { const a = base + i * (n + 1) + j, b = a + 1, c = a + n + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  };
  const L = [], R = [], B = [];
  for (let i = 0; i <= ROWS; i++) { const z = (i / ROWS - 0.5) * D; L.push([-W / 2, z, -1, 0]); R.push([W / 2, z, 1, 0]); }
  for (let i = 0; i <= COLS; i++) B.push([(i / COLS - 0.5) * W, D / 2, 0, 1]);
  add(L); add(R); add(B);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

export function paperMat(t, extra = {}) {
  return specAA(new THREE.MeshPhysicalMaterial({
    map: t.map, roughnessMap: t.orm, metalnessMap: t.orm, roughness: 1, metalness: 1,
    clearcoat: 1, clearcoatMap: t.coat, clearcoatRoughness: 1, clearcoatRoughnessMap: t.coat,
    normalMap: t.nrm, normalScale: new THREE.Vector2(1, 1), clearcoatNormalMap: t.nrm, clearcoatNormalScale: new THREE.Vector2(0.7, 0.7),
    specularIntensity: 0.3, side: THREE.FrontSide, ...extra,
  }));
}

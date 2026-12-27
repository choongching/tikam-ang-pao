// Canvas painting helpers. Every texture in this prototype is painted at runtime:
// no image files, no models. Each surface is painted three times in step:
//   colour (albedo), "ORM" (G = roughness, B = metalness, R = iridescence mask)
//   and height (grey, 128 = flat), which becomes a normal map.
import * as THREE from 'three';

export const RM = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export const COARSE = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
export const SMALL = (typeof screen !== 'undefined' ? Math.min(screen.width, screen.height) : 1000) <= 520;

export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const easeOut3 = (t) => 1 - Math.pow(1 - clamp(t), 3);
export const easeInOut3 = (t) => { t = clamp(t); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
export const hash1 = (n) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
export const vnoise = (x) => { const i = Math.floor(x), f = x - i; return lerp(hash1(i), hash1(i + 1), f * f * (3 - 2 * f)); };
export const grey = (v) => `rgb(${v},${v},${v})`;
export const rgb = (r, g, b) => `rgb(${r},${g},${b})`;

export function ctx2d(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c.getContext('2d', { willReadFrequently: false });
}

// Three layers painted together (colour, ORM, height).
export class Layers {
  constructor(w, h, { c = '#000', o = rgb(0, 128, 0), h: ht = 128, ormScale = 0.5 } = {}) {
    this.w = w; this.h = h;
    this.c = ctx2d(w, h);
    this.o = ctx2d(Math.round(w * ormScale), Math.round(h * ormScale));
    this.o.setTransform(ormScale, 0, 0, ormScale, 0, 0);
    this.ht = ctx2d(w, h);
    this.c.fillStyle = c; this.c.fillRect(0, 0, w, h);
    this.o.fillStyle = o; this.o.fillRect(0, 0, w, h);
    this.ht.fillStyle = grey(ht); this.ht.fillRect(0, 0, w, h);
  }
  // draw(fn) once per layer with the given fill: c = colour, o = ORM colour, h = height grey value
  paint(fn, { c = null, o = null, h = null } = {}) {
    for (const [ctx, fill] of [[this.c, c], [this.o, o], [this.ht, h == null ? null : grey(h)]]) {
      if (fill == null) continue;
      ctx.save(); ctx.fillStyle = fill; ctx.strokeStyle = fill; fn(ctx); ctx.restore();
    }
  }
}

// Seeded grain tiles: "pvc" (fine plastic grain), "paper" (grain plus short fibres).
const noiseCache = {};
export function noise(kind = 'pvc', size = 256) {
  const key = kind + size;
  if (noiseCache[key]) return noiseCache[key];
  const x = ctx2d(size, size), img = x.createImageData(size, size), d = img.data;
  let seed = (kind.length * 977 + size) >>> 0;
  const rnd = () => { let t = (seed = (seed + 0x6d2b79f5) >>> 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const amp = kind === 'pvc' ? 10 : 16;
  for (let i = 0; i < size * size; i++) { const v = 128 + (rnd() - 0.5) * amp; d[4 * i] = d[4 * i + 1] = d[4 * i + 2] = v; d[4 * i + 3] = 255; }
  x.putImageData(img, 0, 0);
  if (kind !== 'pvc') {
    x.lineCap = 'round';
    for (let k = 0; k < 500; k++) {
      const px = rnd() * size, py = rnd() * size, ang = rnd() * Math.PI * 2, len = 4 + rnd() * 10;
      x.strokeStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
      x.lineWidth = 0.6 + 0.9 * rnd();
      for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
        x.beginPath(); x.moveTo(px + ox, py + oy);
        x.quadraticCurveTo(px + ox + Math.cos(ang + 0.6) * len * 0.5, py + oy + Math.sin(ang + 0.6) * len * 0.5, px + ox + Math.cos(ang) * len, py + oy + Math.sin(ang) * len);
        x.stroke();
      }
    }
  }
  return (noiseCache[key] = x.canvas);
}

export function grain(ctx, w, h, alpha, kind = 'pvc', scale = 1) {
  ctx.save(); ctx.globalAlpha = alpha;
  const p = ctx.createPattern(noise(kind), 'repeat');
  p.setTransform(new DOMMatrix().scale(scale));
  ctx.fillStyle = p; ctx.fillRect(0, 0, w, h); ctx.restore();
}

// Separable box blur on a float array (in place).
function boxBlur(a, w, h, r) {
  const tmp = new Float32Array(a.length), n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const row = y * w; let s = 0;
    for (let k = -r; k <= r; k++) s += a[row + clamp(k, 0, w - 1)];
    for (let x = 0; x < w; x++) { tmp[row + x] = s / n; s += a[row + Math.min(x + r + 1, w - 1)] - a[row + Math.max(x - r, 0)]; }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += tmp[clamp(k, 0, h - 1) * w + x];
    for (let y = 0; y < h; y++) { a[y * w + x] = s / n; s += tmp[Math.min(y + r + 1, h - 1) * w + x] - tmp[Math.max(y - r, 0) * w + x]; }
  }
}

// Height (grey) canvas to a tangent-space normal map canvas.
export function heightToNormal(src, scale = 0.5, strength = 3, blur = 1) {
  const w = Math.max(4, Math.round(src.width * scale)), h = Math.max(4, Math.round(src.height * scale));
  const x = ctx2d(w, h); x.drawImage(src, 0, 0, w, h);
  const px = x.getImageData(0, 0, w, h).data, hm = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) hm[i] = px[4 * i] / 255;
  if (blur) { boxBlur(hm, w, h, blur); boxBlur(hm, w, h, blur); }
  const out = x.createImageData(w, h), d = out.data;
  for (let y = 0; y < h; y++) {
    const yu = y > 0 ? y - 1 : y, yd = y < h - 1 ? y + 1 : y;
    for (let xx = 0; xx < w; xx++) {
      const xl = xx > 0 ? xx - 1 : xx, xr = xx < w - 1 ? xx + 1 : xx;
      const nx = -(hm[y * w + xr] - hm[y * w + xl]) * strength;
      const ny = -(hm[yu * w + xx] - hm[yd * w + xx]) * strength;
      const l = Math.hypot(nx, ny, 1), p = (y * w + xx) * 4;
      d[p] = (nx / l * 0.5 + 0.5) * 255; d[p + 1] = (ny / l * 0.5 + 0.5) * 255; d[p + 2] = (1 / l * 0.5 + 0.5) * 255; d[p + 3] = 255;
    }
  }
  x.putImageData(out, 0, 0);
  return x.canvas;
}

const MAX_TEX = SMALL ? 1024 : 1e9;
export function tex(canvas, isColour) {
  let src = canvas;
  const m = Math.max(canvas.width, canvas.height);
  if (m > MAX_TEX) { const s = MAX_TEX / m, x = ctx2d(Math.round(canvas.width * s), Math.round(canvas.height * s)); x.imageSmoothingQuality = 'high'; x.drawImage(canvas, 0, 0, x.canvas.width, x.canvas.height); src = x.canvas; }
  const t = new THREE.CanvasTexture(src);
  t.colorSpace = isColour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

export function rr(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

// Shrink font size until text fits the width.
export function fit(ctx, text, fontFn, max, min, width) {
  let s = max; ctx.font = fontFn(s);
  while (ctx.measureText(text).width > width && s > min) ctx.font = fontFn(--s);
  return s;
}


// Geometric specular antialiasing: raise roughness where the normal changes fast
// between pixels, so thin bright highlights on crinkled foil don't sparkle.
const SPEC_AA = `#include <lights_physical_fragment>
{
  vec3 aaU = dFdx( normal ), aaV = dFdy( normal );
  float aaK = clamp( 0.5 * ( dot( aaU, aaU ) + dot( aaV, aaV ) ) - 2e-4, 0.0, 0.18 );
  material.roughness = min( 1.0, sqrt( sqrt( pow2( pow2( material.roughness ) ) + aaK ) ) );
  #ifdef USE_CLEARCOAT
  vec3 ccU = dFdx( clearcoatNormal ), ccV = dFdy( clearcoatNormal );
  float ccK = clamp( 0.5 * ( dot( ccU, ccU ) + dot( ccV, ccV ) ) - 2e-4, 0.0, 0.18 );
  material.clearcoatRoughness = min( 1.0, sqrt( sqrt( pow2( pow2( material.clearcoatRoughness ) ) + ccK ) ) );
  #endif
}`;
export function specAA(mat) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prev && prev !== THREE.Material.prototype.onBeforeCompile) prev(sh, r);
    if (sh.fragmentShader.includes('#include <lights_physical_fragment>')) sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_fragment>', SPEC_AA);
  };
  return mat;
}

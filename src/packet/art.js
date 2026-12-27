// Red packet art, painted at load. Each surface is painted in four layers in step:
//   colour, "ORM" (G = roughness, B = metalness), coat (R = clear varnish amount,
//   G = varnish roughness) and height (grey, 128 = flat), which becomes a normal map.
// Size in centimetres (1 unit = 1 cm). Proportions from the RP0005 dieline.
import * as THREE from 'three';
import { ctx2d, grey, rgb, grain, noise, heightToNormal, tex, hash1 } from '../engine/paint.js';
import { GOLD_D, GOLD_BOX, FLAP_PTS } from './design.js';

export const W = 8.5, D = 17.65;                 // front panel
export const FLAP_D = 0.4202 * W;                // top flap depth (3.57)
export const BACK_W = 7.8, SIDE_SHOW = W - BACK_W; // back panel width, side flap strip left showing
export const TW = 1024, TH = Math.round(TW * D / W); // 2126
export const PX = TW / W;                        // texture pixels per cm
export const GLUE0 = 1.45, GLUE1 = 2.55;         // glue band under the flap, in cm from the top fold (dieline guide line ~1.95)
export const MOUTH = 0.25;                       // the back panel stops this far below the top fold

export const RED = rgb(178, 28, 42);             // design red, a touch richer than the screen swatch
const GOLD = rgb(246, 204, 118);

// finishes (ORM and coat values)
const PAPER = { o: rgb(0, 150, 0), k: rgb(150, 30, 0) };        // laminated gloss paper: varnish 0.6, rough 0.12
const GOLDF = { o: rgb(0, 40, 255), k: rgb(235, 12, 0) };       // hot-foil gold: a mirror (metal 1, rough 0.16) under a thick glossy UV coat

export class Layers4 {
  constructor(w, h, base, s = 0.5) {
    this.w = w; this.h = h;
    this.c = ctx2d(w, h); this.ht = ctx2d(w, h);
    const half = (fill) => { const x = ctx2d(Math.round(w * s), Math.round(h * s)); x.setTransform(s, 0, 0, s, 0, 0); x.fillStyle = fill; x.fillRect(0, 0, w, h); return x; };
    this.o = half(base.o); this.k = half(base.k);
    this.c.fillStyle = base.c; this.c.fillRect(0, 0, w, h);
    this.ht.fillStyle = grey(128); this.ht.fillRect(0, 0, w, h);
  }
  paint(fn, { c = null, o = null, k = null, h = null } = {}) {
    for (const [ctx, fill] of [[this.c, c], [this.o, o], [this.k, k], [this.ht, h == null ? null : grey(h)]]) {
      if (fill == null) continue;
      ctx.save(); ctx.fillStyle = fill; ctx.strokeStyle = fill; fn(ctx); ctx.restore();
    }
  }
  maps(normalStrength = 5) {
    return {
      map: tex(this.c.canvas, true), orm: tex(this.o.canvas, false), coat: tex(this.k.canvas, false),
      nrm: tex(heightToNormal(this.ht.canvas, 1, normalStrength, 1), false),
    };
  }
}

// Soft printing unevenness: a few large blotches of slightly lighter and darker ink.
function inkCloud(ctx, w, h, seed, a = 0.05) {
  ctx.save(); ctx.filter = `blur(${Math.round(w / 10)}px)`;
  for (let i = 0; i < 9; i++) {
    const v = hash1(seed + i * 3.7) > 0.5;
    ctx.fillStyle = v ? `rgba(255,236,230,${a})` : `rgba(40,0,6,${a * 1.4})`;
    ctx.beginPath(); ctx.ellipse(w * hash1(seed + i), h * hash1(seed + 2 * i + 1), w * (0.15 + 0.25 * hash1(seed + 5 * i)), h * (0.08 + 0.12 * hash1(seed + 7 * i)), 3 * hash1(i), 0, 7); ctx.fill();
  }
  ctx.restore();
}
function paperGrain(L) {
  grain(L.ht, L.w, L.h, 0.32, 'paper', 1.6);
  grain(L.c, L.w, L.h, 0.035, 'paper', 1.6);
}

function flapOutline(ctx, w, h) { // in back-view canvas coords, fold at y = 0
  ctx.beginPath();
  FLAP_PTS.forEach(([u, v], i) => {
    const e = Math.min(1, v / 0.16), k = e * e * (3 - 2 * e);
    const side = u < 0.5 ? u : 1 - u, sd = side * k, ux = u < 0.5 ? sd : 1 - sd;
    const x = (1 - ux) * w, y = (v / 0.4202) * h; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  });
  ctx.closePath();
}

let goldPath = null;
const gold = () => goldPath || (goldPath = new Path2D(GOLD_D));

// ---------------------------------------------------------------- the tear, done properly
// A field T over the glue band: T > 0 where the glue ripped the coated surface away (in px, roughly the
// distance inside the tear's edge). Built like real paper delamination: a band with deep crenellated
// lobes (from a photo of a peeled flap), long streaks running the way the flap was pulled, islands where the
// glue never grabbed, and fine fractal raggedness on every edge. Shared by the back and the flap's underside.
const vn2 = (() => { // 2D value noise
  const h = (i, j) => { const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return v - Math.floor(v); };
  return (x, y) => { const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = h(i, j), b = h(i + 1, j), c = h(i, j + 1), d = h(i + 1, j + 1); return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy; };
})();
const fbm2 = (x, y, oct = 5) => { let s = 0, a = 0.5, f = 1, n = 0; for (let o = 0; o < oct; o++) { s += a * vn2(x * f + 13.1 * o, y * f - 7.7 * o); n += a; a *= 0.5; f *= 2.07; } return s / n; };
let tearCache = null;
export function tearField() {
  if (tearCache) return tearCache;
  const w = TW, H = Math.round((GLUE1 + 0.45) * PX), y0 = GLUE0 * PX, y1 = GLUE1 * PX, mm = PX / 10;
  // inside the flap, with a margin from its edge
  const f = ctx2d(w, H); f.fillStyle = '#000'; f.fillRect(0, 0, w, H); f.fillStyle = '#fff'; flapOutline(f, w, FLAP_D * PX); f.fill();
  f.lineWidth = 0.7 * PX; f.strokeStyle = '#000'; flapOutline(f, w, FLAP_D * PX); f.stroke();
  // a soft version of the flap's shape, so the tear fades out raggedly before the flap's edge instead of following it
  const fs = ctx2d(w, H); fs.filter = 'blur(18px)'; fs.drawImage(f.canvas, 0, 0);
  const fd = f.getImageData(0, 0, w, H).data, sd = fs.getImageData(0, 0, w, H).data;
  const T = new Float32Array(w * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x;
    if (fd[4 * k] < 128) { T[k] = -40; continue; }
    const u = x / PX, v = y / PX; // cm
    // the two edges of the band: lobes and spikes, like a mountain ridge, sharper on the bottom (peel start)
    const r1 = 1 - Math.abs(2 * fbm2(u * 0.9, 3.1, 4) - 1), r2 = 1 - Math.abs(2 * fbm2(u * 2.3, 8.7, 4) - 1);
    const topE = y0 + (-0.22 + 0.3 * fbm2(u * 1.1, 1.7) + 0.1 * r2) * PX;
    const botE = y1 - (-0.1 + 0.4 * r1 * r1 + 0.12 * fbm2(u * 3.7, 5.3)) * PX;
    let t = Math.min(y - topE, botE - y);
    // long streaks along the pull, and islands where the glue never took
    t += (fbm2(u * 4.2, v * 0.8, 4) - 0.5) * 1.6 * mm * 10 * 0.35;
    t -= Math.max(0, 0.38 - fbm2(u * 1.6 + 40, v * 2.2, 4)) * 0.8 * PX;
    // fine raggedness at every scale
    t += (fbm2(u * 26, v * 26, 3) - 0.5) * 1.6 * mm + (vn2(u * 90, v * 90) - 0.5) * 0.7 * mm;
    t -= (1 - sd[4 * k] / 255) * 1.1 * PX;
    T[k] = t;
  }
  return (tearCache = { T, w, H });
}
// paint the tear into a layer set: side 'back' (the red coating ripped off, pulp showing) or 'flap'
// (the flap's white underside carrying the ripped-off fibres)
function paintTear(L, side) {
  const { T, w, H } = tearField(), mm = PX / 10;
  const col = ctx2d(w, H), ci = col.createImageData(w, H), c = ci.data;
  const ht = ctx2d(w, H), hi = ht.createImageData(w, H), h = hi.data;
  const rg = ctx2d(w, H), ri = rg.createImageData(w, H), r = ri.data;
  for (let y = 0; y < H; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x, t = T[k], p = 4 * k, u = x / PX, v = y / PX;
    const fib = fbm2(u * 55, v * 18, 3), fib2 = fbm2(u * 140, v * 140, 2), clump = fbm2(u * 7, v * 7, 3);
    const lipW = (0.5 + 0.9 * fbm2(u * 9 + 5, v * 9, 3)) * mm; // the thin white layer left at the edge, 0.5 to 1.4 mm
    let a = 0, R = 0, G = 0, B = 0, hv = 128, rough = 0;
    if (side === 'back') {
      if (t > 0) {
        if (t < lipW) { // the lower coating layer: smooth, whiter, a touch pink where the red is thin
          const q = t / lipW; R = 246 - 6 * q; G = 236 - 8 * q + 6 * fib2; B = 230 - 10 * q; hv = 136 - 8 * q; rough = 0.55;
        } else { // exposed pulp: fibrous, cream, with grey-violet shade in the hollows
          const shade = 0.75 + 0.35 * fib + 0.15 * fib2 - 0.18 * clump;
          R = 232 * shade; G = 222 * shade; B = 208 * shade + 6; hv = 104 + 28 * (fib - 0.5) + 14 * (fib2 - 0.5) - 10 * clump; rough = 0.95;
          const near = Math.max(0, 1 - (t - lipW) / (1.2 * mm)); hv -= 10 * near; R -= 14 * near; G -= 16 * near; B -= 12 * near; // the step down off the lip
        }
        a = 1;
      } else if (t > -1.1 * mm) { // the red coating's torn edge curls up a little and catches light
        const q = 1 + t / (1.1 * mm); a = 0.85 * q; R = 236; G = 150; B = 146; hv = 128 + 16 * q; rough = 0.4;
      }
    } else { // flap underside: fuzzy cream residue, raised, with dark crevices; a thin skin at its edge
      if (t > 0) {
        const shade = 0.8 + 0.3 * fib + 0.14 * fib2 - 0.16 * clump;
        R = 234 * shade; G = 222 * shade; B = 204 * shade; hv = 150 + 30 * (fib - 0.5) + 16 * (fib2 - 0.5) + 8 * Math.min(1, t / (2 * mm)); rough = 0.97;
        if (t < lipW) { const q = t / lipW; R = R * q + 240 * (1 - q); G = G * q + 234 * (1 - q); B = B * q + 226 * (1 - q); }
        a = 1;
      } else if (t > -0.9 * mm) { const q = 1 + t / (0.9 * mm); a = 0.5 * q; R = 180; G = 172; B = 168; hv = 132; rough = 0.9; } // soft shadow under the fuzz
    }
    c[p] = R; c[p + 1] = G; c[p + 2] = B; c[p + 3] = a * 255;
    h[p] = h[p + 1] = h[p + 2] = Math.max(0, Math.min(255, hv)); h[p + 3] = a * 255;
    r[p] = 0; r[p + 1] = rough * 255; r[p + 2] = 0; r[p + 3] = a * 255;
  }
  col.putImageData(ci, 0, 0); ht.putImageData(hi, 0, 0); rg.putImageData(ri, 0, 0);
  // loose fibres: short hairs standing off the torn edge
  for (const [ctx, stroke] of [[col, side === 'back' ? 'rgba(250,244,236,0.85)' : 'rgba(236,228,214,0.9)'], [ht, side === 'back' ? 'rgba(170,170,170,0.8)' : 'rgba(190,190,190,0.8)']]) {
    ctx.lineCap = 'round'; ctx.strokeStyle = stroke;
    for (let i = 0; i < 1600; i++) {
      const x = Math.floor(w * hash1(i * 3.31 + 7)), y = Math.floor(H * hash1(i * 1.17 + 2)), t = T[y * w + x];
      if (!(t > 0 && t < 1.2 * mm)) continue;
      const a = 6.283 * hash1(i * 4.7), l = (0.25 + 0.6 * hash1(i * 9.1)) * mm;
      ctx.lineWidth = 0.5 + 0.6 * hash1(i * 2.3);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + l * 0.6 * Math.cos(a + 0.7), y + l * 0.6 * Math.sin(a + 0.7), x + l * Math.cos(a), y + l * Math.sin(a)); ctx.stroke();
    }
  }
  const put = (ctx, src) => { const s = ctx.canvas.width / TW; ctx.save(); ctx.setTransform(s, 0, 0, s, 0, 0); ctx.drawImage(src.canvas, 0, 0); ctx.restore(); };
  put(L.c, col); put(L.ht, ht); put(L.o, rg);
  // no clear coat where the surface tore
  { const s = L.k.canvas.width / TW, t = ctx2d(w, H); t.drawImage(col.canvas, 0, 0); t.globalCompositeOperation = 'source-in'; t.fillStyle = '#000'; t.fillRect(0, 0, w, H); L.k.save(); L.k.setTransform(s, 0, 0, s, 0, 0); L.k.drawImage(t.canvas, 0, 0); L.k.restore(); }
}

// ---------------------------------------------------------------- front panel
export function paintFront() {
  const L = new Layers4(TW, TH, { c: RED, ...PAPER });
  inkCloud(L.c, TW, TH, 11);
  paperGrain(L);
  const sx = TW / GOLD_BOX[0], sy = TH / GOLD_BOX[1];
  const drawGold = (x) => { x.scale(sx, sy); x.fill(gold(), 'evenodd'); };
  // gold: metallic ink, raised by the UV varnish, with soft rounded edges in the height map
  L.paint(drawGold, { c: GOLD, ...GOLDF });
  { const h = L.ht; h.save(); h.filter = 'blur(1.5px)'; h.fillStyle = grey(158); drawGold(h); h.restore(); }
  // the ink is never perfectly even: a faint tonal variation and brushed speckle inside the gold only
  const m = ctx2d(TW, TH); m.fillStyle = '#fff'; m.save(); drawGold(m); m.restore();
  const mask = (src, alpha, target, mode = 'source-over') => {
    const t = ctx2d(target.canvas.width, target.canvas.height), s = target.canvas.width / TW;
    t.drawImage(src, 0, 0, t.canvas.width, t.canvas.height);
    t.globalCompositeOperation = 'destination-in'; t.drawImage(m.canvas, 0, 0, t.canvas.width, t.canvas.height);
    target.save(); target.setTransform(1, 0, 0, 1, 0, 0); target.globalAlpha = alpha; target.globalCompositeOperation = mode; target.drawImage(t.canvas, 0, 0); target.restore();
    return s;
  };
  { const v = ctx2d(TW, TH); inkCloud(v, TW, TH, 31, 0.5); mask(v.canvas, 0.6, L.c); }
  { const v = ctx2d(TW, TH), p = v.createPattern(noise('pvc', 256), 'repeat'); v.fillStyle = p; v.fillRect(0, 0, TW, TH); mask(v.canvas, 0.5, L.o, 'overlay'); }
  return L.maps(5);
}

// ---------------------------------------------------------------- back panel (seen from the back)
// Viewed from the back: plain red, with the closed flap lying on top near the top edge.
export function paintBack({ tear = true } = {}) {
  const L = new Layers4(TW, TH, { c: RED, ...PAPER });
  inkCloud(L.c, TW, TH, 51);
  // above the back panel's top edge the inside of the front panel shows (white), with a dark gap at the edge
  { const m = MOUTH * PX; L.paint((c) => c.fillRect(0, 0, TW, m), { c: rgb(238, 232, 222), o: rgb(0, 235, 0), k: rgb(0, 0, 0), h: 104 });
    const c = L.c, g = c.createLinearGradient(0, 0, 0, m); g.addColorStop(0, 'rgba(60,30,20,0.05)'); g.addColorStop(1, 'rgba(40,10,5,0.45)'); c.fillStyle = g; c.fillRect(0, 0, TW, m);
    L.paint((cx) => cx.fillRect(0, m - 2, TW, 3), { c: 'rgba(30,4,6,0.85)', h: 96 });
    L.paint((cx) => cx.fillRect(0, m + 1, TW, 1.5), { c: 'rgba(255,214,205,0.6)' }); }
  // the glue band: where the flap was peeled, the paper's coated surface ripped away to white fibre
  paperGrain(L);
  if (tear) paintTear(L, 'back');
  return L.maps(5);
}

// ---------------------------------------------------------------- top flap (outer face, seen from the back)
export const FW = 1024, FH = Math.round(FW * FLAP_D / W);
export function paintFlap() {
  const L = new Layers4(FW, FH, { c: RED, ...PAPER });
  inkCloud(L.c, FW, FH, 71);
  paperGrain(L);
  // a very slight crease shadow near the fold
  { const c = L.c, g = c.createLinearGradient(0, 0, 0, 0.12 * FH); g.addColorStop(0, 'rgba(20,0,4,0.22)'); g.addColorStop(1, 'rgba(20,0,4,0)'); c.fillStyle = g; c.fillRect(0, 0, FW, 0.12 * FH); }
  L.paint((c) => c.fillRect(0, 0, FW, 6), { h: 112 });
  // the cut edge: a fine paler line where the white paper core shows, and a rounded drop-off in height
  { const c = L.c; c.save(); c.lineWidth = 2.2; c.strokeStyle = 'rgba(255,214,200,0.55)'; flapOutline(c, FW, FH); c.stroke(); c.restore(); }
  { const h = L.ht; h.save(); h.lineWidth = 7; h.strokeStyle = grey(104); h.filter = 'blur(2px)'; flapOutline(h, FW, FH); h.stroke(); h.restore(); }
  const maps = L.maps(5);
  // alpha: the bell-shaped outline from the dieline (mirrored, since we look at it from the back)
  const A = ctx2d(FW / 2, FH / 2); A.scale(0.5, 0.5);
  A.fillStyle = '#000'; A.fillRect(0, 0, FW, FH); A.fillStyle = '#fff';
  flapOutline(A, FW, FH); A.fill();
  A.fillRect(0, 0, FW, 3);
  maps.alpha = tex(A.canvas, false);
  return maps;
}

// flap underside: white uncoated paper, with the glue band's torn fibre residue (beige, fluffy, a few red flecks)
export function paintFlapInner({ tear = true } = {}) {
  const L = new Layers4(FW, FH, { c: rgb(242, 238, 230), o: rgb(0, 232, 0), k: rgb(0, 0, 0) });
  grain(L.ht, FW, FH, 0.3, 'paper', 1.4); grain(L.c, FW, FH, 0.04, 'paper', 1.4);
  if (tear) paintTear(L, 'flap');
  // the flap's cut edge shows a hairline of red where the printed side wraps
  { const c = L.c; c.save(); c.lineWidth = 2; c.strokeStyle = 'rgba(190,46,60,0.7)'; flapOutline(c, FW, FH); c.stroke(); c.restore(); }
  const maps = L.maps(4);
  return maps;
}

// The closed flap's soft contact shadow on the back, just outside its edge (light from the upper left).
// Its own see-through layer, so it can fade away as the flap lifts.
export const SH_D = FLAP_D + 0.5;
export function paintFlapShadow() {
  const w = 512, h = Math.round(w * SH_D / W), k = w / W;
  const x = ctx2d(w, h); x.fillStyle = '#000'; x.fillRect(0, 0, w, h);
  x.save(); x.filter = 'blur(2.5px)'; x.fillStyle = '#fff'; x.translate(1.5, 2.5); flapOutline(x, w, FLAP_D * k); x.fill(); x.restore();
  x.save(); x.globalCompositeOperation = 'destination-out'; x.fillStyle = '#fff'; flapOutline(x, w, FLAP_D * k); x.fill(); x.restore();
  const o = ctx2d(w, h); o.fillStyle = '#000'; o.fillRect(0, 0, w, h); o.drawImage(x.canvas, 0, 0);
  return tex(o.canvas, false);
}

// the inside of the paper: plain white, uncoated
export function paintInside() {
  const x = ctx2d(256, 256); x.fillStyle = rgb(240, 236, 228); x.fillRect(0, 0, 256, 256);
  grain(x, 256, 256, 0.25, 'paper', 1);
  const t = tex(x.canvas, true); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 6);
  return t;
}

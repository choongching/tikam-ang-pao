// What can be inside a packet: the RM1 note, or a scrap of paper with a line in black marker.
// Plus the gold flecks that burst out on a win.
import * as THREE from 'three';
import { specAA, ctx2d, tex, grain, hash1 } from '../engine/paint.js';
import { NL, NW, paintNote } from '../packet/note-art.js';
import { MARKER_WOFF2 } from './marker-font.js';
import { warp } from '../packet/body.js';
import { D } from '../packet/art.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
// while a sheet is in (or at the mouth of) a packet, it follows the packet's own gentle curve, so it stays between the faces
// past the mouth it keeps the mouth's height (not the curve carried on), and can bend up and away: s.out (the packet lies
// turned over, so its own -y is up)
const MOUTH_Z = -D / 2;
const inPacket = (x, z, s) => {
  if (s.follow == null) return 0;
  const zz = z + s.follow, past = Math.max(0, MOUTH_Z - zz);
  const p4 = Math.min(past, 4), lift = p4 * p4 + 8 * Math.max(0, past - 4); // bends up, then runs straight on
  return warp(x, Math.max(zz, MOUTH_Z)) + 0.004 - (s.out || 0) * lift;
};

// how far a point of a sheet is out of the packet: 0 while inside (where it must lie flat between the two
// faces, or its ripples would poke through the paper), easing to 1 a little way past the mouth
const outK = (z, s) => { if (s.follow == null) return 1; const past = MOUTH_Z - (z + s.follow); return past <= 0 ? 0 : past >= 1.6 ? 1 : (past / 1.6) * (past / 1.6) * (3 - 2 * past / 1.6); };

export { NL, NW };
const NR = 48, NC = 10;

// a sheet as two faces (front looks +y), x across (w), z along (l); its shape is set by a function
function sheet(w, l, matF, matB, rows = NR, cols = NC, uvFn) {
  const make = (sign) => {
    const pos = new Float32Array((rows + 1) * (cols + 1) * 3), uv = [], idx = [];
    for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
      const [u, v] = uvFn(r / rows, c / cols, sign); uv.push(u, v);
    }
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const a = r * (cols + 1) + c, b = a + 1, d = a + cols + 1, e = d + 1;
      if (sign > 0) idx.push(a, d, b, b, d, e); else idx.push(a, b, d, b, e, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  };
  const gf = make(1), gb = make(-1);
  const group = new THREE.Group();
  const mf = new THREE.Mesh(gf, matF), mb = new THREE.Mesh(gb, matB);
  for (const m of [mf, mb]) { m.castShadow = true; m.receiveShadow = true; group.add(m); }
  // y(x, z, s): the sheet's height at a point, for the shape parameters s
  group.userData.geo = { gf, gb, rows, cols, w, l };
  group.userData.shape = (fn, s, thick = 0.012) => {
    const pf = gf.attributes.position.array, pb = gb.attributes.position.array;
    let i = 0;
    for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++, i += 3) {
      const x = (c / cols - 0.5) * w, z = (r / rows - 0.5) * l, y = fn(x, z, s);
      pf[i] = x; pf[i + 1] = y + thick / 2; pf[i + 2] = z;
      pb[i] = x; pb[i + 1] = y - thick / 2; pb[i + 2] = z;
    }
    for (const g of [gf, gb]) { g.attributes.position.needsUpdate = true; g.computeVertexNormals(); g.computeBoundingSphere(); }
  };
  return group;
}

// ---------------------------------------------------------------- the RM1 note
// along its length it can curl, wave (flutter) and twist
export const noteY = (x, z, s) => {
  const u = 2 * z / NL, v = 2 * x / NW;
  // s.mir: the note is turned over end to end about its length inside the packet, so it follows the packet's curve mirrored
  const ip = s.mir ? -inPacket(-x, z, s) : inPacket(x, z, s);
  return ip + outK(z, s) * (s.curl * u * u + (s.sbend || 0) * u * u * u + (s.cup || 0) * v * v
    + s.wave * Math.sin(1.1 * z + s.ph) * (0.4 + 0.6 * Math.abs(u)) + s.twist * x * z / NL);
};
export function makeNote() {
  const mk = (t) => specAA(new THREE.MeshPhysicalMaterial({
    map: t.map, roughnessMap: t.orm, metalnessMap: t.orm, roughness: 1, metalness: 1,
    iridescenceMap: t.orm, iridescence: 1, iridescenceIOR: 1.8, iridescenceThicknessRange: [380, 720],
    normalMap: t.nrm, sheen: 0.35, sheenRoughness: 0.6, sheenColor: new THREE.Color(0xfff6e0),
  }));
  const g = sheet(NW, NL, mk(paintNote(false)), mk(paintNote(true)), NR, NC, (u, v, sign) => [u, sign > 0 ? v : 1 - v]);
  g.userData.s = { curl: 0.02, wave: 0, ph: 0, twist: 0 };
  g.userData.reshape = () => g.userData.shape(noteY, g.userData.s, 0.01);
  g.userData.reshape();
  g.userData.kind = 'note';
  return g;
}

// ---------------------------------------------------------------- marker scraps
export const LINES = [
  'Bila nak kahwin?',
  'Next year lah',
  'Ask your mum',
  'IOU RM1, Uncle',
  'Eat more, so thin!',
  'Paiseh, kosong lah',
  'Tak ada, cuba lagi',
  'Kosong. Try again',
  'Your cousin got straight A',
  'Money in the other one lah',
  'Aiyo, so slow',
  'Kena tipu!',
  'Go and wash the plates',
  'Huat next round',
  'Save money, don\'t spend',
  'When you start working?',
  'Close, but no ang pao',
  'Uncle forgot to fill this one',
  'Gong xi fa cai! (no money)',
  'This one for the cat',
  'Haiya, why so blur?',
  'Aiyoyo, salah lah!',
  'Dah kerja, still want ang pao?',
  'Your mata not sharp enough',
  'Ang pao habis already',
  "Oi, don't simply pick!",
  'Nice try, kawan',
];
export const SW = 6.4, SL = 8.8; // a scrap torn off a notepad, small enough to slide into the packet
let fontReady = null;
export function loadMarker() {
  if (fontReady) return fontReady;
  const f = new FontFace('GameMarker', `url(${MARKER_WOFF2}) format('woff2')`);
  fontReady = f.load().then((ff) => { document.fonts.add(ff); }).catch(() => {});
  return fontReady;
}
const TWp = 640, THp = Math.round(TWp * SL / SW);
// torn outline: straight-ish left, right and bottom (the pad's cut edges), a ragged torn top
function tornPath(x, w, h, seed) {
  const pts = [], n = 60, r = (i) => hash1(seed * 31.7 + i * 7.13);
  pts.push([0.03 * w, h - 0.02 * h]);
  for (let i = 0; i <= n; i++) { const t = i / n; pts.push([0.03 * w + t * 0.94 * w, h - 0.02 * h - 3 * (r(i) - 0.5)]); }
  for (let i = 0; i <= n; i++) { const t = i / n; pts.push([0.97 * w + 2 * (r(i + 200) - 0.5), h - 0.02 * h - t * (0.92 * h)]); }
  // the torn top edge: jagged, with a couple of bigger bites
  for (let i = 0; i <= 2 * n; i++) {
    const t = i / (2 * n), bite = 14 * Math.max(0, Math.sin(t * 7 + seed) - 0.6);
    pts.push([0.97 * w - t * 0.94 * w, 0.06 * h + 10 * (r(i + 400) - 0.5) + 6 * (r(i * 3 + 9) - 0.5) + bite + 8 * Math.sin(t * 3.1 + seed)]);
  }
  for (let i = 0; i <= n; i++) { const t = i / n; pts.push([0.03 * w + 2 * (r(i + 600) - 0.5), 0.06 * h + t * 0.92 * h]); }
  x.beginPath(); pts.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py))); x.closePath();
}
// wrap the line into at most 3 rows that fit the scrap
function wrap(x, text, max) {
  const words = text.split(' '), rows = [];
  let cur = '';
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (x.measureText(t).width > max && cur) { rows.push(cur); cur = w; } else cur = t; }
  if (cur) rows.push(cur);
  return rows;
}
function paintScrap(text, seed) {
  const w = TWp, h = THp;
  // front: off-white notepad paper, faint blue rules, the line in black marker
  const c = ctx2d(w, h);
  c.fillStyle = 'rgb(246,242,232)'; c.fillRect(0, 0, w, h);
  grain(c, w, h, 0.05, 'paper', 1.2);
  c.strokeStyle = 'rgba(90,130,200,0.28)'; c.lineWidth = 2;
  for (let y = 0.2 * h; y < h; y += 0.085 * h) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
  c.save();
  c.translate(w / 2, h * 0.52); c.rotate((hash1(seed) - 0.5) * 0.14);
  let size = 132, rows;
  for (;;) { c.font = `${size}px GameMarker, "Permanent Marker", "Comic Sans MS", cursive`; rows = wrap(c, text, w * 0.8); if ((rows.length <= 3 && rows.every((r) => c.measureText(r).width <= w * 0.84)) || size < 60) break; size -= 6; }
  c.textAlign = 'center'; c.textBaseline = 'middle';
  const lh = size * 1.08, y0 = -((rows.length - 1) * lh) / 2;
  // marker ink: dense black, a touch of bleed, slightly uneven
  c.fillStyle = 'rgba(18,16,16,0.94)'; c.shadowColor = 'rgba(18,16,16,0.35)'; c.shadowBlur = 2;
  rows.forEach((r, i) => c.fillText(r, (hash1(seed + i) - 0.5) * 14, y0 + i * lh));
  c.restore();
  // back: plain, with the marker faintly showing through (mirrored)
  const k = ctx2d(w, h);
  k.fillStyle = 'rgb(244,240,230)'; k.fillRect(0, 0, w, h); grain(k, w, h, 0.05, 'paper', 1.2);
  // the back face shares the front's UVs (so the torn outline matches), which already shows the text mirrored from behind
  k.save(); k.globalAlpha = 0.12; k.drawImage(c.canvas, 0, 0); k.restore();
  // alpha: the torn shape
  const a = ctx2d(w, h); a.fillStyle = '#000'; a.fillRect(0, 0, w, h); a.fillStyle = '#fff'; tornPath(a, w, h, seed); a.fill();
  // a soft pale fibre line just inside the torn top
  const alpha = tex(a.canvas, false);
  return { front: tex(c.canvas, true), back: tex(k.canvas, true), alpha };
}
const scrapY = (x, z, s) => inPacket(x, z, s) + outK(z, s) * (s.curl * Math.pow(2 * z / SL, 2) + 0.05 * Math.sin(0.9 * x + 1.3 * z + s.ph) + s.wave * Math.sin(1.2 * z + s.ph));
// fine crinkles for a crumpled sheet, as a normal map: lots of short, straight, sharp creases at random angles,
// some ridges and some valleys, the way a scrunched notepad page looks when it is opened back out
let crinkle = null;
function crinkleMap() {
  if (crinkle) return crinkle;
  const S = 384, H = new Float32Array(S * S);
  for (let i = 0; i < 150; i++) {
    const big = i < 40, a = hash1(i * 3.31 + 1) * Math.PI, nx = Math.cos(a), ny = Math.sin(a);
    const cx = hash1(i * 9.13 + 2) * S, cy = hash1(i * 2.37 + 3) * S, len = S * (big ? 0.25 + 0.5 * hash1(i * 4.4) : 0.05 + 0.15 * hash1(i * 4.4));
    const w = big ? 5 + 9 * hash1(i * 1.9) : 2 + 4 * hash1(i * 1.9), amp = (hash1(i * 5.7) < 0.5 ? -1 : 1) * (big ? 1 : 0.55) * (0.5 + hash1(i * 6.1));
    const x0 = Math.max(0, Math.floor(cx - len - w)), x1 = Math.min(S - 1, Math.ceil(cx + len + w)), y0 = Math.max(0, Math.floor(cy - len - w)), y1 = Math.min(S - 1, Math.ceil(cy + len + w));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const dx = x - cx, dy = y - cy, d = dx * nx + dy * ny, t = -dx * ny + dy * nx;
      const tent = 1 - Math.abs(d) / w, along = 1 - Math.abs(t) / len;
      if (tent > 0 && along > 0) H[y * S + x] += amp * tent * Math.min(1, along * 3);
    }
  }
  const c = ctx2d(S, S), img = c.createImageData(S, S), k = 0.9;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const h = (xx, yy) => H[Math.min(S - 1, Math.max(0, yy)) * S + Math.min(S - 1, Math.max(0, xx))];
    let ux = -(h(x + 1, y) - h(x - 1, y)) * k, uy = (h(x, y + 1) - h(x, y - 1)) * k, uz = 1;
    const l = Math.hypot(ux, uy, uz); ux /= l; uy /= l; uz /= l;
    const o = (y * S + x) * 4; img.data[o] = (ux * 0.5 + 0.5) * 255; img.data[o + 1] = (uy * 0.5 + 0.5) * 255; img.data[o + 2] = (uz * 0.5 + 0.5) * 255; img.data[o + 3] = 255;
  }
  c.putImageData(img, 0, 0);
  crinkle = tex(c.canvas, false);
  return crinkle;
}
const rng = (seed) => { let t = Math.floor(seed * 9973) >>> 0; return () => { t += 0x6d2b79f5; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }; };

export function makeScrap(text, seed = 1) {
  const t = paintScrap(text, seed), nrm = crinkleMap();
  const mk = (map) => new THREE.MeshStandardMaterial({ map, roughness: 0.86, metalness: 0, alphaMap: t.alpha, alphaTest: 0.5, side: THREE.FrontSide, shadowSide: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.32, normalMap: nrm, normalScale: new THREE.Vector2(0, 0) });
  const g = sheet(SW, SL, mk(t.front), mk(t.back), 72, 52, (u, v) => [v, 1 - u]);
  g.userData.s = { curl: 0.05, wave: 0, ph: seed };
  g.userData.reshape = () => g.userData.shape(scrapY, g.userData.s, 0.008);
  g.userData.reshape();
  g.userData.kind = 'scrap'; g.userData.text = text;

  // crumple: k from 0 (as last shaped) to 1 (a scrunched paper ball). Real crumpling is folding: the sheet is bent
  // along a run of straight creases, each one turning part of the sheet over the rest (so the faces stay flat and
  // the creases stay sharp), big folds across the middle first, then corners and edges tucked in, and only at the
  // end is the wad squeezed into a lumpy ball. Fine crinkles (the normal map) come up as it goes.
  const G = g.userData.geo, n = (G.rows + 1) * (G.cols + 1), baseF = new Float32Array(n * 3), baseB = new Float32Array(n * 3);
  const R = rng(seed + 0.137), K = 4, plan = [], FOLD_END = 0.5;
  const Q = new THREE.Quaternion(), P3 = new THREE.Vector3(), cen = new THREE.Vector3();
  const sm = (e) => e * e * (3 - 2 * e), cl = (v) => Math.min(1, Math.max(0, v));
  const centre = (arr) => { cen.set(0, 0, 0); for (let v = 0; v < n; v++) { cen.x += arr[v * 3]; cen.y += arr[v * 3 + 1]; cen.z += arr[v * 3 + 2]; } return cen.multiplyScalar(1 / n); };
  // one fold: everything past the plane (pt, nrm) turns about the line (pt, ax) by th. Near the plane the turn
  // eases in over a band bw wide, so the crease is a soft rounded bend, the way paper really folds
  const fold = (arr, ref, f, amt) => {
    for (let v = 0; v < n; v++) {
      const i = v * 3, d = (ref[i] - f.pt.x) * f.nrm.x + (ref[i + 1] - f.pt.y) * f.nrm.y + (ref[i + 2] - f.pt.z) * f.nrm.z;
      if (d <= 0) continue;
      const w = d >= f.bw ? 1 : sm(d / f.bw);
      Q.setFromAxisAngle(f.ax, f.th * amt * w);
      P3.set(arr[i] - f.pt.x, arr[i + 1] - f.pt.y, arr[i + 2] - f.pt.z).applyQuaternion(Q);
      arr[i] = P3.x + f.pt.x; arr[i + 1] = P3.y + f.pt.y; arr[i + 2] = P3.z + f.pt.z;
    }
  };
  // the folds are worked out once, one after another on the sheet as folded so far: the first two fold it
  // across the middle, the rest turn in whatever sticks out (corners, edges, tips)
  const plan0 = () => {
    const w = Float32Array.from(baseF), wb = Float32Array.from(baseB);
    for (let j = 0; j < K; j++) {
      const c = centre(w).clone();
      let nrm;
      if (j < 2) nrm = new THREE.Vector3(R() - 0.5, (R() - 0.5) * 0.2, R() - 0.5).normalize();
      else {
        // aim at the point that sticks out furthest, so the wad gets rounder fold by fold
        let best = -1, bi = 0;
        for (let v = 0; v < n; v += 3) { const d = Math.hypot(w[v * 3] - c.x, w[v * 3 + 1] - c.y, w[v * 3 + 2] - c.z) * (0.7 + 0.6 * R()); if (d > best) { best = d; bi = v; } }
        nrm = new THREE.Vector3(w[bi * 3] - c.x, w[bi * 3 + 1] - c.y, w[bi * 3 + 2] - c.z).normalize().add(new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).multiplyScalar(0.5)).normalize();
      }
      let hi = 0;
      for (let v = 0; v < n; v++) hi = Math.max(hi, (w[v * 3] - c.x) * nrm.x + (w[v * 3 + 1] - c.y) * nrm.y + (w[v * 3 + 2] - c.z) * nrm.z);
      const off = j < 2 ? (R() - 0.5) * 0.2 * hi : (0.2 + 0.35 * R()) * hi;
      const pt = c.clone().addScaledVector(nrm, off);
      const tmp = Math.abs(nrm.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0), ax = tmp.cross(nrm).normalize().applyAxisAngle(nrm, R() * Math.PI * 2);
      const th = (j < 2 ? 2.5 + 0.4 * R() : 1.6 + 1.0 * R()) * (R() < 0.5 ? -1 : 1);
      const f = { pt, nrm, ax, th, bw: j < 2 ? 0.45 : 0.3 };
      plan.push(f);
      const ref = Float32Array.from(w); fold(w, ref, f, 1); fold(wb, ref, f, 1);
    }
  };
  // lumps for the final squeeze
  const lumps = Array.from({ length: 6 }, () => ({ d: new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).normalize(), f: 1.2 + 1.8 * R(), p: R() * 6, a: 0.05 + 0.07 * R() }));
  const lump = (x, y, z) => { let v = 0; for (const L of lumps) v += L.a * Math.sin((x * L.d.x + y * L.d.y + z * L.d.z) * L.f + L.p); return v; };
  const ref = new Float32Array(n * 3);
  g.userData.crumpleStart = () => { baseF.set(G.gf.attributes.position.array); baseB.set(G.gb.attributes.position.array); plan.length = 0; plan0(); if (!ball) ball = makeBall(); };
  g.userData.crumple = (k) => {
    const pf = G.gf.attributes.position.array, pb = G.gb.attributes.position.array;
    pf.set(baseF); pb.set(baseB);
    // one fold after another, quick: each starts as the one before it finishes
    const span = FOLD_END / plan.length;
    for (let j = 0; j < plan.length; j++) {
      const pr = sm(cl((k - j * span) / span));
      if (pr <= 0) break;
      ref.set(pf); fold(pf, ref, plan[j], pr); fold(pb, ref, plan[j], pr);
    }
    // then the wad is pressed into a rounder, lumpy ball, centred where the sheet was
    const sq = sm(cl((k - 0.3) / 0.38)), cr = sm(cl(k * 1.5));
    if (sq > 0) {
      const c = centre(pf).clone();
      let rmax = 1e-3;
      for (let v = 0; v < n; v++) rmax = Math.max(rmax, Math.hypot(pf[v * 3] - c.x, pf[v * 3 + 1] - c.y, pf[v * 3 + 2] - c.z));
      const Rb = 1.7;
      for (const arr of [pf, pb]) for (let v = 0; v < n; v++) {
        const i = v * 3, x = arr[i] - c.x, y = arr[i + 1] - c.y, z = arr[i + 2] - c.z, r = Math.hypot(x, y, z) || 1e-6;
        const ux = x / r, uy = y / r, uz = z / r, rt = Rb * Math.pow(r / rmax, 0.6) * (1 + lump(ux, uy, uz));
        const rr = r + (rt - r) * sq;
        arr[i] = ux * rr + c.x * (1 - sq); arr[i + 1] = uy * rr + c.y * (1 - sq); arr[i + 2] = uz * rr + c.z * (1 - sq);
      }
    }
    for (const geo of [G.gf, G.gb]) { geo.attributes.position.needsUpdate = true; geo.computeVertexNormals(); geo.computeBoundingSphere(); }
    // shading: the facets show a little more as it balls up, and the fine crinkles come up
    for (const mesh of [g.children[0], g.children[1]]) { mesh.material.emissiveIntensity = 0.32 - 0.1 * cr; mesh.material.normalScale.setScalar(0.9 * cr); mesh.material.side = k > 0 ? THREE.DoubleSide : THREE.FrontSide; mesh.visible = k < 0.7; }
    // the finished wad: once the sheet is folded up small, the tight ball takes over from inside it and pops out
    // to full size (a ball of flat facets and sharp creases, like a real scrunched page)
    if (!ball) ball = makeBall();
    const b = cl((k - 0.48) / 0.26), back = (x) => { const c1 = 1.9, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
    ball.visible = k > 0.48; ball.scale.setScalar(0.55 + 0.45 * back(b));
  };
  // a crumpled ball: a sphere whose surface is cut into flat facets, each tilted its own way, meeting at sharp
  // creases (soft-blended a hair so nothing cracks), with a few big lumps on top
  let ball = null;
  const makeBall = () => {
    const Rb = 1.75, geo = mergeVertices(new THREE.IcosahedronGeometry(1, 28).deleteAttribute('normal').deleteAttribute('uv'));
    const R2 = rng(seed + 9.71), M = 52, seeds = [];
    for (let i = 0; i < M; i++) {
      const d = new THREE.Vector3(R2() - 0.5, R2() - 0.5, R2() - 0.5).normalize(), nn = d.clone().add(new THREE.Vector3(R2() - 0.5, R2() - 0.5, R2() - 0.5).multiplyScalar(1.1)).normalize();
      seeds.push({ d, n: nn, o: Rb * (0.86 + 0.2 * R2()) });
    }
    const pos = geo.attributes.position, uv = new Float32Array(pos.count * 2), u = new THREE.Vector3(), ang = new Float32Array(M);
    for (let v = 0; v < pos.count; v++) {
      u.fromBufferAttribute(pos, v).normalize();
      let mn = 9;
      for (let i = 0; i < M; i++) { ang[i] = 1 - u.dot(seeds[i].d); mn = Math.min(mn, ang[i]); }
      let sw = 0, st = 0;
      for (let i = 0; i < M; i++) { const w = Math.exp(-(ang[i] - mn) * 90); if (w < 1e-4) continue; const sd = seeds[i]; st += w * sd.o / Math.max(0.3, u.dot(sd.n)); sw += w; }
      const t = Math.min(Rb * 1.35, st / sw) * (1 + 0.45 * lump(u.x, u.y, u.z));
      pos.setXYZ(v, u.x * t, u.y * t, u.z * t);
      uv[v * 2] = 0.5 + Math.atan2(u.z, u.x) / (2 * Math.PI); uv[v * 2 + 1] = Math.acos(Math.max(-1, Math.min(1, u.y))) / Math.PI;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    // the page wraps the ball a few times over, so only bits of the writing and the ruled lines show, broken by the creases
    const fm = g.children[0].material, pm = fm.map.clone(); pm.wrapS = pm.wrapT = THREE.MirroredRepeatWrapping; pm.repeat.set(1.8, 1.6); pm.needsUpdate = true;
    const mat = new THREE.MeshStandardMaterial({ map: pm, roughness: 0.84, metalness: 0, emissive: 0xffffff, emissiveMap: pm, emissiveIntensity: 0.2, normalMap: nrm, normalScale: new THREE.Vector2(0.7, 0.7) });
    const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; m.visible = false;
    m.quaternion.setFromEuler(new THREE.Euler(R2() * 6, R2() * 6, R2() * 6));
    g.add(m);
    return m;
  };
  // the ball is the slowest part to build, so it can be made ahead of time while nothing else is happening
  g.userData.prepare = () => { if (!ball) ball = makeBall(); };
  g.userData.dispose = () => { for (const m of [g.children[0], g.children[1]]) { m.geometry.dispose(); m.material.map.dispose(); m.material.dispose(); } if (ball) { ball.geometry.dispose(); ball.material.map.dispose(); ball.material.dispose(); } t.alpha.dispose(); };
  return g;
}

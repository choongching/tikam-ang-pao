// The top flap: a strip of paper that starts at the front's top edge, rolls round the fold and
// lies glued on the back. Its shape is rebuilt on the CPU each frame from a few numbers:
//   sp    the peel front (cm from the fold): glued from GLUE0 to sp, lifted from sp to the tip
//   theta how far the lifted part has bent up at the peel front (radians)
//   phi   once free, the whole flap's angle about the fold (0 closed, pi lying flat beyond the top)
// The shape is a curve in the packet's side view, integrated from its bending angle along the
// paper (like a bent strip of card), then wrapped across the width.
import * as THREE from 'three';
import { clamp, lerp, smooth, vnoise, hash1, RM } from '../engine/paint.js';
import { W, D, FLAP_D, GLUE0, GLUE1 } from './art.js';
import { FLAP_PTS } from './design.js';

// how wide the bell-shaped flap is at a depth s (cm from the fold): [left u, right u] across the panel
const HALF = FLAP_PTS.findIndex(([u]) => u > 0.5);
const sideU = (pts, v) => { for (let i = 0; i < pts.length - 1; i++) { const [u0, v0] = pts[i], [u1, v1] = pts[i + 1]; if ((v >= v0 && v <= v1) || (v <= v0 && v >= v1)) return v1 === v0 ? u0 : u0 + (u1 - u0) * (v - v0) / (v1 - v0); } return null; };
const flapSpan = (s) => { const v = s / W, l = sideU(FLAP_PTS.slice(0, HALF), v), r = sideU(FLAP_PTS.slice(HALF), v); return l == null || r == null ? null : [l, r]; };

export const COLS = 48, ARC = 8, FROWS = 44;
export const OFF = 0.014;              // closed flap sits this far off the back surface
const LB = 0.42;                       // the lifted part bends over this length at the peel front (cm)
export const OPEN = 2.62;              // where an opened flap settles (about 150 degrees)

// peel front is a little ragged across the width: fibres let go unevenly
const frontJag = (s) => 0.05 * (vnoise(17 * s + 3) - 0.5) + 0.03 * (vnoise(41 * s + 9) - 0.5);

export function makeFlap({ frontY, backY, tableY }) {
  const rows = ARC + FROWS, n = (COLS + 1) * (rows + 1);
  const pos = new Float32Array(n * 3), uv = new Float32Array(n * 2), idx = [];
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= COLS; c++) {
    const i = r * (COLS + 1) + c, s = c / COLS;
    uv[2 * i] = 1 - s; uv[2 * i + 1] = r <= ARC ? 1 : 1 - (r - ARC) / FROWS;
  }
  for (let r = 0; r < rows; r++) for (let c = 0; c < COLS; c++) { const a = r * (COLS + 1) + c, b = a + 1, d = a + COLS + 1, e = d + 1; idx.push(a, b, d, b, e, d); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);

  // fibres stretching between the back and the flap right at the peel front: a thin pale ribbon
  const rpos = new Float32Array((COLS + 1) * 2 * 3), ridx = [];
  for (let c = 0; c < COLS; c++) { const a = 2 * c; ridx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const rib = new THREE.BufferGeometry();
  rib.setAttribute('position', new THREE.BufferAttribute(rpos, 3)); rib.setIndex(ridx);
  const ruv = new Float32Array((COLS + 1) * 4); for (let c = 0; c <= COLS; c++) { ruv[4 * c] = c / COLS; ruv[4 * c + 1] = 0; ruv[4 * c + 2] = c / COLS; ruv[4 * c + 3] = 1; }
  rib.setAttribute('uv', new THREE.BufferAttribute(ruv, 2));

  const S = { mode: 'sealed', sp: GLUE1, spDraw: GLUE1, theta: 0, thetaV: 0, thetaT: 0, phi: 0, phiV: 0, phiT: 0, dirty: true };

  // bending angle along the flap (after the fold), for one column
  function angleAt(s, sp) {
    if (S.mode === 'free') {
      const tb = tableY(), g = tb.flat ? 0 : Math.sin(S.phi) * 0.28 * Math.pow(s / FLAP_D, 1.6) * (S.phi > Math.PI / 2 ? 1 : -1) * tb.dir; // gravity bends the tip as it stands (not once it lies on the table)
      const mem = -0.22 * smooth(GLUE0 - 0.3, GLUE1, s) * clamp(S.phi / 1.2);                     // a little memory curl where it was peeled
      return S.phi + g + mem;
    }
    if (s <= sp) return 0;
    return S.theta * smooth(sp, sp + LB, s) + 0.18 * S.theta * (s - sp) / FLAP_D;
  }

  function shape() {
    const fold = S.mode === 'free' ? S.phi : 0;      // free: the fold itself opens
    for (let c = 0; c <= COLS; c++) {
      const sx = c / COLS, x = (sx - 0.5) * W, z0 = -D / 2;
      const yf = frontY(x, z0), yb = backY(x, z0) - OFF, rad = (yf - yb) / 2;
      const sp = S.spDraw + frontJag(sx);
      // fold: a half round of the paper's thickness that unrolls as the flap opens
      let Z = z0, Hy = yf, psi = Math.PI;               // side view: Z along the packet, Hy = local y; psi = direction
      const turn = Math.PI - fold, Lf = Math.PI * rad, sub = 4;
      let k = 0;
      // direction as (dZ, dY): psi = pi means heading -Z; the closed fold turns toward -y and back to +Z
      const put = (r) => { const i = r * (COLS + 1) + c; pos[3 * i] = x; pos[3 * i + 1] = Hy; pos[3 * i + 2] = Z; };
      put(0);
      for (let r = 1; r <= ARC; r++) {
        for (let q = 0; q < sub; q++) { const a = psi - turn * (k + 0.5) / (ARC * sub); Z += Math.cos(a) * Lf / (ARC * sub); Hy -= Math.sin(a) * Lf / (ARC * sub); k++; }
        put(r);
      }
      psi = Math.PI - turn; // direction after the fold, measured the same way
      // flap body
      let s = 0;
      const ds = FLAP_D / FROWS;
      for (let r = ARC + 1; r <= ARC + FROWS; r++) {
        const s1 = s + ds;
        if (S.mode !== 'free' && s1 <= sp) {
          // glued or still lying flat: follow the back surface exactly
          Z = z0 + s1; Hy = backY(x, Z) - OFF - 0.006 * s1 / FLAP_D;
        } else {
          for (let q = 0; q < sub; q++) {
            const sm = s + ds * (q + 0.5) / sub, a = (Math.PI - turn) - 0 + angleAt(sm, sp) - (S.mode === 'free' ? fold : 0);
            Z += Math.cos(a) * ds / sub; Hy -= Math.sin(a) * ds / sub;
          }
        }
        // never through the back or the table
        if (Z > z0) Hy = Math.min(Hy, backY(x, Z) - OFF * 0.6);
        else { const t = tableY(); Hy = t.dir > 0 ? Math.min(Hy, t.y - 0.05) : Math.max(Hy, t.y + 0.05); } // lies on the table, a hair above it (closer and it flickers into the table)
        s = s1; put(r);
      }
      // fibre ribbon at the peel front: from the back surface to the flap's underside just past the front
      const ri = 2 * c * 3, zf = z0 + sp;
      rpos[ri] = x; rpos[ri + 1] = backY(x, zf) - 0.002; rpos[ri + 2] = zf;
      const rr = ARC + clamp(Math.round((sp + 0.06) / ds), 0, FROWS), j = rr * (COLS + 1) + c;
      rpos[ri + 3] = x; rpos[ri + 4] = lerp(pos[3 * j + 1], rpos[ri + 1], 0.12); rpos[ri + 5] = pos[3 * j + 2];
      // only where the flap actually is at that depth: past the bell's sides there is no paper to tear
      const sp2 = flapSpan(sp), m = 0.012;
      if (!sp2 || sx < sp2[0] + m || sx > sp2[1] - m) { rpos[ri + 3] = rpos[ri]; rpos[ri + 4] = rpos[ri + 1]; rpos[ri + 5] = rpos[ri + 2]; }
    }
    geo.attributes.position.needsUpdate = true; geo.computeVertexNormals(); geo.computeBoundingSphere();
    rib.attributes.position.needsUpdate = true; rib.computeBoundingSphere();
  }

  // ---- motion
  const stickAt = (s) => 0.05 + 0.13 * vnoise(9.3 * s + 2);   // how much pull the glue takes before it gives, here
  const P = { d: 0, dragging: false, auto: null, released: false, onFree: null };
  function setPull(d, phiAim) { P.d = Math.max(0, d); P.phiAim = phiAim; }
  // with draw false, only the motion is stepped (the caller redraws the shape once, after its substeps)
  function step(dt, draw = true) {
    let moved = false;
    if (P.auto) {
      const e = clamp((performance.now() / 1000 - P.auto.t0) / (RM ? 0.001 : P.auto.dur));
      P.d = lerp(0, P.auto.to, e * e * (3 - 2 * e));
      if (S.mode === 'free') { P.auto = null; S.phiT = OPEN; }
    }
    if (S.mode !== 'free') {
      const d1 = 0.9; // the first bit of pull just bends the free tip up
      const want = P.d <= d1 ? 1.15 * P.d / d1 : Math.min(2.3, 1.15 + 0.7 * (P.d - d1));
      S.thetaT = (P.dragging || P.auto) ? want : S.theta > 0.02 ? S.theta * 0.35 : 0; // let go: paper springs back part way
      if (P.dragging || P.auto) {
        const spT = P.d <= d1 ? GLUE1 : GLUE1 - 0.55 * (P.d - d1);
        if (S.sp - spT > stickAt(S.sp)) { S.sp = Math.max(GLUE0, S.sp - stickAt(S.sp) * (0.8 + 0.4 * hash1(S.sp * 77))); S.mode = 'peel'; }
        if (RM && P.auto) S.sp = GLUE0;
      }
      S.thetaV += (180 * (S.thetaT - S.theta) - 18 * S.thetaV) * dt; S.theta += S.thetaV * dt;
      const ds = S.sp - S.spDraw; S.spDraw += ds * Math.min(1, dt * 26); // each give is a quick little jump
      moved = Math.abs(S.thetaT - S.theta) + Math.abs(S.thetaV) + Math.abs(ds) > 1e-4;
      if (S.sp <= GLUE0 + 1e-3 && Math.abs(S.spDraw - S.sp) < 0.02) {
        // the glue lets go: the flap pops free, carrying the speed of the pull
        S.mode = 'free'; S.phi = clamp(S.theta * 0.55, 0.15, 1.4); S.phiV = 5.5; S.phiT = (P.dragging && P.phiAim != null) ? P.phiAim : OPEN;
        if (P.onFree) P.onFree();
        moved = true;
      }
    } else {
      if (P.dragging && P.phiAim != null) S.phiT = P.phiAim;
      S.phiV += (95 * (S.phiT - S.phi) - 8.5 * S.phiV) * dt; S.phi += S.phiV * dt;
      if (RM) { S.phi = S.phiT; S.phiV = 0; }
      S.phi = clamp(S.phi, 0, Math.PI + 0.12);
      moved = Math.abs(S.phiT - S.phi) + Math.abs(S.phiV) > 1e-4;
    }
    if (moved || S.dirty) { if (draw) { shape(); S.dirty = false; } else S.dirty = true; return true; }
    return false;
  }
  shape();
  return {
    geo, rib, S, P, step, setPull,
    redraw() { if (S.dirty) { shape(); S.dirty = false; } },
    start() { P.dragging = true; P.auto = null; },
    end() {
      P.dragging = false;
      if (S.mode === 'free') S.phiT = S.phi > 1.25 ? OPEN : 0.12; // flops open, or falls back nearly shut (the glue is gone)
    },
    autoOpen() { if (S.mode === 'free') { S.phiT = OPEN; return; } P.auto = { t0: performance.now() / 1000, dur: 1.7, to: 3.4 }; },
    toggle() { if (S.mode === 'free') S.phiT = S.phiT > 1 ? 0.12 : OPEN; },
    get busy() { return !!P.auto || P.dragging; },
  };
}

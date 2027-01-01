// One game packet: the same 3D red packet as part 4, but light enough to run three at once.
// The three share every texture and the body geometry (so no packet ever looks different from
// the others), and each has its own flap. The flap is tucked, not glued: it opens cleanly, with
// no torn paper. Motion is scripted by the game (no table physics), through the Body's pose
// fields (p, y, a, f, tx, tz), so the contact shadow and picking still come from the engine.
import * as THREE from 'three';
import { Body } from '../engine/stage.js';
import { specAA } from '../engine/paint.js';
import { W, D, paintFront, paintBack, paintFlap, paintFlapInner, paintInside, paintFlapShadow, SH_D } from '../packet/art.js';
import { makeFlap, OPEN } from '../packet/flap.js';
import { frontY, backY, grid, frontGeo, backGeo, rimGeo, paperMat, T } from '../packet/body.js';
import { makePacketShadow } from './shadows.js';

export { W, D, T, OPEN };
export const SHUT = 0.04; // a tucked flap sits just off the back

let SHARED = null;
function shared() {
  if (SHARED) return SHARED;
  const front = paintFront(), back = paintBack({ tear: false }), flap = paintFlap(), inside = paintInside(), flapIn = paintFlapInner({ tear: false });
  SHARED = {
    fg: frontGeo(), bg: backGeo(), rim: rimGeo(),
    frontMat: paperMat(front), backMat: paperMat(back),
    insideMat: new THREE.MeshStandardMaterial({ map: inside, roughness: 0.92, metalness: 0, side: THREE.BackSide }),
    flapMat: paperMat(flap, { alphaMap: flap.alpha, alphaTest: 0.5 }),
    flapInMat: specAA(new THREE.MeshStandardMaterial({ map: flapIn.map, roughness: 0.92, metalness: 0, normalMap: flapIn.nrm, side: THREE.BackSide, alphaMap: flap.alpha, alphaTest: 0.5 })),
    rimMat: new THREE.MeshPhysicalMaterial({ color: 0xc23040, roughness: 0.5, clearcoat: 0.6, clearcoatRoughness: 0.25, side: THREE.DoubleSide }),
    shGeo: grid(24, 12, (s, t) => { const x = (s - 0.5) * W, z = -D / 2 + t * SH_D; return [x, backY(x, z) - 0.003, z, 1 - s, 1 - t]; }, -1),
    shTex: paintFlapShadow(),
  };
  return SHARED;
}

export function makeGamePacket(stage, id) {
  const S = shared();
  const root = new THREE.Group();
  const mesh = (g, m, cast = true) => { const o = new THREE.Mesh(g, m); o.castShadow = cast; o.receiveShadow = true; root.add(o); return o; };
  // the body throws no shadow map shadow of its own: its shadow on the table is drawn from its outline (shadows.js),
  // which stays crisp where it touches and soft where it's high. The flap still casts one when it stands open.
  mesh(S.fg, S.frontMat, false); mesh(S.fg, S.insideMat, false);
  mesh(S.bg, S.backMat, false); mesh(S.bg, S.insideMat, false);
  mesh(S.rim, S.rimMat, false);

  const b = new Body(stage, root, { w: W, d: D, t: T, lift: 1.6, flipAxis: 'z', shadow: false });
  const SHD = makePacketShadow(stage, W, D);
  b.kind = 'game-packet'; b.id = id; b.step = () => {}; b.cursor = 'pointer';
  const flipped = () => b.f > Math.PI / 2;
  // up in the air the flap hangs freely; on the table it can't go through the table
  const FL = makeFlap({ frontY, backY, tableY: () => (b.y > 0.5 ? { y: flipped() ? 100 : -100, dir: flipped() ? 1 : -1 } : flipped() ? { y: T / 2, dir: 1, flat: true } : { y: -T / 2, dir: -1, flat: true }) });
  FL.S.mode = 'free'; FL.S.phi = FL.S.phiT = SHUT; FL.S.dirty = true;
  mesh(FL.geo, S.flapMat); mesh(FL.geo, S.flapInMat);
  const shMat = new THREE.MeshBasicMaterial({ color: 0x2a0306, alphaMap: S.shTex, transparent: true, opacity: 0.5, depthWrite: false });
  const flapShadow = new THREE.Mesh(S.shGeo, shMat); flapShadow.renderOrder = 1; root.add(flapShadow);

  // things carried inside (the note, a marker scrap) are children of this group, in the packet's frame
  const inside = new THREE.Group(); root.add(inside);

  const P = {
    b, root, FL, inside, id, slot: id, hover: 0,
    get flipped() { return flipped(); },
    open() { FL.S.phiT = OPEN; },
    // folded right back past flat, so a note can slide in over it without cutting through it
    openWide() { FL.S.phiT = Math.PI + 0.12; },
    // back on the table, open: the flap lies flat on the table beyond the mouth, not pushed down into it
    layFlat() { FL.S.phiT = Math.PI + 0.1; }, // tipped down onto the table, a plain flat sheet (no sag), under anything sliding out
    shut() { FL.S.phiT = SHUT; },
    // the packet's shadows on the table, following where it is (call after its pose is set for the frame)
    shadow() { if (root.visible) b.apply(); SHD.update(root, root.visible); },
    // steps the flap; true while it moves
    step(dt) {
      const n = Math.max(1, Math.ceil(dt * 240));
      let moved = false;
      for (let i = 0; i < n; i++) if (FL.step(dt / n, false)) moved = true;
      FL.redraw(); // the shape is rebuilt once a frame, not once per substep
      const k = 1 - Math.min(1, Math.max(0, (FL.S.phi - 0.04) / 0.4));
      shMat.opacity = 0.5 * k; flapShadow.visible = k > 0.01;
      return moved;
    },
  };
  return P;
}

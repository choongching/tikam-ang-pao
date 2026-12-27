// The win's warm flash behind the note as it comes out of the packet.
import * as THREE from 'three';
import { ctx2d, tex } from '../engine/paint.js';

// ---------------------------------------------------------------- warm flash
function glowTex() {
  const s = 256, c = ctx2d(s, s), g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,240,190,1)'); g.addColorStop(0.25, 'rgba(255,210,120,0.55)'); g.addColorStop(0.6, 'rgba(255,170,80,0.12)'); g.addColorStop(1, 'rgba(255,150,60,0)');
  c.fillStyle = g; c.fillRect(0, 0, s, s);
  return tex(c.canvas, true);
}
export function makeGlow(stage) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false, opacity: 0 }));
  sp.visible = false; sp.renderOrder = 5; stage.add(sp);
  return sp;
}

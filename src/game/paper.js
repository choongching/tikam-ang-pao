// Paper that moves like a banknote. The RM1 is polymer: thin but springy, not tissue, so when it is carried around its
// ends lag behind, droop as it lifts, flick and wobble as it stops, catch the air as it falls and slap down
// last when it lands. This watches how the note is moved (by the choreography) and bends it to match:
// a few damped springs, one per way the sheet can bend, pushed by its acceleration and by air drag.
import * as THREE from 'three';

const V = () => new THREE.Vector3();
const mode = (hz, zeta) => ({ x: 0, v: 0, k: (2 * Math.PI * hz) ** 2, c: 2 * zeta * 2 * Math.PI * hz });
const spring = (m, f, h) => { m.v += (f - m.k * m.x - m.c * m.v) * h; m.x += m.v * h; };

export function makePaper(obj) {
  const s = obj.userData.s;
  const S = {
    on: false, contact: false, base: 0.04, air: 1,
    bend: mode(3.6, 0.14),  // both ends up or down together (the main one); a banknote springs back quickly
    sbend: mode(4.6, 0.18), // one end up, one down
    twist: mode(5.5, 0.2),  // corners twisting against each other
    cup: mode(7, 0.25),     // the long edges cupping
    wamp: 0, ph: 0,
    p: V(), v: V(), a: V(), q: new THREE.Quaternion(), w: V(), al: V(), first: true,
  };
  const tp = V(), tv = V(), ta = V(), n = V(), ax = V(), az = V(), q = new THREE.Quaternion(), dq = new THREE.Quaternion(), w = V();
  S.reset = () => { S.settled = false; for (const m of [S.bend, S.sbend, S.twist, S.cup]) m.x = m.v = 0; S.wamp = 0; S.first = true; S.contact = false; };
  S.kick = (b = 0, sb = 0, t = 0) => { S.bend.v += b; S.sbend.v += sb; S.twist.v += t; };
  S.step = (dt) => {
    if (!S.on || dt <= 0 || S.settled) return false;
    obj.updateWorldMatrix(true, false);
    obj.matrixWorld.decompose(tp, q, ta);
    if (S.first) { S.p.copy(tp); S.q.copy(q); S.v.set(0, 0, 0); S.a.set(0, 0, 0); S.w.set(0, 0, 0); S.al.set(0, 0, 0); S.first = false; }
    // how it is being moved: velocity, acceleration, spin (in its own frame) and spin-up
    tv.subVectors(tp, S.p).divideScalar(dt); S.p.copy(tp);
    ta.subVectors(tv, S.v).divideScalar(dt); S.v.copy(tv); S.a.lerp(ta, Math.min(1, dt * 40));
    dq.copy(S.q).invert().multiply(q); S.q.copy(q);
    if (dq.w < 0) { dq.x = -dq.x; dq.y = -dq.y; dq.z = -dq.z; dq.w = -dq.w; }
    const ang = 2 * Math.acos(Math.min(1, dq.w)), sn = Math.sqrt(Math.max(1e-9, 1 - dq.w * dq.w));
    w.set(dq.x / sn, dq.y / sn, dq.z / sn).multiplyScalar(ang / dt);
    ta.subVectors(w, S.w).divideScalar(dt); S.w.copy(w); S.al.lerp(ta, Math.min(1, dt * 30));
    n.set(0, 1, 0).applyQuaternion(q); az.set(0, 0, 1).applyQuaternion(q); ax.set(1, 0, 0).applyQuaternion(q);
    const an = S.a.dot(n), vn = S.v.dot(n), speed = S.v.length();
    // forces per mode: inertia (the free ends lag behind the push) and air (pressing on the face)
    const drag = -(4 * vn + 0.25 * vn * Math.abs(vn)) * S.air;
    const fBend = -0.9 * an + drag, fCup = -0.3 * an + 0.5 * drag;
    const fS = -4 * S.al.x, fT = -2 * S.al.z - 0.04 * S.v.dot(ax) * vn * S.air;
    // substeps keep the springs steady even when frames come slowly
    const N = Math.max(1, Math.ceil(dt / (1 / 240))), h = dt / N;
    for (let i = 0; i < N; i++) {
      spring(S.bend, fBend, h); spring(S.sbend, fS, h); spring(S.twist, fT, h); spring(S.cup, fCup, h);
      if (S.contact) {
        // lying on something flat: the ends can lift but not sink, and it all settles fast
        if (S.bend.x < -S.base) { S.bend.x = -S.base; if (S.bend.v < 0) S.bend.v *= -0.25; }
        for (const m of [S.sbend, S.twist, S.cup]) { m.v *= 1 - 10 * h; m.x *= 1 - 8 * h; }
        if (S.cup.x < 0) S.cup.x = 0;
      }
    }
    for (const m of [S.bend, S.sbend]) m.x = THREE.MathUtils.clamp(m.x, -0.9, 0.9);
    S.twist.x = THREE.MathUtils.clamp(S.twist.x, -0.2, 0.2); S.cup.x = THREE.MathUtils.clamp(S.cup.x, -0.18, 0.18);
    // the air running over it makes the sheet ripple a little, more the faster it goes
    const wantW = S.contact ? 0 : Math.min(0.035, 0.0012 * speed + 0.004) * S.air;
    S.wamp += (wantW - S.wamp) * Math.min(1, dt * (S.contact ? 14 : 6)); S.ph += dt * (5 + 0.35 * speed);
    s.curl = S.base + S.bend.x; s.sbend = S.sbend.x; s.twist = S.twist.x; s.cup = S.cup.x; s.wave = S.wamp; s.ph = S.ph;
    obj.userData.reshape();
    if (S.contact && S.still() && Math.abs(S.bend.x) < 0.05) S.settled = true;
    return true;
  };
  S.still = () => Math.abs(S.bend.v) + Math.abs(S.sbend.v) + Math.abs(S.cup.v) + Math.abs(S.twist.v) < 0.02 && S.v.lengthSq() < 0.01;
  return S;
}

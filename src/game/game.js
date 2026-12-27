// Tikam Ang Pao: three red packets on a sunlit table. Watch the RM1 go into one, follow the shuffle,
// pick your packet. One try per round.
import * as THREE from 'three';
import { Stage, setLook } from '../engine/stage.js';
setLook({ env: 'day', tone: 'neutral', exposure: 0.92 });
import { clamp, lerp, easeInOut3, easeOut3, COARSE } from '../engine/paint.js';
import { loadNoteArt } from '../packet/note-art.js';
import { applyBackdrop, applySunlight, applySkyAndBounce, applySoftFocus } from '../packet/backdrop.js';
import { makeGamePacket, W, D, T } from './gpacket.js';
import { FLAP_D } from '../packet/art.js';
import { makeGlow } from './fx.js';
import { makeNote, makeScrap, loadMarker, LINES, NL, NW, SW, SL } from './contents.js';
import { makePaper } from './paper.js';

const scene = document.querySelector('.scene-game');
const stageEl = scene.querySelector('.scene-stage');
const againBtn = document.getElementById('again');
const live = document.getElementById('live');
// top right: a plain count of RM1s found, which ticks up by one on each win
const scoreEl = document.getElementById('score'), scoreN = document.getElementById('score-n');
let found = 0;
const bumpScore = () => { found++; scoreN.textContent = String(found); scoreEl.hidden = false; scoreEl.classList.remove('up'); void scoreEl.offsetWidth; scoreEl.classList.add('up'); };
const tell = (t) => { live.textContent = ''; setTimeout(() => { live.textContent = t; }, 30); };

// ------------------------------------------------ timing
// ?ts=0.2 slows the whole game down (for frame-by-frame checks in a slow headless browser)
const TS = +(new URLSearchParams(location.search).get('ts') || 1);
const CLK = { manual: false, t: 0 }; // test hook: freeze game time and step it by hand, for frame-by-frame checks
const now = () => (CLK.manual ? CLK.t : performance.now() / 1000 * TS);
const tweens = new Set();
const tween = (dur, fn, ease = easeInOut3) => new Promise((res) => { tweens.add({ t0: now(), dur: Math.max(1e-3, dur), fn, ease, res }); fn(0, 0); });
const wait = (s) => tween(s, () => {});
// sets every running tween to how it looks at time t, without finishing any (for motion-blur sub-frames)
function evalTweens(t) { for (const tw of tweens) { const e = clamp((t - tw.t0) / tw.dur); tw.fn(tw.ease(e), e); } }
function runTweens() {
  const t = now();
  for (const tw of [...tweens]) { const e = clamp((t - tw.t0) / tw.dur); tw.fn(tw.ease(e), e); if (e >= 1) { tweens.delete(tw); tw.res(); } }
  return tweens.size > 0;
}
const bounce = (t) => { const n = 7.5625, d = 2.75; if (t < 1 / d) return n * t * t; if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75; if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375; return n * (t -= 2.625 / d) * t + 0.984375; };
const rnd = (n) => Math.floor(Math.random() * n);

// ------------------------------------------------ packet poses
const KEYS = ['x', 'z', 'y', 'a', 'f', 'tx', 'tz'];
const get = (b) => ({ x: b.p.x, z: b.p.y, y: b.y, a: b.a, f: b.f, tx: b.tx, tz: b.tz });
const put = (b, s) => { b.p.set(s.x, s.z); b.y = s.y; b.a = s.a; b.f = b.F = s.f; b.tx = s.tx; b.tz = s.tz; b.asleep = false; };
function move(P, to, dur, ease = easeInOut3) {
  const fr = get(P.b), tg = { ...fr, ...to };
  return tween(dur, (e) => { const s = {}; for (const k of KEYS) s[k] = lerp(fr[k], tg[k], e); put(P.b, s); }, ease);
}

const G = { focus: null, zoom: 1, log: [], phase: 'intro', packets: [], holder: null, note: null, item: null, prep: null, streak: 0, round: 0, hovered: null, seen: (() => { try { return JSON.parse(localStorage.getItem('rp-game-notes') || '[]'); } catch { return []; } })() };
let stage, glow, paper;
const WARM = []; // objects drawn once at load to build their shaders, kept so the shaders stay built
// hover light: the room dims and a soft spot falls on the packet you point at (and on your pick while it opens)
const LT = { k: 0, spot: null, hemi: null, sun: 1, hemiI: 1, at: new THREE.Vector3(), first: true };
const SPIN = new THREE.Quaternion(), SPIN2 = new THREE.Quaternion(), AXZ = new THREE.Vector3(0, 0, 1), AXX = new THREE.Vector3(1, 0, 0), AXY = new THREE.Vector3(0, 1, 0);
const gap = () => (stage.portrait ? 1.3 : 2.6);
const slotX = (i) => (i - 1) * (W + gap());
const atSlot = (i) => G.packets.find((P) => P.slot === i);
// where each packet rests between shuffles: not a neat line, each a little up or down the table, a little turned
const REST = [];
function newRest() {
  const m = stage.portrait ? { x: 0.2, a: 0.05 } : { x: 0.45, a: 0.085 }, zs = [-1, 0, 1].sort(() => Math.random() - 0.5);
  for (let i = 0; i < 3; i++) REST[i] = { x: (Math.random() - 0.5) * 2 * m.x, z: zs[i] * 1.8 + (Math.random() - 0.5) * 0.7, a: (Math.random() - 0.5) * 2 * m.a };
}
const restPose = (i) => ({ x: slotX(i) + REST[i].x, z: REST[i].z, a: REST[i].a });
// a packet put down in slot i lands somewhere new in it: a little up or down, a little turned
function reroll(i) {
  const m = stage.portrait ? { x: 0.2, a: 0.05 } : { x: 0.45, a: 0.085 };
  REST[i] = { x: (Math.random() - 0.5) * 2 * m.x, z: (Math.random() - 0.5) * 3.6, a: (Math.random() - 0.5) * 2 * m.a };
  return restPose(i);
}
const phase = (p) => { G.phase = p; G.log.push([p, +now().toFixed(2), G.streak]); };
const where = (i) => ['on the left', 'in the middle', 'on the right'][i];
const Z_IN = -D / 2 + NL / 2 + 0.9, Y_IN = 0; // a note tucked inside, in the packet's frame

// ------------------------------------------------ holding things up to the camera
const V = new THREE.Vector3(), RX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2), RY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
// a pose that shows a sheet (w wide, h tall on screen) facing the camera, at a point on the screen (ndc), filling fw x fh of the view
function presentPose(w, h, ndc, fw, fh, turn) {
  const cam = stage.camera, tn = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
  const d = Math.max(h / (2 * tn * fh), w / (2 * tn * cam.aspect * fw));
  V.set(ndc[0], ndc[1], 0.5).unproject(cam).sub(cam.position).normalize();
  const pos = cam.position.clone().addScaledVector(V, d);
  const q = cam.quaternion.clone().multiply(RX); if (turn) q.multiply(RY);
  return { pos, q };
}
function toPose(obj, pose, dur, ease = easeOut3, during) {
  const p0 = obj.position.clone(), q0 = obj.quaternion.clone(), s0 = obj.scale.x, s1 = pose.s ?? 1;
  return tween(dur, (e, raw) => { obj.position.lerpVectors(p0, pose.pos, e); obj.quaternion.slerpQuaternions(q0, pose.q, e); obj.scale.setScalar(lerp(s0, s1, e)); if (during) during(e, raw); }, ease);
}
const ndcOf = (P, yNdc, fw = 0.3) => { V.set(P.b.p.x, 0, P.b.p.y).project(stage.camera); const m = Math.max(0, 0.94 - fw); return [clamp(V.x, -m, m), yNdc]; };

// ------------------------------------------------ the round
async function intro() {
  newRest();
  G.packets.forEach((P, i) => { put(P.b, { ...restPose(i), y: 9, a: 0, f: 0, tx: 0, tz: 0 }); P.root.visible = true; });
  await Promise.all(G.packets.map((P, i) => wait(0.12 * i).then(() => move(P, { y: 0, a: REST[i].a }, 0.75, bounce))));
  await wait(0.35);
}

async function loadNote() {
  phase('load');
  const k = rnd(3), P = atSlot(k), n = G.note, s = n.userData.s;
  G.holder = P;
  tell(`Watch: the RM1 is going into the packet ${where(k)}.`);
  // shown like a real one: lifted, turned over to its back, flap open, note in, flap shut, turned back
  await move(P, { y: 2.6 }, 0.22, easeOut3);
  await move(P, { f: Math.PI }, 0.34);
  P.openWide(); await wait(0.32);
  P.inside.add(n); n.visible = true; n.quaternion.identity(); n.scale.setScalar(1);
  // the note comes down in line with the packet, just past the flap's tip, then slides in over the flap, flat
  const zOut = -D / 2 - FLAP_D - NL / 2 - 0.6, up = -1; // the packet is upside down: its own -y is up
  n.position.set(0, up * 4, zOut - 1.2); s.curl = 0; s.wave = 0; s.twist = 0; n.userData.reshape();
  await tween(0.3, (e, raw) => { n.position.y = lerp(up * 4, Y_IN, e); n.position.z = lerp(zOut - 1.2, zOut, e); s.follow = raw > 0.6 ? n.position.z : null; s.wave = 0.14 * Math.sin(raw * 10) * (1 - raw); s.ph = raw * 9; n.userData.reshape(); }, easeOut3);
  s.wave = 0; s.follow = zOut; s.out = 0.012; n.userData.reshape();
  await tween(0.46, (e) => { n.position.z = lerp(zOut, Z_IN, e); s.follow = n.position.z; n.userData.reshape(); });
  s.follow = null; s.out = 0;
  n.visible = false;
  P.shut(); await wait(0.3);
  await move(P, { f: 0 }, 0.34);
  await move(P, { y: 0 }, 0.22, easeOut3);
  await wait(0.22);
}

// two packets trade places: one slides along the table toward you, the other hops over it, away from you
function swapLeg(P, to, over, d) {
  // like fingers moving paper packets: the one going over is lifted and tipped toward where it's going, the
  // other slides along the table, its leading edge rising a hair; both turn a little as they go and settle flat
  const x0 = P.b.p.x, z0 = P.b.p.y, a0 = P.b.a, T1 = reroll(to), dir = Math.sign(T1.x - x0), sgn = over ? -1 : 1;
  return tween(d, (e, raw) => {
    const arc = Math.sin(Math.PI * e), lead = Math.sin(Math.PI * raw);
    P.b.p.set(lerp(x0, T1.x, e), lerp(z0, T1.z, e) + sgn * 2.0 * arc);
    P.b.y = over ? 1.5 * arc : 0.06 * arc;
    P.b.a = lerp(a0, T1.a, e) - dir * sgn * 0.12 * arc;
    P.b.tz = (over ? -0.16 : -0.035) * dir * lead; // tipped toward the way it's moving
    P.b.tx = over ? 0.05 * sgn * lead : 0;
    P.b.asleep = false;
  }).then(() => { P.b.tz = 0; P.b.tx = 0; });
}
// The shuffle speeds up to a pace you can still follow (the last swaps take 0.15 to 0.125 s), with no side lifts
// in the last 30%, so the end has a steady rhythm. The only extra move is the side lift.
// how hard a round is, by wins in a row: each shuffle starts slower and speeds up to the end (time per swap, start to end)
const LEVELS = [
  { at: 0, swaps: 28, d0: 0.44, d1: 0.15 },
  { at: 1, swaps: 30, d0: 0.42, d1: 0.145 },
  { at: 3, swaps: 33, d0: 0.38, d1: 0.14 },
  { at: 5, swaps: 36, d0: 0.34, d1: 0.135 },
  { at: 8, swaps: 39, d0: 0.32, d1: 0.13 },
  { at: 12, swaps: 42, d0: 0.3, d1: 0.125 },
];
const level = () => LEVELS.filter((l) => G.streak >= l.at).pop();

// a packet lifts one long edge, as if peeking, and drops it
const corner = (P, d) => { const sg = Math.random() < 0.5 ? -1 : 1; return tween(Math.max(0.4, d * 1.6), (e, raw) => { P.b.tz = sg * 0.32 * Math.sin(Math.PI * raw); P.b.asleep = false; }, easeInOut3).then(() => { P.b.tz = 0; }); };
async function shuffle() {
  phase('shuffle');
  tell('Shuffling. Keep your eye on it.');
  const L = level();
  // the camera eases back to show the whole table while the shuffle runs
  const z0 = G.zoom; tween(0.7, (e) => { G.zoom = lerp(z0, 1.22, e); });
  let last = -1;
  for (let i = 0; i < L.swaps; i++) {
    const dur = L.d0 * Math.pow(L.d1 / L.d0, Math.pow(i / Math.max(1, L.swaps - 1), 1.5)); // faster and faster, all the way to the last swap
    stage.subN = dur < 0.16 ? (COARSE || stage.fdtAvg > 0.024 ? 4 : 7) : 1; // a shutter-style motion blur once the swaps get really quick
    // now and then a side lift between swaps (never the very first, and not in the fast stretch at the end)
    if (i > 0 && i < L.swaps * 0.7 && Math.random() < 0.3) { // not in the fast stretch at the end
      await corner(atSlot(rnd(3)), dur);
    }
    let a, c; do { a = rnd(3); c = (a + 1 + rnd(2)) % 3; } while (a * 3 + c === last || c * 3 + a === last);
    last = a * 3 + c;
    const Pa = atSlot(a), Pc = atSlot(c), far = Math.abs(a - c) === 2, d = dur * (far ? 1.1 : 1), aOver = Math.random() < 0.5;
    Pa.slot = c; Pc.slot = a;
    await Promise.all([swapLeg(Pa, c, aOver, d), swapLeg(Pc, a, !aOver, d)]);
    if (i < L.swaps / 2 && Math.random() < 0.3) await wait(0.03 + 0.07 * Math.random());
  }
  stage.subN = 1;
  // each is left wherever it landed in its spot; the camera pushes back in, a touch closer than before, for your pick
  // the shuffle finishes completely first (packets settle, a short beat), and only then does the camera move in
  await Promise.all(G.packets.map((P) => move(P, { ...restPose(P.slot), y: 0, tz: 0 }, 0.2, easeOut3)));
  await wait(0.25);
  const z1 = G.zoom;
  await tween(0.7, (e) => { G.zoom = lerp(z1, 0.94, e); }, easeInOut3);
}

function guess() {
  phase('guess'); G.guessT = now();
  tell(COARSE ? 'Your turn: tap the packet with the RM1.' : 'Your turn: click the packet with the RM1, or press 1, 2 or 3.');
}

// a packet lifts, turns over and opens
async function openUp(P, quick = 1) {
  await move(P, { y: 2.2 }, 0.24 * quick, easeOut3);
  await move(P, { f: Math.PI }, 0.38 * quick);
  P.openWide(); await wait(0.3 * quick);
}
// slide something out of an open packet's mouth (fraction k of the way out)
async function slideOut(P, item, len, k = 1, dur = 0.42, out = 0) {
  P.inside.add(item); item.visible = true; item.quaternion.identity(); item.scale.setScalar(1);
  item.position.set(0, Y_IN, Z_IN);
  const zOut = -D / 2 - k * (len / 2 + 0.6) + (1 - k) * (len / 2), su = item.userData.s; su.out = out;
  await tween(dur, (e) => { item.position.z = lerp(Z_IN, zOut, e); su.follow = item.position.z; item.userData.reshape(); }, easeOut3);
  su.follow = null; su.out = 0;
}
let scrapN = 0;
// the next miss's scrap and its crumpled ball are built ahead of time, in a quiet moment (the welcome screen,
// or while a finished round waits for the button), so a miss never stalls while they're made
function prepScrap() {
  if (G.prep) return;
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 60));
  idle(() => {
    if (G.prep) return;
    const sc = (G.prep = nextScrap()); sc.userData.prepare();
    // send its pictures to the graphics card now too, rather than on the frame it first appears
    const R = stage.renderer, seen = new Set();
    sc.traverse((o) => { if (!o.material) return; for (const k of ['map', 'alphaMap', 'emissiveMap', 'normalMap']) { const t = o.material[k]; if (t && !seen.has(t)) { seen.add(t); R.initTexture(t); } } });
  }, { timeout: 1500 });
}
function nextScrap() {
  // a line you haven't seen yet, while there are any left
  const fresh = LINES.filter((l) => !G.seen.includes(l)), pool = fresh.length ? fresh : LINES, text = pool[rnd(pool.length)];
  if (!G.seen.includes(text)) { G.seen.push(text); try { localStorage.setItem('rp-game-notes', JSON.stringify(G.seen)); } catch {} }
  return makeScrap(text, ++scrapN + Math.random() * 10);
}

// the scrap scrunches itself into a ball (rim first, creases popping), then is flicked off the side of the screen
async function crumpleToss(sc) {
  sc.userData.crumpleStart();
  const q0 = sc.quaternion.clone(), ax = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, 1).normalize();
  await tween(0.62, (e) => { sc.userData.crumple(e); sc.quaternion.copy(q0).multiply(SPIN.setFromAxisAngle(ax, 1.1 * e)); }, (t) => 1 - Math.pow(1 - t, 1.8));
  await wait(0.07);
  const cam = stage.camera, p0 = sc.position.clone(), d = p0.distanceTo(cam.position), side = Math.random() < 0.5 ? -1 : 1;
  const p1 = V.set(side * 1.5, 0.35 + Math.random() * 0.4, 0.5).unproject(cam).sub(cam.position).normalize().multiplyScalar(d * 1.05).add(cam.position).clone();
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion), q1 = sc.quaternion.clone(), ax2 = new THREE.Vector3(Math.random(), Math.random(), Math.random()).normalize();
  await tween(0.36, (e, raw) => { sc.position.lerpVectors(p0, p1, e).addScaledVector(up, 3.5 * Math.sin(Math.PI * raw)); sc.quaternion.copy(q1).multiply(SPIN.setFromAxisAngle(ax2, 9 * raw)); }, (t) => t * (0.4 + 0.6 * t));
  sc.removeFromParent(); sc.userData.dispose();
}

async function choose(P) {
  if (G.phase !== 'guess') return;
  phase('reveal'); G.hovered = null; againBtn.hidden = true;
  const win = P === G.holder, R = G.holder; G.won = win;
  G.focus = P; // the room stays dim, with the soft light on your pick, while it opens
  G.packets.forEach((Q) => { if (Q !== P) put(Q.b, { ...get(Q.b), y: 0 }); });
  await openUp(P);
  if (win) {
    // a find on the first try keeps your run going; a find after a wrong pick still wins the RM1, but starts the run again
    G.streak++; bumpScore();
    const n = G.note;
    await slideOut(P, n, NL, 1, 0.32);
    stage.scene.attach(n);
    // from here the note is loose paper: paper.js bends it to match how it moves (ends trail, wobble, catch the air)
    paper.reset(); paper.on = true; paper.contact = false;
    const pose = presentPose(NL, NW, [0, 0.2], stage.portrait ? 0.9 : 0.58, 0.46, true);
    tell(`You found it! RM1 is yours.${G.streak > 1 ? ` That's ${G.streak} in a row.` : ''}`);
    if (navigator.vibrate) navigator.vibrate([18, 40, 26]);
    G.focus = null; // the lights come back up with the flash
    glow.visible = true; glow.position.copy(pose.pos).addScaledVector(V.copy(pose.pos).sub(stage.camera.position).normalize(), 2);
    tween(1.1, (e, raw) => { glow.scale.setScalar(lerp(3, 30, e)); glow.material.opacity = 0.8 * Math.pow(1 - raw, 1.4); }, easeOut3).then(() => { glow.visible = false; });
    // 1. plucked out of the mouth and carried up to you on a soft arc: no spin, it just turns to face you on the way
    {
      const p0 = n.position.clone(), q0 = n.quaternion.clone(), lean = Math.random() < 0.5 ? -1 : 1;
      const ctrl = p0.clone().lerp(pose.pos, 0.35).add(V.set(0, 2.5, 0)); // a low arc, straight up to you
      await tween(0.85, (e, raw) => {
        const a = 1 - e;
        n.position.copy(p0).multiplyScalar(a * a).addScaledVector(ctrl, 2 * a * e).addScaledVector(pose.pos, e * e);
        const eo = easeInOut3(clamp((raw - 0.06) / 0.9)); // it turns a beat after it starts to move
        n.quaternion.slerpQuaternions(q0, pose.q, eo).multiply(SPIN.setFromAxisAngle(AXZ, lean * 0.3 * Math.sin(Math.PI * eo)));
      }, (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2));
    }
    // 2. it floats there for a moment, drifting on the air
    {
      const hold = pose.pos.clone(), qh = pose.q.clone();
      await tween(0.8, (e, raw) => {
        const t = raw * 0.8;
        n.position.copy(hold); n.position.y += 0.15 * Math.sin(t * 2 * Math.PI * 0.6);
        n.quaternion.copy(qh).multiply(SPIN.setFromAxisAngle(AXZ, 0.06 * Math.sin(t * 3.3))).multiply(SPIN2.setFromAxisAngle(AXX, 0.07 * Math.sin(t * 2.4 + 1)));
      }, (t) => t);
    }
    // 3. let go: it tips flat and drops onto the packet, fast and heavy, not wavy: a polymer
    // note falls fairly straight, with just one slight drift to the side, and lands with a short skid
    P.layFlat(); move(P, { y: 0 }, 0.3, easeOut3);
    {
      const yaw = P.b.a + (Math.random() < 0.5 ? 0 : Math.PI) + (Math.random() - 0.5) * 0.35, qFlat = new THREE.Quaternion().setFromAxisAngle(AXY, yaw);
      const L = new THREE.Vector3(P.b.p.x + (Math.random() - 0.5) * 0.8, T / 2 + 0.17, P.b.p.y + 0.6 + Math.random() * 1.2); // lengthwise on the packet, as it would sit in your hand
      const pf = n.position.clone(), qf = n.quaternion.clone(), along = new THREE.Vector3(0, 0, 1).applyQuaternion(qFlat);
      const sg = Math.random() < 0.5 ? -1 : 1, A = stage.portrait ? 0.35 : 0.55, dur = 0.62;
      await tween(dur, (e, raw) => {
        const t = raw, tip = easeOut3(clamp(t / 0.45));
        const sw = sg * Math.sin(Math.PI * t) * (1 - 0.4 * t); // one small drift, no swinging back and forth
        const fall = t * t * (1.6 - 0.6 * t); // speeds up like a dropped thing
        n.position.lerpVectors(pf, L, fall).addScaledVector(along, A * sw);
        n.quaternion.slerpQuaternions(qf, qFlat, tip).multiply(SPIN.setFromAxisAngle(AXX, -0.12 * sw));
      }, (t) => t);
      paper.contact = true;
      if (navigator.vibrate) navigator.vibrate(14);
      // a short skid, then it lies still
      const ps = n.position.clone();
      await tween(0.18, (e) => { n.position.copy(ps).addScaledVector(along, 0.18 * sg * e); }, easeOut3);
      await wait(0.2);
    }
    G.item = null;
  } else {
    // a wrong pick: one try per round, so that's it. Out comes a scrap, you read it, it gets scrunched up and
    // tossed, and the packet that had the RM1 shows it
    G.streak = 0;
    const sc = G.prep || nextScrap(); G.prep = null; G.item = sc;
    await slideOut(P, sc, SL);
    stage.scene.attach(sc);
   
    tell(`Not this one. The scrap says: ${sc.userData.text}. The RM1 was in the packet ${where(R.slot)}.`);
    const fwS = stage.portrait ? 0.52 : 0.36, pose = presentPose(SW, SL, ndcOf(P, 0.16, fwS), fwS, 0.58, false);
    pose.q.multiply(SPIN.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (Math.random() - 0.5) * 0.22)); // held a little crooked
    const s = sc.userData.s;
    await toPose(sc, pose, 0.55, easeOut3, (e) => { s.wave = 0.12 * Math.sin(e * 8) * (1 - e); s.ph = e * 6; s.curl = 0.12 * (1 - e) + 0.04; sc.userData.reshape(); });
    P.layFlat(); move(P, { y: 0 }, 0.35, easeOut3);
    // a moment to read it, then it scrunches itself up and gets tossed off the table
    await wait(Math.min(2.1, 0.9 + 0.035 * sc.userData.text.length));
    await crumpleToss(sc);
    G.item = null;
    // the right packet gives a cheeky bounce, then shows the note
    G.focus = R;
    await tween(0.5, (e, raw) => { R.b.y = Math.abs(Math.sin(raw * Math.PI * 2)) * (raw < 0.5 ? 1.3 : 0.6); R.b.asleep = false; }, (t) => t);
    await openUp(R, 0.8);
    const n = G.note; n.userData.s.curl = 0.02; n.userData.reshape();
    await slideOut(R, n, NL, 0.55, 0.5, 0.026);
    R.layFlat(); await move(R, { y: 0 }, 0.35, easeOut3);
    G.focus = null;
  }
  phase('done');
  prepScrap();
  againBtn.textContent = G.streak > 0 ? 'Next round' : 'Try again';
  againBtn.hidden = false;
}

// when a round ends, win or miss, the RM1 never goes back into a packet. It lifts off (sliding
// out first if it's peeking from one) and sails up off the top of the screen, and only then does the next round begin
async function noteAway(H) {
  const n = G.note, s = n.userData.s;
  if (n.parent === H.inside) {
    // still peeking out of its packet (a miss): it slides the rest of the way out first
    const z0 = n.position.z, zOut = -D / 2 - NL / 2 - 0.8;
    s.out = s.out || 0.02;
    await tween(0.28, (e) => { n.position.z = lerp(z0, zOut, e); s.follow = n.position.z; n.userData.reshape(); }, easeInOut3);
    s.follow = null; s.out = 0;
  }
  stage.scene.attach(n);
  paper.reset(); paper.on = true; paper.contact = false;
  const p0 = n.position.clone(), q0 = n.quaternion.clone(), cam = stage.camera;
  const dist = p0.distanceTo(cam.position);
  const to = V.set((Math.random() - 0.5) * 0.6, 1.55, 0.5).unproject(cam).sub(cam.position).normalize().multiplyScalar(dist).add(cam.position).clone();
  to.y += 3;
  const q1 = q0.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler((Math.random() - 0.5) * 0.5, (Math.random() < 0.5 ? -1 : 1) * (0.5 + 0.4 * Math.random()), 0)));
  const mid = p0.clone().lerp(to, 0.35); mid.y += 2.5;
  await tween(0.75, (e) => {
    const a = 1 - e; n.position.set(0, 0, 0).addScaledVector(p0, a * a).addScaledVector(mid, 2 * a * e).addScaledVector(to, e * e);
    n.quaternion.slerpQuaternions(q0, q1, e);
  }, (t) => t * t * (2.2 - 1.2 * t));
  paper.on = false;
  n.removeFromParent(); n.visible = false; n.scale.setScalar(1); paper.reset();
  Object.assign(s, { curl: 0.02, sbend: 0, cup: 0, twist: 0, wave: 0, mir: false }); n.userData.reshape();
}

async function again() {
  if (G.phase !== 'done') return;
  phase('reset'); againBtn.hidden = true;
  const jobs = [];
  const it = G.item;
  if (it) {
    it.removeFromParent(); it.userData.dispose();
  }
  // the RM1 goes back where it came from: picked up, turned to line up with its packet's mouth, and slid
  // back in, before that packet closes up and turns over
  const H = G.holder, home = G.note.parent ? noteAway(H) : Promise.resolve();
  jobs.push(home);
  { const z0 = G.zoom; jobs.push(tween(0.5, (e) => { G.zoom = lerp(z0, 1, e); })); }
  // the packets close up and turn back over while the scrap flies off: about 0.8 s in all
  jobs.push(...G.packets.map(async (P) => {
    await home; // nothing moves until the RM1 is gone
    P.shut();
    if (P.flipped) { await move(P, { y: 1.5, f: Math.PI / 2 }, 0.18, (t) => t); await move(P, { y: 0, f: 0 }, 0.22, easeOut3); }
    await move(P, restPose(P.slot), 0.16);
  }));
  await Promise.all(jobs);
  await round();
}


async function round() {
  G.round++;
  await loadNote();
  await shuffle();
  guess();
}

// ------------------------------------------------ start
async function start() {
  stage = new Stage(stageEl, {
    box: scene, frame: [42, 33], framePortrait: [32, 50], height: 3, elev: 66, fov: 16, ground: 0xc95a57, groundEnv: 0.55, groundRough: 0.9, groundFade: false,
    light: { x: -26, y: 64, z: -22, I: 2.3, angle: 1.1, pen: 0.55, color: 0xffe6c8 },
  });
  await Promise.all([loadNoteArt(), loadMarker()]);
  G.packets = [0, 1, 2].map((i) => makeGamePacket(stage, i));
  G.packets.forEach((P) => { P.root.visible = false; });
  G.note = makeNote(); G.note.visible = false;
  glow = makeGlow(stage); paper = makePaper(G.note);
  const syncBackdrop = applyBackdrop(stage); applySunlight(stage); applySkyAndBounce(stage);
  const syncFocus = applySoftFocus(stage);
  let lastT = now();
  stage.onTick = () => {
    const t = now(), rdt = Math.min(0.5, t - lastT), dt = Math.min(0.05, rdt); lastT = t; // game time (slowed with ?ts)
    syncBackdrop(); syncFocus();
    let busy = runTweens();
    for (const P of G.packets) if (P.step(dt)) busy = true;
    if (paper.step(rdt)) busy = true;
    {
      const P = G.phase === 'guess' ? G.hovered : G.focus, want = P ? 1 : 0;
      if (P) { const tx = P.b.p.x, tz = P.b.p.y; if (LT.k < 0.02) LT.at.set(tx, 0, tz); else LT.at.lerp(V.set(tx, 0, tz), Math.min(1, dt * 12)); }
      if (Math.abs(want - LT.k) > 0.002) { LT.k += (want - LT.k) * Math.min(1, dt * (want ? 7 : 4)); busy = true; } else LT.k = want;
      const k = LT.k, f = LT.spot;
      stage.spot.intensity = LT.sun * (1 - 0.22 * k); if (LT.hemi) LT.hemi.intensity = LT.hemiI * (1 - 0.18 * k);
      stage.scene.environmentIntensity = 1 - 0.2 * k;
      f.intensity = 1.5 * k; // always on (at 0 when idle), so the first hover never stalls to rebuild shaders
      f.position.set(LT.at.x - 5, 48, LT.at.z + 9); f.target.position.copy(LT.at); f.target.updateMatrixWorld();
    }
    if (G.zoom !== 1) { const c = stage.camera; c.position.x = stage.cx + (c.position.x - stage.cx) * G.zoom; c.position.y *= G.zoom; c.position.z = stage.cz + (c.position.z - stage.cz) * G.zoom; c.updateMatrixWorld(); }
    if (G.phase === 'guess') {
      // after a moment with no pick, the three take turns giving a small "pick me" hop (all alike, so no clue)
      const idle = t - G.guessT, cyc = idle > 1.6 && idle < 30 && !G.hovered ? (idle - 1.6) % 2.4 : -1;
      for (const P of G.packets) {
        const want = P === G.hovered ? 1 : 0;
        if (Math.abs(P.hover - want) > 1e-3) { P.hover += (want - P.hover) * Math.min(1, dt * 14); }
        const k = cyc >= 0 ? (cyc - 0.22 * P.slot) / 0.36 : -1, hop = k > 0 && k < 1 ? 0.55 * Math.sin(Math.PI * k) : 0;
        P.b.y = 0.45 * P.hover + hop; P.b.asleep = false;
      }
      if (cyc >= 0 || G.packets.some((P) => Math.abs(P.hover - (P === G.hovered ? 1 : 0)) > 1e-3)) busy = true;
    } else for (const P of G.packets) P.hover = 0;
    for (const P of G.packets) P.shadow();
    return busy;
  };
  // motion blur sub-frames: the packets are put where they were a moment ago, spread over a short shutter of about
  // a third of a frame, ending exactly now, so the smear is a tad, not a streak
  stage.onSub = (k, N, fdt) => {
    const t = now(), shutter = Math.min(0.01, 0.32 * (CLK.manual ? 1 / 60 : fdt) * TS), tk = t - shutter * (N - 1 - k) / (N - 1);
    evalTweens(tk);
    for (const P of G.packets) { P.b.apply(); P.shadow(); }
  };
  stage.onLayout = () => { if (G.phase === 'guess' || G.phase === 'done') G.packets.forEach((P) => { P.b.p.x = slotX(P.slot) + REST[P.slot].x; }); };
  // every press on the table is ours: a guess, or the next round
  stage.onDownAny = (e) => {
    if (G.phase === 'guess') { const h = stage.pick(e); if (h && h.owner.kind === 'game-packet') choose(G.packets[h.owner.id]); }
    else if (G.phase === 'done' && e.pointerType !== 'mouse') again();
    return true;
  };
  stage.cv.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const h = G.phase === 'guess' ? stage.pick(e) : null;
    G.hovered = h && h.owner.kind === 'game-packet' ? G.packets[h.owner.id] : null;
    stage.cv.style.cursor = G.hovered ? 'pointer' : G.phase === 'done' ? 'pointer' : '';
    stage.dirty = true;
  });
  stage.cv.addEventListener('pointerleave', () => { G.hovered = null; });
  stage.cv.addEventListener('click', (e) => { if (G.phase === 'done' && e.pointerType === 'mouse') again(); });
  {
    const f = (LT.spot = new THREE.SpotLight(0xfff3e2, 0, 0, 0.24, 1, 0));
    f.castShadow = true; f.shadow.mapSize.set(1024, 1024); f.shadow.radius = 6; f.shadow.blurSamples = 10; f.shadow.bias = -6e-4; f.shadow.normalBias = 0.05;
    f.shadow.camera.near = 20; f.shadow.camera.far = 120;
    stage.scene.add(f, f.target);
    // shadows in a sunlit room are never black: the room's bounce light fills them in, and a lifted packet's shadow has soft edges
    stage.spot.shadow.intensity = 0.62; stage.spot.shadow.radius = 8; f.shadow.intensity = 0.5;
    LT.hemi = stage.scene.children.find((o) => o.isHemisphereLight); LT.sun = stage.spot.intensity; LT.hemiI = LT.hemi ? LT.hemi.intensity : 0;
  }
  // warm-up: draw everything that will ever be on screen once, before play, so every shader (and its shadow
  // version) is built now and not mid-round, where building one stalls a frame. It draws to the real output (not a
  // render target, whose shaders differ), and the next frame simply replaces it.
  try {
    const sc = makeScrap('warm up', 0.5), sc2 = makeScrap('warm up', 0.6), n = G.note;
    // right in the middle of the table, under both lights, so their shadow versions get built too
    n.visible = true; n.position.set(stage.cx - 2, 1, stage.cz); sc.position.set(stage.cx + 1, 1.5, stage.cz + 1);
    stage.scene.add(n, sc);
    newRest(); G.packets.forEach((P, i) => { put(P.b, { ...restPose(i), y: 0, a: 0, f: 0, tx: 0, tz: 0 }); P.b.apply(); P.root.visible = true; P.shadow(); });
    glow.visible = true; glow.position.set(stage.cx, 2, stage.cz); glow.scale.setScalar(4);
    const f = LT.spot; f.intensity = 0.01; f.position.set(stage.cx - 5, 48, stage.cz + 9); f.target.position.set(stage.cx, 0, stage.cz); f.target.updateMatrixWorld(); // aim the hover light, so its shadow pass sees them
    stage.render(); // flat scrap, note, packets, flash (through the stage, which sets up its materials as in play)
    // and once tucked half out of a packet, as it is when it slides out on a miss (its shadow is built differently there)
    const P1 = G.packets[1]; P1.inside.add(sc); sc.position.set(0, Y_IN, -D / 2 - SL / 4); sc.quaternion.identity(); sc.userData.reshape();
    stage.render();
    // a second scrap is crumpled for its own shaders; the first stays flat, because three.js frees a shader as soon
    // as nothing uses it, and a crumpled scrap uses different ones from a flat one
    stage.scene.add(sc2); sc2.position.set(stage.cx + 3, 1.5, stage.cz - 1);
    sc2.userData.crumpleStart(); sc2.userData.crumple(0.6);
    stage.render(); // the scrap mid-crumple, and its ball
    // the warm-up scrap is kept (not disposed): disposing its materials would let three.js free their shaders,
    // and the first real miss would have to build them again
    f.intensity = 0;
    sc.removeFromParent(); stage.scene.remove(n, sc2); n.visible = false; WARM.push(sc, sc2); glow.visible = false;
    G.packets.forEach((P) => { P.root.visible = false; P.shadow(); });
    stage.dirty = true;
  } catch (e) { console.warn('warm-up', e); }
  // the welcome screen waits for Start; then it fades and the three packets fall in
  const welcome = document.getElementById('welcome'), startBtn = document.getElementById('start');
  let begun = false;
  const go = async () => { if (begun) return; begun = true; welcome.classList.add('gone'); await wait(0.3); scoreEl.hidden = false; await intro(); await round(); };
  const ready = () => { startBtn.addEventListener('click', go); prepScrap(); };
  if (stage.started) ready(); else stage.onStart = ready;
  window.__game = { freeze: () => { CLK.t = now(); CLK.manual = true; return CLK.t; }, tick: (d) => { CLK.t += d; stage.dirty = true; return CLK.t; }, testCrumple: async () => { const sc = nextScrap(); stage.scene.add(sc); const pose = presentPose(SW, SL, [0, 0.1], 0.36, 0.58, false); sc.position.copy(pose.pos); sc.quaternion.copy(pose.q); stage.dirty = true; await wait(0.3); await crumpleToss(sc); return 'done'; }, log: () => G.log, setStreak: (n) => { G.streak = n; }, screen: (i) => { const P = atSlot(i); V.set(P.b.p.x, 0.1, P.b.p.y + 3).project(stage.camera); const r = stage.cv.getBoundingClientRect(); return [r.left + (V.x + 1) / 2 * r.width, r.top + (1 - V.y) / 2 * r.height]; }, G, choose: (i) => choose(atSlot(i)), again, stage, phase: () => G.phase, holderSlot: () => G.holder && G.holder.slot };
  document.documentElement.classList.add('ready');
}

againBtn.addEventListener('click', () => again());
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (!document.getElementById('welcome').classList.contains('gone') && (e.key === 'Enter' || e.key === ' ') && document.activeElement !== document.getElementById('start')) { e.preventDefault(); document.getElementById('start').click(); return; }
  if (G.phase === 'guess' && ['1', '2', '3'].includes(e.key)) choose(atSlot(+e.key - 1));
  else if (G.phase === 'done' && (e.key === 'Enter' || e.key === ' ') && document.activeElement !== againBtn) { e.preventDefault(); again(); }
});
start().catch((err) => { console.error(err); tell('This needs WebGL. Try another browser.'); });

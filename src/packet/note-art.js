// A dummy banknote in the style of a US $10 (orange and yellow tints, dark green-black engraving,
// a copper 10 that shifts to green as it tilts). Our own drawing, clearly marked as not money.
// Layers: colour, ORM (R = colour-shift ink mask, G = roughness, B = metalness), height.
import { rgb, grain } from '../engine/paint.js';
import { Layers4 } from './art.js';
import { RM1_FRONT, RM1_BACK } from './rm1-images.js';

// The RM1 pictures (a dummy note), decoded once before the notes are built (loadNoteArt), then painted into the layers.
const PHOTO = { front: null, back: null };
export async function loadNoteArt() {
  const load = (src) => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
  [PHOTO.front, PHOTO.back] = await Promise.all([load(RM1_FRONT), load(RM1_BACK)]);
  for (const im of [PHOTO.front, PHOTO.back]) if (im && im.decode) await im.decode().catch(() => {});
}
// A polymer note: smooth plastic with a satin print (rough ~0.34, no metal), raised ink where the print is
// darkest, and a holographic sheen in the clear diamond window (front on the left, back on the right).
export function paintNote(back = false) {
  const im = back ? PHOTO.back : PHOTO.front;
  if (!im) return paintDummy(back);
  const L = new Layers4(NTW, NTH, { c: '#dfe6f2', o: rgb(0, 88, 0), k: rgb(0, 0, 0) });
  L.c.drawImage(im, 0, 0, NTW, NTH);
  // raised (intaglio) ink: darker print stands a little proud of the film
  {
    const src = L.c.getImageData(0, 0, NTW, NTH).data, hi = L.ht.createImageData(NTW, NTH), d = hi.data;
    for (let i = 0; i < src.length; i += 4) {
      const lum = (0.3 * src[i] + 0.59 * src[i + 1] + 0.11 * src[i + 2]) / 255, v = 128 + Math.max(0, 0.78 - lum) * 70;
      d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
    }
    L.ht.putImageData(hi, 0, 0);
  }
  // the clear window: glossier film, with a colour-shifting sheen on the stepped diamond
  const wx = back ? NTW - 440 : 95, ww = 345;
  L.paint((c) => c.fillRect(wx, 0, ww, NTH), { o: rgb(0, 46, 0) });
  const dx = back ? NTW - 420 : 120;
  L.paint((c) => { c.beginPath(); c.moveTo(dx + 150, 240); c.lineTo(dx + 300, 440); c.lineTo(dx + 150, 650); c.lineTo(dx, 440); c.closePath(); c.fill(); }, { o: rgb(170, 40, 0) });
  return L.maps(2.2);
}

export const NL = 14.0, NW = 7.6;                 // note size in cm (length, width). A real RM1 is 120 x 65 mm; drawn bigger (same shape) so it nearly fills the 8.5 cm packet across
export const NTW = 1600, NTH = Math.round(NTW * NW / NL); // 867
const INK = rgb(32, 46, 40), INK2 = rgb(70, 86, 74), RED = rgb(186, 42, 40), GREEN = rgb(38, 104, 70);
const PAPER = { c: rgb(234, 230, 210), o: rgb(0, 205, 0), k: rgb(0, 0, 0) };
const SERIF = (w, s) => `${w} ${s}px "Times New Roman", Times, "DejaVu Serif", Georgia, serif`;

function wash(c) {
  const g1 = c.createRadialGradient(1250, 430, 40, 1250, 430, 760); g1.addColorStop(0, 'rgba(244,186,104,0.75)'); g1.addColorStop(0.6, 'rgba(240,206,140,0.35)'); g1.addColorStop(1, 'rgba(240,206,140,0)');
  c.fillStyle = g1; c.fillRect(0, 0, NTW, NTH);
  const g2 = c.createLinearGradient(0, 0, NTW, 0); g2.addColorStop(0, 'rgba(232,226,150,0.4)'); g2.addColorStop(0.5, 'rgba(0,0,0,0)'); g2.addColorStop(1, 'rgba(196,214,180,0.35)');
  c.fillStyle = g2; c.fillRect(0, 0, NTW, NTH);
  // fine background lines, like the printed micro pattern
  c.save(); c.strokeStyle = 'rgba(200,120,60,0.16)'; c.lineWidth = 1.2;
  for (let k = -NTH; k < NTW; k += 9) { c.beginPath(); for (let x = 0; x <= NTH; x += 12) { const y = x, px = k + x + 4 * Math.sin(x / 30); if (x) c.lineTo(px, y); else c.moveTo(px, y); } c.stroke(); }
  c.restore();
}
// a band of interlaced wavy lines following a rounded rectangle
function guillocheFrame(c, inset, band, lines, waves, lw) {
  const x0 = inset, y0 = inset, w = NTW - 2 * inset, h = NTH - 2 * inset, P = 2 * (w + h);
  const at = (t, off) => { // point on the rect perimeter, pushed inward by off
    let d = t * P, x, y, nx, ny;
    if (d < w) { x = x0 + d; y = y0; nx = 0; ny = 1; } else if ((d -= w) < h) { x = x0 + w; y = y0 + d; nx = -1; ny = 0; } else if ((d -= h) < w) { x = x0 + w - d; y = y0 + h; nx = 0; ny = -1; } else { d -= w; x = x0; y = y0 + h - d; nx = 1; ny = 0; }
    return [x + nx * off, y + ny * off];
  };
  c.lineWidth = lw;
  for (let l = 0; l < lines; l++) {
    const ph = (l / lines) * Math.PI * 2;
    c.beginPath();
    for (let i = 0; i <= 1600; i++) { const t = i / 1600, off = band / 2 + band / 2 * Math.sin(t * waves * Math.PI * 2 + ph); const [x, y] = at(t, off); if (i) c.lineTo(x, y); else c.moveTo(x, y); }
    c.closePath(); c.stroke();
  }
}
function rosette(c, cx, cy, r, n, lw) {
  c.lineWidth = lw;
  for (let l = 0; l < n; l++) { c.beginPath(); for (let i = 0; i <= 360; i++) { const a = i / 360 * Math.PI * 2, rr = r * (0.62 + 0.18 * Math.sin(12 * a + l * 0.5) + 0.12 * Math.cos(5 * a - l)); const x = cx + rr * Math.cos(a), y = cy + rr * Math.sin(a); if (i) c.lineTo(x, y); else c.moveTo(x, y); } c.stroke(); }
}
function hatchInside(c, path, spacing, lw, wobble = 0) {
  c.save(); c.clip(path); c.lineWidth = lw;
  for (let y = 0; y < NTH; y += spacing) { c.beginPath(); for (let x = 0; x <= NTW; x += 16) { const yy = y + wobble * Math.sin(x / 40 + y / 17); if (x) c.lineTo(x, yy); else c.moveTo(x, yy); } c.stroke(); }
  c.restore();
}
function text(c, s, x, y, font, align = 'center', track = 0) {
  c.font = font; c.textBaseline = 'alphabetic';
  if (!track) { c.textAlign = align; c.fillText(s, x, y); return; }
  c.textAlign = 'left'; let w = 0; for (const ch of s) w += c.measureText(ch).width + track; w -= track;
  let px = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
  for (const ch of s) { c.fillText(ch, px, y); px += c.measureText(ch).width + track; }
}

function paintDummy(back = false) {
  const L = new Layers4(NTW, NTH, PAPER);
  wash(L.c);
  const ink = (fn, col = INK, h = 146) => L.paint(fn, { c: col, h, o: rgb(0, 150, 0) });
  // outer border and the engraved frame band
  ink((c) => { c.lineWidth = 4; c.strokeRect(34, 34, NTW - 68, NTH - 68); });
  ink((c) => guillocheFrame(c, 44, 56, 7, 140, 1.6), INK2, 140);
  ink((c) => { c.lineWidth = 2.5; c.strokeRect(104, 104, NTW - 208, NTH - 208); });
  // corner 10s
  const corner = (x, y, al) => ink((c) => text(c, '10', x, y, SERIF(700, 104), al));
  corner(150, 230, 'left'); corner(NTW - 150, 230, 'right'); corner(150, NTH - 150, 'left');
  if (!back) {
    ink((c) => text(c, 'BANK OF PROSPERITY', 1220, 205, SERIF(600, 70), 'center', 6));
    ink((c) => text(c, 'SPECIMEN  ·  PROP NOTE  ·  NOT LEGAL TENDER', 1220, 250, SERIF(500, 26), 'center', 3), INK2, 138);
    // portrait frame: an engraved oval with a generic bust, all hatching
    const cx = 700, cy = 452, rx = 205, ry = 262;
    ink((c) => { rosette(c, cx, cy - 2, 330, 4, 1.2); }, 'rgba(60,80,66,0.5)', 136);
    ink((c) => { c.fillStyle = 'rgba(244,236,214,0.92)'; c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, 0, 7); c.fill(); }, null, null);
    L.paint((c) => { c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, 0, 7); c.fillStyle = 'rgba(244,236,214,0.92)'; c.fill(); }, { c: 'rgba(244,236,214,0.92)' });
    const oval = new Path2D(); oval.ellipse(cx, cy, rx, ry, 0, 0, 7);
    ink((c) => hatchInside(c, oval, 7, 1.1, 1.5), 'rgba(60,80,66,0.55)', 134);
    const bust = new Path2D();
    bust.ellipse(cx, cy - 70, 78, 98, 0, 0, 7);
    bust.moveTo(cx - 40, cy + 10); bust.lineTo(cx - 34, cy + 64); bust.bezierCurveTo(cx - 150, cy + 90, cx - 190, cy + 170, cx - 200, cy + 262); bust.lineTo(cx + 200, cy + 262); bust.bezierCurveTo(cx + 190, cy + 170, cx + 150, cy + 90, cx + 34, cy + 64); bust.lineTo(cx + 40, cy + 10); bust.closePath();
    const inOval = (fn) => (c) => { c.save(); c.clip(oval); fn(c); c.restore(); };
    ink(inOval((c) => { c.fillStyle = 'rgba(244,236,214,1)'; c.fill(bust); }), 'rgba(244,236,214,1)', 128);
    ink(inOval((c) => hatchInside(c, bust, 4.2, 1.6, 0.8)), INK, 150);
    ink((c) => { c.lineWidth = 5; c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, 0, 7); c.stroke(); c.lineWidth = 2; c.beginPath(); c.ellipse(cx, cy, rx + 14, ry + 14, 0, 0, 7); c.stroke(); });
    // security thread: a dark vertical line with tiny text
    ink((c) => { c.fillRect(392, 104, 7, NTH - 208); }, 'rgba(40,40,46,0.55)', 134);
    // watermark window: a paler oval
    L.paint((c) => { c.save(); c.filter = 'blur(14px)'; c.fillStyle = 'rgba(250,246,232,0.5)'; c.beginPath(); c.ellipse(1660, 420, 150, 205, 0, 0, 7); c.fill(); c.restore(); }, { c: 'x' });
    // green seal, red "serials"
    ink((c) => rosette(c, 1370, 600, 95, 6, 1.6), GREEN, 142);
    ink((c) => text(c, '10', 1370, 625, SERIF(700, 64)), GREEN, 146);
    ink((c) => text(c, 'NLT 2027 PROP', 300, 330, SERIF(600, 40), 'left', 2), RED, 142);
    ink((c) => text(c, 'NLT 2027 PROP', NTW - 150, 330, SERIF(600, 40), 'right', 2), RED, 142);
    ink((c) => text(c, 'TEN', 1080, NTH - 150, SERIF(700, 96), 'center', 14));
    // the big colour-shifting 10: copper ink that turns green at an angle (iridescence mask in R)
    L.paint((c) => text(c, '10', NTW - 190, NTH - 140, SERIF(700, 300), 'right'), { c: rgb(168, 104, 58), o: rgb(255, 70, 160), h: 162 });
  } else {
    ink((c) => text(c, 'BANK OF PROSPERITY', NTW / 2, 205, SERIF(600, 70), 'center', 6), GREEN, 146);
    // a pavilion vignette, all line work
    const cx = NTW / 2, by = 640;
    ink((c) => {
      c.lineWidth = 2;
      for (let i = 0; i < 5; i++) { c.strokeRect(cx - 360 + i * 10, by + i * 14, 720 - i * 20, 14); }        // steps
      for (let i = -3; i <= 3; i++) { c.fillRect(cx + i * 92 - 9, by - 210, 18, 210); }                         // columns
      c.lineWidth = 3; c.beginPath(); c.moveTo(cx - 430, by - 200); c.quadraticCurveTo(cx - 300, by - 236, cx, by - 300); c.quadraticCurveTo(cx + 300, by - 236, cx + 430, by - 200); c.stroke(); // roof
      for (let k = 0; k < 18; k++) { c.beginPath(); c.moveTo(cx - 420 + k * 8, by - 202 - k * 4.2); c.quadraticCurveTo(cx - 290, by - 240 - k * 3, cx, by - 300 - k * 1.4); c.quadraticCurveTo(cx + 290, by - 240 - k * 3, cx + 420 - k * 8, by - 202 - k * 4.2); c.lineWidth = 1.1; c.stroke(); }
      c.beginPath(); c.moveTo(cx - 380, by - 214); c.lineTo(cx + 380, by - 214); c.lineWidth = 4; c.stroke();
    }, GREEN, 146);
    const sky = new Path2D(); sky.rect(cx - 470, 270, 940, by - 290);
    ink((c) => hatchInside(c, sky, 9, 0.9, 2), 'rgba(38,104,70,0.35)', 134);
    ink((c) => text(c, 'TEN', cx, NTH - 140, SERIF(700, 110), 'center', 18), GREEN, 148);
    ink((c) => text(c, 'SPECIMEN  ·  PROP NOTE  ·  NOT LEGAL TENDER', cx, NTH - 118 + 50, SERIF(500, 24), 'center', 3), INK2, 138);
    ink((c) => text(c, '10', NTW - 150, NTH - 150, SERIF(700, 104), 'right'), GREEN, 146);
  }
  grain(L.ht, NTW, NTH, 0.3, 'paper', 1.2);
  grain(L.c, NTW, NTH, 0.05, 'paper', 1.2);
  return L.maps(3.5);
}

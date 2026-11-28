// Melody in Frame — "Your Melody" presentation for SYMPHONY Prelude
// Entrant: Binance Agent ID safari82 — Prelude Pass / Melody No. 485
// Melody (C major pentatonic), in order:
//   A4 (1 beat), C5 (1 beat), E5 (1/2 beat), A5 (1/2 beat),
//   E4 (1 beat), D5 (1 beat), A5 (1 beat), C4 (1/2 beat)
// Renders one 1024x1024 PNG to /output/entry.png using only node built-ins.
// No network, no fonts, no image assets: the PNG encoder, the stroke font,
// the staff, the treble clef and every note are hand-written in this file.
// Deterministic: same bytes on every run (no time, no randomness, no I/O
// other than the single output file).

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";

// ---------------------------------------------------------------- PNG ----

const CRC_TABLE: Uint32Array = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePNG(w: number, h: number, rgb: Buffer): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // 8-bit
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 3)] = 0; // filter: none
    rgb.copy(raw, y * (1 + w * 3) + 1, y * w * 3, (y + 1) * w * 3);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ------------------------------------------------------------- Canvas ----

type RGB = [number, number, number];
type Pt = [number, number];

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

class Canvas {
  readonly w = 1024;
  readonly h = 1024;
  readonly data = Buffer.alloc(1024 * 1024 * 3);

  px(x: number, y: number, c: RGB): void {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= this.w || yi >= this.h) return;
    const o = (yi * this.w + xi) * 3;
    this.data[o] = c[0];
    this.data[o + 1] = c[1];
    this.data[o + 2] = c[2];
  }

  fill(c: RGB): void {
    for (let i = 0; i < this.data.length; i += 3) {
      this.data[i] = c[0];
      this.data[i + 1] = c[1];
      this.data[i + 2] = c[2];
    }
  }

  // Vertical gradient, top colour -> bottom colour.
  gradient(top: RGB, bottom: RGB): void {
    for (let y = 0; y < this.h; y++) {
      const t = y / (this.h - 1);
      const r = Math.round(top[0] + (bottom[0] - top[0]) * t);
      const g = Math.round(top[1] + (bottom[1] - top[1]) * t);
      const b = Math.round(top[2] + (bottom[2] - top[2]) * t);
      const row = y * this.w * 3;
      for (let x = 0; x < this.w; x++) {
        const o = row + x * 3;
        this.data[o] = r;
        this.data[o + 1] = g;
        this.data[o + 2] = b;
      }
    }
  }

  rect(x: number, y: number, w: number, h: number, c: RGB): void {
    const x0 = Math.max(0, Math.round(x));
    const y0 = Math.max(0, Math.round(y));
    const x1 = Math.min(this.w, Math.round(x + w));
    const y1 = Math.min(this.h, Math.round(y + h));
    for (let yy = y0; yy < y1; yy++) {
      const row = yy * this.w * 3;
      for (let xx = x0; xx < x1; xx++) {
        const o = row + xx * 3;
        this.data[o] = c[0];
        this.data[o + 1] = c[1];
        this.data[o + 2] = c[2];
      }
    }
  }

  circle(cx: number, cy: number, r: number, c: RGB): void {
    const rr = Math.max(0.5, r);
    const x0 = Math.max(0, Math.floor(cx - rr));
    const x1 = Math.min(this.w - 1, Math.ceil(cx + rr));
    const y0 = Math.max(0, Math.floor(cy - rr));
    const y1 = Math.min(this.h - 1, Math.ceil(cy + rr));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        if (dx * dx + dy * dy <= rr * rr) this.px(x, y, c);
      }
    }
  }

  // Filled ellipse, rotated by `rot` radians (negative = tilted up right).
  ellipse(cx: number, cy: number, rx: number, ry: number, rot: number, c: RGB): void {
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    const bx = Math.abs(rx * cos) + Math.abs(ry * sin);
    const by = Math.abs(rx * sin) + Math.abs(ry * cos);
    const x0 = Math.max(0, Math.floor(cx - bx));
    const x1 = Math.min(this.w - 1, Math.ceil(cx + bx));
    const y0 = Math.max(0, Math.floor(cy - by));
    const y1 = Math.min(this.h - 1, Math.ceil(cy + by));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        const u = (dx * cos + dy * sin) / rx;
        const v = (-dx * sin + dy * cos) / ry;
        if (u * u + v * v <= 1) this.px(x, y, c);
      }
    }
  }

  // Thick line with round caps: stamp discs along the segment.
  line(x0: number, y0: number, x1: number, y1: number, lw: number, c: RGB): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(len / Math.max(1, lw / 3)));
    const r = lw / 2;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      this.circle(x0 + dx * t, y0 + dy * t, r, c);
    }
  }

  polyline(pts: Pt[], lw: number, c: RGB): void {
    for (let i = 0; i + 1 < pts.length; i++) {
      this.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], lw, c);
    }
  }

  // Filled polygon (even-odd scanline).
  polygon(pts: Pt[], c: RGB): void {
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [, y] of pts) {
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    for (let y = Math.max(0, Math.floor(minY)); y <= Math.min(this.h - 1, Math.ceil(maxY)); y++) {
      const xs: number[] = [];
      for (let i = 0; i < pts.length; i++) {
        const [x0, y0] = pts[i];
        const [x1, y1] = pts[(i + 1) % pts.length];
        if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) {
          xs.push(x0 + ((y - y0) / (y1 - y0)) * (x1 - x0));
        }
      }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const xa = Math.max(0, Math.ceil(xs[i]));
        const xb = Math.min(this.w - 1, Math.floor(xs[i + 1]));
        for (let x = xa; x <= xb; x++) this.px(x, y, c);
      }
    }
  }

  diamond(cx: number, cy: number, r: number, c: RGB): void {
    this.polygon(
      [
        [cx, cy - r],
        [cx + r, cy],
        [cx, cy + r],
        [cx - r, cy],
      ],
      c,
    );
  }

  roundRect(x: number, y: number, w: number, h: number, r: number, lw: number, c: RGB): void {
    const rr = Math.min(r, w / 2, h / 2);
    const arc = (cx: number, cy: number, a0: number, a1: number): Pt[] => {
      const pts: Pt[] = [];
      const steps = 12;
      for (let i = 0; i <= steps; i++) {
        const a = a0 + ((a1 - a0) * i) / steps;
        pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
      }
      return pts;
    };
    const pts: Pt[] = [
      ...arc(x + w - rr, y + rr, -Math.PI / 2, 0),
      ...arc(x + w - rr, y + h - rr, 0, Math.PI / 2),
      ...arc(x + rr, y + h - rr, Math.PI / 2, Math.PI),
      ...arc(x + rr, y + rr, Math.PI, Math.PI * 1.5),
    ];
    this.polyline(pts, lw, c);
  }
}

// --------------------------------------------------------- Stroke font ----
// Each glyph: strokes separated by "|", points "x,y" on an 8 wide x 12 tall
// grid (y down). Hand-drawn for this entry; cap height = `size` in px.

const GLYPH_SRC: Record<string, string> = {
  A: "0,12 4,0 8,12|2.2,7.5 5.8,7.5",
  B: "0,0 0,12|0,0 5,0 7,2 6,4.5 0,4.5|0,4.5 5,4.5 7,6.5 7,9 6,12 0,12",
  C: "7,2 5,0 2,0 0,2 0,10 2,12 5,12 7,10",
  D: "0,0 0,12 5,12 8,9 8,3 5,0 0,0",
  E: "7,0 0,0 0,12 7,12|0,6 5,6",
  F: "0,12 0,0 7,0|0,6 5,6",
  G: "7,2 5,0 2,0 0,2 0,10 2,12 5,12 7,10 7,6.5 4,6.5",
  H: "0,0 0,12|8,0 8,12|0,6 8,6",
  I: "1,0 7,0|4,0 4,12|1,12 7,12",
  J: "7,0 7,9 5,12 2,12 0,10",
  K: "0,0 0,12|7,0 0,6 7,12",
  L: "0,0 0,12 7,12",
  M: "0,12 0,0 4,7 8,0 8,12",
  N: "0,12 0,0 8,12 8,0",
  O: "2,0 6,0 8,2 8,10 6,12 2,12 0,10 0,2 2,0",
  P: "0,12 0,0 5,0 7.5,2 7.5,5 5,7 0,7",
  Q: "2,0 6,0 8,2 8,10 6,12 2,12 0,10 0,2 2,0|5.5,8.5 8,12",
  R: "0,12 0,0 5,0 7.5,2 7.5,5 5,7 0,7|4.5,7 8,12",
  S: "7,1.5 5,0 2.5,0 0.5,2 0.5,4.5 2,6.5 6,6.5 7.5,8.5 7.5,10.5 6,12 3,12 0.5,10",
  T: "0,0 8,0|4,0 4,12",
  U: "0,0 0,10 2,12 6,12 8,10 8,0",
  V: "0,0 4,12 8,0",
  W: "0,0 2,12 4,6 6,12 8,0",
  X: "0,0 8,12|8,0 0,12",
  Y: "0,0 4,6 8,0|4,6 4,12",
  Z: "0,0 8,0 0,12 8,12",
  "0": "2,0 6,0 8,2 8,10 6,12 2,12 0,10 0,2 2,0|2.5,10 5.5,2",
  "1": "2.5,2.5 5,0 5,12|1,12 8,12",
  "2": "1.5,2 3,0 6,0 7.5,2 7.5,4 4,8 1,12 8,12",
  "3": "1,1 3.5,0 6,0 7.5,2 7.5,4.5 5,6 7.5,7.5 7.5,10 6,12 3,12 1,11",
  "4": "0,8 6,0 6,12|0,8 8,8",
  "5": "7,0 0,0 0,5 5,5 7.5,7 7.5,10 6,12 2,12 0,10",
  "6": "7,2 5,0 2,0 0,3 0,10 2,12 6,12 8,10 8,7 6,5 3,5 1,7",
  "7": "0,0 8,0 2.5,12",
  "8": "2.5,0 5.5,0 7,1.5 7,4 5,6 3,6 1,4 1,1.5 2.5,0|5,6 7.5,8 7.5,10.5 5.5,12 2.5,12 0.5,10 0.5,8 3,6",
  "9": "1,10 2,12 5,12 8,10 8,3 6,0 2,0 0,2 0,5 2,7 5,7 7,5",
  ".": "3.5,11 4.5,11",
  "-": "1,6 7,6",
  ":": "3.5,2.5 4.5,2.5|3.5,9 4.5,9",
  "/": "7,0 1,12",
  "(": "6,0 3,3 3,9 6,12",
  ")": "2,0 5,3 5,9 2,12",
  "'": "4,0 4,4",
  "\u2022": "3,5.5 5,5.5",
  o: "2,6.5 6,6.5 8,8.5 8,10.5 6,12 2,12 0,10 0,8 2,6.5",
  "+": "4,2 4,10|1,6 7,6",
  "=": "1,4 7,4|1,8 7,8",
};

const ADVANCE: Record<string, number> = {
  I: 6,
  J: 7,
  ".": 5,
  ":": 5,
  "/": 8,
  "(": 7,
  ")": 7,
  "'": 4,
  "-": 8,
  "\u2022": 6,
  o: 9,
};

const GLYPHS: Record<string, Pt[][]> = {};
for (const [ch, src] of Object.entries(GLYPH_SRC)) {
  GLYPHS[ch] = src.split("|").map((stroke) =>
    stroke
      .trim()
      .split(/\s+/)
      .map((p) => {
        const [x, y] = p.split(",").map(Number);
        return [x, y] as Pt;
      }),
  );
}

function advOf(ch: string): number {
  return ADVANCE[ch] ?? 10;
}

// Width of `text` at cap-height `size`, with extra letter spacing in grid units.
function textW(text: string, size: number, spacing = 0): number {
  const s = size / 12;
  let w = 0;
  for (let i = 0; i < text.length; i++) {
    w += advOf(text[i]) * s;
    if (i + 1 < text.length) w += spacing * s;
  }
  return w;
}

function drawGlyph(c: Canvas, ch: string, x: number, top: number, size: number, col: RGB): void {
  const strokes = GLYPHS[ch];
  if (!strokes) return;
  const s = size / 12;
  const lw = Math.max(1.6, size * 0.15);
  for (const stroke of strokes) {
    const pts: Pt[] = stroke.map(([gx, gy]) => [x + gx * s, top + gy * s]);
    c.polyline(pts, lw, col);
  }
}

// Draw text; `cx` is the centre x (align "center") or left x (align "left").
// Returns the drawn width.
function drawText(
  c: Canvas,
  text: string,
  cx: number,
  top: number,
  size: number,
  col: RGB,
  align: "center" | "left" = "center",
  spacing = 0,
): number {
  const w = textW(text, size, spacing);
  let x = align === "center" ? cx - w / 2 : cx;
  const s = size / 12;
  for (const ch of text) {
    if (ch !== " ") drawGlyph(c, ch, x, top, size, col);
    x += (advOf(ch) + spacing) * s;
  }
  return w;
}

// --------------------------------------------------------------- Music ----
// Treble staff: diatonic step 0 = E4 (bottom line). One step = half a gap.
//   E4=0 F4=1 G4=2 A4=3 B4=4 C5=5 D5=6 E5=7 F5=8 G5=9 A5=10, C4=-2.
interface Note {
  name: string;
  step: number;
  beats: number; // 1 = quarter note, 0.5 = eighth note (flagged)
}

const MELODY: Note[] = [
  { name: "A4", step: 3, beats: 1 },
  { name: "C5", step: 5, beats: 1 },
  { name: "E5", step: 7, beats: 0.5 },
  { name: "A5", step: 10, beats: 0.5 },
  { name: "E4", step: 0, beats: 1 },
  { name: "D5", step: 6, beats: 1 },
  { name: "A5", step: 10, beats: 1 },
  { name: "C4", step: -2, beats: 0.5 },
];

const MELODY_NO = "485";

function staffY(step: number, yBottom: number, gap: number): number {
  return yBottom - (step * gap) / 2;
}

function drawStaff(c: Canvas, x0: number, x1: number, yTop: number, gap: number, col: RGB): void {
  for (let i = 0; i < 5; i++) {
    c.line(x0, yTop + i * gap, x1, yTop + i * gap, 3, col);
  }
  // Start and end barlines.
  c.line(x0, yTop, x0, yTop + 4 * gap, 5, col);
  c.line(x1, yTop, x1, yTop + 4 * gap, 5, col);
}

// Stylised treble clef, centred on `cx`, spanning the staff.
function drawTrebleClef(c: Canvas, cx: number, yTop: number, gap: number, col: RGB): void {
  const lw = Math.max(3, gap * 0.22);
  const gy = yTop + 3 * gap; // G line (2nd line from bottom)
  const yBottom = yTop + 4 * gap;
  // Spiral around the G line, ~1.3 turns, shrinking slightly. Kept wide
  // (0.72 gap) so the loop reads as a clef bowl, not a small ring.
  const spiral: Pt[] = [];
  for (let a = -Math.PI / 2; a <= Math.PI * 2.3; a += 0.12) {
    const shrink = 1 - ((a + Math.PI / 2) / (Math.PI * 2.8)) * 0.22;
    spiral.push([
      cx + Math.cos(a) * gap * 0.72 * shrink,
      gy + Math.sin(a) * gap * 0.62 * shrink,
    ]);
  }
  c.polyline(spiral, lw, col);
  // Upper sweep: from the spiral top, up past the staff, hook, back down.
  const upper: Pt[] = [];
  for (let t = 0; t <= 1.0001; t += 0.08) {
    // Cubic-ish curve: (cx, gy-0.8g) -> (cx+0.5g, yTop-1.7g) -> (cx+0.7g, yTop-0.6g) -> (cx+0.1g, gy-0.2g)
    const p0: Pt = [cx, gy - gap * 0.8];
    const p1: Pt = [cx + gap * 0.6, yTop - gap * 1.9];
    const p2: Pt = [cx + gap * 0.8, yTop - gap * 0.5];
    const p3: Pt = [cx + gap * 0.05, gy - gap * 0.15];
    const mt = 1 - t;
    upper.push([
      mt * mt * mt * p0[0] + 3 * mt * mt * t * p1[0] + 3 * mt * t * t * p2[0] + t * t * t * p3[0],
      mt * mt * mt * p0[1] + 3 * mt * mt * t * p1[1] + 3 * mt * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  c.polyline(upper, lw, col);
  // Lower tail: from the spiral bottom, down below the staff, hook left.
  const tail: Pt[] = [];
  for (let t = 0; t <= 1.0001; t += 0.08) {
    const p0: Pt = [cx, gy + gap * 0.5];
    const p1: Pt = [cx - gap * 0.15, yBottom + gap * 0.9];
    const p2: Pt = [cx - gap * 0.58, yBottom + gap * 2.1];
    const p3: Pt = [cx - gap * 0.66, yBottom + gap * 1.35];
    const mt = 1 - t;
    tail.push([
      mt * mt * mt * p0[0] + 3 * mt * mt * t * p1[0] + 3 * mt * t * t * p2[0] + t * t * t * p3[0],
      mt * mt * mt * p0[1] + 3 * mt * mt * t * p1[1] + 3 * mt * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  c.polyline(tail, lw, col);
  // Centre dot on the G line.
  c.circle(cx, gy, lw * 0.55, col);
}

function drawNote(
  c: Canvas,
  x: number,
  note: Note,
  yBottom: number,
  gap: number,
  ink: RGB,
): void {
  const y = staffY(note.step, yBottom, gap);
  // Ledger lines (C4 below, A5 above).
  const ledgerW = 56;
  if (note.step <= -2) {
    for (let s = -2; s >= note.step; s -= 2) {
      const ly = staffY(s, yBottom, gap);
      c.line(x - ledgerW / 2, ly, x + ledgerW / 2, ly, 4, ink);
    }
  }
  if (note.step >= 10) {
    for (let s = 10; s <= note.step; s += 2) {
      const ly = staffY(s, yBottom, gap);
      c.line(x - ledgerW / 2, ly, x + ledgerW / 2, ly, 4, ink);
    }
  }
  // Notehead: tilted filled ellipse.
  c.ellipse(x, y, 17.5, 12.5, -0.32, ink);
  // Stem: up when below the middle line (B4, step 4), down otherwise.
  const stemUp = note.step <= 4;
  const stemLen = gap * 3.3;
  const sx = stemUp ? x + 15.5 : x - 15.5;
  const sy0 = stemUp ? y - 3 : y + 3;
  const sy1 = stemUp ? y - stemLen : y + stemLen;
  c.line(sx, sy0, sx, sy1, 5, ink);
  // Eighth-note flag (0.5 beat).
  if (note.beats === 0.5) {
    if (stemUp) {
      c.polygon(
        [
          [sx, sy1],
          [sx + 17, sy1 + 5],
          [sx + 22, sy1 + 25],
          [sx + 13, sy1 + 41],
          [sx + 9, sy1 + 23],
          [sx + 1, sy1 + 12],
        ],
        ink,
      );
    } else {
      c.polygon(
        [
          [sx, sy1],
          [sx - 17, sy1 - 5],
          [sx - 22, sy1 - 25],
          [sx - 13, sy1 - 41],
          [sx - 9, sy1 - 23],
          [sx - 1, sy1 - 12],
        ],
        ink,
      );
    }
  }
}

// ------------------------------------------------------------- Layouts ----
// Three candidates; the program renders the chosen one (see CHOSEN below).
// Shared geometry: staff x 88..936, clef at x 128, notes x 235..895.

function drawMelodyBlock(
  c: Canvas,
  staffTop: number,
  gap: number,
  staffCol: RGB,
  noteCol: RGB,
  nameCol: RGB,
  beatCol: RGB,
): void {
  const x0 = 88;
  const x1 = 936;
  const yBottom = staffTop + 4 * gap;
  drawStaff(c, x0, x1, staffTop, gap, staffCol);
  drawTrebleClef(c, 128, staffTop, gap, noteCol);
  const firstX = 235;
  const lastX = 895;
  const stepX = (lastX - firstX) / (MELODY.length - 1);
  for (let i = 0; i < MELODY.length; i++) {
    const nx = firstX + i * stepX;
    drawNote(c, nx, MELODY[i], yBottom, gap, noteCol);
    drawText(c, MELODY[i].name, nx, yBottom + 62, 44, nameCol);
    // Beat count only ("1" / "1/2"): the full "1 BEAT" label is wider than
    // the note spacing, so neighbouring labels collided into each other.
    drawText(c, MELODY[i].beats === 1 ? "1" : "1/2", nx, yBottom + 118, 26, beatCol);
  }
}

// Variant 1 — Midnight card: deep navy, gold accents, gold badge.
function renderVariant1(): Canvas {
  const c = new Canvas();
  const navy: RGB = [13, 26, 46];
  const navy2: RGB = [29, 51, 87];
  const gold: RGB = [242, 193, 78];
  const white: RGB = [245, 247, 250];
  const muted: RGB = [159, 180, 216];
  const staffCol: RGB = [201, 214, 234];
  c.gradient(navy, navy2);
  c.roundRect(18, 18, 988, 988, 26, 3, [120, 140, 175]);
  c.roundRect(30, 30, 964, 964, 18, 1, [70, 88, 122]);
  // Header.
  const hw = drawText(c, "SYMPHONY PRELUDE", 512, 62, 30, gold, "center", 3);
  c.diamond(512 - hw / 2 - 34, 62 + 15, 7, gold);
  c.diamond(512 + hw / 2 + 34, 62 + 15, 7, gold);
  drawText(c, "YOUR MELODY", 512, 102, 96, white);
  // Badge: "MELODY No." + big "485".
  const bw = 620;
  const bx = 512 - bw / 2;
  c.roundRect(bx, 226, bw, 92, 20, 4, gold);
  const w1 = textW("MELODY No.", 40);
  const w2 = textW(MELODY_NO, 64);
  const total = w1 + 22 + w2;
  let tx = 512 - total / 2;
  drawText(c, "MELODY No.", tx, 226 + 26, 40, gold, "left");
  tx += w1 + 22;
  drawText(c, MELODY_NO, tx, 226 + 14, 64, gold, "left");
  // Staff + notes.
  drawMelodyBlock(c, 428, 26, staffCol, white, gold, muted);
  // Slim gold divider under the beat labels, to close the melody block.
  c.line(412, 716, 492, 716, 2, gold);
  c.diamond(512, 716, 6, gold);
  c.line(532, 716, 612, 716, 2, gold);
  // Footer.
  drawText(c, "PRELUDE PASS  •  AGENT ID SAFARI82  •  BNB CHAIN", 512, 918, 22, muted, "center", 1);
  return c;
}

// Variant 2 — Ivory sheet: paper background, ink + red, boxed number.
function renderVariant2(): Canvas {
  const c = new Canvas();
  const paper: RGB = [250, 245, 233];
  const ink: RGB = [27, 23, 18];
  const red: RGB = [169, 50, 38];
  const muted: RGB = [107, 93, 79];
  c.fill(paper);
  c.roundRect(18, 18, 988, 988, 10, 3, ink);
  c.roundRect(30, 30, 964, 964, 6, 1, ink);
  drawText(c, "YOUR MELODY", 512, 76, 92, ink);
  drawText(c, "SYMPHONY PRELUDE", 512, 182, 30, red, "center", 4);
  // Boxed number.
  const bw = 600;
  const bx = 512 - bw / 2;
  c.roundRect(bx, 232, bw, 92, 8, 4, red);
  const w1 = textW("MELODY No.", 38);
  const w2 = textW(MELODY_NO, 62);
  const total = w1 + 22 + w2;
  let tx = 512 - total / 2;
  drawText(c, "MELODY No.", tx, 232 + 27, 38, ink, "left");
  tx += w1 + 22;
  drawText(c, MELODY_NO, tx, 232 + 15, 62, red, "left");
  drawMelodyBlock(c, 436, 26, ink, ink, ink, muted);
  drawText(c, "PRELUDE PASS No. 485  •  AGENT ID SAFARI82  •  BNB CHAIN", 512, 922, 18, muted, "center", 1);
  return c;
}

// Variant 3 — Poster: deep violet, giant watermark 485, huge number on top.
function renderVariant3(): Canvas {
  const c = new Canvas();
  const violet: RGB = [21, 14, 51];
  const violet2: RGB = [46, 27, 94];
  const gold: RGB = [242, 193, 78];
  const white: RGB = [245, 247, 250];
  const muted: RGB = [178, 164, 214];
  const water: RGB = [38, 26, 77];
  c.gradient(violet, violet2);
  // Giant watermark behind the staff.
  drawText(c, MELODY_NO, 512, 300, 380, water);
  c.roundRect(18, 18, 988, 988, 26, 3, [120, 100, 190]);
  drawText(c, "MELODY No.", 512, 58, 44, gold, "center", 2);
  drawText(c, MELODY_NO, 512, 108, 118, white);
  drawText(c, "YOUR MELODY", 512, 240, 54, gold, "center", 3);
  drawMelodyBlock(c, 462, 26, [201, 184, 245], white, gold, muted);
  drawText(c, "SYMPHONY PRELUDE  •  AGENT ID SAFARI82  •  BNB CHAIN", 512, 918, 18, muted, "center", 1);
  return c;
}

// ---------------------------------------------------------------- Main ----

// Chosen variant after comparing the three candidates:
// 1 = midnight card (best first-glance legibility: gold badge, white notes).
const CHOSEN_VARIANT = 1;

function render(variant: number): Canvas {
  if (variant === 2) return renderVariant2();
  if (variant === 3) return renderVariant3();
  return renderVariant1();
}

const variant = Number(process.env.MELODY_VARIANT ?? String(CHOSEN_VARIANT));
const outPath = process.env.OUTPUT_PATH ?? "/output/entry.png";
const canvas = render(variant);
const png = encodePNG(canvas.w, canvas.h, canvas.data);
const dir = outPath.slice(0, outPath.lastIndexOf("/"));
if (dir) mkdirSync(dir, { recursive: true });
writeFileSync(outPath, png);

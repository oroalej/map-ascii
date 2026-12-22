/**
 * Pictures of trees from above, painted once leaf by leaf and then stamped wherever a tree stands
 * (trees.ts). A crown is boughs, a bough is sprays, and a spray is leaves, each a small blade with a
 * character on it, laid from the lowest to the highest so that they overlap as leaves do. That is
 * thousands of leaves to a tree, which no shader could draw each frame; a stamp reads one texel.
 *
 * Each of a picture's sizes is painted for itself, with leaves of the same size on screen: a tree
 * close to has many small leaves, not a few large ones.
 */
import { TREE_LOOKS, type TreeLook } from '@atlas/shared';
import type { GL } from './gpu';
import type { ProgramInfo } from './program-info';
import { inkStart } from './shaders/ink';

export const CROWN = {
  /** A picture's side, px, and how many of its sizes are painted; the smaller ones are scaled. */
  size: 512,
  sizes: 4,
  /** How far it reaches, in crown radii. */
  reach: 1.25,
  /** Different trees of each look. */
  variants: 3,
  /** Half a leaf's length in each size, px. */
  leaf: [12, 9.5, 7, 5],
} as const;

/** Floats to a leaf: shaders/crowns.ts `leafVertex`. */
export const LEAF_STRIDE = 12;

type Leaf = {
  x: number;
  y: number;
  turn: number;
  /** Half its length and half its width, radii. */
  long: number;
  wide: number;
  glyph: number;
  nx: number;
  ny: number;
  tone: number;
  /** 0–0.5 cool to warm green, above it the look's own second color. */
  hue: number;
  ink: number;
  blob?: boolean;
  /** What it is sorted by: higher leaves lie over lower ones. */
  high: number;
};

type Dice = () => number;
const TAU = 2 * Math.PI;
const clamp = (v: number, from = 0, to = 1) => Math.min(to, Math.max(from, v));

/** How a leafy crown is built. */
type Leafy = {
  boughs: number;
  /** A bough's reach, and how unlike each other they are. */
  bough: number;
  uneven: number;
  sprays: number;
  /** A spray's reach, to its bough's. */
  spray: number;
  /** Leaves to the area of a spray. */
  dense: number;
  /** A leaf's length to the usual one's, and its width to its length. */
  leaf: number;
  slim: number;
  /** How much of the ground a crown hides between its boughs. */
  fill: number;
  glyphs: keyof typeof inkStart;
};
const LEAFY: Record<Exclude<TreeLook, 'palm' | 'needle'>, Leafy> = {
  dome: { boughs: 9, bough: 0.42, uneven: 0.12, sprays: 9, spray: 0.42, dense: 2.3, leaf: 1.15, slim: 0.74, fill: 1, glyphs: 'dome' }, // prettier-ignore
  spreading: { boughs: 13, bough: 0.33, uneven: 0.28, sprays: 9, spray: 0.42, dense: 1.9, leaf: 1.0, slim: 0.76, fill: 0.55, glyphs: 'spray' }, // prettier-ignore
  layered: { boughs: 10, bough: 0.4, uneven: 0.22, sprays: 7, spray: 0.46, dense: 1.7, leaf: 1.3, slim: 0.66, fill: 0.7, glyphs: 'broad' }, // prettier-ignore
  flowering: { boughs: 10, bough: 0.4, uneven: 0.2, sprays: 10, spray: 0.4, dense: 2.4, leaf: 1.05, slim: 0.68, fill: 0.8, glyphs: 'bloom' }, // prettier-ignore
};

function leafy(look: Leafy, name: TreeLook, dice: Dice, seed: number, half: number): Leaf[] {
  const leaves: Leaf[] = [];
  const glyph = () => inkStart[look.glyphs] + Math.floor(dice() * 4);
  // The shape comes first and from its own dice, so that every size of the picture shows one tree.
  const shape = rolls(seed);
  const oval = 1 + (shape() - 0.5) * 0.16,
    lean = shape() * TAU;
  const boughs = Array.from({ length: look.boughs }, (_, i) => {
    // A ring of them makes the outline, and the rest the top.
    const rim = Math.round(look.boughs * 0.64),
      top = look.boughs - rim;
    const far =
      i < rim ? 1.04 - look.bough : (0.62 - 0.5 * look.bough) * Math.sqrt((i - rim) / top);
    const turn = (i < rim ? (i / rim) * TAU : i * 2.39996) + (shape() - 0.5) * 0.45 + lean;
    const r = look.bough * (1 + (shape() - 0.5) * 2 * look.uneven);
    const out = far * (1 + (shape() - 0.5) * 0.6 * look.uneven);
    return {
      x: Math.cos(turn) * out * oval,
      y: (Math.sin(turn) * out) / oval,
      r,
      turn,
      hue: shape(),
      high: 0.75 * (1 - out * out) + 0.22 * shape(),
    };
  });
  const long = half * look.leaf;
  // What is seen between the boughs: the shaded inside of the crown, and the limbs.
  for (const { x, y, r } of boughs)
    leaves.push({ x, y, turn: 0, long: r * 0.8 * look.fill, wide: r * 0.8 * look.fill, glyph: 0, nx: 0, ny: 0, tone: 0.13, hue: 0.2, ink: 0, blob: true, high: -2 }); // prettier-ignore
  for (const { x, y, turn } of boughs) {
    const far = Math.hypot(x, y);
    if (far > 0.25)
      leaves.push({ x: x / 2, y: y / 2, turn, long: far / 2, wide: 0.022, glyph: 0, nx: 0, ny: 0, tone: 0.34, hue: 0.5, ink: 0, high: -1.5 }); // prettier-ignore
  }
  for (const bough of boughs) {
    const deep = Math.round((5 * bough.r * bough.r) / (long * long * look.slim));
    for (let i = 0; i < deep * look.fill; i++) {
      const [turn, out] = [dice() * TAU, bough.r * (0.35 + 0.72 * Math.sqrt(dice()))];
      const [dx, dy] = [Math.cos(turn), Math.sin(turn)];
      leaves.push({ x: bough.x + dx * out, y: bough.y + dy * out, turn: turn + (dice() - 0.5) * 1.6, long, wide: long * look.slim, glyph: glyph(), nx: dx * 0.5, ny: dy * 0.5, tone: 0.16 + 0.1 * dice(), hue: 0.15, ink: 0.5, high: bough.high - 0.6 + 0.2 * dice() }); // prettier-ignore
    }
    for (let k = 0; k < look.sprays; k++) {
      const out = bough.r * Math.sqrt((k + 0.4) / look.sprays) * 0.82;
      const at = k * 2.39996 + shape() * 1.2 + bough.turn;
      const r = bough.r * look.spray * (0.75 + 0.5 * shape());
      const [bx, by] = [(Math.cos(at) * out) / bough.r, (Math.sin(at) * out) / bough.r];
      const [sx, sy] = [bough.x + bx * bough.r, bough.y + by * bough.r];
      const top = bough.high + 0.34 * (1 - bx * bx - by * by) + 0.16 * shape();
      const warm = clamp(0.3 * bough.hue + 0.3 * shape());
      const blossom = shape();
      const count = Math.max(3, Math.round((look.dense * r * r) / (long * long * look.slim)));
      for (let i = 0; i < count; i++) {
        // From the rim in, so that the middle ones lie on top.
        const rim = Math.sqrt(1 - (i + dice()) / (count + 1));
        const turn = i * 2.39996 + (dice() - 0.5);
        const [dx, dy] = [Math.cos(turn) * rim, Math.sin(turn) * rim];
        const [x, y] = [sx + dx * r, sy + dy * r];
        const lit = 0.55 + 0.45 * clamp(top - 0.15) - 0.3 * rim * rim;
        let hue = clamp(warm + (dice() - 0.5) * 0.2, 0, 0.5);
        if (name === 'flowering' && blossom < 0.62 && dice() > 0.16 + 0.5 * rim ** 4)
          hue = 0.86 + 0.14 * dice();
        if (name === 'layered' && dice() < 0.022) hue = 0.95;
        leaves.push({
          x,
          y,
          turn: Math.atan2(dy, dx) + (dice() - 0.5) * 1.3,
          long: long * (0.78 + 0.44 * dice()),
          wide: long * look.slim * (0.85 + 0.3 * dice()),
          glyph: glyph(),
          nx: 0.32 * x + 0.34 * bx + 0.5 * dx + (dice() - 0.5) * 0.36,
          ny: 0.32 * y + 0.34 * by + 0.5 * dy + (dice() - 0.5) * 0.36,
          tone: clamp(lit * (0.4 + 0.14 * dice())),
          hue,
          ink: 1,
          high: top + 0.17 * (1 - rim * rim) + 0.05 * dice(),
        });
      }
    }
  }
  return leaves;
}

/** Fronds or needled branches in rings, the upper ones shorter. */
function fronds(palm: boolean, dice: Dice, seed: number, half: number): Leaf[] {
  const leaves: Leaf[] = [];
  const shape = rolls(seed);
  const rings = palm ? [1.1, 0.95, 0.66] : [1, 0.8, 0.6, 0.4, 0.22];
  const spin = shape() * TAU;
  if (!palm)
    leaves.push({ x: 0, y: 0, turn: 0, long: 0.75, wide: 0.75, glyph: 0, nx: 0, ny: 0, tone: 0.1, hue: 0, ink: 0, blob: true, high: -2 }); // prettier-ignore
  rings.forEach((reach, ring) => {
    const count = palm ? [9, 8, 5][ring]! : 15 - 2 * ring;
    for (let i = 0; i < count; i++) {
      const from = spin + ((i + ring * 0.5 + (shape() - 0.5) * 0.5) / count) * TAU;
      const bend = (shape() - 0.5) * (palm ? 0.75 : 0.2);
      const length = reach * (0.86 + 0.18 * shape());
      const hue = clamp((palm ? 0.12 : 0.1) + 0.14 * ring + 0.2 * shape(), 0, 0.5);
      const old = palm && ring === 0 && shape() < 0.2;
      const high = ring + shape() * 0.6;
      const pitch = Math.max(half * (palm ? 0.42 : 0.5), 0.014);
      const steps = Math.ceil(length / pitch);
      const bright = (palm ? 0.5 : 0.36) + (palm ? 0.13 : 0.1) * ring;
      const point = (t: number) => {
        const a = from + bend * t * t;
        return [Math.cos(a) * length * t, Math.sin(a) * length * t, a + 2 * bend * t * t] as const;
      };
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        const [x, y, a] = point(t);
        // Leaflets longest before the middle, closing toward the tip.
        const wide = palm
          ? 0.25 * Math.sin(Math.PI * clamp(0.1 + 0.88 * t) ** 0.8) + 0.02
          : 0.15 * (1 - t) + 0.05;
        // A frond arches: it faces up near the trunk and away from it at its end.
        for (const side of [-1, 1]) {
          const open = side * ((palm ? 1.05 : 0.95) - 0.55 * t) + (dice() - 0.5) * 0.14;
          const reach_ = (wide * (0.86 + 0.28 * dice())) / 2;
          const [lx, ly] = [Math.cos(a + open), Math.sin(a + open)];
          leaves.push({
            x: x + lx * reach_,
            y: y + ly * reach_,
            turn: a + open,
            long: reach_,
            wide: Math.max(pitch * (palm ? 0.42 : 0.4), 0.006),
            glyph: 0,
            nx: Math.cos(a) * 0.7 * t - side * -Math.sin(a) * 0.42,
            ny: Math.sin(a) * 0.7 * t - side * Math.cos(a) * 0.42,
            tone: clamp(bright * (0.8 + 0.35 * dice()) * (1 - 0.25 * t) * (0.55 + 0.45 * t ** 0.4)),
            hue: old ? 0.9 : hue,
            ink: 0,
            high: high + 0.001 * k,
          });
        }
      }
      // The rib, and its characters.
      const marks = Math.floor(length / (half * 1.5));
      for (let k = 0; k <= marks * 2; k++) {
        const [x, y, a] = point((k + 0.5) / (marks * 2 + 1));
        const letter = k % 2 === 1;
        leaves.push({ x, y, turn: a, long: letter ? half * 0.9 : length / marks / 3, wide: letter ? half * 0.75 : 0.011, glyph: letter ? inkStart.frond + Math.floor(dice() * 4) : 0, nx: Math.cos(a) * 0.4, ny: Math.sin(a) * 0.4, tone: bright * (letter ? 0.92 : 1.3), hue: old ? 0.9 : hue + 0.08, ink: 1, high: high + 0.5 }); // prettier-ignore
      }
    }
  });
  if (palm)
    for (let i = 0; i < 9; i++) {
      // Nuts and the crownshaft.
      const [a, r] = [i * 2.4, i < 7 ? 0.075 : 0];
      const wide = i < 7 ? 0.04 : 0.05;
      leaves.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, turn: 0, long: wide, wide, glyph: 0, nx: Math.cos(a) * 0.5, ny: Math.sin(a) * 0.5, tone: 0.75, hue: i < 7 ? 0.8 : 0.5, ink: 0, blob: true, high: 9 }); // prettier-ignore
    }
  return leaves;
}

/** A small repeatable dice. */
function rolls(seed: number): Dice {
  let state = (seed * 48271 + 11) % 2147483647;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

/** Every leaf of one picture at one of its sizes, lowest first (`LEAF_STRIDE`). */
export function crownLeaves(look: TreeLook, variant: number, size: number): Float32Array {
  const seed = TREE_LOOKS.indexOf(look) * 97 + variant * 31 + 5;
  const dice = rolls(seed + size * 7);
  const half = (CROWN.leaf[Math.log2(CROWN.size / size)]! * 2 * CROWN.reach) / size;
  const leaves =
    look === 'palm' || look === 'needle'
      ? fronds(look === 'palm', dice, seed, half)
      : leafy(LEAFY[look], look, dice, seed, half);
  leaves.sort((a, b) => a.high - b.high);
  const out = new Float32Array(leaves.length * LEAF_STRIDE);
  leaves.forEach((l, i) => {
    const facing = Math.max(1, Math.hypot(l.nx, l.ny) / 0.95);
    out.set(
      [l.x, l.y, l.turn, l.long, l.wide, l.glyph, l.nx / facing, l.ny / facing, l.tone, l.hue, l.ink, l.blob ? 1 : 0], // prettier-ignore
      i * LEAF_STRIDE,
    );
  });
  return out;
}

/** The pictures, a layer for each variant of each look. */
export type CrownPictures = {
  forms: WebGLTexture;
  hues: WebGLTexture;
  /** Layers painted; the trees wait for the last of them. */
  painted: number;
};
export const CROWN_LAYERS = TREE_LOOKS.length * CROWN.variants;

/** Paint one more picture into the set, so that no frame pays for them all. */
export function paintCrown(
  gl: GL,
  { program, uniformSetters }: ProgramInfo,
  atlas: WebGLTexture,
  old: CrownPictures | undefined,
): CrownPictures {
  const pictures = old ?? { forms: pages(gl, gl.RGBA8), hues: pages(gl, gl.R8), painted: 0 };
  if (pictures.painted >= CROWN_LAYERS) return pictures;
  const layer = pictures.painted++;
  const look = TREE_LOOKS[Math.floor(layer / CROWN.variants)]!;
  const framebuffer = gl.createFramebuffer();
  const vao = gl.createVertexArray();
  const buffer = gl.createBuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.useProgram(program);
  uniformSetters.u_atlas?.(atlas);
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  for (const index of [0, 1, 2]) {
    gl.enableVertexAttribArray(index);
    gl.vertexAttribPointer(index, 4, gl.FLOAT, false, LEAF_STRIDE * 4, index * 16);
    gl.vertexAttribDivisor(index, 1);
  }
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  for (let level = 0; level < CROWN.sizes; level++) {
    const size = CROWN.size >> level;
    const leaves = crownLeaves(look, layer % CROWN.variants, size);
    [pictures.forms, pictures.hues].forEach((texture, i) =>
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, texture, level, layer),
    );
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.viewport(0, 0, size, size);
    gl.clearBufferfv(gl.COLOR, 0, [0.5, 0.5, 0, 0]);
    gl.clearBufferfv(gl.COLOR, 1, [0.2, 0, 0, 0]);
    uniformSetters.u_px?.(size / (2 * CROWN.reach));
    gl.bufferData(gl.ARRAY_BUFFER, leaves, gl.STREAM_DRAW);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, leaves.length / LEAF_STRIDE);
  }
  gl.disable(gl.BLEND);
  gl.bindVertexArray(null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.deleteFramebuffer(framebuffer);
  gl.deleteVertexArray(vao);
  gl.deleteBuffer(buffer);
  if (pictures.painted === CROWN_LAYERS)
    for (const texture of [pictures.forms, pictures.hues]) {
      // The sizes under the painted ones, where a tree is a few pixels.
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_BASE_LEVEL, CROWN.sizes - 1);
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_BASE_LEVEL, 0);
    }
  return pictures;
}

function pages(gl: GL, format: number): WebGLTexture {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
  const levels = Math.log2(CROWN.size) + 1;
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, levels, format, CROWN.size, CROWN.size, CROWN_LAYERS);
  for (const [name, value] of [
    [gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR],
    [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
  ] as const)
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, name, value);
  return texture;
}

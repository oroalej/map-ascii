/**
 * The candles on a city's graves, from as far up as one sees the city to where each flame stands by
 * itself, and the graves they stand on, painted and with their flowers. What changes only with the view
 * and the hour is worked out once for each; between two pictures only flames move.
 */
import { sample } from '../../life/random';
import type { WindNow } from '../../life/wind';
import { clamp, mix, On, type Ink, type Stage } from '../../scenes/stage';
import type { Yard } from './ground';
import type { Hour } from './hours';

/** From where on each candle is drawn by itself, and a grave's flowers and paint, m a character. */
const LONE = 1.25,
  DRESSED = 2;
/** How many candles there are on a m² where they stand thick. */
const THICK = 0.42;
/** How far their light reaches, m, and how much of it goes so far: round a grave, a family, a yard. */
const REACH = [
  [1.7, 0.5],
  [6, 0.42],
  [24, 0.34],
] as const;
const MARGIN = REACH[2][0];

const EMBER: Ink = 0x8f3a0e,
  AMBER: Ink = 0xef8a26,
  GOLD: Ink = 0xffc35a,
  PALE: Ink = 0xfff3c4;
/** A flame's color by how bright it is, 0-1. */
export const flameInk = (v: number) =>
  v < 0.45 ? mix(EMBER, AMBER, v / 0.45) : v < 0.75 ? mix(AMBER, GOLD, (v - 0.45) / 0.3) : mix(GOLD, PALE, (v - 0.75) / 0.25); // prettier-ignore
const INKS = Array.from({ length: 65 }, (_, i) => flameInk(i / 64));
/** Its character, from an ember to a flare. */
const glyphOf = (v: number) =>
  v > 0.66 ? '*' : v > 0.5 ? '+' : v > 0.36 ? ':' : v > 0.2 ? "'" : '.';

const WAX: Ink = 0xf0dcae,
  LEAF: Ink = 0x4fae58;
const PAINTS: readonly Ink[] = [0xf6f4ea, 0xf6f4ea, 0xffffff, 0xeef4f6, 0xcfe6f2, 0xf4e6d2];
const PETALS: readonly Ink[] = [0xffffff, 0xffd23e, 0xffd23e, 0xff5148, 0xc88cf2, 0xff8fb4];

type Grave = Yard['graves'][number];
/** What clicks have lit and laid: which graves (`own`) of which yard; `version` tells one state from another. */
export type Gifts = {
  version: number;
  lit: Map<string, Set<number>>;
  laid: Map<string, Set<number>>;
};
/** How many candles somebody who lights them sets out. */
export const GIFT = 5;
/** How many characters across and down waver together. */
const BLOCK = [4, 2] as const;

/** How bright each color is by how warm its place is, in so many steps. */
const STEPS = 15;
const NIGHT: Ink = 0x0a0c12,
  GLOW: Ink = 0xffa84a;

/** What stands on the ground and holds still, and the flames, each in one character. */
type Still = { cell: number; glyph: string; ink: Ink };
type Flame = { cell: number; much: number; own: number; block: number };

export class Field {
  private key = '';
  private yards: readonly Yard[] = [];
  /** Candles in each character, by the m² it covers. */
  private heat = new Float32Array(0);
  private box = [0, 0, 0, 0] as [number, number, number, number];
  private rest: Still[] = [];
  private flames: Flame[] = [];
  /** Characters with light on them, which block of them each is in, and its red, green and blue. */
  private warmed = new Int32Array(0);
  private glows = new Float32Array(0);
  private blocks: { east: number; south: number }[] = [];
  private waves = new Float32Array(0);
  private inks = new Map<number, Ink>();
  /** Whether each candle is drawn by itself. */
  lone = false;

  bake(stage: Stage, yards: readonly Yard[], hour: Hour, gifts: Gifts) {
    const { cols, rows, wide, tall } = stage;
    const spots = yards.map((yard) => stage.spot([yard.at[0], yard.at[1]]));
    const key = [cols, rows, wide, tall, ...stage.corner, ...spots.flat().map((at) => at.toFixed(2)), Math.floor(hour.minutes), hour.night.toFixed(2), gifts.version].join(); // prettier-ignore
    if (key === this.key && yards === this.yards) return;
    this.key = key;
    this.yards = yards;
    this.lone = wide < LONE;
    this.rest = [];
    this.flames = [];
    this.inks.clear();
    const many = new Float32Array(cols * rows);
    let [left, top, right, bottom] = [cols, rows, -1, -1];
    const put = (x: number, y: number, much: number) => {
      const col = Math.floor(x / wide),
        row = Math.floor(y / tall);
      left = Math.min(left, col);
      right = Math.max(right, col);
      top = Math.min(top, row);
      bottom = Math.max(bottom, row);
      if (col >= 0 && row >= 0 && col < cols && row < rows) many[row * cols + col]! += much;
    };
    const dressed: { x: number; y: number; grave: Grave; stub: boolean; laid: boolean }[] = [];
    yards.forEach((yard, i) => {
      const [ox, oy] = spots[i]!;
      if (ox > stage.width + MARGIN || oy > stage.height + MARGIN) return;
      if (ox + yard.east < -MARGIN || oy + yard.south < -MARGIN) return;
      const lit = gifts.lit.get(yard.id),
        laid = gifts.laid.get(yard.id);
      yard.graves.forEach((grave, n) => {
        const [x, y] = [ox + grave.x, oy + grave.y];
        if (!stage.sees(x, y, MARGIN)) return;
        const { own, warm, dx, dy } = grave;
        const gift = !!lit?.has(own);
        const candles = gift ? GIFT : candlesOf(own, warm, hour);
        if (candles) {
          // They melt down, gutter, and somebody sets out new ones.
          const age = (hour.minutes / 55 + sample(own, 3, 631)) % 1;
          const left_ = gift ? 1 : age > 0.94 ? 0.15 : 1 - 0.5 * age;
          if (this.lone)
            for (let k = 0; k < candles; k++) {
              const [along, out] = standOf(k, candles);
              put(x + dx * along - dy * out, y + dy * along + dx * out, left_);
            }
          else put(x - dy * 0.8, y + dx * 0.8, candles * left_ * yard.each);
        }
        if (wide < DRESSED && !(yard.each > 1) && stage.sees(x, y, 1))
          dressed.push({ x, y, grave, stub: !candles, laid: !!laid?.has(own) });
      });
    });
    this.warm(stage, many, [left, top, right, bottom], hour);
    for (const one of dressed) this.dress(stage, one, hour);
    const [ox, oy] = stage.corner;
    const full = this.lone ? 1 : THICK * wide * tall;
    for (let row = Math.max(0, top); row <= Math.min(rows - 1, bottom); row++)
      for (let col = Math.max(0, left); col <= Math.min(cols - 1, right); col++) {
        const cell = row * cols + col;
        const much = many[cell]! / full;
        if (much <= 0) continue;
        this.flames.push({
          // From far, whatever stands in the thick of it looks brighter.
          much: this.lone ? Math.min(1.15, much ** 0.6) : Math.min(1.2, 0.42 * much ** 0.6 + 0.6 * this.heat[cell]! ** 1.7), // prettier-ignore
          ...{ cell, own: ((ox + col) * 7919 + (oy + row) * 104729) & 0xffffff },
          block: this.blockOf(col, row),
        });
      }
  }

  /** How warm it is anywhere: the candles there, blurred as far as their light reaches. */
  private warm(
    stage: Stage,
    many: Float32Array,
    [left, top, right, bottom]: readonly [number, number, number, number],
    { night }: Hour,
  ) {
    const { cols, rows, wide, tall } = stage;
    if (this.heat.length !== cols * rows) this.heat = new Float32Array(cols * rows);
    this.heat.fill(0);
    const [mx, my] = [Math.ceil(MARGIN / wide), Math.ceil(MARGIN / tall)];
    const box = (this.box = [
      Math.max(0, left - mx),
      Math.max(0, top - my),
      Math.min(cols, right + mx + 1),
      Math.min(rows, bottom + my + 1),
    ]);
    this.blocks = [];
    this.warmed = new Int32Array(0);
    if (box[0] >= box[2] || box[1] >= box[3]) return;
    const w = box[2] - box[0];
    for (const [reach, share] of REACH) {
      const near = blurred(many, cols, box, reach / 2 / wide, reach / 2 / tall);
      const scale = share / (THICK * wide * tall);
      for (let row = box[1]; row < box[3]; row++)
        for (let col = box[0]; col < box[2]; col++)
          this.heat[row * cols + col]! += scale * near[(row - box[1]) * w + col - box[0]]!;
    }
    const [ox, oy] = stage.corner;
    for (let row = box[1]; row < box[3]; row += BLOCK[1])
      for (let col = box[0]; col < box[2]; col += BLOCK[0])
        this.blocks.push({ east: (ox + col) * wide, south: (oy + row) * tall });
    this.waves = new Float32Array(this.blocks.length);
    if (night < 0.02) return;
    const warmed: number[] = [],
      glows: number[] = [];
    for (let row = box[1]; row < box[3]; row++)
      for (let col = box[0]; col < box[2]; col++) {
        const warm = Math.min(1.25, this.heat[row * cols + col]!);
        if (warm < 0.012) continue;
        warmed.push(row * cols + col, this.blockOf(col, row));
        const much = warm * night;
        glows.push(178 * much, 98 * much * (0.55 + 0.45 * warm), 36 * much * warm);
      }
    this.warmed = Int32Array.from(warmed);
    this.glows = Float32Array.from(glows);
  }
  /** Which of `blocks` a character is in. */
  private blockOf(col: number, row: number) {
    const [left, top, right] = this.box;
    const across = Math.ceil((right - left) / BLOCK[0]);
    return Math.floor((row - top) / BLOCK[1]) * across + Math.floor((col - left) / BLOCK[0]);
  }

  /** How warm it is at a place of the stage, 0-1 and more in the thick of it. */
  at(stage: Stage, x: number, y: number) {
    const [col, row] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
    if (col < 0 || row < 0 || col >= stage.cols || row >= stage.rows) return 0;
    return this.heat[row * stage.cols + col] ?? 0;
  }

  /** What a color looks like at a place, by the candles or the day. */
  lit(stage: Stage, ink: Ink, x: number, y: number, hour: Hour) {
    return this.shade(ink, Math.round(clamp(this.at(stage, x, y)) * STEPS), hour);
  }
  /** Which of so many steps of light a place has, for whoever keeps their colors. */
  stepAt(stage: Stage, x: number, y: number) {
    return Math.round(clamp(this.at(stage, x, y)) * STEPS);
  }
  shade(ink: Ink, step: number, { night }: Hour) {
    if (night <= 0) return ink;
    const key = ink * (STEPS + 1) + step;
    let known = this.inks.get(key);
    if (known === undefined) {
      const by = mix(mix(ink, NIGHT, 0.7), mix(ink, GLOW, 0.36), step / STEPS);
      this.inks.set(key, (known = mix(ink, by, night)));
    }
    return known;
  }

  /** Fresh paint on a grave, flowers at its head, and at its foot what is left of a candle. */
  private dress(
    stage: Stage,
    { x, y, grave, stub, laid }: { x: number; y: number; grave: Grave; stub: boolean; laid: boolean }, // prettier-ignore
    hour: Hour,
  ) {
    const { wide, tall, cols, rows } = stage;
    const { own, dx, dy } = grave;
    const dark = hour.night > 0.4;
    const add = (px: number, py: number, glyph: string, ink: Ink, dim = 0) => {
      const [col, row] = [Math.floor(px / wide), Math.floor(py / tall)];
      if (col < 0 || row < 0 || col >= cols || row >= rows) return;
      const seen = this.lit(stage, ink, px, py, hour);
      this.rest.push({ cell: row * cols + col, glyph, ink: dim ? mix(seen, NIGHT, dim * hour.night) : seen }); // prettier-ignore
    };
    // By candlelight only from close by, and darker than the flames.
    if ((!dark || wide < 0.8) && sample(own, 5, 631) < hour.dressed) {
      const paint = PAINTS[own % PAINTS.length]!;
      // As much of it as lies within its walls.
      const long = tall < 1 ? 0.55 : 0;
      for (let out = -long; out <= long; out += Math.max(tall, 0.5))
        for (let along = wide < 0.4 ? -0.2 : 0; along <= 0.2; along += Math.max(wide, 0.2))
          add(x + dx * along - dy * out, y + dy * along + dx * out, '#', paint, 0.55);
    }
    const [fx, fy] = [x - dy * 0.85, y + dx * 0.85];
    if (stub && !dark && wide < 1.2 && own % 3) add(fx, fy, own & 4 ? ',' : '.', WAX);
    const share = laid ? 1 : hour.dressed * (wide > 1.2 ? 0.14 : wide > 0.8 ? (dark ? 0.22 : 0.38) : dark ? 0.5 : 0.6); // prettier-ignore
    if (sample(own, 6, 631) >= share) return;
    const petal = PETALS[(own >> 5) % PETALS.length]!;
    const [hx, hy] = [x + dy * 0.85, y - dx * 0.85];
    const full = laid || sample(own, 7, 631) > 0.55;
    // A wreath is a ring, a bunch a tuft with its leaves.
    add(hx, hy, full ? '@' : '%', petal);
    if (wide > 0.8) return;
    add(hx + wide, hy, full ? '%' : '"', full ? petal : LEAF);
    if (full) add(hx - wide, hy, laid ? '%' : '"', laid ? petal : LEAF);
  }

  /** Graves and flames, and their light on whatever is there. */
  draw(stage: Stage, wind: WindNow) {
    const { cols, light, time } = stage;
    const { warmed, glows, waves, blocks } = this;
    const [wx, wy] = wind.dir;
    // A breath of wind goes over the field: the flames before it stand up, and behind it duck.
    const pace = time * (0.9 + 1.4 * wind.strength);
    for (let i = 0; i < blocks.length; i++) {
      const { east, south } = blocks[i]!;
      waves[i] = 0.5 + 0.5 * Math.sin((east * wx + south * wy - pace) / 5.5 + 1.4 * Math.sin((east * wy - south * wx) / 19 + time * 0.13)); // prettier-ignore
    }
    for (let k = 0, g = 0; k < warmed.length; k += 2, g += 3) {
      const i = warmed[k]! * 4,
        wave = 0.8 + 0.2 * waves[warmed[k + 1]!]!;
      light[i] = light[i]! + glows[g]! * wave;
      light[i + 1] = light[i + 1]! + glows[g + 1]! * wave;
      light[i + 2] = light[i + 2]! + glows[g + 2]! * wave;
    }
    for (const { cell, glyph, ink } of this.rest)
      stage.set(cell % cols, (cell / cols) | 0, glyph, ink, On.lit);
    for (const { cell, much, own, block } of this.flames) {
      const beat = Math.floor(time * (2 + (own & 3) * 0.35) + (own & 255) / 256);
      const lick = sample(own, beat & 0xffff, 641);
      const v = Math.min(1, much * (0.66 + 0.34 * lick) * (0.76 + 0.24 * waves[block]!));
      const glyph = this.lone ? (v > 0.55 ? '*' : v > 0.26 ? "'" : '.') : glyphOf(v);
      stage.set(cell % cols, (cell / cols) | 0, glyph, INKS[Math.round(v * 64)]!, On.lit);
    }
  }

  /** Whether any flame is on the screen, and how near enough each is to be told from the next. */
  get shows() {
    return this.flames.length > 0;
  }
}

/** Where the `k`th of a grave's candles stands: along its foot, in two rows. */
export const standOf = (k: number, of: number) =>
  [(k - (of - 1) / 2) * 0.32, 0.75 + 0.3 * (k & 1)] as const;

/** How many burn on a grave: most where families are close to each other, and none on some. */
export function candlesOf(own: number, warm: number, { lit }: Pick<Hour, 'lit'>) {
  if (sample(own, 1, 631) >= lit * (0.12 + 1.75 * warm)) return 0;
  return 1 + Math.min(5, Math.floor(sample(own, 2, 631) * (1 + 7.5 * warm)));
}

/** A box of what is in the characters, averaged twice over so many columns and rows to each side. */
function blurred(
  from: Float32Array,
  cols: number,
  [left, top, right, bottom]: readonly [number, number, number, number],
  x: number,
  y: number,
) {
  const [w, h] = [right - left, bottom - top];
  let now = new Float32Array(w * h),
    next = new Float32Array(w * h);
  for (let row = 0; row < h; row++)
    now.set(from.subarray((top + row) * cols + left, (top + row) * cols + right), row * w);
  /** Along one line of them, `step` apart. `reach` may be half a character. */
  const pass = (start: number, step: number, count: number, reach: number) => {
    const whole = Math.floor(reach),
      part = reach - whole,
      all = 1 + 2 * reach;
    let sum = 0;
    for (let i = 0; i <= Math.min(whole, count - 1); i++) sum += now[start + i * step]!;
    for (let i = 0; i < count; i++) {
      const before = i - whole - 1,
        after = i + whole + 1;
      const edge =
        (before >= 0 ? now[start + before * step]! : 0) +
        (after < count ? now[start + after * step]! : 0);
      next[start + i * step] = (sum + part * edge) / all;
      if (after < count) sum += now[start + after * step]!;
      if (i - whole >= 0) sum -= now[start + (i - whole) * step]!;
    }
  };
  for (const reach of [x, x]) {
    for (let row = 0; row < h; row++) pass(row * w, 1, w, reach);
    [now, next] = [next, now];
  }
  for (const reach of [y, y]) {
    for (let col = 0; col < w; col++) pass(col, w, h, reach);
    [now, next] = [next, now];
  }
  return now;
}

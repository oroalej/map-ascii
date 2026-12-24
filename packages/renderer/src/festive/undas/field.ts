/**
 * The candles on a city's graves, from as far up as one sees the city to where each flame stands by
 * itself, and the graves they stand on, painted and with their flowers. What changes only with the view
 * and the hour is worked out once for each; between two pictures only flames move.
 */
import { sample } from '../../life/random';
import type { WindNow } from '../../life/wind';
import { clamp, mix, On, type Ink, type Stage } from '../../scenes/stage';
import { LETTERS } from '../../shaders/ascii';
import { drownsAt, sheltered } from './families';
import type { Yard } from './ground';
import type { Hour } from './hours';
import { candleAt, cornerOf, layoutOf, type Layout } from './tombs';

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
/** Up close it pools round each grave that has some. */
const POOLS = [1, 0.6, 0.06] as const;

const EMBER: Ink = 0x8f3a0e,
  AMBER: Ink = 0xef8a26,
  GOLD: Ink = 0xffc35a,
  PALE: Ink = 0xfff3c4;
/** A flame's color by how bright it is, 0-1. */
export const flameInk = (v: number) =>
  v < 0.45 ? mix(EMBER, AMBER, v / 0.45) : v < 0.75 ? mix(AMBER, GOLD, (v - 0.45) / 0.3) : mix(GOLD, PALE, (v - 0.75) / 0.25); // prettier-ignore
/** Its character, from an ember to a flare. */
const glyphOf = (v: number) =>
  v > 0.66 ? '*' : v > 0.5 ? '+' : v > 0.36 ? ':' : v > 0.2 ? "'" : '.';

const WAX: Ink = 0xf0dcae,
  LEAF: Ink = 0x4fae58;
const PAINTS: readonly Ink[] = [0xf6f4ea, 0xf6f4ea, 0xffffff, 0xeef4f6, 0xcfe6f2, 0xf4e6d2];
/** Bare stone, and what each slab of it is made of; up close only some are painted. */
const STONES: readonly Ink[] = [0x85837c, 0x767a80, 0x8d8576, 0x6f726c];
const SLABS = ['#', '#', '=', '%'];
const WHITE = 0.16;
/** The ground in the light of the candles, near and far from them. */
const EARTH: readonly [Ink, Ink] = [0x3a200c, 0xc0742a];
/** The worn grass and trodden earth between the graves by day: a few characters of either, and dim. */
const WORN = [['"', 0x39562c], ["'", 0x2f4a28], ['.', 0x54452f], [',', 0x4a3d2a]] as const; // prettier-ignore
/** Water between them after so much rain, by day and by night, and how much of the ground it takes. */
const PUDDLE: readonly [Ink, Ink] = [0x4f6f86, 0x16222e],
  PUDDLES = 0.13;
const PETALS: readonly Ink[] = [0xffffff, 0xffd23e, 0xffd23e, 0xff5148, 0xc88cf2, 0xff8fb4];

type Grave = Yard['graves'][number];
/** One that is drawn, not only its candles; `stub`, if none of them burns. */
type Dressed = { x: number; y: number; grave: Grave; layout: Layout | undefined; stub: boolean; laid: boolean }; // prettier-ignore
/** What clicks have lit and laid: which graves (`own`) of which yard; `version` tells one state from another. */
export type Gifts = {
  version: number;
  lit: Map<string, Set<number>>;
  laid: Map<string, Set<number>>;
  /** Lit in the rain, so with a hand or an umbrella over them: these stay lit. */
  held: Map<string, Set<number>>;
};
/** How many candles somebody who lights them sets out. */
export const GIFT = 5;
/** Under canvas a family has all its candles together: so many on a grave at least. */
const HUDDLED = 4;
/** In how many steps the candles go out as it begins to rain, and are lit again after it. */
const DROWNS = 12;
/** What is left of a flame: smoke, for so long, s; the spark of one that is lit again; and how many show. */
const WISPS = { smokes: 2.6, sparks: 0.9, most: 110 };
type Wisp = { yard: Yard; x: number; y: number; from: number; own: number; lit: boolean };

/** Pictures a second, as `FESTIVE.rate` says. */
const FESTIVE_RATE = 12;
/** How many characters across and down waver together. */
const BLOCKS = { far: [4, 2], close: [8, 4] } as const;

/** How bright each color is by how warm its place is, in so many steps. */
const STEPS = 15;
const NIGHT: Ink = 0x0a0c12,
  GLOW: Ink = 0xffa84a;

/** A flame: how much burns there, and whose it is. */
type Flame = { cell: number; much: number; own: number };
/** Part of the ground, in characters: it holds them all, so a view that pans only looks elsewhere. */
type Region = { x: number; y: number; cols: number; rows: number };

const number = (glyph: string) => LETTERS.indexOf(glyph) + 1;
const BLANK = number(' ');
/** Four bytes as one number, so that a character or its light is laid with a single write. */
const packed = (red: number, green: number, blue: number, last: number) =>
  new Uint32Array(Uint8Array.of(red, green, blue, last).buffer)[0]!;
/** What each flame looks like by how bright it is, in steps. */
const looks = (glyph: (v: number) => string) =>
  Uint32Array.from({ length: 65 }, (_, i) => {
    const ink = flameInk(i / 64);
    return packed(ink >> 16, (ink >> 8) & 255, ink & 255, number(glyph(i / 64)));
  });
const FAR = looks(glyphOf),
  CLOSE = looks((v) => (v > 0.55 ? '*' : v > 0.26 ? "'" : '.'));
/** How warm a place may be, in how many steps, and in how many the wind has its light waver. */
const WARMEST = 1.25,
  WARMTHS = 255,
  WAVERS = 16;
/** The light of so warm a place at each of those; `strong` is how much of it there is. */
const lights = (strong: number) =>
  Uint32Array.from({ length: (WARMTHS + 1) * WAVERS }, (_, i) => {
    const warm = (Math.floor(i / WAVERS) / WARMTHS) * WARMEST;
    const much = warm * strong * (0.8 + (0.2 * (i % WAVERS)) / (WAVERS - 1));
    const [red, green, blue] = [188 * much, 92 * much * (0.55 + 0.45 * warm), 28 * much * warm];
    return packed(Math.min(255, red), Math.min(255, green), blue, 255);
  });
/** A flame has its own beat, slower than the pictures: so each picture sees to one in so many. */
const TURNS = 3;
/** How much more than the view is worked out, as a share of it, so that a pan rarely has to wait. */
const BEYOND = 0.25;

/**
 * Where what is of a yard shows. Mapped graves are drawn like roofs; plots that are only made up are on
 * the ground, and never on what is built there.
 */
export const groundOf = ({ each }: Yard) => (each > 1 ? On.lit | On.land : On.lit);

export class Field {
  private key = '';
  private yards: readonly Yard[] = [];
  private zoomed = 0;
  private region: Region = { x: 0, y: 0, cols: 0, rows: 0 };
  /** Candles in each character of the region, by the m² it covers. */
  private heat = new Float32Array(0);
  /** The picture of the region (`Stage.marks`, `rules` and `light`), in which only flames move. */
  private marks = new Uint8Array(0);
  private rules = new Uint8Array(0);
  private light = new Uint8ClampedArray(0);
  private flames: Flame[] = [];
  /** Where each row's flames begin. */
  private starts = new Int32Array(0);
  /** How warm each character is, 0-`WARMTHS`, and what light that makes; none by day. */
  private warmth = new Uint8Array(0);
  private lights: Uint32Array | undefined;
  /** How the wind has each block of characters waver now, 0-1. */
  private waves = new Float32Array(0);
  private block: readonly [number, number] = BLOCKS.far;
  /** Where the ground is counted from for the wind, in characters: the sines of small numbers are quick. */
  private origin: readonly [number, number] = [0, 0];
  private fresh = true;
  private inks = new Map<number, Ink>();
  /** Whether each candle is drawn by itself. */
  lone = false;
  /** How far they had taken cover when it was baked last, and the candles that went out or on since. */
  private cover: number | undefined;
  private wisps: Wisp[] = [];

  bake(stage: Stage, yards: readonly Yard[], hour: Hour, gifts: Gifts) {
    const { wide, tall } = stage;
    const [cx, cy] = stage.corner;
    // Where the yards are on the ground, which a pan doesn't change.
    const places = yards.map((yard) => {
      const [x, y] = stage.spot([yard.at[0], yard.at[1]]);
      return [cx + x / wide, cy + y / tall] as const;
    });
    const key = [wide.toPrecision(4), tall.toPrecision(4), ...places.flat().map((at) => at.toFixed(1)), Math.floor(hour.minutes / 4), Math.round(hour.night * 20), gifts.version, Math.round(hour.cover * DROWNS), Math.round(hour.wet * 4)].join(); // prettier-ignore
    const { region } = this;
    const holds = cx >= region.x && cy >= region.y && cx + stage.cols <= region.x + region.cols && cy + stage.rows <= region.y + region.rows; // prettier-ignore
    if (holds && key === this.key && yards === this.yards) return;
    this.key = key;
    this.yards = yards;
    // Those who have only come see it as it is by now.
    const was = this.cover !== undefined && Math.abs(this.cover - hour.cover) < 0.3 ? this.cover : hour.cover; // prettier-ignore
    this.cover = hour.cover;
    const turned: Wisp[] = [];
    // While one zooms it is worked out anew each time: then little more than what is seen.
    const more = Math.abs(wide / this.zoomed - 1) < 1e-3 ? BEYOND : 0.08;
    this.zoomed = wide;
    const [px, py] = [Math.ceil(stage.cols * more), Math.ceil(stage.rows * more)];
    const [cols, rows] = [stage.cols + 2 * px, stage.rows + 2 * py];
    this.region = { x: cx - px, y: cy - py, cols, rows };
    this.origin = [Math.floor(places[0]?.[0] ?? 0), Math.floor(places[0]?.[1] ?? 0)];
    this.block = wide < 0.8 ? BLOCKS.close : BLOCKS.far;
    this.waves = new Float32Array(
      Math.ceil(cols / this.block[0]) * Math.ceil(rows / this.block[1]),
    );
    if (this.rules.length !== cols * rows) {
      this.marks = new Uint8Array(cols * rows * 4);
      this.rules = new Uint8Array(cols * rows);
      this.light = new Uint8ClampedArray(cols * rows * 4);
      this.heat = new Float32Array(cols * rows);
      this.warmth = new Uint8Array(cols * rows);
    }
    this.marks.fill(0);
    this.rules.fill(0);
    this.light.fill(0);
    for (let i = 3; i < this.light.length; i += 4) this.light[i] = 255;
    this.fresh = true;
    this.lone = wide < LONE;
    this.flames = [];
    this.inks.clear();
    const many = new Float32Array(cols * rows);
    let [left, top, right, bottom] = [cols, rows, -1, -1];
    const put = (x: number, y: number, much: number, on: number) => {
      const col = Math.floor(x / wide),
        row = Math.floor(y / tall);
      if (col < 0 || row < 0 || col >= cols || row >= rows) return;
      left = Math.min(left, col);
      right = Math.max(right, col);
      top = Math.min(top, row);
      bottom = Math.max(bottom, row);
      many[row * cols + col]! += much;
      this.rules[row * cols + col] = on;
    };
    const dressed: Dressed[] = [];
    const [width, height] = [cols * wide, rows * tall];
    yards.forEach((yard, i) => {
      const [ox, oy] = [(places[i]![0] - this.region.x) * wide, (places[i]![1] - this.region.y) * tall]; // prettier-ignore
      if (ox > width || oy > height || ox + yard.east < 0 || oy + yard.south < 0) return;
      const on = groundOf(yard);
      const lit = gifts.lit.get(yard.id),
        laid = gifts.laid.get(yard.id),
        held = gifts.held.get(yard.id);
      const under = sheltered(yard, hour);
      const layout = this.lone && yard.each === 1 ? layoutOf(yard, wide, tall) : undefined;
      for (let n = 0; n < yard.graves.length; n++) {
        const grave = yard.graves[n]!;
        const x = ox + grave.x,
          y = oy + grave.y;
        if (x < -2 || y < -2 || x > width + 2 || y > height + 2) continue;
        const { own, warm, dx, dy } = grave;
        if (layout) {
          this.blank(stage, yard, grave, x, y);
          if (!layout.has(n)) continue;
        }
        const gift = !!lit?.has(own);
        let candles = gift ? GIFT : candlesOf(own, warm, hour);
        if ((hour.cover || was) && !held?.has(own)) {
          const drowns = drownsAt(own);
          if (under.has(n)) candles = Math.max(candles, HUDDLED);
          else if (candles) {
            if (hour.cover > drowns !== was > drowns) turned.push({ yard, x: grave.x - dy * 0.8, y: grave.y + dx * 0.8, from: stage.time, own, lit: was > drowns }); // prettier-ignore
            if (hour.cover > drowns) candles = 0;
          }
        }
        if (candles) {
          // They melt down, gutter, and somebody sets out new ones.
          const age = (hour.minutes / 55 + sample(own, 3, 631)) % 1;
          const left_ = gift ? 1 : age > 0.94 ? 0.15 : 1 - 0.5 * age;
          if (layout)
            for (let k = 0; k < candles; k++) {
              const [col, row] = candleAt(layout, x / wide, y / tall, k);
              put((col + 0.5) * wide, (row + 0.5) * tall, left_, on);
            }
          else if (this.lone)
            for (let k = 0; k < candles; k++) {
              const [along, out] = standOf(k, candles);
              put(x + dx * along - dy * out, y + dy * along + dx * out, left_, on);
            }
          // From far a family's light under its canvas is all there is of it.
          else put(x - dy * 0.8, y + dx * 0.8, candles * left_ * yard.each * (under.has(n) ? 2 : 1), on); // prettier-ignore
        }
        if (wide < DRESSED && !(yard.each > 1))
          dressed.push({ x, y, grave, layout, stub: !candles, laid: !!laid?.has(own) });
      }
    });
    this.wisps = this.wisps.filter(({ from }) => stage.time - from < WISPS.smokes);
    // Some for all, if they are many.
    const each = Math.ceil(turned.length / Math.max(1, WISPS.most - this.wisps.length));
    this.wisps.push(...turned.filter((_, i) => i % each === 0).slice(0, WISPS.most));
    this.warm(stage, many, [left, top, right, bottom], hour);
    if (this.lone) this.earth(hour);
    for (const one of dressed) this.dress(stage, one, hour);
    const full = this.lone ? 1 : THICK * wide * tall;
    const { x: ox, y: oy } = this.region;
    this.starts = new Int32Array(rows + 1);
    for (let row = 0; row < rows; row++) {
      for (let col = left; col <= right; col++) {
        const cell = row * cols + col;
        const much = many[cell]! / full;
        if (much <= 0) continue;
        this.flames.push({
          // From far, whatever stands in the thick of it looks brighter.
          much: this.lone ? Math.min(1.15, much ** 0.6) : Math.min(1.2, 0.42 * much ** 0.6 + 0.6 * this.heat[cell]! ** 1.7), // prettier-ignore
          ...{ cell, own: ((ox + col) * 7919 + (oy + row) * 104729) & 0xffffff },
        });
      }
      this.starts[row + 1] = this.flames.length;
    }
  }

  /** How warm it is anywhere: the candles there, blurred as far as their light reaches. */
  private warm(
    { wide, tall }: Stage,
    many: Float32Array,
    [left, top, right, bottom]: readonly [number, number, number, number],
    { night }: Hour,
  ) {
    const { cols, rows } = this.region;
    this.heat.fill(0);
    this.warmth.fill(0);
    // Up close it would drown the flames themselves.
    this.lights = night < 0.02 ? undefined : lights(night * (this.lone ? 0.42 : 1));
    const [mx, my] = [Math.ceil(MARGIN / wide), Math.ceil(MARGIN / tall)];
    const box = [
      Math.max(0, left - mx),
      Math.max(0, top - my),
      Math.min(cols, right + mx + 1),
      Math.min(rows, bottom + my + 1),
    ] as const;
    if (right < 0) return;
    const w = box[2] - box[0];
    for (const [i, [reach, far]] of REACH.entries()) {
      const share = this.lone ? POOLS[i]! : far;
      const near = blurred(many, cols, box, reach / 2 / wide, reach / 2 / tall);
      const scale = share / (THICK * wide * tall);
      for (let row = box[1]; row < box[3]; row++)
        for (let col = box[0]; col < box[2]; col++)
          this.heat[row * cols + col]! += scale * near[(row - box[1]) * w + col - box[0]]!;
    }
    for (let row = box[1]; row < box[3]; row++)
      for (let col = box[0]; col < box[2]; col++) {
        const cell = row * cols + col;
        this.warmth[cell] = Math.round((Math.min(WARMEST, this.heat[cell]!) / WARMEST) * WARMTHS);
      }
  }

  /** How warm it is at a place of the stage, 0-1 and more in the thick of it. */
  at(stage: Stage, x: number, y: number) {
    const { region } = this;
    const [cx, cy] = stage.corner;
    const col = Math.floor(x / stage.wide) + cx - region.x,
      row = Math.floor(y / stage.tall) + cy - region.y;
    if (col < 0 || row < 0 || col >= region.cols || row >= region.rows) return 0;
    return this.heat[row * region.cols + col] ?? 0;
  }

  /** What a color looks like at a place, by the candles or the day. */
  lit(stage: Stage, ink: Ink, x: number, y: number, hour: Hour) {
    return this.shade(ink, this.stepAt(stage, x, y), hour);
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

  /** Takes away the map's own graves, which stand wall to wall. */
  private blank({ wide, tall }: Stage, { pitch }: Yard, { dx, dy }: Grave, x: number, y: number) {
    const { cols, rows } = this.region;
    const [long, deep] = [pitch[0] / 2 + wide, pitch[1] / 2 + 0.6 * tall];
    const [right, down] = [Math.abs(dx) * long + Math.abs(dy) * deep, Math.abs(dy) * long + Math.abs(dx) * deep]; // prettier-ignore
    for (
      let row = Math.max(0, Math.floor((y - down) / tall));
      row <= Math.min(rows - 1, (y + down) / tall);
      row++
    )
      // prettier-ignore
      for (let col = Math.max(0, Math.floor((x - right) / wide)); col <= Math.min(cols - 1, (x + right) / wide); col++) { // prettier-ignore
        const [px, py] = [(col + 0.5) * wide - x, (row + 0.5) * tall - y];
        if (Math.abs(px * dx + py * dy) < long && Math.abs(py * dx - px * dy) < deep)
          this.marks[(row * cols + col) * 4 + 3] = BLANK;
      }
  }
  /**
   * The ground between the graves: worn grass by day, and by night the pool of light round each candle;
   * in the rain puddles, which throw that light back.
   */
  private earth({ night, wet }: Hour) {
    const day = night < 0.3;
    const { x, y, cols } = this.region;
    for (let cell = 0; cell < this.rules.length; cell++) {
      const heat = this.heat[cell]!;
      if (wet > 0.1 && this.marks[cell * 4 + 3] === BLANK) {
        const [col, row] = [x + (cell % cols), y + Math.floor(cell / cols)];
        const pool = sample(((col + row * 3) >> 3) & 0xffff, (row >> 1) & 0xffff, 643);
        if (pool < PUDDLES * wet && sample(col & 0xffff, row & 0xffff, 644) < 0.72) {
          const ink = mix(mix(PUDDLE[0], PUDDLE[1], night), EARTH[1], Math.min(0.85, heat) * night);
          this.marks.set([ink >> 16, (ink >> 8) & 255, ink & 255, number(pool < 0.5 * PUDDLES * wet ? '~' : '-')], cell * 4); // prettier-ignore
          continue;
        }
      }
      if ((heat < 0.16 && !day) || this.marks[cell * 4 + 3] !== BLANK) continue;
      const grain = sample(
        (x + (cell % cols)) & 0xffff,
        (y + Math.floor(cell / cols)) & 0xffff,
        642,
      );
      if (day) {
        const worn = WORN[Math.floor((grain / 0.3) * WORN.length)];
        if (!worn) continue;
        const [glyph, ink] = worn;
        this.marks.set([ink >> 16, (ink >> 8) & 255, ink & 255, number(glyph)], cell * 4);
        continue;
      }
      if (grain > Math.min(0.8, 1.1 * heat)) continue;
      const ink = mix(EARTH[0], EARTH[1], clamp(heat) * night);
      this.marks.set([ink >> 16, (ink >> 8) & 255, ink & 255, number(grain < 0.35 * heat ? ':' : '.')], cell * 4); // prettier-ignore
    }
  }

  /** Fresh paint on a grave, flowers at its head, and at its foot what is left of a candle. */
  private dress({ wide, tall }: Stage, { x, y, grave, layout, stub, laid }: Dressed, hour: Hour) {
    const { cols, rows } = this.region;
    const { own, dx, dy } = grave;
    const dark = hour.night > 0.4;
    const add = (px: number, py: number, glyph: string, ink: Ink, dim = 0) => {
      const col = Math.floor(px / wide),
        row = Math.floor(py / tall);
      if (col < 0 || row < 0 || col >= cols || row >= rows) return;
      const cell = row * cols + col;
      let seen = this.shade(ink, Math.round(clamp(this.heat[cell]!) * STEPS), hour);
      if (dim && hour.night > 0) seen = mix(seen, NIGHT, dim * hour.night);
      this.marks.set([seen >> 16, (seen >> 8) & 255, seen & 255, number(glyph)], cell * 4);
      this.rules[cell] = On.lit;
    };
    const petal = PETALS[(own >> 5) % PETALS.length]!;
    if (layout) {
      const [col, row] = cornerOf(layout, x / wide, y / tall);
      const at = (c: number, r: number) =>
        [(col + c + 0.5) * wide, (row + r + 0.5) * tall] as const;
      const white = sample(own, 5, 631) < WHITE * (hour.dressed / 0.85);
      const ink = white ? PAINTS[own % PAINTS.length]! : STONES[(own >> 3) % STONES.length]!;
      const slab = white ? '#' : SLABS[(own >> 7) % SLABS.length]!;
      for (let r = 0; r < layout.rows; r++)
        for (let c = 0; c < layout.cols; c++) add(...at(c, r), slab, ink, white ? 0.3 : 0);
      if (!laid && ((!layout.roomy && !stub) || sample(own, 6, 631) >= 0.3 * hour.dressed)) return;
      add(...at(layout.cols, 0), laid || own & 64 ? '@' : '%', petal);
      if (laid && layout.roomy) add(...at(layout.cols, 1), '%', petal);
      return;
    }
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
    const share = laid ? 1 : hour.dressed * (wide > 1.2 ? 0.14 : wide > 0.8 ? (dark ? 0.22 : 0.38) : dark ? 0.45 : 0.4); // prettier-ignore
    if (sample(own, 6, 631) >= share) return;
    const [hx, hy] = [x + dy * 0.85, y - dx * 0.85];
    const full = laid || sample(own, 7, 631) > 0.55;
    // A wreath is a ring, a bunch a tuft with its leaves.
    add(hx, hy, full ? '@' : '%', petal);
    if (wide > 0.8) return;
    add(hx + wide, hy, full ? '%' : '"', full ? petal : LEAF);
    if (full) add(hx - wide, hy, laid ? '%' : '"', laid ? petal : LEAF);
  }

  /**
   * Lays the graves, the flames and their light on a stage which has nothing on it yet: of all that
   * is festive, this is drawn first (`PARTS`, festive.ts).
   */
  draw(stage: Stage, wind: WindNow) {
    const { region, flames, starts } = this;
    const { cols } = region;
    const [cx, cy] = stage.corner;
    const [left, top] = [cx - region.x, cy - region.y];
    const all = this.fresh || stage.still;
    this.fresh = false;
    const turn = stage.beat(FESTIVE_RATE) % TURNS;
    const marks = new Uint32Array(this.marks.buffer);
    const inks = this.lone ? CLOSE : FAR;
    // What is worked out anew: every third band of what one sees, or at first the whole region.
    const [from, to] = all ? [0, region.rows] : [top, top + stage.rows];
    const [first, last] = all ? [0, cols] : [left, left + stage.cols];
    for (let band = Math.floor(from / this.block[1]); band * this.block[1] < to; band++) {
      if (!all && band % TURNS !== turn) continue;
      this.blow(stage, wind, band, first, last);
      for (
        let row = band * this.block[1];
        row < Math.min(region.rows, (band + 1) * this.block[1]);
        row++
      ) {
        this.shine(row, first, last);
        for (let n = starts[row]!; n < starts[row + 1]!; n++) {
          const { cell, much, own } = flames[n]!;
          const beat = Math.floor(stage.time * (2 + (own & 3) * 0.35) + (own & 255) / 256);
          const lick = sample(own, beat & 0xffff, 641);
          const wave = this.waves[this.blockOf(cell - row * cols, row)]!;
          const v = Math.min(1, much * (0.66 + 0.34 * lick) * (0.76 + 0.24 * wave));
          marks[cell] = inks[Math.round(v * 64)]!;
        }
      }
    }
    for (let row = 0; row < stage.rows; row++) {
      const start = (row + top) * cols + left,
        end = start + stage.cols;
      stage.marks.set(this.marks.subarray(start * 4, end * 4), row * stage.cols * 4);
      stage.rules.set(this.rules.subarray(start, end), row * stage.cols);
      if (this.lights) stage.light.set(this.light.subarray(start * 4, end * 4), row * stage.cols * 4); // prettier-ignore
    }
  }
  /** Which block of characters one is in, which waver together. */
  private blockOf(col: number, row: number) {
    return Math.floor(row / this.block[1]) * Math.ceil(this.region.cols / this.block[0]) + Math.floor(col / this.block[0]); // prettier-ignore
  }
  /** A breath of wind goes over the field: the flames before it stand up, and behind it duck. */
  private blow(
    { wide, tall, time }: Stage,
    { dir: [wx, wy], strength }: WindNow,
    band: number,
    first: number,
    last: number,
  ) {
    // prettier-ignore
    const south = (this.region.y - this.origin[1] + band * this.block[1]) * tall;
    const pace = time * (0.9 + 1.4 * strength);
    for (let col = first - (first % this.block[0]); col < last; col += this.block[0]) {
      const east = (this.region.x - this.origin[0] + col) * wide;
      const bend = 1.4 * Math.sin((east * wy - south * wx) / 19 + time * 0.13);
      this.waves[this.blockOf(col, band * this.block[1])] = 0.5 + 0.5 * Math.sin((east * wx + south * wy - pace) / 5.5 + bend); // prettier-ignore
    }
  }
  /** The light on part of a row. */
  private shine(row: number, first: number, last: number) {
    const { warmth, lights, waves } = this;
    if (!lights) return;
    const light = new Uint32Array(this.light.buffer);
    const start = row * this.region.cols;
    let block = this.blockOf(first, row);
    for (let col = first - (first % this.block[0]); col < last; col += this.block[0], block++) {
      const waver = Math.round(waves[block]! * (WAVERS - 1));
      for (let cell = start + col; cell < start + Math.min(col + this.block[0], last); cell++) {
        const warm = warmth[cell]!;
        if (warm) light[cell] = lights[warm * WAVERS + waver]!;
      }
    }
  }

  /** The smoke of candles that the rain has put out, and the sparks of those that are lit again after it. */
  smoulders(stage: Stage, { dir, strength }: WindNow) {
    for (const { yard, x, y, from, own, lit } of this.wisps) {
      const age = stage.time - from - 0.9 * sample(own, 45, 631);
      if (age < 0 || age > (lit ? WISPS.sparks : WISPS.smokes)) continue;
      const [ox, oy] = stage.spot([yard.at[0], yard.at[1]]);
      if (!stage.sees(ox + x, oy + y, 6)) continue;
      if (lit) {
        stage.mark(ox + x, oy + y, '*', mix(0xffffff, GOLD, age / WISPS.sparks), groundOf(yard));
        continue;
      }
      for (let k = 0; k < 3; k++) {
        const old = age - k * 0.3;
        if (old < 0) break;
        const gone = old * (0.7 + 1.6 * strength);
        const share = old / WISPS.smokes;
        stage.mark(ox + x + dir[0] * gone, oy + y + dir[1] * gone - 0.5 * old, share < 0.4 ? '~' : share < 0.75 ? '-' : '.', mix(0xc4c8d0, 0x30343c, share), groundOf(yard)); // prettier-ignore
      }
    }
  }

  /** Whether any flame is on the screen of a stage. */
  shows(stage: Stage) {
    const { region } = this;
    const [left, top] = [stage.corner[0] - region.x, stage.corner[1] - region.y];
    return this.flames.some(({ cell }) => {
      const col = (cell % region.cols) - left,
        row = Math.floor(cell / region.cols) - top;
      return col >= 0 && row >= 0 && col < stage.cols && row < stage.rows;
    });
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

/**
 * The smoke of a burning house as it looks from straight above, and the steam once water comes down
 * on it. It is made of heads: round billows that leave the roof one after the other, go with the wind
 * and grow, dense over the house and thinner the farther they are, until the city shows through. All
 * of them together make one body: how thick they are adds up, and the highest one shows its light side.
 */
import { sample } from '../life/random';
import { noise } from '../scenes/noise';
import { between } from '../touch/ink';
import type { Blaze } from './blaze';
import { type Cells, type Mark, mixed, Over } from './cells';
import type { Blow, View } from './view';

const SMOKE = {
  /** How many heads of smoke there are from the house to the plume's end, and of steam. */
  heads: [38, 14],
  /** A head is gone after so many s, or once it has come so far, m: from a fire that only smokes to the worst. */
  life: [16, 34],
  reach: [26, 85],
  steam: { life: 10, reach: 24 },
  /** How wide one is as it leaves, as a share of the fire, and how much it grows, m for each m^⅔ it went. */
  grows: 0.42,
  /** How soon it goes as fast as the wind, s, and how fast heads drift apart, m/s. */
  soon: 1.8,
  apart: 0.32,
  /** How fast the whole plume swings to its sides, m/s, and how often, rad/s. */
  sways: 0.4,
  sway: 0.45,
  /** How much a gust tears one of them along, against the others. */
  feels: [0.82, 1.18],
  /** A wind faster than that, m/s, tears it: the faster, the thinner. */
  tears: 2.6,
  /** The last wisps come from the wet ruin for so long, s. */
  wisps: 65,
  /** How much higher it is for each m it went. */
  lift: 0.2,
  /** Steam is so much higher than smoke, m, and so many times wider. */
  over: 5,
  puffs: 1.35,
  /** From how far downwind of its middle on it hides the house, as a share of how wide that is. */
  hides: 0.2,
  /** So many pictures of it are made in a second, and so finely is it worked out, m. */
  pictures: 16,
  fine: 0.7,
  /** What is thinner than that is not to be seen. */
  thin: 0.13,
  /** At night the fire lights it from below so far, m, or so many characters. */
  lit: [16, 9],
  /** So many characters long is it at least, from however far: when it begins, and at its worst. */
  least: [7, 24],
  /** And as much lighter, 0-1, or it would sink into the map. */
  pale: 0.3,
} as const;

/** From dense to thin: smoke is packed and angular, steam round and open. */
const GLYPHS = ["@8&%#*+=:'.", "8O0Cc()~'."] as const;
/** From its dark side to its light one: of a first wisp, of the worst, of a fire that gets water, of steam, of a wet ruin, and in the light of the fire. */
const TONES = {
  first: [0x5a5f66, 0xa4a9ae],
  worst: [0x24201e, 0xa0958a],
  wet: [0x4a4038, 0xa3978a],
  steam: [0x939ea6, 0xe6edf1],
  ruin: [0x5b6066, 0x9aa0a6],
  glow: [0x5a200c, 0xe07a30],
  pale: 0xd2d6da,
  night: 0x0c1428,
} as const;
/** Where the light comes from: up and to the left, and from above. */
const [LX, LY, LZ] = [-0.55, -0.6, 0.58];
const SHADES = 12;
/** How far a head reaches at its widest, as a share of its size. */
const REACH = 1.3;
/** A frame is taken in steps of no more than so many s. */
const STEP = 0.35;

type Head = {
  n: number;
  steam: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** The way it drifts by itself, m/s, and how much of the wind it feels. */
  own: readonly [number, number];
  feels: number;
  /** How far it came, m, how much of its life is over, 0-1, and how wide it was at first, m. */
  went: number;
  age: number;
  size: number;
  /** How hard it burned and how wet it was as it left, and how thick it is. */
  heat: number;
  wet: number;
  out: boolean;
  thick: number;
};

const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** What it is between a place and the ones to its right and below it. */
const even = (of: Float32Array, at: number, cols: number, u: number, v: number) =>
  (of[at]! * (1 - u) + of[at + 1]! * u) * (1 - v) +
  (of[at + cols]! * (1 - u) + of[at + cols + 1]! * u) * v;

/** How much of its life a head that goes so fast, m/s, has less of after a second. */
const aging = (steam: boolean, heat: number, speed: number) => {
  const { life, reach, steam: puff } = SMOKE;
  return steam
    ? Math.max(1 / puff.life, speed / puff.reach)
    : Math.max(1 / between(life, heat), speed / between(reach, heat));
};

export class Smoke {
  private heads: Head[] = [];
  private sent = 0;
  /** What it looks like now, which picture that is, and how much ground a character of it covers, m. */
  private marks: Mark[] = [];
  private picture = 0;
  private wide = 0;
  /** How much of the next head of smoke and of steam has come out by now, 0-1. */
  private due = [0, 0];
  private begun = false;
  /** The way it goes over the house, which turns slowly. */
  private way: [number, number] = [0, 0];

  /** On by `dt` s. `blow`: the wind so many m east and south of the house. */
  step(blaze: Blaze, dt: number, blow: Blow) {
    // Whoever comes later finds it as it would be by now.
    const all = this.begun ? Math.min(dt, 2) : Math.min(blaze.age, SMOKE.life[1]);
    this.begun = true;
    for (let left = all; left > 1e-6; left -= STEP) this.drift(blaze, Math.min(left, STEP), blow);
  }

  private drift(blaze: Blaze, dt: number, blow: Blow) {
    const { heat, wet, age, out = -1 } = blaze;
    const [east, south] = blow(blaze.seat);
    const speed = Math.hypot(east, south) || 1;
    const torn = Math.min(1, (SMOKE.tears / speed) ** 0.8);
    const smokes = out < 0 ? Math.min(1, age / 2) : 1 - out / SMOKE.wisps;
    // A drizzle alone hardly makes any.
    const steams = clamp(1.4 * wet - 0.3) * (out < 0 ? Math.min(1, 4 * heat) : 1);
    [smokes, steams].forEach((strength, i) => {
      if (strength <= 0.02) return;
      this.due[i]! += dt * aging(i > 0, heat, speed) * SMOKE.heads[i]!;
      while (this.due[i]! > 1) {
        this.due[i]! -= 1;
        this.send(blaze, i > 0, strength * torn, [east / speed, south / speed]);
      }
    });
    const ease = 1 - Math.exp(-dt / SMOKE.soon);
    const [x, y] = this.way;
    this.way = [between([x, east / speed], ease / 3), between([y, south / speed], ease / 3)];
    for (const head of this.heads) {
      const [vx, vy] = blow([head.x, head.y]);
      // Halfway with the wind over the house, or a gust would tear the plume in two.
      head.vx += (((east + vx) / 2) * head.feels + head.own[0] - head.vx) * ease;
      head.vy += (((south + vy) / 2) * head.feels + head.own[1] - head.vy) * ease;
      head.x += head.vx * dt;
      head.y += head.vy * dt;
      const fast = Math.hypot(head.vx, head.vy);
      head.went += Math.max(fast, 1) * dt;
      head.age += dt * aging(head.steam, head.heat, fast);
    }
    this.heads = this.heads.filter((head) => head.age < 1);
  }

  private send(
    { house, seat, seed, heat, wet, burnt, out, age }: Blaze,
    steam: boolean,
    strength: number,
    [dx, dy]: readonly [number, number],
  ) {
    const n = this.sent++;
    const own = (tag: number) => sample(seed, n, 61 + tag);
    /** How far the fire reaches from its seat by now, m. */
    const wide = (Math.sqrt(house.area) / 2) * Math.min(1, 0.16 + 0.75 * heat + 0.6 * burnt);
    const [way, off] = [2 * Math.PI * own(0), wide * 0.75 * Math.sqrt(own(1))];
    const swing = SMOKE.sways * Math.sin(age * SMOKE.sway + seed);
    // From the seat of the fire toward the middle of the house, the more of it burns.
    const near = 1 - 0.7 * heat;
    this.heads.push({
      n,
      steam,
      x: seat[0] * near + Math.cos(way) * off + dx * wide * 0.35,
      y: seat[1] * near + Math.sin(way) * off + dy * wide * 0.35,
      vx: 0,
      vy: 0,
      own: [
        (own(2) - 0.5) * 2 * SMOKE.apart - dy * swing,
        (own(3) - 0.5) * 2 * SMOKE.apart + dx * swing,
      ],
      feels: between(SMOKE.feels, own(4)),
      went: 0,
      age: 0,
      size: (wide * (0.45 + 0.35 * own(5)) + 0.5) * (steam ? SMOKE.puffs : 1),
      heat,
      wet,
      out: out !== undefined,
      thick:
        strength *
        (steam ? 0.7 : 0.13 + 0.87 * Math.min(1, 1.5 * heat)) *
        (1 - (0.3 + 0.5 * wet) * own(6)),
    });
  }

  draw(cells: Cells, blaze: Blaze, { time, night }: View) {
    const { wide } = cells;
    const picture = Math.floor(time * SMOKE.pictures);
    if (picture !== this.picture || wide !== this.wide)
      this.marks = this.paint(cells, blaze, night);
    [this.picture, this.wide] = [picture, wide];
    for (const { col, row, glyph, color, over, glows } of this.marks)
      cells.set(col, row, glyph, color, over, glows);
  }

  private paint(cells: Cells, { heat, house }: Blaze, night: number): Mark[] {
    const { heads } = this;
    if (!heads.length) return [];
    const { wide, tall } = cells;
    // From far off it is drawn larger than it is, all of it round the house.
    const long = Math.max(8, ...heads.map(({ x, y }) => Math.hypot(x, y)));
    const far = Math.max(1, (wide * between(SMOKE.least, clamp(2 * heads.at(-1)!.heat))) / long);
    const [w, h] = [wide / far, tall / far];
    // It is worked out for every character, but from close by only so finely, and evened out between.
    const across = Math.max(w, SMOKE.fine);
    const down = Math.max(h, 1.65 * SMOKE.fine);
    const sizes = heads.map(({ size, went }) => size + SMOKE.grows * went ** (2 / 3));
    const ends = (way: 1 | -1, axis: 'x' | 'y') =>
      way * Math.max(...heads.map((head, i) => way * head[axis] + REACH * sizes[i]!));
    const left = Math.floor(ends(-1, 'x') / across) - 1;
    const top = Math.floor(ends(-1, 'y') / down) - 1;
    const cols = Math.ceil(ends(1, 'x') / across) - left + 3;
    const rows = Math.ceil(ends(1, 'y') / down) - top + 3;
    const thick = new Float32Array(cols * rows);
    const high = new Float32Array(cols * rows);
    const whose = new Uint8Array(cols * rows);
    // The oldest are the highest. Where they hide all that is below, nothing more is worked out.
    heads.forEach(({ x, y, n, went, age, steam, thick: own }, i) => {
      const size = sizes[i]!;
      const dense = own * Math.min(1, 0.4 + age * 12) * (1 - age) ** 0.8;
      const lift = SMOKE.lift * went + (steam ? SMOKE.over : 0);
      const most = lift + size;
      const [first, last] = [Math.ceil((y - REACH * size) / down), (y + REACH * size) / down];
      for (let row = first; row <= last; row++) {
        const v = (row * down - y) / size;
        const half = Math.sqrt(Math.max(0, REACH * REACH - v * v));
        const end = (x + half * size) / across;
        for (let col = Math.ceil((x - half * size) / across); col <= end; col++) {
          const at = (row - top) * cols + col - left;
          if (thick[at]! > 2 && high[at]! > most) continue;
          const u = (col * across - x) / size;
          // Round lumps with creases between them.
          const lump = Math.abs(2 * noise(u * 1.3 + n * 7.3, v * 1.3 + age * 5) - 1);
          const off = Math.sqrt(u * u + v * v) + 0.35 - lump;
          if (off >= 1) continue;
          const up = off <= 0 ? 1 : Math.sqrt(1 - off * off);
          thick[at]! += dense * up;
          const z = lift + size * (0.75 * up + 0.5 * lump);
          if (z <= high[at]!) continue;
          high[at] = z;
          whose[at] = i;
        }
      }
    });
    const light = new Float32Array(cols * rows);
    for (let at = cols; at < cols * (rows - 1); at++) {
      if (!thick[at]) continue;
      thick[at] = 1 - Math.exp(-1.6 * thick[at]!);
      // How it falls off to the right and down, away from the light.
      const east = (high[at + 1]! - high[at - 1]!) / (2 * across);
      const south = (high[at + cols]! - high[at - cols]!) / (2 * down);
      const facing = (LZ - LX * east - LY * south) / Math.sqrt(1 + east * east + south * south);
      light[at] = clamp(1.35 * facing - 0.22 - 0.12 * thick[at]!);
    }
    // Each of its colors is mixed once. By night the fire shines on it from below, so many eighths.
    const known = new Uint32Array(heads.length * SHADES * 9);
    const paint = (i: number, shade: number, close: number) => {
      const { steam, heat: hot, wet, out } = heads[i]!;
      const share = shade / (SHADES - 1);
      const tone = ([dark, bright]: readonly [number, number]) => mixed(dark, bright, share);
      const worse = () => mixed(tone(TONES.first), tone(TONES.worst), clamp(1.6 * hot));
      const own = steam
        ? tone(TONES.steam)
        : out
          ? tone(TONES.ruin)
          : mixed(worse(), tone(TONES.wet), wet);
      const plain = mixed(own, TONES.pale, pale);
      if (!close) return plain;
      // As dim as the night makes whatever does not glow, or there would be an edge where that begins.
      const dim = mixed(plain, TONES.night, 0.3 * night);
      return mixed(
        dim,
        tone(TONES.glow),
        (steam ? 0.6 : 0.85) * heat * night * Math.sqrt(close / 8),
      );
    };
    const pale = SMOKE.pale * clamp((wide - 1.5) / 2);
    const [east, south] = this.way;
    const hides = SMOKE.hides * Math.sqrt(house.area);
    const lit = Math.max(SMOKE.lit[0], SMOKE.lit[1] * w);
    /** From close by there are smaller curls in it, too. */
    const curls = w < 0.6 * SMOKE.fine ? 0.9 : 0;
    const marks: Mark[] = [];
    const [firstRow, lastRow] = [Math.ceil(((top + 1) * down) / h), ((top + rows - 2) * down) / h];
    const [firstCol, lastCol] = [Math.ceil(((left + 1) * across) / w), ((left + cols - 2) * across) / w]; // prettier-ignore
    for (let row = firstRow; row <= lastRow; row++) {
      const y = row * h;
      const line = Math.floor(y / down);
      const v = y / down - line;
      for (let col = firstCol; col <= lastCol; col++) {
        if (!cells.sees(col, row)) continue;
        const x = col * w;
        const place = Math.floor(x / across);
        const u = x / across - place;
        const at = (line - top) * cols + place - left;
        let dense = even(thick, at, cols, u, v);
        if (dense < SMOKE.thin) continue;
        let bright = even(light, at, cols, u, v);
        const i = whose[at + (u > 0.5 ? 1 : 0) + (v > 0.5 ? cols : 0)]!;
        const head = heads[i]!;
        if (curls) {
          const curl = curls * (noise((x - head.x) * 0.9 + i, (y - head.y) * 0.9) - 0.5);
          bright = clamp(bright + curl);
          dense = clamp(dense + 0.6 * curl * (1.2 - dense));
        }
        const glyphs = GLYPHS[head.steam ? 1 : 0];
        const share = clamp((1 - dense) / (1 - SMOKE.thin) + 0.25 * (0.5 - bright));
        const shade = Math.round(bright * (SHADES - 1));
        const close = night > 0 ? Math.max(0, Math.ceil(8 - (8 * Math.sqrt(x * x + y * y)) / lit)) : 0; // prettier-ignore
        const key = (i * SHADES + shade) * 9 + close;
        const along = x * east + y * south;
        marks.push({
          col,
          row,
          glyph: glyphs[Math.floor(share * glyphs.length * 0.999)]!,
          color: (known[key] ||= paint(i, shade, close)),
          // The far side of the house is under it, flames and all; and thin smoke under dense.
          over: (dense > 0.6 && along > hides && along < 4 * hides ? Over.pall : Over.smoke) + 0.9 * dense, // prettier-ignore
          glows: close > 0,
        });
      }
    }
    return marks;
  }

  clear() {
    this.heads = [];
    this.marks = [];
    this.due = [0, 0];
    this.sent = this.picture = 0;
    this.begun = false;
    this.way = [0, 0];
  }
}

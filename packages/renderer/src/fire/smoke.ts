/**
 * The smoke of a burning house as it looks from straight above, and the steam once water comes down
 * on it. It is made of heads: round billows that leave the roof one after the other, go with the wind
 * and grow, dense over the house and thinner the farther they are, until the city shows through. All
 * of them together make one body: how thick they are adds up, and the highest one shows its light side.
 */
import { sample } from '../life/random';
import { clamp } from '../math';
import { billow, type Billow, inkOf } from '../rise/billows';
import { type Climb, climbed, type Lean, seenFrom, spreadAt, windAt } from '../rise/lean';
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
  /**
   * On a map that leans (rise/lean.ts): how high over the roof it comes, m, from a first wisp and from
   * the worst, and the steam; how soon most of that is behind it, s; and how much less the wind has of
   * it than over a flat map, or it would lie down before it has climbed.
   */
  climbs: { smoke: [18, 62], steam: 15, soon: [9, 5], blown: 0.42 },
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
  /** That of the worst from the side, where it leaves the roof. */
  black: [0x1a1613, 0x6e635a],
  wet: [0x4a4038, 0xa3978a],
  steam: [0x939ea6, 0xe6edf1],
  ruin: [0x5b6066, 0x9aa0a6],
  glow: [0x5a200c, 0xe07a30],
  pale: 0xd2d6da,
  night: 0x0c1428,
} as const;
const SHADES = 12;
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
  /** How long it has been in the air, s. */
  since: number;
  /** How hard it burned and how wet it was as it left, and how thick it is. */
  heat: number;
  wet: number;
  out: boolean;
  thick: number;
};

/** How much of its life a head that goes so fast, m/s, has less of after a second. */
const aging = (steam: boolean, heat: number, speed: number) => {
  const { life, reach, steam: puff } = SMOKE;
  return steam
    ? Math.max(1 / puff.life, speed / puff.reach)
    : Math.max(1 / between(life, heat), speed / between(reach, heat));
};

const climbOf = ({ steam, heat }: Head): Climb => {
  const { smoke, steam: puff, soon } = SMOKE.climbs;
  return { top: steam ? puff : between(smoke, heat), soon: soon[+steam]! };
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

  /** On by `dt` s. `blow`: the wind so many m east and south of the house; `climbs`: it goes up into a stronger one. */
  step(blaze: Blaze, dt: number, blow: Blow, climbs = false) {
    // Whoever comes later finds it as it would be by now.
    const all = this.begun ? Math.min(dt, 2) : Math.min(blaze.age, SMOKE.life[1]);
    this.begun = true;
    for (let left = all; left > 1e-6; left -= STEP)
      this.drift(blaze, Math.min(left, STEP), blow, climbs);
  }

  private drift(blaze: Blaze, dt: number, blow: Blow, climbs: boolean) {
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
      const feels = climbs
        ? SMOKE.climbs.blown * head.feels * windAt(climbed(climbOf(head), head.since))
        : head.feels;
      head.vx += (((east + vx) / 2) * feels + head.own[0] - head.vx) * ease;
      head.vy += (((south + vy) / 2) * feels + head.own[1] - head.vy) * ease;
      head.x += head.vx * dt;
      head.y += head.vy * dt;
      head.since += dt;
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
      since: 0,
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

  /** `lean`: how it stands over the house's roof on a map that leans. */
  draw(cells: Cells, blaze: Blaze, { time, night }: View, lean?: Lean) {
    const { wide } = cells;
    const picture = Math.floor(time * SMOKE.pictures);
    if (picture !== this.picture || wide !== this.wide)
      this.marks = this.paint(cells, blaze, night, lean);
    [this.picture, this.wide] = [picture, wide];
    for (const { col, row, glyph, color, over, glows } of this.marks)
      cells.set(col, row, glyph, color, over, glows);
  }

  private paint(cells: Cells, { heat, house }: Blaze, night: number, lean?: Lean): Mark[] {
    const { heads } = this;
    if (!heads.length) return [];
    const { wide, tall } = cells;
    // From far off it is drawn larger than it is, all of it round the house.
    const long = Math.max(8, ...heads.map(({ x, y }) => Math.hypot(x, y)));
    const far = Math.max(1, (wide * between(SMOKE.least, clamp(2 * heads.at(-1)!.heat))) / long);
    const [w, h] = [wide / far, tall / far];
    const billows = heads.map((head): Billow => {
      const { x, y, n, went, age, steam, thick } = head;
      const size = head.size + SMOKE.grows * went ** (2 / 3);
      const dense = thick * Math.min(1, 0.4 + age * 12) * (1 - age) ** 0.8;
      const one = { x, y, n, age, size, dense, lift: SMOKE.lift * went + (steam ? SMOKE.over : 0) };
      if (!lean) return one;
      const climb = climbOf(head),
        up = climbed(climb, head.since);
      return seenFrom(lean, { ...one, size: size * spreadAt(climb, up) }, up);
    });
    // Each of its colors is mixed once. By night the fire shines on it from below, so many eighths.
    const known = new Uint32Array(heads.length * SHADES * 9);
    const paint = (i: number, shade: number, close: number) => {
      const { steam, heat: hot, wet, out } = heads[i]!;
      const share = shade / (SHADES - 1);
      const tone = ([dark, bright]: readonly [number, number]) => mixed(dark, bright, share);
      const worse = () => mixed(tone(TONES.first), worst(), clamp(1.6 * hot));
      const worst = () => lean ? mixed(tone(TONES.black), tone(TONES.worst), clamp(1.5 * heads[i]!.age)) : tone(TONES.worst); // prettier-ignore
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
    const marks: Mark[] = [];
    // The oldest are the highest. From close by there are smaller curls in it, too.
    const grain = { w, h, fine: SMOKE.fine, thin: SMOKE.thin, curls: w < 0.6 * SMOKE.fine ? 0.9 : 0, sees: (col: number, row: number) => cells.sees(col, row) }; // prettier-ignore
    billow(billows, grain, (col, row, x, y, dense, bright, i) => {
      const shade = Math.round(bright * (SHADES - 1));
      const close = night > 0 ? Math.max(0, Math.ceil(8 - (8 * Math.sqrt(x * x + y * y)) / lit)) : 0; // prettier-ignore
      const key = (i * SHADES + shade) * 9 + close;
      const along = x * east + y * south;
      marks.push({
        col,
        row,
        glyph: inkOf(GLYPHS[heads[i]!.steam ? 1 : 0], dense, bright, SMOKE.thin),
        color: (known[key] ||= paint(i, shade, close)),
        // The far side of the house is under it, flames and all; and thin smoke under dense.
        over: (dense > 0.6 && along > hides && along < 4 * hides ? Over.pall : Over.smoke) + 0.9 * dense, // prettier-ignore
        glows: close > 0,
      });
    });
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

/**
 * What burning straw gives off, for the heaps that smolder by day (fires.ts) and the lines of fire by
 * night (lines.ts): smoke that goes with the wind, and sparks.
 */
import { puffLook, sample } from '../../life/exhaust';
import type { WindNow } from '../../life/wind';
import { between, easeOut } from '../../touch/ink';
import type { Pen } from '../../touch/touches';
import { type Climb, climbed, windAt } from '../../rise/lean';
import type { Spot } from '../land';
import type { FieldScene } from '../scene';

/**
 * Smoke. A fire has about `puffs` in the air, and all of them no more than `most`. The air between
 * the gusts takes them along at `steady` m/s in a wind of strength 1, much slower in a calm
 * (`bends`), and a gust of strength 1 by `gust` more; they take `ease` s to go with it. One is gone
 * after `life` s or `reach` m, whichever share of the two adds up first. `spreads`: how fast they
 * drift apart, m/s; `sways`: how fast the whole plume swings to its sides, m/s, and how often, 1/s.
 */
export const SMOKE = {
  puffs: 40,
  most: 50,
  steady: 2.6,
  bends: 1.4,
  gust: 4.4,
  ease: 0.8,
  life: 24,
  reach: 60,
  spreads: 0.3,
  sways: 0.45,
  sway: 0.5,
  /** The least and the most a gust does to one of them: so it tears. */
  tears: [0.45, 1.5],
  /** How far from the middle of a fire they come up, m. */
  from: 0.75,
  /** Steam off a drowned fire: how much of it next to the smoke, and how many times sooner gone. */
  steam: 0.2,
  thins: 1.7,
  /** How far it is run ahead at first sight, s, and in steps of how many. */
  ahead: 26,
  step: 0.4,
  /** On a map that leans (columns.ts): how high it comes in a calm, m, how much less in a wind of 1, and how soon, s. */
  climbs: { top: 24, less: 9, soon: 7 },
  /** From how much ground to a character, m, every second or third of them is enough. */
  fewer: [1.5, 3],
} as const;
const THICK = puffLook('straw', true),
  STEAM = puffLook('petrol', false);

type Puff = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** The way it drifts by itself, m/s, and how much of a gust it feels. */
  own: Spot;
  feels: number;
  age: number;
  /** How long it has been in the air, s. */
  since: number;
  steam: boolean;
  ordinal: number;
};
/** What smokes, meters east and south of the sky's anchor (land.ts `Ground`). */
export type Fume = {
  x: number;
  y: number;
  /** From its middle to its end, m, if it is a line rather than a heap. */
  long?: Spot;
  /** So far off on its lee side, m, the smoke is seen first: over the flames there is none. */
  lee?: number;
  seed: number;
  /** How much it smokes, and how hot it is, 0-1. */
  smokes: number;
  heat: number;
  /** Oldest first; when the next one leaves, s; and how many have. */
  puffs: Puff[];
  due: number;
  sent: number;
};

/** How fast the air goes between the gusts, m/s. */
const airOf = ({ strength }: WindNow) => SMOKE.steady * strength ** SMOKE.bends;
/** How much older a puff that goes at some speed is after a second, 0-1. */
const aging = (speed: number) => 1 / SMOKE.life + speed / SMOKE.reach;

/** How it climbs. */
export const climbOf = ({ strength }: WindNow): Climb => {
  const { top, less, soon } = SMOKE.climbs;
  return { top: top - less * Math.min(1, strength), soon };
};

export function send(fire: Fume, wind: WindNow, more?: { steam?: boolean; blown?: number }) {
  const ordinal = fire.sent++;
  const own = (tag: number) => sample(fire.seed, ordinal, 51 + tag);
  const [way, off] = [2 * Math.PI * own(0), Math.sqrt(own(1))];
  const [cos, sin] = [Math.cos(way), Math.sin(way)];
  // The whole plume swings from side to side, and less so in a calm.
  const swing =
    SMOKE.sways * wind.strength * Math.sin(ordinal * SMOKE.sway + 7 * sample(fire.seed, 0, 58));
  const blown = more?.blown ?? 0;
  // Anywhere along a line.
  const { long = [0, 0], lee = 0 } = fire;
  const [u, v] = [0, 1].map((axis) => long[axis]! * (2 * own(5) - 1) + lee * wind.dir[axis]!) as [number, number]; // prettier-ignore
  fire.puffs.push({
    x: fire.x + u + cos * off * SMOKE.from,
    y: fire.y + v + sin * off * SMOKE.from,
    vx: cos * blown * (0.6 + 0.4 * own(4)),
    vy: sin * blown * (0.6 + 0.4 * own(4)),
    own: [
      cos * off * SMOKE.spreads - wind.dir[1] * swing,
      sin * off * SMOKE.spreads + wind.dir[0] * swing,
    ],
    feels: between(SMOKE.tears, own(2)),
    age: 0,
    since: 0,
    steam: more?.steam ?? own(3) > fire.heat,
    ordinal,
  });
}

/**
 * Lets the next puffs go, and all of them drift on the wind for `dt` s. What is out has nothing left to
 * steam unless somebody has `tended` it.
 */
export function smoke(fire: Fume, scene: FieldScene, dt: number, share: number, tended = true) {
  const { wind, ground, gust, tilt } = scene;
  const { heat, smokes } = fire;
  const strength = heat + (1 - heat) * (tended ? SMOKE.steam : 0);
  fire.due -= dt;
  const life = 1 / aging(airOf(wind) + 0.3);
  const each = life / (SMOKE.puffs * smokes * share * Math.max(strength, 0.01));
  if (fire.due > each) fire.due = each;
  while (fire.due <= 0) {
    if (strength > 0.02) send(fire, wind);
    fire.due += each * (0.7 + 0.6 * sample(fire.seed, fire.sent, 57));
  }
  const air = airOf(wind);
  const soon = 1 - Math.exp(-dt / SMOKE.ease);
  const climb = tilt && climbOf(wind);
  let old = 0;
  for (const puff of fire.puffs) {
    const pushed = gust(...ground.lngLat([puff.x, puff.y]));
    const blows = climb ? windAt(climbed(climb, puff.since)) : 1;
    const speed = (air + SMOKE.gust * pushed * puff.feels) * blows;
    puff.vx += (wind.dir[0] * speed + puff.own[0] - puff.vx) * soon;
    puff.vy += (wind.dir[1] * speed + puff.own[1] - puff.vy) * soon;
    puff.x += puff.vx * dt;
    puff.y += puff.vy * dt;
    puff.since += dt;
    puff.age += dt * aging(speed) * (puff.steam ? SMOKE.thins : 1);
    if (puff.age >= 1) old++;
  }
  if (old) fire.puffs = fire.puffs.filter(({ age }) => age < 1);
}

/**
 * The puffs as the frame takes them (life/exhaust.ts `PUFF_STRIDE`), and how fast the quickest goes,
 * m/s: the oldest first, so a fresh one goes over it, and what is too much of it goes unseen.
 */
export function puffsOf(
  fires: readonly Fume[],
  { ground, wide }: FieldScene,
  inView: (at: { x: number; y: number }) => boolean,
): { puffs: number[]; fastest: number } {
  const every = 1 + SMOKE.fewer.filter((from) => wide > from).length;
  const all = fires.flatMap(({ puffs }) => puffs).sort((a, b) => b.age - a.age);
  const puffs: number[] = [];
  let fastest = 0;
  for (const puff of all.slice(-SMOKE.most)) {
    if (puff.ordinal % every || !inView(puff)) continue;
    const [lng, lat] = ground.lngLat([puff.x, puff.y]);
    puffs.push(-1, lng, lat, puff.age, puff.steam ? STEAM : THICK);
    fastest = Math.max(fastest, Math.hypot(puff.vx, puff.vy));
  }
  return { puffs, fastest };
}

/** Within some m of the view. */
export function viewed(
  { bounds: [west, south, east, north], ground }: FieldScene,
  outside: number,
) {
  const [[left, top], [right, bottom]] = [
    ground.meters([west, north]),
    ground.meters([east, south]),
  ];
  return ({ x, y }: { x: number; y: number }) =>
    x > left - outside && x < right + outside && y > top - outside && y < bottom + outside;
}

/**
 * Sparks, and how far they fly, m, or characters if that is further: a few with a poke, and a burst
 * with a click, with so many puffs that leave at so many m/s.
 */
export const SPARKS = {
  poke: { many: 3, far: 1.5, seconds: 0.7 },
  click: { many: 16, far: 3.4, seconds: 1.1 },
  characters: 4,
  puffs: 6,
  blown: 1.5,
  colors: [0xfff0b4, 0xffb03c, 0xf06a1e, 0x9c3414],
  marks: ['*', '+', "'", '.'],
  /** How near a click has to be to the fire, m and characters. */
  near: [2.4, 3],
} as const;

export type Burst = { born: number; seed: number; many: number; far: number; seconds: number };
/** The color `at` 0-1 of the way through some. */
export function blend(colors: readonly number[], at: number): number {
  const place = Math.min(1, Math.max(0, at)) * (colors.length - 1);
  const i = Math.min(colors.length - 2, Math.floor(place));
  const [from, to] = [colors[i]!, colors[i + 1]!];
  return [16, 8, 0].reduce(
    (out, by) => out * 256 + Math.round(between([(from >> by) & 255, (to >> by) & 255], place - i)),
    0,
  );
}
/** They fly outward, every way there is, quick at first, and die down. */
export function drawSparks({ age, wide, tall, mark }: Pen, { seed, many, far, seconds }: Burst) {
  const { colors, marks, characters } = SPARKS;
  const reach = Math.max(far, characters * wide);
  for (let i = 0; i < many; i++) {
    const own = (tag: number) => sample(seed, i, 61 + tag);
    const lives = seconds * between([0.55, 1], own(0));
    if (age >= lives) continue;
    const way = (2 * Math.PI * (i + 0.8 * own(1))) / many;
    const off = reach * between([0.35, 1], own(2)) * easeOut(age / lives, 2.4);
    const at = age / lives;
    mark(
      marks[Math.min(marks.length - 1, Math.floor(at * marks.length))]!,
      (Math.cos(way) * off) / wide,
      (Math.sin(way) * off) / tall,
      blend(colors, at),
      true,
    );
  }
}

/** Where a pond's boat goes round it and lies at its bank, and where on that bank egrets come down. */
import type { Spot } from '../fields/land';
import { sample } from '../life/random';
import { alongLine, lengthsOf, off, unit } from './ways';

export const BOAT = {
  /** How far out from the middle toward the bank it goes round, and lies at night, 0-1. */
  round: 0.62,
  lies: 0.95,
  /** With a few strokes it gets so far, m, in so long, s; then it drifts for a moment. */
  gets: 17,
  strokes: 30,
  rests: 12,
} as const;
export const EGRETS = {
  /** One for so much water, m², and so many at one pond at most. */
  each: 3000,
  most: 3,
  /** It stands at one place for so long, s, and flies to the next this fast, m/s. */
  stays: [35, 95],
  flies: 6,
  /** How far back from the water it stands, m, and how high it flies over. */
  back: 0.35,
} as const;
const Dice = { stays: 761, place: 762, looks: 763 } as const;

export type Bank = {
  ring: readonly Spot[];
  far: Float64Array;
  /** How much water it holds, m², and its middle. */
  area: number;
  middle: Spot;
};

export function bankOf(corners: readonly Spot[]): Bank {
  let [area, x, y] = [0, 0, 0];
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % corners.length]!;
    const part = a[0] * b[1] - b[0] * a[1];
    area += part / 2;
    x += ((a[0] + b[0]) * part) / 6;
    y += ((a[1] + b[1]) * part) / 6;
  });
  // The way round it that has the water on the right, as the map lies.
  const way = area < 0 ? [...corners].reverse() : corners;
  const ring = [...way, way[0]!];
  return { ring, far: lengthsOf(ring), area: Math.abs(area), middle: [x / area, y / area] };
}

/** How far it is from the middle of a pond to its bank, m, that way. */
function reach({ ring, middle: [x, y] }: Bank, [u, v]: Spot): number {
  let least = Infinity;
  for (let i = 1; i < ring.length; i++) {
    const [ax, ay] = [ring[i - 1]![0] - x, ring[i - 1]![1] - y];
    const [bx, by] = [ring[i]![0] - ring[i - 1]![0], ring[i]![1] - ring[i - 1]![1]];
    const across = u * by - v * bx;
    if (!across) continue;
    const far = (ax * by - ay * bx) / across;
    const along = (ax * v - ay * u) / across;
    if (far > 0 && along >= 0 && along <= 1) least = Math.min(least, far);
  }
  return Number.isFinite(least) ? least : 0;
}

export type Loop = { line: readonly Spot[]; far: Float64Array; lies: Spot; along: Spot };
const TURNS = 40;
/** The boat's way round a pond, closed, and where it lies. */
export function loopOf(bank: Bank): Loop {
  const { middle, ring, far } = bank;
  const out = Array.from({ length: TURNS }, (_, i) => {
    const turn = (i / TURNS) * 2 * Math.PI;
    const way: Spot = [Math.cos(turn), Math.sin(turn)];
    return { way, long: reach(bank, way) };
  });
  const line = [...out, out[0]!].map(({ way }, i): Spot => {
    // As far out as those beside it on the average, so that no corner is sharp.
    let long = 0;
    for (let near = -2; near <= 2; near++) long += out[(i + near + TURNS) % TURNS]!.long / 5;
    return off(middle, way, BOAT.round * Math.min(long, 1.25 * out[i % TURNS]!.long));
  });
  // In the middle of its longest side.
  let best = 1;
  for (let i = 2; i < ring.length; i++) if (far[i]! - far[i - 1]! > far[best]! - far[best - 1]!) best = i; // prettier-ignore
  const { at, way } = alongLine(ring, far, (far[best]! + far[best - 1]!) / 2);
  const lies: Spot = [middle[0] + (at[0] - middle[0]) * BOAT.lies, middle[1] + (at[1] - middle[1]) * BOAT.lies]; // prettier-ignore
  return { line, far: lengthsOf(line), lies, along: way };
}

/** Where on its round the boat is at a time, how fast it goes, m/s, and whether somebody paddles. */
export function roundAt({ line, far }: Loop, time: number) {
  const { gets, strokes, rests } = BOAT;
  const nth = Math.floor(time / (strokes + rests));
  const into = time - nth * (strokes + rests);
  const t = Math.min(1, into / strokes);
  const long = far.at(-1)!;
  const gone = (nth + t * t * (3 - 2 * t)) * gets;
  const { at, way } = alongLine(line, far, gone - long * Math.floor(gone / long));
  return { at, way, speed: ((6 * t * (1 - t)) / strokes) * gets, paddles: t < 0.85 };
}

/** Where an egret is at a time, by its own dice: at a place on the bank, or on its way to the next. */
export type EgretNow = { at: Spot; way: Spot; flies: boolean; next: number };
export function egretAt(bank: Bank, seed: number, time: number): EgretNow {
  const [least, most] = EGRETS.stays;
  // Each has a rhythm of its own.
  const stays = least + (most - least) * sample(seed, 0, Dice.stays);
  const own = time / stays + sample(seed, 1, Dice.stays);
  const nth = Math.floor(own);
  const since = (own - nth) * stays;
  const next = (nth + 1 - own) * stays;
  const place = (n: number) => {
    const { at, way } = alongLine(bank.ring, bank.far, sample(seed, n & 0xffff, Dice.place) * bank.far.at(-1)!); // prettier-ignore
    return { at: off(at, way, 0, -EGRETS.back), way };
  };
  const [from, to] = [place(nth - 1), place(nth)];
  const [dx, dy] = [to.at[0] - from.at[0], to.at[1] - from.at[1]];
  const takes = Math.hypot(dx, dy) / EGRETS.flies;
  if (since < takes) {
    const t = since / takes;
    // Slow at both ends, and in a bow.
    const p = t * t * (3 - 2 * t);
    const bow = 0.12 * Math.sin(Math.PI * p) * (sample(seed, nth & 0xffff, Dice.looks) - 0.5) * 2;
    const slope = 0.12 * Math.PI * Math.cos(Math.PI * p) * (bow < 0 ? -1 : 1);
    return {
      at: [from.at[0] + dx * p - dy * bow, from.at[1] + dy * p + dx * bow],
      way: unit([dx - dy * slope * 0.5, dy + dx * slope * 0.5]),
      flies: true,
      next,
    };
  }
  // It looks out over the water, and now and then the other way along the bank.
  const look = 0.9 * Math.sin(sample(seed, nth * 8 + Math.floor(since / 9), Dice.looks) * 2 * Math.PI); // prettier-ignore
  const [u, v] = to.way;
  return {
    at: to.at,
    way: unit([-v * Math.cos(look) + u * Math.sin(look), u * Math.cos(look) + v * Math.sin(look)]),
    flies: false,
    next,
  };
}

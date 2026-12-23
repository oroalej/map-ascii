/**
 * Little rain clouds (SPEC.md §4 "Holds"): one grows where the ground is held, rains for as long as
 * it is, then drifts off with the wind and clears puff by puff, and the ground dries. All of it goes
 * by the clock, so there is nothing to step.
 */
import { MOST_BURSTS, type Cloudburst } from '../life/cloudburst';
import { rainDrop, rainGlyphIndex, type WindNow } from '../life/wind';
import { rainGlyphs } from '../theme';
import { characterMeters, easeOut } from './ink';
import type { LiveTouch, Pen } from './touches';

/** Seconds, except where it says so. */
const LITTLE_CLOUD = {
  /** How far round the middle it rains: so many characters, within so many meters. */
  characters: 8,
  meters: [6, 16],
  grows: 0.8,
  /** From the first drops to the full rain. */
  starts: [0.5, 1.2],
  /** The longest it rains while it is held, and how much longer once it is let go. */
  held: 25,
  after: 4,
  /** How long the rain takes to stop, the cloud to clear, and the ground to soak and to dry. */
  stops: 0.7,
  clears: 1.2,
  soaks: 4,
  dries: 45,
  /** How far a wind of strength 1 carries it in one, m. */
  drift: 1.2,
  /** How thick its drops are beside the city's rain: there is little room for them. */
  drops: 1.5,
} as const;

const [EDGE, BODY, FOOT, DROP] = [0xdfe6ee, 0x9aa6b4, 0x5f6b7a, 0x8aa4c4];
/**
 * Its puffs, the first there first and gone last: how far east and how wide, in radii of the round,
 * and how high beside the highest.
 */
const PUFFS = [
  [0, 0.36, 1],
  [0.45, 0.3, 0.78],
  [-0.46, 0.28, 0.7],
  [0.82, 0.2, 0.45],
  [-0.8, 0.2, 0.5],
] as const;

type Cloud = {
  id: number;
  at: readonly [number, number];
  radiusM: number;
  born: number;
  released: number;
  wind: WindNow;
};

const ramp = (from: number, to: number, at: number) =>
  Math.min(1, Math.max(0, (at - from) / (to - from)));

/** How old it is, and how old when the rain begins to stop: longer after a hold, never at once. */
function agesOf({ born, released }: Cloud, now: number) {
  const held = Math.min((released - born) / 1000, LITTLE_CLOUD.held);
  const ends = Math.max(held, LITTLE_CLOUD.starts[1]) + LITTLE_CLOUD.after;
  return { age: Math.max(0, now - born) / 1000, ends };
}

const rainAt = (age: number, ends: number) =>
  ramp(...LITTLE_CLOUD.starts, age) * (1 - ramp(ends, ends + LITTLE_CLOUD.stops, age));

/** Where the wind has it: it stays put until it is let go. */
function carried({ at: [lng, lat], wind }: Cloud, age: number, ends: number): [number, number] {
  const meters = Math.max(0, age - ends + LITTLE_CLOUD.after) * LITTLE_CLOUD.drift * wind.strength;
  const degrees = meters / 111_320;
  return [
    lng + (wind.dir[0] * degrees) / Math.cos((lat * Math.PI) / 180),
    lat - wind.dir[1] * degrees,
  ];
}

/** Over the far side of its round, so whoever is in there stays in sight under the drops. */
function draw({ mark, wide, tall }: Pen, cloud: Cloud, age: number, ends: number) {
  const [across, down] = [cloud.radiusM / wide, cloud.radiusM / tall];
  const foot = Math.round(-0.7 * down);
  const rows = Math.min(9, 2.8 + 0.26 * across);
  const left = ends + LITTLE_CLOUD.clears - age;
  const puffs = PUFFS.map(([east, width, height], i) => {
    const size = easeOut(ramp(0.1 * i, 0.1 * i + 0.4, age)) * ramp(0, 0.6, left - 0.15 * i);
    const breath = 0.3 * Math.sin(1.7 * age + 2 * i);
    return {
      x: east * across,
      half: size * (width * across + 0.5 + breath),
      rows: size * (1 + (rows - 1) * height + breath),
    };
  });
  // Flat below and round on top: how many rows of it stand over each column.
  const reach = Math.ceil(1.2 * across);
  const tops = Array.from({ length: 2 * reach + 1 }, (_, i) =>
    puffs.reduce((most, puff) => {
      const off = (i - reach - puff.x) / puff.half;
      const over = off * off < 1 ? puff.rows * Math.sqrt(1 - off * off) : 0;
      return Math.max(most, Math.round(over));
    }, 0),
  );
  tops.forEach((here, i) => {
    const x = i - reach;
    for (let row = 0; row < here; row++) {
      const top = row > 0 && row === here - 1;
      const [starts, stops] = [row >= (tops[i - 1] ?? 0), row >= (tops[i + 1] ?? 0)];
      if (starts || stops)
        mark(starts && stops ? '-' : top ? '.' : starts ? '(' : ')', x, foot - row, EDGE);
      else if (top) mark('-~-'.at(x % 3)!, x, foot - row, EDGE);
      else if (!row) mark('_.-_'.at(x % 4)!, x, foot, FOOT);
      // A space hides what is behind it.
      else mark((5 * x + 3 * row) % 11 ? ' ' : '~', x, foot - row, BODY);
    }
  });

  const slant = cloud.wind.dir[0];
  const drop = rainGlyphs[rainGlyphIndex(cloud.wind.dir)]!;
  const rain = LITTLE_CLOUD.drops * rainAt(age, ends);
  for (let y = foot + 1; y < down; y++)
    for (let x = -Math.floor(across); x <= across; x++)
      if (
        (x / across) ** 2 + (y / down) ** 2 < 1 &&
        rainDrop(x + 97 * cloud.id, y, age, rain, slant)
      )
        mark(drop, x, y, DROP);
}

const NONE: readonly Cloudburst[] = [];

/** The clouds there are, and the ground still wet from those there were. */
export class LittleClouds {
  private serial = 0;
  private clouds: Cloud[] = [];

  /** One over a place, for as long as it is held. What comes back lets go of it. */
  start(at: readonly [number, number], zoom: number, wind: WindNow, now: number) {
    const [least, most] = LITTLE_CLOUD.meters;
    const wide = characterMeters({ at: [at[0], at[1]] }, { zoom })[0];
    const radiusM = Math.min(most, Math.max(least, LITTLE_CLOUD.characters * wide));
    const cloud = { id: ++this.serial, at, radiusM, born: now, released: Infinity, wind };
    this.clouds = [...this.clouds, cloud].slice(-MOST_BURSTS);
    return (then: number) => {
      cloud.released = then;
    };
  }

  drawn(now: number): LiveTouch[] {
    return this.clouds.flatMap((cloud) => {
      const { age, ends } = agesOf(cloud, now);
      const seconds = ends + LITTLE_CLOUD.clears;
      if (age >= seconds) return [];
      const at = carried(cloud, age, ends);
      const { id } = cloud;
      return { id, age, at, seconds, layer: 'over', draw: (pen) => draw(pen, cloud, age, ends) };
    });
  }

  /** What falls from them. The ground stays wet where it last rained. */
  bursts(now: number): readonly Cloudburst[] {
    if (!this.clouds.length) return NONE;
    this.clouds = this.clouds.filter((cloud) => {
      const { age, ends } = agesOf(cloud, now);
      return age < ends + LITTLE_CLOUD.dries;
    });
    return this.clouds.map((cloud) => {
      const { age, ends } = agesOf(cloud, now);
      const [from] = LITTLE_CLOUD.starts;
      return {
        id: cloud.id,
        at: carried(cloud, Math.min(age, ends), ends),
        radiusM: cloud.radiusM,
        rain: rainAt(age, ends),
        wet:
          ramp(from, from + LITTLE_CLOUD.soaks, Math.min(age, ends)) *
          (1 - ramp(ends, ends + LITTLE_CLOUD.dries, age)),
      };
    });
  }

  clear() {
    this.clouds.length = 0;
  }
}

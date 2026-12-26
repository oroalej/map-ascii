/**
 * The steam off hot springs (SPEC.md §4 "Hot springs"): it comes up all over the warm pools, drifts with
 * the wind and its gusts, and thins out. How much there is goes by how cold the air is, so it stands thick
 * over the water in the early morning and is a wisp or two at noon. The puffs of all pools are one body
 * (rise/plume.ts).
 */
import type { Ground, Spot } from '../../fields/land';
import { sample } from '../../life/random';
import { clamp } from '../../math';
import { leanAt, type Climb, type Lean } from '../../rise/lean';
import { type Head, type Look, Plume, viewFrom } from '../../rise/plume';
import type { LiveTouch } from '../../touch/touches';
import { inside } from '../../wildlife/plane';
import type { WildScene } from '../../wildlife/scene';
import { placeIn, type Bath, type Pool } from './plan';

/**
 * `most` puffs are in the air over all pools together, on the coldest morning. The air takes them along at
 * `steady` m/s in a wind of strength 1, a gust of 1 by `gust` more, and they take `ease` s to go with it.
 * One is gone after `life` s or `reach` m, whichever share of the two adds up first.
 */
export const STEAM = {
  most: 64,
  /** So many of them to a m² of the hottest water. */
  each: 0.3,
  steady: 0.9,
  gust: 2,
  ease: 1.1,
  life: 11,
  reach: 26,
  /** How fast they drift apart by themselves, m/s. */
  spreads: 0.22,
  /** How wide one is at first, m, how much it grows, m for each s^⅔, and how thick it is at most. */
  size: 1.15,
  grows: 0.55,
  dense: [0.6, 1.05],
  /** How high it comes in a calm, m, how much less in a wind of 1, and how soon, s. */
  climbs: { top: 9, less: 4, soon: 5 },
  /** How far it is run ahead at first sight, s, and in steps of how many. */
  ahead: 12,
  step: 0.4,
  /** From how much ground a character covers on there is none, m, and none of less than that. */
  far: 3.2,
  least: 0.02,
  /** A click sends so many up at once, so fast to all sides, m/s. */
  puffs: 7,
  blown: 1.1,
} as const;
/** How much steams over the day, by the hour: the air is coldest just after sunrise. */
const DAY = [[0, 0.8], [5, 0.96], [6.5, 1], [9, 0.62], [12, 0.24], [15, 0.2], [18, 0.45], [21, 0.72], [24, 0.8]] as const; // prettier-ignore
const LOOK: Look = { tones: [0x8d9ca2, 0xf6fbfb], glyphs: '0Oo*c~- ' };
const FLAT: Lean = { from: [0, 0], larger: () => 1, out: 1 };

/** How much the pools steam, 0-1.3: more in the cool months and in the rain, less where the wind dries it off. */
export function steaming({ minutes, rain, wind, moment }: Pick<WildScene, 'minutes' | 'rain' | 'wind' | 'moment'>): number {
  const hour = (minutes / 60) % 24;
  const i = Math.max(1, DAY.findIndex(([at]) => at >= hour));
  const [[from, a], [to, b]] = [DAY[i - 1]!, DAY[i]!];
  const now = a + ((b - a) * (hour - from)) / (to - from);
  const cool = moment ? 0.12 * Math.cos((2 * Math.PI * moment.getUTCMonth()) / 12) : 0;
  return (now * (1 + cool) + 0.25 * rain) * (1 - 0.45 * clamp(wind?.strength ?? 0));
} // prettier-ignore

type Puff = {
  at: [number, number];
  goes: [number, number];
  own: Spot;
  feels: number;
  heat: number;
  age: number;
  since: number;
  ordinal: number;
};

export class Steam {
  private puffs: Puff[] = [];
  private due = 0;
  private sent = 0;
  private readonly plume = new Plume();
  private readonly warm: readonly Pool[];
  /** How much of all the steam comes off the first of them, the first two, and so on, 0-1. */
  private readonly shares: readonly number[];
  private readonly all: number;

  constructor(
    private readonly bath: Bath,
    private readonly ground: Ground,
    private readonly seed: number,
  ) {
    this.warm = bath.pools.filter(({ heat }) => heat > 0.1);
    let sum = 0;
    const sums = this.warm.map(({ area, heat }) => (sum += area * heat));
    this.shares = sums.map((one) => one / sum);
    this.all = Math.min(STEAM.most, sum * STEAM.each);
  }

  /** What there is of it now, `since` the last frame, s; without that it has been there for a while. */
  update(scene: WildScene, since: number | undefined): LiveTouch | undefined {
    if (scene.wide > STEAM.far || !this.warm.length) return undefined;
    const much = steaming(scene);
    if (since === undefined) {
      this.clear();
      for (let t = 0; t < STEAM.ahead; t += STEAM.step) this.step(scene, much, STEAM.step);
    } else for (let left = since; left > 0; left -= STEAM.step) this.step(scene, much, Math.min(left, STEAM.step)); // prettier-ignore
    if (!this.puffs.length) return undefined;
    const { ground, puffs } = this;
    const [x, y] = this.bath.middle;
    const { bounds: [west, south, east, north], tilt, wind, clock, sunAltitude: sun, minutes } = scene; // prettier-ignore
    const [first, last] = [ground.meters([west, north]), ground.meters([east, south])];
    const middle = [(first[0] + last[0]) / 2, (first[1] + last[1]) / 2] as const;
    const lean = tilt ? leanAt(tilt, [x - middle[0], y - middle[1]]) : FLAT;
    const { climbs, dense: [thin, thick] } = STEAM; // prettier-ignore
    const climb: Climb = { top: climbs.top - climbs.less * clamp(wind?.strength ?? 0), soon: climbs.soon }; // prettier-ignore
    const dense = thin + (thick - thin) * clamp(much);
    const heads = () =>
      puffs.map(({ at, age, since, ordinal, heat }): Head => ({
        ...{ x: at[0] - x, y: at[1] - y, n: ordinal, age, since, climb, look: LOOK },
        size: STEAM.size + STEAM.grows * since ** (2 / 3),
        dense: dense * (0.55 + 0.45 * heat) * Math.min(1, 5 * age) * (1 - age) ** 0.9,
      }));
    const air = { clock, sun, minutes, lean, view: viewFrom(first, last, [x, y]) };
    return {
      ...{ id: this.seed, at: ground.lngLat([x, y]), age: 0, seconds: Infinity },
      ...{ layer: 'over', calm: true },
      draw: (pen) => this.plume.draw(pen, heads, air),
    };
  }

  /** Whether any of it is in a view. */
  shows(bounds: WildScene['bounds']) {
    return this.puffs.some(({ at }) => inside(bounds, this.ground.lngLat(at), STEAM.size));
  }

  private step(scene: WildScene, much: number, dt: number) {
    const { wind, gust, crowd } = scene;
    const { ground } = this;
    const air = STEAM.steady * (wind?.strength ?? 0);
    const dir = wind?.dir ?? ([0, 0] as const);
    const aging = (speed: number) => 1 / STEAM.life + speed / STEAM.reach;
    const most = this.all * Math.min(1, much) * (0.5 + 0.5 * Math.min(1, crowd));
    this.due = Math.min(this.due, 4) - dt;
    if (much > STEAM.least)
      while (this.due <= 0) {
        const nth = this.sent;
        const which = this.shares.findIndex((share) => sample(this.seed, nth, 821) <= share);
        const pool = this.warm[Math.max(0, which)]!;
        this.send(pool, placeIn(pool, this.seed, nth, 0.5));
        this.due += (0.7 + 0.6 * sample(this.seed, nth, 822)) / (aging(air) * most);
      }
    const soon = 1 - Math.exp(-dt / STEAM.ease);
    for (const puff of this.puffs) {
      const { at, goes, own } = puff;
      const speed = air + STEAM.gust * (gust?.(...(ground.lngLat(at))) ?? 0) * puff.feels; // prettier-ignore
      for (const axis of [0, 1] as const) {
        goes[axis] += (dir[axis] * speed + own[axis] - goes[axis]) * soon;
        at[axis] += goes[axis] * dt;
      }
      puff.since += dt;
      puff.age += dt * aging(speed);
    }
    this.puffs = this.puffs.filter(({ age }) => age < 1);
  }

  private send(pool: Pool, at: Spot, blown = 0) {
    const ordinal = this.sent++;
    const own = (tag: number) => sample(this.seed, ordinal, 823 + tag);
    const way = 2 * Math.PI * own(0);
    const [cos, sin] = [Math.cos(way), Math.sin(way)];
    const drifts = STEAM.spreads * Math.sqrt(own(1));
    this.puffs.push({
      at: [at[0], at[1]],
      goes: [cos * blown, sin * blown],
      own: [cos * drifts, sin * drifts],
      feels: 0.5 + own(2),
      ...{ heat: pool.heat, age: 0, since: 0, ordinal },
    });
  }

  /** Somebody stirs the water there. */
  puff(at: Spot) {
    const pool = this.bath.poolAt(at);
    if (!pool || pool.heat <= 0.1) return;
    for (let i = 0; i < STEAM.puffs; i++) this.send(pool, at, STEAM.blown);
  }
  clear() {
    this.puffs = [];
    this.due = 0;
  }
}

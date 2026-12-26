/**
 * The steam out of the vents of a factory (SPEC.md §4 "Fans, silos and steam"): puff after puff goes
 * the wind's way, grows and thins out. Those of all its vents are one body (rise/plume.ts).
 */
import { sample } from '../../life/random';
import type { Spot } from '../../fields/land';
import { clamp } from '../../math';
import type { Climb } from '../../rise/lean';
import type { Head, Look } from '../../rise/plume';
import type { WildScene } from '../../wildlife/scene';

export const STEAM = {
  /** One leaves each vent every so many s, and is gone after so many. */
  every: 0.7,
  life: 7,
  /** How fast it drifts in a wind of 1 and by itself, m/s, and how much faster in a gust. */
  steady: 1.5,
  own: 0.25,
  gust: 2,
  /** How wide it is at first, m, how much it grows, m for each s^⅔, and how thick it is. */
  size: 0.9,
  grows: 0.55,
  dense: 0.95,
  /** How far it is run ahead at first sight, and at most between two frames, s. */
  step: 0.35,
} as const;
const CLIMB: Climb = { top: 11, soon: 4 };
const LOOK: Look = { tones: [0x8d9ca2, 0xf6fbfb], glyphs: '0Oo*c~-' };

type Puff = { at: [number, number]; own: Spot; since: number; n: number };

export class Steam {
  private puffs: Puff[] = [];
  private due = 0;
  private sent = 0;
  constructor(
    private readonly vents: readonly Spot[],
    private readonly seed: number,
  ) {}
  get any() {
    return this.puffs.length > 0;
  }

  /** `since` the last frame, s; without that it has been there for a while. `lngLat` is where the first vent is. */
  goes(
    since: number | undefined,
    works: boolean,
    { wind, gust }: Pick<WildScene, 'wind' | 'gust'>,
    [lng, lat]: readonly [number, number],
  ) {
    if (since === undefined) this.clear();
    const [x, y] = wind?.dir ?? [0, 0],
      speed = STEAM.steady * (wind?.strength ?? 0) + STEAM.gust * (gust?.(lng, lat) ?? 0);
    for (let left = since ?? STEAM.life; left > 1e-6; left -= STEAM.step) {
      const dt = Math.min(left, STEAM.step);
      this.due -= dt;
      if (this.due <= 0) {
        this.due = Math.max(0, this.due + STEAM.every);
        if (works) for (const at of this.vents) this.send(at);
      }
      for (const puff of this.puffs) {
        puff.since += dt;
        puff.at[0] += (x * speed + puff.own[0]) * dt;
        puff.at[1] += (y * speed + puff.own[1]) * dt;
      }
      this.puffs = this.puffs.filter(({ since }) => since < STEAM.life);
    }
  }
  private send([x, y]: Spot) {
    const n = this.sent++,
      turn = 2 * Math.PI * sample(this.seed, n, 831),
      own = STEAM.own * sample(this.seed, n, 832);
    this.puffs.push({ at: [x, y], own: [Math.cos(turn) * own, Math.sin(turn) * own], since: 0, n });
  }
  /** As a plume has them, counted from a place, m. */
  heads([x, y]: Spot): Head[] {
    return this.puffs.map(({ at, since, n }) => {
      const age = since / STEAM.life;
      return {
        ...{ x: at[0] - x, y: at[1] - y, n, age, since, climb: CLIMB, look: LOOK },
        size: STEAM.size + STEAM.grows * since ** (2 / 3),
        dense: STEAM.dense * clamp(5 * age + 0.4) * (1 - age) ** 0.9,
      };
    });
  }
  clear() {
    this.puffs = [];
    this.due = 0;
  }
}

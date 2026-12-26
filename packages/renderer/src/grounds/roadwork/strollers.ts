/**
 * Whoever is out for a walk, a run or a ride on a road that no car may use yet (SPEC.md §4 "Roads being
 * built"): early in the morning and before sunset most of all. Each goes up and down it between the
 * barriers, and stays at home or comes out only there, so nobody is suddenly there or gone. Where they
 * are is a sum over the clock.
 */
import { drawSeedOf, sample } from '../../life/exhaust';
import { SHIRT_PAINTS, walkFlap } from '../../life/people';
import { Paint } from '../../life/vehicles';
import { mod } from '../../math';
import type { Spot } from '../../fields/land';
import { besideWay, type Laid } from './layout';

export const STROLL = {
  /** One for so many m of the road, at most. */
  each: 70,
  /** So far from the barriers they turn round, and so far from its edges they keep, m. */
  turns: 4,
  edge: 1.6,
  /** How fast each goes, m/s, how long a step is, m, and the share of them, 0-1. */
  kinds: [
    { does: 'walks', pace: [1, 1.4], stride: 0.7, share: 0.5 },
    { does: 'runs', pace: [2.3, 3], stride: 1.15, share: 0.25 },
    { does: 'rides', pace: [3.2, 4.6], stride: 1, share: 0.25 },
  ],
  /** How many of them are out from such a minute of the day on, 0-1. */
  out: [
    [0, 0],
    [4.8 * 60, 0.45],
    [5.4 * 60, 0.85],
    [7.2 * 60, 0.35],
    [8.5 * 60, 0.08],
    [15.5 * 60, 0.3],
    [16.4 * 60, 1],
    [18.3 * 60, 0.35],
    [19.2 * 60, 0],
  ],
  /** And the share of those who still set off in the rain; from how hard on it counts. */
  rain: { from: 0.08, share: 0.15 },
  /** If another hour is picked than their walk would have got to, they are asked anew, min. */
  leaps: 12,
} as const;
const Dice = { kind: 1, pace: 2, starts: 3, aside: 4, out: 5, shirt: 6, child: 7 } as const;
const TAG = 0x5709;

/** What share of them is out at such a minute of the day. */
export const outAt = (minutes: number) =>
  STROLL.out.filter(([from]) => minutes >= from).at(-1)?.[1] ?? 0;

export type Stroller = {
  id: number;
  does: 'walks' | 'runs' | 'rides';
  at: Spot;
  way: Spot;
  pace: number;
  flap: number;
  paint: number;
  child: boolean;
};

export class Strollers {
  /** Who set off for the walk they are on, and at what minute of the day that was asked. */
  private readonly asked = new Map<number, { trip: number; minutes: number; out: boolean }>();

  /** Those on it now; an hour that was `picked` stands still while they walk. */
  on(
    walks: Laid['walks'],
    time: number,
    minutes: number,
    rain: number,
    picked = false,
  ): Stroller[] {
    const found: Stroller[] = [];
    for (const [w, { way, wide }] of walks.entries()) {
      const long = way.length - 2 * STROLL.turns;
      for (let i = 0; i < Math.floor(long / STROLL.each); i++) {
        const id = drawSeedOf(TAG + w, i);
        const dice = (what: number) => sample(id, 0, what);
        let left = dice(Dice.kind);
        const kind = STROLL.kinds.find(({ share }) => (left -= share) < 0) ?? STROLL.kinds[0];
        const pace = kind.pace[0] + (kind.pace[1] - kind.pace[0]) * dice(Dice.pace);
        const takes = long / pace;
        const trips = time / takes + 1000 * dice(Dice.starts);
        const trip = Math.floor(trips), gone = trips - trip; // prettier-ignore
        if (!this.isOut(id, trip, minutes, picked ? 0 : (gone * takes) / 60, rain)) continue;
        const back = trip % 2 !== 0;
        const along = STROLL.turns + (back ? 1 - gone : gone) * long;
        const half = wide / 2 - STROLL.edge;
        const pose = besideWay(way, along, half * (2 * dice(Dice.aside) - 1));
        const flap = kind.does === 'rides' ? 0 : walkFlap(gone * long, kind.stride);
        found.push({
          ...{ id, does: kind.does, pace, flap, at: pose.at },
          way: back ? [-pose.way[0], -pose.way[1]] : pose.way,
          paint: SHIRT_PAINTS[Math.floor(dice(Dice.shirt) * SHIRT_PAINTS.length)] ?? Paint.white,
          child: kind.does !== 'runs' && dice(Dice.child) < 0.3,
        });
      }
    }
    return found;
  }

  /** Each makes up their mind at a barrier, and keeps to it until they are at the other. */
  private isOut(id: number, trip: number, minutes: number, since: number, rain: number): boolean {
    const known = this.asked.get(id);
    const began = mod(minutes - since, 24 * 60);
    const leaps = known && Math.abs(mod(known.minutes - began + 720, 1440) - 720) > STROLL.leaps;
    if (known?.trip === trip && !leaps) return known.out;
    const { from, share } = STROLL.rain;
    const out = sample(id, trip, Dice.out) < outAt(began) * (rain > from ? share : 1);
    this.asked.set(id, { trip, minutes: began, out });
    return out;
  }
  clear() {
    this.asked.clear();
  }
}

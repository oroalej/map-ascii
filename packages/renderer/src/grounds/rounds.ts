/**
 * People who come to a ground, go round it with stops on the way, and leave again: visitors of a maze
 * (garden/), and whoever waters young trees (forest/). Where each is comes from the time alone; only
 * whether they set out is kept (setting-off.ts).
 */
import { less, plus, unit, type Way } from '../fields/way';
import type { Spot } from '../fields/land';
import { drawSeedOf, sample } from '../life/random';
import { SettingOff } from './setting-off';

/** So far along their way they stay for so many s, for something. */
export type Stop<Does extends string = string> = { along: number; lasts: number; does: Does };
export type Round<Does extends string = string> = { way: Way; stops: readonly Stop<Does>[] };
export type Out<Does extends string = string> = {
  slot: number;
  id: number;
  /** Which of their rounds it is, and what it is. */
  trip: number;
  round: Round<Does>;
  /** How far along it they are, m; and at which stop, for how long, s, if they are at one. */
  along: number;
  stop: number;
  since: number;
};
type Plan<Does extends string> = {
  tag: number;
  /** How many may be out at a time, and one round takes no longer than so, s. */
  many: number;
  every: number;
  pace: readonly [least: number, most: number];
  /** Those who follow somebody are so far behind at most, m: they too have to get to the end. */
  behind?: number;
  /** The round that one of them goes: the same for the same dice. */
  round: (slot: number, id: number, trip: number) => Round<Does>;
  /** Whether they set out at such a minute of the day. */
  sets: (began: number, id: number, trip: number) => boolean;
};
const Dice = { starts: 11, pace: 12 } as const;

/** Where somebody is on a round, so many s after they set out; undefined once they have left. */
export function onRound({ way, stops }: Round, pace: number, gone: number, behind = 0) {
  let left = gone;
  let from = 0;
  for (const [i, { along, lasts }] of stops.entries()) {
    const walks = (along - from) / pace;
    if (left < walks) return { along: from + left * pace, stop: -1, since: 0 };
    left -= walks;
    if (left < lasts) return { along, stop: i, since: left };
    left -= lasts;
    from = along;
  }
  const along = from + left * pace;
  return along <= way.length + behind ? { along, stop: -1, since: 0 } : undefined;
}
/** How long a round takes, s. */
export const takes = ({ way, stops }: Round, pace: number, behind = 0) =>
  (way.length + behind) / pace + stops.reduce((sum, { lasts }) => sum + lasts, 0);

export class Rounds<Does extends string = string> {
  private readonly held = new Map<number, { trip: number; round: Round<Does> }>();
  private readonly off = new SettingOff();
  constructor(private readonly plan: Plan<Does>) {}

  /** Those out at a shared second; an hour that was `picked` stands still while they walk. */
  on(time: number, minutes: number, picked: boolean): Out<Does>[] {
    const { tag, many, every, pace, behind, round, sets } = this.plan;
    const found: Out<Does>[] = [];
    for (let slot = 0; slot < many; slot++) {
      const id = drawSeedOf(tag, slot);
      const trips = time / every + 1000 * sample(id, 0, Dice.starts);
      const trip = Math.floor(trips);
      const gone = (trips - trip) * every;
      if (!this.off.isOut(id, trip, minutes, picked ? 0 : gone / 60, (began) => sets(began, id, trip))) continue; // prettier-ignore
      let held = this.held.get(slot);
      if (held?.trip !== trip) this.held.set(slot, (held = { trip, round: round(slot, id, trip) }));
      const fast = pace[0] + (pace[1] - pace[0]) * sample(id, trip, Dice.pace);
      const at = onRound(held.round, fast, gone, behind);
      if (at) found.push({ slot, id, trip, round: held.round, ...at });
    }
    return found;
  }
  clear() {
    this.off.clear();
    this.held.clear();
  }
}

/** Somebody sees a turn coming from so far, m. */
const TURNS = 1;
/**
 * Where somebody is on a way, a little to its right, and which way they go there. Where it turns back
 * they get to its middle first, so nobody changes sides at once.
 */
export function poseAlong(way: Way, along: number, aside = 0): { at: Spot; way: Spot } {
  const here = way.spot(along);
  const behind = less(here, way.spot(along - TURNS));
  const sum = plus(less(way.spot(along + TURNS), here), behind, 1);
  const off = aside / (2 * TURNS);
  const on = unit(Math.hypot(...sum) > 0.05 ? sum : behind);
  return { at: [here[0] - sum[1] * off, here[1] + sum[0] * off], way: on };
}

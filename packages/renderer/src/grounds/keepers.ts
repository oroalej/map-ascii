/** Somebody who works on a ground and goes round it by day, stops, writes down how it looks there, and waves back to the visitor. */
import type { EmojiMood } from '@atlas/shared';
import type { Ground, Spot } from '../fields/land';
import { less, plus, unit, type Way } from '../fields/way';
import { walkFlap } from '../life/people';
import type { VisibleAgent } from '../life/simulate';
import { apart, mod } from '../math';
import type { WildScene } from '../wildlife/scene';

export const KEEPER = {
  /** From how much ground a character covers on nobody is seen, m. */
  far: 3,
  /** How fast they go, m/s, and a step, m; so long they walk, and so long they stand and write, s. */
  pace: 0.95,
  stride: 0.7,
  walks: 16,
  reads: 7,
  /** Every so many s they show how it goes, for so long. */
  shows: { every: 28, lasts: 2.8 },
  waves: 2.8,
  /** So near to them a click has to be, m, or so many characters. */
  near: [1.4, 2.5],
} as const;

export type Keeper = {
  id: number;
  /** Closed: its last place is its first. */
  round: Way;
  label: string;
  paint: number;
  /** What they show, one after the other. */
  moods: readonly EmojiMood[];
};

export class Keepers {
  private waved: { id: number; since: number } | undefined;
  constructor(private readonly ground: Ground) {}

  /** Where they are after so many s of work, and what they do there. */
  at({ id, round, label, paint, moods }: Keeper, worked: number, time: number): VisibleAgent {
    const { pace, stride, walks, reads, shows } = KEEPER;
    const each = walks + reads;
    const turn = Math.floor(worked / each), into = worked - turn * each; // prettier-ignore
    const walked = (turn * walks + Math.min(into, walks)) * pace;
    const along = mod(walked, round.length);
    const at = round.spot(along);
    const way = unit(less(round.spot(Math.min(round.length, along + 0.5)), round.spot(Math.max(0, along - 0.5)))); // prettier-ignore
    const still = into >= walks;
    const flap = still ? 0 : walkFlap(walked, stride);
    // They look at what is inside the ring, whichever way round it runs.
    const faces = still ? unit(less(round.spot(mod(along + round.length / 2, round.length)), at)) : way; // prettier-ignore
    const { ground, waved } = this;
    const [lng, lat] = ground.lngLat(at);
    const one: VisibleAgent = {
      ...{ kind: 'person', lng, lat, flap, ahead: ground.lngLat(plus(at, faces)), drawSeed: id, stays: true }, // prettier-ignore
      fieldLabel: `${label} (simulated)`,
      people: [{ figure: 'adult', kind: 'crew', paint, lateral: 0, back: 0, flap }],
      ...(still ? { work: 'note', worked: worked / 3 } : { carries: 'note' }),
    };
    if (waved?.id === id && time >= waved.since && time - waved.since < KEEPER.waves)
      one.emoji = { id: `round/${id}/${waved.since}`, subject: 'person', mood: 'wave', poke: true };
    else {
      const show = Math.floor(time / shows.every);
      if (time - show * shows.every < shows.lasts)
        one.emoji = { id: `round/${id}/${show}`, subject: 'person', mood: moods[show % moods.length]! }; // prettier-ignore
    }
    return one;
  }

  /** The visitor touched a place: whether it was them, who wave then. */
  wave(one: VisibleAgent, at: Spot, { wide, time }: Pick<WildScene, 'wide' | 'time'>): boolean {
    if (apart(this.ground.meters([one.lng, one.lat]), at) >= Math.max(KEEPER.near[0], KEEPER.near[1] * wide)) return false; // prettier-ignore
    this.waved = { id: one.drawSeed!, since: time };
    return true;
  }
  clear() {
    this.waved = undefined;
  }
}

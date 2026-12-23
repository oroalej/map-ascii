/**
 * How people and drivers take being clicked (SPEC.md §4 "Taps"): friendly at first, then worse each
 * time, until they are left alone for a while. Whoever stands in the traffic's way, and a driver who
 * has stopped, is annoyed at once. Pure rules: simulate.ts knows who they are and moves them.
 */
import type { EmojiMood } from '@atlas/shared';
import type { TapReply } from './tap';

export const POKED = {
  /** Someone forgives one poke in this long, s. */
  coolS: 7,
  furious: 3,
  /** Whoever has no space this wide, m, off the carriageway stands in the way of its traffic. */
  roadM: 1.5,
  /** How long whoever is shooed hurries, s, and how much longer each time. */
  hurryS: 2,
  /** How far a driver who is stuck backs up before they try again, m. */
  backM: 2,
  /** How long a parked car's alarm flashes, s, and once it is set off again. */
  alarmS: [3.5, 6],
  /** Whoever stands no further than this before a horn, m, and this far off its line, steps aside. */
  before: { ahead: 7, side: 2 },
} as const;

export class Patience {
  private readonly tempers = new WeakMap<object, { temper: number; at: number }>();
  /** How `owner` takes one more poke, 0-3 (`TapReply`): at least as badly as `from`. */
  poke(owner: object, clock: number, from = 0): number {
    const last = this.tempers.get(owner);
    const left = last ? last.temper - Math.floor((clock - last.at) / POKED.coolS) : -1;
    const temper = Math.min(POKED.furious, Math.max(from, left + 1));
    this.tempers.set(owner, { temper, at: clock });
    return temper;
  }
}

const MOODS = {
  adult: ['wave', 'sideeye', 'angry', 'furious'],
  child: ['wave', 'sideeye', 'scared', 'crying'],
  driver: ['honk', 'impatient', 'angry', 'furious'],
} as const satisfies Record<string, readonly EmojiMood[]>;

/** A street vendor asked to call does so again and again, and only finds it funny. */
export const HAILED = ['happy', 'playful', 'silly', 'silly'] as const satisfies EmojiMood[];

/** What shows on someone of this `temper`. In the road, nobody just looks askance. */
export function takesIt(who: keyof typeof MOODS, temper: number, inRoad = false): TapReply {
  const moods = MOODS[who];
  return { mood: moods[inRoad && who !== 'driver' ? Math.max(2, temper) : temper]!, temper };
}

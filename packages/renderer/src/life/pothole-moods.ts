/**
 * What people say about a pothole (SPEC.md §4 "Potholes"): whoever it splashed is often cross, and
 * sometimes the driver is sorry; and now and then somebody on a ride that went through a deep one
 * says ouch. Nothing here draws from a random stream of the traffic, so all of them move the same
 * whether anybody looks or not.
 */
import type { EmojiMood } from '@atlas/shared';
import { EMOJI } from './emoji';
import { sample } from './random';
import type { Mover, TileLife } from './simulate';
import type { Got } from './soaked';
import type { CraftType } from './vehicles';

export const POTHOLE_MOODS = {
  /** How often the one it got most says something, and each of the others. */
  soaked: 0.95,
  others: 0.3,
  /** How often the driver who did it is sorry. */
  sorry: 0.4,
  /** How often a hole at least so deep, 0-1, gets a word, and out of whom more often. */
  deep: 0.55,
  jolted: 0.2,
  shaken: { jeepney: 0.4, motorcycle: 0.4, tricycle: 0.35, bus: 0.3 } as Partial<
    Record<CraftType, number>
  >,
  /** The same ride has something to say about holes only after so long again, s. */
  every: 45,
  /** How long each takes to find words, s: the driver has to look in the mirror first. */
  after: { soaked: 0.6, sorry: 1.4, jolted: 0.25 },
  moods: {
    adult: ['soaked', 'soaked', 'soaked', 'angry'],
    child: ['soaked', 'soaked', 'crying'],
    cat: ['scared'],
  },
} as const;

const TAGS = { says: 821, mood: 822, sorry: 823, jolted: 824 } as const;

export class PotholeMoods {
  /** How often each came into this, and when somebody aboard last said something. */
  private readonly known = new WeakMap<object, { times: number; at: number }>();

  /** The nearest first, and who drove. */
  splashed(
    got: readonly Got[],
    { life, driver }: { life: TileLife; driver: Mover },
    clock: number,
  ) {
    const { moods, after } = POTHOLE_MOODS;
    let first = true;
    for (const { life, owner } of got) {
      const pet = 'kind' in owner && owner.kind !== 'person';
      if (pet && owner.kind === 'dog') continue;
      const own = this.meets(owner);
      const said = own(TAGS.says) < (first ? POTHOLE_MOODS.soaked : POTHOLE_MOODS.others);
      if (!pet) first = false;
      if (!said) continue;
      const walker =
        'group' in owner ? owner.group?.[0] : 'walker' in owner ? owner.walker : undefined;
      const all = moods[pet ? 'cat' : walker?.figure === 'child' ? 'child' : 'adult'];
      const mood: EmojiMood = all[Math.floor(own(TAGS.mood) * all.length)]!;
      const [wait, subject] = pet ? ([0, 'cat'] as const) : ([after.soaked, 'person'] as const);
      life.requestEmoji(owner, subject, mood, clock, EMOJI.duration, wait, 5, false, true);
    }
    if (first) return;
    const own = this.meets(driver);
    if (own(TAGS.sorry) < POTHOLE_MOODS.sorry && this.may(driver, clock))
      life.requestEmoji(driver, 'driver', 'sorry', clock, EMOJI.duration, after.sorry);
  }

  /** A wheel went through a hole so deep, 0-1. */
  jolted(life: TileLife, m: Mover, depth: number, clock: number) {
    const own = this.meets(m);
    const { deep, jolted, shaken, after } = POTHOLE_MOODS;
    if (depth < deep || own(TAGS.jolted) >= (shaken[m.vehicle!] ?? jolted)) return;
    if (this.may(m, clock))
      life.requestEmoji(m, 'driver', 'jolted', clock, EMOJI.duration, after.jolted);
  }

  /** Draws for the next thing that happens to someone. */
  private meets(owner: { rank: number }) {
    const known = this.known.get(owner) ?? { times: 0, at: -Infinity };
    this.known.set(owner, known);
    const at = known.times++;
    return (tag: number) => sample(Math.floor(owner.rank * 0x1_0000_0000), at, tag);
  }
  private may(m: Mover, clock: number): boolean {
    const known = this.known.get(m)!;
    if (clock - known.at < POTHOLE_MOODS.every) return false;
    known.at = clock;
    return true;
  }
}

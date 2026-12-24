/**
 * How old the asphalt of a street is (SPEC.md §4 "Aging streets"). It is black when it is new, fades
 * to gray over months, and later cracks until it is laid anew. Every street has a round of its own,
 * told from its id and the day alone: so all its pieces agree, in whichever tile they are, and
 * another month needs no days before it. Where the repair crews work it goes by them instead
 * (life/crew-asphalt.ts). Illustrative: nothing is known of any real street's age.
 */
import { sample } from './life/random';

/** 0 is black, `GRAY` is what most streets look like, and 1 is cracked all over. */
export const GRAY = 0.5;

export const PAVEMENT = {
  /** How many days a street's asphalt lasts, from the first to be laid anew to the last. */
  lasts: { main: [900, 1500], side: [1200, 2300] },
  /** After how many days it is gray, and from which share of its time on it cracks. */
  fades: 200,
  cracks: 0.5,
} as const;

/** A street's id (`LifeGeometry.lineIds`) with whether it is a main one: what its age is told from. */
export const paveKey = (id: number, main: boolean) => ((id & ~1) | Number(main)) >>> 0;
/** The street of a key, whether it is a main one or not. */
export const paveStreet = (id: number) => id >>> 1;

/** The asphalt of a street: how many days it lasts, and on which day some of it was laid. */
export type Paving = { lasts: number; laid: number };

export function pavingOf(key: number): Paving {
  const [least, most] = PAVEMENT.lasts[key & 1 ? 'main' : 'side'];
  const lasts = Math.round(least + (most - least) * sample(key, 0, 71));
  return { lasts, laid: Math.floor(lasts * sample(key, 1, 71)) };
}

/** How worn asphalt is after so many days, where it lasts so long. */
export function wearAfter(days: number, lasts: number): number {
  const { fades, cracks } = PAVEMENT;
  const old = (days / lasts - cracks) / (1 - cracks);
  return old > 0 ? GRAY + (1 - GRAY) * Math.min(1, old) : GRAY * Math.min(1, days / fades);
}

/** How worn it is on a day; and on one that is long past nobody knows, so it is gray. */
export function wearOn({ lasts, laid }: Paving, day: number | undefined): number {
  if (day === undefined) return GRAY;
  const days = (((day - laid) % lasts) + lasts) % lasts;
  return wearAfter(days, lasts);
}

/**
 * What the crews' streets look like: those they work on, by id, which are gray but for where they have
 * been or are due; and those places, `PATCH_STRIDE` numbers each.
 */
export type CrewAsphalt = { streets: readonly number[]; patches: Float64Array };
/** From lng, lat to lng, lat along the middle of its lane; how wide it is, m; how worn, 0-1. */
export const PATCH_STRIDE = 6;

import type { Source } from './schemas';

const PUBLIC_ACCESS = new Set(['yes', 'public', 'permissive', 'designated']);
/** Permission to walk through a property does not permit generated street vendors there. */
export function vendorAccessRestricted(tags: Readonly<Record<string, unknown>>): boolean {
  const restricted = (value: unknown) =>
    value !== undefined && value !== '' && (typeof value !== 'string' || !PUBLIC_ACCESS.has(value));
  return (
    tags.ownership === 'private' ||
    restricted(tags.access) ||
    (tags.foot !== 'use_sidepath' && restricted(tags.foot))
  );
}

/** Generic carried shapes; goods, labels and illustrative hours belong to city packs. */
export const PEDDLER_PROPS = [
  'pole-buckets',
  'basket',
  'head-tray',
  'chest-tray',
  'box-cart',
  'fry-cart',
  'flatbed-cart',
] as const;
export type PeddlerProp = (typeof PEDDLER_PROPS)[number];
export type PeddlerHours = { from: number; to: number };
/** What a buyer walks off with, in one hand. */
export const PEDDLER_SERVINGS = ['cup', 'cone', 'stick', 'egg'] as const;
export type PeddlerServing = (typeof PEDDLER_SERVINGS)[number];
/** Who comes to a call: when nothing is said, anybody, up to five, in a hurry, whenever it is heard. */
export type PeddlerBuyers = {
  who?: 'adults' | 'children';
  /** At least half as many come, and fewer late at night (life/buyers.ts). */
  most?: number;
  pace?: 'walk' | 'run';
  /** At any other time one of them comes, or nobody. */
  when?: 'hot-afternoon';
};
/**
 * A syllable a peddler can sing out: a vowel, with a consonant before it, after it, or both. With
 * the vowel written two or three times the call is drawn out: slow, low and long.
 */
export const SHOUT_SYLLABLE = /^[bdghklmnpt]?([aeiou])\1{0,2}[klmnpt]?$/;
export type PeddlerConfig = {
  id: string;
  label: string;
  prop: PeddlerProp;
  hours: PeddlerHours | PeddlerHours[];
  lines: ('street' | 'path' | 'plaza')[];
  perTile: 1 | 2;
  share?: number;
  call?: 'voice' | 'bell';
  /** The syllables of the call they sing out; the last one is long. */
  shout?: string[];
  /** What those who come to the call get; without it nobody comes. */
  serves?: PeddlerServing;
  buyers?: PeddlerBuyers;
  weather?: { rain?: number; heat?: number; wind?: number };
  near?: { kind: 'stop' | 'terminal'; reach: number };
  lamp?: boolean;
  /** Their goods steam. */
  steam?: boolean;
  /** Their cart's parasol is open in the sun as well, not only in the rain. */
  parasol?: boolean;
  emoji?: { heat?: 'cool' };
  source: Source[];
};

/** Splits wrapping intervals for validation without conflating 24:00 with 00:00. */
export function peddlerHourParts(hours: PeddlerHours): [number, number][] {
  return hours.from < hours.to
    ? [[hours.from, hours.to]]
    : [
        [hours.from, 24],
        [0, hours.to],
      ];
}

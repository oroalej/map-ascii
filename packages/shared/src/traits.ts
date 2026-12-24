/**
 * What somebody is like. It follows from who they are, stays with them for as long as they are around,
 * and shows in how they feel, what they say and how much of it. Whoever has none is like anybody.
 */
export const TRAITS = ['joker', 'shy', 'grumbler', 'chatty', 'sleepyhead', 'singer'] as const;
export type Trait = (typeof TRAITS)[number];

/** Of every hundred people so many are like nothing in particular, and so many like that. */
const PLAIN = 33;
const SHARES: readonly (readonly [Trait, number])[] = [
  ['joker', 14],
  ['shy', 11],
  ['grumbler', 14],
  ['chatty', 12],
  ['sleepyhead', 8],
  ['singer', 8],
];

/** By `rank`, which somebody keeps wherever they go; `member` tells apart those who walk together. */
export function traitOf(rank: number, member = 0): Trait | undefined {
  const v = Math.sin((rank + member * 0.377) * 12.9898) * 43758.5453;
  let left = (v - Math.floor(v)) * 100 - PLAIN;
  if (left < 0) return undefined;
  return SHARES.find(([, share]) => (left -= share) < 0)?.[0];
}

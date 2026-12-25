/** Where those stand and sit whom a parade salutes: beside its route, right before the end of it. */
import type { StreetRoute } from '@atlas/shared';
import { segmentEnds } from './formation-lane';
import { segmentIndex } from './procession';

/** How long and deep a stand is, and how far from the end of the route the first place for one is, m. */
export const STAND = { length: 24, depth: 5, before: 6, within: 160 } as const;

export type ReviewingStand = {
  /** m along the route. */
  from: number;
  to: number;
  side: 'left' | 'right';
};

/** The place nearest the end that has room for one between the street and what stands beside it. */
export function reviewingStand(route: StreetRoute): ReviewingStand | undefined {
  const { segments, length_m } = route;
  const ends = segmentEnds(route);
  const verge = (s: number, side: 'left' | 'right') =>
    segments[segmentIndex(ends, s) - 1]?.verge_m?.[side] ?? 0;
  const { length, depth, before, within } = STAND;
  for (let to = length_m - before; to - length > Math.max(0, length_m - within); to -= 4)
    for (const side of ['left', 'right'] as const) {
      let free = true;
      for (let s = to - length; free && s <= to; s += 4) free = verge(s, side) >= depth;
      if (free) return { from: to - length, to, side };
    }
  return undefined;
}

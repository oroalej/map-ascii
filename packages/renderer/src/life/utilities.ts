/** Static utility fixtures. All topology and support positions are already baked. */
import {
  bandVisibility,
  UTILITY_ZOOM,
  type UtilityRecord,
  type UtilityPole,
  type UtilitySpan,
  type UtilityPoint,
} from '@atlas/shared';
import { sameReferenceMembers } from '../cache-inputs';

export type UtilityFixture =
  { kind: 'utility-pole'; pole: UtilityPole } | { kind: 'utility-span'; span: UtilitySpan };

/** Full endpoints make a span independent of the endpoint tiles' residency. */
export function utilityFixtures(records: readonly UtilityRecord[]): UtilityFixture[] {
  const poles = new Map<string, UtilityPole>(),
    spans = new Map<string, UtilitySpan>();
  for (const r of records) {
    if (r.kind === 'pole') poles.set(r.pole.id, r.pole);
    else {
      spans.set(r.span.id, r.span);
      poles.set(r.span.from.id, r.span.from);
      poles.set(r.span.to.id, r.span.to);
    }
  }
  return [
    ...[...poles.values()]
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .map((pole): UtilityFixture => ({ kind: 'utility-pole', pole })),
    ...[...spans.values()]
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .map((span): UtilityFixture => ({ kind: 'utility-span', span })),
  ];
}

/** Cache the merged network only while the contributing payload references remain identical. */
export function createUtilityFixtureCache() {
  let previous: readonly (readonly UtilityRecord[])[] = [],
    result: UtilityFixture[] = [];
  return (groups: readonly (readonly UtilityRecord[])[]) => {
    if (sameReferenceMembers(groups, previous)) return result;
    previous = groups.slice();
    // Conversion already deduplicates poles and spans, including buffered tile copies.
    result = utilityFixtures(groups.flat());
    return result;
  };
}

/** Liang–Barsky clipping, including horizontal/vertical and zero-length segments. */
export function clipUtilityLine(
  a: UtilityPoint,
  b: UtilityPoint,
  cols: number,
  rows: number,
): [UtilityPoint, UtilityPoint] | null {
  if (![...a, ...b].every(Number.isFinite) || cols <= 0 || rows <= 0) return null;
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  let lo = 0,
    hi = 1;
  for (const [p, q] of [
    [-dx, a[0]],
    [dx, cols - 1e-6 - a[0]],
    [-dy, a[1]],
    [dy, rows - 1e-6 - a[1]],
  ] as const) {
    if (p === 0) {
      if (q < 0) return null;
    } else if (p < 0) lo = Math.max(lo, q / p);
    else hi = Math.min(hi, q / p);
  }
  return lo > hi
    ? null
    : [
        [a[0] + dx * lo, a[1] + dy * lo],
        [a[0] + dx * hi, a[1] + dy * hi],
      ];
}
export const utilityOpacity = (zoom: number) =>
  Math.round(bandVisibility(UTILITY_ZOOM, zoom) * 255);

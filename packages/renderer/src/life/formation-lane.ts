/** How much room a street event's formation has along its route, and where in it everybody goes. */
import { PROCESSION_GEOMETRY, type StreetRoute } from '@atlas/shared';

const { person, probePadding, clearanceMargin, columnPitch } = PROCESSION_GEOMETRY;
/** What the outermost files need on top of the way between them, m. */
const EDGES = person.width + 2 * (probePadding + clearanceMargin);
/** Up to this share of a route may be too narrow for as many abreast: there they squeeze through. */
const NARROW = 0.2;
/** How far ahead of a narrow place they begin to close up, and the way it is looked at, m. */
const REACH = 8,
  EACH = 4;
/** On a wide street a parade dresses its ranks at arm's length: so much more than side by side. */
const DRESSED = { parade: 1.5, procession: 1 } as const;

type Sides = readonly [left: number, right: number];

/** What is free to the left and right of the route's line, m: whatever stands close has no verge. */
function sidesOf(
  { width_m, clear_m, verge_m }: StreetRoute['segments'][number],
  minimum: number,
): Sides {
  const half = width_m / 2;
  const clear = Math.min(width_m, clear_m ?? minimum) / 2;
  const free = (verge = 0) => (verge > 0 && clear_m !== undefined ? half : clear);
  return [free(verge_m?.left), free(verge_m?.right)];
}

/** How wide the street is for all but its narrowest places, m. */
function mostly(widths: readonly number[], lengths: readonly number[]) {
  const all = widths.map((width, i) => [width, lengths[i]!] as const).sort((a, b) => a[0] - b[0]);
  let left = NARROW * lengths.reduce((sum, length) => sum + length, 0);
  for (const [width, length] of all) if ((left -= length) < 0) return width;
  return all.at(-1)?.[0] ?? 0;
}

/** How far along a route each of its segments begins, m, and the last one ends. */
export function segmentEnds({ route, length_m }: StreetRoute): number[] {
  const shrink = Math.cos((route[0]![1] * Math.PI) / 180);
  const ends = [0];
  for (let i = 1; i < route.length; i++) {
    const [[lngA, latA], [lngB, latB]] = [route[i - 1]!, route[i]!];
    ends.push(ends[i - 1]! + Math.hypot((lngB - lngA) * shrink, latB - latA));
  }
  const scale = length_m / (ends.at(-1)! || 1);
  return ends.map((end) => end * scale);
}

/**
 * How many go abreast on a route, and `across(s, off)`: how far left of its line somebody goes, `s` m
 * along it, whose place is `off` m left of the middle of the ranks side by side.
 */
export function laneOf(route: StreetRoute, minimum: number, most: number) {
  const sides = route.segments.map((segment) => sidesOf(segment, minimum));
  const ends = segmentEnds(route);
  const lengths = sides.map((_, i) => ends[i + 1]! - ends[i]!);
  const width = mostly(sides.map(([left, right]) => left + right), lengths); // prettier-ignore
  const columns = Math.max(1, Math.min(most, Math.floor((width - EDGES) / columnPitch + 1e-9) + 1));

  // The least within reach of each place, and then the mean of that: narrow in time, and eased.
  const places = Math.ceil(route.length_m / EACH) + 1;
  const near = REACH / EACH;
  const at: Sides[] = [];
  for (let k = 0, i = 0; k < places; k++) {
    while (i < sides.length - 1 && ends[i + 1]! < k * EACH) i++;
    // A short segment between two places counts for both.
    let [left, right] = sides[i]!;
    for (let j = i; j < sides.length && ends[j]! < (k + 1) * EACH; j++) {
      left = Math.min(left, sides[j]![0]);
      right = Math.min(right, sides[j]![1]);
    }
    at.push([left, right]);
  }
  const over = (from: readonly Sides[], join: (sides: readonly Sides[], side: 0 | 1) => number) =>
    from.map((_, k): Sides => {
      const some = from.slice(Math.max(0, k - near), k + near + 1);
      return [join(some, 0), join(some, 1)];
    });
  const least = over(at, (some, side) => Math.min(...some.map((one) => one[side])));
  const room = over(
    least,
    (some, side) => some.reduce((sum, one) => sum + one[side], 0) / some.length,
  );

  const abreast = (columns - 1) * columnPitch;
  const across = (s: number, off: number) => {
    const k = Math.min(places - 1, Math.max(0, s / EACH));
    const [a, b] = [room[Math.floor(k)]!, room[Math.min(places - 1, Math.floor(k) + 1)]!];
    const share = k - Math.floor(k);
    const [left, right] = [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share];
    const spread = abreast
      ? Math.max(0, Math.min(DRESSED[route.kind], (left + right - EDGES) / abreast))
      : 1;
    return (left - right) / 2 + off * spread;
  };
  return { columns, across };
}

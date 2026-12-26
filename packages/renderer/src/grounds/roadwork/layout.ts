/**
 * What a road that isn't open yet has to it (`ClosedRoad`): where barriers stand across it, where they
 * are building, and which stretches of new concrete people can go up and down on foot.
 */
import type { ClosedRoad } from '@atlas/shared';
import type { Spot } from '../../fields/land';
import { less, plus, unit, Way } from '../../fields/way';
import { apart } from '../../math';

/** An end of a road: where it is, and the way on from there into the road. */
export type End = { at: Spot; into: Spot; wide: number; name: string };
export type Laid = {
  /** Those with a barrier across. */
  ends: readonly End[];
  /** Ends of concrete that go on some day: what they build with lies there. */
  stocks: readonly End[];
  /** Where they are building now: along it from its end. */
  site?: { way: Way; end: End } | undefined;
  walks: readonly { way: Way; wide: number; name: string }[];
};

/** Two pieces that touch are one road, m. */
const TOUCH = 1;

/** What there is of them in the year `era`, or today. */
export function layRoads(
  roads: readonly ClosedRoad[],
  meters: (at: Spot) => Spot,
  era?: number,
): Laid {
  const there = roads.filter(({ from = -Infinity }) => era === undefined || from <= era);
  const lines = new Map(there.map((road) => [road, road.line.map((at) => meters(at))]));
  const endOf = (road: ClosedRoad, which: 'start' | 'end'): End => {
    const spots = lines.get(road)!;
    const [at, next] = which === 'start' ? [spots[0]!, spots[1]!] : [spots.at(-1)!, spots.at(-2)!];
    return { at, into: unit(less(next, at)), wide: road.wide, name: road.name ?? road.id };
  };
  const ends = there.flatMap((road) => (road.shut ?? []).map((which) => endOf(road, which)));
  const stocks = there.flatMap((road) => (road.made === 'concrete' && road.shut?.includes('end') ? [endOf(road, 'end')] : [])); // prettier-ignore

  // They are at the newest piece of all, and only in the year that it is of or later.
  const newest = roads.reduce<ClosedRoad | undefined>((best, road) => ((road.from ?? -Infinity) > (best?.from ?? -Infinity) ? road : best), undefined); // prettier-ignore
  const site = newest && lines.has(newest) ? { way: new Way([...lines.get(newest)!].reverse()), end: endOf(newest, 'end') } : undefined; // prettier-ignore

  const walks: { spots: Spot[]; wide: number; name: string }[] = [];
  for (const road of there) {
    if (road.made !== 'concrete') continue;
    const spots = lines.get(road)!;
    const before = walks.find((one) => apart(one.spots.at(-1)!, spots[0]!) < TOUCH);
    if (before) before.spots.push(...spots.slice(1));
    else walks.push({ spots: [...spots], wide: road.wide, name: road.name ?? road.id });
  }
  return { ends, stocks, site, walks: walks.map(({ spots, ...one }) => ({ ...one, way: new Way(spots) })) }; // prettier-ignore
}

/** So far along a way and to its right, m, and which way it goes there. */
export function besideWay(way: Way, along: number, aside: number): { at: Spot; way: Spot } {
  const on = unit(less(way.spot(along + 1), way.spot(along - 1)));
  return { at: plus(way.spot(along), [-on[1], on[0]], aside), way: on };
}

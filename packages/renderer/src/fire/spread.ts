/**
 * How a fire gets from one house to the next: its heat and its embers go with the wind, so the house
 * downwind catches it first, across a yard if it blows hard. In still air only one wall to wall with
 * it does, and late; rain keeps the roofs round it wet.
 */
import { localMetricProjection } from '@atlas/shared';
import type { Meters } from '../life/sky';
import { between } from '../touch/ink';
import type { House } from './blaze';

export const SPREADS = {
  /** No more houses than that burn, all told, and only so near to one that does, m from middle to middle. */
  most: 3,
  near: 32,
  /** Wall to wall with the worst fire, right downwind of it in a hard wind, one catches it after so many s. */
  takes: 22,
  /** How much of its heat gets there without the wind, and how far it reaches then, m, and in a hard wind. */
  still: 0.22,
  reach: [2.5, 11],
  /** How much a downpour keeps of it. */
  rain: 0.8,
  /** No two houses are the same: one takes so much longer, or less. */
  uneven: [0.85, 1.2],
} as const;

/** The wind over it: the way it blows, east and south, 1 long, and how hard (life/wind.ts). */
export type Gale = { dir: Meters; strength: number };
/** How much the wind feeds a fire, 0-1: a calm day does not at all, gusts do all they can. */
export const fanOf = (wind: Gale | undefined) =>
  Math.min(1, Math.max(0, ((wind?.strength ?? 0) - 0.3) / 0.7));

/** A house next to one that burns. */
export type Next = {
  house: House;
  /** How far apart their walls are, m, and which way it is from the fire, east and south, 1 long. */
  gap: number;
  way: Meters;
  /** How far it is from catching fire: at 1 it does. */
  warm: number;
};

/** Those of the others that are near enough. */
export function nextTo(house: House, others: readonly House[]): Next[] {
  const { to } = localMetricProjection(house.at);
  return others.flatMap((other) => {
    const [east, north] = to(other.at);
    const far = Math.hypot(east, north);
    if (other.id === house.id || far > SPREADS.near || far < 0.1) return [];
    const ring = other.ring.map(([x, y]): Meters => [x + east, y - north]);
    const gap = Math.min(apart(house.ring, ring), apart(ring, house.ring));
    if (gap > SPREADS.reach[1]) return [];
    return [{ house: other, gap, way: [east / far, -north / far], warm: 0 }];
  });
}

/** How much nearer to it a house gets in a second, next to one that burns with so much `heat`, 0-1. */
export function warms({ gap, way }: Next, heat: number, wind: Gale | undefined, rain: number) {
  const fan = fanOf(wind);
  const downwind = wind ? Math.max(0, way[0] * wind.dir[0] + way[1] * wind.dir[1]) : 0;
  const carried = fan * downwind ** 1.5;
  const there = Math.max(0, 1 - gap / between(SPREADS.reach, carried));
  const share = SPREADS.still * (1 - fan) + carried;
  return (heat * share * there * (1 - SPREADS.rain * rain)) / SPREADS.takes;
}

/** How far the corners of one outline are from the walls of another, m, at the nearest. */
function apart(corners: readonly Meters[], ring: readonly Meters[]) {
  let least = Infinity;
  for (const [x, y] of corners)
    ring.forEach(([ax, ay], i) => {
      const [bx, by] = ring[(i + 1) % ring.length]!;
      const [ex, ey] = [bx - ax, by - ay];
      const along = ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1);
      const share = Math.min(1, Math.max(0, along));
      least = Math.min(least, Math.hypot(x - ax - share * ex, y - ay - share * ey));
    });
  return least;
}

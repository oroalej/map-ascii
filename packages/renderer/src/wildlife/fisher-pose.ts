/**
 * Where everything of a small boat that fishes is (wildlife/fisher-boat.ts): the boat as it rocks on
 * the water, who is in it, the lamp, and the net on its way in. Meters are east and north of where it
 * stopped first, and ways are radians from the east to the north.
 */
import { sample } from '../life/exhaust';
import { ramp } from '../life/sky';
import { between } from '../touch/ink';
import type { FishBoat } from './fisher-boat';

type Range = readonly [number, number];
export type Place = { x: number; y: number };

/**
 * How far ahead of the boat's middle they stand to fish, paddle and sit by night, and the lamp hangs,
 * m: clear of the bow, over the water.
 */
export const PLACES = { bow: 1.25, paddles: -0.7, stern: -1.35, lamp: 2.9 } as const;
/** How far their hands reach, m, how far with the hand net, and where the round net comes aboard. */
const HANDS = 0.5,
  DIPS = 1.15,
  ABOARD = 0.95;
/** How far it rocks to and fro, m and radians, and how long that takes, s. */
const ROCKS = { along: [0.35, 27], aside: [0.12, 11], way: [0.04, 14] } as const;

export const apart = (a: Place, b: Place) => Math.hypot(a.x - b.x, a.y - b.y);
export const bearing = (from: Place, to: Place) => Math.atan2(to.y - from.y, to.x - from.x);
export const off = ({ x, y }: Place, way: number, far: number): Place => ({
  x: x + Math.cos(way) * far,
  y: y + Math.sin(way) * far,
});
/** What never changes about a boat, by a `tag`. */
export const own = (boat: FishBoat, tag: number, range: Range = [0, 1]) =>
  between(range, sample(boat.spot.seed, tag, 602));

/** Where it lies as it rocks on the water, and which way it points. */
export function pose(boat: FishBoat, clock: number): Place & { way: number } {
  const wave = ([size, seconds]: Range, tag: number) =>
    size * Math.sin((2 * Math.PI * clock) / seconds + 6.3 * own(boat, tag));
  const { way } = boat;
  const at = off(off(boat, way, wave(ROCKS.along, 1)), way + Math.PI / 2, wave(ROCKS.aside, 2));
  return { ...at, way: way + wave(ROCKS.way, 3) };
}
/** Where whoever is aboard stands, and where their hands are. */
export function standing(boat: FishBoat, clock: number): Place {
  const at = pose(boat, clock);
  return off(at, at.way, boat.seat);
}
export const hands = (boat: FishBoat, clock: number) =>
  off(standing(boat, clock), boat.faces, HANDS);
export function lampAt(boat: FishBoat, clock: number): Place {
  const at = pose(boat, clock);
  return off(at, at.way, PLACES.lamp);
}
/** Where the hand net goes into the water, over the side. */
export const dipAt = (boat: FishBoat, clock: number) =>
  off(standing(boat, clock), boat.faces, DIPS);
/** How much of the haul is in, 0-1: it comes in pulls, one hand after the other. */
export function hauledIn({ since, until }: FishBoat, clock: number): number {
  const t = ramp(clock, since, until);
  const pulls = pullsIn(until - since) * 2 * Math.PI;
  return t - (0.7 * Math.sin(t * pulls)) / pulls;
}
const pullsIn = (seconds: number) => Math.round(seconds / 0.62);
/** Which hand pulls, 0 or 1. */
export const pull = ({ since, until }: FishBoat, clock: number) =>
  Math.floor(ramp(clock, since, until) * pullsIn(until - since)) & 1;
/** Where the middle of the net is as it is hauled in. */
export function netAt(boat: FishBoat, clock: number): Place {
  const share = hauledIn(boat, clock);
  const from = standing(boat, clock);
  const end = off(from, bearing(from, boat.target), ABOARD);
  return {
    x: between([boat.target.x, end.x], share),
    y: between([boat.target.y, end.y], share),
  };
}

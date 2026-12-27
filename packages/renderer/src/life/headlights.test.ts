import { expect, it } from 'vitest';
import {
  driversDay,
  IN_EYES,
  hasHeadlights,
  headlightsOf,
  HEADLIGHTS,
  IN_WAY,
  inTheEyes,
  inTheWay,
  leaning,
  type Stander,
} from './headlights';
import type { VisibleAgent } from './simulate';
import type { CraftType } from './vehicles';

const vehicle = (type: CraftType, over: Partial<VisibleAgent> = {}) =>
  ({ kind: 'vehicle', vehicle: type, lng: 0, lat: 0, flap: 0, ...over }) as VisibleAgent;

it('gives lamps to motor vehicles that are out on the road, and to nobody else', () => {
  for (const type of [
    'car',
    'motorcycle',
    'tricycle',
    'jeepney',
    'bus',
    'truck',
    'police',
  ] as const)
    // prettier-ignore
    expect(hasHeadlights(vehicle(type))).toBe(true);
  expect(hasHeadlights(vehicle('bicycle'))).toBe(false);
  expect(hasHeadlights(vehicle('car', { parked: true }))).toBe(false);
  expect(hasHeadlights(vehicle('car', { dim: true }))).toBe(false);
  expect(hasHeadlights(vehicle('locomotive', { kind: 'train' }))).toBe(false);
  expect(hasHeadlights(vehicle('cart', { kind: 'person' }))).toBe(false);
});

it('shines at night, not by day, and under a storm at noon', () => {
  const night = headlightsOf(vehicle('car'), 0, 0, 0)!;
  expect(night).toMatchObject({ reach: HEADLIGHTS.reach, strength: 1, fog: 0, tail: 0 });
  expect(night.off).toBeGreaterThan(0.5);
  expect(headlightsOf(vehicle('car'), 1, 1, 0)).toBeUndefined();
  const storm = headlightsOf(vehicle('car'), 0.3, 1, 0)!;
  expect(storm.strength).toBeGreaterThan(0.5);
  expect(storm.strength).toBeLessThan(1);
});

it('is on by day in hard rain, whatever the sky, and not in a drizzle', () => {
  expect(driversDay(0.8, 0.3)).toBe(0.8);
  expect(headlightsOf(vehicle('car'), driversDay(0.8, 0.3), 1, 0)).toBeUndefined();
  expect(headlightsOf(vehicle('car'), driversDay(0.8, 1), 1, 0)!.strength).toBeGreaterThan(0.5);
  // At night it is as dark as it was.
  expect(driversDay(0, 1)).toBe(0);
});

it('has one narrower and weaker lamp on what is built from a motorcycle', () => {
  const car = headlightsOf(vehicle('car'), 0, 0, 0)!;
  for (const type of ['motorcycle', 'tricycle'] as const) {
    const one = headlightsOf(vehicle(type), 0, 0, 0)!;
    expect(one.off).toBe(0);
    expect(one.reach).toBeLessThan(car.reach);
    expect(one.strength).toBeLessThan(car.strength);
    // Two lamps side by side light more of the road.
    const wide = ({ off, spread }: typeof one) => off + 10 * spread;
    expect(wide(one)).toBeLessThan(wide(car));
  }
});

it('makes a short cone of fog, shorter by day but there, and the light swallowed by it', () => {
  const dark = headlightsOf(vehicle('jeepney'), 0.1, 0.1, 1)!;
  const day = headlightsOf(vehicle('jeepney'), 1, 1, 1)!;
  expect(dark.cone).toBe(18);
  expect(day.cone).toBe(9.5);
  expect(day.strength).toBe(0);
  expect(day.fog).toBeGreaterThan(0.6);
  expect(day.fog).toBeLessThan(dark.fog);
  expect(dark.reach).toBeLessThan(0.6 * HEADLIGHTS.reach);
  // The thinner the fog where it drives, the fainter; and none in clear air.
  const half = HEADLIGHTS.thick / 2;
  expect(headlightsOf(vehicle('jeepney'), 1, 1, half)!.fog).toBeCloseTo(day.fog / 2);
  expect(headlightsOf(vehicle('jeepney'), 1, 1, 0)).toBeUndefined();
  const braking = vehicle('jeepney', { lamps: { kind: 'brake' } });
  expect(headlightsOf(braking, 1, 1, 1)!.tail).toBeGreaterThan(day.tail);
});

it('comes from the side of the lamp that burns, or burns better', () => {
  expect(leaning({ off: 0.7, lamps: [1, 1] })).toBe(0);
  expect(leaning({ off: 0.7, lamps: [0, 1] })).toBeCloseTo(0.7);
  expect(leaning({ off: 0.7, lamps: [1, 0] })).toBeCloseTo(-0.7);
  expect(leaning({ off: 0.7, lamps: [1, 0.5] })).toBeLessThan(0);
  expect(leaning({ off: 0, lamps: [1, 1] })).toBe(0);
});

const someone = (x: number, y: number, half: Stander['half'] = [0.35, 0.35]): Stander => ({
  x,
  y,
  half,
  way: [0, 1],
  tall: 1.6,
});
const light = { off: 0.6, reach: 24, spread: 0.2 };
const east = { x: 0, y: 0, way: [1, 0] } as const;

it('finds who stands in a beam: how far ahead, on which side, and how wide', () => {
  // Down the screen is to the right of who heads east.
  const [[from, side, half, gap] = []] = inTheWay(east, light, [someone(8, 1)]);
  expect(from).toBeCloseTo(8.35);
  expect(side).toBe(1);
  expect(half).toBeCloseTo(0.35);
  // Whoever is as tall as the lamps hang, or taller, keeps the light off all that is behind.
  expect(gap).toBeGreaterThan(24);
  // A cat only does for as far again.
  const cat = { ...someone(5, 0, [0.25, 0.1]), tall: 0.35 };
  expect(inTheWay(east, light, [cat])[0]![3]).toBeCloseTo(5, 0);
  const beside = [someone(8, 4), someone(-3, 0), someone(26, 0), someone(0.1, 0)];
  expect(inTheWay(east, light, beside)).toEqual([]);
});

it('lights the near end of a vehicle in the way, and is dark behind it as wide as it is there', () => {
  const [across] = inTheWay(east, light, [someone(12, 0, [3.5, 1])]);
  // It crosses the beam: its long side is in the light.
  expect(across![0]).toBeCloseTo(12 - 1 + 1.4);
  expect(across![2]).toBeCloseTo(3.5);
  const [ahead] = inTheWay(east, light, [{ ...someone(12, 0, [3.5, 1]), way: [-1, 0] }]);
  expect(ahead![0]).toBeCloseTo(12 - 3.5 + 1.4);
  expect(ahead![2]).toBeCloseTo(1);
  // A low one, whose shadow ends: from its near end on.
  const low = [{ ...someone(12, 0, [3.5, 1]), tall: 0.4 }];
  expect(inTheWay(east, light, low)[0]![3]).toBeLessThan(24);
});

it('keeps to the nearest few, nearest first', () => {
  const crowd = [9, 3, 15, 6, 12, 20].map((x) => someone(x, 0));
  const found = inTheWay(east, light, crowd);
  expect(found).toHaveLength(IN_WAY);
  expect(found.map(([from]) => Math.round(from - 0.35))).toEqual([3, 6, 9, 12]);
});

it('is in the eyes of whoever faces it, near and in the beam', () => {
  const lamps = { x: 0, y: 0, way: [1, 0] } as const;
  const light = headlightsOf(vehicle('car'), 0, 0, 0)!;
  const minds = (x: number, y: number, way: Stander['way'] = [-1, 0], strength = 1) =>
    inTheEyes(lamps, { ...light, strength }, { x, y, way });
  expect(minds(6, 0)).toBe(true);
  expect(minds(6, 1.5, [-0.8, 0.6])).toBe(true);
  // With their back to it, across it, beside it, behind it, too far off, and at dusk.
  expect(minds(6, 0, [1, 0])).toBe(false);
  expect(minds(6, 0, [0, 1])).toBe(false);
  expect(minds(6, 4)).toBe(false);
  expect(minds(-6, 0)).toBe(false);
  expect(minds(IN_EYES.near + 1, 0)).toBe(false);
  // One that glares is minded from farther off.
  expect(minds(IN_EYES.near + 1, 0, [-1, 0], 1.2)).toBe(true);
  expect(minds(6, 0, [-1, 0], IN_EYES.strength / 2)).toBe(false);
});

import { localMetricProjection } from '@atlas/shared';
import { expect, it } from 'vitest';
import { metersPerCssPx } from '../grid';
import { metricGust, gustStrength } from '../life/pointer';
import { frontAt, reachedAt, ROLL, RollingGust } from './gust';

const FROM = [123.19, 13.62] as const;
const { to, from } = localMetricProjection(FROM);
/** So many meters east and north of where the drag began. */
const at = (east: number, north: number) => from([east, north]);
const zoom = 20;
const [slow, fast] = ROLL.speeds;

/** Where the front is, m east and north of where the drag began. */
const placeAt = (gusts: RollingGust, now: number) => to(gusts.now(now)!.lngLat);

it('sets off where the drag began, passes where it ended, and is over in time', () => {
  const gusts = new RollingGust();
  const roll = gusts.blow(FROM, at(30, 40), 2, zoom, 1000)!;
  expect(roll.dir[0]).toBeCloseTo(0.6, 3);
  // Down the map is south.
  expect(roll.dir[1]).toBeCloseTo(-0.8, 3);
  expect(Math.hypot(...placeAt(gusts, 1000))).toBeLessThan(0.01);
  let last = 0;
  for (let ms = 100; ms < ROLL.seconds * 1000; ms += 100) {
    const [east, north] = placeAt(gusts, 1000 + ms);
    expect(east * 0.8 - north * 0.6).toBeCloseTo(0, 1);
    const along = east * 0.6 + north * 0.8;
    expect(along).toBeGreaterThan(last);
    last = along;
  }
  expect(last).toBeGreaterThan(50);
  expect(gusts.now(1000 + ROLL.seconds * 1000)).toBeUndefined();
});

it('crosses the screen after a short drag, and gets past the end of a long one', () => {
  const lengthOf = (meters: number) =>
    new RollingGust().blow(FROM, at(meters, 0), 2, zoom, 0)!.length;
  const perPx = metersPerCssPx({ lng: FROM[0], lat: FROM[1], zoom });
  expect(lengthOf(5)).toBeCloseTo(ROLL.reach * perPx, 5);
  expect(lengthOf(400)).toBeGreaterThan(400);
  const roll = new RollingGust().blow(FROM, at(400, 0), 2, zoom, 0)!;
  for (const age of [0.4, 1.7, 3]) expect(reachedAt(roll, frontAt(roll, age))).toBeCloseTo(age, 5);
});

it('blows harder the quicker the drag, up at once and out at the end', () => {
  const strengthAt = (speed: number, ms = 1000) => {
    const gusts = new RollingGust();
    gusts.blow(FROM, at(30, 0), speed, zoom, 0);
    return gusts.now(ms)!.strength;
  };
  expect(strengthAt(slow)).toBeCloseTo(ROLL.strength[0]);
  expect(strengthAt(fast)).toBeCloseTo(ROLL.strength[1]);
  expect(strengthAt(10 * fast)).toBeCloseTo(ROLL.strength[1]);
  expect(strengthAt(2, 0)).toBe(0);
  expect(strengthAt(2, 3150)).toBeLessThan(0.1);
});

it('lets the last one get under way, and each is one of its own', () => {
  const gusts = new RollingGust();
  const first = gusts.blow(FROM, at(30, 0), 2, zoom, 0)!;
  expect(gusts.blow(FROM, at(0, 30), 2, zoom, ROLL.every * 1000 - 1)).toBeUndefined();
  const next = gusts.blow(FROM, at(0, 30), 2, zoom, ROLL.every * 1000)!;
  expect(next.id).not.toBe(first.id);
  expect(gusts.now(ROLL.every * 1000 + 500)!.roll).toBe(next.id);
  gusts.clear();
  expect(gusts.now(ROLL.every * 1000 + 500)).toBeUndefined();
  // A drag back to where it began has no way to blow.
  expect(gusts.blow(FROM, FROM, 2, zoom, 9000)).toBeUndefined();
});

it('is a front, wider than it is deep, where the pointer makes a round', () => {
  const tile = { z: 14, x: 13798, y: 7560 };
  const strength = (roll: number | undefined, x: number, y: number) => {
    const gust = { lngLat: FROM, dir: [1, 0], strength: 1, radiusM: 10, roll } as const;
    const front = metricGust(gust, tile, 1)!;
    return gustStrength(front, front.x + x, front.y + y);
  };
  expect(strength(1, 0, 0)).toBe(1);
  expect(strength(1, 0, 8)).toBeGreaterThan(0.3);
  expect(strength(1, 8, 0)).toBe(0);
  expect(strength(1, 0, 11)).toBe(0);
  expect(strength(undefined, 8, 0)).toBeCloseTo(0.2);
  expect(strength(undefined, 0, 8)).toBeCloseTo(0.2);
});

import { expect, it } from 'vitest';
import { roadLanes } from '../road-lanes';
import { laneOffset } from './config';
import { DAMP, dampAt, dampGlsl, laneAway, laneGlsl } from './damp';
import { hollowAt, puddleAt } from './puddles';
import type { Meters } from './sky';
import { scalarGlsl } from './testing/scalar-glsl';

const GROUND: Meters[] = Array.from({ length: 80 * 80 }, (_, i) => [
  1000 + (i % 80),
  3000 + Math.floor(i / 80),
]);
/** How much of the ground still has a film, this far from the middle of a lane. */
const damp = (lane: number, wet: number, rains = 0, dice = 0.5) =>
  GROUND.reduce((sum, at) => sum + dampAt(at, lane, wet, 0.5, rains, dice), 0) / GROUND.length;

const TRACK = DAMP.tire,
  LANE = 0,
  EDGE = DAMP.reach;

it('knows the lanes that the traffic keeps to', () => {
  const width = 1.8;
  for (const road of [2.4, 3.2, 5, 6.4, 9.6, 12.8, 14, 19])
    for (const lane of [0.05, 0.5, 0.95])
      expect(laneAway(laneOffset(road, width, lane), road / 2)).toBeCloseTo(0);
  // The same where they are painted, each way or one way only.
  for (const road of [6.4, 9.6, 12.8, 14, 19])
    for (const lane of [0.05, 0.5, 0.95])
      for (const oneway of [0, 1]) {
        const painted = (oneway ? 1 : 2) * roadLanes(road, !!oneway);
        expect(
          laneAway(laneOffset(road, width, lane, false, oneway), road / 2, painted),
        ).toBeCloseTo(0);
      }
  // The other way is the same way across.
  expect(laneAway(-1.1, 3.2)).toBe(laneAway(1.1, 3.2));
});

it('is wet all over in the rain, drop by drop at first', () => {
  for (const lane of [TRACK, LANE, EDGE]) {
    expect(damp(lane, 1, 1, 0.99)).toBe(1);
    expect(damp(lane, 0.1, 1, 0.1)).toBe(1);
    expect(damp(lane, 0.02, 1, 0.9)).toBeLessThan(0.1);
  }
});

it('dries first in the tracks of the tires, then on the lanes, and beside them last', () => {
  expect(damp(EDGE, 0.95)).toBeGreaterThan(0.95);
  expect(damp(TRACK, 0.95)).toBeGreaterThan(0.6);
  // Halfway the tracks are pale, and the rest is still dark.
  expect(damp(TRACK, 0.55)).toBeLessThan(0.1);
  expect(damp(LANE, 0.55)).toBeGreaterThan(0.5);
  expect(damp(EDGE, 0.55)).toBeGreaterThan(damp(LANE, 0.55));
  expect(damp(LANE, 0.1)).toBe(0);
  expect(damp(EDGE, 0.1)).toBeGreaterThan(0);
  for (const lane of [TRACK, LANE, EDGE]) {
    expect(damp(lane, 0)).toBe(0);
    const drying = [1, 0.8, 0.6, 0.4, 0.2, 0].map((wet) => damp(lane, wet));
    expect(drying).toEqual([...drying].sort((a, b) => b - a));
  }
});

it('stays longest in the hollows, where the puddles are', () => {
  const left = GROUND.filter((at) => dampAt(at, EDGE, 0.3, 0.5) > 0.5);
  const mean = (places: Meters[]) =>
    places.reduce((sum, at) => sum + hollowAt(at), 0) / places.length;
  expect(left.length).toBeGreaterThan(0);
  expect(mean(left)).toBeGreaterThan(mean(GROUND) + 0.1);
  // No puddle is left in dry ground.
  for (const wet of [0.8, 0.5, 0.3])
    for (const at of GROUND)
      if (puddleAt(at, 5, wet) > 0) expect(dampAt(at, EDGE, wet, 0.5)).toBeGreaterThan(0.5);
});

it('dries the same in the shaders', () => {
  const { laneAway: lane, dampIn } = scalarGlsl(laneGlsl + dampGlsl);
  for (const half of [1.2, 1.6, 2.5, 3.5, 4.8, 7])
    for (const lanes of [0, 2, 3, 4])
      for (let aside = 0; aside < half; aside += 0.21)
        expect(lane!(aside, half, lanes)).toBeCloseTo(laneAway(aside, half, lanes), 5);
  GROUND.slice(0, 400).forEach((at, i) => {
    const [away, wet] = [(i % 21) / 10, (i % 37) / 36];
    const [size, rains, dice] = [0.2 + (i % 5) / 4, i % 3 ? 0 : 0.4, (i % 11) / 11];
    expect(dampIn!(hollowAt(at), away, wet, size, rains, dice)).toBeCloseTo(
      dampAt(at, away, wet, size, rains, dice),
      2,
    );
  });
});

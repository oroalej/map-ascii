import { describe, expect, it } from 'vitest';
import type { Pose } from '../curves';
import { bodiesOverlap } from '../occupancy';
import { bodyOf } from './lot-state';
import { leadFor, poseOn, swingFor, trackBetween } from './turns';

const perMeter = 7;
const LANE: Pose = { x: 0, y: 0, hx: 1, hy: 0 };
/** A bay `across` m to the right of the lane, or to its left, as far ahead as a car needs. */
const bayAt = (across: number, leaving = false, side = 1): Pose => ({
  x: leadFor(Math.abs(across), leaving) * perMeter,
  y: across * side * perMeter,
  hx: 0,
  hy: side,
});
const at = (pose: Pose, track: NonNullable<ReturnType<typeof trackBetween>>, on: number) =>
  poseOn(track, on, false, pose);

describe('trackBetween', () => {
  it.each([
    [3.9, 1, false],
    [3.9, -1, false],
    [6.9, 1, false],
    [3.9, 1, true],
    [6.9, -1, true],
  ])('leads from the lane into a bay %d m across without a jump', (across, side, leaving) => {
    const bay = bayAt(across, leaving, side);
    const track = trackBetween(LANE, bay, perMeter, leaving)!;
    const pose: Pose = { x: 0, y: 0, hx: 0, hy: 0 };
    const start = { ...at(pose, track, 0) },
      end = { ...at(pose, track, track.length) };
    for (const key of ['x', 'y', 'hx', 'hy'] as const) {
      expect(start[key]).toBeCloseTo(LANE[key], 5);
      expect(end[key]).toBeCloseTo(bay[key], 5);
    }
    let last = start;
    for (let on = 0; on <= track.length; on += 0.05) {
      const here = { ...at(pose, track, on) };
      const [dx, dy] = [(here.x - last.x) / perMeter, (here.y - last.y) / perMeter];
      expect(Math.hypot(dx, dy)).toBeLessThan(0.07);
      expect(here.hx * last.hx + here.hy * last.hy).toBeGreaterThan(Math.cos(0.03));
      // It goes where it points to.
      expect(dx * -here.hy + dy * here.hx).toBeCloseTo(0, 2);
      last = here;
    }
  });

  it('swings out for a near bay, and stays clear of the cars beside it', () => {
    expect(swingFor(3.9)).toBeGreaterThan(0.4);
    expect(swingFor(6.9)).toBe(0);
    expect(swingFor(3.9, true)).toBe(0);
    for (const across of [3.9, 6.9]) {
      const bay = bayAt(across);
      const track = trackBetween(LANE, bay, perMeter)!;
      const beside = [-2.6, 2.6].map((by) =>
        bodyOf({ ...bay, x: bay.x + by * perMeter }, 'car', perMeter),
      );
      for (let on = 0; on <= track.length; on += 0.1) {
        const body = bodyOf(poseOn(track, on, false, { ...LANE }), 'car', perMeter);
        for (const other of beside) expect(bodiesOverlap(body, other, -0.2)).toBe(false);
      }
    }
  });

  it('gives a car in reverse the same way, tail first', () => {
    const track = trackBetween({ ...LANE, hx: -1 }, { x: -40, y: 28, hx: 0, hy: 1 }, perMeter)!;
    const pose = poseOn(track, 0, true, { ...LANE });
    expect(pose.hx).toBeCloseTo(1);
    const end = poseOn(track, track.length, true, { ...LANE });
    expect(end.hy).toBeCloseTo(-1);
  });

  it('has none where there is no room to turn', () => {
    const bay = bayAt(3.9);
    expect(trackBetween(LANE, { ...bay, x: bay.x - 2 * perMeter }, perMeter)).toBeUndefined();
    expect(trackBetween(LANE, { ...bay, hx: 1, hy: 0 }, perMeter)).toBeUndefined();
  });
});

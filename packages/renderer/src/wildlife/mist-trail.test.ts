import { localMetricProjection } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import type { GridPlacement } from '../grid';
import { TRAIL } from '../life/mist';
import { MistTrail } from './mist-trail';
import type { LngLat } from './scene';

const middle: LngLat = [123.19, 13.62];
const { to, from } = localMetricProjection(middle);
/** So many m east and north. */
const at = (east: number, north = 0): LngLat => from([east, north]);
/** A grid of one m a cell, so the trail comes back in m east and south. */
const grid = { toCell: (lng: number, lat: number) => {
  const [x, y] = to([lng, lat]);
  return [x, -y];
} } as GridPlacement; // prettier-ignore
const FRAME = 16;
const ZOOM = 20;

/** Moves the cursor along `path` for `seconds`, a frame at a time, and tells when it was done. */
function drag(trail: MistTrail, path: (s: number) => LngLat, seconds: number, start = 1000) {
  let now = start;
  for (; now <= start + seconds * 1000; now += FRAME)
    trail.move(path((now - start) / 1000), now, ZOOM);
  return now - FRAME;
}
/** How far from the way as the shader has it a point is, m, and how old it is there. */
function near(trail: MistTrail, now: number, [x, y]: readonly [number, number]) {
  const points = trail.project(grid, now);
  let best = { far: Infinity, age: Infinity };
  points.forEach((point, i) => {
    const before = i && point[3] >= 0 ? points[i - 1]! : point;
    const [u, v] = [point[0] - before[0], point[1] - before[1]];
    const along = Math.max(0, Math.min(1, ((x - before[0]) * u + (y - before[1]) * v) / (u * u + v * v || 1))); // prettier-ignore
    const far = Math.hypot(x - before[0] - u * along, y - before[1] - v * along);
    if (far < best.far) best = { far, age: before[2] + (point[2] - before[2]) * along };
  });
  return best;
}

describe('MistTrail', () => {
  it('keeps open what the lamps of climbers part, behind the cursor’s own way and within the room for it', () => {
    const trail = new MistTrail();
    const lamps = Array.from({ length: 60 }, (_, i) => ({ at: at(5 * i, 40), reach: 5, joined: i > 0 })); // prettier-ignore
    const alone = trail.project(grid, 1000, lamps.slice(0, 2));
    expect(alone.map(([, , , reach]) => reach)).toEqual([-5, 5]);
    for (const [, , age] of alone) {
      expect(age).toBeGreaterThan(TRAIL.open);
      expect(age).toBeLessThan(TRAIL.hold + TRAIL.back[0] * (TRAIL.gone - TRAIL.hold));
    }
    const now = drag(trail, (s) => at(6 * s), 2);
    const own = trail.project(grid, now);
    const all = trail.project(grid, now, lamps);
    expect(all).toHaveLength(TRAIL.most);
    expect(all.slice(0, own.length)).toEqual(own);
    expect(trail.lively(now + 1e6)).toBe(false);
  });

  it('follows the cursor in few points, with the time it was at each place', () => {
    const trail = new MistTrail();
    // A slow curve for five seconds.
    const path = (s: number) => at(6 * s, 5 * Math.sin(s));
    const now = drag(trail, path, 5);
    expect(trail.project(grid, now).length).toBeLessThanOrEqual(TRAIL.most);
    for (const s of [0.5, 1.5, 3, 4.5]) {
      const [x, y] = to(path(s));
      const { far, age } = near(trail, now, [x, -y]);
      expect(far).toBeLessThan(1.5);
      expect(Math.abs(age - (5 - s))).toBeLessThan(1);
    }
    const straight = new MistTrail();
    drag(straight, (s) => at(20 * s), 2);
    expect(straight.project(grid, 3000).length).toBeLessThan(6);
  });

  it('leaves no gap behind a cursor that crosses the screen in a few frames', () => {
    const trail = new MistTrail();
    [0, 30, 65, 100].forEach((x, i) => trail.move(at(x), 1000 + i * FRAME, ZOOM));
    const now = 1000 + 3 * FRAME;
    for (let x = 0; x <= 100; x += 5) expect(near(trail, now, [x, 0]).far).toBeLessThan(0.01);
  });

  it('never has more points than the shader takes, however the cursor scribbles and clicks', () => {
    const trail = new MistTrail();
    let now = 1000;
    for (let i = 0; i < 400; i++, now += FRAME) {
      trail.move(at(20 * Math.sin(i / 3), 15 * Math.cos(i / 2.3)), now, ZOOM);
      if (i % 40 === 0) trail.clearing(at(i, 40), now, ZOOM);
      const points = trail.project(grid, now);
      expect(points.length).toBeLessThanOrEqual(TRAIL.most);
      expect(points[0]![3]).toBeLessThan(0);
      for (const point of points) expect(point.every(Number.isFinite)).toBe(true);
    }
  });

  it('starts anew after the cursor left, the map jumped or nobody watched for a while', () => {
    const starts = (then: (trail: MistTrail) => void) => {
      const trail = new MistTrail();
      drag(trail, (s) => at(10 * s), 0.5);
      then(trail);
      return trail.project(grid, 2100).filter(([, , , reach]) => reach < 0).length;
    };
    expect(starts((trail) => trail.move(at(8), 1516, ZOOM))).toBe(1);
    expect(
      starts((trail) => {
        trail.move(undefined, 1516, ZOOM);
        trail.move(at(60), 1532, ZOOM);
      }),
    ).toBe(2);
    expect(starts((trail) => trail.move(at(900), 1516, ZOOM))).toBe(2);
    expect(starts((trail) => trail.move(at(20), 2100, ZOOM))).toBe(2);
  });

  it('stays open where the cursor rests, and closes from its oldest end once it has gone', () => {
    const trail = new MistTrail();
    drag(trail, (s) => at(10 * Math.min(s, 1.5)), 30);
    const [, , resting] = trail.project(grid, 31000).at(-1)!;
    expect(resting).toBeCloseTo(TRAIL.open, 1);
    expect(near(trail, 31000, [0, 0]).age).toBeGreaterThan(TRAIL.gone);
    // Nothing moves there.
    expect(trail.lively(31000)).toBe(false);
    trail.move(undefined, 31000, ZOOM);
    expect(trail.project(grid, 31000 + TRAIL.gone * 500).length).toBeGreaterThan(0);
    expect(trail.lively(31000 + TRAIL.gone * 500)).toBe(true);
    expect(trail.project(grid, 31000 + TRAIL.gone * 1000)).toEqual([]);
    expect(trail.lively(31000 + TRAIL.gone * 1000)).toBe(false);
  });

  it('keeps an old spot while the way from it to the next is still open', () => {
    const trail = new MistTrail();
    // Half a minute at one place, then on to another.
    drag(trail, () => at(0), 1);
    trail.move(undefined, 2016, ZOOM);
    trail.move(at(0), 2032, ZOOM);
    trail.move(at(12), 2048, ZOOM);
    let ages = trail.project(grid, 2048).map(([, , age]) => age);
    expect(ages.at(-1)).toBe(0);
    for (let now = 2048; now < 9000; now += FRAME) trail.move(at(12), now, ZOOM);
    ages = trail.project(grid, 12500).map(([, , age]) => age);
    expect(ages).toHaveLength(2);
    expect(ages[0]).toBeGreaterThan(TRAIL.gone);
    expect(ages[1]).toBeLessThan(TRAIL.gone);
  });

  it('blows a wider round where the visitor clicks, which stays open for the next click', () => {
    const trail = new MistTrail();
    trail.move(at(0), 1000, ZOOM);
    trail.clearing(at(0), 1000, ZOOM);
    const [round, way] = trail.project(grid, 1000).map(([, , , reach]) => reach);
    expect(round).toBe(2 * way!);
    trail.clearing(at(1), 4000, ZOOM);
    const points = trail.project(grid, 4000);
    expect(points.filter(([, , , reach]) => reach === round)).toHaveLength(1);
    expect(points[0]![2]).toBeCloseTo(TRAIL.open);
    // A cloud on a mountain is blown open wider (mountain/index.ts).
    const cloud = new MistTrail();
    cloud.clearing(at(0), 1000, ZOOM, 4);
    expect(cloud.project(grid, 1000)[0]![3]).toBe(4 * way!);
  });

  it('reaches as many characters from afar as a character is large there', () => {
    const trail = new MistTrail();
    trail.move(at(0), 1000, 17.1);
    expect(-trail.project(grid, 1000)[0]![3]).toBeGreaterThan(9);
  });
});

import { expect, it } from 'vitest';
import {
  hillHeights,
  isHills,
  packHills,
  packStream,
  STREAM_STEP,
  streamLine,
  type Hills,
} from './hills';

const cols = 45,
  rows = 34;
/** A cone with ridges down it, and a plain around, m. */
const heights = Array.from({ length: cols * rows }, (_, i) => {
  const [x, y] = [(i % cols) - 20, Math.floor(i / cols) - 17];
  return Math.max(0, 900 - 60 * Math.hypot(x, y)) * (1 + 0.1 * Math.cos(8 * Math.atan2(y, x)));
});
const hills: Hills = {
  bounds: [123, 13, 123.1, 13.1],
  cols,
  rows,
  unit: 5,
  steps: packHills(heights, cols, 5),
};

it('has the heights again that it was given, as exact as it was told to', () => {
  expect(isHills(hills)).toBe(true);
  const back = hillHeights(hills);
  const off = heights.map((height, i) => Math.abs(height - back[i]!));
  expect(Math.max(...off)).toBeLessThan(4 * hills.unit);
  expect(off.reduce((sum, by) => sum + by) / off.length).toBeLessThan(hills.unit);
  // Less exact, it is smaller by far.
  expect(packHills(heights, cols, 50).replaceAll('#', '').length).toBeLessThan(
    0.4 * hills.steps.replaceAll('#', '').length,
  );
});

it('has the beds of its streams again', () => {
  const points = [
    [120, 900],
    [100, 890],
    [101, 100],
  ] as const;
  const stream = { line: packStream(points), half: 12 };
  streamLine(hills, stream).forEach(([lng, lat], i) => {
    expect(lng).toBeCloseTo(123 + points[i]![0] * STREAM_STEP, 8);
    expect(lat).toBeCloseTo(13 + points[i]![1] * STREAM_STEP, 8);
  });
  expect(isHills({ ...hills, streams: [stream] })).toBe(true);
  expect(isHills({ ...hills, streams: [{ ...stream, line: packStream([[1, 2]]) }] })).toBe(false);
  expect(isHills({ ...hills, streams: [{ ...stream, half: 0 }] })).toBe(false);
});

it('refuses what is no such file', () => {
  expect(isHills({ ...hills, rows: rows + 1 })).toBe(false);
  expect(isHills({ ...hills, steps: hills.steps.replace(/^./, 'é') })).toBe(false);
  expect(isHills({ ...hills, bounds: [1, 0, 0, 1] })).toBe(false);
  expect(isHills(null)).toBe(false);
});

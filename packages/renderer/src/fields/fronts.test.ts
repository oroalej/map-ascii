import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';
import { sample } from '../life/exhaust';
import { WHOLE } from './fronts';
import { WORK } from './farms';
import { Front, frontGlsl, laneAt, lanesOf, RAGGED, reach, type Corner } from './fronts';
import type { Spot } from './land';

type Worked = (
  p: { x: number; y: number },
  size: { x: number; y: number },
  front: number,
  corner: Corner,
  lane: number,
  done: number,
  grain: number,
  rough: number,
) => boolean;
/** What the ground's shader goes by, run as it stands: only its two sums with vectors are put another way. */
const worked = (() => {
  const swap = (text: string, from: string, to: string) => {
    expect(text).toContain(from);
    return text.replace(from, to);
  };
  let source = frontGlsl.trim();
  source = swap(
    source,
    'bool worked(vec2 p, vec2 size, int front, bvec2 corner, float lane, float done, float grain, float rough)',
    '(p, size, front, corner, lane, done, grain, rough) =>',
  );
  source = swap(
    source,
    'p = mix(p, size - p, vec2(corner));',
    'p = { x: corner[0] ? size.x - p.x : p.x, y: corner[1] ? size.y - p.y : p.y };',
  );
  source = swap(source, 'length(p / size)', 'hypot(p.x / size.x, p.y / size.y)');
  source = source.replaceAll(/\bfloat (?=\w+ =)/g, 'let ').replaceAll('==', '===');
  expect(source).not.toMatch(/\b(float|int|bool|b?vec\d)\b/);
  const { floor, max, min, hypot } = Math;
  return runInNewContext(source, {
    floor,
    max,
    min,
    hypot,
    clamp: (v: number, low: number, high: number) => min(high, max(low, v)),
    fract: (v: number) => v - floor(v),
    mod: (v: number, by: number) => v - by * floor(v / by),
  }) as Worked;
})();

const CORNERS: Corner[] = [
  [false, false],
  [true, false],
  [false, true],
  [true, true],
];
const SIZES: Spot[] = [
  [26, 22],
  [41.5, 29],
  [35.4, 24.2],
];
const LANES = [...new Set(Object.values(WORK).map(({ lane }) => lane))];
const at = (
  [x, y]: Spot,
  size: Spot,
  front: number,
  corner: Corner,
  lane: number,
  done: number,
  grain = 0.5,
  rough = 0,
) => worked({ x, y }, { x: size[0], y: size[1] }, front, corner, lane, done, grain, rough);
/** Places all over a plot. */
const over = (size: Spot, many: number): Spot[] =>
  Array.from({ length: many }, (_, i) => [sample(9, i, 1) * size[0], sample(9, i, 2) * size[1]]);

it('has whoever works right at the edge of what is done, from every corner and both ways', () => {
  let seen = 0;
  for (const size of SIZES)
    for (const lane of LANES)
      for (const corner of CORNERS)
        for (let i = 0; i < 97; i++) {
          const done = (i + 0.37) / 97;
          const { at: here, way, along } = laneAt(size, lane, corner, done);
          // At the very end of a lane there is no ground left on one side of them.
          if (along < 0.1 || along > size[0] - 0.1) continue;
          const [behind, ahead] = [-0.02, 0.02].map((far) =>
            at([here[0] + way * far, here[1]], size, Front.lanes, corner, lane, done),
          );
          expect([behind, ahead], [...size, lane, ...corner, done].join(' ')).toEqual([
            true,
            false,
          ]);
          seen++;
        }
  expect(seen).toBeGreaterThan(5000);
});

it('goes up one lane and down the next, without a jump but to the lane beside it', () => {
  for (const size of SIZES)
    for (const lane of LANES)
      for (const corner of CORNERS) {
        const { count, wide } = lanesOf(size, lane);
        expect(count * wide).toBeCloseTo(size[1], 9);
        // Whole lanes, and none much wider or narrower than it should be.
        if (lane === WHOLE) expect(count).toBe(1);
        else expect(Math.abs(wide / lane - 1)).toBeLessThan(0.36);
        const steps = count * 40;
        let last = laneAt(size, lane, corner, 0);
        // From the corner the work starts in.
        expect(last.at[0]).toBeCloseTo(corner[0] ? size[0] : 0, 9);
        expect(last.at[1]).toBeCloseTo(corner[1] ? size[1] - wide / 2 : wide / 2, 9);
        for (let i = 1; i <= steps; i++) {
          const now = laneAt(size, lane, corner, i / steps);
          const [along, across] = [now.at[0] - last.at[0], now.at[1] - last.at[1]];
          expect(Math.abs(along)).toBeLessThan(size[0] / 39.9);
          if (now.lane === last.lane) {
            expect(across).toBe(0);
            expect(now.way).toBe(last.way);
            expect(along * now.way).toBeGreaterThan(0);
          } else {
            expect(now.lane).toBe(last.lane + 1);
            expect(now.way).toBe(-last.way);
            expect(Math.abs(across)).toBeCloseTo(wide, 9);
          }
          last = now;
        }
        expect(last.lane).toBe(count - 1);
        expect(last.along).toBeCloseTo(size[0], 9);
      }
});

it('starts with nothing done, ends with all of it, and never takes any of it back', () => {
  for (const front of Object.values(Front))
    for (const [i, corner] of CORNERS.entries()) {
      const size = SIZES[i % SIZES.length]!;
      for (const [n, p] of over(size, 60).entries())
        // The last grain and the roughest edge as well.
        for (const [grain, rough] of [
          [sample(3, n, 1), 2 * sample(3, n, 2) - 1],
          [1, 1],
          [0, -1],
        ] as const) {
          const when = (done: number) => at(p, size, front, corner, 6, done, grain, rough);
          expect(when(0)).toBe(false);
          expect(when(1)).toBe(true);
          let before = false;
          for (let done = 0; done <= 1; done += 1 / 32) {
            const now = when(done);
            expect(before && !now).toBe(false);
            before = now;
          }
        }
    }
});

it('does as much of a plot as it says, lane by lane and character by character', () => {
  const size = SIZES[1]!;
  const all = over(size, 4000);
  for (const done of [0.2, 0.5, 0.83])
    for (const front of [Front.lanes, Front.settle]) {
      const share =
        all.filter((p, i) => at(p, size, front, [true, false], 6, done, sample(5, i, 9))).length /
        all.length;
      expect(share).toBeCloseTo(done, 1);
    }
});

it('lets water in at the corner with the gate, and as far as it says', () => {
  for (const corner of CORNERS)
    for (const size of SIZES)
      for (const done of [0.3, 0.6, 0.9]) {
        const far = reach(done);
        const from = (p: Spot) =>
          Math.hypot(
            (corner[0] ? size[0] - p[0] : p[0]) / size[0],
            (corner[1] ? size[1] - p[1] : p[1]) / size[1],
          );
        for (const p of over(size, 200)) {
          const off = from(p) - far;
          // A ragged edge is as far to either side of it as it says.
          for (const rough of [-1, 0, 1]) {
            const wet = at(p, size, Front.flow, corner, 1, done, 0.5, rough);
            if (Math.abs(off + rough * RAGGED) > 1e-6) expect(wet).toBe(off < -rough * RAGGED);
          }
        }
      }
});

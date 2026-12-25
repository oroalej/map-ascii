import { expect, it } from 'vitest';
import { columnsAt, PROGRAM, skipped, slideAt, SLIDES } from './slides';

const STEP = 1 / 30;
const brightness = ([r, g, b]: readonly number[]) => 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;

it('goes through all of its slides, each screen in its own order, and never flashes', () => {
  const orders = new Set<string>();
  for (const seed of [3, 77, 1234, 98765]) {
    const all = PROGRAM.map((_, nth) => columnsAt(seed, nth * SLIDES.seconds + 3).join());
    expect(new Set(all).size).toBe(PROGRAM.length);
    orders.add(all.join('|'));
    // Each column by itself, and all of it at once: no more than two rises in any second.
    for (let column = 0; column <= SLIDES.columns; column++) {
      const rises: number[] = [];
      let low = Infinity,
        high = -Infinity;
      for (let t = 0; t < PROGRAM.length * SLIDES.seconds; t += STEP) {
        const colors = columnsAt(seed, t);
        const light =
          column < SLIDES.columns
            ? brightness(colors[column]!)
            : colors.reduce((sum, color) => sum + brightness(color), 0) / colors.length;
        // A flash is a change of a tenth and more.
        if (light > low + 0.1) {
          if (high === -Infinity) rises.push(t);
          high = Math.max(high, light);
        }
        if (light < high - 0.1) [low, high] = [light, -Infinity];
        if (high === -Infinity) low = Math.min(low, light);
      }
      rises.forEach((t, i) => expect((rises[i + 2] ?? Infinity) - t).toBeGreaterThan(1));
    }
  }
  expect(orders.size).toBeGreaterThan(1);
});

it('changes no color at once', () => {
  let was = columnsAt(42, 0);
  for (let t = STEP; t < 80; t += STEP) {
    const now = columnsAt(42, t);
    now.forEach((color, i) =>
      color.forEach((part, k) => {
        expect(part).toBeGreaterThanOrEqual(0);
        expect(part).toBeLessThanOrEqual(1);
        expect(Math.abs(part - was[i]![k]!)).toBeLessThan(0.12);
      }),
    );
    was = now;
  }
});

it('skips to the start of the next fade, and leaves one that has begun alone', () => {
  const fade = SLIDES.seconds - SLIDES.fades;
  expect(skipped(2)).toBeCloseTo(fade);
  expect(skipped(fade + 0.5)).toBe(fade + 0.5);
  expect(slideAt(skipped(2, true))).toEqual({ nth: 1, into: 0 });
});

import { expect, it } from 'vitest';
import { setsOff, stepTarp, TARP, waveAt, type Tarp } from './tarps';

/** Its steps of 0.1 s from `was` on, while it rains on it or not. */
function steps(was: Tarp | undefined, wet: boolean, seconds: number, turn = 0, own = 0) {
  const out: Tarp[] = [];
  for (let t = 0; t < seconds; t += 0.1) out.push((was = stepTarp(was, wet, 0.1, turn, own)));
  return out;
}
const dry = { open: 0, out: false, wait: 0 };
/** After how long it is `open`, s. */
const until = (all: readonly Tarp[], open: number) => (all.findIndex((t) => t.open === open) + 1) / 10; // prettier-ignore

it('is out already where the map opens in the rain, and folded where it is dry', () => {
  expect(stepTarp(undefined, true, 0.1, 0.9, 0.5)).toMatchObject({ open: 1, out: true });
  expect(stepTarp(undefined, false, 0.1, 0.9, 0.5)).toMatchObject({ open: 0, out: false });
});

it('goes out when its turn comes, and comes in more slowly after a while', () => {
  expect(until(steps(dry, true, 20), 1)).toBeCloseTo(TARP.pull, 0);
  expect(until(steps(dry, true, 20, 1), 1)).toBeCloseTo(TARP.wave.out + TARP.pull, 0);
  const [out] = steps(undefined, true, 0.1);
  expect(until(steps(out, false, 40), 0)).toBeCloseTo(TARP.trust + TARP.fold, 0);
  expect(until(steps(out, false, 40, 1), 0)).toBeCloseTo(TARP.trust + TARP.wave.back + TARP.fold, 0); // prettier-ignore
});

it('turns round at once when the weather changes on the way', () => {
  const half = steps(dry, true, 1.3).at(-1)!;
  expect(half.open).toBeCloseTo(0.5, 1);
  const [next] = steps(half, false, 0.1, 1, 1);
  expect(next!.open).toBeLessThan(half.open);
});

it('says once that it sets off, and stands still in the rain', () => {
  const all = [dry, ...steps(dry, true, 20, 0.5)];
  expect(all.filter((now, i) => i > 0 && setsOff(all[i - 1], now))).toHaveLength(1);
  expect(all.slice(1).every((now, i) => now.open >= all[i]!.open)).toBe(true);
});

it('goes down a street like a wave: neighbors follow each other', () => {
  const street = Array.from({ length: 8 }, (_, i) => waveAt(0, 7 * i));
  for (let i = 1; i < street.length; i++)
    expect((street[i]! - street[i - 1]! + 1) % 1).toBeCloseTo(7 / TARP.wave.length);
});

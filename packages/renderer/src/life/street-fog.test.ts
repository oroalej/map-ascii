import { expect, it } from 'vitest';
import { blindAt } from './street-fog';

const places = Array.from(
  { length: 400 },
  (_, i) => [(i % 20) * 60, Math.floor(i / 20) * 60] as const,
);
const share = (amount: number, blind = 0.5) =>
  places.filter((at) => blindAt(at, { amount, offset: [0, 0] }) > blind).length / places.length;

it('hides most streets on a thick morning, few on a thin one, and none in clear air', () => {
  expect(share(0.72)).toBeGreaterThan(0.6);
  expect(share(0.2)).toBeLessThan(0.2);
  expect(share(0, 0)).toBe(0);
});

it('lies in banks: how little is seen changes from place to place, and only gradually', () => {
  const along = Array.from({ length: 300 }, (_, i) =>
    blindAt([i, 40], { amount: 0.5, offset: [0, 0] }),
  );
  expect(Math.max(...along) - Math.min(...along)).toBeGreaterThan(0.4);
  for (let i = 1; i < along.length; i++)
    expect(Math.abs(along[i]! - along[i - 1]!)).toBeLessThan(0.12);
});

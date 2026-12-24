import { expect, it } from 'vitest';
import { TRAITS, traitOf } from './traits';

it('gives a stable trait to two in three, and tells apart those who walk together', () => {
  const ranks = Array.from({ length: 4000 }, (_, i) => i / 4000);
  const kinds = ranks.map((rank) => traitOf(rank));
  expect(kinds).toEqual(ranks.map((rank) => traitOf(rank)));
  for (const trait of TRAITS) expect(kinds.filter((k) => k === trait).length).toBeGreaterThan(250);
  expect(kinds.filter((k) => !k).length / kinds.length).toBeCloseTo(1 / 3, 1);
  const alike = ranks.filter((rank) => traitOf(rank) === traitOf(rank, 1)).length;
  expect(alike / ranks.length).toBeLessThan(0.3);
});

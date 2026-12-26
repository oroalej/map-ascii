import { expect, it } from 'vitest';
import { dugBy } from './grounds';

it('has no pond before the year it was dug', () => {
  const ring = [[0, 0], [1, 0], [1, 1]] as [number, number][]; // prettier-ignore
  const ponds = [{ ring }, { ring, from: 2020 }, { ring, from: 2024 }];
  expect(dugBy(ponds, 2018)).toHaveLength(1);
  expect(dugBy(ponds, 2020)).toHaveLength(2);
  expect(dugBy(ponds, undefined)).toHaveLength(3);
});

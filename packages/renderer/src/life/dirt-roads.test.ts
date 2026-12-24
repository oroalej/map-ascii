import { expect, it } from 'vitest';
import { complete } from './cooperate';
import { lookAround } from './road-repair-sites';
import { town } from './testing/road-repair';

it('keeps the crew that lays asphalt off the dirt roads', () => {
  const streets = [800, 1700];
  const worked = (...dirt: number[]) => {
    const life = town({ streets, more: (b) => dirt.forEach((id) => b.dirtRoad(id)) });
    return new Set(complete(lookAround(life)).flatMap((list) => list.map(({ y }) => y)));
  };
  // Lines 1 and 2, from north to south.
  expect(worked()).toEqual(new Set(streets));
  expect(worked(1)).toEqual(new Set([1700]));
  expect(worked(1, 2)).toEqual(new Set());
});

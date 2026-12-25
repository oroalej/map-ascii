// @vitest-environment node
import type { City } from '@atlas/shared/schemas';
import { expect, it } from 'vitest';
import { LOOK_NAMES, pick, pictureKey, type Spot, USUAL } from './map-spots';

it('picks names in their own order, and rejects unknown ones', () => {
  expect(pick('look', LOOK_NAMES, undefined)).toEqual(LOOK_NAMES);
  expect(pick('look', LOOK_NAMES, USUAL.join())).toEqual(USUAL);
  expect(pick('look', LOOK_NAMES, 'rain, day')).toEqual(['day', 'rain']);
  expect(() => pick('look', LOOK_NAMES, 'day,fog')).toThrow('Unknown look: fog');
});

it('keeps apart pictures of another place, look, size or browser', () => {
  const city = { slug: 'test' } as City;
  const spot: Spot = { id: 'a', shows: 'A place', camera: { lat: 1, lng: 2, zoom: 18 } };
  const moved: Spot = { ...spot, camera: { ...spot.camera, zoom: 19 } };
  const of = { city, spot, look: 'day', scale: 1 } as const;
  const keys = [
    pictureKey(of, '140'),
    pictureKey({ ...of, look: 'night' }, '140'),
    pictureKey({ ...of, scale: 2 }, '140'),
    pictureKey({ ...of, spot: moved }, '140'),
    pictureKey(of, '141'),
  ];
  expect(new Set(keys).size).toBe(5);
  expect(pictureKey({ ...of, spot: { ...spot, shows: 'Other words' } }, '140')).toBe(keys[0]);
});

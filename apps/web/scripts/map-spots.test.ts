// @vitest-environment node
import type { City } from '@atlas/shared/schemas';
import { expect, it } from 'vitest';
import { LOOK_NAMES, pick, pictureKey, type Spot } from './map-spots';

it('picks names in their own order, and rejects unknown ones', () => {
  expect(pick('look', LOOK_NAMES, undefined)).toEqual(['day', 'night', 'rain']);
  expect(pick('look', LOOK_NAMES, 'rain, day')).toEqual(['day', 'rain']);
  expect(() => pick('look', LOOK_NAMES, 'day,fog')).toThrow('Unknown look: fog');
});

it('keeps apart pictures of another place, look or size', () => {
  const city = { slug: 'test' } as City;
  const spot: Spot = { id: 'a', shows: 'A place', camera: { lat: 1, lng: 2, zoom: 18 } };
  const moved: Spot = { ...spot, camera: { ...spot.camera, zoom: 19 } };
  const keys = [
    pictureKey(city, spot, 'day', 1),
    pictureKey(city, spot, 'night', 1),
    pictureKey(city, spot, 'day', 2),
    pictureKey(city, moved, 'day', 1),
  ];
  expect(new Set(keys).size).toBe(4);
  expect(pictureKey(city, { ...spot, shows: 'Other words' }, 'day', 1)).toBe(keys[0]);
});

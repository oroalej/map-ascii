import type { RoadStuds } from '@atlas/shared';
import { expect, it } from 'vitest';
import { STUDS_LOOK } from '../../shaders/grounds/studs';
import { placeAt } from '../../wildlife/frog-testing';
import { Grounds } from '../index';
import { ANCHOR, GROUND } from '../testing';
import { murkOf, pitchAt, Studs } from './index';

const ROAD: RoadStuds = {
  ...{ ids: ['osm:way/1'], wide: 6, every: 12 },
  line: [placeAt(0, 0), placeAt(400, 0), placeAt(400, 300)],
};

it('draws every light from near and fewer of the same from afar, never closer than reads as dots', () => {
  expect(pitchAt(12, 0.5)).toBe(12);
  let last = 12;
  for (let meters = 1; meters < 60; meters *= 1.3) {
    const pitch = pitchAt(12, meters);
    expect(pitch).toBeGreaterThanOrEqual(STUDS_LOOK.apart * meters);
    // Those that stay lie where they did.
    expect([1, 2]).toContain(pitch / last);
    last = pitch;
  }
  expect(last).toBeGreaterThan(48);
});

it('stands out the more the less one sees of the road', () => {
  expect(murkOf(0, 0, 0)).toBe(0);
  expect(murkOf(0, 1, 0)).toBeGreaterThan(0);
  expect(murkOf(0.5, 1, 0)).toBeGreaterThan(murkOf(0, 1, 0));
  expect(murkOf(0, 0, 0.9)).toBe(0.9);
  expect(murkOf(1, 1, 1)).toBe(1);
});

it('is in view along the road alone, and has its row in the legend from near', () => {
  const at = (x: number, y: number) => {
    const [[west, north], [east, south]] = [placeAt(x - 50, y - 50), placeAt(x + 50, y + 50)];
    return [Math.min(west, east), Math.min(north, south), Math.max(west, east), Math.max(north, south)] as const; // prettier-ignore
  };
  const studs = new Studs([ROAD], GROUND);
  const inMeters = ([west, south, east, north]: ReturnType<typeof at>) => {
    const [a, b] = [GROUND.meters([west, south]), GROUND.meters([east, north])];
    return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])] as const; // prettier-ignore
  };
  expect(studs.in(inMeters(at(200, 0)))).toBe(true);
  expect(studs.in(inMeters(at(200, 900)))).toBe(false);
  const all = new Grounds(ANCHOR, { courses: [], ponds: [], studs: [ROAD] });
  const [lng, lat] = placeAt(200, 0);
  expect(all.names([...at(200, 0)], { lng, lat, zoom: 18 })).toEqual(['road-lights']);
  expect(all.names([...at(200, 900)], { lng, lat, zoom: 18 })).toEqual([]);
  expect(all.names([...at(200, 0)], { lng, lat, zoom: 13 })).toEqual([]);
});

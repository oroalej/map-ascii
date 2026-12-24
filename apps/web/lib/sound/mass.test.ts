// @vitest-environment node
import { expect, it } from 'vitest';
import { groundCalls, groundLoops } from './grounds';
import { airOf } from './air';
import { riteAt, sinceService } from './mass';
import { HALF, scene } from './scene.test-utils';

const schedules = { worship: [{ weekdays: [0], times: ['06:00', '09:00'] }] };
/** Everything that is heard in the part of the service at this minute, in its order. */
const heardAt = (since: number, month = 6) => {
  const names: string[] = [];
  for (let t = 0; t < 240; t++) {
    const { name, turn } = riteAt(since, month, t);
    const heard = name && `${name}${turn?.take ?? ''}`;
    if (heard && !turn!.ending && names.at(-1) !== heard) names.push(heard);
  }
  return new Set(names);
};

it('knows how long the service has been on', () => {
  expect(sinceService({ minutes: 9 * 60 + 12, weekday: 0 }, schedules)).toBe(12);
  expect(sinceService({ minutes: 9 * 60 + 12, weekday: 1 }, schedules)).toBeUndefined();
  expect(sinceService({ minutes: 8 * 60 + 59, weekday: 0 }, schedules)).toBeUndefined();
  expect(sinceService({ minutes: 9 * 60, weekday: 0 })).toBeUndefined();
});

it('goes through the parts of the Mass in their order', () => {
  expect(heardAt(1)).toEqual(new Set(['hymn', 'organ']));
  expect(heardAt(5)).toContain('chant0');
  expect(heardAt(8)).toContain('chant1');
  expect(heardAt(12)).toEqual(new Set(['reading', 'response', 'hymn']));
  expect(heardAt(24)).toEqual(new Set(['reading']));
  expect(heardAt(37)).toContain('chant2');
  expect(heardAt(44)).toContain('peace');
  expect(heardAt(46)).toContain('chant3');
  expect(heardAt(50)).toEqual(new Set(['hymn', 'organ']));
  expect(heardAt(54.9)).toContain('hymn');
  // No part is one sound over and over, but for the homily.
  for (let since = 0; since < 55; since++)
    if (since < 19 || since > 40) expect(heardAt(since).size).toBeGreaterThan(1);
});

it('sings carols in December, and hymns in every other month', () => {
  expect(heardAt(1, 12)).toEqual(new Set(['carols', 'organ']));
  expect(heardAt(1, 11)).not.toContain('carols');
});

it('starts each song once, and lets nobody in who comes late', () => {
  const turns = Array.from({ length: 80 }, (_, t) => riteAt(1, 6, t));
  const begins = turns.filter(({ name, turn }) => name === 'hymn' && !turn!.ending);
  expect(begins).toHaveLength(8);
  expect(turns.filter(({ name }) => name === 'hymn')).toHaveLength(42);
});

it('rings the small bells at the consecration, and only then', () => {
  const local = { churches: [{ id: 'a', lng: 0.2 * HALF, lat: 0 }], schedules };
  const at = (since: number) => scene({ weekday: 0, minutes: 9 * 60 + since });
  const rings = (since: number) =>
    groundCalls(at(since), local, airOf(at(since))).find(({ name }) => name === 'handbells')!
      .perMinute;
  expect(rings(39)).toBeGreaterThan(3);
  expect(rings(12)).toBe(0);
  expect(rings(70)).toBe(0);
  // One voice then, and nobody sings.
  const loops = groundLoops(at(39), local, airOf(at(39)), 1).map(([name]) => name);
  expect(loops).toContain('reading');
  expect(loops).not.toContain('hymn');
});

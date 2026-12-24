// @vitest-environment node
import { expect, it } from 'vitest';
import { groundCalls, groundLoops } from './grounds';
import { airOf } from './air';
import { Mass, sinceService } from './mass';
import { HALF, scene } from './scene.test-utils';

const schedules = { worship: [{ weekdays: [0], times: ['06:00', '09:00'] }] };
/** What is heard from this minute on, second by second, on a map whose clock stands still. */
const listen = (since: number, seconds: number, month = 6, mass = new Mass()) =>
  Array.from({ length: seconds }, (_, t) => mass.step(since, month, t));
/** Everything that is heard in the part of the service at this minute. */
const heardAt = (since: number, month = 6) =>
  new Set(
    listen(since, 240, month).flatMap((rite) => rite && `${rite.name}${rite.turn.take ?? ''}`),
  );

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
  expect(heardAt(12)).toEqual(new Set(['reading', 'response', 'hymn', 'chant5']));
  expect(heardAt(24)).toEqual(new Set([undefined, 'reading']));
  expect(heardAt(37)).toContain('chant2');
  expect(heardAt(42)).toContain('chant4');
  expect(heardAt(44)).toContain('peace');
  expect(heardAt(46)).toContain('chant3');
  expect(heardAt(50)).toEqual(new Set(['hymn', 'organ']));
  expect(heardAt(54)).toContain('hymn');
  // No part is one sound over and over, but for the homily.
  for (let since = 0; since < 55; since++)
    if (since < 19 || since > 40) expect(heardAt(since).size).toBeGreaterThan(1);
});

it('sings carols in December, and hymns in every other month', () => {
  expect(heardAt(1, 12)).toEqual(new Set(['carols', 'organ']));
  expect(heardAt(1, 11)).not.toContain('carols');
});

it('sings neither the Gloria nor the Alleluia in Lent', () => {
  expect(heardAt(8, 3)).toEqual(new Set(['reading', 'response', 'organ']));
  expect(heardAt(12, 3)).toEqual(new Set(['reading', 'response', 'hymn']));
  expect(heardAt(5, 3)).toContain('chant0');
});

it('starts each song once, and lets nobody in who comes late', () => {
  const song = listen(1, 42).map((rite) => rite!);
  expect(new Set(song.map(({ name }) => name))).toEqual(new Set(['hymn']));
  expect(song.map(({ turn }) => turn.ending)).toEqual(song.map((_, t) => t >= 8));
  expect(listen(1, 43).at(-1)!.name).toBe('organ');
});

it('sings to its end what has begun, also when the next part is due or the service over', () => {
  for (const [until, next] of [
    [4, 'chant'],
    [55, undefined],
  ] as const) {
    const mass = new Mass();
    // It begins a few seconds before the part is over.
    const heard = Array.from({ length: 50 }, (_, t) => mass.step(until + (t - 5) / 60, 6, t)?.name);
    const first = heard[0];
    const slot = first === 'hymn' ? 42 : 22;
    expect(new Set(heard.slice(0, slot))).toEqual(new Set([first]));
    expect(heard[slot]).toBe(next);
  }
});

it('begins with a song for whoever comes, at any second', () => {
  const mass = new Mass();
  listen(1, 20, 6, mass);
  mass.leave();
  expect(mass.step(1, 6, 20)).toEqual({ name: 'hymn', turn: { ending: false } });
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

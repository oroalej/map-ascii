import type { OpenField, OpenLook } from '@atlas/shared';
import { expect, it } from 'vitest';
import type { Spot } from '../../fields/land';
import { placeAt } from '../../wildlife/frog-testing';
import type { WildScene } from '../../wildlife/scene';
import { insideOf } from '../sheet';
import { GROUND } from '../testing';
import { cowAt, herdOf } from './herd';
import { Open } from './index';
import { lookOn, TURNS } from './year';

const RING: Spot[] = [[0, 0], [160, 0], [160, 60], [60, 60], [60, 140], [0, 140]]; // prettier-ignore
const field = (over: Partial<OpenField> = {}): OpenField => ({
  ring: RING.map(([x, y]) => placeAt(x, y)),
  way: 0,
  year: [
    [60, 'plowed'],
    [100, 'lush'],
  ],
  ...over,
});
const at = (day: number, year: [number, OpenLook][] = field().year) => lookOn({ year }, day - 1);

it('turns a field from one look into the next over some days, and goes on into the new year', () => {
  expect(at(60)).toMatchObject({ before: 'lush', now: 'plowed', turned: 1 / TURNS });
  expect(at(66).turned).toBeCloseTo(7 / TURNS);
  expect(at(99)).toEqual({ before: 'lush', now: 'plowed', turned: 1, aged: 39 / 40 });
  // As the last of the year before left it.
  for (const day of [1, 30, 59, 200, 366])
    expect(at(day)).toMatchObject({ before: 'plowed', now: 'lush', turned: 1 });
  // How far along it is goes on over the new year, too.
  expect([100, 260, 1].map((day) => at(day).aged)).toEqual([0, 160 / 325, 266 / 325]);
  const late = [
    [40, 'crop'],
    [360, 'straw'],
  ] as [number, OpenLook][];
  expect(at(2, late)).toMatchObject({ before: 'crop', now: 'straw', turned: 8 / TURNS });
  for (const day of [1, 300]) expect(at(day, [[100, 'meadow']])).toMatchObject({ before: 'meadow', now: 'meadow' }); // prettier-ignore
});

it('keeps a herd together in its field, a step at a time', () => {
  const herd = herdOf(RING, 6, 5);
  for (let time = 0; time < 40_000; time += 97)
    for (let i = 0; i < herd.cows; i++) {
      const now = cowAt(herd, i, time);
      expect(insideOf(RING, ...(now.at as [number, number]))).toBeGreaterThan(0);
      const next = cowAt(herd, i, time + 1).at;
      expect(Math.hypot(next[0] - now.at[0], next[1] - now.at[1])).toBeLessThan(0.5);
    }
  const spots = [0, 1, 2, 3, 4, 5].map((i) => cowAt(herd, i, 500).at);
  spots.forEach((a, i) => spots.slice(i + 1).forEach((b) => expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(2.2))); // prettier-ignore
});

const scene = (over: Partial<WildScene> = {}) =>
  ({
    ...{ clock: 10, time: 5000, minutes: 600, midnight: 0, wide: 1, tall: 2, crowd: 1 },
    ...{ sunAltitude: 40, rain: 0, agents: [], storm: false },
    bounds: [...placeAt(-40, 180), ...placeAt(200, -40)],
    ...over,
  }) as unknown as WildScene;
const country = (over: Partial<OpenField> = {}) =>
  new Open({ fields: [field({ cattle: 4, egrets: 3, ...over })], gullies: [{ line: [placeAt(0, 0), placeAt(0, 90)], wide: 16 }], tracks: [] }, GROUND); // prettier-ignore
const found = (open: Open, over?: Partial<WildScene>) => {
  const { added = [] } = open.update(scene(over));
  return {
    cows: added.filter(({ vehicle }) => vehicle === 'carabao'),
    egrets: added.filter(({ bird }) => bird),
    boats: added.filter(({ kind }) => kind === 'boat'),
  };
};

it('has cattle only where they find something to eat, and egrets but no boat', () => {
  const open = country();
  open.now = { day: 150 };
  const { cows, egrets, boats } = found(open);
  expect([cows.length, egrets.length, boats.length]).toEqual([4, 3, 0]);
  expect(egrets[0]!.fieldLabel).toBe('Egret in a field (simulated)');
  open.now = { day: 80 };
  expect(found(open).cows).toEqual([]);
});

it('answers a click on one of the cattle, which lie down for the night', () => {
  const open = country();
  open.now = { day: 150 };
  const [cow] = found(open).cows;
  open.poke([cow!.lng, cow!.lat]);
  const minded = found(open, { clock: 10.1 }).cows;
  expect(minded.filter(({ emoji }) => emoji)).toHaveLength(1);
  expect(minded[0]!.emoji).toMatchObject({ mood: 'yummy', wordless: true });
  expect(found(open, { clock: 20 }).cows.some(({ emoji }) => emoji)).toBe(false);
  const night = found(open, { clock: 30, minutes: 1380, time: 80_000 }).cows;
  expect(night[0]!.fieldLabel).toBe('Cattle resting (simulated)');
  expect(night[0]!.lat).toBe(found(open, { clock: 31, minutes: 1381, time: 80_060 }).cows[0]!.lat);
});

it('is heard along its gullies while they run', () => {
  const open = country();
  expect(open.places).toEqual([]);
  open.now = { day: 0, wet: 0.3 };
  expect(open.places).toEqual([]);
  open.now = { day: 0, wet: 0.75, flow: { small: 0, large: 0 } };
  const [some] = open.places;
  expect(some).toMatchObject({ kind: 'torrent' });
  open.now = { day: 0, wet: 1, flow: { small: 1, large: 1 } };
  expect(open.places[0]!.force).toBeGreaterThan(some!.force!);
});

it('has corn grow until it is cut, and stand nowhere but in its field', () => {
  const open = country({ year: [[100, 'corn'], [180, 'tassels'], [200, 'straw']] }); // prettier-ignore
  const high = (day: number, x = 30, y = 30) => {
    open.now = { day: day - 1 };
    return open.tallAt(placeAt(x, y));
  };
  expect(high(110)).toBeLessThan(0.5);
  expect(high(150)).toBeGreaterThan(1);
  expect(high(190)).toBe(2.4);
  // The last of it comes down while the front goes over the field.
  expect(high(205)).toBe(2.4);
  expect(high(230)).toBe(0);
  expect(high(190, 100, 100)).toBe(0);
  open.now = { day: 150 };
  expect(open.cornIn([-10, -10, 10, 10])).toBe(true);
  expect(open.cornIn([200, 0, 300, 100])).toBe(false);
  open.now = { day: 250 };
  expect(open.cornIn([-10, -10, 10, 10])).toBe(false);
  expect(country().cornIn([-10, -10, 10, 10])).toBe(false);
});

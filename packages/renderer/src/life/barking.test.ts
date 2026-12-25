import { expect, it } from 'vitest';
import { BARKING, Barking, HOWLING, type BarkingWorld, type DogVoice } from './barking';
import { tileToLngLat } from '../raster/tile-space';
import type { Mover, TileLife } from './simulate';
import type { LifeWorld } from './world/life-world';
import { barkingWorld } from './world/noise';

const M = 1e-5;
const middle = { lng: 0, lat: 0 };
const night = { middle, dark: true, rain: 0 };
const life = { movers: [] as Mover[], tile: { z: 14, x: 8192, y: 8191 } } as unknown as TileLife;
/** Houses everywhere, a dog in the street or none, and maybe a siren; places are `M` degrees to a meter. */
function town(more: Partial<BarkingWorld> = {}) {
  const calls: string[] = [];
  const world: BarkingWorld = {
    dogNear: () => undefined,
    houseNear: (at) => at,
    off: ({ lng, lat }, east, north) => ({ lng: lng + east * M, lat: lat + north * M }),
    sirens: () => [],
    dogsWithin: () => [],
    bark: () => void calls.push('bark'),
    howl: () => void calls.push('howl'),
    ...more,
  };
  return { world, calls };
}
/** So long of it, and every voice once with when it began. */
function listen(dogs: Barking, world: BarkingWorld, seconds: number, now = night, from = 0) {
  const heard = new Map<number, DogVoice & { at: number }>();
  for (let clock = from; clock < from + seconds; clock += 0.1) {
    dogs.step(world, clock, now);
    for (const voice of dogs.recent ?? [])
      if (!heard.has(voice.id)) heard.set(voice.id, { ...voice, at: clock });
  }
  return [...heard.values()];
}

it('begins with one dog at night, goes on from yard to yard and dies away', () => {
  const heard = listen(new Barking(), town().world, BARKING.first[1] + 25);
  expect(heard.length).toBeGreaterThan(3);
  const [first, second] = heard;
  expect(first!.at).toBeGreaterThanOrEqual(BARKING.first[0]);
  expect(second!.at).toBeGreaterThan(first!.at);
  const away = heard.map(({ lng, lat }) => Math.hypot(lng - first!.lng, lat - first!.lat) / M);
  expect(Math.max(...away)).toBeGreaterThan(2 * BARKING.yards[0]);
  // Then all is quiet for a while.
  const last = heard.at(-1)!.at;
  expect(last).toBeLessThan(BARKING.first[1] + 20);
  expect(new Set(heard.map(({ does }) => does))).toEqual(new Set(['bark']));
});

it('is quiet by day, in the rain and where nobody lives', () => {
  const { world } = town();
  expect(listen(new Barking(), world, 90, { ...night, dark: false })).toEqual([]);
  expect(listen(new Barking(), world, 90, { ...night, rain: 1 })).toEqual([]);
  const { world: fields } = town({ houseNear: () => undefined });
  expect(listen(new Barking(), fields, 90)).toEqual([]);
});

it('is begun by a bang at night, but not again and again', () => {
  const dogs = new Barking();
  const { world } = town();
  dogs.rouse(middle, 0, 0);
  expect(listen(dogs, world, 2)).toEqual([]);
  dogs.rouse(middle, 2, 1);
  const [first] = listen(dogs, world, 3, night, 2);
  expect(first!.at).toBeCloseTo(3, 0);
  // A storm's thunder has them bark in its rain too.
  const wet = new Barking();
  const rain = { ...night, rain: 1 };
  expect(listen(wet, world, 1, rain)).toEqual([]);
  wet.rouse(middle, 1, 1);
  expect(listen(wet, world, 5, rain, 1).length).toBeGreaterThan(1);
});

it('finds the houses of whichever tile a yard is in', () => {
  const house = { obstacles: [4000, 4000], obstacleStarts: [0, 1], obstacleClosed: [1] };
  const lives = [8192, 8193].map((x) => ({ tile: { z: 14, x, y: 8191 }, perMeter: 3, geo: house }));
  const world = { tiles: new Map(lives.map((one, i) => [`${i}`, one])), owns: () => true };
  const yards = barkingWorld(world as unknown as LifeWorld);
  for (const { tile } of lives) {
    const [lng, lat] = tileToLngLat(tile, { x: 4010, y: 4010 });
    const [x, y] = tileToLngLat(tile, { x: 4000, y: 4000 });
    expect(yards.houseNear({ lng, lat }, 30)).toEqual({ lng: x, lat: y });
  }
});

it('is taken up by a dog in the street, each only once in a round', () => {
  const dog = { kind: 'dog', rank: 0.3, paint: 2, x: 5, y: 5 } as unknown as Mover;
  const asked: boolean[] = [];
  const { world, calls } = town({
    dogNear: (_, __, not) => {
      asked.push(not.has(dog));
      return not.has(dog) ? undefined : { life, dog };
    },
  });
  const heard = listen(new Barking(), world, 40);
  expect(calls).toEqual(['bark']);
  expect(asked.slice(1).every(Boolean)).toBe(true);
  expect(heard.filter(({ unseen }) => !unseen)).toHaveLength(1);
});

it('howls along the way of a siren, seen or behind the houses, by day as well', () => {
  const dogs = [0, 1].map(
    (i) => ({ kind: 'dog', rank: i / 2, paint: i, x: 5, y: 5 }) as unknown as Mover,
  );
  life.movers.push(...dogs);
  const siren = { kind: 'vehicle' } as unknown as Mover;
  let east = -100;
  const { world, calls } = town({
    sirens: () => [{ mover: siren, at: { lng: (east += 3) * M, lat: 0 }, hx: 1, hy: 0 }],
    dogsWithin: ({ lng }, reach) =>
      Math.abs(lng) < reach * M ? dogs.map((dog) => ({ life, dog })) : [],
  });
  const heard = listen(new Barking(), world, 14, { ...night, dark: false });
  expect(calls).toEqual(['howl', 'howl']);
  expect(heard.every(({ does }) => does === 'howl')).toBe(true);
  expect(heard.filter(({ unseen }) => unseen).length).toBeGreaterThan(2);
  const starts = heard.map(({ at }) => at);
  for (const [i, at] of starts.entries())
    if (i) expect(at - starts[i - 1]!).toBeGreaterThan(HOWLING.apart - 0.11);
});

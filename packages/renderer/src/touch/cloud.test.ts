import { expect, it } from 'vitest';
import { MOST_BURSTS } from '../life/cloudburst';
import { LittleClouds } from './cloud';
import { characterMeters } from './ink';
import { marksAt } from './testing';

const at: [number, number] = [123.19, 13.62];
/** Blowing east. */
const wind = { from: 270, dir: [1, 0] as [number, number], strength: 0.7 };
const held = (forMs?: number, zoom = 20) => {
  const clouds = new LittleClouds();
  const release = clouds.start(at, zoom, wind, 0);
  if (forMs !== undefined) release(forMs);
  return clouds;
};
const rainAfter = (clouds: LittleClouds, ms: number) => clouds.bursts(ms)[0]?.rain;
const drawnAfter = (clouds: LittleClouds, ms: number, zoom = 20) => {
  const [wide, tall] = characterMeters({ at }, { zoom });
  return marksAt(clouds.drawn(ms), ms / 1000, { wide, tall });
};

it('grows, rains for as long as it is held, and a while longer', () => {
  const clouds = held(10_000);
  expect(drawnAfter(clouds, 200).length).toBeLessThan(0.7 * drawnAfter(clouds, 1000).length);
  expect(rainAfter(clouds, 300)).toBe(0);
  expect([2000, 9000, 13_900].map((ms) => rainAfter(clouds, ms))).toEqual([1, 1, 1]);
  expect(rainAfter(clouds, 15_000)).toBe(0);
  expect(clouds.drawn(16_000)).toEqual([]);
});

it('rains even if it is let go at once, and never for longer than a hand would hold it', () => {
  expect(rainAfter(held(0), 3000)).toBe(1);
  expect(rainAfter(held(), 28_000)).toBe(1);
  expect(rainAfter(held(), 31_000)).toBe(0);
});

it('leaves wet ground, which dries in its own time and then is forgotten', () => {
  const clouds = held(5000);
  const [first, soaked, drying] = [1000, 9000, 40_000].map((ms) => clouds.bursts(ms)[0]!.wet);
  expect(first).toBeLessThan(0.3);
  expect(soaked).toBe(1);
  expect(drying).toBeGreaterThan(0.1);
  expect(drying).toBeLessThan(0.5);
  expect(clouds.bursts(60_000)).toEqual([]);
});

it('stays where it is while it is held, then goes with the wind, but not the wet ground', () => {
  const clouds = held(6000);
  const lngs = (ms: number) => [clouds.drawn(ms)[0]?.at[0], clouds.bursts(ms)[0]!.at[0]];
  expect(lngs(6000)).toEqual([at[0], at[0]]);
  const [cloud, ground] = lngs(11_000);
  expect(ground).toBeGreaterThan(at[0]);
  expect(cloud).toBeGreaterThan(ground!);
  expect(lngs(30_000)[1]).toBe(ground);
});

it('hangs over the far side of the round, with only drops where people are, at every zoom', () => {
  for (const zoom of [17, 18, 19, 20, 21]) {
    const [wide, tall] = characterMeters({ at }, { zoom });
    const clouds = held(undefined, zoom);
    const { radiusM } = clouds.bursts(3000)[0]!;
    const marks = drawnAfter(clouds, 3000, zoom);
    const drops = marks.filter(({ color }) => color === 0x8aa4c4);
    const cloud = marks.filter(({ color }) => color !== 0x8aa4c4);
    const foot = Math.max(...cloud.map(({ down }) => down));
    expect(foot).toBeLessThan(-0.5 * (radiusM / tall));
    expect(foot - Math.min(...cloud.map(({ down }) => down))).toBeGreaterThanOrEqual(2);
    // It hides what is behind it, and is no wider than where it rains.
    expect(cloud.some(({ glyph }) => glyph === ' ')).toBe(true);
    expect(Math.max(...cloud.map(({ across }) => Math.abs(across)))).toBeLessThan(
      1.3 * (radiusM / wide),
    );
    const cells = (Math.PI * radiusM ** 2) / (wide * tall);
    expect(drops.length).toBeGreaterThan(0.02 * cells);
    expect(drops.length).toBeLessThan(0.2 * cells);
    expect(drops.every(({ down }) => down > foot && down < radiusM / tall)).toBe(true);
  }
});

it('keeps no more than the drawings can show, the newest, and none once cleared', () => {
  const clouds = new LittleClouds();
  for (let i = 0; i <= MOST_BURSTS; i++) clouds.start(at, 20, wind, i);
  expect(clouds.bursts(2000).map(({ id }) => id)).toEqual([2, 3, 4, 5]);
  clouds.clear();
  expect(clouds.bursts(2000)).toEqual([]);
  expect(clouds.drawn(2000)).toEqual([]);
});

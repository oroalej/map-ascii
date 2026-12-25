import type { MountainConfig, Relief } from '@atlas/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Sun } from '../life/sun';
import type { WindNow } from '../life/wind';
import type { DrawingFrame } from '../drawings/frame';
import type { LngLat } from '../wildlife/scene';
import { drawBillows } from './drawing';
import { MountainClouds, type SkyNow } from '.';
import { SLOPES, SPELL } from './rain';
import { Layer } from './shader';
import type * as DrawingModule from './drawing';

vi.mock('./drawing', async (load) => ({
  ...(await load<typeof DrawingModule>()),
  drawBillows: vi.fn(),
}));
beforeEach(() => vi.clearAllMocks());

const twelve = (value: number) => Array<number>(12).fill(value);
/** Clear at six, in cloud at three. */
const config: MountainConfig = {
  name: { en: 'Fixture Mountain' },
  view: { lat: 13.65, lng: 123.08, zoom: 15 },
  foot: 100,
  clouds: {
    hours: [
      [6, 0, 1500],
      [15, 1, 700],
    ],
    months: twelve(1),
    cap: twelve(0),
  },
  source: 'Fixture',
};
/** Low in the west, a mountain in the east. */
const relief: Relief = {
  bounds: [123, 13.6, 123.1, 13.7],
  cols: 4,
  rows: 2,
  unit: 10,
  heights: [1, 1, 180, 180, 1, 1, 180, 180],
};
const sun: Sun = { azimuth: 200, altitude: 50 };
const sky = (hour: number, over: Partial<SkyNow> = {}): SkyNow => ({
  month: 7,
  minutes: hour * 60,
  sun,
  daylight: 1,
  moon: 0,
  gathered: 0,
  river: 0,
  seconds: 0,
  ...over,
});
const wind: WindNow = { dir: [1, 0], from: 270, strength: 1 };
const PLAIN: LngLat = [123.01, 13.65],
  SLOPE: LngLat = [123.085, 13.65];
const camera = (zoom: number, [lng, lat]: LngLat = SLOPE) => ({ lng, lat, zoom });
const around = ([lng, lat]: LngLat, half = 0.008): [number, number, number, number] => [
  lng - half,
  lat - half,
  lng + half,
  lat + half,
];
const clouds = (hour: number, over?: Partial<SkyNow>) => {
  const mountain = new MountainClouds(config, relief);
  mountain.sky(sky(hour, over), false);
  return mountain;
};
/** A place on the slopes that a cloud lies over, or none does. */
const spot = (mountain: MountainClouds, under: boolean) =>
  Array.from({ length: 400 }, (_, i): LngLat => [
    SLOPE[0] - 0.005 + (i % 20) * 0.0005,
    SLOPE[1] - 0.005 + Math.floor(i / 20) * 0.0005,
  ]).find((at) => mountain.over(at, camera(16)) === under)!;

describe('where they are', () => {
  it('stands on the slopes in the afternoon and nowhere on the plain', () => {
    const mountain = clouds(15);
    expect(mountain.around(around(SLOPE), camera(16))).toBeGreaterThan(0.5);
    expect(mountain.around(around(PLAIN), camera(16, PLAIN))).toBe(0);
    expect(mountain.high(around(SLOPE))).toBe(1);
    expect(mountain.high(around(PLAIN))).toBe(0);
    expect(spot(mountain, true)).toBeDefined();
  });
  it('has left them at the clearest hour, unless a storm brings its own', () => {
    expect(clouds(6).around(around(SLOPE), camera(16))).toBe(0);
    expect(clouds(6, { gathered: 1 }).around(around(SLOPE), camera(16))).toBeGreaterThan(0.5);
  });
  it('is nothing before the sky is known', () => {
    const mountain = new MountainClouds(config, relief);
    expect(mountain.around(around(SLOPE), camera(16))).toBe(0);
    expect(mountain.high(around(SLOPE))).toBe(0);
    mountain.step(1, wind, 0);
    expect(mountain.over(SLOPE, camera(16))).toBe(false);
  });
  it('is all around whoever comes down into them, though there is none left to click', () => {
    const mountain = clouds(15);
    expect(mountain.around(around(SLOPE, 0.0005), camera(19))).toBeGreaterThan(0.3);
    const over = spot(mountain, true);
    expect(mountain.over(over, camera(19))).toBe(false);
  });
});

describe('through the day', () => {
  it('gathers over some seconds when the hour jumps, not at once', () => {
    const mountain = clouds(6);
    mountain.sky(sky(15), false);
    const many = () => mountain.around(around(SLOPE), camera(16));
    expect(many()).toBe(0);
    for (let s = 0; s < 2; s += 0.1) mountain.step(0.1, wind, s);
    const some = many();
    for (let s = 2; s < 9; s += 0.1) mountain.step(0.1, wind, s);
    expect(many()).toBeGreaterThan(some);
    expect(many()).toBeGreaterThan(0.5);
  });
  it('is at once as it should be where nothing moves, and says so', () => {
    const mountain = new MountainClouds(config, relief);
    expect(mountain.sky(sky(6), true)).toBe(true);
    expect(mountain.sky(sky(6), true)).toBe(false);
    expect(mountain.sky(sky(15), true)).toBe(true);
    expect(mountain.around(around(SLOPE), camera(16))).toBeGreaterThan(0.5);
  });
});

it('says what somebody there would say of them', () => {
  const at = (hour: number, place = SLOPE, over?: Partial<SkyNow>) =>
    clouds(hour, over).talk(place);
  expect(at(15)).toBe('inside');
  expect(at(6)).toBe('few');
  expect(at(6, SLOPE, { gathered: 1 })).toBe('inside');
  // Off the slopes nobody does.
  expect(at(15, PLAIN)).toBeUndefined();
  // From its foot one sees them cover the top.
  const foot: LngLat = [123.041, 13.65];
  expect(clouds(15).talk(foot)).toBe('covered');
});

describe('the way through them', () => {
  const trail = (mountain: MountainClouds, now: number) => {
    const frame = {
      view: { camera: camera(16), width: 800, height: 600, dpr: 1 },
      placement: { toCell: (lng: number, lat: number) => [lng, lat] },
      focused: false,
    } as unknown as DrawingFrame;
    mountain.drawTops(...([{}, {}, {}, frame, now] as unknown as Parameters<MountainClouds['drawTops']>)); // prettier-ignore
    return vi.mocked(drawBillows).mock.lastCall?.[4].trail;
  };
  it('opens where the cursor goes, only over the slopes', () => {
    const mountain = clouds(15);
    mountain.move(PLAIN, 1000, camera(16));
    expect(trail(mountain, 1000)).toEqual([]);
    mountain.move(SLOPE, 1010, camera(16));
    expect(trail(mountain, 1020)).toHaveLength(1);
  });
  it('is blown much wider by a click, and counts the clicks at one cloud', () => {
    const mountain = clouds(15);
    mountain.move(SLOPE, 1000, camera(16));
    const [cursor] = trail(mountain, 1000)!;
    const fresh = clouds(15);
    expect(fresh.tap(SLOPE, 1000, camera(16))).toBe(0);
    const [click] = trail(fresh, 1000)!;
    expect(Math.abs(click![3])).toBeGreaterThan(3 * Math.abs(cursor![3]));
    expect(fresh.tap(SLOPE, 3000, camera(16))).toBe(1);
    expect(fresh.tap(SLOPE, 5000, camera(16))).toBe(2);
    // The next click is beside the hole that this one made, and is at the same cloud still.
    expect(fresh.tap([SLOPE[0] + 0.003, SLOPE[1]], 5500, camera(16))).toBe(3);
    // Another cloud, and the same one much later.
    expect(fresh.tap([SLOPE[0], SLOPE[1] + 0.01], 6000, camera(16))).toBe(0);
    expect(fresh.tap([SLOPE[0], SLOPE[1] + 0.01], 60_000, camera(16))).toBe(0);
  });
  it('leaves no cloud to click where a click opened it, until it has closed', () => {
    const mountain = clouds(15);
    const at = spot(mountain, true);
    expect(mountain.over(at, camera(16), 1000)).toBe(true);
    mountain.tap(at, 1000, camera(16));
    expect(mountain.over(at, camera(16), 2000)).toBe(false);
    // The cursor's own way is no hole.
    expect(clouds(15).over(at, camera(16), 2000)).toBe(true);
    expect(mountain.over(at, camera(16), 12_000)).toBe(true);
  });
  it('has the cloud speak from as far as it can be clicked', () => {
    expect(clouds(15).puffed(SLOPE)).toMatchObject({
      at: SLOPE,
      bubble: { subject: 'cloud', mood: 'cloudy', afar: true },
    });
  });
});

describe('the rain', () => {
  const wet = {
    ...config,
    rain: { river: { name: { en: 'Fixture River' }, view: config.view }, source: 'Fixture' },
  };
  const raining = (after: number, on: MountainConfig = wet) => {
    const mountain = new MountainClouds(on, relief);
    mountain.ask(1000);
    const by = { storm: undefined, chance: undefined, seed: 1 };
    mountain.rain({ ...by, seconds: 1000 });
    mountain.rain({ ...by, seconds: 1000 + after });
    mountain.sky(sky(6), true);
    return mountain;
  };
  const hard = SPELL.falls[1] + 1;
  it('comes with clouds of its own, also at the clearest hour', () => {
    expect(clouds(6).around(around(SLOPE), camera(16))).toBe(0);
    expect(raining(hard).around(around(SLOPE), camera(16))).toBeGreaterThan(0.5);
    expect(raining(hard).talk(SLOPE)).toBe('inside');
  });
  it('falls on the slopes and never on the plain, and only close up on whoever is there', () => {
    const mountain = raining(hard);
    expect(SLOPES.last).toBeLessThan(1800);
    expect(mountain.rainOn(SLOPE)).toBe(1);
    expect(mountain.rainOn(PLAIN)).toBe(0);
    expect(mountain.rainCloseUp(camera(19))).toBe(1);
    expect(mountain.rainCloseUp(camera(15))).toBe(0);
    expect(mountain.rainIn(around(SLOPE))).toEqual({ dark: 1, rain: 1 });
    expect(mountain.rainIn(around(PLAIN))).toEqual({ dark: 0, rain: 0 });
  });
  it('is not there before, after or without anything to go by', () => {
    for (const mountain of [raining(0), raining(SPELL.sinks[1] + 1), raining(hard, config)])
      expect(mountain.rainOn(SLOPE)).toBe(0);
    const mountain = raining(hard);
    expect(mountain.rain(undefined)).toMatchObject({ dark: 0, rain: 0, rise: 0, now: undefined });
  });
  it('comes of three clicks on a cloud, where the pack knows of rain', () => {
    expect([0, 1, 2, 3].map(raining(0).angry)).toEqual([false, false, true, true]);
    expect(raining(0, config).angry(5)).toBe(false);
    expect(raining(0).puffed(SLOPE, true)).toMatchObject({ bubble: { mood: 'raining' } });
  });
});

describe('what is drawn', () => {
  const layers = (mountain: MountainClouds, at: LngLat, over: object = {}) => {
    const frame = {
      view: { camera: camera(16, at), width: 800, height: 600, dpr: 1 },
      placement: { toCell: () => [0, 0] },
      focused: false,
      ...over,
    } as unknown as DrawingFrame;
    const to = [{}, {}, {}, frame, 0] as unknown as Parameters<MountainClouds['drawTops']>;
    mountain.drawUnder(...to);
    mountain.drawTops(...to);
    return vi
      .mocked(drawBillows)
      .mock.calls.splice(0)
      .map(([, , , , , layer]) => layer);
  };
  it('goes below whoever moves with its shadow, and above with its tops', () => {
    expect(layers(clouds(15), SLOPE)).toEqual([Layer.shadow, Layer.wisps, Layer.tops]);
  });
  it('is nothing out on the plain, in the legend’s focus or before the sky is known', () => {
    expect(layers(clouds(15), PLAIN)).toEqual([]);
    expect(layers(clouds(15), SLOPE, { focused: true })).toEqual([]);
    expect(layers(new MountainClouds(config, relief), SLOPE)).toEqual([]);
  });
});

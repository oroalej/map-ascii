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
  wind: { from: 90, strength: 0.7 },
  foggy: 0,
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

describe('in the morning', () => {
  /** The same land, with a valley down its slope. */
  const valleys = [{ line: [1230950, 136500, -900, 0], half: [15, 15], from: 0 }];
  const dawn = (altitude: number, over: Partial<SkyNow> = {}, land: Relief = { ...relief, valleys }) => {
    const mountain = new MountainClouds(config, land);
    mountain.sky(sky(6, { sun: { azimuth: 90, altitude }, ...over }), true);
    return mountain;
  }; // prettier-ignore
  it('has the plain in its shadow at first, and whoever is there says so', () => {
    const mountain = dawn(2);
    expect(mountain.shaded(PLAIN)).toBeGreaterThan(0.9);
    expect(mountain.shades(around(PLAIN))).toBe(true);
    expect(mountain.talk(PLAIN)).toBe('shaded');
    expect(dawn(45).talk(PLAIN)).toBeUndefined();
    expect(dawn(45).shades(around(PLAIN))).toBe(false);
    expect(dawn(2, { gathered: 1 }).shades(around(PLAIN))).toBe(false);
  });
  it('is told by who stands in it, below the top', () => {
    // On its west side the land still rises.
    const side: LngLat = [123.05, 13.66];
    expect(dawn(2).talk(side)).toBe('shaded');
    expect(dawn(45).talk(side)).toBe('few');
  });
  it('has fog in its valley on a foggy night until the sun gets there', () => {
    const bed: LngLat = [123.06, 13.65];
    const night = dawn(-40, { foggy: 0.7 });
    expect(night.foggy(around(bed, 0.004), camera(18))).toBe(true);
    expect(night.talk(bed)).toBe('flowing');
    expect(night.pooled).toBeGreaterThan(0);
    // Where nothing moves the map is drawn again as it comes on.
    const same = { sun: { azimuth: 90, altitude: -40 }, foggy: 0.7 };
    expect(night.sky(sky(6, same), true)).toBe(false);
    expect(night.sky(sky(6, { ...same, minutes: 365 }), true)).toBe(true);
    // A click clears it, where it is, and is none on a cloud.
    const cleared = vi.spyOn(night['trail'], 'clearing');
    expect(night.clear([123.06, 13.68], 0, camera(18))).toBe(false);
    expect(cleared).not.toHaveBeenCalled();
    expect(night.clear(bed, 0, camera(18))).toBe(true);
    expect(cleared).toHaveBeenCalledOnce();
    // Sounds are muffled down there.
    expect(night.fogAround(around(bed, 0.002))).toBeGreaterThan(0.3);
    expect(night.fogAround(around([123.06, 13.68], 0.002))).toBe(0);
  });
  it('comes down when the hour jumps, and goes again, but is there at once on a map just opened', () => {
    const bed: LngLat = [123.06, 13.65];
    const mountain = new MountainClouds(config, { ...relief, valleys });
    const there = () => mountain.foggy(around(bed, 0.002), camera(18));
    const go = (seconds: number) => {
      for (let s = 0; s < seconds; s += 0.1) mountain.step(0.1, wind, s);
    };
    const late = sky(2, { sun: { azimuth: 90, altitude: -40 }, foggy: 0.7 });
    mountain.sky(late, false);
    expect(there()).toBe(true);
    mountain.sky(sky(12), false);
    expect(there()).toBe(true);
    go(6);
    expect(there()).toBe(false);
    mountain.sky(late, false);
    go(0.5);
    const { front } = mountain['flow'];
    expect(there()).toBe(false);
    go(1);
    expect(mountain['flow'].front).toBeGreaterThan(front);
    go(10);
    expect(there()).toBe(true);
  });
  it('has the fog of the plain from afar, and leaves it to the fields’ own close up', () => {
    // Off to the side of the valley.
    const [low, high]: LngLat[] = [
      [123.01, 13.68],
      [123.085, 13.68],
    ];
    const night = dawn(-40, { minutes: 270, foggy: 0.7 });
    expect(night.foggy(around(low!, 0.004), camera(15))).toBe(true);
    expect(night.foggy(around(low!, 0.004), camera(18))).toBe(false);
    expect(night.foggy(around(high!, 0.002), camera(15))).toBe(false);
  });
  it('has none of it on other nights, or once the sun is up', () => {
    const bed: LngLat = [123.06, 13.65];
    for (const none of [
      dawn(-40),
      dawn(-40, { foggy: 0.7, gathered: 1 }),
      dawn(-40, { foggy: 0.7 }, relief),
      dawn(50, { minutes: 600, foggy: 0.7 }),
    ]) {
      expect(none.foggy(around(bed, 0.004), camera(18))).toBe(false);
      expect(none.pooled).toBe(0);
    }
  });
});

describe('pouring over the ridge', () => {
  // All day, on the west side of a ridge that stands in the wind from the east.
  const pours = { over: 1000, hours: [[0, 1]] as [number, number][], months: twelve(1), source: 'Fixture' }; // prettier-ignore
  const LEE: LngLat = [123.055, 13.65];
  const spills = (over: Partial<SkyNow> = {}, own: MountainConfig = { ...config, pours }) => {
    const mountain = new MountainClouds(own, relief);
    mountain.sky(sky(6, over), true);
    return mountain;
  };
  it('comes down on the side that the wind goes to, and is a cloud there', () => {
    const mountain = spills();
    expect(mountain.over(LEE, camera(15))).toBe(true);
    expect(mountain.shown(around(LEE), camera(15))).toBe(true);
    // Farther down one sees it, and higher up one is in it.
    expect(mountain.talk([123.041, 13.65])).toBe('pouring');
    expect(mountain.talk(LEE)).toBe('inside');
    expect(mountain.over(PLAIN, camera(15))).toBe(false);
  });
  it('is told of also where the slopes have no other clouds', () => {
    const clouds = { ...config.clouds, hours: [[0, 0.2, 1700]] as [number, number, number][] };
    const mountain = spills({}, { ...config, clouds, pours });
    expect(mountain['reached'](around(LEE, 0.002))).toBe(false);
    expect(mountain.shown(around(LEE), camera(15))).toBe(true);
    expect(mountain.shown(around(PLAIN), camera(15))).toBe(false);
  });
  it('needs a wind, an open sky and a pack that has it', () => {
    for (const none of [spills({ wind: { from: 90, strength: 0.1 } }), spills({}, config)])
      expect(none.over(LEE, camera(15))).toBe(false);
    expect(spills({ gathered: 1 })['pouring']).toBe(0);
  });
  it('turns with the season’s wind at once where nothing moves, else once it has stopped', () => {
    const [still, moving] = [spills(), spills()];
    const other = sky(6, { wind: { from: 270, strength: 0.7 } });
    still.sky(other, true);
    expect(still['spill']!.from).toBe(270);
    moving.sky(other, false);
    expect(moving['spill']!.from).toBe(90);
    for (let s = 0; s < 9; s += 0.1) {
      moving.sky(other, false);
      moving.step(0.1, wind, s);
    }
    expect(moving['spill']!.from).toBe(270);
  });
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

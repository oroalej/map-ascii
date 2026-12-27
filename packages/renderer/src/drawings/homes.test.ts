import { localMetricProjection, type RuntimeEvening } from '@atlas/shared';
import { describe, expect, it, vi } from 'vitest';
import type * as GpuModule from '../gpu';
import { createTexture, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { sample } from '../life/random';
import type { TileDraw } from '../passes';
import { HOME_STRIDE } from '../raster/homes';
import { metersPerUnit, tileToLngLat } from '../raster/tile-space';
import { televisionPicture } from '../shaders/drawings/homes';
import { CLOCK, Homes, HOMES_WIDE, HouseClock, hushed, reached, type HomesScene } from './homes';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  createTexture: vi.fn(() => ({})),
}));
/** All that the shader would look up: a context of its own is sent every row. */
const texelsOf = (homes: Homes) => {
  homes.texture({} as GL, {} as Programs);
  return vi.mocked(createTexture).mock.lastCall![5] as Uint8Array;
};

/** Everyone is home by seven, at dinner from then on, and in bed between ten and midnight. */
const evening: RuntimeEvening = {
  home: [
    [17, 0],
    [19, 1],
  ],
  bed: [
    [22, 0],
    [24, 0.9],
  ],
  rise: [
    [28, 0],
    [30, 1],
  ],
  dinner: [19, 20],
  tv: [
    [18, 0],
    [20, 0.5],
  ],
};
const tile = { z: 16, x: 55192, y: 30256 };
const MIDDLE = 2048;
const middle = tileToLngLat(tile, { x: MIDDLE, y: MIDDLE });
const { from } = localMetricProjection(middle);
const meters = metersPerUnit(tile);
const SEEDS = Array.from({ length: 300 }, (_, i) => Math.imul(i + 1, 0x9e3779b1) >>> 8);
/** Homes in a row to the east, so many m apart, the first with the index 1. */
const street = (seeds: readonly number[] = SEEDS, apart = 1): TileDraw[] => [
  {
    tile,
    mesh: {
      homes: Float32Array.from(
        seeds.flatMap((seed, i) => [
          i + 1,
          MIDDLE + (i * apart) / meters,
          MIDDLE,
          seed,
          0,
          0,
          0,
          0,
          0,
        ]),
      ),
    } as unknown as TileDraw['mesh'],
  },
];
const scene = (over: Partial<HomesScene> = {}): HomesScene => ({
  now: 0,
  shared: 1_766_000_000,
  minutes: 20 * 60,
  day: 100,
  fixed: false,
  still: true,
  daylight: 0,
  camera: { lng: middle[0], lat: middle[1], zoom: 19 },
  tiles: street(),
  ...over,
});
const lit = (homes: Homes, count = SEEDS.length) =>
  Array.from({ length: count }, (_, i) => homes.lit(i + 1));
const countAt = (minutes: number, over: Partial<HomesScene> = {}) => {
  const homes = new Homes(evening);
  homes.update(scene({ minutes, ...over }));
  return lit(homes).filter(Boolean).length;
};

it('reads the curves, which stay at their ends', () => {
  expect([12, 17, 18, 19, 36].map((hour) => reached(evening.home, hour))).toEqual([
    0, 0, 0.5, 1, 1,
  ]);
});

describe('the clock of the houses', () => {
  const time = { minutes: 1200, fixed: false, still: false, now: 0, shared: 0 };
  it('starts a little behind for whoever comes, or picks another hour, and catches up', () => {
    const clock = new HouseClock();
    expect(clock.at(time)).toBe(1200 - CLOCK.behind);
    const later = clock.at({ ...time, now: 5000 });
    expect(later).toBeGreaterThan(1200 - CLOCK.behind);
    expect(later).toBeLessThan(1200);
    expect(clock.at({ ...time, minutes: 1201, now: 1000 * CLOCK.seconds })).toBe(1201);
    expect(clock.at({ ...time, minutes: 1320, now: 40_000 })).toBe(1320 - CLOCK.behind);
  });
  it('is not set back by midnight', () => {
    const clock = new HouseClock();
    clock.at({ ...time, minutes: 1439 });
    expect(clock.at({ ...time, minutes: 0, now: 60_000 })).toBe(0);
  });
  it('goes on and back a little while the hour stands still, without a jump', () => {
    const clock = new HouseClock();
    const at = (shared: number) => clock.at({ ...time, fixed: true, now: 60_000 + shared, shared });
    clock.at({ ...time, fixed: true, now: 0 });
    let last = at(0);
    const seen = [last];
    for (let shared = 1; shared <= 2 * CLOCK.round; shared++) {
      const now = at(shared);
      expect(Math.abs(now - last)).toBeLessThan(0.25);
      seen.push((last = now));
    }
    expect(Math.min(...seen)).toBeCloseTo(1200 + CLOCK.drift[0], 0);
    expect(Math.max(...seen)).toBeCloseTo(1200 + CLOCK.drift[1], 0);
  });
  it('is the time on the map with reduced motion', () => {
    expect(new HouseClock().at({ ...time, fixed: true, still: true })).toBe(1200);
  });
});

describe('the homes', () => {
  it('leave an empty house dark all night, and tell its roof that it is one', () => {
    const homes = new Homes(evening);
    const records = street(SEEDS.slice(0, 20));
    const own = records[0]!.mesh.homes!;
    own[3] = -1 - own[3]!;
    homes.update(scene({ tiles: records }));
    expect(lit(homes, 20).map(Boolean)).toEqual([false, ...Array<boolean>(19).fill(true)]);
    expect([1, 2, 99].map((index) => homes.empty(index))).toEqual([true, false, false]);
  });

  it('light up one by one, and go dark again one by one', () => {
    const homes = new Homes(evening);
    let before = new Set<number>();
    const counts: number[] = [];
    for (let minutes = 16.5 * 60, now = 0; minutes < 24 * 60; minutes += 5, now += 300_000) {
      homes.update(scene({ minutes, now }));
      const on = new Set(lit(homes).flatMap((is, i) => (is ? [i] : [])));
      // No home changes its mind.
      if (minutes < 21.8 * 60) for (const home of before) expect(on.has(home)).toBe(true);
      else if (minutes > 22 * 60) for (const home of on) expect(before.has(home)).toBe(true);
      // Whoever puts out their last lamp says so.
      const beds = homes.switched.filter(({ bed }) => bed);
      expect(beds).toHaveLength([...before].filter((home) => !on.has(home)).length);
      expect(homes.switched).toHaveLength(beds.length);
      counts.push(on.size);
      before = on;
    }
    expect(counts[0]).toBe(0);
    expect(Math.max(...counts)).toBe(SEEDS.length);
    expect(counts.at(-1)).toBeLessThan(0.2 * SEEDS.length);
    const most = Math.max(...counts.map((count, i) => Math.abs(count - (counts[i - 1] ?? 0))));
    expect(most).toBeLessThan(0.12 * SEEDS.length);
  });
  it('have an evening that goes on after midnight', () => {
    // The next day began at midnight, but it is the same night: whoever is up stays up.
    const homes = new Homes(evening);
    homes.update(scene({ minutes: 1439, day: 100 }));
    const before = lit(homes);
    homes.update(scene({ minutes: 0, day: 101, now: 60_000 }));
    const after = lit(homes);
    expect(after.filter((is, i) => is && !before[i])).toEqual([]);
    expect(before.filter((is, i) => is && !after[i]).length).toBeLessThan(6);
    expect(after.filter(Boolean).length).toBeGreaterThan(10);
  });
  it('are up again before it is light', () => {
    expect(countAt(3 * 60)).toBeLessThan(countAt(5.5 * 60));
  });
  it('have no lamp on by day, whoever is home', () => {
    expect(countAt(20 * 60, { daylight: 1 })).toBe(0);
  });
  it('are left alone by day until somebody comes home or it gets dark', () => {
    const homes = new Homes(evening),
      tiles = street(SEEDS.slice(0, 20));
    let asked = 0;
    const { mesh } = tiles[0]!,
      records = mesh.homes!;
    Object.defineProperty(records, 'length', { get: () => (asked++, 20 * HOME_STRIDE) });
    let now = 0;
    const tell = (over: Partial<HomesScene>) => {
      asked = 0;
      homes.update(scene({ tiles, still: false, minutes: 13 * 60, daylight: 1, now: (now += 1000), ...over })); // prettier-ignore
      return asked > 0;
    };
    // Once to tell them, once more to see that nothing goes on changing.
    expect([1, 2, 3, 4].map(() => tell({}))).toEqual([true, true, false, false]);
    homes.arrive(3, now);
    expect(tell({})).toBe(true);
    expect(homes.lit(3)).toBe(true);
    for (let i = 0; i < 20; i++) tell({ now: (now += 60_000) });
    expect(homes.lit(3)).toBe(false);
    expect(tell({})).toBe(false);
    expect(tell({ minutes: 20 * 60, daylight: 0 })).toBe(true);
    expect(lit(homes, 20)).toContain(true);
  });
  it('tell the shader their rooms, a number of their own, the television and their roof', () => {
    const homes = new Homes(evening);
    homes.update(scene({ minutes: 20.5 * 60 }));
    const texels = texelsOf(homes);
    const byHome = SEEDS.map((_, i) => [...texels.subarray((i + 1) * 4, (i + 2) * 4)]);
    byHome.forEach(([rooms, dice, television, bright], i) => {
      expect(rooms).toBeGreaterThan(0);
      expect(dice).toBe(SEEDS[i]! & 255);
      expect([0, 255]).toContain(television);
      expect(bright).toBe(255);
    });
    const watching = byHome.filter(([, , television]) => television).length;
    expect(watching).toBeGreaterThan(0.35 * SEEDS.length);
    expect(watching).toBeLessThan(0.65 * SEEDS.length);
    // Nothing is known of a building that is no home.
    expect([...texels.subarray(0, 4)]).toEqual([0, 0, 0, 0]);
  });
  it('make more room in the texture for a home with a higher index', () => {
    const homes = new Homes(evening);
    const far = 40 * HOMES_WIDE + 3;
    const tiles = street([7]);
    tiles[0]!.mesh.homes![0] = far;
    homes.update(scene({ tiles }));
    expect(homes.lit(far)).toBe(true);
    expect(texelsOf(homes).length).toBeGreaterThan(far * 4);
  });
  it('change their lamps by and by, but not for someone who has just come', () => {
    const homes = new Homes(evening);
    const seen = scene({ still: false, fixed: true, minutes: 19 * 60 });
    homes.update(seen);
    // Whoever comes sees them as they are.
    const brightest = () => {
      const texels = texelsOf(homes);
      return SEEDS.map((_, i) => texels[(i + 1) * 4 + 3]!);
    };
    let last = brightest();
    for (let now = 250; now < 30_000; now += 250) {
      homes.update({ ...seen, now, shared: seen.shared + now / 1000 });
      const next = brightest();
      next.forEach((bright, i) => expect(Math.abs(bright - last[i]!)).toBeLessThanOrEqual(12));
      last = next;
    }
  });
  it('do nothing from afar', () => {
    const homes = new Homes(evening);
    expect(homes.update(scene({ camera: { lng: middle[0], lat: middle[1], zoom: 13 } }))).toBe(
      false,
    );
  });
  it('give the ear the nearest televisions only', () => {
    const homes = new Homes(evening);
    homes.update(scene({ minutes: 21 * 60, tiles: street(SEEDS, 5) }));
    expect(homes.televisions).toHaveLength(6);
    const east = homes.televisions.map(([lng]) => lng);
    expect(east).toEqual([...east].sort((a, b) => a - b));
    expect(east.at(-1)).toBeLessThan(from([60, 0])[0]);
  });
});

describe('someone who comes home', () => {
  /** A home that is still dark at six. */
  const seed = SEEDS.find((one) => sample(one, 100, 1) > 0.7)!;
  const at = (now: number) => scene({ minutes: 18 * 60, now, tiles: street([seed]) });
  it('finds it dark, and lights it', () => {
    const homes = new Homes(evening);
    homes.update(at(0));
    expect(homes.lit(1)).toBe(false);
    expect(homes.turn(seed)).toBeGreaterThan(0);
    homes.expect(1, 0);
    homes.update(at(1000));
    expect(homes.lit(1)).toBe(false);
    homes.arrive(1, 2000);
    homes.update(at(2000));
    expect(homes.lit(1)).toBe(true);
    // It stays on until its evening would have it so.
    homes.update(at(60_000));
    expect(homes.lit(1)).toBe(true);
    homes.update({ ...at(120_000), minutes: 20 * 60 });
    expect(homes.lit(1)).toBe(true);
  });
  it('is waited for in the dark, though not forever', () => {
    const homes = new Homes(evening);
    homes.expect(1, 0);
    const later = { ...at(1000), minutes: 20 * 60 };
    homes.update(later);
    expect(homes.lit(1)).toBe(false);
    homes.update({ ...later, now: 60_000 });
    expect(homes.lit(1)).toBe(true);
  });
});

describe('insects at a lamp', () => {
  const swarms = [{ at: middle }];
  it('have the homes near it switch off one by one, and on again once they are gone', () => {
    const homes = new Homes(evening);
    const tiles = street(SEEDS.slice(0, 100));
    const off: number[] = [];
    const lists = new Set<unknown>();
    const go = (from: number, to: number, there: boolean) => {
      for (let now = from; now < to; now += 250) {
        homes.update(scene({ now, tiles, swarms: there ? swarms : [] }));
        lists.add(homes.switched);
        for (const { off: is } of homes.switched) off.push(+is);
      }
    };
    go(0, 2000, false);
    expect(lit(homes, 100).every(Boolean)).toBe(true);
    go(2000, 40_000, true);
    const dark = lit(homes, 100).flatMap((is, i) => (is ? [] : [i]));
    // Each home is a meter further off.
    expect(Math.max(...dark)).toBeLessThan(38);
    expect(dark.length).toBeGreaterThan(20);
    expect(off.filter(Boolean).length).toBeGreaterThanOrEqual(dark.length);
    off.length = 0;
    go(40_000, 70_000, false);
    expect(lit(homes, 100).every(Boolean)).toBe(true);
    expect(off.every((is) => !is)).toBe(true);
    expect(off.length).toBeGreaterThanOrEqual(dark.length);
    // Each list of them is a new one, by which it is told only once.
    expect(lists.size).toBeGreaterThan(100);
  });
  it('are given another try now and then', () => {
    const home = { seed: 5, since: 0 };
    const off = Array.from({ length: 600 }, (_, now) => hushed({ ...home, seen: now }, now));
    expect(off[0]).toBe(false);
    const changes = off.filter((is, i) => i && is !== off[i - 1]).length;
    expect(changes).toBeGreaterThan(3);
    expect(changes).toBeLessThan(16);
  });
});

it('sends the texture only the rows that changed', () => {
  const gl = { bindTexture: vi.fn(), pixelStorei: vi.fn(), texSubImage2D: vi.fn(), deleteTexture: vi.fn() }; // prettier-ignore
  const programs = {} as Programs;
  const homes = new Homes(evening);
  homes.update(scene({ minutes: 17 * 60 }));
  vi.mocked(createTexture).mockClear();
  const texture = homes.texture(gl as unknown as GL, programs);
  expect(createTexture).toHaveBeenCalledTimes(1);
  expect(homes.texture(gl as unknown as GL, programs)).toBe(texture);
  expect(gl.texSubImage2D).not.toHaveBeenCalled();
  homes.update(scene({ minutes: 20 * 60, now: 1000, tiles: street([SEEDS[0]!]) }));
  homes.texture(gl as unknown as GL, programs);
  expect(gl.texSubImage2D).toHaveBeenCalledTimes(1);
  // From the first row, one of them.
  expect(gl.texSubImage2D.mock.calls[0]!.slice(3, 6)).toEqual([0, HOMES_WIDE, 1]);
  // A context that was lost takes its texture along.
  homes.texture(gl as unknown as GL, {} as Programs);
  expect(createTexture).toHaveBeenCalledTimes(2);
  expect(gl.deleteTexture).not.toHaveBeenCalled();
});

it('has no television flash more than twice a second', () => {
  // The most changes there can be within any second; not every one of them is to a brighter color.
  for (let own = 0; own < 40; own += 2.9) {
    const changes: number[] = [];
    let last = televisionPicture(0, own);
    for (let time = 0; time < 60; time += 1 / 120) {
      const shown = televisionPicture(time, own);
      expect(shown).toBeGreaterThanOrEqual(last);
      if (shown !== last) changes.push(time);
      last = shown;
    }
    changes.forEach((time, i) => expect((changes[i + 2] ?? Infinity) - time).toBeGreaterThan(1));
  }
});

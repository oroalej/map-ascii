import { localMetricProjection } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { project } from '../camera';
import { metersPerCssPx } from '../grid';
import { LifeBuilder } from '../life/geometry';
import { left as tile, right } from '../life/testing/continuity';
import { HOLDS_MS, lights, packGenerators, runs, starting, suppliedAt } from '../power/generators';
import { OWN_MARK } from '../power/mark';
import { litAfter, type Outage } from '../power/outage';
import { sequenceOf } from '../power/sequence';
import { EXTENT, metersPerUnit, tileToLngLat } from '../raster/tile-space';
import type { Pen } from '../touch/touches';
import { GENERATORS, Generators, generatorsIn, holdBack } from './generators';
import type { SightScene } from './sights';

/** The lamp, and the ground round it in meters east and south. */
const MIDDLE = 2048;
const LAMP = tileToLngLat(tile, { x: MIDDLE, y: MIDDLE });
const { to, from } = localMetricProjection(LAMP);
const at = (x: number, y: number) => from([x, -y]);
const START = 10_000;
/** A square block of 200 m round the lamp. */
const outage = (more: Partial<Outage> = {}, lamp = LAMP): Outage => {
  const [size, meters] = [100, 2];
  const step = meters / metersPerCssPx({ lng: lamp[0], lat: lamp[1], zoom: 0 });
  const [x, y] = project(...lamp, 0);
  const block = {
    west: x - (size / 2) * step,
    north: y - (size / 2) * step,
    step,
    size,
    order: new Uint8Array(size * size).fill(100),
    far: 110,
  };
  const sequence = sequenceOf(block, []);
  return {
    id: 3,
    lamp,
    block,
    sequence: () => sequence,
    since: START,
    ...more,
  };
};

type House = readonly [x: number, y: number, wide: number, deep: number];
const unit = metersPerUnit(tile);
const here = (x: number, y: number) => ({ x: MIDDLE + x / unit, y: MIDDLE + y / unit });
/** Small houses are homes; each larger one has a shop in it, but for the `quiet`. */
const town = (houses: readonly House[], hospitals: readonly number[] = [], quiet = false) => {
  const builder = new LifeBuilder();
  for (const [x, y, w, h] of houses)
    if (w * h > 100 && !quiet) builder.shop(here(x + w / 2, y + h / 2), 5);
  for (const [x, y, w, h] of houses)
    builder.area('blocked', [[here(x, y), here(x + w, y), here(x + w, y + h), here(x, y + h)]], false); // prettier-ignore
  hospitals.forEach((i) => {
    const [x, y, w, h] = houses[i]!;
    builder.hospital(`h${i}`, here(x + w / 2, y + h / 2), 0);
  });
  return [{ tile, life: builder.finish() }];
};
/** Rows of small houses, 8 m by 8 m, and among them some large buildings. */
const small = Array.from({ length: 24 }, (_, i): House => [-90 + (i % 8) * 24, -80 + Math.floor(i / 8) * 20, 8, 8]); // prettier-ignore
const large = Array.from({ length: 12 }, (_, i): House => [-90 + (i % 6) * 30, 10 + Math.floor(i / 6) * 34, 22, 16]); // prettier-ignore

describe('who has a generator', () => {
  it('is three of the large buildings at most, each a little later than the other', () => {
    const found = generatorsIn(outage(), town([...small, ...large]));
    expect(found).toHaveLength(3);
    for (const { middle, starts } of found) {
      expect(-to(middle)[1]).toBeGreaterThan(10);
      expect(starts).toBeGreaterThanOrEqual(1000 * GENERATORS.starts[0]);
      expect(starts).toBeLessThanOrEqual(1000 * GENERATORS.starts[1]);
    }
    expect(found[0]!.starts).toBeLessThan(found[1]!.starts);
  });

  it('is never a home, nor a shop in a small house, and a hospital in any case', () => {
    expect(generatorsIn(outage(), town(small))).toEqual([]);
    expect(generatorsIn(outage(), town(large, [], true))).toEqual([]);
    expect(generatorsIn(outage(), town([[-90, 10, 16, 12]]))).toEqual([]);
    expect(generatorsIn(outage(), town(large, [0, 2, 4, 6, 8]))).toHaveLength(5);
    for (const i of [2, 9, 17]) {
      const [x, y, w, h] = small[i]!;
      const [first] = generatorsIn(outage(), town([...small, ...large], [i]));
      const [east, north] = to(first!.middle);
      expect([east, -north].map(Math.round)).toEqual([x + w / 2, y + h / 2]);
    }
  });

  it('is a large school as well', () => {
    const builder = new LifeBuilder();
    const hall = [here(0, 10), here(30, 10), here(30, 30), here(0, 30)];
    builder.area('blocked', [hall], false);
    const tiles = () => [{ tile, life: builder.finish() }];
    expect(generatorsIn(outage(), tiles())).toEqual([]);
    builder.place(here(15, 20), 'school', 20);
    expect(generatorsIn(outage(), tiles())).toHaveLength(1);
  });

  it('is one for a building that lies in two tiles, and lights all of it', () => {
    // 100 m to either side of the border, of which each tile has all but the farthest 52 m.
    const across = (tile: typeof right, from: number, to: number) => {
      const builder = new LifeBuilder();
      const [west, east] = [from / unit, to / unit];
      const [north, south] = [MIDDLE - 15 / unit, MIDDLE + 15 / unit];
      for (const x of [west + 20 / unit, east - 20 / unit]) builder.shop({ x, y: MIDDLE }, 5);
      builder.area('blocked', [[{ x: west, y: north }, { x: east, y: north }, { x: east, y: south }, { x: west, y: south }]], false); // prettier-ignore
      return { tile, life: builder.finish() };
    };
    const border = EXTENT * unit;
    const lamp = tileToLngLat(right, { x: 0, y: MIDDLE });
    const dark = outage({}, lamp);
    const tiles = [across(tile, border - 100, border + 48), across(right, -48, 100)];
    const found = generatorsIn(dark, tiles);
    expect(found).toHaveLength(1);
    dark.generators = found;
    const there = localMetricProjection(lamp);
    for (const x of [-90, -20, 0, 20, 90])
      expect(suppliedAt(dark, there.from([x, 0]), START + 60_000), `${x}`).toBe(true);
    expect(suppliedAt(dark, there.from([110, 0]), START + 60_000)).toBe(false);
    // No light falls out where only a tile ends.
    for (const place of found[0]!.glow) {
      const [x, y] = there.to(place);
      expect(Math.max(Math.abs(x) - 100, Math.abs(y) - 15)).toBeGreaterThan(0);
    }
  });

  it('starts only once the light of the one before holds, or places between them would flash', () => {
    for (let id = 1; id < 30; id++) {
      const starts = generatorsIn(outage({ id }), town([...small, ...large, ...large.map(([x, y, w, h]): House => [x, y - 100, w, h])])).map(({ starts }) => starts); // prettier-ignore
      expect(starts).toHaveLength(3);
      starts.slice(1).forEach((at, i) => expect(at - starts[i]!).toBeGreaterThanOrEqual(HOLDS_MS));
    }
  });

  it('waits for lightning to pass, and those after it wait as long', () => {
    const dark = outage();
    dark.generators = generatorsIn(dark, town([...small, ...large]));
    const [first, ...later] = dark.generators.map(({ starts }) => starts) as [number, ...number[]];
    holdBack(dark, START + first - GENERATORS.waits - 10);
    expect(dark.generators.map(({ starts }) => starts)).toEqual([first, ...later]);
    for (let ms = first - 1000; ms < first + 3000; ms += 100) holdBack(dark, START + ms);
    const late = 3000 - 100 + GENERATORS.waits;
    expect(dark.generators.map(({ starts }) => starts - late)).toEqual([first, ...later].map((starts) => expect.closeTo(starts, 6) as number)); // prettier-ignore
    // One that runs already is not stopped by it.
    holdBack(dark, START + first + late + 10);
    expect(dark.generators[0]!.starts).toBeCloseTo(first + late, 6);
  });

  it('stands beside the wall with room round it, away from the fronts that the map shows', () => {
    const [x, y, w, h] = large[2]!;
    const place = (houses: readonly House[]) => {
      const [east, north] = to(generatorsIn(outage(), town(houses))[0]!.at);
      return [east - x, -north - y] as const;
    };
    const [east, south] = place([large[2]!]);
    expect(east < 0 || south < 0).toBe(true);
    expect(Math.min(Math.abs(east), Math.abs(south))).toBeCloseTo(GENERATORS.off[0], 1);
    // With others built right up to it on those sides it is by a front, a little farther off.
    const [front, below] = place([large[2]!, [x - 3, y - 3, 2.5, h + 6], [x - 3, y - 3, w + 6, 2.5]]); // prettier-ignore
    expect(front > w || below > h).toBe(true);
  });
});

describe('its light', () => {
  const dark = outage();
  dark.generators = generatorsIn(dark, town([...small, ...large]));
  const [first] = dark.generators;
  const on = START + first!.starts;

  it('falters twice before it holds, with no more than two flashes a second', () => {
    const seen = Array.from({ length: 300 }, (_, i) => lights(first!, dark, on + 10 * i));
    const rises = seen.flatMap((lit, i) => (lit && !seen[i - 1] ? [10 * i] : []));
    expect(rises).toHaveLength(3);
    expect(rises[2]! - rises[0]!).toBeGreaterThan(1000);
    expect(seen.slice(HOLDS_MS / 10 + 1).every(Boolean)).toBe(true);
    expect(lights(first!, dark, on - 1)).toBe(false);
  });

  it('comes on so that a flash once it has started is never the third light in a second', () => {
    const rises = Array.from({ length: 300 }, (_, i) => 10 * i).filter(
      (ms) => lights(first!, dark, on + ms) && !lights(first!, dark, on + ms - 10),
    );
    for (let ms = 0; ms < 3000; ms += 10) {
      if (starting(dark, on + ms)) continue;
      const all = [...rises, ms].sort((a, b) => a - b);
      all.slice(2).forEach((at, i) => expect(at - all[i]!, `${ms}`).toBeGreaterThan(1000));
    }
    expect(starting(dark, on)).toBe(true);
    expect(starting(dark, on + HOLDS_MS - 1)).toBe(false);
  });

  it('is in that building and nowhere else, until the power is back', () => {
    const later = on + 5000;
    expect(suppliedAt(dark, first!.middle, later)).toBe(true);
    expect(suppliedAt(dark, at(-86, -76), later)).toBe(false);
    expect(suppliedAt(dark, first!.at, later)).toBe(false);
    // That is by and by, so far from the lamp.
    const back = { ...dark, back: later };
    const until = later + litAfter(back, first!.cell);
    expect(until).toBeGreaterThan(later);
    expect(runs(first!, back, until - 1)).toBe(true);
    expect(runs(first!, back, until)).toBe(false);
  });

  it('falls out of it all round, a little before its walls', () => {
    const [x, y] = to(first!.middle);
    const off = first!.glow.map((p) => to(p)).map(([a, b]) => [Math.abs(a - x), Math.abs(b - y)]);
    expect(off.length).toBeGreaterThanOrEqual(8);
    for (const [east, north] of off)
      expect(Math.max(east! - 11, north! - 8)).toBeCloseTo(GENERATORS.shines.off, 1);
    // On every side.
    for (const way of [-1, 1])
      for (const k of [0, 1])
        expect(first!.glow.some((p) => way * (to(p)[k]! - [x, y][k]!) > 5)).toBe(true);
  });

  it('is told to the shaders on the cells of its building', () => {
    const [x, y] = project(...first!.middle, 0);
    const scale = 1 / (2 * dark.block.step);
    const grid = { cols: 20, rows: 20, world: [scale, scale, x * scale - 10, y * scale - 10] as const }; // prettier-ignore
    const texels = new Uint8Array(20 * 20 * 4);
    packGenerators(texels, grid, dark, on - 1);
    expect(texels.every((v) => !v)).toBe(true);
    texels[(10 * 20 + 10) * 4 + 2] = 255;
    packGenerators(texels, grid, dark, on + 5000);
    const lit = Array.from({ length: 400 }, (_, i) => texels[i * 4 + 2]).filter((v) => v === OWN_MARK); // prettier-ignore
    // 22 m by 16 m, in cells of 4 m, with those it only touches; but for the head of a lamp.
    expect(lit.length).toBeGreaterThanOrEqual(20);
    expect(lit.length).toBeLessThanOrEqual(42);
    expect(texels[(10 * 20 + 10) * 4 + 2]).toBe(255);
  });

  it('comes with a box that shivers, and with smoke that the wind takes along', () => {
    const [lng, lat] = first!.at;
    const marks = (now: number, dir: readonly [number, number] = [1, 0], night = 0) =>
      new Generators()
        .step({
          now,
          camera: { lng, lat, zoom: 19.5 },
          bounds: [lng - 1e-4, lat - 1e-4, lng + 1e-4, lat + 1e-4],
          wind: { from: 0, dir, strength: 1.5 },
          outage: dark,
        } as unknown as SightScene)
        .map(({ at, draw }) => {
          const out: { glyph: string; across: number; down: number }[] = [];
          const mark = (glyph: string, across: number, down: number) => out.push({ glyph, across, down }); // prettier-ignore
          draw!({ age: 1, wide: 0.55, tall: 1.1, night, mark } as unknown as Pen);
          return { at, out };
        });
    expect(marks(on - 1)).toEqual([]);
    const [light, smoke, box] = marks(on + 9000);
    expect(light!.out).toEqual([]);
    expect(marks(on + 9000, [1, 0], 1)[0]!.out.length).toBeGreaterThan(100);
    // While its light falters there is none on the ground either.
    expect(marks(on + 400, [1, 0], 1)[0]!.out).toEqual([]);
    expect(box!.out.map(({ glyph }) => glyph).join('')).toMatch(/^\[.\]$/);
    expect(box!.at).not.toEqual(marks(on + 9000 + 1000 / GENERATORS.rate)[2]!.at);
    expect(Math.max(...smoke!.out.map(({ across }) => across))).toBeGreaterThan(8);
    expect(Math.min(...marks(on + 9000, [-1, 0])[1]!.out.map(({ across }) => across))).toBeLessThan(-8); // prettier-ignore
    for (const { glyph } of smoke!.out) expect(glyph).toMatch(/^[ -~]$/);
  });
});

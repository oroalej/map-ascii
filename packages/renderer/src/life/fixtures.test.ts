import { describe, expect, it } from 'vitest';
import { gridArraysBuilt } from './testing/allocations';
import { placeGrid } from '../grid';
import { unpackGlyph } from '../glyphs/select';
import { tileToLngLat } from '../raster/geometry';
import { mapGlyphs, themes } from '../theme';
import { LifeBuilder } from './geometry';
import { lightByte, LampState } from './lights';
import {
  FixturePart,
  createFixturePackingScratch,
  cullFixtures,
  packFixtures,
  tileFixtures,
  updateFixtureSignals,
  type FixtureGrid,
  type StreetFixture,
} from './fixtures';
import {
  pedestrianState,
  signalIdentity,
  signalLight,
  signalState,
  SignalPresses,
} from './signals';
import { LifeWorld } from './simulate';

const grid: FixtureGrid = {
  cols: 100,
  rows: 100,
  cellWidth: 5,
  cellHeight: 9,
  toCell: (x, y) => [x, y],
};
const glyphs = mapGlyphs(themes.dark);
// Exercise indices above 255, as the live atlas now contains them.
const glyph = (s: string) => 256 + glyphs.indexOf(s);
const lamp: StreetFixture = {
  kind: 'streetlight',
  base: [40.5, 40.5],
  tip: [43.5, 40.5],
  forward: [41.5, 40.5],
  right: [40.5, 41.5],
  roadCenter: [45.5, 40.5],
  state: LampState.flicker,
  seed: 17,
};
const signal: StreetFixture = {
  kind: 'signal',
  base: [60.5, 60.5],
  tip: [61.5, 60.5],
  forward: [61.5, 60.5],
  right: [60.5, 61.5],
  seed: 7,
  group: 'a',
  midBlock: false,
};
const pack = (fixtures: StreetFixture[], zoom = 19, g = grid, clock = 0) =>
  packFixtures(new Uint8Array(g.cols * g.rows * 4), g, fixtures, zoom, glyph, clock);
const cells = (out: Uint8Array) => {
  const result: { at: number; glyph: number; part: number; info: number }[] = [];
  for (let at = 0; at < out.length; at += 4) {
    if (!out[at + 3]) continue;
    const decoded = unpackGlyph(out[at]!, out[at + 1]!);
    result.push({ at, glyph: decoded.glyph, part: decoded.cls, info: out[at + 2]! });
  }
  return result;
};

describe('packFixtures allocations', () => {
  it('constructs no grid-sized typed array on a repeat call with its scratch', () => {
    const scratch = createFixturePackingScratch();
    const out = new Uint8Array(grid.cols * grid.rows * 4);
    const repack = () => packFixtures(out, grid, [lamp, signal], 19, glyph, 0, scratch);
    // A fresh scratch sizes its owner buffer once.
    expect(gridArraysBuilt(grid.cols * grid.rows, repack)).toBeGreaterThan(0);
    expect(gridArraysBuilt(grid.cols * grid.rows, repack)).toBe(0);
  });
});

describe('cullFixtures', () => {
  it('drops only fixtures that cannot reach the window and packs identical texels', () => {
    const camera = { lng: 123.185, lat: 13.624, zoom: 18.5 };
    const view = { camera, dpr: 1, width: 400, height: 300 };
    const placed = placeGrid(view, { w: 5, h: 9 }, 83, 37);
    const g: FixtureGrid = {
      cols: 83,
      rows: 37,
      cellWidth: 5,
      cellHeight: 9,
      toCell: placed.toCell,
    };
    const at = (east: number, north: number): [number, number] => [
      camera.lng + east / (111_320 * Math.cos((camera.lat * Math.PI) / 180)),
      camera.lat + north / 111_320,
    ];
    const light = (east: number): StreetFixture => ({
      ...lamp,
      base: at(east, 0),
      tip: at(east + 3, 0),
      forward: at(east + 4, 0),
      right: at(east, -1),
      roadCenter: at(east + 6, 0),
    });
    const pole = (id: string, east: number) => ({
      id,
      road: 'r',
      component: 'r/0',
      at: at(east, 5),
      heading: [1, 0] as [number, number],
      normal: [0, 1] as [number, number],
      transformer: false,
    });
    const crossing: StreetFixture = {
      kind: 'utility-span',
      span: { id: 's', kind: 'corridor', from: pole('a', -900), to: pole('b', 900), seed: 1 },
    };
    const near = light(5),
      far = light(2000),
      farPole: StreetFixture = { kind: 'utility-pole', pole: pole('c', -3000) };
    const fixtures = [near, far, farPole, crossing, signal];
    const [west, south] = placed.fromCell!(0, 0),
      [east, north] = placed.fromCell!(83, 37);
    const culled = cullFixtures(fixtures, [
      west,
      Math.min(south, north),
      east,
      Math.max(south, north),
    ]);
    expect(culled).toEqual([near, crossing, signal]);
    const packAll = packFixtures(new Uint8Array(83 * 37 * 4), g, fixtures, 18.5, glyph, 0);
    const packCulled = packFixtures(new Uint8Array(83 * 37 * 4), g, culled, 18.5, glyph, 0);
    expect(packCulled.texels).toEqual(packAll.texels);
    expect(packCulled.visibility).toEqual(packAll.visibility);
    expect(cells(packAll.texels).length).toBeGreaterThan(0);
  });
});

describe('street fixtures', () => {
  it('packs and updates lamps from the same pressed offset snapshot', () => {
    const presses = new SignalPresses();
    presses.press(signal.seed, false, 0);
    const packed = packFixtures(
      new Uint8Array(grid.cols * grid.rows * 4),
      grid,
      [signal],
      19,
      glyph,
      0,
      undefined,
      presses.offsets,
    );
    expect(packed.signals[0]!.color).toBe(1);
    updateFixtureSignals(packed, 3, presses.offsets);
    expect(packed.signals[0]!.color).toBe(0);
    const repacked = packFixtures(
      new Uint8Array(grid.cols * grid.rows * 4),
      grid,
      [signal],
      19,
      glyph,
      3,
      undefined,
      presses.offsets,
    );
    expect(repacked.texels).toEqual(packed.texels);
  });
  it('blinks the lamps of a broken controller together', () => {
    const presses = new SignalPresses();
    for (let i = 0; i < 5; i++) presses.press(signal.seed, false, i * 0.1);
    const other: StreetFixture = { ...signal, group: 'b', base: [70.5, 60.5] };
    const packed = pack([signal, other]);
    const lamps = (clock: number) => {
      updateFixtureSignals(packed, clock, presses.offsets);
      return packed.signals.map(({ color }) => color);
    };
    expect([1, 1.5, 2].map(lamps)).toEqual([
      [1, 1],
      [3, 3],
      [1, 1],
    ]);
  });
  it('blinks the lamps of one that rests at night together, and none of its walkers', () => {
    const other: StreetFixture = { ...signal, group: 'b', base: [70.5, 60.5] };
    const packed = pack([signal, other]);
    const offsets = { [signalIdentity(signal.seed, false)]: { ahead: 0, rests: true } } as const;
    const lamps = (clock: number) => {
      updateFixtureSignals(packed, clock, offsets);
      return packed.signals.map(({ color }) => color);
    };
    // Amber and out in turn, each for half a second.
    expect([7, 7.4, 7.5, 7.9, 8].map(lamps)).toEqual(
      [1, 1, 3, 3, 1].map((color) => [color, color]),
    );
    for (const group of ['a', 'b'] as const)
      expect(pedestrianState(signal.seed, 7, false, group, offsets)).toBe('dark');
  });
  it('owns flagpoles in one tile and accepts worker geometry without flags', () => {
    const tile = { z: 16, x: 55192, y: 30266 };
    const builder = new LifeBuilder();
    builder.flagpole({ x: 100, y: 200 }, 1);
    builder.flagpole({ x: -10, y: 200 }, 1);
    const geometry = builder.finish();
    const fixtures = tileFixtures(tile, geometry);
    expect(fixtures).toHaveLength(1);
    expect(fixtures[0]).toMatchObject({
      kind: 'flagpole',
      flag: 'PH',
      base: tileToLngLat(tile, { x: 100, y: 200 }),
    });
    geometry.flagpoles = undefined;
    expect(tileFixtures(tile, geometry)).toHaveLength(0);
  });

  it('keeps missing style bytes compatible with legacy worker geometry', () => {
    const builder = new LifeBuilder();
    builder.addLamps([1000, 1000, LampState.working, 3, 1001, 1000, 1000, 1000]);
    const geometry = builder.finish();
    geometry.lampStyles = undefined;
    const fixtures = tileFixtures({ z: 16, x: 55209, y: 30264 }, geometry);
    expect(fixtures).toHaveLength(1);
    expect(fixtures[0]).toMatchObject({ kind: 'streetlight', style: 'streetlight', site: false });
  });

  it('packs a lamp and a signal a cell each, from where they show, and no other hardware', () => {
    expect(cells(pack([lamp, signal], 14).texels)).toHaveLength(0);
    expect(cells(pack([lamp, signal], 16).texels).map((c) => c.part)).toEqual([FixturePart.lamp]);
    const flag: StreetFixture = { ...lamp, kind: 'flagpole', flag: 'PH' };
    for (const zoom of [17.5, 19, 21])
      expect(cells(pack([lamp, signal, flag], zoom).texels).map((c) => c.part)).toEqual([
        FixturePart.lamp,
        FixturePart.signal,
      ]);
    expect(cells(pack([{ ...lamp, site: true }], 17.9).texels)).toHaveLength(0);
  });

  it('leaves a signal its cell where a lamp stands in it too', () => {
    const packed = pack([{ ...lamp, base: signal.base, roadCenter: [70, 60.5] }, signal]);
    expect(cells(packed.texels).map((c) => c.part)).toEqual([FixturePart.signal]);
  });

  it('preserves dead/flickering lamp state independently of phase updates', () => {
    for (const state of [LampState.working, LampState.dead, LampState.flicker]) {
      const packed = pack([{ ...lamp, state }, signal]);
      const lamps = cells(packed.texels).filter((c) => c.part === FixturePart.lamp);
      expect(lamps.length).toBeGreaterThan(0);
      expect(lamps.every((c) => c.info === lightByte(state, lamp.seed))).toBe(true);
      updateFixtureSignals(packed, 40);
      expect(cells(packed.texels).filter((c) => c.part === FixturePart.lamp)).toEqual(lamps);
    }
  });

  it('packs a lamp that is switched off as it does a dead one', () => {
    const packed = (over: object) => pack([{ ...lamp, ...over }]).texels;
    expect(packed({ out: true })).toEqual(packed({ state: LampState.dead }));
    expect(packed({ out: true })).not.toEqual(packed({}));
  });

  it('uses the exact traffic clock, updates phase bytes only, and freezes when it stops', () => {
    const world = new LifeWorld();
    const packed = pack([signal], 19, grid, world.signalClock);
    expect(world.visible(19, 1, [0, 0], undefined, undefined, 0, 0)).toEqual([]);
    const geometry = cells(packed.texels).map(({ at, glyph, part }) => ({ at, glyph, part }));
    const colors = { red: 0, amber: 1, green: 2, dark: 3 };
    for (let i = 0; i < 700; i++) {
      world.step(0.1);
      updateFixtureSignals(packed, world.signalClock);
      expect(
        cells(packed.texels).every(
          (c) => c.info === colors[signalLight(signalState(signal.seed, world.signalClock), 'a')],
        ),
      ).toBe(true);
    }
    const frozen = packed.texels.slice();
    expect(updateFixtureSignals(packed, world.signalClock)).toBe(false);
    expect(packed.texels).toEqual(frozen);
    expect(cells(packed.texels).map(({ at, glyph, part }) => ({ at, glyph, part }))).toEqual(
      geometry,
    );
  });

  it('clips safely and reports viewport visibility rather than offscreen grid margins', () => {
    expect(pack([lamp, signal], 19, { ...grid, visible: () => false }).visibility).toEqual({
      streetlights: false,
      trafficSignals: false,
      utilities: false,
    });
    expect(pack([lamp, signal]).visibility).toEqual({
      streetlights: true,
      trafficSignals: true,
      utilities: false,
    });
    expect(cells(pack([signal], 19, { ...grid, cols: 2, rows: 2 }).texels)).toHaveLength(0);
    const clipped = {
      ...signal,
      base: [0.5, 0.5] as [number, number],
      tip: [1.5, 0.5] as [number, number],
      forward: [1.5, 0.5] as [number, number],
      right: [0.5, 1.5] as [number, number],
    };
    expect(cells(pack([clipped], 19, { ...grid, cols: 5, rows: 5 }).texels).length).toBeGreaterThan(
      0,
    );
  });

  it('keeps phase seeds across buffered tile seams and assigns centers to one tile', () => {
    const tile = { z: 16, x: 55192, y: 30266 };
    const b = new LifeBuilder();
    b.signal({ x: 100, y: 200 }, 8, 90, 0, true);
    const fixtures = tileFixtures(tile, b.finish());
    expect(fixtures).toHaveLength(4);
    const neighbor = new LifeBuilder();
    neighbor.signal({ x: 100 - 4096, y: 200 }, 8, 90, 0, true);
    expect(tileFixtures({ ...tile, x: tile.x + 1 }, neighbor.finish())).toHaveLength(0);
    const other = new LifeBuilder();
    other.signal({ x: 200, y: 400 }, 8, 90, 0, true);
    const deeper = tileFixtures({ z: 17, x: tile.x * 2, y: tile.y * 2 }, other.finish());
    expect(deeper.map((f) => f.seed)).toEqual(fixtures.map((f) => f.seed));
    expect(deeper[0]!.base[0]).toBeCloseTo(fixtures[0]!.base[0], 8);
    expect(fixtures[0]!.base[0]).not.toBe(tileToLngLat(tile, { x: 100, y: 200 })[0]);
  });
});

import { localMetricProjection } from '@atlas/shared';
import { describe, expect, it, vi } from 'vitest';
import { MAX_ZOOM } from '../camera';
import { DEFAULT_CELLS } from '../density';
import { metersPerCssPx } from '../grid';
import { gridArraysBuilt } from './testing/allocations';
import type { TilePoint } from '../raster/geometry';
import { BEAM, CANDLE, FLOOD, STREETLIGHT } from './config';
import { groundLight, POOLS, seenOf, SOURCES } from './light-sources';
import {
  lampCondition,
  LAMP_STRIDE,
  LampState,
  lightByte,
  packBeams,
  packCandles,
  packLights,
  packTorches,
  packWands,
  createConePackingScratch,
  placeTileLamps,
  SIDE_CELLS,
  TORCH_LIGHT,
  WAND,
  type LightGrid,
  type LitLine,
  type VisibleLamp,
} from './lights';
import type { VisibleAgent } from './simulate';
import { candleLamps } from './seasonal-candles';
import { CandleFlare } from './candle-flare';
import { glyphFragmentFor } from '../shaders/glyph';
import { bloomExtractFragment } from '../bloom';
import { ARC_LIGHT, BEACON_LIGHT, FIRE_LIGHT } from '../power/mark';
import { headlightLook } from './headlight-looks';
import { BRAKE_GLOW, FLASH, FLASH_BEAM } from './lamps';

it('flare uniforms and the candle pool share their five-bit seed without repacking pools', () => {
  const candle = { kind: 'season-candle' as const, at: [0, 0] as [number, number], seed: 91 };
  const lamps = candleLamps([candle], 19),
    flare = new CandleFlare(candle, 0);
  const uniforms = flare.uniforms(1, (lng, lat) => [lng * 1e6, lat * 1e6])!;
  expect(uniforms.center[3]).toBe(lamps[0]!.seed);
  expect(lamps[0]!.state).toBe(LampState.candle);
  const shader = glyphFragmentFor();
  expect(shader).toContain('float flare = candleFlareAt(g,sampleCell)');
  // One call site: ANGLE D3D11 inlines every call, and this one is the shader's dearest.
  expect(shader.match(/lampOn\(/g)).toHaveLength(2);
  expect(shader).toContain('lampOn(g, clock, p) * switchedOn(g)');
  expect(shader).toContain('(g>>3)!=int(u_candleFlare.w+0.5)');
  expect(flare.uniforms(3, () => [0, 0])).toBeUndefined();
});

const EXTENT = 4096;

/** Each lamp's fields (one tile unit per meter). */
const lampsOf = (lines: readonly LitLine[], origin?: TilePoint) => {
  const out = placeTileLamps(lines, 1, EXTENT, origin);
  const lamps = [];
  for (let i = 0; i < out.length; i += LAMP_STRIDE) {
    lamps.push({
      x: out[i]!,
      y: out[i + 1]!,
      pool: [out[i + 4]!, out[i + 5]!],
      center: [out[i + 6]!, out[i + 7]!],
    });
  }
  return lamps.sort((a, b) => a.x - b.x || a.y - b.y);
};
const road = (width: number, ...points: [number, number][]): LitLine => ({
  width,
  points: points.map(([x, y]): TilePoint => ({ x, y })),
});

describe('placeTileLamps', () => {
  it('spaces lamps on a world lattice, alternating sides at the road’s edge', () => {
    // A 100 m road along x, 10 m wide: lattice lines every 30 m cross it at 120, 150, 180.
    const lamps = lampsOf([road(10, [100, 500], [200, 500])]);
    expect(lamps.map((l) => l.x)).toEqual([120, 150, 180]);
    const edge = 5 - STREETLIGHT.setback;
    expect(lamps.map((l) => l.y)).toEqual([500 + edge, 500 - edge, 500 + edge]);
    // The road's center line beside each, and its pool in over the road where its arm reaches.
    expect(lamps.map((l) => l.center)).toEqual([
      [120, 500],
      [150, 500],
      [180, 500],
    ]);
    const over = edge - STREETLIGHT.reach;
    expect(lamps.map((l) => l.pool[1])).toEqual([500 + over, 500 - over, 500 + over]);
  });

  it('places the same lamps whichever way the road runs', () => {
    const one = lampsOf([road(10, [100, 500], [200, 500])]);
    const other = lampsOf([road(10, [200, 500], [100, 500])]);
    expect(other.map((l) => [l.x, l.y])).toEqual(one.map((l) => [l.x, l.y]));
  });

  it('agrees across neighboring tiles, so lamps don’t bunch at a tile’s edge', () => {
    // One road seen from two tiles side by side (the second 4096 m east), each with its buffer.
    const west = lampsOf([road(6, [3900, 500], [4300, 500])], { x: 0, y: 0 });
    const east = lampsOf([road(6, [-196, 500], [204, 500])], { x: EXTENT, y: 0 });
    const all = [...west.map((l) => [l.x, l.y]), ...east.map((l) => [l.x + EXTENT, l.y])];
    all.sort((a, b) => a[0]! - b[0]!);
    for (let i = 1; i < all.length; i++) {
      expect(all[i]![0]! - all[i - 1]![0]!).toBeCloseTo(STREETLIGHT.spacing);
      // Sides still alternate across the edge.
      expect(Math.sign(all[i]![1]! - 500)).toBe(-Math.sign(all[i - 1]![1]! - 500));
    }
  });

  it('centers a narrow road’s pools no further in than its center line', () => {
    const [first] = lampsOf([road(4, [100, 500], [200, 500])]);
    expect(first!.pool[0]).toBeCloseTo(120);
    expect(first!.pool[1]).toBeCloseTo(500);
  });

  it('never stands a lamp on the center line, however narrow the road', () => {
    const lamps = lampsOf([road(1, [100, 500], [200, 500])]);
    expect(lamps.length).toBeGreaterThan(0);
    for (const l of lamps) {
      expect(Math.abs(l.y - 500)).toBeCloseTo(0.5 * STREETLIGHT.minSide);
    }
  });

  it('keeps only lamps inside the tile', () => {
    const lamps = lampsOf([road(6, [-100, 10], [100, 10])]);
    expect(lamps.length).toBeGreaterThan(0);
    for (const l of lamps) {
      expect(l.x).toBeGreaterThanOrEqual(0);
      expect(l.y).toBeGreaterThanOrEqual(0);
    }
  });

  it('keeps lamps out of a divided road’s median', () => {
    // Two carriageways 12 m apart, the second the other way.
    const lamps = lampsOf([road(6, [0, 500], [300, 500]), road(6, [300, 512], [0, 512])]);
    expect(lamps.length).toBeGreaterThan(0);
    for (const l of lamps) expect(l.y < 500 || l.y > 512).toBe(true);
  });

  it('lights a junction from a corner, outside both roads, and spaces lamps around it', () => {
    const along = road(6, [0, 500], [100, 500], [200, 500]);
    const across = road(6, [100, 500], [100, 700]);
    const lamps = lampsOf([along, across]);
    const corner = lamps.find((l) => Math.hypot(l.x - 100, l.y - 500) < 6);
    expect(corner).toBeDefined();
    expect(Math.abs(corner!.x - 100)).toBeGreaterThan(3);
    expect(Math.abs(corner!.y - 500)).toBeGreaterThan(3);
    // Its pool reaches over the junction.
    expect(Math.hypot(corner!.pool[0]! - 100, corner!.pool[1]! - 500)).toBeLessThan(
      Math.hypot(corner!.x - 100, corner!.y - 500),
    );
    for (const a of lamps) {
      for (const b of lamps) {
        if (a !== b)
          expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(STREETLIGHT.minGap);
      }
    }
  });

  it('adds no junction where one road simply carries on as the next', () => {
    const joined = lampsOf([road(6, [0, 500], [100, 500]), road(6, [100, 500], [200, 500])]);
    const whole = lampsOf([road(6, [0, 500], [200, 500])]);
    expect(joined.map((l) => [l.x, l.y])).toEqual(whole.map((l) => [l.x, l.y]));
  });
});

describe('lampCondition', () => {
  it('is fixed by position, with about the configured shares out and flickering', () => {
    expect(lampCondition(123, 456)).toEqual(lampCondition(123, 456));
    const counts = [0, 0, 0];
    const n = 5000;
    for (let i = 0; i < n; i++) counts[lampCondition((i * 37) % 4096, (i * 131) % 4096).state]!++;
    expect(counts[LampState.dead]! / n).toBeCloseTo(STREETLIGHT.dead, 1);
    expect(counts[LampState.flicker]! / n).toBeCloseTo(STREETLIGHT.flicker, 1);
  });
});

/** lng → column and lat → row, one cell per degree. */
const grid: LightGrid = { cols: 20, rows: 20, toCell: (lng, lat) => [lng, lat] };
const cell = (out: Uint8Array, col: number, row: number) =>
  Array.from(out.subarray((row * grid.cols + col) * 4, (row * grid.cols + col) * 4 + 4));
/** A lamp whose pool is centered on its head, well off its road's center line. */
const lamp = (lng: number, lat: number, state: LampState, seed = 0, radius = 3): VisibleLamp => ({
  lng,
  lat,
  center: [lng, lat + 5],
  pool: [lng, lat],
  east: [lng + radius, lat],
  north: [lng, lat - radius],
  state,
  seed,
});

describe('lightByte', () => {
  it('packs the state in the low 3 bits and the seed above', () => {
    expect(lightByte(LampState.flood, 31)).toBe(5 | (31 << 3));
    expect(lightByte(LampState.candle, 33)).toBe(4 | (1 << 3));
  });
});

describe('packLights allocations', () => {
  it('constructs no grid-sized typed array on a repeat call', () => {
    const out = new Uint8Array(grid.cols * grid.rows * 4);
    const lamps = [lamp(5.5, 5.5, LampState.working, 3), lamp(12.5, 9.5, LampState.flicker, 9)];
    packLights(out, grid, lamps);
    expect(gridArraysBuilt(grid.cols * grid.rows, () => packLights(out, grid, lamps))).toBe(0);
  });
});

describe('packLights', () => {
  it('lights a pool that fades out from its center, and marks the head', () => {
    const out = new Uint8Array(grid.cols * grid.rows * 4).fill(7);
    expect(packLights(out, grid, [lamp(5.5, 5.5, LampState.flicker, 9)])).toBe(1);
    const g = lightByte(LampState.flicker, 9);
    expect(cell(out, 5, 5)).toEqual([255, g, 255, 255]);
    expect(cell(out, 6, 5)[0]!).toBeGreaterThan(cell(out, 7, 5)[0]!);
    expect(cell(out, 7, 5)[0]!).toBeGreaterThan(0);
    // Just outside the pool: claimed for the lamp, so the filtered rim takes its state.
    expect(cell(out, 9, 5)).toEqual([0, g, 0, 255]);
    expect(cell(out, 11, 5)).toEqual([0, 0, 0, 0]);
    expect(cell(out, 6, 5)[2]).toBe(0);
  });

  it('centers the pool where the lamp reaches, not on its head', () => {
    const out = new Uint8Array(grid.cols * grid.rows * 4);
    packLights(out, grid, [
      {
        ...lamp(5.5, 5.5, LampState.working),
        pool: [5.5, 8.5],
        east: [8.5, 8.5],
        north: [5.5, 5.5],
      },
    ]);
    expect(cell(out, 5, 5)[2]).toBe(255);
    expect(cell(out, 5, 8)[0]).toBe(255);
    expect(cell(out, 5, 8)[0]!).toBeGreaterThan(cell(out, 5, 6)[0]!);
    expect(cell(out, 5, 10)[0]!).toBeGreaterThan(0);
  });

  it('still lights a streetlight’s pool in the finest cells of the closest zoom', () => {
    const { width, height } = DEFAULT_CELLS.steps.at(-1)!;
    const radius = POOLS.streetlight.reach / metersPerCssPx({ lng: 0, lat: 45, zoom: MAX_ZOOM });
    const [rx, ry] = [radius / width, radius / height!];
    const wide = { ...grid, cols: Math.ceil(2 * rx) + 4, rows: Math.ceil(2 * ry) + 4 };
    const [x, y] = [Math.floor(wide.cols / 2) + 0.5, Math.floor(wide.rows / 2) + 0.5];
    const out = new Uint8Array(wide.cols * wide.rows * 4);
    const near = lamp(x, y, LampState.working);
    packLights(out, wide, [{ ...near, east: [x + rx, y], north: [x, y - ry] }]);
    expect(out[(Math.floor(y) * wide.cols + Math.floor(x)) * 4]).toBe(255);
  });

  it('adds up the light of all lamps, and gives a cell the color of the strongest', () => {
    const out = new Uint8Array(grid.cols * grid.rows * 4);
    const at = (x: number, seed: number) => ({
      ...lamp(x, 5.5, LampState.working, seed),
      ...{ east: [x + 8, 5.5], north: [x, -2.5] },
    });
    const [left, right] = [at(3.5, 1), at(9.5, 2)] as Parameters<typeof packLights>[2][number][];
    const packed = (lamps: Parameters<typeof packLights>[2]) => {
      packLights(out, grid, lamps);
      return [4, 6, 8].map((col) => cell(out, col, 5));
    };
    const [one, other, both] = [packed([left!]), packed([right!]), packed([left!, right!])];
    // Two that are as bright there: twice the light is one step more, whichever came first.
    expect(one[1]![0]).toBe(other[1]![0]);
    expect(both[1]![0]! - one[1]![0]!).toBeCloseTo((255 * Math.log(2)) / Math.log(21), -0.5);
    expect(packed([right!, left!]).map(([light]) => light)).toEqual(both.map(([light]) => light));
    expect([both[0]![1], both[2]![1]]).toEqual([1, 2].map((seed) => lightByte(LampState.working, seed))); // prettier-ignore
  });

  it('moves a head off the road line when zoomed out', () => {
    const out = new Uint8Array(grid.cols * grid.rows * 4);
    // Half a cell from the center line: pushed out to SIDE_CELLS, the same way.
    packLights(out, grid, [{ ...lamp(5.5, 5.5, LampState.working), center: [5.5, 6] }]);
    expect(cell(out, 5, Math.floor(6 - SIDE_CELLS))[2]).toBe(255);
    expect(cell(out, 5, 5)[2]).toBe(0);
  });

  it('casts no pool from a lamp that is out, but still marks its head', () => {
    const out = new Uint8Array(grid.cols * grid.rows * 4);
    packLights(out, grid, [lamp(5.5, 5.5, LampState.dead)]);
    expect(cell(out, 5, 5)).toEqual([0, lightByte(LampState.dead, 0), 255, 255]);
    expect(cell(out, 6, 5)).toEqual([0, 0, 0, 0]);
  });

  it('floodlights a landmark with no head', () => {
    const out = new Uint8Array(grid.cols * grid.rows * 4);
    expect(packLights(out, grid, [lamp(5.5, 5.5, LampState.flood)])).toBe(0);
    expect(cell(out, 5, 5)).toEqual([
      Math.round(255 * FLOOD.strength),
      lightByte(LampState.flood, 0),
      0,
      255,
    ]);
  });

  it('gives a cell to the lamp whose pool is strongest there', () => {
    const out = new Uint8Array(grid.cols * grid.rows * 4);
    packLights(out, grid, [
      lamp(4.5, 5.5, LampState.working, 1),
      lamp(8.5, 5.5, LampState.flicker, 2),
    ]);
    expect(cell(out, 5, 5)[1]).toBe(lightByte(LampState.working, 1));
    expect(cell(out, 7, 5)[1]).toBe(lightByte(LampState.flicker, 2));
  });

  it('skips heads off the grid but keeps their pools on it', () => {
    const out = new Uint8Array(grid.cols * grid.rows * 4);
    expect(packLights(out, grid, [lamp(-1, 5.5, LampState.working)])).toBe(0);
    expect(cell(out, 0, 5)[0]!).toBeGreaterThan(0);
  });
});

describe('compact candle pools', () => {
  const candle = (x: number, seed: number): VisibleLamp => ({
    ...lamp(x, 5.5, LampState.candle, seed, 1),
    headless: true,
    worldPool: [x, 5.5, 1, 1],
  });
  it('retains different fractional centres, first-seed ties and off-grid spill', () => {
    const out = new Uint8Array(grid.cols * grid.rows * 4);
    packLights(out, grid, [candle(5.15, 1), candle(5.85, 2), candle(-0.25, 3)]);
    expect(cell(out, 4, 5)[0]).toBeGreaterThan(0);
    expect(cell(out, 4, 5)[1]).toBe(lightByte(LampState.candle, 1));
    expect(cell(out, 6, 5)[0]).toBeGreaterThan(0);
    expect(cell(out, 6, 5)[1]).toBe(lightByte(LampState.candle, 2));
    expect(cell(out, 5, 5)[1]).toBe(lightByte(LampState.candle, 1));
    expect(cell(out, 0, 5)[0]).toBeGreaterThan(0);
    expect(cell(out, 0, 5)[1]).toBe(lightByte(LampState.candle, 3));
    expect(out.some((value, i) => i % 4 === 2 && value > 0)).toBe(false);
  });
  it('uses current placement without repeated projections and clears the batch between pans', () => {
    const out = new Uint8Array(grid.cols * grid.rows * 4);
    const toCell = vi.fn(grid.toCell);
    const lamps = [candle(5.15, 1), candle(5.85, 2), candle(-0.25, 3), candle(1000, 4)];
    const expected = new Uint8Array(out.length);
    packLights(expected, grid, lamps);
    packLights(out, { ...grid, toCell, world: [1, 1, 0, 0] }, lamps);
    expect(out).toEqual(expected);
    expect(toCell).not.toHaveBeenCalled();
    packLights(out, { ...grid, toCell, world: [1, 1, 5, 0] }, lamps);
    expect(cell(out, 0, 5)[0]).toBeGreaterThan(0);
    expect(cell(out, 5, 5)).toEqual([0, 0, 0, 0]);
    packLights(out, { ...grid, world: [1, 1, 0, 0] }, []);
    expect(out.every((value) => value === 0)).toBe(true);
  });
  it('preserves ordinary head ownership and lamp-order ties around a candle batch', () => {
    const out = new Uint8Array(grid.cols * grid.rows * 4);
    const ordinary = lamp(5.5, 5.5, LampState.working, 9, 1);
    packLights(out, grid, [candle(5.5, 1), ordinary, candle(5.5, 2)]);
    expect(cell(out, 5, 5)).toEqual([255, lightByte(LampState.working, 9), 255, 255]);
  });
});

describe('packLights shops', () => {
  it('lights an open shop from its middle out, with no head', () => {
    const out = new Uint8Array(grid.cols * grid.rows * 4);
    expect(packLights(out, grid, [lamp(5.5, 5.5, LampState.shop, 3)])).toBe(0);
    expect(cell(out, 5, 5)).toEqual([255, lightByte(LampState.shop, 3), 0, 255]);
  });
});

describe('packCandles', () => {
  it('packs explicit peddler bulbs without borrowing candle or parked-cart flags', () => {
    const grid: LightGrid = { cols: 20, rows: 20, toCell: (lng, lat) => [lng, lat] };
    const agent: VisibleAgent = {
      kind: 'person',
      lng: 5.5,
      lat: 5.5,
      flap: 0,
      peddler: { id: 'local', label: 'Local vendor', prop: 'basket', parasol: 0, lamp: 0.5 },
    };
    const out = new Uint8Array(20 * 20 * 4);
    expect(packCandles(out, grid, [agent], 1)).toBe(1);
    expect(out[(5 * 20 + 5) * 4 + 1]).toBe(lightByte(LampState.bulb, 0));
    expect(
      packCandles(
        new Uint8Array(out.length),
        grid,
        [{ ...agent, peddler: { ...agent.peddler!, lamp: 0 } }],
        1,
      ),
    ).toBe(0);
  });
  it('hangs a bulb on a vendor’s cart, but not on a plain passer-by', () => {
    const out = new Uint8Array(grid.cols * grid.rows * 4);
    const people: VisibleAgent[] = [
      { kind: 'person', lng: 5.5, lat: 5.5, vehicle: 'cart', flap: 0 },
      { kind: 'person', lng: 15.5, lat: 5.5, flap: 0 },
    ];
    expect(packCandles(out, grid, people, 1)).toBe(1);
    expect(cell(out, 5, 5)[0]).toBe(Math.round(255 * seenOf(groundLight(SOURCES.cart, 0))));
    expect(cell(out, 5, 5)[1]).toBe(lightByte(LampState.bulb, 0));
    expect(cell(out, 15, 5)).toEqual([0, 0, 0, 0]);
  });

  it('lights a small flickering pool around each candle', () => {
    const out = new Uint8Array(grid.cols * grid.rows * 4);
    const people: VisibleAgent[] = [
      { kind: 'person', lng: 5.5, lat: 5.5, candle: true, flap: 0 },
      { kind: 'person', lng: 15.5, lat: 5.5, flap: 0 },
    ];
    expect(packCandles(out, grid, people, 1)).toBe(1);
    expect(cell(out, 5, 5)).toEqual([
      Math.round(255 * CANDLE.strength),
      lightByte(LampState.candle, 0),
      0,
      255,
    ]);
    expect(cell(out, 15, 5)).toEqual([0, 0, 0, 0]);
  });

  it('pairs clock tokens with the winning candle pool and preserves lamp heads', () => {
    const out = new Uint8Array(grid.cols * grid.rows * 4);
    const clocks = new Float32Array(grid.cols * grid.rows * 2).fill(-1);
    const candles: VisibleAgent[] = [
      {
        kind: 'person',
        lng: 5.5,
        lat: 5.5,
        candle: true,
        candleSeed: 17,
        effectClock: -12,
        flap: 0,
      },
      { kind: 'person', lng: 15.5, lat: 5.5, candle: true, effectClock: 3, flap: 0 },
    ];
    out[(5 * grid.cols + 6) * 4 + 2] = 255;
    packCandles(out, grid, candles, 1, (cell, token) => {
      clocks[cell * 2 + 1] = token;
    });
    expect(cell(out, 5, 5)[1]).toBe(lightByte(LampState.candle, 17));
    expect(clocks[(5 * grid.cols + 5) * 2 + 1]).toBe(-12);
    expect(clocks[(5 * grid.cols + 15) * 2 + 1]).toBe(3);
    expect(clocks[(5 * grid.cols + 6) * 2 + 1]).toBe(-1);
    expect(clocks[0]).toBe(-1); // Pool metadata never changes the Life-ink channel.
  });
});

describe('packCandles lanterns', () => {
  const water: LightGrid = {
    ...{ cols: 60, rows: 40 },
    // Two characters to a meter, and north is up.
    toCell: (lng, lat) => {
      const [east, north] = localMetricProjection([123, 13]).to([lng, lat]);
      return [30.5 + 2 * east, 20.5 - north];
    },
  };
  const { from } = localMetricProjection([123, 13]);
  const boat = (glow: number): VisibleAgent => ({
    ...{ kind: 'boat', vehicle: 'baroto', lng: 123, lat: 13, flap: 0, drawSeed: -7 },
    ...{ ahead: from([1, 0]), lantern: { ahead: 3, glow } },
  });
  const poolOf = (glow: number) => {
    const out = new Uint8Array(water.cols * water.rows * 4);
    const lit = packCandles(out, water, [boat(glow)], 1);
    return { lit, at: (col: number, row: number) => out[(row * water.cols + col) * 4]!, out };
  };

  it('lies round the lamp ahead of the boat, brightest there, and as round as the ground', () => {
    const { lit, at, out } = poolOf(1);
    expect(lit).toBe(1);
    // 3 m ahead of the boat, to the east.
    const [col, row] = [36, 20];
    expect(at(col, row)).toBeGreaterThan(240);
    const across = [2, 6, 8, 10].map((off) => at(col + off, row));
    const down = [1, 3, 4, 5].map((off) => at(col, row + off));
    expect(across).toEqual([...across].sort((a, b) => b - a));
    expect(across[3]).toBeGreaterThan(0);
    across.forEach((light, i) => expect(Math.abs(light - down[i]!)).toBeLessThan(4));
    expect(at(col + 2 * Math.ceil(POOLS.boat.reach) + 1, row)).toBe(0);
    // Steady, unlike a candle's.
    expect(out[(row * water.cols + col) * 4 + 1]! & 7).toBe(LampState.flood);
  });

  it('burns up with its glow, and is nothing before it is lit or off the screen', () => {
    const [low, high] = [poolOf(0.3).at(36, 20), poolOf(0.8).at(36, 20)];
    expect(low).toBeGreaterThan(0);
    expect(high).toBeGreaterThan(low);
    expect(poolOf(0).lit).toBe(0);
    const [lng, lat] = from([500, 0]);
    const out = new Uint8Array(water.cols * water.rows * 4);
    expect(packCandles(out, water, [{ ...boat(1), lng, lat, ahead: [lng, lat] }], 1)).toBe(0);
    expect(out.some(Boolean)).toBe(false);
  });
});

describe('packBeams', () => {
  /** A car at (5.5, 10.5) heading east, `scale` cells per meter. */
  const car = (scale: number, parked = false): VisibleAgent => ({
    kind: 'vehicle',
    lng: 5.5,
    lat: 10.5,
    ahead: [5.5 + scale, 10.5],
    side: [5.5, 10.5 + scale],
    vehicle: 'car',
    paint: 0,
    parked,
    flap: 0,
  });
  const big: LightGrid = { cols: 60, rows: 20, toCell: (lng, lat) => [lng, lat] };
  const at = (out: Uint8Array, col: number, row: number) =>
    Array.from(out.subarray((row * big.cols + col) * 4, (row * big.cols + col) * 4 + 4));

  it('throws a cone of light ahead of a moving vehicle, fading with distance', () => {
    const out = new Uint8Array(big.cols * big.rows * 4);
    expect(packBeams(out, big, [car(2)])).toBe(1);
    // Ahead: lit, brighter near the front, and marked as a beam.
    const near = at(out, 14, 10);
    const far = at(out, 30, 10);
    expect(near[0]!).toBeGreaterThan(far[0]!);
    expect(far[0]!).toBeGreaterThan(0);
    expect(near[1]).toBe(LampState.beam);
    expect(near[3]).toBe(255);
    // Wider further on.
    expect(at(out, 30, 13)[0]!).toBeGreaterThan(0);
    expect(at(out, 14, 14)[0]).toBe(0);
    // Behind it, and past its reach: dark.
    expect(at(out, 2, 10)[0]).toBe(0);
    expect(at(out, Math.ceil(5.5 + 2 * (2 + BEAM.length)), 10)[0]).toBe(0);
  });

  it('throws it further and brighter while the headlights blink, and as ever between two blinks', () => {
    const cast = (flash?: number) => {
      const out = new Uint8Array(big.cols * big.rows * 4),
        scratch = createConePackingScratch();
      // The same car twice, so that its usual beam comes from the scratch.
      for (let i = 0; i < 3; i++)
        expect(packBeams(out.fill(0), big, [{ ...car(2), flash: i < 2 ? undefined : flash }], scratch)).toBe(1); // prettier-ignore
      return out;
    };
    const [plain, lit, between] = [cast(), cast(0.1), cast(FLASH.on + 0.1)];
    expect(between).toEqual(plain);
    const past = Math.ceil(5.5 + 2 * (2 + BEAM.length)) + 2;
    expect(at(plain, past, 10)[0]).toBe(0);
    expect(at(lit, past, 10)[0]!).toBeGreaterThan(0);
    expect(at(lit, 14, 10)[0]!).toBeGreaterThan(at(plain, 14, 10)[0]!);
    expect(at(lit, 14, 10)[1]).toBe(lightByte(LampState.beam, FLASH_BEAM.seed));
    expect([0, BRAKE_GLOW.seed, TORCH_LIGHT.seed]).not.toContain(FLASH_BEAM.seed);
  });

  it('casts each its own: white ones far and in their color, old ones short', () => {
    const looks = Array.from({ length: 60 }, (_, inspectionId) => ({ inspectionId, ...headlightLook({ inspectionId, vehicle: 'car' }) })); // prettier-ignore
    const [old, white, icy] = (['old', 'white', 'icy'] as const).map((kind) => {
      const { inspectionId } = looks.find((look) => look.kind === kind)!;
      const out = new Uint8Array(big.cols * big.rows * 4);
      expect(packBeams(out, big, [{ ...car(2), inspectionId }])).toBe(1);
      return out;
    });
    const seeds = [old, white, icy].map((out) => at(out!, 14, 10)[1]);
    expect(seeds).toEqual([0, 6, 7].map((seed) => lightByte(LampState.beam, seed)));
    expect(at(old!, 30, 10)[0]).toBe(0);
    expect(at(white!, 30, 10)[0]).toBeGreaterThan(0);
  });

  it('casts none from parked vehicles, or when zoomed out', () => {
    const out = new Uint8Array(big.cols * big.rows * 4);
    expect(packBeams(out, big, [car(2, true)])).toBe(0);
    expect(packBeams(out, big, [car(0.1)])).toBe(0);
    // Nor from one whose engine has died.
    expect(packBeams(out, big, [{ ...car(2), dim: true }])).toBe(0);
    expect(out.every((v) => v === 0)).toBe(true);
  });

  it('reuses cached cones across an in-margin pan of the same frozen window', () => {
    const world = [1, 1, 0, 0] as const;
    const frozen: LightGrid = { ...big, world, toCell: (lng, lat) => [lng, lat] };
    const scratch = createConePackingScratch();
    // Two rendered frames of the same moving-free car: the second records the cone.
    packBeams(new Uint8Array(big.cols * big.rows * 4), frozen, [car(2)], scratch);
    packBeams(new Uint8Array(big.cols * big.rows * 4), frozen, [car(2)], scratch);
    const entry = scratch.entries[0]!;
    expect(entry.ready).toBe(true);
    const revision = scratch.revision;
    // A pan only replaces the placement wrapper: the window's origin and scale stay.
    const panned: LightGrid = { ...frozen, toCell: (lng, lat) => [lng, lat] };
    const reused = new Uint8Array(big.cols * big.rows * 4);
    const fresh = new Uint8Array(big.cols * big.rows * 4);
    packBeams(reused, panned, [car(2)], scratch);
    packBeams(fresh, panned, [car(2)]);
    expect(scratch.revision).toBe(revision);
    expect(scratch.entries[0]).toBe(entry);
    expect(reused).toEqual(fresh);
    // A rebased window (new origin) or a new scale invalidates the cones.
    packBeams(reused.fill(0), { ...panned, world: [1, 1, 3, 0] }, [car(2)], scratch);
    expect(scratch.revision).toBe(revision + 1);
    packBeams(reused.fill(0), { ...panned, world: [2, 1, 3, 0] }, [car(2)], scratch);
    expect(scratch.revision).toBe(revision + 2);
  });

  it('keeps lamp heads and brighter pools', () => {
    const out = new Uint8Array(big.cols * big.rows * 4);
    const head = (14 + 10 * big.cols) * 4;
    out[head + 1] = LampState.dead;
    out[head + 2] = 255;
    const pool = (16 + 10 * big.cols) * 4;
    out[pool] = 255;
    out[pool + 1] = LampState.working;
    packBeams(out, big, [car(2)]);
    expect(at(out, 14, 10)).toEqual([0, LampState.dead, 255, 0]);
    expect(at(out, 16, 10)[1]).toBe(LampState.working);
  });
});

it('has the wand of an enforcer light the street a little, before them as they halt it', () => {
  const grid: LightGrid = { cols: 30, rows: 20, toCell: (lng, lat) => [lng, lat] };
  const lit = (work: VisibleAgent['work'], wand = true) => {
    const out = new Uint8Array(grid.cols * grid.rows * 4);
    const them: VisibleAgent = { kind: 'person', lng: 10.5, lat: 10.5, ahead: [11.5, 10.5], flap: 0, work, ...(wand && { wand }) }; // prettier-ignore
    packWands(out, grid, [them], 1);
    return Array.from({ length: grid.cols }, (_, col) => [
      ...out.subarray((10 * grid.cols + col) * 4).subarray(0, 2),
    ]);
  };
  const brightest = (row: number[][]) => Math.max(...row.map(([light]) => light!));
  expect(brightest(lit('halt', false))).toBe(0);
  const [halts, waves] = [lit('halt'), lit('beckon')];
  // Amber as the beacon of a crew's truck, and no brighter than a streetlight.
  const amber = lightByte(LampState.beam, BEACON_LIGHT.seed);
  for (const row of [halts, waves]) {
    expect(new Set(row.filter(([light]) => light).map(([, what]) => what))).toEqual(
      new Set([amber]),
    );
    expect(brightest(row)).toBeGreaterThan(80);
    expect(brightest(row)).toBeLessThan(160);
  }
  const middle = (row: number[][]) =>
    row.reduce((sum, [light], col) => sum + light! * col, 0) /
    row.reduce((sum, [light]) => sum + light!, 0);
  expect(middle(waves)).toBeCloseTo(10, 0);
  expect(middle(halts) - middle(waves)).toBeCloseTo(WAND.ahead, 0);
  // Their arms move, but the light on the street does not: `packWands` knows no time.
  expect(lit('beckon-both')).toEqual(waves);
});

it('throws the light of a flashlight before whoever holds it, and none for the others', () => {
  const grid: LightGrid = { cols: 30, rows: 20, toCell: (lng, lat) => [lng, lat] };
  const out = new Uint8Array(grid.cols * grid.rows * 4);
  const cell = (col: number, row: number) => out.subarray((row * 30 + col) * 4).subarray(0, 4);
  const person: VisibleAgent = { kind: 'person', lng: 10.5, lat: 10.5, ahead: [11.5, 10.5], flap: 0 }; // prettier-ignore
  packTorches(out, grid, [{ ...person, lat: 2.5, ahead: [11.5, 2.5] }], 1);
  expect(out.some(Boolean)).toBe(false);
  packTorches(out, grid, [{ ...person, torch: true }], 1);
  const beam = lightByte(LampState.beam, TORCH_LIGHT.seed);
  // It fades and widens with the distance.
  const [near, mid, far] = [12, 14, 17].map((col) => cell(col, 10)[0]!);
  expect(near).toBeGreaterThan(mid!);
  expect(mid).toBeGreaterThan(far!);
  expect(far).toBeGreaterThan(40);
  expect([...cell(17, 10)].slice(1)).toEqual([beam, 0, 255]);
  expect([cell(12, 12)[0], cell(17, 12)[0]! > 0]).toEqual([0, true]);
  expect(cell(8, 10)[0]).toBe(0);
  // Paler than what vehicles throw, on the ground and in its halo.
  expect(
    new Set([
      0,
      ...[BRAKE_GLOW, TORCH_LIGHT, BEACON_LIGHT, ARC_LIGHT, FIRE_LIGHT].map(({ seed }) => seed),
    ]).size,
  ).toBe(6);
  const [pale, cold] = [TORCH_LIGHT, ARC_LIGHT].map(({ color }) => `vec3(${color.join(', ')})`);
  expect(glyphFragmentFor()).toContain(`lampG == ${beam} ? ${pale}`);
  expect(bloomExtractFragment).toContain(`g == ${beam} ? ${pale}`);
  // And the arcs at a line that is down are colder than any.
  const arc = lightByte(LampState.beam, ARC_LIGHT.seed);
  expect(glyphFragmentFor()).toContain(`bool arcs = lampG == ${arc};`);
  expect(bloomExtractFragment).toContain(`g == ${arc} ? ${cold}`);
});

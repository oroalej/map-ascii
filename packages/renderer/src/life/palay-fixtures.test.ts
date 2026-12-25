import { describe, expect, it, vi } from 'vitest';
import { lngLatToTile, metersPerUnit, tileToLngLat } from '@atlas/shared';
import { legendEntries } from '../legend';
import { fixturePass } from '../fixture-pass';
import { placeGrid, type View } from '../passes';
import type { CellTargets, GL } from '../gpu';
import type { ThemeResources } from '../gpu-context';
import { glyphFragmentFor } from '../shaders/glyph';
import {
  FixturePart,
  packFixtures,
  palayFixtures,
  palayStateOf,
  type FixtureGrid,
  type PalayFixture,
} from './fixtures';
import type { LifeGeometry } from './geometry';
import type { Gathered } from './gather';
import { edgeOf } from './sweep';
import { DRYING_STRIDE } from './palay';

const COLS = 80,
  ROWS = 40;
const GLYPHS = ['▒', '░', '≡', "'", '▓'];
const glyphIndex = (glyph: string) => GLYPHS.indexOf(glyph) + 1;
const glyphAt = (texels: Uint8Array, at: number) => GLYPHS[texels[at]! - 1]!;
/** Cells per meter in x and y, with the map's 1:1.8 cell shape. */
const gridAt = (perMeterX: number, perMeterY = perMeterX * (5 / 9)): FixtureGrid => ({
  cols: COLS,
  rows: ROWS,
  cellWidth: 5,
  cellHeight: 9,
  toCell: (x, y) => [x * perMeterX, y * perMeterY],
});
const lies = (share: number): Gathered => ({
  share,
  inward: share > 0,
  since: -Infinity,
  base: share,
  pace: 'day',
  sacks: false,
  before: undefined,
});
/** A strip in meters, along x, starting 10 m in, that is this far gathered, or not in use. */
const strip = (share: number | undefined = 0, length = 40, y = 40): PalayFixture => ({
  kind: 'palay',
  from: [10, y],
  to: [10 + length, y],
  across: [10, y + 1],
  hash: 0.1,
  length,
  now: share === undefined ? undefined : lies(share),
});
const pack = (fixtures: PalayFixture[], grid: FixtureGrid, zoom: number, life = true) =>
  packFixtures(
    new Uint8Array(COLS * ROWS * 4),
    grid,
    fixtures,
    zoom,
    glyphIndex,
    0,
    undefined,
    undefined,
    life ? palayStateOf(fixtures) : undefined,
  );
const cells = (texels: Uint8Array) => {
  const out: { c: number; r: number; part: number; glyph: string }[] = [];
  for (let at = 0; at < texels.length; at += 4)
    if (texels[at + 3]! > 0)
      out.push({
        c: (at / 4) % COLS,
        r: Math.floor(at / 4 / COLS),
        part: texels[at + 1]! & 63,
        glyph: glyphAt(texels, at),
      });
  return out;
};

describe('palay strips', () => {
  // About z17: a cell is 2.9 m wide and 5.2 m tall.
  const z17 = gridAt(1 / 2.9, 1 / 5.2);
  // About z19: a quarter of that.
  const z19 = gridAt(4 / 2.9, 4 / 5.2);

  it('stays at least a cell thick with no gaps at z17, in coarse grain', () => {
    const { texels, visibility } = pack([strip()], z17, 17);
    const drawn = cells(texels);
    expect(visibility.palay).toBe(true);
    const columns = new Set(drawn.map((cell) => cell.c));
    const from = Math.floor(10 / 2.9),
      to = Math.floor(50 / 2.9);
    for (let c = from; c <= to; c++) expect(columns.has(c)).toBe(true);
    for (const cell of drawn) {
      expect(cell.part).toBe(FixturePart.palay);
      expect(cell.glyph).toBe('▒');
    }
  });

  it('heaps into the middle of the strip under a tarp when gathered', () => {
    const open = cells(pack([strip()], z19, 19).texels);
    const heap = cells(pack([strip(1)], z19, 19).texels);
    const span = (list: typeof open) =>
      Math.max(...list.map((cell) => cell.c)) - Math.min(...list.map((cell) => cell.c));
    const middle = (list: typeof open) =>
      (Math.max(...list.map((cell) => cell.c)) + Math.min(...list.map((cell) => cell.c))) / 2;
    expect(span(heap) / span(open)).toBeCloseTo(edgeOf(40, 1) / edgeOf(40, 0), 1);
    expect(Math.abs(middle(heap) - middle(open))).toBeLessThanOrEqual(1);
    for (const cell of open) expect(cell.part).toBe(FixturePart.palay);
    for (const cell of heap) {
      expect(cell.part).toBe(FixturePart.palayCover);
      expect(cell.glyph).toBe('▓');
    }
  });

  it('leaves out the strips that are not in use', () => {
    const idle: PalayFixture = { ...strip(), now: undefined };
    expect(cells(pack([idle], z17, 17).texels)).toEqual([]);
  });

  it('draws nothing with Life off or below its zoom band', () => {
    const off = pack([strip()], z17, 17, false);
    expect(cells(off.texels)).toEqual([]);
    expect(off.visibility.palay).toBeUndefined();
    const far = pack([strip()], z17, 16);
    expect(cells(far.texels)).toEqual([]);
    expect(far.visibility.palay).toBe(false);
  });

  it('reports palay only when a cell of it is in view', () => {
    const offscreen = { ...z17, visible: () => false };
    expect(pack([strip()], offscreen, 17).visibility.palay).toBe(false);
  });

  it('keeps its glyphs in place when the map pans', () => {
    const glyphs = (shift: number) => {
      const grid = {
        ...z19,
        toCell: (x: number, y: number): [number, number] => [(x * 4) / 2.9 + shift, (y * 4) / 5.2],
      };
      return cells(pack([strip()], grid, 18.5).texels)
        .map((cell) => `${cell.c - shift}/${cell.r}/${cell.glyph}`)
        .sort();
    };
    expect(glyphs(5)).toEqual(glyphs(0));
  });

  it('builds a fixture for every strip of a tile, on the world and a meter across', () => {
    const tile = { z: 16, x: 55_800, y: 30_200 };
    const drying = Float32Array.from([100, 200, 400, 200, 1, 0.25, 500, 600, 500, 900, -1, 0.75]);
    expect(drying.length).toBe(2 * DRYING_STRIDE);
    const fixtures = palayFixtures(tile, { drying } as unknown as LifeGeometry);
    expect(fixtures.map((f) => f.hash)).toEqual([0.25, 0.75]);
    const a = lngLatToTile(tile, ...fixtures[0]!.from);
    expect(a.x).toBeCloseTo(100, 3);
    expect(a.y).toBeCloseTo(200, 3);
    expect(fixtures[0]!.from).toEqual(tileToLngLat(tile, { x: 100, y: 200 }));
    const across = lngLatToTile(tile, ...fixtures[0]!.across);
    expect(Math.hypot(across.x - a.x, across.y - a.y) * metersPerUnit(tile)).toBeCloseTo(1, 2);
  });

  it('adds nothing to a tile with no strips', () => {
    expect(palayFixtures({ z: 16, x: 1, y: 1 }, {} as unknown as LifeGeometry)).toEqual([]);
  });
});

describe('fixturePass with palay', () => {
  const upload = vi.fn();
  const gl = { bindTexture: vi.fn(), pixelStorei: vi.fn(), texSubImage2D: upload } as unknown as GL;
  const resources = { map: { atlas: { index: () => 300 } } } as unknown as ThemeResources;
  const view: View = {
    camera: { lng: 0, lat: 0, zoom: 17 },
    dpr: 1,
    width: 500,
    height: 500,
    cellDev: { w: 5, h: 9 },
    labelDev: { w: 10, h: 18 },
    detailZoom: 20,
  };
  const placement = {
    ...placeGrid(view, view.cellDev, 100, 100),
    toCell: (x: number, y: number): [number, number] => [x, y],
    fromCell: undefined,
  };

  it('packs on a change of state, not per frame, and clears with Life off', () => {
    const targets = { cols: 100, rows: 100, fixtureTex: {}, signalLightTex: {} } as CellTargets;
    const at = (share: number): PalayFixture => ({
      ...strip(share, 20),
      from: [40, 50],
      to: [60, 50],
      across: [40, 51],
    });
    const fixtures = [at(0)];
    const draw = (life: boolean) =>
      fixturePass(
        gl,
        targets,
        resources,
        view,
        placement,
        fixtures,
        0,
        false,
        undefined,
        life ? palayStateOf(fixtures) : undefined,
      );
    const pass = () => draw(true);
    const lie = (share: number) => (fixtures[0]!.now = lies(share));
    expect(pass().palay).toBe(true);
    upload.mockClear();
    pass();
    expect(upload).not.toHaveBeenCalled();
    // As it is drawn together the wash under it shrinks a step at a time, not in every frame.
    let packed = 0;
    for (let share = 0; share <= 1; share += 0.01) {
      lie(share);
      upload.mockClear();
      pass();
      if (upload.mock.calls.length) packed++;
    }
    expect(packed).toBeGreaterThan(1);
    expect(packed).toBeLessThan(8);
    upload.mockClear();
    expect(draw(false).palay).toBeUndefined();
    expect(upload).toHaveBeenCalled();
  });
});

describe('palay in the legend', () => {
  const entry = (palay?: boolean) =>
    legendEntries('dark', 18, [], {
      life: true,
      lights: false,
      fixtures: {
        streetlights: false,
        trafficSignals: false,
        ...(palay === undefined ? {} : { palay }),
      },
    }).find((e) => e.id === 'info:palay');

  it('lists it only while visible', () => {
    expect(entry(true)?.label).toBe('Drying palay (illustrative)');
    expect(entry(false)).toBeUndefined();
    expect(entry()).toBeUndefined();
  });
});

describe('palay shader', () => {
  it.each([
    ['full', {}],
    ['without seasonal ornaments', { seasonal: false }],
    ['with nothing optional', { seasonal: false, focus: false, effectClocks: false }],
  ])('draws both parts %s', (_, options) => {
    const source = glyphFragmentFor(options);
    expect(source).toContain(`part == ${FixturePart.palay} || part == ${FixturePart.palayCover}`);
  });

  it('keeps under crowns and off roofs, which a fixture is never allowed', () => {
    const source = glyphFragmentFor({ seasonal: false });
    // Both its ink and its wash take the share, which is nothing where it isn't allowed.
    expect(source).toContain('float share = allowed ? fixture.a : 0.0;');
    expect(source).toContain('washLight, share * washShare)');
    expect(source).toContain('return mix(under, color, ink * share);');
  });

  it('claims parts nothing else uses', () => {
    const parts = Object.entries(FixturePart).filter(([key]) => !['dayStrength'].includes(key));
    const numbers = parts.map(([, value]) => value);
    expect(numbers.filter((n) => n === FixturePart.palay)).toHaveLength(1);
    expect(numbers.filter((n) => n === FixturePart.palayCover)).toHaveLength(1);
  });
});

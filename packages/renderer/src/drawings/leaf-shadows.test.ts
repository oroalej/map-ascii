import { beforeEach, expect, it, vi, type Mock } from 'vitest';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import type { StreetFixture } from '../life/fixtures';
import { ENDS, groundLight, reachOf, SOURCES } from '../life/light-sources';
import { LampState, lightByte } from '../life/lights';
import { lngLatToTile, metersPerUnit, tileToLngLat } from '../raster/tile-space';
import {
  leafShadedFragment,
  leafShadowFragment,
  leafShadowVertex,
} from '../shaders/drawings/leaf-shadows';
import { cityTrees, type TreeTile } from '../species';
import type { DrawingFrame } from './frame';
import { drawLeafShadows, leafPairs, leafShade, PAIR, STRIDE } from './leaf-shadows';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
}));

const camera = { lng: 123.19, lat: 13.62, zoom: 20 };
const at = lngLatToTile({ z: 16, x: 0, y: 0 }, camera.lng, camera.lat);
const tile = { z: 16, x: Math.floor(at.x / 4096), y: Math.floor(at.y / 4096) };
const unit = metersPerUnit(tile);
/** Everything stands so many m east and south of the middle of the tile. */
const units = (east: number, south: number) => [2048 + east / unit, 2048 + south / unit] as const;
const place = (east: number, south: number) => {
  const [x, y] = units(east, south);
  return tileToLngLat(tile, { x, y });
};
const lamp = (east: number, over: object = {}) =>
  ({
    kind: 'streetlight',
    base: place(east, 3),
    tip: place(east, 0),
    state: LampState.working,
    seed: 5,
    ...over,
  }) as StreetFixture;
const tree = (east: number, radius: number, { high = 10, seed = 77, kind = 0, south = 0 } = {}) => [
  ...units(east, south),
  radius / unit,
  high,
  seed,
  kind,
];
const grove = (...trees: number[][]): TreeTile => ({
  tile,
  mesh: { trees: { records: Float32Array.from(trees.flat()) } },
});
const city = cityTrees({
  kinds: [{ name: 'Narra', look: 'dome', share: 1, leaves: Array(12).fill(1) as number[] }],
} as never);
const layers = (fixtures: StreetFixture[], tiles: TreeTile[], year?: object) => {
  const records = leafPairs(fixtures, tiles, tile, city, year as never);
  return Array.from({ length: records.length / STRIDE }, (_, i) => {
    const [x, , byte, high, east, , radius, seed, palm, leaves, up, plain, reach, candela] =
      records.slice(i * STRIDE);
    return {
      lamp: Math.round((x! - 2048) * unit),
      tree: Math.round((east! - 2048) * unit),
      ...{ byte, high: high!, radius: radius!, seed, palm, leaves, up: up!, plain: plain! },
      ...{ reach: reach!, candela: candela! },
    };
  });
};
/** Under which lamp and off which tree, once each. */
const pairs = (fixtures: StreetFixture[], tiles: TreeTile[]) => [
  ...new Set(layers(fixtures, tiles).map(({ lamp, tree }) => `${lamp} ${tree}`)),
];
const lantern = { style: 'lantern' };

it('pairs a lamp that burns with the crowns in its light, by two layers of their leaves', () => {
  const [low, high, ...rest] = layers([lamp(0)], [grove(tree(8, 4), tree(-60, 4, { seed: 78 }))]);
  expect(rest).toEqual([]);
  for (const layer of [low!, high!]) {
    expect(layer).toMatchObject({ lamp: 0, tree: 8, seed: 77, palm: 0, leaves: 1 });
    expect(layer).toMatchObject({ high: SOURCES.streetlight.high, candela: 2700 });
    expect(layer.byte).toBe(lightByte(LampState.working, 5));
    expect(layer.radius).toBeGreaterThan(2);
    expect(layer.radius).toBeLessThanOrEqual(4);
  }
  // A lamp that is dead, or was switched off, or has no power, throws none.
  for (const dark of [{ state: LampState.dead }, { out: true }])
    expect(pairs([lamp(0, dark)], [grove(tree(8, 4))])).toEqual([]);
  expect(pairs([lamp(0, { state: LampState.flicker })], [grove(tree(8, 4))])).toHaveLength(1);
});

it('throws only the leaves that hang lower than the lamp', () => {
  // The crown of a tree of 14 m begins over the heads of a plaza's lanterns, whose light only its trunk stops.
  expect(pairs([lamp(0, lantern)], [grove(tree(5, 5, { high: 14 }))])).toEqual([]);
  expect(pairs([lamp(0)], [grove(tree(5, 5, { high: 14 }))])).toEqual(['0 5']);
  // One of 6 m has leaves from 2 m up, and those over 3.6 m are out of its way.
  const own = layers([lamp(0, lantern)], [grove(tree(3, 2, { high: 6 }))]);
  expect(own).toHaveLength(2);
  for (const { up } of own) {
    expect(up).toBeGreaterThan(2);
    expect(up).toBeLessThan(3.6);
  }
  // As high as the lamp or higher, however tall the tree is.
  for (const high of [4, 8, 12, 20])
    for (const { up } of layers([lamp(0)], [grove(tree(8, 4, { high }))])) {
      expect(up).toBeLessThan(8);
      expect(up).toBeLessThan(high);
    }
  // A palm's hang about its top: over 9 m, a streetlight is under them.
  expect(layers([lamp(0)], [grove(tree(6, 3, { high: 12, kind: 1 }))])).toEqual([]);
  expect(layers([lamp(0)], [grove(tree(6, 3, { high: 7, kind: 1 }))])).toMatchObject([{ palm: 1 }]);
});

it('throws none where so little of the light comes that it could not be told', () => {
  // Leaves at 6 m, under a lamp at 8 m, lie four times as far off as they hang.
  const far = layers([lamp(0)], [grove(tree(14, 2))]);
  expect(far).toHaveLength(1);
  expect(far[0]!.up).toBeLessThan(5);
  expect(pairs([lamp(0)], [grove(tree(40, 4))])).toEqual([]);
  for (const { lamp: east, tree: at, radius, up, high, candela } of layers(
    [lamp(0), lamp(9, lantern)],
    [grove(tree(12, 3), tree(20, 3, { seed: 3, high: 6 }), tree(4, 2, { seed: 9, high: 5 }))],
  )) {
    const begins = (Math.max(0, Math.abs(at - east) - radius - 1) * high) / (high - up);
    expect(groundLight({ high, candela }, begins)).toBeGreaterThan(PAIR.least);
  }
});

it('has the leaves near the lamp the least plain, as its breadth blurs them the most', () => {
  const [low, high] = layers([lamp(0)], [grove(tree(8, 4))]);
  expect(low!.plain).toBeGreaterThan(high!.plain);
  expect(high!.plain).toBeGreaterThan(0.4);
  expect(low!.plain).toBeLessThan(1);
});

it('throws one shadow of a tree that two tiles have, and by lamps that hang together', () => {
  const both = [grove(tree(8, 4)), grove(tree(8, 4))];
  expect(pairs([lamp(0)], both)).toHaveLength(1);
  expect(layers([lamp(0)], both)).toHaveLength(2);
  expect(pairs([lamp(0), lamp(1), lamp(2)], both)).toEqual(['0 8']);
  // When the first of them goes out, the next one's is there.
  expect(pairs([lamp(0, { out: true }), lamp(-1)], both)).toEqual(['-1 8']);
  expect(pairs([lamp(0), lamp(16)], both)).toEqual(['0 8', '16 8']);
});

it('knows a tree without leaves in its season', () => {
  const kinds = (leaves: number) => ({ dry: 0, river: 0, kinds: [{ flowers: 0, leaves, turning: 0 }] }); // prettier-ignore
  // The low dice of its seed make it a dome, which is all of this city's kind.
  const own = [grove(tree(8, 4, { seed: 1 }))];
  expect(layers([lamp(0)], own, kinds(0))[0]!.leaves).toBe(0);
  expect(layers([lamp(0)], own, kinds(1))[0]!.leaves).toBe(1);
});

const lighting = { u_lampDay: 0, u_lampShow: 1, u_shimmer: true };
const frame = (over: object = {}) =>
  ({
    view: { camera, cellDev: { w: 3, h: 5 } },
    grid: { shiftX: 0, shiftY: 0 },
    placement: { tileMatrix: () => Array<number>(16).fill(1), toCell: () => [10, 20] },
    scene: {},
    base: [0, 0],
    offset: [0, 0],
    theme: { uniforms: {} },
    box: [7, 12],
    slots: [30, 20],
    metersPerPx: 0.1,
    ground: 'ground',
    agents: [],
    framebuffer: 'picks',
    fixtures: [lamp(0)],
    layers: { tiles: [grove(tree(8, 4))], region: [] },
    species: city,
    weather: { wind: null },
    lighting,
    crowned: false,
    focused: false,
    time: 3,
    ...over,
  }) as unknown as DrawingFrame;

it('has none by day, from afar, in the legend’s focus, or while the cells draw the crowns', () => {
  expect(leafShade(frame())).toBe(1);
  expect(leafShade(frame({ lighting: { ...lighting, u_lampDay: 1 } }))).toBe(0);
  expect(leafShade(frame({ focused: true }))).toBe(0);
  expect(leafShade(frame({ crowned: true }))).toBe(0);
  const zoomed = (zoom: number) => leafShade(frame({ view: { camera: { ...camera, zoom } } }));
  expect(zoomed(18.5)).toBe(1);
  expect(zoomed(18)).toBe(0);
});

type Spies = Record<'draw' | 'full' | 'data' | 'bind', Mock>;
let spies: Spies;
let gl: GL;
let programs: Programs;
const targets = { cols: 10, rows: 10, sub: {}, subBase: {} } as unknown as CellTargets;
beforeEach(() => {
  vi.clearAllMocks();
  spies = { draw: vi.fn(), full: vi.fn(), data: vi.fn(), bind: vi.fn() };
  const known: Record<string, unknown> = {
    drawArraysInstanced: spies.draw,
    drawArrays: spies.full,
    bufferData: spies.data,
    bindFramebuffer: spies.bind,
  };
  gl = new Proxy(known, {
    get: (known, key: string) => (known[key] ??= /^[A-Z]/.test(key) ? key : vi.fn(() => ({}))),
  }) as unknown as GL;
  const info = { program: {}, uniformSetters: {} };
  const links = ['leaf-shadows', 'leaf-shaded', 'light-field'];
  programs = {
    optional: new Map(links.map((name) => [name, { info: { ...info } }])),
  } as unknown as Programs;
});

it('works out all pairs aside, then puts them on the ground once, whose characters it copies first', () => {
  drawLeafShadows(gl, programs, targets, frame());
  expect(spies.draw).toHaveBeenLastCalledWith('TRIANGLE_STRIP', 0, 4, 2);
  expect(spies.full).toHaveBeenCalledExactlyOnceWith('TRIANGLES', 0, 3);
  // The copy is of whatever is bound to be read: the ground, not where the leaves were drawn.
  const binds = spies.bind.mock.calls.slice(-3);
  expect(binds).toEqual([['FRAMEBUFFER', 'ground'], ['DRAW_FRAMEBUFFER', 'picks'], ['FRAMEBUFFER', 'ground']]); // prettier-ignore
});

it('follows its light as far as that counts, which is less far from a lantern', () => {
  const reach = (style?: string) => layers([lamp(0, { style })], [grove(tree(3, 2, { high: 6 }))])[0]!.reach; // prettier-ignore
  expect(reach()).toBeCloseTo(reachOf(SOURCES.streetlight, ENDS));
  expect(reach('lantern')).toBeCloseTo(reachOf(SOURCES.lantern, ENDS));
  expect(reach('lantern')).toBeLessThan(reach());
});

it('gives its shaders all they ask for', () => {
  drawLeafShadows(gl, programs, targets, frame());
  const [leaf, shaded] = vi
    .mocked(setChangedUniforms)
    .mock.calls.slice(-2)
    .map(([, values]) => values);
  const asked = (source: string) => [...source.matchAll(/^uniform \w+ (\w+)/gm)].map(([, name]) => name!); // prettier-ignore
  expect(asked(leafShadowVertex + leafShadowFragment).filter((name) => !(name in leaf!))).toEqual(
    [],
  );
  expect(asked(leafShadedFragment).filter((name) => !(name in shaded!))).toEqual([]);
});

it('looks for pairs again only when the lamps, the tiles or the leaves are others', () => {
  const first = frame();
  const draw = (over: object = {}) => {
    drawLeafShadows(gl, programs, targets, { ...first, ...over });
    return spies.data.mock.calls.length;
  };
  expect(draw()).toBe(1);
  expect(draw({ time: 4, layers: { ...first.layers } })).toBe(1);
  expect(draw({ fixtures: [lamp(0, { out: true })] })).toBe(2);
  // None is left to draw.
  expect(spies.draw).toHaveBeenCalledTimes(2);
  expect(draw()).toBe(3);
  expect(draw({ layers: { tiles: [], region: [] } })).toBe(4);
});

it('swings with the tree that the visitor shakes, from rest', () => {
  const swung = (age: number) => {
    const touches = [{ age, shake: () => 1, crown: { at: camera, radius: 4, high: 8 } }];
    touches[0]!.crown.at = [camera.lng, camera.lat] as never;
    drawLeafShadows(gl, programs, targets, frame({ touches }));
    const { u_shaken } = vi.mocked(setChangedUniforms).mock.calls.at(-2)![1] as { u_shaken: number[] }; // prettier-ignore
    expect(u_shaken).toHaveLength(12);
    return u_shaken;
  };
  expect(swung(0).slice(0, 4)).toEqual([30, 100, 0, 0]);
  const [, , early, late] = swung(0.06);
  expect(early).toBeGreaterThan(0);
  expect(late).toBe(0);
});

it('goes on and off with the lamp’s own pool, a faulty one’s stutter too', () => {
  expect(leafShadowVertex).toContain('lamps() * switchedOn(byte_)');
  expect(leafShadowVertex).toContain('lampStutter(byte_ >> 3)');
  // Every character is one the atlas has: none is left as a letter in quotes.
  expect(leafShadowFragment + leafShadedFragment).not.toMatch(/'.'/);
});

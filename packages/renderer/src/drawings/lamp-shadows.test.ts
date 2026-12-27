import { beforeEach, expect, it, vi, type Mock } from 'vitest';
import type * as GpuModule from '../gpu';
import { createTexture, setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { ROW_PAIR } from '../life/config';
import { LampState, type VisibleLamp } from '../life/lights';
import { optionalProgram } from '../optional-programs';
import { lngLatToTile, metersPerUnit } from '../raster/tile-space';
import type { roadPlace } from '../roads';
import { TAIL } from '../life/lamp-shadows';
import { lampShadedFragment, lampShadeFragment, lampShadeVertex, Ray } from '../shaders/drawings/lamp-shadows'; // prettier-ignore
import type { TileId } from '../tiles';
import { OFF_GROUND, type DrawingFrame } from './frame';
import { drawLampShadows, lampLight, MOST, packLampShadows, STRIDE } from './lamp-shadows';
import { findLights, MOST as LIGHTS } from './light-field';
import { casters, DIMS, nightly } from './shade';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
  createTexture: vi.fn(() => ({})),
}));
vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn() }));

const PER_PX = 0.1;
const home = [123.19, 13.62] as const;
const camera = { lng: home[0], lat: home[1], zoom: 20 };
/** Puts `home` 40 m east and 20 m south of the canvas's corner. */
function place(tile: TileId): ReturnType<typeof roadPlace> {
  const px = metersPerUnit(tile) / PER_PX;
  const { x, y } = lngLatToTile(tile, ...home);
  return [px, px, 400 - x * px, 200 - y * px];
}
/** So many m east of `home`. */
const east = (m: number): [number, number] => [
  home[0] + m / (111_320 * Math.cos((home[1] * Math.PI) / 180)),
  home[1],
];
const lamp = (at = 0, over: Partial<VisibleLamp> = {}) =>
  ({ state: LampState.working, pool: east(at), east: east(at + 16), ...over }) as VisibleLamp;

const frame = (over: object = {}) =>
  ({
    view: { camera, cellDev: { w: 10, h: 10 }, width: 800, height: 400 },
    grid: { shiftX: 0, shiftY: 0 },
    // A degree is a m, for whatever is placed by itself.
    placement: { tileMatrix: () => Array<number>(16).fill(1), toCell: (lng: number, lat: number) => [lng, lat] }, // prettier-ignore
    scene: {},
    base: [0, 0],
    offset: [0, 0],
    theme: { uniforms: { accent: [1, 1, 1] } },
    box: [10, 20],
    slots: [80, 20],
    metersPerPx: PER_PX,
    framebuffer: 'picks',
    groundPicks: 'ground',
    fixtures: [],
    agents: [],
    layers: { tiles: [], region: [] },
    weather: { rain: 0, lampDay: 0 },
    moonCast: { azimuth: 0, altitude: 0.5 },
    daylight: 0,
    moon: 0,
    focused: false,
    lamps: [lamp()],
    ...over,
  }) as unknown as DrawingFrame;

/** Somebody at a place in m from the canvas's corner. */
const stand = (x: number, y: number, over: { from?: number; to?: number; flags?: number } = {}) =>
  casters.add(-1, over.flags ?? 0, x, y / 2, 0.4, 0, 0, 0.2, over.from ?? 0, over.to ?? 1.6);
const out = new Float32Array(MOST * STRIDE);
function pack(over: object = {}) {
  const now = frame(over);
  findLights(now, place);
  return packLampShadows(out, now);
}

type Spies = Record<'draw' | 'full' | 'bind' | 'freed' | 'stencil', Mock>;
let spies: Spies;
let gl: GL;
const links = new Map<string, object>();
const programs = { emptyVao: 'empty' } as unknown as Programs;
const targets = { cols: 10, rows: 10, sub: {}, subBase: {} } as unknown as CellTargets;
beforeEach(() => {
  vi.clearAllMocks();
  casters.clear();
  links.clear();
  vi.mocked(optionalProgram).mockImplementation((_gl, _programs, name) => {
    if (!links.has(name)) links.set(name, { program: name });
    return links.get(name) as never;
  });
  spies = { draw: vi.fn(), full: vi.fn(), bind: vi.fn(), freed: vi.fn(), stencil: vi.fn() };
  const known: Record<string, unknown> = {
    drawArraysInstanced: spies.draw,
    drawArrays: spies.full,
    bindFramebuffer: spies.bind,
    deleteTexture: spies.freed,
    stencilFunc: spies.stencil,
  };
  gl = new Proxy(known, {
    get: (known, key: string) => (known[key] ??= /^[A-Z]/.test(key) ? key : vi.fn(() => ({}))),
  }) as unknown as GL;
});

it('has none by day, in the legend’s focus, on a slow machine, or where they would be specks', () => {
  const zoomed = (zoom: number) => lampLight(frame({ view: { camera: { ...camera, zoom } } }));
  expect(lampLight(frame())).toBe(1);
  expect(lampLight(frame({ weather: { lampDay: 1 } }))).toBe(0);
  expect(lampLight(frame({ focused: true }))).toBe(0);
  expect(lampLight(frame({ beams: false }))).toBe(0);
  expect(zoomed(16)).toBe(0);
});

it('has whoever stands by a streetlight throw one away from it', () => {
  stand(44, 20);
  expect(pack()).toBe(1);
  // Who casts it, as by day; then east, in characters of a m, and nothing south.
  expect([...out.subarray(0, 2)]).toEqual([44, 10]);
  expect(out[9]).toBeGreaterThan(0.5);
  expect(out[10]).toBeCloseTo(0, 1);
  expect(out[11]).toBeGreaterThan(0.5);
  // The lamp is as bright as it is, and where it is, and walls stop its light.
  expect(out[12]).toBeCloseTo(1, 1);
  expect(out[13]).toBeCloseTo(40, 1);
  expect(out[14]).toBeCloseTo(10, 1);
  expect(out[15]).toBeCloseTo(16 * TAIL.lamp, 0);
  expect(out[16]).toBe(Ray.outside);
  casters.clear();
  stand(36, 20);
  pack();
  expect(out[9]).toBeLessThan(-0.5);
});

it('leaves out lamps that are dead and candles, buildings and what flies over the lights', () => {
  stand(44, 20);
  expect(pack({ lamps: [lamp(0, { state: LampState.dead })] })).toBe(0);
  expect(pack({ lamps: [lamp(0, { state: LampState.candle })] })).toBe(0);
  expect(pack({ lamps: undefined })).toBe(0);
  casters.clear();
  stand(44, 20, { flags: DIMS });
  stand(44, 20, { from: 9, to: 10 });
  expect(pack()).toBe(0);
});

it('has them by a fire and a vendor’s bulb, whose own vendor has none', () => {
  stand(20, 20);
  const vendor = { kind: 'person', peddler: { lamp: 1 }, lng: 18.5, lat: 20 };
  expect(pack({ lamps: undefined, fires: [{ at: [17, 20], reach: 20, strength: 1 }] })).toBe(1);
  expect(out[16]! & Ray.outside).toBe(0);
  expect(pack({ lamps: undefined, agents: [vendor] })).toBe(1);
  expect(pack({ lamps: undefined, agents: [{ ...vendor, lng: 20 }] })).toBe(0);
  expect(pack({ lamps: undefined, agents: [{ ...vendor, peddler: undefined }] })).toBe(0);
});

it('takes a lamp and its color for one light, and keeps the color off the shadow', () => {
  stand(44, 20);
  const list = new Float32Array(17);
  // In px: at the lamp, all round, 12 m far.
  list.set([400, 200, 0, 0, 12, 0, 5, 0.9]);
  const colored = () => ({ list, stride: 17, count: 1 });
  expect(pack({ colored })).toBe(1);
  expect(out[16]! & Ray.wash).toBeTruthy();
  expect(pack({ colored, lamps: undefined })).toBe(1);
  expect(pack({ colored, lamps: [lamp(-3)] })).toBe(2);
});

it('never packs more than there is room for', () => {
  for (let i = 0; i < MOST; i++) stand(43 + (i % 5) / 10, 20);
  expect(pack({ lamps: [lamp(0), lamp(6)] })).toBe(MOST);
  // Everybody has their first one before anybody has a second.
  casters.clear();
  for (let i = 0; i < MOST - 100; i++) stand(43, 20);
  stand(42.5, 21);
  expect(pack({ lamps: [lamp(0), lamp(6)] })).toBe(MOST);
  expect(out[(MOST - 100) * STRIDE]).toBeCloseTo(42.5);
  // The rest of the lights are too far off.
  const lamps = Array.from({ length: 2 * LIGHTS.lights }, (_, i) => lamp(i ? 35 : 0));
  expect(pack({ lamps })).toBe(MOST - 99);
  // However many lamps there are, a fire has room.
  casters.clear();
  stand(20, 40);
  expect(pack({ lamps, fires: [{ at: [17, 40], reach: 20, strength: 1 }] })).toBe(1);
});

it('leaves out who is so far off the screen that nothing of theirs is on it', () => {
  stand(-8, 20);
  stand(-20, 20);
  const fires = [{ at: [-13, 20], reach: 30, strength: 1 }];
  expect(pack({ lamps: undefined, fires })).toBe(1);
});

it('has the moon’s beside the lamps’, and from no farther than theirs', () => {
  const moonCast = { azimuth: 90, altitude: 30, shade: 1 };
  const seen = (zoom: number, over: object = {}) =>
    pack({ moonCast, shadows: 1, view: { ...frame().view, camera: { ...camera, zoom } }, ...over });
  stand(44, 20);
  expect(seen(20, { lamps: undefined })).toBe(1);
  expect(out[15]).toBe(0);
  expect(seen(20)).toBe(2);
  // Everybody's by the lamps come first.
  expect(out[15]).toBeGreaterThan(0);
  expect(out[STRIDE + 15]).toBe(0);
  expect(seen(17.5)).toBe(0);
  expect(seen(17.5, { lamps: undefined })).toBe(0);
});

it('takes a promenade’s pair, whose color lies between them from afar, for no light more', () => {
  stand(44, 20);
  const list = new Float32Array(17);
  list.set([420, 200, 0, 0, ROW_PAIR.radius, 0, 3.6, 1]);
  const colored = () => ({ list, stride: 17, count: 1 });
  expect(pack({ colored, lamps: [lamp(-3), lamp(7)] })).toBe(2);
  for (const i of [0, STRIDE]) expect(out[i + 16]! & Ray.wash).toBeTruthy();
});

const draw = (over: object = {}) => drawLampShadows(gl, programs, targets, frame(over));
/** One light that needs no tile. */
const fire = { lamps: undefined, fires: [{ at: [17, 20], reach: 20, strength: 1 }] };

it('does nothing without somebody or a light, or by day', () => {
  draw(fire);
  stand(20, 20);
  draw({ ...fire, weather: { lampDay: 1 }, daylight: 1 });
  expect(vi.mocked(optionalProgram).mock.calls).toEqual([]);
  draw({ lamps: undefined });
  expect(spies.draw).not.toHaveBeenCalled();
});

it('draws all of them in one go, keeps off crowns and what stands, and leaves the ground bound', () => {
  stand(20, 20);
  stand(22, 20);
  draw(fire);
  // The one light, and then both of them.
  expect(spies.draw.mock.calls).toEqual([1, 2].map((many) => ['TRIANGLE_STRIP', 0, 4, many]));
  expect(spies.full).toHaveBeenCalledOnce();
  expect(spies.stencil).toHaveBeenCalledExactlyOnceWith('EQUAL', 0, OFF_GROUND);
  expect(spies.bind).toHaveBeenLastCalledWith('FRAMEBUFFER', 'picks');
  // Whoever is drawn after them keeps clear of the ground beside it, not of them.
  expect(nightly.cast).toBeDefined();
  casters.clear();
  expect(nightly.cast).toBeUndefined();
});

it('keeps its target until the screen has another size', () => {
  stand(20, 20);
  draw(fire);
  draw(fire);
  // Its own, and two of the light.
  expect(createTexture).toHaveBeenCalledTimes(3);
  draw({ ...fire, slots: [81, 20] });
  expect(createTexture).toHaveBeenCalledTimes(6);
  expect(spies.freed).toHaveBeenCalledTimes(3);
});

it.each(['light-field', 'lamp-shade', 'lamp-shaded'])('waits for %s', (late) => {
  vi.mocked(optionalProgram).mockImplementation((_gl, _programs, name) =>
    name === late ? undefined : ({ program: name } as never),
  );
  stand(20, 20);
  draw(fire);
  expect(spies.full).not.toHaveBeenCalled();
  expect(nightly.cast).toBeUndefined();
});

it('gives its shaders all they ask for', () => {
  stand(20, 20);
  draw(fire);
  const [, cast, shaded] = vi.mocked(setChangedUniforms).mock.calls.map(([, values]) => values);
  const asked = (source: string) => [...source.matchAll(/^uniform \w+ (\w+)/gm)].map(([, name]) => name!); // prettier-ignore
  expect(asked(lampShadeVertex + lampShadeFragment).filter((name) => !(name in cast!))).toEqual([]);
  expect(asked(lampShadedFragment).filter((name) => !(name in shaded!))).toEqual([]);
});

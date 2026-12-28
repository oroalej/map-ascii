import { beforeEach, expect, it, vi, type Mock } from 'vitest';
import type * as GpuModule from '../gpu';
import { createTexture, setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { Form, packHeads } from '../life/lamp-shadows';
import { LampState, type VisibleLamp } from '../life/lights';
import { optionalProgram } from '../optional-programs';
import { lngLatToTile, metersPerUnit } from '../raster/tile-space';
import type { roadPlace } from '../roads';
import { SOURCES } from '../life/light-sources';
import type { StreetFixture } from '../life/fixtures';
import { lampKeptFragment, lampShadedFragment, lampShadeFragment, lampShadeVertex } from '../shaders/drawings/lamp-shadows'; // prettier-ignore
import { STRIDE as COLORED } from '../screens/draw';
import type { TileId } from '../tiles';
import { OFF_GROUND, type DrawingFrame } from './frame';
import { drawLampShadows, MOST, packLampShadows, STRIDE } from './lamp-shadows';
import {
  findLights,
  forgetField,
  lampLight,
  lightsFound,
  nextField,
  MOON_AT,
  MOST as LIGHTS,
} from './light-field';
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
let programs: Programs;
const targets = { cols: 10, rows: 10, sub: {}, subBase: {} } as unknown as CellTargets;
beforeEach(() => {
  vi.clearAllMocks();
  casters.clear();
  links.clear();
  vi.mocked(optionalProgram).mockImplementation((_gl, _programs, name) => {
    if (!links.has(name)) links.set(name, { program: name });
    return links.get(name) as never;
  });
  const field = { program: 'light-field' };
  links.set('light-field', field);
  programs = { emptyVao: 'empty', optional: new Map([['light-field', { info: field }]]) } as never;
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

/** Which light the shadow of that number is of. */
const of = (which: number) => lightsFound().lights[out[which * STRIDE + 9]!]!;

it('has whoever stands by a streetlight throw one, as they are and of that light', () => {
  stand(44, 20);
  expect(pack()).toBe(1);
  // Who casts it, as by day: in characters, and from how high to how high.
  expect([...out.subarray(0, 9)].map((n) => Math.round(n * 10) / 10)).toEqual([44, 10, 0.4, 0, 0, 0.2, 0, 1.6, 0]); // prettier-ignore
  expect(of(0)).toMatchObject({ high: SOURCES.streetlight.high });
  expect(of(0).x).toBeCloseTo(40, 1);
});

it('has the posts in the street throw theirs, but not a lantern’s own', () => {
  const post = (at: number, style: string) =>
    ({ kind: 'streetlight', style, base: [40 + at, 20], tip: [40 + at, 20] }) as unknown as StreetFixture; // prettier-ignore
  // The posts are placed by the map's tiles, which here have no size: only that they are asked for.
  const lantern = lamp(0, { low: true });
  expect(pack({ lamps: [lantern], fixtures: [post(0, 'lantern')] })).toBeLessThanOrEqual(1);
});

it('has a post throw one in the light of who comes by, however near, but not in that of its own lamp', () => {
  // A degree is a m here, so only what is in the one tile that the camera is over is where it is.
  const view = { ...frame().view, camera: { ...camera, lng: 40, lat: 20 } };
  const fixtures = [{ kind: 'streetlight', style: 'bulb', base: [40, 20], tip: [40, 20] }];
  const own = lamp(0, { lone: true });
  expect(pack({ view, fixtures, lamps: [own] })).toBe(0);
  const vendor = { kind: 'person', peddler: { lamp: 1 }, lng: 39, lat: 20 };
  expect(pack({ view, fixtures, lamps: [own], agents: [vendor] })).toBe(1);
  expect(of(0).high).toBe(SOURCES.cart.high);
});

it('leaves out lamps that are dead and candles, buildings and what flies over the lights', () => {
  stand(44, 20);
  expect(pack({ lamps: [lamp(0, { state: LampState.dead })] })).toBe(0);
  expect(pack({ lamps: [lamp(0, { state: LampState.candle })] })).toBe(0);
  expect(pack({ lamps: undefined })).toBe(0);
  casters.clear();
  stand(44, 20, { flags: DIMS });
  // Higher than the lamp hangs.
  stand(44, 20, { from: 9, to: 10 });
  expect(pack()).toBe(0);
});

it('has them by a fire and a vendor’s bulb, whose own vendor has none', () => {
  stand(20, 20);
  const vendor = { kind: 'person', peddler: { lamp: 1 }, lng: 18.5, lat: 20 };
  expect(pack({ lamps: undefined, fires: [{ at: [17, 20], reach: 20, strength: 1 }] })).toBe(1);
  // The house that burns doesn't stop its light.
  expect(of(0).inside).toBeGreaterThan(10);
  expect(pack({ lamps: undefined, agents: [vendor] })).toBe(1);
  expect(pack({ lamps: undefined, agents: [{ ...vendor, lng: 20 }] })).toBe(0);
  expect(pack({ lamps: undefined, agents: [{ ...vendor, peddler: undefined }] })).toBe(0);
});

it('has a billboard and its posts throw theirs, but none in the light that comes off the board itself', () => {
  const boards = [{ at: [46, 20], along: [0, 1], half: 4, posts: 2, foot: 0, low: 5, top: 10 }];
  expect(pack({ boards })).toBe(3);
  expect(pack({ boards: [{ ...boards[0], empty: true }] })).toBe(2);
  // It shines east, as wide as it is, over whoever is there.
  const list = new Float32Array(COLORED);
  list.set([460, 200, 1, 0, 40, 4, 7.5, 2000, 1, 1, 1, 0, 1, 1, 1, 0]);
  list.set([Form.panel, 5], 18);
  const own = { boards, lamps: undefined, colored: () => ({ list, stride: COLORED, count: 1 }) };
  expect(pack(own)).toBe(0);
  // Another one close before it does, and so does one farther along.
  const before = (at: number[]) => pack({ ...own, boards: [...boards, { ...boards[0], at }] });
  expect(before([48, 20])).toBeGreaterThan(0);
  expect(before([48.5, 27])).toBeGreaterThan(0);
  stand(52, 20);
  expect(pack(own)).toBe(1);
  // Neither in that of the lamps over it, 2 m before it: only its two posts are in their way, and the board under it.
  casters.clear();
  list.set([480, 200, 1, 0, 40, 4, 10.6, 6400, 1, 1, 1, packHeads([0.2, 0.8]), 1, 1, 1, 2, 5.6]);
  list.set([Form.flood, 0.3, 0.94], 18);
  expect(pack(own)).toBe(2);
  // One that begins right over it is in the way of those lamps, though it is higher than they are.
  const over = { ...boards[0]!, foot: 10, low: 10.3, top: 15 };
  expect(pack({ ...own, boards: [boards[0], over] })).toBeGreaterThan(2);
  const under = { ...boards[0]!, low: 1, top: 4.5 };
  expect(pack({ ...own, boards: [boards[0], under] })).toBeGreaterThan(4);
});

it('takes a lamp and its color for one light', () => {
  stand(44, 20);
  const list = new Float32Array(COLORED);
  // In px: at the lamp, all round, 12 m far; its colors at both ends.
  list.set([400, 200, 0, 0, 12, 0, 3, 200, 1, 0, 0, 0, 0, 1, 0]);
  const colored = () => ({ list, stride: COLORED, count: 1 });
  expect(pack({ colored })).toBe(1);
  expect(of(0)).toMatchObject({ wash: true, left: [1, 0, 0], right: [0, 1, 0] });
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
  stand(-32, 20);
  const fires = [{ at: [-13, 20], reach: 30, strength: 1 }];
  expect(pack({ lamps: undefined, fires })).toBe(1);
});

it('has the moon’s beside the lamps’, and from no farther than theirs', () => {
  const moonCast = { azimuth: 90, altitude: 30, shade: 1 };
  const seen = (zoom: number, over: object = {}) =>
    pack({ moonCast, shadows: 1, view: { ...frame().view, camera: { ...camera, zoom } }, ...over });
  stand(44, 20);
  expect(seen(20, { lamps: undefined })).toBe(1);
  expect(out[9]).toBe(MOON_AT);
  expect(seen(20)).toBe(2);
  // Everybody's by the lamps come first.
  expect(out[9]).toBe(0);
  expect(out[STRIDE + 9]).toBe(MOON_AT);
  expect(seen(17.5)).toBe(0);
  expect(seen(17.5, { lamps: undefined })).toBe(0);
});

it('gives lights that shine on one place different colors, as far as three go', () => {
  stand(44, 20);
  expect(pack({ lamps: [lamp(-6), lamp(6), lamp(16)] })).toBe(3);
  expect(new Set([0, 1, 2].map((i) => out[i * STRIDE + 10]))).toEqual(new Set([0, 1, 2]));
});

it('keeps the colors of the shadows of what stands as somebody walks by with a light', () => {
  const view = { ...frame().view, camera: { ...camera, lng: 40, lat: 20 } };
  const fixtures = [{ kind: 'flagpole', base: [40, 20], tip: [40, 20] }];
  const lamps = [lamp(-6), lamp(6)];
  const colors = (agents: object[], more = 0) => {
    casters.clear();
    if (more) stand(39.5, 20);
    const all = Array.from({ length: pack({ view, fixtures, lamps, agents }) }, (_, i) => i * STRIDE); // prettier-ignore
    return new Map(all.map((at) => [out[at + 9], out[at + 10]]));
  };
  const alone = colors([]);
  expect(alone.size).toBe(2);
  const vendor = { kind: 'person', peddler: { lamp: 1 }, lng: 37, lat: 20 };
  const visited = colors([vendor], 1);
  expect(visited.size).toBe(3);
  for (const [which, color] of alone) expect(visited.get(which)).toBe(color);
});

/** `place`, as the map tells it. */
function tileMatrix(tile: TileId) {
  const [wide, tall, left, top] = place(tile).map((px) => px / 50);
  return Object.assign(Array<number>(16).fill(0), {
    0: wide,
    5: tall,
    12: left! - 1,
    13: top! - 1,
  });
}
/** A post in the middle of the one tile that the camera is over, between two lamps. */
const post = {
  view: { ...frame().view, camera: { ...camera, lng: 40, lat: 20 } },
  fixtures: [{ kind: 'flagpole', base: [40, 20], tip: [40, 20] }],
  lamps: [lamp(-6), lamp(6)],
  placement: { toCell: (lng: number, lat: number) => [lng, lat], tileMatrix },
};
const vendorBy = { kind: 'person', peddler: { lamp: 1 }, lng: 37, lat: 20 };

it('tells the shadows that never move from all others, and leaves out none', () => {
  stand(39.5, 20);
  const now = frame({ ...post, agents: [vendorBy], moonCast: { azimuth: 90, altitude: 30, shade: 1 }, shadows: 1 }); // prettier-ignore
  findLights(now, place);
  const kept = { sums: new Float64Array(0), of: new Int8Array(MOON_AT + 1), order: new Int16Array(MOON_AT + 1), given: 0, many: 0 }; // prettier-ignore
  const rows = (part: 'all' | 'still' | 'moving') =>
    Array.from({ length: packLampShadows(out, now, part, kept) }, (_, i) => out.slice(i * STRIDE, (i + 1) * STRIDE).join()); // prettier-ignore
  const all = rows('all'),
    still = rows('still'),
    moving = rows('moving');
  // The post's by two lamps; its own by the vendor's bulb and the moon, and somebody's by all of them.
  expect([still.length, moving.length]).toEqual([2, 6]);
  expect([...still, ...moving].sort()).toEqual([...all].sort());
});

it('takes a promenade’s pair, whose color lies between them from afar, for no light more', () => {
  stand(44, 20);
  const list = new Float32Array(COLORED);
  list.set([420, 200, 0, 0, 9, 0, 3.6, 480, 1, 1, 1, 0, 1, 1, 1, 0]);
  list[22] = 1;
  const colored = () => ({ list, stride: COLORED, count: 1 });
  expect(pack({ colored, lamps: [lamp(-3), lamp(7)] })).toBe(2);
  for (const i of [0, 1]) expect(of(i).wash).toBe(true);
});

const draw = (over: object = {}) => drawLampShadows(gl, programs, targets, frame(over));
/** One light that needs no tile. */
const fire = { lamps: undefined, fires: [{ at: [17, 20], reach: 20, strength: 1 }] };

it('does nothing without somebody or a light, or by day', () => {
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

it('has a post throw its shadow in a faint light that comes by, once the lamps are out', () => {
  // So far off that beside the lamps nobody could see it.
  const fires = [{ at: [30, 20], reach: 20, strength: 0.025 }];
  const kept = { sums: new Float64Array(0), of: new Int8Array(MOON_AT + 1), order: new Int16Array(MOON_AT + 1), given: 0, many: 0 }; // prettier-ignore
  const thrown = (lamps: VisibleLamp[]) => {
    const now = frame({ ...post, lamps, fires });
    findLights(now, place);
    const still = packLampShadows(out, now, 'still', kept);
    return [still, packLampShadows(out, now, 'moving', kept)];
  };
  expect(thrown(post.lamps)).toEqual([2, 0]);
  expect(thrown([])).toEqual([0, 1]);
});

it('draws what never moves again only once it, its light or the ground is another', () => {
  let list = new Float32Array(COLORED),
    fixtures = post.fixtures;
  const now = () =>
    draw({
      ...post,
      fixtures,
      moonCast: null,
      colored: () => ({ list, stride: COLORED, count: 1 }),
      agents: [vendorBy],
    });
  /** How many lights and shadows each call draws. */
  const thrown = () => {
    const before = spies.draw.mock.calls.length;
    nextField(programs);
    now();
    return spies.draw.mock.calls.slice(before).map(([, , , many]) => many as number); // prettier-ignore
  };
  // At the first lamp, in px.
  list.set([340, 200, 0, 0, 12, 0, 3, 200, 1, 0, 0, 0, 0, 1, 0]);
  expect(thrown()).toEqual([2, 1, 2, 1]);
  expect(thrown()).toEqual([1, 1]);
  expect(thrown()).toEqual([1, 1]);
  list = list.slice();
  list.set([0, 1, 0], 8);
  expect(thrown()).toEqual([1, 2, 1]);
  forgetField(programs);
  expect(thrown()).toEqual([2, 1, 2, 1]);
  // A second post.
  fixtures = [...post.fixtures, { ...post.fixtures[0]!, base: [41, 20], tip: [41, 20] }];
  expect(thrown()).toEqual([1, 4, 2]);
  expect(thrown()).toEqual([1, 2]);
});

it('copies nothing as long as nothing moves', () => {
  draw(post);
  expect(spies.full).toHaveBeenCalledOnce();
  const still = nightly.cast;
  expect(still).toBeDefined();
  nextField(programs);
  draw({ ...post, agents: [vendorBy] });
  expect(spies.full).toHaveBeenCalledTimes(3);
  expect(nightly.cast).not.toBe(still);
});

it('keeps its target until the screen has another size', () => {
  stand(20, 20);
  draw(fire);
  draw(fire);
  const made = vi.mocked(createTexture).mock.calls.length;
  draw({ ...fire, slots: [81, 20] });
  // The list of the lights is no larger.
  expect(createTexture).toHaveBeenCalledTimes(2 * made - 1);
  expect(spies.freed).toHaveBeenCalledTimes(made - 1);
});

it.each(['light-field', 'lamp-shade', 'lamp-kept', 'lamp-shaded'])('waits for %s', (late) => {
  vi.mocked(optionalProgram).mockImplementation((_gl, _programs, name) =>
    name === late ? undefined : ({ program: name } as never),
  );
  stand(20, 20);
  draw(fire);
  expect(spies.full).not.toHaveBeenCalled();
  expect(nightly.cast).toBeUndefined();
});

it('gives its shaders all they ask for', () => {
  draw({ ...post, ...fire, lamps: post.lamps });
  const given = new Map(vi.mocked(setChangedUniforms).mock.calls.map(([info, values]) => [info.program, values])); // prettier-ignore
  const [cast, kept, shaded] = ['lamp-shade', 'lamp-kept', 'lamp-shaded'].map((name) => given.get(name as never)); // prettier-ignore
  const asked = (source: string) => [...source.matchAll(/^uniform \w+ (\w+)/gm)].map(([, name]) => name!); // prettier-ignore
  expect(asked(lampShadeVertex + lampShadeFragment).filter((name) => !(name in cast!))).toEqual([]);
  expect(asked(lampKeptFragment).filter((name) => !(name in kept!))).toEqual([]);
  expect(asked(lampShadedFragment).filter((name) => !(name in shaded!))).toEqual([]);
});

import { beforeEach, expect, it, vi, type Mock } from 'vitest';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { FLOOD } from '../life/config';
import { Form } from '../life/lamp-shadows';
import { ENDS, reachOf, SOURCES } from '../life/light-sources';
import { LampState, type VisibleLamp } from '../life/lights';
import { lngLatToTile, metersPerUnit } from '../raster/tile-space';
import type { roadPlace } from '../roads';
import { lightFieldFragment, lightFieldVertex } from '../shaders/drawings/light-field';
import type { TileId } from '../tiles';
import type { DrawingFrame } from './frame';
import { fieldNow, findLights, forgetField, lightField, lightsFound, nextField } from './light-field'; // prettier-ignore

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
}));

const home = [123.19, 13.62] as const;
const PER_PX = 0.1;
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
  ({ state: LampState.working, pool: east(at), east: east(at + 12), ...over }) as VisibleLamp;
const frame = (over: object = {}) =>
  ({
    view: {
      camera: { lng: home[0], lat: home[1], zoom: 20 },
      cellDev: { w: 10, h: 10 },
      width: 800,
      height: 400,
    },
    grid: { shiftX: 0, shiftY: 0 },
    // A degree is a m, for whatever is placed by itself.
    placement: { tileMatrix: () => Array<number>(16).fill(1), toCell: (lng: number, lat: number) => [lng, lat] }, // prettier-ignore
    scene: {},
    base: [0, 0],
    offset: [0, 0],
    theme: { uniforms: {} },
    box: [10, 20],
    slots: [80, 20],
    metersPerPx: PER_PX,
    agents: [],
    weather: { lampDay: 0 },
    ...over,
  }) as unknown as DrawingFrame;
function find(lamps: VisibleLamp[]) {
  findLights(frame({ lamps }), place);
  const { lights, count } = lightsFound();
  return lights.slice(0, count);
}

it('takes the heads of one post for one light, but not the lamps of a row', () => {
  const low = true;
  expect(find([lamp(0, { low }), lamp(0.6, { low }), lamp(-0.6, { low })])).toHaveLength(1);
  expect(find([lamp(0), lamp(8), lamp(16)])).toHaveLength(3);
});

it('has each lamp as high and as strong as its kind is', () => {
  const [street, lantern, lone, flood] = find([
    lamp(0),
    lamp(8, { low: true }),
    lamp(16, { lone: true }),
    lamp(24, { state: LampState.flood }),
  ]);
  for (const [light, by] of [[street, 'streetlight'], [lantern, 'lantern'], [lone, 'lone']] as const) // prettier-ignore
    expect(light).toMatchObject({ ...SOURCES[by], form: Form.round, reach: reachOf(SOURCES[by], ENDS) }); // prettier-ignore
  // A wide light, as of what a season puts up, shines from everywhere.
  expect(flood).toMatchObject({ form: Form.soft, candela: FLOOD.strength });
  expect(flood!.reach).toBeCloseTo(12, 0);
  expect(street!.x).toBeCloseTo(40, 1);
});

it('gives the heads of a lantern its light together', () => {
  const head = { low: true, level: 1 / 3 } as const;
  const [one, ...rest] = find([lamp(0, head), lamp(0.5, head), lamp(1, head), lamp(14, head)]);
  expect(one!.candela).toBeCloseTo(SOURCES.lantern.candela);
  expect(rest).toHaveLength(1);
  expect(rest[0]!.candela).toBeCloseTo(SOURCES.lantern.candela / 3);
});

it('has the lamps come on with the dark, and a market shine out of its walls', () => {
  const at = (lampDay: number) => {
    findLights(frame({ lamps: [lamp()], weather: { lampDay } }), place);
    const { lights, count } = lightsFound();
    return count ? lights[0]!.candela / SOURCES.streetlight.candela : 0;
  };
  expect(at(0)).toBe(1);
  expect(at(0.5)).toBeGreaterThan(0.2);
  expect(at(0.5)).toBeLessThan(0.8);
  expect(at(0.76)).toBe(0);
  const market = lamp(-70, { state: LampState.shop, box: [0, 1, 30, 20] });
  const [shop] = find([market]);
  expect(shop!.inside).toBeGreaterThan(0);
  expect(shop).toMatchObject({ form: Form.house, wayY: 1, half: 30, deep: 20, widens: 1 });
});

it('has the lamps of whoever mends a line, and the arcs that leap there', () => {
  const by = (what: VisibleLamp['by'], reach: number) =>
    find([lamp(0, { by: what, state: LampState.flood, east: east(reach) })])[0]!;
  expect(by('work', 12.8)).toMatchObject({ form: Form.round, high: SOURCES.work.high });
  for (const [what, reach] of [
    ['work', 12.8],
    ['flare', 26],
    ['arc', 17],
    ['spark', 17],
  ] as const)
    // prettier-ignore
    expect(by(what, reach).candela / SOURCES[what].candela, what).toBeCloseTo(1, 1);
  // One that is seen half as far is an eighth as strong.
  expect(by('arc', 8.5).candela / by('arc', 17).candela).toBeCloseTo(1 / 8);
  findLights(frame({ beacon: { at: [30, 10], turn: 1 } }), place);
  const { lights, count } = lightsFound();
  expect(count).toBe(2);
  expect(lights[0]!.wayX).toBeCloseTo(Math.cos(1));
  expect(lights[1]!.wayX).toBeCloseTo(-Math.cos(1));
  expect(lights[1]).toMatchObject({ form: Form.beam, x: 30, y: 10 });
});

it('takes a color for that of a lamp which stands there, never of what comes by', () => {
  const list = new Float32Array(21);
  // In px: a promenade's pair, from afar.
  list.set([170, 200, 0, 0, 9, 0, 3.6, 480, 1, 1, 1, 1, 1, 1]);
  list[20] = 1;
  const colored = () => ({ list, stride: 21, count: 1 });
  findLights(frame({ fires, colored }), place);
  const { lights, count } = lightsFound();
  expect(lights.slice(0, count).map(({ wash }) => wash)).toEqual([false, true]);
});

it('has the light of a flash everywhere, and from where it strikes', () => {
  const seen = (over: object) => {
    findLights(frame({ weather: { lampDay: 0, flash: 0.5 }, ...over }), place);
    const { lights, count } = lightsFound();
    return lights.slice(0, count);
  };
  const [flash, ...rest] = seen({});
  expect(flash).toMatchObject({ form: Form.soft });
  expect(rest).toEqual([]);
  const [, bolt] = seen({ struck: [30, 10] });
  expect(bolt).toMatchObject({ form: Form.round, x: 30, y: 10, high: SOURCES.bolt.high });
  expect(bolt!.candela).toBe(SOURCES.bolt.candela / 2);
});

let draw: Mock;
let gl: GL;
let programs: Programs;
const targets = { cols: 10, rows: 10, sub: {}, subBase: {}, glyphTex: 'any' } as unknown as CellTargets; // prettier-ignore
beforeEach(() => {
  vi.clearAllMocks();
  draw = vi.fn();
  const known: Record<string, unknown> = { drawArraysInstanced: draw };
  gl = new Proxy(known, {
    get: (known, key: string) => (known[key] ??= /^[A-Z]/.test(key) ? key : vi.fn(() => ({}))),
  }) as unknown as GL;
  programs = { optional: new Map([['light-field', { info: { program: {} } }]]) } as never;
});
const fires = [{ at: [17, 20], reach: 20, strength: 1 }];
/** How many lights each call has drawn. */
const drawn = () => draw.mock.calls.map(([, , , many]) => many as number);

it('is drawn once a frame, and keeps what stands still until the ground is another', () => {
  const now = frame({ lamps: [lamp()], fires });
  now.placement.tileMatrix = () => Array<number>(16).fill(0);
  expect(fieldNow(programs)).toBeUndefined();
  const field = lightField(gl, programs, targets, now);
  expect(field).toBeDefined();
  expect(lightField(gl, programs, targets, now)).toEqual(field);
  expect(fieldNow(programs)).toEqual(field);
  // The lamp, and then the fire over it.
  expect(drawn()).toEqual([1, 1]);
  nextField(programs);
  expect(fieldNow(programs)).toBeUndefined();
  lightField(gl, programs, targets, now);
  expect(drawn()).toEqual([1, 1, 1]);
  forgetField(programs);
  lightField(gl, programs, targets, now);
  expect(drawn()).toEqual([1, 1, 1, 1, 1]);
});

it('draws what stands still again once other lamps burn', () => {
  const now = frame({ lamps: [lamp()], fires });
  now.placement.tileMatrix = () => Array<number>(16).fill(0);
  lightField(gl, programs, targets, now);
  nextField(programs);
  lightField(gl, programs, targets, { ...now, lamps: [lamp(), lamp(9)] });
  expect(drawn()).toEqual([1, 1, 2, 1]);
});

it('keeps the light of screens and of the lamps over billboards with that of what stands', () => {
  const list = new Float32Array(3 * 23);
  // In px: somebody's siren, a screen, and the lamps of a board.
  for (const [i, form] of [Form.round, Form.panel, Form.flood].entries()) {
    list.set([170, 200, 1, 0, 9, 1, 3.6, 480, 1, 1, 1, 1, 1, 1], i * 23);
    list[i * 23 + 18] = form;
  }
  const colored = (count: number) => () => ({ list, stride: 23, count });
  const seen = (count: number) => {
    const before = drawn().length;
    const { made, moves } = lightField(gl, programs, targets, frame({ lamps: undefined, beams: false, colored: colored(count) }))!; // prettier-ignore
    nextField(programs);
    return { made, moves, drawn: drawn().slice(before) };
  };
  expect(seen(3)).toEqual({ made: 1, moves: true, drawn: [2, 1] });
  const { lights, same } = lightsFound();
  expect(lights.slice(0, 3).map(({ form }) => form)).toEqual([Form.flood, Form.panel, Form.round]);
  // What goes by the colors has to know that those of a screen change.
  expect(same).toBe(1);
  list[23 + 8] = 0.5;
  expect(seen(3)).toEqual({ made: 1, moves: true, drawn: [1] });
  // The lamps come on: too little to tell, and then more.
  list[46 + 7] = 481;
  expect(seen(3).made).toBe(1);
  list[46 + 7] = 500;
  expect(seen(3).made).toBe(2);
  // A light is gone.
  expect(seen(2)).toEqual({ made: 3, moves: true, drawn: [1, 1] });
});

it('adds what a season hangs out, from where the map was when that was drawn', () => {
  const stall = { x: 12, y: 10, high: 2.4, reach: 8, strength: 0.6, size: 0.3 };
  const far = { ...stall, x: 400 };
  const festal = () => ({ texture: 'lanterns', lamps: [stall, far], moved: [2, -1] });
  lightField(gl, programs, targets, frame({ fires, festal }));
  // The fire and the season's light; its lamps are in that, and only for their shadows.
  expect(drawn()).toEqual([1, 1]);
  const { lights, count } = lightsFound();
  expect(count).toBe(2);
  expect(lights[1]).toMatchObject({ form: Form.stage, x: 10, y: 12, high: 2.4, candela: 0.6 });
  const [, values] = vi.mocked(setChangedUniforms).mock.calls[0]!;
  expect(values).toMatchObject({ u_festal: 'lanterns', u_moved: [2, -1] });
  const asked = [...(lightFieldVertex + lightFieldFragment).matchAll(/^uniform \w+ (\w+)/gm)];
  expect(asked.map(([, name]) => name!).filter((name) => !(name in values))).toEqual([]);
});

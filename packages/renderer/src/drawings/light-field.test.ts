import { beforeEach, expect, it, vi, type Mock } from 'vitest';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { FLOOD } from '../life/config';
import { RULE, TAIL } from '../life/lamp-shadows';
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
    view: { cellDev: { w: 10, h: 10 }, width: 800, height: 400 },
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
  expect(find([lamp(0), lamp(0.6), lamp(-0.6)])).toHaveLength(1);
  expect(find([lamp(0), lamp(8), lamp(16)])).toHaveLength(3);
});

it('has a lamp shine on past its pool, a lantern less far, and counts little of a floodlight', () => {
  const [street, lantern, flood] = find([
    lamp(0),
    lamp(8, { low: true }),
    lamp(20, { state: LampState.flood }),
  ]);
  expect(street!.reach).toBeCloseTo(12 * TAIL.lamp, 0);
  expect(lantern!.reach).toBeCloseTo(12 * TAIL.low, 0);
  expect(flood).toMatchObject({ soft: true, bright: FLOOD.strength * RULE.soft });
  expect(flood!.reach).toBeCloseTo(12, 0);
});

it('has the lamps come on with the dark, and a market shine onto the screen from far off it', () => {
  const at = (lampDay: number) => {
    findLights(frame({ lamps: [lamp()], weather: { lampDay } }), place);
    const { lights, count } = lightsFound();
    return count ? lights[0]!.bright : 0;
  };
  expect(at(0)).toBe(1);
  expect(at(0.5)).toBeGreaterThan(0.2);
  expect(at(0.5)).toBeLessThan(0.8);
  expect(at(0.76)).toBe(0);
  const market = lamp(-70, { state: LampState.shop, east: east(-70 + 30) });
  expect(find([market])).toHaveLength(1);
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
  expect(lightField(gl, programs, targets, now)).toBe(field);
  expect(fieldNow(programs)).toBe(field);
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

it('adds what a season hangs out, from where the map was when that was drawn', () => {
  const festal = () => ({ texture: 'lanterns', moved: [2, -1] });
  lightField(gl, programs, targets, frame({ fires, festal }));
  expect(drawn()).toEqual([2]);
  const [, values] = vi.mocked(setChangedUniforms).mock.calls[0]!;
  expect(values).toMatchObject({ u_festal: 'lanterns', u_moved: [2, -1] });
  const asked = [...(lightFieldVertex + lightFieldFragment).matchAll(/^uniform \w+ (\w+)/gm)];
  expect(asked.map(([, name]) => name!).filter((name) => !(name in values))).toEqual([]);
});

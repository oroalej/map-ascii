import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { asciiGrid } from '../ascii';
import { project, unproject } from '../camera';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs, ThemeResources } from '../gpu-context';
import { metersPerCssPx, placeGrid, type View } from '../grid';
import type { VisibleAgent } from '../life/simulate';
import { Flag } from '../shaders/drawings/agents';
import { themeUniforms } from '../theme-uniforms';
import { themes } from '../theme';
import { agentsDrawn, drawAgents, drawBirds } from './agents';
import type { DrawingFrame } from './frame';

const raster = vi.hoisted(() => ({ current: null as null | { focus: Set<string> } }));
vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
  createTexture: vi.fn(() => ({})),
}));
vi.mock('../passes', () => ({ lifeCellBits: [], lifeRaster: () => raster.current }));

const STRIDE = 11;
type Instance = { col: number; row: number; cols: number; rows: number; flags: number };
let drawn: Instance[][];
const gl = new Proxy(
  {},
  {
    get: (known: Record<string, unknown>, name): unknown =>
      (known[String(name)] ??= /^[A-Z]/.test(String(name))
        ? 1
        : name === 'bufferSubData'
          ? (_: number, __: number, data: Float32Array) =>
              drawn.push(
                Array.from({ length: data.length / STRIDE }, (_, i) => {
                  const [col, row, , , , , cols, rows, , , flags] = data.subarray(i * STRIDE);
                  return { col, row, cols, rows, flags } as Instance;
                }),
              )
          : () => ({})),
  },
) as unknown as GL;

const camera = { lat: 13.62, lng: 123.19, zoom: 21 };
const frameOf = (agents: VisibleAgent[], over: Partial<View> = {}, focused = false) => {
  const view: View = {
    camera,
    dpr: 1,
    cellDev: { w: 7, h: 11 },
    labelDev: { w: 9, h: 18 },
    detailZoom: 18,
    width: 900,
    height: 700,
    ...over,
  };
  const placement = placeGrid(view, view.cellDev, 200, 80);
  return {
    ...asciiGrid(view, placement.grid),
    scene: {},
    metersPerPx: metersPerCssPx(view.camera),
    view,
    grid: placement.grid,
    placement,
    agents,
    theme: { uniforms: themeUniforms(themes.dark) } as ThemeResources,
    daylight: 1,
    focused,
  } as unknown as DrawingFrame;
};
/** So many meters east and south of the camera. */
const at = (x: number, y: number): [number, number] => {
  const [left, top] = project(camera.lng, camera.lat, camera.zoom);
  const px = 1 / metersPerCssPx(camera);
  return unproject(left + x * px, top + y * px, camera.zoom);
};
const agent = (x: number, y: number, over: Partial<VisibleAgent>): VisibleAgent => {
  const [lng, lat] = at(x, y);
  return { kind: 'person', lng, lat, ahead: at(x + 1, y), side: at(x, y + 1), flap: 0, ...over };
};
const car = (x: number, y: number, over: Partial<VisibleAgent> = {}) =>
  agent(x, y, { kind: 'vehicle', vehicle: 'car', paint: 3, ...over });

let programs: Programs;
const targets = { sub: {}, subBase: {} } as CellTargets;
const draw = (frame: DrawingFrame, which = drawAgents) => {
  drawn = [];
  which(gl, programs, targets, frame);
  return drawn[0] ?? [];
};
beforeEach(() => {
  const info = { program: {}, uniformSetters: {} };
  programs = { optional: new Map([['agents', { info }]]) } as unknown as Programs;
  raster.current = null;
});
afterEach(() => vi.clearAllMocks());

it('draws nothing until its program has linked, and says so', () => {
  programs = { optional: new Map() } as unknown as Programs;
  expect(draw(frameOf([car(0, 0)]))).toEqual([]);
  expect(agentsDrawn(programs)).toBe(false);
  programs.optional!.set('agents', { info: { program: {}, uniformSetters: {} } });
  expect(agentsDrawn(programs)).toBe(true);
});

it('clears the ground around everyone first, then draws them', () => {
  draw(frameOf([car(0, 0)]));
  const clears = vi
    .mocked(setChangedUniforms)
    .mock.calls.map(([, values]) => (values as { u_clear: boolean }).u_clear);
  expect(clears).toEqual([true, false]);
});

it('steps over the ground in whole characters, and slides along with it in a pan', () => {
  const parked = [car(1.3, 2.1, { parked: true })];
  const from = frameOf(parked);
  const [here] = draw(from);
  for (const zoomed of [0.4, 3.7, 11.2]) {
    const [lng, lat] = at(zoomed, -zoomed / 3);
    const to = frameOf(parked, { camera: { ...camera, lng, lat } });
    const [there] = draw(to);
    expect(there!.col + to.base[0]!).toBe(here!.col + from.base[0]!);
    expect(there!.row + to.base[1]!).toBe(here!.row + from.base[1]!);
    expect(there).toMatchObject({ cols: here!.cols, rows: here!.rows });
  }
});

it('leaves out whoever is off the screen', () => {
  expect(draw(frameOf([car(0, 0), car(400, 0), car(0, -300)]))).toHaveLength(1);
});

it('puts people over vehicles, and the nearer of them last', () => {
  const people = [2, -1, 0.5].map((y) => agent(0, y, {}));
  const shown = draw(frameOf([...people, car(0, 0)]));
  expect(shown.map(({ flags }) => !!(flags & Flag.upright))).toEqual([false, true, true, true]);
  const feet = shown.slice(1).map(({ row, rows }) => row + rows);
  expect(feet).toEqual([...feet].sort((a, b) => a - b));
});

it('lights the lamps of what drives, and none of what is parked', () => {
  const signal = { turnSignal: { side: 'left', on: true } } as const;
  const [drives, parked] = [car(0, 0, signal), car(0, 0, { ...signal, parked: true })].map(
    (one) => draw(frameOf([one]))[0]!.flags,
  );
  expect(drives! & (Flag.left | Flag.off)).toBe(Flag.left);
  expect(parked! & (Flag.left | Flag.off)).toBe(Flag.off);
  const braking = draw(frameOf([car(0, 0, { lamps: { kind: 'brake' } })]))[0]!.flags;
  expect(braking & Flag.brake).toBe(Flag.brake);
});

it('holds only what the legend has in focus', () => {
  raster.current = { focus: new Set(['traffic']) };
  const held = (focused: boolean) =>
    draw(frameOf([car(0, 0), agent(3, 0, {})], {}, focused)).map(({ flags }) => flags & Flag.held);
  expect(held(true)).toEqual([Flag.held, 0]);
  expect(held(false)).toEqual([0, 0]);
});

it('leaves birds to be drawn over the trees', () => {
  const bird = agent(0, 0, { kind: 'bird', bird: { species: 'maya', pose: 0 } });
  const frame = frameOf([bird, car(2, 0)]);
  expect(draw(frame)).toHaveLength(1);
  expect(draw(frame, drawBirds)).toHaveLength(1);
});

it('draws a train as its cars, and a rope as a line of characters', () => {
  const cars = [-20, -1.4, 17.2].map((x) =>
    agent(x, 0, { kind: 'train', vehicle: x > 10 ? 'locomotive' : 'coach', paint: 9 }),
  );
  expect(draw(frameOf(cars, { width: 2000 }))).toHaveLength(3);
  const rope = agent(0, 0, {
    kind: 'boat',
    line: { points: [at(-2, 0), at(2, 0)], paints: [3, 0] },
  });
  const shown = draw(frameOf([rope]));
  expect(shown.length).toBeGreaterThan(8);
  expect(new Set(shown.map(({ row }) => row)).size).toBe(1);
  expect(new Set(shown.map(({ col }) => col)).size).toBe(shown.length);
});

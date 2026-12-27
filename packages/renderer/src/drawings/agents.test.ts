import { PEDDLER_SERVINGS, type PeddlerServing } from '@atlas/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { asciiGrid } from '../ascii';
import { project, unproject } from '../camera';
import { ENFORCER, JIB, SERVED, SERVED_COLORS, WORKS } from '../characters';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import { classId } from '../classes';
import { BIRD_SHADOW, CellBit } from '../life/config';
import type { CarriedLook } from '../carry';
import type { Programs, ThemeResources } from '../gpu-context';
import { metersPerCssPx, placeGrid, type View } from '../grid';
import { PUFF_STRIDE, puffLook } from '../life/exhaust';
import { headwear } from '../life/headwear';
import { ProcessionGlyph } from '../life/procession-glyphs';
import { type PersonLook, walkFlap } from '../life/people';
import { parasolsOn, pointedAgent } from '../life/pointed';
import { headlightLook, OUT_HEADS } from '../life/headlight-looks';
import type { VisibleAgent } from '../life/simulate';
import { TOW_BED, type Towing } from '../life/crash-look';
import { ROUND } from '../life/garbage-round';
import { REPAIR } from '../life/road-repair';
import type { StreetWork, WorksThing } from '../life/street-works';
import { FLOOD } from '../life/flood';
import type { LifeSurfaceFrame } from '../life/surface-visibility';
import { VEHICLES } from '../life/vehicles';
import { LETTERS } from '../shaders/ascii';
import { letter } from '../shaders/drawings';
import { agentFragment, agentVertex, Flag } from '../shaders/drawings/agents';
import { leftGlsl } from '../shaders/drawings/blackout';
import { miredGlsl } from '../shaders/drawings/mire';
import { DIM, FROM, shadeVertex } from '../shaders/drawings/shade';
import { COVER, shownGlsl } from '../shaders/drawings/shown';
import { markFragment, UNDER } from '../shaders/drawings/streets';
import { themeUniforms } from '../theme-uniforms';
import { themes } from '../theme';
import type { Fowl } from '../touch/brood';
import type { LiveTouch, Pen } from '../touch/touches';
import { drawMoving, layMoving, linkAgents, printMoving } from './agents';
import { WADING } from './wading';
import { OFFICER, TOW_COLORS } from './wreck';
import { Marked, type DrawingFrame } from './frame';
import { GLIDES } from './glide';
import { KITE_FORMS } from './kites';
import { nightAt } from './night';
import { casters, DIMS } from './shade';
import { BUCKET, FIRE_CREW } from './works';
import { ARTS, artStamp, figuresOf, layered, Role, type Art, type Drawn } from './stamps';
import { REAPER } from '../fields/figures/reapers';
import { STRIDE } from './movers/sheet';
import { CREW } from './works';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
  createTexture: vi.fn(() => ({})),
}));
vi.mock('../passes', () => ({ lifeCellBits: [] }));

/** `hidden`: some of its characters are behind somebody else. */
type Instance = {
  col: number;
  row: number;
  cols: number;
  rows: number;
  /** 0xRRGGBB each. */
  colors: number[];
  flags: number;
  hidden: boolean;
  /** What its headlights are like (life/headlight-looks.ts `told`). */
  heads: number;
  /** How far it is to the middle of whose hand or foot it is, in characters. */
  whose: [number, number];
  /** Its drawing. */
  stamp: Uint8Array;
};
let drawn: Instance[][];
/** Where on the sheet the first one's drawing is. */
let stampsAt: number[] = [];
/** The same for everyone's. */
let sheetAt: number[][] = [];
/** The drawings put on the sheet, as text, and by where they are on it. */
const stamps: string[] = [];
const sheet = new Map<string, Uint8Array>();
/** How many were drawn at once, and which marks in the stencil kept them off, 0 for none. */
let passes: { count: number; off: number }[] = [];
let off = 0;
const gl = new Proxy(
  {},
  {
    get: (known: Record<string, unknown>, name): unknown =>
      (known[String(name)] ??= /^[A-Z]/.test(String(name))
        ? 1
        : name === 'bufferSubData'
          ? (_: number, __: number, data: Float32Array) => {
              stampsAt = [...data.subarray(2, 4)];
              sheetAt = Array.from({ length: data.length / STRIDE }, (_, i) => [
                ...data.subarray(i * STRIDE + 2, i * STRIDE + 4),
              ]);
              drawn.push(
                Array.from({ length: data.length / STRIDE }, (_, i) => {
                  const at = data.subarray(i * STRIDE);
                  const [col, row, x, y, cols, rows, , , , flags, , , behind] = at;
                  const colors = [...at.subarray(6, 9)];
                  const stamp = sheet.get(`${x} ${Math.floor(y!)}`);
                  return { col, row, cols, rows, colors, flags, hidden: behind! >= 0, heads: (y! % 1) * 64, whose: [...at.subarray(13, 15)], stamp } as Instance; // prettier-ignore
                }),
              );
            }
          : name === 'texSubImage2D'
            ? (...args: unknown[]) => {
                stamps.push(String(args.at(-1)));
                sheet.set(args.slice(2, 4).join(' '), args.at(-1) as Uint8Array);
              }
            : name === 'stencilFunc'
              ? (...args: number[]) => (off = args[2]!)
              : name === 'drawArraysInstanced'
                ? (...args: number[]) => passes.push({ count: args[3]!, off })
                : () => ({})),
  },
) as unknown as GL;

const camera = { lat: 13.62, lng: 123.19, zoom: 21 };
const frameOf = (
  agents: VisibleAgent[],
  over: Partial<View> = {},
  more: Partial<DrawingFrame> = {},
) => {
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
    metersPerPx: metersPerCssPx(view.camera) / view.dpr,
    view,
    grid: placement.grid,
    placement,
    agents,
    layers: { region: [], tiles: [] },
    fixtures: [],
    theme: { uniforms: themeUniforms(themes.dark) } as ThemeResources,
    sun: { azimuth: 90, altitude: 45 },
    daylight: 1,
    moon: 0,
    weather: { rain: 0, wind: null },
    focused: false,
    clock: { at: 0 },
    heldLife: new Set(),
    ...more,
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
const targets = {
  sub: { classTex: {}, attrTex: {} },
  subBase: { classTex: {}, attrTex: {} },
} as CellTargets;
const draw = (frame: DrawingFrame) => {
  drawn = [];
  passes = [];
  off = 0;
  drawMoving(gl, programs, targets, frame);
  return drawn[0] ?? [];
};
/** Those of them who are over everybody and the trees. */
const above = (frame: DrawingFrame) => draw(frame).filter(({ flags }) => flags & CellBit.bird);
/** Once the program for it has linked, whoever moves glides. */
const glide = () =>
  programs.optional!.set('glide', { info: { program: 'glide', uniformSetters: {} } });
beforeEach(() => {
  const info = { program: {}, uniformSetters: {} };
  programs = {
    optional: new Map<string, object>([
      ['agents', { info }],
      // Until this one links everybody steps, a character at a time.
      ['glide', { failed: true }],
    ]),
  } as unknown as Programs;
});
afterEach(() => vi.clearAllMocks());

it('draws nothing until its program has linked', () => {
  programs = { optional: new Map() } as unknown as Programs;
  expect(draw(frameOf([car(0, 0)]))).toEqual([]);
  expect(linkAgents(gl, programs)).toBeUndefined();
  programs.optional!.set('agents', { info: { program: {}, uniformSetters: {} } });
  expect(draw(frameOf([car(0, 0)]))).toHaveLength(1);
});

it('tells the shader what the headlights of each vehicle are like, lying down and standing up', async () => {
  const cars = [1, 2, 3, 4].map((id) => car(id * 8 - 20, 0, { inspectionId: id }));
  const told = cars.map((one) => headlightLook(one).told).sort();
  expect(new Set(told).size).toBeGreaterThan(1);
  const heads = (all: VisibleAgent[]) => draw(frameOf(all)).map((one) => one.heads);
  expect(heads(cars).sort()).toEqual(told);
  // One whose engine is off has none, and what is no motor vehicle keeps its lamp as it is.
  expect(heads([car(0, 0, { inspectionId: 1, dim: true })])).toEqual([OUT_HEADS]);
  expect(heads([agent(0, 0, { vehicle: 'cart', inspectionId: 1 })])).toEqual([0]);
  // From farther off both lamps are one, and that one shines.
  const lone = Array.from({ length: 200 }, (_, id) => car(0, 0, { inspectionId: id })).find(
    (one) => !headlightLook(one).lamps[0],
  )!;
  const far = frameOf([lone], { camera: { ...camera, zoom: 16.5 } });
  expect(draw(far).map((one) => one.heads)).toEqual([headlightLook(lone).toldSmall]);
  const stand = await import('./stand');
  const { tiltOf } = await import('../tilt');
  const leaning = frameOf(cars, {}, { tilt: tiltOf(30, frameOf([]).view), stand, shown: {} });
  expect(new Set(draw(leaning).map((one) => one.heads))).toEqual(new Set(told));
});

it('leaves out who is too small to see from afar, first those on foot and then parked cars', () => {
  const all = [
    car(0, 0),
    car(60, 0, { parked: true }),
    agent(0, 60, {}),
    agent(60, 60, { kind: 'dog' }),
  ];
  const left = (zoom: number) => draw(frameOf(all, { camera: { ...camera, zoom } })).length;
  expect([18, 16, 15].map(left)).toEqual([4, 2, 1]);
});

it('draws who has no plan as large as the zoom asks for, back and forth', () => {
  const trike = agent(0, 0, { kind: 'vehicle', vehicle: 'tricycle', paint: 3 });
  const wide = (zoom: number, who: VisibleAgent) =>
    draw(frameOf([who], { camera: { ...camera, zoom } }))[0]!.cols;
  for (const who of [trike, agent(0, 0, {})]) {
    const [close, far] = [wide(21, who), wide(18, who)];
    expect(close).toBeGreaterThan(far);
    expect([wide(21, who), wide(18, who)]).toEqual([close, far]);
  }
});

it('draws everyone in one go, parked ones under those that move', () => {
  const shown = draw(frameOf([car(0, 0), car(1, 1, { parked: true })]));
  expect(drawn).toHaveLength(1);
  expect(shown.map(({ flags }) => !!(flags & Flag.off))).toEqual([true, false]);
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

/** Where each instance is, in px of the ground, whatever the pan. */
const pxOf = (shown: Instance[], { box, base }: DrawingFrame): [number, number][] =>
  shown.map(({ col, row }) => [(col + base[0]!) * box[0], (row + base[1]!) * box[1]]);

it('glides by whole px, evenly along its way', () => {
  glide();
  const { box, metersPerPx } = frameOf([]);
  for (const degrees of [0, 30, 90, 200]) {
    const [cos, sin] = [Math.cos, Math.sin].map((of) => of((degrees * Math.PI) / 180)) as [number, number]; // prettier-ignore
    for (const pans of [false, true]) {
      const places = Array.from({ length: 60 }, (_, i) => {
        // A tenth of a character at a time.
        const d = i * 0.1 * box[0] * metersPerPx;
        const [lng, lat] = at(pans ? i % 3 : 0, pans ? i % 4 : 0);
        const frame = frameOf([heads(degrees, {}, cos * d, sin * d)], {
          camera: { ...camera, lng, lat },
        });
        return pxOf(draw(frame), frame)[0]!;
      });
      for (const [i, place] of places.entries())
        for (const [axis, way] of [cos, sin].entries()) {
          expect(place[axis]).toBeCloseTo(Math.round(place[axis]!), 2);
          const off = place[axis]! - places[0]![axis]! - way * i * 0.1 * box[0];
          expect(Math.abs(off), `${degrees} ${i}`).toBeLessThan(1.01);
        }
    }
  }
});

it('keeps all that belongs to a mover in place on it, whole characters apart', () => {
  glide();
  const people = [0, 1, 2].map((i) => ({ figure: 'adult', paint: i, lateral: i - 1, back: (i & 1) * 0.6, flap: 0 }) as const); // prettier-ignore
  const peddler = { id: 'a', label: '', prop: 'box-cart', parasol: 1, lamp: 0 } as const;
  for (const one of [
    { kind: 'vehicle', vehicle: 'car', people },
    { people },
    { peddler },
    { kind: 'boat', vehicle: 'rowboat' },
  ] satisfies Partial<VisibleAgent>[]) {
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const [x, y] = [i * 0.013, i * 0.021];
      const mover = agent(x, y, { inspectionId: 8500, ...one });
      const crew = agent(x + 1, y, { aboard: true, people: [{ ...people[0]!, figure: 'rower' }] });
      const frame = frameOf([mover, ...(mover.kind === 'boat' ? [crew] : [])], {}, { followed: mover }); // prettier-ignore
      const all = draw(frame);
      expect(all.length).toBeGreaterThan(3);
      const apart = all.map(({ col, row }) => [col - all[0]!.col, row - all[0]!.row]);
      for (const by of apart.flat()) expect(Math.abs(by - Math.round(by))).toBeLessThan(1e-4);
      seen.add(String(apart.map((by) => by.map(Math.round))));
    }
    expect(seen.size, JSON.stringify(one)).toBe(1);
  }
});

it('draws vehicles beside each other whole, and parts and joins them bit by bit', () => {
  glide();
  const zoom = 19.3;
  const passes = (seconds: number, apart: number) => {
    const all = [];
    for (let i = 0; i < seconds * 60; i++) {
      const time = 100 + i / 60;
      const signal = { side: 'left', on: true } as const;
      const ahead = heads(10, { inspectionId: 8601, vehicle: 'jeepney' });
      const x = -9 + 6 * (i / 60);
      const [cos, sin] = [Math.cos(Math.PI / 18), Math.sin(Math.PI / 18)];
      const by = heads(10, { inspectionId: 8602, turnSignal: signal }, x * cos + apart * sin, x * sin - apart * cos); // prettier-ignore
      const frame = frameOf([ahead, by], { camera: { ...camera, zoom } }, { time });
      const shown = draw(frame);
      all.push({ shown, places: pxOf(shown, frame) });
    }
    return all;
  };
  const near = passes(3, 2.3),
    alone = passes(3, 9);
  expect(near.some(({ shown }) => shown.some(({ hidden }) => hidden))).toBe(false);
  // Meanwhile the slower one steps aside, by a few px, and is back where it was in the end.
  const aside = near.map(({ places }, i) => places[0]!.map((at, axis) => at - alone[i]!.places[0]![axis]!)); // prettier-ignore
  expect(Math.max(...aside.map(([, y]) => y!))).toBeGreaterThan(1);
  expect(Math.max(...aside.map(([, y]) => y!))).toBeLessThan(6);
  expect(Math.max(...aside.map(([x]) => Math.abs(x!)))).toBeLessThan(2);
  for (const [i, [x, y]] of aside.entries())
    expect(Math.hypot(x! - (aside[i - 1]?.[0] ?? 0), y! - (aside[i - 1]?.[1] ?? 0))).toBeLessThan(1.5); // prettier-ignore
  expect(aside.at(-1)!.map(Math.abs)).toEqual([0, 0]);
});

it('has nobody vanish as another vehicle goes by them, seen from afar', () => {
  glide();
  for (const zoom of [18.6, 18, 17.6])
    for (const degrees of [0, 80, 100, 90]) {
      const [cos, sin] = [Math.cos, Math.sin].map((of) => of((degrees * Math.PI) / 180)) as [number, number]; // prettier-ignore
      let whole = 0;
      for (let i = 0; i < 180; i++) {
        const along = -9 + i / 10;
        const slow = heads(degrees, { inspectionId: 8621, vehicle: 'jeepney' });
        const by = heads(degrees, { inspectionId: 8622, vehicle: 'motorcycle' }, along * cos + 1.65 * sin, along * sin - 1.65 * cos); // prettier-ignore
        const shown = draw(frameOf([slow, by], { camera: { ...camera, zoom } }, { time: 300 + i / 60 })); // prettier-ignore
        whole += +(shown.length === 2 && !shown.some(({ hidden }) => hidden));
      }
      // A frame or two as they part.
      expect(whole / 180, `${zoom} ${degrees}`).toBeGreaterThan(0.92);
    }
});

it('takes all that belongs to a vehicle aside with it, and its shadow', () => {
  glide();
  const people = [{ figure: 'adult', paint: 1, lateral: 1, back: 0, flap: 0 }] as const;
  const [a, b] = [heads(0, { inspectionId: 8611, people }), heads(0, { inspectionId: 8612 }, 0.4, -1.1)]; // prettier-ignore
  const at = (...all: VisibleAgent[]) => {
    const frame = frameOf(all, { camera: { ...camera, zoom: 19.3 } }, { followed: a });
    layMoving(gl, programs, targets, frame);
    const shadows = casters.all().map(([x, y]) => [x! * frame.box[0], y! * frame.box[1]]);
    return { places: pxOf(draw(frame), frame), shadows, count: all.length };
  };
  const [alone, both] = [at(a), at(b, a)];
  const by = alone.places.map(([x, y]) => {
    const near = both.places.filter(([u, v]) => Math.abs(u - x) < 1 && v - y > 0.5 && v - y < 6);
    return Math.max(...near.map(([, v]) => v - y));
  });
  // The car, who rides along, and the brackets round it.
  expect(by).toHaveLength(4);
  expect(by[0]).toBeGreaterThan(0.9);
  for (const each of by) expect(each).toBeCloseTo(by[0]!, 1);
  expect(both.shadows.some(([x, y]) => Math.abs(x! - alone.shadows[0]![0]!) < 0.1 && Math.abs(y! - alone.shadows[0]![1]! - by[0]!) < 0.1)).toBe(true); // prettier-ignore
});

it('leaves what is parked on the characters of the ground, and whoever does not glide', () => {
  glide();
  const whole = (one: VisibleAgent) =>
    draw(frameOf([one])).every(({ col, row }) => Number.isInteger(col) && Number.isInteger(row));
  const barrier = { points: [at(-2, 0.3), at(2, 0.4)], paints: [3], layer: { cls: 1, bit: 1 } };
  expect(whole(car(0.31, 0.13, { parked: true }))).toBe(true);
  expect(whole(car(0.31, 0.13, { kind: 'person', vehicle: 'cart' }))).toBe(true);
  expect(whole(agent(0, 0, { kind: 'vehicle', line: barrier as never }))).toBe(true);
  expect([car(0.31, 0.13), agent(0.31, 0.13, {})].map(whole)).toEqual([false, false]);
  GLIDES.people = false;
  expect([car(0.31, 0.13), agent(0.31, 0.13, {})].map(whole)).toEqual([false, true]);
  GLIDES.people = true;
});

it('draws a vendor over the edge of their stall as before, whoever goes by', () => {
  const stalls = Array.from({ length: 8 }, (_, i) => {
    const vendor = {
      figure: 'adult',
      paint: 2,
      lateral: i & 1 ? 1 : -1,
      back: 0,
      flap: 0,
    } as const;
    return heads(
      i * 45,
      { kind: 'person', vehicle: 'cart', people: [vendor] },
      (i & 3) * 8 - 12,
      i < 4 ? -6 : 6,
    );
  });
  const before = draw(frameOf(stalls));
  expect(before.filter(({ flags }) => flags & Flag.whole)).toHaveLength(8);
  glide();
  expect(draw(frameOf(stalls))).toEqual(before);
  const using = vi.fn();
  const watched = new Proxy(gl, {
    get: (all, name) =>
      name === 'useProgram'
        ? using
        : name === 'drawArraysInstanced'
          ? (...args: unknown[]) => void using(args.at(-1))
          : (all as never)[name],
  });
  drawMoving(watched, programs, targets, frameOf([...stalls, agent(0, 0, {}), car(6, 0)]));
  const calls = using.mock.calls.flat() as unknown[];
  // Those who walk clear the ground before the stalls and their vendors go on it, vehicles after.
  expect(calls.filter((call, i) => call === 'glide' || calls[i - 1] === 'glide')).toEqual([
    'glide',
    1,
    'glide',
    1,
  ]);
  expect(calls.slice(calls.indexOf('glide') + 3, calls.lastIndexOf('glide'))).toEqual([
    before.length,
  ]);
});

it('prints over the map only those that glide, once their program has linked', () => {
  const calls = vi.fn();
  const counting = new Proxy(gl, {
    get: (all, name) =>
      name === 'drawArraysInstanced'
        ? (...args: unknown[]) => void calls(args.at(-1))
        : (all as never)[name],
  });
  const passer = agent(0, 6, {});
  let frame = frameOf([car(0, 0), passer, car(9, 0, { parked: true })]);
  const print = (over: boolean) => {
    drawMoving(counting, programs, targets, frame);
    calls.mockClear();
    vi.mocked(setChangedUniforms).mockClear();
    printMoving(counting, programs, frame, { u_paper: 'given' }, over);
    return calls.mock.calls;
  };
  const given = () => vi.mocked(setChangedUniforms).mock.calls.map(([, values]) => values);
  expect(print(false)).toEqual([]);
  expect(print(true)).toEqual([]);
  glide();
  // Whoever is on foot stays under the map's names, and vehicles go over them.
  expect(print(false)).toEqual([[1]]);
  expect(given()).toMatchObject([{ u_clears: false, u_paper: 'given', u_over: false }]);
  // One that is parked is among the ground's characters, and is printed once more for the names' sake.
  expect(print(true)).toEqual([[1], [1]]);
  expect(given()).toMatchObject([
    { u_clears: false, u_paper: 'given', u_over: true, u_stands: true },
    { u_over: true, u_stands: false },
  ]);
  // Those on foot at something that happens in the street go over them too, whoever comes first.
  const there = agent(0, 9, { stays: true, inspectionId: 5 });
  for (const all of [
    [there, passer],
    [passer, there],
  ]) {
    frame = frameOf([car(0, 0), ...all]);
    expect(print(false)).toEqual([[1]]);
    expect(print(true)).toEqual([[1], [1]]);
  }
});

/** A vehicle that heads so many degrees clockwise from facing right. */
const heads = (degrees: number, over: Partial<VisibleAgent> = {}, x = 0, y = 0) => {
  const [cos, sin] = [Math.cos, Math.sin].map((of) => of((degrees * Math.PI) / 180));
  return car(x, y, { ahead: at(x + cos!, y + sin!), side: at(x - sin!, y + cos!), ...over });
};
/** Which drawing it takes: where on the sheet that is. */
const look = (one: VisibleAgent, zoom = 21) => {
  const [{ col, row }] = draw(frameOf([one], { camera: { ...camera, zoom } })) as [Instance];
  expect([col, row].every(Number.isInteger)).toBe(true);
  return stampsAt.join();
};

it('turns two wheels and tricycles in 16 steps and a car in 32, each to the nearest', () => {
  for (const [vehicle, ways, zoom] of [
    ['motorcycle', 16, 21],
    ['bicycle', 16, 21],
    ['tricycle', 16, 21],
    ['tricycle', 16, 20],
    ['carabao', 8, 21],
    ['car', 32, 21],
    ['car', 32, 20],
    ['car', 16, 19.5],
  ] as const) {
    const step = 360 / ways;
    const steps = Array.from({ length: ways }, (_, way) =>
      [-0.45, 0, 0.45].map((off) => look(heads((way + off) * step, { vehicle }), zoom)),
    );
    for (const same of steps) expect(new Set(same).size, vehicle).toBe(1);
    expect(new Set(steps.flat()).size, `${vehicle} ${zoom}`).toBe(ways);
  }
});

it('keeps the heading it was drawn with until it has clearly turned, then goes on step by step', () => {
  for (const [vehicle, ways] of [
    ['car', 32],
    ['tricycle', 16],
    ['bus', 64],
  ] as const) {
    const step = 360 / ways;
    const one = { vehicle, inspectionId: 8100 + ways };
    const nearest = Array.from({ length: ways }, (_, way) => look(heads(way * step, one)));
    const wayAt = (turned: number) => nearest.indexOf(look(heads(turned * step, one)));
    expect([0, 0.45, 0.55, 0.45, 0.6].map(wayAt)).toEqual([0, 0, 0, 0, 0]);
    expect([0.7, 0.55, 0.45, 0.4].map(wayAt)).toEqual([1, 1, 1, 1]);
    expect(wayAt(0.3)).toBe(0);
    // All the way round and back, across where the turn starts over.
    for (const way of [1, -1]) {
      const seen = [0];
      for (let turned = 0; turned <= ways; turned += 0.1) {
        const drawn = wayAt(way * turned);
        const off = drawn - way * turned;
        expect(Math.abs(off - Math.round(off / ways) * ways)).toBeLessThan(0.66);
        if (drawn !== seen.at(-1)) seen.push(drawn);
      }
      const round = Array.from({ length: ways + 1 }, (_, i) => (way * i + ways) % ways);
      expect(seen, vehicle).toEqual(round);
    }
  }
});

it('takes the nearest heading of whoever comes back, at another zoom, and has no id', () => {
  const step = 360 / 32;
  const held = { inspectionId: 8200 };
  const [next, first] = [step, 0].map((degrees) => look(heads(degrees, held)));
  const turned = heads(0.6 * step, held);
  expect(look(turned)).toBe(first);
  // Followed, it is laid out twice.
  draw(frameOf([turned], {}, { followed: turned }));
  expect(look(turned)).toBe(first);
  expect(look(heads(0.6 * step))).toBe(look(heads(step)));
  // The cars of a train all have the same one.
  const train = { kind: 'train', inspectionId: 8201 } as const;
  look(heads(0, train));
  expect(look(heads(0.6 * step, train))).toBe(look(heads(step, train)));
  // A few frames without it change nothing, and many do.
  for (let i = 0; i < 5; i++) draw(frameOf([]));
  expect(look(turned)).toBe(first);
  for (let i = 0; i < 40; i++) draw(frameOf([]));
  expect(look(turned)).toBe(next);
  // From 32 steps to 16 and back: nearest to each again.
  look(heads(0, held));
  look(turned);
  const smaller = look(turned, 19.5);
  expect(look(turned)).toBe(next);
  expect(look(heads(0, held), 19.5)).toBe(smaller);
});

it('leaves out whoever is off the screen', () => {
  expect(draw(frameOf([car(0, 0), car(400, 0), car(0, -300)]))).toHaveLength(1);
});

it('draws people after vehicles, always in the same order', () => {
  const people = [4, -4, 8].map((y) => agent(0, y, {}));
  const shown = draw(frameOf([...people, car(0, 0)]));
  expect(shown.map(({ flags }) => !!(flags & Flag.whole))).toEqual([false, true, true, true]);
  const rows = shown.slice(1).map(({ row }) => row);
  expect(rows).toEqual([...rows].sort((a, b) => a - b));
});

it('hides whoever has their middle under a vehicle, and draws it over those at its edge', () => {
  const people = (y: number) => {
    const shown = draw(frameOf([agent(0, y, {}), car(0, 0)]));
    return [
      shown.filter(({ flags }) => flags & Flag.whole).length,
      shown.filter(({ flags }) => flags & CellBit.vehicle).length,
    ];
  };
  expect(people(0)).toEqual([0, 1]);
  expect(people(4)).toEqual([1, 1]);
  // Half a character past its side: the car once more over them, without its margin.
  const edge = draw(frameOf([agent(0, 1.25, {}), car(0, 0)]));
  expect(edge.map(({ flags }) => !!(flags & Flag.bare))).toEqual([false, false, true]);
  expect(edge[2]).toMatchObject({ col: edge[0]!.col, row: edge[0]!.row, cols: edge[0]!.cols });
});

it('has whoever is at the rescue boat over it', () => {
  const boat = car(0, 0, { vehicle: 'rescueboat', rescue: { seats: [], stroke: 0 } });
  // In the middle of it, and at its side.
  for (const y of [0, 1]) {
    const shown = draw(frameOf([agent(0, y, {}), boat]));
    expect(shown.length).toBeGreaterThan(3);
    expect(shown.at(-1)!.flags & Flag.whole).toBeTruthy();
    expect(shown.filter(({ flags }) => flags & Flag.whole)).toHaveLength(1);
  }
});

it('has whoever pushes a car lean over it', () => {
  for (const glides of [false, true]) {
    if (glides) glide();
    const [first, last] = draw(frameOf([agent(0, 0, { work: 'push' }), car(0, 0)]));
    expect(first!.flags & Flag.whole).toBeFalsy();
    expect(last!.flags & Flag.whole).toBeTruthy();
  }
});

it('turns people the way they walk', () => {
  const size = (x: number, y: number) => {
    draw(frameOf([agent(0, 0, { ahead: at(x, y) })]));
    return stamps.at(-1)!;
  };
  const heads = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1]].map(([x, y]) => size(x!, y!)); // prettier-ignore
  expect(new Set(heads).size).toBe(heads.length);
});

it('keeps the drawing of a car that swings out to pass, but not of one that turns', () => {
  const looks = (street: number, by: (seconds: number) => number, id: number) =>
    Array.from({ length: 240 }, (_, i) => {
      const [seconds, one] = [i / 60, heads(street + by(i / 60), { inspectionId: id })];
      const frame = frameOf([one], { camera: { ...camera, zoom: 19.3 } }, { time: 200 + seconds });
      draw(frame);
      return stampsAt.join();
    });
  // Out and back again within a second each, from 1 s on.
  const swerve = (seconds: number) =>
    -17 * Math.max(0, Math.sin(Math.PI * (seconds - 1))) * +(seconds < 2) +
    17 * Math.max(0, Math.sin(Math.PI * (seconds - 2.5))) * +(seconds >= 2.5 && seconds < 3.5);
  for (const [i, street] of [0, 5, 45, 85].entries())
    expect(new Set(looks(street, swerve, 8700 + i)).size, `${street}`).toBe(1);
  // Round a corner it takes them one after the other, and is as the new street right after.
  const turned = looks(0, (seconds) => 90 * Math.min(1, Math.max(0, (seconds - 1) / 1.5)), 8710);
  const straight = looks(90, () => 0, 8711)[0];
  expect(new Set(turned).size).toBe(5);
  expect(turned.indexOf(straight!) / 60).toBeLessThan(2.6);
  // Where the street itself bends a little, it is soon drawn that way.
  const bent = looks(0, (seconds) => (seconds > 1 ? 18 : 0), 8712);
  expect(new Set(bent).size).toBe(2);
  expect(bent.indexOf(bent.at(-1)!) / 60).toBeCloseTo(2.8, 0);
});

it('hides people under trees whoever draws the crowns, and under roofs', () => {
  for (const crowned of [true, false]) {
    draw(frameOf([agent(0, 0, {})], {}, { crowned }));
    const uniforms = vi.mocked(setChangedUniforms).mock.lastCall![1];
    // The cells always have the crowns, whether or not they are on the screen.
    expect(uniforms.u_crowns).toBe(targets.sub.classTex);
    expect(uniforms.u_subAttr).toBe((crowned ? targets.sub : targets.subBase).attrTex);
    const bits = uniforms.u_bits as Int32Array;
    for (const cls of ['tree', 'tree_crown', 'trees']) expect(bits[classId(cls)]).toBe(COVER);
    for (const cls of ['building', 'building_part']) expect(bits[classId(cls)]! & COVER).toBe(COVER); // prettier-ignore
    expect(bits[classId('path')]! & COVER).toBe(0);
  }
  // Nobody shows there: neither whoever stands under them nor any character of who stands beside.
  expect(agentVertex).toMatch(/gone = .*covered\(stands, v_flags\)/);
  expect(shownGlsl).toMatch(/shaded\(at - e\) \|\| shaded\(at \+ e\)/);
  expect(shadeVertex).toMatch(/gone = .*covered\(/);
  expect(agentFragment()).toMatch(/if \(shaded\(at\) \|\| .*roofed\(/);
});

it('leaves out whoever is nearly hidden by those in front', () => {
  expect(draw(frameOf([agent(0, 0, {}), agent(0.05, 0.05, {})]))).toHaveLength(1);
  expect(draw(frameOf([agent(0, 0, {}), agent(0, 3, {})]))).toHaveLength(2);
});

/** Bays side by side along an aisle that runs `turn` degrees, with a car in each that is `taken`. */
const BAYS = 17;
const lotOf = (turn: number, taken: (bay: number) => boolean = () => true) =>
  Array.from({ length: BAYS }, (_, bay) => {
    const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
    const [x, y] = [(bay - BAYS / 2) * 2.6 * cos, (bay - BAYS / 2) * 2.6 * sin];
    return car(x, y, {
      parked: true,
      // Whoever came first is anywhere in the row.
      inspectionId: 1 + ((bay * 7) % BAYS),
      ahead: at(x - sin, y + cos),
      side: at(x - cos, y - sin),
    });
  }).filter((_, bay) => taken(bay));
/** Whose character is where once all are drawn, each by its place; `''`, ground that is kept clear. */
const pictureOf = (all: readonly Instance[]) => {
  const picture = new Map<string, string>();
  for (const { col, row, cols, flags, stamp } of all)
    stamp.forEach((role, i) => {
      if (!(i & 1) || role === Role.none || (role === Role.clear && flags & Flag.bare)) return;
      const place = `${col + ((i >> 1) % cols)} ${row + Math.floor((i >> 1) / cols)}`;
      picture.set(place, role === Role.clear ? '' : `${col} ${row}`);
    });
  return picture;
};
const LOTS = [0, 30, 45, 90].flatMap((turn) =>
  [18.5, 19, 19.5, 20, 21].map((zoom) => [turn, zoom] as const),
);

it.each(LOTS)('draws every car of a full lot, %d° at z%d', (turn, zoom) => {
  for (const dpr of [1, 2]) {
    const wide = { dpr, width: 1600 * dpr, height: 1600 * dpr };
    const all = draw(frameOf(lotOf(turn), { ...wide, camera: { ...camera, zoom } }));
    const seen = new Map<string, number>();
    for (const who of pictureOf(all).values()) seen.set(who, (seen.get(who) ?? 0) + 1);
    seen.delete('');
    expect(seen.size).toBe(BAYS);
    // The margin of one takes nothing from the next, and hardly do the corners of one that is turned.
    const own = all[0]!.stamp.filter((role, i) => i & 1 && role > Role.clear).length;
    for (const left of seen.values()) expect(left / own).toBeGreaterThanOrEqual(0.5);
  }
});

it.each(LOTS)('leaves the empty bay of a lot empty, %d° at z%d', (turn, zoom) => {
  const pictured = (taken: (bay: number) => boolean) => {
    const wide = { width: 1600, height: 1600 };
    return pictureOf(draw(frameOf(lotOf(turn, taken), { ...wide, camera: { ...camera, zoom } })));
  };
  for (const gone of [3, 8, 13]) {
    const others = pictured((bay) => bay !== gone);
    // Of the characters that a car would have there, others have none, or a corner.
    const own = [...pictured((bay) => bay === gone)].filter(([, who]) => who);
    const free = own.filter(([place]) => !others.get(place));
    expect(free.length / own.length).toBeGreaterThanOrEqual(turn % 90 ? 0.5 : 1);
  }
});

it('clears the ground round the cars of a lot, and never what is right beside them', () => {
  // Far enough apart each is drawn once, with its margin.
  const wide = { width: 1600, height: 1600 };
  const apart = draw(
    frameOf(
      lotOf(0, (bay) => bay % 2 === 0),
      wide,
    ),
  );
  expect(apart).toHaveLength(Math.ceil(BAYS / 2));
  expect(apart.some(({ flags }) => flags & Flag.bare)).toBe(false);
  const lot = frameOf(lotOf(0), { ...wide, camera: { ...camera, zoom: 19 } });
  const [first, ...rest] = draw(lot).map(({ flags }) => !!(flags & Flag.bare));
  // All the margins come first, and then once more those who lost something to them.
  expect(first).toBe(false);
  expect(rest.lastIndexOf(false)).toBeLessThan(rest.indexOf(true));
  // Whoever drives by is over all of them.
  const drives = draw({ ...lot, agents: [...lot.agents, car(3, 0)] }).at(-1)!;
  expect(drives.flags & (Flag.off | Flag.bare)).toBe(0);
});

it('spreads the drawings a zoom asks for over frames, and stays at rest once they are made', () => {
  const street = Array.from({ length: 200 }, (_, i) => {
    const turn = (i / 200) * 2 * Math.PI;
    const [x, y] = [((i % 20) - 10) * 6, Math.floor(i / 20) * 4 - 20];
    return car(x, y, {
      ahead: at(x + Math.cos(turn), y + Math.sin(turn)),
      vehicle: (['car', 'jeepney', 'bus', 'truck'] as const)[i % 4],
    });
  });
  const wide = { width: 2200, height: 1900 };
  const settle = (zoom: number) => {
    let frames = 0;
    do {
      programs.waiting = false;
      draw(frameOf(street, { ...wide, camera: { ...camera, zoom } }));
      frames++;
    } while (programs.waiting && frames < 100);
    return frames;
  };
  expect(settle(21)).toBeGreaterThan(1);
  expect(settle(21)).toBe(1);
  const made = drawn[0]!.length;
  // A step of the zoom keeps showing them all, at the size they had.
  programs.waiting = false;
  draw(frameOf(street, { ...wide, camera: { ...camera, zoom: 20.8 } }));
  expect(programs.waiting).toBe(true);
  expect(drawn[0]!.length).toBeGreaterThanOrEqual(made);
  expect(settle(20.8)).toBeLessThan(100);
});

it('lights the lamps of what drives, and none of what is parked', () => {
  const signal = { turnSignal: { side: 'left', on: true } } as const;
  const [drives, parked] = [car(0, 0, signal), car(0, 0, { ...signal, parked: true })].map(
    (one) => draw(frameOf([one]))[0]!.flags,
  );
  expect(drives! & (Flag.left | Flag.off)).toBe(Flag.left);
  expect(parked! & (Flag.left | Flag.off)).toBe(Flag.off);
});

it('has its lamps on by the daylight that lamps go by, and in fog', () => {
  const given = (weather: object, daylight = 1) => {
    draw(frameOf([car(0, 0)], {}, { daylight, weather: { rain: 0, wind: null, ...weather } }));
    return vi.mocked(setChangedUniforms).mock.lastCall![1];
  };
  expect(given({})).toMatchObject({ u_lampDay: 1, u_haze: 0 });
  // Under a storm at noon.
  expect(given({ lampDay: 0.3 })).toMatchObject({ u_daylight: 1, u_lampDay: 0.3 });
  expect(given({ fogLies: { amount: 0.6 } }).u_haze).toBe(1);
  expect(given({ fogLies: { amount: 0.04 } }).u_haze).toBe(0);
});

it('knows where a little cloud rains, for the lamps of who drives there', () => {
  const given = (weather: Partial<DrawingFrame['weather']>) => {
    draw(frameOf([car(0, 0)], {}, { weather: { rain: 0, wind: null, ...weather } }));
    return vi.mocked(setChangedUniforms).mock.lastCall![1];
  };
  expect(given({})).toMatchObject({ u_rain: 0, u_showerCount: 0 });
  const wet = given({ bursts: [{ id: 1, at: at(0, 0), radiusM: 6, rain: 1, wet: 1 }] });
  expect(wet).toMatchObject({ u_showerCount: 1 });
  // In the middle of the view, in canvas px.
  const [x, y, reach, rain] = wet.u_showers as number[];
  expect([Math.round(x!), Math.round(y!), rain]).toEqual([450, 350, 1]);
  expect(reach).toBeCloseTo(6 / metersPerCssPx(camera));
  expect(wet.u_rain).toBeGreaterThan(0);
});

it('flashes both sides of a parked car while its alarm goes', () => {
  const sides = [true, false].map((on) => {
    const alarm = car(0, 0, { parked: true, lamps: { kind: 'hazard', on } });
    return draw(frameOf([alarm])).at(-1)!.flags & (Flag.left | Flag.right | Flag.off);
  });
  expect(sides).toEqual([Flag.left | Flag.right | Flag.off, Flag.off]);
});

it('keeps a parked car and its neighbors where they are while its alarm blinks', () => {
  for (const vehicle of ['car', 'tricycle'] as const)
    for (const zoom of [18.5, 19, 19.5, 20, 21]) {
      const [off, on] = [false, true].map((on) => {
        const row = Array.from({ length: 12 }, (_, i) =>
          car((i - 6) * 2.5, 0, {
            vehicle,
            parked: true,
            inspectionId: i,
            ahead: at((i - 6) * 2.5, 1),
            side: at((i - 6) * 2.5 - 1, 0),
            ...(i === 0 && { lamps: { kind: 'hazard', on } }),
          }),
        );
        return draw(frameOf(row, { camera: { ...camera, zoom } }));
      });
      expect(on!.slice(0, -1)).toEqual(off);
      // Its lamps come on around it, over the others and without clearing anything of them.
      const [{ col, row, cols, rows }, lamps] = [off![0]!, on!.at(-1)!];
      const wider = lamps.cols - cols;
      expect(lamps.flags & Flag.bare).toBe(Flag.bare);
      expect([lamps.col, lamps.row]).toEqual([col - wider / 2, row - wider / 2]);
      expect(lamps.rows - rows).toBe(wider);
    }
});

it('keeps whoever stands beside a damaged car there while its hazard lamps blink', () => {
  const crash = { end: 'tail', since: 9, steam: 0 } as const;
  for (const zoom of [19, 19.4, 19.8])
    for (let x = -3; x <= 3; x += 0.2) {
      const [off, on] = [false, true].map((on) => {
        const lamps = { kind: 'hazard', on } as const;
        const them = [car(0, 0, { wreck: crash, lamps }), agent(x, 1.4, { kind: 'person' })];
        return draw(frameOf(them, { camera: { ...camera, zoom } })).filter(({ flags }) => flags & Flag.whole).length; // prettier-ignore
      });
      expect(on).toBe(off);
    }
});

it('shows both drivers beside their cars, also in the steam and right next to each other', () => {
  glide();
  const crash = (end: 'tail' | 'nose') => ({ end, since: 9, steam: 1 });
  for (const zoom of [18.6, 19, 19.4, 20])
    for (let x = -4; x <= 3; x += 0.2) {
      const them = [
        car(2.2, 0, { wreck: crash('tail'), inspectionId: 1 }),
        car(-2.2, 0, { wreck: crash('nose'), inspectionId: 2 }),
        ...[x, x + 2.4].map((x, i) => agent(x, 1.5, { stays: true, inspectionId: 3 + i })),
      ];
      const people = draw(frameOf(them, { camera: { ...camera, zoom } }, { time: 5 })).filter(({ flags }) => flags & Flag.whole && !(flags & CellBit.vehicle)); // prettier-ignore
      expect(people.length, `${zoom} ${x.toFixed(1)}`).toBe(2);
      // Where they are more than one character, a vehicle may be in front of some of them.
      if (zoom <= 19) expect(people.some(({ hidden }) => hidden)).toBe(false);
    }
});

it('takes nothing off the cars it squeezes in between as it turns into a bay', () => {
  glide();
  for (const [i, [turn, zoom]] of LOTS.entries()) {
    const whom = { ...lotOf(turn)[8]!, parked: undefined, inspectionId: 100 + i };
    const parks = { ...whom, parking: 'backs' } as const;
    const margin = (agents: VisibleAgent[]) => {
      const wide = { width: 1600, height: 1600 };
      const all = draw(frameOf(agents, { ...wide, camera: { ...camera, zoom } }));
      return !(all.find(({ flags }) => !(flags & Flag.off))!.flags & Flag.bare);
    };
    // With room on both sides it clears the ground round it, as it does out in the street.
    expect(margin([parks])).toBe(true);
    expect(margin([...lotOf(turn, (bay) => Math.abs(bay - 8) > 4), parks])).toBe(true);
    // An aisle that runs down the screen has a row of ground between some of them, even at this size.
    if (zoom === 19 && turn < 90) {
      expect(margin([...lotOf(turn, (bay) => bay !== 8), parks])).toBe(false);
      // It stays so to the end of its turn, or the ground would come and go as it blinks.
      expect([parks, whom, parks].map((one) => margin([one]))).toEqual([false, true, true]);
    }
  }
});

it('keeps the brackets round whom the camera follows into a bay', () => {
  const parked = lotOf(0)[8]!;
  const width = (one: VisibleAgent) => {
    const all = draw(frameOf([...lotOf(0, (bay) => bay !== 8), one], {}, { followed: one }));
    const [left, right] = all.filter(({ colors }) => colors[0] === 0xffd35c);
    return right!.col - left!.col;
  };
  expect(Math.abs(width(parked) - width({ ...parked, parked: undefined }))).toBeLessThan(1.01);
});

/** One vehicle's own drawing, as text, at a zoom where nothing drew it before. */
const drawingOf = (over: Partial<VisibleAgent>, zoom = camera.zoom) => {
  programs.optional!.set('agents', { info: { program: {}, uniformSetters: {} } });
  stamps.length = 0;
  draw(frameOf([car(0, 0, over)], { camera: { ...camera, zoom } }));
  return stamps.at(-1);
};

it('shows that it brakes, and which way it turns, from far and near', () => {
  const turn = { turnSignal: { side: 'left', on: true } } as const;
  for (const vehicle of ['car', 'jeepney', 'bus', 'truck', 'tricycle', 'motorcycle'] as const)
    for (const zoom of [18.5, 19.5, 21]) {
      const looks = [
        {},
        turn,
        { lamps: { kind: 'hazard', on: true } },
        { lamps: { kind: 'brake' } },
        { lamps: { kind: 'reverse' } },
      ] as const;
      expect(new Set(looks.map((look) => drawingOf({ vehicle, ...look }, zoom))).size).toBe(5);
    }
  // One that is a single character has no rear.
  const bodyOf = (stamp = '') => stamp.split(',').filter((role, i, all) => i & 1 && +role > Role.clear && +all[i - 1]!); // prettier-ignore
  expect(bodyOf(drawingOf({ lamps: { kind: 'reverse' } }, 17))).toEqual(bodyOf(drawingOf({}, 17)));
  // From afar there is room for its brakes alone, whichever way it turns.
  const [brake] = [{ lamps: { kind: 'brake' } }] as const;
  for (const vehicle of ['car', 'motorcycle'] as const)
    expect(drawingOf({ vehicle, ...turn, ...brake }, 18)).toBe(
      drawingOf({ vehicle, ...brake }, 18),
    );
});

it('blinks its headlights far and near, whatever else is lit, but not while it is parked', () => {
  for (const vehicle of ['car', 'jeepney', 'bus', 'truck', 'tricycle', 'motorcycle'] as const)
    for (const zoom of [18.5, 19.5, 21]) {
      const look = (over: Partial<VisibleAgent>) => drawingOf({ vehicle, ...over }, zoom);
      expect(look({ flash: 0.1 })).not.toBe(look({}));
      expect(look({ flash: 0.3 })).toBe(look({}));
      expect(look({ flash: 0.1, parked: true })).toBe(look({ parked: true }));
      const turn = { turnSignal: { side: 'left', on: true } } as const;
      expect(look({ flash: 0.1, ...turn })).not.toBe(look(turn));
    }
});

it('throws up a drop or two in the wet on a plain screen, and none while the clock stands', () => {
  const drops = (time: number, speed?: number) =>
    draw(frameOf([car(0, 0, { speed })], {}, { time })).length - 1;
  const seen = Array.from({ length: 20 }, (_, i) => drops(100 + i / 10, 8));
  expect(Math.max(...seen)).toBeLessThanOrEqual(4);
  expect(new Set(seen).size).toBeGreaterThan(1);
  expect([drops(0, 8), drops(100)]).toEqual([0, 0]);
});

it('leaves what a wheel throws up on the characters of the ground, under everybody', () => {
  glide();
  const wet = { rain: 1, wet: 1, wind: null, waterFeatures: true };
  const more = { weather: wet, lighting: { u_meterOrigin: [0, 0], u_meterStep: [0.5, 0.8] } };
  const street = (time: number, over: Partial<VisibleAgent> = {}) => {
    const mover = car(((time % 100) - 1) * 9, 0.13, { inspectionId: 8600, speed: 9, ...over });
    const frame = { ...more, time } as unknown as Partial<DrawingFrame>;
    return draw(frameOf([mover], {}, frame));
  };
  let shown: Instance[] = [];
  for (let i = 0; i <= 20; i++) shown = street(100 + i / 20);
  const [drops, body] = [shown.slice(0, -1), shown.at(-1)!];
  expect(drops.length).toBeGreaterThan(20);
  for (const { col, row, flags } of drops) {
    expect([col, row].map(Number.isInteger)).toEqual([true, true]);
    expect(flags & Flag.bare).toBeTruthy();
    // Behind it, and none has gone to its other end.
    expect(col).toBeLessThan(body.col + body.cols / 2);
  }
  expect(body.flags & Flag.bare).toBe(0);
  // Without a clock nothing is thrown up, nor by whoever is slow.
  expect(street(0)).toHaveLength(1);
  for (let i = 0; i <= 20; i++) shown = street(200 + i / 20, { speed: undefined as never });
  expect(shown).toHaveLength(1);
});

describe('in the flood', () => {
  const deep = (depth: number, time = 100) => ({ time, flooded: () => depth });
  const beside = (who: VisibleAgent, depth: number, time = 100, zoom = 21) =>
    draw(frameOf([who], { camera: { ...camera, zoom } }, deep(depth, time)));

  /** After three seconds of going east at `speed`, m/s. */
  const going = (
    depth: number | ((lng: number, lat: number) => number),
    speed: number,
    ...[zoom, time = 100, many = 1]: (number | undefined)[]
  ) => {
    let seen: ReturnType<typeof draw> = [];
    for (let i = 0; i <= 30; i++) {
      const cars = Array.from(
        { length: many },
        (_, k) =>
        car((i / 10 - 3) * speed + (k % 20) * 1.5, Math.floor(k / 20) * 2, { speed, inspectionId: k + 1 }), // prettier-ignore
      );
      const now = time && time + i / 10;
      seen = draw(frameOf(cars, zoom ? { camera: { ...camera, zoom } } : {}, { time: now, flooded: typeof depth === 'number' ? () => depth : depth })); // prettier-ignore
    }
    return seen;
  };

  it('leaves a wake instead of spray, the longer the faster, and none while the clock stands', () => {
    // It heads right: what is behind it is to the left.
    const behind = (depth: number, speed: number) => {
      const seen = going(depth, speed, 21);
      const cols = seen.map(({ col }) => col);
      return Math.max(...cols) - Math.min(...cols);
    };
    expect(behind(0.2, 3)).toBeGreaterThan(behind(0.2, 1) + 3);
    expect(behind(0.2, 1)).toBeGreaterThan(2);
    // Only a wet street, and a map that keeps still.
    expect(beside(car(0, 0, { speed: 8 }), 0.03).length).toBeLessThanOrEqual(5);
    expect(going(0.3, 2, 21, 0)).toHaveLength(1);
    // Whoever stands in it pushes nothing.
    expect(going(0.06, 0, 21)).toHaveLength(1);
  });

  it('has the wake under whoever is there', () => {
    // Of two that are drawn one after the other, neither has the wake of the other over it.
    const seen = going(0.3, 2, 21, 100, 2);
    const first = seen.findIndex(({ cols }) => cols > 3);
    expect(first).toBeGreaterThan(12);
    expect(seen.slice(first).every(({ cols }) => cols > 3)).toBe(true);
  });

  it('sends the wake up no dry ground, and over a kerb only where that is under water', () => {
    const sides = (north: number, south: number) => {
      const off = (lat: number) => (lat - camera.lat) * 111_320;
      const seen = going((_, lat) => (off(lat) > 1 ? north : off(lat) < -1 ? south : 0.3), 2, 21);
      const middle = seen.find(({ cols }) => cols > 3)!;
      const crests = seen.filter(({ cols }) => cols <= 3);
      const down = ({ row, rows }: (typeof seen)[number]) => row + rows / 2;
      return [-1, 1].map((side) => crests.filter((one) => (down(one) - down(middle)) * side > 1.5));
    };
    const [dry, wet] = sides(0, 0.3);
    expect(dry!.length).toBe(0);
    expect(wet!.length).toBeGreaterThan(2);
    const beyond = (marks: typeof dry) => marks!.some(({ flags }) => flags & CellBit.person);
    expect(sides(0.3, 0.1).map(beyond)).toEqual([true, false]);
  });

  it('shines amber round a car while its hazard lamps are on', () => {
    const marks = (on: boolean, depth: number, zoom?: number) =>
      beside(car(0, 0, { speed: 0, lamps: { kind: 'hazard', on } }), depth, 100, zoom).length - 1;
    expect(marks(true, 0.2) - marks(false, 0.2)).toBeGreaterThan(5);
    expect([marks(false, 0), marks(true, 0)]).toEqual([0, 0]);
    expect(marks(true, 0.2, 18)).toBe(0);
  });

  it('has hardly anything round what is only a character or two, and an end to it all', () => {
    const marks = (zoom: number) => going(0.3, 3, zoom).length - 1;
    expect(marks(20)).toBeGreaterThan(8);
    expect(marks(18.5)).toBeLessThanOrEqual(4);
    expect(marks(17)).toBe(0);
    // Each has a wave ahead of it as well.
    expect(going(0.3, 3, undefined, 100, 200).length).toBeLessThanOrEqual(200 * 5 + WADING.most);
  });

  it('opens rings round the legs of whoever walks through it, under umbrellas as well', () => {
    const look = { paint: 3, lateral: 0, back: 0, flap: 1 } as const;
    const wet = { figure: 'umbrella', canopy: { figure: 'adult', paint: 2, open: 1 }, ...look };
    for (const people of [[{ figure: 'adult', ...look }], [wet]] as VisibleAgent['people'][]) {
      const who = agent(0, 0, { people: people!, drawSeed: 40 });
      const steps = (depth: number, over: Partial<VisibleAgent> = {}) => {
        const at = (flap: number) => ({ ...who, ...over, people: people!.map((one) => ({ ...one, flap })) }); // prettier-ignore
        beside(at(2), depth);
        beside(at(1), depth, 100.1);
        return beside(at(1), depth, 100.2).length;
      };
      expect(steps(0.3)).toBeGreaterThan(1);
      // A sidewalk is higher than its street, unless the simulation says that they are in it.
      expect(steps(0.1)).toBe(1);
      expect(steps(0.1, { speed: 0.6 })).toBeGreaterThan(1);
    }
  });

  it('opens rings under the rescue boat, not over it', () => {
    const boat = car(0, 0, { vehicle: 'rescueboat', rescue: { seats: [], stroke: 0 }, speed: 0 });
    const climbs = agent(0, 0.5, { drawSeed: 40 });
    // The hull is the one with a margin that is wider than anybody.
    const hull = (shown: Instance[]) => shown.findIndex(({ cols }) => cols > 9);
    // What lies under it, and what is over it, for as long as a ring takes to come.
    const seen = (depth: number) =>
      Array.from({ length: 50 }, (_, i) => {
        const shown = draw(frameOf([climbs, boat], {}, deep(depth, 100 + i / 10)));
        return [hull(shown), shown.length - hull(shown)] as const;
      });
    const [dry, wet] = [seen(0), seen(0.3)];
    expect(wet.map(([, over]) => over)).toEqual(dry.map(([, over]) => over));
    const rings = wet.map(([under], i) => under - dry[i]![0]);
    expect(Math.max(...rings)).toBeGreaterThan(3);
  });

  it('keeps the brackets of whom the camera follows as close as on dry ground', () => {
    const followed = car(0, 0, { speed: 3 });
    const at = (depth: number) =>
      draw(frameOf([followed], {}, { ...deep(depth), followed }))
        .slice(-2)
        .map(({ col }) => col);
    expect(at(0.4)).toEqual(at(0));
  });
});

it('has a locomotive smoke, the way the wind blows', () => {
  const train = car(0, 0, { kind: 'train', vehicle: 'locomotive', speed: 0 });
  const plume = (time: number, dir: [number, number]) => {
    const weather = { rain: 0, wind: { dir, strength: 1 } } as unknown as DrawingFrame['weather'];
    const rows = draw(frameOf([train], {}, { time, weather })).slice(1).map(({ row }) => row); // prettier-ignore
    return [rows.length, rows.reduce((sum, row) => sum + row, 0) / rows.length] as const;
  };
  const [up, down] = [plume(100, [0, -1]), plume(100, [0, 1])];
  expect(up[0]).toBeGreaterThan(5);
  expect(up[1]).toBeLessThan(down[1]);
  expect(plume(0, [0, 1])[0]).toBe(0);
});

it('swings the boom of a line truck over everybody but the birds, with sparks while they work', () => {
  const truck = (boom?: VisibleAgent['boom']) =>
    car(0, 0, { vehicle: 'linetruck', inspectionId: 5, ...(boom && { boom }) });
  const times = Array.from({ length: 20 }, (_, i) => 50 + i / 10);
  const most = (boom: VisibleAgent['boom'], time?: number) =>
    Math.max(...(time === undefined ? times : [time]).map((at) => draw(frameOf([truck(boom)], {}, { time: at })).length)); // prettier-ignore
  const to = at(7, 3);
  const [folded, out, works] = [most(undefined), most({ to, works: false }), most({ to, works: true })]; // prettier-ignore
  expect(folded).toBe(1);
  expect(out).toBeGreaterThan(8);
  expect(works).toBeGreaterThan(out);
  // None while the clock stands.
  expect(most({ to, works: true }, 0)).toBe(out);
  // Its light is on as it comes, and its cones stand there without the boom too.
  const cones = [[], [true, false], [true, true]].map((cones) => draw(frameOf([{ ...truck(), cones }])).length); // prettier-ignore
  expect(cones).toEqual([2, 3, 4]);

  // One that drives by goes under the arm and the basket, which come last.
  const shown = draw(frameOf([truck({ to, works: false }), car(4, 2)]));
  const basket = shown.at(-1)!;
  expect(basket.cols).toBeGreaterThan(1);
  expect(shown.slice(0, 2).every(({ cols }) => cols > 1)).toBe(true);
  expect(shown.every(({ flags }) => !(flags & CellBit.bird))).toBe(true);
  // Trees are over it, as over whoever drives.
  expect(basket.flags & CellBit.vehicle).toBeTruthy();
});

it('leaves the smoke of a locomotive where it was, as the train turns and stops', () => {
  const weather = { rain: 0, wind: null } as unknown as DrawingFrame['weather'];
  const train = (x: number, ahead: [number, number], speed: number, time: number) => {
    const one = car(x, 0, { kind: 'train', vehicle: 'locomotive', speed, inspectionId: 77 });
    return draw(frameOf([{ ...one, ahead: at(...ahead) }], {}, { time, weather })).slice(1);
  };
  // East at 2 m/s, and then all at once it stands and looks south.
  for (let i = 0; i <= 60; i++) train(i / 5 - 12, [i / 5 - 11, 0], 2, 200 + i / 10);
  const puffs = train(0, [0, 1], 0, 206.05);
  expect(puffs).toHaveLength(16);
  // Those from before are still along the way it came, and all over everybody.
  const [cols, rows] = [puffs.map(({ col }) => col), puffs.map(({ row }) => row)];
  expect(Math.max(...cols) - Math.min(...cols)).toBeGreaterThan(25);
  expect(Math.max(...rows) - Math.min(...rows)).toBeLessThan(12);
  for (const { flags } of puffs) expect(flags & CellBit.bird).toBeTruthy();
  // From further away little would be left of the train: it is a character between its margins, and
  // drawn before the train.
  glide();
  const one = car(0, 0, { kind: 'train', vehicle: 'locomotive', speed: 2, inspectionId: 77 });
  const all = draw(frameOf([one], { camera: { ...camera, zoom: 19 } }, { time: 206.05, weather }));
  expect(all.map(({ cols }) => cols > 3).indexOf(true)).toBe(16);
});

it('blinks on both sides of a motorcycle and a tricycle', () => {
  for (const vehicle of ['motorcycle', 'tricycle'] as const) {
    const look = (side?: 'left' | 'right') => {
      stamps.length = 0;
      const signal = side && { turnSignal: { side, on: true } };
      draw(frameOf([car(0, 0, { vehicle, ...signal })]));
      return stamps.at(-1);
    };
    const [none, left, right] = [look(), look('left'), look('right')];
    expect(new Set([none, left, right]).size).toBe(3);
  }
});

it('keeps the rider of a motorcycle and a tricycle in sight as they brake, unless they got off', () => {
  const head = String(letter('@'));
  const ridden = (text = '') => text.split(',').some((at, i) => !(i % 2) && at === head);
  for (const vehicle of ['motorcycle', 'tricycle'] as const)
    for (const zoom of [19.5, 20.5, 21])
      for (let k = 0; k < 32; k++) {
        const way = {
          vehicle,
          ahead: at(Math.cos((k * Math.PI) / 16), Math.sin((k * Math.PI) / 16)),
        };
        const brakes = drawingOf({ ...way, lamps: { kind: 'brake' } }, zoom);
        expect(ridden(brakes), `${vehicle} ${zoom} ${k}`).toBe(true);
        expect(ridden(drawingOf({ ...way, empty: true }, zoom))).toBe(false);
      }
});

it('has a rower in a rowing boat, whichever way it heads, and nobody in one that is moored', () => {
  const head = String(letter('@'));
  const rowed = (text = '') => text.split(',').some((glyph, i) => !(i % 2) && glyph === head);
  for (const zoom of [20.4, 21])
    for (let k = 0; k < 16; k++) {
      const ahead = at(Math.cos((k * Math.PI) / 8), Math.sin((k * Math.PI) / 8));
      const boat = { kind: 'boat', vehicle: 'rowboat', ahead } as const;
      expect(rowed(drawingOf(boat, zoom)), `${zoom} ${k}`).toBe(true);
      expect(rowed(drawingOf({ ...boat, empty: true }, zoom)), `${zoom} ${k}`).toBe(false);
    }
});

it('points a motorcycle and a tricycle the way they head, and blinks on the side they turn to', () => {
  for (const vehicle of ['motorcycle', 'tricycle'] as const)
    for (const side of ['left', 'right'] as const)
      for (let way = 0; way < 16; way++) {
        const degrees = way * 22.5;
        const signal = { vehicle, turnSignal: { side, on: true } };
        const [{ cols }] = draw(frameOf([heads(degrees, signal)])) as [Instance];
        const cells = stamps.at(-1)!.split(',').map(Number);
        /** Where what has a role is on the whole, in widths of a character. */
        const middle = (role: Role) => {
          const all = cells.flatMap((what, i) => (i % 2 && what === role ? [(i - 1) / 2] : []));
          const sum = (of: (at: number) => number) => all.reduce((n, at) => n + of(at), 0);
          return [
            sum((at) => at % cols) / all.length,
            (sum((at) => Math.floor(at / cols)) / all.length) * 1.65,
          ] as const;
        };
        const [lamp, rider, blinkers] = [
          middle(Role.head),
          middle(Role.crown),
          middle(Role.signal),
        ];
        const points = Math.atan2(lamp[1] - rider[1], lamp[0] - rider[0]) / (2 * Math.PI);
        expect((Math.round(points * 16) + 16) % 16, `${vehicle} ${degrees}`).toBe(way);
        const [cos, sin] = [Math.cos, Math.sin].map((of) => of((degrees * Math.PI) / 180));
        const right = (blinkers[1] - lamp[1]) * cos! - (blinkers[0] - lamp[0]) * sin!;
        expect(side === 'right' ? right : -right, `${vehicle} ${side} ${degrees}`).toBeGreaterThan(
          1,
        );
      }
});

it('flashes one half of a beacon and then the other, while it has one', () => {
  const ambulance = (half?: 0 | 1) =>
    draw(
      frameOf([
        car(0, 0, {
          vehicle: 'ambulance',
          ...(half !== undefined && { beacon: { colors: [0, 1], half } }),
        }),
      ]),
    )[0]!.flags >> Flag.beacon;
  expect([ambulance(), ambulance(0), ambulance(1)]).toEqual([0, 1, 2 << 2]);
});

it('never leaves out a truck with its beacon on for a parked car, nor darkens it with the street', () => {
  const beacon = { colors: [0, 2], half: 0 } as const;
  const truck = car(0, 0, { vehicle: 'firetruck', parked: true, inspectionId: 90 });
  const lot = [-3, 0, 3].map((x, i) => car(x, 0.4, { parked: true, inspectionId: i + 1 }));
  /** How long each is that is drawn, characters, and whether it is dark in a power cut. */
  const drawnOf = (agents: VisibleAgent[]) =>
    draw(frameOf(agents, { camera: { ...camera, zoom: 20 } })).map(
      ({ cols, flags }) => [cols > 15, !!(flags & Flag.still)] as const,
    );
  expect(drawnOf([truck])).toEqual([[true, true]]);
  // Without it, it finds no room among them.
  expect(drawnOf([...lot, truck]).some(([long]) => long)).toBe(false);
  expect(drawnOf([...lot, { ...truck, beacon }])[0]).toEqual([true, false]);
  // The margin of whoever is beside it wipes nothing of it out: it goes over them once more, bare.
  const crowd = (more: Partial<VisibleAgent>) =>
    draw(frameOf([agent(0, 5, {}), { ...truck, ...more }], { camera: { ...camera, zoom: 18 } }));
  expect(crowd({}).map(({ flags }) => !!(flags & Flag.bare))).toEqual([false, false]);
  expect(crowd({ beacon }).map(({ flags }) => !!(flags & Flag.bare))).toEqual([false, false, true]);
});

it('draws the smoke of a fire from afar, and of a tailpipe only from closer', () => {
  const [lng, lat] = at(4, 0);
  const puffs = Float64Array.from([-1, lng, lat, 0, 0, 0, lng, lat, 0, 0]);
  const smoke = (zoom: number) =>
    draw(frameOf([], { camera: { ...camera, zoom } }, { puffs })).length;
  expect(puffs).toHaveLength(2 * PUFF_STRIDE);
  expect([smoke(18), smoke(18.5), smoke(21)]).toEqual([1, 2, 2]);
});

it('swells smoke as it ages, thick smoke more', () => {
  const [lng, lat] = at(4, 0);
  const [thin, thick] = [false, true].map((heavy) =>
    [0, 0.3, 0.7].map((age) => {
      const puffs = Float64Array.from([0, lng, lat, age, puffLook('diesel', heavy)]);
      return draw(frameOf([], {}, { puffs }))[0]!.cols;
    }),
  );
  for (const cols of [thin!, thick!]) {
    expect(cols).toEqual([...cols].sort((a, b) => a - b));
    expect(cols[2]).toBeGreaterThan(cols[0]!);
  }
  expect(thick![2]).toBeGreaterThan(thin![2]!);
});

it('pedals and rows only while time passes and they get on', () => {
  const bicycle = (x: number) => agent(x, 0, { kind: 'vehicle', vehicle: 'bicycle', inspectionId: 7 }); // prettier-ignore
  const boat = () => agent(0, 0, { kind: 'boat', vehicle: 'rowboat', wake: 1, inspectionId: 8 });
  /** How many drawings one goes through in a few seconds. */
  const seen = (one: (step: number) => VisibleAgent, clock: number) => {
    const all = new Set<string>();
    for (let step = 0; step < 40; step++) {
      const frame = frameOf([one(step)], {}, { time: 100 + step * clock });
      // Where its drawing is on the sheet.
      draw(frame);
      all.add(stampsAt.join());
    }
    return all.size;
  };
  expect(seen((step) => bicycle(step * 0.01), 0.1)).toBe(2);
  expect(seen((step) => bicycle(step * 0.01), 0)).toBe(1);
  expect(seen(boat, 0.1)).toBe(2);
  expect(seen(boat, 0)).toBe(1);
});

it('holds only what the legend has in focus', () => {
  const held = (focused: boolean) =>
    draw(
      frameOf([car(0, 0), agent(3, 0, {})], {}, { focused, heldLife: new Set(['traffic']) }),
    ).map(({ flags }) => flags & Flag.held);
  expect(held(true)).toEqual([Flag.held, 0]);
  expect(held(false)).toEqual([0, 0]);
});

it('has a hat fly ahead of whoever lost it, bareheaded until they have it back', () => {
  const look = { figure: 'adult', paint: 3, lateral: 0, back: 0, flap: 0 } as const;
  const hatted = Array.from({ length: 200 }, (_, id) => id).find(
    (id) => headwear('adult', undefined, id * 8) === 'straw',
  )!;
  const lay = (over: Partial<VisibleAgent> = {}, id = hatted) => {
    stamps.length = 0;
    const frame = frameOf([agent(0, 0, { inspectionId: id, people: [look], ...over })]);
    const shown = [...draw(frame)].sort((a, b) => (a.flags & Flag.bare) - (b.flags & Flag.bare));
    return { shown, box: frame.box, metersPerPx: frame.metersPerPx };
  };
  const { shown: worn } = lay();
  const { shown, box, metersPerPx } = lay({ hat: { of: 0, at: 0.5 } });
  expect([worn.length, shown.length]).toEqual([1, 2]);
  const [body, hat] = shown;
  expect(hat!.flags & Flag.bare).toBeTruthy();
  expect(body!.flags).toBe(worn[0]!.flags);
  // Two drawings that had not been made before: them without the hat that was on them, and the hat.
  expect(stamps).toHaveLength(2);
  expect(stamps.some((stamp) => stamp.split(',')[2 * 4] === String(letter('O')))).toBe(true);
  const ahead = hat!.col + hat!.cols / 2 - (body!.col + body!.cols / 2);
  expect(ahead * box[0] * metersPerPx).toBeGreaterThan(2);
  expect(hat!.row).toBeLessThan(body!.row + body!.rows / 2);
  // It starts from their head and ends there, and another member's is not theirs.
  const early = lay({ hat: { of: 0, at: 0.02 } }).shown[1]!;
  expect(early.col).toBeLessThan(hat!.col);
  expect(lay({ hat: { of: 1, at: 0.5 } }).shown).toHaveLength(1);
  const bare = Array.from({ length: 200 }, (_, id) => id).find(
    (id) => !headwear('adult', undefined, id * 8),
  )!;
  expect(lay({ hat: { of: 0, at: 0.5 } }, bare).shown).toHaveLength(1);
});

it('has whoever holds on to their head raise a hand to it at once', () => {
  const look = { figure: 'adult', paint: 3, lateral: 0, back: 0, flap: 1 } as const;
  const lay = (over: Partial<VisibleAgent>) => {
    draw(frameOf([agent(0, 0, { inspectionId: 1, people: [look], ...over })]));
    return [...stampsAt];
  };
  const walking = lay({});
  const holding = lay({ brace: true });
  expect(holding).not.toEqual(walking);
  // In a gust everyone does the same, at any time.
  expect(lay({ brace: true, people: [{ ...look, flap: 3 }] })).toEqual(holding);
  expect(lay({})).toEqual(walking);
});

it('has whoever waves swing their arms, up and out by turns, each in their own time', () => {
  /** What somebody looks like, who looks at what is `ahead`, m. */
  const lay = (id: number, time: number, ahead: [number, number], zoom: number) => {
    const people = [{ figure: 'child', paint: 3, lateral: 0, back: 0, flap: 0, pose: 'wave' }];
    const one = agent(0, 0, { inspectionId: id, ahead: at(...ahead) });
    stamps.length = 0;
    // Another drawing sheet, so that everything is made anew.
    programs.optional!.set('agents', { info: { program: {}, uniformSetters: {} } });
    draw(frameOf([{ ...one, people } as VisibleAgent], { camera: { ...camera, zoom } }, { time }));
    const codes = stamps.join().split(',').map(Number);
    return codes.map((code) => [...'/\\-oY@['].find((c) => letter(c) === code) ?? '').join('');
  };
  const waves = (id: number, ahead: [number, number], zoom = 19.6) =>
    Array.from({ length: 300 }, (_, i) => lay(id, 100 + i / 10, ahead, zoom));
  // Near by they turn to what they wave at: their arms go up the map, or down it.
  const [up, down] = [waves(1, [0, -1], 21), waves(1, [0, 1], 21)];
  expect(up[0]).not.toBe(down[0]);
  // A child's head is an o, and their hands are too small.
  expect(up.join('')).not.toContain('@');
  // Whoever has a pack on their back keeps it on.
  const packs = Array.from({ length: 12 }, (_, id) =>
    waves(id, [1, 0], 21).map((look) => look.includes('[')),
  );
  expect(packs.some((carried) => carried.every(Boolean))).toBe(true);
  // From further away they are seen from the front, whichever way that is, and lift one arm or both.
  const [one, other] = [waves(1, [0, -1]), waves(5, [0, -1])];
  expect(waves(1, [0, 1])).toEqual(one);
  for (const seen of [one, other])
    expect(new Set(seen)).toEqual(new Set(['\\o/', '-o-', 'o/', 'o-']));
  expect(one).not.toEqual(other);
  expect(new Set(waves(1, [0, 1], 18))).toEqual(new Set(['Y', 'o']));
});

it('draws birds after everybody, and over the trees', () => {
  const bird = agent(0, 0, { kind: 'bird', bird: { species: 'maya', pose: 0 } });
  for (const gliding of [false, true]) {
    if (gliding) glide();
    const shown = draw(frameOf([bird, car(2, 0), agent(0, 5, {})]));
    expect(shown).toHaveLength(3);
    expect(shown.map(({ flags }) => !!(flags & CellBit.bird))).toEqual([false, false, true]);
  }
});

it('has birds fly over what a click stirs up', () => {
  const touch = { id: 1, at: at(0, 0), age: 0, seconds: 1, layer: 'over' } as const;
  const draws = (pen: Pen) => pen.mark('*', 0, 0, 0xffffff);
  const touches = [{ ...touch, draw: draws }];
  const shown = above(frameOf([agent(0, 0, { kind: 'bird' })], {}, { touches }));
  expect(shown.map(({ flags }) => !!(flags & Flag.bare))).toEqual([true, false]);
});

it('puts brackets close round whom the camera follows, whatever their size', () => {
  for (const followed of [car(0, 0), agent(0, 0, {})]) {
    const [alone] = draw(frameOf([followed]));
    const all = draw(frameOf([followed], {}, { followed }));
    expect(all).toHaveLength(3);
    const [left, body, right] = all.sort((a, b) => a.col - b.col);
    expect(body).toEqual(alone);
    expect(left!.col + left!.cols).toBeGreaterThanOrEqual(body!.col);
    expect(right!.col).toBeLessThanOrEqual(body!.col + body!.cols);
    expect(right!.col - left!.col).toBeGreaterThan(body!.cols - 1);
  }
  // The water its wheels throw up comes and goes, and its brackets stay put.
  const followed = car(0, 0, { speed: 8 });
  const around = Array.from({ length: 20 }, (_, i) => {
    const all = draw(frameOf([followed], {}, { followed, time: 100 + i / 10 }));
    return all.slice(-2).map(({ col }) => col);
  });
  expect(new Set(around.map(String)).size).toBe(1);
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
  // Side by side, so none of them clears the ground round itself.
  expect(shown.every(({ flags }) => flags & Flag.bare)).toBe(true);
});

it('flies a kite and its string over the trees and roofs, with the child under them', () => {
  const string = { cls: 'life_bird', bit: CellBit.bird, string: true } as const;
  const party = [
    agent(0, 0, {
      kind: 'bird',
      line: { points: [at(0, 0), at(6, 0), at(12, 0)], paints: [1], layer: string },
    }),
    agent(12, 0, { kind: 'bird', kite: { pull: 0.5 }, paint: 7 }),
    agent(0, 0, {
      kiting: true,
      people: [{ figure: 'child', paint: 3, lateral: 0, back: 0, flap: 0 }],
    }),
  ];
  for (const zoom of [17, 19, 21]) {
    const shown = draw(frameOf(party, { camera: { ...camera, zoom } }));
    const flying = shown.filter(({ flags }) => flags & CellBit.bird);
    expect(shown.length - flying.length, `${zoom}`).toBe(1);
    // Only the kite itself keeps the ground clear of it: the string and the tail are single marks.
    const [kite, ...others] = flying.filter(({ flags }) => !(flags & Flag.bare));
    expect(others).toEqual([]);
    const marks = flying.filter((one) => one !== kite);
    expect(marks.every(({ cols, rows }) => cols <= 3 && rows <= 3)).toBe(true);
    const middle = kite!.col + kite!.cols / 2;
    expect(marks.some(({ col }) => col < middle - 2)).toBe(true);
    expect(marks.some(({ col }) => col > middle)).toBe(true);
  }
  // From where the child is too small to see, so is the kite.
  expect(draw(frameOf(party, { camera: { ...camera, zoom: 15 } }))).toEqual([]);
  const lit = (group: 'kites' | 'traffic' | 'birds') =>
    above(frameOf(party, {}, { focused: true, heldLife: new Set([group]) })).every(
      ({ flags }) => flags & Flag.held,
    );
  expect([lit('kites'), lit('traffic'), lit('birds')]).toEqual([true, false, false]);
});

it('has a branch keep its size as it falls, and lie under everybody, lit up by itself', () => {
  const branch = (over: Partial<NonNullable<VisibleAgent['branch']>> = {}) =>
    agent(0, 0, {
      ...{ kind: 'vehicle', prop: 'branch', drawSeed: 7 },
      branch: {
        ...{ length: 5, width: 2.4, seed: 7, fallen: 1, withered: 0 },
        ...{ tree: at(0, 8), crown: 4, ...over },
      },
    });
  const people = agent(0.5, 0, { people: [{ figure: 'adult', paint: 3, lateral: 0, back: 0, flap: 0 }] }); // prettier-ignore
  for (const zoom of [18.5, 19.5, 21]) {
    const frame = (it: VisibleAgent) => frameOf([it, people], { camera: { ...camera, zoom } });
    const [lies, walks, ...rest] = draw(frame(branch()));
    expect(rest).toEqual([]);
    // Seen wherever people are; only what drives has bright edges that shine as it goes.
    const bits = CellBit.bird | CellBit.vehicle | CellBit.person;
    expect(lies!.flags & bits, `${zoom}`).toBe(CellBit.person);
    const px = 1 / metersPerCssPx({ ...camera, zoom });
    expect(lies!.cols * 7).toBeGreaterThan(4.5 * px);
    expect(walks!.cols).toBeLessThan(lies!.cols);
    // On its way down it is as large: the crown it comes from hides what of it is still under that.
    const [falls] = draw(frame(branch({ fallen: 0.2 })));
    expect(falls).toMatchObject({ cols: lies!.cols, rows: lies!.rows });
    expect(falls!.flags & CellBit.bird).toBe(0);
  }
  const lit = (group: 'branches' | 'traffic' | 'people') =>
    draw(frameOf([branch()], {}, { focused: true, heldLife: new Set([group]) })).every(
      ({ flags }) => flags & Flag.held,
    );
  expect([lit('branches'), lit('traffic'), lit('people')]).toEqual([true, false, false]);
});

it('has those who haul something hold on to it with both hands', () => {
  const pair = (work?: 'haul' | 'push') =>
    agent(0, 0, {
      ...(work && { work }),
      people: [-0.5, 0.5].map((lateral) => ({ figure: 'adult', paint: 3, lateral, back: 0, flap: 1 })), // prettier-ignore
    });
  const drawnAs = (work?: 'haul' | 'push') => {
    stamps.length = 0;
    expect(draw(frameOf([pair(work)]))).toHaveLength(2);
    return [...stamps];
  };
  const [walks, hauls] = [drawnAs(), drawnAs('haul')];
  expect(hauls.length).toBeGreaterThan(0);
  expect(hauls).not.toEqual(walks);
  // They are right up against it: no dark margin puts it out between them, and nobody is left out.
  const bare = (work: 'haul' | 'push') =>
    draw(frameOf([pair(work)])).map(({ flags }) => !!(flags & Flag.bare));
  expect([bare('haul'), bare('push')]).toEqual([
    [true, true],
    [true, true],
  ]);
});

it('lights a crane, up in the air, with the rest of its construction site', () => {
  const crane = agent(0, 0, { prop: 'works', builds: true, works: { kind: 'crane', length: 30, width: 1.5 } }); // prettier-ignore
  for (const zoom of [17, 19, 21])
    for (const group of ['construction', 'traffic'] as const) {
      const heldLife = new Set([group]);
      const shown = draw(
        frameOf([crane], { camera: { ...camera, zoom } }, { focused: true, heldLife }),
      );
      expect(shown.length).toBeGreaterThan(5);
      const lit = shown.map(({ flags }) => !!(flags & Flag.held));
      expect(new Set(lit), `${zoom} ${group}`).toEqual(new Set([group === 'construction']));
      expect(shown.every(({ flags }) => flags & CellBit.bird)).toBe(true);
    }
});

it('has the jib of a crane lean over character by character as it swings', () => {
  const looks = (degrees: number) => {
    const works = { kind: 'crane', length: 26, width: 1.5 } as const;
    draw(frameOf([heads(degrees, { prop: 'works', works })], { camera: { ...camera, zoom: 19 } }));
    return sheetAt.map(String);
  };
  const level = new Set(looks(0));
  const [slant] = looks(45).filter((look) => !level.has(look));
  const shares = Array.from({ length: 46 }, (_, degrees) => {
    const all = looks(degrees);
    return all.filter((look) => look === slant).length / all.length;
  });
  expect(shares[0]).toBe(0);
  expect(shares[45]).toBeGreaterThan(0.2);
  for (const [i, share] of shares.entries())
    if (i) expect(Math.abs(share - shares[i - 1]!), `${i}`).toBeLessThan(0.25);
});

it('turns the nose of a delta into the wind, and draws each kind in its two colors', () => {
  const kite = (x: number, y: number, over: Partial<NonNullable<VisibleAgent['kite']>> = {}) =>
    agent(0, 0, { kind: 'bird', paint: 3, ahead: at(x, y), kite: { pull: 0.5, form: 'delta', trim: 7, ...over } }); // prettier-ignore
  const shows = (who: VisibleAgent, art: Art, turn: number) => {
    stamps.length = 0;
    const [one] = above(frameOf([who]));
    const cells = artStamp(art, turn).cells;
    expect(stamps).toContain(String(cells.map((v, i) => (i & 1 || !v ? v : letter(String.fromCharCode(v)))))); // prettier-ignore
    return one!;
  };
  const [right, up] = KITE_FORMS.delta.sizes[0]!;
  // Its tail trails to the left, to the right, down and up.
  shows(kite(-1, 0), right!, 0);
  shows(kite(1, 0), right!, 2);
  shows(kite(0, 1), up!, 0);
  const { colors } = shows(kite(0, -1), up!, 2);
  expect(colors[0]).not.toBe(colors[1]);
  shows(kite(0, 1, { form: 'round' }), KITE_FORMS.round.sizes[0]![0]!, 0);
});

it('has a kite that has torn off lie there whole, down among people, until its child is there', () => {
  const kite = (off: number) =>
    agent(0, 0, { kind: 'bird', paint: 3, kite: { pull: 0, off, held: true, loose: 'lies' } });
  const [lies, ...tail] = draw(frameOf([kite(20)]));
  expect(lies!.cols).toBeGreaterThan(6);
  expect(lies!.flags & CellBit.bird).toBe(0);
  expect(tail.length).toBeGreaterThan(3);
  // It doesn't stir.
  expect(draw(frameOf([kite(20)], {}, { time: 1.3 }))).toEqual([lies, ...tail]);
  const [near, ...none] = draw(frameOf([kite(1)]));
  expect([near!.cols, none]).toEqual([4, []]);
});

it('has a kite in the hand, or hardly off it, beside the child and never on top of them', () => {
  /** What is drawn of one, within the margin that a bare one doesn't clear. */
  const inked = ({ col, row, cols, rows }: Instance, margin = 1) =>
    [col + margin, row + margin, col + cols - margin, row + rows - margin]; // prettier-ignore
  const child = agent(0, 0, { kiting: true, people: [{ figure: 'child', paint: 3, lateral: 0, back: 0, flap: 0 }] }); // prettier-ignore
  const party = (off: number, turn: number, held: boolean, x = 0) => {
    const [dx, dy] = [Math.cos(turn), Math.sin(turn)];
    const kite = { pull: 0, off, ...(held && { held }) };
    const [lng, lat] = at(x, 0);
    return [
      agent(x + dx * off, dy * off, { kind: 'bird', kite, paint: 7, ahead: at(x + dx * (off + 1), dy * (off + 1)) }), // prettier-ignore
      { ...child, lng, lat, ahead: at(x + dx, dy) },
    ];
  };
  /** How many characters are between the two: less than none, and one is on the other. */
  const between = (kite: Instance, holder: Instance) => {
    const [a, b] = [inked(kite, +!!(kite.flags & Flag.bare)), inked(holder)];
    return Math.max(a[0]! - b[2]!, b[0]! - a[2]!, a[1]! - b[3]!, b[1]! - a[3]!);
  };
  for (const glides of [false, true]) {
    if (glides) glide();
    for (const zoom of [17, 18, 19, 20, 21])
      for (let turn = 0; turn < 6.3; turn += 0.35)
        for (const [off, held] of [
          [1, true],
          [1, false],
          [2, false],
          [4, false],
        ] as const) {
          // prettier-ignore
          const named = `${glides}/${zoom}/${turn}/${off}/${held}`;
          const shown = draw(frameOf(party(off, turn, held), { camera: { ...camera, zoom } }));
          // The child, and over them the kite, and then its tail.
          const [holder, kite] = shown;
          expect(!(kite!.flags & CellBit.bird), named).toBe(held);
          // The two are rounded to the px each.
          expect(between(kite!, holder!), named).toBeGreaterThan(-0.2);
          if (held) expect(between(kite!, holder!), named).toBeLessThan(1.2);
          if (!held && shown.length > 2) continue;
          // As small as can be, without a tail.
          expect(shown, named).toHaveLength(2);
          expect([kite!.cols, kite!.rows], named).toEqual([4, 3]);
        }
  }
  // Further off it is whole.
  expect(draw(frameOf(party(4, 0, false))).length).toBeGreaterThan(4);
  // It goes along with them.
  const steps = Array.from({ length: 8 }, (_, i) => {
    const { box, metersPerPx } = frameOf([]);
    const [one, other] = draw(frameOf(party(1, 0, true, (i / 8) * box[0] * metersPerPx)));
    return [one!.col, other!.col - one!.col] as const;
  });
  for (const [i, [col, apart]] of steps.entries()) {
    expect(Math.abs(col - steps[0]![0] - i / 8)).toBeLessThan(0.2);
    expect(Math.abs(apart - steps[0]![1])).toBeLessThan(0.2);
  }
});

it('takes the string along with the hand, whole characters from there', () => {
  glide();
  const layer = { cls: 'life_bird', bit: CellBit.bird, string: true } as const;
  const { box, metersPerPx } = frameOf([]);
  const strings = Array.from({ length: 8 }, (_, i) => {
    const east = (i / 8) * box[0] * metersPerPx;
    const points = [0, 5, 12].map((x) => at(east + x, x / 3));
    return draw(frameOf([agent(east, 0, { kind: 'bird', line: { points, paints: [1], layer } })]));
  });
  const from = strings[0]!;
  for (const [i, string] of strings.entries()) {
    const slid = string[0]!.col - from[0]!.col;
    expect(Math.abs(slid - i / 8)).toBeLessThan(1 / box[0]);
    expect(string.map(({ col, row }) => [col - slid, row])).toEqual(
      from.map(({ col, row }) => [col, row]),
    );
  }
});

/** The drawings somebody takes over so many seconds, ten a second, each at first sight. */
const looks = (one: Partial<VisibleAgent>, seconds: number, from = 0) => {
  programs.optional!.set('agents', { info: { program: {}, uniformSetters: {} } });
  const made = stamps.length;
  for (let i = 0; i <= seconds * 10; i++)
    draw(frameOf([agent(0, 0, one)], {}, { time: from && from + i / 10 }));
  return stamps.slice(made);
};

it('has a dog wag its tail once it stands, and then sit and lie down', () => {
  const dog = { kind: 'dog', inspectionId: 71001 } as const;
  expect(looks(dog, 0.4, 100)).toHaveLength(1);
  expect(looks({ ...dog, inspectionId: 71002 }, 60, 100).length).toBeGreaterThan(4);
  // A trotting one goes through its steps instead.
  const trots = [0, 2, 1, 3].map((flap) => looks({ kind: 'dog', flap }, 0)[0]);
  expect(new Set(trots).size).toBe(3);
});

it('throws the rain off a dog, to one side and then the other', () => {
  const thrown = (time: number, shakes?: true) =>
    draw(frameOf([agent(0, 0, { kind: 'dog', inspectionId: 71020, shakes })], {}, { time }))
      .filter(({ flags }) => flags & Flag.bare)
      .map(({ col }) => col);
  const drops = Array.from({ length: 10 }, (_, i) => thrown(100 + i / 10, true));
  expect(drops.every((cols) => cols.length === 4)).toBe(true);
  const [left, right] = [Math.min(...drops.flat()), Math.max(...drops.flat())];
  expect(new Set(drops.map((cols) => cols.every((col) => col - left < right - col))).size).toBe(2);
  expect([thrown(100), thrown(0, true)]).toEqual([[], []]);
});

it('has whoever a pothole splashed drip on the ground, in darker clothes', () => {
  const look = { figure: 'adult', paint: 3, lateral: 0, back: 0, flap: 0 } as const;
  const seen = (id: number, soaked?: number, over: Partial<VisibleAgent> = {}) => {
    const wet = agent(0, 0, { inspectionId: id, people: [look], soaked, ...over });
    return Array.from({ length: 60 }, (_, i) => draw(frameOf([wet], {}, { time: 100 + i / 30 })));
  };
  // Each character of them has a margin.
  const isDrop = ({ cols }: Instance) => cols === 3;
  const drops = (all: Instance[][]) => all.map((one) => one.filter(isDrop).length);
  const [dry, wet] = [seen(71030), seen(71031, 1)];
  expect(Math.max(...drops(dry))).toBe(0);
  expect(Math.max(...drops(wet))).toBeGreaterThan(3);
  expect(Math.max(...drops(wet))).toBeLessThan(12);
  // None of them moves once it has fallen, and they are not on top of the one they fall off.
  const places = new Set(
    wet.flatMap((all) => all.filter(isDrop).map((one) => `${one.col}/${one.row}`)),
  );
  expect(places.size).toBeGreaterThan(5);
  expect(places.size).toBeLessThan(18);
  const shirt = (all: Instance[][]) => all.at(-1)!.find((one) => !isDrop(one))!.colors;
  expect(shirt(wet)).not.toEqual(shirt(dry));
  const pet = { kind: 'dog', people: undefined } as const;
  expect(Math.max(...drops(seen(71032, 1, pet)))).toBeGreaterThan(3);
  // With the clock still, nothing falls.
  expect(draw(frameOf([agent(0, 0, { inspectionId: 71033, soaked: 1 })]))).toHaveLength(1);
  // Whoever walks on is whole over what they drip, and it shows beside them, in their margin too.
  glide();
  for (const [figure, speed] of [
    ['adult', 0],
    ['adult', 1],
    ['umbrella', 0],
    ['umbrella', 1],
  ] as const) {
    let [most, under] = [0, 0];
    for (let i = 0; i < 90; i++) {
      const over = { inspectionId: 71034, soaked: 1, people: [{ ...look, figure }] };
      const all = draw(frameOf([agent((speed * i) / 30, 0, over)], {}, { time: 200 + i / 30 }));
      const [body, fallen] = [
        all.at(-1)!,
        all.filter((one) => isDrop(one) && one.stamp[9] === Role.paint),
      ];
      expect([isDrop(body), body.hidden]).toEqual([false, false]);
      const whole = fallen.every((one) => !(one.col % 1) && !(one.row % 1));
      expect(whole).toBe(true);
      const flat = passes.find(({ off }) => off === (Marked.trees | Marked.stands))?.count ?? 0;
      most = Math.max(most, fallen.length - flat);
      under = Math.max(under, flat);
    }
    expect(most, figure).toBeGreaterThan(3);
    expect(under > 0, figure).toBe(speed > 0);
  }
});

it('beats the wings of birds, each in its own time, and tells the kinds apart', () => {
  const bird = (species: 'egret' | 'pigeon', inspectionId: number) =>
    looks({ kind: 'bird', inspectionId, bird: { species, pose: 0 } }, 12, 100);
  expect(bird('egret', 71010)).toHaveLength(3);
  expect(bird('egret', 71010)).not.toEqual(bird('pigeon', 71010));
  const pecks = { kind: 'bird', inspectionId: 71011, bird: { species: 'maya', pose: 2 } } as const;
  expect(looks(pecks, 30, 100).length).toBeGreaterThan(2);
});

it('draws chickens each in its own shape and pose, turned the way it faces', () => {
  const fowl = (who: Fowl['who'], does: Fowl['does'], ahead: [number, number] = [1, 0]) =>
    looks({ kind: 'bird', fowl: { who, does }, ahead: at(...ahead), drawSeed: 5 }, 0)[0];
  const whos = ['rooster', 'hen', 'chick'] as const;
  expect(new Set(whos.map((who) => fowl(who, 'stands'))).size).toBe(3);
  const does = ['stands', 'walks', 'scratches', 'pecks', 'crows', 'sleeps'] as const;
  expect(new Set(does.map((pose) => fowl('rooster', pose))).size).toBe(5);
  // To the east, the north, the west and the north-east. It scratches only once the clock runs.
  const ways: [number, number][] = [[1, 0], [0, -1], [-1, 0], [0.7, -0.7]]; // prettier-ignore
  for (const who of whos)
    for (const pose of does)
      expect(new Set(ways.map((way) => fowl(who, pose, way))).size, `${who} ${pose}`).toBe(4);
  const steps = (does: Fowl['does']) =>
    new Set(looks({ kind: 'bird', fowl: { who: 'hen', does }, drawSeed: 5 }, 9, 100)).size;
  expect(steps('scratches')).toBe(3);
  // Her wings are out, and half in; in the dust she lies down between.
  expect(steps('flaps')).toBe(2);
  expect(steps('bathes')).toBe(2);
});

it('has a chicken on the ground, under crowns and roofs and beside people, as a dog is', () => {
  const chicken = { kind: 'bird', fowl: { who: 'rooster', does: 'stands' }, drawSeed: 5 } as const;
  const [dog] = draw(frameOf([agent(0, 0, { kind: 'dog' })]));
  const [rooster] = draw(frameOf([agent(0, 0, chicken)]));
  expect(rooster!.flags).toBe(dog!.flags);
  expect(rooster!.flags & CellBit.bird).toBe(0);
  // Whoever stands further down the screen is in front, but no hen is in front of her rooster or her
  // chick, however they stand; and under a truck there is nothing to see of any of them.
  const rows = (...them: VisibleAgent[]) => draw(frameOf(them)).map(({ row }) => row);
  const of = (who: Fowl['who'], south = 0) =>
    agent(0, south, { ...chicken, fowl: { who, does: 'stands' } });
  const [behind, before] = rows(agent(0, 1.5, {}), of('hen'));
  expect(behind).toBeLessThan(before!);
  for (const who of ['rooster', 'chick'] as const) {
    const [behind, before] = rows(of(who), of('hen', 1.5));
    expect(behind, who).toBeGreaterThan(before!);
  }
  const parked = car(0, 0, { vehicle: 'truck' });
  expect(draw(frameOf([parked, agent(0, 0, chicken)]))).toHaveLength(1);
  const lit = (group: 'chickens' | 'birds') =>
    !!(draw(frameOf([agent(0, 0, chicken)], {}, { focused: true, heldLife: new Set([group]) }))[0]!.flags & Flag.held); // prettier-ignore
  expect([lit('chickens'), lit('birds')]).toEqual([true, false]);
});

it('has one of a flock be a single character, with wings up close, and none of it clears its neighbors', () => {
  const swallow = (glyph: string, zoom: number) => {
    const bird = { species: 'swallow', pose: 0, mark: { glyph, color: 0xd9cbee } } as const;
    const flock = [agent(0, 0, { kind: 'bird', bird })];
    const [{ cols, rows, flags } = expect.unreachable()] = above(
      frameOf(flock, { camera: { ...camera, zoom } }),
    );
    expect(flags & Flag.bare).toBeTruthy();
    // But for the empty edge that every drawing has.
    return [cols - 2, rows - 2];
  };
  for (const glyph of '^>-/') expect(swallow(glyph, 18)).toEqual([1, 1]);
  expect(['^', '>', '-', '/'].map((glyph) => swallow(glyph, 21))).toEqual([[3, 1], [2, 3], [3, 1], [2, 2]]); // prettier-ignore
});

it('sells one of four things at a stall, and the awning ripples', () => {
  const stall = { vehicle: 'cart', paint: 3 } as const;
  const sells = Array.from({ length: 24 }, (_, i) => looks({ ...stall, inspectionId: 71100 + i }, 0, 100)[0]); // prettier-ignore
  expect(new Set(sells).size).toBeGreaterThanOrEqual(4);
  expect(looks({ ...stall, inspectionId: 71100 }, 4, 100)).toHaveLength(2);
});

it('covers a stall and its vendor with a tarp, and has nothing under it once it is out', () => {
  const stall = (open?: number): Partial<VisibleAgent> => ({
    vehicle: 'cart',
    paint: 3,
    inspectionId: 71150,
    people: [{ figure: 'adult', paint: 2, lateral: 1, back: 0, flap: 0 }],
    ...(open && { tarp: { open } }),
  });
  const drawn = (open?: number) => draw(frameOf([agent(0, 0, stall(open))])).length;
  // The cart and its vendor; the tarp as well; and at last nothing but that.
  expect([drawn(), drawn(0.4), drawn(1)]).toEqual([2, 3, 1]);
});

it('holds everybody still while the clock stands at 0', () => {
  for (const one of [
    { kind: 'dog' },
    { kind: 'cat' },
    { kind: 'bird', bird: { species: 'egret', pose: 0 } },
    { vehicle: 'cart' },
    { vehicle: 'cart', tarp: { open: 1 } },
    { glyph: ProcessionGlyph.flag },
    { glyph: ProcessionGlyph.canopy, eventFootprint: { length: 4, width: 4 } },
  ] satisfies Partial<VisibleAgent>[])
    expect(looks({ ...one, inspectionId: 71200 }, 10)).toHaveLength(1);
});

const person = (over: Partial<PersonLook> = {}): Partial<VisibleAgent> => ({
  people: [{ figure: 'adult', paint: 3, lateral: 0, back: 0, flap: 0, ...over }],
});

it('swings the arms and legs of whoever walks through four steps', () => {
  for (const figure of ['adult', 'child', 'pole-buckets', 'basket'] as const) {
    const steps = [0, 2, 1, 3].map((flap) => looks(person({ figure, flap }), 0)[0]);
    // Between two steps nothing but their body is to be seen, and what they carry sways.
    expect(new Set(steps).size, figure).toBeGreaterThanOrEqual(3);
  }
});

/** Which of these is a hand or a foot, one character with its margin, of so many people. */
const limbsOf = (all: Instance[], role: Role) => all.filter((one) => one.cols === 3 && one.stamp[9] === role); // prettier-ignore
const middleOf = ({ col, row, cols, rows }: Instance) => [col + cols / 2, row + rows / 2] as const;

it('has hands and feet slide past a body that stays as it is, and a foot stay where it is put', () => {
  glide();
  const seen = Array.from({ length: 160 }, (_, i) => {
    const far = (1.2 * Math.min(i, 120)) / 30,
      flap = walkFlap(far, 0.6);
    return draw(frameOf([agent(far, 0, { ...person({ flap }), flap, inspectionId: 72400 })], {}, { time: 500 + i / 30 })); // prettier-ignore
  });
  const walks = seen.slice(15, 120);
  // Their body is laid out over the rest of them, and is as large all the way.
  expect(new Set(walks.map((all) => `${all.at(-1)!.cols}x${all.at(-1)!.rows}`))).toEqual(new Set(['9x5'])); // prettier-ignore
  let [stood, went, shown, across] = [0, 0, 0, 0];
  walks.forEach((all, i) => {
    const [bx, by] = middleOf(all.at(-1)!);
    const [hands, feet] = [limbsOf(all, Role.skin), limbsOf(all, Role.wheel)];
    expect(hands).toHaveLength(2);
    for (const foot of feet) {
      const [x, y] = middleOf(foot);
      shown += +!foot.hidden;
      // The hand on the same side is at the other end of them.
      const hand = middleOf(hands.find((one) => middleOf(one)[1] > by === y > by)!);
      across += Math.sign((hand[0] - bx) * (x - bx));
      const before = limbsOf(walks[i - 1] ?? [], Role.wheel).find((one) => Math.abs(middleOf(one)[1] - y) < 0.3 && Math.abs(middleOf(one)[0] - x) < 0.75); // prettier-ignore
      if (!before) continue;
      went++;
      expect(x - middleOf(before)[0]).toBeGreaterThan(-0.2);
      stood += +(Math.abs(middleOf(before)[0] - x) < 0.2);
    }
  });
  expect(shown).toBeGreaterThan(20);
  expect(across).toBeLessThan(-0.9 * went);
  // A foot never slides back, and is on the ground half of the time that it is out from under them.
  expect(stood / went).toBeGreaterThan(0.5);
  // Whoever has come to a halt has them under their body.
  expect(seen.at(-1)!).toHaveLength(1);
});

it('has whoever walks in a figure of their own do so too, with their hands on what they carry', () => {
  glide();
  const walk = (more: Drawn[]) =>
    Array.from({ length: 30 }, (_, i) => {
      const far = (1.2 * i) / 30,
        flap = walkFlap(far, 0.6);
      const drawn: Drawn[] = [{ figure: REAPER.walks, step: flap, colors: [1, 2, 3] }, ...more];
      return draw(frameOf([agent(far, 0, { flap, drawn, drawSeed: 72600 + more.length })], {}, { time: 900 + i / 30 })); // prettier-ignore
    }).slice(12);
  const most = (all: Instance[][], role: Role) => Math.max(...all.map((one) => limbsOf(one, role).length)); // prettier-ignore
  const both = [walk([]), walk([{ figure: REAPER.armful, colors: [4], bare: true }])];
  expect(both.map((all) => most(all, Role.skin))).toEqual([2, 0]);
  for (const all of both) expect(most(all, Role.wheel)).toBeGreaterThan(0);
});

it('has the feet of two who go side by side each under their own body, which tell the shader whose they are', () => {
  glide();
  for (let i = 0; i < 60; i++) {
    const far = (1.2 * i) / 30;
    const people = [-0.37, 0.41].map((lateral): PersonLook => ({ figure: 'adult', paint: 3, lateral, back: 0, flap: walkFlap(far, 0.6) })); // prettier-ignore
    const all = draw(frameOf([agent(0, -far, { ahead: at(0, -far - 1), side: at(1, -far), people, inspectionId: 72500 })], {}, { time: 700 + i / 30 })); // prettier-ignore
    const bodies = all.filter(({ cols }) => cols > 3).map(middleOf);
    expect(bodies).toHaveLength(2);
    for (const role of [Role.wheel, Role.skin])
      for (const limb of limbsOf(all, role)) {
        const [x, y] = middleOf(limb);
        const own = [x + limb.whose[0], y + limb.whose[1]];
        const body = bodies.find(([bx, by]) => Math.hypot(bx - own[0]!, by - own[1]!) < 1e-3)!;
        expect(body).toBeDefined();
        expect(Math.abs(x - body[0])).toBeLessThan(role === Role.wheel ? 0.9 : 2.4);
      }
  }
});

it('has whoever waits look around in their own time, and nobody while the clock stands at 0', () => {
  const waits = (inspectionId: number, from?: number) =>
    looks({ ...person(), inspectionId }, 30, from);
  // Some look at their phones all the while.
  const many = Array.from({ length: 12 }, (_, i) => waits(72000 + i, 100).length);
  expect(many.filter((made) => made > 3).length).toBeGreaterThan(6);
  for (const pose of [undefined, 'attentive', 'gesture', 'hail'] as const)
    expect(looks({ ...person({ pose }), inspectionId: 72100 }, 10)).toHaveLength(1);
  // Those who talk or wave are at it at once.
  for (const pose of ['gesture', 'hail'] as const)
    expect(looks({ ...person({ pose }), inspectionId: 72101 }, 5, 100).length).toBeGreaterThan(1);
  expect(looks({ ...person({ figure: 'seated' }), inspectionId: 72102 }, 40, 100).length).toBeGreaterThan(2); // prettier-ignore
});

it('puts something in the hand of whoever has a flashlight, walking or not', () => {
  const by = (over: Partial<VisibleAgent>, from?: number) =>
    looks({ ...person(), inspectionId: 72200, ...over }, 2, from);
  expect(by({ torch: true })[0]).not.toBe(by({ inspectionId: 72200 })[0]);
  // Whoever waits holds it up and does nothing else.
  expect(by({ torch: true, inspectionId: 72201 }, 100)).toHaveLength(2);
});

/** How often a character is in the drawing that is made for someone. */
const count = (glyph: string, over: Partial<VisibleAgent>, zoom = 21, inspectionId = 72300) => {
  const made = stamps.length;
  draw(frameOf([agent(0, 0, { ...person(), inspectionId, ...over })], { camera: { ...camera, zoom } })); // prettier-ignore
  const cells = stamps.slice(made).flatMap((one) => one.split(',').filter((_, i) => !(i & 1)));
  return cells.filter((cell) => cell === String(letter(glyph))).length;
};

it('puts what a vendor sold in the hand of whoever has it, up close and from afar', () => {
  for (const zoom of [21, 20, 19.5, 19])
    for (const [holds, glyph] of [
      ['cup', 'O'],
      ['cone', '%'],
      ['egg', '0'],
    ] as const)
      expect(count(glyph, { holds }, zoom), `${holds} at ${zoom}`).toBe(1);
  // Where people are a dot each there is nothing of it, and further out nothing of them.
  const from = (zoom: number) =>
    draw(frameOf([agent(0, 0, { ...person(), holds: 'egg' })], { camera: { ...camera, zoom } }));
  const made = stamps.length;
  expect(from(17.8)).toHaveLength(1);
  expect(stamps.slice(made).filter((stamp) => stamp.includes(String(letter('0'))))).toEqual([]);
  expect(from(16)).toEqual([]);
});

it('gives each person one of the colors of what they have, always the same', () => {
  const colorOf = (holds: PeddlerServing, inspectionId: number) => {
    const [one] = draw(frameOf([agent(0, 0, { ...person(), holds, inspectionId })]));
    return SERVED_COLORS[(one!.flags >> Flag.beacon) & 15];
  };
  const ids = Array.from({ length: 30 }, (_, i) => 72400 + i);
  for (const holds of PEDDLER_SERVINGS) {
    const [, ...colors] = SERVED[holds];
    const given = ids.map((id) => colorOf(holds, id));
    expect(new Set(given), holds).toEqual(new Set(colors));
    expect(ids.map((id) => colorOf(holds, id))).toEqual(given);
  }
  expect(agentFragment()).toContain(`served[${SERVED_COLORS.length}]`);
});

it('has a vendor on foot carry the lamp that is lit, and none by day', () => {
  const vendor = (lamp: number) => ({
    ...person({ figure: 'basket' }),
    peddler: { id: 'x', label: 'X', prop: 'basket' as const, parasol: 0, lamp },
  });
  expect(count('*', vendor(1))).toBe(1);
  expect(count('*', vendor(0))).toBe(0);
});

/** A vendor who heads so many degrees round from the right, clockwise. */
const vendorAt = (degrees: number, over: Partial<VisibleAgent> & Pick<VisibleAgent, 'peddler'>) => {
  const [x, y] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  return agent(0, 0, { inspectionId: 72500, ahead: at(x, y), side: at(-y, x), ...over });
};
const sorbetes = (parasol: number) =>
  ({ id: 'x', label: 'X', prop: 'box-cart', parasol, lamp: 0 }) as const;

it('opens a wheel of two colors over a cart that hides neither its vendor nor the way back', () => {
  glide();
  for (const zoom of [21.5, 21, 20.5, 19.5, 18.5])
    for (let turn = 0; turn < 360; turn += 45) {
      const shown = draw(frameOf([vendorAt(turn, { peddler: sorbetes(1) })], { camera: { ...camera, zoom } })); // prettier-ignore
      // Bodies after people.
      const [vendor, cart, parasol] = shown as [Instance, Instance, Instance];
      expect(shown, `${zoom} ${turn}`).toHaveLength(3);
      expect(parasol.colors[0]).not.toBe(parasol.colors[1]);
      expect(parasol.flags & Flag.high).toBeTruthy();
      expect((cart.flags | vendor.flags) & Flag.high).toBe(0);
      // Its middle is further off than the cart's, and never over the vendor's.
      const off = ({ col, row, cols, rows }: Instance) => [
        Math.abs(col + cols / 2 - vendor.col - vendor.cols / 2),
        Math.abs(row + rows / 2 - vendor.row - vendor.rows / 2),
      ];
      const [across, down] = off(parasol) as [number, number];
      expect(across > parasol.cols / 2 - 1 || down > parasol.rows / 2 - 1).toBe(true);
      expect(Math.hypot(across, down)).toBeGreaterThan(Math.hypot(...off(cart)));
    }
});

it('has a parasol be part of its vendor for the pointer, wherever it is drawn', () => {
  glide();
  for (const zoom of [21.5, 21, 20.5, 20, 19.6, 19.2, 18.5])
    for (let turn = 0; turn < 360; turn += 45) {
      const agents = [vendorAt(turn, { peddler: sorbetes(1) })];
      const frame = frameOf(agents, { camera: { ...camera, zoom } });
      const wheel = draw(frame).find(({ flags }) => flags & Flag.high)!;
      const { grid, view, box, offset } = frame;
      const owners = new Uint32Array(200 * 80);
      const [col, row] = frame.placement.toCell(agents[0]!.lng, agents[0]!.lat);
      owners[Math.floor(row) * 200 + Math.floor(col)] = 1;
      const over = {
        ...{ owners, agents, dpr: 1, reach: [0.1, 0.1] },
        targets: Object.assign(targets, { cols: 200, rows: 80 }),
        grid: { ...grid, cellWidth: view.cellDev.w, cellHeight: view.cellDev.h },
      } as unknown as LifeSurfaceFrame;
      /** So far from its hub, in halves of the wheel. */
      const on = (across: number, down: number) => {
        const [wide, tall] = [wheel.cols, wheel.rows].map((size) => size / 2 - 1) as [
          number,
          number,
        ];
        const x = (wheel.col + wheel.cols / 2 + across * wide) * box[0] - offset[0]!;
        const y = (wheel.row + wheel.rows / 2 + down * tall) * box[1] - offset[1]!;
        return pointedAgent([x, y], over).agent;
      };
      for (const [across, down] of [
        [0, 0],
        [0.95, 0],
        [-0.95, 0],
        [0, 0.95],
        [0, -0.95],
      ] as const)
        // prettier-ignore
        expect(on(across, down), `${zoom} ${turn} ${across} ${down}`).toBe(agents[0]);
      // Off its rim, on the side that is away from the vendor.
      const [east, south] = [turn < 90 || turn > 270, turn < 180];
      expect(on(east ? 1.6 : -1.6, south ? 1.6 : -1.6), `${zoom} ${turn}`).toBeNull();
    }
  // None is left of one that has been folded.
  draw(frameOf([vendorAt(0, { peddler: sorbetes(0) })]));
  expect(parasolsOn(targets).size).toBe(0);
});

it('shows three lids on a folded cart: purple yam, mango and cheese', () => {
  for (const size of [0, 1, 2])
    for (const art of ARTS['box-cart'][size]!) {
      const lids = art.flatMap(([glyphs, roles]) => [...glyphs].flatMap((glyph, i) => (glyph === 'O' ? [roles[i]] : []))); // prettier-ignore
      expect(lids.sort()).toEqual(['a', 'c', 'h']);
    }
});

it('lights the ground round a vendor’s lamp, under everybody, down to z18.5', () => {
  const balut = (lamp: number, over = {}) =>
    ({ id: 'x', label: 'X', prop: 'basket', parasol: 0, lamp, ...over }) as const;
  const lit = (lamp: number, zoom: number, over = {}) =>
    draw(frameOf([vendorAt(0, { ...person({ figure: 'basket' }), peddler: balut(lamp, over) })], { camera: { ...camera, zoom } })); // prettier-ignore
  for (const zoom of [21, 20, 19.2, 18.5]) {
    const [pool, vendor, ...more] = lit(1, zoom) as [Instance, Instance];
    expect(more).toEqual([]);
    expect(pool.cols).toBeGreaterThanOrEqual(13);
    expect(pool.cols).toBeGreaterThan(vendor.cols);
    expect(pool.flags & Flag.bare).toBeTruthy();
    // It is a place on the ground, whichever way the vendor turns.
    expect(pool.col).toBe(Math.round(pool.col));
    expect(lit(0, zoom)).toHaveLength(1);
  }
  expect(lit(1, 17.5)).toHaveLength(1);
  // A gust makes it flicker.
  const [bright, dim] = [1, 0.5].map((lamp) => lit(lamp, 20)[0]!.colors[0]!);
  expect(dim! >> 16).toBeLessThan(bright! >> 16);
});

it('has the light of a lamp fall off evenly to all sides, and only warm what stands on the ground', () => {
  vi.mocked(setChangedUniforms).mockClear();
  const made = stamps.length;
  const lamp = { id: 'x', label: 'X', prop: 'basket', parasol: 0, lamp: 1 } as const;
  const groundPicks = { of: 'the ground' };
  draw(frameOf([vendorAt(0, { ...person({ figure: 'basket' }), peddler: lamp })], { camera: { ...camera, zoom: 18.7 } }, { groundPicks })); // prettier-ignore
  const parts = stamps.slice(made).map((stamp) => stamp.split(',').map(Number));
  const cells = parts.find((stamp) => stamp[(stamp.length >> 2) * 2 + 1] === Role.pool)!;
  // With a margin all round.
  const [cols, rows] = [19, 11];
  expect(cells).toHaveLength(2 * cols * rows);
  const near = (col: number, row: number) => {
    const [glyph, role] = cells.slice(2 * (row * cols + col));
    return role === Role.pool ? glyph! : -1;
  };
  const middle = Array.from({ length: cols }, (_, col) => near(col, 5));
  expect(middle).toEqual([-1, 0, 1, 2, 4, 5, 6, 7, 8, 9, 8, 7, 6, 5, 4, 2, 1, 0, -1]);
  const down = Array.from({ length: rows }, (_, row) => near(9, row));
  expect(down).toEqual([-1, 1, 3, 5, 7, 9, 7, 5, 3, 1, -1]);
  expect(vi.mocked(setChangedUniforms).mock.lastCall![1]).toMatchObject({ u_ground: groundPicks });
});

it('has steam rise from hot goods and go with the wind, more of it while they are served', () => {
  const steam = (over: object, more: object = {}, zoom = 21) => {
    const peddler = { id: 'x', label: 'X', prop: 'pole-buckets', parasol: 0, lamp: 0, steams: true, ...over } as const; // prettier-ignore
    const seller = vendorAt(0, { ...person({ figure: 'pole-buckets' }), peddler });
    const shown = draw(frameOf([seller], { camera: { ...camera, zoom } }, { time: 100, ...more }));
    const wisps = shown.filter(({ cols }) => cols === 3);
    expect(wisps).toHaveLength(shown.length - 1);
    return wisps.map(({ col }) => col);
  };
  const stand = { ready: true, served: 0 };
  expect(steam({})).toHaveLength(6);
  expect(steam({ stand })).toHaveLength(10);
  expect(steam({ prop: 'basket' })).toHaveLength(3);
  expect(steam({ steams: undefined })).toEqual([]);
  // Where nothing may move by itself, and from too far to tell.
  expect(steam({}, { time: 0 })).toEqual([]);
  expect(steam({}, {}, 18.5)).toEqual([]);
  const blown = (east: number) =>
    steam({}, { weather: { rain: 0, wind: { dir: [east, 0], strength: 1 } } });
  expect(Math.max(...blown(1))).toBeGreaterThan(Math.max(...blown(-1)) + 3);
});

it('keeps the brackets round a vendor whom the camera follows clear of light and steam', () => {
  const vendor = (over: object) =>
    vendorAt(0, {
      ...person({ figure: 'basket' }),
      peddler: { id: 'x', label: 'X', prop: 'basket', parasol: 0, lamp: 0, ...over },
    });
  const brackets = (one: VisibleAgent) =>
    draw(frameOf([one], {}, { time: 100, followed: one }))
      .filter(({ colors }) => colors[0] === 0xffd35c)
      .map(({ col }) => col);
  const plain = brackets(vendor({}));
  expect(plain).toHaveLength(2);
  expect(brackets(vendor({ lamp: 1, steams: true }))).toEqual(plain);
});

it('leaves the scoop a child dropped where it fell, in the color it had in their hand', () => {
  for (let inspectionId = 72600; inspectionId < 72620; inspectionId++) {
    const child = { ...person({ figure: 'child' }), inspectionId };
    const [held] = draw(frameOf([agent(0, 0, { ...child, holds: 'cone' })]));
    const shown = draw(frameOf([agent(0, 0, { ...child, dropped: at(1.5, 0) })]));
    const [scoop, ...more] = shown.filter(({ cols }) => cols === 3);
    expect(more).toEqual([]);
    expect(scoop!.colors[0]).toBe(SERVED_COLORS[(held!.flags >> Flag.beacon) & 15]);
  }
});

it('leaves that scoop where it is while the child walks off', () => {
  glide();
  const child = { ...person({ figure: 'child' }), inspectionId: 72600 };
  const spots = Array.from({ length: 30 }, (_, i) => {
    const shown = draw(frameOf([agent(-0.05 * i, 0, { ...child, dropped: at(1.5, 0) })]));
    const { col, row } = shown.find(({ cols }) => cols === 3)!;
    return `${col}/${row}`;
  });
  expect(new Set(spots).size).toBe(1);
});

it('sets the buckets of a vendor who sells down before them, without their pole', () => {
  const vendor = (paint: number, stand?: { ready: boolean; served: number }) => ({
    ...person({ figure: 'pole-buckets', paint }),
    peddler: { id: 'x', label: 'X', prop: 'pole-buckets' as const, parasol: 0, lamp: 0, stand },
  });
  const sells = vendor(3, { ready: true, served: 0 });
  expect(count('[', sells)).toBe(2);
  // Each a step of its own, so that every one is drawn anew.
  sells.people![0]!.flap = 2;
  expect(count('|', sells)).toBe(0);
});

it('gives a vendor on foot no bag of their own, selling or not', () => {
  for (const prop of ['pole-buckets', 'basket', 'head-tray', 'chest-tray'] as const)
    for (const stand of [undefined, { ready: true, served: 0 }]) {
      const peddler = { id: 'x', label: 'X', prop, parasol: 0, lamp: 0, stand };
      const made = stamps.length;
      for (let i = 0; i < 40; i++)
        looks({ ...person({ figure: prop, paint: 3 }), peddler, inspectionId: 72400 + i }, 0);
      const drawn = stamps.slice(made).flatMap((stamp) => stamp.split(','));
      expect(drawn.filter((cell) => cell === String(letter('&')))).toEqual([]);
    }
});

/** What each work puts in someone's hands, and whether they are at it all the time. */
const crew = (work?: StreetWork, inspectionId = 72500): Partial<VisibleAgent> => ({
  ...person({ kind: 'crew' }),
  work,
  inspectionId,
});

it('has each of a crew at work in their own time, and none while the clock stands at 0', () => {
  const at = (work: StreetWork, time: number, id?: number) => {
    const parts = draw(frameOf([agent(0, 0, crew(work, id))], {}, { time }));
    return JSON.stringify([parts, sheetAt]);
  };
  const idle = draw(frameOf([agent(0, 0, crew())])).length;
  for (const work of ['dig', 'drill', 'rake', 'load', 'go'] as const) {
    const times = [100, 100.3, 100.6, 100.9, 101.2];
    expect(new Set(times.map((time) => at(work, time))).size, work).toBeGreaterThan(1);
    expect(new Set([1, 2, 3, 4, 5].map((id) => at(work, 100, id))).size, work).toBeGreaterThan(1);
    expect(draw(frameOf([agent(0, 0, crew(work))])).length, work).toBeGreaterThan(idle);
    const still = [0, 0].map(() => at(work, 0));
    expect(still[0], work).toBe(still[1]);
  }
  // A few blows and a pause, and one can see them from each zoom that shows the tool.
  const blows = Array.from({ length: 80 }, (_, i) => at('hammer', 100 + i / 10));
  expect(new Set(blows).size).toBe(2);
  expect(blows.filter((look, i) => i && look !== blows[i - 1]).length).toBeGreaterThan(20);
  expect(at('stop', 100)).toBe(at('stop', 104));
  // Whoever leans on something looks aside at times.
  const looks = Array.from({ length: 60 }, (_, i) => at('lean', 100 + i));
  expect(new Set(looks).size).toBeGreaterThan(2);
  expect(looks.filter((look, i) => i && look !== looks[i - 1]).length).toBeLessThan(24);
});

it('swings a shovel evenly round to the heap, and the soil flies on to it', () => {
  glide();
  const heap = 3;
  /** Where the soil is, in characters from the first of whoever throws it, as they get on. */
  const soil = Array.from({ length: 87 }, (_, i) => {
    const throws = { to: at(0, heap), what: 'soil' as const };
    const digger = agent(0, 0, { ...crew('dig'), worked: 5 + i / 87, throws });
    const parts = draw(frameOf([digger]));
    return parts.find(({ colors }) => colors.includes(WORKS.soil));
  });
  // At no time is it gone in between, or somewhere else at once.
  const way = soil.filter((part) => part !== undefined);
  expect(way.length).toBeGreaterThan(30);
  expect(soil.slice(soil.indexOf(way[0])).indexOf(undefined)).toBe(way.length);
  for (const [i, { col, row }] of way.slice(1).entries())
    expect(Math.hypot(col - way[i]!.col, row - way[i]!.row)).toBeLessThan(1);
  // They face right, and the heap is below them; before, it is in front of them.
  const [first, last] = [way[0]!, way.at(-1)!];
  expect(first.col - last.col).toBeGreaterThan(2);
  expect(last.row - first.row).toBeGreaterThan(3);
});

it('has whoever goes elsewhere carry their tool beside them', () => {
  const walks = { ...crew(), carries: 'dig' as const };
  const [bare, shovel] = [crew(), walks].map((one) => draw(frameOf([agent(0, 0, one)])).length);
  expect(shovel).toBe(bare! + 1);
});

it('shows the edge of a sign that turns round', () => {
  const colors = (worked: number) =>
    draw(frameOf([agent(0, 0, { ...crew('go'), worked })])).flatMap((part) => part.colors);
  const signs = [0.2, 1].map((worked) => colors(worked).filter((c) => c === CREW.go).length);
  expect(signs[0]).toBeLessThan(signs[1]!);
  expect(signs[0]).toBeGreaterThan(0);
});

it('holds the flag of a flagger out beside them, however small they are', () => {
  for (const zoom of [21, 20, 19, 18, 17.8]) {
    const parts = draw(frameOf([agent(0, 0, crew('stop'))], { camera: { ...camera, zoom } }));
    expect(parts.length, String(zoom)).toBeGreaterThan(1);
    // Facing right, their right is down the screen.
    expect(Math.max(...parts.map(({ row }) => row)), String(zoom)).toBeGreaterThan(parts[0]!.row);
  }
});

/** The drawing of someone, over whatever light they have, and what is on it: a character and its role in turn. */
const freshOf = (one: VisibleAgent, zoom: number) => {
  programs.optional!.set('agents', { info: { program: {}, uniformSetters: {} } });
  const them = draw(frameOf([one], { camera: { ...camera, zoom } })).at(-1)!;
  return { ...them, cells: stamps.at(-1)!.split(',').map(Number) };
};

const enforcer = (work?: StreetWork, more: Partial<VisibleAgent> = {}): Partial<VisibleAgent> => ({
  ...person({ kind: 'enforcer' }),
  work,
  inspectionId: 72550,
  ...more,
});
/** Them, facing so many degrees clockwise from the right. */
const enforcerAt = (degrees: number, work: StreetWork, more: Partial<VisibleAgent> = {}) => {
  const [cos, sin] = [Math.cos, Math.sin].map((of) => of((degrees * Math.PI) / 180));
  return agent(0, 0, { ahead: at(cos!, sin!), side: at(-sin!, cos!), ...enforcer(work, more) });
};

it('draws a traffic enforcer larger than life in a cap, a vest and gloves, near and far', () => {
  for (const zoom of [21, 20, 19.5, 19, 18]) {
    const view = { camera: { ...camera, zoom } };
    const [other] = draw(frameOf([agent(0, 0, person())], view));
    for (const work of ['halt', 'beckon', 'beckon-both'] as const) {
      const [stands, ...rest] = draw(frameOf([agent(0, 0, enforcer(work))], view));
      expect(rest, `${zoom}`).toEqual([]);
      const larger = stands!.cols * stands!.rows - other!.cols * other!.rows;
      // Up close others are as large by now, but not those from afar.
      expect(larger, `${zoom}`).toBeGreaterThanOrEqual(zoom < 19.5 ? 6 : 0);
      expect(Math.min(stands!.cols, stands!.rows), `${zoom}`).toBeGreaterThanOrEqual(5);
      expect(stands!.colors, `${zoom}`).toEqual([ENFORCER.vest, ENFORCER.sleeves, ENFORCER.cap]);
    }
  }
  // Where a street is only a few characters wide they are a mark in the color of the vest.
  const [mark] = draw(
    frameOf([agent(0, 0, enforcer('halt'))], { camera: { ...camera, zoom: 17 } }),
  );
  // One character, and the margin round it.
  expect([mark!.cols, mark!.rows, mark!.colors[0]]).toEqual([3, 3, ENFORCER.vest]);
});

it('has their right hand signal whichever way they face, and lights the wand in it', () => {
  for (const zoom of [21, 20, 18])
    for (const degrees of [0, 45, 90, 135, 180, 225, 270, 315])
      for (const work of ['halt', 'beckon', 'beckon-both'] as const) {
        const them = enforcerAt(degrees, work, { wand: true });
        const { cols, rows, cells } = freshOf(them, zoom);
        const [cos, sin] = [Math.cos, Math.sin].map((of) => of((degrees * Math.PI) / 180));
        let [ahead, right] = [0, 0];
        for (let i = 0; i < cols * rows; i++) {
          if (cells[i * 2 + 1] !== Role.signal) continue;
          // Characters are about 1.6 times as high as wide.
          const [x, y] = [(i % cols) - (cols >> 1), (Math.floor(i / cols) - (rows >> 1)) * 1.6];
          ahead += x * cos! + y * sin!;
          right += y * cos! - x * sin!;
        }
        const [most, least] = work === 'halt' ? [ahead, right] : [right, ahead];
        expect(most, `${work}, ${degrees}, zoom ${zoom}`).toBeGreaterThan(Math.abs(least));
      }
});

it('has the wand light the street round their feet, or before them while they halt it', () => {
  const lit = (work: StreetWork | undefined, zoom: number, wand = true, time = 0) => {
    const them = agent(0, 0, enforcer(work, wand ? { wand } : {}));
    const shown = draw(frameOf([them], { camera: { ...camera, zoom } }, { time }));
    const stands = shown.at(-1)!;
    const middle = ({ col, cols }: Instance) => col + cols / 2;
    return shown.slice(0, -1).map((pool) => {
      expect(pool.flags & Flag.bare).toBeTruthy();
      return { cols: pool.cols, ahead: middle(pool) - middle(stands), paint: pool.colors[0]! };
    });
  };
  for (const zoom of [21, 20, 19, 18]) {
    const [halts, waves, walks] = (['halt', 'beckon', undefined] as const).map((work) => {
      const pools = lit(work, zoom);
      expect(pools, `${zoom}`).toHaveLength(1);
      return pools[0]!;
    });
    // They face right, and it is as wide as a few people, and amber.
    expect(halts!.ahead, `${zoom}`).toBeGreaterThan(1);
    for (const { ahead } of [waves!, walks!]) expect(Math.abs(ahead), `${zoom}`).toBeLessThan(2);
    expect(waves!.cols, `${zoom}`).toBeGreaterThanOrEqual(9);
    const [red, green, blue] = [16, 8, 0].map((bits) => (waves!.paint >> bits) & 255);
    expect([red! > 1.4 * green!, green! > 3 * blue!]).toEqual([true, true]);
    expect(lit('halt', zoom, false)).toEqual([]);
  }
  expect(lit('halt', 17)).toEqual([]);
  // It holds still while their arm goes on.
  const steady = [100.1, 100.5, 100.7, 100.9].map((time) => lit('beckon', 20, true, time)[0]);
  for (const pool of steady) expect(pool!.cols).toBe(steady[0]!.cols);
  expect(new Set(steady.map((pool) => pool!.paint)).size).toBe(1);
});

it('has them begin a turn with its first wave, and stand still where the clock does', () => {
  const at = (work: StreetWork, time: number) => {
    draw(frameOf([agent(0, 0, enforcer(work))], {}, { time }));
    return stampsAt.join();
  };
  const still = at('beckon', 0);
  expect(at('beckon', 0)).toBe(still);
  const waves = Array.from({ length: 10 }, (_, i) => at('beckon', 100.33 + i / 10));
  expect(waves[0]).toBe(still);
  expect(new Set(waves).size).toBe(4);
  // The palm goes up at once, and is held there.
  const holds = Array.from({ length: 10 }, (_, i) => at('halt', 101.33 + i / 10));
  expect(new Set(holds)).toEqual(new Set([at('halt', 0)]));
  expect(at('beckon', 102.4)).toBe(still);
});

it('puts them over the vehicles that wait round them, whole, and with one shadow', () => {
  const colors = [ENFORCER.vest, ENFORCER.sleeves, ENFORCER.cap];
  for (const gliding of [false, true]) {
    if (gliding) glide();
    for (const zoom of [21, 19, 18]) {
      const all = [
        agent(0, 0, enforcer('beckon')),
        car(0.5, 0.4, { vehicle: 'truck', inspectionId: 1 }),
        car(-1, 0, { parked: true, inspectionId: 2 }),
      ];
      const shown = draw(frameOf(all, { camera: { ...camera, zoom } }));
      // What is parked comes last, but only names go over it there.
      const last = shown.filter(({ flags }) => !(flags & Flag.off)).at(-1)!;
      expect(last.colors, `${zoom}`).toEqual(colors);
      expect(last.hidden, `${zoom}`).toBe(false);
    }
  }
  // Their arms don't shake it.
  const shadows = [100, 100.5, 100.7, 104].map((time) => {
    draw(frameOf([agent(0, 0, enforcer('beckon'))], {}, { time }));
    return casters.all().map((cast) => [...cast]);
  });
  expect(shadows[0]).toHaveLength(1);
  for (const shadow of shadows) expect(shadow).toEqual(shadows[0]);
});

it('has them walk in and out in their vest and cap, with nothing in their hands but the wand', () => {
  for (const zoom of [21, 20, 19, 18])
    for (const wand of [false, true])
      for (let id = 0; id < 12; id++) {
        const them = enforcer(undefined, { inspectionId: 72560 + id, ...(wand && { wand }) });
        const { colors, cells } = freshOf(agent(0, 0, them), zoom);
        expect([colors[0], colors[2]], `${zoom}`).toEqual([ENFORCER.vest, ENFORCER.cap]);
        const glyphs = Array.from(cells).filter((_, i) => !(i & 1));
        for (const glyph of ['&', '"']) expect(glyphs).not.toContain(letter(glyph));
        const lit = Array.from(cells).filter((role, i) => i & 1 && role === Role.signal);
        expect(lit.length > 0, `${zoom}`).toBe(wand);
      }
});

it('dresses a firefighter in a helmet and a banded coat, with no hat, bag or pack of their own', () => {
  const at = { figure: 'adult', kind: 'firefighter', paint: 3, lateral: 0, back: 0 } as const;
  for (const zoom of [21, 20, 19.5]) {
    const made = stamps.length;
    for (let i = 0; i < 40; i++) {
      const one = { people: [{ ...at, flap: 0 }], inspectionId: 72700 + i };
      const [shown] = draw(frameOf([agent(0, 0, one)], { camera: { ...camera, zoom } }));
      expect(shown!.colors).toEqual([FIRE_CREW.coat, FIRE_CREW.band, FIRE_CREW.helmet]);
    }
    // All of them are the same, and somebody else is not.
    expect(new Set(stamps.slice(made)).size, String(zoom)).toBeLessThan(2);
    const [drawing] = stamps.slice(made);
    if (drawing) expect(madeOf(drawing)).toContainEqual(['=', Role.accent]);
  }
  const far = { camera: { ...camera, zoom: 18 } };
  const [dot] = draw(frameOf([agent(0, 0, { people: [{ ...at, flap: 0 }] })], far));
  expect(dot!.colors[0]).toBe(FIRE_CREW.helmet);
});

it('braces whoever holds a hose behind its nozzle, and leaves the hose at their feet', () => {
  const holds = crew('hose', 72800);
  holds.people = [{ ...holds.people![0]!, kind: 'firefighter' }];
  for (const zoom of [21, 20, 19.5, 18.5]) {
    const all = draw(frameOf([agent(0, 0, holds)], { camera: { ...camera, zoom } }, { time: 100 }));
    const [body, ...tool] = all;
    expect(body!.flags & Flag.bare, String(zoom)).toBeTruthy();
    // Straight ahead of them, which is to the right.
    const nozzle = tool.find(({ colors }) => colors[0] === FIRE_CREW.nozzle)!;
    expect(nozzle.col, String(zoom)).toBeGreaterThan(body!.col);
    expect(nozzle.row + nozzle.rows / 2, String(zoom)).toBeCloseTo(body!.row + body!.rows / 2, 5);
  }
});

it('throws a bucket back and forth, and its water 2 to 3 m ahead over whatever is there', () => {
  const thrower = { ...person(), work: 'bucket', inspectionId: 72900 } as const;
  for (const zoom of [21, 20, 19.5]) {
    const flights: number[] = [];
    /** When each place got its water, s. */
    const lit = new Map<string, number[]>();
    let [far, back, before] = [0, false, new Set<string>()];
    for (let time = 100; time < 104; time += 0.05) {
      const frame = frameOf([agent(0, 0, thrower)], { camera: { ...camera, zoom } }, { time });
      const all = draw(frame);
      const body = all[0]!;
      const middle = body.col + body.cols / 2;
      const water = all.filter(({ flags }) => flags & CellBit.bird);
      flights.push(water.length);
      for (const { col, cols, colors } of water) {
        expect(colors[0]).toBe(BUCKET.water);
        const ahead = (col + cols / 2 - middle) * frame.box[0] * frame.metersPerPx;
        expect(ahead, String(zoom)).toBeGreaterThan(1);
        far = Math.max(far, ahead);
      }
      // The full bucket goes far back first.
      back ||= all.some(({ col, colors }) => colors[0] === BUCKET.water && col < middle - 1);
      const now = new Set(water.map(({ col, row }) => `${col}/${row}`));
      for (const key of now) if (!before.has(key)) lit.set(key, [...(lit.get(key) ?? []), time]);
      before = now;
    }
    expect(Math.max(...flights), String(zoom)).toBeGreaterThan(2);
    expect(Math.min(...flights), String(zoom)).toBe(0);
    expect(far, String(zoom)).toBeGreaterThan(2);
    expect(far, String(zoom)).toBeLessThan(4);
    expect(back, String(zoom)).toBe(true);
    // Nor does any place get brighter more than twice within a second.
    for (const times of lit.values())
      times.forEach((from, i) => expect((times[i + 2] ?? Infinity) - from).toBeGreaterThan(1));
  }

  // It begins as they get there, and is done within the 1.5 s they stop for: the last of the water is
  // the furthest. On their way they only hold the bucket.
  const water = (worked: number, x: number, flap: number) => {
    const one = agent(x, 0, { ...thrower, inspectionId: 72901, flap, worked });
    const all = draw(frameOf([one], {}, { time: 200 + worked }));
    return all.filter(({ flags }) => flags & CellBit.bird).length;
  };
  const steps = Array.from({ length: 15 }, (_, i) => i);
  expect(steps.map((i) => water(0, 0.24 * i, i % 2))).toEqual(steps.map(() => 0));
  expect(steps.map((i) => water(i / 10, 0, 0) > 0)).toEqual(steps.map((i) => i >= 8));
});

it('has whoever brings out their garbage carry one bag, and nothing else', () => {
  for (const zoom of [21, 20, 19.5]) {
    const made = stamps.length;
    for (let i = 0; i < 40; i++)
      draw(
        frameOf([agent(0, 0, { ...person(), bag: true, inspectionId: 72600 + i })], {
          camera: { ...camera, zoom },
        }),
      );
    const bags = stamps
      .slice(made)
      .map((stamp) => stamp.split(',').filter((cell) => cell === String(letter('&'))).length);
    expect(new Set(bags), String(zoom)).toEqual(new Set([1]));
  }
});

it('has whoever brings it hold it beside them once they are a single character', () => {
  const at = (over: Partial<VisibleAgent>, zoom: number) =>
    draw(frameOf([agent(0, 0, { ...person(), ...over })], { camera: { ...camera, zoom } }));
  for (const zoom of [19, 18.6]) {
    const [them, bag, ...others] = at({ bag: true }, zoom);
    expect([at({}, zoom).length, others.length]).toEqual([1, 0]);
    expect(Math.abs(bag!.row - them!.row) + Math.abs(bag!.col - them!.col)).toBeGreaterThan(0);
  }
});

it('has a bag swung back once and thrown ahead, and then empty hands', () => {
  for (const zoom of [20.5, 19, 18.6]) {
    /** How far ahead of whoever throws it the bag is, characters: it is drawn after their arm. */
    const at = (worked: number) => {
      const who = agent(0, 0, { ...crew('load'), worked });
      const parts = draw(frameOf([who], { camera: { ...camera, zoom } }, { time: 100 }));
      return parts.length > 1 ? parts.at(-1)!.col - parts[0]!.col : undefined;
    };
    const [back, away, far, ...gone] = [0.5, 0.85, 1.2, 1.4, 1.6, 9].map(at);
    expect(back, String(zoom)).toBeLessThan(away!);
    expect(far, String(zoom)).toBeGreaterThan(away!);
    expect(gone, String(zoom)).toEqual([undefined, undefined, undefined]);
  }
});

it('gives nobody a bag of their own who only comes out of their house', () => {
  const ways = (kind?: 'home') => {
    const drawings = Array.from({ length: 40 }, (_, i) => {
      draw(frameOf([agent(0, 0, { ...person({ kind }), inspectionId: 72700 + i })]));
      return String(sheetAt[0]);
    });
    return new Set(drawings).size;
  };
  // With or without a cap, but no backpack nor shoulder bag.
  expect(ways('home')).toBeLessThan(ways() - 1);
});

it('lays what is dug up under whoever is there, and on the characters of the ground', () => {
  const thing = (kind: WorksThing['kind'], x = 0) =>
    agent(x, 0, { prop: 'works', works: { kind, length: 4, width: 2, amount: 1 } });
  const digger = agent(0, 0, crew('dig'));
  const [pit, ...others] = draw(frameOf([digger, thing('pit')]));
  expect(pit!.cols).toBeGreaterThan(9);
  expect(others.length).toBeGreaterThan(1);
  // Nor do they clear a margin out of it, or go missing beside each other or by the roller.
  const parked = agent(0.8, 0, { kind: 'vehicle', vehicle: 'roller', parked: true });
  const close = draw(frameOf([parked, agent(0, 0.1, crew('dig')), digger, agent(0.3, 0, crew())]));
  const whole = close.filter(({ flags }) => flags & Flag.whole);
  expect(whole.length).toBeGreaterThanOrEqual(3);
  expect(whole.every(({ flags }) => flags & Flag.bare)).toBe(true);
  // Nor does it hide a car, or a car all of it.
  const { cols } = draw(frameOf([car(0, 0)]))[0]!;
  const both = draw(frameOf([car(0, 0), thing('pit')])).map((one) => one.cols);
  expect([both[0], both.at(-1)]).toEqual([pit!.cols, cols]);
  // Each in whole characters of the ground, wherever the map has been moved to.
  glide();
  const [still] = draw(frameOf([thing('cone', 0.13)]));
  expect([still!.col % 1, still!.row % 1]).toEqual([0, 0]);
  // From afar there is only the pit.
  const kinds = ['pit', 'soil', 'gravel', 'cone', 'sack'] as const;
  const from = (zoom: number, dpr = 1) =>
    kinds.map((kind) => draw(frameOf([thing(kind)], { camera: { ...camera, zoom }, dpr })).length);
  expect(from(17)).toEqual([1, 0, 0, 0, 0]);
  // From where the rest has its name in the tooltip it is drawn, on any screen.
  expect(ROUND.sacks).toBe(REPAIR.near);
  for (const dpr of [0.75, 0.9, 1, 1.25, 1.5, 1.75, 2, 2.625, 3])
    expect(from(REPAIR.near, dpr), `${dpr}`).toEqual([1, 1, 1, 1, 1]);
});

it('throws up what is in a pothole from right when the drawn wheel is in it', () => {
  const works = { kind: 'pothole', length: 1.4, width: 1, amount: 1, look: 3 } as const;
  const hit = { at: 50, speed: 9, way: 1, full: 1, reach: 2.6 } as const;
  /** All but the hole itself, `age` s after that wheel. */
  const flies = (age: number, more: object = { hit }, over: Partial<DrawingFrame> = {}) =>
    draw(
      frameOf(
        [agent(0, 0, { ...heads(0), prop: 'works', works: { ...works, ...more } })],
        {},
        { time: 9, clock: { at: 0, drawn: 50 + age }, ...over },
      ),
    ).slice(1);
  expect([flies(-0.05), flies(2), flies(0.1, {})]).toEqual([[], [], []]);
  expect(flies(0.1).length).toBeGreaterThan(8);
  // Nothing moves by itself while the clock stands.
  expect(flies(0.1, { hit }, { time: 0 })).toEqual([]);
  // The water comes down on whoever stands there, and lies under them after that.
  const over = draw(
    frameOf(
      [
        agent(0, 0, { ...heads(0), prop: 'works', works: { ...works, hit } }),
        agent(0, 2, { kind: 'person', inspectionId: 5 }),
      ],
      {},
      { time: 9, clock: { at: 0, drawn: 50.1 } },
    ),
  ).map(({ cols, rows }) => cols * rows > 9);
  // The hole, whoever is there, and then the drops.
  expect(over.filter(Boolean).length).toBe(2);
  expect(over.length - over.lastIndexOf(true)).toBeGreaterThan(8);
  // The hole keeps to the ground's characters, and what flies out of it goes between them.
  glide();
  const [still] = draw(frameOf([agent(0.13, 0, { prop: 'works', works })]));
  expect([still!.col % 1, still!.row % 1]).toEqual([0, 0]);
  expect(flies(0.1).some(({ col, row }) => col % 1 || row % 1)).toBe(true);
});

it('turns a long pit with its street, so that its ends stay in the lane', () => {
  const zoomed = { ...camera, zoom: 19 };
  const [length, width] = [46, 2.6];
  // How large one character of the ground is, m.
  const [col, row] = [7, 11].map((px) => px * metersPerCssPx(zoomed)) as [number, number];
  /** How many more characters across and down it takes up than it is long at that angle. */
  const over = (degrees: number) => {
    const turn = (degrees * Math.PI) / 180;
    const [x, y] = [Math.cos(turn), Math.sin(turn)];
    const strip = agent(0, 0, {
      ...{ ahead: at(x, y), side: at(-y, x), prop: 'works' },
      works: { kind: 'pit', length, width, amount: 1 },
    });
    const [{ cols, rows }] = draw(frameOf([strip], { camera: zoomed })) as [Instance];
    return [cols - (length * x + width * y) / col, rows - (length * y + width * x) / row] as const;
  };
  const level = over(0);
  for (let degrees = 1; degrees <= 90; degrees++)
    for (const i of [0, 1] as const)
      expect(Math.abs(over(degrees)[i] - level[i]), `${degrees}`).toBeLessThan(1.6);
});

it('has nothing go missing while the days fly by and all of it is drawn anew', () => {
  const thing = (i: number, works: Partial<WorksThing>) =>
    agent(i * 24 - 48, 0, { drawSeed: -i, prop: 'works', works: { kind: 'lot', length: 40, width: 40, ...works } }); // prettier-ignore
  const day = (at: number) => [
    ...[1, 2].map((i) => thing(i, { length: 40 + at })),
    thing(3, { kind: 'building', length: 22, width: 14, stage: 'deck', high: 6.4, amount: at / 9 }), // prettier-ignore
  ];
  for (let i = 0; i < 4; i++) draw(frameOf(day(0)));
  for (let at = 1; at < 9; at++) {
    const made = stamps.length;
    expect(draw(frameOf(day(at))).length, `${at}`).toBe(3);
    // The first of the lots, and the building.
    expect(stamps.length - made).toBe(2);
  }
});

it('draws a heap anew only now and then while it grows', () => {
  const heap = (size: number) =>
    agent(0, 0, { prop: 'works', works: { kind: 'soil', length: 3 * size, width: size, amount: size } }); // prettier-ignore
  const made = stamps.length;
  for (let i = 0; i <= 100; i++) draw(frameOf([heap(0.5 + i / 1000)]));
  expect(stamps.length - made).toBeLessThan(6);
});

it('opens a garbage truck only while they load it, whoever it is', () => {
  for (const inspectionId of [1, 2, 3, 4]) {
    const truck = (loading?: true) =>
      looks({ kind: 'vehicle', vehicle: 'garbagetruck', paint: 3, inspectionId, loading }, 0)[0];
    const bags = (look = '') => look.split(',').filter((cell) => cell === String(letter('&')));
    expect(bags(truck()).length).toBe(0);
    expect(bags(truck(true)).length).toBeGreaterThan(1);
  }
});

it('has sacks on a truck that brings something, and on others whatever they carry', () => {
  const beds = (loading?: true) =>
    [1, 2, 3, 4, 5, 6, 7, 8].map((inspectionId) =>
      String(looks({ kind: 'vehicle', vehicle: 'truck', paint: 3, inspectionId, loading }, 0)[0]),
    );
  expect(new Set(beds()).size).toBeGreaterThan(2);
  expect(new Set(beds(true)).size).toBe(1);
  expect(beds()).toContain(beds(true)[0]);
});

it('shows whoever pushes a cart behind it, whichever way it goes and however large it is', () => {
  glide();
  for (const prop of ['box-cart', 'fry-cart', 'flatbed-cart'] as const)
    for (const zoom of [21, 20.6, 20, 19.5, 18.5])
      for (let turn = 0; turn < 24; turn++) {
        const [x, y] = [Math.cos((turn * Math.PI) / 12), Math.sin((turn * Math.PI) / 12)];
        const seller = agent(0.13 * turn, 0, {
          ...{ ahead: at(0.13 * turn + x, y), side: at(0.13 * turn - y, x) },
          peddler: { id: 'x', label: 'X', prop, parasol: 0, lamp: 0 },
        });
        const shown = draw(frameOf([seller], { camera: { ...camera, zoom } }));
        expect(shown, `${prop} ${zoom} ${turn}`).toHaveLength(2);
      }
});

it('dresses people differently, and each always the same', () => {
  const dress = (inspectionId: number) => looks({ ...person(), inspectionId }, 0)[0];
  const [first, again] = [0, 1].map(() => Array.from({ length: 40 }, (_, i) => dress(73000 + i)));
  expect(first).toEqual(again);
  expect(new Set(first).size).toBeGreaterThan(4);
  const plain = dress(73000);
  for (const kind of ['elder', 'worker'] as const)
    expect(looks({ ...person({ kind }), inspectionId: 73000 }, 0)[0]).not.toBe(plain);
});

it('opens an umbrella from its owner to a small one to a whole one', () => {
  const opening = [0.1, 0.5, 0.9].map(
    (open) =>
      looks(person({ figure: 'umbrella', canopy: { open, figure: 'adult', paint: 1 } }), 0)[0]!
        .length,
  );
  expect(opening[2]).toBeGreaterThan(opening[1]!);
  expect(new Set(opening).size).toBe(3);
});

it('lets whoever only sways where they stand idle, and nobody who walks', () => {
  const idles = (move: (time: number) => number, flap: (time: number) => number, id: number) => {
    const sizes = new Set<string>();
    for (let time = 1; time < 12; time += 0.1) {
      const one = agent(move(time), 0, { inspectionId: id, flap: flap(time) });
      draw(frameOf([one], {}, { time }));
      if (time > 3) sizes.add(stampsAt.join());
    }
    return sizes.size;
  };
  const still = idles(() => 0, () => 0, 9001); // prettier-ignore
  expect(still).toBeGreaterThan(1);
  // The same person, swaying as a crowd on a river bank does.
  expect(idles((time) => Math.sin(time * 1.3) * 0.3, () => 0, 9001)).toBe(still); // prettier-ignore
});

it('keeps a parasol over its cart, and an egret on its carabao, with people at their edge', () => {
  const peddler = { id: 'a', label: '', prop: 'box-cart', parasol: 1, lamp: 0 } as const;
  for (let turn = 0; turn < 8; turn++) {
    const [x, y] = [Math.cos((turn * Math.PI) / 4), Math.sin((turn * Math.PI) / 4)];
    const seller = agent(0, 0, { peddler, ahead: at(x, y), side: at(-y, x) });
    const [cart, parasol] = draw(frameOf([seller])).map(({ flags }) => !!(flags & Flag.bare));
    expect([cart, parasol], `${turn}`).toEqual([false, true]);
  }
  const ridden = agent(0, 0, {
    kind: 'vehicle',
    vehicle: 'carabao',
    inspectionId: 71300,
    rider: { drawSeed: -7, back: 0.3 },
  });
  const shown = draw(frameOf([ridden, agent(0, 1.4, {})]));
  // The carabao again over them, and then its egret.
  expect(shown.at(-1)).toMatchObject({ cols: shown[1]!.cols, rows: shown[1]!.rows });
  expect(shown).toHaveLength(5);
});

it('shows an egret on a carabao as long as there is more to that than one character', () => {
  const carabao = { vehicle: 'carabao', inspectionId: 71301 } as const;
  const rider = { drawSeed: -8, back: 0.3 };
  for (const [zoom, more] of [
    [21, 1],
    [20, 1],
    [19.5, 1],
    [19, 1],
    [18, 0],
  ] as const) {
    const at = { camera: { ...camera, zoom } };
    const [plain, ridden] = [{}, { rider }].map((over) =>
      draw(frameOf([agent(0, 0, { ...carabao, ...over, people: [] })], at)),
    );
    expect(ridden!.length - plain!.length, `${zoom}`).toBe(more);
    // Its margin would take a piece out of the animal.
    if (more) expect(ridden!.at(-1)!.flags & Flag.bare).toBeTruthy();
  }
});

it('has an egret on foot walk under the trees, and one in the air fly over them', () => {
  const on = (bird: VisibleAgent['bird']) =>
    draw(frameOf([agent(0, 0, { kind: 'bird', drawSeed: -9, bird: bird! })]))[0]!.flags &
    (CellBit.bird | CellBit.person);
  expect(on({ species: 'egret', pose: 0 })).toBe(CellBit.bird);
  expect(on({ species: 'egret', pose: 2, afoot: true })).toBe(CellBit.person);
});

it('keeps the carabao whole under an egret that is only a mark', () => {
  const bird = (zoom: number, more: object) =>
    draw(
      frameOf(
        [agent(0, 0, { kind: 'bird', drawSeed: -9, bird: { species: 'egret', pose: 0, ...more } })],
        { camera: { ...camera, zoom } },
      ),
    )[0]!.flags & Flag.bare;
  expect(bird(19, {})).toBe(0);
  for (const near of [{ pose: 2 }, { flees: true }, { flutters: true }])
    expect([21, 19].map((zoom) => !!bird(zoom, near))).toEqual([false, true]);
});

it.each(['steps', 'glides'])('keeps an egret at one place on a carabao that %s', (how) => {
  if (how === 'glides') glide();
  for (const zoom of [20, 19.5, 19]) {
    const places = new Set<string>();
    for (let east = 0; east < 6; east += 0.07) {
      const one = agent(east, 0.4 * east, {
        ...{ vehicle: 'carabao', inspectionId: 71302, people: [] },
        rider: { drawSeed: -8, back: 0.3 },
      });
      const [animal, egret] = draw(frameOf([one], { camera: { ...camera, zoom } })).slice(-2);
      const off = [egret!.col - animal!.col, egret!.row - animal!.row];
      // Whole characters apart, or the picture of one would rub on the other's.
      for (const by of off) expect(Math.abs(by - Math.round(by))).toBeLessThan(1e-4);
      places.add(off.map(Math.round).join());
    }
    expect(places.size, `${zoom}`).toBe(1);
  }
});

it('keeps an egret on its carabao with others laid out before them', () => {
  const cars = [1, 2, 3].map((i) => agent(-4 * i, 6, { vehicle: 'car', inspectionId: i }));
  const ridden = agent(3, 1, {
    ...{ vehicle: 'carabao', inspectionId: 71302, people: [] },
    rider: { drawSeed: -8, back: 0.3 },
  });
  const apart = (agents: VisibleAgent[]) => {
    const [animal, egret] = draw(frameOf(agents, { camera: { ...camera, zoom: 20 } })).slice(-2);
    return [egret!.col - animal!.col, egret!.row - animal!.row];
  };
  expect(apart([...cars, ridden])).toEqual(apart([ridden]));
});

it('shows every bat of a stream, close together as they fly', () => {
  const bats = [0, 1, 2].map((i) =>
    agent(1.1 * i, 0, { kind: 'bird', drawSeed: -20 - i, bird: { species: 'bat', pose: 0 } }),
  );
  const flags = (zoom: number) =>
    draw(frameOf(bats, { camera: { ...camera, zoom } })).map((one) => !!(one.flags & Flag.bare));
  expect(flags(18)).toEqual([true, true, true]);
});

it('glides egrets and bats, those on foot like those in the air', () => {
  glide();
  const wild = (species: 'egret' | 'bat', more: object = {}) =>
    agent(0.31, 0.13, { kind: 'bird', drawSeed: -9, bird: { species, pose: 0, ...more } });
  for (const one of [wild('egret'), wild('egret', { pose: 2, afoot: true }), wild('bat')])
    for (const zoom of [21, 19.5]) {
      const [{ col, row }] = draw(frameOf([one], { camera: { ...camera, zoom } })) as [Instance];
      expect(Number.isInteger(col) && Number.isInteger(row)).toBe(false);
    }
});

it('has an egret step along while it walks, and beat its wings hard as it takes off', () => {
  const perched = { species: 'egret', pose: 2 } as const;
  const sheets = (seconds: number, move: number, bird: VisibleAgent['bird']) => {
    const seen = new Set<string>();
    let turns = 0;
    let last = '';
    for (let time = 100; time < 100 + seconds; time += 0.05) {
      const one = agent((time - 100) * move, 0, { kind: 'bird', drawSeed: -9, bird: bird! });
      draw(frameOf([one], {}, { time }));
      seen.add(stampsAt.join());
      turns += +(last !== stampsAt.join());
      last = stampsAt.join();
    }
    return { seen, turns };
  };
  // Its neck goes in and out at each step; whoever stands looks about now and then.
  const [walks, stands] = [0.5, 0].map((move) => sheets(4, move, perched));
  expect(walks!.seen.size).toBe(2);
  expect(walks!.turns).toBeGreaterThan(2 * stands!.turns);
  const [glides, flutters] = [{}, { flutters: true } as const].map(
    (more) => sheets(6, 6, { species: 'egret', pose: 0, ...more }).turns,
  );
  expect(flutters).toBeGreaterThan(3 * glides!);
});

it('draws what answers a click where its layer shows, and none of it out of view', () => {
  const touch = (layer: LiveTouch['layer'], x: number, glyph?: string): LiveTouch => ({
    id: 1,
    at: at(x, 0),
    seconds: 1,
    age: 0.5,
    layer,
    ...(glyph && { draw: ({ age, mark }) => mark(glyph, 4 * age, 1, 0xffffff) }),
  });
  for (const [layer, glyph, bit] of [
    ['water', '~', CellBit.boat],
    ['ground', "'", CellBit.person],
    ['over', '*', CellBit.bird],
  ] as const) {
    stamps.length = 0;
    const touches = [touch(layer, 0), touch(layer, 0, glyph), touch(layer, 400, '#')];
    const frame = frameOf([], {}, { touches });
    const { box, offset } = frame;
    const shown = draw(frame);
    expect(shown).toHaveLength(1);
    // Two characters across and one down, with a margin of one round it.
    const [col, row] = [(450 + offset[0]!) / box[0] + 2, (350 + offset[1]!) / box[1] + 1];
    expect(shown[0]).toMatchObject({ col: Math.round(col - 1.5), row: Math.round(row - 1.5) });
    expect(shown[0]!.flags).toBe(bit | Flag.bare);
    expect(stamps[0]!.split(',')[2 * 4]).toBe(String(letter(glyph)));
  }
});

const inHand = (them: VisibleAgent, over: Partial<CarriedLook> = {}): CarriedLook => ({
  agent: them,
  id: them.inspectionId!,
  up: 1,
  clear: 0,
  age: 1,
  ...over,
});
const middle = ({ row, rows }: Instance) => row + rows / 2;

it('draws whom the visitor carries once, over everything, above the shadow where they would land', () => {
  for (const them of [
    agent(0, 0, { inspectionId: 7 }),
    car(0, 0, { vehicle: 'tricycle', inspectionId: 7 }),
  ]) {
    const [alone] = draw(frameOf([them]));
    // On their way down they are in the hand and among the others at once.
    const frame = frameOf([them], {}, { carried: inHand(them), followed: them });
    const [shade, body, ...more] = draw(frame);
    expect(more).toEqual([]);
    for (const { flags } of [shade!, body!]) expect(flags & CellBit.bird).toBeTruthy();
    expect(body!.flags & Flag.bare).toBe(0);
    expect(Math.abs(middle(shade!) - middle(alone!))).toBeLessThanOrEqual(1.5);
    expect(body!.row + body!.rows).toBeLessThanOrEqual(shade!.row + 1);
  }
});

it('lifts them off the ground, and clear of a finger', () => {
  const them = agent(0, 0, { inspectionId: 7 });
  const row = (over: Partial<CarriedLook>) =>
    draw(frameOf([], {}, { carried: inHand(them, over) })).at(-1)!.row;
  expect(row({})).toBeLessThan(row({ up: 0 }));
  const { box } = frameOf([]);
  expect(Math.abs(row({}) - row({ clear: 44 }) - 44 / box[1])).toBeLessThanOrEqual(0.5);
});

it('slides whoever is in the hand and the stars of the dizzy, and leaves what a click stirs up on the grid', () => {
  glide();
  const whole = ({ col, row }: Instance) => Number.isInteger(col) && Number.isInteger(row);
  const them = agent(0.31, 0.13, { inspectionId: 7 });
  for (const held of [them, car(0.31, 0.13, { inspectionId: 7, parked: true })])
    expect(draw(frameOf([], {}, { carried: inHand(held) })).map(whole)).toEqual([false, false]);
  const dizzy = above(frameOf([{ ...them, dizzy: true }], {}, { time: 100 }));
  expect(dizzy.map(whole)).toEqual([false, false, false]);
  const touch = { id: 1, at: at(0.31, 0.13), age: 0, seconds: 1 } as const;
  const touches = (['ground', 'over'] as const).map((layer) => ({
    ...touch,
    layer,
    draw: ({ mark }: Pen) => mark('*', 0, 0, 0xffffff),
  }));
  // On the ground whoever goes by is over it, and over the trees it is over them.
  const all = draw(frameOf([them], {}, { touches }));
  expect(all.map(whole)).toEqual([true, false, true]);
  expect(all.map(({ flags }) => !!(flags & CellBit.bird))).toEqual([false, false, true]);
});

it('has one character of all that billows at a place, which gets brighter twice a second at most', () => {
  const smoke = (id: number, color: number): LiveTouch => ({
    ...{ id, at: at(0, 0), age: 0, seconds: Infinity, layer: 'over', calm: true },
    draw: ({ mark }) => mark('%', 0, 0, color, true),
  });
  const seen = (time: number, color: number) =>
    draw(frameOf([], {}, { time, touches: [smoke(1, 0x101010), smoke(2, color)] }));
  const shown = [0, 1, 0, 1, 0, 1].map((light, i) => seen(700 + i / 10, light ? 0xffffff : 0));
  expect(shown.map(({ length }) => length)).toEqual([1, 1, 1, 1, 1, 1]);
  const colors = shown.map(([one]) => one!.colors[0]);
  expect(colors[1]).toEqual(colors[3]);
  expect(colors[5]).toEqual(colors[4]);
  expect(seen(702, 0xffffff)[0]!.colors[0]).toEqual(colors[1]);
  expect(draw(frameOf([], {}, { time: 703 }))).toEqual([]);
});

it('moves what answers a click on a building with where that leans to', () => {
  const placed = (over: object, high?: number) => {
    const touch: LiveTouch = {
      ...{ id: 1, at: at(4, 0), age: 0, seconds: 1, layer: 'over', ...(high && { high }) },
      draw: ({ mark }) => mark('*', 0, 0, 0xffffff),
    };
    return draw(frameOf([], {}, { touches: [touch], ...over }))[0]!.col;
  };
  // Its middle so far to the left that the lean is some characters.
  const tilt = { middle: [-1000, 0], each: 0.02 } as const;
  expect(placed({ tilt })).toBe(placed({}));
  expect(placed({}, 6)).toBe(placed({}));
  expect(placed({ tilt }, 6)).toBeGreaterThan(placed({ tilt }, 3));
  expect(placed({ tilt }, 3)).toBeGreaterThan(placed({ tilt }));
});

it('draws a small drawing of a touch in one piece, once for all that look the same', () => {
  const leaf = { key: 'leaf', art: vi.fn((): Art => [['(#)', 'lpd']]) };
  const touch = (x: number, bare?: boolean): LiveTouch => ({
    ...{ id: 1, at: at(x, 0), age: 0, seconds: 1, layer: 'water' },
    draw: ({ art }) => art(bare ? { ...leaf, bare } : leaf, 0, 0, [0x40a050]),
  });
  stamps.length = 0;
  const shown = draw(frameOf([], {}, { touches: [touch(0), touch(4, true)] }));
  expect(leaf.art).toHaveBeenCalledTimes(1);
  expect(stamps).toHaveLength(1);
  // With a margin all round, which one that is bare leaves to the ground.
  expect(shown.map(({ cols, rows }) => [cols, rows])).toEqual([[5, 3], [5, 3]]); // prettier-ignore
  expect(shown.map(({ flags }) => flags)).toEqual([CellBit.boat, CellBit.boat | Flag.bare]);
});

it('slides what drifts by itself, in one piece, and lets boats and people go over what lies low', () => {
  glide();
  const whole = ({ col, row }: Instance) => Number.isInteger(col) && Number.isInteger(row);
  const touch = (over: Partial<LiveTouch>): LiveTouch => ({
    ...{ id: 1, at: at(0.31, 0.13), age: 0, seconds: 1, layer: 'water', under: true },
    draw({ mark }) {
      mark('(', 0, 0, 0xffffff);
      mark(')', 1, 0, 0xffffff);
    },
    ...over,
  });
  const boat = agent(0.31, 0.13, { kind: 'boat', vehicle: 'baroto', paint: 3 });
  const isBoat = ({ cols }: Instance) => cols > 3;
  const drifts = draw(frameOf([boat], {}, { touches: [touch({ glides: true })] }));
  expect(drifts.map(isBoat)).toEqual([false, false, true]);
  expect(drifts.map(whole)).toEqual([false, false, false]);
  expect(drifts[1]!.col - drifts[0]!.col).toBe(1);
  expect(drifts[1]!.row).toBe(drifts[0]!.row);
  // What stays keeps to the ground's characters, under the boat or over it.
  for (const under of [true, false]) {
    const stays = draw(frameOf([boat], {}, { touches: [touch({ under })] }));
    expect(stays.map(whole)).toEqual([true, true, false]);
    expect(stays.map(({ hidden }) => hidden)).toEqual([false, false, !under]);
  }
});

it('slides each mark of a swarm by itself', () => {
  glide();
  const swarm = (glides: true | 'apart'): LiveTouch => ({
    ...{ id: 1, at: at(0.31, 0.13), age: 0, seconds: 1, layer: 'over', glides },
    draw({ mark }) {
      for (let i = 0; i < 8; i++) mark("'", 2.13 * i, 0.4 * i, 0xffffff, true);
    },
  });
  const offsets = (glides: true | 'apart') =>
    new Set(
      draw(frameOf([], {}, { touches: [swarm(glides)] })).map(({ col }) => (col % 1).toFixed(3)),
    ).size;
  // In one piece they are whole characters apart.
  expect(offsets(true)).toBe(1);
  expect(offsets('apart')).toBeGreaterThan(4);
});

it('has whoever hangs in the hand kick, and a vehicle swing', () => {
  const swings = (over: Partial<VisibleAgent>) => {
    programs.optional!.set('agents', { info: { program: {}, uniformSetters: {} } });
    const made = stamps.length;
    for (let age = 0; age < 2; age += 0.1)
      draw(
        frameOf([], {}, { carried: inHand(agent(0, 0, { inspectionId: 7, ...over }), { age }) }),
      );
    // Less the shadow.
    return stamps.length - made - 1;
  };
  expect(swings({})).toBe(2);
  expect(swings({ kind: 'vehicle', vehicle: 'tricycle' })).toBe(3);
});

it('has whoever is dizzy turn round and round with stars about their head, and then no more', () => {
  const person = { inspectionId: 71020 } as const;
  const still = looks(person, 0, 100).length;
  expect(looks({ ...person, dizzy: true }, 3, 100).length).toBeGreaterThan(still + 2);
  const stars = (over: Partial<VisibleAgent>, time: number) =>
    above(frameOf([agent(0, 0, { ...person, ...over })], {}, { time }));
  const [early, late] = [stars({ dizzy: true }, 100), stars({ dizzy: true }, 100.3)];
  expect(early).toHaveLength(3);
  expect(late).not.toEqual(early);
  expect(stars({}, 100)).toEqual([]);
});

it('has a cat and a dog that are petted lie and tremble', () => {
  for (const kind of ['cat', 'dog'] as const) {
    const pet = { kind, inspectionId: 71030, rest: 'purr' } as const;
    expect(looks(pet, 1, 100)).toHaveLength(2);
    expect(looks(pet, 0)).not.toEqual(looks({ ...pet, rest: 'lie' }, 0));
  }
});

it("shines in a dog's eyes, which look its way, and in a cat's only while it stares", () => {
  /** What it is drawn as with the light at so many px from it. */
  const lit = (over: Partial<VisibleAgent>, dx: number, dy = 0, strength = 1) => {
    const made = stamps.length;
    programs.optional!.set('agents', { info: { program: {}, uniformSetters: {} } });
    const frame = frameOf(
      [agent(0, 0, over)],
      {},
      {
        time: 100,
        daylight: 0,
        light: { at: [450 + dx, 350 + dy], reach: 180, strength, day: [2, 2, 1] },
      },
    );
    const [pet] = draw(frame).filter(({ flags }) => flags & Flag.whole);
    return { stamp: stamps.slice(made)[0]!, row: pet!.row };
  };
  const eyes = (stamp: string) =>
    stamp.split(',').filter((role, i) => i % 2 && +role === Role.eyes).length;
  for (const flap of [0, 1]) {
    expect(eyes(lit({ kind: 'dog', flap }, 100).stamp)).toBe(1);
    expect(eyes(lit({ kind: 'dog', flap }, 300).stamp)).toBe(0);
    expect(eyes(lit({ kind: 'dog', flap }, 100, 0, 0.1).stamp)).toBe(0);
  }
  expect(eyes(lit({ kind: 'dog', rest: 'purr' }, 100).stamp)).toBe(0);
  expect(eyes(lit({ kind: 'cat', rest: 'sit' }, 100).stamp)).toBe(0);
  expect(eyes(lit({ kind: 'cat', rest: 'stare' }, 100).stamp)).toBe(1);
  // One that stands turns its head to the light, and one that walks goes on as it was.
  const [east, south] = [100, 0].map((dx) => lit({ kind: 'dog', rest: 'sniff' }, dx, 100 - dx));
  expect(east!.stamp).not.toBe(south!.stamp);
  const walks = [100, 0].map((dx) => lit({ kind: 'dog', flap: 0 }, dx, 100 - dx).stamp);
  expect(walks[0]).toBe(walks[1]);
  // It jumps a character up as it is startled.
  const [hops, stares] = (['hop', 'stare'] as const).map((rest) => lit({ kind: 'cat', rest }, 100));
  expect(hops!.stamp).toBe(stares!.stamp);
  expect(stares!.row - hops!.row).toBe(1);
});

it('puts whoever stands in the light over a black shadow, on the side away from it', () => {
  const lit = (agents: VisibleAgent[], dx: number, more: Partial<DrawingFrame> = {}) =>
    draw(
      frameOf(
        agents,
        {},
        {
          daylight: 0,
          light: { at: [450 + dx, 350], reach: 220, strength: 1, day: [2, 2, 1] },
          ...more,
        },
      ),
    );
  const dark = ({ colors }: Instance) => colors[0] === 0;
  for (const glides of [false, true]) {
    if (glides) glide();
    for (const side of [-1, 1]) {
      const all = lit([agent(0, 0, {})], -100 * side);
      const shades = all.filter(dark);
      const own = all.find(({ flags }) => flags & Flag.whole)!;
      expect(shades.length).toBeGreaterThan(0);
      // Under them, and never cleared of the ground round it.
      expect(all.indexOf(shades.at(-1)!)).toBeLessThan(all.indexOf(own));
      expect(shades.every(({ flags }) => flags & Flag.bare)).toBe(true);
      const middle = own.col + own.cols / 2;
      const off = shades.map(({ col, cols }) => (col + cols / 2 - middle) * side);
      expect(Math.max(...off)).toBeGreaterThan(3);
      expect(Math.min(...off)).toBeGreaterThan(-1);
    }
  }
  // Neither who is out of it nor who flies has one, and a weak light throws none.
  expect(lit([agent(0, 0, {})], 300).filter(dark)).toEqual([]);
  const maya = { species: 'maya', pose: 0 } as VisibleAgent['bird'];
  expect(lit([agent(0, 0, { kind: 'bird', bird: maya })], 100).filter(dark)).toEqual([]);
  const weak = { at: [350, 350], reach: 220, strength: 0.3, day: [2, 2, 1] } as const;
  expect(lit([agent(0, 0, {})], 0, { light: weak }).filter(dark)).toEqual([]);
  // A pole stands there all night.
  const base = at(3, 0);
  const pole = { kind: 'flagpole', base } as DrawingFrame['fixtures'][number];
  const poles = () => lit([], -60, { fixtures: [pole] }).filter(dark).length;
  // Not where it isn't drawn, though: until its program has linked, and at Low quality.
  expect(poles()).toBe(0);
  programs.optional!.set('ascii-marks', { info: { program: {}, uniformSetters: {} } });
  expect(poles()).toBe(0);
  programs.roads = {} as Programs['roads'];
  expect(poles()).toBeGreaterThan(0);
  // Shadows and glints keep off the trees and what stands in the street, and people only off the trees.
  const all = lit([agent(0, 0, {})], -100);
  expect(passes.slice(1)).toEqual([
    { count: all.length - 1, off: Marked.trees | Marked.stands },
    { count: 1, off: Marked.trees },
  ]);
});

it('shines at the back of a vehicle while the light is behind it, right where its tail lamps are', () => {
  const RED = 0xff3020;
  const marks = (over: Partial<VisibleAgent>, dx: number, still = false) => {
    if (!still) glide();
    const all = draw(
      frameOf(
        [car(0, 0, over)],
        {},
        {
          daylight: 0,
          light: { at: [450 + dx, 350], reach: 220, strength: 1, day: [2, 2, 1] },
        },
      ),
    );
    const body = all.find(({ cols, colors }) => cols > 5 && colors[0])!;
    return all
      .filter(({ colors }) => colors[0] === RED)
      .map(({ col, row, cols, rows }) => [col + cols / 2 - body.col, row + rows / 2 - body.row]);
  };
  // It heads right.
  const parked = marks({ parked: true }, -100, true);
  expect(parked).toHaveLength(2);
  expect(parked[0]![0]).toBeLessThan(3);
  expect(marks({ parked: true }, 100, true)).toEqual([]);
  expect(marks({ paint: 4 }, -100)).toHaveLength(2);
  expect(marks({ paint: 4 }, 100)).toEqual([]);
});

/** What a drawing on the sheet is made of: its characters, but for blank ones, and their roles. */
const madeOf = (stamp: string) => {
  const cells = stamp.split(',').map(Number);
  return cells.flatMap((code, i) =>
    i & 1 || cells[i + 1]! <= Role.clear ? [] : [[LETTERS[code]!, cells[i + 1]!] as const],
  );
};
/** The same of a drawing by hand. */
const artOf = (art: Art, turn = 0) =>
  String(artStamp(art, turn).cells.map((code, i, cells) => (i & 1 || !cells[i + 1] ? code : letter(String.fromCharCode(code))))); // prettier-ignore
const OWN = figuresOf<'pole' | 'crate'>(
  'test',
  `
$ pole
==== : pppp
-
= : p
= : a
-
=  : p 
 = :  c
$ crate
### : pac
`,
);

it('draws whoever has figures of their own from those alone, each in its colors and its place', () => {
  const drawn = [
    { figure: OWN.crate, colors: [0x112233, 0x445566, 0x778899] },
    { figure: OWN.pole, colors: [0xa0b0c0], at: [6, 2] },
    { figure: OWN.crate, colors: [0x010203, 0x040506], at: [-4, -3], bare: true },
  ] as const;
  const meters = metersPerCssPx(camera);
  for (const degrees of [0, 90, 200]) {
    // People aboard, a paint and a load are all for those who have none.
    const one = heads(degrees, { kind: 'person', vehicle: undefined, paint: 5, drawn, ...person() }); // prettier-ignore
    const frame = frameOf([one]);
    const drew = draw(frame);
    // With nobody else beside them.
    const shown = drawn.flatMap(({ colors }) => drew.filter((one) => one.colors[0] === colors[0]));
    expect(shown).toHaveLength(drew.length);
    expect(shown.map(({ colors }) => colors)).toEqual([
      [0x112233, 0x445566, 0x778899],
      [0xa0b0c0, 0xa0b0c0, 0xa0b0c0],
      [0x010203, 0x040506, 0x010203],
    ]);
    expect(shown.map(({ flags }) => !!(flags & Flag.bare))).toEqual([false, false, true]);
    expect(shown.every(({ flags }) => flags & Flag.whole)).toBe(true);
    const [first, ...others] = shown.map(({ col, row, cols, rows }) => [col + cols / 2, row + rows / 2]); // prettier-ignore
    const [cos, sin] = [Math.cos, Math.sin].map((of) => of((degrees * Math.PI) / 180)) as [number, number]; // prettier-ignore
    others.forEach((middle, i) => {
      const [ahead, right] = [drawn[1], drawn[2]][i]!.at;
      const off = [ahead * cos - right * sin, ahead * sin + right * cos];
      // To the character.
      off.forEach(
        (m, axis) =>
        expect(Math.abs(middle[axis]! - first![axis]! - m / meters / frame.box[axis]!)).toBeLessThanOrEqual(1), // prettier-ignore
      );
    });
  }
});

it('draws the figures of one of them from the lowest to the top, where they lie on each other', () => {
  const colors = [5, 3, 8, 1];
  // A little further back each: enough of every one still shows.
  const drawn = colors.map((color, i) => ({
    figure: OWN.crate,
    colors: [color] as const,
    at: [-i * 0.6, 0] as const,
    bare: true as const,
  }));
  const shown = draw(frameOf([agent(0, 0, { drawn })]));
  expect(shown.map(({ colors: [paint] }) => paint)).toEqual(colors);
});

it('turns a figure that comes with a scene the way its owner heads, and takes its steps', () => {
  const pole = (degrees: number, step?: number) => {
    const [cos, sin] = [Math.cos, Math.sin].map((of) => of((degrees * Math.PI) / 180));
    const colors = [1] as const;
    return looks({ ahead: at(cos!, sin!), side: at(-sin!, cos!), drawn: [{ figure: OWN.pole, colors, ...(step !== undefined && { step }) }] }, 0)[0]!; // prettier-ignore
  };
  const [arts] = OWN.pole.sizes as [Art[]];
  expect([0, 270, 315].map((degrees) => pole(degrees))).toEqual(arts.map((art) => artOf(art)));
  // The other way round it is mirrored, and further steps than there are start over.
  expect(pole(180)).toBe(artOf(arts[0]!, 1));
  expect(pole(90)).toBe(artOf(arts[1]!, 2));
  expect(pole(0, 7)).toBe(pole(0));
  // A bird in the fields is one too.
  const bird = { kind: 'bird', bird: { species: 'maya', pose: 0 }, drawn: [{ figure: OWN.crate, colors: [7] }] } as const; // prettier-ignore
  expect(above(frameOf([agent(0, 0, bird)])).map(({ colors }) => colors)).toEqual([[7, 7, 7]]);
});

it('lays what somebody carries for their work over them, walking and waiting', () => {
  const { rake, wide } = figuresOf<'rake' | 'wide'>(
    'test',
    `
$ rake
;     : a    
-
  ;   :   a  
      :      
      :      
-
;     : a    
$ wide
^           ^ : a           a
`,
  );
  const walks = (wears?: PersonLook['wears'], flap = 0) =>
    looks({ ...person({ flap, ...(wears && { wears }) }), inspectionId: 73004 }, 0)[0]!;
  const marks = (stamp: string, glyph: string) =>
    madeOf(stamp).filter(([character]) => character === glyph).length;
  const plain = walks();
  expect(marks(plain, ';') + marks(plain, '^')).toBe(0);
  for (const flap of [0, 1, 2, 3]) {
    const [bare, over] = [walks(undefined, flap), walks([rake], flap)];
    expect(marks(over, ';')).toBe(1);
    // All else of them is as it was, but what it lies on.
    expect(madeOf(bare).length - madeOf(over).length).toBeLessThanOrEqual(1);
  }
  // Two of them, one much wider than whoever has it on.
  const both = walks([rake, wide]);
  expect([marks(both, ';'), marks(both, '^')]).toEqual([1, 2]);
  expect(draw(frameOf([agent(0, 0, person({ wears: [rake, wide] }))]))).toHaveLength(1);
  // Whoever waits still has it, whatever their hands do.
  const waits = looks({ ...person({ wears: [rake] }), inspectionId: 73005 }, 20, 100);
  expect(waits.length).toBeGreaterThan(1);
  for (const stamp of waits) expect(marks(stamp, ';')).toBe(1);
  // From further away than there is a drawing of it, nothing of it is left.
  const [near, far] = [21, 18].map((zoom) => {
    programs.optional!.set('agents', { info: { program: {}, uniformSetters: {} } });
    draw(frameOf([agent(0, 0, person({ wears: [rake] }))], { camera: { ...camera, zoom } }));
    return marks(stamps.at(-1)!, ';');
  });
  expect([near, far]).toEqual([1, 0]);
});

it('has a farmer out in a straw hat always, and never with a bag, a backpack or a phone', () => {
  const STRAW = 0xf0c040;
  /** What of that is on any of so many, who walk or have waited a while. */
  const on = (kind: PersonLook['kind']) => {
    const seen = { hats: 0, bags: 0, packs: 0, phones: 0, all: 0 };
    for (let i = 0; i < 60; i++) {
      const one = { ...person({ kind }), inspectionId: 74000 + i };
      const [{ colors }] = draw(frameOf([agent(0, 0, one)])) as [Instance];
      const made = [...looks(one, 0), ...(i < 12 ? looks(one, 8, 100) : [])];
      for (const stamp of made) {
        const marks = madeOf(stamp);
        const has = (glyph: string, role: number) => marks.some(([is, as]) => is === glyph && as === role); // prettier-ignore
        seen.all++;
        seen.hats += +(has('O', Role.crown) && colors[2] === STRAW);
        seen.bags += +has('&', Role.accent);
        seen.packs += +(has('[', Role.accent) || has(']', Role.accent));
        seen.phones += +has('#', Role.glass);
      }
    }
    return seen;
  };
  const [others, farmers] = [on(undefined), on('farmer')];
  expect(farmers).toEqual({ hats: farmers.all, bags: 0, packs: 0, phones: 0, all: farmers.all });
  // Of anyone else some have each.
  for (const some of [others.hats, others.bags, others.packs, others.phones]) {
    expect(some).toBeGreaterThan(0);
    expect(some).toBeLessThan(others.all);
  }
  for (let who = 0; who < 500; who++)
    for (const figure of ['adult', 'child', 'head-tray'] as const)
      expect(headwear(figure, 'farmer', who)).toBe('straw');
  // From above it is the hat that shows, round their head.
  expect(ARTS.hat[0]![0]).toEqual([['O', 'c']]);
  expect(layered([ARTS.adult[0]![0]!, ARTS.hat[0]![0]!])[1]![0][3]).toBe('O');
});

/** What those cast: the middle, along, across, and from how high to how high, m. */
const shadesOf = (...all: VisibleAgent[]) => {
  draw(frameOf(all));
  return casters.all();
};

it('has everybody on the ground cast a shadow as tall as they are, and birds one from up in the air', () => {
  const high = (one: VisibleAgent) =>
    shadesOf(one).map((shade) => shade.slice(6, 8).map((m) => Math.round(m * 10) / 10));
  expect(high(agent(0, 0, {}))).toEqual([[0, 1.6]]);
  expect(high(car(0, 0))).toEqual([[0, 1.5]]);
  expect(high(car(0, 0, { parked: true }))).toEqual([[0, 1.5]]);
  expect(high(agent(0, 0, { kind: 'dog' }))).toEqual([[0, 0.6]]);
  expect(high(agent(0, 0, { kind: 'vehicle', vehicle: 'tricycle' }))).toHaveLength(1);
  const [[from, to]] = high(agent(0, 0, { kind: 'bird', bird: { species: 'maya', pose: 0 } })) as [[number, number]]; // prettier-ignore
  expect(from).toBeGreaterThan(5);
  expect(to).toBeGreaterThan(from);
  // One that only flutters stays right over its shadow.
  const flutters = { species: 'maya', pose: 0, flutters: true } as const;
  expect(high(agent(0, 0, { kind: 'bird', bird: flutters }))[0]![0]).toBeLessThan(1);
});

it('casts chickens on the ground, a kite as high up as it is, and a parasol over its cart', () => {
  const from = (one: VisibleAgent) => shadesOf(one).map((shade) => shade[6]!);
  const fowl = (does: Fowl['does']) => agent(0, 0, { kind: 'bird', fowl: { who: 'hen', does } });
  expect(from(fowl('pecks'))).toEqual([0]);
  expect(from(fowl('flaps'))[0]).toBeGreaterThan(0);
  const kite = (over: object) => agent(0, 0, { kind: 'bird', kite: { pull: 0, ...over } });
  const [up] = from(kite({}));
  expect(up).toBe(BIRD_SHADOW.kite);
  expect(from(kite({ high: 0.5 }))).toEqual([expect.closeTo(up! / 2)]);
  expect(from(kite({ loose: 'lies', held: true }))).toEqual([0]);
  // One in someone's hand is right there with them.
  expect(from(kite({ held: true }))[0]).toBeLessThan(1.5);
  const vendor = (parasol: number) => from(agent(0, 0, { peddler: sorbetes(parasol) }));
  expect(vendor(0)).toEqual([0, 0]);
  expect(vendor(1)).toEqual([0, expect.closeTo(2), 0]);
});

it('casts what stands where the city works as high as it is by now, and a jib up in the air', () => {
  const shades = (kind: WorksThing['kind'], over: Partial<WorksThing> = {}) =>
    shadesOf(agent(0, 0, { prop: 'works', works: { kind, length: 4, width: 2, ...over } }));
  const high = (...thing: Parameters<typeof shades>) => shades(...thing).map((shade) => shade[7]!);
  const [cone] = high('cone');
  expect(cone).toBeGreaterThan(0.5);
  expect(high('hut')[0]).toBeGreaterThan(2);
  expect(high('soil', { amount: 0.5 })[0]).toBeCloseTo(high('soil')[0]! / 2);
  expect(high('building', { stage: 'slab', high: 6.4, amount: 0.2 })).toEqual([expect.closeTo(6.4)]); // prettier-ignore
  for (const flat of ['pit', 'lot'] as const) expect(high(flat), flat).toEqual([]);
  expect(high('building', { stage: 'pit', high: 0 })).toEqual([]);
  // A building only dims the ground, as those of the map do; all else has characters of its own.
  const kinds = ['building', 'hut', 'cone', 'crane'] as const;
  const dims = (kind: WorksThing['kind']) => shades(kind, { stage: 'slab', high: 6.4 })[0]![8] === DIMS; // prettier-ignore
  expect(kinds.filter(dims)).toEqual(['building']);
  // Of all its characters it is one, and its long end is over the site.
  const [jib, ...rest] = shades('crane');
  expect(rest).toEqual([]);
  // What hangs from it has a shadow of its own, nearer the lower it is.
  const [, load, ...none] = shades('crane', { high: 9, load: 'bars' });
  expect(none).toEqual([]);
  expect(load![6]).toBeCloseTo(9);
  expect(jib![6]).toBeGreaterThan(15);
  const { box, metersPerPx } = frameOf([]);
  expect(2 * Math.hypot(jib![2]! * box[0], jib![3]! * box[1]) * metersPerPx).toBeCloseTo(JIB.back + JIB.out, 0); // prettier-ignore
});

it('has whatever is flat on the ground lie in the shade as the ground does', () => {
  const lies = (kind: WorksThing['kind']) => {
    const works = { kind, length: 4, width: 2, stage: 'slab', high: 6.4 } as const;
    return draw(frameOf([agent(0, 0, { prop: 'works', works })])).every(({ flags }) => flags & Flag.lies); // prettier-ignore
  };
  const all = ['lot', 'pit', 'pothole', 'cone', 'soil', 'hut', 'building', 'crane'] as const;
  expect(all.filter(lies)).toEqual(['lot', 'pit', 'pothole']);
  // Also where it is drawn on the sheet apart, on which its characters have other places.
  expect(agentFragment()).toMatch(/ivec2 ground = [^;]*v_place[^;]*;\s*if \(lies && inShade\(ground\)\) discard/); // prettier-ignore
  expect(DIM).toBeLessThan(FROM);
});

/** Something of the street works, and what its program was given to draw it. */
const atWork = (works: Partial<WorksThing>, more: Partial<DrawingFrame> = {}, zoom = 21) => {
  const all = draw(
    frameOf(
      [agent(0, 0, { prop: 'works', works: { kind: 'pit', length: 4, width: 2, ...works } })],
      { camera: { ...camera, zoom } },
      more,
    ),
  );
  return { all, given: vi.mocked(setChangedUniforms).mock.lastCall![1] };
};

it('puts what lies on the ground under water and mud as the paint is, with the kerb beside a street', () => {
  const beside = (works: Partial<WorksThing>) => atWork(works).all.map(({ flags }) => !!(flags & Flag.beside)); // prettier-ignore
  expect(beside({ kind: 'pit' })).toEqual([false]);
  expect([beside({ kind: 'lot' }), beside({ kind: 'building', stage: 'pit' })]).toEqual([[true], [true]]); // prettier-ignore
  expect(beside({ kind: 'building', stage: 'slab', high: 6.4 })).toEqual([false]);

  const flood = { level: 0.75, lowlands: [{ at: [100, 200] as const, radius: 300 }], mire: { peak: 0.9, age: 40 } }; // prettier-ignore
  const wet = { weather: { rain: 1, wind: null, flood } } as unknown as Partial<DrawingFrame>;
  expect(atWork({}).given).toMatchObject({ u_flood: 0, u_mire: [0, 0] });
  expect(atWork({}, wet).given).toMatchObject({ u_flood: 0.75, u_mire: [0.9, 40], u_lowlandCount: 1, u_kerb: FLOOD.kerb }); // prettier-ignore
  // From afar the map has water in its streets only, and no mud.
  const far = atWork({ kind: 'pit' }, wet, 16.8).given;
  expect(far).toMatchObject({ u_flood: 0.75, u_mire: [0, 0] });
  expect(far.u_kerb).toBeGreaterThan(FLOOD.deepest);

  // By the rules of the paint, and looked up once.
  const source = agentFragment();
  for (const one of [source, markFragment]) expect(one).toContain(miredGlsl);
  expect(source.match(/(?<!vec2 )floodAt\(/g)).toHaveLength(1);
  expect(source).toContain(`if (deep.x > ${UNDER.covers} || mired(deep.y, spot()))`);
});

it('asks for nothing in its shaders that it is not given', () => {
  const { given } = atWork({});
  const asked = [...`${agentVertex}\n${agentFragment()}`.matchAll(/^uniform \w+ (\w+)/gm)];
  expect(asked.map(([, name]) => name!).filter((name) => !(name in given))).toEqual([]);
});

describe('in the dark that a storm leaves', () => {
  const branch = { seed: 7, length: 3, width: 1.6, withered: 0, tree: at(0, 8), crown: 4 };
  const still = (one: VisibleAgent, more: Partial<DrawingFrame> = {}) => {
    const all = draw(frameOf([one], {}, { daylight: 0, blackout: true, ...more }));
    return new Set(all.map(({ flags }) => !!(flags & Flag.still)));
  };

  it('is as dark as the ground where something stands still, and not where somebody moves', () => {
    const kinds = ['lot', 'building', 'hut', 'sand', 'crane', 'pit', 'cone'] as const;
    for (const kind of kinds)
      expect(still(agent(0, 0, { prop: 'works', works: { kind, length: 8, width: 4, stage: 'slab', high: 6.4 } })), kind).toEqual(new Set([true])); // prettier-ignore
    for (const fallen of [0.4, 1])
      expect(still(agent(0, 0, { kind: 'vehicle', prop: 'branch', branch: { ...branch, fallen } })), `${fallen}`).toEqual(new Set([true])); // prettier-ignore
    const alarm = { kind: 'hazard', on: true } as const;
    const water = { time: 100, flooded: () => 0.3 };
    expect(still(car(0, 0, { parked: true, lamps: alarm }), water)).toEqual(new Set([true]));
    for (const one of [
      car(0, 0),
      car(0, 0, { speed: 0, lamps: alarm }),
      agent(0, 0, {}),
      agent(0, 0, { kind: 'dog' }),
      agent(0, 0, { kind: 'person', ...crew('dig') }),
    ])
      expect(still(one, water)).toEqual(new Set([false]));
  });

  it('goes dark by the same rule as the ground does, only in the cut and not under a focus', () => {
    const night = (more: Partial<DrawingFrame>) => atWork({}, more).given.u_night as number;
    expect(night({ daylight: 0, blackout: true })).toBe(1);
    const dusk = night({ daylight: 0.35, blackout: true });
    expect(dusk).toBe(nightAt(0.35));
    expect(dusk).toBeLessThan(1);
    expect(night({ daylight: 1, blackout: true })).toBe(0);
    for (const blackout of [undefined, false]) expect(night({ daylight: 0, blackout })).toBe(0);
    expect(night({ daylight: 0, blackout: true, focused: true })).toBe(0);
    // It dims what is seen by the light around it, and no light that something has of its own.
    expect(agentFragment()).toContain(leftGlsl);
    expect(agentFragment()).toMatch(/ink \*= leftAt\(at\);[^]*max\(ink, glow\)/);
  });

  it('has a crane without its lamps where its mast is without power', () => {
    const crane = agent(3, 2, { prop: 'works', works: { kind: 'crane', length: 30, width: 1.5 } });
    const asked = vi.fn<(at: readonly [number, number]) => boolean>(() => false);
    // The whole of its jib is on the screen.
    const from = { camera: { ...camera, zoom: 19 } };
    const marks = (more: Partial<DrawingFrame>) => draw(frameOf([crane], from, more)).length;
    const dark = marks({ daylight: 1 });
    expect(marks({ daylight: 0 })).toBe(dark + 2);
    expect(marks({ daylight: 0, unpowered: asked })).toBe(dark + 2);
    expect(new Set(asked.mock.calls.map(([at]) => at.join()))).toEqual(new Set([`${crane.lng},${crane.lat}`])); // prettier-ignore
    expect(marks({ daylight: 0, unpowered: () => true })).toBe(dark);
  });
});

it('casts what is as long and wide as the vehicle, the way it heads', () => {
  const [east] = shadesOf(heads(0));
  const [south] = shadesOf(heads(90));
  const { box, metersPerPx } = frameOf([]);
  const { length, width } = VEHICLES.car;
  const [cols, rows] = box.map((px) => 1 / px / metersPerPx / 2) as [number, number];
  const reach = (shade: number[]) =>
    shade.slice(2, 6).map((n) => Math.abs(Math.round(n * 10)) / 10);
  const near = (...all: number[]) => all.map((n) => Math.round(n * 10) / 10);
  expect(reach(east!)).toEqual(near(length * cols, 0, 0, width * rows));
  expect(reach(south!)).toEqual(near(0, length * rows, width * cols, 0));
});

it('casts nothing for whoever is in the hand or aboard, nor twice for a car whose alarm goes', () => {
  const them = agent(0, 0, { inspectionId: 7 });
  draw(frameOf([], {}, { carried: inHand(them) }));
  expect(casters.all()).toEqual([]);
  const aboard = agent(1, 0, { aboard: true, people: [{ figure: 'rower', paint: 1, lateral: 0, back: 0, flap: 0 }] }); // prettier-ignore
  expect(shadesOf(agent(0, 0, { kind: 'boat', vehicle: 'rowboat' }), aboard)).toHaveLength(1);
  const alarm = car(0, 0, { parked: true, inspectionId: 1, lamps: { kind: 'hazard', on: true } });
  expect(draw(frameOf([alarm]))).toHaveLength(2);
  expect(casters.all()).toHaveLength(1);
});

it('casts the same with the lamps on and off, and by day only', () => {
  for (const zoom of [18.5, 19, 20, 21]) {
    const reach = (over: Partial<VisibleAgent>) => {
      draw(frameOf([car(0, 0, { vehicle: 'tricycle', ...over })], { camera: { ...camera, zoom } }));
      return casters.all()[0]!.slice(2, 6);
    };
    expect(reach({ lamps: { kind: 'brake' } }), `${zoom}`).toEqual(reach({}));
  }
  draw(frameOf([car(0, 0)], {}, { sun: null }));
  expect(casters.all()).toEqual([]);
});

it('casts nothing for whoever is hidden by those in front', () => {
  expect(shadesOf(car(0, 0), agent(0, 0, {}))).toHaveLength(1);
  expect(shadesOf(car(0, 0), agent(0, 6, {}))).toHaveLength(2);
  // Nor once more while the camera follows them, which lays them out twice.
  const [hidden, other] = [agent(0, 0, {}), agent(0, 6, {})];
  draw(frameOf([car(0, 0), hidden], {}, { followed: hidden }));
  expect(casters.all()).toHaveLength(1);
  draw(frameOf([car(0, 0), other], {}, { followed: other }));
  expect(casters.all()).toHaveLength(2);
});

it('casts what is drawn from figures of its own as tall as that is', () => {
  const drawn = (tall?: number) =>
    agent(0, 0, {
      drawn: [
        { figure: OWN.pole, colors: [1] },
        { figure: OWN.crate, colors: [1], bare: true, ...(tall && { tall }) },
      ],
    });
  const high = (one: VisibleAgent) => shadesOf(one).map((shade) => shade[7]!);
  expect(high(drawn())).toEqual([expect.closeTo(1.6)]);
  expect(high(drawn(0.8))).toEqual([expect.closeTo(0.8)]);
});

it('lays everybody out once a frame, for their shadows and then for themselves', () => {
  const frame = frameOf([car(0, 0), agent(0, 6, {})]);
  layMoving(gl, programs, targets, frame);
  expect(casters.all()).toHaveLength(2);
  // Laid out again, this one would be gone.
  casters.add(-1, 0, 0, 0, 1, 0, 0, 1, 0, 1);
  expect(draw(frame)).toHaveLength(2);
  expect(casters.all()).toHaveLength(3);
  // A frame that asks for no shadows lays them out by itself.
  expect(draw(frameOf([car(0, 0)]))).toHaveLength(1);
  expect(casters.all()).toHaveLength(1);
});

describe('a road accident', () => {
  const nose = { end: 'nose', since: 60 } as const;
  const towed = { vehicle: 'car', paint: 3, look: 9, back: 1.3, right: 0, turn: 0 } as const;
  const truck = (tow?: Towing, degrees = 0) =>
    heads(degrees, { vehicle: 'towtruck', paint: 0, inspectionId: 3, ...(tow && { tow }) });
  /** Where each drawing is on the sheet, which tells which one it is. */
  const which = (...all: VisibleAgent[]) => {
    draw(frameOf(all));
    return sheetAt.map((place) => place.join());
  };

  it('dents a car for good, and each in its own way', () => {
    const [whole] = which(car(0, 0, { inspectionId: 9 }));
    const dented = (inspectionId: number, since = 60) =>
      which(car(0, 0, { inspectionId, wreck: { ...nose, since } }))[0];
    expect(dented(9)).not.toBe(whole);
    expect(dented(9)).toBe(dented(9, 300));
    expect(new Set([9, 10, 11, 12, 13].map((id) => dented(id))).size).toBeGreaterThan(1);
    expect(which(car(0, 0, { inspectionId: 9, wreck: { ...nose, end: 'tail' } }))[0]).not.toBe(dented(9)); // prettier-ignore
  });

  it('draws the car on a tow truck as it was on the street, over the truck and turned with it', () => {
    for (const degrees of [0, 90, 200]) {
      const street = heads(degrees, { inspectionId: 9, paint: 3, wreck: nose });
      const [alone] = which(street);
      const colors = draw(frameOf([street]))[0]!.colors;
      const tow = { bed: 0, load: { ...towed, wreck: nose } };
      expect(which(truck(tow, degrees)).at(-1), String(degrees)).toBe(alone);
      const [under, load, ...more] = draw(frameOf([truck(tow, degrees)]));
      expect(more).toEqual([]);
      expect(load!.colors).toEqual(colors);
      expect(load!.flags & Flag.bare).toBeTruthy();
      // As far behind the middle of the truck as it is on the bed.
      const { box, metersPerPx } = frameOf([]);
      const by = [load!.col + load!.cols / 2 - under!.col - under!.cols / 2, load!.row + load!.rows / 2 - under!.row - under!.rows / 2]; // prettier-ignore
      const [x, y] = by.map((at, i) => at * box[i]! * metersPerPx) as [number, number];
      const back = [Math.cos, Math.sin].map((of) => -towed.back * of((degrees * Math.PI) / 180));
      expect(Math.hypot(x - back[0]!, y - back[1]!)).toBeLessThan(box[1] * metersPerPx);
    }
  });

  it('keeps bed, cable and car in place on the truck, whole characters apart, as it drives off', () => {
    glide();
    const tow = { bed: 0.4, hook: { back: 2, right: 0 }, winds: true, load: towed } as const;
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const one = { ...truck(tow), lng: at(i * 0.013, 0)[0], ahead: at(i * 0.013 + 1, 0) };
      const all = draw(frameOf([one]));
      const apart = all.map(({ col, row }) => [col - all[0]!.col, row - all[0]!.row]);
      for (const by of apart.flat()) expect(Math.abs(by - Math.round(by))).toBeLessThan(1e-4);
      seen.add(String(apart.map((by) => by.map(Math.round))));
    }
    expect(seen.size).toBe(1);
  });

  it('leaves the car where it is as it is hooked on, and right in its place on the bed as that slides', () => {
    glide();
    const { slides, front, end } = TOW_BED;
    const middle = (front + end) / 2;
    const { box } = frameOf([]);
    const midOf = ({ col, row, cols, rows }: Instance) => [col + cols / 2, row + rows / 2] as const;
    for (let degrees = 1; degrees < 360; degrees += 13) {
      const [cos, sin] = [Math.cos, Math.sin].map((of) => of((degrees * Math.PI) / 180)) as [number, number]; // prettier-ignore
      const load = (back: number) => ({ ...towed, wreck: nose, back });
      const last = (tow: Towing) => draw(frameOf([truck(tow, degrees)])).at(-1)!;
      const far = middle + slides + 4.6;
      const [x, y] = [-far * cos, -far * sin];
      const street = agent(x, y, { kind: 'vehicle', vehicle: 'car', paint: 3, inspectionId: 9, wreck: nose, ahead: at(x + cos, y + sin) }); // prettier-ignore
      const [was, is] = [draw(frameOf([street]))[0]!, last({ bed: 1, load: load(far) })].map(midOf);
      // Not by more than a line, however the truck had to be turned to be drawn.
      expect(Math.hypot((was![0] - is![0]) * box[0], (was![1] - is![1]) * box[1]), String(degrees)).toBeLessThan(box[1] * 1.3); // prettier-ignore
      const apart = new Set<string>();
      for (let bed = 0.05; bed <= 1; bed += 0.05) {
        const all = draw(frameOf([truck({ bed, load: load(middle + slides * bed) }, degrees)]));
        const [plate, up] = all.slice(-2) as [Instance, Instance];
        apart.add([up.col - plate.col, up.row - plate.row].map(Math.round).join());
      }
      expect(apart.size, String(degrees)).toBe(1);
    }
  });

  it('still draws the car behind a truck that has left the screen', () => {
    const { view, metersPerPx } = frameOf([]);
    const right = (view.width / 2) * metersPerPx;
    const tow = { bed: 1, load: { ...towed, back: 9 } };
    const away = (x: number) => draw(frameOf([agent(x, 0, { kind: 'vehicle', vehicle: 'towtruck', paint: 0, inspectionId: 3, tow })])); // prettier-ignore
    expect(away(right + 5)).not.toEqual([]);
    expect(drawn.at(-1) && away(right + 40)).toEqual([]);
  });

  it('leaves what was hit where it is, right up to the other, and keeps the bed on a truck that stands', () => {
    const lamps = { kind: 'hazard', on: true } as const;
    const places = (parked?: true) => {
      const truckWith = { ...truck({ bed: 0.4, load: towed }), lamps, parked };
      const hit = [0, 4.1].map((x) => car(x, 9, { inspectionId: 5 + x, wreck: nose, lamps, parked })); // prettier-ignore
      return draw(frameOf([truckWith, ...hit])).map(({ col, row }) => [col, row]);
    };
    for (const smooth of [false, true]) {
      if (smooth) glide();
      expect(places(true)).toEqual(places());
    }
  });

  it('has the bed apart from the frame only while it is out, and the cable only with its hook', () => {
    const parts = (tow: Towing) => draw(frameOf([truck(tow)]));
    expect(which(truck({ bed: 0 }))).toEqual(which(truck()));
    const [half, out] = [0.5, 1].map((bed) => parts({ bed }));
    expect([half!.length, out!.length]).toEqual([2, 2]);
    expect(out![1]!.col).toBeLessThan(half![1]!.col);
    const cable = parts({ bed: 1, hook: { back: 9, right: 0.5 } }).filter(
      ({ colors }) => colors[0] === TOW_COLORS.cable,
    );
    expect(cable.length).toBeGreaterThan(15);
    // Its end lies on the street, where who hooks it on is over it.
    const crew = agent(-9.3, 0.4, person({ kind: 'crew' }));
    const all = draw(frameOf([crew, truck({ bed: 1, hook: { back: 9, right: 0.5 } })]));
    expect(all.some(({ flags, colors }) => flags & Flag.whole && !(flags & CellBit.vehicle) && colors[0] !== TOW_COLORS.cable)).toBe(true); // prettier-ignore
  });

  it('casts a shadow for a car on the bed from as high up as that is, and none for cable and marks', () => {
    const shades = (tow: Towing) => shadesOf(truck(tow)).map((shade) => shade.slice(6, 8));
    const [[under], [up, top]] = shades({ bed: 0, load: towed }) as [number[], number[]];
    expect(under).toBe(0);
    expect(up).toBeGreaterThan(0.8);
    expect(top! - up!).toBeCloseTo(VEHICLES.car.height);
    // Hardly up yet, it is near the street.
    const { slides, end } = TOW_BED;
    const low = shades({ bed: 1, load: { ...towed, back: end + slides } }).at(-1)!;
    expect(low[0]).toBeLessThan(0.1);
    const hook = { back: 9, right: 0 };
    expect(shades({ bed: 1, hook })).toHaveLength(shades({ bed: 1 }).length);
    for (const kind of ['skid', 'shards'] as const) {
      const works = { kind, length: 4, width: 2 } as const;
      expect(shadesOf(agent(0, 0, { prop: 'works', works })), kind).toEqual([]);
      const lies = draw(frameOf([agent(0, 0, { prop: 'works', works })]));
      expect(
        lies.every(({ flags }) => flags & Flag.lies),
        kind,
      ).toBe(true);
    }
  });

  it('flashes the light bar of a tow truck by itself, without the blue and red of the others', () => {
    const flash = (half: 0 | 1) => {
      const [one] = draw(frameOf([{ ...truck(), beacon: { colors: [0, 1], half } }]));
      return [one!.flags >> Flag.beacon, stampsAt.join()];
    };
    const [left, right] = [flash(0), flash(1)];
    expect([left[0], right[0]]).toEqual([0, 0]);
    expect(left[1]).not.toBe(right[1]);
  });

  it('lights white lamps on what backs, as long as it does', () => {
    const [ahead] = which(car(0, 0, { inspectionId: 9 }));
    expect(which(car(0, 0, { inspectionId: 9, backs: true }))[0]).not.toBe(ahead);
  });

  it('sparks once as two touch, and steams while the hood does, the way the wind blows', () => {
    const over = (wreck: VisibleAgent['wreck'], time = 100, dir = [0, 0]) =>
      above(frameOf([car(0, 0, { inspectionId: 9, wreck })], {}, { time, weather: { rain: 0, wind: { dir, strength: 1 } } as unknown as DrawingFrame['weather'] })); // prettier-ignore
    expect(over({ ...nose, since: 0.2 }).length).toBeGreaterThan(6);
    // Only once for the two of them.
    expect(over({ end: 'tail', since: 0.2 })).toEqual([]);
    expect(over(nose)).toEqual([]);
    expect(over({ ...nose, steam: 1 }).length).toBeGreaterThan(
      over({ ...nose, steam: 0.3 }).length,
    );
    expect(over({ ...nose, steam: 1 }, 0)).toEqual([]);
    const middle = (dir: number[]) => {
      const all = over({ ...nose, steam: 1 }, 100, dir);
      return all.reduce((sum, { row }) => sum + row, 0) / all.length;
    };
    expect(middle([0, -1])).toBeLessThan(middle([0, 1]) - 2);
    // Also on the truck that takes it away.
    const load = { ...towed, wreck: { ...nose, steam: 1 } };
    expect(above(frameOf([truck({ bed: 0, load })], {}, { time: 100 })).length).toBeGreaterThan(3);
  });

  it('dresses the police in blue with a cap, all of them alike', () => {
    const officer = (inspectionId: number, work?: StreetWork) =>
      draw(frameOf([agent(0, 0, { ...person({ kind: 'officer' }), inspectionId, work })], {}, { time: 100 })); // prettier-ignore
    const looks = [1, 2, 3, 4, 5, 6].map((id) => JSON.stringify(officer(id)[0]!.colors));
    expect(new Set(looks).size).toBe(1);
    expect(officer(1)[0]!.colors[0]).toBe(OFFICER.shirt);
    const vest = draw(frameOf([agent(0, 0, person({ kind: 'crew' }))]))[0]!.colors[0];
    expect(vest).not.toBe(OFFICER.shirt);
    // They hold out the same flags as a crew does.
    const flags = (kind: 'crew' | 'officer') =>
      draw(frameOf([agent(0, 0, { ...person({ kind }), inspectionId: 1, work: 'stop' })], {}, { time: 100 })).at(-1)!.colors[0]; // prettier-ignore
    expect(flags('officer')).toBe(flags('crew'));
  });

  it('shows by their hands who phones, writes, sweeps or bends over a hook', () => {
    const at = (work: StreetWork | undefined, time: number) => {
      const all = draw(
        frameOf([agent(0, 0, { ...person(), inspectionId: 8, work })], {}, { time }),
      );
      return JSON.stringify([all, sheetAt]);
    };
    const poses = [undefined, 'phone', 'note', 'sweep', 'hook'] as const;
    expect(new Set(poses.map((work) => at(work, 100))).size).toBe(poses.length);
    const times = [100, 100.4, 100.8, 101.2];
    for (const work of ['note', 'sweep', 'hook'] as const)
      expect(new Set(times.map((time) => at(work, time))).size, work).toBeGreaterThan(1);
    expect(new Set(times.map((time) => at('phone', time))).size).toBe(1);
  });
});

describe('who comes and goes', () => {
  /** How dim somebody is whom a car hides from `time` on, and which column their drawing is in. */
  const fading = (more: Partial<DrawingFrame>, id: number, rate: number) => {
    const them = agent(0, 0, { inspectionId: id });
    const from = 400 + id;
    const all: { column: number; dimmed: number }[] = [];
    for (let i = 0; i < 0.6 * rate; i++) {
      const hides = i / rate > 0.3 ? [car(0, 0, { inspectionId: id + 1 })] : [];
      const seen = draw(frameOf([them, ...hides], {}, { time: from + i / rate, ...more }));
      const one = seen.findIndex(({ flags }) => !(flags & CellBit.vehicle));
      if (one < 0) break;
      const column = sheetAt[one]![0]!;
      all.push({ column: Math.floor(column), dimmed: column % 1 });
    }
    return all;
  };
  const check = (all: ReturnType<typeof fading>, rate: number) => {
    // Never a bit of the drawing beside theirs, and never lit again at the end.
    expect(new Set(all.map(({ column }) => column)).size).toBe(1);
    const gone = all.slice(all.findIndex(({ dimmed }) => dimmed > 0)).map(({ dimmed }) => dimmed);
    expect(gone.length).toBeGreaterThanOrEqual(Math.floor(0.2 * rate) - 1);
    for (const [i, dimmed] of gone.entries()) {
      const by = dimmed - (gone[i - 1] ?? 0);
      expect(by).toBeGreaterThan(0);
      expect(by).toBeLessThan(5 / rate + 0.04);
    }
  };

  it('fades bit by bit, at any frame rate', () => {
    for (const [i, rate] of [24, 30, 60, 90, 120].entries()) check(fading({}, 9000 + i * 10, rate), rate); // prettier-ignore
  });

  it('fades as well where they stand up', async () => {
    glide();
    const stand = await import('./stand');
    const { tiltOf } = await import('../tilt');
    const tilt = tiltOf(30, frameOf([]).view);
    check(fading({ tilt, stand, shown: {} }, 9100, 60), 60);
  });

  it('fades whoever others stand in front of there, too', async () => {
    glide();
    const stand = await import('./stand');
    const { tiltOf } = await import('../tilt');
    const tilt = tiltOf(30, frameOf([]).view);
    const them = agent(0, 0, { ...person(), inspectionId: 9200 });
    // Three come up to them, and leave no more than scraps.
    const others = [-0.3, 0, 0.3].map((x, i) => agent(x, 0.2, { ...person(), inspectionId: 9201 + i })); // prettier-ignore
    const dimmed = Array.from({ length: 36 }, (_, i) => {
      draw(frameOf(i > 17 ? [them, ...others] : [them], {}, { time: 700 + i / 60, tilt, stand, shown: {} })); // prettier-ignore
      return sheetAt.map(([column]) => column! % 1);
    });
    expect(
      dimmed
        .slice(1, 18)
        .flat()
        .every((by) => !by),
    ).toBe(true);
    const partly = dimmed.slice(18).flat().filter((by) => by > 0); // prettier-ignore
    expect(new Set(partly).size).toBeGreaterThan(6);
  });
});

it('trails the color of a car over the street behind it, only from afar and while it drives', () => {
  // How wide it is drawn as it goes on so many meters a tenth of a second.
  const drive = (zoom: number, meters: number, seed: number, more: Partial<VisibleAgent> = {}) => {
    let cols = 0;
    for (let i = 0; i < 10; i++) {
      const one = car(i * meters, 0, { drawSeed: seed, ...more });
      [{ cols }] = draw(frameOf([one], { camera: { ...camera, zoom } }, { time: 50 + i / 10 })) as [Instance]; // prettier-ignore
    }
    return cols;
  };
  const still = drive(15.5, 0, 9001);
  expect(drive(15.5, 1, 9002)).toBeGreaterThan(still);
  expect(drive(15.5, 1, 9003, { lamps: { kind: 'brake' } })).toBeLessThanOrEqual(still + 2);
  expect(drive(17.5, 1, 9004)).toBe(drive(17.5, 0, 9005));

  // One right behind another is there as well, on the first one's trail.
  let line: unknown[] = [];
  for (let i = 0; i < 10; i++) {
    const cars = [9006, 9007].map((drawSeed, j) => car(i - j * 11, 0, { drawSeed }));
    line = draw(frameOf(cars, { camera: { ...camera, zoom: 15.5 } }, { time: 80 + i / 10 }));
  }
  expect(line).toHaveLength(2);
});

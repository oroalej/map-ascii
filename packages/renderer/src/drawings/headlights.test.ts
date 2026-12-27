import { beforeEach, expect, it, vi, type Mock } from 'vitest';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { IN_EYES } from '../life/headlights';
import type { VisibleAgent } from '../life/simulate';
import { optionalProgram } from '../optional-programs';
import {
  beamGlsl,
  headlightFragment,
  headlightVertex,
  litFragment,
} from '../shaders/drawings/headlights';
import { glideFragment } from '../shaders/drawings/glide';
import { Marked, OFF_GROUND, type DrawingFrame } from './frame';
import {
  beamUniforms,
  drawHeadlights,
  MOST,
  packHeadlights,
  STRIDE,
  tellGlare,
  washed,
} from './headlights';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
  createTexture: vi.fn(() => ({})),
}));
vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn() }));
vi.mock('../life/street-fog', async (load) => ({
  ...(await load<object>()),
  // The west of the view is in a bank, and the east clear.
  blindIn: vi.fn((lies, [lng]) => (lies && lng < 0 ? 1 : 0)),
}));

/** A degree is a m here, and a cell a m; so is a character. */
const car = (lng: number, lat: number, over: object = {}) =>
  ({ kind: 'vehicle', vehicle: 'car', lng, lat, flap: 0, ahead: [lng + 1, lat], ...over }) as unknown as VisibleAgent; // prettier-ignore
const frame = (agents: VisibleAgent[], over: object = {}, zoom = 19) =>
  ({
    beams: true,
    agents,
    view: { camera: { lng: 0, lat: 0, zoom }, cellDev: { w: 8, h: 8 }, width: 800, height: 400 },
    grid: { shiftX: 0, shiftY: 0 },
    placement: { toCell: (lng: number, lat: number) => [lng + 50, 25 - lat] },
    scene: {},
    base: [0, 0],
    offset: [0, 0],
    theme: { uniforms: { accent: [1, 1, 1] } },
    box: [8, 13],
    slots: [100, 32],
    metersPerPx: 0.125,
    framebuffer: 'picks',
    groundPicks: 'ground',
    lighting: { u_lampShow: 1, u_lampDay: 0 },
    daylight: 0,
    moon: 0,
    focused: false,
    weather: { rain: 0, wind: null, lampDay: 0 },
    ...over,
  }) as unknown as DrawingFrame;
const out = new Float32Array(MOST * STRIDE);
const packed = (...given: Parameters<typeof frame>) => packHeadlights(out, frame(...given));

type Spies = Record<string, unknown> & Record<'draw' | 'bind' | 'freed' | 'copied', Mock>;
let spies: Spies;
let gl: GL;
let programs: Programs;
const links = new Map<string, object>();
const targets = { sub: { classTex: 'crowned' }, subBase: { classTex: 'base', attrTex: 'attr' } } as unknown as CellTargets; // prettier-ignore
beforeEach(() => {
  vi.clearAllMocks();
  links.clear();
  vi.mocked(optionalProgram).mockImplementation((_gl, _programs, name) => {
    if (!links.has(name)) links.set(name, { program: name });
    return links.get(name) as never;
  });
  spies = { draw: vi.fn(), bind: vi.fn(), freed: vi.fn(), copied: vi.fn() };
  Object.assign(spies, {
    drawArraysInstanced: spies.draw,
    bindFramebuffer: spies.bind,
    deleteTexture: spies.freed,
    copyTexSubImage2D: spies.copied,
  });
  gl = new Proxy(spies as Record<string, unknown>, {
    get: (known, key: string) => (known[key] ??= /^[A-Z]/.test(key) ? key : vi.fn(() => ({}))),
  }) as unknown as GL;
  programs = { emptyVao: 'empty', roads: { texture: 'strips' } } as unknown as Programs;
});

it('packs a beam from the front of each vehicle, the way it goes', () => {
  expect(packed([car(0, 0)])).toBe(1);
  const [x, y, fx, fy, off, reach] = out;
  // The middle of the canvas, and half a car ahead.
  expect(x! / 8).toBeCloseTo(50 + 4.5 / 2, 0);
  expect(y! / 8).toBeCloseTo(25);
  expect([fx, fy]).toEqual([1, 0]);
  expect(off).toBeGreaterThan(0.5);
  expect(reach).toBeCloseTo(24, 0);
  // It goes along with the vehicle.
  packed([car(1, 0)]);
  expect(out[0]! - x!).toBeCloseTo(8);
});

it('has none by day, from afar, in the legend’s focus, off the screen or on a slow machine', () => {
  const all = [car(0, 0), car(0, 5, { vehicle: 'motorcycle' })];
  expect(packed(all)).toBe(2);
  expect(packed(all, { daylight: 1, weather: { rain: 0, lampDay: 1 } })).toBe(0);
  expect(packed(all, {}, 16.9)).toBe(0);
  expect(packed(all, { focused: true })).toBe(0);
  expect(packed(all, { beams: false })).toBe(0);
  expect(packed([car(200, 0), car(0, 0, { parked: true }), car(0, 0, { vehicle: 'bicycle' })])).toBe(0); // prettier-ignore
});

it('shines in fog by day, and only where that lies', () => {
  const day = { daylight: 1, weather: { rain: 0, lampDay: 1, fogLies: { amount: 0.6 } } };
  expect(packed([car(-20, 0), car(20, 0)], day)).toBe(1);
  expect(out[7]).toBe(0);
  expect(out[8]).toBe(9.5);
  expect(out[9]).toBeGreaterThan(0.5);
});

it('gives each its own color and beam, and only one side where a lamp is out', () => {
  // The cars of a city, one after another.
  const looks = Array.from({ length: 200 }, (_, inspectionId) => {
    packed([car(0, 0, { inspectionId })]);
    const [, , , , off, reach, spread] = out;
    const [cool, , left, right] = out.subarray(12);
    return { off: off!, reach: reach!, spread: spread!, cool: cool!, left: left!, right: right! }; // prettier-ignore
  });
  const range = (of: 'reach' | 'spread' | 'cool') => {
    const all = looks.map((look) => look[of]);
    return [Math.min(...all), Math.max(...all)] as const;
  };
  expect(range('cool')[0]).toBeLessThan(0.1);
  expect(range('cool')[1]).toBeGreaterThan(0.9);
  expect(range('reach')[1] / range('reach')[0]).toBeGreaterThan(1.6);
  expect(range('spread')[1] / range('spread')[0]).toBeGreaterThan(1.6);
  const lone = looks.filter(({ left, right }) => !left || !right);
  expect(lone.length).toBeGreaterThan(0);
  for (const { off, left, right } of lone) {
    expect(off).toBeGreaterThan(0.5);
    expect(left + right).toBe(1);
  }
  expect(
    looks.some(({ off, left, right }) => off && left && right && Math.min(left, right) < 0.7),
  ).toBe(true);
});

it('has none on one whose engine is off, or who has dimmed them', () => {
  expect(packed([car(0, 0, { dim: true })])).toBe(0);
});

it('has a gap behind whoever is in it', () => {
  packed([car(0, 0), { kind: 'person', lng: 9, lat: 0, flap: 0 }]);
  const [from, side, half, gap] = out.subarray(16);
  expect(from).toBeCloseTo(9 - 2.2 + 0.35, 0);
  expect(side).toBeCloseTo(0);
  expect(half).toBeGreaterThan(0.3);
  expect(gap).toBeGreaterThan(1);
  expect([...out.subarray(20, STRIDE)].every((n) => !n)).toBe(true);
});

it('keeps the beams nearest to the middle when there are too many', () => {
  const many = Array.from({ length: MOST + 20 }, (_, i) => car(i / 2, 0));
  expect(packed(many)).toBe(MOST);
  const from = Array.from({ length: MOST }, (_, i) => out[i * STRIDE]! / 8);
  expect(Math.max(...from)).toBeLessThan(50 + MOST / 2 + 3);
});

it('asks for no program and no target without a beam', () => {
  drawHeadlights(gl, programs, targets, frame([car(0, 0)], { daylight: 1, weather: { rain: 0 } }));
  drawHeadlights(gl, { ...programs, lite: true }, targets, frame([car(0, 0)]));
  expect(optionalProgram).not.toHaveBeenCalled();
  expect(spies.draw).not.toHaveBeenCalled();
  const none = 'none' as unknown as WebGLTexture;
  expect(beamUniforms(none)).toMatchObject({
    u_beams: none,
    u_beamed: 0,
    u_wash: none,
    u_washed: 0,
  });
  expect(beamUniforms(none)).toMatchObject({ u_lost: none, u_kept: none, u_losing: 0 });
});

it('passes on the colored light of the screens, for the one frame that has it', () => {
  const none = 'none' as unknown as WebGLTexture;
  washed.by = 'wash';
  expect(beamUniforms(none)).toMatchObject({ u_wash: 'wash', u_washed: 1 });
  drawHeadlights(gl, programs, targets, frame([]));
  expect(beamUniforms(none)).toMatchObject({ u_wash: none, u_washed: 0 });
});

it('draws all beams in one go, lights the picks from a copy, and leaves them bound', () => {
  drawHeadlights(gl, programs, targets, frame([car(0, 0), car(5, 5)]));
  expect(spies.draw).toHaveBeenCalledExactlyOnceWith('TRIANGLE_STRIP', 0, 4, 2);
  expect(spies.copied).toHaveBeenCalledExactlyOnceWith('TEXTURE_2D', 0, 0, 0, 0, 0, 100, 32);
  expect(spies.bind).toHaveBeenLastCalledWith('FRAMEBUFFER', 'picks');
  const { u_beams, u_beamed } = beamUniforms('none');
  expect(u_beamed).toBe(1);
  expect(vi.mocked(setChangedUniforms).mock.lastCall![1]).toMatchObject({ u_beams });
  // Whoever glides is dark again once it is gone.
  drawHeadlights(gl, programs, targets, frame([]));
  expect(beamUniforms('none').u_beamed).toBe(0);
});

it('leaves out what hangs over the street, as the top of a billboard on a flat map', () => {
  drawHeadlights(gl, programs, targets, frame([car(0, 0)]));
  const { stencilFunc } = gl as unknown as Record<string, ReturnType<typeof vi.fn>>;
  expect(stencilFunc!.mock.calls).toEqual([['NOTEQUAL', Marked.trees | Marked.stands, OFF_GROUND]]);
});

it('keeps its target until the screen has another size, or the context is lost', () => {
  const one = [car(0, 0)];
  drawHeadlights(gl, programs, targets, frame(one));
  const first = beamUniforms({}).u_beams;
  drawHeadlights(gl, programs, targets, frame(one));
  expect(beamUniforms({}).u_beams).toBe(first);
  expect(spies.freed).not.toHaveBeenCalled();
  drawHeadlights(gl, programs, targets, frame(one, { slots: [101, 32] }));
  expect(beamUniforms({}).u_beams).not.toBe(first);
  expect(spies.freed).toHaveBeenCalledTimes(2);
  // A new context has programs of its own, and nothing of the old one is touched.
  const second = beamUniforms({}).u_beams;
  links.clear();
  drawHeadlights(gl, programs, targets, frame(one, { slots: [101, 32] }));
  expect(beamUniforms({}).u_beams).not.toBe(second);
  expect(spies.freed).toHaveBeenCalledTimes(2);
});

it('waits for both programs, and lights nothing until they have linked', () => {
  vi.mocked(optionalProgram).mockImplementation((_gl, _programs, name) =>
    name === 'headlit' ? undefined : ({ program: name } as never),
  );
  drawHeadlights(gl, programs, targets, frame([car(0, 0)]));
  expect(spies.draw).not.toHaveBeenCalled();
  expect(beamUniforms({}).u_beamed).toBe(0);
});

it('gives its shaders all they ask for', () => {
  drawHeadlights(gl, programs, targets, frame([car(0, 0)]));
  const [cast, lit] = vi.mocked(setChangedUniforms).mock.calls.map(([, values]) => values);
  const asked = (source: string) => [...source.matchAll(/^uniform \w+ (\w+)/gm)].map(([, name]) => name!); // prettier-ignore
  expect(asked(headlightVertex + headlightFragment).filter((name) => !(name in cast!))).toEqual([]);
  expect(asked(litFragment).filter((name) => !(name in lit!))).toEqual([]);
  expect(asked(beamGlsl).filter((name) => !(name in beamUniforms({})))).toEqual([]);
  // What is paint is told from the ground without whoever is on it, and by the streets' own strips.
  expect(lit).toMatchObject({ u_ground: 'ground', u_road: 'strips' });
  expect(glideFragment()).toContain(beamGlsl);
  // Every character in it is one of the map's by now.
  expect(litFragment.replace(/\/\/.*/g, '')).not.toMatch(/['"`\\]/);
});

it('has someone who gets it in their eyes mind it, one now and then', () => {
  const walker = (lng: number, on: number) =>
    ({ kind: 'person', lng, lat: 0, flap: 0, ahead: [lng + on, 0] }) as unknown as VisibleAgent;
  const told = (agents: VisibleAgent[], from: number, to: number) => {
    const feel = vi.fn();
    for (let time = from; time < to; time += 0.1) {
      packed(agents, { time });
      tellGlare(feel);
    }
    return feel.mock.calls;
  };
  expect(told([car(0, 0), walker(8, 1)], 0, 60)).toEqual([]);
  const minded = told([car(0, 0), walker(8, -1), walker(8.5, -1), walker(30, -1)], 60, 360);
  expect(minded.length).toBeGreaterThan(300 / IN_EYES.apart[1] - 1);
  expect(minded.length).toBeLessThan(300 / IN_EYES.apart[0] + 2);
  expect(new Set(minded.map(([at]) => (at as readonly number[])[0]))).toEqual(new Set([8, 8.5]));
  expect(minded[0]!.slice(1)).toEqual([['dazzled'], 0.5, 1]);
});

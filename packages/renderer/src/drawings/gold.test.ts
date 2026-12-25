import { beforeEach, expect, it, vi } from 'vitest';
import { LINES } from '../characters';
import { classId } from '../classes';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { SKY } from '../life/sky';
import { optionalProgram } from '../optional-programs';
import { LETTERS } from '../shaders/ascii';
import { FULLER, goldFragment, Tall } from '../shaders/drawings/gold';
import { themes } from '../theme';
import { raisedOf } from '../tilt';
import { themeUniforms } from '../theme-uniforms';
import { Marked, type DrawingFrame } from './frame';
import { drawGold, goldenLight, goldShown } from './gold';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
}));
vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn(() => ({ program: 'gold' })) }));

/** Every tenth of a degree from well below the horizon to where the day has none of it. */
const HOUR = Array.from({ length: 181 }, (_, i) => i / 10 - 3);

it('is there while the sun is low, and comes and goes without a jump', () => {
  for (const altitude of [-90, -2, 13, 60]) {
    expect(goldenLight(altitude)).toMatchObject({ light: 0, shade: 0 });
  }
  for (const altitude of [1, 2, 3.5, 5]) expect(goldenLight(altitude).light).toBe(1);
  // On the very tallest it is still there once the sun has set.
  expect(goldenLight(-1).light).toBeGreaterThan(0.5);
  for (const [i, altitude] of HOUR.entries()) {
    const [a, b] = [goldenLight(HOUR[i - 1] ?? altitude), goldenLight(altitude)];
    // The sun takes half a minute for a tenth of a degree.
    for (const key of ['light', 'shade'] as const) expect(Math.abs(b[key] - a[key])).toBeLessThan(0.1); // prettier-ignore
    expect(b.shade).toBeLessThanOrEqual(b.light);
  }
});

it('climbs down from the treetops into the streets as the sun rises, and its shadows shorten', () => {
  const all = HOUR.map(goldenLight);
  for (const [i, now] of all.entries()) {
    const before = all[i - 1] ?? now;
    expect(now.rise).toBeLessThanOrEqual(before.rise);
    expect(now.fall).toBeLessThanOrEqual(before.fall);
  }
  // At first it is over all but the tallest, by the end of it on the ground.
  expect(goldenLight(-1).rise).toBeGreaterThan(8);
  expect(goldenLight(5).rise).toBeLessThan(0);
});

it('is rose at the horizon, then gold, then nearly white', () => {
  const [rose, gold, day] = [-1.5, 3, 12].map((altitude) => goldenLight(altitude).color);
  for (const color of [rose!, gold!, day!]) {
    expect(color[0]).toBe(1);
    expect(color[1]).toBeGreaterThan(color[2]);
  }
  expect(rose![1]).toBeLessThan(gold![1]);
  expect(gold![1]).toBeLessThan(day![1]);
  expect(gold![2]).toBeLessThan(day![2]);
});

const camera = (zoom: number) => ({ lng: 123.19, lat: 13.62, zoom });
const given = (weather: Partial<DrawingFrame['weather']> = {}, zoom = 19, focused = false) =>
  goldShown({
    view: { camera: camera(zoom) } as DrawingFrame['view'],
    weather: { rain: 0, wind: null, ...weather },
    focused,
  });

it('is not there under a closed sky, hardly in the rain, and never in the legend’s focus', () => {
  expect(given()).toBe(1);
  expect(given({ cloudCover: SKY.maxCover })).toBe(1);
  expect(given({ cloudCover: 1 })).toBe(0);
  expect(given({ rain: 1 })).toBeLessThan(0.2);
  // Rain while the sun shines leaves it its light.
  expect(given({ rain: 0.3, gloom: 0 })).toBe(1);
  expect(given({}, 19, true)).toBe(0);
  // Nor while the sun is still behind the mountain.
  expect(given({ shaded: 1 })).toBe(0);
  // Wherever houses are drawn; from far above there is nothing for it to be on.
  expect(given({}, 17.5)).toBe(1);
  expect(given({}, 15)).toBe(0);
});

it('makes the lit ground fuller, and leaves lines as they are', () => {
  const lines: string[] = Object.values(LINES);
  for (const [from, to] of FULLER) {
    expect(LETTERS).toContain(from);
    expect(LETTERS).toContain(to);
    expect(lines).not.toContain(from);
    expect(lines).not.toContain(to);
  }
  expect(goldFragment).toContain(`if (glyph == ${LETTERS.indexOf(',')})`);
});

const stencilFunc = vi.fn();
const drawArrays = vi.fn();
const bindFramebuffer = vi.fn();
const gl = {
  TRIANGLES: 'TRIANGLES',
  STENCIL_TEST: 'STENCIL_TEST',
  EQUAL: 'EQUAL',
  KEEP: 'KEEP',
  FRAMEBUFFER: 'FRAMEBUFFER',
  DRAW_FRAMEBUFFER: 'DRAW_FRAMEBUFFER',
  enable: vi.fn(),
  disable: vi.fn(),
  bindFramebuffer,
  blitFramebuffer: vi.fn(),
  stencilFunc,
  stencilOp: vi.fn(),
  useProgram: vi.fn(),
  bindVertexArray: vi.fn(),
  drawArrays,
} as unknown as GL;
const programs = { emptyVao: 'empty' } as unknown as Programs;
const records = (name: string) => ({ classTex: `${name} class`, attrTex: `${name} attr`, idTex: `${name} id` }); // prettier-ignore
const targets = { sub: records('all'), subBase: records('base'), lightTex: 'light', glyphTex: 'glyphs' } as unknown as CellTargets; // prettier-ignore
const draw = (altitude: number | undefined, over: Partial<DrawingFrame> = {}) =>
  drawGold(gl, programs, targets, {
    metersPerPx: 0.1,
    box: [7, 12],
    base: [0, 0],
    offset: [0, 0],
    slots: [20, 10],
    scene: { texture: 'scene', width: 350, height: 360 },
    view: { camera: camera(19), dpr: 1, cellDev: { w: 7, h: 12 } },
    grid: { shiftX: 0, shiftY: 0 },
    theme: { uniforms: themeUniforms(themes.dark) },
    lighting: { u_lampShow: 1, u_meterOrigin: [40, 50], u_meterStep: [0.3, 0.6] },
    weather: { rain: 0, wind: null },
    ground: 'ground',
    framebuffer: 'movers',
    picks: 'picks',
    sun: null,
    sunAt: altitude === undefined ? undefined : { azimuth: 245, altitude },
    focused: false,
    crowned: false,
    ...over,
  } as unknown as DrawingFrame);
beforeEach(() => vi.clearAllMocks());

it('asks for no program by day, by night, or without a sun', () => {
  for (const altitude of [undefined, 60, 13, -2, -40]) draw(altitude);
  draw(3, { focused: true });
  draw(3, { weather: { rain: 0, wind: null, cloudCover: 1 } });
  expect(optionalProgram).not.toHaveBeenCalled();
  expect(bindFramebuffer).not.toHaveBeenCalled();
});

it('leaves the ground as it is until its program has linked', () => {
  vi.mocked(optionalProgram).mockReturnValueOnce(undefined);
  draw(3);
  expect(bindFramebuffer).not.toHaveBeenCalled();
  expect(drawArrays).not.toHaveBeenCalled();
});

it('goes once over every character: leaves, what stands in the streets, and the rest', () => {
  draw(3);
  // It writes to the ground what it reads from a copy.
  expect(bindFramebuffer.mock.calls).toEqual([
    ['DRAW_FRAMEBUFFER', 'movers'],
    ['FRAMEBUFFER', 'ground'],
  ]);
  const [first, ...parts] = vi
    .mocked(setChangedUniforms)
    .mock.calls.map(([, uniforms]) => uniforms);
  expect(parts.map((uniforms) => uniforms.u_part)).toEqual([Marked.trees, Marked.stands, 0]);
  expect(drawArrays).toHaveBeenCalledTimes(3);
  // Every mark is in exactly one of them.
  for (const mark of [0, Marked.stands, Marked.trees, Marked.trees | Marked.stands]) {
    const hit = stencilFunc.mock.calls.filter(([, part, mask]) => (mark & mask) === (part & mask));
    expect(hit).toHaveLength(1);
  }
  expect(first).toMatchObject({
    u_picks: 'picks',
    u_baseClass: 'base class',
    u_allClass: 'all class',
    u_strong: [1, 1],
    u_gold: goldenLight(3).color,
  });
  // In the west-southwest, where it sets in December.
  const [x, y] = first!.u_toSun as number[];
  expect(x).toBeLessThan(-0.8);
  expect(y).toBeGreaterThan(0);
  const tall = first!.u_tall as Int32Array;
  expect(tall[classId('building')]).toBe(Tall.roof);
  expect(tall[classId('tree_crown')]).toBe(Tall.crown);
  expect(tall[classId('road_minor')]).toBe(Tall.ground);
});

it('knows no roofs under the crowns where only the crowns are drawn', () => {
  draw(3, { crowned: true });
  expect(vi.mocked(setChangedUniforms).mock.calls[0]![1]).toMatchObject({
    u_baseClass: 'all class',
  });
});

it('knows how high up a leaning wall a character is, in true meters', () => {
  const body = /float heightOf\(float raised\) \{([^}]*)\}/.exec(goldFragment)![1]!;
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- the shader's own sum, as JS
  const heightOf = new Function('raised', 'sqrt', body.replace('float b', 'const b')) as (raised: number, sqrt: typeof Math.sqrt) => number; // prettier-ignore
  for (const high of [0, 1, 4, 9, 15, 30])
    expect(heightOf(raisedOf(high), Math.sqrt)).toBeCloseTo(high, 6);
});

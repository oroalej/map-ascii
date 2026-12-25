import type { Relief } from '@atlas/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DrawingFrame } from '../drawings/frame';
import type * as GpuModule from '../gpu';
import { createTexture, setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram } from '../optional-programs';
import { drawShadow, drawValleyFog, plainFrom, type ValleyFrame } from './dawn-drawing';
import { MountainShadow } from './horizon';
import { mountainShadeFragment } from './shadow-shader';
import { NO_FLOW, valleyField } from './valley-fog';
import { valleyFragment } from './valley-shader';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
  createTexture: vi.fn(() => 'texture'),
}));
const infos: Record<string, object> = {};
vi.mock('../optional-programs', () => ({
  optionalProgram: vi.fn((_gl, _programs, name: string) => (infos[name] ??= { program: name })),
}));

const drawArrays = vi.fn(),
  blend = vi.fn(),
  deleteTexture = vi.fn(),
  texSubImage2D = vi.fn();
const gl = {
  TRIANGLES: 'TRIANGLES',
  DST_COLOR: 'DST_COLOR',
  SRC_COLOR: 'SRC_COLOR',
  ZERO: 'ZERO',
  ONE: 'ONE',
  useProgram: vi.fn(),
  bindVertexArray: vi.fn(),
  activeTexture: vi.fn(),
  texParameteri: vi.fn(),
  bindTexture: vi.fn(),
  pixelStorei: vi.fn(),
  texSubImage2D,
  deleteTexture,
  enable: vi.fn(),
  disable: vi.fn(),
  blendFuncSeparate: blend,
  drawArrays,
} as unknown as GL;
const programs = { emptyVao: 'empty' } as unknown as Programs;
const targets = { sub: {}, subBase: {} } as unknown as CellTargets;
const relief: Relief = {
  bounds: [123, 13.6, 123.1, 13.7],
  cols: 2,
  rows: 2,
  unit: 10,
  heights: [0, 200, 0, 200],
  valleys: [{ line: [1230800, 136500, -600, 0], half: [15, 15], from: 0 }],
};
const frame = (zoom: number) =>
  ({
    metersPerPx: 0.25,
    box: [7, 12],
    base: [0, 0],
    offset: [0, 0],
    scene: { texture: 'scene', width: 350, height: 360 },
    view: { camera: { lng: 123.05, lat: 13.65, zoom }, dpr: 1, cellDev: { w: 7, h: 12 } },
    grid: { shiftX: 3, shiftY: 4 },
    placement: { toCell: (lng: number, lat: number) => [(lng - 123) * 1e4, (13.7 - lat) * 1e4] },
    theme: { uniforms: { accent: [1, 1, 1] } },
    weather: {},
    daylight: 0.5,
    moon: 0,
    time: 3,
    focused: false,
  }) as unknown as DrawingFrame;
const shadowAt = (altitude: number) => {
  const shadow = new MountainShadow(relief);
  shadow.follow({ azimuth: 90, altitude }, 1);
  return shadow;
};
const fog = (over: Partial<ValleyFrame> = {}): ValleyFrame => ({
  relief,
  field: valleyField(relief)!,
  flow: { amount: 0.7, front: 9000, pool: 0.5, burnt: 0.1 },
  shadow: shadowAt(3),
  trail: [],
  near: true,
  ...over,
});
const given = () => vi.mocked(setChangedUniforms).mock.lastCall![1];
beforeEach(() => vi.clearAllMocks());

/** What a shader asks for, by name. */
const asked = (shader: string) =>
  [...shader.matchAll(/^uniform \w+ (\w+)/gm)].map(([, name]) => name!);

describe("the mountain's shadow", () => {
  const draw = (altitude: number, zoom = 16, shadow = shadowAt(altitude), falls = true) =>
    drawShadow(gl, programs, targets, frame(zoom), relief, shadow, falls);
  it('changes only colors, and is not drawn by night or by day', () => {
    draw(3);
    expect(drawArrays).toHaveBeenCalledOnce();
    // The alpha holds which character it is.
    expect(blend).toHaveBeenCalledExactlyOnceWith('DST_COLOR', 'SRC_COLOR', 'ZERO', 'ONE');
    for (const altitude of [-20, 50]) draw(altitude);
    expect(drawArrays).toHaveBeenCalledOnce();
  });
  it('leaves the warm light close up to the golden hour, and has none once the sun is up', () => {
    draw(3, 15);
    expect(given().u_warm).toBeGreaterThan(0.9);
    draw(3, 19);
    expect(given()).toMatchObject({ u_warm: 0, u_near: 0 });
    draw(16, 15);
    expect(given().u_warm).toBe(0);
  });
  it('takes no pass where the sun is over all land in view, unless its light is warm', () => {
    draw(5, 19, shadowAt(5), false);
    expect(drawArrays).not.toHaveBeenCalled();
    draw(5, 15, shadowAt(5), false);
    expect(drawArrays).toHaveBeenCalledOnce();
  });
  it('sends the shadow again only once it has moved, in the texture it has', () => {
    const shadow = shadowAt(3);
    draw(3, 16, shadow);
    vi.clearAllMocks();
    draw(3, 16, shadow);
    expect(createTexture).not.toHaveBeenCalled();
    shadow.follow({ azimuth: 90, altitude: 3.5 }, 1);
    draw(3, 16, shadow);
    expect(texSubImage2D).toHaveBeenCalledOnce();
    // Which is the fog's as well.
    drawValleyFog(gl, programs, targets, frame(16), fog({ shadow }));
    expect(texSubImage2D).toHaveBeenCalledOnce();
    // Another city's takes the place of it.
    draw(3);
    expect(deleteTexture).toHaveBeenCalledOnce();
  });
});

describe('the fog in the valleys', () => {
  const draw = (over?: Partial<ValleyFrame>, zoom = 16) =>
    drawValleyFog(gl, programs, targets, frame(zoom), fog(over));
  it('is drawn while there is any, from afar also for what lies in the plain', () => {
    draw();
    expect(drawArrays).toHaveBeenCalledOnce();
    draw({ flow: NO_FLOW });
    expect(drawArrays).toHaveBeenCalledOnce();
    // Close up the fields' own fog draws that.
    expect([19, 15].map((zoom) => plainFrom(zoom === 19 ? 1 : 15))).toEqual([0, 1]);
    draw({ flow: { ...NO_FLOW, pool: 0.5 } }, 19);
    expect(drawArrays).toHaveBeenCalledOnce();
    draw({ flow: { ...NO_FLOW, pool: 0.5 } }, 15);
    expect(drawArrays).toHaveBeenCalledTimes(2);
  });
  it('takes no pass where there is no valley, but for the plain’s from afar', () => {
    draw({ near: false }, 19);
    expect(drawArrays).not.toHaveBeenCalled();
    draw({ near: false }, 15);
    expect(drawArrays).toHaveBeenCalledOnce();
  });
  it('goes by how close one is', () => {
    draw({}, 15);
    expect(given()).toMatchObject({ u_close: 0, u_time: 3 });
    draw({}, 20);
    expect(given().u_close).toBe(1);
  });
});

it('draws nothing until the programs have linked', () => {
  vi.mocked(optionalProgram).mockReturnValueOnce(undefined).mockReturnValueOnce(undefined);
  drawShadow(gl, programs, targets, frame(16), relief, shadowAt(3), true);
  drawValleyFog(gl, programs, targets, frame(16), fog());
  expect(drawArrays).not.toHaveBeenCalled();
});

it.each([
  ['shadow', mountainShadeFragment, () => drawShadow(gl, programs, targets, frame(16), relief, shadowAt(3), true), 'u_over'],
  ['fog', valleyFragment, () => drawValleyFog(gl, programs, targets, frame(16), fog()), 'u_valleys'],
] as const)('gives the %s all that its shader asks for, and names no character it leaves open', (_, shader, draw, one) => {
  draw();
  const names = asked(shader);
  expect(names).toContain(one);
  expect(names.filter((name) => !(name in given()))).toEqual([]);
  expect(new Set(names).size).toBe(names.length);
  expect(shader.replace(/\/\/.*/g, '')).not.toMatch(/['"`\\]/);
}); // prettier-ignore

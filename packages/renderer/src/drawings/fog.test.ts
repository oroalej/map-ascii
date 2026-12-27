import { beforeEach, expect, it, vi } from 'vitest';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { groundLight, reachOf, SEEN, seenOf, SOURCES } from '../life/light-sources';
import { fogFrom, mistInk } from '../life/mist';
import { fogOver } from '../life/street-fog';
import { optionalProgram } from '../optional-programs';
import { fogFragment } from '../shaders/drawings/fog';
import { drawFog } from './fog';
import type { DrawingFrame } from './frame';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
}));
vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn(() => ({ program: 'fog' })) }));

const drawArrays = vi.fn();
const blitFramebuffer = vi.fn();
const gl = {
  TRIANGLES: 'TRIANGLES',
  useProgram: vi.fn(),
  bindVertexArray: vi.fn(),
  bindFramebuffer: vi.fn(),
  blitFramebuffer,
  drawArrays,
} as unknown as GL;
const programs = { roads: { texture: 'strips' }, emptyVao: 'empty' } as unknown as Programs;
const targets = { sub: {}, subBase: {}, fixtureTex: 'fixtures', glyphTex: 'glyphs', lightTex: 'lights' } as unknown as CellTargets; // prettier-ignore
const foggy: DrawingFrame['weather'] = {
  rain: 0,
  wind: null,
  mist: 0.2,
  fog: 0.6,
  fogOffset: [7, 8],
  mistTrail: [[10, 11, 0.5, -3]],
};
const frame = (zoom: number, over: Partial<DrawingFrame> = {}) =>
  ({
    metersPerPx: 0.25,
    box: [7, 12],
    base: [0, 0],
    offset: [0, 0],
    slots: [100, 60],
    picks: 'picks',
    time: 3,
    scene: { texture: 'scene', width: 350, height: 360 },
    view: { camera: { lng: 123.19, lat: 13.62, zoom }, dpr: 1, cellDev: { w: 7, h: 12 } },
    grid: { shiftX: 0, shiftY: 0 },
    theme: { uniforms: { accent: [1, 1, 1] } },
    lighting: {
      u_daylight: 0.5,
      u_lampDay: 0.4,
      u_lampShow: 1,
      u_meterOrigin: [40, 50],
      u_meterStep: [0.3, 0.6],
    },
    weather: foggy,
    daylight: 0.5,
    focused: false,
    ...over,
  }) as unknown as DrawingFrame;
const given = () => vi.mocked(setChangedUniforms).mock.lastCall![1];
beforeEach(() => vi.clearAllMocks());

it('asks for no program without fog, without the streets’ strips or in the legend’s focus', () => {
  drawFog(gl, programs, targets, frame(19, { weather: { ...foggy, fog: 0 } }));
  drawFog(gl, programs, targets, frame(19, { weather: { rain: 0, wind: null } }));
  drawFog(gl, programs, targets, frame(19, { focused: true }));
  drawFog(gl, { ...programs, roads: undefined }, targets, frame(19));
  // From so far a bank is a speck.
  drawFog(gl, programs, targets, frame(14));
  expect(optionalProgram).not.toHaveBeenCalled();
  expect(drawArrays).not.toHaveBeenCalled();
});

it('draws nothing until its program has linked', () => {
  vi.mocked(optionalProgram).mockReturnValueOnce(undefined);
  drawFog(gl, programs, targets, frame(19));
  expect(drawArrays).not.toHaveBeenCalled();
  drawFog(gl, programs, targets, frame(19));
  expect(drawArrays).toHaveBeenCalledExactlyOnceWith('TRIANGLES', 0, 3);
});

it('has its own amount and place, and the way the cursor cleared through the mist', () => {
  drawFog(gl, programs, targets, frame(19));
  expect(given()).toMatchObject({
    u_mist: 0.6,
    u_mistOffset: [7, 8],
    u_mistInk: mistInk(0.5),
    u_trailCount: 1,
    u_fixtures: 'fixtures',
    u_meterOrigin: [40, 50],
    u_meterStep: [0.3, 0.6],
    u_afar: false,
    u_share: fogFrom(1).lay.share,
  });
  expect((given().u_trail as number[]).slice(0, 4)).toEqual([10, 11, 0.5, -3]);
});

it('lies in town as the drivers and the legend have it, over a copy of what is there', () => {
  drawFog(gl, programs, targets, frame(19));
  const { lay, low } = fogOver(0.6, 0);
  expect(given()).toMatchObject({
    u_streetShare: lay.share,
    u_streetLow: low,
    u_picks: 'picks',
    u_light: 'lights',
    u_lampDay: 0.4,
  });
  expect(blitFramebuffer).toHaveBeenCalledOnce();
  // As `fogOver` does; a street, a court or a lot looks for no low ground.
  expect(fogFragment).toContain('low = paved ? 0.0 : lowAt(mid);');
  expect(fogFragment).toContain('float town = u_afar ? 0.0 : 1.0 - low;');
  expect(fogFragment).toContain('share = mix(u_share, u_streetShare, town);');
  expect(fogFragment).toContain('low = mix(low, u_streetLow, town)');
  // From afar the streets are lines over it, and it keeps to low ground.
  drawFog(gl, programs, targets, frame(16));
  expect(blitFramebuffer).toHaveBeenCalledOnce();
});

it('draws a ring round a lamp where its light falls to, larger the thicker the fog', () => {
  // The way back from the light to how far out it is, which the ring goes by, undoes how it is packed.
  const [, base, power, most] = /sqrt\(max\(pow\(([\d.]+), ([\d.]+) \* .*, 0\.0\) \/ ([\d.]+)\);/.exec(fogFragment)!; // prettier-ignore
  const outAt = (seen: number) =>
    Math.sqrt((Number(base) ** (Number(power) * (1 - seen)) - 1) / Number(most));
  for (const { high, candela } of [SOURCES.streetlight, SOURCES.lantern]) {
    // One as bright as this right under it: its light is seen as far as there are 2 lux of it.
    const one = { high, candela: (candela * SEEN.full) / groundLight({ high, candela }, 0) };
    const reach = reachOf(one, SEEN.from);
    for (const away of [0.1, 0.4, 0.8])
      expect(outAt(seenOf(groundLight(one, away * reach)))).toBeCloseTo(away, 2);
  }
  expect(fogFragment).toMatch(/float size = mix\(0\.2, 0\.5, full\);/);
});

it('is there from afar too, where it thins and looks no farther for low ground', () => {
  drawFog(gl, programs, targets, frame(16));
  expect(given()).toMatchObject({ u_afar: true, u_mist: 0.6, u_reach: fogFrom(6).reach / 0.25 });
  drawFog(gl, programs, targets, frame(15.2));
  expect(given().u_mist).toBeGreaterThan(0);
  expect(given().u_mist).toBeLessThan(0.6);
  expect(given().u_share).toBeGreaterThan(fogFrom(1).lay.share);
  // It is the same whether or not the visitor came from near by, where the strips are made.
  drawFog(gl, { ...programs, roads: undefined }, targets, frame(16));
  expect(drawArrays).toHaveBeenCalledTimes(3);
  expect(given()).toMatchObject({ u_afar: true, u_mist: 0.6, u_road: 'glyphs' });
});

it('asks for nothing in its shader that it is not given, and names no character it leaves open', () => {
  drawFog(gl, programs, targets, frame(19));
  const asked = [...fogFragment.matchAll(/^uniform \w+ (\w+)/gm)].map(([, name]) => name!);
  expect(asked).toContain('u_trail');
  expect(asked.filter((name) => !(name in given()))).toEqual([]);
  expect(fogFragment.replace(/\/\/.*/g, '')).not.toMatch(/['"`\\]/);
});

import { beforeEach, expect, it, vi } from 'vitest';
import { asciiGrid } from '../ascii';
import { characterMeters } from '../characters';
import type { DrawingFrame } from '../drawings/frame';
import { flatRiver, layRiver } from '../drawings/low';
import type * as GpuModule from '../gpu';
import { createTexture, setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs, ThemeResources } from '../gpu-context';
import { metersPerCssPx, placeGrid, type View } from '../grid';
import type { VisibleAgent } from '../life/simulate';
import { optionalProgram } from '../optional-programs';
import { themes } from '../theme';
import { themeUniforms } from '../theme-uniforms';
import { riverOn } from '../wildlife/fishing-testing';
import { placeAt } from '../wildlife/frog-testing';
import { Shore } from '../wildlife/shore';
import { crestsApart, drawRiver, RIVER, waterLit, type RiverScene } from './draw';
import type { Glint } from './glints';
import { SWELL } from './swell';
import { Trails } from './trails';
import { Ways } from './ways';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  createTexture: vi.fn(() => ({})),
  setChangedUniforms: vi.fn(),
}));
vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn() }));
vi.mock('../drawings/low', () => ({ flatRiver: vi.fn(), layRiver: vi.fn() }));

/** Any call of the context's, and those that draw: with which program, and what. */
const drawn: [name: string, call: string, ...args: number[]][] = [];
let using = '';
const calls: Record<string, unknown> = {};
const context = new Proxy(calls, {
  get(own, name: string): unknown {
    if (name.startsWith('draw'))
      return (...args: number[]) => void drawn.push([using, name, ...args]);
    if (name === 'useProgram') return ({ name: next }: { name: string }) => void (using = next);
    return (own[name] ??= /^[A-Z]/.test(name) ? 1 : vi.fn(() => ({})));
  },
}) as unknown as GL;
const programs = { emptyVao: {}, roads: { texture: {} } } as unknown as Programs;
const targets = { sub: {}, subBase: {} } as unknown as CellTargets;

const [LNG, LAT] = placeAt(0, 0);
const frameAt = (zoom: number, more: Partial<DrawingFrame> = {}) => {
  const camera = { lng: LNG, lat: LAT, zoom };
  const view: View = {
    camera,
    dpr: 1,
    cellDev: { w: 7, h: 11 },
    labelDev: { w: 9, h: 18 },
    detailZoom: 18,
    width: 900,
    height: 700,
  };
  const placement = placeGrid(view, view.cellDev, 200, 80);
  return {
    ...asciiGrid(view, placement.grid),
    scene: { texture: 'scene', width: 450, height: 350 },
    metersPerPx: metersPerCssPx(camera),
    view,
    grid: placement.grid,
    placement,
    theme: { uniforms: themeUniforms(themes.dark) } as ThemeResources,
    lighting: {
      u_meterOrigin: [1, 2],
      u_meterStep: [3, 4],
      u_lampShow: 1,
      u_lampDay: more.daylight ?? 0,
    },
    weather: { rain: 0, wind: null, waterFeatures: true },
    time: 12,
    daylight: 0,
    moon: 0,
    focused: false,
    fresh: true,
    ...more,
  } as unknown as DrawingFrame;
};
const lamp: Glint = {
  lng: LNG,
  lat: LAT,
  east: 0,
  south: 1,
  long: 20,
  color: [1, 0.8, 0.4],
  power: 0.5,
  seed: 0.3,
};
/** The waves of a boat that went by to the east, 3 m/s. */
function wake() {
  const shore = new Shore();
  shore.update([riverOn({ wide: 40 }).tile]);
  const trails = new Trails(shore);
  for (let i = 0; i <= 60; i++) {
    const along = -9 + 0.3 * i;
    const [lng, lat] = placeAt(along, 0);
    trails.update({
      clock: i / 10,
      agents: [
        {
          kind: 'boat',
          vehicle: 'motorboat',
          lng,
          lat,
          ahead: placeAt(along + 1, 0),
          side: placeAt(along, 1),
          wake: 1,
          inspectionId: 7,
        } as unknown as VisibleAgent,
      ],
    });
  }
  return trails;
}
/** A river that nothing grows in. */
const BARE = { weeds: 0, holds: 0, bloom: 0, jams: [] };
const still = () => new Trails(new Shore());
const AROUND = [LNG - 0.01, LAT - 0.01, LNG + 0.01, LAT + 0.01] as RiverScene['water'];
const draw = (
  frame: DrawingFrame,
  trails = still(),
  glints = vi.fn(() => [lamp]),
  water: RiverScene['water'] | null = AROUND,
  flowing: RiverScene['flowing'] = { ways: [], posts: [], speed: () => 0.5, wild: 0, ...BARE },
) => {
  drawn.length = 0;
  drawRiver(context, programs, targets, frame, {
    glints,
    trails,
    clock: 6,
    water: water ?? undefined,
    flowing,
  });
  return drawn.map(([name]) => name);
};
beforeEach(() => {
  vi.clearAllMocks();
  const linked: Record<string, ReturnType<typeof optionalProgram>> = {};
  vi.mocked(optionalProgram).mockImplementation(
    (_gl, _programs, name) =>
      (linked[name] ??= { program: { name }, uniformSetters: {} } as unknown as ReturnType<
        typeof optionalProgram
      >),
  );
});

it('draws the lamps on the water by night, and the banks only as often as the ground', () => {
  expect(draw(frameAt(19))).toEqual(['river-banks', 'river-glow', 'river-gleam']);
  expect(draw(frameAt(19, { fresh: false }))).toEqual(['river-glow', 'river-gleam']);
  // A light each, over a place a character, and no homes to tell of.
  expect(createTexture).toHaveBeenCalledTimes(4);
  draw(
    frameAt(19, { fresh: false }),
    still(),
    vi.fn(() => [lamp, lamp, lamp]),
  );
  expect(drawn[0]).toEqual(['river-glow', 'drawArraysInstanced', 1, 0, 4, 3]);
  expect(createTexture).toHaveBeenCalledTimes(4);
});

it('draws nothing by day but the waves of the boats, and asks for no lamps then', () => {
  const day = { daylight: 1 };
  const glints = vi.fn(() => [lamp]);
  expect(draw(frameAt(19, day), still(), glints)).toEqual([]);
  expect(draw(frameAt(19, day), wake(), glints)).toEqual([
    'river-banks',
    // To the left of where it went, and to the right.
    'river-crests',
    'river-crests',
  ]);
  expect(glints).not.toHaveBeenCalled();
});

it('breaks the light up by the waves, before it is drawn', () => {
  expect(draw(frameAt(19), wake())).toEqual([
    'river-banks',
    'river-wash',
    'river-wash',
    'river-glow',
    'river-gleam',
    'river-crests',
    'river-crests',
  ]);
  const uniforms = vi.mocked(setChangedUniforms).mock.calls.map(([, values]) => values);
  expect(uniforms.some(({ u_waves }) => u_waves === true)).toBe(true);
});

it('lets the rain fall on it last, by day too, and only while time goes by', () => {
  const rainy = { rain: 0.5, wind: null, waterFeatures: true };
  expect(draw(frameAt(19, { daylight: 1, weather: rainy }))).toEqual(['river-banks', 'river-rain']);
  expect(vi.mocked(setChangedUniforms).mock.lastCall![1]).toMatchObject({
    ...{ u_rain: 0.5, u_showerCount: 0, u_near: 1, u_time: 12 },
  });
  expect(draw(frameAt(19, { weather: rainy }), wake()).at(-1)).toBe('river-rain');
  expect(draw(frameAt(19, { daylight: 1, weather: rainy, time: 0 }))).toEqual([]);
  // The visitor's own little cloud, where it rains nowhere else.
  const [lng, lat] = placeAt(0, 0);
  const bursts = [{ at: [lng, lat], radiusM: 20, rain: 0.8, wet: 0 }];
  const showered = { ...rainy, rain: 0, bursts } as unknown as DrawingFrame['weather'];
  expect(draw(frameAt(19, { daylight: 1, weather: showered }))).toEqual([
    'river-banks',
    'river-rain',
  ]);
  expect(vi.mocked(setChangedUniforms).mock.lastCall![1]).toMatchObject({ u_showerCount: 1 });
});

it('draws the current down the river and behind the posts, over the rain, and turns it with the tide', () => {
  const shore = new Shore();
  const { tile } = riverOn({ wide: 40, bridges: [0] });
  shore.update([tile]);
  const all = new Ways(() => 1);
  all.update([tile]);
  all.lay(shore);
  const rainy = { rain: 0.5, wind: null, waterFeatures: true };
  const day = { daylight: 1, weather: rainy } as unknown as Partial<DrawingFrame>;
  const flows = (zoom: number, speed: number) =>
    draw(frameAt(zoom, day), still(), undefined, undefined, {
      ...{ ways: all.ways, posts: all.posts, speed: () => speed, wild: 0, ...BARE },
    });
  expect(flows(19.5, 0.5)).toEqual([
    'river-banks',
    'river-rain',
    'river-streaks',
    ...all.posts.map(() => 'river-wakes'),
  ]);
  /** How far each strip's first corner is across the screen, of the posts' last. */
  const first = () => {
    const [, data] = vi.mocked(context).bufferData.mock.lastCall as unknown as [0, Float32Array];
    return data[data.length - 10]!;
  };
  const down = first();
  flows(19.5, -0.5);
  expect(first()).toBeLessThan(down);
  // From further off a curl would be a dot.
  expect(flows(18, 0.5)).toEqual(['river-banks', 'river-rain', 'river-streaks']);
});

it('leaves out the waves of a boat that is nowhere near', () => {
  const far = frameAt(19, { daylight: 1 });
  const [lng, lat] = placeAt(900, 0);
  Object.assign(far.view.camera, { lng, lat });
  const placement = placeGrid(far.view, far.view.cellDev, 200, 80);
  expect(draw({ ...far, placement, grid: placement.grid }, wake())).toEqual([]);
});

it('draws no further than the water goes, and nothing where there is none', () => {
  const frame = frameAt(19);
  const [cols, rows] = frame.slots;
  draw(frame);
  const { scissor } = calls as { scissor: ReturnType<typeof vi.fn> };
  expect(scissor.mock.lastCall).toEqual([0, 0, cols, rows]);
  // The half to the north and the east of the view's middle: the first row is the top one.
  const { lng, lat } = frame.view.camera;
  draw(frame, still(), undefined, [lng, lat, lng + 1, lat + 1]);
  const [x, y, wide, tall] = scissor.mock.lastCall as number[];
  expect([x! / cols, y, wide! / cols, tall! / rows]).toEqual(
    [0.5, 0, 0.5, 0.5].map((at): unknown => expect.closeTo(at, 1)),
  );
  expect(draw(frame, wake(), undefined, null)).toEqual([]);
});

it('leaves the water alone from afar, in focus, and where water has no detail', () => {
  const [near, away] = [frameAt(19), frameAt(15)];
  expect(characterMeters(away.view.camera)).toBeGreaterThan(RIVER.far[1]);
  expect(waterLit(near)).toBe(1);
  for (const frame of [
    away,
    frameAt(19, { focused: true }),
    frameAt(19, { weather: { rain: 0, wind: null, waterFeatures: false } }),
  ]) {
    expect(waterLit(frame)).toBe(0);
    expect(draw(frame, wake())).toEqual([]);
  }
  expect(optionalProgram).not.toHaveBeenCalled();
});

it('keeps the crests rows apart, and changes that only in steps as the view zooms', () => {
  // Up close they are as far apart as the water has them.
  expect(crestsApart(3, 0.2)).toBeCloseTo(9 * SWELL.length);
  const steps = new Set<number>();
  for (let tall = 1.6; tall < 3.2; tall += 0.01) {
    const long = crestsApart(1, tall);
    expect(long).toBeGreaterThanOrEqual(RIVER.rows * tall);
    steps.add(long);
  }
  expect(steps.size).toBeLessThanOrEqual(3);
});

it('draws on the flat river where that lies under the streets, and then has it seen', () => {
  vi.mocked(flatRiver).mockImplementation(
    (_gl, _programs, frame) => ({ ...frame, framebuffer: 'flat', groundPicks: 'flat picks' }), // prettier-ignore
  );
  const bound = calls.bindFramebuffer as ReturnType<typeof vi.fn>;
  const day = { daylight: 1, framebuffer: 'movers', groundPicks: 'picks' } as unknown as Partial<DrawingFrame>; // prettier-ignore
  draw(frameAt(19, day), wake());
  expect(bound).toHaveBeenLastCalledWith(1, 'flat');
  const grounds = vi.mocked(setChangedUniforms).mock.calls.map(([, { u_ground }]) => u_ground);
  // The banks look for the windows where the houses are seen.
  expect([grounds[0], grounds.at(-1)]).toEqual(['picks', 'flat picks']);
  expect(layRiver).toHaveBeenCalledTimes(1);
  // With nothing to draw it leaves the picks bound that whoever comes next draws on.
  vi.mocked(flatRiver).mockClear();
  expect(draw(frameAt(19, day))).toEqual([]);
  expect(flatRiver).not.toHaveBeenCalled();
  vi.mocked(flatRiver).mockReset();
});

it('draws the mats along the banks and the piles at the bridges after the current, and none from afar', () => {
  const shore = new Shore();
  const { tile } = riverOn({ wide: 40, bridges: [0] });
  shore.update([tile]);
  const all = new Ways(() => 1);
  all.update([tile]);
  all.lay(shore);
  const { ways, posts, bridges } = all;
  const jams = bridges.map((bridge) => ({ bridge, up: 0.8, cleared: 0, crewed: true }));
  const flows = (zoom: number, more: Partial<RiverScene['flowing']>) =>
    draw(frameAt(zoom, { daylight: 1 }), still(), undefined, undefined, {
      ...{ ways, posts, speed: () => 0.5, wild: 0, ...BARE, ...more },
    }).filter((name) => name !== 'river-wakes');
  const plain = ['river-banks', 'river-streaks'];
  expect(flows(19.5, {})).toEqual(plain);
  expect(flows(19.5, { holds: 1, bloom: 0.5 }).at(-1)).toBe('river-mats');
  const piled = flows(19.5, { jams });
  expect(piled.filter((name) => name === 'river-mats')).toHaveLength(1);
  expect(flows(19.5, { holds: 1, jams }).filter((name) => name === 'river-mats')).toHaveLength(2);
  expect(flows(16.2, { holds: 1, jams })).not.toContain('river-mats');
  // The weeds are the streaks' own, which are told how thick they stand.
  flows(19.5, { weeds: 0.7 });
  const uniforms = vi.mocked(setChangedUniforms).mock.calls.map(([, values]) => values);
  expect(uniforms.some(({ u_weeds }) => u_weeds === 0.7)).toBe(true);
});

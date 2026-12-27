import { shopHours, type RuntimeEvening } from '@atlas/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as GpuModule from '../gpu';
import { createTexture, setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram } from '../optional-programs';
import type { TileDraw } from '../passes';
import { glowCells, Lit } from '../raster/glow';
import type { DrawingFrame } from './frame';
import { drawGlow, Glow, glowShown, sharesAt, shopLight, type GlowScene } from './glow';

// The city's quarters have a texture of their own.
vi.mock('./quarters', () => ({ quarterPlace: () => ({}) }));
vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  createTexture: vi.fn(() => ({})),
  setChangedUniforms: vi.fn(),
}));
vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn(() => ({ program: 'glow' })) }));
beforeEach(() => vi.clearAllMocks());

const at = (hour: number) => hour * 60;
/** The hours of one evening, from the afternoon to the morning after. */
const NIGHT = Array.from({ length: 29 }, (_, i) => at((17 + i / 2) % 24));

const evening: RuntimeEvening = {
  home: [[17, 0], [19, 1]],
  bed: [[22, 0], [24, 0.9]],
  rise: [[28, 0], [30, 1]],
  dinner: [19, 20],
  tv: [[18, 0], [20, 0.5]],
}; // prettier-ignore

describe('how many lights are on', () => {
  it('has the homes go by the city’s evenings, and by its windows without any', () => {
    const homes = (hour: number, life?: GlowScene['life']) => sharesAt(at(hour), life)[Lit.home]!;
    expect(homes(20, { evening })).toBe(1);
    expect(homes(2, { evening })).toBeCloseTo(0.1);
    expect(homes(6, { evening })).toBe(1);
    const windows = { home: [[0, 0.1], [20, 0.5]] }; // prettier-ignore
    expect(homes(20, { windows } as unknown as GlowScene['life'])).toBe(1);
    expect(homes(0, { windows } as unknown as GlowScene['life'])).toBeCloseTo(0.2);
    expect(homes(20)).toBe(1);
    expect(homes(2)).toBeLessThan(0.1);
  });

  it('leaves only main roads and what never closes as they were late at night', () => {
    const [early, late] = [sharesAt(at(20)), sharesAt(at(2))];
    for (const lit of [Lit.major, Lit.always]) expect(late[lit]).toBe(early[lit]);
    for (const lit of [Lit.home, Lit.market, Lit.mid, Lit.minor])
      expect(late[lit]).toBeLessThan(early[lit]!);
    expect(late[Lit.minor]).toBeLessThan(late[Lit.mid]!);
  });

  it('has a shop go down to its sign as it closes, and to a lamp at an hour of its own', () => {
    const seeds = Array.from({ length: 60 }, (_, i) => Math.imul(i + 1, 0x9e3779b1) >>> 0);
    const lights = (hour: number) => seeds.map((seed) => shopLight(seed, at(hour)));
    for (const [i, seed] of seeds.entries()) {
      const { open, close } = shopHours(seed);
      if (open < at(19) && close > at(19)) expect(lights(19)[i]).toBe(1);
    }
    const sum = (hour: number) => lights(hour).reduce((all, light) => all + light, 0);
    expect(sum(23)).toBeLessThan(sum(20));
    expect(sum(3)).toBeLessThan(sum(23));
    // Not all of them at once.
    expect(new Set(lights(23.5).map((light) => light.toFixed(2))).size).toBeGreaterThan(5);
    expect(
      Math.max(...lights(3).filter((_, i) => shopHours(seeds[i]!).close > at(12))),
    ).toBeCloseTo(0.1);
  });
});

const HERE = { z: 16, x: 55192, y: 30256 };
const CELLS = glowCells(16);
type Light = readonly [column: number, row: number, lit: number, light: number, seed?: number];
const tileOf = (lights: readonly Light[], tile = HERE): TileDraw => ({
  tile,
  mesh: {
    glow: Float32Array.from(lights.flatMap(([x, y, lit, light, seed = 0]) => [x, y, lit, light, seed])),
  } as unknown as TileDraw['mesh'],
}); // prettier-ignore
/** All of a square of cells, lit alike. */
const block = (x0: number, wide: number, lit: number, light: number): Light[] =>
  Array.from({ length: wide * wide }, (_, i) => [x0 + (i % wide), x0 + Math.floor(i / wide), lit, light]); // prettier-ignore
const scene = (over: Partial<GlowScene> = {}): GlowScene => ({
  tiles: [tileOf([...block(0, 6, Lit.always, 1), ...block(10, 6, Lit.home, 0.1)])],
  minutes: at(20),
  now: 0,
  past: false,
  still: false,
  ...over,
});
const lightIn = (glow: Glow, column: number, row = column, tile = HERE) =>
  glow.lightAt(tile.x * CELLS + column + 0.5, tile.y * CELLS + row + 0.5);
const made = (over?: Partial<GlowScene>) => {
  const glow = new Glow();
  glow.update(scene(over));
  return glow;
};

describe('the light over the city', () => {
  it('is bright where much is lit, falls off round it, and is nearly gone in a quiet place', () => {
    const glow = made();
    expect(lightIn(glow, 2)).toBeGreaterThan(0.6);
    expect(lightIn(glow, 7, 2)).toBeLessThan(lightIn(glow, 5, 2));
    expect(lightIn(glow, 7, 2)).toBeGreaterThan(0);
    expect(lightIn(glow, 12)).toBeLessThan(0.1);
    // Past the tiles there is none.
    expect(glow.lightAt(0, 0)).toBe(0);
  });

  it('is the same from a coarser tile, and from the finer one where there are both', () => {
    const parent = { z: 15, x: HERE.x >> 1, y: HERE.y >> 1 };
    const [dx, dy] = [(HERE.x & 1) * CELLS, (HERE.y & 1) * CELLS];
    const lights = block(5, 4, Lit.always, 1);
    const moved = lights.map(([x, y, lit, light]): Light => [x + dx, y + dy, lit, light]);
    const [fine, coarse, both] = [
      [tileOf(lights)],
      [tileOf(moved, parent)],
      [tileOf(lights), tileOf(moved, parent)],
    ].map((tiles) => lightIn(made({ tiles }), 6));
    expect(coarse).toBeCloseTo(fine!, 5);
    expect(both).toBeCloseTo(fine!, 5);
  });

  it('lights a street of shops until they close', () => {
    const lights = block(2, 6, Lit.shop, 1).map(([x, y, lit, light], i): Light => [x, y, lit, light, (i + 1) * 9973]); // prettier-ignore
    const [open, late] = [20, 3].map((hour) =>
      lightIn(made({ tiles: [tileOf(lights)], minutes: at(hour) }), 5),
    );
    expect(open).toBeGreaterThan(0.6);
    expect(late).toBeLessThan(0.1);
  });

  it('is worked out anew only as the minute or the tiles change', () => {
    const glow = new Glow();
    const tiles = [tileOf([[3, 3, Lit.always, 1]])];
    const looked = vi.fn();
    const seen = tiles.map(({ tile, mesh }) => ({ mesh, get tile() { looked(); return tile; } })); // prettier-ignore
    glow.update(scene({ tiles: seen, minutes: 1200.1 }));
    expect(looked).toHaveBeenCalled();
    looked.mockClear();
    glow.update(scene({ tiles: [...seen], minutes: 1200.9, now: 500 }));
    expect(looked).not.toHaveBeenCalled();
    glow.update(scene({ tiles: seen, minutes: 1201 }));
    expect(looked).toHaveBeenCalled();
  });

  it('eases to another hour and never swings, but takes it at once with reduced motion', () => {
    const [late, early] = [at(2), at(20)];
    const homes = { tiles: [tileOf(block(2, 8, Lit.home, 0.6))] };
    const glow = made({ ...homes, minutes: late });
    const [dark, bright] = [lightIn(glow, 5), lightIn(made({ ...homes, minutes: early }), 5)];
    expect(bright).toBeGreaterThan(dark + 0.3);
    let last = dark;
    for (let now = 16; now <= 6000; now += 16) {
      glow.update(scene({ ...homes, minutes: early, now }));
      const light = lightIn(glow, 5);
      expect(light).toBeGreaterThanOrEqual(last);
      expect(light - last).toBeLessThan(0.1);
      last = light;
    }
    expect(last).toBeCloseTo(bright, 5);
    glow.update(scene({ ...homes, minutes: late, now: 6016, still: true }));
    expect(lightIn(glow, 5)).toBeCloseTo(dark, 5);
  });

  it('comes at once with a new tile, and leaves those that were there as they were', () => {
    const glow = made();
    const before = lightIn(glow, 2);
    const next = { ...HERE, x: HERE.x + 1 };
    glow.update(scene({ tiles: [...scene().tiles, tileOf(block(4, 6, Lit.always, 1), next)] }));
    expect(lightIn(glow, 6, 6, next)).toBeGreaterThan(0.6);
    expect(lightIn(glow, 2)).toBe(before);
  });

  it('works out no more for a far tile that stands in, and lets light go out slowly under it', () => {
    const far = {
      tile: { z: 11, x: HERE.x >> 5, y: HERE.y >> 5 },
      mesh: {},
    } as unknown as TileDraw;
    const { tiles } = scene();
    const [glow, alone] = [made({ tiles: [far, ...tiles] }), made()];
    expect(glow.place).toEqual(alone.place);
    const before = lightIn(glow, 2);
    expect(before).toBe(lightIn(alone, 2));
    glow.update(scene({ tiles: [far], now: 100 }));
    expect(lightIn(glow, 2)).toBeLessThan(before);
    expect(lightIn(glow, 2)).toBeGreaterThan(0.5 * before);
    for (let now = 200; now < 9000; now += 100) glow.update(scene({ tiles: [far], now }));
    expect(lightIn(glow, 2)).toBe(0);
    // It was dark there, so what comes is lit as slowly.
    glow.update(scene({ tiles: [far, ...tiles], now: 9100 }));
    expect(lightIn(glow, 2)).toBeLessThan(0.5 * before);
  });

  it('is there in a past year only once its streets have lamps', () => {
    const houses = block(0, 6, Lit.always, 1);
    const old = made({ past: true, tiles: [tileOf([...houses, [3, 3, Lit.minor, 0.1]])] });
    expect(old.electric).toBe(false);
    expect(lightIn(old, 2)).toBe(0);
    const wired = made({ past: true, tiles: [tileOf([...houses, [3, 3, Lit.mid, 0.1]])] });
    expect(wired.electric).toBe(true);
    expect(lightIn(wired, 2)).toBeGreaterThan(0.6);
  });

  it('goes through the night without a jump', () => {
    const lights = [...block(2, 6, Lit.home, 0.3), ...block(4, 5, Lit.market, 0.6)];
    const all = NIGHT.map((minutes) => lightIn(made({ tiles: [tileOf(lights)], minutes }), 5));
    expect(Math.max(...all)).toBe(all[NIGHT.indexOf(at(19))]);
    for (const [i, light] of all.entries())
      if (i) expect(Math.abs(light - all[i - 1]!)).toBeLessThan(0.4);
  });
});

describe('the picture', () => {
  const [drawArrays, texSubImage2D, deleteTexture, bindFramebuffer] = Array.from({ length: 4 }, () => vi.fn()); // prettier-ignore
  const known: Record<string, unknown> = { drawArrays, texSubImage2D, deleteTexture, bindFramebuffer }; // prettier-ignore
  const gl = new Proxy(known, {
    get: (all, name: string) => (all[name] ??= name === name.toUpperCase() ? name : vi.fn()),
  }) as unknown as GL;
  const targets = { sub: {}, subBase: {}, lightTex: 'lights' } as unknown as CellTargets;
  const frame = (over: Partial<DrawingFrame> = {}, zoom = 15.5) =>
    ({
      metersPerPx: 1,
      box: [6, 9],
      base: [0, 0],
      offset: [0, 0],
      slots: [160, 80],
      scene: { texture: 'scene', width: 350, height: 360 },
      view: { camera: { lng: 123.19, lat: 13.62, zoom }, width: 960, height: 720, dpr: 1, cellDev: { w: 6, h: 9 } },
      grid: { shiftX: 0, shiftY: 0, cols: 160, rows: 80 },
      theme: { uniforms: { accent: [1, 1, 1] } },
      lighting: { u_lampShow: 1, u_meterOrigin: [0, 0], u_meterStep: [1, 1] },
      placement: { tileMatrix: () => [1, 0, 0, 0, 1, 0, 0, 0, 1] },
      groundPicks: 'ground picks',
      ground: 'ground',
      framebuffer: 'picks',
      daylight: 0,
      focused: false,
      glow: scene(),
      ...over,
    }) as unknown as DrawingFrame; // prettier-ignore
  const programs = () => ({ emptyVao: 'empty' }) as unknown as Programs;
  const given = () => vi.mocked(setChangedUniforms).mock.lastCall![1];

  it('is left alone by day, from close up, in the legend’s focus and without tiles', () => {
    const none = programs();
    drawGlow(gl, none, targets, frame({ daylight: 1 }));
    drawGlow(gl, none, targets, frame({}, 19));
    drawGlow(gl, none, targets, frame({ focused: true }));
    drawGlow(gl, none, targets, frame({ glow: undefined }));
    drawGlow(gl, none, targets, frame({ glow: scene({ tiles: [] }) }));
    expect(optionalProgram).not.toHaveBeenCalled();
    expect(drawArrays).not.toHaveBeenCalled();
    expect(glowShown({ lng: 0, lat: 0, zoom: 15 }, 1)).toBe(0);
  });

  it('gives way to windows and lamps on the way in', () => {
    const shown = [15, 16, 17, 17.5, 18].map((zoom) =>
      glowShown({ lng: 123.19, lat: 13.62, zoom }, 0),
    );
    expect(shown).toEqual([...shown].sort((a, b) => b - a));
    expect(shown[0]).toBe(1);
    // At the zoom that the map opens at it is still plain.
    expect(shown[2]).toBeGreaterThan(0.5);
    expect(shown.at(-1)).toBe(0);
  });

  it('is drawn from the ground’s own characters, and put back there', () => {
    drawGlow(gl, programs(), targets, frame());
    expect(drawArrays).toHaveBeenCalledExactlyOnceWith('TRIANGLES', 0, 3);
    expect(given()).toMatchObject({ u_ground: 'ground picks', u_dark: 1, u_light: 'lights' });
    expect((given().u_streets as number[]).at(-1)).toBe(1);
    expect(bindFramebuffer).toHaveBeenLastCalledWith('FRAMEBUFFER', 'ground');
  });

  it('sends its light once, and again as it changes', () => {
    const one = programs();
    const { tiles } = scene();
    const drawn = (over: Partial<GlowScene> = {}) =>
      drawGlow(gl, one, targets, frame({ glow: scene({ tiles, ...over }) }));
    drawn();
    drawn({ now: 100 });
    expect(createTexture).toHaveBeenCalledOnce();
    expect(texSubImage2D).not.toHaveBeenCalled();
    drawn({ minutes: at(23), now: 200 });
    expect(createTexture).toHaveBeenCalledOnce();
    expect(texSubImage2D).toHaveBeenCalledOnce();
    const next = tileOf([], { ...HERE, x: HERE.x + 1 });
    drawn({ tiles: [...tiles, next] });
    expect(deleteTexture).toHaveBeenCalledOnce();
  });

  it('has an old night less dark, with no lamp in it', () => {
    drawGlow(gl, programs(), targets, frame({ glow: scene({ past: true }) }));
    expect(given().u_streets).toEqual([0, 0, 0]);
    expect(given().u_dark).toBeLessThan(1);
  });

  it('leaves the monster over the roofs as it is, and no ghost', () => {
    const figure = (kind: string, x: number) => ({ sprite: { kind }, x, y: 40, w: 24, h: 30 });
    const figures = [figure('ghost', 10), figure('manananggal', 20)] as unknown as GlowScene['figures']; // prettier-ignore
    drawGlow(gl, programs(), targets, frame({ glow: scene({ figures }) }));
    expect(given().u_figures).toEqual([20, 40, 12, 15, 0, 0, 0, 0]);
  });
});

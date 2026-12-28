import { OLD_TREE_LOOKS } from '@atlas/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { characterMeters, FITS } from '../characters';
import { classId } from '../classes';
import { dropsOf } from '../life/drips';
import { FixturePart } from '../life/fixtures';
import { WIND_PRESETS, WIND_VARIATION } from '../life/wind';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { legendEntries } from '../legend';
import { optionalProgram } from '../optional-programs';
import { cutGlsl } from '../power/mark';
import { letter } from '../shaders/drawings';
import {
  bedFragment,
  BOUGHS,
  inkTreeFragment,
  kindUniforms,
  LEAF_CORNERS,
  LEAF_WIND,
  leafVertex,
  QUADS,
  inkTreeVertex,
  SHAKEN,
} from '../shaders/drawings/trees';
import { PARTED } from '../shaders/cell';
import { Grow } from '../shaders/trees';
import { BAMBOO, cityTrees } from '../species';
import { FLOOR, OPEN } from '../trees';
import { STAMPS } from './foliage';
import { drawDrips } from './drips';
import type { DrawingFrame } from './frame';
import { drawBeds, drawFarPetals, drawLeaves, drawTrees, linkTrees, treesReady } from './trees';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
}));
vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn() }));

const gl = {
  useProgram: vi.fn(),
  bindVertexArray: vi.fn(),
  drawArrays: vi.fn(),
  drawArraysInstanced: vi.fn(),
  createTexture: vi.fn(() => ({})),
  bindTexture: vi.fn(),
  pixelStorei: vi.fn(),
  texImage2D: vi.fn(),
  texSubImage2D: vi.fn(),
  texParameteri: vi.fn(),
  bindFramebuffer: vi.fn(),
  blitFramebuffer: vi.fn(),
  TRIANGLES: 4,
  TRIANGLE_STRIP: 5,
};
const texture = {};
const targets = {
  cols: 100,
  rows: 60,
  sub: { classTex: texture },
  subBase: { classTex: texture, attrTex: texture },
} as unknown as CellTargets;
const program = { program: {} };
const context = gl as unknown as GL;
const camera = (zoom: number) => ({ lat: 13.6, lng: 123.2, zoom });
/** Programs whose trees have what they are drawn from. */
const programs = () => {
  const out = {
    emptyVao: { empty: true },
    optional: new Map([['ink-trees', {}]]),
  } as unknown as Programs;
  for (let i = 0; i < 20 && !linkTrees(context, out, camera(20)); i++);
  return out;
};

/** A frame at a zoom, over tiles with so many trees each. */
const frame = (zoom: number, counts: readonly number[], over: Partial<DrawingFrame> = {}) => {
  const metersPerPx = (156543.03 * Math.cos((13.6 * Math.PI) / 180)) / 2 ** (zoom + 1);
  const view = {
    camera: camera(zoom),
    dpr: 1,
    cellDev: { w: 8, h: 14 },
    width: 800,
    height: 600,
  };
  const layers = {
    region: [],
    tiles: counts.map((count) => ({
      tile: {},
      mesh: count ? { trees: { vao: { count }, count }, walls: { vao: { count }, count: 9 } } : {},
    })),
  };
  return {
    view,
    grid: { shiftX: 0, shiftY: 0 },
    layers,
    scene: { width: 400, height: 300 },
    placement: { tileMatrix: () => new Float32Array(16) },
    box: [8, 13],
    offset: [0, 0],
    slots: [101, 47],
    base: [0, 0],
    metersPerPx,
    species: cityTrees(),
    picks: {},
    framebuffer: { of: 'everyone' },
    ground: { of: 'ground' },
    lighting: { u_meterOrigin: [0, 0], u_meterStep: [8 * metersPerPx, 14 * metersPerPx], u_lampShow: 1, u_daylight: 1, u_lampDay: 1 }, // prettier-ignore
    weather: { rain: 0 },
    theme: { uniforms: {} },
    sun: null,
    daylight: 1,
    moon: 0,
    held: new Uint32Array(2),
    ...over,
  } as unknown as DrawingFrame;
};
/** Everything the program was given, the latest of each. */
const given = () =>
  Object.assign({}, ...vi.mocked(setChangedUniforms).mock.calls.map(([, values]) => values)) as Record<string, unknown>; // prettier-ignore

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(optionalProgram).mockReturnValue(program as never);
});

describe('trees', () => {
  const counts = () => gl.drawArraysInstanced.mock.calls.map(([, , corners, count]: number[]) => [corners, count]); // prettier-ignore

  it('draws each tile’s trees, a quad each', () => {
    drawTrees(context, programs(), targets, frame(20, [3, 0, 7]));
    expect(counts()).toEqual([
      [4, 3],
      [4, 7],
    ]);
    expect(given().u_slots).toEqual([101, 47]);
    expect(given().u_litter).toBe(false);
  });

  it('dries the beds and what grows wild with the rest of the grass', () => {
    const year = { dry: 0.4, river: 0, kinds: [] };
    drawBeds(context, programs(), targets, frame(20, [3], { weather: { rain: 0, wind: null, year } })); // prettier-ignore
    const dry = vi.mocked(setChangedUniforms).mock.calls.flatMap(([, values]) => ('u_straw' in values ? [values.u_straw] : [])); // prettier-ignore
    // The beds' program, and that of the trees and bushes.
    expect(dry).toEqual([0.4, 0.4]);
  });

  it('puts what lies and grows under them on the ground first', () => {
    const grown: unknown[] = [];
    vi.mocked(setChangedUniforms).mockImplementation((_, values) => {
      if ('u_grow' in values || 'u_litter' in values) grown.push(values.u_grow ?? values.u_litter);
    });
    drawBeds(context, programs(), targets, frame(20, [3]));
    // What fell from the trees, then the bushes' lattice, and rows along the walls.
    expect(grown).toEqual([false, true, Grow.mapped, false, Grow.bushes, Grow.walls]);
    expect(counts()).toEqual([
      [4, 3],
      [4, expect.any(Number)],
      [4, 9],
    ]);
  });

  it('lights the beds and fields by the moon, and never by day', () => {
    const lit = (daylight: number, moon: number) => {
      drawBeds(context, programs(), targets, frame(20, [3], { daylight, moon }));
      return given().u_moonlight;
    };
    expect([lit(0, 0), lit(0, 0.5), lit(0, 1), lit(1, 1)]).toEqual([0, 0.5, 1, 0]);
  });

  it('keeps off a river that is one band from afar', () => {
    drawTrees(context, programs(), targets, frame(16.3, [5]));
    expect(given().u_band).toBe(1);
    drawTrees(context, programs(), targets, frame(18, [5]));
    expect(given().u_band).toBe(0);
  });

  it('leaves the map to the cells’ crowns where they are drawn', () => {
    const crowned = frame(20, [3], { crowned: true });
    drawTrees(context, programs(), targets, crowned);
    drawBeds(context, programs(), targets, crowned);
    expect(gl.drawArraysInstanced).not.toHaveBeenCalled();
  });

  it('is ready once all has linked and its shapes are painted, but not from afar', () => {
    // A frame stops painting when its time is up, so a slow machine would need more of them.
    const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
    const out = { optional: new Map() } as unknown as Programs;
    expect(linkTrees(context, out, camera(15))).toBe(true);
    expect(treesReady(context, out, camera(15))).toBe(false);
    expect(optionalProgram).not.toHaveBeenCalled();
    // The shapes are painted while the programs still compile, some at a time.
    vi.mocked(optionalProgram).mockReturnValue(undefined);
    for (let i = 0; i < 20; i++) expect(linkTrees(context, out, camera(20))).toBe(false);
    expect(gl.texSubImage2D.mock.calls.length).toBeGreaterThan(20);
    expect(treesReady(context, out, camera(20))).toBe(false);
    gl.texSubImage2D.mockClear();
    vi.mocked(optionalProgram).mockReturnValue({} as never);
    expect(linkTrees(context, out, camera(20))).toBe(true);
    expect(treesReady(context, out, camera(20))).toBe(true);
    expect(gl.texSubImage2D).not.toHaveBeenCalled();
    // Until then, the cells' crowns stand.
    expect(treesReady(context, { optional: new Map() } as unknown as Programs, camera(20))).toBe(
      false,
    );
    clock.mockRestore();
  });

  it('knows by itself whether the legend holds the trees', () => {
    const held = new Uint32Array(2);
    drawTrees(context, programs(), targets, frame(20, [3], { focused: true, held }));
    expect(given().u_held).toBe(false);
    held[classId('tree') >>> 5]! |= 1 << (classId('tree') & 31);
    drawTrees(context, programs(), targets, frame(20, [3], { focused: true, held }));
    expect(given().u_held).toBe(true);
  });
});

describe('petals', () => {
  const species = cityTrees({
    mix: { dome: 1 },
    source: 'test',
    kinds: [
      {
        name: 'Narra',
        source: 'test',
        look: 'dome',
        share: 0.5,
        flowers: { months: [0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0], color: '#ffd21f', carpet: 1 },
      },
    ],
  });
  const blooming = (zoom: number, flowers: number, over: Partial<DrawingFrame> = {}) =>
    frame(zoom, [3], {
      species,
      weather: { rain: 0, year: { dry: 0, river: 0, kinds: [{ flowers, leaves: 1, turning: 0 }] } },
      ...over,
    } as never);
  /** How thickly each draw of the trees laid petals, and on what. */
  const strewn = () => {
    const now: Record<string, unknown> = {};
    const out: unknown[] = [];
    vi.mocked(setChangedUniforms).mockImplementation((_, values) => {
      Object.assign(now, values);
      if ('u_place' in values && (now.u_petals as number) > 0) out.push([now.u_petals, now.u_wooded]);
    }); // prettier-ignore
    return out;
  };

  it('lie about the trees in flower, on streets as well, near and from afar', () => {
    const out = strewn();
    drawBeds(context, programs(), targets, blooming(20, 1));
    drawFarPetals(context, programs(), targets, blooming(20, 1));
    expect(out).toEqual([[expect.any(Number), FLOOR]]);
    // They are laid over a copy of the ground, which is what is drawn into again after.
    expect(gl.blitFramebuffer).toHaveBeenCalledTimes(1);
    expect(gl.bindFramebuffer).toHaveBeenLastCalledWith(undefined, { of: 'ground' });
    expect(given()).toMatchObject({ u_petals: 0, u_wooded: OPEN });
    drawBeds(context, programs(), targets, blooming(16.5, 1));
    expect(out).toHaveLength(1);
    drawFarPetals(context, programs(), targets, blooming(16.5, 1));
    expect(out).toHaveLength(2);
    // From afar a line of the street takes more of their color.
    const [near, far] = out.map((one) => (one as number[])[0]!);
    expect(far).toBeGreaterThan(near!);
  });

  it('cost nothing while no tree is in flower, or the cells draw the crowns', () => {
    const out = strewn();
    for (const zoom of [20, 16.5])
      for (const still of [
        blooming(zoom, 0),
        blooming(zoom, 1, { crowned: true }),
        frame(zoom, [3]),
      ])
        for (const draw of [drawBeds, drawFarPetals]) draw(context, programs(), targets, still);
    expect(out).toEqual([]);
    expect(gl.blitFramebuffer).not.toHaveBeenCalled();
  });

  it('are leaves in a storm, from close by', () => {
    const shed = [0.5, 0, 1, 0] as const;
    const thick: unknown[] = [];
    vi.mocked(setChangedUniforms).mockImplementation((_, { u_shed }) => u_shed && thick.push(u_shed)); // prettier-ignore
    const stormy = (zoom: number) => frame(zoom, [3], { weather: { rain: 1, wind: null, shed } });
    drawBeds(context, programs(), targets, stormy(20));
    expect(thick).toEqual([shed, [0, 0, 0, 0]]);
    drawBeds(context, programs(), targets, stormy(16.5));
    drawFarPetals(context, programs(), targets, stormy(16.5));
    expect(thick).toHaveLength(2);
  });
});

describe('the wind', () => {
  const blowing = (strength: number, over: Partial<DrawingFrame> = {}) =>
    frame(20, [3, 0, 7], {
      time: 40,
      weather: { rain: 0, wind: { from: 270, dir: [1, 0], strength }, gustOffset: [30, 5] },
      ...over,
    });

  it('bends crowns, and what grows low, under the gusts it carries over the rest of the map', () => {
    for (const draw of [drawTrees, drawBeds]) {
      vi.mocked(setChangedUniforms).mockClear();
      draw(context, programs(), targets, blowing(0.7));
      expect(given()).toMatchObject({ u_wind: 0.7, u_windDir: [1, 0], u_gustOffset: [30, 5] });
      expect(given()).toMatchObject({ u_time: 40, u_meterOrigin: [0, 0] });
    }
    // Without any, nothing leans: every press is a share of it.
    drawTrees(context, programs(), targets, frame(20, [3]));
    expect(given().u_wind).toBe(0);
  });

  it('bends bamboo the most, and only rustles a broad crown', () => {
    const sway = kindUniforms.u_sway;
    // One for each kind, and for what grows low.
    expect(sway).toHaveLength(kindUniforms.u_hues.length * 2 + 4);
    const [leans, turns] = [0, 3].map((k) => sway.filter((_, i) => i % 4 === k));
    // In the order of the city's looks: a dome, an umbrella, ... then bamboo, where a tree that the map
    // calls bamboo is looked up (species.ts), and the old giants.
    // The walls of trees between fields come last, and no seed has their look.
    expect(kindUniforms.u_hues.length / 2 - 2).toBe(BAMBOO + OLD_TREE_LOOKS.length);
    expect(Math.max(...leans!)).toBe(leans![BAMBOO]);
    expect(Math.min(...leans!.slice(0, BAMBOO))).toBe(leans![1]);
    // However hard it blows, an old giant only gives a little.
    for (const lean of leans!.slice(BAMBOO + 1, -2)) expect(lean).toBeLessThanOrEqual(1);
    expect(Math.max(...turns!)).toBe(turns![1]);
  });

  it('drips off each tile’s trees after the rain, and off those under a cloud of the visitor’s', () => {
    const after = (over: object = {}, more: Partial<DrawingFrame> = {}) =>
      blowing(1, { ...more, weather: { rain: 0, wet: 0.8, wind: null, ...over } });
    drawDrips(context, programs(), targets, after());
    const corners = 6 * dropsOf(7 * after().metersPerPx);
    expect(gl.drawArraysInstanced.mock.calls).toEqual([
      [gl.TRIANGLES, 0, corners, 3],
      [gl.TRIANGLES, 0, corners, 7],
    ]);
    expect(given()).toMatchObject({ u_wet: 0.8, u_rain: 0, u_wind: 0, u_time: 40 });
    gl.drawArraysInstanced.mockClear();
    const { view } = frame(16, []);
    for (const none of [
      after({ wet: 0 }),
      after({ rain: 0.8 }),
      after({}, { time: 0 }),
      after({}, { crowned: true }),
      after({}, { view }),
    ])
      drawDrips(context, programs(), targets, none);
    expect(gl.drawArraysInstanced).not.toHaveBeenCalled();
    const placement = { ...after().placement, toCell: () => [40, 20] as [number, number] };
    const burst = { id: 1, at: [123.2, 13.6], radiusM: 9, rain: 0, wet: 0.9 } as const;
    drawDrips(context, programs(), targets, after({ wet: 0, bursts: [burst] }, { placement }));
    expect(gl.drawArraysInstanced).toHaveBeenCalled();
  });

  it('takes leaves off each tile’s trees, but none in a calm, from afar or where nothing moves', () => {
    drawLeaves(context, programs(), targets, blowing(1));
    expect(gl.drawArraysInstanced.mock.calls).toEqual([
      [gl.TRIANGLES, 0, LEAF_CORNERS, 3],
      [gl.TRIANGLES, 0, LEAF_CORNERS, 7],
    ]);
    expect(given()).toMatchObject({ u_wind: 1, u_slots: [101, 47], u_time: 40 });
    // A calm never blows hard enough, and a breeze at its height does.
    expect(WIND_PRESETS.calm * (1 + WIND_VARIATION.breathe)).toBeLessThan(LEAF_WIND);
    expect(WIND_PRESETS.breeze).toBeGreaterThan(LEAF_WIND);
    gl.drawArraysInstanced.mockClear();
    const { view } = frame(16, []);
    for (const still of [
      blowing(0.25),
      blowing(1, { time: 0 }),
      blowing(1, { crowned: true }),
      blowing(1, { view }),
      frame(20, [3], { time: 40, weather: { rain: 0, wind: null } }),
    ])
      drawLeaves(context, programs(), targets, still);
    expect(gl.drawArraysInstanced).not.toHaveBeenCalled();
  });
});

describe('the visitor’s shaking', () => {
  const placement = {
    tileMatrix: () => new Float32Array(16),
    toCell: (lng: number, lat: number) => [lng, lat],
  };
  const shaking = (lng: number, lean: number, id = 1) =>
    ({ id, at: [lng, 5], age: 0.5, seconds: 1, layer: 'over', shake: (age: number) => age * lean }) as const; // prettier-ignore

  it('says where a tree is shaken, in canvas px, and how far it leans by now', () => {
    const grid = { shiftX: 3, shiftY: 4 };
    const touches = [shaking(10, 1), { ...shaking(20, 1), shake: undefined }, shaking(30, -1)];
    for (const draw of [drawTrees, drawBeds]) {
      vi.mocked(setChangedUniforms).mockClear();
      draw(context, programs(), targets, frame(20, [3], { touches, grid, placement } as never));
      // Cells of 8 by 14; the latest first, and nothing where nobody shakes any.
      expect(given().u_shaken).toEqual([237, 66, -0.5, 77, 66, 0.5, 0, 0, 0]);
    }
    drawTrees(context, programs(), targets, frame(20, [3]));
    expect(given().u_shaken).toEqual(Array(3 * SHAKEN).fill(0));
  });

  it('keeps to the latest when there are more', () => {
    const touches = [1, 2, 3, 4].map((lng) => shaking(lng, 1));
    drawTrees(context, programs(), targets, frame(20, [3], { touches, placement } as never));
    const sent = given().u_shaken as number[];
    expect(sent.filter((_, i) => i % 3 === 0)).toEqual([32, 24, 16]);
    expect(inkTreeVertex).toContain(`uniform vec3 u_shaken[${SHAKEN}];`);
  });

  it('says where the leaves are aside, and tells the places in a wood from trunks', () => {
    const grid = { shiftX: 3, shiftY: 4 };
    const parted = [
      { at: [10, 5], share: 0.25 },
      { at: [20, 5], share: 1, wood: true },
    ];
    for (const draw of [drawTrees, drawBeds]) {
      vi.mocked(setChangedUniforms).mockClear();
      draw(context, programs(), targets, frame(20, [3], { parted, grid, placement } as never));
      const none = Array<number>(4 * (PARTED.all - 2)).fill(0);
      expect(given().u_parted).toEqual([77, 66, 0.25, 0, 157, 66, -1, 0, ...none]);
    }
    expect(inkTreeVertex).toContain(`uniform vec4 u_parted[${PARTED.all}];`);
  });
});

it('has the season’s lights in a crown go out with the power, but not a carnival’s', () => {
  const lights = /if \((.*) && all\(.*\) shine = /.exec(inkTreeFragment)![1];
  expect(lights).toBe(`(hung == ${FixturePart.carnivalLight} || !${cutGlsl('power')})`);
  expect(inkTreeFragment).toContain('float power = texelFetch(u_light, cell, 0).b;');
});

it('keeps those lights in a crown that has dropped its leaves', () => {
  expect(inkTreeFragment).toContain('else if (gone && shine.r <= 0.0) {');
});

it('has room for all of each stamp on its quad', () => {
  for (const [name, sizes] of Object.entries(STAMPS))
    for (const [size, art] of sizes.entries()) {
      const lines = art.split('\n');
      const crown = /crown|palm|cane/.test(name);
      // What grows low stands on its own row, and a crown is around it.
      const under = crown ? 2 - size : 0;
      const [across, down] = crown ? QUADS.small[size]! : [QUADS.low, QUADS.low];
      const wide = Math.floor(Math.max(...lines.map((line) => line.length)) / 2);
      expect(wide, `${name} ${size}`).toBeLessThan(across);
      expect(Math.max(under, lines.length - 1 - under), `${name} ${size}`).toBeLessThan(down);
    }
});

describe('a small crown without a leaf', () => {
  /** Its characters, from its trunk, by the size of its stamp: 0 the largest. */
  const crown = (name: string, size: 0 | 1 | 2) => {
    const lines = STAMPS[name]![size].split('\n');
    const wide = Math.max(...lines.map((line) => line.length));
    return lines.flatMap((line, row) =>
      [...line].flatMap((glyph, x) =>
        glyph === ' ' ? [] : [[x - Math.floor(wide / 2), row + 3 - size - lines.length] as const],
      ),
    );
  };
  /** Those its boughs keep, as the shader picks them. */
  const boughs = (cells: ReturnType<typeof crown>, turn: number) =>
    cells.filter(([x, y]) => {
      const at = (Math.atan2(y * 13, x * 8) * BOUGHS.count) / (2 * Math.PI) + turn / 64;
      return (x || y) && at - Math.floor(at) < BOUGHS.wide;
    });

  it('is its trunk and a few boughs, with the street between them', () => {
    expect(inkTreeFragment).toContain(
      `fract(atan(from.y, from.x) * ${BOUGHS.count / (2 * Math.PI)} + float(v_form.w & 63) / 64.0) < ${BOUGHS.wide}) bough = blade(from);`,
    );
    // At most this much of it is drawn: as a large one, but for the few characters of a tiny one.
    for (const [size, most] of [0.36, 0.38, 0.55].entries()) {
      const shares: number[] = [];
      for (const name of ['crown0', 'crown1', 'crown2', 'crown3'])
        for (let turn = 0; turn < 64; turn++) {
          const cells = crown(name, size as 0 | 1 | 2);
          expect(cells).toContainEqual([0, 0]);
          const drawn = 1 + boughs(cells, turn).length;
          shares.push(drawn / cells.length);
          if (size < 2) expect(drawn, `${name} ${size} ${turn}`).toBeGreaterThanOrEqual(3);
        }
      const share = shares.reduce((sum, one) => sum + one, 0) / shares.length;
      expect(share, `${size}`).toBeLessThan(most);
      expect(share, `${size}`).toBeGreaterThan(0.25);
    }
  });
});

it('names its characters in the shader, and leaves none unresolved', () => {
  for (const shader of [inkTreeFragment, bedFragment, leafVertex]) {
    const code = shader.replace(/\/\/.*/g, '');
    expect(code).not.toMatch(/['"`\\]/);
  }
  expect(inkTreeFragment).toContain(`${letter('(')} : ${letter(')')}`);
});

it('is shown in the legend by the rows of its beds and its fields', () => {
  const near = 21,
    farther = 19;
  expect(characterMeters({ lng: 0, lat: 0, zoom: near })).toBeLessThan(FITS.crops);
  expect(characterMeters({ lng: 0, lat: 0, zoom: farther })).toBeGreaterThan(FITS.crops);
  const [, beds, fields] = /else if \(bed\) \{(.*)\} else if \(field\) \{(.*)put\(/s.exec(
    bedFragment,
  )!;
  const glyphs = (code: string) => [...code.matchAll(/glyph = ([^;]+);/g)].join(' ');
  for (const [name, drawn] of [
    ['planting', glyphs(beds!)],
    ['farmland', glyphs(fields!)],
  ] as const)
    for (const zoom of [near, farther]) {
      const sample = legendEntries('dark', zoom).find(({ id }) => id === `class:${name}`)!.glyphs;
      for (const glyph of sample)
        expect(drawn, `${name} ${glyph}`).toMatch(new RegExp(`\\b${letter(glyph)}\\b`));
    }
  const [close, away] = [near, farther].map(
    (zoom) => legendEntries('dark', zoom).find(({ id }) => id === 'class:farmland')!.glyphs,
  );
  expect(close).not.toBe(away);
});

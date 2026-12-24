import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import { classId, ROOF_PAINT_COUNT, roofClasses, type RenderClass } from '../classes';
import type { Programs } from '../gpu-context';
import { windowShareUniform } from '../life/config';
import { LETTERS } from '../shaders/ascii';
import { BAYS, Built, roofFragment, wallFragment } from '../shaders/drawings/roofs';
import { themes } from '../theme';
import { themeUniforms } from '../theme-uniforms';
import type { DrawingFrame } from './frame';
import { SHEET, stampSheet } from './furniture';
import {
  airOf,
  awakeRoofs,
  drawRoofs,
  KITS,
  litWindows,
  ROOF_LOOKS,
  ROOF_STAMPS,
  slabPaints,
  sunward,
  washingOut,
} from './roofs';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
  createTexture: () => 'texture',
}));

const useProgram = vi.fn();
const drawArrays = vi.fn();
const drawArraysInstanced = vi.fn();
const gl = {
  TRIANGLES: 'triangles',
  TRIANGLE_STRIP: 'strip',
  POINTS: 'points',
  useProgram,
  bindVertexArray: vi.fn(),
  drawArrays,
  drawArraysInstanced,
} as unknown as GL;
const link = (program: string) => ({ info: { program, uniformSetters: {} } });
const programs = (names: readonly string[]) =>
  ({
    optional: new Map(names.map((name) => [name, link(name)])),
    // Something else is still compiling, so a missing program is not submitted.
    baseLinks: { pending: new Map([['other', { ready: () => false }]]) },
    emptyVao: 'empty',
  }) as unknown as Programs;
const BOTH = ['ascii-roofs', 'ascii-walls'];

const targets = {
  cols: 10,
  rows: 10,
  sub: { classTex: 'crowned', attrTex: 'attr', idTex: 'id' },
  subBase: { classTex: 'class', attrTex: 'attr', idTex: 'id' },
} as unknown as CellTargets;
/** A frame with one tile, its characters so many meters wide. */
const frame = (zoom: number, across: number): DrawingFrame =>
  ({
    view: { camera: { lat: 13.6, lng: 123.2, zoom }, cellDev: { w: 4, h: 6 } },
    grid: { shiftX: 0, shiftY: 0 },
    scene: { texture: 'scene', width: 100, height: 100 },
    box: [8, 13],
    slots: [100, 60],
    base: [0, 0],
    offset: [0, 0],
    metersPerPx: across / 8,
    placement: { tileMatrix: () => new Float32Array(16) },
    layers: {
      region: [],
      tiles: [
        {
          tile: {},
          mesh: { walls: { vao: 'walls', count: 7 }, points: { vao: 'points', count: 3 } },
        },
        { tile: {}, mesh: { points: { vao: null, count: 0 } } },
      ],
    },
    theme: {
      uniforms: themeUniforms(themes.dark),
      map: { tables: { colors: new Float32Array(3) } },
    },
    lighting: { u_meterOrigin: [0, 0], u_meterStep: [1, 1] },
    weather: { rain: 0, wind: null },
    time: 0,
    sun: null,
    daylight: 1,
    moon: 0,
    focused: false,
  }) as unknown as DrawingFrame;

beforeEach(() => vi.clearAllMocks());

it('reads every stamp back whole from its sheet', () => {
  const { texels, places } = stampSheet(ROOF_STAMPS, ROOF_LOOKS);
  Object.values(ROOF_STAMPS).forEach(([, , ...sizes], i) =>
    sizes.forEach((art = '', size) => {
      const [columns, rows, row] = places[size]!.slice(i * 3) as [number, number, number];
      const read = Array.from({ length: rows }, (_, y) =>
        Array.from({ length: columns }, (__, x) => {
          const ink = texels[((row + y) * SHEET + x) * 4 + 3]!;
          return ink ? LETTERS[ink & 127]! : ' ';
        }).join(''),
      );
      // A middle dot is a blank that hides the roof.
      const drawn = art.replaceAll('\u00b7', ' ').split('\n');
      expect(read).toEqual(drawn.map((line) => line.padEnd(columns)));
      // The shader looks no farther from the middle than this.
      expect(columns).toBeLessThanOrEqual(8);
      expect(rows).toBeLessThanOrEqual(5);
    }),
  );
});

it('knows what the wind moves by where it stands: the first thing, and the second mark', () => {
  const names = Object.keys(ROOF_STAMPS);
  expect(names[0]).toBe('clothes');
  expect(names.filter((name) => name.startsWith('marker_'))[1]).toBe('marker_school');
  for (const [name, looks] of Object.entries(ROOF_LOOKS)) expect(looks[0]).toBe(ROOF_STAMPS[name]);
});

it('swings the washing in the wind and leaves the line it hangs from, with the clothes or without', () => {
  const [still, bare, ...blown] = ROOF_LOOKS.clothes!.map(([, , large]) => large.split('\n'));
  for (const [line] of [still!, bare!, ...blown]) expect(line).toBe('o------o');
  expect(bare!.slice(1).join('').trim()).toBe('');
  const hems = blown.map((rows) => rows[2]!.search(/\S/) - still![2]!.search(/\S/));
  expect(hems).toEqual([1, 1, -1, -1]);
});

it('draws with the programs that lean where a frame shows what does, and the others elsewhere', () => {
  const tilt = { middle: [400, 390], each: 0.01 } as const;
  const linked = programs([...BOTH, 'ascii-roofs-tilted', 'ascii-walls-tilted']);
  const drawn = (over: object) => {
    vi.clearAllMocks();
    drawRoofs(gl, linked, targets, { ...frame(20, 0.5), ...over });
    const { u_tilt } = vi.mocked(setChangedUniforms).mock.calls[0]![1];
    return [useProgram.mock.calls.flat(), u_tilt];
  };
  expect(drawn({})).toEqual([BOTH, undefined]);
  // Not yet: something it takes has still to link (drawings.ts).
  expect(drawn({ tilt })).toEqual([BOTH, undefined]);
  expect(drawn({ tilt, shown: 'shown' })).toEqual([
    ['ascii-roofs-tilted', 'ascii-walls-tilted'],
    [400, 390, 0.01],
  ]);
});

describe('the walls that lean into view', () => {
  const tilted = roofFragment(KITS, 10, true);
  const facade = tilted.slice(tilted.indexOf('void facade('), tilted.indexOf('void draw('));
  /** An array of the shader's, its numbers in order. */
  const read = (name: string) =>
    [...tilted.match(new RegExp(`${name}\\[\\d+\\] = \\w+\\[\\d+\\]\\((.*)\\);`))![1]!.matchAll(/\d+(?=[u,)])/g)].map(Number); // prettier-ignore

  it('are drawn as their bays are, a character to four bits', () => {
    const bricks = read('BRICKS');
    const drawn = Object.values(BAYS).flatMap(([, , ...rows]) => rows);
    const words = read('BAYS');
    expect(words).toHaveLength(drawn.length);
    expect(bricks.length / 2).toBeLessThanOrEqual(16);
    // These stand for another character, in the light of a window or another color.
    const meant: Record<string, string> = { $: '#', '!': '|', '.': ':', _: '=' };
    words.forEach((word, i) => {
      const shown = Array.from({ length: 5 }, (_, k) => LETTERS[bricks[((word >> (4 * k)) & 15) * 2]!]!); // prettier-ignore
      expect(shown.join('')).toBe([...drawn[i]!].map((brick) => meant[brick] ?? brick).join(''));
    });
    // Signs only: nothing there reads as a word.
    expect(drawn.join('')).not.toMatch(/[a-z0-9]/i);
  });

  it('have an opening in every bay, and a wall beside it', () => {
    for (const [long, wall, ...rows] of Object.values(BAYS)) {
      expect(wall).toBeGreaterThan(0);
      expect(wall).toBeLessThan(long);
      expect(new Set(rows.map((row) => row.length))).toEqual(new Set([5]));
    }
    const { house, block, school, hospital, church } = BAYS;
    // One that stands in for another has the other's length: only that is measured.
    for (const [one, other] of [
      ['balcony', 'block'],
      ['blank', 'house'],
      ['door', 'house'],
      ['shut', 'open'],
    ] as const)
      // prettier-ignore
      expect(BAYS[one].slice(0, 2)).toEqual(BAYS[other].slice(0, 2));
    for (const [, , , , windows] of [house, block, school, hospital, church])
      expect(windows.slice(1, 4)).toMatch(/^("""|!!!)$/);
  });

  it('take none of their dice from the screen, so that nothing flickers through a pan', () => {
    for (const screen of ['gl_FragCoord', 'middle()', 'idAt(', 'u_time'])
      expect(facade).not.toContain(screen);
  });

  it('have whole doors only, and nothing loose on a wall of one character but a lit window', () => {
    // The two sides of one are the ends of its opening, so it takes an opening of two or more.
    for (const row of BAYS.door.slice(3)) expect(row).toBe('#[_]#');
    expect(facade).toMatch(/level == 0 && lies && open > 1 && [^?]*\? 8 :/);
    expect(facade).toContain('count == 1 && lamp.b == 0.0 ? 7 :');
    expect(Object.keys(BAYS).slice(7, 9)).toEqual(['blank', 'door']);
  });

  it('give one building one paint, whichever of its wings or tiles a wall is of', () => {
    // As the shader folds a roof's angle, from 0 to 1 for a half turn.
    const fold = (angle: number) => Math.floor(((angle * 2) % 1) * 16 + 0.5) & 15;
    expect(facade).toContain('int(fract(attr.b * 2.0) * 16.0 + 0.5) & 15');
    for (const angle of [0, 0.1, 0.25, 0.4]) expect(fold(angle + 0.5)).toBe(fold(angle));
    expect(fold(0.999)).toBe(fold(0));
  });

  it('are in no program but that of a map that leans', () => {
    const flat = roofFragment(KITS, 10);
    for (const name of ['facade', 'BAYS', 'BRICKS', 'PLASTER', 'u_shown', 'u_tilt'])
      expect(flat).not.toContain(name);
  });
});

it('takes the washing in for the night and with the first drops, and out again as it dries', () => {
  const out = (daylight: number, rain: number, wet: number) =>
    washingOut({ daylight, weather: { rain, wet, wind: null } });
  expect(out(1, 0, 0)).toBe(1);
  expect(out(0.2, 0, 0)).toBe(0);
  expect(out(1, 0.15, 0)).toBeGreaterThan(0);
  expect(out(1, 0.15, 0)).toBeLessThan(1);
  expect(out(1, 0.4, 0.1)).toBe(0);
  // It has stopped, but everything drips.
  expect(out(1, 0, 1)).toBe(0);
  expect(out(1, 0, 0.4)).toBeGreaterThan(0);
  expect(washingOut({ daylight: 1, weather: { rain: 0, wind: null } })).toBe(1);
});

it('lights as many windows as the kind of building has on at the hour, with televisions in homes', () => {
  const shares = windowShareUniform({
    home: 0.12,
    daytime: 0.01,
    market: 0.02,
    worship: 0.03,
    hospital: 0.25,
    station: 0.12,
  });
  const lit = litWindows(shares);
  const [on, television] = [0, 1].map((at) => (name: RenderClass) => lit[classId(name) * 2 + at]!);
  expect(on!('building')).toBeCloseTo(0.48);
  expect(on!('building_school')).toBeCloseTo(0.04);
  // Every window of a hospital, all night.
  expect(on!('building_hospital')).toBe(1);
  expect(on!('building_part')).toBeGreaterThan(0);
  expect(on!('road_minor')).toBe(0);
  expect(television!('building')).toBeGreaterThan(0);
  for (const name of roofClasses) if (name !== 'building') expect(television!(name)).toBe(0);
  expect(litWindows(shares)).toBe(lit);
});

it('tells the rooms which spell it is, the first without one', () => {
  const spell = (weather: object) => {
    vi.mocked(setChangedUniforms).mockClear();
    const at = frame(18, 1.8);
    drawRoofs(gl, programs(BOTH), targets, { ...at, weather: { ...at.weather, ...weather } });
    return vi.mocked(setChangedUniforms).mock.calls[0]![1].u_spell;
  };
  expect(spell({ windowSpell: 12.5 })).toBe(12.5);
  expect(spell({})).toBe(0);
});

it('has every lamp up close by night, fewer from afar, and none from farther or by day', () => {
  const given = (zoom: number, daylight: number) => {
    vi.mocked(setChangedUniforms).mockClear();
    drawRoofs(gl, programs(BOTH), targets, { ...frame(zoom, 4), daylight });
    return vi.mocked(setChangedUniforms).mock.calls[0]![1] as { u_night: number; u_lamps: number };
  };
  for (const daylight of [0, 0.4]) {
    const near = given(17.1, daylight);
    expect(near.u_lamps).toBe(near.u_night);
    const far = [17, 16.8, 16.5].map((zoom) => given(zoom, daylight).u_lamps);
    expect([near.u_lamps, ...far, 0]).toEqual([near.u_lamps, ...far, 0].sort((a, b) => b - a));
    expect(far[2]).toBeGreaterThan(0);
    expect(far[1]).toBeLessThan(near.u_lamps * 0.9);
    expect(given(16.2, daylight).u_lamps).toBe(0);
  }
  for (const zoom of [19, 17, 16.5]) expect(given(zoom, 1).u_lamps).toBe(0);
});

it('has eight things of the sheet in each kit, to pick by three bits of a hash', () => {
  const things = Object.keys(ROOF_STAMPS).filter((name) => !name.startsWith('marker_'));
  for (const kit of Object.values(KITS)) {
    expect(kit).toHaveLength(8);
    for (const kind of kit) expect(things[kind]).toBeDefined();
  }
});

it('takes the paints without a color for bare concrete, and leaves the rest tin', () => {
  // Grey, then rust, then a grey again: bits 1 and 3.
  expect(slabPaints([0.6, 0.6, 0.58, 0.7, 0.4, 0.25, 0.5, 0.5, 0.52])).toBe(0b1010);
  for (const theme of Object.values(themes)) {
    const bits = slabPaints(themeUniforms(theme).roofs);
    const slabs = Array.from({ length: ROOF_PAINT_COUNT }, (_, i) => (bits >> (i + 1)) & 1);
    const share = slabs.filter(Boolean).length;
    expect(share).toBeGreaterThan(0);
    expect(share).toBeLessThan(ROOF_PAINT_COUNT / 2);
  }
});

it('lights the roofs from the sun, and from the north-west without one', () => {
  const [x, y] = sunward({ azimuth: 90, altitude: 30 });
  expect(x).toBeCloseTo(1);
  expect(y).toBeCloseTo(0);
  for (const sun of [null, { azimuth: 90, altitude: -5 }]) {
    const [left, up] = sunward(sun);
    expect(left).toBeLessThan(0);
    expect(up).toBeLessThan(0);
  }
});

it('gives the hour its color: plain by day, warm at dusk, cool and never black by night', () => {
  expect(airOf(1)).toEqual([1, 1, 1]);
  const dusk = airOf(0.5);
  expect(dusk[0]).toBeGreaterThan(dusk[2]);
  const night = airOf(0);
  expect(night[2]).toBeGreaterThan(night[0]);
  expect(Math.min(...night)).toBeGreaterThan(0.5);
});

it('leaves the moon to the shaders, which keep it out of the lamps, in the windows and outside', () => {
  const given = (moon: number) => {
    vi.mocked(setChangedUniforms).mockClear();
    drawRoofs(gl, programs(BOTH), targets, { ...frame(18, 1.8), daylight: 0, moon });
    return vi.mocked(setChangedUniforms).mock.calls[0]![1];
  };
  const [dark, full] = [given(0), given(1)];
  const changed = Object.keys(full).filter((name) => full[name] !== dark[name]);
  expect(changed.filter((name) => typeof full[name] === 'number')).toEqual(['u_moonlight']);
  expect(full.u_air).toEqual(dark.u_air);
  // The moon is in the air, but where a street's lamp or a floodlight is brighter; a lamp has none.
  const roof = roofFragment(KITS, 10);
  for (const source of [roof, wallFragment(), roofFragment(KITS, 10, true), wallFragment(true)])
    expect(source).toContain('air = moonlit(u_air, lightOf(seen.rgb));');
  expect(roof).toContain('ink = lamp.b > 0.0 ? lamp * mix(0.6, 1.0, u_night) :');
});

describe('awakeRoofs', () => {
  type Curve = [number, number][];
  const always = (share: number): Curve => [[0, share]];
  const windows = {
    home: [[1, 0.0075], [5, 0.05], [6.5, 0.02], [17.5, 0.04], [19, 0.12], [21.5, 0.12], [23.5, 0.03]] as Curve, // prettier-ignore
    daytime: [
      [6.5, 0.01],
      [17, 0.12],
      [20, 0.01],
    ] as Curve,
    market: always(0),
    worship: always(0.03),
    hospital: always(0.25),
    station: always(0.12),
    source: 'made up for the test',
  };
  const roofs = (hour: number, daylight = 0) => {
    const awake = awakeRoofs(daylight, hour * 60, { windows });
    return (name: RenderClass) => awake[classId(name)]!;
  };

  it('darkens the roofs of a town that falls asleep, each kind at its own hours', () => {
    const [evening, midnight, late] = [roofs(21), roofs(24 - 1 / 60), roofs(1)];
    expect(evening('building')).toBe(1);
    expect(evening('building_school')).toBeLessThan(0.7);
    expect(midnight('building')).toBeLessThan(0.8);
    expect(late('building')).toBeLessThan(midnight('building'));
    // They are still there to be seen.
    expect(late('building')).toBeGreaterThan(0.55);
    // From afar a character is a block of houses, with the lanes between them.
    expect(late('road_minor')).toBe(late('building'));
  });

  it('leaves those alone where as many lamps burn all night, few or none though they be', () => {
    for (const hour of [18, 21, 1, 4])
      for (const name of [
        'building_hospital',
        'building_religious',
        'building_part',
        'building_market',
      ] as const)
        // prettier-ignore
        expect(roofs(hour)(name)).toBe(1);
    expect(new Set(awakeRoofs(0, 60))).toEqual(new Set([1]));
  });

  it('does not darken a town at nightfall that is still putting its lamps on, nor by day', () => {
    for (let hour = 17; hour <= 21.5; hour += 0.1) expect(roofs(hour)('building')).toBeCloseTo(1);
    expect(roofs(1, 1)('building')).toBe(1);
  });

  it('never jumps from one minute to the next', () => {
    let before = roofs(12)('building');
    for (let minute = 1; minute < 1440; minute++) {
      const now = roofs(((720 + minute) % 1440) / 60)('building');
      expect(Math.abs(now - before)).toBeLessThan(0.01);
      before = now;
    }
  });

  it('gives every roof its light while the frame says nothing, as with something in focus', () => {
    const given = (awake?: Float32Array) => {
      vi.mocked(setChangedUniforms).mockClear();
      drawRoofs(gl, programs(BOTH), targets, { ...frame(18, 1.8), daylight: 0, awake });
      return vi.mocked(setChangedUniforms).mock.calls[0]![1].u_awake as Float32Array;
    };
    expect(new Set(given())).toEqual(new Set([1]));
    const awake = awakeRoofs(0, 60, { windows });
    expect(given(awake)).toBe(awake);
  });
});

it('draws the roofs, then domes, walls and marks of each tile that has them', () => {
  drawRoofs(gl, programs(BOTH), targets, frame(20, 0.5));
  expect(drawArrays.mock.calls).toEqual([
    ['triangles', 0, 3],
    ['points', 0, 3],
    ['points', 0, 3],
  ]);
  expect(drawArraysInstanced.mock.calls).toEqual([['strip', 0, 4, 7]]);
  const [, domes, walls, marks] = [
    drawArrays.mock.invocationCallOrder[0]!,
    drawArrays.mock.invocationCallOrder[1]!,
    drawArraysInstanced.mock.invocationCallOrder[0]!,
    drawArrays.mock.invocationCallOrder[2]!,
  ];
  expect(domes).toBeLessThan(walls);
  expect(walls).toBeLessThan(marks);
});

it('knows every class of building as one that stands', () => {
  drawRoofs(gl, programs(BOTH), targets, frame(20, 0.5));
  const { u_look } = vi.mocked(setChangedUniforms).mock.calls[0]![1] as { u_look: Float32Array };
  const built = (name: RenderClass) => u_look[classId(name) * 4 + 3];
  for (const name of [...roofClasses, 'building_part', 'building_woodwork'] as const)
    expect([Built.roof, Built.slab, Built.part], name).toContain(built(name));
  expect(built('road_major')).toBe(Built.street);
  expect(built('water_river')).toBe(Built.none);
});

it('draws only the roofs from afar, and nothing from farther or before it has linked', () => {
  drawRoofs(gl, programs(BOTH), targets, frame(17, 3.7));
  expect(drawArrays).toHaveBeenCalledTimes(1);
  expect(drawArraysInstanced).not.toHaveBeenCalled();
  drawArrays.mockClear();
  drawRoofs(gl, programs(BOTH), targets, frame(14, 30));
  drawRoofs(gl, programs(['ascii-walls']), targets, frame(20, 0.5));
  expect(drawArrays).not.toHaveBeenCalled();
  // The roofs don't wait for their walls.
  drawRoofs(gl, programs(['ascii-roofs']), targets, frame(20, 0.5));
  expect(drawArrays).toHaveBeenCalledTimes(1);
  expect(drawArraysInstanced).not.toHaveBeenCalled();
});

import { beforeEach, expect, it, vi } from 'vitest';
import { classId, priority } from '../classes';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import type { PalayFixture, StreetFixture } from '../life/fixtures';
import { rakeAt } from '../life/gather';
import { SWEPT } from '../life/sweep';
import { legendEntries } from '../legend';
import { LampState } from '../life/lights';
import {
  pedestrianState,
  signalIdentity,
  signalLeft,
  signalLight,
  signalState,
  type SignalOffsets,
} from '../life/signals';
import { laterProgram, optionalProgram } from '../optional-programs';
import { ROAD_STRIDE, RoadRank } from '../raster/road-records';
import { EXTENT, lngLatToTile } from '../raster/tile-space';
import { LETTERS } from '../shaders/ascii';
import {
  fairGroundFragment,
  From,
  Ground,
  farFragment,
  groundFragment,
  Hung,
  Mark,
  markFragment,
  Moves,
  WEATHER,
} from '../shaders/drawings/streets';
import { Marked, type DrawingFrame } from './frame';
import { LOOKS, SHEET, stampIndex, STAMPS, stampSheet } from './furniture';
import {
  drawFarStreets,
  drawFurniture,
  drawStreets,
  drying,
  made,
  signaling,
  standing,
  streetsLined,
} from './streets';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  createTexture: vi.fn(() => 'texture'),
  roadRecords: vi.fn(() => 'records'),
  setChangedUniforms: vi.fn(),
}));
// What lies in the shade is drawn by a file of its own.
vi.mock('../shadows', () => ({ drawCasts: vi.fn() }));
vi.mock('../optional-programs', () => ({
  optionalProgram: vi.fn((_gl, _programs, name: string) => ({ program: name })),
  laterProgram: vi.fn(),
}));

const body = {
  base: [123.19, 13.62] as [number, number],
  tip: [123.19001, 13.62] as [number, number],
  forward: [0, 1] as [number, number],
  right: [1, 0] as [number, number],
  seed: 7,
};
const lamp = (over: object = {}) =>
  ({
    ...body,
    kind: 'streetlight',
    state: LampState.working,
    roadCenter: [0, 0],
    ...over,
  }) as StreetFixture;
const signal = { ...body, kind: 'signal', group: 'a', midBlock: false } as StreetFixture;

it('draws each stamp in characters the map can print, at three sizes and maybe from afar', () => {
  // Those with one look; the rest are below.
  const { texels, places } = stampSheet(STAMPS, {});
  let rows = 0;
  Object.entries(STAMPS).forEach(([kind, [ink, others, ...sizes]], i) => {
    // Nothing where it has no mark for that.
    if (!sizes[3]) expect(places[3].slice(i * 3, i * 3 + 3)).toEqual([0, 0, 0]);
    sizes.forEach((art, size) => {
      const lines = art!.split('\n');
      const [columns, height, first] = places[size]!.slice(i * 3, i * 3 + 3);
      expect([height, first]).toEqual([lines.length, rows]);
      expect(columns).toBeLessThanOrEqual(SHEET);
      lines.forEach((line, y) =>
        [...line.padEnd(SHEET)].forEach((character, x) => {
          const glyph = texels[((rows + y) * SHEET + x) * 4 + 3]!;
          // What is blank lets the ground through, and a capital's ink shines by itself.
          expect(LETTERS[glyph & 127]).toBe(character);
          const at = others.indexOf(character);
          const by = at < 0 ? ink : others[at + 1]!;
          expect(glyph >= 128).toBe(character !== ' ' && /[A-Z]/.test(by));
        }),
      );
      rows += lines.length;
    });
    // Smaller each time, down to one character. The lanterns of a row are told from other lamps by three.
    expect(sizes[2]).toHaveLength(kind === 'globe' ? 3 : 1);
  });
  expect(texels).toHaveLength(rows * SHEET * 4);
  for (const size of places) expect(size).toHaveLength(Object.keys(STAMPS).length * 3);
});

it('keeps the other looks of a stamp under its first, as many rows on for each', () => {
  const { texels, places } = stampSheet();
  const names = Object.keys(STAMPS);
  for (const [name, looks] of Object.entries(LOOKS)) {
    expect(looks[0]).toBe(STAMPS[name as keyof typeof STAMPS]);
    const at = names.indexOf(name) * 3;
    for (const size of [0, 1, 2] as const) {
      const [columns, height, first] = places[size].slice(at, at + 3) as [number, number, number];
      looks.forEach((look, i) => {
        const lines = Array.from({ length: height }, (_, y) =>
          Array.from({ length: columns }, (__, x) => {
            const glyph = texels[((first + i * height + y) * SHEET + x) * 4 + 3]!;
            return LETTERS[glyph & 127];
          }).join(''),
        );
        expect(lines).toEqual(look[size + 2]!.split('\n').map((line) => line.padEnd(columns)));
      });
    }
  }
});

it('flies a flag from a pole that stays where it is, to either side', () => {
  const looks = LOOKS.flag.map(([, , large]) => large.split('\n'));
  for (const rows of looks) for (const row of rows) expect(row[4]).toBe('|');
  const [out, limp, ...blown] = looks.map((rows) => rows.join('').replace(/[^#=]/g, '').length);
  expect(out).toBe(6);
  expect(limp).toBeLessThan(out!);
  expect(blown).toHaveLength(10);
  const mirrored = (rows: string[]) => rows.map((row) => [...row].reverse().join(''));
  looks
    .slice(2, 7)
    .forEach((rows, i) =>
      expect(mirrored(rows)).toEqual(looks[i + 7]!.map((row) => row.replaceAll('<', '>'))),
    );
});

it("runs a tree's lights through their colors, one kind of bulb at a time", () => {
  const inks = LOOKS.fir.map(([, others]) => [1, 3, 5].map((at) => others[at]!));
  inks.forEach((now, i) => {
    const next = inks[(i + 1) % inks.length]!;
    expect(now.filter((ink, bulb) => ink !== next[bulb])).toHaveLength(1);
  });
});

it("keeps the stamps the tiles' points name in the order the shader reads them", () => {
  const order = ['statue', 'bench', 'fountain', 'gate', 'stop', 'shelter'] as const;
  expect(order.map(stampIndex)).toEqual([0, 1, 2, 3, 4, 5]);
});

const world = lngLatToTile({ z: 16, x: 0, y: 0 }, ...body.base);
const tile = { z: 16, x: Math.floor(world.x / EXTENT), y: Math.floor(world.y / EXTENT) };
/** What stands, a row for each record. */
const records = (fixtures: StreetFixture[], at = 0) => {
  const all = [...standing(fixtures, tile), ...signaling(fixtures, tile, { at })];
  return Array.from({ length: all.length / ROAD_STRIDE }, (_, i) => {
    const [x, y, toX, toY, stamp, on, code] = all.slice(i * ROAD_STRIDE, (i + 1) * ROAD_STRIDE);
    return { from: [x!, y!], to: [toX!, toY!], stamp, on, shape: code! >> 8 };
  });
};

it('stands lamps with their arms, lanterns, poles and flags where they are, and no dead lamp', () => {
  const pole = { kind: 'utility-pole', pole: { at: body.tip } } as unknown as StreetFixture;
  const flag = { ...body, kind: 'flagpole', flag: 'PH' } as StreetFixture;
  const dead = lamp({ state: LampState.dead });
  const lone = lamp({ style: 'bulb' });
  const plaza = lamp({ style: 'lantern', site: true });
  const row = lamp({ style: 'lantern' });
  const rows = records([lamp(), dead, plaza, pole, flag, lone, row]);
  expect(rows.map(({ shape, stamp }) => [shape, stamp])).toEqual([
    [Mark.arm, 0],
    ...(['lamp', 'lantern', 'pole', 'flag'] as const).map((kind) => [Mark.stamp, stampIndex(kind)]),
    [Mark.arm, 0],
    [Mark.stamp, stampIndex('bulb')],
    // Those of a promenade are larger from afar.
    [Mark.stamp, stampIndex('globe')],
  ]);
  const near = (at: number[], point: readonly [number, number]) => {
    const { x, y } = lngLatToTile(tile, ...point);
    expect(Math.hypot(at[0]! - x, at[1]! - y)).toBeLessThan(0.01);
  };
  near(rows[0]!.from, body.base);
  near(rows[0]!.to, body.tip);
  [body.tip, body.base, body.tip, body.base].forEach((point, i) => near(rows[i + 1]!.from, point));
});

it('hangs wires and strings under the lamps, each string with what the season puts on it', () => {
  const from: [number, number] = [123.19, 13.62],
    to: [number, number] = [123.1901, 13.62];
  const span = { kind: 'utility-span', span: { from: { at: from }, to: { at: to } } };
  const row = { kind: 'season-bunting', id: 'a', from, to, seed: 37 };
  const feast = { ...row, id: 'b', style: 'red-yellow-rectangles' };
  const lights = (over: object) => ({
    kind: 'season-installation',
    record: { kind: 'light-string', from, to, ...over },
  });
  const tree = { kind: 'season-installation', record: { kind: 'christmas-tree', at: from } };
  const rows = records([
    lamp(),
    ...([
      tree,
      row,
      feast,
      lights({}),
      lights({ palette: 'christmas', mount: 'building' }),
      span,
    ] as unknown as StreetFixture[]),
  ]);
  expect(rows.map(({ shape, stamp, on }) => [shape, stamp, on])).toEqual([
    [Mark.wire, 0, 0],
    [Mark.string, Hung.pennants, 0],
    [Mark.string, Hung.feast, 0],
    [Mark.arm, 0, 0],
    [Mark.stamp, stampIndex('lamp'), 0],
    [Mark.stamp, stampIndex('fir'), 0],
    // A string on the ground is hidden by a roof, one along its edge isn't.
    [Mark.string, Hung.warm, 0],
    [Mark.string, Hung.christmas, 1],
  ]);
  expect(rows[1]!.to[0]! - rows[1]!.from[0]!).toBeGreaterThan(10);
});

it('stands a candle on its grave', () => {
  const candle = { kind: 'season-candle', at: body.base, seed: 3 };
  const fixtures = [candle, lamp()] as unknown as StreetFixture[];
  const [all, less] = [fixtures, fixtures.slice(1)].map(
    (some) => standing(some, tile).length / ROAD_STRIDE,
  );
  expect(all).toBe(less! + 1);
});

it('has a lamp that comes on shine by itself in a tint of its own, and one that is off stay dark', () => {
  const head = (over: object) => standing([lamp(over)], tile).slice(-ROAD_STRIDE);
  const [on, tint] = [5, 7];
  expect([head({})[on], head({})[tint]]).toEqual([0, 0]);
  expect([head({ glow: 0.5, tint: 3 })[on], head({ glow: 0.5, tint: 3 })[tint]]).toEqual([0.5, 3]);
  expect(head({ out: true })[on]).toBe(-1);
});

it('gives what the wind or the night moves its looks, and a time of its own', () => {
  const at = body.base;
  const star = (seed: number) => ({ kind: 'season-lantern', lamp: lamp({ seed }) });
  const tree = { kind: 'season-installation', record: { kind: 'christmas-tree', at, seed: 40 } };
  const all = standing(
    [{ ...body, kind: 'flagpole' }, star(3), star(4), tree, lamp()] as unknown as StreetFixture[],
    tile,
  );
  const moved = Array.from({ length: all.length / ROAD_STRIDE }, (_, i) =>
    all.slice(i * ROAD_STRIDE + 7, (i + 1) * ROAD_STRIDE),
  );
  expect(moved).toEqual([
    [7, Moves.flies, LOOKS.flag.length],
    [3, Moves.glows, LOOKS.parol.length],
    [4, Moves.glows, LOOKS.parol.length],
    [8, Moves.runs, LOOKS.fir.length],
    // An arm, and its lamp.
    [0, Moves.none, 0],
    [0, Moves.none, 0],
  ]);
});

it('leaves what stands there without power where it is, with its lights out and at rest', () => {
  const at = body.base,
    to: [number, number] = [123.1901, 13.62];
  const installed = (record: object) => ({ kind: 'season-installation', record });
  const hardware = [
    { kind: 'season-lantern', lamp: lamp() },
    installed({ kind: 'christmas-tree', at, seed: 40 }),
    installed({ kind: 'light-string', from: at, to }),
    lamp(),
  ] as unknown as StreetFixture[];
  const out = hardware.map((fixture) => ({ ...fixture, out: true }) as StreetFixture);
  const drawn = (fixtures: StreetFixture[]) =>
    records(fixtures).map(({ shape, stamp, from }) => [shape, stamp, from]);
  expect(drawn(out)).toEqual(drawn(hardware));
  const all = standing(out, tile);
  const moved = Array.from({ length: all.length / ROAD_STRIDE }, (_, i) =>
    all.slice(i * ROAD_STRIDE + 7, (i + 1) * ROAD_STRIDE),
  );
  // A string says there that it is out.
  expect(moved).toEqual([
    [0, Moves.none, 0],
    [0, Moves.none, 0],
    [0, 1, 0],
    [0, Moves.none, 0],
    [0, Moves.none, 0],
  ]);
  // The others do by being below 0, or an open shop beside them would light them up.
  const lit = (fixtures: StreetFixture[]) => records(fixtures).map(({ on }) => on);
  expect(lit(hardware)).toEqual([0, 0, 0, 0, 0]);
  expect(lit(out)).toEqual([-1, -1, 0, 0, -1]);
  expect(markFragment).toMatch(/float on = v_half\.x < 0\.0 \? 0\.0 : /);
});

it("shows a signal's color and its crossing's figure by the shared clock", () => {
  const walker = { ...signal, kind: 'pedestrian-signal', crossing: '', side: 0 } as StreetFixture;
  const seen = new Set<number | undefined>();
  for (let clock = 0; clock < 90; clock += 0.5) {
    const [car, person] = records([signal, walker], clock);
    expect(car).toMatchObject({
      stamp: stampIndex(signalLight(signalState(body.seed, clock), 'a')),
      on: 1,
    });
    const state = pedestrianState(body.seed, clock, false, 'a');
    const figure = stampIndex(state === 'dont' ? 'wait' : 'walk');
    // It blinks while the crossing clears.
    expect(person?.stamp).toBe(state === 'flash' && clock % 1 ? undefined : figure);
    seen.add(car!.stamp).add(person?.stamp);
  }
  expect(seen).toEqual(
    new Set([...(['red', 'amber', 'green', 'walk', 'wait'] as const).map(stampIndex), undefined]),
  );
});

it('counts down beside a signal, away from its street, and not while it is broken', () => {
  // It stands east of its street, which it looks down.
  const east = {
    ...signal,
    forward: [123.18999, 13.62],
    right: [123.19, 13.61999],
  } as StreetFixture;
  const west = { ...east, forward: [123.19001, 13.62] } as StreetFixture;
  const counted = (fixture: StreetFixture, at: number, offsets?: SignalOffsets) => {
    const all = signaling([fixture], tile, { at, offsets }, true);
    return Array.from({ length: all.length / ROAD_STRIDE - 1 }, (_, i) => {
      const record = all.slice((i + 1) * ROAD_STRIDE, (i + 2) * ROAD_STRIDE);
      expect(record[8]).toBe(Moves.counts);
      return { stamp: record[4], digit: record[7], aside: record[9] };
    });
  };
  const kinds = { red: 'stops', amber: 'slows', green: 'goes' } as const;
  for (let clock = 0; clock < 60; clock += 0.5) {
    const digits = [...`${Math.ceil(signalLeft(body.seed, clock, false, 'a'))}`].map(Number);
    const light = signalLight(signalState(body.seed, clock), 'a') as keyof typeof kinds;
    const stamp = stampIndex(kinds[light]);
    expect(counted(east, clock)).toEqual(
      digits.map((digit, i) => ({ stamp, digit, aside: 1 + i })),
    );
    // They end right before the pole.
    expect(counted(west, clock).map(({ aside }) => aside)).toEqual(
      digits.map((_, i) => i - digits.length),
    );
  }
  const broken = { [signalIdentity(body.seed, false)]: { ahead: 0, broken: 10 } };
  expect([5, 5.5].map((clock) => counted(east, clock, broken))).toEqual([[], []]);
  // For drivers only, and only where asked.
  const walker = { ...signal, kind: 'pedestrian-signal', crossing: '', side: 0 } as StreetFixture;
  expect(signaling([walker], tile, { at: 0 }, true)).toEqual(signaling([walker], tile, { at: 0 }));
  expect(signaling([east], tile, { at: 0 })).toHaveLength(ROAD_STRIDE);
});

it("blinks a broken signal, and puts its crossing's figure out", () => {
  const walker = { ...signal, kind: 'pedestrian-signal', crossing: '', side: 0 } as StreetFixture;
  const offsets = { [signalIdentity(body.seed, false)]: { ahead: 0, broken: 10 } };
  const stamps = (at: number) => {
    const all = signaling([signal, walker], tile, { at, offsets });
    return Array.from({ length: all.length / ROAD_STRIDE }, (_, i) => all[i * ROAD_STRIDE + 4]);
  };
  expect([5, 5.4, 5.5, 5.9, 6].map(stamps)).toEqual(
    (['amber', 'amber', 'dark', 'dark', 'amber'] as const).map((kind) => [stampIndex(kind)]),
  );
  // It is back.
  expect(stamps(10)).toEqual([stampIndex('amber'), stampIndex('wait')]);
});

it('has lights that rest at night blink together too, with nothing counted beside them', () => {
  const other = { ...signal, group: 'b' } as StreetFixture;
  const walker = { ...signal, kind: 'pedestrian-signal', crossing: '', side: 0 } as StreetFixture;
  const offsets: SignalOffsets = {
    [signalIdentity(body.seed, false)]: { ahead: 0, rests: true },
  };
  const stamps = (at: number) => {
    const all = signaling([signal, other, walker], tile, { at, offsets }, true);
    return Array.from({ length: all.length / ROAD_STRIDE }, (_, i) => all[i * ROAD_STRIDE + 4]);
  };
  // Amber for half of each second: once a second, all of them at once.
  expect([5, 5.4, 5.5, 5.9, 6, 6.5].map(stamps)).toEqual(
    (['amber', 'amber', 'dark', 'dark', 'amber', 'dark'] as const).map((kind) =>
      [kind, kind].map(stampIndex),
    ),
  );
});

it('still has a light that is out from as far away as the others, but gray', () => {
  const { places } = stampSheet(STAMPS, {});
  const drawn = (kind: keyof typeof STAMPS) =>
    places.map((size) => size[stampIndex(kind) * 3 + 2]! > 0);
  expect(drawn('dark')).toEqual(drawn('red'));
  expect(drawn('dark')).toEqual([true, true, true, true]);
  const [ink, lens, , , ...far] = STAMPS.dark;
  // Neither its housing nor its lens glows.
  expect([ink, lens, far]).toEqual(['k', '@m', ['@', '@']]);
});

it('knows what every class of open ground is made of, and leaves trees and agents alone', () => {
  const of = (name: string) => made[classId(name)];
  expect(made[0]).toBe(Ground.earth);
  expect(of('road_minor')).toBe(Ground.street);
  expect(of('water_river')).toBe(Ground.water);
  expect(of('building')).toBe(Ground.yard);
  for (const name of priority.flat())
    if (/^(tree|shrubs|life_|marker_)/.test(name)) expect(of(name), name).toBe(Ground.none);
});

it('is shown in the legend by the characters it is drawn with', () => {
  const entries = legendEntries('dark', 20);
  for (const [name, ground] of [
    ['grass', Ground.grass],
    ['paving', Ground.paving],
    ['path', Ground.walk],
    ['parking', Ground.parking],
    ['pitch', Ground.court],
    ['water_river', Ground.water],
    ['seating', Ground.seat],
  ] as const) {
    // Where the shader comes to this ground, what it gives its characters.
    const [, given] = new RegExp(`made == ${ground}\\b[^\\n]*\\) \\{[^}]*?glyph = ([^;]+);`).exec(
      groundFragment,
    )!;
    const drawn = [...given!.matchAll(/(?<![.\d] ?|< |== |% )\b(\d+)\b(?![.u])/g)].map(
      ([, letter]) => LETTERS[Number(letter)],
    );
    // A bay's lines are drawn over its ground.
    if (ground === Ground.parking) drawn.push('/');
    const { glyphs } = entries.find(({ id }) => id === `class:${name}`)!;
    for (const glyph of glyphs) expect([...drawn, ' '], name).toContain(glyph);
  }
});

let calls: Record<string, ReturnType<typeof vi.fn>>;
let gl: GL;
beforeEach(() => {
  vi.clearAllMocks();
  calls = {};
  gl = new Proxy(
    {},
    {
      get: (_, key: string) =>
        /^[A-Z]/.test(key) ? key : (calls[key] ??= vi.fn(() => ({ made: key }))),
    },
  ) as unknown as GL;
});
const programs = () => ({ roads: { texture: 'strips' }, emptyVao: 'empty' }) as unknown as Programs;
const targets = { sub: {}, subBase: {}, cols: 10, rows: 5 } as unknown as CellTargets;
/** A frame at `zoom` over one tile with a street, a track, a wall and a bench. */
const frame = (zoom: number, over: Partial<DrawingFrame> = {}) => {
  const camera = { lng: 123.19, lat: 13.62, zoom };
  const metersPerPx = (156543 * Math.cos((13.62 * Math.PI) / 180)) / 2 ** (zoom + 1);
  const mesh = (count: number) => ({ count, buffers: ['places', 'kinds'] });
  const tile = {
    tile: { z: 16, x: 0, y: 0 },
    mesh: {
      lines: mesh(6),
      points: mesh(1),
      roads: { vao: 'streets', count: 4, rails: { vao: 'tracks', count: 2 } },
    },
  };
  return {
    metersPerPx,
    box: [7, 12],
    slots: [100, 60],
    base: [0, 0],
    offset: [0, 0],
    scene: { texture: 'scene', width: 350, height: 360 },
    view: { camera, dpr: 1, cellDev: { w: 7, h: 12 } },
    grid: { shiftX: 0, shiftY: 0 },
    placement: { tileMatrix: () => new Float32Array(16), toCell: () => [1, 2] },
    layers: { region: [], tiles: [tile] },
    fixtures: [lamp()],
    clock: { at: 0 },
    theme: { uniforms: { fixtures: [] } },
    lighting: { u_lampShow: 1, u_lampDay: 1, u_meterOrigin: [40, 50], u_meterStep: [0.3, 0.6] },
    weather: { rain: 0, wind: null },
    daylight: 1,
    moon: 0,
    time: 0,
    ...over,
  } as unknown as DrawingFrame;
};
const drawn = () =>
  (calls.drawArraysInstanced?.mock.calls ?? []).map((call: unknown[]) => call[3] as number);

it('draws the ground, then walls, streets and tracks over it', () => {
  drawStreets(gl, programs(), targets, frame(19));
  expect(calls.drawArrays).toHaveBeenCalledTimes(1);
  expect(drawn()).toEqual([3, 4, 2]);
  const from = vi
    .mocked(setChangedUniforms)
    .mock.calls.flatMap(([, values]) => ('u_from' in values ? [values.u_from] : []));
  expect(from).toEqual([From.lines, From.records, From.records]);
});

it('gives the ground the wind, the rain and what they leave behind', () => {
  const given = (over: Partial<DrawingFrame> = {}) => {
    vi.mocked(setChangedUniforms).mockClear();
    drawStreets(gl, programs(), targets, frame(19, over));
    return vi.mocked(setChangedUniforms).mock.calls[0]![1];
  };
  // Nothing moves, and no fish leaps, while the time stands still.
  const still = given({ weather: { rain: 0, wind: null, fish: true } });
  expect(still).toMatchObject({ u_wind: 0, u_rain: 0, u_wet: 0, u_mist: 0, u_fish: false });
  expect(still.u_ripples).toEqual(new Array(12).fill(0));
  const weather: DrawingFrame['weather'] = {
    wind: { from: 45, dir: [-0.7, 0.7], strength: 0.7 },
    gustOffset: [5, 6],
    rain: 0.5,
    wet: 0.8,
    fish: true,
    ripples: [[3, 4, 0.5]],
    mist: 0.4,
    mistOffset: [7, 8],
    mistTrail: [
      [10, 11, 0.5, -3],
      [12, 13, 0.25, 3],
    ],
  };
  const stirred = given({ weather, time: 9 });
  expect(stirred).toMatchObject({ u_wind: 0.7, u_gustOffset: [5, 6], u_rain: 0.5, u_wet: 0.8 });
  expect(stirred).toMatchObject({ u_time: 9, u_fish: true, u_mist: 0.4, u_mistOffset: [7, 8] });
  expect(still.u_trailCount).toBe(0);
  expect(stirred.u_trailCount).toBe(2);
  expect((stirred.u_trail as number[]).slice(0, 8)).toEqual([10, 11, 0.5, -3, 12, 13, 0.25, 3]);
  expect(stirred).toMatchObject({ u_meterOrigin: [40, 50], u_meterStep: [0.3, 0.6] });
  expect((stirred.u_ripples as number[]).slice(0, 4)).toEqual([3, 4, 0.5, 0]);
  const burst = { id: 1, at: [123.19, 13.62] as const, radiusM: 8, rain: 1, wet: 0.5 };
  const showered = given({ weather: { rain: 0, wind: null, bursts: [burst] } });
  expect(showered).toMatchObject({ u_showerCount: 1, u_soaked: [0.5, 0, 0, 0, 0, 0] });
  expect(showered.u_wet).toBeGreaterThan(0);
});

it('lights the ground by the moon, less by a half one, and never by day', () => {
  const lit = (daylight: number, moon: number) => {
    vi.mocked(setChangedUniforms).mockClear();
    drawStreets(gl, programs(), targets, frame(19, { daylight, moon }));
    return vi.mocked(setChangedUniforms).mock.calls[0]![1].u_moonlight;
  };
  expect([lit(0, 0), lit(0, 0.5), lit(0, 1), lit(1, 1)]).toEqual([0, 0.5, 1, 0]);
});

it('dries the grass by the day of the year, and all of it is green without one', () => {
  const given = (weather: DrawingFrame['weather']) => {
    vi.mocked(setChangedUniforms).mockClear();
    drawStreets(gl, programs(), targets, frame(19, { weather }));
    return vi.mocked(setChangedUniforms).mock.calls[0]![1];
  };
  expect(given({ rain: 0, wind: null }).u_straw).toBe(0);
  const year = { dry: 0.4, river: 0, kinds: [] };
  expect(given({ rain: 0, wind: null, year }).u_straw).toBe(0.4);
});

it('marks a river that is only a line while it is low or high, and never over a street', () => {
  // At its mapped banks it is drawn as any water is.
  expect(markFragment).toContain(
    `if (river && (u_river == 0.0 || d > 0.0 || made == ${Ground.street})) discard;`,
  );
  for (const river of [0, -0.6]) {
    vi.mocked(setChangedUniforms).mockClear();
    const year = { dry: 0, river, kinds: [] };
    drawStreets(gl, programs(), targets, frame(19, { weather: { rain: 0, wind: null, year } }));
    const given = vi.mocked(setChangedUniforms).mock.calls.map(([, values]) => values.u_river);
    expect(given).toContain(river);
  }
});

it('has the ground without its weather while it is fair, and the whole of it is asked for in a hurry only by bad weather', () => {
  const drawn = (weather: DrawingFrame['weather']) => {
    for (const mock of [setChangedUniforms, optionalProgram, laterProgram])
      vi.mocked(mock as () => void).mockClear();
    drawStreets(gl, programs(), targets, frame(19, { weather }));
    const name = 'ascii-ground-weather';
    return {
      first: vi.mocked(setChangedUniforms).mock.calls[0]![0].program,
      now: vi.mocked(optionalProgram).mock.calls.some((call) => call[2] === name),
      later: vi.mocked(laterProgram).mock.calls.some((call) => call[2] === name),
    };
  };
  const fair = { rain: 0, wind: null };
  expect(drawn(fair)).toEqual({ first: 'ascii-ground', now: false, later: true });
  // Nor does it pay for the weather once that has linked.
  vi.mocked(laterProgram).mockReturnValueOnce({ program: 'whole' } as never);
  expect(drawn(fair).first).toBe('ascii-ground');
  const flood = { level: 0, lowlands: [], mire: { peak: 0.5, age: 9 } };
  for (const foul of [{ rain: 0.2 }, { wet: 0.1 }, { mist: 0.3 }, { flood }])
    expect(drawn({ ...fair, ...foul })).toEqual({ first: 'ascii-ground-weather', now: true, later: false }); // prettier-ignore
});

it('leaves out of the fair ground what the weather gives it, and nothing else', () => {
  const asked = (source: string) =>
    [...source.matchAll(/^uniform \w+ (\w+)/gm)].map(([, name]) => name!);
  const [whole, fair] = [asked(groundFragment), asked(fairGroundFragment)];
  expect(whole.filter((name) => !fair.includes(name)).sort()).toEqual(Object.keys(WEATHER).sort());
  for (const name in WEATHER)
    expect(fairGroundFragment).toMatch(new RegExp(`const \\w+ ${name} =`));
});

it('asks for nothing in the ground shader that it is not given', () => {
  drawStreets(gl, programs(), targets, frame(19));
  const given = vi.mocked(setChangedUniforms).mock.calls[0]![1];
  const asked = [...groundFragment.matchAll(/^uniform \w+ (\w+)/gm)].map(([, name]) => name!);
  expect(asked.filter((name) => !(name in given))).toEqual([]);
});

it('tells the ground, the marks and the far lines how high the flood stands, or that there is none', () => {
  const flood = {
    level: 0.75,
    lowlands: [{ at: [100, 200] as [number, number], radius: 300 }],
    mire: { peak: 0.9, age: 40 },
  };
  // The first uniforms each program is given are what it asks for once a frame.
  const given = (zoom: number, over: Partial<DrawingFrame> = {}) => {
    vi.mocked(setChangedUniforms).mockClear();
    (zoom > 17 ? drawStreets : drawFarStreets)(gl, programs(), targets, frame(zoom, over));
    return vi.mocked(setChangedUniforms).mock.calls.filter(([, values]) => 'u_flood' in values);
  };
  const weather = { rain: 1, wind: null, flood };
  const programsAt = [
    [19, 2],
    [16, 1],
  ] as const;
  for (const [zoom, times] of programsAt) {
    const flooded = given(zoom, { weather });
    expect(flooded).toHaveLength(times);
    for (const [, values] of flooded) {
      expect(values).toMatchObject({ u_flood: 0.75, u_mire: [0.9, 40], u_lowlandCount: 1 });
      expect((values.u_lowlands as number[]).slice(0, 4)).toEqual([100, 200, 300, 0]);
      expect(values).toMatchObject({ u_meterOrigin: [40, 50], u_meterStep: [0.3, 0.6] });
    }
    for (const [, values] of given(zoom))
      expect(values).toMatchObject({ u_flood: 0, u_mire: [0, 0] });
  }
});

it('looks up the depth of a flood once for each character', () => {
  for (const source of [groundFragment, markFragment, farFragment])
    expect(source.match(/(?<!vec2 )floodAt\(/g)).toHaveLength(1);
  for (const source of [groundFragment, markFragment])
    expect(source.match(/(?<!float )floodOn\(/g)).toHaveLength(1);
});

it('leaves the streets and what stands there to their single marks from afar', () => {
  drawStreets(gl, programs(), targets, frame(16));
  drawFurniture(gl, programs(), targets, frame(16));
  expect(calls.drawArrays).toBeUndefined();
  expect(optionalProgram).not.toHaveBeenCalled();
  drawStreets(gl, { ...programs(), roads: undefined }, targets, frame(19));
  expect(optionalProgram).not.toHaveBeenCalled();
});

it('draws the streets as lines from afar, the larger over the smaller, in a strip where the houses are blocks', () => {
  const ranks = (zoom: number) => {
    vi.mocked(setChangedUniforms).mockClear();
    drawFarStreets(gl, programs(), targets, frame(zoom));
    return vi
      .mocked(setChangedUniforms)
      .mock.calls.flatMap(([, values]) => ('u_ranks' in values ? [values.u_ranks] : []));
  };
  const large = [RoadRank.mid, RoadRank.major];
  expect(ranks(19)).toEqual([]);
  const small = [RoadRank.service, RoadRank.minor];
  expect(ranks(17)).toEqual([small, large]);
  expect(drawn()).toEqual([4, 4]);
  // Where houses run together the main ones clear a strip beside them first.
  for (const zoom of [16.6, 15]) expect(ranks(zoom), `${zoom}`).toEqual([large, small, large]);
  // The ground leaves them out only once they are drawn.
  const { camera } = frame(16).view;
  expect(streetsLined(gl, programs(), camera)).toBe(true);
  expect(streetsLined(gl, programs(), frame(19).view.camera)).toBe(false);
  vi.mocked(optionalProgram).mockReturnValueOnce(undefined);
  expect(streetsLined(gl, programs(), camera)).toBe(false);
});

it('sends the street hardware again only when it or a signal may have changed', () => {
  const set = programs(),
    fixtures = [lamp(), signal];
  const at = (clock: number, all = fixtures) =>
    drawFurniture(gl, set, targets, frame(20, { fixtures: all, clock: { at: clock } }));
  at(0);
  at(0.4);
  expect(calls.bufferData).toHaveBeenCalledTimes(1);
  // The bench, then the lamp with its arm and the signal.
  expect(drawn()).toEqual([1, 3, 1, 3]);
  at(0.6);
  at(0.6, [lamp()]);
  expect(calls.bufferData).toHaveBeenCalledTimes(3);
  // A click sets it to a time of its own, which shows at once.
  const pressed = (clock: number) => ({
    at: clock,
    offsets: { [signalIdentity(body.seed, false)]: { ahead: 3.21 } },
  });
  for (const clock of [0.6, 0.65, 0.71])
    drawFurniture(gl, set, targets, frame(20, { fixtures, clock: pressed(clock) }));
  expect(calls.bufferData).toHaveBeenCalledTimes(5);
  // Its seconds come with the zoom that has room for them, while the clock runs.
  const last = () => (calls.bufferData!.mock.lastCall![1] as Float32Array).length / ROAD_STRIDE;
  for (const [zoom, runs] of [
    [20, true],
    [19, true],
    [20, false],
  ] as const) {
    drawFurniture(gl, set, targets, frame(zoom, { fixtures, clock: { at: 0.6, runs } }));
    expect(last()).toBe(zoom === 20 && runs ? 5 : 3);
  }
});

/** A strip of palay that is this far gathered, or nobody's. */
const palay = (share: number | undefined, over: object = {}): PalayFixture => ({
  kind: 'palay',
  from: body.base,
  to: [123.1903, 13.62],
  across: [123.19, 13.62001],
  hash: 0.1,
  length: 32,
  now:
    share === undefined
      ? undefined
      : {
          share,
          inward: share > 0,
          since: 0,
          base: 0,
          pace: 'day',
          sacks: false,
          before: undefined,
        },
  ...over,
});

it('lays the palay out as far as it is gathered, with its tarp and its sacks', () => {
  const grain = (fixture: PalayFixture) => {
    const [sweep, over, mark] = drying([fixture], tile).slice(4);
    return { mark: mark! >> 8, sweep, tarp: over! % 2, sacks: Math.floor(over! / 2) };
  };
  expect(drying([palay(undefined), lamp()], tile)).toEqual([]);
  expect(grain(palay(0))).toEqual({ mark: Mark.palay, sweep: 0, tarp: 0, sacks: 0 });
  expect(grain(palay(SWEPT))).toMatchObject({ sweep: 1, tarp: 0 });
  // A tarp that is all the way over is not taken for a sack.
  const night = palay(1);
  night.now!.sacks = true;
  expect(grain(night)).toMatchObject({ sweep: 1, tarp: 1, sacks: 4 });
  // The ground has its fresh rows where whoever rakes is, and none while nobody does.
  const raked = rakeAt(32, 40);
  expect(drying([palay(0, { raked })], tile)[8]).toBeCloseTo(raked.at);
  expect(drying([palay(0)], tile)[8]).toBe(-1);
});

it('marks what stands in the street, for shadows to keep off, and not the palay that lies there', () => {
  drawFurniture(gl, programs(), targets, frame(20, { fixtures: [lamp(), palay(0.4)] }));
  const order = (name: string) => calls[name]!.mock.invocationCallOrder;
  const marked = order('drawArraysInstanced').map(
    (at) =>
      order('enable').filter((on) => on < at).length >
      order('disable').filter((off) => off < at).length,
  );
  // The bench, the palay, and the lamp with its arm.
  expect(drawn()).toEqual([1, 1, 2]);
  expect(marked).toEqual([true, false, true]);
  expect(calls.stencilFunc!.mock.calls).toEqual(
    Array(2).fill(['ALWAYS', Marked.stands, Marked.stands]),
  );
});

it('sends the palay by itself, and only when it lies otherwise than before', () => {
  const set = programs(),
    strip = palay(undefined),
    fixtures = [lamp(), strip];
  const at = (share?: number) => {
    strip.now = palay(share).now;
    drawFurniture(gl, set, targets, frame(20, { fixtures }));
    return calls.bufferData!.mock.calls.length;
  };
  expect(at()).toBe(1);
  expect(drawn()).toEqual([1, 2]);
  expect([at(0.4), at(0.4), at(0.5)]).toEqual([2, 2, 3]);
  // Under the lamp and its arm.
  expect(drawn().slice(-3)).toEqual([1, 1, 2]);
});

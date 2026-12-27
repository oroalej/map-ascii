import { beforeEach, expect, it, vi } from 'vitest';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram } from '../optional-programs';
import { EXTENT, lngLatToTile, metersPerUnit } from '../raster/tile-space';
import { LETTERS } from '../shaders/ascii';
import {
  FITTED,
  KINDS,
  NOTHING,
  PATTERNED,
  Upright,
  uprightFragment,
  uprightVertex,
} from '../shaders/drawings/upright';
import { copyPicks, Marked, type DrawingFrame } from './frame';
import type * as TiltModule from './tilt';
import { shownOf } from './tilt';
import {
  drawUprights,
  PATTERN,
  patterned,
  pictures,
  tileAround,
  Uprights,
  UPRIGHT_STRIDE,
} from './upright';

vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn() }));
vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  createTexture: vi.fn(() => 'texture'),
  setChangedUniforms: vi.fn(),
}));
vi.mock('../roads', () => ({ roadPlace: () => [1, 1, 0, 0] }));
vi.mock('../sunlight', () => ({ sunward: () => [0, 0, 1] }));
vi.mock('./frame', () => ({
  drawingUniforms: () => ({}),
  windUniforms: () => ({ u_time: 0 }),
  copyPicks: vi.fn(),
  Marked: { stands: 2, leans: 4 },
}));
vi.mock('./tilt', async (load) => ({ ...(await load<typeof TiltModule>()), shownOf: vi.fn() }));

const PICTURES = pictures(
  { ad: ['p', '', 'ABC\nDEF', 'ab', 'x'], post: ['m', '', '|', '|', '|'] },
  { ad: [['p', '', 'ABC\nDEF', 'ab', 'x'], ['p', '', 'GHI\nJKL', 'cd', 'y']] }, // prettier-ignore
);
const NAGA = { lng: 123.19, lat: 13.62 };
const list = () => {
  const uprights = new Uprights(PICTURES);
  uprights.begin(tileAround(NAGA));
  return uprights;
};
const records = ({ list, length }: Uprights) =>
  Array.from(
    { length: length / UPRIGHT_STRIDE },
    (_, i) =>
    [...list.subarray(i * UPRIGHT_STRIDE, (i + 1) * UPRIGHT_STRIDE)], // prettier-ignore
  );

it('measures from the tile that a view is in', () => {
  const uprights = list();
  const [x, y, high] = uprights.at([NAGA.lng, NAGA.lat], 5);
  for (const at of [x, y]) expect(at >= 0 && at < EXTENT).toBe(true);
  expect(high).toBe(5);
  expect(uprights.meter * metersPerUnit(uprights.tile)).toBeCloseTo(1);
  expect([x, y]).toEqual(Object.values(lngLatToTile(uprights.tile, NAGA.lng, NAGA.lat)));
});

it('has one record for a straight line, and enough for a wire to sag from end to end', () => {
  const uprights = list();
  uprights.line([10, 20, 0], [10, 20, 9], { ink: 0xff0000, thick: true });
  expect(records(uprights)).toEqual([[10, 20, 0, 0, 0, 9, 0, 1, 0, Upright.line, 0, 1, 0xff0000]]);
  uprights.begin(uprights.tile);
  uprights.line([0, 0, 8], [30, 0, 8], { sag: 1 });
  const pieces = records(uprights).map((record) => record.slice(6, 9));
  expect(pieces.length).toBeGreaterThan(3);
  expect(pieces[0]![0]).toBe(0);
  expect(pieces.at(-1)![1]).toBe(1);
  pieces.slice(1).forEach(([from], i) => expect(from).toBe(pieces[i]![1]));
});

it('stretches the picture of a sheet over it, or repeats it every so many meters', () => {
  const uprights = list();
  const { meter } = uprights;
  const corners = [[0, 0, 4], [12 * meter, 0, 4], [0, 0, 7]] as const; // prettier-ignore
  uprights.sheet(...corners, { front: 'ad' });
  uprights.sheet(...corners, { front: 'ad', back: 'post', every: 4 });
  uprights.sheet(...corners, { front: 'ad', back: null });
  uprights.sheet(...corners, { front: 'ad', fits: true, lit: 1 });
  const [plain, repeats, open, fits] = records(uprights).map((record) => record.slice(9, 11));
  expect(plain).toEqual([Upright.sheet, 0]);
  expect(repeats).toEqual([Upright.sheet + KINDS * 3, 256]);
  expect(open).toEqual([Upright.sheet, 256 * NOTHING]);
  // As large as it was drawn, for words.
  expect(fits).toEqual([Upright.sheet + KINDS * FITTED, 0]);
  expect(records(uprights).map((record) => record[11])).toEqual([0, 0, 0, 1]);
  expect(records(uprights)[0]!.slice(6, 9)).toEqual([0, 0, 3]);
});

it('takes more records than it began with room for, and starts over', () => {
  const uprights = list();
  const { version } = uprights;
  for (let i = 0; i < 200; i++)
    uprights.stamp([i, 0, 3], 'post', { on: 1, tint: 2, look: 1, ink: i });
  expect(records(uprights)).toHaveLength(200);
  expect(records(uprights)[150]).toEqual([
    150, 0, 3, 0, 0, 1, 0, 0, 0, Upright.stamp + KINDS * 2, 1 + 256, 1, 150,
  ]); // prettier-ignore
  uprights.begin(uprights.tile);
  expect(uprights.length).toBe(0);
  expect(uprights.version).toBeGreaterThan(version);
});

it('has a stamp go through its looks by itself, each at its own time', () => {
  const uprights = list();
  uprights.stamp([1, 2, 3], 'ad', { moves: 2, seed: 33, looks: 2 });
  expect(records(uprights)[0]!.slice(3, 6)).toEqual([2, 1, 2]);
});

it('finds each picture, its sizes and its looks in the sheet', () => {
  const { names, texels, places } = PICTURES;
  const wide = 32;
  const read = (name: (typeof names)[number], size: number, look = 0) => {
    const at = (size * names.length + names.indexOf(name)) * 4;
    const [columns, rows, low, high] = places.subarray(at, at + 4) as unknown as number[];
    return Array.from({ length: rows! }, (_, y) =>
      Array.from({ length: columns! }, (__, x) => {
        const row = low! + high! * 256 + look * rows! + y;
        return LETTERS[texels[(row * wide + x) * 4 + 3]! & 127];
      }).join(''),
    ).join('\n');
  };
  expect(read('ad', 0)).toBe('ABC\nDEF');
  expect(read('ad', 0, 1)).toBe('GHI\nJKL');
  expect([read('ad', 1), read('ad', 2, 1), read('post', 2)]).toEqual(['ab', 'y', '|']);
});

const gl = {
  createVertexArray: vi.fn(() => 'vao'),
  createBuffer: vi.fn(() => 'buffer'),
  bindVertexArray: vi.fn(),
  bindBuffer: vi.fn(),
  bufferData: vi.fn(),
  enableVertexAttribArray: vi.fn(),
  vertexAttribDivisor: vi.fn(),
  vertexAttribPointer: vi.fn(),
  bindFramebuffer: vi.fn(),
  useProgram: vi.fn(),
  enable: vi.fn(),
  disable: vi.fn(),
  depthFunc: vi.fn(),
  stencilFunc: vi.fn(),
  stencilOp: vi.fn(),
  drawArraysInstanced: vi.fn(),
  EQUAL: 'equal',
  LESS: 'less',
  LEQUAL: 'lequal',
  DEPTH_TEST: 'depth',
  STENCIL_TEST: 'stencil',
};
const frame = (over: object = {}) =>
  ({
    shown: 'shown',
    ground: 'ground',
    box: [7, 12],
    metersPerPx: 0.05,
    slots: [40, 30],
    view: {},
    grid: {},
    placement: { tileMatrix: () => [] },
    lighting: { u_lampShow: 1, u_lampDay: 0 },
    weather: { rain: 0 },
    daylight: 1,
    tilt: { middle: [1, 2], each: 0.01 },
    ...over,
  }) as unknown as DrawingFrame;
const draw = (uprights: Uprights, tells = true, over: object = {}, programs = {} as Programs) =>
  drawUprights(uprights, tells, gl as unknown as GL, programs, { glyphTex: 'glyphs' } as unknown as CellTargets, frame(over)); // prettier-ignore
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(optionalProgram).mockReturnValue({ program: 'uprights' } as never);
  vi.mocked(shownOf).mockReturnValue({ framebuffer: 'shown buffer' } as never);
});
const post = () => {
  const uprights = list();
  uprights.line([0, 0, 0], [0, 0, 9]);
  return uprights;
};

it('costs a flat map nothing, nor one with nothing to raise', () => {
  draw(post(), true, { shown: undefined });
  draw(list());
  expect(optionalProgram).not.toHaveBeenCalled();
  for (const call of [gl.createBuffer, gl.bufferData, gl.drawArraysInstanced])
    expect(call).not.toHaveBeenCalled();
});

it('sends its records once, and again only when they are others', () => {
  const [uprights, programs] = [post(), {} as Programs];
  for (let i = 0; i < 3; i++) draw(uprights, true, {}, programs);
  expect(gl.bufferData).toHaveBeenCalledTimes(1);
  uprights.begin(uprights.tile);
  uprights.line([0, 0, 0], [0, 0, 9]);
  uprights.line([5, 0, 0], [5, 0, 9]);
  draw(uprights, true, {}, programs);
  expect(gl.bufferData).toHaveBeenCalledTimes(2);
  expect(gl.createBuffer).toHaveBeenCalledTimes(1);
  expect(gl.drawArraysInstanced.mock.lastCall!.at(-1)).toBe(2);
  // Another context has none of it yet.
  draw(uprights);
  expect(gl.createBuffer).toHaveBeenCalledTimes(2);
});

it('keeps a floor that lies askew as long as a corner of it is in view', () => {
  const uprights = list();
  uprights.sheet([0, 100, 0], [100, 200, 0], [-60, 160, 0], { front: 'post' });
  uprights.sort();
  // Its far corner is both ways on: 100 and 60 down from the first.
  expect(uprights.between(255, 400).count).toBe(1);
  expect(uprights.between(265, 400).count).toBe(0);
  uprights.begin(uprights.tile);
  uprights.sheet([0, 300, 0], [100, 200, 0], [-60, 240, 0], { front: 'post' });
  uprights.sort();
  expect(uprights.between(0, 145).count).toBe(1);
});

it('draws of many that are sorted only those around the screen', () => {
  const uprights = list();
  for (const y of [900, 10, 400, 5000, 20]) uprights.line([0, y, 0], [0, y + 30, 9]);
  expect(uprights.between(300, 500)).toEqual({ first: 0, count: 5 });
  uprights.sort();
  const tops = (from: number, count: number) =>
    Array.from({ length: count }, (_, i) => uprights.list[(from + i) * UPRIGHT_STRIDE + 1]);
  expect(tops(0, 5)).toEqual([10, 20, 400, 900, 5000]);
  // One that begins before it and reaches into it is there too.
  const { first, count } = uprights.between(420, 950);
  expect(tops(first, count)).toEqual([400, 900]);
  const placement = { tileMatrix: () => [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, -1, -1] };
  const view = { cellDev: { w: 1, h: 1 } };
  const grid = { shiftX: 0, shiftY: 0 };
  const targets = { cols: 1, rows: 1 } as unknown as CellTargets;
  drawUprights(uprights, false, gl as unknown as GL, {} as Programs, targets, frame({ placement, view, grid })); // prettier-ignore
  // 30 rows of 12 px, and some more.
  expect(gl.drawArraysInstanced.mock.lastCall!.at(-1)).toBe(3);
  uprights.begin(uprights.tile);
  expect(uprights.between(0, 1)).toEqual({ first: 0, count: 0 });
});

it('tells where it is seen only if it stays there, and leaves the picks bound', () => {
  draw(post(), false);
  expect(gl.drawArraysInstanced).toHaveBeenCalledTimes(1);
  expect(gl.bindFramebuffer).not.toHaveBeenCalled();
  expect(gl.stencilFunc.mock.lastCall![1]).toBe(Marked.stands | Marked.leans);
  vi.clearAllMocks();
  draw(post());
  expect(gl.drawArraysInstanced).toHaveBeenCalledTimes(2);
  expect(gl.bindFramebuffer.mock.calls.map((call: unknown[]) => call[1])).toEqual(['shown buffer', 'ground']); // prettier-ignore
  // Only what the picks show of it, and never while that texture is read too.
  expect(gl.depthFunc.mock.calls.flat()).toEqual(['lequal', 'equal', 'less']);
  expect(vi.mocked(setChangedUniforms).mock.lastCall![1]).toEqual({ u_shown: 'glyphs', u_tells: true }); // prettier-ignore
  expect(gl.disable.mock.calls.flat()).toEqual(['stencil', 'depth']);
});

it('hides whoever goes by under what hangs high, from right above, as a crown does', () => {
  const uprights = new Uprights(PICTURES, false, true);
  uprights.begin(tileAround(NAGA));
  uprights.line([0, 0, 8], [9, 0, 8]);
  draw(uprights, false, { shown: undefined });
  expect(gl.stencilFunc.mock.lastCall![1]).toBe(Marked.stands | Marked.trees);
  draw(uprights);
  expect(gl.stencilFunc.mock.lastCall![1]).toBe(Marked.stands | Marked.leans);
});

it('keeps wires off the names on walls, which it looks up in a copy of the picks', () => {
  const given = () => vi.mocked(setChangedUniforms).mock.calls[0]![1];
  draw(post(), true, { picks: 'picks' });
  expect(given()).toMatchObject({ u_yields: false, u_flat: 'glyphs' });
  expect(copyPicks).not.toHaveBeenCalled();
  vi.clearAllMocks();
  const uprights = post();
  uprights.line([0, 0, 8], [9, 0, 8], { sag: 1 });
  draw(uprights, true, { picks: 'picks' });
  expect(given()).toMatchObject({ u_yields: true, u_flat: 'picks' });
  expect(copyPicks).toHaveBeenCalledTimes(1);
  vi.clearAllMocks();
  // What is drawn anew in every frame is drawn into that copy.
  draw(uprights, false, { picks: 'picks' });
  expect(given()).toMatchObject({ u_yields: false, u_flat: 'glyphs' });
  uprights.begin(uprights.tile);
  expect(uprights.hangs).toBe(false);
});

it('knows every letter and number a name on a wall may have', () => {
  const words = /OF_NAMES\[4\] = uint\[4\]\((.*)\);/.exec(uprightFragment)![1]!.split(', ');
  const known = LETTERS.filter((_, i) => (Number.parseInt(words[i >> 5]!) >>> (i & 31)) & 1);
  expect(known.sort().join('')).toBe('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ');
});

it('is given all that its shaders ask for', () => {
  draw(post());
  const given = Object.keys(vi.mocked(setChangedUniforms).mock.calls[0]![1]);
  const shaders = uprightVertex + uprightFragment;
  for (const name of given) expect(shaders).toContain(name);
});

it('has a piece that is lit in parts say so in one number, a line as a sheet', () => {
  const steps = Array.from({ length: PATTERN.across * PATTERN.down }, (_, i) => i % (PATTERN.steps + 1)); // prettier-ignore
  const lit = patterned(steps);
  // As a card has it still, and apart from how brightly all of a piece is lit.
  expect(Math.fround(lit)).toBe(lit);
  expect(patterned(steps.map(() => 0))).toBe(-PATTERNED);
  expect(patterned(steps.map(() => PATTERN.steps))).toBeGreaterThan(-(2 ** 24));
  const uprights = list();
  const [a, b, c] = [uprights.at([NAGA.lng, NAGA.lat]), [9, 9, 0], [0, 0, 9]] as const;
  uprights.sheet(a, b, c, { front: 'ad', lit });
  uprights.line(a, b, { lit });
  uprights.line(a, b, { lit: 0.5 });
  expect(records(uprights).map((one) => one[11])).toEqual([lit, lit, -0.5]);
});

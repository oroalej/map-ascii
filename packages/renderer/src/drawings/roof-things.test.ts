import { beforeEach, expect, it, vi } from 'vitest';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram } from '../optional-programs';
import { roofSitesFragment } from '../shaders/drawings/roof-things';
import { KINDS, Upright } from '../shaders/drawings/upright';
import type { DrawingFrame } from './frame';
import { drawRoofThings, PARTS, roofModels } from './roof-things';
import { KITS, ROOFTOP } from './roofs';
import type * as UprightModule from './upright';
import { raise } from './upright';

vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn() }));
vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  createTexture: vi.fn(() => 'texture'),
  setChangedUniforms: vi.fn(),
}));
vi.mock('./upright', async (load) => ({
  ...(await load<typeof UprightModule>()),
  raise: vi.fn(),
}));

/** The parts of a thing, as the shader reads them. */
const things = [...Object.keys(ROOFTOP), 'dish'];
function partsOf(name: string) {
  const row = things.indexOf(name) * PARTS * 16;
  return Array.from({ length: PARTS }, (_, i) => roofModels.subarray(row + i * 16, row + i * 16 + 16))
    .filter((part) => part[15] === 1)
    .map((part) => ({ kind: part[3]! % KINDS, from: part[2]!, to: part[2]! + part[6]! + part[10]! })); // prettier-ignore
}

it('has a model for whatever stands on a roof, the top of it in place of what is seen from above', () => {
  expect(roofModels).toHaveLength(things.length * PARTS * 16);
  for (const name of things) {
    const parts = partsOf(name);
    expect(parts.length).toBeGreaterThan(0);
    const stamps = parts.filter(({ kind }) => kind === Upright.stamp);
    expect(stamps).toHaveLength(1);
    // Nothing is higher than that, and what is under it reaches down to the roof.
    for (const { from } of parts) expect(from).toBeLessThanOrEqual(stamps[0]!.from + 0.11);
    if (parts.length > 1) expect(Math.min(...parts.map(({ from }) => from))).toBe(0);
  }
  // A tank stands on four legs and has four sides.
  const tank = partsOf('tank').map(({ kind }) => kind);
  expect(tank.filter((kind) => kind === Upright.line)).toHaveLength(4);
  expect(tank.filter((kind) => kind === Upright.sheet)).toHaveLength(4);
  expect(tank).toHaveLength(9);
  expect(partsOf('aerial').at(-1)!.from).toBeGreaterThan(partsOf('dish').at(-1)!.from);
});

const frame = (over: object = {}) =>
  ({
    shown: 'shown',
    metersPerPx: 0.05,
    box: [7, 12],
    slots: [60, 40],
    base: [0, 0],
    offset: [0, 0],
    view: { cellDev: { w: 3, h: 5 } },
    grid: {},
    scene: {},
    lighting: { u_meterOrigin: [0, 0], u_meterStep: [0.5, 0.5] },
    theme: { map: { tables: { colors: new Float32Array(1024) } }, uniforms: { roofs: new Float32Array(64) } }, // prettier-ignore
    clock: {},
    weather: { rain: 0, wind: null },
    daylight: 1,
    awake: undefined,
    ...over,
  }) as unknown as DrawingFrame;
const targets = { cols: 48, rows: 24, subBase: {} } as unknown as CellTargets;
const viewport = vi.fn();
const known: Record<string, unknown> = { viewport };
const gl = new Proxy({} as GL, {
  get: (_, name: string) => (known[name] ??= /^[A-Z]/.test(name) ? 1 : vi.fn(() => ({}))),
});
const programs = {} as Programs;
const draw = (over?: object) => drawRoofThings(gl, programs, targets, frame(over));
beforeEach(() => vi.clearAllMocks());

it('costs a flat map nothing', () => {
  draw({ shown: undefined });
  expect(optionalProgram).not.toHaveBeenCalled();
  expect(raise).not.toHaveBeenCalled();
});

it('asks at every place of a lattice over the view what stands there', () => {
  vi.mocked(optionalProgram).mockReturnValue({ program: 'things' } as never);
  draw();
  const [, { count, tells }, , , , , given] = vi.mocked(raise).mock.calls[0]!;
  const { u_row: row } = given as { u_row: number };
  const { u_lattice } = vi.mocked(setChangedUniforms).mock.calls[0]![1] as { u_lattice: number[] };
  const apart = u_lattice[2]!;
  // 24 m by 12 m of ground.
  expect(row * apart).toBeGreaterThanOrEqual(24);
  expect(count % (row * PARTS)).toBe(0);
  const rows = count / PARTS / row;
  expect(rows * apart).toBeGreaterThanOrEqual(12);
  // A texel a place, and then the screen's characters again.
  expect(viewport.mock.calls).toEqual([
    [0, 0, row, rows],
    [0, 0, 60, 40],
  ]);
  expect(tells).toBe(true);
});

it('gives the shader that asks all that it needs, or it would find nothing and say nothing', () => {
  vi.mocked(optionalProgram).mockReturnValue({ program: 'things' } as never);
  draw();
  const given = vi.mocked(setChangedUniforms).mock.calls[0]![1];
  const source = roofSitesFragment(KITS, { kinds: 11, aerial: 6, dish: 11 });
  const wanted = [...source.matchAll(/^uniform \w+ (\w+)/gm)].map(([, name]) => name!);
  expect(wanted).toContain('u_meterOrigin');
  expect(wanted.filter((name) => given[name] === undefined && !name.startsWith('u_sub'))).toEqual([]); // prettier-ignore
});

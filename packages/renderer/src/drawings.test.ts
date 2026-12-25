import { beforeEach, expect, it, vi } from 'vitest';
import { drawGround, linkDrawings } from './drawings';
import type { DrawingFrame } from './drawings/frame';
import type { CellTargets, GL } from './gpu';
import type { Programs } from './gpu-context';
import { linking, optionalProgram } from './optional-programs';

vi.mock('./optional-programs', () => ({ optionalProgram: vi.fn(), linking: vi.fn() }));

const gl = {
  createTexture: vi.fn(),
  bindTexture: vi.fn(),
  pixelStorei: vi.fn(),
  texImage2D: vi.fn(),
  texSubImage2D: vi.fn(),
  texParameteri: vi.fn(),
  enable: vi.fn(),
  disable: vi.fn(),
  stencilFunc: vi.fn(),
  stencilOp: vi.fn(),
} as unknown as GL;
const camera = (zoom: number) => ({ lng: 123.19, lat: 13.62, zoom });
/** What is asked for when all but `failed` have linked, or the compiler is at `pending`. */
const asked = (zoom: number, { failed = '', pending = '', streets = true } = {}) => {
  const names: string[] = [];
  let compiling = false;
  vi.mocked(linking).mockImplementation(() => compiling);
  vi.mocked(optionalProgram).mockImplementation((_gl, _programs, name) => {
    names.push(name);
    compiling ||= name === pending;
    return name === failed || compiling ? undefined : ({} as never);
  });
  linkDrawings(gl, {} as Programs, camera(zoom), streets);
  return names;
};
beforeEach(() => vi.clearAllMocks());

it('asks for the streets, the trees, the roofs and whoever moves, in that order', () => {
  const all = ['road-strips', 'ascii-ground', 'ink-trees', 'trees', 'ascii-roofs', 'agents'];
  expect(asked(20)).toEqual([
    ...all,
    'glide',
    'ascii-clouds',
    'shade',
    'ascii-walls',
    'ascii-marks',
    'ink-beds',
  ]);
  // From afar, or for a tier without the streets' strips, only what is drawn there.
  expect(asked(17)).toEqual(['ascii-lines', 'ink-trees', 'trees', 'ascii-roofs']);
  expect(asked(20, { streets: false })[0]).toBe('ink-trees');
});

it('waits for the one that compiles, but not for one that failed', () => {
  expect(asked(20, { pending: 'ascii-ground' })).toEqual(['road-strips', 'ascii-ground']);
  expect(asked(20, { failed: 'ascii-ground' })).toHaveLength(12);
});

it('lays the fog over what grows in the fields, and under roofs and all that stands', () => {
  const names: string[] = [];
  vi.mocked(optionalProgram).mockImplementation((_gl, _programs, name) => {
    names.push(name);
    return undefined;
  });
  const drawn = (fog: number) => {
    names.length = 0;
    const weather = { rain: 0, wind: null, fog };
    const frame = { view: { camera: camera(19) }, box: [7, 12], metersPerPx: 0.1, weather, crowned: true }; // prettier-ignore
    const programs = { roads: {} } as unknown as Programs;
    drawGround(gl, programs, {} as CellTargets, frame as unknown as DrawingFrame);
    return [...names];
  };
  const [below, above] = [
    ['ascii-ground', 'ink-beds'],
    ['ascii-roofs', 'ascii-marks'],
  ];
  expect(drawn(0.6)).toEqual([...below, 'ascii-fog', ...above]);
  expect(drawn(0)).toEqual([...below, ...above]);
});

it('lays the low sun’s light over all of it once the trees are there', () => {
  const names: string[] = [];
  vi.mocked(optionalProgram).mockImplementation((_gl, _programs, name) => {
    names.push(name);
    return undefined;
  });
  const drawn = (altitude: number) => {
    names.length = 0;
    const [weather, sunAt] = [
      { rain: 0, wind: null },
      { azimuth: 245, altitude },
    ];
    const frame = { view: { camera: camera(19) }, box: [7, 12], metersPerPx: 0.1, weather, crowned: true, sunAt }; // prettier-ignore
    const programs = { roads: {} } as unknown as Programs;
    drawGround(gl, programs, {} as CellTargets, frame as unknown as DrawingFrame);
    return [...names];
  };
  const day = drawn(50);
  expect(day).not.toContain('ascii-gold');
  // Also when the sun has just set.
  for (const altitude of [3, -1]) expect(drawn(altitude)).toEqual([...day, 'ascii-gold']);
});

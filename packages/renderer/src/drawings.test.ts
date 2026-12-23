import { beforeEach, expect, it, vi } from 'vitest';
import { linkDrawings } from './drawings';
import type { GL } from './gpu';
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
  expect(asked(20)).toEqual([...all, 'ascii-walls', 'ascii-marks', 'ink-beds', 'ink-leaves']);
  // From afar, or for a tier without the streets' strips, only what is drawn there.
  expect(asked(17)).toEqual(['ascii-lines', 'ink-trees', 'trees', 'ascii-roofs']);
  expect(asked(20, { streets: false })[0]).toBe('ink-trees');
});

it('waits for the one that compiles, but not for one that failed', () => {
  expect(asked(20, { pending: 'ascii-ground' })).toEqual(['road-strips', 'ascii-ground']);
  expect(asked(20, { failed: 'ascii-ground' })).toHaveLength(10);
});

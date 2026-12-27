import { beforeEach, expect, it, vi } from 'vitest';
import { drawGround, drawMoving, linkDrawings } from './drawings';
import type { DrawingFrame } from './drawings/frame';
import type { CellTargets, GL } from './gpu';
import type { Programs } from './gpu-context';
import { compilerFull, optionalProgram } from './optional-programs';
import type { Tilt } from './tilt';

vi.mock('./optional-programs', () => ({
  optionalProgram: vi.fn(),
  laterProgram: vi.fn(),
  compilerFull: vi.fn(),
}));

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
const asked = (zoom: number, { failed = '', pending = '', streets = true, foul = false } = {}) => {
  const names: string[] = [];
  let compiling = false;
  vi.mocked(compilerFull).mockImplementation(() => compiling);
  vi.mocked(optionalProgram).mockImplementation((_gl, _programs, name) => {
    names.push(name);
    compiling ||= name === pending;
    return name === failed || compiling ? undefined : ({} as never);
  });
  linkDrawings(gl, { foul } as Programs, camera(zoom), streets);
  return names;
};
const LEANING = ['ascii-tilt', 'ascii-leans', 'ascii-roofs-tilted', 'ascii-walls-tilted', 'ascii-facades', 'ascii-uprights']; // prettier-ignore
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
    'ascii-handover',
  ]);
  // From afar, or for a tier without the streets' strips, only what is drawn there.
  expect(asked(17)).toEqual(['ascii-lines', 'ascii-blocks', 'ink-trees', 'trees', 'ascii-roofs', 'ascii-handover']); // prettier-ignore
  // Farther still no tree has a drawing of its own.
  expect(asked(15)).toEqual(['ascii-lines', 'ascii-blocks', 'ascii-roofs', 'ascii-handover']);
  expect(asked(20, { streets: false })[0]).toBe('ink-trees');
});

it('asks for the whole ground right after the fair one while there is weather', () => {
  expect(asked(20, { foul: true }).slice(0, 4)).toEqual(['road-strips', 'ascii-ground', 'ascii-ground-weather', 'ink-trees']); // prettier-ignore
});

it('waits for the one that compiles, but not for one that failed', () => {
  expect(asked(20, { pending: 'ascii-ground' })).toEqual(['road-strips', 'ascii-ground']);
  expect(asked(20, { failed: 'ascii-ground' })).toHaveLength(13);
});

it('leans nothing until all that takes has linked, and asks for none of it while the map is flat', () => {
  const drawn = (tilt?: Tilt, linked: readonly string[] = []) => {
    const names: string[] = [];
    vi.mocked(optionalProgram).mockImplementation((_gl, _programs, name) => {
      names.push(name);
      return linked.includes(name) ? ({} as never) : undefined;
    });
    const frame = { view: { camera: camera(20) }, box: [7, 12], metersPerPx: 0.07, weather: { rain: 0, wind: null }, crowned: true, tilt }; // prettier-ignore
    drawGround(gl, {} as Programs, {} as CellTargets, frame as unknown as DrawingFrame);
    return names;
  };
  const tilt = { middle: [700, 450], each: 0.01 } as const;
  expect(drawn().filter((name) => name.includes('tilt'))).toEqual([]);
  for (const linked of LEANING.map((_, i) => LEANING.slice(0, i))) {
    const names = drawn(tilt, linked);
    expect(names.slice(0, linked.length + 1)).toEqual(LEANING.slice(0, linked.length + 1));
    // The roofs are drawn as they are without.
    expect(names).toContain('ascii-roofs');
  }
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
    const frame = { view: { camera: camera(19) }, box: [7, 12], metersPerPx: 0.1, weather, crowned: true, scene: {} }; // prettier-ignore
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

it('asks for the headlights after whoever moves, and only while one shines', () => {
  const asks = (over: object) => {
    const names: string[] = [];
    vi.mocked(optionalProgram).mockImplementation((_gl, _programs, name) => {
      names.push(name);
      return undefined;
    });
    const agents = [{ kind: 'vehicle', vehicle: 'car', lng: 0, lat: 0, flap: 0 }];
    const frame = {
      agents,
      beams: true,
      view: { camera: camera(19), cellDev: { w: 8, h: 8 }, width: 800, height: 400 },
      grid: { shiftX: 0, shiftY: 0 },
      placement: { toCell: () => [9, 9] },
      metersPerPx: 0.125,
      daylight: 0,
      weather: { rain: 0, wind: null },
      ...over,
    };
    drawMoving(gl, {} as Programs, {} as CellTargets, frame as unknown as DrawingFrame);
    return names;
  };
  expect(asks({})).toEqual(['agents', 'headlights', 'headlit']);
  expect(asks({ daylight: 1 })).toEqual(['agents']);
  expect(asks({ agents: [] })).toEqual(['agents']);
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
    const frame = { view: { camera: camera(19) }, box: [7, 12], metersPerPx: 0.1, weather, crowned: true, sunAt, scene: {} }; // prettier-ignore
    const programs = { roads: {} } as unknown as Programs;
    drawGround(gl, programs, {} as CellTargets, frame as unknown as DrawingFrame);
    return [...names];
  };
  const day = drawn(50);
  expect(day).not.toContain('ascii-gold');
  // By day the ground has a light of its own, below all that stands.
  expect(day.indexOf('ascii-sunshine')).toBeLessThan(day.indexOf('ascii-roofs'));
  const low = day.filter((name) => name !== 'ascii-sunshine');
  // Also when the sun has just set.
  for (const altitude of [3, -1]) expect(drawn(altitude)).toEqual([...low, 'ascii-gold']);
});

// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAtlas, type Atlas } from './index';
import type * as GpuModule from './gpu';
import type * as PassesModule from './passes';
import type * as SceneModule from './scene';
import type * as FolkloreModule from './folklore-pass';
import type * as PacingModule from './pacing';
import { LifeBuilder } from './life/geometry';
import type { LoadedTile } from './tile-cache';
import { cellPass, glyphPass, streetTextPass } from './passes';
import { fireworksPass } from './fireworks-pass';
import { asciiPass } from './ascii';
import { createMorphSnapshot, morphPass, releaseMorph } from './morph';
import {
  bloomCompositePass,
  bloomExtractPass,
  bloomStrength,
  createBloomTarget,
  releaseBloom,
} from './bloom';
import { late, loadLate } from './late-loader';
import type * as Loader from './late-loader';
import { fixturePass } from './fixture-pass';
import * as Hosts from './life/host';

const fixture = vi.hoisted(() => ({
  view: undefined as LoadedTile | undefined,
  region: undefined as LoadedTile | undefined,
  arrive: () => {},
  url: '',
  /** What `programs.boot.poll` answers in turn; empty means no boot shaders at all. */
  bootStages: [] as string[],
  drewTiles: vi.fn(),
  /** Whether the morph program has linked, and what the pass answers. */
  morphProgram: undefined as object | undefined,
  morphRunning: true,
  bloomStrength: 0,
  /** A pass went without its program, and whether anything still compiles. */
  programs: undefined as { waiting?: boolean } | undefined,
  linking: false,
  createMapGlyphs: vi.fn(() => ({ cellDev: { w: 10, h: 18 }, atlas: { index: () => 0 } })),
}));
vi.mock('./optional-programs', () => ({
  optionalProgram: () => fixture.morphProgram,
  linking: () => fixture.linking,
  compilerMoved: () => !fixture.linking,
  linkLater: () => false,
}));
vi.mock('./bloom', () => ({
  bloomStrength: vi.fn(() => fixture.bloomStrength),
  bloomPrograms: () => fixture.morphProgram && { extract: {}, blur: {}, add: {} },
  createBloomTarget: vi.fn(() => ({ cols: 0, rows: 0, lit: { framebuffer: 'lit' }, blurred: {} })),
  releaseBloom: vi.fn(),
  bloomExtractPass: vi.fn(),
  bloomCompositePass: vi.fn(),
  sparkViewport: () => [0, 0, 1, 1],
}));
// All of it but the shaders.
vi.mock('./late', async () => ({
  ...(await import('./bloom')),
  ...(await import('./fixture-pass')),
  ...(await import('./life/fixtures')),
  ...(await import('./life/seasonal')),
  ...(await import('./life/seasonal-candles')),
  ...(await import('./life/seasonal-installations')),
  ...(await import('./life/utilities')),
}));
vi.mock('./late-loader', async (load) => {
  const loader = await load<typeof Loader>();
  return { ...loader, late: vi.fn(loader.late) };
});
vi.mock('./morph', () => ({
  morphFragment: '',
  createMorphSnapshot: vi.fn(() => ({ framebuffer: 'snapshot fbo' })),
  morphPass: vi.fn(() => fixture.morphRunning),
  releaseMorph: vi.fn(),
}));
vi.mock('./gpu-context', () => ({
  createPrograms: () => {
    const programs: { streetText: { count: number }; boot?: object; waiting?: boolean } = {
      streetText: { count: 0 },
    };
    if (fixture.bootStages.length > 0)
      programs.boot = {
        poll: () => fixture.bootStages.shift(),
        commit: () => {
          programs.boot = undefined;
        },
        drewTiles: fixture.drewTiles,
      };
    fixture.programs = programs;
    return programs;
  },
  deletePrograms: vi.fn(),
  focusLinked: () => true,
  createMapGlyphs: fixture.createMapGlyphs,
  createLabelGlyphs: () => ({ cellDev: { w: 10, h: 18 }, atlas: { index: () => 0 } }),
  deleteMapGlyphs: vi.fn(),
  deleteLabelGlyphs: vi.fn(),
}));
// The scene keeps its size and views; only its texture and the characters need a GPU.
vi.mock('./scene', async (load) => {
  const actual = await load<typeof SceneModule>();
  return {
    ...actual,
    sceneTarget: (_gl: unknown, _programs: unknown, view: { width: number; height: number }) => ({
      width: Math.ceil(view.width / actual.SCENE),
      height: Math.ceil(view.height / actual.SCENE),
      texture: 'scene',
      framebuffer: 'scene fbo',
    }),
  };
});
vi.mock('./ascii', async (load) => ({ ...(await load<object>()), asciiPass: vi.fn() }));
vi.mock('./gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  createCellTargets: (
    _gl: unknown,
    cols: number,
    rows: number,
    labelCols: number,
    labelRows: number,
  ) => ({ cols, rows, labelCols, labelRows }),
  deleteCellTargets: vi.fn(),
  uploadEffectClocks: vi.fn(),
}));
vi.mock('./fixture-pass', () => ({
  fixturePass: vi.fn(() => ({ streetlights: false, trafficSignals: false, utilities: false })),
}));
vi.mock('./passes', async (load) => ({
  ...(await load<typeof PassesModule>()),
  cellPass: vi.fn(),
  crownPass: vi.fn(),
  selectPass: vi.fn(),
  glyphPass: vi.fn(),
  streetTextPass: vi.fn(),
  overlayPass: vi.fn(() => []),
  lifePass: vi.fn(() => 0),
  effectClockPass: vi.fn(),
  lifeRaster: vi.fn(() => null),
  lightPass: vi.fn(),
}));
vi.mock('./fireworks-pass', () => ({ fireworksPass: vi.fn() }));
vi.mock('./folklore-pass', async (load) => ({
  ...(await load<typeof FolkloreModule>()),
  folklorePass: vi.fn(),
}));
vi.mock('./tile-cache', () => ({
  TileCache: class {
    source = {
      indexOf: () => 0,
      featureById: () => undefined,
      pendingCount: 0,
      decodeMsAverage: 0,
      setFireworksActive() {},
      setHistory() {},
    };
    size = 0;
    constructor(_gl: unknown, url: string, arrive: () => void) {
      fixture.url = url;
      fixture.arrive = arrive;
    }
    tilesToDraw() {
      return fixture.view ? [{ z: 16, x: 32768, y: 32768 }] : [];
    }
    regionTilesForView() {
      return fixture.region ? [{ z: 11, x: 1024, y: 1024 }] : [];
    }
    get(tile: { z: number }) {
      return tile.z === 11 ? fixture.region : fixture.view;
    }
    residentialSitesFor() {
      return [];
    }
    prepare() {
      return true;
    }
    setEra() {}
    suspend() {
      fixture.view = fixture.region = undefined;
    }
    resume() {}
    destroy() {}
  },
}));
vi.mock('./readback', () => ({
  MAX_PENDING_READS: 9,
  Readback: class {
    size = 0;
    poll() {}
    reset() {}
    request() {}
  },
}));
vi.mock('./picking', () => ({
  MAX_HIGHLIGHT: 64,
  Picker: class {
    issue() {}
    hover() {}
    cancelHover() {}
  },
}));
vi.mock('./input', () => ({ attachInput: () => () => {} }));
vi.mock('./pacing', async (load) => ({
  ...(await load<typeof PacingModule>()),
  watchVisibility: () => ({ watched: () => true, detach() {} }),
}));

let atlas: Atlas, canvas: HTMLCanvasElement, time: number;
let nextId = 0;
const turns = new Map<number, FrameRequestCallback>();
const draw = (at: number) => {
  time = at;
  const queued = [...turns.values()];
  turns.clear();
  queued.forEach((callback) => callback(at));
};
const tile = () =>
  ({
    mesh: { crowns: { count: 0 } },
    labels: [],
    life: new LifeBuilder().finish(),
  }) as unknown as LoadedTile;
beforeAll(loadLate);
beforeEach(() => {
  vi.clearAllMocks();
  fixture.view = fixture.region = undefined;
  fixture.bootStages = [];
  fixture.morphProgram = undefined;
  fixture.morphRunning = true;
  fixture.bloomStrength = 0;
  fixture.linking = false;
  time = 0;
  turns.clear();
  vi.spyOn(performance, 'now').mockImplementation(() => time);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    turns.set(++nextId, callback);
    return nextId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => turns.delete(id));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  canvas = document.createElement('canvas');
  Object.defineProperties(canvas, { clientWidth: { value: 400 }, clientHeight: { value: 300 } });
  vi.spyOn(canvas, 'getContext').mockReturnValue({
    getExtension: () => null,
    isContextLost: () => false,
  } as unknown as WebGL2RenderingContext);
  atlas = createAtlas(canvas, {
    tilesUrl: '/tiles/fixture.pmtiles?existing=yes',
    tilesVersion: '1234abcd',
    bounds: [-1, -1, 1, 1],
    initialCamera: { lng: 0, lat: 0, zoom: 18 },
    year: 2026,
    life: { enabled: false },
  });
});
afterEach(() => {
  atlas.destroy();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each(['view', 'region'] as const)(
  'becomes ready only after a completed %s canvas frame, once per context',
  (layer) => {
    const ready = vi.fn(() => {
      expect(glyphPass).toHaveBeenCalled();
      expect(streetTextPass).toHaveBeenCalled();
      expect(atlas.getStats().readyMs).not.toBeNull();
    });
    const mark = vi.fn();
    vi.stubGlobal('performance', { now: () => time, mark });
    atlas.on('ready', ready);
    draw(100);
    expect(ready).not.toHaveBeenCalled();
    expect(atlas.getStats().readyMs).toBeNull();
    fixture[layer] = tile();
    fixture.arrive();
    draw(200);
    expect(ready).toHaveBeenCalledExactlyOnceWith({ firstTileFrame: 200 });
    expect(mark.mock.calls.filter(([name]) => name === 'atlas:ready')).toHaveLength(1);
    expect(atlas.getStats().detailReadyMs).toBe(200);
    draw(300);
    expect(ready).toHaveBeenCalledTimes(1);
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    expect(atlas.getStats().readyMs).toBeNull();
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    draw(400);
    expect(ready).toHaveBeenCalledTimes(1);
    fixture[layer] = tile();
    fixture.arrive();
    draw(500);
    expect(ready).toHaveBeenCalledTimes(2);
    expect(cellPass).toHaveBeenCalled();
  },
);
it('knows its view before the first frame, which a background tab holds back', () => {
  const [west, south, east, north] = atlas.getSurroundings().bounds;
  expect(east).toBeGreaterThan(0);
  expect(west).toBeCloseTo(-east);
  expect((east - west) / (north - south)).toBeCloseTo(400 / 300, 1);
  atlas.flyTo({ lng: 0.01, zoom: 19 });
  draw(100);
  draw(10_000);
  expect(atlas.getCamera().lng).toBeCloseTo(0.01);
  expect(atlas.getCamera().zoom).toBeCloseTo(19);
});
it('draws boot frames while the full shaders compile, and marks each readiness once', () => {
  atlas.destroy();
  vi.clearAllMocks();
  fixture.bootStages = ['wait', 'grace', 'boot', 'boot', 'full'];
  atlas = createAtlas(canvas, {
    tilesUrl: '/fixture.pmtiles',
    bounds: [-1, -1, 1, 1],
    initialCamera: { lng: 0, lat: 0, zoom: 18 },
    year: 2026,
    life: { enabled: false },
  });
  const ready = vi.fn();
  const detail = vi.fn();
  atlas.on('ready', ready);
  atlas.on('detailready', detail);
  fixture.view = tile();
  fixture.arrive();
  // Nothing has linked: nothing draws.
  draw(100);
  expect(cellPass).not.toHaveBeenCalled();
  expect(glyphPass).not.toHaveBeenCalled();
  // The grace: tiles reach the cells, the screen holds.
  draw(200);
  expect(cellPass).toHaveBeenCalled();
  expect(glyphPass).not.toHaveBeenCalled();
  expect(ready).not.toHaveBeenCalled();
  // Boot: the map shows, without anything that needs a full program.
  draw(300);
  expect(glyphPass).toHaveBeenCalled();
  expect(fireworksPass).not.toHaveBeenCalled();
  expect(ready).toHaveBeenCalledExactlyOnceWith({ firstTileFrame: 300 });
  expect(fixture.drewTiles).toHaveBeenCalled();
  expect(detail).not.toHaveBeenCalled();
  expect(atlas.getStats().detailReadyMs).toBeNull();
  draw(400);
  expect(detail).not.toHaveBeenCalled();
  // The swap draws at once, whatever the frame pacing wants.
  vi.mocked(glyphPass).mockClear();
  draw(500);
  expect(glyphPass).toHaveBeenCalledOnce();
  expect(fireworksPass).toHaveBeenCalled();
  expect(ready).toHaveBeenCalledOnce();
  expect(detail).toHaveBeenCalledExactlyOnceWith({ firstDetailFrame: 500 });
  expect(atlas.getStats()).toMatchObject({ readyMs: 300, detailReadyMs: 500 });
});
it('has what stands along the streets in the first frame of the full shaders, though the cells were drawn before', () => {
  atlas.destroy();
  fixture.bootStages = ['grace', 'boot', 'full'];
  atlas = createAtlas(canvas, {
    tilesUrl: '/fixture.pmtiles',
    bounds: [-1, -1, 1, 1],
    initialCamera: { lng: 0, lat: 0, zoom: 18 },
    year: 2026,
    life: { enabled: false },
  });
  const life = new LifeBuilder();
  life.flagpole({ x: 100, y: 100 }, 1);
  fixture.view = { ...tile(), life: life.finish() };
  fixture.arrive();
  // What makes and packs them is still on its way (late.ts), and the boot shaders draw none.
  vi.mocked(late).mockReturnValue(undefined);
  const heard = vi.fn();
  atlas.on('fixtureschange', heard);
  draw(100);
  draw(200);
  expect(cellPass).toHaveBeenCalledOnce();
  expect(fixturePass).not.toHaveBeenCalled();
  // The legend names none of them either.
  expect(heard).toHaveBeenCalledExactlyOnceWith({
    streetlights: false,
    trafficSignals: false,
    utilities: false,
  });
  vi.mocked(late).mockReset();
  draw(300);
  expect(vi.mocked(fixturePass).mock.lastCall![5]).toMatchObject([{ kind: 'flagpole' }]);
});
it('draws again once the program a pass went without has linked, with nothing else moving', () => {
  atlas.destroy();
  atlas = createAtlas(canvas, {
    tilesUrl: '/fixture.pmtiles',
    bounds: [-1, -1, 1, 1],
    initialCamera: { lng: 0, lat: 0, zoom: 18 },
    year: 2026,
    life: { enabled: false },
    reducedMotion: true,
  });
  fixture.view = tile();
  fixture.arrive();
  draw(100);
  fixture.programs!.waiting = fixture.linking = true;
  vi.mocked(glyphPass).mockClear();
  draw(5000);
  expect(glyphPass).not.toHaveBeenCalled();
  fixture.linking = false;
  draw(5016);
  expect(glyphPass).toHaveBeenCalledOnce();
  draw(9000);
  expect(glyphPass).toHaveBeenCalledOnce();
});
it('draws every pass into the scene, then prints the characters and the names', () => {
  fixture.morphProgram = { program: {} };
  fixture.bloomStrength = 0.8;
  fixture.view = tile();
  fixture.arrive();
  draw(100);

  const [, , scene, , { view }] = vi.mocked(asciiPass).mock.calls[0]!;
  const { width, height, frame } = view;
  // The characters go to the canvas itself, at its own size.
  expect(frame).toBeUndefined();
  const inScene = { framebuffer: scene.framebuffer, width: scene.width, height: scene.height };
  const glyphs = vi.mocked(glyphPass).mock.calls[0]![5];
  expect(glyphs).toMatchObject({ width, height, frame: inScene });
  expect(vi.mocked(fireworksPass).mock.calls[0]![3]).toBe(glyphs);
  const glow = vi.mocked(bloomCompositePass).mock.calls[0]![4];
  expect(glow).toMatchObject({ width: scene.width, height: scene.height, frame: inScene });

  const at = (pass: unknown) => vi.mocked(pass as () => void).mock.invocationCallOrder[0]!;
  expect(at(bloomCompositePass)).toBeLessThan(at(asciiPass));
  expect(at(asciiPass)).toBeLessThan(at(streetTextPass));
  expect(vi.mocked(streetTextPass).mock.calls[0]![4]).toBe(view);
});
describe('the halo', () => {
  const start = (options: { quality?: 'low'; theme?: 'light' } = {}) => {
    atlas.destroy();
    vi.clearAllMocks();
    fixture.morphProgram = { program: {} };
    atlas = createAtlas(canvas, {
      tilesUrl: '/fixture.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lng: 0, lat: 0, zoom: 18 },
      year: 2026,
      life: { enabled: false },
      ...options,
    });
    fixture.view = tile();
    fixture.arrive();
  };

  it('draws the lights, lets fireworks add their sparks, then adds it to the scene', () => {
    fixture.bloomStrength = 0.8;
    start();
    draw(100);
    expect(createBloomTarget).toHaveBeenCalledOnce();
    const extract = vi.mocked(bloomExtractPass).mock.invocationCallOrder[0]!;
    const fireworks = vi.mocked(fireworksPass).mock.invocationCallOrder[0]!;
    const composite = vi.mocked(bloomCompositePass).mock.invocationCallOrder[0]!;
    const text = vi.mocked(streetTextPass).mock.invocationCallOrder[0]!;
    expect(extract).toBeLessThan(fireworks);
    expect(fireworks).toBeLessThan(composite);
    expect(composite).toBeLessThan(text);
    expect(vi.mocked(fireworksPass).mock.calls[0]![12]).toEqual({
      framebuffer: 'lit',
      viewport: [0, 0, 1, 1],
      rows: 0,
    });
    expect(vi.mocked(bloomCompositePass).mock.calls[0]![6]).toBe(0.8);
  });

  it('allocates nothing by day, and releases its target when day comes', () => {
    start();
    draw(100);
    expect(createBloomTarget).not.toHaveBeenCalled();
    expect(bloomExtractPass).not.toHaveBeenCalled();
    expect(vi.mocked(fireworksPass).mock.calls[0]![12]).toBeUndefined();
    fixture.bloomStrength = 0.8;
    atlas.setCamera({ zoom: 18.1 });
    draw(200);
    expect(createBloomTarget).toHaveBeenCalledOnce();
    fixture.bloomStrength = 0;
    atlas.setCamera({ zoom: 18.2 });
    draw(300);
    expect(releaseBloom).toHaveBeenCalledOnce();
  });

  it('stays off on the lower tiers and the light theme', () => {
    fixture.bloomStrength = 0.8;
    for (const options of [{ quality: 'low' as const }, { theme: 'light' as const }]) {
      start(options);
      draw(100);
      expect(bloomStrength).not.toHaveBeenCalled();
      expect(createBloomTarget).not.toHaveBeenCalled();
    }
  });

  it('waits for the full shaders', () => {
    fixture.bloomStrength = 0.8;
    fixture.bootStages = ['boot'];
    start();
    draw(100);
    expect(bloomExtractPass).not.toHaveBeenCalled();
  });
});
describe('the dissolve', () => {
  const start = (zoom: number, options: { reducedMotion?: boolean; quality?: 'low' } = {}) => {
    atlas.destroy();
    vi.clearAllMocks();
    fixture.morphProgram = { program: {} };
    atlas = createAtlas(canvas, {
      tilesUrl: '/fixture.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lng: 0, lat: 0, zoom },
      year: 2026,
      life: { enabled: false },
      ...options,
    });
    fixture.view = tile();
    fixture.arrive();
    draw(100);
    expect(glyphPass).toHaveBeenCalled();
    vi.mocked(glyphPass).mockClear();
  };

  it('keeps the last frame when a step is crossed, and runs until it has gone', () => {
    start(16.4);
    atlas.setCamera({ zoom: 16.7 });
    draw(200);
    expect(createMorphSnapshot).toHaveBeenCalledOnce();
    const passes = vi.mocked(glyphPass).mock.calls;
    expect(passes).toHaveLength(2);
    // The old frame first, into the snapshot without labels; then the new one.
    expect(passes[0]![22]).toBe('snapshot fbo');
    expect(passes[1]![22]).toBeUndefined();
    expect(morphPass).toHaveBeenCalledOnce();
    // Still running: the next display frame draws without input.
    vi.mocked(glyphPass).mockClear();
    draw(210);
    expect(glyphPass).toHaveBeenCalledOnce();
    fixture.morphRunning = false;
    draw(220);
    expect(releaseMorph).toHaveBeenCalledOnce();
    expect(createMorphSnapshot).toHaveBeenCalledOnce();
  });

  it('gets out of the way of a resize at the same moment', () => {
    let resized = () => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    start(16.4);
    atlas.setCamera({ zoom: 16.7 });
    resized();
    draw(200);
    expect(createMorphSnapshot).not.toHaveBeenCalled();
  });

  it('stays out of a move that keeps the same cell size', () => {
    start(18);
    atlas.setCamera({ zoom: 18.5 });
    draw(200);
    expect(createMorphSnapshot).not.toHaveBeenCalled();
    expect(morphPass).not.toHaveBeenCalled();
  });

  it('never runs with reduced motion or on the lowest quality', () => {
    for (const options of [{ reducedMotion: true }, { quality: 'low' as const }]) {
      start(16.4, options);
      atlas.setCamera({ zoom: 16.7 });
      draw(200);
      expect(createMorphSnapshot).not.toHaveBeenCalled();
    }
  });

  it('crosses plainly until its program has linked', () => {
    start(16.4);
    fixture.morphProgram = undefined;
    atlas.setCamera({ zoom: 16.7 });
    draw(200);
    expect(createMorphSnapshot).not.toHaveBeenCalled();
    expect(glyphPass).toHaveBeenCalledOnce();
  });

  it('dissolves from the last boot frame at the swap', () => {
    atlas.destroy();
    vi.clearAllMocks();
    fixture.morphProgram = { program: {} };
    fixture.bootStages = ['boot', 'full'];
    atlas = createAtlas(canvas, {
      tilesUrl: '/fixture.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lng: 0, lat: 0, zoom: 18 },
      year: 2026,
      life: { enabled: false },
    });
    fixture.view = tile();
    fixture.arrive();
    draw(100);
    expect(createMorphSnapshot).not.toHaveBeenCalled();
    draw(200);
    expect(createMorphSnapshot).toHaveBeenCalledOnce();
    expect(morphPass).toHaveBeenCalledOnce();
  });

  it('builds the next step ahead of a crossing, only when near it', () => {
    vi.stubGlobal('requestIdleCallback', (callback: () => void) => callback());
    start(18);
    fixture.createMapGlyphs.mockClear();
    draw(200);
    expect(fixture.createMapGlyphs).not.toHaveBeenCalled();
    start(16.3);
    // The near step, then the one past the edge at 16.5.
    expect(fixture.createMapGlyphs).toHaveBeenCalledTimes(2);
    draw(200);
    expect(fixture.createMapGlyphs).toHaveBeenCalledTimes(2);
  });
});
it('preserves query parameters while forwarding the pinned URL', () => {
  const url = new URL(fixture.url);
  expect(url.searchParams.get('existing')).toBe('yes');
  expect(url.searchParams.get('v')).toBe('1234abcd');
});
it('works without performance.mark and cannot emit after destruction', () => {
  vi.stubGlobal('performance', { now: () => time });
  fixture.view = tile();
  fixture.arrive();
  draw(100);
  expect(atlas.getStats().readyMs).toBe(100);
  const ready = vi.fn();
  atlas.on('ready', ready);
  atlas.destroy();
  draw(200);
  expect(ready).not.toHaveBeenCalled();
});

describe('what Life is told of the day', () => {
  const told = vi.fn<Hosts.LifeHost['request']>(() => true);
  /** The map at a moment, 600 ms after it has opened, with a Life that never answers. */
  const open = async (more: Partial<Parameters<typeof createAtlas>[1]> = {}) => {
    atlas.destroy();
    const host = new Proxy({}, { get: (_, name) => (name === 'request' ? told : () => {}) });
    vi.spyOn(Hosts, 'createInlineHostLazy').mockReturnValue(host as Hosts.LifeHost);
    atlas = createAtlas(canvas, {
      tilesUrl: '/fixture.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lng: 0, lat: 0, zoom: 18 },
      year: 2026,
      life: { time: 720 },
      stepPace: false,
      timezone: 'Asia/Manila',
      ...more,
    });
    fixture.view = tile();
    fixture.arrive();
    for (const t of [100, 200, 300]) draw(t);
    await vi.dynamicImportSettled();
    for (const t of [400, 500, 600]) draw(t);
  };
  const weather = () => told.mock.lastCall![0].step.weather!;
  const at = (ms: number) => {
    draw(ms);
    return weather().ahead;
  };
  const showYears = (...years: number[]) => {
    const stop = (year: number) => ({ year, title: '', note: '', sources: [] });
    const none = { moments: [], keep: [], features: [], settlements: [], firstSeen: {} };
    atlas.setHistory({ ...none, stops: years.map(stop), mapFrom: 2016 });
  };

  it('is that only at the last stop of the timeline, which is today’s city', async () => {
    await open({ life: { time: 720, month: 3 }, now: () => new Date('2026-12-24T04:00:00Z') });
    const years = [1950, 2016, 2020, 2026];
    showYears(...years);
    const known = years.map((year, i) => {
      atlas.setYear(year);
      for (const t of [0, 100]) draw(1000 * (i + 1) + t);
      return [weather().today, weather().ahead];
    });
    const none = [undefined, undefined];
    expect(known).toEqual([none, none, none, [20_811, 90]]);
  });

  it('is so many months ahead for the next of a name to come, 30 days each, from the first', async () => {
    const months = Array.from({ length: 12 }, (_, i) => i + 1);
    for (const [now, first] of [
      ['2026-12-24T04:00:00Z', 1],
      // The 31st of January in the city, and the first of February.
      ['2027-01-30T17:00:00Z', 2],
      ['2027-01-31T17:00:00Z', 3],
    ] as const)
      for (const month of months) {
        await open({ life: { time: 720, month }, now: () => new Date(now) });
        const far = (month - first + 12) % 12;
        // It is there from the first step on, for whoever opens the map so.
        const all = new Set(told.mock.calls.map(([{ step }]) => step.weather!.ahead));
        expect([...all], `${now} ${month}`).toEqual([far === 11 ? undefined : 30 * (far + 1)]);
        told.mockClear();
      }
  });

  it('goes by as the month is picked, to another one and back, and there at once with less motion', async () => {
    await open({ now: () => new Date('2026-12-24T04:00:00Z') });
    expect(at(1000)).toBeUndefined();
    const { today } = weather();
    /** What it is told on the way, every 16 ms, for 2 s. */
    const way = (month: number | undefined, from: number) => {
      atlas.setLife({ ...atlas.getLife(), month });
      const days = Array.from({ length: 125 }, (_, i) => at(from + i * 16) ?? 0);
      expect(weather().today).toBe(today);
      return days;
    };
    const there = way(3, 1016);
    expect(there).toEqual([...there].sort((a, b) => a - b));
    expect(there.every(Number.isInteger)).toBe(true);
    expect([there[0], there[50], there.at(-1)]).toEqual([0, 45, 90]);
    expect(there.indexOf(90) * 16).toBeGreaterThan(1400);
    expect(there.indexOf(90) * 16).toBeLessThan(1600);
    const on = way(1, 4000);
    expect(on).toEqual([...on].sort((a, b) => b - a));
    expect([on[0], on.at(-1)]).toEqual([90, 30]);
    // Another is picked halfway: from there it turns round.
    atlas.setLife({ month: 11 });
    for (let t = 6000; t <= 6800; t += 16) at(t);
    const half = at(6800)!;
    expect(half).toBeGreaterThan(150);
    expect(half).toBeLessThan(210);
    const back = way(undefined, 6816);
    expect(Math.abs(back[0]! - half)).toBeLessThan(8);
    expect(back).toEqual([...back].sort((a, b) => b - a));
    expect(back.at(-1)).toBe(0);
    expect(weather()).not.toHaveProperty('ahead');
    // With less motion nobody is about; with more of it again all of it is there.
    atlas.setReducedMotion(true);
    atlas.setLife({ month: 6 });
    draw(9000);
    atlas.setReducedMotion(false);
    told.mockClear();
    expect(at(9016)).toBe(180);
  });

  it('moves on with the city’s midnight, and back a month where one begins', async () => {
    let now = '2026-12-30T15:59:00Z';
    await open({ life: { time: 720, month: 2 }, now: () => new Date(now) });
    const days = () => {
      draw((time += 3000));
      draw((time += 3000));
      return [weather().today! - 20_811, weather().ahead];
    };
    expect(days()).toEqual([6, 60]);
    now = '2026-12-30T16:01:00Z';
    expect(days()).toEqual([7, 60]);
    now = '2026-12-31T16:01:00Z';
    expect(days()).toEqual([8, 30]);
  });
});
it('starts active Life once the map has its programs and replays already loaded tiles', async () => {
  atlas.destroy();
  const create = vi.spyOn(Hosts, 'createInlineHostLazy');
  atlas = createAtlas(canvas, {
    tilesUrl: '/fixture.pmtiles',
    bounds: [-1, -1, 1, 1],
    initialCamera: { lng: 0, lat: 0, zoom: 18 },
    year: 2026,
    life: { time: 720 },
  });
  draw(100);
  expect(create).not.toHaveBeenCalled();
  fixture.view = tile();
  fixture.arrive();
  draw(200);
  expect(atlas.getStats().readyMs).toBe(200);
  // The character layers are still on their way, and then something compiles.
  draw(300);
  await vi.dynamicImportSettled();
  fixture.linking = true;
  draw(400);
  draw(500);
  expect(create).not.toHaveBeenCalled();
  fixture.linking = false;
  draw(600);
  draw(700);
  expect(create).toHaveBeenCalledOnce();
  const sync = vi.spyOn(create.mock.results[0]!.value, 'sync');
  draw(800);
  expect(create).toHaveBeenCalledOnce();
  expect(sync).not.toHaveBeenCalled(); // retained first tiles did not require a second arrival
});
it('starts Life in the end however long the programs take', () => {
  atlas.destroy();
  const create = vi.spyOn(Hosts, 'createInlineHostLazy');
  fixture.linking = true;
  atlas = createAtlas(canvas, {
    tilesUrl: '/fixture.pmtiles',
    bounds: [-1, -1, 1, 1],
    initialCamera: { lng: 0, lat: 0, zoom: 18 },
    year: 2026,
  });
  fixture.view = tile();
  fixture.arrive();
  draw(100);
  draw(5000);
  draw(5100);
  expect(create).not.toHaveBeenCalled();
  draw(8100);
  draw(8200);
  expect(create).toHaveBeenCalledOnce();
});
it('cancels scheduled Life construction when the context is lost or the atlas is destroyed', () => {
  atlas.destroy();
  const create = vi.spyOn(Hosts, 'createInlineHostLazy');
  atlas = createAtlas(canvas, {
    tilesUrl: '/fixture.pmtiles',
    bounds: [-1, -1, 1, 1],
    initialCamera: { lng: 0, lat: 0, zoom: 18 },
    year: 2026,
  });
  fixture.view = tile();
  fixture.arrive();
  draw(100);
  canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  draw(200);
  expect(create).not.toHaveBeenCalled();
  canvas.dispatchEvent(new Event('webglcontextrestored'));
  fixture.view = tile();
  fixture.arrive();
  draw(300);
  atlas.destroy();
  draw(400);
  expect(create).not.toHaveBeenCalled();
});

// @vitest-environment jsdom
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
  type MockInstance,
} from 'vitest';
// First, or the file it loads would see the real passes.
import { loadLate } from './late-loader';
import {
  createAtlas as createRenderer,
  type Atlas,
  type LabelInView,
  type AtlasOptions,
  type ToolChange,
} from './index';

// Motion fixtures explicitly start active Life; startup deferral is covered in index.ready.test.
function createAtlas(canvas: HTMLCanvasElement, options: AtlasOptions) {
  // A step request on every drawn frame, unless a test paces them itself.
  const atlas = createRenderer(canvas, { stepPace: false, ...options });
  if (options.life?.enabled !== false && !options.reducedMotion) {
    atlas.setLife({ enabled: false });
    atlas.setLife({ enabled: true });
  }
  return atlas;
}
import type { EmojiInView } from './life/emoji-view';
import { LineRepair, type RepairCall, type RepairReceipt } from './life/line-repair';
import { LifeWorld } from './life/simulate';
import { Wildlife } from './wildlife';
import { TapQueue } from './life/tap';
import * as TapCapture from './life/tap-capture';
import * as TouchModule from './touch';
import * as EventsModule from './atlas/events';
import type { ProcessionRun, VisibleAgent } from './life/simulate';
import * as LabelCandidates from './label-candidates';
import { LifePreparation } from './life/preparation';

import { encodeRunoff, SIGN_ZOOM, type FluvialRoute, type ClimateConfig } from '@atlas/shared';
import { CROP_STAGE } from './glyphs/select';
import { activityLevels } from './life/config';
import { LifeInspection } from './life/inspection';
import { asciiPass } from './ascii';
import { drawGround, drawMoving } from './drawings';
import { drawScreens } from './screens/draw';
import {
  cellPass,
  crownPass,
  labelsInView,
  labelMemory,
  namesAtPoint,
  overlayPass,
  effectClockPass,
  glyphPass,
  lifePass,
  lifeRaster,
  lightPass,
  selectPass,
} from './passes';
import { fixturePass } from './fixture-pass';
import { classId, type RenderClass } from './classes';
import type * as InputModule from './input';
import type { InputIntents } from './input';
const input = vi.hoisted(() => ({ intents: undefined as InputIntents | undefined }));
/** What the class buffer holds, wherever it is read. */
const ground = vi.hoisted((): { cls: RenderClass } => ({ cls: 'road_mid' }));
const visibility = vi.hoisted(() => ({
  watched: true,
  changed: undefined as ((watched: boolean) => void) | undefined,
}));
import type * as Hosts from './life/host';
import * as InlineHosts from './life/inline-host';
import type { FrameInput } from './life/worker-api';
import type * as PassesModule from './passes';
import type * as SceneModule from './scene';
import type * as PacingModule from './pacing';
import type * as PickingModule from './picking';
import { Picker, type PickResult } from './picking';
import type * as GpuModule from './gpu';
import type { FeatureInfo, TileLabel } from './raster/geometry';
import { metersPerUnit } from './raster/tile-space';
import type { Interaction } from './surroundings';
import { LabelRank } from './labels';
import { TileCache, type LoadedTile } from './tile-cache';
import { LifeBuilder, LifeLine } from './life/geometry';
import type { TileMesh } from './gpu';
import { Readback } from './readback';
import { SpeechController } from './life/speech';
import { LifeHoverController } from './life/hover';
import * as FireworkSites from './fireworks-sites';
import { fireworksPass } from './fireworks-pass';
import { createConePackingScratch, LampState } from './life/lights';
import { cityTime, atCityMinutes } from './life/clock';
import { GOLDEN } from './life/golden';
import type * as FolklorePassModule from './folklore-pass';
import type { FolkloreQuad } from './folklore-pass';
import { folklorePass } from './folklore-pass';
import { roadProgram, roadStripPass } from './roads';
import { focusPulse } from './focus';
import type { FolklorePacket } from './life/folklore';
import { daylight, solarPosition } from './life/sun';
import { cloudField } from './life/cloud-looks';
import { cloudCover, driftClouds, MIST, moonThrough, SKY, skyAnchor } from './life/sky';
import { soaksTo, WETNESS } from './life/rain';
import { LIGHTNING, strikeAt } from './life/lightning';
import { RUNOFF } from './life/runoff';
import type { Runoff } from './runoff';
import { RAINS, showerAt, showerChance } from './life/showers';
import { moonlight } from './life/moon';
import { viewportFor } from './camera';
import type { createLookout, InView } from './in-view';

const folkloreCapture = vi.hoisted(() => ({
  quads: undefined as readonly FolkloreQuad[] | undefined,
  packet: undefined as FolklorePacket | undefined,
}));

const vehicleBuffers = () => ({
  groundRows: [0, 0] as const,
  stampedVehicles: new Uint8Array(0),
  beamCones: createConePackingScratch(),
  brakeCones: createConePackingScratch(),
});

/** What the map asks the legend's look-around, and how that answers. */
type LookFixture = { look: ReturnType<typeof vi.fn<Lookout>>; report?: (view: InView) => void };
type Lookout = ReturnType<typeof createLookout>;
const lookFixture = vi.hoisted((): LookFixture => ({ look: vi.fn() }));

/** Label cases opt into the real CPU overlay; motion cases keep their original empty map. */
const labelFixture = vi.hoisted(() => ({
  enabled: false,
  known: true,
  /** The feature that is a building. */
  built: 0,
  /** The feature that is open ground. */
  open: 0,
  loaded: undefined as LoadedTile | undefined,
  region: undefined as LoadedTile | undefined,
  reply: undefined as ((result: PickResult) => void) | undefined,
  /** Where the last click was looked for a place. */
  clicked: undefined as readonly [number, number] | undefined,
  arrive: undefined as (() => void) | undefined,
  requests: vi.fn(),
  residentialRequests: vi.fn(),
}));

vi.mock('./gpu-context', () => ({
  createPrograms: () => ({ streetText: { count: 0 } }),
  deletePrograms: vi.fn(),
  focusLinked: () => true,
  createMapGlyphs: () => ({ cellDev: { w: 10, h: 18 }, atlas: { index: () => 0 } }),
  createLabelGlyphs: () => ({ cellDev: { w: 10, h: 18 }, atlas: { index: () => 2 } }),
  deleteMapGlyphs: vi.fn(),
  deleteLabelGlyphs: vi.fn(),
}));
vi.mock('./fireworks-pass', () => ({ fireworksPass: vi.fn(), deleteFireworks: vi.fn() }));
vi.mock('./folklore-pass', async (load) => ({
  ...(await load<typeof FolklorePassModule>()),
  folklorePass: vi.fn<typeof FolklorePassModule.folklorePass>(
    (_gl, _programs, _theme, _view, quads) => {
      folkloreCapture.quads = quads;
    },
  ),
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
      blank: 'no labels',
    }),
  };
});
vi.mock('./ascii', async (load) => ({ ...(await load<object>()), asciiPass: vi.fn() }));
const leaning = vi.hoisted(() => ({ shown: undefined as object | undefined }));
const planted = vi.hoisted(() => ({ ready: false }));
vi.mock('./screens/draw', () => ({
  drawScreens: vi.fn(),
  lightsNow: vi.fn(),
  LIGHT_AHEAD: [],
  SCREENS_AHEAD: [],
}));
vi.mock('./drawings/tilt', () => ({ shownOf: () => leaning.shown }));
vi.mock('./drawings', async () => ({
  TiltRead: (await import('./tilt-read')).TiltRead,
  linkDrawings: () => 0,
  AHEAD: [],
  WEATHER_AHEAD: [],
  treesReady: () => planted.ready,
  streetsLined: () => false,
  awakeRoofs: () => new Float32Array(1),
  createLookout: (report: LookFixture['report']) => {
    lookFixture.report = report;
    return lookFixture.look;
  },
  sunShade: () => 0,
  fogAround: () => 0,
  drawGround: vi.fn(),
  keepGround: () => {},
  handingOver: () => false,
  leaning: (_programs: unknown, frame: object) => frame,
  lowOf: () => 0,
  drawMoving: vi.fn(),
  tellSplashes: vi.fn(),
  tellGlare: vi.fn(),
  beamUniforms: vi.fn(),
}));
// Without a program for them, as while they compile: a case that has one draws the streets' strips.
vi.mock('./roads', async (load) => ({
  ...(await load<object>()),
  roadProgram: vi.fn(),
  shadowPrograms: vi.fn(),
  roadStripPass: vi.fn(),
  releaseRoads: vi.fn(),
}));
vi.mock('./gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  createCellTargets: (
    _gl: unknown,
    cols: number,
    rows: number,
    labelCols: number,
    labelRows: number,
  ) => ({ cols, rows, labelCols, labelRows, glyphFbo: 'glyph', sub: { fbo: 'sub' } }),
  deleteCellTargets: vi.fn(),
  uploadEffectClocks: vi.fn(),
}));
vi.mock('./fixture-pass', () => ({
  fixturePass: vi.fn(() => ({ streetlights: false, trafficSignals: false, utilities: false })),
}));
// What stands along the streets comes with the full shaders.
beforeAll(loadLate);
vi.mock('./passes', async (load) => {
  const actual = await load<typeof PassesModule>();
  return {
    ...actual,
    cellPass: vi.fn(),
    crownPass: vi.fn(),
    selectPass: vi.fn(),
    glyphPass: vi.fn<typeof PassesModule.glyphPass>(
      (
        _gl,
        _programs,
        _targets,
        _themeRes,
        _theme,
        _view,
        _grid,
        _labelGrid,
        _time,
        _reduced,
        _daylight,
        _weather,
        _lampShow,
        _moon,
        _sun,
        _focus,
        _lifeTime,
        folklore,
      ) => {
        folkloreCapture.packet = folklore;
      },
    ),
    streetTextPass: vi.fn(),
    overlayPass: vi.fn(() => []),
    namesAtPoint: vi.fn(() => []),
    labelsInView: vi.fn(actual.labelsInView),
    lifePass: vi.fn(() => 0),
    effectClockPass: vi.fn(),
    lifeRaster: vi.fn(() => null),
    lightPass: vi.fn(),
  };
});
vi.mock('./tile-cache', () => ({
  TileCache: class {
    source = {
      indexOf: (id: string) =>
        labelFixture.enabled && labelFixture.known ? Number(id.split('/')[1]) || 0 : 0,
      feature: (id: number) =>
        labelFixture.enabled
          ? {
              id: `feature/${id}`,
              name: `Feature ${id}`,
              ...(labelFixture.open !== id && { height: 40 }),
              class: labelFixture.built === id ? 'building' : 'landmark',
            }
          : undefined,
      featureById: (id: string) => (labelFixture.enabled ? { id, class: 'landmark' } : undefined),
      pendingCount: 0,
      decodeMsAverage: 0,
      setFireworksActive: vi.fn(),
      setHistory: vi.fn(),
      setRivers: vi.fn(),
    };
    size = labelFixture.enabled ? 1 : 0;
    constructor(_gl: unknown, _url: string, arrive: () => void) {
      if (labelFixture.enabled) labelFixture.arrive = arrive;
    }
    tilesToDraw() {
      return labelFixture.enabled && labelFixture.loaded ? [{ z: 16, x: 32768, y: 32768 }] : [];
    }
    regionTilesForView() {
      return labelFixture.enabled && labelFixture.region ? [{ z: 11, x: 1024, y: 1024 }] : [];
    }
    residentialSitesFor(
      _camera: unknown,
      _size: unknown,
      active: boolean,
      tiles: readonly { z: number }[] = [],
    ) {
      labelFixture.residentialRequests(active, tiles);
      return active
        ? tiles.flatMap((tile) => {
            const loaded = this.get(tile);
            return loaded?.residential ? [{ tile, sites: loaded.residential }] : [];
          })
        : [];
    }
    get(tile: { z: number }) {
      return labelFixture.enabled
        ? tile.z === 11
          ? labelFixture.region
          : labelFixture.loaded
        : undefined;
    }
    prepare() {
      return true;
    }
    setEra() {}
    suspend() {}
    resume() {}
    destroy() {}
  },
}));
vi.mock('./readback', () => ({
  MAX_PENDING_READS: 9,
  Readback: class {
    pending: (() => void)[] = [];
    get size() {
      return this.pending.length;
    }
    poll() {
      this.pending.splice(0).forEach((done) => done());
    }
    reset() {
      this.pending.length = 0;
    }
    request(
      fbo: WebGLFramebuffer,
      attachment: number,
      _rect: unknown,
      done: (bytes: Uint8Array) => void,
    ) {
      if (labelFixture.enabled) {
        labelFixture.requests(fbo, attachment, _rect, done);
        return;
      }
      this.pending.push(() =>
        done(
          new Uint8Array(
            (fbo as unknown) === 'glyph'
              ? [0, classId('road_mid'), 0, 0]
              : [attachment === 100 ? classId(ground.cls) : 0, 0, 0, 0],
          ),
        ),
      );
    }
  },
}));
vi.mock('./picking', async (load) => ({
  ...(await load<typeof PickingModule>()),
  MAX_HIGHLIGHT: 64,
  Picker: class {
    click = vi.fn((point: readonly [number, number]) => void (labelFixture.clicked = point));
    constructor(_readback: unknown, _generation: unknown, reply: (result: PickResult) => void) {
      if (labelFixture.enabled) labelFixture.reply = reply;
    }
    issue() {}
    hover() {}
    cancelHover() {}
  },
}));
vi.mock('./input', async (load) => ({
  ...(await load<typeof InputModule>()),
  attachInput: (_canvas: HTMLCanvasElement, intents: InputIntents) => {
    input.intents = intents;
    return () => {};
  },
}));
vi.mock('./pacing', async (load) => ({
  ...(await load<typeof PacingModule>()),
  watchVisibility: (_canvas: HTMLCanvasElement, changed: (watched: boolean) => void) => {
    visibility.changed = changed;
    return { watched: () => visibility.watched, detach() {} };
  },
}));

describe('live motion preference', () => {
  it('calls the Life pass for an accepted crowd frame with zero simulated actors', async () => {
    atlas.destroy();
    const original = InlineHosts.createConfiguredInlineHost;
    const event: FluvialRoute = {
      id: 'crowd-only',
      kind: 'fluvial',
      title: { en: 'Crowd' },
      status: 'draft',
      route: [
        [0, 0],
        [0.001, 0],
      ],
      length_m: 100,
      schedule: {
        month: 9,
        weekday: 6,
        nth: 3,
        offset_days: 0,
        start: '12:00',
        duration_min: 60,
        timezone: 'Asia/Manila',
      },
      crowd_ground: {
        grounds: [
          [
            [-0.001, -0.001],
            [0.001, -0.001],
            [0.001, 0.001],
            [-0.001, 0.001],
            [-0.001, -0.001],
          ],
        ],
        blocked: [],
        water: [],
        bridges: [],
      },
    };
    vi.spyOn(InlineHosts, 'createConfiguredInlineHost').mockImplementation((...args) => {
      const host = original(...args);
      host.latest = () => ({
        agents: [],
        puffs: new Float64Array(0),
        signalClock: 0,
        generation: 1,
        procession: { id: event.id, progress: 0.4, live: false },
        throngRun: { id: event.id, progress: 0.4, live: false },
        cellGuard: () => undefined,
        folklore: { sprites: [], haunts: [] },
      });
      return host;
    });
    atlas = createAtlas(canvas, {
      tilesUrl: '/tiles/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lng: 0, lat: 0, zoom: 16 },
      year: 2026,
      lifeWorker: false,
      processions: [event],
    });
    await vi.dynamicImportSettled();
    vi.mocked(lifePass).mockClear();
    draw(100);
    expect(
      vi
        .mocked(lifePass)
        .mock.calls.some(
          (args) => args[6].length === 0 && args[12]?.event === event && args[12]?.progress === 0.4,
        ),
    ).toBe(true);
  });

  it.each([1, 2])(
    'uses uniform cloud dimming below the detail resolution at DPR %s',
    async (dpr) => {
      atlas.destroy();
      atlas = createAtlas(canvas, {
        tilesUrl: '/tiles/test.pmtiles',
        bounds: [-1, -1, 1, 1],
        initialCamera: { lat: 0, lng: 0, zoom: 18 },
        minZoom: 7,
        year: 2026,
        life: { time: 720, wind: 'storm' },
      });
      await vi.dynamicImportSettled();
      vi.stubGlobal('devicePixelRatio', dpr);
      atlas.setQuality('high');
      const anchor = skyAnchor([-1, -1, 1, 1]);
      const boundary = Math.log2(
        (anchor.meters * SKY.detailPixels * SKY.fineCells) / (SKY.wrap * dpr),
      );
      const weather = () => vi.mocked(glyphPass).mock.calls.at(-1)![11]!;
      atlas.setCamera({ zoom: boundary - 0.1 });
      draw(100);
      expect(weather()).toMatchObject({ cloudDetail: false, cloudCover: 1 });
      atlas.setCamera({ zoom: boundary + 0.1 });
      draw(200);
      expect(weather()).toMatchObject({ cloudDetail: true, cloudCover: 1 });
      atlas.setCamera({ zoom: 12 });
      draw(300);
      expect(weather().cloudDetail).toBe(true);
      atlas.setQuality('low');
      atlas.setCamera({ zoom: 18 });
      draw(1400);
      expect(weather()).toMatchObject({ cloudDetail: false, cloudCover: 1 });
    },
  );

  it('keeps storm cloud cover independent of Life, motion and live wind resolution', async () => {
    atlas.setLife({ enabled: false });
    draw(100);
    let weather = vi.mocked(glyphPass).mock.calls.at(-1)![11]!;
    expect(weather.cloudCover).toBe(1);
    expect(weather.rain).toBe(1);
    atlas.setReducedMotion(true);
    draw(200);
    weather = vi.mocked(glyphPass).mock.calls.at(-1)![11]!;
    expect(weather.cloudCover).toBe(1);
    expect(weather.rain).toBe(0);
    atlas.destroy();
    atlas = createAtlas(canvas, {
      tilesUrl: '/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lat: 0, lng: 0, zoom: 18 },
      year: 2026,
      reducedMotion: true,
      life: { enabled: false, wind: 'live' },
      climate: { wind: [], default: { from: 90, strength: 'storm' }, source: 'test' },
    });
    await vi.dynamicImportSettled();
    draw(300);
    expect(vi.mocked(glyphPass).mock.calls.at(-1)![11]).toMatchObject({
      cloudCover: 1,
      rain: 0,
      cloudOffset: [0, 0],
    });
  });

  it('turns the tide at once with reduced motion, too', async () => {
    // The moon's own tide runs down at this hour. At others the visitor may turn one that is about to.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-10T00:00:00Z') });
    onTestFinished(() => void vi.useRealTimers());
    atlas.destroy();
    const [river, at] = [{ name: { en: 'River' }, view: { lat: 0, lng: 0, zoom: 18 } }, [0, 0]];
    const tide = { lag: 0, reach: { at, full: 1000, none: 2000 }, river, source: 'test' };
    atlas = createAtlas(canvas, {
      tilesUrl: '/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lat: 0, lng: 0, zoom: 18 },
      year: 2026,
      reducedMotion: true,
      climate: {
        ...{ wind: [], default: { from: 90, strength: 'breeze' }, source: 'test' },
        rivers: { tide },
      } as unknown as ClimateConfig,
    });
    const told: unknown[] = [];
    atlas.on('tidechange', (now) => told.push(now));
    await vi.dynamicImportSettled();
    // The first frame asks for the river.
    draw(300);
    await vi.dynamicImportSettled();
    draw(350);
    const before = atlas.getTide();
    expect(before).not.toBeNull();
    atlas.turnTide();
    draw(400);
    expect(atlas.getTide()).not.toBe(before);
    expect(atlas.getTide() === 'turned' || before === 'turned').toBe(true);
    expect(told).toEqual([before, atlas.getTide()]);
  });

  it("closes the sky over a storm's story, whatever the day's own clouds", async () => {
    atlas.setLife({ time: 'live', wind: 'live' });
    const story = (kind: string) =>
      atlas.setScene({ name: '', still: 0, length: 10, acts: [{ kind, winds: [] }] } as never);
    const cover = (at: number) => {
      draw(at);
      return vi.mocked(glyphPass).mock.calls.at(-1)![11]!.cloudCover;
    };
    story('rain');
    expect(cover(100)).toBeLessThan(1);
    story('storm');
    // Bit by bit, and all of it within some seconds.
    const soon = cover(200);
    expect(soon).toBeLessThan(1);
    expect(cover(1200)).toBeGreaterThan(soon!);
    expect(cover(15_000)).toBe(1);
    atlas.setScene(null);
    expect(cover(30_000)).toBeLessThan(1);
    await vi.dynamicImportSettled();
  });

  it("gives a story's night the same moon whatever tonight's is", async () => {
    // A full moon, high up at that hour; and a new one.
    const nights = [new Date('2026-12-24T01:00:00Z'), new Date('2027-01-07T20:00:00Z')];
    const moons = [];
    for (const night of nights) {
      atlas.destroy();
      atlas = createAtlas(canvas, {
        tilesUrl: '/test.pmtiles',
        bounds: [-1, -1, 1, 1],
        initialCamera: { lat: 0, lng: 0, zoom: 18 },
        year: 2026,
        life: { enabled: false, time: 'live', wind: 'live' },
        now: () => night,
      });
      await vi.dynamicImportSettled();
      atlas.setScene({ name: '', still: 0, length: 10, night: 1, acts: [] } as never);
      draw(100);
      const call = vi.mocked(glyphPass).mock.calls.at(-1)!;
      moons.push(call[13]! / moonThrough(call[11]!.cloudCover!));
    }
    expect(moons[0]).toBeGreaterThan(0.2);
    expect(moons[0]).toBeLessThan(0.8);
    expect(moons[1]).toBeCloseTo(moons[0]!);
  });

  it('draws a map at rest anew only once enough windows went dark to be worth it', async () => {
    atlas.destroy();
    let date = new Date('2027-01-07T22:00:00Z');
    const falling: [number, number][] = [
      [21.5, 0.12],
      [23.5, 0.03],
    ];
    const windows = {
      ...{ home: falling, daytime: falling, market: falling },
      ...{ worship: falling, hospital: falling, station: falling, source: 'made up' },
    };
    atlas = createAtlas(canvas, {
      tilesUrl: '/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lat: 0, lng: 0, zoom: 18 },
      year: 2026,
      life: { enabled: false, time: 'live', wind: 'calm' },
      cityLife: { windows } as never,
      now: () => date,
      reducedMotion: true,
    });
    await vi.dynamicImportSettled();
    let at = 1000;
    draw(at);
    draw((at += 1000));
    const drawn = () => vi.mocked(glyphPass).mock.calls.length;
    const before = drawn();
    const looks = 60;
    for (let i = 0; i < looks; i++) {
      date = new Date(date.getTime() + 5000);
      draw((at += 5000));
    }
    // A thousandth goes dark in 80 s; now and then the clouds have it drawn too.
    expect(drawn() - before).toBeGreaterThan(1);
    expect(drawn() - before).toBeLessThan(looks / 4);
  });

  it('tells the wild animals of a story that keeps the city away', async () => {
    const update = vi.spyOn(Wildlife.prototype, 'update');
    draw(500);
    await vi.dynamicImportSettled();
    const quiet = (at: number) => {
      draw(at);
      return update.mock.lastCall?.[0].quiet;
    };
    expect(quiet(1000)).toBe(false);
    const story = { name: '', still: 0, length: 10, acts: [] };
    atlas.setScene({ ...story, quiet: true });
    expect(quiet(1300)).toBe(true);
    atlas.setScene(story);
    expect(quiet(1600)).toBe(false);
  });

  it('shows the shown morning its mist, drifts it slowly, and lifts it by storm, hour and quality', async () => {
    const months = Array.from({ length: 12 }, () => 0.8);
    const open = async (time: number, strength: 'breeze' | 'storm' = 'breeze') => {
      atlas.destroy();
      atlas = createAtlas(canvas, {
        tilesUrl: '/test.pmtiles',
        bounds: [123.1, 13.5, 123.3, 13.7],
        initialCamera: { lat: 13.6, lng: 123.2, zoom: 18 },
        year: 2026,
        timezone: 'Asia/Manila',
        lifeWorker: false,
        life: { time, enabled: false },
        now: () => new Date('2026-11-05T04:00:00Z'),
        climate: {
          wind: [],
          default: { from: 90, strength },
          source: 'test',
          mist: { months, source: 'test' },
        },
      });
      await vi.dynamicImportSettled();
    };
    const weather = () => vi.mocked(glyphPass).mock.calls.at(-1)![11]!;
    // Life off leaves it, as weather stays.
    await open(5 * 60 + 40);
    draw(100);
    expect(weather().mist).toBeGreaterThan(0.2);
    const first = weather().mistOffset!;
    draw(200);
    expect(weather().mistOffset).toEqual(
      driftClouds(first, weather().wind!, 0.1, false, MIST.speed),
    );
    atlas.setReducedMotion(true);
    const held = weather().mistOffset!;
    draw(300);
    expect(weather().mistOffset).toEqual(held);
    for (const time of [12 * 60, 18 * 60, 22 * 60]) {
      await open(time);
      draw(100);
      expect(weather().mist).toBe(0);
    }
    await open(5 * 60 + 40, 'storm');
    draw(100);
    expect(weather().mist).toBe(0);
    await open(5 * 60 + 40);
    atlas.setQuality('low');
    draw(100);
    expect(weather().mist).toBe(0);
  });

  describe("the pack's mountain", () => {
    const twelve = (value: number) => Array<number>(12).fill(value);
    let clock = 0;
    const open = async (options: Partial<AtlasOptions> = {}) => {
      clock = Date.parse('2026-11-05T04:00:00Z');
      atlas.destroy();
      atlas = createAtlas(canvas, {
        tilesUrl: '/test.pmtiles',
        bounds: [123.1, 13.5, 123.5, 13.7],
        initialCamera: { lat: 13.6, lng: 123.4, zoom: 16 },
        year: 2026,
        lifeWorker: false,
        life: { time: 15 * 60, wind: 'breeze' },
        now: () => new Date(clock),
        climate: {
          wind: [],
          default: { from: 90, strength: 'breeze' },
          source: 'test',
          // As low as they get.
          rivers: { level: twelve(-1), source: 'test' },
          mountain: {
            name: { en: 'Test' },
            view: { lat: 13.6, lng: 123.4, zoom: 15 },
            foot: 100,
            clouds: { hours: [[0, 1, 500], [12, 1, 500]], months: twelve(1), cap: twelve(0) }, // prettier-ignore
            source: 'test',
            rain: {
              river: { name: { en: 'Test' }, view: { lat: 13.6, lng: 123.2, zoom: 18 } },
              source: 'test',
            },
          },
        },
        ...options,
      });
      await vi.dynamicImportSettled();
    };
    const bring = async () => {
      // A slope in the east, and a city by the sea in the west.
      const relief = { cols: 2, rows: 2, unit: 10, heights: [0, 150, 0, 150] };
      atlas.setRelief({ bounds: [123.1, 13.5, 123.5, 13.7], ...relief });
      await vi.dynamicImportSettled();
    };
    const cloud = () =>
      Array.from({ length: 40 }, (_, i) => [i * 10, 150] as [number, number]).find((point) =>
        input.intents!.poking!(point, 'mouse'),
      )!;

    it('has clouds once its relief is here, and blows open the one that is clicked', async () => {
      await open();
      const shadows = () => vi.mocked(glyphPass).mock.calls.at(-1)![11]!.cloudShadows;
      draw(100);
      expect(atlas.getSurroundings().cloud).toBe(0);
      expect(shadows()).toBe(1);
      await bring();
      draw(1200);
      expect(atlas.getSurroundings().cloud).toBeGreaterThan(0.5);
      // The sky's own clouds shade no ground that lies higher than these.
      expect(shadows()).toBe(0);

      const heard = vi.fn();
      const clicked = vi.fn();
      const said = vi.fn<(cues: readonly EmojiInView[]) => void>();
      atlas.on('interact', heard);
      atlas.on('click', clicked);
      atlas.on('emojichange', said);
      const first = cloud();
      input.intents!.tap(first, 'mouse');
      // What lies below it was not clicked.
      expect(clicked).toHaveBeenCalledWith(expect.objectContaining({ featureId: null }));
      // It is open there now; the next click is beside the hole.
      expect(cloud()).not.toEqual(first);
      input.intents!.tap(cloud(), 'mouse');
      expect(heard.mock.calls.map(([of]) => of as Interaction)).toMatchObject([
        { kind: 'cloud', again: 0, rains: false },
        { kind: 'cloud', again: 1, rains: false },
      ]);
      draw(1500);
      expect(said.mock.lastCall![0]).toMatchObject([{ subject: 'cloud', mood: 'cloudy' }]);
      atlas.setFocus({ classes: ['park'], life: [] });
      expect(cloud()).toBeUndefined();
      atlas.setFocus(null);
      expect(cloud()).toBeDefined();

      atlas.setRelief();
      draw(1600);
      expect(atlas.getSurroundings().cloud).toBe(0);
    });

    it('takes no relief that was taken back while its clouds were on their way', async () => {
      await open();
      const coming = bring();
      atlas.setRelief();
      await coming;
      draw(1200);
      expect(atlas.canRainOnMountain()).toBe(false);
    });

    it('rains when it is asked to, and then the river rises, and goes down again', async () => {
      const update = vi.spyOn(Wildlife.prototype, 'update');
      await open();
      const told: unknown[] = [];
      atlas.on('mountainrainchange', (now) => told.push(now));
      atlas.rainOnMountain();
      draw(1000);
      expect([atlas.getMountainRain(), atlas.canRainOnMountain()]).toEqual([null, false]);
      await bring();
      // It says so when it can.
      expect(told).toEqual([null]);
      expect(atlas.canRainOnMountain()).toBe(true);
      let at = 2000;
      const after = (seconds: number) => {
        clock += seconds * 1000;
        // So much at once is eased.
        for (let i = 0; i < 4; i++) draw((at += 1100));
        const { rush = 0 } = update.mock.lastCall![0];
        const { river } = vi.mocked(glyphPass).mock.calls.at(-1)![11]!.year!;
        return { ...atlas.getSurroundings().mountainRain, river, rush };
      };
      expect(after(1)).toMatchObject({ dark: 0, rain: 0, rise: 0, river: -1, rush: 0 });
      atlas.rainOnMountain();
      expect(after(1).river).toBe(-1);
      expect(atlas.getMountainRain()).toBe('darkening');
      // Another click changes nothing while it does.
      atlas.rainOnMountain();
      expect(after(34)).toMatchObject({ dark: 1, rain: 1, rise: 0, rush: 0 });
      // As high in a dry month as in any other.
      expect(after(90)).toMatchObject({ rise: 1, river: 2, rush: 1 });
      expect(after(300)).toMatchObject({ dark: 0, rain: 0, rise: 0, river: -1, rush: 0 });
      // Whoever is on the river rides it out, rather than be found anew on another one.
      expect(new Set(update.mock.calls.map(([scene]) => scene.river))).toEqual(new Set([-1]));
      expect(told).toEqual([null, 'darkening', 'raining', 'high', null]);

      atlas.setReducedMotion(true);
      atlas.rainOnMountain();
      expect(after(40)).toMatchObject({ dark: 0, rain: 0 });
      expect(atlas.canRainOnMountain()).toBe(false);
    });

    it('rains on no mountain while an event is on the river, which needs it as it is', async () => {
      const schedule = { month: 9, weekday: 6, nth: 3, offset_days: 0, start: '12:00', duration_min: 240, timezone: 'Asia/Manila' } as const; // prettier-ignore
      const boats: FluvialRoute = { id: 'boats', kind: 'fluvial', title: { en: 'Boats' }, status: 'draft', route: [[123.4, 13.6], [123.401, 13.6]], length_m: 100, schedule }; // prettier-ignore
      await open({ processions: [boats] });
      await bring();
      let at = 2000;
      const after = (seconds: number) => {
        clock += seconds * 1000;
        for (let i = 0; i < 4; i++) draw((at += 1100));
        const { river } = vi.mocked(glyphPass).mock.calls.at(-1)![11]!.year!;
        return [atlas.canRainOnMountain(), atlas.getMountainRain(), river];
      };
      atlas.rainOnMountain();
      after(1);
      expect(after(120)).toEqual([true, 'high', 2]);
      const told: unknown[] = [];
      atlas.on('mountainrainchange', (now) => told.push(now));
      expect(atlas.playProcession('boats')).toBe(true);
      expect(after(1)).toEqual([false, null, 0]);
      atlas.rainOnMountain();
      expect(after(20)).toEqual([false, null, 0]);
      atlas.stopProcession();
      // The rain that it cut short is not taken up again.
      expect(after(1)).toEqual([true, null, -1]);
      expect(told).toEqual([null, null]);
    });

    it('has a storm bring it too, for as long as it lasts', async () => {
      await open({ life: { time: 15 * 60, wind: 'storm' } });
      await bring();
      draw(2000);
      clock += 20 * 60 * 1000;
      draw(4000);
      expect(atlas.getMountainRain()).toBe('high');
      expect(atlas.getSurroundings().mountainRain).toEqual({ dark: 1, rain: 1, rise: 1 });
    });

    it('rains on whoever is close up on the slopes, and after three clicks on a cloud', async () => {
      await open();
      await bring();
      draw(2000);
      const heard = vi.fn();
      atlas.on('interact', heard);
      for (let i = 0; i < 3; i++) input.intents!.tap(cloud(), 'mouse');
      expect(heard.mock.calls.map(([of]) => (of as { rains?: boolean }).rains)).toEqual([
        false,
        false,
        true,
      ]);
      draw(3100);
      expect(atlas.getMountainRain()).toBe('darkening');
      const weather = () => vi.mocked(glyphPass).mock.calls.at(-1)![11]!;
      clock += 40_000;
      draw(4200);
      expect(weather()).toMatchObject({ rain: 0, wet: 0 });
      atlas.setCamera({ zoom: 19 });
      for (let i = 0; i < 40; i++) draw(5300 + i * 500);
      expect(weather().rain).toBeGreaterThan(0.5);
      expect(weather().wet).toBeGreaterThan(0.5);
      // It stays there: whoever flies to the city finds it dry.
      atlas.setCamera({ lng: 123.2 });
      draw(26_000);
      expect(weather()).toMatchObject({ rain: 0, wet: 0 });
    });
  });

  it('has the fog outlast the mist, in the same place for everyone', async () => {
    const months = Array.from({ length: 12 }, () => 0.8);
    let clock = Date.parse('2026-11-05T04:00:00Z');
    const open = async (time: number, options: Partial<AtlasOptions> = {}) => {
      atlas.destroy();
      atlas = createAtlas(canvas, {
        tilesUrl: '/test.pmtiles',
        bounds: [123.1, 13.5, 123.3, 13.7],
        initialCamera: { lat: 13.6, lng: 123.2, zoom: 18 },
        year: 2026,
        timezone: 'Asia/Manila',
        lifeWorker: false,
        life: { time, enabled: false },
        now: () => new Date(clock),
        climate: {
          wind: [],
          default: { from: 90, strength: 'breeze' },
          source: 'test',
          mist: { months, source: 'test' },
        },
        ...options,
      });
      await vi.dynamicImportSettled();
      // The classes on screen are read in the first frame, and known in the next.
      draw(100);
      draw(300);
    };
    const weather = () => vi.mocked(glyphPass).mock.calls.at(-1)![11]!;
    const early = 5 * 60 + 40,
      late = 6 * 60 + 50;
    // Whatever ground is on screen: it lies in the streets as well.
    await open(early);
    expect(weather().fog).toBeGreaterThan(0);
    expect(weather().fog).toBe(weather().mist);
    const { fogOffset } = weather();
    await open(late);
    expect(weather().mist).toBe(0);
    expect(weather().fog).toBeGreaterThan(0.05);
    // However long the map has been open, it is where the clock has it.
    expect(weather().fogOffset).toEqual(fogOffset);
    // The cursor still clears a way through it, once the animals' module is there.
    await vi.dynamicImportSettled();
    expect(weather().mistTrail).toEqual([]);
    input.intents!.mouse!([120, 90]);
    draw(400);
    expect(weather().mistTrail).toHaveLength(1);
    draw(60_000);
    expect(weather().fogOffset).toEqual(fogOffset);
    clock += 10_000;
    draw(60_100);
    expect(weather().fogOffset).not.toEqual(fogOffset);
    atlas.setReducedMotion(true);
    draw(60_200);
    const held = weather().fogOffset;
    clock += 10_000;
    draw(70_200);
    expect(weather().fogOffset).toEqual(held);
    for (const time of [12 * 60, 18 * 60]) {
      await open(time);
      expect(weather().fog).toBe(0);
    }
    await open(early, { climate: undefined });
    expect(weather().fog).toBe(0);
    await open(early);
    atlas.setQuality('low');
    draw(500);
    expect(weather().fog).toBe(0);
  });

  it('lets showers come and go on a live wind, by the real clock', async () => {
    const bounds: [number, number, number, number] = [123.1, 13.5, 123.3, 13.7];
    const showers = { rainyDays: Array<number>(12).fill(20), source: 'test' };
    const { seed } = skyAnchor(bounds);
    const passing = (seconds: number) =>
      showerAt(new Date(seconds * 1000), seed, () => showerChance(showers, 12));
    // The first drops of the first shower on a December morning.
    let start = Date.UTC(2026, 11, 5) / 1000;
    while (!passing(start)?.rain) start++;
    let clock = start - 100;
    let shift = 0;
    const open = async (options: Partial<AtlasOptions> = {}) => {
      atlas.destroy();
      atlas = createAtlas(canvas, {
        tilesUrl: '/test.pmtiles',
        bounds,
        initialCamera: { lat: 13.6, lng: 123.2, zoom: 18 },
        year: 2026,
        timezone: 'Asia/Manila',
        lifeWorker: false,
        // The map's own hour stands still.
        life: { time: 720, enabled: false, wind: 'live' },
        now: () => new Date(clock * 1000),
        climate: {
          wind: [],
          default: { from: 90, strength: 'calm' },
          source: 'test',
          showers,
        },
        ...options,
      });
      await vi.dynamicImportSettled();
      shift = clock;
    };
    /** Draw at `seconds` past the first drops. */
    const at = (seconds: number) => {
      clock = start + seconds;
      draw((clock - shift) * 1000 + 100);
      return vi.mocked(glyphPass).mock.calls.at(-1)![11]!;
    };
    await open();
    const chip = vi.fn();
    atlas.on('showerchange', chip);
    const before = at(-70);
    expect(before).toMatchObject({ rain: 0, wet: 0 });
    // The clouds gather first, and the wind gets up under them.
    const gathering = at(-20);
    expect(gathering.rain).toBe(0);
    expect(gathering.cloudCover).toBeGreaterThan(before.cloudCover!);
    expect(gathering.cloudCover).toBeLessThan(1);
    expect(gathering.wind!.strength).toBeGreaterThan(before.wind!.strength);
    expect(atlas.getRain()).toBeUndefined();
    // It starts with a few drops and then rains as hard as this shower does.
    for (const seconds of [-1, 0]) at(seconds);
    const drops = at(2);
    expect(drops.rain).toBeGreaterThan(0);
    expect(drops.rain).toBeLessThan(0.5);
    expect(drops.cloudCover).toBe(1);
    const raining = at(30);
    expect(raining.rain).toBe(passing(start)!.rain);
    expect(raining.wet).toBeGreaterThan(0.3);
    expect(atlas.getRain()).toBeDefined();
    // Under the trees it is still dry.
    expect(raining.under).toBeLessThan(raining.wet!);
    expect(atlas.getSurroundings()).toMatchObject({ rain: raining.rain, strike: undefined });
    const { gust } = atlas.getSurroundings();
    expect(gust).toBeGreaterThanOrEqual(0);
    expect(gust).toBeLessThanOrEqual(1);
    // Once it has passed, the streets are still wet under a clear sky.
    let over = 30;
    while (passing(start + over)) at((over += 5));
    const after = at(over);
    expect(after.rain).toBe(0);
    expect(after.wet).toBeGreaterThan(0);
    expect(after.cloudCover).toBe(before.cloudCover);
    expect(chip.mock.calls).toEqual([[true], [false]]);

    // Whoever leaves in the rain comes back to dry streets an hour after it.
    clock = start + 60;
    await open();
    expect(at(60).rain).toBeGreaterThan(0);
    visibility.watched = false;
    visibility.changed!(false);
    let later = 60 * 60;
    while (passing(start + later) || passing(start + later - 200)) later += 5;
    const now = vi.spyOn(performance, 'now').mockReturnValue((start + later - shift) * 1000 + 100);
    visibility.watched = true;
    visibility.changed!(true);
    expect(at(later)).toMatchObject({ rain: 0, wet: 0 });
    now.mockRestore();

    // Whoever opens the map in the middle of it finds it raining, on wet streets.
    clock = start + 60;
    await open();
    expect(at(60)).toMatchObject({
      rain: raining.rain,
      wet: soaksTo(raining.rain),
      cloudCover: 1,
    });
    // A wind picked by hand is dry, and a storm is a storm.
    atlas.setLife({ wind: 'breeze' });
    for (const seconds of [61, 70, 80]) at(seconds);
    expect(at(81)).toMatchObject({ rain: 0, cloudCover: before.cloudCover });
    expect(atlas.getRain()).toBeUndefined();
    // Unless a rain is picked too, which then never ends. In sunshine it takes no light.
    for (const [rain, gloom] of [
      ['downpour', 1],
      ['sunshower', 0],
    ] as const) {
      atlas.setLife({ rain });
      for (const seconds of [82, 90, 98, 106]) at(seconds);
      expect(at(107)).toMatchObject({ kind: rain, rain: RAINS[rain].rain[1], gloom });
      expect(atlas.getSurroundings().rainKind).toBe(rain);
      expect(atlas.getRain()).toBe(rain);
    }
    atlas.setLife({ wind: 'live', rain: 'none' });
    for (const seconds of [108, 120]) at(seconds);
    expect(at(130)).toMatchObject({ rain: 0, kind: undefined });
    atlas.setLife({ wind: 'storm' });
    for (const seconds of [131, 140]) at(seconds);
    expect(at(145)).toMatchObject({ rain: 1, kind: 'downpour', gloom: 1 });
    expect(atlas.getRain()).toBeUndefined();
    // With reduced motion the picture is a dry one at once, and stays so.
    atlas.setLife({ wind: 'live', rain: 'live' });
    atlas.setReducedMotion(true);
    expect(at(146)).toMatchObject({ rain: 0, wet: 0, cloudCover: before.cloudCover });
    expect(atlas.getSurroundings().gust).toBe(0);
    expect(atlas.getRain()).toBeUndefined();

    // No showers in the pack, no showers on the map.
    await open({ climate: { wind: [], default: { from: 90, strength: 'calm' }, source: 'test' } });
    expect(at(60)).toMatchObject({ rain: 0, wet: 0 });
  });

  describe('the rainwater that runs down the streets', () => {
    const bounds: [number, number, number, number] = [123.1, 13.5, 123.3, 13.7];
    const data = encodeRunoff({
      streams: [
        {
          line: [
            [123.2, 13.6],
            [123.201, 13.6],
          ],
          area: [1, 2],
          slope: 8,
          half: 3,
        },
      ],
      mouths: [],
      source: 'Synthetic',
    });
    const load = vi.fn(() => Promise.resolve(data));
    let at = 0;
    const open = async (options: Partial<AtlasOptions> = {}) => {
      atlas.destroy();
      load.mockReset().mockImplementation(() => Promise.resolve(data));
      labelFixture.enabled = true;
      const life = new LifeBuilder().finish();
      labelFixture.region = { mesh: { crowns: { count: 0 } } as TileMesh, labels: [], life };
      labelFixture.requests.mockImplementation((_fbo, _attachment, _rect, done) =>
        (done as (bytes: Uint8Array) => void)(new Uint8Array(4)),
      );
      onTestFinished(() => void labelFixture.requests.mockReset());
      atlas = createAtlas(canvas, {
        tilesUrl: '/test.pmtiles',
        bounds,
        initialCamera: { lat: 13.6, lng: 123.2, zoom: 18 },
        year: 2026,
        lifeWorker: false,
        life: { time: 720, enabled: false, wind: 'calm' },
        now: () => new Date('2026-06-01T04:00:00Z'),
        runoff: load,
        ...options,
      });
      // The drawings are fetched after the first frame.
      draw((at = 100));
      // The streets come first, whatever the weather.
      expect(load).not.toHaveBeenCalled();
      expect(atlas.getStats().readyMs).not.toBeNull();
      labelFixture.enabled = false;
      await vi.dynamicImportSettled();
    };
    /** Draws `seconds` of it, and a frame with what was asked for by then. */
    const run = async (seconds: number) => {
      for (const end = at + seconds * 1000; at < end;) draw((at += 500));
      await vi.dynamicImportSettled();
      draw((at += 20));
    };
    /** What the last frame draws of it. */
    const streams = () => {
      vi.mocked(drawGround).mockClear();
      const { drawGround: ground } = vi.mocked(asciiPass).mock.lastCall![4];
      ground!({} as never);
      return vi.mocked(drawGround).mock.lastCall![3].runoff as Runoff | undefined;
    };
    const past = (year: number) => {
      atlas.setHistory({ stops: [{ year: 1950 }, { year: 2026 }], mapFrom: 2016 } as never);
      atlas.setYear(year);
    };
    const story = { name: '', still: 0, length: 1e6, acts: [{ kind: 'storm', winds: [] }] };

    it('is fetched once, when it first rains hard, and gathers from then on', async () => {
      await open();
      await run(5);
      atlas.setLife({ wind: 'storm' });
      // A storm's first drops are nothing yet.
      await run(WETNESS.start * RUNOFF.rain[0] - 1);
      expect(load).not.toHaveBeenCalled();
      expect(streams()).toBeUndefined();
      await run(3);
      expect(load).toHaveBeenCalledTimes(1);
      const { flow } = streams()!;
      expect(flow!.small).toBeGreaterThan(0);
      expect(flow!.small).toBeLessThan(0.2);
      await run(10);
      expect(streams()!.flow!.small).toBeGreaterThan(flow!.small + 0.2);
      expect(streams()!.flow!.large).toBeLessThan(streams()!.flow!.small);
      await run(120);
      expect(streams()!.flow).toEqual({ small: 1, large: expect.closeTo(1) as number });
      // And runs off again, to be there at once in the next rain.
      atlas.setLife({ wind: 'calm' });
      await run(200);
      expect(streams()!.flow).toEqual({ small: 0, large: 0 });
      atlas.setLife({ wind: 'storm' });
      await run(20);
      expect(streams()!.flow!.small).toBeGreaterThan(0);
      expect(load).toHaveBeenCalledTimes(1);
    });

    it('runs full where the map opens in a storm, but only in a city that has it', async () => {
      await open({ life: { time: 720, enabled: false, wind: 'storm' } });
      await run(1);
      expect(load).toHaveBeenCalledTimes(1);
      expect(streams()!.flow).toEqual({ small: 1, large: 1 });
      await open({ life: { time: 720, enabled: false, wind: 'storm' }, runoff: undefined });
      await run(1);
      expect(load).not.toHaveBeenCalled();
      expect(streams()).toBeUndefined();
    });

    it('takes a downpour, not any rain', async () => {
      const showers = { rainyDays: Array<number>(12).fill(28), source: 'test' };
      const { seed } = skyAnchor(bounds);
      const first = (hard: boolean) => {
        const rains = (ms: number) =>
          showerAt(new Date(ms), seed, () => showerChance(showers, 6))?.rain ?? 0;
        let ms = Date.UTC(2026, 5, 3);
        while (!rains(ms) || rains(ms) > RUNOFF.rain[0] !== hard) ms += 60_000;
        return new Date(ms);
      };
      const climate: ClimateConfig = {
        ...{ wind: [], default: { from: 90, strength: 'calm' }, source: 'test' },
        showers,
      };
      for (const hard of [false, true]) {
        const now = first(hard);
        await open({
          life: { time: 720, enabled: false, wind: 'live' },
          timezone: 'Asia/Manila',
          now: () => now,
          climate,
        });
        await run(20);
        expect(vi.mocked(glyphPass).mock.lastCall![11]!.rain).toBeGreaterThan(0.1);
        expect(load).toHaveBeenCalledTimes(hard ? 1 : 0);
      }
    });

    it.each<[string, () => void, () => void]>([
      ['a past year', () => past(1950), () => past(2026)],
      ['a story', () => atlas.setScene(story as never), () => atlas.setScene(null)],
      ['a still map', () => atlas.setReducedMotion(true), () => atlas.setReducedMotion(false)],
    ])('is not asked for nor drawn in %s, whatever the weather', async (_, begin, end) => {
      await open();
      begin();
      atlas.setLife({ wind: 'storm' });
      await run(20);
      expect(load).not.toHaveBeenCalled();
      end();
      await run(20);
      expect(load).toHaveBeenCalledTimes(1);
      expect(streams()!.flow!.small).toBeGreaterThan(0);
      begin();
      await run(1);
      expect(streams()?.flow?.small ?? 0).toBe(0);
      end();
      await run(1);
      expect(streams()!.flow!.small).toBeGreaterThan(0);
    });

    it('is dry at once on a still map, and as full as it would be once that moves again', async () => {
      await open({ life: { time: 720, enabled: false, wind: 'storm' } });
      await run(1);
      atlas.setReducedMotion(true);
      await run(0.5);
      expect(streams()!.flow).toEqual({ small: 0, large: 0 });
      atlas.setReducedMotion(false);
      await run(0.5);
      expect(streams()!.flow).toEqual({ small: 1, large: 1 });
    });

    it.each([
      ['could not be fetched', () => Promise.reject(new Error('offline'))],
      ['cannot be read', () => Promise.resolve({ ...data, streams: '!' })],
    ])('is asked for again in the next hard rain if it %s, and not before', async (_, fails) => {
      await open();
      load.mockImplementationOnce(fails);
      atlas.setLife({ wind: 'storm' });
      await run(20);
      await run(20);
      expect(load).toHaveBeenCalledTimes(1);
      expect(streams()).toBeUndefined();
      atlas.setLife({ wind: 'calm' });
      await run(20);
      expect(load).toHaveBeenCalledTimes(1);
      atlas.setLife({ wind: 'storm' });
      await run(20);
      expect(load).toHaveBeenCalledTimes(2);
      expect(streams()!.flow!.small).toBeGreaterThan(0);
    });

    it('answers the mouse, a click and the ear, and is listed, while it runs', async () => {
      await open({ life: { time: 720, wind: 'storm' } });
      // They lie on the drawn streets, which a low tier goes without.
      vi.mocked(asciiPass).mockImplementation((_gl, programs) => {
        programs.roads ??= {} as never;
      });
      onTestFinished(() => void vi.mocked(asciiPass).mockReset());
      const update = vi.spyOn(LifeHoverController.prototype, 'update');
      vi.spyOn(TapCapture, 'captureTap').mockImplementation(
        (_point, tap, _frame, _reads, _attachment, _current, done) => {
          done(tap);
          return true;
        },
      );
      vi.mocked(lifeRaster).mockReturnValue({
        owners: new Uint32Array(0),
        life: new Uint8Array(0),
        revision: 1,
      } as NonNullable<ReturnType<typeof lifeRaster>>);
      const kind = vi.fn((): 'crown' | undefined => undefined);
      vi.spyOn(TouchModule, 'readGround').mockImplementation((_reads, place, _frame, done) =>
        done(kind() && ({ kind: kind(), at: place, feature: null, kindAt: kind } as never), null),
      );
      vi.spyOn(TouchModule, 'react').mockReturnValue(undefined);
      const ripple = vi.spyOn(TouchModule, 'ripple');
      const heard = vi.fn();
      atlas.on('interact', heard);
      // The stream starts in the middle of the view and runs east.
      const [water, house] = [[205, 150], [205, 20]] as const; // prettier-ignore
      const tap = () => input.intents!.tap([...water], 'touch');
      const named = (point: readonly [number, number]) => {
        input.intents!.hover([...point]);
        draw((at += 20));
        // Not before it is known what is there.
        expect(update.mock.lastCall![0]!.thing!(point)).toBeUndefined();
        const [camera, size] = [atlas.getCamera(), { width: 400, height: 300 }];
        labelFixture.reply!({
          point: [...point],
          foot: [...point],
          click: false,
          index: 0,
          camera,
          size,
        });
        return update.mock.lastCall![0]!.thing!(point);
      };
      // Once for the streams to load, and once for the legend to look.
      await run(1);
      await run(1);
      expect(atlas.getSurroundings().runoff!.loud).toBeGreaterThan(0);
      expect(lookFixture.look.mock.lastCall![1].runoff).toBe(true);
      expect(named(water)).toBe('Rainwater running down the street (simulated)');
      expect(named(house)).toBeUndefined();
      tap();
      expect(heard).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'water' }));
      expect(ripple.mock.lastCall![1].way[0]).toBeCloseTo(1);
      // What stands over it answers instead.
      kind.mockReturnValue('crown');
      tap();
      expect(ripple).toHaveBeenCalledTimes(1);
      kind.mockReturnValue(undefined);

      const dry = async () => {
        await run(1);
        expect(atlas.getSurroundings().runoff).toBeUndefined();
        expect(lookFixture.look.mock.lastCall![1].runoff).toBeFalsy();
        tap();
        expect(ripple).toHaveBeenCalledTimes(1);
      };
      past(1950);
      await dry();
      past(2026);
      await run(1);
      expect(atlas.getSurroundings().runoff).toBeDefined();
      atlas.setLife({ wind: 'calm' });
      await run(200);
      await dry();
    });
  });

  it("lights the characters in a storm's lightning, and only while someone watches it", async () => {
    const bounds: [number, number, number, number] = [123.1, 13.5, 123.3, 13.7];
    const { seed } = skyAnchor(bounds);
    const climate: ClimateConfig = {
      wind: [],
      default: { from: 90, strength: 'calm' },
      source: 'test',
      showers: { rainyDays: Array<number>(12).fill(28), source: 'test' },
    };
    const passing = (ms: number) =>
      showerAt(new Date(ms), seed, () => showerChance(climate.showers, 11))?.rain;
    // A strike at its brightest, while a shower passes.
    let clock = Date.UTC(2026, 10, 5);
    while (!passing(clock)) clock += 1000;
    while ((strikeAt(clock, seed)?.since ?? 1) > 0.01) clock += 5;
    clock += 1000 * LIGHTNING.rise;
    expect(passing(clock)).toBeGreaterThan(0);
    atlas.destroy();
    atlas = createAtlas(canvas, {
      tilesUrl: '/test.pmtiles',
      bounds,
      initialCamera: { lat: 13.6, lng: 123.2, zoom: 18 },
      minZoom: 7,
      year: 2026,
      timezone: 'Asia/Manila',
      lifeWorker: false,
      life: { time: 1320, wind: 'storm' },
      now: () => new Date(clock),
      climate,
    });
    await vi.dynamicImportSettled();
    let at = 100;
    const flash = () => {
      draw((at += 100));
      return vi.mocked(asciiPass).mock.calls.at(-1)![4].flash;
    };
    const lit = flash();
    expect(lit).toBeGreaterThan(0.5);
    // Its thunder is told of too, for as long as the storm lasts.
    const strike = strikeAt(clock, seed);
    expect(atlas.getSurroundings().strike).toEqual(strike);
    // By day it is weaker, and from high up there is none.
    atlas.setLife({ time: 720 });
    expect(flash()).toBeCloseTo(lit * (1 - LIGHTNING.day), 2);
    atlas.setLife({ time: 1320 });
    atlas.setCamera({ zoom: 12 });
    expect(flash()).toBe(0);
    atlas.setCamera({ zoom: 18 });
    // Only a storm has lightning, not a shower or any other wind.
    for (const [wind, shower] of [
      ['live', true],
      ['breeze', false],
    ] as const) {
      atlas.setLife({ wind });
      expect(flash()).toBe(0);
      expect(!!atlas.getRain()).toBe(shower);
      expect(atlas.getSurroundings().strike).toBeUndefined();
    }
    atlas.setLife({ wind: 'storm' });
    atlas.setFocus({ classes: ['park'], life: [] });
    expect(flash()).toBe(0);
    atlas.setFocus(null);
    expect(flash()).toBe(lit);
    // A typhoon's story brings its own, and two at once could flash too often.
    const typhoon = {
      name: '',
      still: 0,
      length: 10,
      acts: [{ kind: 'storm', winds: [] }],
    } as never;
    atlas.setScene(typhoon);
    expect(flash()).toBe(0);
    expect(atlas.getSurroundings().strike).toBeUndefined();
    atlas.setScene(null);
    expect(flash()).toBe(lit);
    // Whoever looks away in the middle of it leaves a dark map behind, not a pale one.
    visibility.watched = false;
    visibility.changed!(false);
    const draws = vi.mocked(asciiPass).mock.calls.length;
    expect([flash(), flash()]).toEqual([0, 0]);
    expect(vi.mocked(asciiPass)).toHaveBeenCalledTimes(draws + 1);
    visibility.watched = true;
    visibility.changed!(true);
    expect(flash()).toBe(lit);
    // The dogs are told of its thunder once that comes.
    const step = vi.spyOn(LifeWorld.prototype, 'step');
    const thunder = (seconds: number) => {
      clock += 1000 * seconds;
      flash();
      clock -= 1000 * seconds;
      return step.mock.calls.at(-1)![5]!.thunder;
    };
    expect([0, strike!.thunder].map(thunder)).toEqual([undefined, strike!.id]);
    // And the people of how wet the streets are, to speak of it.
    expect(step.mock.calls.at(-1)![5]!.wetStreets).toBeGreaterThan(0);
    expect(flash()).toBe(lit);
    // A strike that never lit the map has none, whatever the map shows by the time it would come.
    const strikes = () => {
      while ((strikeAt(clock, seed)?.since ?? 1) > 0.01) clock += 5;
      clock += 1000 * LIGHTNING.rise;
      return strikeAt(clock, seed)!;
    };
    for (const [hide, show] of [
      [() => atlas.setCamera({ zoom: 12 }), () => atlas.setCamera({ zoom: 18 })],
      [() => atlas.setFocus({ classes: ['park'], life: [] }), () => atlas.setFocus(null)],
      [() => atlas.setScene(typhoon), () => atlas.setScene(null)],
    ] as const) {
      hide();
      const hidden = strikes();
      expect(flash()).toBe(0);
      clock += 1000 * LIGHTNING.over;
      show();
      expect(flash()).toBe(0);
      expect(atlas.getSurroundings().strike).toBeUndefined();
      expect(thunder(hidden.thunder - LIGHTNING.over)).toBeUndefined();
    }
    // One that did is heard, unless the visitor looks away before its thunder comes.
    const seen = strikes();
    expect(flash()).toBeGreaterThan(0.5);
    atlas.setFocus({ classes: ['park'], life: [] });
    expect(thunder(seen.thunder)).toBe(seen.id);
    expect(atlas.getSurroundings().strike).toEqual(seen);
    clock += 1000 * LIGHTNING.over;
    for (const watched of [false, true]) {
      visibility.watched = watched;
      visibility.changed!(watched);
    }
    expect(thunder(seen.thunder - LIGHTNING.over)).toBeUndefined();
    expect(atlas.getSurroundings().strike).toBeUndefined();
    // Back at its light.
    clock -= 1000 * LIGHTNING.over;
    atlas.setFocus(null);
    expect(flash()).toBeGreaterThan(0.5);
    atlas.setReducedMotion(true);
    expect(flash()).toBe(0);
    expect(atlas.getSurroundings().strike).toBeUndefined();
  });

  it('has no mist without the pack key', async () => {
    atlas.destroy();
    atlas = createAtlas(canvas, {
      tilesUrl: '/test.pmtiles',
      bounds: [123.1, 13.5, 123.3, 13.7],
      initialCamera: { lat: 13.6, lng: 123.2, zoom: 18 },
      year: 2026,
      timezone: 'Asia/Manila',
      lifeWorker: false,
      life: { time: 5 * 60 + 40 },
      now: () => new Date('2026-11-05T04:00:00Z'),
    });
    await vi.dynamicImportSettled();
    draw(100);
    expect(vi.mocked(glyphPass).mock.calls.at(-1)![11]!.mist).toBe(0);
  });

  it('advances clouds only while watched and rebases motion and context transitions', () => {
    atlas.setLife({ enabled: false, wind: 'breeze' });
    const weather = () => vi.mocked(glyphPass).mock.calls.at(-1)![11]!;
    draw(100);
    const first = weather().cloudOffset!;
    draw(200);
    expect(weather().cloudOffset).toEqual(driftClouds(first, weather().wind!, 0.1, false));
    const frozen = weather().cloudOffset!;
    time = 210;
    visibility.watched = false;
    visibility.changed!(false);
    draw(5000);
    expect(weather().cloudOffset).toEqual(frozen);
    time = 10_000;
    visibility.watched = true;
    visibility.changed!(true);
    draw(10_020);
    expect(weather().cloudOffset).toEqual(driftClouds(frozen, weather().wind!, 0.02, false));
    atlas.setReducedMotion(true);
    const reduced = weather().cloudOffset!;
    draw(20_000);
    atlas.setCamera({ lng: 0.001 });
    draw(20_100);
    expect(weather().cloudOffset).toEqual(reduced);
    time = 30_000;
    atlas.setReducedMotion(false);
    draw(30_020);
    expect(weather().cloudOffset).toEqual(driftClouds(reduced, weather().wind!, 0.02, false));
    const beforeLoss = weather().cloudOffset!;
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    time = 40_000;
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    draw(40_020);
    expect(weather().cloudOffset).toEqual(driftClouds(beforeLoss, weather().wind!, 0.02, false));
    const beforeGap = weather().cloudOffset!;
    draw(50_000);
    expect(weather().cloudOffset).toEqual(
      driftClouds(beforeGap, weather().wind!, SKY.maxDt, false),
    );
  });

  it('updates cover on sun ticks from the shown moment and attenuates fresh moonlight', async () => {
    atlas.destroy();
    let date = new Date('2026-07-29T22:00:00Z');
    atlas = createAtlas(canvas, {
      tilesUrl: '/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lat: 0, lng: 0, zoom: 18 },
      year: 2026,
      life: { enabled: false, time: 'live', wind: 'breeze' },
      now: () => date,
      reducedMotion: true,
    });
    await vi.dynamicImportSettled();
    const seed = skyAnchor([-1, -1, 1, 1]).seed;
    const check = () => {
      const call = vi.mocked(glyphPass).mock.calls.at(-1)!;
      const day = daylight(solarPosition(date, 0, 0).altitude);
      const expected = cloudCover(date, seed, 0, day);
      expect(call[11]!.cloudCover).toBe(expected);
      expect(call[13]).toBeCloseTo(moonlight(date, 0, 0) * moonThrough(expected), 10);
      expect(call[11]!.rain).toBe(0);
    };
    draw(100);
    check();
    const cover = vi.mocked(glyphPass).mock.calls.at(-1)![11]!.cloudCover;
    date = new Date('2026-07-30T00:00:00Z');
    atlas.setCamera({ zoom: 17 });
    draw(200);
    expect(vi.mocked(glyphPass).mock.calls.at(-1)![11]!.cloudCover).toBe(cover);
    draw(1100);
    check();
    atlas.setCamera({ zoom: 18 });
    draw(2100);
    check();
    expect(moonlight(date, 0, 0)).toBeGreaterThan(0.1);
    atlas.setLife({ time: 720 });
    draw(2200);
    expect(vi.mocked(glyphPass).mock.calls.at(-1)![11]!.cloudCover).toBe(
      cloudCover(atCityMinutes(date, { lng: 0 }, 720), seed, 0, 1),
    );
  });
  it('closes the sky on a gray day, dry and without shadows, and opens it for whoever wants the sun', async () => {
    atlas.destroy();
    const from = Array.from({ length: 12 }, () => 1);
    atlas = createAtlas(canvas, {
      tilesUrl: '/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lat: 0, lng: 0, zoom: 18 },
      year: 2026,
      life: { enabled: false, time: 720, wind: 'live' },
      climate: {
        wind: [],
        default: { from: 90, strength: 'calm' },
        source: 'test',
        clouds: {
          looks: from.map((_, i) => (i < 6 ? 'rows' : 'heaps')),
          gray: from,
          source: 'test',
        },
      },
      now: () => new Date('2026-07-29T12:00:00Z'),
    });
    await vi.dynamicImportSettled();
    const said = vi.fn();
    atlas.on('showerchange', said);
    let at = 0;
    const sky = () => {
      draw((at += 20_000));
      return vi.mocked(glyphPass).mock.calls.at(-1)![11]!;
    };
    expect(sky()).toMatchObject({ gray: 1, cloudCover: 1, rain: 0, wet: 0, kind: undefined });
    expect(sky().clouds).toEqual(cloudField('heaps', 90));
    expect(atlas.getRain()).toBe('overcast');
    expect(atlas.getSurroundings().gray).toBe(1);
    // No rain, or the light of a sunrise, is asked for with an open sky.
    atlas.setLife({ rain: 'none' });
    expect(sky().gray).toBe(0);
    expect(sky().cloudCover).toBeLessThan(1);
    expect(atlas.getRain()).toBeUndefined();
    expect(said).toHaveBeenCalledWith(false);
    atlas.setLife({ rain: 'live', time: 'sunset' });
    expect(sky().gray).toBe(0);
    // One that is picked stays, and a storm has a sky of its own.
    atlas.setLife({ rain: 'overcast' });
    expect(sky()).toMatchObject({ gray: 1, rain: 0 });
    atlas.setLife({ wind: 'storm' });
    expect(sky()).toMatchObject({ gray: 0, cloudCover: 1 });
  });
  it('keeps ordinary agents when Wind or Time changes clear folklore', async () => {
    atlas.destroy();
    const original = InlineHosts.createConfiguredInlineHost,
      hosts: {
        host: Hosts.LifeHost;
        frame: MockInstance<() => void>;
        folklore: MockInstance<() => void>;
      }[] = [],
      person = { kind: 'person' as const, lng: 0, lat: 0, flap: 0 };
    vi.spyOn(LifeWorld.prototype, 'visible').mockReturnValue([person]);
    vi.spyOn(InlineHosts, 'createConfiguredInlineHost').mockImplementation((...args) => {
      const host = original(...args);
      const frame = vi.spyOn(host, 'invalidateFrame');
      const folklore = vi.spyOn(host, 'invalidateFolklore');
      hosts.push({ host, frame, folklore });
      return host;
    });
    atlas = createAtlas(canvas, {
      tilesUrl: '/tiles/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lng: 0, lat: 0, zoom: 18 },
      year: 2026,
      lifeWorker: false,
    });
    await vi.dynamicImportSettled();
    draw(100);
    const { host, frame, folklore } = hosts[0]!;
    expect(host.latest()?.agents).toEqual([person]);
    atlas.setLife({ wind: 'storm' });
    atlas.setLife({ time: 1320 });
    expect(host.latest()?.agents).toEqual([person]);
    expect(folklore).toHaveBeenCalledTimes(2);
    expect(frame).not.toHaveBeenCalled();
  });

  it('draws a folklore-only packet and clears visibility and haunts on inactive lifecycle gates', () => {
    vi.spyOn(LifeWorld.prototype, 'visible').mockReturnValue([]);
    vi.spyOn(LifeWorld.prototype, 'visibleFolklore').mockReturnValue({
      sprites: [
        {
          id: 'g',
          kind: 'ghost',
          lng: 0,
          lat: 0,
          heading: 0,
          pose: 'breath',
          alpha: 0.5,
          phase: 0,
          wisp: 0,
        },
      ],
      haunts: [{ id: 'g', lng: 0, lat: 0, radius: 8 }],
    });
    const changed = vi.fn();
    atlas.on('folklorechange', changed);
    draw(100);
    expect(changed).toHaveBeenCalledWith(true);
    expect(folkloreCapture.quads).toHaveLength(1);
    atlas.setFocus({ classes: [], life: [], folklore: true });
    draw(200);
    const spiritDraw = () => vi.mocked(folklorePass).mock.calls.at(-1)!;
    expect(spiritDraw()[5]!.folklore).toBe(true);
    const firstPulse = focusPulse(spiritDraw()[6]!, !spiritDraw()[7]);
    expect(spiritDraw()[6]).toBe(vi.mocked(glyphPass).mock.calls.at(-1)![8]);
    draw(300);
    expect(focusPulse(spiritDraw()[6]!, !spiritDraw()[7])).not.toBe(firstPulse);
    atlas.setFocus({ classes: [], life: ['people'] });
    draw(400);
    expect([...spiritDraw()[5]!.life]).toEqual(['people']);
    expect(spiritDraw()[5]!.folklore).toBe(false);
    atlas.setFocus(null);
    draw(500);
    expect(spiritDraw()[5]).toMatchObject({ folklore: false, mask: new Uint32Array(2) });
    expect(spiritDraw()[5]!.life.size).toBe(0);
    const draws = vi.mocked(folklorePass).mock.calls.length;
    visibility.watched = false;
    visibility.changed!(false);
    draw(600);
    expect(vi.mocked(folklorePass)).toHaveBeenCalledTimes(draws);
    visibility.watched = true;
    visibility.changed!(true);
    atlas.setLife({ enabled: false });
    expect(changed).toHaveBeenLastCalledWith(false);
    draw(700);
    expect(folkloreCapture.packet?.haunts ?? []).toEqual([]);
    atlas.setLife({ enabled: true });
    draw(800);
    expect(changed).toHaveBeenLastCalledWith(true);
    atlas.setReducedMotion(true);
    expect(changed).toHaveBeenLastCalledWith(false);
    draw(900);
    expect(spiritDraw()[7]).toBe(true);
  });
  it('emits fixture changes when only pedestrian head visibility changes', () => {
    const changed = vi.fn();
    atlas.on('fixtureschange', changed);
    vi.mocked(fixturePass).mockReturnValue({
      streetlights: false,
      trafficSignals: false,
      utilities: false,
    });
    draw(100);
    changed.mockClear();
    vi.mocked(fixturePass).mockReturnValue({
      streetlights: false,
      trafficSignals: false,
      utilities: false,
      pedestrianSignals: true,
    });
    draw(200);
    expect(changed).toHaveBeenCalledWith(expect.objectContaining({ pedestrianSignals: true }));
    changed.mockClear();
    draw(300);
    expect(changed).not.toHaveBeenCalled();
    vi.mocked(fixturePass).mockReturnValue({
      streetlights: false,
      trafficSignals: false,
      utilities: false,
    });
    draw(400);
    expect(changed).toHaveBeenCalledWith(expect.not.objectContaining({ pedestrianSignals: true }));
  });
  it('hands on each change of what is in sight, though the pass writes into its own', () => {
    const changed = vi.fn();
    atlas.on('fixtureschange', changed);
    const seasonal = { lanterns: false, bunting: false, installations: false, candles: false };
    const kept = { streetlights: false, trafficSignals: false, utilities: false, seasonal };
    vi.mocked(fixturePass).mockReturnValue(kept);
    draw(100);
    kept.utilities = seasonal.lanterns = true;
    draw(200);
    const [before, after] = changed.mock.calls.slice(-2).map(([visible]) => visible as typeof kept);
    expect(after).toEqual(kept);
    expect(after).not.toBe(before);
    expect(before!.utilities).toBe(false);
    expect(before!.seasonal.lanterns).toBe(false);
  });
  it('looks around at rest and on the move, four times a second, and tells what it sees', async () => {
    const seen = vi.fn();
    atlas.on('inviewchange', seen);
    draw(500);
    await vi.dynamicImportSettled();
    // The first look needs a read of the classes on screen, which comes a frame after it is asked.
    draw(1000);
    draw(1300);
    const looks = lookFixture.look.mock.calls.length;
    expect(looks).toBeGreaterThan(0);
    const [now, frame] = lookFixture.look.mock.calls.at(-1)!;
    expect(now).toBe(1300);
    expect(frame.camera.zoom).toBe(18);
    expect(frame.read.texels[0]).toBe(classId('road_mid'));
    const [west, south, east, north] = frame.bounds;
    expect([west < 0, south < 0, east > 0, north > 0]).toEqual([true, true, true, true]);
    // The screen's middle is in the part that was read, which keeps to the screen.
    const [col, row] = frame.read.toCell(0, 0);
    expect(col - frame.read.left).toBeCloseTo(frame.read.width / 2, -1);
    expect(row - frame.read.top).toBeCloseTo(frame.read.height / 2, -1);
    // No streets' program, no paint on them; no season, no shells.
    expect(frame.streets).toBe(false);
    expect(frame.fireworks).toBeUndefined();
    draw(1400);
    expect(lookFixture.look).toHaveBeenCalledTimes(looks);
    draw(1560);
    expect(lookFixture.look).toHaveBeenCalledTimes(looks + 1);
    lookFixture.report!({ seen: ['people'], installations: [] });
    expect(seen).toHaveBeenCalledExactlyOnceWith({ seen: ['people'], installations: [] });
  });
  it('hands the look-around all that the map draws there', async () => {
    atlas.destroy();
    const person = { kind: 'person' as const, lng: 0, lat: 0, flap: 0 };
    vi.spyOn(LifeWorld.prototype, 'visible').mockReturnValue([person]);
    const crowd = { cells: [{ agent: { ...person, lng: 0.001 } }] };
    vi.mocked(lifeRaster).mockReturnValue({
      owners: new Uint32Array(0),
      life: new Uint8Array(0),
      revision: 1,
      crowd,
    } as unknown as NonNullable<ReturnType<typeof lifeRaster>>);
    const life = new LifeBuilder().finish();
    // A streetlight that works, by the corner of the tile that has the view's middle.
    life.lamps = Float32Array.from([10, 10, 0, 3, 14, 10, 20, 10]);
    labelFixture.enabled = true;
    labelFixture.loaded = { mesh: { crowns: { count: 0 } } as TileMesh, labels: [], life };
    labelFixture.requests.mockImplementation(
      (_fbo: unknown, _attachment: unknown, _rect: unknown, done: (bytes: Uint8Array) => void) =>
        done(Uint8Array.from([classId('road_mid'), 0, 0, 0])),
    );
    onTestFinished(() => void labelFixture.requests.mockReset());
    const installations = [
      {
        id: 'tree',
        kind: 'christmas-tree' as const,
        label: 'Tree',
        at: [0, 0] as [number, number],
      },
    ];
    atlas = createAtlas(canvas, {
      tilesUrl: '/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lng: 0, lat: 0, zoom: 18 },
      year: 2026,
      lifeWorker: false,
      cityLife: {
        source: 'Synthetic calendar',
        seasons: [
          {
            id: 'winter',
            title: { en: 'Winter' },
            window: { from: { month: 12, day: 1 }, to: { month: 12, day: 31 } },
            fireworks: { label: 'Fireworks', variants: ['peony'] },
            installations,
          },
        ],
      } as unknown as NonNullable<Parameters<typeof createAtlas>[1]['cityLife']>,
      life: { time: 1320, season: 'winter', wind: 'storm' },
      now: () => new Date('2026-06-01T12:00:00Z'),
    });
    await vi.dynamicImportSettled();
    draw(100);
    await vi.dynamicImportSettled();
    for (const at of [500, 1000, 1500, 2000]) draw(at);
    const [, frame] = lookFixture.look.mock.calls.at(-1)!;
    expect(frame.agents).toEqual([expect.objectContaining(person)]);
    expect(frame.crowd).toBe(crowd.cells);
    expect(frame.tiles).toEqual([
      expect.objectContaining({
        tile: { z: 16, x: 32768, y: 32768 },
        mesh: labelFixture.loaded.mesh,
      }),
    ]);
    expect(frame.fixtures.map(({ kind }) => kind)).toContain('streetlight');
    expect(frame.lit).toBe(true);
    expect(frame.wet).toBeGreaterThan(0);
    expect(frame.moods).toBe(false);
    expect(frame.installations?.map(({ id, label }) => [id, label])).toEqual([['tree', 'Tree']]);
    expect(frame.fish).toMatchObject({ width: canvas.width, height: canvas.height, time: 2 });
    // Under a storm the lamps burn by day too.
    atlas.setLife({ enabled: false, time: 720, season: 'auto' });
    draw(2500);
    expect(lookFixture.look.mock.calls.at(-1)![1].lit).toBe(true);
    // By day, out of season and with nobody about, there is less of it.
    atlas.setLife({ wind: 'calm' });
    draw(3000);
    const [, later] = lookFixture.look.mock.calls.at(-1)!;
    expect(later).toMatchObject({ agents: [], lit: false, fish: undefined });
    expect(later.installations ?? []).toEqual([]);
  });
  it('has fireflies by the water after dark, but not by day, in rain or with Life off', async () => {
    atlas.destroy();
    // A row of trees south of the view's middle, 9 m from the water.
    const shoreTrees = Float32Array.from(
      Array.from({ length: 24 }, (_, i) => [20 + 16 * i, 60, 4, 0, 9]).flat(),
    );
    labelFixture.enabled = true;
    labelFixture.loaded = {
      mesh: { crowns: { count: 0 }, shoreTrees } as TileMesh,
      labels: [],
      life: new LifeBuilder().finish(),
    };
    labelFixture.requests.mockImplementation(
      (_fbo: unknown, _attachment: unknown, _rect: unknown, done: (bytes: Uint8Array) => void) =>
        done(Uint8Array.from([classId('grass'), 0, 0, 0])),
    );
    onTestFinished(() => void labelFixture.requests.mockReset());
    atlas = createAtlas(canvas, {
      tilesUrl: '/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lng: 0, lat: 0, zoom: 18 },
      year: 2026,
      lifeWorker: false,
      life: { time: 1200, wind: 'calm' },
      now: () => new Date('2026-06-01T12:00:00Z'),
    });
    await vi.dynamicImportSettled();
    draw(100);
    await vi.dynamicImportSettled();
    let at = 100;
    /** Where there are any after another 8 s. */
    const trees = () => {
      for (const until = at + 8000; at < until;) draw((at += 250));
      return lookFixture.look.mock.calls.at(-1)![1].fireflies ?? [];
    };
    const out = trees();
    expect(out.length).toBeGreaterThan(0);
    expect(out.length).toBeLessThanOrEqual(6);
    for (const [, lat] of out) expect(lat).toBeLessThan(0);
    // In a window without the focus too, where the flashlight still follows the mouse. The light is
    // still enough for its moths to stay.
    const touches = () => {
      vi.mocked(asciiPass).mock.lastCall![4].drawMoving!({} as never);
      return vi.mocked(drawMoving).mock.lastCall![3].touches!.map(({ id, at }) => [id, at]);
    };
    input.intents!.mouse!([150, 10]);
    trees();
    const flying = touches();
    expect(flying.length).toBeGreaterThan(1);
    visibility.watched = false;
    input.intents!.mouse!([150.5, 10]);
    draw(at + 16);
    expect(vi.mocked(asciiPass).mock.lastCall![4].light!.at).toEqual([150.5, 10]);
    expect(touches()).toHaveLength(flying.length);
    visibility.watched = true;
    input.intents!.mouse!(null);
    atlas.setLife({ wind: 'storm' });
    expect(trees()).toEqual([]);
    // Once the last drops have fallen.
    atlas.setLife({ wind: 'calm' });
    trees();
    trees();
    expect(trees()).toHaveLength(out.length);
    atlas.setLife({ time: 720 });
    expect(trees()).toEqual([]);
    atlas.setLife({ time: 1200, enabled: false });
    expect(trees()).toEqual([]);
  });
  it('has an LED screen go on to its next ad where it is clicked, and none in the past', async () => {
    atlas.destroy();
    atlas = createAtlas(canvas, {
      tilesUrl: '/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lng: 0, lat: 0, zoom: 19 },
      year: 2026,
      lifeWorker: false,
      life: { time: 1200, wind: 'calm' },
      screens: [{ id: 'corner', at: [0, 0], facing: 180 }],
      now: () => new Date('2026-06-01T12:00:00Z'),
    });
    const cues = vi.fn();
    atlas.on('cue', cues);
    await vi.dynamicImportSettled();
    draw(100);
    await vi.dynamicImportSettled();
    draw(400);
    const shown = () => {
      vi.mocked(asciiPass).mock.lastCall![4].drawMoving!({} as never);
      return vi.mocked(drawScreens).mock.lastCall![3].screens!;
    };
    expect(shown()).toHaveLength(1);
    const middle = [200, 150] as const;
    input.intents!.tap([middle[0] + 90, middle[1]], 'mouse');
    expect(cues).not.toHaveBeenCalled();
    input.intents!.tap([...middle], 'mouse');
    expect(cues).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ kind: 'jingle', asked: true, lng: 0, lat: 0 }),
    );
    atlas.setHistory({ stops: [{ year: 1950 }, { year: 2026 }], mapFrom: 2016 } as never);
    atlas.setYear(1950);
    draw(800);
    expect(shown()).toEqual([]);
    input.intents!.tap([...middle], 'mouse');
    expect(cues).toHaveBeenCalledOnce();
  });
  const defaultGetExtension = vi.fn(() => null);
  let canvas: HTMLCanvasElement,
    gl: WebGL2RenderingContext,
    atlas: Atlas,
    time: number,
    next: FrameRequestCallback;
  let resized: ResizeObserverCallback;
  const draw = (at: number) => {
    time = at;
    next(at);
  };
  const usePauseMode = async (mode: 'item' | 'all') => {
    atlas.destroy();
    atlas = createAtlas(canvas, {
      tilesUrl: '/tiles/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lat: 0, lng: 0, zoom: 18 },
      year: 2026,
      life: { time: 720, wind: 'storm' },
      lifeHoverPause: mode,
      lifeWorker: false,
    });
    await vi.dynamicImportSettled();
  };
  beforeEach(async () => {
    vi.clearAllMocks();
    folkloreCapture.quads = undefined;
    folkloreCapture.packet = undefined;
    labelFixture.enabled = false;
    ground.cls = 'road_mid';
    vi.mocked(overlayPass).mockReturnValue([]);
    visibility.watched = true;
    vi.mocked(lifeRaster).mockReturnValue(null);
    vi.mocked(lifePass).mockReset().mockReturnValue(0);
    time = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => time);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      next = callback;
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          resized = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    canvas = document.createElement('canvas');
    Object.defineProperties(canvas, {
      clientWidth: { value: 400, configurable: true },
      clientHeight: { value: 300, configurable: true },
    });
    gl = {
      COLOR_ATTACHMENT0: 100,
      getExtension: defaultGetExtension,
      getParameter: vi.fn(),
    } as unknown as WebGL2RenderingContext;
    vi.spyOn(canvas, 'getContext').mockReturnValue(gl);
    atlas = createAtlas(canvas, {
      tilesUrl: '/tiles/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lat: 0, lng: 0, zoom: 18 },
      year: 2026,
      life: { time: 720, wind: 'storm' },
      lifeHoverPause: 'all',
      // Between two strikes of its lightning.
      now: () => new Date('2026-06-01T04:00:00Z'),
    });
    await vi.dynamicImportSettled();
  });
  it.each(['item', 'all'] as const)(
    'queues a touch once and keeps picking while flights and reduced motion drop Life taps (%s)',
    async (mode) => {
      await usePauseMode(mode);
      const capture = vi
        .spyOn(TapCapture, 'captureTap')
        .mockImplementation((_point, tap, _frame, _reads, _attachment, _current, done) => {
          done(tap);
          return true;
        });
      vi.mocked(lifeRaster).mockReturnValue({
        owners: new Uint32Array(0),
        life: new Uint8Array(0),
        revision: 1,
      } as NonNullable<ReturnType<typeof lifeRaster>>);
      const step = vi.spyOn(LifeWorld.prototype, 'step');
      draw(100);
      input.intents!.tap([20, 20], 'touch');
      draw(140);
      expect(step.mock.calls.at(-1)![12]).toHaveLength(1);
      draw(180);
      expect(step.mock.calls.at(-1)![12]).toBeUndefined();
      atlas.flyTo({ lng: 0.01 });
      input.intents!.tap([20, 20], 'touch');
      expect(capture).toHaveBeenCalledOnce();
      atlas.setReducedMotion(true);
      input.intents!.tap([20, 20], 'mouse');
      expect(capture).toHaveBeenCalledOnce();
    },
  );
  afterEach(() => {
    atlas.destroy();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  it('draws what stands still less often than whoever moves, unless the map does', async () => {
    const freshness: boolean[] = [];
    vi.mocked(asciiPass).mockImplementation((_gl, programs, _scene, _targets, { fresh }) => {
      programs.ascii ??= {} as never;
      freshness.push(fresh);
    });
    onTestFinished(() => void vi.mocked(asciiPass).mockReset());
    // The drawings are fetched after the first frame.
    draw(1000);
    await vi.dynamicImportSettled();
    let at = 1000;
    for (let i = 0; i < 90; i++) draw((at += 33));
    vi.mocked(selectPass).mockClear();
    freshness.length = 0;
    for (let i = 0; i < 12; i++) draw((at += 33));
    expect(freshness.join()).toContain('true,false,false,true');
    expect(selectPass).toHaveBeenCalledTimes(freshness.filter(Boolean).length);
    // A map that moves is drawn whole every time.
    freshness.length = 0;
    for (let i = 1; i < 5; i++) {
      atlas.setCamera({ lat: 0, lng: i / 1e4, zoom: 18 });
      draw((at += 33));
    }
    expect(freshness).toEqual([true, true, true, true]);
  });

  it('delivers pointer departure after a long pause, zero-time frame and busy rejection', async () => {
    const original = InlineHosts.createConfiguredInlineHost;
    const requests: FrameInput[] = [];
    let reject = false;
    vi.spyOn(InlineHosts, 'createConfiguredInlineHost').mockImplementation(
      (world, profiler, clock) => {
        const host = original(world, profiler, clock);
        const request = host.request.bind(host);
        host.request = (frame) => {
          requests.push(frame);
          if (reject) {
            reject = false;
            return false;
          }
          return request(frame);
        };
        return host;
      },
    );
    await usePauseMode('all');
    vi.spyOn(TapCapture, 'captureTap').mockImplementation(
      (_point, tap, _frame, _reads, _attachment, _current, done) => {
        done(tap);
        return true;
      },
    );
    vi.mocked(lifeRaster).mockReturnValue({
      owners: new Uint32Array(0),
      life: new Uint8Array(0),
      revision: 1,
    } as NonNullable<ReturnType<typeof lifeRaster>>);
    draw(100);
    input.intents!.tap([20, 20], 'mouse');
    draw(140);
    visibility.watched = false;
    visibility.changed!(false);
    time = 30_140;
    input.intents!.pointerActivity!(true);
    visibility.watched = true;
    visibility.changed!(true);
    draw(30_140);
    expect(requests.at(-1)!.step.dt).toBe(0);
    expect(requests.at(-1)!.step.tapPointer).toEqual({ revision: 1, left: true });
    reject = true;
    draw(30_180);
    expect(requests.at(-1)!.step.tapPointer).toEqual({ revision: 1, left: true });
    draw(30_220);
    expect(requests.at(-1)!.step.tapPointer).toEqual({ revision: 1, left: true });
    draw(30_260);
    expect(requests.at(-1)!.step.tapPointer).toBeUndefined();
  });
  it('takes a click where nobody has been drawn yet', async () => {
    await usePauseMode('all');
    const capture = vi.spyOn(TapCapture, 'captureTap').mockReturnValue(true);
    draw(100);
    input.intents!.tap([20, 20], 'mouse');
    const [, , { owners, life }] = capture.mock.lastCall!;
    expect(owners.length).toBeGreaterThan(0);
    expect(owners.every((owner) => owner === 0)).toBe(true);
    expect(life).toHaveLength(owners.length * 4);
  });
  it('tells the simulation whether the wind is one for kites, as the visitor has it', async () => {
    const original = InlineHosts.createConfiguredInlineHost;
    const days: unknown[] = [];
    vi.spyOn(InlineHosts, 'createConfiguredInlineHost').mockImplementation((...options) => {
      const host = original(...options);
      const request = host.request.bind(host);
      host.request = (frame) => {
        days.push(frame.visible[3]!.field?.kites);
        return request(frame);
      };
      return host;
    });
    await usePauseMode('all');
    let at = 100;
    for (const [wind, windy] of [
      ['breeze', true],
      ['storm', false],
      ['gusty', true],
      ['calm', false],
    ] as const) {
      // prettier-ignore
      atlas.setLife({ wind });
      draw((at += 40));
      expect(days.at(-1), wind).toMatchObject({ windy });
    }
  });
  it('captures night-season fireworks and consumes a chosen launch receipt once', async () => {
    atlas.destroy();
    atlas = createAtlas(canvas, {
      tilesUrl: '/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lat: 0, lng: 0, zoom: 21 },
      year: 2026,
      cityLife: {
        source: 'Synthetic calendar',
        seasons: [
          {
            id: 'new-year',
            title: { en: 'New Year' },
            window: { from: { month: 12, day: 31 }, to: { month: 1, day: 1 } },
            fireworks: { label: 'Fireworks', variants: ['peony'] },
          },
        ],
      },
      life: { time: 1320, season: 'new-year' },
    });
    await vi.dynamicImportSettled();
    const capture = vi
      .spyOn(TapCapture, 'captureTap')
      .mockImplementation((_point, tap, _frame, _reads, _attachment, _current, done) => {
        done(tap);
        return true;
      });
    vi.mocked(lifeRaster).mockReturnValue({
      owners: new Uint32Array(0),
      life: new Uint8Array(0),
      revision: 1,
    } as NonNullable<ReturnType<typeof lifeRaster>>);
    draw(100);
    input.intents!.tap([200, 150], 'touch');
    expect(capture.mock.calls.at(-1)![1].firework).toBe(true);
    draw(140);
    const requests = vi.mocked(fireworksPass).mock.calls.at(-1)![11];
    expect(requests).toHaveLength(1);
    expect(Number.isFinite(requests![0]!.time)).toBe(true);
    expect(requests![0]!.at[0]).toBeCloseTo(0, 10);
    expect(requests![0]!.at[1]).toBeCloseTo(0, 10);
    draw(180);
    expect(vi.mocked(fireworksPass).mock.calls.at(-1)![11]).toBeUndefined();
    atlas.setLife({ time: 720 });
    draw(220);
    input.intents!.tap([200, 150], 'touch');
    expect(capture.mock.calls.at(-1)![1].firework).toBeUndefined();
    atlas.setLife({ time: 1320, season: 'unknown' });
    draw(260);
    input.intents!.tap([200, 150], 'touch');
    expect(capture.mock.calls.at(-1)![1].firework).toBeUndefined();
  });
  it('knows a listed church and what opens facts, also by a part of them', async () => {
    atlas.destroy();
    labelFixture.enabled = true;
    const interactive = vi.fn(({ id }: { id: string }) => id === 'osm:way/7');
    atlas = createAtlas(canvas, {
      tilesUrl: '/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lat: 0, lng: 0, zoom: 20 },
      year: 2026,
      interactive,
      cityLife: { source: 'Fixture', sounds: { bells: { places: ['osm:way/7'] } } },
    });
    await vi.dynamicImportSettled();
    vi.spyOn(TapCapture, 'captureTap').mockImplementation(
      (_point, tap, _frame, _reads, _attachment, _current, done) => {
        done(tap);
        return true;
      },
    );
    vi.mocked(lifeRaster).mockReturnValue({
      owners: new Uint32Array(0),
      life: new Uint8Array(0),
      revision: 1,
    } as NonNullable<ReturnType<typeof lifeRaster>>);
    vi.spyOn(TouchModule, 'readGround').mockImplementation((_reads, at, _frame, done) =>
      done(
        { kind: 'building', at, feature: { id: 'osm:way/1', class: 'building' } } as never,
        null,
      ),
    );
    const react = vi.spyOn(TouchModule, 'react').mockReturnValue(undefined);
    // What answers comes with the drawings, after the first frame.
    draw(100);
    await vi.dynamicImportSettled();
    draw(140);
    input.intents!.tap([200, 150], 'touch');
    const { rings, factual } = react.mock.lastCall![1];
    const church = { id: 'osm:way/7', class: 'building_religious' };
    const tower = { id: 'osm:way/8', class: 'building_part', parentId: church.id };
    const house = { id: 'osm:way/9', class: 'building' };
    expect([church, tower, house].map(rings)).toEqual([true, true, false]);
    expect([church, tower, house].map(factual)).toEqual([true, true, false]);
  });
  describe('what answers a click on the ground', () => {
    const mood = { mood: 'wave', from: 0.1, to: 0.5 } as const;
    const answers = async (kind: 'grass' | 'building', zoom = 20, sign?: true) => {
      vi.spyOn(TapCapture, 'captureTap').mockImplementation(
        (_point, tap, _frame, _reads, _attachment, _current, done) => {
          done(tap);
          return true;
        },
      );
      vi.mocked(lifeRaster).mockReturnValue({
        owners: new Uint32Array(0),
        life: new Uint8Array(0),
        revision: 1,
      } as NonNullable<ReturnType<typeof lifeRaster>>);
      vi.spyOn(TouchModule, 'readGround').mockImplementation((_reads, at, _frame, done) =>
        done({ kind, at, feature: null } as never, null),
      );
      vi.spyOn(TouchModule, 'react').mockImplementation(({ at }) => ({
        touches: [
          { at, seconds: 1, layer: 'over', key: 'it', bubble: { ...mood, ...(sign && { sign }) } },
        ],
        reply: kind === 'grass' ? { kind } : ({ kind: 'knock' } as never),
      }));
      atlas.setCamera({ zoom });
      draw(100);
      await vi.dynamicImportSettled();
      draw(400);
      const [heard, shown] = [vi.fn(), vi.fn()];
      atlas.on('interact', heard);
      atlas.on('emojichange', shown);
      input.intents!.tap([200, 150], 'touch');
      return { heard, shown };
    };

    it('is heard at once, and has its bubble while it lasts', async () => {
      const { heard, shown } = await answers('building');
      expect(heard).toHaveBeenCalledOnce();
      draw(450);
      expect(shown).not.toHaveBeenCalled();
      draw(600);
      expect(shown.mock.lastCall![0]).toMatchObject([{ id: 'touch/1', mood: 'wave' }]);
      draw(950);
      expect(shown.mock.lastCall![0]).toEqual([]);
      expect(heard).toHaveBeenCalledOnce();
    });

    it.each([
      ['has no bubble from farther out', undefined, 0],
      ['has one there if it is a sign', true, 1],
    ] as const)('%s', async (_name, sign, times) => {
      const { shown } = await answers('building', SIGN_ZOOM, sign);
      draw(600);
      expect(shown).toHaveBeenCalledTimes(times);
    });

    it('waits on a lawn for what else may answer', async () => {
      const { heard } = await answers('grass');
      expect(heard).not.toHaveBeenCalled();
      for (const at of [440, 480, 520]) draw(at);
      expect(heard.mock.calls).toEqual([[expect.objectContaining({ kind: 'grass' })]]);
    });

    it.each([
      ['Life off', () => (atlas.setLife({ enabled: false }), draw(640))],
      ['a lost context', () => canvas.dispatchEvent(new Event('webglcontextlost'))],
    ])('is gone with %s', async (_name, end) => {
      const { shown } = await answers('building');
      draw(600);
      expect(shown).toHaveBeenCalledOnce();
      end();
      expect(shown.mock.lastCall![0]).toEqual([]);
    });
  });
  describe('a quick drag', () => {
    const drag = { from: [60, 150], to: [260, 150], speed: 2 } as const;
    const flick = () => input.intents!.flick!({ ...drag, from: [...drag.from], to: [...drag.to] });
    const ready = async () => {
      const frames: FrameInput[] = [];
      const createInline = InlineHosts.createConfiguredInlineHost;
      vi.spyOn(InlineHosts, 'createConfiguredInlineHost').mockImplementation((...args) => {
        const host = createInline(...args),
          request = host.request.bind(host);
        host.request = (frame) => (frames.push(frame), request(frame));
        return host;
      });
      vi.spyOn(TouchModule, 'readWay').mockImplementation((_reads, _roll, _frame, done) =>
        done(undefined),
      );
      const carry = vi
        .spyOn(TouchModule, 'carry')
        .mockReturnValue({ touches: [], trees: 0.4, blades: 0.1 });
      await usePauseMode('item');
      draw(100);
      await vi.dynamicImportSettled();
      draw(200);
      const heard = vi.fn();
      atlas.on('interact', heard);
      return { frames, carry, heard, gust: () => frames.at(-1)!.step.gust };
    };
    const drawnWind = () => vi.mocked(glyphPass).mock.calls.at(-1)![11]!.cursorWind;

    it('lets a gust loose that rolls by itself over the map and whoever is there', async () => {
      const { frames, carry, heard, gust } = await ready();
      expect([gust(), drawnWind()]).toEqual([undefined, undefined]);
      flick();
      expect(heard.mock.calls).toEqual([
        [expect.objectContaining({ kind: 'gust', trees: 0.4, blades: 0.1, again: 0 })],
      ]);
      expect(carry.mock.lastCall![2]).toMatchObject({ zoom: 18, past: false, kite: false });
      draw(500);
      const early = gust()!;
      expect(early.dir[0]).toBeCloseTo(1);
      expect(early.roll).toBeDefined();
      expect(frames.at(-1)!.step).not.toHaveProperty('pointer');
      expect(drawnWind()).toMatchObject({ roll: true, strength: early.strength });
      draw(1500);
      expect(gust()!.lngLat[0]).toBeGreaterThan(early.lngLat[0]);
      expect(gust()!.roll).toBe(early.roll);
      draw(3500);
      expect([gust(), drawnWind()]).toEqual([undefined, undefined]);
    });

    it.each([
      ['with reduced motion', () => atlas.setReducedMotion(true)],
      ['with Life off', () => atlas.setLife({ enabled: false })],
      ['from far out', () => atlas.setCamera({ zoom: 16 })],
    ])('makes no wind %s', async (_name, quiet) => {
      const { frames, heard } = await ready();
      quiet();
      draw(300);
      const sent = frames.length;
      flick();
      draw(500);
      expect(heard).not.toHaveBeenCalled();
      expect(frames.slice(sent).some(({ step }) => step.gust)).toBe(false);
      expect(vi.mocked(glyphPass).mock.calls.at(-1)?.[11]?.cursorWind).toBeUndefined();
    });
  });
  describe('the flashlight', () => {
    let at: number;
    /** Zoomed in at this hour, with what each step was told, and what was heard. */
    const open = async (more: Partial<AtlasOptions> = {}) => {
      const steps: FrameInput['step'][] = [];
      const createInline = InlineHosts.createConfiguredInlineHost;
      vi.spyOn(InlineHosts, 'createConfiguredInlineHost').mockImplementation((...args) => {
        const host = createInline(...args),
          request = host.request.bind(host);
        host.request = (frame) => (steps.push(frame.step), request(frame));
        return host;
      });
      atlas.destroy();
      atlas = createAtlas(canvas, {
        tilesUrl: '/test.pmtiles',
        bounds: [-1, -1, 1, 1],
        initialCamera: { lat: 0, lng: 0, zoom: 20 },
        year: 2026,
        life: { time: 1320 },
        lifeWorker: false,
        ...more,
      });
      const heard = vi.fn();
      atlas.on('interact', heard);
      await vi.dynamicImportSettled();
      // It comes with the drawings, after the first frame.
      draw(1000);
      await vi.dynamicImportSettled();
      draw((at = 1040));
      return { steps, heard };
    };
    const run = (ms: number) => {
      for (const end = at + ms; at < end;) draw((at += 40));
    };
    const point = (to: [number, number] | null) => input.intents!.mouse!(to);
    const beam = () => vi.mocked(asciiPass).mock.lastCall![4].light;
    const day = { life: { time: 720 } };

    it('asks for no more pictures than usual once it lies still, for all its moths', async () => {
      await open();
      vi.mocked(asciiPass).mockImplementation(
        (_gl, programs) => void (programs.ascii ??= {} as never),
      );
      onTestFinished(() => void vi.mocked(asciiPass).mockReset());
      const seconds = (n: number) => {
        for (const end = at + n * 1000; at < end;) draw((at += 1000 / 60));
      };
      point([200, 150]);
      seconds(6);
      expect(beam()).toBeDefined();
      expect(atlas.getStats().fps).toBeLessThan(35);
    });

    it('follows the mouse by night, and the simulation knows where it is', async () => {
      const { steps, heard } = await open();
      run(200);
      expect([beam(), steps.at(-1)!.acts]).toEqual([undefined, undefined]);
      point([120, 90]);
      run(400);
      expect(beam()).toMatchObject({ at: [120, 90], strength: 1 });
      const { light } = steps.at(-1)!.acts!;
      atlas.project([...light!.at]).forEach((px, i) => expect(px).toBeCloseTo([120, 90][i]!, 1));
      point(null);
      run(400);
      expect([beam(), steps.at(-1)!.acts]).toEqual([undefined, undefined]);
      expect(heard).not.toHaveBeenCalled();
    });

    it.each([
      ['by day', day, () => {}],
      ['from far out', {}, () => atlas.setCamera({ zoom: 16 })],
      ['once it is off', {}, () => atlas.setFlashlight(false)],
      ['where it was off from the start', { flashlight: false }, () => {}],
      ['under a legend focus', {}, () => atlas.setFocus({ classes: ['park'], life: [] })],
    ])('does not shine %s', async (_name, more, change) => {
      const { steps } = await open(more);
      change();
      point([120, 90]);
      run(400);
      expect([beam(), steps.at(-1)?.acts]).toEqual([undefined, undefined]);
    });

    it('shines with nobody to see it while the map is at rest', async () => {
      vi.mocked(asciiPass).mockImplementation((_gl, programs) => {
        programs.ascii ??= {} as never;
      });
      onTestFinished(() => void vi.mocked(asciiPass).mockReset());
      const { steps } = await open({ reducedMotion: true });
      const told = steps.length;
      point([120, 90]);
      draw((at += 16));
      expect(beam()).toMatchObject({ at: [120, 90], strength: 1 });
      const printed = vi.mocked(asciiPass).mock.calls.length;
      // It costs a picture only when it moves, and what stands still is not drawn again for it.
      run(400);
      expect(asciiPass).toHaveBeenCalledTimes(printed);
      const ground = vi.mocked(glyphPass).mock.calls.length;
      point([140, 90]);
      draw((at += 16));
      expect(beam()).toMatchObject({ at: [140, 90] });
      expect(asciiPass).toHaveBeenCalledTimes(printed + 1);
      expect(vi.mocked(asciiPass).mock.lastCall![4].fresh).toBe(false);
      expect(glyphPass).toHaveBeenCalledTimes(ground);
      expect(steps).toHaveLength(told);
    });

    it('is heard when it is switched where it can shine', async () => {
      const { heard } = await open();
      point([120, 90]);
      run(400);
      atlas.setFlashlight(true);
      expect(heard).not.toHaveBeenCalled();
      atlas.setFlashlight(false);
      atlas.setFlashlight(true);
      expect(heard.mock.calls).toMatchObject([
        [{ kind: 'flashlight', on: false }],
        [{ kind: 'flashlight', on: true }],
      ]);
      const { lng, lat } = heard.mock.lastCall![0] as Record<'lng' | 'lat', number>;
      atlas.project([lng, lat]).forEach((px, i) => expect(px).toBeCloseTo([120, 90][i]!, 1));
    });

    it('is switched by day without a sound', async () => {
      const { heard } = await open(day);
      atlas.setFlashlight(false);
      expect(heard).not.toHaveBeenCalled();
    });
  });
  describe('the streetlights', () => {
    const [x, y] = [232, 170] as const;
    const lamp: [number, number] = [x, y];
    const person = { kind: 'person', inspectionId: 7, lng: 0, lat: 0, flap: 0 } as const;
    let at: number;
    /** What is on the ground there. */
    let under: FeatureInfo | null;
    /** One lamp on the map, by night. */
    const night = async (more: Partial<AtlasOptions> = {}, builder = new LifeBuilder()) => {
      under = null;
      atlas.destroy();
      labelFixture.enabled = true;
      // Its head is over it, and the middle of its street to the south. A unit is 2 px at this zoom.
      const [east, south] = [(x - 200) / 2, (y - 150) / 2];
      const lamps = [east, south, LampState.working, 0, east, south, east, south + 20];
      labelFixture.loaded = {
        mesh: { crowns: { count: 0 } },
        labels: [],
        life: { ...builder.finish(), lamps: Float32Array.from(lamps) },
      } as unknown as LoadedTile;
      onTestFinished(() => void (labelFixture.loaded = undefined));
      atlas = createAtlas(canvas, {
        tilesUrl: '/test.pmtiles',
        bounds: [-1, -1, 1, 1],
        initialCamera: { lat: 0, lng: 0, zoom: 20 },
        year: 2026,
        life: { time: 1320 },
        lifeWorker: false,
        ...more,
      });
      await vi.dynamicImportSettled();
      vi.spyOn(LifeWorld.prototype, 'visible').mockReturnValue([person]);
      vi.spyOn(TapCapture, 'captureTap').mockImplementation(
        (_point, tap, _frame, _reads, _attachment, _current, done) => {
          done(tap);
          return true;
        },
      );
      vi.spyOn(TouchModule, 'readGround').mockImplementation((_reads, _at, _frame, done) =>
        done(undefined, under),
      );
      vi.mocked(lifeRaster).mockReturnValue({
        owners: new Uint32Array(0),
        life: new Uint8Array(0),
        revision: 1,
      } as NonNullable<ReturnType<typeof lifeRaster>>);
      // What switches them comes with the drawings, after the first frame.
      draw(1000);
      await vi.dynamicImportSettled();
      draw((at = 1040));
      const heard = vi.fn();
      atlas.on('interact', heard);
      return heard;
    };
    const run = (ms: number, frame = 40) => {
      for (const end = at + ms; at < end;) draw((at += frame));
    };
    const past = () => {
      atlas.setHistory({ stops: [{ year: 1950 }, { year: 2026 }], mapFrom: 2016 } as never);
      atlas.setYear(1950);
    };
    const tap = (point = lamp) => input.intents!.tap(point, 'mouse');
    const drawn = () => vi.mocked(lightPass).mock.lastCall!;
    /** Of the lamps: what arcs at a line that is down has none. */
    const lit = () => drawn()[4].filter(({ headless }) => !headless).length;

    it('go off and on again at a click, and are heard', async () => {
      const heard = await night();
      expect(lit()).toBe(1);
      expect(input.intents!.poking!(lamp, 'mouse')).toBe(true);
      tap();
      run(40);
      expect(lit()).toBe(0);
      tap();
      run(1000);
      expect(lit()).toBe(1);
      expect(heard.mock.calls).toMatchObject([
        [{ kind: 'lamp', on: false }],
        [{ kind: 'lamp', on: true }],
      ]);
      const { lng, lat } = heard.mock.lastCall![0] as Record<'lng' | 'lat', number>;
      atlas.project([lng, lat]).forEach((px, i) => expect(px).toBeCloseTo(lamp[i]!, 1));
    });

    it('count every quick click, however late the picture says that they are the lamp’s', async () => {
      const heard = await night();
      const reads: (() => void)[] = [];
      vi.mocked(TouchModule.readGround).mockImplementation((_reads, _at, _frame, done) => {
        reads.push(() => done(undefined, under));
      });
      const click = (clicked: number) => input.intents!.tap(lamp, 'mouse', clicked);
      for (const ms of [0, 150, 300]) click(ms);
      expect([reads.length, heard.mock.calls.length]).toEqual([1, 0]);
      run(3000);
      reads[0]!();
      expect(heard.mock.calls).toMatchObject([false, true, false].map((on) => [{ kind: 'lamp', on }])); // prettier-ignore
      // The next ones wait for nothing; by their own clock they are quick, though the map is not.
      run(3000);
      click(450);
      run(3000);
      click(600);
      expect(reads).toHaveLength(1);
      expect(heard.mock.lastCall![0]).toMatchObject({ kind: 'outage', on: true });
    });

    it.each([
      ['with Life', {}],
      ['with the map at rest', { reducedMotion: true }],
    ])(
      'leave a click to a landmark under them, and a double tap its zoom, %s',
      async (_name, more) => {
        const heard = await night({ ...more, interactive: ({ id }) => id === 'feature/7' });
        const clicked = vi.fn();
        atlas.on('click', clicked);
        const click = (index: number) => {
          under = { id: `feature/${index}`, class: 'building', height: 6 };
          tap();
          const size = { width: 400, height: 300 };
          const at = { point: lamp, foot: lamp, camera: atlas.getCamera(), size };
          labelFixture.reply!({ ...at, click: true, index });
        };
        click(7);
        expect(heard).not.toHaveBeenCalled();
        expect(clicked.mock.lastCall![0]).toMatchObject({ featureId: 'feature/7' });
        expect(input.intents!.poking!(lamp, 'mouse')).toBe(false);
        click(8);
        expect(heard.mock.calls).toMatchObject([[{ kind: 'lamp', on: false }]]);
        expect(clicked.mock.lastCall![0]).toMatchObject({ featureId: null });
        expect(input.intents!.poking!(lamp, 'mouse')).toBe(true);
      },
    );

    describe('in a plaza with facts', () => {
      const plaza = { id: 'feature/7', class: 'paving' };
      const statue = { id: 'feature/7', class: 'monument' };
      type Found = Partial<Parameters<Parameters<typeof TapCapture.captureTap>[6]>[0]>;
      const open = async (more: Partial<AtlasOptions> = {}) => {
        labelFixture.open = 7;
        onTestFinished(() => void (labelFixture.open = 0));
        await night({ ...more, interactive: ({ id }) => id === 'feature/7' });
        const clicked = vi.fn();
        atlas.on('click', clicked);
        const pick = (point: [number, number]) => {
          const size = { width: 400, height: 300 };
          labelFixture.reply!({ point, foot: point, camera: atlas.getCamera(), size, click: true, index: 7 }); // prettier-ignore
        };
        const facts = () =>
          clicked.mock.calls.map(([{ featureId }]) => (featureId ? 'facts' : 'none'));
        return { pick, facts };
      };
      /** What a click finds: who is there, or what lies there. */
      const finds = (found: Found | undefined, ground?: { kind: string }, feature = plaza) => {
        vi.mocked(TapCapture.captureTap).mockImplementation(
          (_point, tap, _frame, _reads, _attachment, _current, done) => {
            done(found && { ...tap, ...found });
            return true;
          },
        );
        vi.mocked(TouchModule.readGround).mockImplementation((_reads, at, _frame, done) => {
          const there = {
            kindAt: () => ground?.kind,
            classAt: () => feature.class,
            sameAt: () => true,
            readAt: () => true,
          };
          done(ground && ({ ...ground, ...there, at, feature } as never), feature);
        });
      };
      const beside: [number, number] = [x + 60, y];
      const pond = { id: 'feature/9', class: 'water_area' };
      const hut = { id: 'feature/9', class: 'building' };

      it.each<[string, 'facts' | 'none', () => void, [number, number]?]>([
        ['somebody there', 'none', () => finds({ agent: 0 })],
        ['somebody of a crowd', 'none', () => finds({ crowd: true })],
        ['a ghost', 'none', () => finds({ folklore: 'ghost' })],
        ['a candle', 'none', () => finds({ candle: { key: 'one', at: [0, 0] } })],
        ['a ride', 'none', () => finds({ carnival: { key: 'one', at: [0, 0] } })],
        ['a tree', 'none', () => finds({}, { kind: 'crown' })],
        ['a pond in it', 'none', () => finds({}, { kind: 'water' }, pond)],
        ['a small building in it', 'none', () => finds({}, { kind: 'building' }, hut)],
        ['a building with facts itself', 'facts', () => finds({}, { kind: 'building' })],
        ['a streetlight', 'none', () => finds({}), lamp],
        ['a streetlight by its statue', 'facts', () => finds({}, undefined, statue), lamp],
        ['its paving', 'facts', () => finds({})],
        ['its lawn', 'facts', () => finds({}, { kind: 'grass' })],
        ['a flood on it', 'facts', () => finds({}, { kind: 'flood' })],
        ['water that has facts itself', 'facts', () => finds({}, { kind: 'water' })],
        ['a picture that has changed since', 'facts', () => finds(undefined)],
      ])('a click on %s opens: %s', async (_what, expected, prepare, point = beside) => {
        const { pick, facts } = await open();
        const found = vi.spyOn(LifeWorld.prototype, 'visible').mockReturnValue([person]);
        run(80);
        prepare();
        tap(point);
        pick(point);
        expect(facts()).toEqual([expected]);
        found.mockRestore();
      });

      it.each<[string, FeatureInfo, 'facts' | 'none']>([
        ['parol', plaza, 'none'],
        ['parol', statue, 'none'],
        ['new-year-horns', plaza, 'none'],
        ['new-year-horns', statue, 'facts'],
        ['new-year-rocket', plaza, 'facts'],
        ['assembly-wave', plaza, 'none'],
        ['flags', plaza, 'none'],
        ['flags', statue, 'facts'],
        ['undas-candle', plaza, 'facts'],
      ])('what a season answers (%s) on %o opens: %s', async (of, feature, expected) => {
        const { pick, facts } = await open();
        finds({}, undefined, feature);
        const festive = vi.spyOn(EventsModule, 'tapFestive').mockReturnValue(of as 'parol');
        tap(beside);
        pick(beside);
        expect(facts()).toEqual([expected]);
        festive.mockRestore();
      });

      it('opens a building that the click is found to be on, though what answered is beside it', async () => {
        const { pick, facts } = await open();
        const clickOn = (answer: 'flags' | undefined, ground?: { kind: string }) => {
          finds({}, ground, hut);
          const festive = vi.spyOn(EventsModule, 'tapFestive').mockReturnValue(answer);
          tap(beside);
          pick(beside);
          festive.mockRestore();
          return facts().at(-1);
        };
        expect(clickOn('flags')).toBe('none');
        expect(clickOn(undefined, { kind: 'building' })).toBe('none');
        // Now the place is a building.
        labelFixture.open = 0;
        expect(clickOn('flags')).toBe('facts');
        expect(clickOn(undefined, { kind: 'building' })).toBe('facts');
        expect(clickOn(undefined, { kind: 'crown' })).toBe('none');
      });

      it('waits until it is known who is there, whichever is known first', async () => {
        const { pick, facts } = await open();
        let answer: (() => void) | undefined;
        vi.mocked(TapCapture.captureTap).mockImplementation(
          (_point, tap, _frame, _reads, _attachment, _current, done) => {
            answer = () => done({ ...tap, crowd: true });
            return true;
          },
        );
        tap(beside);
        pick(beside);
        expect(facts()).toEqual([]);
        answer!();
        expect(facts()).toEqual(['none']);
        // Of two quick clicks only the last one opens anything.
        const again: [number, number] = [...beside];
        tap(beside);
        const first = answer!;
        finds({});
        tap(again);
        pick(beside);
        first();
        expect(facts()).toEqual(['none']);
        pick(again);
        expect(facts()).toEqual(['none', 'facts']);
        // Nor does an older one whose place had been waiting already.
        vi.mocked(TapCapture.captureTap).mockImplementation(
          (_point, tap, _frame, _reads, _attachment, _current, done) => {
            answer = () => done(tap && undefined);
            return true;
          },
        );
        tap(beside);
        pick(beside);
        const older = answer!;
        tap(again);
        older();
        expect(facts()).toEqual(['none', 'facts']);
      });

      it('counts quick clicks on its lamp, and none of them opens its facts', async () => {
        const { pick, facts } = await open();
        const heard = vi.fn();
        atlas.on('interact', heard);
        finds({});
        let answer: (() => void) | undefined;
        const read = vi.mocked(TouchModule.readGround).getMockImplementation()!;
        vi.mocked(TouchModule.readGround).mockImplementation((...of) => {
          answer = () => read(...of);
        });
        const click = (clicked: number) => {
          const point: [number, number] = [...lamp];
          input.intents!.tap(point, 'mouse', clicked);
          pick(point);
        };
        for (const ms of [0, 150, 300]) click(ms);
        expect(heard).not.toHaveBeenCalled();
        answer!();
        for (const ms of [450, 600]) click(ms);
        expect(heard.mock.lastCall![0]).toMatchObject({ kind: 'outage', on: true });
        expect(facts()).not.toContain('facts');
        expect(input.intents!.poking!(lamp, 'mouse')).toBe(true);
      });

      it('opens a statue once for quick clicks on it, though a lamp is beside it', async () => {
        const { pick, facts } = await open();
        const heard = vi.fn();
        atlas.on('interact', heard);
        finds({}, undefined, statue);
        const answers: (() => void)[] = [];
        const read = vi.mocked(TouchModule.readGround).getMockImplementation()!;
        vi.mocked(TouchModule.readGround).mockImplementation((...of) => {
          answers.push(() => read(...of));
        });
        for (const ms of [0, 150]) input.intents!.tap(lamp, 'mouse', ms);
        // The second one is looked at once the first is known to be none of the lamp's.
        expect(answers).toHaveLength(1);
        answers[0]!();
        expect(answers).toHaveLength(2);
        pick(labelFixture.clicked as [number, number]);
        answers[1]!();
        expect(facts()).toEqual(['facts']);
        expect(heard).not.toHaveBeenCalled();
      });

      it('keeps a lamp by its statue from setting off what hangs beside it', async () => {
        const { pick, facts } = await open();
        finds({}, undefined, statue);
        const festive = vi.spyOn(EventsModule, 'tapFestive').mockReturnValue(undefined);
        tap(lamp);
        pick(lamp);
        expect(facts()).toEqual(['facts']);
        expect(festive).not.toHaveBeenCalledWith(
          expect.anything(),
          expect.objectContaining({ lamp: true }),
        );
        festive.mockRestore();
      });

      it('opens at its name, whoever is under it, and at rest leaves a lamp its switch', async () => {
        const { pick, facts } = await open();
        vi.mocked(namesAtPoint).mockReturnValue([4, 7]);
        onTestFinished(() => void vi.mocked(namesAtPoint).mockReturnValue([]));
        // The name hides them all.
        vi.mocked(TapCapture.captureTap).mockReturnValue(false);
        tap(beside);
        const size = { width: 400, height: 300 };
        labelFixture.reply!({ point: beside, foot: beside, camera: atlas.getCamera(), size, click: true, index: 9 }); // prettier-ignore
        expect(facts()).toEqual(['facts']);
        vi.mocked(namesAtPoint).mockReturnValue([]);
        atlas.setReducedMotion(true);
        run(80);
        under = plaza;
        finds(undefined);
        tap(beside);
        pick(beside);
        tap();
        pick(lamp);
        expect(facts()).toEqual(['facts', 'facts', 'none']);
      });

      it('steps back under the mouse while it is on somebody, or on a lamp', async () => {
        await open();
        let place: string | null | undefined;
        atlas.on('hover', ({ featureId }) => (place = featureId));
        const somebody = vi.spyOn(LifeHoverController.prototype, 'onSomebody', 'get');
        const point = (at: [number, number]) => {
          input.intents!.hover(at);
          const size = { width: 400, height: 300 };
          labelFixture.reply!({ point: at, foot: at, camera: atlas.getCamera(), size, click: false, index: 7 }); // prettier-ignore
          return [place, canvas.style.cursor];
        };
        somebody.mockReturnValue(false);
        expect(point(beside)).toEqual(['feature/7', 'pointer']);
        somebody.mockReturnValue(true);
        expect(point(beside)).toEqual([null, 'pointer']);
        somebody.mockReturnValue(false);
        expect(point(beside)).toEqual(['feature/7', 'pointer']);
        expect(point(lamp)).toEqual([null, 'pointer']);
        // A zoom under a resting mouse: whoever is there is still there, and the place stays dark.
        somebody.mockReturnValue(true);
        point(beside);
        somebody.mockReturnValue(false);
        atlas.setCamera({ zoom: 19 });
        expect(place).toBeNull();
        somebody.mockRestore();
      });
    });

    it('answer from close by only, however little the street is from far out', async () => {
      const heard = await night();
      atlas.setCamera({ zoom: 17 });
      run(400);
      const switches = (beside: number, pointer: string) => {
        heard.mockClear();
        // The lamp is an eighth as far from the middle, and a px is 0.6 m.
        input.intents!.tap([204 + beside, 152.5], pointer);
        return heard.mock.calls.length > 0;
      };
      for (const pointer of ['mouse', 'touch'])
        expect([6, 11].map((px) => switches(px, pointer))).toEqual([true, false]);
    });

    it('are left alone by a click beside them, or on someone else', async () => {
      const heard = await night();
      const queued = vi.spyOn(TapQueue.prototype, 'add');
      tap([x + 40, y]);
      vi.mocked(TapCapture.captureTap).mockImplementationOnce(
        (_point, tap, _frame, _reads, _attachment, _current, done) => {
          done({ ...tap, agent: 0 });
          return true;
        },
      );
      tap();
      expect(queued.mock.lastCall![0]).toMatchObject({ agent: 0 });
      expect(heard.mock.calls.filter(([{ kind }]) => kind === 'lamp')).toEqual([]);
      expect(TouchModule.readGround).toHaveBeenCalledOnce();
    });

    it.each([
      ['by day', () => atlas.setLife({ time: 720 })],
      ['in a past year', () => past()],
    ])('cannot be switched %s', async (_when, change) => {
      const heard = await night();
      change();
      run(80);
      expect(input.intents!.poking!(lamp, 'mouse')).toBe(false);
      tap();
      expect(heard).not.toHaveBeenCalled();
      expect(TouchModule.readGround).toHaveBeenCalledOnce();
    });

    it('answer with the map at rest too, and draw it only when something has changed', async () => {
      const heard = await night({ reducedMotion: true });
      run(400);
      const pictures = vi.mocked(selectPass).mock.calls.length;
      run(400);
      expect(vi.mocked(selectPass).mock.calls.length).toBe(pictures);
      tap();
      run(400);
      expect(lit()).toBe(0);
      tap();
      // It comes on without blinking.
      draw((at += 40));
      expect(lit()).toBe(1);
      run(400);
      expect(vi.mocked(selectPass).mock.calls.length).toBe(pictures + 2);
      expect(heard).toHaveBeenCalledTimes(2);
    });

    it('take the power of the whole block along when one is held, for 40 seconds', async () => {
      const heard = await night();
      const hold = (point = lamp) => {
        const press = input.intents!.press!(point, 'mouse')!;
        press.waits();
        draw((at += 40));
        return press.holds();
      };
      hold([x + 40, y]);
      // Beside it, only a little cloud comes, which a click sends off.
      expect(heard.mock.calls).toMatchObject([[{ kind: 'raincloud', comes: true }]]);
      draw((at += 40));
      input.intents!.tap(lamp, 'mouse');
      expect(heard.mock.calls.slice(1)).toMatchObject([[{ kind: 'raincloud', comes: false }]]);
      heard.mockClear();
      expect(drawn()[7]).toBeUndefined();
      hold()!.end(false);
      expect(heard.mock.lastCall![0]).toMatchObject({ kind: 'outage', on: true, crowd: true });
      run(400);
      expect(lit()).toBe(0);
      expect(drawn()[7]).toBeTypeOf('function');
      expect(atlas.getSurroundings().dark).toBe(true);
      // There is one at a time: with the lamp dark, a hold on it is one on the ground.
      hold();
      expect(heard.mock.lastCall![0]).toMatchObject({ kind: 'raincloud' });
      heard.mock.calls.pop();
      run(39_000, 100);
      expect(heard).toHaveBeenCalledOnce();
      run(1000);
      expect(heard.mock.lastCall![0]).toMatchObject({ kind: 'outage', on: false });
      run(3000);
      expect(lit()).toBe(1);
      expect(atlas.getSurroundings().dark).toBe(false);
      expect(heard).toHaveBeenCalledTimes(2);
    });

    it('lose their power to a storm, until whoever is sent has mended the line', async () => {
      const calls: (RepairCall | undefined)[] = [];
      let state: RepairReceipt['state'] = 'coming';
      vi.spyOn(LineRepair.prototype, 'answer').mockImplementation(function (
        this: LineRepair,
        call,
      ) {
        calls.push(call);
        this.receipt = call && { id: call.id, state: call.scout ? 'able' : state };
      });
      // No line comes down while lightning lights the map, so the day's clock has to go on as well.
      const now = () => new Date(Date.UTC(2026, 11, 24, 14) + (at ?? 0));
      const heard = await night({ now, life: { time: 1320, wind: 'storm' } });
      const outages = () => heard.mock.calls.map(([what]) => what as Interaction).filter(({ kind }) => kind === 'outage'); // prettier-ignore
      run(20_000, 100);
      expect([outages(), lit()]).toEqual([[], 1]);
      run(30_000, 100);
      expect(outages()).toMatchObject([{ on: true, cause: 'storm' }]);
      expect([lit(), atlas.getSurroundings().dark]).toEqual([0, true]);
      // A click brings nothing back.
      tap();
      run(15_000, 100);
      expect(lit()).toBe(0);
      const call = calls.at(-1)!;
      atlas.project([...call.at]).forEach((px, i) => expect(px).toBeCloseTo(lamp[i]!, 1));

      state = 'done';
      run(4000);
      expect(outages()).toMatchObject([{ on: true }, { on: false, cause: 'storm' }]);
      expect([lit(), atlas.getSurroundings().dark]).toEqual([1, false]);
      expect(calls.at(-1)).toBeUndefined();
      // First whether they could come, and then they are called.
      expect([...new Set(calls)]).toEqual([undefined, { ...call, id: -1, scout: true }, call]);
    });

    it.each([
      ['hour', () => atlas.setLife({ time: 1380 })],
      ['year', () => past()],
    ])('burn again without a word when the %s is another', async (_what, change) => {
      const heard = await night();
      for (let i = 0; i < 5; i++) tap();
      expect(heard.mock.lastCall![0]).toMatchObject({ kind: 'outage', on: true });
      run(400);
      expect(atlas.getSurroundings().dark).toBe(true);
      heard.mockClear();
      change();
      run(80);
      expect(atlas.getSurroundings().dark).toBe(false);
      expect(heard).not.toHaveBeenCalled();
    });

    describe('and the traffic lights there', () => {
      /** Where the one stands that is on screen: 50 units each way are 8 m and 6.5 m, and a few more. */
      const light: [number, number] = [300, 250];
      const corner = async (more: Partial<AtlasOptions> = {}) => {
        const builder = new LifeBuilder();
        const [wide, tall] = [8, 6.5].map((m) => m / metersPerUnit({ z: 16, x: 0, y: 1 << 15 }));
        builder.signal({ x: 50 + wide!, y: 50 + tall! }, 8, 90, 0, true, undefined, { seed: 0 });
        const heard = await night(more, builder);
        // Clicks go by the frames the simulation has drawn.
        vi.spyOn(LifeWorld.prototype, 'visible').mockRestore();
        run(400);
        return heard;
      };
      const signals = (heard: ReturnType<typeof vi.fn>) =>
        (heard.mock.calls as [Interaction][]).flatMap(([what]) =>
          what.kind === 'signal' ? [what.went] : [],
        );

      it('answer a click close to them at once, and a moment later from their junction', async () => {
        const heard = await corner();
        const add = vi.spyOn(TouchModule.Touches.prototype, 'add');
        const beside: [number, number] = [light[0] + 20, light[1]];
        expect(input.intents!.poking!(beside, 'mouse')).toBe(true);
        tap(beside);
        expect(add.mock.lastCall![0]).toMatchObject([{ key: 'signal', layer: 'over' }]);
        expect(heard).not.toHaveBeenCalled();
        run(400);
        expect(heard.mock.calls).toMatchObject([[{ kind: 'signal', went: 'changed' }]]);
        // It is heard from where the light is.
        const { lng, lat } = heard.mock.lastCall![0] as Record<'lng' | 'lat', number>;
        atlas.project([lng, lat]).forEach((px, i) => expect(px).toBeCloseTo(light[i]!, -0.5));
        // A finger may be further off.
        const off: [number, number] = [light[0] + 30, light[1]];
        expect(['mouse', 'touch'].map((by) => input.intents!.poking!(off, by))).toEqual([
          false,
          true,
        ]);
      });

      it('break down by five clicks, blink in view, and are back by themselves', async () => {
        const heard = await corner();
        expect(atlas.getSurroundings().faults).toEqual([]);
        for (let i = 0; i < 6; i++) {
          tap(light);
          run(200);
        }
        expect(signals(heard)).toEqual(['changed', 'busy', 'busy', 'busy', 'broke', 'dead']);
        const { faults } = atlas.getSurroundings();
        expect(faults).toHaveLength(1);
        const [x, y] = atlas.project([faults[0]!.lng, faults[0]!.lat]);
        expect(Math.hypot(x - light[0], y - light[1])).toBeLessThan(3);
        run(23_000, 100);
        expect(atlas.getSurroundings().faults).toHaveLength(1);
        heard.mockClear();
        run(5000);
        expect(signals(heard)).toEqual(['mended']);
        expect(atlas.getSurroundings().faults).toEqual([]);
      });

      it('leave a click to whoever is there, to a landmark and to a nearer streetlight', async () => {
        const heard = await corner({ interactive: ({ id }) => id === 'feature/7' });
        const queued = vi.spyOn(TapQueue.prototype, 'add');
        const shown = vi.spyOn(TouchModule.Touches.prototype, 'add');
        const somebody = vi.spyOn(LifeWorld.prototype, 'visible').mockReturnValue([person]);
        run(400);
        vi.mocked(TapCapture.captureTap).mockImplementationOnce(
          (_point, tap, _frame, _reads, _attachment, _current, done) => {
            done({ ...tap, agent: 0 });
            return true;
          },
        );
        tap(light);
        expect(queued.mock.lastCall![0]).toMatchObject({ agent: 0 });
        queued.mockClear();
        somebody.mockRestore();
        atlas.setCamera({ lng: 0 });
        run(3000);
        under = { id: 'feature/7', class: 'building', height: 6 };
        tap(light);
        expect(queued).not.toHaveBeenCalled();
        under = null;
        tap();
        expect(heard.mock.lastCall![0]).toMatchObject({ kind: 'lamp' });
        run(400);
        expect(signals(heard)).toEqual([]);
        // Nor did the light look pressed.
        expect(shown).not.toHaveBeenCalled();
        tap(light);
        expect(shown).toHaveBeenCalledOnce();
        run(400);
        expect(signals(heard)).toEqual(['changed']);
      });

      it('leave a click to the tree whose crown hides them', async () => {
        const heard = await corner();
        const shown = vi.spyOn(TouchModule.Touches.prototype, 'add');
        const leaf = { at: [0, 0], seconds: 1, layer: 'over', key: 'leaf' } as const;
        vi.spyOn(TouchModule, 'react').mockReturnValue({
          touches: [{ ...leaf, draw: () => {} }],
          reply: { kind: 'crown', leaves: 1 },
        });
        vi.mocked(TouchModule.readGround).mockImplementation((_reads, at, _frame, done) =>
          done({ kind: 'crown', at, feature: null, kindAt: () => 'crown' } as never, null),
        );
        for (const beside of [0, 20]) tap([light[0] + beside, light[1]]);
        run(400);
        expect(heard.mock.calls).toMatchObject([[{ kind: 'crown' }], [{ kind: 'crown' }]]);
        expect(shown.mock.calls.flatMap(([touches]) => touches.map(({ key }) => key))).toEqual([
          'leaf',
          'leaf',
        ]);
      });

      it.each([
        ['with the map at rest', { reducedMotion: true }],
        ['without Life', { life: { time: 1320, enabled: false } }],
      ])('stand still for a click %s', async (_when, more) => {
        const heard = await corner(more);
        expect(input.intents!.poking!(light, 'mouse')).toBe(false);
        tap(light);
        run(400);
        expect(signals(heard)).toEqual([]);
      });

      /** Whether the last picture has no power in them. */
      const out = () => {
        const offsets = vi.mocked(fixturePass).mock.lastCall![8] ?? {};
        return Object.values(offsets).some(({ broken }) => broken === Infinity);
      };
      /** What a tool said, by each change of it. */
      const tools = () => {
        const told = vi.fn();
        atlas.on('toolchange', told);
        return () => told.mock.calls.map(([change]) => change as ToolChange);
      };
      const outages = (heard: ReturnType<typeof vi.fn>) =>
        (heard.mock.calls as [Interaction][]).flatMap(([what]) =>
          what.kind === 'outage' ? [what.on] : [],
        );

      const hold = (point: [number, number]) => {
        const press = input.intents!.press!(point, 'mouse')!;
        press.waits();
        run(40);
        return press.holds()!;
      };
      it('lose their power at a hold on one, at noon too, for long enough to be directed', async () => {
        const heard = await corner({ minZoom: 12, life: { time: 720 } });
        hold([20, 20]).end(false);
        expect([outages(heard), out()]).toEqual([[], false]);
        hold(light).end(false);
        expect(outages(heard)).toEqual([true]);
        run(1000);
        expect(out()).toBe(true);
        // Nothing else is any darker in the sun.
        expect(vi.mocked(lightPass).mock.lastCall?.[7]).toBeUndefined();
        // From far out there are none on the map, and yet they stay as they are.
        atlas.setCamera({ zoom: 14 });
        run(50_000, 200);
        atlas.setCamera({ zoom: 20 });
        run(400);
        expect(out()).toBe(true);
        run(50_000, 200);
        expect(outages(heard)).toEqual([true]);
        run(20_000, 200);
        expect(outages(heard)).toEqual([true, false]);
        expect(out()).toBe(false);
      });

      it('have it back at a click on one that is dark', async () => {
        const heard = await corner({ life: { time: 720 } });
        hold(light).end(false);
        run(400);
        tap(light);
        run(400);
        expect(outages(heard)).toEqual([true]);
        run(1000);
        tap(light);
        run(400);
        expect(outages(heard)).toEqual([true, false]);
        run(1000);
        expect(out()).toBe(false);
      });

      it('go out where the visitor clicks a block dark, and are back at the next click', async () => {
        const heard = await corner();
        const told = tools();
        atlas.setTool('brownout');
        atlas.setTool('brownout');
        expect([atlas.getTool(), told()]).toEqual(['brownout', [{ on: 'brownout' }]]);
        // The click is for the block, not for the light or whoever is under it.
        expect(input.intents!.poking!([20, 20], 'mouse')).toBe(true);
        expect(input.intents!.press!(light, 'mouse')).toBeFalsy();
        tap(light);
        expect([outages(heard), signals(heard)]).toEqual([[true], []]);
        run(1000);
        expect(out()).toBe(true);
        // It has only just gone.
        tap(light);
        expect(outages(heard)).toEqual([true]);
        run(60_000, 200);
        expect(out()).toBe(true);
        tap(light);
        expect(outages(heard)).toEqual([true, false]);
        run(3000);
        expect(out()).toBe(false);
        expect(told().map(({ said }) => said)).toEqual([undefined, 'dark', 'lit']);
      });

      it('go out from the keyboard too, in the middle of the view', async () => {
        const heard = await corner();
        expect(input.intents!.enter!()).toBe(false);
        atlas.setTool('brownout');
        expect(input.intents!.enter!()).toBe(true);
        expect(outages(heard)).toEqual([true]);
      });

      it('have their light again once that is put away, and are clicked as before', async () => {
        const heard = await corner();
        const told = tools();
        atlas.setTool('brownout');
        tap(light);
        run(1000);
        // Another hour leaves the block dark.
        atlas.setLife({ time: 1380 });
        run(400);
        expect(out()).toBe(true);
        atlas.setTool(null);
        expect(told().at(-1)).toEqual({ on: null });
        run(3000);
        expect(out()).toBe(false);
        heard.mockClear();
        tap(light);
        run(400);
        // As it was only just on again, it may have to wait.
        expect(signals(heard)).toHaveLength(1);
      });

      it('are flown to first by a click from far out', async () => {
        const heard = await corner({ minZoom: 12 });
        const told = tools();
        atlas.setCamera({ zoom: 14 });
        run(400);
        atlas.setTool('brownout');
        tap([200, 150]);
        expect([outages(heard), told().at(-1)]).toEqual([[], { on: 'brownout', said: 'nearer' }]);
        run(4000);
        expect(atlas.getCamera().zoom).toBeCloseTo(17.6);
      });

      it('keep it in a past year, which puts it away', async () => {
        const heard = await corner();
        const told = tools();
        atlas.setTool('brownout');
        tap(light);
        run(1000);
        past();
        run(80);
        expect([atlas.getTool(), told().at(-1)]).toEqual([null, { on: null }]);
        heard.mockClear();
        atlas.setTool('brownout');
        atlas.setTool('fire');
        expect([atlas.getTool(), outages(heard)]).toEqual([null, []]);
      });

      it('leave a click for a fire alone, which burns nothing where no house is', async () => {
        const heard = await corner();
        const told = tools();
        atlas.setTool('brownout');
        atlas.setTool('fire');
        tap(light);
        run(400);
        expect(told()).toEqual([{ on: 'brownout' }, { on: 'fire' }, { on: 'fire', said: 'none' }]);
        expect(heard).not.toHaveBeenCalled();
      });

      it('have the pointer say that they can be clicked', async () => {
        await corner({ interactive: () => false });
        const street: [number, number] = [200, 150];
        const hover = (point: [number, number]) => {
          input.intents!.hover(point);
          const size = { width: 400, height: 300 };
          const at = { point, foot: point, camera: atlas.getCamera(), size };
          labelFixture.reply!({ ...at, click: false, index: 0 });
          return canvas.style.cursor;
        };
        expect([light, street, light].map(hover)).toEqual(['pointer', '', 'pointer']);
        input.intents!.hover(null);
        expect(canvas.style.cursor).toBe('');
      });
    });
  });
  describe('the chickens beside a house', () => {
    /** One yard on the map, where the screen shows 160 by 120 m. */
    const morning = async (more: Partial<AtlasOptions> = {}) => {
      atlas.destroy();
      labelFixture.enabled = true;
      const yards = Float32Array.from([10, 10, 7, 10, 20]);
      labelFixture.loaded = {
        mesh: { crowns: { count: 0 } },
        labels: [],
        life: { ...new LifeBuilder().finish(), yards },
      } as unknown as LoadedTile;
      onTestFinished(() => void (labelFixture.loaded = undefined));
      atlas = createAtlas(canvas, {
        tilesUrl: '/test.pmtiles',
        bounds: [-1, -1, 1, 1],
        initialCamera: { lat: 0, lng: 0, zoom: 20 },
        year: 2026,
        life: { time: 480 },
        lifeWorker: false,
        ...more,
      });
      await vi.dynamicImportSettled();
      vi.mocked(lifeRaster).mockReturnValue({
        owners: new Uint32Array(0),
        life: new Uint8Array(0),
        revision: 1,
      } as NonNullable<ReturnType<typeof lifeRaster>>);
      draw(1000);
      await vi.dynamicImportSettled();
      draw(1040);
    };
    const drawn = () => atlas.getSurroundings().agents.filter(({ fowl }) => fowl);

    it('crow at a click, of which the simulation hears nothing', async () => {
      await morning();
      const { agents } = atlas.getSurroundings();
      const rooster = agents.findIndex(({ fowl }) => fowl?.who === 'rooster');
      expect(agents[rooster]).toMatchObject({ kind: 'bird', fieldLabel: 'Rooster (simulated)' });
      // The cells, by which the pointer finds him, have everybody in the same order.
      const packed = vi.mocked(lifePass).mock.calls.at(-1)![6];
      expect(packed.map(({ drawSeed }) => drawSeed)).toEqual(
        agents.map(({ drawSeed }) => drawSeed),
      );
      vi.spyOn(TapCapture, 'captureTap').mockImplementation(
        (_point, tap, _frame, _reads, _attachment, _current, done) => {
          done({ ...tap, agent: rooster });
          return true;
        },
      );
      const queued = vi.spyOn(TapQueue.prototype, 'add');
      const heard = vi.fn();
      atlas.on('interact', heard);
      input.intents!.tap([200, 150], 'mouse');
      expect(heard.mock.calls).toEqual([
        [expect.objectContaining({ kind: 'crow', who: 'rooster', seed: 7, after: 0, answers: [] })],
      ]);
      expect(queued).not.toHaveBeenCalled();
      draw(1200);
      expect(drawn().at(-1)!.fowl).toEqual({ who: 'rooster', does: 'crows' });
      // A quick second click is no double-tap zoom, and one just beside it still means him.
      expect(input.intents!.poking!([200, 150], 'mouse')).toBe(true);
      vi.mocked(TapCapture.captureTap).mockImplementation(
        (_point, tap, _frame, _reads, _attachment, _current, done) => {
          done(tap);
          return true;
        },
      );
      input.intents!.tap([206, 150], 'mouse');
      expect(heard).toHaveBeenCalledTimes(2);
      expect(heard.mock.lastCall![0]).toMatchObject({ kind: 'crow', seed: 7 });
      draw(3200);
      expect(input.intents!.poking!([200, 150], 'mouse')).toBe(false);
    });

    it.each([
      ['from far out', () => atlas.setCamera({ zoom: 17.5 })],
      ['with Life off', () => atlas.setLife({ enabled: false })],
      ['with reduced motion', () => atlas.setReducedMotion(true)],
    ])('are not there %s', async (_how, change) => {
      await morning();
      expect(drawn()).not.toEqual([]);
      change();
      for (const at of [1500, 1900, 2300]) draw(at);
      expect(drawn()).toEqual([]);
    });

    it('are there in a past year too, as the other animals are', async () => {
      await morning();
      atlas.setHistory({ stops: [{ year: 1950 }, { year: 2026 }], mapFrom: 2016 } as never);
      atlas.setYear(1950);
      for (const at of [1500, 1900, 2300]) draw(at);
      expect(drawn()).not.toEqual([]);
    });
  });
  it('clamps an initial zoom below the default floor before and after drawing', async () => {
    atlas.destroy();
    atlas = createAtlas(canvas, {
      tilesUrl: '/tiles/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lat: 0, lng: 0, zoom: 10 },
      year: 2026,
    });
    await vi.dynamicImportSettled();
    expect(atlas.getCamera().zoom).toBe(15);
    draw(100);
    expect(atlas.getCamera().zoom).toBe(15);
  });
  it('projects current camera and CSS size before rendering, independently of DPR', () => {
    expect(atlas.project([0, 0])).toEqual([200, 150]);
    vi.stubGlobal('devicePixelRatio', 2);
    draw(100);
    expect(atlas.project([0, 0])).toEqual([200, 150]);
    Object.defineProperties(canvas, { clientWidth: { value: 600 }, clientHeight: { value: 200 } });
    expect(atlas.project([0, 0])).toEqual([300, 100]);
    atlas.setCamera({ lng: 0.0001, lat: 0.0001 });
    const center = atlas.project([0.0001, 0.0001]);
    expect(center[0]).toBeCloseTo(300);
    expect(center[1]).toBeCloseTo(100);
  });
  it("ends a replay when another season is shown, keeping its own season's and season-less ones", async () => {
    atlas.destroy();
    const route = (id: string, season?: string): FluvialRoute => ({
      id,
      kind: 'fluvial',
      title: { en: id },
      status: 'draft',
      ...(season && { season }),
      route: [
        [0, 0],
        [0.001, 0],
      ],
      length_m: 100,
      schedule: {
        month: 9,
        weekday: 6,
        nth: 3,
        offset_days: 0,
        start: '12:00',
        duration_min: 240,
        timezone: 'Asia/Manila',
      },
    });
    const season = (id: string, month: number) => ({
      id,
      title: { en: id },
      window: { from: { month, day: 1 }, to: { month, day: 2 } },
      emoji: [{ mood: 'party' as const, subjects: ['person' as const], weight: 1 }],
    });
    atlas = createAtlas(canvas, {
      tilesUrl: '/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lng: 0, lat: 0, zoom: 18 },
      year: 1900,
      timezone: 'Asia/Manila',
      lifeWorker: false,
      life: { time: 720, season: 'fiesta' },
      now: () => new Date('2026-06-01T04:00:00Z'),
      processions: [route('fiesta-event', 'fiesta'), route('any-season')],
      cityLife: { source: 'Fixture', seasons: [season('fiesta', 9), season('christmas', 12)] },
    });
    await vi.dynamicImportSettled();
    const reports: (ProcessionRun | null)[] = [];
    atlas.on('procession', (run) => reports.push(run));
    draw(10);
    expect(atlas.playProcession('fiesta-event')).toBe(true);
    draw(60);
    expect(reports.at(-1)?.id).toBe('fiesta-event');
    // The same season keeps it.
    atlas.setLife({ season: 'fiesta' });
    draw(110);
    expect(reports.at(-1)?.id).toBe('fiesta-event');
    atlas.setLife({ season: 'christmas' });
    draw(160);
    expect(reports.at(-1)).toBeNull();
    expect(atlas.getSeason()?.id).toBe('christmas');
    // An event without a season plays on in any season.
    expect(atlas.playProcession('any-season')).toBe(true);
    atlas.setLife({ season: 'fiesta' });
    draw(210);
    expect(reports.at(-1)?.id).toBe('any-season');
  });
  describe('the day on the map', () => {
    const zone = { timezone: 'Asia/Manila', lng: 0 };
    const april = new Date('2027-04-10T02:00:00Z');
    const route: FluvialRoute = {
      id: 'fiesta-event',
      kind: 'fluvial',
      title: { en: 'Event' },
      status: 'draft',
      season: 'fiesta',
      route: [
        [0, 0],
        [0.001, 0],
      ],
      length_m: 100,
      schedule: {
        ...{ month: 9, weekday: 6, nth: 3, offset_days: 0 },
        ...{ start: '16:00', duration_min: 240, timezone: 'Asia/Manila' },
      },
    };
    const season = (id: string, month: number, from: number, to: number) => ({
      id,
      title: { en: id },
      window: { from: { month, day: from }, to: { month, day: to } },
      emoji: [{ mood: 'party' as const, subjects: ['person' as const], weight: 1 }],
    });
    const open = async (life: AtlasOptions['life'], date = april) => {
      atlas.destroy();
      atlas = createAtlas(canvas, {
        tilesUrl: '/test.pmtiles',
        bounds: [-1, -1, 1, 1],
        initialCamera: { lng: 0, lat: 0, zoom: 18 },
        year: 2027,
        timezone: zone.timezone,
        lifeWorker: false,
        life,
        now: () => date,
        processions: [route, { ...route, id: 'any-season', season: undefined }],
        climate: {
          wind: [
            { months: [12], from: 45, strength: 'breeze' },
            { months: [9], from: 225, strength: 'gusty' },
          ],
          default: { from: 90, strength: 'calm' },
          source: 'Fixture',
          rivers: { level: [0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0.5], source: 'Fixture' },
        },
        cityLife: {
          source: 'Fixture',
          seasons: [
            { ...season('winter', 12, 1, 31), moment: { day: -7, at: 1140 } },
            season('fiesta', 9, 1, 30),
            {
              ...season('new-year', 12, 1, 31),
              window: { from: { month: 12, day: 1 }, to: { month: 1, day: 6 } },
              moment: { day: -13, at: 1140 },
            },
          ],
        },
      });
      await vi.dynamicImportSettled();
      const step = vi.spyOn(LifeWorld.prototype, 'step');
      let at = 0;
      const show = (ms = 2000) => {
        for (const end = at + ms; at < end;) draw((at += 50));
        const weather = step.mock.lastCall![5]!;
        return {
          date: weather.date,
          folklore: weather.folkloreDate,
          works: [weather.today, weather.ahead ?? 0],
          minutes: Math.round(weather.minutes!),
          wind: weather.windPreset,
          sun: weather.sunAltitude,
          season: weather.season,
          month: atlas.getSurroundings().month,
          river: Math.round(vi.mocked(glyphPass).mock.calls.at(-1)![11]!.year!.river * 10) / 10,
        };
      };
      return show;
    };
    const today = cityTime(april, zone).day;

    it('goes to that of a picked season with a moment, but not for the street works, and back', async () => {
      const show = await open({ time: 'live' });
      const before = show();
      expect(before).toMatchObject({ month: 4, wind: 'calm', season: null, works: [today, 0] });
      atlas.setLife({ season: 'winter', time: 1140, month: 12 });
      const eve = cityTime(new Date('2027-12-24T11:00:00Z'), zone);
      const { sun, ...shown } = show();
      expect(shown).toEqual({
        date: { epochDay: eve.day, weekday: eve.weekday, preview: true },
        folklore: { epochDay: eve.day, preview: 'winter' },
        works: [today, 240],
        minutes: 1140,
        wind: 'breeze',
        season: 'winter',
        month: 12,
        river: 0.5,
      });
      expect(sun).toBeCloseTo(solarPosition(new Date('2027-12-24T11:00:00Z'), 0, 0).altitude, 5);
      // The hour by hand: the city's clock runs through that day.
      atlas.setLife({ time: 'live' });
      expect(show()).toMatchObject({ minutes: 600, month: 12, date: { epochDay: eve.day } });
      // One without a moment stays on today, as Today does.
      atlas.setLife({ season: 'fiesta', month: undefined });
      expect(show()).toMatchObject({ season: 'fiesta', month: 4, date: { epochDay: today } });
      atlas.setLife({ season: 'auto' });
      expect(show()).toEqual(before);
    });

    it('leaves the street works be for a day that has just gone by, and what goes on now its own day', async () => {
      // Its best day was December 24, and it is still going on.
      const january = new Date('2027-01-03T02:00:00Z');
      const { day } = cityTime(january, zone);
      const show = await open({ season: 'new-year', time: 1140, month: 12 }, january);
      expect(show()).toMatchObject({ date: { epochDay: day - 10 }, month: 12, works: [day, 0] });
      // A month by hand is the next one of that name.
      atlas.setLife({ season: 'auto' });
      expect(show()).toMatchObject({ works: [day, 330] });

      const saturday = new Date('2027-09-18T10:00:00Z');
      const now = await open({ season: 'new-year', time: 1140, month: 12 }, saturday);
      const its = cityTime(saturday, zone).day;
      expect(now().date!.epochDay).not.toBe(its);
      atlas.setLife({ time: 'live' });
      expect(now()).toMatchObject({ date: { epochDay: its }, folklore: { epochDay: its } });
    });

    it('is looked at, not lived, on its own days too, while its clock stands still', async () => {
      const date = new Date('2026-12-28T02:00:00Z');
      const show = await open({ season: 'winter', time: 1140 }, date);
      const day = cityTime(new Date('2026-12-24T11:00:00Z'), zone).day;
      expect(show().date).toMatchObject({ epochDay: day, preview: true });
      atlas.setLife({ time: 'live' });
      expect(show().date).toMatchObject({ epochDay: day, preview: false });
      atlas.setLife({ season: 'auto', time: 1140 });
      expect(show().date).toMatchObject({ epochDay: day + 4, preview: false });
    });

    it('is that of an event for as long as it plays, with its season, whatever is picked', async () => {
      const show = await open({ season: 'winter', time: 1140, month: 12 });
      const before = show();
      const day = cityTime(new Date('2027-09-18T08:00:00Z'), zone).day;
      const its = { month: 9, wind: 'gusty', works: [day, 0], date: { epochDay: day } };
      expect(atlas.playProcession('fiesta-event')).toBe(true);
      const changed = vi.fn();
      atlas.on('seasonchange', changed);
      expect(show()).toMatchObject({ ...its, season: 'fiesta', river: 0 });
      // It does not go back and forth on the way.
      expect(changed).toHaveBeenCalledOnce();
      expect(show().folklore).toEqual({ epochDay: day });
      atlas.stopProcession();
      expect(show()).toEqual(before);
      // One that is part of no season leaves the picked one be, and brings that of its day to today.
      atlas.playProcession('any-season');
      expect(show()).toMatchObject({ ...its, season: 'winter' });
      atlas.setLife({ season: 'auto' });
      expect(show()).toMatchObject({ ...its, season: 'fiesta' });
    });
  });
  it('advances the event clock and lighting in renderer frames, restores preferences and cancels on Life off/reduced motion', async () => {
    atlas.destroy();
    const original = InlineHosts.createConfiguredInlineHost,
      requests: FrameInput[] = [];
    vi.spyOn(InlineHosts, 'createConfiguredInlineHost').mockImplementation(
      (world, profiler, clock) => {
        const host = original(world, profiler, clock),
          request = host.request.bind(host);
        host.request = (frame) => {
          requests.push(frame);
          return request(frame);
        };
        return host;
      },
    );
    const event: FluvialRoute = {
      id: 'event',
      kind: 'fluvial',
      title: { en: 'Event' },
      status: 'draft',
      route: [
        [0, 0],
        [0.001, 0],
      ],
      length_m: 100,
      schedule: {
        month: 9,
        weekday: 6,
        nth: 3,
        offset_days: -8,
        start: '12:00',
        duration_min: 240,
        timezone: 'Asia/Manila',
      },
    };
    const climate: ClimateConfig = {
      wind: [],
      default: { from: 90, strength: 'breeze' },
      source: 'Fixture',
      crops: {
        rice: {
          source: 'Fixture',
          calendar: [
            { from: '06-01', stage: 'transplanted' },
            { from: '09-01', stage: 'harvested' },
          ],
        },
      },
    };
    atlas = createAtlas(canvas, {
      tilesUrl: '/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lng: 0, lat: 0, zoom: 18 },
      year: 1900,
      timezone: 'Asia/Manila',
      lifeWorker: false,
      life: { time: 1320 },
      now: () => new Date('2026-06-01T04:00:00Z'),
      processions: [event],
      climate,
    });
    await vi.dynamicImportSettled();
    const reports: (ProcessionRun | null)[] = [];
    atlas.on('procession', (run) => reports.push(run));
    draw(10);
    const cropInPasses = (stage: number = CROP_STAGE.transplanted) => {
      expect(vi.mocked(selectPass).mock.calls.at(-1)![11]).toMatchObject({ stage });
      expect(vi.mocked(glyphPass).mock.calls.at(-1)![18]).toEqual(
        vi.mocked(selectPass).mock.calls.at(-1)![11],
      );
    };
    cropInPasses();
    expect(requests.at(-1)?.step.weather?.minutes).toBe(1320);
    expect(atlas.playProcession(event.id)).toBe(true);
    expect(reports.at(-1)?.time).toMatchObject({ date: '2026-09-11', time: '12:00' });
    for (let at = 60; at <= 2200; at += 50) draw(at);
    const minutes = reports.filter((r) => r?.time).map((r) => r!.time!.minute);
    expect(new Set(minutes).size).toBeGreaterThan(1);
    expect(requests.at(-1)?.step.weather?.minutes).toBeGreaterThanOrEqual(720);
    expect(requests.at(-1)?.step.weather?.minutes).toBeLessThan(730);
    // The fields are those of its day, too, and turn as they do for a month.
    cropInPasses(CROP_STAGE.harvested);
    expect(atlas.getLife().time).toBe(1320);
    atlas.stopProcession();
    draw(2250);
    expect(reports.at(-1)).toBeNull();
    expect(requests.at(-1)?.step.weather?.minutes).toBe(1320);
    for (let at = 2300; at <= 4300; at += 50) draw(at);
    cropInPasses();
    atlas.playProcession(event.id);
    atlas.setLife({ enabled: false });
    draw(4350);
    cropInPasses();
    expect(reports.at(-1)).toBeNull();
    atlas.setLife({ enabled: true });
    atlas.playProcession(event.id);
    atlas.setReducedMotion(true);
    draw(4400);
    cropInPasses();
    expect(vi.mocked(selectPass).mock.calls.at(-1)![6]).toBe(0);
    expect(reports.at(-1)).toBeNull();
    expect(atlas.getLife().time).toBe(1320);
  });

  it('clears crop pass state when the city has no crop calendar', () => {
    draw(10);
    expect(vi.mocked(selectPass).mock.calls.at(-1)![11]).toBeNull();
    expect(vi.mocked(glyphPass).mock.calls.at(-1)![18]).toBeNull();
  });

  it('redraws a real-city crop boundary with fixed time and sends scaled farm attendance to Life', async () => {
    atlas.destroy();
    let date = new Date('2026-06-30T15:59:00Z');
    const visible = vi.spyOn(LifeWorld.prototype, 'visible');
    atlas = createAtlas(canvas, {
      tilesUrl: '/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lng: 0, lat: 0, zoom: 18 },
      year: 1900,
      timezone: 'Asia/Manila',
      lifeWorker: false,
      life: { time: 480 },
      now: () => date,
      climate: {
        wind: [],
        default: { from: 90, strength: 'breeze' },
        source: 'Fixture',
        crops: {
          rice: {
            source: 'Fixture',
            calendar: [
              { from: '06-01', stage: 'fallow' },
              { from: '07-01', stage: 'growing' },
            ],
          },
        },
      },
    });
    await vi.dynamicImportSettled();
    draw(10);
    expect(vi.mocked(selectPass).mock.calls.at(-1)![11]?.stage).toBe(CROP_STAGE.fallow);
    date = new Date('2026-06-30T16:01:00Z');
    draw(1200);
    expect(vi.mocked(selectPass).mock.calls.at(-1)![11]).toMatchObject({
      stage: CROP_STAGE.growing,
      progress: 0,
    });
    expect(vi.mocked(glyphPass).mock.calls.at(-1)![18]).toEqual(
      vi.mocked(selectPass).mock.calls.at(-1)![11],
    );
    const activity = visible.mock.calls.at(-1)![1];
    if (typeof activity === 'number') throw new Error('expected resolved activity');
    expect(activity.places.farm).toBe(
      activityLevels(1, { minutes: 480, weekday: 3 }).places.farm * 0.35,
    );
  });

  describe('the rivers', () => {
    const levels = [-1, -0.8, -0.5, -0.5, -0.4, 0.5, 1, 1, 0.8, 0.6, 0.2, -0.5];
    const boats: FluvialRoute = {
      id: 'boats',
      kind: 'fluvial',
      title: { en: 'Boats' },
      status: 'draft',
      route: [
        [0, 0],
        [0.001, 0],
      ],
      length_m: 100,
      schedule: {
        month: 9,
        weekday: 6,
        nth: 3,
        offset_days: 0,
        start: '12:00',
        duration_min: 240,
        timezone: 'Asia/Manila',
      },
    };
    /** The map in July, with one tile on it that has a river or none. */
    const open = async (banks: boolean) => {
      atlas.destroy();
      labelFixture.enabled = true;
      labelFixture.loaded = {
        mesh: { crowns: { count: 0 }, ...(banks && { banks: { count: 0, bed: 0 } }) },
        labels: [],
        life: new LifeBuilder().finish(),
      } as unknown as LoadedTile;
      onTestFinished(() => void (labelFixture.loaded = undefined));
      atlas = createAtlas(canvas, {
        tilesUrl: '/test.pmtiles',
        bounds: [-1, -1, 1, 1],
        initialCamera: { lng: 0, lat: 0, zoom: 18 },
        year: 2026,
        timezone: 'Asia/Manila',
        lifeWorker: false,
        life: { time: 720, month: 7 },
        now: () => new Date('2026-06-01T04:00:00Z'),
        processions: [boats],
        climate: {
          wind: [],
          default: { from: 90, strength: 'calm' },
          source: 'Fixture',
          rivers: { level: levels, source: 'Fixture' },
          crops: {
            rice: {
              source: 'Fixture',
              calendar: [
                { from: '01-01', stage: 'fallow' },
                { from: '07-01', stage: 'growing' },
              ],
            },
          },
        },
      });
      await vi.dynamicImportSettled();
      draw(100);
      vi.mocked(cellPass).mockClear();
    };
    const drawn = () => vi.mocked(cellPass).mock.calls.map((call) => call[6]!);
    const shown = () => vi.mocked(glyphPass).mock.calls.at(-1)![11]!.year!.river;
    const play = (from: number, to: number) => {
      for (let at = from; at <= to; at += 16) draw(at);
    };

    it('ease to a month in steps, and draw the cells again only where there is one', async () => {
      await open(true);
      const sync = vi.spyOn(LifeWorld.prototype, 'sync');
      const labels = vi.mocked(overlayPass).mock.calls.length;
      atlas.setLife({ month: 4 });
      play(116, 132);
      const settled = [sync.mock.calls.length, vi.mocked(overlayPass).mock.calls.length];
      vi.mocked(cellPass).mockClear();
      play(148, 2000);
      const steps = drawn();
      // From 1 to −0.5 in steps of a 24th, where every frame would be a hundred.
      expect(steps.length).toBeGreaterThan(20);
      expect(steps.length).toBeLessThanOrEqual(37);
      expect(steps).toEqual([...steps].sort((a, b) => b - a));
      expect(steps.at(-1)).toBeCloseTo(-0.5, 2);
      expect(steps.at(-1)).toBe(shown());
      // The rest of the map stands: its names and Life’s tiles are not worked out again.
      expect(settled[1]).toBeGreaterThan(labels);
      expect([sync.mock.calls.length, vi.mocked(overlayPass).mock.calls.length]).toEqual(settled);

      await open(false);
      atlas.setLife({ month: 4 });
      play(2016, 2032);
      vi.mocked(cellPass).mockClear();
      play(2048, 4000);
      expect(shown()).toBeCloseTo(-0.5, 2);
      expect(drawn()).toEqual([]);
    });

    it('leave a tap on someone be while they ease', async () => {
      await open(true);
      vi.mocked(lifeRaster).mockReturnValue({
        owners: new Uint32Array(0),
        life: new Uint8Array(0),
        revision: 1,
      } as NonNullable<ReturnType<typeof lifeRaster>>);
      const current: (() => boolean)[] = [];
      vi.spyOn(TapCapture, 'captureTap').mockImplementation((...args) => {
        current.push(args[5]);
        return true;
      });
      atlas.setLife({ month: 4 });
      play(116, 600);
      vi.mocked(cellPass).mockClear();
      input.intents!.tap([20, 20], 'touch');
      play(616, 700);
      expect(drawn().length).toBeGreaterThan(1);
      expect(current.map((still) => still())).toEqual([true]);
    });

    it('pick a month without clearing the clicks and bubbles of whoever is about', async () => {
      await open(true);
      const cleared = vi.spyOn(TapQueue.prototype, 'clear');
      // The page hands over every setting, with only the month another.
      atlas.setLife({ ...atlas.getLife(), month: 4 });
      expect(cleared).not.toHaveBeenCalled();
      expect(atlas.getLife().month).toBe(4);
      atlas.setLife({ month: 5, time: 60 });
      expect(cleared).toHaveBeenCalled();
    });

    it('stand at their banks while a river procession plays, and while a story is open', async () => {
      await open(true);
      expect(shown()).toBeCloseTo(1, 1);
      expect(atlas.playProcession('boats')).toBe(true);
      play(116, 4000);
      expect(shown()).toBe(0);
      expect(drawn().at(-1)).toBe(0);
      atlas.stopProcession();
      play(4016, 6000);
      expect(shown()).toBeCloseTo(1, 1);
      const story = { id: 'story', acts: [] };
      atlas.setScene(story as unknown as Parameters<Atlas['setScene']>[0]);
      play(6016, 8000);
      expect(shown()).toBe(0);
      atlas.setScene(null);
      play(8016, 10_000);
      expect(shown()).toBeCloseTo(1, 1);
    });

    it('have the street works be of the event’s own day while it plays, and not of a month', async () => {
      await open(true);
      const step = vi.spyOn(LifeWorld.prototype, 'step');
      const told = () => {
        const { today, ahead } = step.mock.lastCall![5]!;
        return [today, ahead];
      };
      play(116, 200);
      const [today, ahead] = told();
      expect(ahead).toBe(30);
      expect(atlas.playProcession('boats')).toBe(true);
      play(216, 4000);
      expect(told()[0]).toBeGreaterThan(today! + 60);
      // Not for a moment is it so many days after the event.
      const days = step.mock.calls.map((call) => call[5]!);
      expect(days.filter((day) => day.today !== today && day.ahead)).toEqual([]);
      atlas.stopProcession();
      play(4016, 7000);
      expect(told()).toEqual([today, ahead]);
    });

    it('have the fields change halfway to the month', async () => {
      await open(true);
      const stage = () => vi.mocked(selectPass).mock.calls.at(-1)![11]?.stage;
      expect(stage()).toBe(CROP_STAGE.growing);
      atlas.setLife({ month: 4 });
      play(116, 860);
      expect(stage()).toBe(CROP_STAGE.growing);
      play(876, 1000);
      expect(stage()).toBe(CROP_STAGE.fallow);
      // With less motion all of it is there at once.
      atlas.setReducedMotion(true);
      atlas.setLife({ month: 7 });
      draw(1016);
      expect(stage()).toBe(CROP_STAGE.growing);
      expect(shown()).toBeCloseTo(1, 1);
    });
  });

  it('previews a crop date for crops alone and ignores a malformed one', async () => {
    const visible = vi.spyOn(LifeWorld.prototype, 'visible');
    const open = (cropDate: string | undefined) => {
      atlas.destroy();
      atlas = createAtlas(canvas, {
        tilesUrl: '/test.pmtiles',
        bounds: [-1, -1, 1, 1],
        initialCamera: { lng: 0, lat: 0, zoom: 18 },
        year: 1900,
        timezone: 'Asia/Manila',
        lifeWorker: false,
        life: { time: 480 },
        now: () => new Date('2026-06-15T04:00:00Z'),
        cropDate,
        climate: {
          wind: [],
          default: { from: 90, strength: 'breeze' },
          source: 'Fixture',
          crops: {
            rice: {
              source: 'Fixture',
              calendar: [
                { from: '06-01', stage: 'fallow' },
                { from: '09-01', stage: 'harvested' },
              ],
            },
          },
        },
      });
    };
    const stage = () => vi.mocked(selectPass).mock.calls.at(-1)![11]?.stage;
    open('09-20');
    await vi.dynamicImportSettled();
    draw(10);
    expect(stage()).toBe(CROP_STAGE.harvested);
    const previewed = visible.mock.calls.at(-1)![1];
    if (typeof previewed === 'number') throw new Error('expected resolved activity');
    // Everything but farm attendance is the real Monday morning's.
    const real = activityLevels(1, { minutes: 480, weekday: 1 });
    expect(previewed.person).toBe(real.person);
    expect(previewed.places.worship).toBe(real.places.worship);
    for (const malformed of ['09-31', 'tomorrow', undefined]) {
      open(malformed);
      await vi.dynamicImportSettled();
      draw(10);
      expect(stage()).toBe(CROP_STAGE.fallow);
    }
  });

  it('sends real city dates, valid previews and same-frame sun/wind choices to the observer', async () => {
    const step = vi.spyOn(LifeWorld.prototype, 'step');
    const date = new Date('2026-12-24T16:30:00Z'),
      zone = { timezone: 'Asia/Manila', lng: 0 };
    atlas.destroy();
    atlas = createAtlas(canvas, {
      tilesUrl: '/tiles/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lat: 0, lng: 0, zoom: 19 },
      year: 1900,
      now: () => date,
      timezone: zone.timezone,
      life: { time: 720, wind: 'gusty', season: 'preview' },
      cityLife: {
        source: 'Fixture',
        seasons: [
          {
            id: 'winter',
            title: { en: 'Winter' },
            window: { from: { month: 12, day: 1 }, to: { month: 1, day: 6 } },
            emoji: [{ mood: 'gift', subjects: ['person'], weight: 1 }],
          },
          {
            id: 'preview',
            title: { en: 'Preview' },
            window: { from: { month: 7, day: 1 }, to: { month: 7, day: 2 } },
            emoji: [{ mood: 'party', subjects: ['person'], weight: 1 }],
          },
        ],
      },
    });
    await vi.dynamicImportSettled();
    draw(10);
    const weather = () => step.mock.calls.at(-1)![5]!;
    expect(weather().date).toEqual({
      epochDay: cityTime(date, zone).day,
      weekday: cityTime(date, zone).weekday,
      preview: true,
    });
    expect(weather().folkloreDate).toEqual({
      epochDay: cityTime(atCityMinutes(date, zone, 720), zone).day,
      preview: 'preview',
    });
    expect(weather().sunAltitude).toBe(
      solarPosition(atCityMinutes(date, zone, 720), 0, 0).altitude,
    );
    expect(weather().windPreset).toBe('gusty');
    atlas.setLife({ time: 1380, wind: 'storm', season: 'unknown' });
    draw(30);
    // The storm's rain comes on over a few seconds, and then people shelter from it.
    expect(weather().rain).toBe(0);
    for (let at = 1000; at <= 1000 * WETNESS.start; at += 1000) draw(at);
    expect(weather().date?.preview).toBe(false);
    expect(weather().season).toBe('winter');
    expect(weather().sunAltitude).toBe(
      solarPosition(atCityMinutes(date, zone, 1380), 0, 0).altitude,
    );
    expect(weather()).toMatchObject({ windPreset: 'storm', storms: true, rain: 1 });
    // It leaves its marks on today's streets alone.
    atlas.setHistory({ stops: [{ year: 1950 }, { year: 2026 }], mapFrom: 2016 } as never);
    atlas.setYear(1950);
    for (let at = 1000; at <= 3000; at += 1000) draw(1000 * WETNESS.start + at);
    expect(weather()).not.toHaveProperty('storms');
  });
  it('plays a sunset for each time it is picked, in which only the sun moves, and opens at its end', async () => {
    const step = vi.spyOn(LifeWorld.prototype, 'step');
    const weather = () => step.mock.calls.at(-1)![5]!;
    const suns = () => vi.mocked(glyphPass).mock.calls.map((call) => call[14]!.altitude);
    const [from, to] = GOLDEN.sunset;
    atlas.destroy();
    atlas = createAtlas(canvas, {
      tilesUrl: '/tiles/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lat: 0, lng: 0, zoom: 19 },
      year: 2026,
      lifeWorker: false,
      now: () => new Date('2026-12-24T12:00:00Z'),
      life: { time: 'sunset', wind: 'calm' },
    });
    await vi.dynamicImportSettled();
    draw(10);
    expect(weather().sunAltitude).toBeCloseTo(to, 2);
    const { minutes } = weather();
    expect(minutes).toBeGreaterThan(17 * 60);
    expect(minutes).toBeLessThan(18 * 60);

    // The page hands over every setting, whichever of them changed.
    atlas.setLife({ ...atlas.getLife(), picked: 1 });
    let at = 20;
    draw(at);
    expect(weather().sunAltitude).toBeGreaterThan(from - 0.2);
    vi.mocked(glyphPass).mockClear();
    for (const end = at + 2000; at < end;) draw((at += 16));
    const seen = suns();
    expect(seen).toEqual([...seen].sort((a, b) => b - a));
    // About ten times a second, and not in every frame.
    expect(new Set(seen).size).toBeGreaterThan(15);
    expect(new Set(seen).size).toBeLessThan(25);
    expect(weather().minutes).toBe(minutes);
    atlas.setLife({ ...atlas.getLife(), wind: 'breeze' });
    draw((at += 16));
    expect(weather().sunAltitude).toBeGreaterThan(seen.at(-1)! - 0.2);
    expect(weather().sunAltitude).toBeLessThanOrEqual(seen.at(-1)!);

    // It waits for whoever looks elsewhere for a while.
    draw((at += 60_000));
    expect(weather().sunAltitude).toBeGreaterThan(from - 1);
    for (const end = at + GOLDEN.seconds * 1000; at < end;) draw((at += 250));
    expect(weather().sunAltitude).toBeCloseTo(to, 2);
    expect(weather().minutes).toBe(minutes);

    atlas.setLife({ ...atlas.getLife(), picked: 2 });
    draw((at += 250));
    expect(weather().sunAltitude).toBeGreaterThan(from - 0.2);
    // With less motion it is over at once, and does not begin again without.
    atlas.setReducedMotion(true);
    draw((at += 250));
    atlas.setReducedMotion(false);
    draw((at += 250));
    draw((at += 250));
    expect(suns().at(-1)).toBeCloseTo(to, 2);
  });
  it('compiles residential samplers only while a fireworks season is selected', async () => {
    atlas.destroy();
    labelFixture.enabled = true;
    labelFixture.loaded = {
      mesh: { crowns: { count: 0 } } as TileMesh,
      labels: [],
      life: new LifeBuilder().finish(),
      residential: new Float64Array([1, 1000, 2000]),
    };
    const compile = vi.spyOn(FireworkSites, 'residentialFireworkSites');
    atlas = createAtlas(canvas, {
      tilesUrl: '/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lng: 0, lat: 0, zoom: 18 },
      year: 2026,
      cityLife: {
        source: 'Synthetic calendar',
        seasons: [
          {
            id: 'new-year',
            title: { en: 'New Year' },
            window: { from: { month: 12, day: 31 }, to: { month: 1, day: 1 } },
            fireworks: { label: 'Fireworks', variants: ['peony'] },
          },
        ],
      },
      life: { season: 'auto' },
      now: () => new Date('2026-06-01T12:00:00Z'),
    });
    await vi.dynamicImportSettled();
    draw(100);
    expect(compile).not.toHaveBeenCalled();
    expect(labelFixture.residentialRequests).toHaveBeenLastCalledWith(false, [
      { z: 16, x: 32768, y: 32768 },
    ]);
    atlas.setLife({ season: 'new-year' });
    draw(200);
    expect(compile).toHaveBeenCalledTimes(1);
    expect(labelFixture.residentialRequests).toHaveBeenLastCalledWith(true, [
      { z: 16, x: 32768, y: 32768 },
    ]);
    atlas.setCamera({ lng: 0.00001 });
    draw(300);
    expect(compile).toHaveBeenCalledTimes(1);
    atlas.setLife({ season: 'auto' });
    draw(400);
    labelFixture.loaded = {
      ...labelFixture.loaded,
      residential: new Float64Array([2, 2000, 3000]),
    };
    labelFixture.arrive?.();
    draw(500);
    expect(compile).toHaveBeenCalledTimes(1);
    atlas.setLife({ season: 'new-year' });
    draw(600);
    expect(compile).toHaveBeenCalledTimes(2);
  });
  it('prepares bunting as its fade becomes visible without a tile arrival', async () => {
    atlas.destroy();
    labelFixture.enabled = true;
    const b = new LifeBuilder();
    b.line(
      [
        { x: 0, y: 2000 },
        { x: 4096, y: 2000 },
      ],
      LifeLine.roadMinor,
      8,
    );
    b.place({ x: 2000, y: 2000 }, 'worship', 20);
    labelFixture.loaded = {
      mesh: { crowns: { count: 0 } } as TileMesh,
      labels: [],
      life: b.finish(),
    };
    atlas = createAtlas(canvas, {
      tilesUrl: '/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lng: 0, lat: 0, zoom: 16.5 },
      year: 2026,
      life: { season: 'feast' },
      cityLife: {
        source: 'Synthetic calendar',
        seasons: [
          {
            id: 'feast',
            title: { en: 'Feast' },
            window: { from: { month: 9, day: 1 }, to: { month: 9, day: 20 } },
            bunting: { label: 'Rows', near: ['worship'], radius_m: 300, spacing_m: 30 },
          },
        ],
      },
    });
    await vi.dynamicImportSettled();
    const hasBunting = () =>
      vi
        .mocked(fixturePass)
        .mock.calls.at(-1)![5]
        .some((f) => f.kind === 'season-bunting');
    draw(100);
    expect(hasBunting()).toBe(false);
    atlas.setCamera({ zoom: 16.75 });
    draw(200);
    expect(hasBunting()).toBe(true);
    atlas.setCamera({ zoom: 16.5 });
    draw(300);
    expect(hasBunting()).toBe(false);
  });

  it('updates carried candle ink clocks in daylight when the lighting pass stays idle', async () => {
    atlas.destroy();
    atlas = createAtlas(canvas, {
      tilesUrl: '/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lat: 0, lng: 0, zoom: 18 },
      year: 2026,
      timezone: 'UTC',
      now: () => new Date('2026-10-02T12:00:00Z'),
      life: { time: 720, wind: 'calm' },
      lifeWorker: false,
    });
    await vi.dynamicImportSettled();
    vi.spyOn(LifeWorld.prototype, 'visible').mockReturnValue([
      { kind: 'person', lng: 0, lat: 0, flap: 0, candle: true, effectClock: -2 },
    ]);
    vi.mocked(lifePass).mockImplementation((_gl, targets) => {
      const life = new Uint8Array(targets.cols * targets.rows * 4);
      vi.mocked(lifeRaster).mockReturnValue({
        life,
        owners: new Uint32Array(targets.cols * targets.rows),
        revision: 1,
        light: life,
        lamps: null,
        ...vehicleBuffers(),
      });
      return 1;
    });
    draw(100);
    draw(150);
    expect(lightPass).not.toHaveBeenCalled();
    expect(effectClockPass).toHaveBeenLastCalledWith(gl, expect.anything());
  });

  const hoverAgent = () => {
    atlas.setQuality('high');
    vi.spyOn(LifeWorld.prototype, 'visible').mockImplementation(function (this: LifeWorld) {
      return [
        {
          kind: 'person',
          inspectionId: 99,
          lng: this.signalClock * 0.00001,
          lat: 0,
          flap: this.signalClock,
        },
      ];
    });
    vi.mocked(lifePass).mockImplementation((_gl, targets) => {
      const life = new Uint8Array(targets.cols * targets.rows * 4);
      for (let i = 0; i < life.length; i += 4) {
        life[i + 1] = classId('life_person');
        life[i + 2] = 2;
      }
      vi.mocked(lifeRaster).mockReturnValue({
        life,
        owners: new Uint32Array(targets.cols * targets.rows).fill(1),
        revision: time,
        light: life,
        lamps: null,
        ...vehicleBuffers(),
      });
      return 1;
    });
    draw(100);
    input.intents!.hover([2, 3]);
    draw(150);
    draw(200);
  };

  it('projects cursor rings locally and clears them with mouse hover and Life', async () => {
    await usePauseMode('item');
    draw(100);
    input.intents!.hover([120, 90]);
    draw(150);
    input.intents!.hover([140, 90]);
    draw(200);
    const rings = vi.mocked(glyphPass).mock.calls.at(-1)![11]!.ripples!;
    expect(rings).toHaveLength(2);
    expect(rings.every(([x, y]) => Math.abs(x) < 200 && Math.abs(y) < 200)).toBe(true);
    input.intents!.hover(null);
    draw(250);
    expect(vi.mocked(glyphPass).mock.calls.at(-1)![11]!.ripples).toEqual([]);
    input.intents!.hover([120, 90]);
    draw(300);
    atlas.setLife({ enabled: false });
    draw(350);
    expect(vi.mocked(glyphPass).mock.calls.at(-1)![11]!.ripples).toEqual([]);
  });
  it('sends CSS cursor wind and unchanged-point rest, rebases resize and rejects inactive hover', async () => {
    const frames: FrameInput[] = [];
    const createInline = InlineHosts.createConfiguredInlineHost;
    vi.spyOn(InlineHosts, 'createConfiguredInlineHost').mockImplementation((...args) => {
      const host = createInline(...args),
        request = host.request.bind(host);
      host.request = (frame) => {
        frames.push(frame);
        return request(frame);
      };
      return host;
    });
    await usePauseMode('item');
    draw(100);
    input.intents!.hover([100, 90]);
    draw(150);
    expect(frames.at(-1)!.step.gust).toBeUndefined();
    input.intents!.hover([150, 90]);
    draw(200);
    expect(frames.at(-1)!.step.gust).toMatchObject({ dir: [1, 0] });
    expect(frames.at(-1)!.step.gust!.strength).toBeGreaterThan(0);
    input.intents!.hover([150, 90]);
    draw(1250);
    expect(frames.at(-1)!.step.pointerRest).toBe(1.1);
    expect(frames.at(-1)!.step.gust).toBeUndefined();
    input.intents!.hover([160, 90]);
    draw(1300);
    resized([], {} as ResizeObserver);
    draw(1350);
    expect(frames.at(-1)!.step.gust).toBeUndefined();
    visibility.watched = false;
    visibility.changed!(false);
    input.intents!.hover([180, 90]);
    visibility.watched = true;
    visibility.changed!(true);
    draw(1400);
    expect(frames.at(-1)!.step).not.toHaveProperty('pointerRest');
    atlas.setReducedMotion(true);
    input.intents!.hover([190, 90]);
    atlas.setReducedMotion(false);
    draw(1450);
    expect(frames.at(-1)!.step).not.toHaveProperty('pointer');
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    input.intents!.hover([200, 90]);
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    await vi.dynamicImportSettled();
    draw(1500);
    expect(frames.at(-1)!.step).not.toHaveProperty('gust');
  });
  it('carries geographic mouse hover in frames and clears it on input, flight and Life changes', async () => {
    const frames: FrameInput[] = [];
    const createInline = InlineHosts.createConfiguredInlineHost;
    vi.spyOn(InlineHosts, 'createConfiguredInlineHost').mockImplementation((...args) => {
      const host = createInline(...args);
      const request = host.request.bind(host);
      host.request = (frame) => {
        frames.push(frame);
        return request(frame);
      };
      return host;
    });
    await usePauseMode('item');
    draw(100);
    expect(frames.at(-1)!.step).not.toHaveProperty('pointer');
    input.intents!.hover([120, 90]);
    draw(150);
    const frame = frames.at(-1)!;
    expect(frame.step.pointer).toEqual(
      viewportFor(frame.gust.camera, frame.gust.size).unproject([120, 90]),
    );
    draw(200);
    expect(frames.at(-1)!.step.pointer).toBe(frame.step.pointer);
    Object.defineProperty(canvas, 'clientWidth', { value: 500, configurable: true });
    resized([], {} as ResizeObserver);
    draw(250);
    const resizedFrame = frames.at(-1)!;
    expect(resizedFrame.step.pointer).not.toBe(frame.step.pointer);
    expect(resizedFrame.step.pointer).toEqual(
      viewportFor(resizedFrame.gust.camera, resizedFrame.gust.size).unproject([120, 90]),
    );
    expect(frame.step.pointer).toEqual(
      viewportFor(frame.gust.camera, frame.gust.size).unproject([120, 90]),
    );
    // Press and leave both clear hover in attachInput; the renderer receives null.
    input.intents!.hover(null);
    draw(300);
    expect(frames.at(-1)!.step).not.toHaveProperty('pointer');
    input.intents!.hover([120, 90]);
    draw(350);
    input.intents!.pan(1, 0);
    draw(400);
    expect(frames.at(-1)!.step).not.toHaveProperty('pointer');
    input.intents!.hover([120, 90]);
    draw(450);
    const movedFrame = frames.at(-1)!;
    expect(movedFrame.step.pointer).not.toBe(resizedFrame.step.pointer);
    expect(movedFrame.step.pointer).toEqual(
      viewportFor(movedFrame.gust.camera, movedFrame.gust.size).unproject([120, 90]),
    );
    atlas.flyTo({ lng: 0.01 }, { duration: 1000 });
    draw(500);
    expect(frames.at(-1)!.step).not.toHaveProperty('pointer');
    draw(1600);
    input.intents!.hover([120, 90]);
    atlas.setLife({ enabled: false });
    draw(1650);
    atlas.setLife({ enabled: true });
    draw(1700);
    expect(frames.at(-1)!.step).not.toHaveProperty('pointer');
  });

  it('sends only the hovered identity while continuing requests, other poses and shared clocks', async () => {
    atlas.destroy();
    let generation = 1,
      clock = 0;
    let first = 0,
      second = 0;
    let latest: Hosts.FrameView | undefined;
    const request = vi.fn((frame: FrameInput) => {
      clock += frame.step.dt;
      if (frame.inspection?.id !== 1) first += 0.000001;
      second += 0.000001;
      latest = {
        generation,
        puffs: new Float64Array(0),
        folklore: { sprites: [], haunts: [] },
        signalClock: clock,
        procession: undefined,
        cellGuard: () => undefined,
        agents: [
          { kind: 'person', inspectionId: 1, lng: first, lat: 0, flap: 0 },
          { kind: 'person', inspectionId: 2, lng: second, lat: 0, flap: 0 },
        ],
      };
      return true;
    });
    vi.spyOn(InlineHosts, 'createConfiguredInlineHost').mockReturnValue({
      invalidateFrame() {},
      invalidateFolklore() {},
      sync() {},
      clearTiles() {},
      request,
      latest: () => latest,
      setProcessions() {},
      setEmergency() {},
      setFarmland() {},
      setAreas() {},
      setGrounds() {},
      setStreets() {},
      setLive() {},
      play: () => false,
      stop() {},
      dispose() {},
    });
    atlas = createAtlas(canvas, {
      tilesUrl: '/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lat: 0, lng: 0, zoom: 18 },
      year: 2026,
      lifeWorker: false,
    });
    await vi.dynamicImportSettled();
    hoverAgent();
    draw(250);
    const held = first,
      moving = second,
      signal = clock;
    for (const at of [300, 350, 400]) draw(at);
    expect(first).toBe(held);
    expect(second).toBeGreaterThan(moving);
    expect(clock).toBeGreaterThan(signal);
    expect(request.mock.calls.at(-1)![0].inspection?.id).toBe(1);
    generation++;
    draw(450);
    draw(490);
    expect(request.mock.calls.at(-1)![0].inspection?.id).toBeNull();
    input.intents!.hover(null);
    draw(530);
    expect(first).toBeGreaterThan(held);
  });

  describe('following whoever was clicked', () => {
    let at = 240;
    const run = (frames: number) => {
      for (let i = 0; i < frames; i++) draw((at += 34));
    };
    const answered = vi.fn();
    beforeEach(() => answered.mockClear());
    /** Click the walking person, a feature lying under them. */
    const click = async () => {
      await usePauseMode('item');
      hoverAgent();
      vi.spyOn(TapCapture, 'captureTap').mockImplementation(
        (_point, tap, frame, _reads, _attachment, _current, done) => {
          done({ ...tap, agent: frame.agents.length - 1 });
          return true;
        },
      );
      const followed = vi.fn();
      atlas.on('followchange', followed);
      atlas.on('interact', answered);
      at = 240;
      input.intents!.tap([2, 3], 'mouse');
      return followed;
    };
    const off = () => {
      const agents = vi.mocked(lifePass).mock.calls.at(-1)![6];
      return Math.abs(atlas.project([agents[0]!.lng, agents[0]!.lat])[0] - 200);
    };

    it('rides along, holds nobody still and leaves input time alone', async () => {
      const followed = await click();
      expect(followed.mock.calls).toEqual([[{ label: 'Person (simulated)' }]]);
      const select = vi.spyOn(LifeInspection.prototype, 'select');
      const moves = vi.fn();
      const inputs = vi.fn();
      atlas.on('camerachange', moves);
      atlas.on('input', inputs);
      // The mouse stays over them, as it does after a click.
      input.intents!.hover([200, 150]);
      run(120);
      expect(atlas.getCamera().lng).toBeGreaterThan(0.00002);
      expect(atlas.getCamera().zoom).toBe(19);
      expect(off()).toBeLessThan(6);
      expect(select.mock.calls.every(([command]) => command.id === null)).toBe(true);
      expect(inputs).not.toHaveBeenCalled();
      // Their click is reported once, for sound, though the simulation answers it too.
      expect(answered).toHaveBeenCalledOnce();
      expect(answered.mock.calls[0]![0]).toMatchObject({
        kind: 'agent',
        agent: { kind: 'person' },
      });
      // Twice a second, not every frame.
      expect(moves.mock.calls.length).toBeLessThan(11);
      expect(followed).toHaveBeenCalledOnce();
    });

    it('takes a quick miss beside them for one more poke, and a later one for the ground', async () => {
      await click();
      const added = vi.spyOn(TapQueue.prototype, 'add');
      vi.mocked(TapCapture.captureTap).mockImplementation(
        (_point, tap, _frame, _reads, _attachment, _current, done) => {
          done(tap);
          return true;
        },
      );
      const now = performance.now();
      const clock = vi.spyOn(performance, 'now').mockReturnValue(now + 200);
      expect(input.intents!.poking!([12, 9], 'mouse')).toBe(true);
      expect(input.intents!.poking!([60, 9], 'mouse')).toBe(false);
      input.intents!.tap([12, 9], 'mouse');
      expect(added.mock.lastCall![0]).toMatchObject({ agent: 0 });
      expect(added.mock.lastCall![1]!.agent).toMatchObject({ kind: 'person' });
      clock.mockReturnValue(now + 3000);
      expect(input.intents!.poking!([12, 9], 'mouse')).toBe(false);
      input.intents!.tap([12, 9], 'mouse');
      expect(added.mock.lastCall![0]).not.toHaveProperty('agent');
      clock.mockRestore();
    });

    it('takes quick clicks on a child with a kite for pokes too, not for a double tap', async () => {
      await click();
      atlas.stopFollowing();
      // They are known by their looks alone, and nobody follows them.
      const child = { kind: 'person', drawSeed: 5, lng: 0, lat: 0, flap: 0 } as const;
      vi.spyOn(LifeWorld.prototype, 'visible').mockReturnValue([
        { ...child, fieldLabel: 'Child flying a kite' },
      ]);
      run(12);
      input.intents!.tap([200, 150], 'mouse');
      expect(input.intents!.poking!([200, 150], 'mouse')).toBe(true);
    });

    it('knows them where they are by now, and shows their mood while the camera moves', async () => {
      const mood = { id: 'them', subject: 'person', mood: 'angry', poke: true } as const;
      const shown = vi.fn<(bubbles: EmojiInView[]) => void>();
      await click();
      atlas.on('emojichange', shown);
      run(20);
      expect(shown).not.toHaveBeenCalled();
      vi.spyOn(LifeWorld.prototype, 'visible').mockImplementation(function (this: LifeWorld) {
        const lng = this.signalClock * 0.00001;
        return [{ kind: 'person', inspectionId: 99, lng, lat: 0, flap: 0, emoji: mood }];
      });
      // They are drawn a little behind the simulation.
      run(12);
      const [x, y] = shown.mock.lastCall![0][0]!.point;
      expect(shown.mock.lastCall![0]).toMatchObject([mood]);
      expect(Math.abs(x - 200)).toBeLessThan(20);
      expect(input.intents!.poking!([x + 6, y + 6], 'mouse')).toBe(true);
      expect(input.intents!.poking!([x + 60, y], 'mouse')).toBe(false);
      atlas.stopFollowing();
      run(8);
      expect(shown.mock.lastCall![0].filter(({ id }) => id === 'them')).toEqual([]);
    });

    it('still hears what is clicked beside the road as it rides on', async () => {
      await click();
      run(10);
      await vi.dynamicImportSettled();
      run(2);
      vi.mocked(TapCapture.captureTap).mockImplementation(
        (_point, tap, _frame, _reads, _attachment, _current, done) => {
          done(tap);
          return true;
        },
      );
      let read: Parameters<typeof TouchModule.readGround>[3] | undefined;
      vi.spyOn(TouchModule, 'readGround').mockImplementation(
        (_reads, _at, _frame, done) => (read = done),
      );
      const added = vi.spyOn(TapQueue.prototype, 'add');
      const { lng } = atlas.getCamera();
      time += 2000;
      input.intents!.tap([300, 40], 'mouse');
      run(4);
      expect(atlas.getCamera().lng).not.toBe(lng);
      read!(undefined, null);
      expect(added).toHaveBeenCalledOnce();
    });

    it('waits with the camera, and keeps them still, while a press may become a hold', async () => {
      const followed = await click();
      run(10);
      await vi.dynamicImportSettled();
      const select = vi.spyOn(LifeInspection.prototype, 'select');
      const press = input.intents!.press!([200, 150], 'mouse')!;
      press.waits();
      run(1);
      const { lng } = atlas.getCamera();
      run(30);
      expect(atlas.getCamera().lng).toBe(lng);
      expect(select.mock.lastCall![0]).toMatchObject({ id: 99, pressed: true });
      press.over();
      run(10);
      expect(select.mock.lastCall![0].id).toBeNull();
      expect(atlas.getCamera().lng).toBeGreaterThan(lng);
      expect(followed).toHaveBeenCalledOnce();
      // Far out, and without Life, a press is only a click or a drag.
      atlas.setCamera({ zoom: 16 });
      expect(input.intents!.press!([200, 150], 'mouse')).toBeUndefined();
      atlas.setCamera({ zoom: 19 });
      expect(input.intents!.press!([200, 150], 'mouse')).toBeDefined();
      atlas.setLife({ enabled: false });
      expect(input.intents!.press!([200, 150], 'mouse')).toBeUndefined();
    });

    it('waits for them while the visitor carries them, and tells when they are up and down', async () => {
      const followed = await click();
      run(10);
      await vi.dynamicImportSettled();
      const moods = vi.fn();
      atlas.on('emojichange', moods);
      vi.spyOn(LifeWorld.prototype, 'step').mockImplementation(function (this: LifeWorld, ...args) {
        const hold = args[14]?.hold;
        this.holdReceipt = hold && {
          id: hold.id,
          ...(hold.done ? { state: 'over', landed: 'near' } : { state: 'held' }),
        };
      });
      const them = { kind: 'person', inspectionId: 99, lng: 0, lat: 0, flap: 0 } as const;
      vi.spyOn(LifeWorld.prototype, 'visible').mockImplementation(function (this: LifeWorld) {
        return this.holdReceipt?.state === 'held' ? [] : [them];
      });
      const press = input.intents!.press!([200, 150], 'mouse')!;
      press.waits();
      run(1);
      const grip = press.holds()!;
      // Longer than whoever is followed may be out of sight.
      run(90);
      expect(followed).toHaveBeenCalledOnce();
      expect(moods.mock.calls.flat(2)).toContainEqual(expect.objectContaining({ mood: 'scared' }));
      grip.move!([260, 150]);
      grip.end(false);
      const kinds = () => answered.mock.calls.map(([{ kind }]) => kind as string);
      run(3);
      expect(kinds()).toEqual(['agent', 'lift']);
      run(30);
      expect(kinds()).toEqual(['agent', 'lift', 'land']);
      expect(followed).toHaveBeenCalledOnce();
    });

    it('zooms around them, and ends when the visitor drags, not when a tap slips', async () => {
      const followed = await click();
      run(60);
      input.intents!.pan(1, 1);
      input.intents!.pan(30, 30, true);
      input.intents!.zoom(1, [150, 100]);
      run(30);
      expect(followed).toHaveBeenCalledOnce();
      expect(atlas.getCamera().zoom).toBe(20);
      expect(off()).toBeLessThan(10);
      input.intents!.pan(3, 0);
      input.intents!.pan(3, 0);
      expect(followed).toHaveBeenLastCalledWith({ label: null, reason: 'stopped' });
      const { lng } = atlas.getCamera();
      run(30);
      expect(atlas.getCamera().lng).toBe(lng);
    });

    it.each([
      ['a camera change', () => atlas.setCamera({ lng: 0.01 }), 'stopped'],
      ['a flight', () => atlas.flyTo({ lng: 0.01 }), 'stopped'],
      ['the app', () => atlas.stopFollowing(), 'stopped'],
      ['Life going off', () => atlas.setLife({ enabled: false }), 'stopped'],
      ['reduced motion', () => atlas.setReducedMotion(true), 'stopped'],
      [
        'them going away',
        () => {
          vi.spyOn(LifeWorld.prototype, 'visible').mockReturnValue([]);
          run(90);
        },
        'lost',
      ],
    ] as const)('ends with %s', async (_name, end, reason) => {
      const followed = await click();
      run(10);
      end();
      expect(followed.mock.calls.slice(1)).toEqual([[{ label: null, reason }]]);
      run(5);
      expect(followed).toHaveBeenCalledTimes(2);
    });
  });

  it('keeps the drawn Life pose, traffic clock and tooltip while environmental time advances', () => {
    const step = vi.spyOn(LifeWorld.prototype, 'step');
    const hovered = vi.fn();
    atlas.on('lifehover', hovered);
    hoverAgent();
    const count = step.mock.calls.length;
    const agents = vi.mocked(lifePass).mock.calls.at(-1)![6];
    const signal = vi.mocked(fixturePass).mock.calls.at(-1)![6];
    const lifeTime = vi.mocked(glyphPass).mock.calls.at(-1)![16];
    for (let at = 250; at <= 1200; at += 50) draw(at);
    expect(step.mock.calls.length).toBe(count);
    expect(vi.mocked(lifePass).mock.calls.at(-1)![6]).toBe(agents);
    expect(vi.mocked(fixturePass).mock.calls.at(-1)![6]).toBe(signal);
    expect(vi.mocked(glyphPass).mock.calls.at(-1)![16]).toBe(lifeTime);
    expect(vi.mocked(glyphPass).mock.calls.at(-1)![8]).toBeCloseTo(1.2);
    expect(hovered.mock.calls).toEqual([
      [{ label: 'Person (simulated)', point: [2, 3], followable: true }],
    ]);
    input.intents!.hover(null);
    draw(1220);
    expect(step.mock.calls.at(-1)![0]).toBeCloseTo(0.02);
    expect(atlas.getLife().enabled).toBe(true);
  });

  it.each(['item', 'all'] as const)(
    'reacquires %s inspection at a stationary pointer after internal resize and tile arrival',
    async (mode) => {
      await usePauseMode(mode);
      const hovered = vi.fn();
      atlas.on('lifehover', hovered);
      hoverAgent();
      resized([], {} as ResizeObserver);
      draw(250);
      draw(300);
      expect(hovered).toHaveBeenLastCalledWith({
        label: 'Person (simulated)',
        point: [2, 3],
        followable: true,
      });
      // A quality-driven DPR rebuild keeps the same CSS point and requests fresh evidence.
      atlas.setQuality('low');
      draw(310);
      draw(330);
      expect(hovered).toHaveBeenLastCalledWith({
        label: 'Person (simulated)',
        point: [2, 3],
        followable: true,
      });
      const tile = { z: 16, x: 32768, y: 32768 };
      const loaded = {
        mesh: { crowns: { count: 0 } } as TileMesh,
        labels: [],
        life: new LifeBuilder().finish(),
      } as LoadedTile;
      vi.spyOn(TileCache.prototype, 'tilesToDraw').mockReturnValue([tile]);
      vi.spyOn(TileCache.prototype, 'get').mockReturnValue(loaded);
      draw(350);
      draw(400);
      expect(hovered).toHaveBeenLastCalledWith({
        label: 'Person (simulated)',
        point: [2, 3],
        followable: true,
      });
    },
  );

  it.each(
    (['item', 'all'] as const).flatMap((mode) =>
      (['pan', 'zoom', 'camera', 'theme', 'time'] as const).map((action) => ({ mode, action })),
    ),
  )('clears $mode inspection on $action and requires fresh hover', async ({ mode, action }) => {
    await usePauseMode(mode);
    const select = vi.spyOn(LifeInspection.prototype, 'select');
    const step = vi.spyOn(LifeWorld.prototype, 'step');
    const hovered = vi.fn();
    atlas.on('lifehover', hovered);
    hoverAgent();
    if (action === 'pan') input.intents!.pan(20, 0);
    if (action === 'zoom') input.intents!.zoom(0.2, [0, 0]);
    if (action === 'camera') atlas.setCamera({ lng: 0.01 });
    if (action === 'theme') atlas.setTheme('light');
    if (action === 'time') atlas.setLife({ time: 1320 });
    expect(hovered).toHaveBeenLastCalledWith({ label: null, point: null });
    if (mode === 'item') expect(select.mock.calls.at(-1)![0].id).toBeNull();
    draw(250);
    draw(300);
    expect(step.mock.calls.at(-1)![0]).toBeCloseTo(0.05);
    expect(hovered).toHaveBeenLastCalledWith({ label: null, point: null });
    input.intents!.hover([2, 3]);
    draw(350);
    draw(400);
    const count = step.mock.calls.length;
    draw(450);
    if (mode === 'all') expect(step.mock.calls.length).toBe(count);
    else expect(step.mock.calls.length).toBeGreaterThan(count);
  });

  it.each(['item', 'all'] as const)(
    'suppresses %s hover during flights and lost visibility',
    async (mode) => {
      await usePauseMode(mode);
      const step = vi.spyOn(LifeWorld.prototype, 'step');
      const hovered = vi.fn();
      atlas.on('lifehover', hovered);
      hoverAgent();
      atlas.flyTo({ lng: 0.01 }, { duration: 1000 });
      expect(hovered).toHaveBeenLastCalledWith({ label: null, point: null });
      input.intents!.hover([2, 3]);
      draw(300);
      draw(350);
      expect(hovered).toHaveBeenLastCalledWith({ label: null, point: null });
      visibility.watched = false;
      visibility.changed!(false);
      draw(5000);
      time = 10_000;
      visibility.watched = true;
      visibility.changed!(true);
      draw(10_020);
      expect(step.mock.calls.at(-1)![0]).toBeCloseTo(0.02);
    },
  );

  it.each(['item', 'all'] as const)(
    'handles a late host reply during %s inspection',
    async (mode) => {
      atlas.destroy();
      const original: Hosts.FrameView = {
        agents: [{ kind: 'person', inspectionId: 42, lng: 0, lat: 0, flap: 0 }],
        procession: undefined,
        puffs: new Float64Array(0),
        folklore: { sprites: [], haunts: [] },
        signalClock: 1,
        cellGuard: () => undefined,
      };
      let latest = original;
      const request = vi.fn<(input: FrameInput) => boolean>(() => true);
      vi.spyOn(InlineHosts, 'createConfiguredInlineHost').mockReturnValue({
        invalidateFrame() {},
        invalidateFolklore() {},
        sync() {},
        clearTiles() {},
        request,
        latest: () => latest,
        setProcessions() {},
        setEmergency() {},
        setFarmland() {},
        setAreas() {},
        setGrounds() {},
        setStreets() {},
        setLive() {},
        play: () => false,
        stop() {},
        dispose() {},
      });
      atlas = createAtlas(canvas, {
        tilesUrl: '/test.pmtiles',
        bounds: [-1, -1, 1, 1],
        initialCamera: { lat: 0, lng: 0, zoom: 18 },
        year: 2026,
        lifeWorker: false,
        lifeHoverPause: mode,
      });
      await vi.dynamicImportSettled();
      hoverAgent();
      const count = request.mock.calls.length;
      latest = {
        ...original,
        puffs: new Float64Array(0),
        folklore: { sprites: [], haunts: [] },
        signalClock: 2,
        agents: [{ kind: 'person', inspectionId: 43, lng: 0.01, lat: 0, flap: 1 }],
        cellGuard: () => undefined,
      };
      draw(250);
      if (mode === 'all') {
        expect(request.mock.calls.length).toBe(count);
        expect(vi.mocked(lifePass).mock.calls.at(-1)![6]).toBe(original.agents);
        expect(vi.mocked(fixturePass).mock.calls.at(-1)![6]).toBe(1);
      } else {
        expect(request.mock.calls.length).toBeGreaterThan(count);
        expect(vi.mocked(lifePass).mock.calls.at(-1)![6]).toBe(latest.agents);
        draw(260);
        expect(request.mock.calls.at(-1)![0].inspection!.id).toBeNull();
      }
      input.intents!.hover(null);
      draw(270);
      expect(vi.mocked(lifePass).mock.calls.at(-1)![6]).toBe(latest.agents);
      expect(vi.mocked(fixturePass).mock.calls.at(-1)![6]).toBe(2);
    },
  );

  it('preserves live occurrence hover delay across replay start and stop', async () => {
    atlas.destroy();
    const setLive = vi.fn<(id: string | undefined, progress?: number) => void>();
    const visible: Hosts.FrameView = {
      agents: [{ kind: 'person', lng: 0, lat: 0, flap: 0 }],
      procession: undefined,
      puffs: new Float64Array(0),
      folklore: { sprites: [], haunts: [] },
      signalClock: 0,
      cellGuard: () => undefined,
    };
    vi.spyOn(InlineHosts, 'createConfiguredInlineHost').mockReturnValue({
      invalidateFrame() {},
      invalidateFolklore() {},
      sync() {},
      clearTiles() {},
      request: () => true,
      latest: () => visible,
      setProcessions() {},
      setEmergency() {},
      setFarmland() {},
      setAreas() {},
      setGrounds() {},
      setStreets() {},
      setLive,
      play: () => true,
      stop() {},
      dispose() {},
    });
    atlas = createAtlas(canvas, {
      tilesUrl: '/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lat: 0, lng: 0, zoom: 18 },
      year: 2026,
      lifeWorker: false,
      life: { time: 'live' },
      lifeHoverPause: 'all',
      now: () => new Date('2026-09-19T08:00:00Z'),
      processions: [
        {
          id: 'test',
          title: { en: 'Test' },
          status: 'draft',
          kind: 'fluvial',
          route: [
            [0, 0],
            [0.01, 0],
          ],
          length_m: 1000,
          schedule: {
            month: 9,
            weekday: 0,
            nth: 3,
            offset_days: -1,
            start: '15:00',
            duration_min: 180,
            timezone: 'Asia/Manila',
          },
        },
      ],
    });
    await vi.dynamicImportSettled();
    hoverAgent();
    const initial = setLive.mock.calls.at(-1)![1] as number;
    for (let at = 250; at <= 1200; at += 50) draw(at);
    const delayed = setLive.mock.calls.at(-1)![1] as number;
    expect(delayed).toBeLessThan(initial);
    atlas.playProcession('test');
    draw(1220);
    expect(setLive.mock.calls.at(-1)![1]).toBeLessThanOrEqual(delayed);
    const resumed = setLive.mock.calls.at(-1)![1];
    atlas.stopProcession();
    draw(1240);
    expect(setLive.mock.calls.at(-1)![1]).toBe(resumed);
    atlas.setLife({ time: 720 });
    draw(1260);
    atlas.setLife({ time: 'live' });
    draw(1280);
    expect(setLive.mock.calls.at(-1)![1]).toBe(initial);
  });

  it.each(['item', 'all'] as const)(
    'clears %s hover on exit, Life off, reduced motion and context loss',
    async (mode) => {
      await usePauseMode(mode);
      vi.spyOn(LifeWorld.prototype, 'visible').mockReturnValue([
        { kind: 'person', inspectionId: 99, lng: 0, lat: 0, flap: 0 },
      ]);
      vi.mocked(lifePass).mockImplementation((_gl, targets) => {
        const life = new Uint8Array(targets.cols * targets.rows * 4);
        for (let i = 0; i < life.length; i += 4) {
          life[i + 1] = classId('life_person');
          life[i + 2] = 2;
        }
        vi.mocked(lifeRaster).mockReturnValue({
          life,
          owners: new Uint32Array(targets.cols * targets.rows).fill(1),
          revision: time,
          light: life,
          lamps: null,
          ...vehicleBuffers(),
        });
        return 1;
      });
      const hovered = vi.fn();
      atlas.on('lifehover', hovered);
      draw(100);
      input.intents!.hover([2, 3]);
      draw(150);
      draw(200);
      expect(hovered).toHaveBeenLastCalledWith({
        label: 'Person (simulated)',
        point: [2, 3],
        followable: true,
      });
      expect(canvas.style.cursor).toBe('');
      input.intents!.hover(null);
      expect(hovered).toHaveBeenLastCalledWith({ label: null, point: null });
      input.intents!.hover([2, 3]);
      draw(250);
      draw(300);
      atlas.setLife({ enabled: false });
      expect(hovered).toHaveBeenLastCalledWith({ label: null, point: null });
      atlas.setLife({ enabled: true });
      draw(350);
      draw(400);
      atlas.setReducedMotion(true);
      expect(hovered).toHaveBeenLastCalledWith({ label: null, point: null });
      atlas.setReducedMotion(false);
      draw(450);
      draw(500);
      canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
      expect(hovered).toHaveBeenLastCalledWith({ label: null, point: null });
    },
  );

  it('copies focus inputs, avoids identical redraws and preserves focus across context restore', () => {
    atlas.setReducedMotion(true);
    draw(100);
    const descriptor = { classes: ['road_mid' as const], life: ['vendors' as const] };
    atlas.setFocus(descriptor);
    descriptor.life.length = 0;
    draw(200);
    const count = vi.mocked(glyphPass).mock.calls.length;
    const focused = vi.mocked(glyphPass).mock.calls.at(-1)![15]!;
    expect([...focused.life]).toEqual(['vendors']);
    atlas.setFocus({ classes: ['road_mid'], life: ['vendors'] });
    draw(250);
    expect(vi.mocked(glyphPass).mock.calls.length).toBe(count);
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    draw(300);
    expect(vi.mocked(glyphPass).mock.calls.at(-1)![15]!.key).toBe(focused.key);
    atlas.setFocus(null);
    draw(350);
    expect(
      vi
        .mocked(glyphPass)
        .mock.calls.at(-1)![15]!
        .mask.every((word) => word === 0),
    ).toBe(true);
  });

  it('packs speech ownership only at the speech zoom threshold', async () => {
    atlas.destroy();
    atlas = createAtlas(canvas, {
      tilesUrl: '/tiles/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lng: 0, lat: 0, zoom: 17 },
      year: 2026,
      dialogue: { native: { code: 'en', label: 'English' }, translations: [] },
    });
    await vi.dynamicImportSettled();
    vi.spyOn(LifeWorld.prototype, 'visible').mockReturnValue([
      { kind: 'person', lng: 0, lat: 0, flap: 0 },
    ]);
    draw(100);
    expect(vi.mocked(lifePass).mock.calls.at(-1)![11]).toBeUndefined();
    atlas.setCamera({ lng: 0, lat: 0, zoom: 18 });
    draw(200);
    expect(vi.mocked(lifePass).mock.calls.at(-1)![11]!.members).toBeInstanceOf(Uint8Array);
    atlas.setCamera({ lng: 0, lat: 0, zoom: 17 });
    draw(300);
    expect(vi.mocked(lifePass).mock.calls.at(-1)![11]).toBeUndefined();
  });

  it('delivers GPU visibility replies after a slow drawing frame', async () => {
    atlas.destroy();
    atlas = createAtlas(canvas, {
      tilesUrl: '/tiles/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lng: 0, lat: 0, zoom: 18 },
      year: 2026,
      dialogue: { native: { code: 'en', label: 'English' }, translations: [] },
    });
    await vi.dynamicImportSettled();
    vi.mocked(lifePass).mockImplementation((_gl, targets) => {
      const life = new Uint8Array(targets.cols * targets.rows * 4);
      vi.mocked(lifeRaster).mockReturnValue({
        life,
        owners: new Uint32Array(life.length / 4),
        revision: 0,
        light: life,
        lamps: null,
        ...vehicleBuffers(),
      });
      return 0;
    });
    vi.spyOn(LifeWorld.prototype, 'visible').mockReturnValue([
      { kind: 'person', lng: 0, lat: 0, flap: 0 },
    ]);
    const delivered: [string, number][] = [];
    vi.spyOn(Readback.prototype, 'poll').mockImplementation(() => {
      delivered.push(['poll', performance.now()]);
    });
    vi.spyOn(LifeHoverController.prototype, 'update').mockImplementation(() => {
      delivered.push(['hover', performance.now()]);
    });
    vi.spyOn(SpeechController.prototype, 'update').mockImplementation(() => {
      delivered.push(['speech', performance.now()]);
    });
    vi.mocked(glyphPass).mockImplementationOnce(() => {
      time += 300;
    });
    draw(20);
    expect(delivered).toEqual([
      ['poll', 320],
      ['hover', 320],
      ['speech', 320],
    ]);
  });
  it('waits for camera input to settle before scheduling speech visibility work', async () => {
    atlas.destroy();
    atlas = createAtlas(canvas, {
      tilesUrl: '/tiles/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lng: 0, lat: 0, zoom: 18 },
      year: 2026,
      dialogue: { native: { code: 'en', label: 'English' }, translations: [] },
    });
    await vi.dynamicImportSettled();
    vi.mocked(lifePass).mockImplementation((_gl, targets) => {
      const life = new Uint8Array(targets.cols * targets.rows * 4);
      vi.mocked(lifeRaster).mockReturnValue({
        life,
        owners: new Uint32Array(life.length / 4),
        revision: 0,
        light: life,
        lamps: null,
        ...vehicleBuffers(),
      });
      return 0;
    });
    vi.spyOn(LifeWorld.prototype, 'visible').mockReturnValue([
      { kind: 'person', lng: 0, lat: 0, flap: 0 },
    ]);
    const update = vi.spyOn(SpeechController.prototype, 'update').mockImplementation(() => {});
    draw(100);
    update.mockClear();
    for (let at = 120; at <= 400; at += 20) {
      time = at;
      atlas.setCamera({ lng: at / 10000, lat: 0, zoom: 18 });
      draw(at);
    }
    draw(540);
    expect(update).not.toHaveBeenCalled();
    draw(560);
    expect(update).toHaveBeenCalledOnce();
  });
  it('retains fixtures on tile reordering and invalidates on eviction or replacement with Life off', async () => {
    atlas.destroy();
    const a = { z: 16, x: 32768, y: 32768 },
      b = { ...a, x: a.x + 1 };
    const loaded = (id: string): LoadedTile => ({
      // The mocked cell pass does not inspect mesh buffers.
      mesh: { crowns: { count: 0 } } as TileMesh,
      labels: [],
      life: new LifeBuilder().finish(),
      utilities: [
        {
          version: 1,
          kind: 'pole',
          pole: {
            id,
            road: 'r',
            component: 'r/0',
            at: [0.001, -0.001],
            heading: [1, 0],
            normal: [0, 1],
            transformer: false,
          },
        },
      ],
    });
    const one = loaded('one');
    let two = loaded('two');
    const order = vi.spyOn(TileCache.prototype, 'tilesToDraw').mockReturnValue([a, b]);
    vi.spyOn(TileCache.prototype, 'get').mockImplementation((tile) => (tile.x === a.x ? one : two));
    atlas = createAtlas(canvas, {
      tilesUrl: '/tiles/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lat: 0, lng: 0, zoom: 19.5 },
      year: 2026,
      utilities: { derive: true },
      life: { enabled: false, time: 720 },
    });
    await vi.dynamicImportSettled();
    draw(10);
    const fixtures = vi.mocked(fixturePass).mock.calls.at(-1)![5];
    expect(fixtures).toHaveLength(2);
    order.mockReturnValue([b, a]);
    atlas.setCamera({ lng: 0.01 });
    draw(50);
    expect(vi.mocked(fixturePass).mock.calls.at(-1)![5]).toBe(fixtures);
    two = loaded('two');
    atlas.setCamera({ lng: 0.02 });
    draw(100);
    const replaced = vi.mocked(fixturePass).mock.calls.at(-1)![5];
    expect(replaced).not.toBe(fixtures);
    order.mockReturnValue([a]);
    atlas.setCamera({ lng: 0.03 });
    draw(150);
    expect(vi.mocked(fixturePass).mock.calls.at(-1)![5]).toHaveLength(1);
    atlas.setCamera({ zoom: 18 });
    draw(200);
    expect(vi.mocked(fixturePass).mock.calls.at(-1)![5]).toEqual([]);
  });
  it('releases inspection when the real calendar changes season without user input', async () => {
    atlas.destroy();
    let date = new Date('2026-12-31T04:00:00Z');
    atlas = createAtlas(canvas, {
      tilesUrl: '/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lat: 0, lng: 0, zoom: 19 },
      year: 2026,
      lifeWorker: false,
      now: () => date,
      cityLife: {
        source: 'Synthetic calendar',
        seasons: [
          {
            id: 'winter',
            title: { en: 'Winter' },
            window: { from: { month: 12, day: 31 }, to: { month: 1, day: 1 } },
            lanterns: { label: 'Lanterns', shape: 'star' },
          },
        ],
      },
    });
    await vi.dynamicImportSettled();
    const hovered = vi.fn();
    atlas.on('lifehover', hovered);
    hoverAgent();
    expect(hovered).toHaveBeenLastCalledWith({
      label: 'Person (simulated)',
      point: [2, 3],
      followable: true,
    });
    date = new Date('2027-01-02T04:00:00Z');
    draw(1100);
    expect(atlas.getSeason()).toBeNull();
    expect(hovered).toHaveBeenLastCalledWith({ label: null, point: null });
  });
  it('resolves the real city date immediately, independently of year/time, and changes fixtures without moving', async () => {
    atlas.destroy();
    let date = new Date('2026-11-30T16:01:00Z');
    const tile = { z: 16, x: 32768, y: 32768 },
      builder = new LifeBuilder();
    builder.addLamps([2000, 2000, 0, 7, 2010, 2000, 2020, 2000]);
    const loaded: LoadedTile = {
      mesh: { crowns: { count: 0 } } as TileMesh,
      labels: [],
      life: builder.finish(),
    };
    vi.spyOn(TileCache.prototype, 'tilesToDraw').mockReturnValue([tile]);
    vi.spyOn(TileCache.prototype, 'get').mockReturnValue(loaded);
    const winter = {
      id: 'winter',
      title: { en: 'Winter' },
      sources: [{ title: 'Calendar', url: 'https://example.com/calendar' }],
      window: { from: { month: 12, day: 1 }, to: { month: 1, day: 6 } },
      lanterns: { label: 'Stars', shape: 'star' as const },
    };
    atlas = createAtlas(canvas, {
      tilesUrl: '/tiles/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lat: 0, lng: 0, zoom: 19 },
      year: 1900,
      now: () => date,
      timezone: 'Asia/Manila',
      cityLife: { source: 'Synthetic calendar', seasons: [winter] },
      life: { enabled: false, time: 1320 },
    });
    await vi.dynamicImportSettled();
    expect(atlas.getSeason()?.id).toBe('winter');
    expect(atlas.getSeason()).toBe(atlas.getSeason());
    const events = vi.fn();
    atlas.on('seasonchange', events);
    draw(10);
    expect(
      vi
        .mocked(fixturePass)
        .mock.calls.at(-1)![5]
        .some((f) => f.kind === 'season-lantern'),
    ).toBe(true);
    const camera = atlas.getCamera();
    date = new Date('2027-01-07T04:00:00Z');
    draw(1100);
    expect(atlas.getSeason()).toBe(null);
    expect(events).toHaveBeenCalledWith(null);
    expect(
      vi
        .mocked(fixturePass)
        .mock.calls.at(-1)![5]
        .some((f) => f.kind === 'season-lantern'),
    ).toBe(false);
    atlas.setLife({ season: 'winter' });
    expect(atlas.getSeason()?.id).toBe('winter');
    draw(1200);
    expect(
      vi
        .mocked(fixturePass)
        .mock.calls.at(-1)![5]
        .some((f) => f.kind === 'season-lantern'),
    ).toBe(true);
    atlas.setLife({ season: 'unknown' });
    expect(atlas.getSeason()).toBe(null);
    expect(atlas.getCamera()).toEqual(camera);
    atlas.setLife({ season: 'winter' });
    atlas.setCamera({ zoom: 14 });
    draw(1300);
    expect(atlas.getCamera().zoom).toBe(15);
    expect(
      vi
        .mocked(fixturePass)
        .mock.calls.at(-1)![5]
        .some((f) => f.kind === 'season-lantern'),
    ).toBe(true);
    atlas.setCamera({ zoom: 19 });
    draw(1400);
    expect(
      vi
        .mocked(fixturePass)
        .mock.calls.at(-1)![5]
        .some((f) => f.kind === 'season-lantern'),
    ).toBe(true);
  });

  it('leaves profiling disabled by default and resets enabled profiles on context loss', async () => {
    draw(10);
    expect(atlas.getProfile()).toBeNull();
    atlas.resetProfile();
    atlas.destroy();
    atlas = createAtlas(canvas, {
      tilesUrl: '/tiles/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lat: 0, lng: 0, zoom: 18 },
      year: 2026,
      life: { time: 720, wind: 'storm' },
      profiling: true,
    });
    await vi.dynamicImportSettled();
    draw(20);
    expect(atlas.getProfile()!.samples).toHaveLength(1);
    expect(atlas.getProfile()!.stages.callback.count).toBe(1);
    // The first drawn frame places the windows: every per-pass stage is recorded once.
    const stages = atlas.getProfile()!.stages;
    for (const stage of [
      'cellPass',
      'labels',
      'sideWork',
      'select',
      'lifePass',
      'lights',
      'fixtures',
      'glyph',
    ] as const)
      expect(stages[stage].count, stage).toBe(1);
    atlas.resetProfile();
    expect(atlas.getProfile()!.samples).toHaveLength(0);
    draw(50);
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    expect(atlas.getProfile()!.samples).toHaveLength(0);
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    draw(100);
    expect(atlas.getProfile()!.samples).toHaveLength(1);
  });

  it('applies quality DPR caps and restores High without changing simulation clearance', () => {
    vi.stubGlobal('devicePixelRatio', 2);
    const step = vi.spyOn(LifeWorld.prototype, 'step');
    const changed = vi.fn();
    atlas.on('qualitychange', changed);
    draw(10);
    const minimum = step.mock.calls.at(-1)![6];
    expect(canvas.width).toBe(800);
    atlas.setQuality('low');
    draw(1010);
    expect(canvas.width).toBe(500);
    expect(step.mock.calls.at(-1)![6]).toBe(minimum);
    expect(atlas.getQuality()).toBe('low');
    expect(atlas.getStats().quality).toEqual({ choice: 'low', tier: 3, name: 'pixels' });
    expect(changed).toHaveBeenCalledWith({ choice: 'low', tier: 3, name: 'pixels' });
    atlas.setQuality('high');
    draw(2010);
    expect(canvas.width).toBe(800);
    expect(step.mock.calls.at(-1)![6]).toBe(minimum);
  });

  it.each([
    [60, 60],
    [90, 60],
    [100, 67],
    [120, 60],
    [144, 72],
  ])('caps a continuous camera stream on a %d Hz display at %d draws a second', (hz, drawn) => {
    draw(1000);
    const before = vi.mocked(glyphPass).mock.calls.length;
    for (let tick = 1; tick <= hz; tick++) {
      input.intents!.pan(2, 0);
      draw(1000 + (tick * 1000) / hz);
    }
    expect(Math.abs(vi.mocked(glyphPass).mock.calls.length - before - drawn)).toBeLessThanOrEqual(
      1,
    );
  });

  it('keeps a skipped camera move pending, then draws the latest one', () => {
    draw(1000);
    const drawn = vi.mocked(glyphPass).mock.calls.length;
    input.intents!.pan(4, 0);
    input.intents!.pan(4, 0);
    draw(1008);
    expect(vi.mocked(glyphPass).mock.calls.length).toBe(drawn);
    input.intents!.pan(4, 0);
    draw(1017);
    expect(vi.mocked(glyphPass).mock.calls.length).toBe(drawn + 1);
    expect(vi.mocked(glyphPass).mock.calls.at(-1)![5].camera).toEqual(atlas.getCamera());
    // Nothing else is dirty: the next skipped tick draws nothing.
    draw(1025);
    expect(vi.mocked(glyphPass).mock.calls.length).toBe(drawn + 1);
  });

  it('picks against the drawn camera while a newer one waits to draw', () => {
    const issue = vi.spyOn(Picker.prototype, 'issue');
    draw(1000);
    const shown = atlas.getCamera();
    expect(issue.mock.lastCall![0].camera).toEqual(shown);
    input.intents!.pan(40, 0);
    draw(1008);
    expect(atlas.getCamera()).not.toEqual(shown);
    expect(issue.mock.lastCall![0].camera).toEqual(shown);
    draw(1017);
    expect(issue.mock.lastCall![0].camera).toEqual(atlas.getCamera());
  });

  it('recovers Auto with skipped idle callbacks and keeps to one draw a tick', () => {
    const step = vi.spyOn(LifeWorld.prototype, 'step');
    for (let at = 50; at <= 4500; at += 50) draw(at);
    expect(atlas.getStats().quality.tier).toBe(1);
    for (let at = 4516; at < 19_500; at += 16) draw(at);
    step.mockClear();
    for (let at = 19_500; at < 24_500; at += 16) draw(at);
    expect(atlas.getStats().quality.tier).toBe(0);
    // These frames cost nothing, so idle animation keeps the interactive rate (pacing.ts
    // `lightFrames`): every 16 ms tick, and never more than one draw a tick.
    expect(step.mock.calls.length).toBeGreaterThan(157);
    expect(step.mock.calls.length).toBeLessThanOrEqual(313);
  });

  it('defers manual quality while a camera flight is active', () => {
    draw(10);
    atlas.flyTo({ lng: 0.2 }, { duration: 2000 });
    atlas.setQuality('low');
    draw(100);
    expect(atlas.getStats().quality.tier).toBe(0);
    draw(2100);
    expect(atlas.getStats().quality.tier).toBe(0);
    draw(3200);
    expect(atlas.getStats().quality.tier).toBe(3);
  });

  it('reads GPU metadata only for profiling and refreshes it after context restoration', async () => {
    expect(defaultGetExtension).not.toHaveBeenCalled();
    const extension = { UNMASKED_RENDERER_WEBGL: 123 };
    const getExtension = vi.fn((name: string) =>
      name === 'WEBGL_debug_renderer_info' ? extension : null,
    );
    Object.defineProperty(gl, 'getExtension', { value: getExtension });
    const getParameter = vi.spyOn(gl, 'getParameter').mockReturnValue('initial GPU');
    atlas.destroy();
    atlas = createAtlas(canvas, {
      tilesUrl: '/tiles/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lat: 0, lng: 0, zoom: 18 },
      year: 2026,
      profiling: true,
    });
    await vi.dynamicImportSettled();
    expect(atlas.getProfile()!.gpuRenderer).toBe('initial GPU');
    expect(atlas.getProfile()!.gpuRenderer).toBe('initial GPU');
    expect(getExtension).toHaveBeenCalledOnce();
    expect(getParameter).toHaveBeenCalledExactlyOnceWith(extension.UNMASKED_RENDERER_WEBGL);
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    getParameter.mockReturnValue('restored GPU');
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    expect(atlas.getProfile()!.gpuRenderer).toBe('restored GPU');
    expect(getExtension).toHaveBeenCalledTimes(2);
    expect(getParameter).toHaveBeenCalledTimes(2);
  });

  it('invalidates once, preserves Life settings, freezes animations, and resumes without catching up', () => {
    const clear = vi.spyOn(LifeWorld.prototype, 'clearTiles');
    const step = vi.spyOn(LifeWorld.prototype, 'step');
    vi.mocked(lifeRaster).mockReturnValue({
      life: new Uint8Array(4),
      owners: new Uint32Array(1),
      revision: 0,
      light: new Uint8Array(4),
      lamps: null,
      ...vehicleBuffers(),
    });
    vi.spyOn(LifeWorld.prototype, 'visible').mockReturnValue([
      { kind: 'person', lng: 0, lat: 0, flap: 0 },
    ]);
    draw(100);
    const saved = atlas.getLife();
    atlas.setReducedMotion(true);
    expect(clear).toHaveBeenCalled();
    draw(200);
    expect(atlas.getLife()).toEqual(saved);
    expect(vi.mocked(glyphPass).mock.calls.at(-1)![9]).toBe(true);
    expect(vi.mocked(selectPass).mock.calls.at(-1)![6]).toBe(0);
    expect(vi.mocked(lifePass).mock.calls.at(-1)![6]).toEqual([]);
    expect(vi.mocked(glyphPass).mock.calls.at(-1)![11]!.fish).toBe(false);
    const frames = vi.mocked(cellPass).mock.calls.length;
    atlas.setReducedMotion(true);
    draw(250);
    expect(vi.mocked(cellPass).mock.calls.length).toBe(frames);
    time = 10_000;
    atlas.setReducedMotion(false);
    draw(10_020);
    expect(step.mock.calls.at(-1)![0]).toBeCloseTo(0.02);
    expect(vi.mocked(glyphPass).mock.calls.at(-1)![9]).toBe(false);
  });

  it('finishes a flight at its destination and emits its end only once', () => {
    draw(0);
    const ended = vi.fn();
    atlas.on('flyend', ended);
    atlas.flyTo({ lat: 0.1, lng: 0.2, zoom: 19 }, { duration: 2000 });
    draw(100);
    atlas.setReducedMotion(true);
    expect(atlas.getCamera()).toEqual({ lat: 0.1, lng: 0.2, zoom: 19 });
    expect(ended).toHaveBeenCalledTimes(1);
    atlas.setReducedMotion(true);
    draw(3000);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('disables animals and fish with Life while keeping the selected weather', () => {
    const clear = vi.spyOn(LifeWorld.prototype, 'clearTiles');
    const step = vi.spyOn(LifeWorld.prototype, 'step');
    vi.mocked(lifeRaster).mockReturnValue({
      life: new Uint8Array(4),
      owners: new Uint32Array(1),
      revision: 0,
      light: new Uint8Array(4),
      lamps: null,
      ...vehicleBuffers(),
    });
    vi.spyOn(LifeWorld.prototype, 'visible').mockReturnValue([
      { kind: 'cat', lng: 0, lat: 0, flap: 2 },
    ]);
    draw(100);
    const frames = step.mock.calls.length;
    atlas.setLife({ enabled: false });
    expect(clear).toHaveBeenCalled();
    draw(200);
    expect(step.mock.calls.length).toBe(frames);
    expect(vi.mocked(lifePass).mock.calls.at(-1)![6]).toEqual([]);
    const weather = vi.mocked(glyphPass).mock.calls.at(-1)![11]!;
    expect(weather.fish).toBe(false);
    expect(weather.rain).toBeGreaterThan(0);
    expect(atlas.getLife().wind).toBe('storm');
    atlas.setLife({ enabled: true });
    draw(300);
    expect(step.mock.calls.length).toBeGreaterThan(frames);
    expect(vi.mocked(lifePass).mock.calls.at(-1)![6]).toHaveLength(1);
  });

  it('clears moving headlight beams when motion is reduced', () => {
    atlas.setLife({ time: 1320 });
    vi.mocked(lifeRaster).mockReturnValue({
      life: new Uint8Array(4),
      owners: new Uint32Array(1),
      revision: 0,
      light: new Uint8Array(4),
      lamps: null,
      ...vehicleBuffers(),
    });
    vi.spyOn(LifeWorld.prototype, 'visible').mockReturnValue([
      // This one is about to blink its headlights as well.
      { kind: 'vehicle', vehicle: 'car', lng: 0, lat: 0, ahead: [0.01, 0], flap: 0, flash: 0 },
    ]);
    draw(100);
    expect(vi.mocked(lightPass).mock.calls.at(-1)![5]).toHaveLength(1);
    atlas.setReducedMotion(true);
    draw(200);
    expect(vi.mocked(lightPass).mock.calls.at(-1)![5]).toEqual([]);
  });

  it('packs Life and its lights before select, which shares the frame lighting with glyphs', () => {
    atlas.setLife({ time: 1320 });
    vi.mocked(lifeRaster).mockReturnValue({
      life: new Uint8Array(4),
      owners: new Uint32Array(1),
      revision: 0,
      light: new Uint8Array(4),
      lamps: null,
      ...vehicleBuffers(),
    });
    const visible = vi.spyOn(LifeWorld.prototype, 'visible');
    const order = () => {
      const last = (mock: { mock: { invocationCallOrder: number[] } }) =>
        mock.mock.invocationCallOrder.at(-1) ?? -1;
      return {
        life: last(vi.mocked(lifePass)),
        lights: Math.max(last(vi.mocked(lightPass)), last(vi.mocked(effectClockPass))),
        select: last(vi.mocked(selectPass)),
        fixtures: last(vi.mocked(fixturePass)),
        glyphs: last(vi.mocked(glyphPass)),
      };
    };
    const inOrder = () => {
      const o = order();
      expect(o.life).toBeLessThan(o.lights);
      expect(o.lights).toBeLessThan(o.select);
      expect(o.select).toBeLessThan(o.fixtures);
      expect(o.fixtures).toBeLessThan(o.glyphs);
      // One lighting payload, the clouds the glyph pass gets.
      const lighting = vi.mocked(selectPass).mock.calls.at(-1)![13]!;
      const glyphs = vi.mocked(glyphPass).mock.calls.at(-1)!;
      expect(glyphs[21]).toBe(lighting);
      expect(lighting.u_cloudCover).toBe(glyphs[11]!.cloudCover ?? 0);
      expect(lighting.u_cloudOffset).toEqual(glyphs[11]!.cloudOffset ?? [0, 0]);
      return lighting;
    };
    const car = (lng: number): VisibleAgent => ({
      kind: 'vehicle',
      vehicle: 'car',
      lng,
      lat: 0,
      ahead: [lng + 0.01, 0],
      flap: 0,
    });
    visible.mockReturnValue([car(0)]);
    draw(100);
    inOrder();
    const first = vi.mocked(lightPass).mock.calls.at(-1)![5];
    // The next frame's accepted agents reach the lights before select reads them.
    visible.mockReturnValue([car(0.002)]);
    draw(200);
    inOrder();
    const beams = vi.mocked(lightPass).mock.calls.at(-1)![5];
    expect(beams).toHaveLength(1);
    expect(beams).not.toBe(first);
    expect(vi.mocked(lightPass).mock.invocationCallOrder.at(-1)).toBeLessThan(
      vi.mocked(selectPass).mock.invocationCallOrder.at(-1)!,
    );
    // Reduced motion holds the lighting steady: no shimmer, no candle flare.
    atlas.setReducedMotion(true);
    draw(300);
    const still = inOrder();
    expect(still.u_shimmer).toBe(false);
    expect(still.u_candleFlare).toEqual([0, 0, 0, -1]);
    // Life off: its beams clear before select, and the order holds.
    atlas.setReducedMotion(false);
    atlas.setLife({ enabled: false });
    draw(400);
    inOrder();
    expect(vi.mocked(lifePass).mock.calls.at(-1)![6]).toEqual([]);
    expect(vi.mocked(lightPass).mock.calls.at(-1)![5]).toEqual([]);
  });

  it('rebuilds cached palettes on a theme change', () => {
    draw(0);
    const first = vi.mocked(glyphPass).mock.calls.at(-1)![3].uniforms;
    atlas.setTheme('light');
    draw(100);
    const next = vi.mocked(glyphPass).mock.calls.at(-1)![3].uniforms;
    expect(next).not.toBe(first);
    expect(next.label).not.toEqual(first.label);
    draw(200);
    expect(vi.mocked(glyphPass).mock.calls.at(-1)![3].uniforms).toBe(next);
  });

  it('does not accumulate lost-context time when Life is reenabled before restoration', () => {
    const step = vi.spyOn(LifeWorld.prototype, 'step');
    draw(100);
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    time = 1000;
    atlas.setLife({ enabled: false });
    atlas.setLife({ enabled: true });
    time = 10_000;
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    draw(10_020);
    expect(step.mock.calls.at(-1)![0]).toBeCloseTo(0.02);
  });

  it('applies a preference changed while the context was lost to the restored frame', () => {
    draw(0);
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    atlas.setReducedMotion(true);
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    draw(100);
    expect(vi.mocked(glyphPass).mock.calls.at(-1)![9]).toBe(true);
    expect(atlas.getStats().gpuFrameMs).toBeNull();
  });
});

describe('label focus in the renderer frame', () => {
  let atlas: Atlas, canvas: HTMLCanvasElement, next: FrameRequestCallback, time: number;
  const draw = (at: number) => {
    time = at;
    next(at);
  };
  const focus = () => vi.mocked(overlayPass).mock.calls.at(-1)?.[7];
  const hover = (id: number) => {
    input.intents!.hover([20, 20]);
    labelFixture.reply!({
      index: id,
      click: false,
      point: [20, 20],
      foot: [20, 20],
      camera: atlas.getCamera(),
      size: { width: 400, height: 300 },
    });
  };
  beforeEach(async () => {
    vi.clearAllMocks();
    labelFixture.enabled = true;
    visibility.watched = true;
    const actual = await vi.importActual<typeof PassesModule>('./passes');
    vi.mocked(overlayPass).mockReset().mockImplementation(actual.overlayPass);
    vi.mocked(labelsInView).mockReset().mockImplementation(actual.labelsInView);
    vi.mocked(lifePass).mockReset().mockReturnValue(0);
    vi.mocked(lifeRaster).mockReturnValue(null);
    labelFixture.known = true;
    labelFixture.region = undefined;
    const labels: TileLabel[] = [1, 7, 9].map((id) => ({
      id,
      text: `Name ${id}`,
      lng: 0,
      lat: 0,
      rank: LabelRank.landmark,
      band: { min: 17 },
    }));
    // Rasterization is mocked; only crown presence, labels and the empty Life payload are read.
    labelFixture.loaded = {
      mesh: { crowns: { count: 1 } },
      labels,
      life: new LifeBuilder().finish(),
    } as LoadedTile;
    time = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => time);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      next = callback;
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    canvas = document.createElement('canvas');
    Object.defineProperties(canvas, { clientWidth: { value: 400 }, clientHeight: { value: 300 } });
    const gl = {
      getExtension: () => null,
      bindTexture: vi.fn(),
      pixelStorei: vi.fn(),
      texSubImage2D: vi.fn(),
      bindBuffer: vi.fn(),
      bufferData: vi.fn(),
    } as unknown as WebGL2RenderingContext;
    vi.spyOn(canvas, 'getContext').mockReturnValue(gl);
    atlas = createAtlas(canvas, {
      tilesUrl: '/tiles/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lng: 0, lat: 0, zoom: 18 },
      year: 2026,
      reducedMotion: true,
      life: { enabled: false, time: 720, wind: 'storm' },
    });
    await vi.dynamicImportSettled();
  });
  afterEach(() => {
    atlas.destroy();
    labelFixture.enabled = false;
    vi.mocked(overlayPass).mockReturnValue([]);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('draws detailed road geometry when a longer region copy has the same feature id', () => {
    const detail: TileLabel = {
      ...labelFixture.loaded!.labels[0]!,
      rank: LabelRank.roadMajor,
      lng: 0.0002,
      angle: 0,
      run: [
        [-0.0003, 0],
        [0.0007, 0],
      ],
    };
    labelFixture.loaded = { ...labelFixture.loaded!, labels: [detail] };
    labelFixture.region = {
      ...labelFixture.loaded,
      labels: [
        {
          ...detail,
          lng: 0,
          angle: 0.3,
          run: [
            [-0.003, 0],
            [0.003, 0],
          ],
        },
      ],
    };
    draw(10);
    const call = vi.mocked(overlayPass).mock.calls.at(-1)!;
    const [col, row] = call[4].toCell(detail.lng, detail.lat);
    expect(call[5][0]).toMatchObject({
      id: detail.id,
      // Letters along a street stand where it is, not in the cells.
      col: expect.closeTo(col - 0.5, 6) as number,
      row: expect.closeTo(row - 0.5, 6) as number,
      angle: detail.angle,
    });
    expect(vi.mocked(overlayPass).mock.results.at(-1)?.value).toHaveLength(1);
  });

  it('moves the name of a building with its roof, once that leans, and back', async () => {
    labelFixture.built = 7;
    const { loaded } = labelFixture;
    const labels = loaded!.labels.map((label) => ({ ...label, lng: 0.0004, lat: 0.0001 }));
    labelFixture.loaded = { ...loaded!, labels };
    const places = () =>
      Object.fromEntries(
        vi.mocked(overlayPass).mock.lastCall![5].map(({ id, col, row }) => [id, [col, row]]),
      );
    draw(10);
    await vi.dynamicImportSettled();
    draw(15);
    const flat = places();
    /** Draws the ground, whose roofs lean only once all that takes has linked. */
    const ground = () =>
      vi.mocked(asciiPass).mock.lastCall![4].drawGround!({ box: [5, 9], slots: [4, 4], base: [0, 0], offset: [0, 0] } as never); // prettier-ignore
    atlas.setTilt(15);
    draw(20);
    ground();
    draw(25);
    expect(places()).toEqual(flat);
    leaning.shown = { framebuffer: 'shown' };
    ground();
    draw(28);
    const { 7: roof, ...others } = places();
    expect(others).toEqual({ 1: flat[1], 9: flat[9] });
    expect(roof![0]).toBeGreaterThan(flat[7]![0]!);
    atlas.setTilt(0);
    draw(30);
    expect(places()).toEqual(flat);
    labelFixture.built = 0;
    leaning.shown = undefined;
  });

  it('keeps the accessible list unchanged through focus and pans while layout priorities change', () => {
    const reports = vi.fn<(labels: LabelInView[]) => void>();
    atlas.on('labelschange', reports);
    draw(10);
    expect(reports.mock.calls[0]?.[0].map(({ featureId }) => featureId)).toEqual([
      'feature/1',
      'feature/7',
      'feature/9',
    ]);
    reports.mockClear();
    atlas.setSelected('feature/7');
    hover(9);
    draw(11);
    expect(focus()).toEqual([7, 9]);
    atlas.setCamera({ lng: 0.00000001 });
    draw(12);
    atlas.setSelected(null);
    input.intents!.hover(null);
    draw(13);
    expect(focus()).toEqual([]);
    expect(reports).not.toHaveBeenCalled();
  });
  it('relabels once for selected/hovered priority without a cell pass or class readback', () => {
    draw(10);
    const labels = vi.fn<(labels: LabelInView[]) => void>();
    atlas.on('labelschange', labels);
    vi.mocked(cellPass).mockClear();
    vi.mocked(crownPass).mockClear();
    labelFixture.requests.mockClear();
    atlas.setSelected('feature/7');
    hover(9);
    draw(11);
    expect(focus()).toEqual([7, 9]);
    const placed = vi.mocked(overlayPass).mock.results.at(-1)?.value as
      ReturnType<typeof overlayPass> | undefined;
    expect(placed?.[0]?.id).toBe(7);
    expect(labels).not.toHaveBeenCalled();
    expect(cellPass).not.toHaveBeenCalled();
    expect(crownPass).not.toHaveBeenCalled();
    expect(labelFixture.requests).not.toHaveBeenCalled();
    const passes = vi.mocked(overlayPass).mock.calls.length;
    atlas.setSelected('feature/7');
    draw(12);
    expect(overlayPass).toHaveBeenCalledTimes(passes);
    atlas.setSelected('feature/9');
    hover(7);
    draw(13);
    expect(focus()).toEqual([9, 7]);
  });
  it('does not relabel when focus has no eligible label, including the blackout', () => {
    draw(10);
    const passes = vi.mocked(overlayPass).mock.calls.length;
    atlas.setSelected('feature/20');
    hover(21);
    draw(11);
    expect(overlayPass).toHaveBeenCalledTimes(passes);
    atlas.setCamera({ zoom: 16 });
    draw(12);
    const hiddenPasses = vi.mocked(overlayPass).mock.calls.length;
    atlas.setSelected('feature/9');
    draw(13);
    expect(overlayPass).toHaveBeenCalledTimes(hiddenPasses);
    expect(focus()).toEqual([]);
  });
  it.each([false, true])(
    'changes hover and speech evidence only when focus changes layout: %s',
    async (changes) => {
      if (changes)
        labelFixture.loaded = {
          ...labelFixture.loaded!,
          labels: labelFixture.loaded!.labels.map((label) => ({ ...label, text: 'Shared' })),
        };
      const hoverFrames = vi
        .spyOn(LifeHoverController.prototype, 'update')
        .mockImplementation(() => {});
      const speechFrames = vi
        .spyOn(SpeechController.prototype, 'update')
        .mockImplementation(() => {});
      vi.spyOn(LifeWorld.prototype, 'visible').mockReturnValue([
        { kind: 'person', lng: 0, lat: 0, flap: 0 },
      ]);
      vi.mocked(lifePass).mockImplementation((...args) => {
        const targets = args[1],
          speakers = args[11],
          count = targets.cols * targets.rows;
        vi.mocked(lifeRaster).mockReturnValue({
          life: new Uint8Array(count * 4),
          owners: new Uint32Array(count),
          revision: 1,
          light: new Uint8Array(count * 4),
          lamps: null,
          ...vehicleBuffers(),
        });
        if (speakers) speakers.members = new Uint8Array(count);
        return args[6].length;
      });
      atlas.destroy();
      atlas = createAtlas(canvas, {
        tilesUrl: '/tiles/test.pmtiles',
        bounds: [-1, -1, 1, 1],
        initialCamera: { lng: 0, lat: 0, zoom: 18 },
        year: 2026,
        dialogue: { native: { code: 'en', label: 'English' }, translations: [] },
      });
      await vi.dynamicImportSettled();
      input.intents!.hover([20, 20]);
      draw(1000);
      let previousHover = hoverFrames.mock.calls.at(-1)?.[0],
        previousSpeech = speechFrames.mock.calls.at(-1)?.[0];
      expect(previousHover).toBeTruthy();
      expect(previousSpeech).toBeTruthy();
      vi.mocked(cellPass).mockClear();
      const gl = canvas.getContext('webgl2')!;
      const texture = vi.spyOn(gl, 'texSubImage2D');
      const uploads = texture.mock.calls.length;
      for (const [selected, hovered] of [
        [7, 0],
        [0, 9],
        [0, 0],
      ] as const) {
        atlas.setSelected(selected ? `feature/${selected}` : null);
        hover(hovered);
        draw(++time);
        expect(focus()).toEqual([selected, hovered].filter((id) => id > 0));
        expect(cellPass).not.toHaveBeenCalled();
        const currentHover = hoverFrames.mock.calls.at(-1)?.[0];
        const currentSpeech = speechFrames.mock.calls.at(-1)?.[0];
        if (changes) {
          expect(currentHover?.geometry).not.toBe(previousHover?.geometry);
          expect(currentSpeech?.geometry).not.toBe(previousSpeech?.geometry);
        } else {
          expect(currentHover?.geometry).toBe(previousHover?.geometry);
          expect(currentSpeech?.geometry).toBe(previousSpeech?.geometry);
        }
        previousHover = currentHover;
        previousSpeech = currentSpeech;
      }
      input.intents!.hover(null);
      draw(++time);
      expect(texture).toHaveBeenCalledTimes(uploads + (changes ? 3 : 0));
    },
  );
  it('relabels after mouse leave and coalesces focus with a cell redraw', () => {
    draw(10);
    hover(7);
    draw(11);
    expect(focus()).toEqual([7]);
    input.intents!.hover(null);
    draw(12);
    expect(focus()).toEqual([]);
    const passes = vi.mocked(overlayPass).mock.calls.length;
    atlas.setSelected('feature/9');
    labelFixture.arrive!();
    draw(13);
    expect(overlayPass).toHaveBeenCalledTimes(passes + 1);
    expect(focus()).toEqual([9]);
  });
  it('resolves a selection set before its feature and tile arrive', () => {
    labelFixture.known = false;
    labelFixture.loaded = undefined;
    atlas.setSelected('feature/9');
    draw(10);
    expect(focus()).toEqual([]);
    labelFixture.known = true;
    labelFixture.loaded = {
      mesh: { crowns: { count: 0 } },
      labels: [
        { id: 9, text: 'Later', lng: 0, lat: 0, rank: LabelRank.landmark, band: { min: 17 } },
      ],
      life: new LifeBuilder().finish(),
    } as LoadedTile;
    labelFixture.arrive!();
    draw(11);
    expect(focus()).toEqual([9]);
  });
  it('reports changed text and anchors even when the visible feature ids stay the same', () => {
    const labels = vi.fn<(labels: LabelInView[]) => void>();
    atlas.on('labelschange', labels);
    draw(10);
    labels.mockClear();
    labelFixture.loaded = {
      ...labelFixture.loaded!,
      labels: labelFixture.loaded!.labels.map((label) =>
        label.id === 1 ? { ...label, text: 'New name', lng: 0.00000001 } : label,
      ),
    };
    labelFixture.arrive!();
    draw(11);
    expect(labels).toHaveBeenCalledOnce();
    expect(labels.mock.calls[0]?.[0]).toContainEqual({
      featureId: 'feature/1',
      name: 'New name',
      kind: 'landmark',
      lngLat: [0.00000001, 0],
    });
  });
  it('publishes only the final payload when a subcell pan and focus change share a frame', () => {
    draw(10);
    const labels = vi.fn<(labels: LabelInView[]) => void>();
    atlas.on('labelschange', labels);
    const visible = vi.mocked(labelsInView).getMockImplementation()!;
    // Model the old overlay crossing the screen edge during the shift. Once focus is
    // placed, model a changed final membership containing only name 7. Never publish the interim gap.
    vi.mocked(labelsInView).mockImplementation((...args) =>
      focus()?.includes(7) ? visible(...args).filter(({ id }) => id === 7) : [],
    );
    vi.mocked(cellPass).mockClear();
    const passes = vi.mocked(overlayPass).mock.calls.length;
    atlas.setCamera({ lng: 0.00000001 });
    hover(7);
    draw(11);
    expect(cellPass).not.toHaveBeenCalled();
    expect(overlayPass).toHaveBeenCalledTimes(passes + 1);
    expect(labels).toHaveBeenCalledOnce();
    expect(labels.mock.calls[0]?.[0]?.[0]?.featureId).toBe('feature/7');
    vi.mocked(labelsInView).mockImplementation(visible);
  });
  it('does not report unchanged pan payloads or share its comparison snapshot with consumers', () => {
    const labels = vi.fn<(labels: LabelInView[]) => void>();
    atlas.on('labelschange', labels);
    draw(10);
    const initial = labels.mock.calls[0]?.[0] as { name: string; lngLat: number[] }[];
    initial[0]!.name = 'consumer mutation';
    initial[0]!.lngLat[0] = 999;
    labels.mockClear();
    atlas.setCamera({ lng: 0.00000001 });
    draw(11);
    expect(labels).not.toHaveBeenCalled();
  });
  it('moves the strips of the streets with the map while the legend has something in focus', async () => {
    vi.mocked(roadProgram).mockReturnValue({} as never);
    onTestFinished(() => void vi.mocked(roadProgram).mockReset());
    // They are fetched after the first frame.
    draw(50);
    await vi.dynamicImportSettled();
    atlas.setFocus({ classes: ['road_mid'], life: [] });
    draw(100);
    vi.mocked(roadStripPass).mockClear();
    atlas.setCamera({ lng: 0.0001 });
    draw(150);
    expect(roadStripPass).toHaveBeenCalledOnce();
  });
  it('keeps ordinary due crown animation but adds none for an intervening focus frame', () => {
    draw(10);
    atlas.setReducedMotion(false);
    draw(100);
    vi.mocked(crownPass).mockClear();
    vi.mocked(cellPass).mockClear();
    atlas.setSelected('feature/9');
    draw(101);
    expect(crownPass).not.toHaveBeenCalled();
    expect(cellPass).not.toHaveBeenCalled();
    draw(150);
    expect(crownPass).toHaveBeenCalledOnce();
  });
  it('lets the crowns under trees that draw themselves stand still', async () => {
    onTestFinished(() => void (planted.ready = false));
    draw(10);
    await vi.dynamicImportSettled();
    atlas.setReducedMotion(false);
    draw(100);
    planted.ready = true;
    draw(150);
    expect(vi.mocked(crownPass).mock.calls.at(-1)![7].strength).toBeGreaterThan(0);
    vi.mocked(crownPass).mockClear();
    // Once more, to stand straight.
    for (let at = 200; at < 600; at += 50) draw(at);
    expect(crownPass).toHaveBeenCalledOnce();
    expect(vi.mocked(crownPass).mock.calls[0]![7].strength).toBe(0);
    planted.ready = false;
    for (let at = 600; at < 800; at += 50) draw(at);
    expect(vi.mocked(crownPass).mock.calls.at(-1)![7].strength).toBeGreaterThan(0);
  });
  it('redraws cursor crowns once on exact expiry even between ordinary animation frames', () => {
    atlas.setReducedMotion(false);
    atlas.setLife({ enabled: true, wind: 'calm' });
    draw(100);
    input.intents!.hover([100, 100]);
    draw(150);
    input.intents!.hover([150, 100]);
    draw(200);
    expect(vi.mocked(crownPass).mock.calls.at(-1)![8]!.strength).toBeGreaterThan(0);
    draw(749);
    vi.mocked(crownPass).mockClear();
    draw(751);
    expect(crownPass).toHaveBeenCalledOnce();
    expect(vi.mocked(crownPass).mock.calls[0]![8]).toBeUndefined();
    draw(752);
    expect(crownPass).toHaveBeenCalledOnce();
  });

  it('spaces step requests out by zoom, rests after a slow step and carries the time', async () => {
    atlas.destroy();
    let took = 0;
    const request = vi.fn<(input: FrameInput) => boolean>(() => true);
    vi.spyOn(InlineHosts, 'createConfiguredInlineHost').mockReturnValue({
      invalidateFrame() {},
      invalidateFolklore() {},
      sync() {},
      clearTiles() {},
      request,
      tookMs: () => took,
      latest: () => undefined,
      setProcessions() {},
      setEmergency() {},
      setFarmland() {},
      setAreas() {},
      setGrounds() {},
      setStreets() {},
      setLive() {},
      play: () => false,
      stop() {},
      dispose() {},
    });
    atlas = createAtlas(canvas, {
      tilesUrl: '/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lat: 0, lng: 0, zoom: 18 },
      year: 2026,
      lifeWorker: false,
      stepPace: true,
    });
    await vi.dynamicImportSettled();
    draw(1000);
    request.mockClear();
    // 30 fps idle frames: at zoom 18 a step every other frame (66 ms).
    for (let at = 1033; at <= 1400; at += 33) draw(at);
    const quick = request.mock.calls.length;
    expect(quick).toBeGreaterThanOrEqual(5);
    expect(quick).toBeLessThanOrEqual(6);
    // The skipped frame's time is carried, never dropped.
    expect(request.mock.calls.at(-1)![0].step.dt).toBeCloseTo(0.066, 2);
    // A 45 ms step earns a 45 ms rest: one step in three frames.
    took = 45;
    request.mockClear();
    for (let at = 1433; at <= 2000; at += 33) draw(at);
    expect(request.mock.calls.length).toBeGreaterThanOrEqual(5);
    expect(request.mock.calls.length).toBeLessThanOrEqual(7);
    expect(request.mock.calls.at(-1)![0].step.dt).toBeCloseTo(0.099, 2);
  });

  it('draws everyone between two answers, holds whoever is hovered, and follows them', async () => {
    atlas.destroy();
    const answer = (at: number): Hosts.FrameView => ({
      // Ten meters a second, for a car.
      agents: [
        { kind: 'vehicle', vehicle: 'car', inspectionId: 7, lng: at * 9e-5, lat: 0, flap: 0 },
      ],
      at,
      generation: 1,
      tapFrame: 1,
      procession: undefined,
      puffs: new Float64Array(0),
      folklore: { sprites: [], haunts: [] },
      signalClock: at,
      cellGuard: () => undefined,
    });
    const known: { view: Hosts.FrameView; due: number }[] = [];
    let at = 1000;
    vi.spyOn(InlineHosts, 'createConfiguredInlineHost').mockReturnValue({
      invalidateFrame() {},
      invalidateFolklore() {},
      sync() {},
      clearTiles() {},
      request(input) {
        known.push({ view: answer(input.at!), due: at + 5 + ((known.length * 7) % 25) });
        return true;
      },
      latest: () => known.filter(({ due }) => due <= at).at(-1)?.view,
      setProcessions() {},
      setEmergency() {},
      setFarmland() {},
      setAreas() {},
      setGrounds() {},
      setStreets() {},
      setLive() {},
      play: () => false,
      stop() {},
      dispose() {},
    });
    atlas = createAtlas(canvas, {
      tilesUrl: '/test.pmtiles',
      bounds: [-1, -1, 1, 1],
      initialCamera: { lat: 0, lng: 0, zoom: 19 },
      year: 2026,
      lifeWorker: false,
      stepPace: true,
    });
    await vi.dynamicImportSettled();
    // Gliding comes with the drawings, after the first frame.
    draw(at);
    await vi.dynamicImportSettled();
    const raster = {
      owners: new Uint32Array(20_000).fill(1),
      life: Uint8Array.from(
        { length: 80_000 },
        (_, i) => [0, classId('life_vehicle'), 1, 0][i % 4]!,
      ),
      crowdMask: undefined,
      revision: 0,
    } as unknown as ReturnType<typeof lifeRaster>;
    vi.mocked(lifeRaster).mockReturnValue(raster);
    onTestFinished(() => void vi.mocked(lifeRaster).mockReturnValue(null));
    const run = (frames: number, ms = 17) =>
      Array.from({ length: frames }, () => {
        draw((at += ms));
        const [car] = atlas.getSurroundings().agents;
        return { lng: car?.lng ?? NaN, x: car ? atlas.project([car.lng, car.lat])[0] : NaN };
      });
    run(60);
    const steps = vi.mocked(lifePass).mock.calls.length;
    const seen = run(30);
    // An even pace, of the animation's own frames, though a step comes only every third one.
    for (let i = 1; i < seen.length; i++)
      expect((seen[i]!.lng - seen[i - 1]!.lng) / (0.017 * 9e-5)).toBeCloseTo(1, 1);
    expect(vi.mocked(lifePass).mock.calls.length).toBe(steps + 30);
    // The cells keep to the answer as it came, whose place in the list a tap goes by.
    const packed = vi.mocked(lifePass).mock.calls.at(-1)![6];
    expect(known.some(({ view }) => view.agents === packed)).toBe(true);
    expect(packed[0]!.lng).toBeLessThanOrEqual(seen.at(-1)!.lng);

    // The simulation here never stops them, but the picture does, from the frame after.
    const road = classId('road_mid');
    labelFixture.requests.mockImplementation(
      (_fbo, _attachment, _rect, done: (bytes: Uint8Array) => void) =>
        done(Uint8Array.of(road, road, 0, 0)),
    );
    onTestFinished(() => void labelFixture.requests.mockReset());
    input.intents!.hover([2, 3]);
    run(3);
    const [held, ...still] = run(4).map(({ lng }) => lng);
    for (const lng of still) expect(lng).toBeCloseTo(held!, 12);
    input.intents!.hover(null);
    const back = [held!, ...run(90).map(({ lng }) => lng)];
    for (let i = 1; i < back.length; i++)
      expect((back[i]! - back[i - 1]!) / (0.017 * 9e-5)).toBeLessThan(2.5);

    vi.spyOn(TapCapture, 'captureTap').mockImplementation(
      (_point, tap, _frame, _reads, _attachment, _current, done) => {
        done({ ...tap, agent: 0 });
        return true;
      },
    );
    input.intents!.tap([2, 3], 'mouse');
    run(150);
    const places = run(30).map(({ x }) => x);
    expect(Math.max(...places) - Math.min(...places)).toBeLessThan(0.1);
    // Nor do they shake where a picture is slow, and the camera moves only every so many frames.
    run(60, 60);
    const slow = run(30, 60).map(({ x }) => x);
    expect(Math.max(...slow) - Math.min(...slow)).toBeLessThan(0.5);
  });

  it('paces idle hover gusts and ripples at the ordinary animation cadence', () => {
    atlas.setReducedMotion(false);
    atlas.setLife({ enabled: true });
    draw(1000);
    vi.mocked(selectPass).mockClear();
    vi.mocked(crownPass).mockClear();
    // Hover is not camera input: the animation cadence still applies (60 fps while frames are
    // light, as these are; within its slack).
    for (let i = 1; i <= 12; i++) {
      input.intents!.hover([100 + i * 3, 100]);
      draw(1000 + i);
    }
    expect(selectPass).not.toHaveBeenCalled();
    expect(crownPass).not.toHaveBeenCalled();
    draw(1017);
    expect(selectPass).toHaveBeenCalledOnce();
    expect(crownPass).toHaveBeenCalledOnce();
    expect(vi.mocked(glyphPass).mock.calls.at(-1)![11]!.ripples!.length).toBeGreaterThan(0);
    draw(1020);
    expect(selectPass).toHaveBeenCalledOnce();
    draw(1034);
    expect(selectPass).toHaveBeenCalledTimes(2);
  });

  it('moves whoever moves at 60 fps while that is cheap, whatever the still map costs', () => {
    atlas.setReducedMotion(false);
    atlas.setLife({ enabled: true });
    // One in six is a whole picture, and takes this long.
    vi.mocked(glyphPass).mockImplementation(() => void (time += 30));
    vi.mocked(asciiPass).mockImplementation(
      (_gl, programs) => void (programs.ascii ??= {} as never),
    );
    onTestFinished(() => {
      vi.mocked(glyphPass).mockReset();
      vi.mocked(asciiPass).mockReset();
    });
    for (let i = 0; i < 180; i++) draw(1000 + (i * 1000) / 60);
    expect(atlas.getStats().fps).toBeGreaterThan(50);
  });

  it.each(['low-zoom', 'low-quality'] as const)('does not admit cursor rings at %s', (mode) => {
    atlas.setReducedMotion(false);
    atlas.setLife({ enabled: true });
    if (mode === 'low-zoom') atlas.setCamera({ zoom: 17 });
    else atlas.setQuality('low');
    draw(1000);
    input.intents!.hover([100, 100]);
    draw(1050);
    input.intents!.hover([150, 100]);
    draw(1100);
    expect(vi.mocked(glyphPass).mock.calls.at(-1)![11]!.ripples).toEqual([]);
  });
  it('pans inside the margin without the cell pass, and places the window again past it', () => {
    const classes = vi.fn();
    atlas.on('classeschange', classes);
    draw(10);
    const passes = vi.mocked(cellPass).mock.calls.length;
    const overlays = vi.mocked(overlayPass).mock.calls.length;
    const before = vi.mocked(glyphPass).mock.calls.at(-1)![6];
    // Two map cells: inside the 5-cell margin of a 400 px view.
    input.intents!.pan(-20, 0);
    draw(100);
    expect(cellPass).toHaveBeenCalledTimes(passes);
    const after = vi.mocked(glyphPass).mock.calls.at(-1)![6];
    expect(after.originCol).toBe(before.originCol);
    expect(Math.abs(after.shiftX - before.shiftX)).toBe(20);
    // Whole cells moved on screen: labels are admitted again from the cached geometry.
    expect(vi.mocked(overlayPass).mock.calls.length).toBeGreaterThan(overlays);
    // Past the margin, the window is placed and drawn again.
    input.intents!.pan(-80, 0);
    draw(200);
    expect(cellPass).toHaveBeenCalledTimes(passes + 1);
    expect(vi.mocked(glyphPass).mock.calls.at(-1)![6].originCol).not.toBe(before.originCol);
  });

  it('guards an in-margin pan: no cell pass, label projection, Life sync or static repack', async () => {
    atlas.setReducedMotion(false);
    atlas.setLife({ enabled: true });
    await vi.dynamicImportSettled();
    draw(1000);
    const project = vi.spyOn(LabelCandidates, 'labelCandidate');
    const sync = vi.spyOn(LifePreparation.prototype, 'sync');
    vi.mocked(cellPass).mockClear();
    vi.mocked(fixturePass).mockClear();
    vi.mocked(overlayPass).mockClear();
    const classReads = () =>
      labelFixture.requests.mock.calls.filter(([, , rect]) => (rect as { width: number }).width > 1)
        .length;
    const reads = classReads();
    // Three map cells within 100 ms of the last sync: inside the margin, same Life tiles.
    let shift = vi.mocked(glyphPass).mock.calls.at(-1)![6].shiftX;
    for (const at of [1020, 1040, 1060]) {
      input.intents!.pan(-10, 0);
      draw(at);
      const next = vi.mocked(glyphPass).mock.calls.at(-1)![6].shiftX;
      expect(next).toBe(shift + 10);
      shift = next;
    }
    expect(cellPass).not.toHaveBeenCalled();
    expect(project).not.toHaveBeenCalled();
    expect(sync).not.toHaveBeenCalled();
    expect(vi.mocked(fixturePass).mock.calls.every((call) => call[7] === false)).toBe(true);
    // What the screen shows is still reported: labels re-admitted, classes read again.
    expect(overlayPass).toHaveBeenCalled();
    draw(1400);
    expect(classReads()).toBeGreaterThan(reads);
    // Once the pan settles, Life's preparation focus catches up, by identity only.
    expect(sync).toHaveBeenCalledOnce();
    // The view's Life tiles change: Life hears of it on the next in-margin pan.
    labelFixture.loaded = undefined;
    input.intents!.pan(-10, 0);
    draw(1420);
    expect(cellPass).not.toHaveBeenCalled();
    expect(sync).toHaveBeenCalledTimes(2);
    expect(sync.mock.lastCall![0]).toEqual([]);
  });

  it.each([
    ['whole-cell', 10],
    ['sub-cell', 3],
  ])('settles Life focus once after a short %s pan', async (_kind, dx) => {
    atlas.setReducedMotion(false);
    atlas.setLife({ enabled: true });
    await vi.dynamicImportSettled();
    draw(1000);
    const sync = vi.spyOn(LifePreparation.prototype, 'sync');
    input.intents!.pan(-dx, 0);
    draw(1030);
    expect(sync).not.toHaveBeenCalled();
    draw(1120);
    expect(sync).not.toHaveBeenCalled();
    draw(1190);
    expect(sync).toHaveBeenCalledOnce();
    const { lng, lat } = atlas.getCamera();
    expect(sync.mock.lastCall![1]).toEqual([lng, lat]);
    draw(1400);
    draw(1800);
    expect(sync).toHaveBeenCalledOnce();
  });

  it('asks for tiles over the whole drawn window', () => {
    const tiles = vi.spyOn(TileCache.prototype, 'tilesToDraw');
    draw(10);
    const asked = tiles.mock.calls.filter((call) => call[2] !== false);
    expect(asked.length).toBeGreaterThan(0);
    const [, size] = asked.at(-1)! as unknown as [unknown, { width: number; height: number }];
    expect(size.width).toBeGreaterThanOrEqual(400 * 1.25);
    expect(size.height).toBeGreaterThanOrEqual(300 * 1.25);
    // Life follows the view's own tiles, without changing what the window wants.
    expect(tiles.mock.calls.some((call) => call[2] === false)).toBe(true);
  });

  it('rasterizes every drawn fractional zoom but throttles side work, then settles once', () => {
    draw(10);
    vi.mocked(cellPass).mockClear();
    labelFixture.residentialRequests.mockClear();
    let at = 100;
    for (let frame = 0; frame < 30; frame++) {
      input.intents!.zoom(0.01, [0, 0]);
      draw((at += 1000 / 60));
    }
    expect(cellPass).toHaveBeenCalledTimes(30);
    // About 10 Hz over half a second, instead of every frame.
    const zooming = labelFixture.residentialRequests.mock.calls.length;
    expect(zooming).toBeGreaterThanOrEqual(4);
    expect(zooming).toBeLessThanOrEqual(6);
    draw((at += 100));
    expect(labelFixture.residentialRequests).toHaveBeenCalledTimes(zooming);
    draw((at += 60));
    expect(labelFixture.residentialRequests).toHaveBeenCalledTimes(zooming + 1);
    draw((at += 200));
    expect(labelFixture.residentialRequests).toHaveBeenCalledTimes(zooming + 1);
  });

  it('runs throttled zoom side work at once for an urgent invalidation', () => {
    draw(10);
    let at = 100;
    input.intents!.zoom(0.01, [0, 0]);
    draw((at += 17));
    labelFixture.residentialRequests.mockClear();
    input.intents!.zoom(0.01, [0, 0]);
    draw((at += 17));
    expect(labelFixture.residentialRequests).not.toHaveBeenCalled();
    // A settings change invalidates the cells: their side work cannot wait for the throttle.
    atlas.setLife({ time: 600 });
    input.intents!.zoom(0.01, [0, 0]);
    draw((at += 17));
    expect(labelFixture.residentialRequests).toHaveBeenCalledOnce();
  });

  it('shifts subcell pans without placement and restores selection after context recreation', () => {
    const reports = vi.fn<(labels: LabelInView[]) => void>();
    atlas.on('labelschange', reports);
    draw(10);
    expect(reports.mock.calls[0]?.[0].length).toBeGreaterThan(0);
    atlas.setSelected('feature/9');
    draw(11);
    const passes = vi.mocked(overlayPass).mock.calls.length;
    atlas.setCamera({ lng: 0.00000001 });
    draw(12);
    expect(overlayPass).toHaveBeenCalledTimes(passes);
    const oldTargets = vi.mocked(overlayPass).mock.calls.at(-1)![1];
    expect(labelMemory(oldTargets)?.size).toBeGreaterThan(0);
    reports.mockClear();
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    expect(reports.mock.calls).toEqual([[[]]]);
    expect(labelMemory(oldTargets)).toBeUndefined();
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    draw(100);
    expect(focus()).toEqual([9]);
    expect(overlayPass).toHaveBeenCalledTimes(passes + 1);
  });
});

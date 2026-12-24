// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CityHistory } from '@atlas/shared';
import { asciiPass } from './ascii';
import { viewportFor } from './camera';
import type * as DrawingsModule from './drawings';
import type { DrawingFrame } from './drawings/frame';
import type * as GpuModule from './gpu';
import { createAtlas, type Atlas, type AtlasOptions, type PlaySteer } from './index';
import type { InputIntents } from './input';
import type * as InputModule from './input';
import type { FrameView } from './life/host';
import * as InlineHosts from './life/inline-host';
import * as TapCapture from './life/tap-capture';
import type { VisibleAgent } from './life/simulate';
import type { FrameInput } from './life/worker-api';
import type * as PacingModule from './pacing';
import { lifePass, lifeRaster, streetTextPass } from './passes';
import type * as PassesModule from './passes';
import type { TurnedLinks } from './play/turned';
import { QualityController } from './quality';
import type * as SceneModule from './scene';

const fake = vi.hoisted(() => ({
  intents: undefined as InputIntents | undefined,
  drawn: undefined as DrawingFrame | undefined,
  clicks: vi.fn(),
  ground: { ready: vi.fn(() => true), blocked: vi.fn(() => false), refresh: vi.fn() },
}));
vi.mock('./gpu-context', () => ({
  createPrograms: () => ({ streetText: { count: 0 } }),
  deletePrograms: vi.fn(),
  focusLinked: () => true,
  createMapGlyphs: () => ({ cellDev: { w: 10, h: 18 }, atlas: { index: () => 0 } }),
  createLabelGlyphs: () => ({ cellDev: { w: 10, h: 18 }, atlas: { index: () => 0 } }),
  deleteMapGlyphs: vi.fn(),
  deleteLabelGlyphs: vi.fn(),
}));
vi.mock('./scene', async (load) => ({
  ...(await load<typeof SceneModule>()),
  sceneTarget: () => ({ width: 1, height: 1, texture: 'scene', framebuffer: 'scene fbo' }),
}));
vi.mock('./ascii', async (load) => ({ ...(await load<object>()), asciiPass: vi.fn() }));
vi.mock('./drawings', () => ({
  linkDrawings: () => 0,
  treesReady: () => false,
  streetsLined: () => false,
  awakeRoofs: () => new Float32Array(1),
  drawGround: vi.fn(),
  drawMoving: vi.fn<typeof DrawingsModule.drawMoving>((_gl, _programs, _targets, frame) => {
    fake.drawn = frame;
  }),
  createLookout: () => () => {},
}));
vi.mock('./roads', async (load) => ({
  ...(await load<object>()),
  roadProgram: vi.fn(),
  shadowPrograms: vi.fn(),
  roadStripPass: vi.fn(),
  releaseRoads: vi.fn(),
}));
vi.mock('./gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  createCellTargets: (_gl: unknown, cols: number, rows: number, wide: number, tall: number) => ({
    cols,
    rows,
    labelCols: wide,
    labelRows: tall,
  }),
  deleteCellTargets: vi.fn(),
  uploadEffectClocks: vi.fn(),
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
  fixturePass: vi.fn(() => ({ streetlights: false, trafficSignals: false, utilities: false })),
}));
vi.mock('./tile-cache', () => ({
  TileCache: class {
    source = {
      indexOf: () => 0,
      featureById: () => undefined,
      setHistory() {},
      setFireworksActive() {},
    };
    size = 0;
    tilesToDraw = () => [];
    regionTilesForView = () => [];
    residentialSitesFor = () => [];
    get() {}
    prepare = () => true;
    setEra() {}
    suspend() {}
    resume() {}
    destroy() {}
  },
}));
vi.mock('./readback', () => ({
  MAX_PENDING_READS: 8,
  Readback: class {
    size = 0;
    poll() {}
    reset() {}
    request() {}
  },
}));
vi.mock('./picking', async (load) => ({
  ...(await load<object>()),
  Picker: class {
    click = fake.clicks;
    issue() {}
    hover() {}
    cancelHover() {}
  },
}));
vi.mock('./input', async (load) => ({
  ...(await load<typeof InputModule>()),
  attachInput: (_canvas: HTMLCanvasElement, intents: InputIntents) => {
    fake.intents = intents;
    return () => {};
  },
}));
vi.mock('./pacing', async (load) => ({
  ...(await load<typeof PacingModule>()),
  watchVisibility: () => ({ watched: () => true, detach() {} }),
}));
// An open field, with the map of it loaded or not.
vi.mock('./play/ground', () => ({
  createPlayGround: () => ({
    ...fake.ground,
    onStreet: () => true,
    nearestLane: () => undefined,
  }),
}));

/** Straight on: they start out facing north. */
const AHEAD: PlaySteer = { x: 0, y: 1, by: 'wheel', fast: false };
const STILL: PlaySteer = { ...AHEAD, y: 0 };
const passerby: VisibleAgent = { kind: 'person', inspectionId: 7, lng: 0.0001, lat: 0, flap: 0 };

let canvas: HTMLCanvasElement, atlas: Atlas, time: number, next: FrameRequestCallback;
/** What the simulation has made last, and what it is asked for. */
let latest: FrameView;
const request = vi.fn<(input: FrameInput) => boolean>(() => true);
const played = vi.fn(),
  moved = vi.fn(),
  answered = vi.fn();

const run = (seconds: number) => {
  for (let i = 0; i < Math.round(seconds * 60); i++) next((time += 1000 / 60));
};
const start = async (options: Partial<AtlasOptions> = {}) => {
  atlas = createAtlas(canvas, {
    tilesUrl: '/tiles/test.pmtiles',
    bounds: [-1, -1, 1, 1],
    initialCamera: { lng: 0, lat: 0, zoom: 20.5 },
    year: 2026,
    life: { time: 720 },
    lifeWorker: false,
    stepPace: false,
    ...options,
  });
  atlas.on('playchange', played);
  atlas.on('camerachange', moved);
  atlas.on('interact', answered);
  if (options.life?.enabled !== false) {
    atlas.setLife({ enabled: false });
    atlas.setLife({ enabled: true });
  }
  await vi.dynamicImportSettled();
  run(0.1);
};
const play = async (kind: Parameters<Atlas['play']>[0]) => {
  atlas.play(kind);
  await vi.dynamicImportSettled();
  run(0.1);
};
const agents = () => vi.mocked(lifePass).mock.calls.at(-1)![6];
const asked = () => request.mock.calls.at(-1)![0].step;

beforeEach(() => {
  vi.clearAllMocks();
  request.mockReturnValue(true);
  fake.ground.ready.mockReturnValue(true);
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
  vi.mocked(asciiPass).mockImplementation((_gl, _programs, _scene, _targets, frame) =>
    frame.drawMoving?.({} as Parameters<typeof frame.drawMoving>[0]),
  );
  canvas = document.createElement('canvas');
  Object.defineProperties(canvas, { clientWidth: { value: 400 }, clientHeight: { value: 300 } });
  vi.spyOn(canvas, 'getContext').mockReturnValue({
    getExtension: () => null,
    isContextLost: () => false,
  } as unknown as WebGL2RenderingContext);
  latest = {
    agents: [passerby],
    generation: 1,
    tapFrame: 1,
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
    request,
    latest: () => latest,
    setProcessions() {},
    setEmergency() {},
    setLive() {},
    play: () => false,
    stop() {},
    dispose() {},
  });
});
afterEach(() => {
  atlas.destroy();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('changes nothing while nobody plays', async () => {
  await start();
  expect(agents()).toBe(latest.agents);
  atlas.steer(AHEAD);
  atlas.playAction();
  await play(null);
  expect(played).not.toHaveBeenCalled();
  expect(answered).not.toHaveBeenCalled();
  expect(agents()).toBe(latest.agents);
  expect(fake.drawn?.followed).toBeUndefined();
  expect(asked()).not.toHaveProperty('player');
  expect(asked()).not.toHaveProperty('pointer');
});

it('draws the visitor last, in the middle, and tells the simulation of them', async () => {
  await start();
  await play('person');
  expect(played.mock.calls).toEqual([[{ kind: 'person', perched: false }]]);
  expect(latest.agents).toEqual([passerby]);
  expect(agents()).toEqual([passerby, expect.objectContaining({ kind: 'person', you: true })]);
  expect(fake.drawn?.agents).toEqual(agents());
  expect(fake.drawn?.followed).toBe(fake.drawn!.agents[1]);
  expect(atlas.getSurroundings().agents).toBe(fake.drawn!.agents);

  // The controls move them, the camera goes along, and none of it is input.
  const input = vi.fn();
  atlas.on('input', input);
  const decide = vi.spyOn(QualityController.prototype, 'decide');
  moved.mockClear();
  atlas.steer(AHEAD);
  run(3);
  const you = fake.drawn!.agents.at(-1)!;
  expect(fake.drawn!.followed).toBe(you);
  expect(you.lat).toBeGreaterThan(0.00003);
  expect(Math.abs(atlas.project([you.lng, you.lat])[1] - 150)).toBeLessThan(8);
  expect(input).not.toHaveBeenCalled();
  expect(decide.mock.calls.at(-1)![1]).toBe(true);
  expect(moved.mock.calls.length).toBeGreaterThan(2);
  expect(moved.mock.calls.length).toBeLessThan(8);
  expect(asked().player).toMatchObject({ kind: 'person', heading: [0, -1], calls: 0 });
  expect(asked().pointer).toEqual(asked().player!.at);
  expect(asked().pointerRest).toBeUndefined();
  expect(asked().gust).toBeUndefined();

  await play(null);
  expect(played).toHaveBeenLastCalledWith({ kind: null, perched: false });
  expect(agents()).toBe(latest.agents);
  expect(asked()).not.toHaveProperty('player');
});

it('becomes whoever was asked for last, with what was steered meanwhile', async () => {
  await start();
  atlas.play('person');
  atlas.play('car');
  atlas.steer(AHEAD);
  atlas.play('bird');
  await vi.dynamicImportSettled();
  expect(played.mock.calls).toEqual([[{ kind: 'bird', perched: false }]]);
  run(1);
  expect(agents()[1]!.lat).toBeGreaterThan(0);
  expect(asked()).not.toHaveProperty('pointer');
  await play('car');
  expect(played).toHaveBeenLastCalledWith({ kind: 'car', perched: false });
  expect(agents()).toHaveLength(2);
  expect(agents()[1]).toMatchObject({ vehicle: 'car', you: true });
});

it('begins nothing once it was stopped or destroyed while it loaded', async () => {
  await start();
  atlas.play('person');
  atlas.play(null);
  await vi.dynamicImportSettled();
  run(0.1);
  expect(played.mock.calls).toEqual([[{ kind: null, perched: false }]]);
  expect(agents()).toBe(latest.agents);
  atlas.play('person');
  atlas.destroy();
  await vi.dynamicImportSettled();
  expect(played).toHaveBeenCalledOnce();
});

it.each([
  ['Life is off', { life: { enabled: false } }],
  ['motion is reduced', { reducedMotion: true }],
] as const)('says no while %s', async (_name, options) => {
  await start(options);
  await play('person');
  expect(played.mock.calls).toEqual([[{ kind: null, perched: false }]]);
});

it.each([
  ['a flight', () => atlas.flyTo({ lng: 0.01 })],
  ['a camera elsewhere', () => atlas.setCamera({ lng: 0.01 })],
  ['Life going off', () => atlas.setLife({ enabled: false })],
  ['reduced motion', () => atlas.setReducedMotion(true)],
  ['a lost context', () => canvas.dispatchEvent(new Event('webglcontextlost'))],
] as const)('ends with %s', async (_name, end) => {
  await start();
  await play('person');
  end();
  expect(played).toHaveBeenLastCalledWith({ kind: null, perched: false });
  expect(played).toHaveBeenCalledTimes(2);
});

it('goes on in another year and with the camera where it is', async () => {
  await start();
  const history: CityHistory = {
    mapFrom: 1950,
    stops: [{ year: 1900 }, { year: 2026 }],
  } as unknown as CityHistory;
  atlas.setHistory(history);
  await play('person');
  const years = vi.fn();
  atlas.on('yearchange', years);
  run(0.1);
  fake.ground.blocked.mockClear();
  run(0.1);
  expect(fake.ground.blocked).not.toHaveBeenCalled();
  atlas.setYear(1900);
  run(0.1);
  expect(years).toHaveBeenLastCalledWith({ year: 1900, ready: true });
  // Looks whether they stand in something of that year.
  expect(fake.ground.blocked).toHaveBeenCalled();
  atlas.setCamera(atlas.getCamera());
  run(0.1);
  expect(played).toHaveBeenCalledOnce();
  expect(agents().at(-1)!.you).toBe(true);
});

it('starts though the camera is set to where it is meanwhile', async () => {
  await start();
  atlas.play('person');
  // As the page does for a landmark that is clicked.
  atlas.setCamera(atlas.getCamera());
  await vi.dynamicImportSettled();
  run(0.1);
  expect(played).toHaveBeenCalledExactlyOnceWith({ kind: 'person', perched: false });
});

it('lets the visitor zoom around them and look around', async () => {
  await start();
  await play('person');
  const { lng } = atlas.getCamera();
  fake.intents!.zoom(-9, [150, 100]);
  expect(atlas.getCamera().zoom).toBe(18);
  expect(atlas.getCamera().lng).toBeCloseTo(lng, 7);
  // A tap that slips, or the middle of a pinch, isn't a drag.
  fake.intents!.pan(2, 0);
  fake.intents!.pan(40, 0, true);
  run(0.1);
  expect(atlas.getCamera().lng).toBeCloseTo(lng, 7);
  fake.intents!.pan(-60, 0);
  const away = atlas.getCamera().lng;
  expect(away).toBeGreaterThan(lng);
  run(0.5);
  atlas.steer(STILL);
  run(0.5);
  expect(atlas.getCamera().lng).toBe(away);
  expect(agents()[1]!.lng).toBeCloseTo(lng, 7);
  atlas.steer(AHEAD);
  run(2);
  const you = fake.drawn!.followed!;
  expect(Math.abs(atlas.project([you.lng, you.lat])[1] - 150)).toBeLessThan(8);
  expect(played).toHaveBeenCalledOnce();
});

it('has the picture wait for the camera on a slow machine, or the visitor would shake', async () => {
  await start();
  await play('person');
  atlas.steer(AHEAD);
  run(2);
  const places: number[] = [];
  let moves = 0;
  for (let i = 0; i < 80; i++) {
    const { lat } = atlas.getCamera();
    // What it draws while the camera moves takes this long.
    next((time += 60));
    moves += +(atlas.getCamera().lat !== lat);
    const you = fake.drawn!.followed!;
    if (i > 40) places.push(atlas.project([you.lng, you.lat])[1]);
  }
  expect(moves).toBeGreaterThan(30);
  expect(moves).toBeLessThan(60);
  expect(Math.max(...places) - Math.min(...places)).toBeLessThan(1);
});

it('keeps the visitor clear of whoever goes by, who is drawn a little behind', async () => {
  await start();
  await play('person');
  const step = vi.spyOn((await import('./play/session')).PlaySession.prototype, 'step');
  for (let i = 0; i < 30; i++) {
    const at = time / 1000;
    latest = { ...latest, at, agents: [{ ...passerby, lng: at * 1e-5 }] };
    run(0.05);
  }
  const [, , drawn, newest] = step.mock.lastCall!;
  expect(newest).toBe(latest.agents);
  expect(drawn![0]!.lng).toBeLessThan(newest![0]!.lng);
  // Where they were in the picture.
  expect(fake.drawn!.agents[0]!.lng).toBeCloseTo(drawn![0]!.lng, 9);
});

it('answers a tap without following, and takes one on the visitor for a wave', async () => {
  await start();
  await play('person');
  vi.mocked(lifeRaster).mockReturnValue({
    owners: new Uint32Array(0),
    life: new Uint8Array(0),
  } as NonNullable<ReturnType<typeof lifeRaster>>);
  const capture = vi
    .spyOn(TapCapture, 'captureTap')
    .mockImplementation((_point, tap, _frame, _reads, _attachment, _current, done) => {
      done({ ...tap, agent: 0 });
      return true;
    });
  const followed = vi.fn();
  atlas.on('followchange', followed);
  const [x, y] = viewportFor(atlas.getCamera(), { width: 400, height: 300 }).project([
    passerby.lng,
    passerby.lat,
  ]);
  fake.intents!.tap([x!, y!], 'mouse');
  expect(followed).not.toHaveBeenCalled();
  expect(fake.clicks).toHaveBeenCalledOnce();
  run(0.1);
  expect(request.mock.calls.some(([{ step }]) => step.taps?.some(({ agent }) => agent === 0))).toBe(
    true,
  );

  request.mockClear();
  fake.intents!.tap([200, 150], 'mouse');
  expect(capture).toHaveBeenCalledOnce();
  expect(fake.clicks).toHaveBeenCalledOnce();
  expect(answered).toHaveBeenCalledOnce();
  expect(answered.mock.calls[0]![0]).toMatchObject({ kind: 'agent', agent: { you: true } });
  run(0.1);
  expect(asked().player!.calls).toBe(1);
  expect(request.mock.calls.some(([{ step }]) => step.taps?.length)).toBe(false);
});

it('has no hold and no gust for whoever plays', async () => {
  await start();
  // They come with the drawings, after the first frame.
  await vi.dynamicImportSettled();
  const press = () => fake.intents!.press!([200, 150], 'mouse');
  expect(press()).toBeDefined();
  await play('person');
  expect(press()).toBeUndefined();
  await play(null);
  expect(press()).toBeDefined();
});

it('tells when their bird sits down and takes off', async () => {
  await start();
  await play('bird');
  atlas.playAction();
  expect(played).toHaveBeenLastCalledWith({ kind: 'bird', perched: true });
  run(1);
  atlas.steer(AHEAD);
  run(0.2);
  expect(played).toHaveBeenLastCalledWith({ kind: 'bird', perched: false });
  expect(answered).toHaveBeenCalledOnce();
});

describe('a view that is turned', () => {
  /** Their programs link at once, and they head this way. */
  const turn = async (heading: number | undefined) => {
    const [{ TurnedView }, { PlaySession }] = await Promise.all([
      import('./play/turned'),
      import('./play/session'),
    ]);
    vi.spyOn(TurnedView.prototype, 'links').mockReturnValue({} as TurnedLinks);
    vi.spyOn(TurnedView.prototype, 'release').mockReturnValue();
    const heads = vi.spyOn(PlaySession.prototype, 'heading', 'get').mockReturnValue(heading);
    return {
      print: vi.spyOn(TurnedView.prototype, 'print').mockReturnValue(),
      heads,
    };
  };
  const EAST_UP = Math.PI / 2;
  /** The canvas's 400 by 300 fit in it any way round. */
  const BOARD = 502;
  const frame = () => vi.mocked(asciiPass).mock.lastCall![4];
  /** How far a place 0.00005 degrees east of the camera is from the middle of the canvas. */
  const eastward = () => {
    const { lng, lat } = atlas.getCamera();
    const [x, y] = atlas.project([lng + 0.00005, lat]);
    return [x - 200, y - 150] as const;
  };

  it('has their front up, on a board the canvas fits in, and north again afterwards', async () => {
    const { print } = await turn(EAST_UP);
    await start();
    const [east] = eastward();
    expect(frame().print).toBeUndefined();
    expect(atlas.getSurroundings().turned).toBeUndefined();
    await play('person');
    run(2);
    expect(frame().view).toMatchObject({ width: BOARD, height: BOARD });
    expect([canvas.width, canvas.height]).toEqual([400, 300]);
    const [x, y] = eastward();
    expect(x).toBeCloseTo(0, 1);
    expect(y).toBeCloseTo(-east, 1);
    expect(atlas.getSurroundings().turned).toEqual({
      bearing: expect.closeTo(EAST_UP) as number,
      width: 400 / BOARD,
      height: 300 / BOARD,
    });
    // Names and all are printed there, and not once more over it.
    vi.mocked(streetTextPass).mockClear();
    const [at, given] = [{}, {}] as Parameters<NonNullable<ReturnType<typeof frame>['print']>>;
    frame().print!(at, given);
    expect(print.mock.lastCall![4]).toMatchObject({ canvas: [400, 300] });
    for (const middle of print.mock.lastCall![4].center) expect(middle).toBeCloseTo(BOARD / 2, 0);
    run(0.1);
    expect(streetTextPass).not.toHaveBeenCalled();

    await play(null);
    expect(eastward()[0]).toBeGreaterThan(0);
    expect(eastward()[1]).toBeLessThan(0);
    run(3);
    expect(frame().view).toMatchObject({ width: 400, height: 300 });
    expect(frame().print).toBeUndefined();
    expect(eastward()[1]).toBeCloseTo(0);
    expect(streetTextPass).toHaveBeenCalled();
  });

  it('goes on for as long as it turns, though the camera rests', async () => {
    const { heads } = await turn(0);
    await start();
    await play('person');
    run(1);
    const drawn = () => {
      vi.mocked(asciiPass).mockClear();
      run(0.1);
      return vi.mocked(asciiPass).mock.calls.length;
    };
    heads.mockReturnValue(1);
    expect(drawn()).toBeGreaterThan(4);
  });

  it('takes a drag, a scroll and a tap for where they are on the map', async () => {
    const { heads } = await turn(EAST_UP);
    await start();
    await play('person');
    run(2);
    const { lng, lat } = atlas.getCamera();
    // What is up is in the east: dragged down, more of that comes in.
    fake.intents!.pan(0, 60);
    expect(atlas.getCamera().lng).toBeGreaterThan(lng);
    expect(atlas.getCamera().lat).toBeCloseTo(lat, 7);
    heads.mockReturnValue(undefined);
    run(1);
    // It zooms round what is under the mouse.
    const place = [lng + 0.00005, lat + 0.00002] as const;
    const before = atlas.project(place);
    fake.intents!.zoom(0.3, [before[0] - 200, before[1] - 150]);
    const after = atlas.project(place);
    expect(after[0]).toBeCloseTo(before[0], 2);
    expect(after[1]).toBeCloseTo(before[1], 2);
    run(0.1);
    // A place on the canvas is asked for where the board has it.
    fake.clicks.mockClear();
    vi.spyOn(TapCapture, 'captureTap').mockReturnValue(false);
    fake.intents!.tap([200, 50], 'mouse');
    const [x, y] = fake.clicks.mock.lastCall![0] as [number, number];
    expect(x).toBeCloseTo(BOARD / 2 + 100, 0);
    expect(y).toBeCloseTo(BOARD / 2, 0);
  });

  it('keeps them on the canvas up to the edge of the map', async () => {
    await turn(0);
    const north = 40 / 111_320;
    await start({ bounds: [-1, -1, 1, north] });
    await play('person');
    atlas.steer({ ...AHEAD, fast: true });
    run(8);
    const { lng, lat } = agents().at(-1)!;
    expect(lat).toBeCloseTo(north, 5);
    const [x, y] = atlas.project([lng, lat]);
    expect(Math.abs(x - 200)).toBeLessThan(20);
    expect(Math.abs(y - 150)).toBeLessThan(75);
    // Once they are nobody, the map comes back to fill the canvas, but not at a jump.
    let last = atlas.getCamera().lat,
      most = 0;
    atlas.play(null);
    for (let i = 0; i < 300; i++) {
      run(1 / 60);
      const { lat: now } = atlas.getCamera();
      most = Math.max(most, last - now);
      last = now;
    }
    expect(atlas.project([lng, north])[1]).toBeCloseTo(0, 0);
    expect(most * 111_320).toBeLessThan(2);
  });

  it('goes to the same place near the edge as without them', async () => {
    await turn(EAST_UP);
    // 220 px from the edge: the canvas reaches 200 from its middle, and the board 251.
    const target = { lng: -0.99882, lat: 0, zoom: 17 };
    await start();
    atlas.flyTo(target);
    run(8);
    expect(atlas.getCamera().lng).toBeCloseTo(target.lng, 6);
    for (const go of [() => atlas.flyTo(target), () => atlas.setCamera(target)]) {
      atlas.setCamera({ lng: 0, lat: 0, zoom: 20.5 });
      await play('person');
      run(1);
      go();
      run(8);
      expect(atlas.getSurroundings().turned).toBeUndefined();
      expect(atlas.getCamera().lng).toBeCloseTo(target.lng, 6);
    }
  });

  it('says so all the way back to north, and has nobody picked up on the way', async () => {
    await turn(EAST_UP);
    await start();
    await play('person');
    run(2);
    let shown: readonly number[] = [];
    atlas.on('camerachange', () => (shown = eastward()));
    await play(null);
    expect(shown[1]).toBeLessThan(0);
    expect(fake.intents!.press!([200, 150], 'mouse')).toBeUndefined();
    run(3);
    expect(shown[0]).toBeGreaterThan(0);
    expect(shown).toEqual(eastward());
    expect(fake.intents!.press!([200, 150], 'mouse')).toBeDefined();
  });

  it('is over at once with a lost context, or when motion is reduced', async () => {
    await turn(EAST_UP);
    await start();
    await play('car');
    run(1);
    atlas.setReducedMotion(true);
    run(0.1);
    expect(eastward()[1]).toBeCloseTo(0);
    atlas.setReducedMotion(false);
    await play('car');
    run(1);
    expect(eastward()[1]).toBeLessThan(-1);
    canvas.dispatchEvent(new Event('webglcontextlost'));
    expect(eastward()[1]).toBeCloseTo(0);
  });
});

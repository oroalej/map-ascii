import { BILLBOARD, SCREEN, type CameraState } from '@atlas/shared';
import { type CameraLimits, clampCamera, MAX_ZOOM, MIN_ZOOM } from '../camera';
import {
  type CellSchedule,
  coarsened,
  DEFAULT_CELLS,
  DEFAULT_LABEL_CELL,
  floored,
  LIFE_CELLS,
} from '../density';
import { FIREWORKS } from '../fireworks-layout';
import { normalizeFocus } from '../focus';
import { DEFAULT_FONT } from '../glyphs/atlas';
import type { ClockZone } from '../life/clock';
import { skyAnchor } from '../life/sky';
import { watchVisibility } from '../pacing';
import { FrameProfiler, type ProfileStage } from '../profile';
import { type Knobs, QUALITY, QualityController, TIERS } from '../quality';
import type { FeatureInfo } from '../raster/geometry';
import { Readback } from '../readback';
import { type Theme, themes } from '../theme';
import { TileCache } from '../tile-cache';
import type { TileSource } from '../tiles';
import type { TiltChoice } from '../tilt';
import { onContextLost, onContextRestored } from './context';
import { frame } from './frame';
import { dropHold } from './holds';
import { resetQualitySamples } from './pace';
import { clearLifePointer } from './pointer';
import type { AtlasEventMap, AtlasEventName, AtlasOptions, LifeSettings } from './types';
import { PaceState } from './pace';
import { PictureState } from './picture';
import { ViewState } from './view';
import { CellsState } from './cells';
import { ReadsState } from './reads';
import { DayState } from './day';
import { WeatherState } from './weather';
import { YearState } from './year';
import { SlopesState } from './slopes';
import { TimelineState } from './timeline';
import { EventsState } from './events';
import { PeopleState } from './people';
import { PointerState } from './pointer';
import { BubblesState } from './bubbles';
import { LightsState } from './lights';
import { StreetState } from './street';
import { ModulesState } from './modules';
import { AnswersState } from './answers';
import { treePlaces } from '../species-dice';
import { WildState } from './wild';
import { StormState } from './storm';
import { FireState } from './fire';
import { MainsState } from './mains';
import { BillboardsState } from './billboards';
import { NightlifeState } from './nightlife';
import { GatheringsState } from './gatherings';
import { RaisedState } from './raised';
import { ScreensState } from './screens';
import { ClicksState } from './clicks';
import { HoldsState } from './holds';
import { JumpState } from './jump';
import { PartingState } from './parting';
import { OrdersState } from './orders';
import { StrikesState } from './strike-state';
import { ToolsState } from './tools';
import { TravelState } from './travel';

/**
 * What all parts of one map share: its canvas, options and camera, whether it is to be drawn again,
 * and the state of each part. Functions take it first (`atlas`).
 */
export class AtlasState {
  readonly canvas: HTMLCanvasElement;
  readonly options: AtlasOptions;
  /** When a frame is drawn, what it takes, and which quality tier that makes. */
  readonly pace: PaceState;
  /** What is on the GPU: programs, glyphs and render targets, and the last pictures drawn from them. */
  readonly picture: PictureState;
  /** Where the camera looks: from places to the screen and back. */
  readonly view: ViewState;
  /** The map in cells: where its window lies, the cell pass, and the names on it. */
  readonly cells: CellsState;
  /** What is on screen, read back from the cells: for the legend, the sound and whoever goes by the ground. */
  readonly reads: ReadsState;
  /** The day on the map: its date, season, sun and everyday rhythm. */
  readonly day: DayState;
  /** Wind, showers and storms, and how wet, dusty and muddy they leave the city. */
  readonly weather: WeatherState;
  /** What the time of the year makes of trees, grass and rivers, and of the street works. */
  readonly year: YearState;
  /** The pack's mountain: its clouds, its rain, and the mud that this brings down the rivers. */
  readonly slopes: SlopesState;
  /** The year on the map, and the stories that play in it. */
  readonly timeline: TimelineState;
  /** Processions, parades and feasts: what is under way, and the stage it has. */
  readonly events: EventsState;
  /** The simulation (life/) as the map sees it: its host, and everyone as they are drawn. */
  readonly people: PeopleState;
  /** Where the mouse is and what it is on, and what is lit up for it. */
  readonly pointer: PointerState;
  /** Words and moods over whoever has them, on screen. */
  readonly bubbles: BubblesState;
  /** What burns by night: streetlights, shops, headlights and the windows of homes. */
  readonly lights: LightsState;
  /** What stands along the streets: hardware, decorations, and palay that dries. */
  readonly street: StreetState;
  /** The parts that load after the first frame: streets, drawings and what answers a touch. */
  readonly modules: ModulesState;
  /** What answers the visitor's touch: gusts, clouds, the flashlight, and those who feel it. */
  readonly answers: AnswersState;
  /** Wild animals, the rice fields and the river's own water. */
  readonly wild: WildState;
  /** What a storm does: floods, streams in the streets, fallen lines and what blows about. */
  readonly storm: StormState;
  /** House fires and their light. */
  readonly fire: FireState;
  /** Streetlights that are switched, traffic lights, and brownouts. */
  readonly mains: MainsState;
  /** The big LED screens, and the colored light by night. */
  readonly screens: ScreensState;
  /** The billboards along the highways, on a map that leans. */
  readonly billboards: BillboardsState;
  /** Sports complexes, and where schools gather. */
  readonly gatherings: GatheringsState;
  /** Roofs on columns, walls and building sites, on a map that leans. */
  readonly raised: RaisedState;
  readonly nightlife: NightlifeState;
  /** Clicks and taps, and who or what they are on. */
  readonly clicks: ClicksState;
  /** A press that stays put: petting, lifting, a brownout or a little cloud. */
  readonly holds: HoldsState;
  /** The trees whose leaves are aside for the mouse. */
  readonly parting = new PartingState();
  /** What a click sets off, once the visitor has chosen that. */
  readonly tools: ToolsState;
  readonly orders: OrdersState;
  readonly strikes: StrikesState;
  /** What waits for the hour or the day that it needs. */
  readonly jumps: JumpState;
  /** How the camera moves: input, flights, and rides along with someone. */
  readonly travel: TravelState;
  readonly createdAt = performance.now();
  readyMs: number | null = null;

  /** The frame that was ready, on the draw loop's clock. */
  readyAt: number | undefined;
  detailReadyMs: number | null = null;
  drawableBuffers = false;
  readonly gl: WebGL2RenderingContext;
  readonly quality: QualityController;
  knobs: Knobs;
  readonly fullSchedule: CellSchedule;

  // Lower quality tiers stop at a coarser cell; the steps they keep hold their indices.
  schedule: CellSchedule;
  readonly lifeSchedule: CellSchedule;
  readonly labelCss: { width: number; height: number };
  readonly baseMinZoom: number;
  readonly limits: CameraLimits;
  reducedMotion: boolean;
  readonly interactive: (feature: FeatureInfo) => boolean;
  readonly font: string;
  camera: CameraState;
  life: LifeSettings;
  readonly now: () => Date;

  /** Where the city's clock is (life/clock.ts). */
  readonly zone: ClockZone;
  readonly sky: ReturnType<typeof skyAnchor>;
  theme: Theme;
  destroyed = false;

  /** The WebGL context is lost: nothing draws, and no GPU handle is valid. */
  lost = false;
  readonly listeners = new Map<AtlasEventName, Set<(payload: never) => void>>();

  cellDirty = true;

  /**
   * What the cells were last drawn for, in a flat view: the zoom, where the map and label grids
   * start, and which of their cells are on screen. A pan that changes none of it (within a cell)
   * leaves the cells as they are, only shifted (`shiftCells`). Null: draw them again.
   */
  cellsFor: string | null = null;
  drawDirty = true;
  focus = normalizeFocus(null);

  /**
   * The camera moved since the last draw. It draws at the interactive rate (pacing.ts
   * `cameraDue`); input arriving in between only updates it, so the next draw takes the latest.
   */
  cameraPending = false;

  /** Draw on the next frame whatever the pacing: a resize or a restored context. */
  drawNow = true;
  lastInput = -Infinity;
  readonly start = performance.now();
  dpr = 0;
  readonly readback: Readback;
  tilt: TiltChoice;

  readonly profiler: FrameProfiler | undefined;
  readonly tileCache: TileCache;
  readonly source: TileSource;
  sizeDirty = true;
  readonly observer: ResizeObserver;
  raf = 0;
  watch!: ReturnType<typeof watchVisibility>;
  detachInput!: () => void;

  /** `frame` for whoever is given it, the same each time. */
  readonly frame: (now: number) => void;

  /** `onContextLost` for whoever is given it, the same each time. */
  readonly onContextLost: (event: Event) => void;

  /** `onContextRestored` for whoever is given it, the same each time. */
  readonly onContextRestored: () => void;

  constructor(canvas: HTMLCanvasElement, options: AtlasOptions) {
    this.canvas = canvas;
    this.options = options;
    this.gl = openContext(this);
    this.quality = new QualityController(options.quality ?? 'auto', QUALITY, options.qualityTier);
    this.knobs = TIERS[this.quality.tier]!.knobs;
    this.fullSchedule = options.cells ?? DEFAULT_CELLS;
    this.schedule = coarsened(this.fullSchedule, this.knobs.minCell);
    this.lifeSchedule = floored(
      LIFE_CELLS,
      Math.min(...this.fullSchedule.steps.map((s) => s.width)),
    );
    this.labelCss = options.labelCell ?? DEFAULT_LABEL_CELL;
    this.baseMinZoom = options.minZoom ?? MIN_ZOOM;
    this.limits = {
      bounds: options.bounds,
      minZoom: this.baseMinZoom,
      maxZoom: options.maxZoom ?? MAX_ZOOM,
    };
    this.reducedMotion = options.reducedMotion ?? false;
    this.interactive = options.interactive ?? (() => true);
    this.font = options.font ?? DEFAULT_FONT;
    this.camera = clampCamera({ ...options.initialCamera }, this.limits);
    this.life = {
      enabled: true,
      time: 'live',
      wind: 'live',
      rain: 'live',
      season: 'auto',
      ...options.life,
    };
    this.now = options.now ?? (() => new Date());
    this.zone = {
      timezone: options.timezone,
      lng: (options.bounds[0] + options.bounds[2]) / 2,
    };
    this.sky = skyAnchor(options.bounds);
    this.theme = themes[options.theme ?? 'dark'];
    this.readback = new Readback(this.gl);
    this.tilt = options.tilt ?? 0;
    this.profiler = options.profiling ? new FrameProfiler() : undefined;
    this.observer = new ResizeObserver(() => {
      this.sizeDirty = true;
    });
    this.frame = (now) => frame(this, now);
    this.onContextLost = (event) => onContextLost(this, event);
    this.onContextRestored = () => onContextRestored(this);
    this.pace = new PaceState(this);
    this.timeline = new TimelineState(this);
    this.day = new DayState(this);
    this.weather = new WeatherState(this);
    this.year = new YearState(this);
    this.slopes = new SlopesState();
    this.picture = new PictureState(this);
    this.view = new ViewState(this);
    this.cells = new CellsState(this);
    this.reads = new ReadsState();
    this.events = new EventsState(this);
    this.people = new PeopleState(this);
    this.pointer = new PointerState(this);
    this.bubbles = new BubblesState(this);
    this.lights = new LightsState();
    this.street = new StreetState(this);
    this.modules = new ModulesState();
    this.answers = new AnswersState(this);
    this.wild = new WildState();
    this.storm = new StormState();
    this.fire = new FireState();
    this.mains = new MainsState(this);
    this.screens = new ScreensState();
    this.billboards = new BillboardsState();
    this.gatherings = new GatheringsState();
    this.raised = new RaisedState();
    this.nightlife = new NightlifeState();
    this.clicks = new ClicksState();
    this.holds = new HoldsState(this);
    this.tools = new ToolsState();
    this.orders = new OrdersState();
    this.strikes = new StrikesState();
    this.jumps = new JumpState();
    this.travel = new TravelState();
    this.tileCache = openTiles(this);
    this.source = this.tileCache.source;
  }

  emit<K extends AtlasEventName>(event: K, payload: AtlasEventMap[K]) {
    for (const handler of this.listeners.get(event) ?? []) {
      (handler as (p: AtlasEventMap[K]) => void)(payload);
    }
  }

  /** Time `run` as `stage` when profiling (frame breakdown for `perf:browser`). */
  timed<T>(stage: ProfileStage, run: () => T): T {
    if (!this.profiler) return run();
    const start = this.profiler.time();
    const result = run();
    this.profiler.add(stage, this.profiler.time() - start);
    return result;
  }
}

const openContext = (atlas: AtlasState): WebGL2RenderingContext => {
  const gl = atlas.canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false });
  if (!gl) {
    throw new Error('ASCII Atlas requires WebGL2, which this browser does not support.');
  }
  return gl;
};

const openTiles = (atlas: AtlasState) => {
  const { options } = atlas;
  const archiveUrl = new URL(options.tilesUrl, atlas.canvas.ownerDocument.baseURI);
  if (options.tilesVersion) archiveUrl.searchParams.set('v', options.tilesVersion);
  const cache = new TileCache(
    atlas.gl,
    archiveUrl.href,
    () => {
      if (atlas.destroyed) return;
      atlas.cellDirty = true;
      atlas.cellsFor = null;
    },
    atlas.profiler,
    options.cityLife?.seasons?.some((season) => !!season.fireworks) === true,
    !!atlas.day.season?.fireworks && atlas.camera.zoom < FIREWORKS.hideZoom,
    options.cityLife?.seasons?.some((season) => !!(season.candles || season.visitors)) === true,
    // Which roof is where: at Christmas some have bulbs round them, and tall ones throw sounds back.
    !!options.cityLife?.sounds || !!options.cityLife?.folklore || options.cityLife?.seasons?.some((season) => !!season.christmas) === true, // prettier-ignore
    // Where the farmland is: palay dries beside it, and fields/ divides it.
    !!options.climate?.crops?.rice,
    !!options.cityLife?.sounds?.roosters,
    !!options.cityLife?.works?.construction,
    !!options.cityLife?.parking,
    options.humps?.derive === true,
  );
  const { source } = cache;
  if (options.climate?.rivers) source.setRivers();
  const banked = options.climate?.trees?.banks;
  if (banked) source.setBamboo(banked.share);
  const trees = options.climate?.trees;
  if (trees?.creeks || trees?.places)
    source.setPlanting({
      creeks: trees.creeks?.share,
      places: trees.places && treePlaces(trees),
      hoardings: [
        ...(options.billboards ?? []).map(({ at, facing, width = BILLBOARD.width }) => ({
          at,
          facing,
          width,
        })),
        ...(options.screens ?? []).map(({ at, facing, width = SCREEN.width }) => ({
          at,
          facing,
          width,
        })),
      ],
    });
  const old = options.climate?.trees?.old;
  if (old) {
    let to = 0;
    const kinds = old.kinds.map(({ look, share }) => ({ look, to: (to += share) }));
    source.setOldTrees({ share: old.share, kinds });
  }
  if (options.climate?.overgrowth) source.setOvergrowth();
  const { unpaved, concrete, promenades } = options;
  if (unpaved || concrete || promenades) source.setSurfaces({ unpaved, concrete, promenades });
  if (options.buildingHeights) source.setHeights(options.buildingHeights);
  const fileAt = (url: string) => new URL(url, atlas.canvas.ownerDocument.baseURI).href;
  if (options.quartersUrl) source.setQuarters(fileAt(options.quartersUrl));
  if (options.roofsUrl) source.setRoofs(fileAt(options.roofsUrl));
  if (options.greensUrl) source.setGreens(fileAt(options.greensUrl));
  for (const { url, cover } of options.overlays ?? []) source.addOverlay(fileAt(url), cover);
  if (options.grounds) source.setGrounds(fileAt(options.grounds.url), options.grounds.boxes);
  return cache;
};

export const lifeActive = (atlas: AtlasState) => atlas.life.enabled && !atlas.reducedMotion;

export const lifeRunning = (atlas: AtlasState) =>
  lifeActive(atlas) && !atlas.lost && atlas.watch.watched();

// The map moves on its own only while someone can watch it (pacing.ts); back in view, the
// agents carry on from where they stood.
export const watchMap = (atlas: AtlasState) =>
  watchVisibility(atlas.canvas, (watched) => {
    atlas.weather.lastCloudAt = performance.now();
    resetQualitySamples(atlas);
    if (!watched) {
      dropHold(atlas);
      clearLifePointer(atlas);
      // The map stands still from here on, and must not stay as lightning or a broken line lit it.
      if (atlas.weather.flash > 0 || atlas.mains.power?.outage?.fault) atlas.drawDirty = true;
      atlas.mains.power?.douse();
      // Nor does its thunder wait for whoever comes back.
      atlas.weather.struck = undefined;
    }
    atlas.people.lifePause.tick(performance.now(), watched && lifeActive(atlas) && !atlas.lost);
    if (!watched) {
      atlas.bubbles.speech.clear();
      atlas.bubbles.emoji.clear();
    }
  });

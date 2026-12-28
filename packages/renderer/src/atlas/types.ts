import type {
  BBox,
  OverlayCover,
  CityGatherings,
  LayFile,
  Promenades,
  CameraState,
  CityHistory,
  CityNames,
  ClimateConfig,
  DialogueChoice,
  EmergencyData,
  SubdivisionArea,
  FacadeLook,
  BillboardLook,
  ScreenLook,
  HistoryScene,
  MountainRain,
  ProcessionRoute,
  RainKind,
  Hills,
  Relief,
  RunoffData,
  RuntimeCityLife,
  RuntimeDialogueCatalog,
  Silt,
  TrafficMix,
} from '@atlas/shared';
import type { RenderClass } from '../classes';
import type { CellSchedule } from '../density';
import type { LegendFocus } from '../focus';
import type { FollowState } from '../follow';
import type { ShaderTiming } from '../gpu-context';
import type { InView } from '../in-view';
import type { FieldStep } from '../fields/farms';
import type { LetOutKind } from '../life/crowds/let-out';
import type { Moment } from './jump';
import type { EmojiInView } from '../life/emoji-view';
import type { FixtureVisibility } from '../life/fixtures';
import type { GoldenTime } from '../life/golden';
import type { LifeHover } from '../life/hover';
import type { OrderKind } from '../life/orders';
import type { ProcessionRun } from '../life/simulate';
import type { SpeechInView } from '../life/speech';
import type { WindChoice } from '../life/wind';
import type { AtlasProfile } from '../profile';
import type { QualityChoice, QualityState } from '../quality';
import type { FeatureInfo } from '../raster/geometry';
import type { Interaction, Surroundings } from '../surroundings';
import type { ThemeName } from '../theme';
import type { TiltChoice } from '../tilt';
import type { WildCue } from '../wildlife/scene';

/** The rain on the map: the city's own showers (`live`), none, or one kind that goes on and on. */
export type RainChoice = 'live' | 'none' | 'overcast' | RainKind;

/** Resolved immutable calendar selection for controls and the fixture legend. */
export type SeasonState = Readonly<{
  id: string;
  title: string;
  labels: Readonly<{
    candles?: string;
    visitors?: string;
    congregations?: string;
    lanterns?: string;
    bunting?: string;
    stalls?: string;
    installations?: string;
    fireworks?: string;
  }>;
}>;

/**
 * The life layer (SPEC.md §4 "Life layer"): simulated traffic, people, boats, and birds, and
 * the time of day the map is lit for.
 */
export type LifeSettings = {
  /**
   * Pack season id for preview; omitted or 'auto' follows the real city date, and 'none' shows no
   * season. One with a `moment` is shown on that day: its sun, clock, wind and chance of showers (the
   * hour is `time`'s).
   */
  season?: string;
  /** Show the agents (never with reduced motion, which keeps the map still). */
  enabled: boolean;
  /**
   * The time of day in the city: `'live'` for its clock now, else a fixed time, in minutes past
   * local midnight (today, in the city), or the day's sunrise or sunset (life/golden.ts). The sun
   * lights the map for it, and the daily rhythm sets how much traffic is out (life/config.ts
   * `activityLevels`).
   */
  time: 'live' | GoldenTime | number;
  /**
   * How often the visitor has picked the time: with one more, a sunrise or sunset plays from its
   * start. Without, the map shows it as it ends.
   */
  picked?: number | undefined;
  /**
   * How hard the wind blows over grass, trees, and water: `'live'` for the season's (the city's
   * `climate`), else a strength, from the season's direction.
   */
  wind: WindChoice;
  /**
   * What falls: `'live'` for the city's showers as they come with a live wind and for its gray
   * days, `'none'`, `'overcast'` for a dry gray day, or a kind of rain that keeps falling whatever
   * the wind. A storm brings its own.
   */
  rain: RainChoice;
  /**
   * The month (1–12) whose trees, grass, rivers, crops, wind and showers the map shows; without one,
   * today's. In today's city its road repairs and building sites are as far as they will be by then
   * (`daysAhead`). The sun and the festivals stay where they are. An event that plays again has the
   * month of its own day.
   */
  month?: number | undefined;
  /** The day, since 1970-01-01, that the map shows instead of today: its sun, seasons and classes. */
  day?: number | undefined;
};

export type AtlasOptions = {
  /** Per-item hover pause; 'all' restores the previous global inspection path. */
  lifeHoverPause?: 'item' | 'all';
  /** Optional curated city-pack speech. Display preferences do not affect simulation. */
  dialogue?: RuntimeDialogueCatalog;
  /**
   * What its people can say to each other, and when, without the words. It is asked for at once, and
   * the simulation starts with it. If it fails or takes too long, nobody speaks.
   */
  scenes?: () => Promise<readonly DialogueChoice[]>;
  speech?: boolean;
  emoji?: boolean;
  /** Whether the mouse carries a light after dark (default on). */
  flashlight?: boolean;
  /** Static city-pack utility policy; omitted means disabled. */
  utilities?: { derive: boolean };
  /** Whether speed humps are placed by rule (life/hump-sites.ts); omitted means none. */
  humps?: { derive: boolean };
  /** Where `<city>.quarters.json` is, in a city whose neighborhoods differ (raster/roof-looks.ts). */
  quartersUrl?: string | undefined;
  /** Where `<city>.greens.pmtiles` is, in a city that has what grows where no map says (raster/greens.ts). */
  greensUrl?: string | undefined;
  /** Archives that add to the city's own, such as `<city>.beyond.pmtiles`, and where each has anything (raster/overlay.ts). */
  overlays?: readonly { url: string; cover: OverlayCover }[] | undefined;
  /** Where `<city>.roofs.json` is, in a city whose roofs' colors have been measured (raster/roof-paints.ts). */
  roofsUrl?: string | undefined;
  /**
   * Where `<city>.grounds.json` is, in a city with a golf course or ponds that no map has
   * (raster/grounds.ts), and what they cover: it is fetched once a tile there is.
   */
  grounds?: { url: string; boxes: readonly BBox[] } | undefined;
  /** Which roads are dirt (the pack's `streets.unpaved`, as `runtimeWays` writes them). */
  unpaved?: string | undefined;
  /** Which streets are concrete (`streets.concrete`), written the same way. */
  concrete?: string | undefined;
  /** Its promenades (`streets.promenades`, as `runtimePromenades` writes them). */
  promenades?: Promenades | undefined;
  /**
   * Space simulation steps out by zoom and rest the worker after each (pacing.ts `STEP_PACE`).
   * False asks for a step on every drawn frame. Default: true.
   */
  stepPace?: boolean;
  /** Drawing quality, independent of simulation and view state. Default: Auto. */
  quality?: QualityChoice;
  /** How far buildings and tall trees lean away from the middle of the screen, in percent. Default: 0. */
  tilt?: TiltChoice | undefined;
  /** Where Auto begins, usually the tier from this device's last `qualitychange`. Default: 0. */
  qualityTier?: number | undefined;
  /**
   * Upload every select and glyph uniform on each draw instead of only changed ones, for
   * harnesses that override uniform values as they're uploaded. Default: false.
   */
  fullUniforms?: boolean;
  /**
   * Stay on the boot shaders (shaders/boot.ts) and never submit the full programs, so they can be
   * reviewed on a machine whose warm shader cache would skip them. Default: false.
   */
  holdBootShaders?: boolean;
  /**
   * Show the crops, trees, grass and rivers of this `MM-DD` in the current year, for reviewing a
   * stage out of season. The sun, wind, festivals and clock stay real; `LifeSettings.month` comes
   * first. Malformed values are ignored.
   */
  cropDate?: string | undefined;
  tilesUrl: string;
  /** Content pin, supplied only for archive bytes matching the published lock. */
  tilesVersion?: string | undefined;
  theme?: ThemeName;
  /**
   * Map cell size in CSS pixels by zoom (SPEC.md §2 "Cell size"; default `DEFAULT_CELLS`:
   * 8 px wide in wide views down to 5 px up close).
   */
  cells?: CellSchedule;
  /** Label cell size in CSS pixels, fixed (default 10×18). */
  labelCell?: { width: number; height: number };
  /** The camera is clamped to these [west, south, east, north] bounds (the city meta's `regionBounds`). */
  bounds: BBox;
  initialCamera: CameraState;
  /** The year to show, once `setHistory` has told what it looked like; until then, today. */
  year: number;
  /**
   * Zoom limits (default 7–21, SPEC.md §2). Zooming out also stops where the bounds fill the
   * view (SPEC.md §3), recomputed when the canvas resizes.
   */
  minZoom?: number;
  maxZoom?: number;
  /**
   * `prefers-reduced-motion`: no water animation, landmark pulse, or selection shimmer, and
   * flights are short.
   */
  reducedMotion?: boolean;
  /** Opt-in asynchronous GPU frame timing, for diagnostics only. */
  gpuTiming?: boolean;
  /** Collect bounded CPU stage samples for local diagnostics. Disabled by default. */
  profiling?: boolean;
  /** Run Life in a worker when available; false selects the synchronous in-process path. */
  lifeWorker?: boolean;
  /**
   * Prepare event crowd ground in a pool of workers when available; false prepares it on the
   * main thread within a per-frame budget.
   */
  crowdWorkers?: boolean;
  /**
   * Which features respond to the pointer: hovering highlights them, and the `hover` and `click`
   * events report them. Anything else is treated as nothing. Default: every feature.
   */
  interactive?: (feature: FeatureInfo) => boolean;
  /** CSS font family for non-box-drawing glyphs. */
  font?: string;
  /** Default: enabled, live time of day. */
  life?: Partial<LifeSettings>;
  /** The city's vehicle mix (its pack's `traffic`); default: life/vehicles.ts `DEFAULT_TRAFFIC`. */
  traffic?: TrafficMix;
  /** The city's winds by season (its pack's `climate`); default: a breeze from the east. */
  climate?: ClimateConfig;
  /** Which names show first and where they keep off (its pack's `names`). */
  names?: CityNames | undefined;
  /** Fetches what some buildings' walls look like (its pack's `facades`), asked for once the map is tilted. */
  facades?: () => Promise<readonly FacadeLook[]>;
  /** How high some buildings are, in meters, by their ids, where the tiles have them too low. */
  buildingHeights?: Readonly<Record<string, number>>;
  /** Its big LED screens (its pack's `screens`). */
  screens?: readonly ScreenLook[];
  /** The billboards along its highways, for a map that leans (its pack's `billboards`). */
  billboards?: readonly BillboardLook[];
  /**
   * Fetches where rainwater runs down its streets (`<slug>.runoff.json`), asked for once it rains
   * hard; without it, rain only makes puddles.
   */
  runoff?: () => Promise<RunoffData>;
  /** Fetches how its fields lie (`<slug>.lay.json`); without it, their plots lie along the map. */
  lay?: () => Promise<LayFile>;
  /**
   * Fetches its sports complexes and where and when its schools gather (`<slug>.gatherings.json`),
   * asked for close up; without it, nobody lines up and the complexes are bare ground.
   */
  gatherings?: () => Promise<CityGatherings>;
  /**
   * Fetches the ridges and ravines of its mountain (`<slug>.hills.json`), asked for once those are in
   * view; without it, no light or shade falls on its slopes.
   */
  hills?: () => Promise<Hills>;
  /**
   * The city's IANA time zone (its pack's `timezone`), which its clock follows; default: the
   * sun's time at the middle of `bounds`.
   */
  timezone?: string;
  /** The city's daily rhythm (its pack's `life`); default: `DEFAULT_RHYTHM`. */
  cityLife?: RuntimeCityLife;
  /** The clock for the live time of day (tests pin it). */
  now?: () => Date;
  /**
   * The city's river processions (its `<slug>.processions.json`): played on request, and shown
   * live while one is under way by its schedule (with the live time of day).
   */
  processions?: readonly ProcessionRoute[];
  /** Optional generated dispatch geography; it can arrive after the renderer starts. */
  emergency?: EmergencyData;
};

/** What a click can set off (`Atlas.setTool`). */
export type Tool = 'brownout' | 'fire' | 'rain' | 'lightning' | 'farm' | OrderKind;
/**
 * What a click with it did: a block went `dark` or is `lit` again; a building `caught` fire, as many burn as
 * can be (`full`), or there was `none` that burns; a cloud was `parked`, or sent off again (`unparked`);
 * what was called for in the streets `comes`, later on if it is `slow`, or there are as many as there may be, or none can,
 * and one that was on its way is `here`, or got `lost`; or the map went `nearer` first, or it makes a `jump` in
 * time to where that can be, or still `looks` for a place. A farm turned, but nobody comes in this `storm`, or its
 * straw is too `wet` to burn. What it takes couldn't be `loaded`. Or all but one thing on the map
 * is dark for now, which `dims` that too; or it comes `soon`, once nothing else flashes. Or the
 * visitor picked another time before the map was there, and the click is `dropped`.
 */
export type ToolSaid =
  | 'dark'
  | 'lit'
  | 'caught'
  | 'parked'
  | 'unparked'
  | 'comes'
  | 'slow'
  | 'here'
  | 'lost'
  | 'full'
  | 'dims'
  | 'soon'
  | 'none'
  | 'nearer'
  | 'jump'
  | 'dropped'
  | 'storm'
  | 'wet'
  | 'looks'
  | 'loaded';
export type ToolChange = {
  on: Tool | null;
  said?: ToolSaid;
  /** Where somebody clicked, [lng, lat], and where what `comes` will be: the nearest place that it can. */
  place?: { from: readonly [number, number]; at: readonly [number, number] };
  /** The moment that the map is to `jump` to (`LifeSettings`). */
  moment?: Moment;
  /** What was let out, a school or a church, or what is done at a farm now. */
  of?: LetOutKind | FieldStep;
  /** An earlier click is still to come true, whatever became of this one. */
  waits?: true;
};

export type AtlasEventMap = {
  /** First qualifying canvas draw submission in this context generation. */
  ready: { firstTileFrame: number };
  /** The first tile frame from the full shaders; the same frame as `ready` on a warm cache. */
  detailready: { firstDetailFrame: number };
  folklorechange: boolean;
  /** A visible simulated agent under the mouse, in canvas CSS pixels. */
  lifehover: LifeHover;
  /** The camera began to follow whoever was clicked (`label`), or no longer does. */
  followchange: FollowState;
  /** Visible simulated speakers, anchored in CSS pixels from the canvas top left. */
  speechchange: SpeechInView[];
  emojichange: EmojiInView[];
  qualitychange: QualityState;
  camerachange: CameraState;
  /**
   * The interactive feature under the mouse changed (`AtlasOptions.interactive`). `point` is in
   * CSS px from the canvas's top left.
   */
  hover: {
    featureId: string | null;
    feature: FeatureInfo | null;
    point: [number, number] | null;
  };
  /**
   * A click or tap, on an interactive feature or on nothing: also where somebody or something in that
   * feature took it. `feature` is null then.
   */
  click: {
    featureId: string | null;
    feature: FeatureInfo | null;
    point: [number, number];
    lngLat: [number, number];
  };
  /** Someone or something simulated answered a click or tap; landmarks answer with `click`. */
  interact: Interaction;
  /** The visitor's little rain cloud is out, and the next click only sends it off; or it is gone. */
  cloudchange: boolean;
  /** An animal, or someone by the river, did something that is heard (wildlife/scene.ts). */
  cue: WildCue;
  /** A flight reached its target (not sent when input cancels it). */
  flyend: CameraState;
  /**
   * The visitor moved the camera (drag, wheel, pinch, or keys), which also ends any
   * flight. Clicks and hover don't count. A tour pauses on it.
   */
  input: CameraState;
  /** The browser took the WebGL context away (the map stops drawing until it is restored). */
  contextlost: undefined;
  /** The WebGL context is back and the map is being rebuilt. */
  contextrestored: undefined;
  /**
   * The classes drawn in at least one on-screen cell changed (for the legend, SPEC.md §5), in
   * class id order. Checked at most every 250 ms, a frame or two after drawing.
   */
  classeschange: RenderClass[];
  /**
   * What else is on screen changed (for the legend): whoever moves, by group, and what small things
   * the classes don't tell apart. Checked as often.
   */
  inviewchange: InView;
  /** A procession started, ended, or went from played to live (null: none is under way). */
  procession: ProcessionRun | null;
  /** The streetlights came on (dusk or night, close enough to see them) or went (for the legend). */
  lightschange: boolean;
  /** A shower that passes by itself, or a gray sky, came or went; true: it rains now. */
  showerchange: boolean;
  /** What a click sets off was chosen or put away (`setTool`), or a click with it did something. */
  toolchange: ToolChange;
  /** What rain on the pack's mountain has come to (null: none). */
  mountainrainchange: MountainRain | null;
  /** It is dark enough for the flashlight now, or no longer. */
  darkchange: boolean;
  /** Hardware packed inside the viewport, independent of Life and illumination. */
  fixtureschange: FixtureVisibility;
  seasonchange: SeasonState | null;
  /**
   * The timeline is moving to another of its stops (`ready` false: the map still shows the last
   * one while the tiles load), or the map now shows it. `year` is the one asked for.
   */
  yearchange: { year: number; ready: boolean };
  /**
   * The names of places, landmarks, and monuments on screen changed (street names aren't
   * included), in placement order: most important first. For a text alternative to the map.
   */
  labelschange: LabelInView[];
};

export type FlyOptions = {
  /** Flight duration in ms, instead of the 0.8–3 s rule. Reduced motion still caps it. */
  duration?: number;
};

export type AtlasEventName = keyof AtlasEventMap;

/** A place, landmark, or monument whose name is on screen (the `labelschange` event). */
export type LabelInView = {
  featureId: string;
  name: string;
  kind: 'place' | 'landmark' | 'monument';
  lngLat: [number, number];
};

/** Performance counters for the debug overlay (`?debug=1`, ARCHITECTURE.md §8). */
export type AtlasStats = {
  readyMs: number | null;
  /** The first tile frame from the full shaders, which can come after `readyMs`. */
  detailReadyMs: number | null;
  /** A glyph pass has completed using at least one actual tile mesh since context creation. */
  hasDrawnTileFrame: boolean;
  quality: QualityState;
  /** Frames drawn in the last second (idle frames that draw nothing don't count). */
  fps: number;
  /** Main-thread time of a drawn frame, smoothed, in ms (GPU time isn't included). */
  frameMs: number;
  /** GPU rendering time in ms; null when disabled, unavailable, or awaiting a valid sample. */
  gpuFrameMs: number | null;
  /** Main-thread time of a cell pass (tiles, cells, labels), smoothed, in ms. */
  cellPassMs: number;
  /** Main-thread time of a crown pass (the swaying tree crowns), smoothed, in ms. */
  crownPassMs: number;
  /** Main-thread time of the life layer (moving, placing, and packing its agents), smoothed, in ms. */
  lifeMs: number;
  tilesLoaded: number;
  tilesPending: number;
  /** Worker time to decode a tile, averaged over recent tiles, in ms. */
  decodeMs: number;
  /** How each base program compiled on this device (ARCHITECTURE.md §8 "Device baseline"). */
  shaders: readonly ShaderTiming[];
  /** Reads the device report's numbers: many phones have no GPU timer. */
  extensions: { parallelCompile: boolean; timerQuery: boolean };
  /** Life layer agents on the grid in the last frame. */
  agents: number;
};

export type Atlas = {
  /** Install optional event routes after map startup; replace active event playback. */
  setProcessions(routes: readonly ProcessionRoute[]): void;
  setEmergency(data?: EmergencyData): void;
  /** Where the city's subdivisions are, once that is loaded. */
  setAreas(areas: readonly SubdivisionArea[]): void;
  /** How high the ground lies, for the clouds on the pack's mountain (`climate.mountain`). */
  setRelief(relief?: Relief): void;
  /** The rivers that turn brown after rain on that mountain. */
  setSilt(silt?: Silt): void;
  /** Transient legend focus; null restores ordinary map colours. */
  setFocus(focus: LegendFocus | null): void;
  setSpeech(enabled: boolean): void;
  setEmoji(enabled: boolean): void;
  /** Whether the mouse carries a light after dark (SPEC.md §4 "Flashlight"). */
  setFlashlight(on: boolean): void;
  getLabelObstacles(): readonly { left: number; top: number; width: number; height: number }[];
  setQuality(choice: QualityChoice): void;
  getQuality(): QualityChoice;
  /** Lean buildings and tall trees away from the middle of the screen (SPEC.md §3 "Tilt"). */
  setTilt(choice: TiltChoice): void;
  /** Move the camera, or fly there with `animate`. */
  setCamera(partial: Partial<CameraState>, opts?: { animate?: boolean } & FlyOptions): void;
  /** Fly to a camera (SPEC.md §3): zoom out, travel, zoom in. Any input cancels it. */
  flyTo(target: Partial<CameraState>, opts?: FlyOptions): void;
  getCamera(): CameraState;
  /** Stop riding along with whoever was clicked. Input and other camera moves do so too. */
  stopFollowing(): void;
  /** Project a ground point into current canvas CSS pixels, including before the first frame. */
  project(lngLat: readonly [number, number]): [number, number];
  /** Apply a changed motion preference without recreating the map or changing Life settings. */
  setReducedMotion(enabled: boolean): void;
  /**
   * What the city's timeline can show (SPEC.md §7), set once; `setYear` does nothing before it.
   * Null stays in the present.
   */
  setHistory(history: CityHistory | null): void;
  /**
   * Show the last stop of the timeline at or before `year` (the last stop is today). The map keeps
   * its picture until the new one can be drawn; with `animate`, one then dissolves into the other.
   */
  setYear(year: number, opts?: { animate?: boolean }): void;
  /**
   * Play what happened at a moment on the map, from its start (SPEC.md §7), until another scene or
   * null. The one that is playing goes on.
   */
  setScene(scene: HistoryScene | null): void;
  setTheme(theme: ThemeName): void;
  /** Select a feature by id (accent color and shimmer), or clear the selection. */
  setSelected(featureId: string | null): void;
  /** Highlight features by id (accent color), e.g. the ways of a street; at most MAX_HIGHLIGHT. */
  setHighlighted(featureIds: readonly string[]): void;
  /** What the renderer knows about a feature, once a tile containing it has loaded. */
  getFeature(featureId: string): FeatureInfo | undefined;
  getStats(): AtlasStats;
  /** What is in view now, for sound. Read on demand: it draws and computes nothing. */
  getSurroundings(): Surroundings;
  /** A detached diagnostic snapshot, or null when profiling is disabled. */
  getProfile(): AtlasProfile | null;
  resetProfile(): void;
  /** Turn the life layer on or off, or change the time of day. */
  setLife(settings: Partial<LifeSettings>): void;
  getLife(): LifeSettings;
  getSeason(): SeasonState | null;
  /**
   * Have clicks set something off from now on, and nothing else (SPEC.md §4 "Set off"): a brownout in the
   * block that is clicked, until the next click there, or a fire in the building that is. `null` puts it
   * away, and the blocks have light again. Not in a past year, over a story or without Life.
   */
  setTool(tool: Tool | null): void;
  getTool(): Tool | null;
  /** What kind of rain falls on the map now, but for a storm's, or a dry gray sky (`showerchange`). */
  getRain(): RainKind | 'overcast' | undefined;
  /**
   * Have it rain on the pack's mountain: its clouds darken, it rains on the slopes, and a minute
   * later the river in the city rises. Nothing without `climate.mountain.rain`, before its clouds
   * have come, with reduced motion, or during a story or an event on the river.
   */
  rainOnMountain(): void;
  /** Whether that can do anything now; `mountainrainchange` also comes when that changes. */
  canRainOnMountain(): boolean;
  /** What rain there has come to, by itself, asked for or in a storm (`mountainrainchange`). */
  getMountainRain(): MountainRain | null;
  /** Whether it is dark enough on the map for the flashlight to shine (`darkchange`). */
  isDark(): boolean;
  /**
   * Play a procession from its start as a time-lapse. False when it isn't one of the city's or
   * the life layer is off.
   */
  playProcession(id: string): boolean;
  stopProcession(): void;
  on<K extends AtlasEventName>(event: K, handler: (payload: AtlasEventMap[K]) => void): () => void;
  destroy(): void;
};

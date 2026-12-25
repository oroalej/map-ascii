import { CursorEffects, cursorWindOf } from './life/cursor-effects';
import { asciiBox, asciiGrid, asciiPass } from './ascii';
import { seenAt, tiltOf, type TiltChoice } from './tilt';
import type { TiltRead } from './tilt-read';
import { coarseView, sceneGrid, sceneTarget, sceneView, type SceneTarget } from './scene';
export type { EmojiCue } from './life/emoji';
import {
  bandVisibility,
  CLASS_ZOOM,
  UTILITY_ZOOM,
  SEASON_ZOOM,
  EMOJI_ZOOM,
  SIGN_ZOOM,
  SPEECH_ZOOM,
  shopHours,
  shopOpen,
  resolveSeason,
  eventOccurrence,
  CROP_STAGES,
  cropDate,
  cropStageAt,
  dismissalNow,
  harvestAt,
  epochDay,
  occurrence as dateOccurrence,
  revelsAt,
  vigilOf,
  windowShares,
  daysAhead,
  seasonMoment,
  stopFor,
  windSeason,
  type CityHistory,
  type HistoryScene,
  type RainKind,
  type ShopHours,
} from '@atlas/shared';
import { sameReferenceMembers } from './cache-inputs';
import type {
  BBox,
  CameraState,
  RuntimeCityLife,
  ClimateConfig,
  FacadeLook,
  ScreenLook,
  RuntimeDialogueCatalog,
  ProcessionRoute,
  MountainRain,
  Relief,
  Silt,
  TrafficMix,
  EmergencyData,
  RunoffData,
  CropNow,
  EmojiMood,
  DialogueChoice,
  GreetingPeriods,
} from '@atlas/shared';
import {
  clampCamera,
  fitZoom,
  MAX_ZOOM,
  MIN_ZOOM,
  panBy,
  viewportFor,
  zoomAround,
  type CameraLimits,
} from './camera';
import { classesIn, classTally, type RenderClass } from './classes';
import {
  classCover,
  BELOW_M,
  classesNearby,
  density,
  fireworkBursts,
  fixturePlaces,
  groundUnder,
  groupsInView,
  soundingActs,
  type Interaction,
  type Surroundings,
} from './surroundings';
import { DEFAULT_FONT } from './glyphs/atlas';
import { cropTint, windFrom } from './glyphs/select';
import type { CropPass } from './passes';
import { createCellTargets, deleteCellTargets, type CellTargets } from './gpu';
import {
  cellStep,
  coarsened,
  floored,
  DEFAULT_CELLS,
  LIFE_CELLS,
  DEFAULT_LABEL_CELL,
  detailZoom,
  stepCell,
  type CellSchedule,
} from './density';
import {
  createLabelGlyphs,
  createMapGlyphs,
  createPrograms,
  deleteLabelGlyphs,
  deleteMapGlyphs,
  deletePrograms,
  focusLinked,
  type BootStage,
  type LabelGlyphs,
  type MapGlyphs,
  type Programs,
  type ShaderTiming,
  type ThemeResources,
} from './gpu-context';
import type { BloomTarget } from './bloom';
import { late } from './late-loader';
import { startFlight, stepFlight, type Flight } from './flight';
import { FOLLOW, followable, POKE, Ride, type FollowState } from './follow';
import {
  createMorphSnapshot,
  morphFragment,
  morphPass,
  releaseMorph,
  YEAR_MORPH_MS,
  type MorphSnapshot,
} from './morph';
import { linking, optionalProgram } from './optional-programs';
import { fullscreenVertex } from './shaders/fullscreen';
import { attachInput, TAP_SLOP, type Flick, type Grip } from './input';
import {
  cellPass,
  crownPass,
  effectClockPass,
  frameLighting,
  glyphPass,
  fixturePass,
  hasCrowns,
  lifePass,
  lifeRaster,
  labelsCoverPoint,
  labelCovers,
  labelObstacles,
  lightPass,
  metersPerCssPx,
  streetTextPass,
  placeGrid,
  selectPass,
  type FrameLighting,
  type GlyphCover,
  type Grid,
  type GridPlacement,
  type TileDraw,
  type View,
  type Weather,
} from './passes';
import { LabelRank } from './labels';
import {
  cellAt,
  coreCells,
  gridContains,
  screenArea,
  shiftGrid,
  windowCells,
  windowMargin,
} from './grid';
import {
  cloudCover,
  creptFog,
  driftClouds,
  FOG,
  MIST,
  moonThrough,
  morningMist,
  ramp,
  SKY,
  skyAnchor,
  skyGrid,
  skyMeters,
  type Meters,
} from './life/sky';
import { isHeard, type Heard } from './life/bystander';
import { formationPlaces } from './life/formation-places';
import { carryGusts, gustOverMap } from './life/gusts';
import { kiteDay } from './life/kite-day';
import { glowOf, isHere, rollingIn, strikeAt } from './life/lightning';
import { feltRain, stepWetness, type Wetness } from './life/rain';
import { RUNOFF, stepFlow, type Flow } from './life/runoff';
import { dustLeft, dustSeason, stepDust, stepWashed, type Washed } from './life/dust';
import { MUD, openMud, stepMud, type Mud } from './life/mud';
import { eventGroundAllows, groundForRoute } from './life/ground-events';
import {
  chosenRain,
  gloomOf,
  rainKindOf,
  RAINS,
  showerAt,
  showerChance,
  showersBetween,
  skyUnder,
  SHOWERS,
  type Downpour,
  type Shower,
} from './life/showers';
import { AtlasLabels, type LabelSource } from './label-controller';
import { LifeHoverController, type LifeHover } from './life/hover';
import { TapQueue, type Feel } from './life/tap';
import { describeAgent } from './life/describe';
import { nameHides, pointedAgent } from './life/pointed';
import { captureTap, type TapCaptureFrame } from './life/tap-capture';
import { tapCarnivalFixture, tapCandleFixture } from './life/tap-fixtures';
import { CarnivalBoosts, carnivalKey } from './life/carnival-boost';
import { CandleFlare } from './life/candle-flare';
import { fallsAt, type Cloudburst } from './life/cloudburst';
import { dripping } from './life/drips';
import { focusHighlights, isFocused, normalizeFocus, type LegendFocus } from './focus';
import { atCityMinutes, cityTime, type ClockZone } from './life/clock';
import { GOLDEN, goldenAltitude, goldenMinutes, type GoldenTime } from './life/golden';
import {
  activityChanged,
  activityLevels,
  rainedOn,
  LIFE_TILE_MIN_ZOOM,
  FLOOD,
  SHOP,
  spawnMargin,
  LONE_LAMP,
  STREETLIGHT,
  windowShareUniform,
  type Activity,
} from './life/config';
import {
  FLOOD_STRIDE,
  LAMP_STRIDE,
  LAMP_STYLES,
  LampState,
  placeSeed,
  SHOP_STRIDE,
  type LampState as LampStateValue,
  type VisibleLamp,
} from './life/lights';
import { moonlight, moonShown } from './life/moon';
import { roomSpell } from './life/rooms';
import { createUtilityFixtureCache } from './life/utilities';
import { RAIN_LEVEL, RIVER_STEP, riverWhile } from './life/river-look';
import { betweenYears, EVERGREEN, sameYear, yearAt, type YearNow } from './life/year';
import {
  palayFixtures,
  palayStateOf,
  tileFixtures,
  type StreetFixture,
  type FixtureVisibility,
  type PalayFixture,
  type LegacyStreetFixture,
} from './life/fixtures';
import { createSeasonalFixtureCache, type SeasonalTile } from './life/seasonal';
import { installationLamps, type InstallationFixture } from './life/seasonal-installations';
import { burningIn, candleLamps } from './life/seasonal-candles';
import { liveProgress, type LngLatBounds } from './life/procession';
import type { LifeEnv, LifeTile, ProcessionRun, VisibleAgent } from './life/simulate';
import type { FolklorePacket, FolkloreCalendar } from './life/folklore';
import { EMPTY_FOLKLORE } from './life/folklore-config';
import { folkloreHit, folkloreLayout, folklorePass, type FolkloreQuad } from './folklore-pass';
import { fireworksPass } from './fireworks-pass';
import { sprouting, type CityTrees } from './species';
import type * as SurfacesModule from './surfaces';
import type * as RoadsModule from './roads';
import type * as DrawingsModule from './drawings';
import type { Homes } from './drawings/homes';
import type { Homecoming } from './touch/homecoming';
import type { LightsOut } from './touch/lights-out';
import { characterMeters, characterWidth, isFar } from './characters';
import { Playbill } from './playbill';
import type { Festive } from './festive';
import type { FestiveClick } from './festive/types';
import type * as ScenesModule from './scenes';
import type { ClassRead, InView } from './in-view';
import {
  FIREWORKS,
  clearRequestedFireworks,
  fireworkShellCount,
  fireworkTapEligible,
  type FireworkRequest,
} from './fireworks-layout';
import { NO_FIREWORK_SITES, residentialFireworkSites } from './fireworks-sites';
import { createInlineHostLazy, createWorkerHost, type FrameView } from './life/host';
import type { LifeInit } from './life/worker-api';
import { createThrongPool } from './life/throng-pool';
import { deferredHost } from './life/deferred-host';
import type { Glide } from './life/glide';
import { LifePause, LivePauseOffset } from './life/pause';
import { SpeechController, type SpeechInView } from './life/speech';
import type { EmojiCue } from './life/emoji';
import { EmojiController, moodOf, type EmojiInView } from './life/emoji-view';
import type * as TouchModule from './touch';
import type { CarriedLook } from './carry';
import type { Aim, Flashlight } from './touch/flashlight';
import type { Hand, HandMap } from './touch/hand';
import type { RollingGust } from './touch/gust';
import type { TrafficLights } from './touch/signal';
import type { Hold, HoldMap, HoldThing } from './touch/hold';
import type { LittleClouds } from './touch/cloud';
import type { Fireflies, FireflyScene } from './touch/fireflies';
import type { GroundFrame } from './touch/ground';
import type { LiveTouch, Touch, Touches } from './touch/touches';
import { CueReadback } from './life/cue-readback';
export type { EmojiInView } from './life/emoji-view';
import { lampDayOf } from './life/lamp-day';
import type { FogLies } from './life/street-fog';
import { daylight as daylightAt, solarPosition, sunGlint, type Sun } from './life/sun';
import {
  prevailingWind,
  rainFor,
  stillWind,
  windAt,
  windStrength,
  windVane,
  type WindChoice,
  type WindNow,
} from './life/wind';
import {
  ACTIVE_MS,
  animationDue,
  cameraDue,
  followDue,
  followInterval,
  frameInterval,
  LightPace,
  LIVELY_FRAME_MS,
  nextAnchor,
  outpacesIdle,
  smooth,
  stepDue,
  STILL_FRAME_MS,
  stillCost,
  stillDue,
  watchVisibility,
} from './pacing';
import { MAX_HIGHLIGHT, Picker, type PickResult } from './picking';
import { EXTENT, metersPerUnit, tileToLngLat } from './raster/tile-space';
import type { FeatureInfo, TileLabel } from './raster/geometry';
import { Readback } from './readback';
import { GpuTimer } from './gpu-timer';
import type { LampFixture, LampWave, Mains, Power, Wish } from './power';
import { outAt, type Outage } from './power/outage';
import type { OutageCrowd } from './power/people';
import type { Breaking } from './touch/branch';
import type { Chickens } from './touch/chickens';
import { FrameProfiler, type AtlasProfile, type ProfileStage } from './profile';
import {
  QUALITY,
  QualityController,
  TIERS,
  type QualityChoice,
  type QualityState,
} from './quality';
import { themes, type ThemeName } from './theme';
import { themeUniforms } from './theme-uniforms';
import { TileCache, type LoadedTile } from './tile-cache';
import { tileKey, type TileId } from './tiles';
import type { Fields } from './fields';
import type { breathing, FireSight, Fires, packFire } from './fire';
import type { FireLight } from './fire/blaze';
import type { SightScene } from './storm/sights';
import type { Runoff } from './runoff';
import type { Cuts, Drains, DrainTap, Sights, Waters } from './storm';
import type { River } from './river';
import type { Screens } from './screens';
import type { MistTrail, Wildlife } from './wildlife';
import type { WildCue, WildScene } from './wildlife/scene';
import type { Calendar } from './fields/farms';
import type { MountainClouds } from './mountain';
import type { MuddyWater } from './silt';

const EMPTY_OWNERS = new Uint32Array(0);
const EMPTY_LIFE_CELLS = new Uint8Array(0);

export { CLASS_LABELS, type ThemeName } from './theme';
export { DEFAULT_CELLS, type CellSchedule } from './density';
export { legendEntries, legendGroup, type LegendEntry, type LegendEntryId } from './legend';
export type { FeatureInfo } from './raster/geometry';
export type { FixtureVisibility } from './life/fixtures';
export type { InView, Seen } from './in-view';
export type { SpeechInView } from './life/speech';
export type { LifeHover } from './life/hover';
export type {
  Interaction,
  SoundingAct,
  SoundingAgent,
  Surroundings,
  Underfoot,
} from './surroundings';
export type { WildCue } from './wildlife/scene';
export type { FestiveSound, FestiveSoundKind, FestiveTapKind } from './festive/types';
export type { ChristmasSound, ChristmasTap } from './festive/christmas';
export type { FiestaSound, FiestaTap } from './festive/fiesta';
export type { NewYearSound, NewYearTap } from './festive/new-year';
export type { ParadeSound, ParadeTap } from './festive/parade';
export type { RiverSound, RiverTap } from './festive/river';
export type { StreetSound, StreetTap } from './festive/street';
export type { UndasSound, UndasTap } from './festive/undas';
export type { WeatherSound } from './festive/weather';
export type { FollowState } from './follow';
export type { RenderClass } from './classes';
export type { LifeFocus, LegendFocus } from './focus';
export type { AtlasProfile } from './profile';
export type { QualityChoice, QualityState } from './quality';
export type { TiltChoice } from './tilt';
export type { ShaderTiming } from './gpu-context';
export type { WindChoice } from './life/wind';
/** The rain on the map: the city's own showers (`live`), none, or one kind that goes on and on. */
export type RainChoice = 'live' | 'none' | RainKind;
export { cityTime, type LocalTime } from './life/clock';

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
   * Pack season id for preview; omitted or 'auto' follows the real city date. One with a `moment` is
   * shown on that day: its sun, clock, wind and chance of showers (the hour is `time`'s).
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
   * What falls: `'live'` for the city's showers as they come with a live wind, `'none'`, or a kind of
   * rain that keeps falling whatever the wind. A storm brings its own.
   */
  rain: RainChoice;
  /**
   * The month (1–12) whose trees, grass, rivers, crops, wind and showers the map shows; without one,
   * today's. In today's city its road repairs and building sites are as far as they will be by then
   * (`daysAhead`). The sun and the festivals stay where they are. An event that plays again has the
   * month of its own day.
   */
  month?: number | undefined;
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
  /** Which roads are dirt (the pack's `streets.unpaved`, as `runtimeUnpaved` writes them). */
  unpaved?: string | undefined;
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
  /** What some buildings' walls look like (its pack's `facades`), once the map is tilted. */
  facades?: readonly FacadeLook[];
  /** Its big LED screens (its pack's `screens`). */
  screens?: readonly ScreenLook[];
  /**
   * Fetches where rainwater runs down its streets (`<slug>.runoff.json`), asked for once it rains
   * hard; without it, rain only makes puddles.
   */
  runoff?: () => Promise<RunoffData>;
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

export type { ProcessionRun } from './life/simulate';

/** How far back the showers are known to whoever dries palay, s: a day of it. */
const PALAY_DAY = 9 * 60 * 60;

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
  /** A click or tap, on an interactive feature or on nothing. */
  click: {
    featureId: string | null;
    feature: FeatureInfo | null;
    point: [number, number];
    lngLat: [number, number];
  };
  /** Someone or something simulated answered a click or tap; landmarks answer with `click`. */
  interact: Interaction;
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
  /** It began or stopped to rain from a shower that passes by itself, on a live wind. */
  showerchange: boolean;
  /** The power went out somewhere on the map, or began to come back (`isBrownout`). */
  outagechange: boolean;
  /**
   * A house in view caught fire (SPEC.md §4 "House fires"), or nothing burns any more; `false` also
   * where there is no house for the one that `startFire` was to begin.
   */
  firechange: boolean;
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
   * Take the power of the block at the traffic light nearest to the middle of the view (SPEC.md §4
   * "Holds"), at any hour. The camera flies there first unless it is well in view, and input on the way
   * calls it off. Nothing happens in a year of the past, over a story, or while there is a brownout.
   */
  startBrownout(): void;
  /** Bring the power back, whatever took it. */
  endBrownout(): void;
  /** Whether there is a place without power, a storm's too (`outagechange`). */
  isBrownout(): boolean;
  /**
   * Has a house near the middle of the view catch fire. False where that can't be: from too far out,
   * without Life, in a past year, or while one burns.
   */
  startFire(): boolean;
  /** Whether a house is on fire (`firechange`). */
  isBurning(): boolean;
  /** What kind of rain falls on the map now, but for a storm's (`showerchange`). */
  getRain(): RainKind | undefined;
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

/** How close to a cell-size step, in zoom levels, its glyphs get built ahead of the crossing. */
const GLYPH_PREBUILD_ZOOM = 0.5;

/** What a frame's glyph pass drew from, for the morph to draw it once more. */
type GlyphPassInput = {
  view: View;
  grid: Grid;
  time: number;
  weather: Weather;
  lampShow: number;
  lifeTime: number;
  folklore: Parameters<typeof glyphPass>[17];
  carnival: Parameters<typeof glyphPass>[19];
  flare: Parameters<typeof glyphPass>[20];
  lighting: FrameLighting;
  /** What the surfaces leave of each class's own glyphs, when they drew (surfaces.ts). */
  cover?: GlyphCover;
};

const sameCamera = (a: CameraState, b: CameraState) =>
  a.lat === b.lat && a.lng === b.lng && a.zoom === b.zoom;
/** The on-screen classes are read back at most this often. */
const CLASS_READ_MS = 250;
/** How far beside a streetlight a click may still be, m: they stand every 30 m along a street. */
const LAMP_REACH_M = 5;
/** How often the sun's position is worked out again. */
const SUN_MS = 1000;
/** How long the trees, grass, rivers and street works take to a month that is picked. */
const YEAR_MS = 1600;
/** While the camera keeps moving, side work for unchanged tiles runs at most this often. */
const SIDE_MS = 100;
/** After a zoom stops this long, its throttled side work runs once more. */
const SETTLE_MS = 150;
/** Bubbles rest while the camera moves, and this long after. */
const CUES_REST_MS = 150;
/** The simulation starts this long after the first tiles show, however busy the compiler still is. */
const LIFE_START_MS = 8000;
/** And no longer than this does it wait for what people can say to each other. */
const SCENES_WAIT_MS = 6000;
/** The hour of a story, and of a year before the map's own, minutes past midnight. */
const TOLD_AT = { day: 10 * 60, night: 21 * 60 };
/** The moon of another year's nights, 0–1: nobody noted how it stood, and tonight's isn't it. */
const TOLD_MOON = 0.5;
/** What keeps its name while a scene plays. */
const STREET_RANKS: ReadonlySet<LabelRank> = new Set([
  LabelRank.roadMajor,
  LabelRank.street,
  LabelRank.streetMinor,
]);

/**
 * Create the ASCII atlas on a canvas (ARCHITECTURE.md §3). Each frame:
 * 1. choose the visible tiles and ask the worker for missing ones (tile-cache.ts)
 * 2. cell pass: rasterize tiles into one pixel per cell (class, attributes, feature id)
 * 3. overlay: place labels on the cell grid
 * 4. select pass: pick each cell's glyph from its class and neighbors
 * 5. glyph pass: draw the glyphs at full resolution
 * 6. picking: read the id buffer under the pointer back, asynchronously (picking.ts)
 * Steps 1–3 run only when the camera or tiles change (passes.ts has the passes).
 */
export function createAtlas(canvas: HTMLCanvasElement, options: AtlasOptions): Atlas {
  const createdAt = performance.now();
  let readyMs: number | null = null;
  /** The frame that was ready, on the draw loop's clock. */
  let readyAt: number | undefined;
  let detailReadyMs: number | null = null;
  let drawableBuffers = false;
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false });
  if (!gl) {
    throw new Error('ASCII Atlas requires WebGL2, which this browser does not support.');
  }
  const readGpuRenderer = (): string | null => {
    if (!options.profiling) return null;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? (gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) as string) : null;
  };
  let gpuRenderer = readGpuRenderer();
  const quality = new QualityController(options.quality ?? 'auto', QUALITY, options.qualityTier);
  let knobs = TIERS[quality.tier]!.knobs;
  let previousDraw: { at: number; cpuMs: number } | undefined;
  let qualityWarmupDraw = true;
  const resetQualitySamples = () => {
    quality.reset();
    previousDraw = undefined;
    qualityWarmupDraw = true;
  };

  const fullSchedule = options.cells ?? DEFAULT_CELLS;
  // Lower quality tiers stop at a coarser cell; the steps they keep hold their indices.
  let schedule = coarsened(fullSchedule, knobs.minCell);
  const lifeSchedule = floored(LIFE_CELLS, Math.min(...fullSchedule.steps.map((s) => s.width)));
  const lifeCell = () => stepCell(lifeSchedule, cellStep(lifeSchedule, camera.zoom));
  const labelCss = options.labelCell ?? DEFAULT_LABEL_CELL;
  const baseMinZoom = options.minZoom ?? MIN_ZOOM;
  const limits: CameraLimits = {
    bounds: options.bounds,
    minZoom: baseMinZoom,
    maxZoom: options.maxZoom ?? MAX_ZOOM,
  };
  let reducedMotion = options.reducedMotion ?? false;
  const interactive = options.interactive ?? (() => true);
  const font = options.font ?? DEFAULT_FONT;
  let camera = clampCamera({ ...options.initialCamera }, limits);
  let life: LifeSettings = {
    enabled: true,
    time: 'live',
    wind: 'live',
    rain: 'live',
    season: 'auto',
    ...options.life,
  };
  const now = options.now ?? (() => new Date());
  /** Where the city's clock is (life/clock.ts). */
  const zone: ClockZone = {
    timezone: options.timezone,
    lng: (options.bounds[0] + options.bounds[2]) / 2,
  };
  const sky = skyAnchor(options.bounds);
  let cloudOffset: Meters = [0, 0];
  let mistOffset: Meters = [0, 0];
  let gustOffset: Meters = [0, 0];
  let wetness: Wetness | undefined;
  /** How much of the dirt roads' dust the last rain has left, 0-1 (life/dust.ts). */
  let dust: number | undefined;
  /** Where the visitor's little clouds have washed it off. */
  let washed: readonly Washed[] = [];
  /** How deep its dirt roads are in mud, in a city that has some (life/mud.ts). */
  let dirtMud: Mud | undefined;
  /** The shower about now, if any (kept by `updateSun`). */
  let shower: Shower | undefined;
  /** The showers since the morning and the next one, for whoever dries palay (`updateSun`). */
  let downpours: { slot: number; month: number; showers: readonly Downpour[] } | undefined;
  let lastCloudAt = performance.now();
  /** When the rain and the streets last moved on, which they also do while nobody watches. */
  let wetAt = lastCloudAt;
  /** How full the streams in the streets run, and since when. */
  let flow: Flow | undefined;
  /**
   * The month (1–12) of the day that the map shows (kept by `updateSun`): today, or the day of the
   * picked season or of the event that plays again.
   */
  let cityMonth = cityTime(now(), zone).month;
  /** The city's month by the real clock, whose showers are those of each slot's own month. */
  let realMonth = cityMonth;
  /** The month whose wind and showers the map has: the one that is picked, or `cityMonth`. */
  let weatherMonth = life.month ?? cityMonth;
  /** The real day in the city, as days since 1970-01-01. */
  let cityDay = cityTime(now(), zone).day;
  let emojiDate: NonNullable<LifeEnv['date']> = {
    epochDay: cityTime(now(), zone).day,
    weekday: cityTime(now(), zone).weekday,
    preview: false,
  };
  let folkloreDate: FolkloreCalendar = { epochDay: cityTime(now(), zone).day };
  let emojiSunAltitude: number | undefined;
  let history: CityHistory | null = null;
  let year = options.year;
  /** The stop of the timeline on screen, by its year; undefined is today. */
  let era: number | undefined;
  /** The stop to show as soon as its tiles have loaded. */
  let nextEra: { era: number | undefined; animate: boolean } | undefined;
  const playbill = new Playbill();
  /** Whether the map shows a time before the present-day map: nothing modern belongs on it. */
  const inPast = () => era !== undefined && !!history && era < history.mapFrom;
  /** The season to show; while an event plays again (`run`) the one it is part of, or else of its day. */
  const resolveCurrentSeason = (run?: ProcessionRun) => {
    if (inPast()) return undefined;
    const seasons = options.cityLife?.seasons;
    const its = run?.time && processions.find(({ id }) => id === run.id)?.season;
    const local = cityTime(now(), zone);
    return (
      (its && seasons?.find(({ id }) => id === its)) ||
      resolveSeason(seasons, life.season, local.year, run?.time?.day ?? local.day)
    );
  };
  let season = resolveCurrentSeason();
  const seasonState = (): SeasonState | null =>
    season
      ? Object.freeze({
          id: season.id,
          title: season.title.en,
          labels: Object.freeze({
            ...(season.candles && { candles: season.candles.label }),
            ...(season.visitors && { visitors: season.visitors.label }),
            ...(season.congregations && { congregations: season.congregations.label }),
            ...(season.fireworks ? { fireworks: season.fireworks.label } : {}),
            ...(season.lanterns ? { lanterns: season.lanterns.label } : {}),
            ...(season.bunting ? { bunting: season.bunting.label } : {}),
            ...(season.stalls ? { stalls: season.stalls.label } : {}),
            ...(season.installations?.length
              ? {
                  installations: [...new Set(season.installations.map((i) => i.label))].join(', '),
                }
              : {}),
          }),
        })
      : null;
  let seasonSnapshot = seasonState();
  /**
   * The wind at `time` seconds in world axes (x east, y south), which are the grid's (the map is
   * north-up): the season's (or the chosen strength), veering and breathing; still with reduced
   * motion.
   */
  const vane = windVane();
  const worldWind = (time: number): WindNow => {
    const prevailing = prevailingWind(life.wind, options.climate, weatherMonth);
    if (reducedMotion) return stillWind(prevailing);
    const { base, share } = vane(prevailing, time);
    const wind = windAt(time, base, shower);
    return { ...wind, strength: share * wind.strength };
  };
  /** Which way the season's wind piles fallen leaves up along the curbs of today's streets, if it may. */
  const leavesLie = () =>
    knobs.groundWind && !inPast()
      ? stillWind(prevailingWind(life.wind, options.climate, cityMonth)).dir
      : undefined;
  const windNow = () => worldWind((performance.now() - start) / 1000);
  /** How far the fields' fog has crept by now; with reduced motion, by when the day began. */
  const fogOffset = (): Meters => {
    const { from } = prevailingWind(life.wind, options.climate, weatherMonth);
    return creptFog(reducedMotion ? cityDay * 86400 : now().getTime() / 1000, windFrom(from));
  };
  /**
   * How hard it should rain on the city now: in a storm (the chosen or the season's) or a passing
   * shower; never with reduced motion.
   */
  const cityRain = (): number =>
    rainFor(prevailingWind(life.wind, options.climate, weatherMonth), reducedMotion, shower);
  /** What kind of rain the passing shower brings now, or the visitor's. */
  const falling = () => (shower?.rain ? shower.kind : undefined);
  /** The shower there is at `at`, while the wind is live, or the rain the visitor picked. */
  const passingShower = (at: Date, sunny = true): Shower | undefined =>
    life.rain === 'none'
      ? undefined
      : life.rain !== 'live'
        ? chosenRain(life.rain, sunny)
        : life.wind === 'live'
          ? showerAt(at, sky.seed, showerChanceAt, rainKindAt, sunny)
          : undefined;
  /** The month whose showers a slot has that starts then: the picked one, or its own. */
  const showerMonth = (at: Date) =>
    weatherMonth === realMonth ? cityTime(at, zone).month : weatherMonth;
  /** How likely it is to have a shower, and what kind. */
  const showerChanceAt = (at: Date) => showerChance(options.climate?.showers, showerMonth(at));
  const rainKindAt = (at: Date, roll: number) =>
    rainKindOf(options.climate?.showers, showerMonth(at), roll);
  /** The same where the view is: also on the mountain's slopes, once it is close up on them. */
  const currentRain = (): number => Math.max(cityRain(), mountain?.rainCloseUp(camera) ?? 0);
  /** `wetness` of the city and of the slopes: whoever flies from one to the other leaves it there. */
  let cityWet: Wetness | undefined;
  let slopesWet: Wetness | undefined;
  /** The kind of rain that falls in the city, or fell last, until its last drop is down. */
  let fell: RainKind | undefined;
  /** The same where the view is: what comes down on the mountain pours. */
  let raining: RainKind | undefined;
  const stepWet = (seconds: number, wind?: WindNow): Wetness => {
    const rain = cityRain();
    // Under a little cloud as well, the dry patches stay as the wind had them when it came.
    const blows = showers.length ? undefined : wind;
    cityWet = stepWetness(cityWet, rain, seconds, daylight, blows);
    slopesWet = stepWetness(slopesWet, mountain?.pour.rain ?? 0, seconds, daylight, blows);
    if (rain > 0) fell = storming() ? 'downpour' : falling();
    else if (!cityWet.rain) fell = undefined;
    const wet = slopesWet.wet * (mountain?.closeUp(camera) ?? 0);
    const there = mountain?.rainCloseUp(camera) ?? 0;
    raining = there > cityWet.rain ? 'downpour' : fell;
    const { under, fall } = wet > cityWet.wet ? slopesWet : cityWet;
    return {
      rain: Math.max(cityWet.rain, there),
      wet: Math.max(cityWet.wet, wet),
      under,
      fall,
    };
  };
  /** Whether it storms: the visitor chose it, or it is the season's wind. */
  const storming = (): boolean =>
    prevailingWind(life.wind, options.climate, weatherMonth).strength === 'storm';
  /**
   * The storm's last lightning, by the real clock whatever hour the map shows. None with reduced
   * motion, and none over a story: one of a typhoon has its own (scenes/lightning.ts), and two at
   * once could flash more often than is safe.
   */
  const lightning = (ahead = 0) =>
    storming() && !reducedMotion && !playbill.story
      ? strikeAt(now().getTime() + ahead, sky.seed)
      : undefined;
  /** How bright it was in the last frame, and the last strike that lit the map in the visitor's sight. */
  let flash = 0;
  let struck: number | undefined;
  /** The one whose thunder Sound and the dogs hear: a strike that nobody saw has none. */
  const thundering = () => {
    const strike = lightning();
    return strike?.id === struck ? strike : undefined;
  };
  /** Whether it rains on whoever is out: from the first drops worth an umbrella to the last. */
  const rainOnLife = (): number => feltRain(wetness?.rain ?? currentRain());
  let theme = themes[options.theme ?? 'dark'];
  let destroyed = false;
  /** The WebGL context is lost: nothing draws, and no GPU handle is valid. */
  let lost = false;
  const listeners = new Map<AtlasEventName, Set<(payload: never) => void>>();

  const emit = <K extends AtlasEventName>(event: K, payload: AtlasEventMap[K]) => {
    for (const handler of listeners.get(event) ?? []) {
      (handler as (p: AtlasEventMap[K]) => void)(payload);
    }
  };

  // Frame state
  let cellDirty = true;
  /**
   * What the cells were last drawn for, in a flat view: the zoom, where the map and label grids
   * start, and which of their cells are on screen. A pan that changes none of it (within a cell)
   * leaves the cells as they are, only shifted (`shiftCells`). Null: draw them again.
   */
  let cellsFor: string | null = null;
  let cellsTargets: CellTargets | undefined;
  let drawDirty = true;
  let crowdPool: ReturnType<typeof createThrongPool> | undefined;
  let focus = normalizeFocus(null);
  let lastDraw = -Infinity;
  /** The ideal time of the last drawn frame, which pacing keeps to (pacing.ts `nextAnchor`). */
  let frameAnchor = -Infinity;
  /** Whether the idle animation keeps the interactive rate: frames are cheap, and it shows. */
  let framesLight = false;
  const lightPace = new LightPace();
  /**
   * The camera moved since the last draw. It draws at the interactive rate (pacing.ts
   * `cameraDue`); input arriving in between only updates it, so the next draw takes the latest.
   */
  let cameraPending = false;
  /** Draw on the next frame whatever the pacing: a resize or a restored context. */
  let drawNow = true;
  /** The camera and CSS size of the last completed draw: picks and surface reads use them. */
  let drawnCamera: CameraState | undefined;
  let drawnSize = { width: 1, height: 1 };
  let lastInput = -Infinity;
  const start = performance.now();
  const lifePause = new LifePause<FrameView>(start, life.enabled && !reducedMotion);
  const itemInspection = options.lifeHoverPause !== 'all';
  let inspected: { id: number; generation: number | undefined } | undefined;
  let inspectionRevision = 0;
  const livePause = new LivePauseOffset();
  /** The answer that is drawn; its agents are drawn further along (`lifeAgents`). */
  let drawnLife: FrameView | undefined;
  let glide: Glide | undefined;
  /** Everyone as they are drawn. Before what draws them has come, that is the latest answer. */
  const posed = (): Pick<Glide, 'view' | 'agents' | 'fastest'> => {
    if (glide) return glide;
    const view = lifeView();
    return { view, agents: view?.agents ?? [], fastest: 0 };
  };
  /** Timing stats (`getStats`): when recent frames were drawn, and smoothed durations. */
  const drawTimes: number[] = [];
  let frameMs = 0;
  let cellPassMs = 0;
  let crownPassMs = 0;
  let lifeMs = 0;

  // GPU resources (gpu-context.ts). Glyphs depend on the device pixel ratio (atlas resolution)
  // and, for the map's, on the cell size step (density.ts), so each step's are kept once built.
  // The render targets are the map and label grids, each plus a one-cell margin on every side.
  let programs: Programs | undefined = createPrograms(
    gl,
    options.fullUniforms,
    options.holdBootShaders,
  );
  let lastGlyphPass: GlyphPassInput | undefined;
  let morph: MorphSnapshot | undefined;
  let bloomTarget: BloomTarget | undefined;
  let dpr = 0;
  /** The map cell size step (density.ts `cellStep`), set by `resize`. */
  let step: number | undefined;
  const mapGlyphs = new Map<number, MapGlyphs>();
  let uniforms = themeUniforms(theme);
  let labelGlyphs: LabelGlyphs | undefined;
  let themeRes: ThemeResources | undefined;
  let targets: CellTargets | undefined;
  /** Bumped when the targets are recreated, so reads from the old ones are dropped. */
  let targetsGeneration = 0;
  let grid: Grid = { originCol: 0, originRow: 0, shiftX: 0, shiftY: 0 };
  let labelGrid: Grid = grid;
  let placement: GridPlacement | undefined;
  /** The tiles the last cell pass drew, whose tree crowns the crown pass draws over it. */
  let crownTiles: TileDraw[] = [];
  /** What the last cell pass drew, for the road layer's strips. */
  let roadLayers: RoadsModule.RoadLayers | undefined;
  const readback = new Readback(gl);
  const cursorEffects = new CursorEffects();
  const cursorRipplesEnabled = () => camera.zoom >= 18 && knobs.waterDetail;
  let cursorCrownDirty = false;
  let cursorCrownActive = false;
  /** Where the mouse is while a dog is followed, which goes after it: nothing else is hovered then. */
  let leash: readonly [number, number] | null = null;
  /** What the mouse is on, with facts or without, once that is known. */
  let mouseIndex: number | undefined;
  function clearLifePointer() {
    cursorCrownDirty ||= cursorCrownActive;
    leash = null;
    mouseIndex = undefined;
    lifeHover.pointer(null);
    cursorEffects.clear();
    pointerProjection = null;
  }
  const lifeHover = new LifeHoverController(
    readback,
    gl.COLOR_ATTACHMENT0,
    (hover) => emit('lifehover', hover),
    (active) => {
      if (!itemInspection) {
        if (active) lifePause.pause(drawnLife, performance.now());
        else lifePause.resume(performance.now());
      }
      drawDirty = true;
    },
    (agent) => {
      if (!itemInspection) return;
      inspected =
        agent?.inspectionId === undefined
          ? undefined
          : { id: agent.inspectionId, generation: drawnLife?.generation };
      inspectionRevision++;
      drawDirty = true;
    },
  );
  let speechEnabled = options.speech ?? true;
  let emojiEnabled = options.emoji ?? true;
  let tilt: TiltChoice = options.tilt ?? 0;
  let flashlightOn = options.flashlight ?? true;
  let speechPoints: readonly (readonly [number, number])[] = [];
  /** What whoever moves says, and what the festive do (festive.ts), which go out together; so do moods. */
  let said: SpeechInView[] = [],
    festiveSaid: SpeechInView[] = [],
    festiveMoods: EmojiInView[] = [];
  const cueReads = new CueReadback();
  /** Whoever moves stands upright (drawings/agents.ts): the cue goes over their head. */
  const overHead = <Cue extends { point: readonly [number, number] }>(cues: Cue[]): Cue[] => {
    const up = asciiBox(camera.zoom, 1)[1];
    return cues.map((cue) => ({ ...cue, point: [cue.point[0], cue.point[1] - up] }));
  };
  const speech = new SpeechController(
    readback,
    gl.COLOR_ATTACHMENT0,
    (cues) => {
      speechPoints = cues.map((c) => c.point);
      said = overHead(cues);
      emit('speechchange', [...said, ...festiveSaid]);
    },
    () => performance.now(),
    cueReads,
  );
  /** The moods over whoever moves, and those over what was clicked (touch.ts), which go out together. */
  let moods: EmojiInView[] = [],
    touchMoods: EmojiInView[] = [];
  const tellMoods = () => emit('emojichange', [...moods, ...touchMoods, ...festiveMoods]);
  const emoji = new EmojiController(
    readback,
    gl.COLOR_ATTACHMENT0,
    (cues) => {
      moods = overHead(cues);
      tellMoods();
    },
    () => performance.now(),
    cueReads,
    () => speechPoints,
  );
  const speechSpeakers = {
    members: new Uint8Array(0),
    points: new Map<number, [number, number]>(),
  };
  // Label-only redraws also invalidate speech and hover visibility evidence.
  let speechGeometry = 0;
  const createGpuTimer = () =>
    new GpuTimer(gl, options.gpuTiming ?? false, (ms) => profiler?.gauge('gpu', ms));
  let gpuTimer = createGpuTimer();

  const cellDev = () => themeRes?.map.cellDev ?? { w: 1, h: 1 };
  /** The canvas in CSS pixels. Until the first frame sizes it (`resize`), its place on the page. */
  const cssSize = () =>
    dpr > 0
      ? { width: canvas.width / dpr, height: canvas.height / dpr }
      : { width: Math.max(1, canvas.clientWidth), height: Math.max(1, canvas.clientHeight) };
  const view = (): View => ({
    camera,
    dpr,
    cellDev: cellDev(),
    labelDev: themeRes?.label.cellDev ?? { w: 1, h: 1 },
    detailZoom: detailZoom(camera.zoom, stepCell(schedule, step ?? 0).width),
    width: canvas.width,
    height: canvas.height,
  });

  /** Forget every glyph atlas (a new theme or pixel ratio); `resize` builds what it needs. */
  const dropGlyphs = (deleteTextures: boolean) => {
    if (deleteTextures) {
      for (const glyphs of mapGlyphs.values()) deleteMapGlyphs(gl, glyphs);
      if (labelGlyphs) deleteLabelGlyphs(gl, labelGlyphs);
    }
    mapGlyphs.clear();
    labelGlyphs = undefined;
    themeRes = undefined;
  };

  /** The glyphs for the current step, built the first time it is used. */
  const useGlyphs = () => {
    const at = step ?? 0;
    let map = mapGlyphs.get(at);
    if (!map) {
      map = createMapGlyphs(gl, theme, stepCell(schedule, at), dpr, font);
      mapGlyphs.set(at, map);
    }
    labelGlyphs ??= createLabelGlyphs(gl, labelCss, dpr, font);
    if (themeRes?.map !== map || themeRes.label !== labelGlyphs) {
      themeRes = { map, label: labelGlyphs, uniforms };
      cellDirty = true;
      cellsFor = null;
    }
  };

  const resize = () => {
    cursorCrownDirty ||= cursorCrownActive;
    cursorEffects.rebase();
    lifeHover.clear();
    resetQualitySamples();
    const nextDpr = Math.min(window.devicePixelRatio || 1, knobs.maxDpr);
    const width = Math.max(1, Math.round(canvas.clientWidth * nextDpr));
    const height = Math.max(1, Math.round(canvas.clientHeight * nextDpr));
    if (nextDpr !== dpr) {
      dropGlyphs(dpr !== 0);
      dpr = nextDpr;
    }
    step = cellStep(schedule, camera.zoom, step);
    useGlyphs();
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    // The view, its one-cell neighborhood and the pan margin (grid.ts `windowCells`).
    const { cols, rows } = windowCells({ width, height }, cellDev());
    const { cols: labelCols, rows: labelRows } = windowCells({ width, height }, view().labelDev);
    if (
      !targets ||
      targets.cols !== cols ||
      targets.rows !== rows ||
      targets.labelCols !== labelCols ||
      targets.labelRows !== labelRows
    ) {
      if (targets) deleteCellTargets(gl, targets);
      lastGlyphPass = undefined;
      targets = createCellTargets(gl, cols, rows, labelCols, labelRows);
      targetsGeneration++;
      lifeHover.clear();
    }
    // Zooming out stops where the bounds fill the view (SPEC.md §3).
    const size = cssSize();
    limits.minZoom = Math.min(limits.maxZoom, Math.max(baseMinZoom, fitZoom(limits.bounds, size)));
    const clamped = clampCamera(camera, limits, size);
    if (!sameCamera(clamped, camera)) {
      clearLifePointer();
      camera = clamped;
      emit('camerachange', { ...camera });
    }
    cellDirty = true;
    cellsFor = null;
    drawNow = true;
  };

  // Tiles
  const profiler = options.profiling ? new FrameProfiler() : undefined;
  /** Time `run` as `stage` when profiling (frame breakdown for `perf:browser`). */
  const timed = <T>(stage: ProfileStage, run: () => T): T => {
    if (!profiler) return run();
    const start = profiler.time();
    const result = run();
    profiler.add(stage, profiler.time() - start);
    return result;
  };
  const archiveUrl = new URL(options.tilesUrl, canvas.ownerDocument.baseURI);
  if (options.tilesVersion) archiveUrl.searchParams.set('v', options.tilesVersion);
  const tileCache = new TileCache(
    gl,
    archiveUrl.href,
    () => {
      if (destroyed) return;
      cellDirty = true;
      cellsFor = null;
    },
    profiler,
    options.cityLife?.seasons?.some((season) => !!season.fireworks) === true,
    !!season?.fireworks && camera.zoom < FIREWORKS.hideZoom,
    options.cityLife?.seasons?.some((season) => !!(season.candles || season.visitors)) === true,
    // Which roof is where: at Christmas some have bulbs round them.
    !!options.cityLife?.folklore || options.cityLife?.seasons?.some((season) => !!season.christmas) === true, // prettier-ignore
    // Where the farmland is: palay dries beside it, and fields/ divides it.
    !!options.climate?.crops?.rice,
    !!options.cityLife?.sounds?.roosters,
    !!options.cityLife?.works?.construction,
    !!options.cityLife?.parking,
    options.humps?.derive === true,
  );
  const { source } = tileCache;
  if (options.climate?.rivers) source.setRivers();
  const banked = options.climate?.trees?.banks;
  if (banked) source.setBamboo(banked.share);
  if (options.unpaved) source.setUnpaved(options.unpaved);

  const names = new AtlasLabels((v) =>
    tiltRead?.nameLift(tiltOf(tilt, v), (id) => source.feature(id)),
  );
  let labelsForReport: TileLabel[] | undefined;
  let labelVisibilityDirty = false;

  /**
   * The frozen window the cells were drawn for (grid.ts `PAN_MARGIN`): its zoom, pixel ratio and
   * cell sizes, with the label window placed beside it. A pan that stays inside both windows
   * only moves their offsets (`shiftCells`); anything else places and draws them again.
   */
  const windowKey = (v: View) =>
    `${v.camera.zoom} ${v.dpr} ${v.cellDev.w} ${v.cellDev.h} ${v.labelDev.w} ${v.labelDev.h}`;
  let labelWindow: GridPlacement | undefined;
  /** The camera and CSS size the window's tiles were asked for, kept while it stays frozen. */
  let windowTiles = { camera, size: { width: 1, height: 1 } };
  const sameArea = (a: ReturnType<typeof screenArea>, b: ReturnType<typeof screenArea>) =>
    a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom;
  /** The view's own tiles, for Life (never the window's margin), without asking for any. */
  const viewTiles = () => tileCache.tilesToDraw(camera, cssSize(), false);
  /** The Life tiles the view held when Life was last synchronized. */
  let lifeMembership = '';
  const lifeMembershipOf = (tiles: readonly TileId[]) =>
    tiles
      .filter((tile) => tile.z >= LIFE_TILE_MIN_ZOOM && tileCache.get(tile))
      .map(tileKey)
      .join(',');
  /**
   * Side work that follows the view's tiles (Life membership and preparation focus, firework
   * sites). While the camera keeps moving it runs at most every `SIDE_MS` for the same tiles,
   * and once more `SETTLE_MS` after the camera stops; changed tiles, settings or tile arrivals
   * run it at once. Life's bounds travel with every frame request regardless.
   */
  let sideAt = -Infinity;
  let sideTiles = '';
  let sideSettle = false;
  /** The last camera move that left side work pending (a zoom or an in-margin pan). */
  let movedAt = -Infinity;
  let drawnZoom: number | undefined;
  const syncView = (tiles: readonly TileId[], at: number) => {
    syncLife(tiles);
    syncResidentialSites(tiles);
    lifeMembership = lifeMembershipOf(tiles);
    sideAt = at;
    sideSettle = false;
  };

  /**
   * Move the cells for a pan inside the frozen window, if that is all it takes; whether it was.
   * Labels, visible classes and fixture visibility follow the new offset from what is already
   * drawn; Life hears of the view's tiles when they change.
   */
  const shiftCells = (now: number): boolean => {
    if (!targets || !placement || !labelWindow || cellsFor === null || cellsTargets !== targets)
      return false;
    const v = view();
    if (windowKey(v) !== cellsFor) return false;
    const next = shiftGrid(v, v.cellDev, placement.grid);
    const nextLabels = shiftGrid(v, v.labelDev, labelWindow.grid);
    if (
      !gridContains(next, v.cellDev, v, targets.cols, targets.rows) ||
      !gridContains(nextLabels, v.labelDev, v, targets.labelCols, targets.labelRows)
    )
      return false;
    const moved =
      !sameArea(screenArea(v, next), screenArea(v, grid)) ||
      !sameArea(screenArea(v, nextLabels, v.labelDev), screenArea(v, labelGrid, v.labelDev));
    // The window's projection (toCell, tile matrices) stays; only the offset in it changes.
    placement = { ...placement, grid: next };
    labelWindow = { ...labelWindow, grid: nextLabels };
    grid = next;
    labelGrid = nextLabels;
    labelVisibilityDirty = true;
    // Coarse coverage can arrive and draw while the detailed window still loads; keep asking
    // for the window's tiles (one that arrives draws the cells again).
    tileCache.regionTilesForView(windowTiles.camera, windowTiles.size);
    tileCache.tilesToDraw(windowTiles.camera, windowTiles.size);
    movedAt = now;
    if (moved) {
      // Whole cells came onto or left the screen: what it shows and names is worked out again.
      classesStale = true;
      if (themeRes && programs && timed('labels', () => names.readmit(targets!, v, labelWindow!))) {
        labelsForReport = timed('labels', () =>
          names.draw(
            gl,
            targets!,
            themeRes!,
            v,
            labelWindow!,
            programs!,
            selectedIndex(),
            hoverIndex,
          ),
        );
        speechGeometry++;
      }
      const tiles = timed('sideWork', viewTiles);
      if (lifeMembershipOf(tiles) !== lifeMembership || now - sideAt >= SIDE_MS)
        timed('sideWork', () => syncView(tiles, now));
      else sideSettle = true;
    } else sideSettle = true;
    return true;
  };

  /** The cell pass where the window is, and of the tiles it was placed for. */
  const drawMap = (v: View) => {
    timed('cellPass', () =>
      cellPass(gl, programs!, targets!, v, placement!, roadLayers!, nature.river),
    );
    cellRiver = nature.river;
    riverDirty = false;
    classesStale = true;
  };

  /** Place the windows at the camera and draw them: the cell pass, labels, and their inputs. */
  const drawCells = (now: number) => {
    if (!targets || !programs || !themeRes) return;
    const v = view();
    const invalidated = cellsFor === null;
    placement = placeGrid(v, v.cellDev, targets.cols, targets.rows, windowMargin(v, v.cellDev));
    grid = placement.grid;
    labelWindow = placeGrid(
      v,
      v.labelDev,
      targets.labelCols,
      targets.labelRows,
      windowMargin(v, v.labelDev),
    );
    labelGrid = labelWindow.grid;
    cellsFor = windowKey(v);
    cellsTargets = targets;
    // The window's tiles: as many CSS pixels as either target spans, around the camera.
    windowTiles = {
      camera,
      size: {
        width: Math.max(targets.cols * v.cellDev.w, targets.labelCols * v.labelDev.w) / dpr,
        height: Math.max(targets.rows * v.cellDev.h, targets.labelRows * v.labelDev.h) / dpr,
      },
    };
    source.setFireworksActive(!!season?.fireworks && camera.zoom < FIREWORKS.hideZoom);
    const regionTiles = tileCache.regionTilesForView(windowTiles.camera, windowTiles.size);
    const tiles = tileCache.tilesToDraw(windowTiles.camera, windowTiles.size);
    const inView = viewTiles();
    const zooming = drawnZoom !== undefined && drawnZoom !== camera.zoom;
    drawnZoom = camera.zoom;
    if (zooming) movedAt = now;
    const membership = `${tiles.map(tileKey).join(',')}|${lifeMembershipOf(inView)}`;
    if (invalidated || !zooming || membership !== sideTiles || now - sideAt >= SIDE_MS) {
      sideTiles = membership;
      timed('sideWork', () => syncView(inView, now));
    } else sideSettle = true;
    timed('sideWork', () => {
      syncLamps(tiles);
      syncFixtures(tiles);
    });
    const labels: LabelSource[] = [];
    // The names of places would stand on what plays there.
    const named = playbill.story ? playbill.story.names : true;
    const layer = (ids: readonly TileId[]): TileDraw[] => {
      const out: TileDraw[] = [];
      for (const tile of ids) {
        const loaded = tileCache.get(tile);
        if (!loaded) continue;
        labels.push({
          labels: named
            ? loaded.labels
            : named === false
              ? []
              : loaded.labels.filter(({ rank }) => STREET_RANKS.has(rank)),
          zoom: tile.z,
        });
        out.push({ tile, mesh: loaded.mesh });
      }
      return out;
    };
    // The region's own features first, from their coarser tiles (DATA.md §2 step 05).
    const region = layer(regionTiles);
    crownTiles = layer(tiles);
    roadLayers = { region, tiles: crownTiles };
    drawableBuffers = region.length > 0 || crownTiles.length > 0;
    drawMap(v);
    timed('labels', () => {
      names.collect(targets!, v, labelWindow!, labels);
      labelsForReport = names.draw(
        gl,
        targets!,
        themeRes!,
        v,
        labelWindow!,
        programs!,
        selectedIndex(),
        hoverIndex,
      );
    });
    speechGeometry++;
  };

  /** Compare the whole visible-label payload, including changed names and source anchors. */
  let reportedLabels: LabelInView[] | undefined;
  const reportLabels = (placed: readonly TileLabel[]) => {
    let changed: LabelInView[] | undefined;
    let count = 0;
    for (const label of placed) {
      const kind =
        label.rank === LabelRank.landmark
          ? 'landmark'
          : label.rank === LabelRank.monument
            ? 'monument'
            : label.rank === LabelRank.street ||
                label.rank === LabelRank.streetMinor ||
                label.rank === LabelRank.roadMajor
              ? null
              : 'place';
      if (!kind) continue;
      const featureId = source.feature(label.id)?.id;
      if (!featureId) continue;
      const old = reportedLabels?.[count];
      if (
        !changed &&
        (!old ||
          old.featureId !== featureId ||
          old.name !== label.text ||
          old.kind !== kind ||
          old.lngLat[0] !== label.lng ||
          old.lngLat[1] !== label.lat)
      ) {
        changed = reportedLabels?.slice(0, count) ?? [];
      }
      if (changed)
        changed.push({ featureId, name: label.text, kind, lngLat: [label.lng, label.lat] });
      count++;
    }
    if (!changed && reportedLabels && count === reportedLabels.length) return;
    reportedLabels = changed ?? reportedLabels?.slice(0, count) ?? [];
    // Event consumers may mutate the public payload; retain an independent comparison snapshot.
    emit(
      'labelschange',
      reportedLabels.map((label) => ({ ...label, lngLat: [...label.lngLat] })),
    );
  };

  // Which classes are on screen (the `classeschange` event): the on-screen part of the class
  // buffer is read back after cell passes, throttled, so the last one is always read.
  let classesStale = false;
  let lastClassRead = -Infinity;
  let presentKey = '';
  let classShares: Surroundings['cover'] = {};
  /** The last read, and what else is on screen (in-view.ts), which comes with the drawings. */
  let classRead: ClassRead | undefined;
  let lookout: ReturnType<typeof DrawingsModule.createLookout> | undefined;
  let lastLook = -Infinity;
  /** What lies around the middle of the last read, worked out when it is first asked for. */
  let classesAround: () => Pick<Surroundings, 'nearby' | 'below'> = () => ({
    nearby: {},
    below: {},
  });
  let underfoot: Surroundings['underfoot'] = () => undefined;

  const readClasses = (now: number) => {
    if (!classesStale || !targets || !placement || now - lastClassRead < CLASS_READ_MS) return;
    classesStale = false;
    lastClassRead = now;
    const area = screenArea(view(), grid);
    const left = Math.max(0, area.left);
    const top = Math.max(0, area.top);
    const width = Math.min(targets.cols, area.right) - left;
    const height = Math.min(targets.rows, area.bottom) - top;
    if (width <= 0 || height <= 0) return;
    const generation = targetsGeneration;
    const { toCell, world } = placement;
    const ground = world && skyGrid(sky, world);
    const { w, h } = cellDev();
    const perPixel = metersPerCssPx(camera) / dpr;
    const cellMeters = { w: w * perPixel, h: h * perPixel };
    readback.request(
      targets.cellFbo,
      gl.COLOR_ATTACHMENT0,
      { x: left, y: top, width, height },
      (texels) => {
        if (generation !== targetsGeneration) {
          classesStale = true;
          return;
        }
        classRead = { texels, left, top, width, height, toCell, ground };
        const tally = classTally(texels);
        classShares = classCover(tally);
        let around: ReturnType<typeof classesAround> | undefined;
        classesAround = () =>
          (around ??= {
            nearby: classesNearby(texels, width, cellMeters),
            below: classesNearby(texels, width, cellMeters, BELOW_M),
          });
        underfoot = (lng, lat) => {
          const [col, row] = toCell(lng, lat);
          return groundUnder(texels, width, cellMeters, [col - left, row - top]);
        };
        const classes = classesIn(tally);
        const key = classes.join(',');
        if (key === presentKey) return;
        presentKey = key;
        emit('classeschange', classes);
      },
    );
  };

  /** Whether the clouds have shapes: not in a tier without them, nor smaller than a few px. */
  const cloudDetail = () =>
    knobs.clouds &&
    sky.meters / (2 ** camera.zoom * dpr) <= SKY.wrap / SKY.fineCells / SKY.detailPixels;
  const fishLeap = () => lifeActive() && camera.zoom >= 18 && knobs.fish;
  const lookInView = (now: number) => {
    if (!lookout || !classRead || now - lastLook < CLASS_READ_MS) return;
    lastLook = now;
    const sparks = programs?.fireworks;
    lookout(now, {
      camera,
      dpr,
      bounds: viewBounds(),
      read: classRead,
      agents: agentsShown(),
      everyday:
        playbill.shown &&
        groupsInView(
          playbill.shown,
          viewBounds(),
          metersPerCssPx(camera) * characterWidth(camera.zoom),
        ),
      carried: carried?.agent,
      crowd: targets ? lifeRaster(targets)?.crowd?.cells : undefined,
      moods: moods.length + touchMoods.length + festiveMoods.length > 0,
      fish: fishLeap()
        ? {
            ...asciiGrid(view(), grid),
            width: canvas.width,
            height: canvas.height,
            time: (now - start) / 1000,
          }
        : undefined,
      wet: wetness?.wet,
      flood: floodHere(),
      showers,
      fireflies: fireflies?.shown(now),
      frogs: !!wildlife?.chorus.count,
      runoff: waterInReach()?.shows(viewBounds(), characterMeters(camera)),
      wild:
        !isFar(camera) && screens?.within(viewBounds())
          ? [...(wildlife?.seen ?? []), 'screens']
          : wildlife?.seen,
      festive: festive?.seen,
      crops: inPast() ? undefined : fields?.crops(characterMeters(camera)),
      ages: !!programs?.roads && !inPast(),
      mist: knobs.clouds ? mist : 0,
      mistOffset,
      fog: knobs.clouds ? fog : 0,
      fogOffset: fogOffset(),
      clouds: {
        cloudCover: cover,
        cloudDetail: cloudDetail(),
        cloudSeed: sky.seed,
        cloudOffset,
        cloudShadows: 1 - (mountain?.high(viewBounds()) ?? 0),
        daylight,
      },
      mountainClouds: !!mountain?.shown(viewBounds(), camera),
      dry: nature.dry,
      streets: !!programs?.roads,
      tiles: crownTiles,
      fixtures: festive?.others(shownFixtures()) ?? shownFixtures(),
      lit: lampsShown,
      installations: season?.installations,
      species: species(),
      year: nature,
      lay: leavesLie(),
      // Its shells stay as they were once none are drawn.
      fireworks:
        sparks && season?.fireworks && (fireworkShellCount(camera.zoom) || sparks.display.requested)
          ? { shells: sparks.shells, width: canvas.width, height: canvas.height }
          : undefined,
    });
  };

  // The life layer (life/simulate.ts): agents for the tiles on screen, stepped every drawn frame.
  let processions = options.processions ?? [];
  /** The event under way, and which it is. */
  const eventRun = () => {
    const run = lifeActive() ? lifeView()?.procession : undefined;
    return { run, route: run && processions.find((p) => p.id === run.id) };
  };
  /** For sound. */
  const eventNow = (): Pick<Surroundings, 'event' | 'replay' | 'formation'> => {
    const { run, route } = eventRun();
    return {
      event: route?.kind,
      replay: !!route && !run?.live,
      formation: route && run ? formationPlaces(route, run.progress) : [],
    };
  };
  const moments: { dialogue?: readonly DialogueChoice[]; periods: GreetingPeriods | undefined } = {
    periods: options.dialogue?.periods,
  };
  let scenesAwaited = !!options.scenes;
  if (options.scenes) {
    const late = new Promise<undefined>((done) => setTimeout(done, SCENES_WAIT_MS));
    const settled = (found?: readonly DialogueChoice[]) => {
      if (found) moments.dialogue = found;
      scenesAwaited = false;
      // The next frame starts it, unless the map still loads.
      drawDirty = true;
    };
    Promise.race([options.scenes(), late]).then(settled, () => settled());
  }
  const { crops } = options.climate ?? {};
  const farmland: LifeInit['farmland'] = crops?.rice && [crops, options.bounds];
  const hostOptions = { ...options, farmland, itemInspection, moments, staged: true };
  let emergency = options.emergency;
  const host = deferredHost(
    () =>
      options.lifeWorker !== false && typeof Worker !== 'undefined'
        ? createWorkerHost(hostOptions, processions, profiler)
        : createInlineHostLazy(hostOptions, processions, profiler),
    () => life.enabled && !reducedMotion && !lost && !destroyed,
    { processions, emergency: options.emergency },
    () => scenesAwaited,
  );
  const taps = new TapQueue();
  /** Whom the last click was on, which a miss close to it soon after still means (`POKE`). */
  let poked: { id: number; point: readonly [number, number]; at: number } | undefined;
  /** By what they are known again: some, such as a chicken or a child with a kite, by their looks. */
  const pokedAs = ({ inspectionId, drawSeed }: VisibleAgent) => inspectionId ?? drawSeed;
  /** Where a place, or what counts as so high over it (tilt.ts `raisedOf`), is seen in the picture on screen, CSS px. */
  const onScreen = (at: readonly [number, number], high?: number) => {
    const shown = drawnCamera ?? camera,
      size = drawnCamera ? drawnSize : cssSize();
    const foot = viewportFor(shown, size).project([...at]) as [number, number];
    return seenAt(tiltOf(tilt, { camera: shown, dpr: 1, ...size }), foot, high);
  };
  /** Close to that click, or to where they are by now: they or the camera may have moved on. */
  const poking = (point: readonly [number, number], at: number) => {
    if (!poked || at - poked.at >= POKE.againMs) return false;
    const { id, point: last } = poked;
    const near = ([x, y]: readonly [number, number]) =>
      Math.hypot(point[0] - x, point[1] - y) < POKE.slop;
    const now = lifeAgents.find((agent) => pokedAs(agent) === id);
    return near(last) || (!!now && !!drawnCamera && near(onScreen([now.lng, now.lat])));
  };
  let carnivalBoosts: CarnivalBoosts | undefined;
  let candleFlare: CandleFlare | undefined;
  let requestedFireworks: FireworkRequest[] | undefined;
  let tapPointer = { revision: 0, left: false };
  let acceptedPointerRevision = 0;
  let tapEpoch = 0;
  /** The press under way, once it may become a hold, and when what it carries last moved. */
  let hold: Hold | undefined;
  let holdGeneration: number | undefined;
  let carriedAt = -Infinity;
  /** The hand that pets or carries someone (touch/hand.ts), and how whoever is in it looks now. */
  let hand: Hand | undefined;
  let carried: CarriedLook | undefined;
  /** The brownout there is, if any. */
  const currentOutage = (): Outage | undefined => power?.outage;
  const isDark = (at: readonly [number, number] = [camera.lng, camera.lat]) => {
    const outage = currentOutage();
    return !!outage && outAt(outage, at, performance.now());
  };
  /** Has those near a place, the nearest first, show what they make of what just happened there. */
  const feelAt = (
    at: readonly [number, number],
    moods: readonly EmojiMood[],
    reach: number,
    cap: number,
    says?: Feel['says'],
  ) => {
    const { generation, tapFrame: frame } = drawnLife ?? {};
    if (!lifeActive() || generation === undefined || frame === undefined) return;
    const feel = { moods, reach, cap, says };
    taps.add({ generation, frame, at, pointer: 'feel', cellMeters: 1, feel });
  };
  /** It lasts from now, not from when whoever shows it was made. */
  const showBubble = (bubble: Touch) => touches!.add([bubble], performance.now());
  /** The people of the brownout there is, or was until a moment ago. */
  let outageCrowd: OutageCrowd | undefined;
  const inOutage = (agents: VisibleAgent[], now: number): VisibleAgent[] => {
    const outage = currentOutage();
    // From farther out nobody on foot is drawn.
    if (!touch || camera.zoom < touch.TOUCH_ZOOM) {
      if (outageCrowd?.id !== outage?.id) outageCrowd = undefined;
      else if (outageCrowd) outageCrowd.lights = false;
      return agents;
    }
    if (outage && outageCrowd?.id !== outage.id)
      outageCrowd = new touch.OutageCrowd(outage, feelAt, showBubble);
    const scene = {
      now,
      rain: rainOnLife(),
      daylight,
      minutes: cityMinutes,
      tiles: lifeInputs,
    };
    const joined = outageCrowd?.join(agents, outage, scene);
    if (!joined) outageCrowd = undefined;
    return joined ?? agents;
  };
  /** The trees that lose a branch in a storm. */
  let breaking: Breaking | undefined;
  /** The chickens beside the houses. */
  let chickens: Chickens | undefined;
  /** Real seconds, the same for every visitor. */
  const sharedTime = () => now().getTime() / 1000;
  /** What the houses have on in the evening, in a city that says how its evenings go. */
  let homes: Homes | undefined;
  let homecoming: Homecoming | undefined;
  let lightsOut: LightsOut | undefined;
  const tellHomes = (at: number) => {
    const evening = options.cityLife?.evening;
    if (evening && (homes ??= new drawings!.Homes(evening)))
      homes.update({
        now: at,
        shared: sharedTime(),
        minutes: cityMinutes,
        day: cityDay,
        fixed: midnight === undefined,
        still: reducedMotion,
        daylight,
        camera,
        tiles: roadLayers!.tiles,
        swarms: wildlife?.lampSwarms,
      });
    return homes;
  };
  /** What the wild animals and the rice fields go by, for a cursor there (wildlife/scene.ts). */
  const wildScene = (
    agents: VisibleAgent[],
    cursor: readonly [number, number] | undefined,
  ): WildScene => {
    const perPx = metersPerCssPx(camera) / dpr;
    const [wide, tall] = asciiBox(camera.zoom, dpr);
    const crowd = drawnLife?.throngRun;
    const event = crowd && processions.find(({ id }) => id === crowd.id);
    const ground = event && groundForRoute(event);
    return {
      clock: lifePause.time,
      time: sharedTime(),
      drawn: glide?.drawnClock ?? drawnLife?.signalClock,
      zoom: camera.zoom,
      bounds: viewBounds(),
      wide: wide * perPx,
      tall: tall * perPx,
      agents,
      cursor,
      tiles: lifeInputs,
      river: restRiver,
      rush: nature.rush,
      heaves: watered()?.heaves,
      read: classRead,
      fixtures: shownFixtures(),
      lit: lampsShown,
      burns: (lamp) => !!power?.burning(lamp, lampsDay()),
      flights: {
        months: options.climate?.termites?.months,
        month: life.month ?? cityMonth,
        chosen: !!life.month,
        day: cityDay,
        seed: sky.seed,
      },
      sunAltitude: emojiSunAltitude ?? 90,
      minutes: cityMinutes,
      rain: wetness?.rain ?? currentRain(),
      wet: wetness?.wet ?? 0,
      mud: dirtMud,
      showers,
      front: rollingGust(performance.now()),
      crowded: ground && ((at) => eventGroundAllows(ground, [[...at]])),
      year: nature,
      trees: crownTiles,
      ...(surfaces && { species: species() }),
      lay: leavesLie(),
      crowd: knobs.crowd,
      past: inPast(),
      quiet: !!playbill.story?.quiet,
    };
  };
  /** What the banks let be heard since the simulation last took a step (life/bystander.ts). */
  let heard: Heard[] = [];
  /** The frame's agents with those of the fields after them, and then the wild ones. */
  const withWildlife = (
    agents: VisibleAgent[],
    cursor: readonly [number, number] | undefined,
    wind: WindNow,
  ) => {
    let all = agents;
    const gust = gustOverMap({ anchor: sky, offset: gustOffset }, wind);
    // In the past the farmland has its plain rows, and nobody goes about in a quiet story.
    if (inPast() || playbill.story?.quiet) fields?.clear();
    else if (fields)
      all = fields.update({
        ...wildScene(all, cursor),
        wind,
        gust,
        storm: stormy,
      });
    // They know those of the fields as they do everyone else: an egret goes with a plow as well.
    // The waves of the boats, before what floats is rocked by them.
    if (watered()) water!.update(wildScene(all, cursor));
    else water?.clear();
    if (wildlife)
      all = wildlife.update({ ...wildScene(all, cursor), wind, gust, trees: crownTiles });
    for (const cues of [fields?.cues, water?.cues, wildlife?.cues])
      for (const cue of cues ?? []) {
        emit('cue', cue);
        if (isHeard(cue) && heard.length < 4) heard.push(cue);
      }
    return all;
  };
  const dropHold = () => {
    hold?.drop();
    hold = undefined;
  };
  const clearTaps = () => {
    tapEpoch++;
    taps.clear();
    requestedFireworks = undefined;
    if (!lifeActive() || lost) {
      dropHold();
      hand?.clear();
      touches?.clear();
      gusts?.clear();
      lights?.clear();
      chickens?.clear();
      homecoming?.clear();
      wildlife?.clear();
      water?.clear();
      fields?.clear();
      festive?.update(undefined);
      touching = [];
      clouds?.clear();
      fireflies?.clear();
      showers = [];
      reportTouchMoods();
      carnivalBoosts = undefined;
      candleFlare = undefined;
      if (programs?.fireworks) clearRequestedFireworks(programs.fireworks.display);
      acceptedPointerRevision = 0;
    }
  };
  let hostTurn = 0;
  const cancelHostTurn = () => {
    if (hostTurn) cancelAnimationFrame(hostTurn);
    hostTurn = 0;
  };
  const scheduleHost = () => {
    if (hostTurn || host.started || !life.enabled || reducedMotion || lost || destroyed) return;
    hostTurn = requestAnimationFrame(() => {
      hostTurn = 0;
      if (host.start()) {
        lastSun = -Infinity;
        drawDirty = true;
      }
    });
  };
  /** The procession last reported (`procession` event), as "id live". */
  let processionKey = '';
  const lifeView = () => lifePause.view(host.latest());
  const reportProcession = () => {
    const run = lifeView()?.procession;
    const key = run ? `${run.id} ${run.live} ${run.time?.day ?? ''}/${run.time?.minute ?? ''}` : '';
    if (key === processionKey) return;
    processionKey = key;
    emit('procession', run ?? null);
  };
  const lifeActive = () => life.enabled && !reducedMotion;
  /** What keeps the traffic lights from their cycle; on a map at rest nobody told Life of the power. */
  const signalShifts = () => {
    const shifts = drawnLife?.signalOffsets;
    return lifeActive() || inPast() || !power ? shifts : power.shifts(shifts, fixtures);
  };
  const lifeRunning = () => lifeActive() && !lost && watch.watched();
  /** Whether a hold and a quick drag do anything here (SPEC.md §4 "Holds"). */
  const handsOn = () => !!touch && lifeRunning() && !flight && camera.zoom >= touch.TOUCH_ZOOM;
  let lifeInputs: LifeTile[] = [];
  /** The same of the view, also where nobody lives: with Life off the fields are still there. */
  let landTiles: LifeTile[] = [];
  /** Whether the life texture holds agents (so turning the layer off clears it once). */
  let lifeShown = false;
  let agentsDrawn = 0;
  let folklorePacket: FolklorePacket = EMPTY_FOLKLORE;
  let folkloreQuads: FolkloreQuad[] = [];
  let folkloreShown = false;
  const reportFolklore = (on: boolean) => {
    if (on === folkloreShown) return;
    folkloreShown = on;
    emit('folklorechange', on);
  };
  const clearFolklore = () => {
    folklorePacket = EMPTY_FOLKLORE;
    folkloreQuads = [];
    reportFolklore(false);
  };

  const syncLife = (tiles: readonly TileId[]) => {
    const lifeTiles: LifeTile[] = [];
    for (const tile of tiles) {
      if (tile.z < LIFE_TILE_MIN_ZOOM) continue;
      const loaded = tileCache.get(tile);
      if (loaded) lifeTiles.push({ key: tileKey(tile), tile, life: loaded.life });
    }
    landTiles = lifeTiles;
    if (!lifeActive()) {
      clearTaps();
      clearFolklore();
      host.clearTiles();
      return;
    }
    if (
      lifeTiles.length !== lifeInputs.length ||
      lifeTiles.some(
        (tile) => !lifeInputs.some((old) => old.key === tile.key && old.life === tile.life),
      )
    )
      lifeHover.clear();
    lifeInputs = lifeTiles;
    const cell = stepCell(schedule, step ?? 0);
    host.sync(lifeTiles, [camera.lng, camera.lat], {
      bounds: viewBounds(),
      spawnMarginM: spawnMargin(metersPerCssPx(camera) * cell.width, cell.height / cell.width),
    });
  };

  /** The view's ground bounds, [west, south, east, north], kept while the camera and size stay. */
  let bounds: { camera: CameraState; width: number; height: number; at: LngLatBounds } | null =
    null;
  const viewBounds = (): LngLatBounds => {
    const { width, height } = cssSize();
    if (bounds?.camera !== camera || bounds.width !== width || bounds.height !== height) {
      const [[west, south], [east, north]] = viewportFor(camera, { width, height }).getBounds() as [
        [number, number],
        [number, number],
      ];
      bounds = { camera, width, height, at: [west, south, east, north] };
    }
    return bounds.at;
  };

  /** Keep a geographic mouse point while its input, camera and CSS size stay unchanged. */
  let pointerProjection: {
    point: readonly [number, number];
    camera: CameraState;
    width: number;
    height: number;
    at: readonly [number, number];
  } | null = null;
  const lifePointer = (size: { width: number; height: number }) => {
    const point = lifeHover.pointerPoint ?? leash;
    if (!point) {
      pointerProjection = null;
      return undefined;
    }
    if (
      pointerProjection?.point !== point ||
      pointerProjection.camera !== camera ||
      pointerProjection.width !== size.width ||
      pointerProjection.height !== size.height
    ) {
      const at = viewportFor(camera, size).unproject([...point]);
      pointerProjection = {
        point,
        camera,
        width: size.width,
        height: size.height,
        at: [at[0]!, at[1]!],
      };
    }
    return pointerProjection.at;
  };

  /** The agents last drawn, where they were drawn, and as the cells have them, in the same order. */
  let lifeAgents: VisibleAgent[] = [],
    packedAgents: VisibleAgent[] = [];
  /** Where in the answer the one in the hand is, who is in neither list, or Infinity. */
  let leftOut = Infinity;
  /** The answer's agents that the cells were packed for, and those with whoever joined them. */
  let packedFor: VisibleAgent[] | undefined,
    joinedCells: VisibleAgent[] = [];
  /** Those of them on screen: none while a story keeps today's city away. */
  const agentsShown = () => (playbill.story?.quiet ? [] : lifeAgents);
  /** Step pacing (pacing.ts `stepDue`): when the last step was asked for and how long it took. */
  let stepAskedAt = -Infinity;
  /**
   * Everyone's poses for this moment (life/glide.ts); a held picture keeps those it has, and one
   * whose camera follows someone until that moves too, or they would shake in the middle.
   */
  const easeLife = () => {
    if (!glide) return;
    if (carried) glide.forget(carried.id);
    glide.hold(hold?.still ?? inspected?.id ?? hand?.petting);
    if (!lifePause.inspecting) glide.accept(host.latest(), lifePause.time);
    if (!ride || !rideWaits) glide.advance(lifePause.time);
  };
  const drawLife = (at: number, wind: WindNow) => {
    if (!targets || !themeRes || !placement) return;
    let agents: VisibleAgent[] = [],
      eased = agents;
    if (lifeActive()) {
      // The gusts the drawings show (life/gusts.ts), for the birds and the smoke; `wind` is the
      // frame's, taken at this same `at`.
      const time = (at - start) / 1000;
      // Wind reactions and clearance use a schedule of their own, never the cells drawn.
      const cssCell = lifeCell();
      const drawnCell = stepCell(schedule, step ?? 0);
      const size = cssSize();
      const pointer = lifePointer(size);
      if (flight) clearTaps();
      const tapBatch = taps.batch(drawnLife?.generation);
      const held = hand?.message();
      const light = flight ? undefined : flashlight?.shines();
      const ahead = daysOn(at);
      const stepDelta = lifePause.delta;
      const flood = flooding();
      const repair = cuts?.call;
      const fire = fires?.call;
      const unlit = power?.unlit(fixtures);
      const prevailing = prevailingWind(life.wind, options.climate, weatherMonth);
      const { year, dayOfYear } = cropCalendar;
      const pointed = lifeHover.pointerPoint ?? leash;
      if (pointer && pointed)
        cursorEffects.move(
          pointed,
          pointer,
          at,
          { w: drawnCell.width, h: drawnCell.height },
          cursorRipplesEnabled(),
        );
      const breeze =
        rollingGust(at) ??
        (pointer && cursorEffects.gust(at, metersPerCssPx(camera) * cssCell.width));
      const accepted =
        !lifePause.inspecting &&
        (options.stepPace === false ||
          stepDue(at, stepAskedAt, camera.zoom, host.tookMs?.() ?? 0, at - lastDraw)) &&
        host.request({
          at: lifePause.time,
          ...(itemInspection
            ? {
                inspection: {
                  id: hold?.still ?? inspected?.id ?? null,
                  ...(hold?.still !== undefined && { pressed: true as const }),
                  revision: inspectionRevision,
                  time: lifePause.time,
                  ...(ride && { followed: ride.id }),
                },
              }
            : {}),
          gust: {
            camera,
            size,
            cssCell: { w: cssCell.width, h: cssCell.height },
            time,
            wind,
            carried: { anchor: sky, offset: gustOffset },
          },
          step: {
            dt: stepDelta,
            zoom: camera.zoom,
            bounds: viewBounds(),
            wind: worldWind(time),
            weather: {
              rain: rainOnLife(),
              fog: fogLies(),
              falls: raining,
              rainfall: wetness?.rain ?? currentRain(),
              wetStreets: wetness?.wet ?? 0,
              river: nature.river,
              minutes: cityMinutes,
              season: season?.id ?? null,
              date: emojiDate,
              folkloreDate,
              ...(era === undefined && { today: worksDay, ...(ahead && { ahead }) }),
              sunAltitude: emojiSunAltitude,
              cover,
              windPreset: prevailing.strength,
              chill: !!windSeason(options.climate, weatherMonth)?.cool,
              sprouts: sprouting(nature),
              ...(stormsHere() && { storms: true as const }),
              ...(flood && { flood }),
              thunder: rollingIn(thundering()),
              bolt: isHere(thundering()),
              slopes: mountain?.talk([camera.lng, camera.lat]),
              mountainRain: riverTold(),
            },
            cellMeters: metersPerCssPx(camera) * cssCell.width,
            effectCellMeters: (metersPerCssPx(camera) * Math.min(cellDev().w, cellDev().h)) / dpr,
            ...(pointer
              ? {
                  pointer,
                  pointerRest: cursorEffects.rest(at),
                }
              : {}),
            ...(breeze && { gust: breeze }),
            ...(tapBatch && { taps: tapBatch }),
            ...(tapPointer.revision !== acceptedPointerRevision ? { tapPointer } : {}),
            ...((held ||
              showers.length > 0 ||
              light ||
              repair ||
              fire ||
              unlit?.length ||
              heard.length > 0) && {
              acts: {
                ...(held && { hold: held }),
                ...(showers.length > 0 && { showers }),
                ...(light && { light }),
                ...(repair && { repair }),
                ...(fire && { fire }),
                ...(unlit?.length && { unlit }),
                ...(heard.length > 0 && {
                  heard: heard.map(({ kind, lng, lat }) => ({ kind, lng, lat })),
                }),
              },
            }),
          },
          visible: [
            camera.zoom,
            activity,
            [camera.lng, camera.lat],
            {
              rain: rainOnLife(),
              wet: wetness?.wet ?? 0,
              sunAltitude: sun?.altitude ?? 0,
              // Real seconds, so a fixed hour still shows them on their way.
              field: {
                time: sharedTime(),
                wind: stillWind(prevailing).dir,
                minutes: cityMinutes,
                ...(dismissal !== null && { dismissal }),
                // In the past the farmland is not divided into farms (`fields`).
                kites: kiteDay(
                  prevailing.strength,
                  crop && (inPast() ? crop.stage : { year, dayOfYear }),
                ),
              },
            },
            viewBounds(),
            knobs.crowd,
            knobs.maxAgents,
          ],
        });
      if (accepted) {
        stepAskedAt = at;
        // Zero-time requests do not visit flock pointer logic; retain activity for the next step.
        if (stepDelta > 0) acceptedPointerRevision = tapPointer.revision;
        lifePause.accept();
        taps.accepted(tapBatch);
        heard = [];
      }
      easeLife();
      drawnLife = posed().view;
      // Only in a wind that breaks them.
      const broken =
        wind.strength > 1 && drawnLife
          ? breaking?.touches(drawnLife.agents, { zoom: camera.zoom, wind })
          : undefined;
      if (broken?.length) touches!.add(broken, at);
      // What is no agent doesn't wait for them.
      const latest = lifeView();
      for (const { tap, action, reply, went, note } of taps.consume(
        latest?.tapReceipts,
        latest?.generation,
      )) {
        const [lng, lat] = tap.at;
        if (action === 'folklore') {
          const figure = latest?.folklore?.sprites.find((f) => f.id === tap.folklore)?.kind;
          if (figure) emit('interact', { kind: action, figure, lng, lat });
        } else if (note?.agent) {
          const { agent } = note;
          emit('interact', {
            kind: 'agent',
            agent,
            ...(reply && { reply }),
            lng: agent.lng,
            lat: agent.lat,
          });
        } else if (!action) note?.otherwise?.();
        else if (action === 'signal') {
          const [lng, lat] = note?.at ?? tap.at;
          emit('interact', { kind: action, went: went ?? 'changed', lng, lat });
          if (went === 'broke') touches!.add([touch!.sparks([lng, lat], touch!.chances())], at);
        } else if (action !== 'agent') emit('interact', { kind: action, lng, lat });
        if (action === 'firework') {
          const requests = (requestedFireworks ??= []);
          if (requests.length < 4)
            requests.push({
              id: tap.id,
              at: tap.at,
              zoom: camera.zoom,
              time,
            });
        }
        if (action === 'candle' && tap.candle)
          candleFlare = new CandleFlare({ at: tap.candle.at, seed: tap.candle.seed ?? 0 }, time);
        if (action === 'carnival') {
          if (tap.carnival?.record) {
            (carnivalBoosts ??= new CarnivalBoosts()).request(tap.carnival.record, time);
            continue;
          }
          for (const fixture of fixtures) {
            if (
              fixture.kind === 'season-installation' &&
              fixture.record.kind === 'carnival' &&
              carnivalKey(fixture.record) === tap.carnival?.key
            ) {
              (carnivalBoosts ??= new CarnivalBoosts()).request(fixture.record, time);
              break;
            }
          }
        }
      }
      const { signalOffsets, signalClock = 0 } = drawnLife ?? {};
      if (lights && signalOffsets) {
        const now = [fixtures, signalOffsets, signalClock, viewBounds()] as const;
        for (const [lng, lat] of lights.mended(...now))
          emit('interact', { kind: 'signal', went: 'mended', lng, lat });
        // From further off the lights aren't drawn.
        if (camera.zoom >= touch!.TOUCH_ZOOM) touches!.add(lights.crackles(...now), at);
      }
      if (inspected && drawnLife?.generation !== inspected.generation) lifeHover.clear();
      if (hold && drawnLife?.generation !== holdGeneration) dropHold();
      // The hand hears of it at once too: the picture may have them a little later (Hand.look).
      hand?.answer(latest?.hold);
      agents = drawnLife?.agents ?? [];
      eased = posed().agents;
      // Whoever is in the hand is drawn by itself, and leaves no light or shadow behind.
      const inHand = carried?.id;
      const hidden = eased.findIndex(({ inspectionId }) => inspectionId === inHand);
      leftOut = inHand === undefined || hidden < 0 ? Infinity : hidden;
      if (leftOut < Infinity) {
        const others = ({ inspectionId }: VisibleAgent) => inspectionId !== inHand;
        agents = agents.filter(others);
        eased = eased.filter(others);
      }
      // So are those who turn off to their houses in the evening, and they are drawn on their way there.
      let homeward: VisibleAgent[] = [];
      if (homes && !inPast()) {
        const click = ([lng, lat]: readonly [number, number], id: number) =>
          emit('cue', { kind: 'lampswitch', id, lng, lat });
        lightsOut ??= new touch!.LightsOut(showBubble, click, feelAt);
        lightsOut.update({
          now: at / 1000,
          bounds: viewBounds(),
          switched: homes.switched,
          swarms: wildlife?.lampSwarms ?? [],
          televisions: homes.televisions,
          dark: isDark,
        });
        homecoming ??= new touch!.Homecoming(showBubble, click);
        homeward = homecoming.update(eased, {
          now: at,
          zoom: camera.zoom,
          bounds: viewBounds(),
          tiles: lifeInputs,
          homes,
          drawn: roadLayers?.tiles ?? [],
          busy: [inspected?.id, hold?.still, inHand, ride?.id],
          dark: isDark,
        });
        agents = homecoming.others(agents, true);
        eased = homecoming.others(eased);
      }
      // Whoever comes to their door and the wild animals are in no answer: the cells take them on with
      // the next one, or once one of them comes or goes.
      const answered = agents;
      let joined = eased;
      if (outageCrowd || currentOutage()) joined = inOutage(joined, at);
      if (homeward.length) joined = [...joined, ...homeward];
      if (drawnLife) joined = withWildlife(joined, pointer, wind);
      if (joined !== eased) {
        eased = joined;
        agents =
          packedFor === answered && touch!.sameOrder(eased, joinedCells)
            ? joinedCells
            : touch!.asAnswered(eased, answered);
      }
      packedFor = answered;
      joinedCells = agents;
      // Now and then someone with wet feet says so, for as long as it rains on them as well.
      if (emojiEnabled && camera.zoom >= EMOJI_ZOOM && (wetness?.rain ?? 0) > RUNOFF.rain[0]) {
        const wet = waterInReach()?.remark(eased, viewBounds(), at);
        if (wet) feelAt([wet.lng, wet.lat], ['rained'], 2, 1);
      }
      // They are nobody's to the simulation: only what is drawn has them, and the cells for clicks.
      if (chickens && camera.zoom >= touch!.CHICKEN_ZOOM) {
        eased = chickens.join(eased, {
          now: at,
          time: now().getTime() / 1000,
          bounds: viewBounds(),
          tiles: lifeInputs,
          daylight,
          rain: rainOnLife(),
          wet: wetness?.wet ?? 0,
          crowd: knobs.crowd,
        });
        agents = chickens.pack(agents);
      }
      folklorePacket = latest?.folklore ?? EMPTY_FOLKLORE;
      folkloreQuads = folkloreLayout(folklorePacket, view());
      reportFolklore(folkloreQuads.length > 0);
      reportProcession();
    } else {
      clearTaps();
      clearFolklore();
      glide?.clear();
      if (!lifeShown) return;
    }
    // Nothing out, and the texture already empty: nothing to upload.
    const acceptedCrowd = lifeActive() ? drawnLife?.throngRun : undefined;
    const crowdEvent = acceptedCrowd && processions.find((p) => p.id === acceptedCrowd.id);
    if (eased.length === 0 && !crowdEvent && !lifeShown) {
      agentsDrawn = 0;
      lifeAgents = packedAgents = [];
      return;
    }
    const trackSpeech =
      (options.dialogue && speechEnabled && !inPast() && camera.zoom >= SPEECH_ZOOM) ||
      (emojiEnabled && !inPast() && camera.zoom >= EMOJI_ZOOM);
    if (trackSpeech && speechSpeakers.members.length !== targets.cols * targets.rows)
      speechSpeakers.members = new Uint8Array(targets.cols * targets.rows);
    const guardLife = drawnLife;
    if (crowdEvent && !crowdPool && options.crowdWorkers !== false && typeof Worker !== 'undefined')
      crowdPool = createThrongPool(() => {
        drawDirty = true;
      });
    agentsDrawn = lifePass(
      gl,
      targets,
      themeRes,
      theme,
      view(),
      placement,
      agents,
      knobs.shadows ? sun : null,
      profiler,
      drawnLife?.cellGuard(placement.toCell),
      drawnLife,
      trackSpeech ? speechSpeakers : undefined,
      crowdEvent && acceptedCrowd
        ? {
            event: crowdEvent,
            progress: acceptedCrowd.progress,
            quality: knobs.throng,
            guardFor: guardLife && ((toCell) => guardLife.cellGuard(toCell, true)),
            pool: crowdPool,
            bounds: coreCells(grid, cellDev(), view()),
          }
        : undefined,
      // Where the water's own part draws them they are not in the cells (river/).
      knobs.waterDetail &&
        !watered()?.lit({
          view: view(),
          weather: { waterFeatures: !programs?.lite },
          focused: isFocused(focus),
        }),
    );
    lifeShown = agents.length > 0 || !!crowdEvent;
    lifeAgents = eased;
    packedAgents = agents;
  };
  const reportCues = (kind: 'speech' | 'emoji', now: number) => {
    const controller = kind === 'speech' ? speech : emoji;
    const raster = targets && lifeRaster(targets);
    if (
      !raster ||
      programs?.boot ||
      (kind === 'speech' ? !speechEnabled || !options.dialogue : !emojiEnabled) ||
      inPast() ||
      // Nobody of today speaks over a story.
      playbill.story ||
      now - Math.max(lastInput, rideMovedAt) < CUES_REST_MS ||
      !lifeActive() ||
      !watch.watched() ||
      camera.zoom < (kind === 'speech' ? SPEECH_ZOOM : EMOJI_ZOOM) ||
      !targets ||
      !placement ||
      !lifeAgents.length ||
      speechSpeakers.members.length !== raster.owners.length
    ) {
      controller.clear();
      return;
    }
    const cell = cellDev(),
      label = themeRes!.label.cellDev;
    // The raster belongs to the last drawn camera, even while a newer one waits to draw.
    const shown = drawnCamera ?? camera;
    controller.update(
      {
        targets,
        dpr,
        agents: lifeAgents,
        packed: packedAgents,
        owners: raster.owners,
        speakers: speechSpeakers,
        life: raster.life,
        geometry: `${targetsGeneration}/${speechGeometry}/${shown.lng}/${shown.lat}/${shown.zoom}`,
        grid: { shiftX: grid.shiftX, shiftY: grid.shiftY, cellWidth: cell.w, cellHeight: cell.h },
        toCell: placement.toCell,
        carried: carried?.id,
        size: cssSize(),
        hidden: tiltRead?.hidden,
        labelsCover: (point) =>
          labelCovers(
            targets!,
            ...cellAt(point, dpr, {
              shiftX: labelGrid.shiftX,
              shiftY: labelGrid.shiftY,
              cellWidth: label.w,
              cellHeight: label.h,
            }),
          ),
      },
      now,
    );
  };

  /**
   * Whoever comes to a window has a bubble of their own, which stays over the window. So has whoever
   * the camera moves with, once clicked: all other bubbles rest until it stands still.
   */
  const reportTouchMoods = () => {
    const riding = performance.now() - rideMovedAt < CUES_REST_MS && ride?.find(lifeAgents)?.agent;
    const along = riding && riding.emoji?.poke ? riding : undefined;
    const over = [...touching, ...(sights?.touches ?? [])].filter(({ bubble }) => bubble);
    if (!over.length && !along && !touchMoods.length) return;
    const next: EmojiInView[] = [];
    const add = (
      cue: EmojiCue,
      at: readonly [number, number],
      { up = 1, sign, high: raised }: { up?: number; sign?: boolean; high?: number } = {},
    ) => {
      const [x, y] = onScreen(at, raised);
      const high = up * asciiBox(camera.zoom, 1)[1];
      // What a sign stands over is to be seen, whichever side of it there is room.
      const under = sign && { under: Math.round(2 * high) };
      next.push({ ...cue, point: [Math.round(x), Math.round(y - high)], ...under });
    };
    const near = camera.zoom >= EMOJI_ZOOM,
      signs = camera.zoom >= SIGN_ZOOM;
    if (emojiEnabled && !inPast() && drawnCamera) {
      for (const { id, at, age, bubble, high } of over) {
        const { subject = 'person', mood, from, to, up, sign, afar, wordless, says } = bubble!;
        if (age < from || age >= to || !(near || afar || (sign && signs))) continue;
        // From farther out only the emoji can be read.
        const line = near && says && moments.dialogue?.find((of) => of.profile === says);
        const words = line ? { says: line.id } : (wordless || says) && { wordless: true as const };
        add({ id: `touch/${id}`, subject, mood, ...words }, at, { up, sign, high });
      }
      if (along && near) add(moodOf(along, along.emoji!), [along.lng, along.lat]);
    }
    const same = (a: EmojiInView, b: EmojiInView | undefined) =>
      a.id === b?.id && a.mood === b.mood && a.point.join() === b.point.join();
    if (next.length === touchMoods.length && next.every((cue, i) => same(cue, touchMoods[i])))
      return;
    touchMoods = next;
    tellMoods();
  };
  /** What the people of events and seasons say and feel, each over their place. */
  const reportFestiveBubbles = (now: number) => {
    const shows =
      festive?.busy &&
      drawnCamera &&
      watch.watched() &&
      camera.zoom >= SPEECH_ZOOM &&
      now - Math.max(lastInput, rideMovedAt) >= CUES_REST_MS;
    const told = shows ? festive!.bubbles(moments.dialogue) : [];
    if (!told.length && !festiveSaid.length && !festiveMoods.length) return;
    const up = asciiBox(camera.zoom, 1)[1];
    const [saying, feeling]: [SpeechInView[], EmojiInView[]] = [[], []];
    for (const bubble of told) {
      const [x, y] = onScreen(bubble.at);
      const over = { id: `festive/${bubble.id}`, point: [Math.round(x), Math.round(y - up)] as [number, number] }; // prettier-ignore
      if ('mood' in bubble) {
        if (emojiEnabled) feeling.push({ ...over, subject: 'person', mood: bubble.mood });
      } else if (speechEnabled) saying.push({ ...over, exchangeId: bubble.exchangeId, line: 0 });
    }
    if (JSON.stringify(saying) !== JSON.stringify(festiveSaid)) {
      festiveSaid = saying;
      emit('speechchange', [...said, ...festiveSaid]);
    }
    if (JSON.stringify(feeling) !== JSON.stringify(festiveMoods)) {
      festiveMoods = feeling;
      tellMoods();
    }
  };

  // Streetlights (life/lights.ts): the lamps of the tiles on screen, lit from dusk. They are
  // lighting, like windows, so they show with the life layer off and with reduced motion too.
  let lamps: VisibleLamp[] = [];
  let festiveLamps: VisibleLamp[] = [];
  let festiveLightVersion = 0;
  /** The season's rides, and its candles on the graves, of which the rain puts some out. */
  let rideLamps: readonly VisibleLamp[] = [];
  let graveLamps: readonly VisibleLamp[] = [];
  /** How hard it rains on them and on whoever visits them, in steps, so that little is worked out anew. */
  let soaking = 0;
  const lightFestive = () => {
    festiveLamps = [...rideLamps, ...burningIn(graveLamps, soaking)];
    festiveLightVersion++;
  };
  const soak = () => {
    const now = Math.round((wetness?.rain ?? 0) * 8) / 8;
    if (now === soaking) return;
    soaking = now;
    activity = rainedOn(fairActivity, soaking);
    if (graveLamps.length) lightFestive();
  };
  /** The shops on screen, each with its own hours, and which of them are open (by index). */
  let shops: { lamp: VisibleLamp; hours: ShopHours }[] = [];
  let shopsKey = '';
  /** The city's local time, minutes past midnight (`updateSun`), for shops' hours. */
  let cityMinutes = 12 * 60;
  /** The city's last midnight in shared seconds, while the map shows the hour that it is there. */
  let midnight: number | undefined;
  let cityWeekday = 0;
  let dismissal: number | null = null;
  /**
   * The lamps lit now (street and flood lamps, and the open shops) and which shops are open, as
   * a key; worked out again only when the lamps or the city's minute change.
   */
  let lit = {
    lamps,
    shops,
    festiveLamps,
    minutes: NaN,
    switches: '',
    all: [] as readonly VisibleLamp[],
    key: '',
  };
  const litNow = () => {
    // The past has none to switch.
    const mains = inPast() ? undefined : power;
    const switches = `${mains?.version}/${wave?.version}`;
    if (
      lit.lamps !== lamps ||
      lit.shops !== shops ||
      lit.minutes !== cityMinutes ||
      lit.switches !== switches ||
      lit.festiveLamps !== festiveLamps
    ) {
      const open = shops.map((s) => shopOpen(s.hours, cityMinutes));
      const all = [
        ...(wave?.lit(lamps) ?? lamps),
        ...festiveLamps,
        ...shops.filter((_, i) => open[i]).map((s) => s.lamp),
      ];
      lit = {
        lamps,
        shops,
        minutes: cityMinutes,
        switches,
        festiveLamps,
        all: mains?.lit(all) ?? all,
        key:
          open.map((o) => (o ? '1' : '0')).join('') + `/festive:${festiveLightVersion}/${switches}`,
      };
    }
    return lit;
  };
  /** Whether the light texture holds lamps (so it is cleared once when they go). */
  let lampsShown = false;
  const lampShow = () => bandVisibility(STREETLIGHT.zoom, camera.zoom);
  /** Each loaded tile's shops and lamps, placed once (by its life data, dropped with it). */
  const tileLights = new WeakMap<
    LoadedTile['life'],
    { shops: { lamp: VisibleLamp; hours: ShopHours }[]; lamps: VisibleLamp[] }
  >();
  const lightsOf = (tile: TileId, life: LoadedTile['life']) => {
    const cached = tileLights.get(life);
    if (cached) return cached;
    const tileShops: { lamp: VisibleLamp; hours: ShopHours }[] = [];
    const tileLamps: VisibleLamp[] = [];
    // Shops and markets: lit while open, each by its own hours (shared rhythm.ts shopHours).
    const shopsHere = life.shops;
    for (let i = 0; shopsHere && i < shopsHere.length; i += SHOP_STRIDE) {
      const x = shopsHere[i]!;
      const y = shopsHere[i + 1]!;
      const perMeter = 1 / metersPerUnit(tile);
      const reach = Math.min(shopsHere[i + 2]!, SHOP.maxRadius * perMeter) + SHOP.spill * perMeter;
      const at = tileToLngLat(tile, { x, y });
      const seed = placeSeed((tile.x * EXTENT + x) / perMeter, (tile.y * EXTENT + y) / perMeter);
      tileShops.push({
        lamp: {
          lng: at[0],
          lat: at[1],
          center: at,
          pool: at,
          east: tileToLngLat(tile, { x: x + reach, y }),
          north: tileToLngLat(tile, { x, y: y - reach }),
          state: LampState.shop,
          seed: seed & 31,
        },
        hours: shopHours(seed, options.cityLife, shopsHere[i + 3] === 1),
      });
    }
    // Floodlit landmarks: a wash of light over each footprint, and a little past it.
    const floods = life.floods;
    for (let i = 0; floods && i < floods.length; i += FLOOD_STRIDE) {
      const x = floods[i]!;
      const y = floods[i + 1]!;
      const perMeter = 1 / metersPerUnit(tile);
      const reach = Math.min(floods[i + 2]!, FLOOD.maxRadius * perMeter) + FLOOD.spill * perMeter;
      const at = tileToLngLat(tile, { x, y });
      tileLamps.push({
        lng: at[0],
        lat: at[1],
        center: at,
        pool: at,
        east: tileToLngLat(tile, { x: x + reach, y }),
        north: tileToLngLat(tile, { x, y: y - reach }),
        state: LampState.flood,
        seed: 0,
      });
    }
    const found = life.lamps;
    for (let i = 0; i < found.length; i += LAMP_STRIDE) {
      const lone = LAMP_STYLES[life.lampStyles?.[i / LAMP_STRIDE] ?? 0] === 'bulb';
      const radius = (lone ? LONE_LAMP : STREETLIGHT).radius / metersPerUnit(tile);
      const [lng, lat] = tileToLngLat(tile, { x: found[i]!, y: found[i + 1]! });
      // The pool, centered out over the road.
      const x = found[i + 4]!;
      const y = found[i + 5]!;
      tileLamps.push({
        lng,
        lat,
        center: tileToLngLat(tile, { x: found[i + 6]!, y: found[i + 7]! }),
        pool: tileToLngLat(tile, { x, y }),
        east: tileToLngLat(tile, { x: x + radius, y }),
        north: tileToLngLat(tile, { x, y: y - radius }),
        state: found[i + 2]! as LampStateValue,
        // The other bits of one that works are its tint (lights.ts `lampTint`).
        seed: found[i + 2] || lone ? found[i + 3]! : found[i + 3]! & 7,
        street: life.lampStreets?.[i / LAMP_STRIDE],
        ...(lone && { level: LONE_LAMP.strength }),
      });
    }
    const placed = { shops: tileShops, lamps: tileLamps };
    tileLights.set(life, placed);
    return placed;
  };
  /** The tiles' lamp inputs as last gathered, so an unchanged set keeps its arrays. */
  let lampInputs: readonly LoadedTile['life'][] | undefined;
  const syncLamps = (tiles: readonly TileId[]) => {
    const shown = lampShow() > 0;
    const inputs: LoadedTile['life'][] = [];
    if (shown)
      for (const tile of tiles) {
        if (tile.z < LIFE_TILE_MIN_ZOOM) continue;
        const loaded = tileCache.get(tile);
        if (loaded) inputs.push(loaded.life);
      }
    if (lampInputs && sameReferenceMembers(inputs, lampInputs)) return;
    lampInputs = inputs;
    lamps = [];
    shops = [];
    shopsKey = '';
    if (!shown) return;
    for (const tile of tiles) {
      if (tile.z < LIFE_TILE_MIN_ZOOM) continue;
      const loaded = tileCache.get(tile);
      if (!loaded) continue;
      const placed = lightsOf(tile, loaded.life);
      for (const shop of placed.shops) shops.push(shop);
      for (const lamp of placed.lamps) lamps.push(lamp);
    }
  };
  let fixtures: StreetFixture[] = [];
  const fixtureTiles = new WeakMap<LoadedTile['life'], LegacyStreetFixture[]>();
  const palayTiles = new WeakMap<LoadedTile['life'], PalayFixture[]>();
  /** The strips where palay can dry among the fixtures, and how it lies there now. */
  let palayStrips: PalayFixture[] = [];
  let fixturesKey = '';
  const cachedUtilities = createUtilityFixtureCache();
  const cachedSeasonal = createSeasonalFixtureCache();
  let fixtureSeason = season;
  let fixtureInputs: readonly LoadedTile[] = [];
  let hadUtilities = false;
  let fixtureDisplaysShown = false;
  let fixtureBuntingShown = false;
  let fixtureCandlesShown = false;
  let fireworkSites = NO_FIREWORK_SITES;
  let residentialInputs: readonly Float64Array[] = [];
  const syncResidentialSites = (tiles: readonly TileId[]) => {
    const active = !!season?.fireworks && camera.zoom < FIREWORKS.hideZoom;
    const groups = tileCache.residentialSitesFor(camera, cssSize(), active, tiles);
    if (!active) {
      residentialInputs = [];
      fireworkSites = NO_FIREWORK_SITES;
      return;
    }
    const inputs = groups.map((group) => group.sites);
    if (sameReferenceMembers(inputs, residentialInputs)) return;
    residentialInputs = inputs;
    fireworkSites = residentialFireworkSites(groups, FIREWORKS.referenceZoom);
  };
  const syncFixtures = (tiles: readonly TileId[]) => {
    if (camera.zoom < 15) {
      fixtures = [];
      palayStrips = [];
      if (rideLamps.length || graveLamps.length) {
        rideLamps = graveLamps = [];
        lightFestive();
      }
      fixtureInputs = [];
      hadUtilities = false;
      cachedSeasonal([], undefined, 0);
      return;
    }
    const inputs = tiles
      .filter((tile) => tile.z >= LIFE_TILE_MIN_ZOOM)
      .map((tile) => tileCache.get(tile))
      .filter((t): t is LoadedTile => !!t);
    const showUtilities =
      options.utilities?.derive === true && bandVisibility(UTILITY_ZOOM, camera.zoom) > 0;
    const displaysShown = camera.zoom >= 18;
    const buntingShown = bandVisibility(SEASON_ZOOM.bunting, camera.zoom) > 0;
    const candlesShown =
      !!season?.candles && bandVisibility(SEASON_ZOOM.installations, camera.zoom) > 0;
    if (
      displaysShown === fixtureDisplaysShown &&
      buntingShown === fixtureBuntingShown &&
      candlesShown === fixtureCandlesShown &&
      showUtilities === hadUtilities &&
      season === fixtureSeason &&
      sameReferenceMembers(inputs, fixtureInputs)
    )
      return;
    fixtureDisplaysShown = displaysShown;
    fixtureBuntingShown = buntingShown;
    fixtureCandlesShown = candlesShown;
    fixtureSeason = season;
    fixtureInputs = inputs;
    hadUtilities = showUtilities;
    fixtures = [];
    palayStrips = [];
    const seasonalGroups: SeasonalTile[] = [];
    for (const tile of tiles) {
      if (tile.z < LIFE_TILE_MIN_ZOOM) continue;
      const loaded = tileCache.get(tile);
      if (!loaded) continue;
      let found = fixtureTiles.get(loaded.life);
      if (!found) {
        found = tileFixtures(tile, loaded.life);
        fixtureTiles.set(loaded.life, found);
      }
      fixtures.push(...found);
      if (loaded.life.drying) {
        let strips = palayTiles.get(loaded.life);
        if (!strips) palayTiles.set(loaded.life, (strips = palayFixtures(tile, loaded.life)));
        palayStrips.push(...strips);
      }
      seasonalGroups.push({
        tile,
        life: loaded.life,
        fixtures: found,
        ...(loaded.utilities ? { utilities: loaded.utilities } : {}),
        ...(loaded.seasonal ? { seasonal: loaded.seasonal } : {}),
      });
    }
    const utilityGroups = showUtilities
      ? inputs.flatMap((t) => (t.utilities ? [t.utilities] : []))
      : [];
    fixtures.push(...palayStrips);
    fixtures.push(...cachedUtilities(utilityGroups));
    const ornaments = cachedSeasonal(
      seasonalGroups,
      season,
      (options.bounds[1] + options.bounds[3]) / 2,
      buntingShown,
      candlesShown,
    );
    fixtures.push(...ornaments);
    rideLamps = installationLamps(
      fixtures.filter((f): f is InstallationFixture => f.kind === 'season-installation'),
      camera.zoom,
    );
    graveLamps = season?.candles ? candleLamps(ornaments, camera.zoom) : [];
    lightFestive();
  };
  /** The palay along the roads: Life off and the past take it away, reduced motion doesn't. */
  const palayState = () =>
    life.enabled && !inPast() && activity.harvest?.drying ? activity.harvest : undefined;
  /** How each strip lies in this frame, before the ground and the people at it are drawn. */
  const gatherPalay = () => {
    const harvest = palayState();
    const hours = options.climate?.crops?.rice?.harvest?.dryingHours;
    fields?.gathering.update(
      palayStrips,
      harvest &&
        hours && {
          drying: harvest.drying,
          time: lifeActive() ? sharedTime() : undefined,
          weather:
            stormy || RAINS[life.rain as RainKind]
              ? 'storm'
              : life.rain === 'live' && life.wind === 'live'
                ? 'live'
                : 'dry',
          showers: downpours?.showers ?? [],
          out: harvest.spread,
          hours,
          midnight,
          bursts: showers,
        },
    );
  };
  /** The streetlights with those marked that aren't on yet (power/wave.ts). */
  const wokenFixtures = () => wave?.fixtures(fixtures) ?? fixtures;
  /** The street hardware as it is drawn, with what stands dark marked so (power.ts). */
  const shownFixtures = () =>
    inPast() || !power ? wokenFixtures() : power.fixtures(wokenFixtures());
  const drawFixtures = (cellsDrawn: boolean) => {
    if (!targets || !themeRes || !placement) return;
    const visible = fixturePass(
      gl,
      targets,
      themeRes,
      view(),
      placement,
      shownFixtures(),
      drawnLife?.signalClock ?? 0,
      cellsDrawn,
      signalShifts(),
      palayState() && palayStateOf(palayStrips),
    );
    const key = `${visible.palay ?? false} ${visible.streetlights} ${visible.trafficSignals} ${visible.pedestrianSignals ?? false} ${visible.utilities} ${visible.seasonal?.lanterns ?? false} ${visible.seasonal?.bunting ?? false} ${visible.seasonal?.installations ?? false} ${visible.seasonal?.candles ?? false}`;
    if (key !== fixturesKey) {
      fixturesKey = key;
      // The pass goes on writing into its own, where whoever listens would see no change.
      const { seasonal } = visible;
      emit('fixtureschange', { ...visible, ...(seasonal && { seasonal: { ...seasonal } }) });
    }
  };
  /** Whether the light texture holds headlight beams (so they are cleared once they go). */
  let beamsShown = false;
  /**
   * Put the lamps on the grid when it moves or they come on, and the moving vehicles' headlight
   * beams every frame they are out; clear them once they go. Tells the legend when the lamps
   * come on or go (`lightschange`).
   */
  const drawLights = (cellsDrawn: boolean) => {
    if (!targets || !placement) return;
    // Lit from dusk (shaders/glyph.ts `lamps()`).
    const on = lampShow() > 0 && lampsDay() < 0.75;
    const outage = on ? currentOutage() : undefined;
    // In a brownout candles, flashlights and an enforcer's wand are all there is to see by, and the
    // crew's light turns.
    const beams =
      on &&
      lifeAgents.length > 0 &&
      (knobs.beams ||
        !!outageCrowd?.lights ||
        !!outage?.beacon ||
        lifeAgents.some(({ wand }) => wand));
    // A house that burns lights the street, whether there is power or not.
    const fire = on ? fires?.light : undefined;
    shining = fire && firelight!.breathing(fire, lifePause.time);
    const changed = on !== lampsShown;
    // A shop opening or closing packs the lamps again, and so does a lamp going on or off.
    const key = on ? litNow().key : '';
    const shopsChanged = key !== shopsKey;
    shopsKey = key;
    if (!changed && !shopsChanged && !(on && cellsDrawn) && !beams && !fire && !beamsShown) {
      effectClockPass(gl, targets);
      return;
    }
    lightPass(
      gl,
      targets,
      view(),
      placement,
      on ? litNow().all : [],
      beams ? lifeAgents : [],
      changed || shopsChanged || cellsDrawn,
      fire || outage
        ? (texels, cells) => {
            if (shining) firelight!.packFire(texels, cells, shining);
            if (outage) power!.mark(texels, cells);
          }
        : undefined,
      knobs.beams,
      packedAgents,
    );
    lampsShown = on;
    beamsShown = beams || !!fire;
    if (changed) emit('lightschange', on);
  };

  // The time of day the map is lit for (life/sun.ts) and how much traffic is out
  // (life/config.ts), worked out again every `SUN_MS`.
  let daylight = 1;
  /** How much of it the streetlights and headlights go by: less under a storm (life/lamp-day.ts). */
  let lampDay = 1;
  /** The same while the last streets still go off (power/wave.ts). */
  const lampsDay = () => wave?.day(lampDay) ?? lampDay;
  /** Whether the flashlight has half its strength or more by now. */
  const nightCame = () => daylight < 0.35;
  /** How much moonlight falls (life/moon.ts), 0–1. */
  let moon = 0;
  let cover = 0;
  let mist = 0;
  /** The fields' fog, and how much there was when it last had the map drawn anew. */
  let fog = 0;
  let fogDrawn = 0;
  /** Where it lies on the streets now, for the drivers and their headlights: as thick as it is drawn. */
  const fogLies = (): FogLies | undefined =>
    knobs.clouds && fog > 0
      ? { amount: fog, point: sky.point, meters: sky.meters, offset: fogOffset() }
      : undefined;
  let activity: Activity = activityLevels(1);
  /** The same without the rain, which keeps some of a season's visitors at home. */
  let fairActivity = activity;
  /** The sun the map's shadows fall from (none at night). */
  let sun: Sun | null = null;
  /** Where it is, day or night. */
  let sunAt: Sun | undefined;
  // Real-city crop state is the source for later field-agent behaviour.
  let crop: CropNow | undefined;
  let stormy = false;
  /** When the storm began, shared seconds: with everybody home the work in the fields stays as it is. */
  let stormSince: number | undefined;
  let cropCalendar: Calendar = { crops: options.climate?.crops, year: 2000, dayOfYear: 0 };
  const cropPreview = options.cropDate === undefined ? undefined : cropDate(options.cropDate);
  let cropPass: CropPass | null = null;
  /** The trees, grass and rivers as they are shown; and where they are going, since when. */
  let nature: YearNow = EVERGREEN;
  /** How high the rivers stand in the cells, and whether those are to be drawn again for them. */
  let cellRiver = 0;
  let riverDirty = false;
  /**
   * And where they came to rest last, in steps: those who keep to their edges go by that. It is what
   * the month makes of them, `monthRiver`: they ride out the few minutes that rain from the mountain
   * is on its way through, rather than be found anew.
   */
  let restRiver = 0;
  let monthRiver = 0;
  let turning: { from: YearNow; to: YearNow; at: number } | undefined;
  /** The same for the street works, in days ahead of today. */
  let leap = { from: 0, to: 0, at: -Infinity };
  /** The day they count from: the real one, as no season moves them, or that of the event that is played. */
  let worksDay = cityDay;
  let natureSet = false;
  /** Show the year so; `arrived` where it stays, and is not on its way. */
  const showNature = (next: YearNow, arrived: boolean) => {
    nature = next;
    if (arrived) restRiver = Math.round(monthRiver / RIVER_STEP) * RIVER_STEP;
    // The rivers' banks are in the cells, which follow in steps and where there are any.
    const { region = [], tiles = [] } = roadLayers ?? {};
    if (
      Math.abs(next.river - cellRiver) > (arrived ? 0 : RIVER_STEP) &&
      [...region, ...tiles].some(({ mesh }) => mesh.banks)
    )
      riverDirty = true;
    // So are the crowns that hide whoever is under them.
    drawDirty = cursorCrownDirty = true;
  };
  /** How far on its way to a month something is that set out `since` then, 0–1. */
  const onTheWay = (since: number, at: number) => {
    const t = Math.min(1, (at - since) / YEAR_MS);
    return t * t * (3 - 2 * t);
  };
  const daysOn = (at: number) =>
    Math.round(leap.from + (leap.to - leap.from) * onTheWay(leap.at, at));
  const turnNature = (next: YearNow, at: number) => {
    const first = !natureSet;
    natureSet = true;
    if (sameYear(next, turning?.to ?? nature)) return;
    // Rain on the mountain moves the rivers so little at a time that it needs no easing.
    const { river, rush = 0 } = nature;
    const come = Math.abs((next.rush ?? 0) - rush);
    const risen =
      !turning &&
      come > 0 &&
      come <= 1.5 * RIVER_STEP &&
      sameYear({ ...next, river, rush }, nature);
    if (first || reducedMotion || risen) {
      turning = undefined;
      showNature(next, true);
    } else turning = { from: nature, to: next, at };
  };
  const advanceNature = (at: number) => {
    if (!turning) return;
    const t = Math.min(1, (at - turning.at) / YEAR_MS);
    if (t < 1) showNature(betweenYears(turning.from, turning.to, onTheWay(turning.at, at)), false);
    else showNature(turning.to, true);
    // The fields change halfway (`updateSun`).
    if (t >= 0.5 && lastSun < turning.at + YEAR_MS / 2) lastSun = -Infinity;
    if (t === 1) turning = undefined;
  };
  let lastSun = -Infinity;
  /** An event on the river needs it as it always is: until it is over it rains on no mountain. */
  const onRiver = () => eventRun().route?.kind === 'fluvial';
  const canRainOnMountain = (): boolean =>
    !!mountain?.rains && !reducedMotion && !playbill.story && !onRiver();
  let couldRain = false;
  /** Lets it rain on the mountain, or stops it, and returns how far the river has risen from it, 0–1. */
  const rainOverMountain = (storm: number | undefined, told: boolean): number => {
    if (!mountain) return 0;
    const was = mountain.pour.now;
    // Like the showers it comes by itself on a live wind, by the real clock, and more often in the
    // wet months; and the more clouds an hour of the day brings, the more often then.
    const chance = (at: Date) => showerChanceAt(at) * mountain!.shareAt(cityTime(at, zone));
    const seconds = sharedTime();
    const dry = told || !canRainOnMountain();
    const { now: comes, rise } = mountain.rain(
      dry
        ? undefined
        : {
            seconds,
            storm,
            seed: sky.seed,
            chance: life.wind === 'live' ? chance : undefined,
          },
    );
    if (dry) mud?.settle();
    // Nothing else may move on the map while it creeps down the rivers.
    else if (mud?.follow(mountain.falls, seconds)) drawDirty = true;
    const can = canRainOnMountain();
    if (comes !== was || can !== couldRain) emit('mountainrainchange', comes ?? null);
    couldRain = can;
    return rise;
  };
  /** What people say of that rain: a river that has only begun to sink still stands high to them. */
  const riverTold = (): MountainRain | undefined => {
    const { now, rise } = mountain?.pour ?? {};
    return now === 'sinking' && rise! > 0.35 ? 'high' : now;
  };
  /** The event last started with `playProcession`, until stopped (its run may still be pending). */
  let played: string | undefined;
  const updateSeason = () => {
    const next = resolveCurrentSeason(eventRun().run);
    if (next === season) return;
    clearTaps();
    carnivalBoosts = undefined;
    candleFlare = undefined;
    if (programs?.fireworks) clearRequestedFireworks(programs.fireworks.display);
    clearFolklore();
    lifeHover.clear();
    power?.end();
    season = next;
    source.setFireworksActive(!!season?.fireworks && camera.zoom < FIREWORKS.hideZoom);
    seasonSnapshot = seasonState();
    host.invalidateFrame();
    lifeAgents = [];
    cellDirty = true;
    cellsFor = null;
    emit('seasonchange', seasonSnapshot);
  };
  /** A replay belongs to its season, and shows it: whoever picks another one ends it. */
  const endOtherReplay = () => {
    const run = lifeView()?.procession;
    const replayed = processions.find((p) => p.id === (run && !run.live ? run.id : played));
    if (!replayed?.season || replayed.season === resolveCurrentSeason()?.id) return;
    played = undefined;
    host.stop();
    reportProcession();
  };
  let liveOccurrence: string | undefined;
  /** What the clock of the day on the map shows, for what goes by the day and the hour of it. */
  const cityClock = () => ({
    minutes: cityMinutes,
    month: cityMonth,
    day: new Date(folkloreDate.epochDay * 86_400_000).getUTCDate(),
  });
  /** The night homes stay up for, if this is one. */
  const vigilNow = () => vigilOf(season?.vigils, cityClock(), emojiDate.preview);
  let windowShare = windowShareUniform(windowShares(0, options.cityLife));
  let windowsDrawn = windowShare;
  let windowSpell = 0;
  let glint = 0;
  /** How long the sunrise or sunset has played, s. */
  let sunPlayed: number = GOLDEN.seconds;
  const showerSlot = () => Math.floor(sharedTime() / SHOWERS.slot);
  /** The mud that the last shower has left by the time the map opens. */
  const rainedBefore = (): Mud | undefined => {
    if (wetness?.rain || life.wind !== 'live') return undefined;
    const at = sharedTime();
    const from = at - MUD.dries - SHOWERS.slot;
    return openMud(showersBetween(from, at, sky.seed, showerChanceAt, rainKindAt), at);
  };
  const updateSun = (at: number) => {
    const golden = life.time === 'sunrise' || life.time === 'sunset' ? life.time : undefined;
    if (reducedMotion) sunPlayed = GOLDEN.seconds;
    const plays = golden && sunPlayed < GOLDEN.seconds;
    // While it plays, as often as the ground can be drawn for it.
    if (plays ? !stillDue(at, lastSun, stillCostMs) : at - lastSun < SUN_MS) return;
    // What nobody saw, in a hidden tab, is still to come.
    sunPlayed += Math.min(0.5, (at - lastSun) / 1000);
    lastSun = at;
    updateSeason();
    // A procession under way by its schedule, when the map follows the real clock.
    let live: { id: string; progress: number } | undefined;
    let occurrence: string | undefined;
    let duration = 1;
    if (life.time === 'live' && !inPast()) {
      for (const route of processions) {
        const date = now();
        const progress = liveProgress(route.schedule, date);
        if (progress !== undefined) {
          const local = cityTime(date, { ...zone, timezone: route.schedule.timezone });
          occurrence = `${route.id}/${local.year}`;
          duration = route.schedule.duration_min * 60;
          live = { id: route.id, progress };
          break;
        }
      }
    }
    if (occurrence !== liveOccurrence) {
      clearLifePointer();
      livePause.reset();
      liveOccurrence = occurrence;
    }
    if (live && occurrence)
      live.progress = livePause.progress(
        occurrence,
        live.progress,
        duration,
        lifePause.pausedSeconds(at),
      );
    else livePause.reset();
    host.setLive(live?.id, live?.progress, occurrence);
    // The moment the map shows: now, or today at the fixed time in the city. What the clock says now
    // is nothing to another year: that has its day, and a story the day or the night it was. A season
    // that is picked has its best day, but for what goes on just now, and an event that plays again its own.
    const real = cityTime(now(), zone);
    const playedTime = eventRun().run?.time;
    const told = playbill.story;
    const pickedDay =
      season && season.id === life.season && !told && !live
        ? seasonMoment(season, real.day)
        : undefined;
    const daysAway = pickedDay === undefined ? 0 : pickedDay - real.day;
    const sunDay = atCityMinutes(now(), zone, real.minutes, daysAway);
    const goldenAt = (altitude: number) =>
      goldenMinutes(golden!, altitude, sunDay, zone, camera.lng, camera.lat);
    const hour = golden
      ? goldenAt(GOLDEN[golden][1])
      : typeof life.time === 'number'
        ? life.time
        : told || inPast()
          ? TOLD_AT[(told?.night ?? 0) > 0.5 ? 'night' : 'day']
          : undefined;
    const moment = playedTime
      ? new Date(playedTime.instantMs)
      : hour === undefined && !daysAway
        ? now()
        : atCityMinutes(now(), zone, hour ?? real.minutes, daysAway);
    const local = cityTime(moment, zone);
    // Only the sun moves as it plays: people, shops and the sky have the hour that it comes to.
    const position = solarPosition(
      plays && !playedTime
        ? atCityMinutes(now(), zone, goldenAt(goldenAltitude(golden, sunPlayed)), daysAway)
        : moment,
      camera.lng,
      camera.lat,
    );
    const next = daylightAt(position.altitude);
    cityMonth = local.month;
    realMonth = real.month;
    // An event that is played has a day of its own.
    weatherMonth = playedTime ? cityMonth : (life.month ?? cityMonth);
    const storm = storming();
    stormy = storm;
    stormSince = storm ? (stormSince ?? sharedTime()) : undefined;
    // A shower keeps to the real clock, whatever hour the map shows, so it always comes and goes.
    // None passes over a story, which has the weather of its own day.
    const sunny = position.altitude > SHOWERS.sun;
    const passing =
      storm || reducedMotion || playbill.story ? undefined : passingShower(now(), sunny);
    const slot = Math.floor(sharedTime() / SHOWERS.slot);
    if (
      (slot !== downpours?.slot || weatherMonth !== downpours.month) &&
      options.climate?.crops?.rice?.harvest
    )
      downpours = {
        slot,
        month: weatherMonth,
        showers: showersBetween(
          sharedTime() - PALAY_DAY,
          sharedTime() + SHOWERS.slot,
          sky.seed,
          showerChanceAt,
          rainKindAt,
        ),
      };
    const rained = falling();
    shower = passing;
    if (falling() !== rained) emit('showerchange', !!falling());
    const gathered = passing?.clouds ?? 0;
    const closed = storm || told?.acts.some(({ kind }) => kind === 'storm');
    const nextCover = closed ? 1 : skyUnder(passing, cloudCover(moment, sky.seed, gathered, next));
    const nextLampDay = lampDayOf(
      next,
      !!closed,
      passing ? gathered * RAINS[passing.kind].gloom : 0,
    );
    const nextMoon =
      (told || inPast() ? TOLD_MOON : moonlight(moment, camera.lng, camera.lat)) *
      moonThrough(nextCover);
    // The day of what grows: the event's, or today, or in the middle of the month that is asked for.
    const shownDay = life.month ? { month: life.month, day: 15 } : cropPreview;
    const { year: growingYear } = playedTime ? local : real;
    const growing =
      (playedTime ? local.day : ((shownDay && dateOccurrence(real.year, shownDay)) ?? real.day)) -
      epochDay(growingYear, 1, 1);
    cropCalendar = { crops: options.climate?.crops, year: growingYear, dayOfYear: growing };
    crop = cropStageAt(cropCalendar.crops, growingYear, growing);
    const grown = yearAt(options.climate, growingYear, growing);
    const rush = rainOverMountain(stormSince, !!told);
    monthRiver = riverWhile(grown.river, eventRun().route?.kind, !!told);
    // As high in the dry months as in the wet ones: it has further to go then.
    const river = monthRiver + (RAIN_LEVEL - monthRiver) * rush;
    // An event that is played again has a day of its own, and its street works are of that.
    // A season's day that has just gone by is no year ahead.
    const over = daysAway < 0 && life.month === local.month;
    const ahead = life.month && !playedTime && !over ? daysAhead(life.month, real.month) : 0;
    worksDay = playedTime ? local.day : real.day;
    if (ahead !== leap.to) {
      const flies = natureSet && !reducedMotion && !playedTime;
      leap = { from: daysOn(at), to: ahead, at: flies ? at : -Infinity };
    }
    turnNature({ ...grown, river, rush, own: monthRiver }, at);
    const stage = crop ? CROP_STAGES.indexOf(crop.stage) : -1;
    // A field has no look between two, so it takes the next one halfway to a month that is picked.
    if (
      (!turning || at - turning.at >= YEAR_MS / 2) &&
      (stage !== (cropPass?.stage ?? -1) ||
        Math.abs((crop?.progress ?? 0) - (cropPass?.progress ?? 0)) > 0.002)
    ) {
      cropPass = crop ? { stage, progress: crop.progress, ...cropTint(stage) } : null;
      drawDirty = true;
    }
    folkloreDate = {
      epochDay: local.day,
      ...(life.season !== 'auto' &&
      options.cityLife?.seasons?.some((s) => s.id === life.season) &&
      (!playedTime || season?.id === life.season)
        ? { preview: life.season }
        : {}),
    };
    const automatic = resolveSeason(options.cityLife?.seasons, 'auto', real.year, real.day);
    emojiDate = {
      epochDay: local.day,
      weekday: local.weekday,
      ...(weatherMonth !== cityMonth && { month: weatherMonth }),
      // Its clock stands still at the best hour, so it is looked at, not lived: also on its own days.
      preview:
        !!season &&
        life.season !== 'auto' &&
        life.season === season.id &&
        (season.id !== automatic?.id ||
          (pickedDay !== undefined && hour !== undefined && !playedTime)),
    };
    emojiSunAltitude = position.altitude;
    cityMinutes = local.minutes;
    // None at an hour that the map only shows. In a city that goes by the sun the two seconds don't
    // turn over together: work in the fields would tremble with that.
    const began = Math.floor(now().getTime() / 1000) - Math.round(real.minutes * 60);
    if (hour !== undefined || playedTime) midnight = undefined;
    else if (Math.abs(began - (midnight ?? Infinity)) > 1) midnight = began;
    cityWeekday = local.weekday;
    dismissal = dismissalNow(local, options.cityLife);
    cityDay = real.day;
    const nextActivity = activityLevels(
      next,
      {
        minutes: local.minutes,
        weekday: local.weekday,
        life: options.cityLife,
        crop,
        harvest: harvestAt(
          crop,
          options.climate?.crops?.rice?.harvest,
          local.minutes,
          options.climate?.crops?.rice?.stagger,
        ),
      },
      season,
    );
    // Shadows follow the sun while it is up.
    const nextSun = position.altitude > 0 ? position : null;
    const moved = activityChanged(nextActivity, fairActivity);
    const mistNow = (band?: typeof FOG) =>
      (1 - gathered) *
      morningMist(
        options.climate?.mist?.months,
        weatherMonth === cityMonth ? local : { ...local, month: weatherMonth },
        position.altitude,
        sky.seed,
        storm,
        band,
      );
    const nextMist = mistNow();
    if (Math.abs(nextMist - mist) > SKY.dirtyCover || (nextMist === 0 && mist !== 0)) {
      mist = nextMist;
      drawDirty = true;
    }
    // Always the latest, so that it burns off character by character.
    fog = mistNow(FOG);
    if (Math.abs(fog - fogDrawn) > SKY.dirtyCover || (fog === 0 && fogDrawn !== 0)) {
      fogDrawn = fog;
      drawDirty = true;
    }
    const nextGlint = sunGlint(position.altitude);
    if (Math.abs(nextGlint - glint) > 0.001) {
      glint = nextGlint;
      drawDirty = true;
    }
    // Always the latest too, so that no two windows on the screen need to go dark at once.
    windowShare = windowShareUniform(windowShares(local.minutes, options.cityLife, vigilNow()));
    if (windowShare.some((share, i) => Math.abs(share - windowsDrawn[i]!) > 0.001)) {
      windowsDrawn = windowShare;
      drawDirty = true;
    }
    windowSpell = reducedMotion ? 0 : roomSpell(now());
    const slopes = {
      month: cityMonth,
      minutes: local.minutes,
      sun: position,
      daylight: next,
      moon: nextMoon,
      gathered: closed ? 1 : gathered,
      river: monthRiver,
      seconds: sharedTime(),
    };
    if (mountain?.sky(slopes, reducedMotion)) drawDirty = true;
    const spoken = !told && !flight && mountain?.speaking(viewBounds(), camera);
    if (spoken) touches?.add([spoken], at);
    if (
      moved ||
      Math.abs(next - daylight) > 0.001 ||
      Math.abs(nextLampDay - lampDay) > 0.001 ||
      Math.abs(nextMoon - moon) > 0.001 ||
      Math.abs(nextCover - cover) > SKY.dirtyCover ||
      (nextCover === 1 && cover !== 1) ||
      Math.abs((nextSun?.azimuth ?? 0) - (sun?.azimuth ?? 0)) > 0.01 ||
      Math.abs((nextSun?.altitude ?? 0) - (sun?.altitude ?? 0)) > 0.01 ||
      !nextSun !== !sun
    ) {
      const dark = nightCame();
      daylight = next;
      lampDay = nextLampDay;
      if (nightCame() !== dark) emit('darkchange', !dark);
      moon = nextMoon;
      cover = nextCover;
      fairActivity = nextActivity;
      activity = rainedOn(fairActivity, soaking);
      sun = nextSun;
      sunAt = position;
      drawDirty = true;
    }
  };

  // Selection and highlights, by feature id; resolved to id-buffer indices each frame, since a
  // feature's index is only known once a tile containing it has loaded.
  let selectedId: string | null = null;
  let highlightedIds: readonly string[] = [];
  let hoverIndex = 0;
  const highlightIndices = new Uint32Array(MAX_HIGHLIGHT);

  const selectedIndex = () => (selectedId ? source.indexOf(selectedId) : 0);

  const highlights = () => {
    let highlightCount = 0;
    // While a legend entry is focused, highlighted cells are its members (the glyph pass lights
    // them like a focused class), so tour highlights step aside.
    const members = focusHighlights(focus, source);
    if (members) {
      for (const index of members)
        if (highlightCount < MAX_HIGHLIGHT) highlightIndices[highlightCount++] = index;
    } else {
      for (const id of highlightedIds) {
        const index = source.indexOf(id);
        if (index > 0 && highlightCount < MAX_HIGHLIGHT) highlightIndices[highlightCount++] = index;
      }
    }
    return {
      hover: hoverIndex,
      selected: selectedIndex(),
      highlight: highlightIndices,
      highlightCount,
    };
  };

  let sizeDirty = true;
  const observer = new ResizeObserver(() => {
    sizeDirty = true;
  });
  observer.observe(canvas);

  // Flights (SPEC.md §3 "Fly-to").
  let flight: Flight | null = null;

  // Following someone (SPEC.md §3 "Following").
  let ride: Ride | null = null;
  /**
   * When the camera last looked for them, and ideally would have (pacing.ts `nextAnchor`); when it
   * may move again, last moved, and was last reported.
   */
  let rideAt = 0,
    rideAnchor = 0,
    rideHeldUntil = 0,
    rideMovedAt = -Infinity,
    rideReportedAt = -Infinity;
  /** Whether a slow machine draws this frame without having moved it. */
  let rideWaits = false;
  /** How far a drag has pulled since the ride or the last pull, CSS px. */
  let pull = { x: 0, y: 0, at: -Infinity };
  /** Whether the last tap was on someone to follow, and so not on what lies under them. */
  let tapFollowed = false;
  /** Whether the last tap opened something's facts. */
  let tapFactual = false;
  const endRide = (reason: 'stopped' | 'lost' = 'stopped') => {
    if (!ride) return;
    ride = null;
    drawDirty = true;
    emit('camerachange', { ...camera });
    emit('followchange', { label: null, reason });
  };
  const startRide = (agent: VisibleAgent) => {
    if (ride?.is(agent)) return;
    ride = new Ride(agent, drawnLife?.generation, camera, limits.maxZoom);
    rideAt = rideAnchor = performance.now();
    pull = { x: 0, y: 0, at: -Infinity };
    // Whoever the mouse is on is held still: nobody is during a ride. And nothing under it lights
    // up, as the map slides away beneath.
    clearLifePointer();
    clearHover();
    drawDirty = true;
    emit('followchange', { label: ride.label });
  };
  /**
   * Move the camera with them. Not as input, so Auto quality may still change its tier; and a slow
   * machine moves it less often than it draws (pacing.ts `followInterval`).
   */
  const advanceRide = (now: number) => {
    rideWaits = false;
    if (!ride) return;
    if (!lifeRunning() || hold?.busy || hand?.full) {
      rideAt = rideAnchor = now;
      return;
    }
    if (now < rideHeldUntil) return;
    const frameEvery = frameInterval(now, lastInput, framesLight);
    rideWaits = !followDue(now, rideAnchor, stillCostMs, frameEvery);
    if (rideWaits || !cameraDue(now, frameAnchor, { reducedMotion, watched: true })) return;
    const dt = Math.max(0, now - rideAt) / 1000;
    rideAt = now;
    rideAnchor = nextAnchor(now, rideAnchor, followInterval(stillCostMs, frameEvery));
    // Where they are drawn next, so they stand still in the middle.
    easeLife();
    const { agents, view: seen } = posed();
    if (!ride.see(agents, seen?.generation, dt)) {
      endRide('lost');
      return;
    }
    const next = clampCamera(ride.step(camera, dt, dpr || 1), limits, cssSize());
    if (!sameCamera(next, camera)) {
      camera = next;
      cellDirty = true;
      cameraPending = true;
      rideMovedAt = now;
    }
    if (rideMovedAt > rideReportedAt && now - rideReportedAt >= FOLLOW.reportMs) {
      rideReportedAt = now;
      emit('camerachange', { ...camera });
    }
  };

  const flyTo = (target: Partial<CameraState>, opts: FlyOptions = {}) => {
    endRide();
    dropHold();
    clearTaps();
    clearLifePointer();
    const now = performance.now();
    flight = startFlight(camera, target, limits, cssSize(), {
      reducedMotion,
      duration: opts.duration,
      now,
    });
    lastInput = now;
  };

  const advanceFlight = (now: number) => {
    if (!flight) return;
    const step = stepFlight(flight, now, limits, cssSize());
    camera = step.camera;
    cellDirty = true;
    cameraPending = true;
    lastInput = now;
    emit('camerachange', { ...camera });
    if (step.done) {
      flight = null;
      emit('flyend', { ...camera });
    }
  };

  // Picking: at most one id-buffer read per frame, after drawing (ARCHITECTURE.md §3 step 7).
  /** Whether the mouse is over the canvas; a hover answered after it left is dropped. */
  let pointerOver = false;
  /** Whether a point on the screen is on one of the mountain's clouds, which hides what is below it. */
  const cloudAt = (point: readonly [number, number]) =>
    !!mountain &&
    !reducedMotion &&
    // The legend's focus hides them.
    !isFocused(focus) &&
    mountain.over(groundAt(point), camera, performance.now());
  /** Lets it rain on the mountain; false where it can't, or already does. */
  const rainOnMountain = (): boolean => {
    const comes = mountain?.pour.now;
    if (!canRainOnMountain() || (comes && comes !== 'sinking')) return false;
    mountain!.ask(sharedTime());
    lastSun = -Infinity;
    return true;
  };
  /** A click on one blows it open, and is no click on what it hides. */
  const blowCloud = (point: readonly [number, number]): boolean => {
    if (!cloudAt(point)) return false;
    const [lng, lat] = groundAt(point);
    const at = performance.now();
    const again = mountain!.tap([lng, lat], at, camera);
    const rains = (mountain!.angry(again) && rainOnMountain()) || mountain!.pour.dark > 0;
    touches?.add([mountain!.puffed([lng, lat], rains)], at);
    drawDirty = true;
    emit('interact', { kind: 'cloud', again, rains, lng, lat });
    emit('click', { featureId: null, feature: null, point: [...point], lngLat: [lng, lat] });
    return true;
  };
  /** A click on the falls: they say how they do, and open their facts too. */
  const splashFalls = (at: [number, number]): boolean => {
    const said = !inPast() && mountain?.poured(at, camera);
    if (!said) return false;
    touches?.add([said], performance.now());
    drawDirty = true;
    const { flow } = mountain!.fallsIn(viewBounds(), camera);
    emit('interact', { kind: 'falls', flow, lng: at[0], lat: at[1] });
    return true;
  };
  /** The cursor over what it is on: something with facts, a traffic light or a cloud. */
  let hoverCursor = '';
  const picker = new Picker(
    readback,
    () => targetsGeneration,
    ({ point, foot, click, index: hit, camera: at, size }: PickResult) => {
      // A feature that isn't interactive counts as a miss: no highlight, and no feature reported.
      const picked = click && tapFollowed ? undefined : source.feature(hit);
      const found = picked?.parentId ? source.featureById(picked.parentId) : picked;
      const feature = found && interactive(found) ? found : null;
      const featureId = feature?.id ?? null;
      const index = feature ? source.indexOf(feature.id) : 0;
      if (!click && pointerOver) mouseIndex = hit;
      if (click) {
        tapFactual = !!feature;
        const [lng, lat] = viewportFor(at, size).unproject([...foot]) as [number, number];
        emit('click', { featureId, feature, point, lngLat: [lng, lat] });
      } else if (pointerOver && index !== hoverIndex) {
        hoverIndex = index;
        drawDirty = true;
        emit('hover', { featureId, feature, point });
      }
      if (click || !pointerOver) return;
      const cursor = feature || signalAt(point, 'mouse') || cloudAt(point) ? 'pointer' : '';
      if (cursor !== hoverCursor) canvas.style.cursor = hoverCursor = cursor;
    },
  );

  const clearHover = () => {
    pointerOver = false;
    canvas.style.cursor = hoverCursor = '';
    picker.cancelHover();
    if (hoverIndex === 0) return;
    hoverIndex = 0;
    drawDirty = true;
    emit('hover', { featureId: null, feature: null, point: null });
  };

  let raf = 0;
  let glyphPrebuild = false;
  /** Near a step's edge, build the next step's glyphs while idle, not on the frame crossing it. */
  const prebuildGlyphs = () => {
    if (glyphPrebuild || step === undefined) return;
    for (const direction of [-1, 1]) {
      const next = cellStep(schedule, camera.zoom + direction * GLYPH_PREBUILD_ZOOM, step);
      if (next === step || mapGlyphs.has(next)) continue;
      glyphPrebuild = true;
      const build = () => {
        glyphPrebuild = false;
        if (destroyed || lost || mapGlyphs.has(next)) return;
        mapGlyphs.set(next, createMapGlyphs(gl, theme, stepCell(schedule, next), dpr, font));
      };
      if (typeof requestIdleCallback === 'function') requestIdleCallback(build);
      else setTimeout(build, 100);
      return;
    }
  };
  const endBloom = () => {
    if (bloomTarget && !gl.isContextLost()) late()!.releaseBloom(gl, bloomTarget);
    bloomTarget = undefined;
  };
  /** The surfaces' module (surfaces.ts), fetched after the first full frame; the map draws without. */
  let surfaces: typeof SurfacesModule | undefined;
  let surfacesAsked = false;
  /** Its download is over, one way or the other. */
  let surfacesLoaded = false;
  /** The road layer's module (roads.ts), which comes and goes with them. */
  let roads: typeof RoadsModule | undefined;
  /** What draws the scenes (scenes.ts), fetched with the first one. */
  let scenes: typeof ScenesModule | undefined;
  const loadScenes = () => {
    if (scenes || playbill.empty) return;
    // Offline or a stale deploy: the story goes without its scene, and the year without its people.
    import('./scenes').then(
      (module) => {
        scenes = module;
        drawDirty = true;
      },
      () => {},
    );
  };
  /** What today's events and seasons show besides (festive.ts), fetched with the first of them. */
  let festive: Festive | undefined;
  let festiveAsked = false;
  const loadFestive = () => {
    if (festiveAsked) return;
    festiveAsked = true;
    void import('./festive').then(
      (module) => {
        festive = new module.Festive();
        drawDirty = true;
      },
      // Then an event goes on without its crowd, with whom the simulation has in it.
      () => {},
    );
  };
  /** Tells it of this frame, or that there is nothing to celebrate. */
  const stepFestive = (wind: WindNow) => {
    const { run, route } = eventRun();
    if (!lifeActive() || inPast() || playbill.story || !(season || route)) {
      festive?.update(undefined);
      return;
    }
    loadFestive();
    festive?.update({
      time: lifePause.time,
      zoom: camera.zoom,
      bounds: viewBounds(),
      night: 1 - daylight,
      ...cityClock(),
      date: folkloreDate.epochDay,
      preview: emojiDate.preview,
      wind,
      weather: { rain: wetness?.rain ?? currentRain(), wet: wetness?.wet ?? 0, storm: storming() },
      season,
      event: run && route && { route, progress: run.progress, replay: !run.live },
      agents: lifeAgents,
      crowd: targets && lifeRaster(targets)?.crowd,
      fixtures: shownFixtures(),
      tiles: lifeInputs,
      homes: fireworkSites,
      dark: isDark,
    });
  };
  /**
   * How many of a season's fireworks go off by themselves: as many as the hour has, if it is a night
   * with hours, and the weather leaves. The stage draws that night's own (festive/new-year), and then
   * none of these do.
   */
  const shellShare = () => {
    const revels = season?.revels;
    const left = festive?.fireworks ?? 1;
    if (!revels) return left;
    if (festive?.busy && !reducedMotion) return 0;
    return left * (emojiDate.preview ? 1 : revelsAt(revels, cityClock()));
  };
  /** Whether a click is on something of theirs; then it is told of. */
  const tapFestive = (click: FestiveClick) => {
    const of = festive?.tap(click);
    if (!of) return undefined;
    const [lng, lat] = click.at;
    drawDirty = true;
    emit('interact', { kind: 'festive', of, lng, lat });
    return of;
  };
  /** The scene at this frame, once it can be drawn: only then its time runs, and only in view. */
  const sceneNow = (now: number) =>
    scenes && drawings && programs && !playbill.empty && scenes.sceneReady(gl, programs)
      ? playbill.frame(now, reducedMotion)
      : undefined;
  /** The everyday life of the year on screen, unless Life is off. */
  const settleEveryday = () => {
    const stop = life.enabled && inPast() && history?.stops.find((s) => s.year === era);
    if (!playbill.live(stop ? stop.life : undefined)) return;
    drawDirty = true;
    loadScenes();
  };
  /** The ASCII drawings over the ground's characters (drawings.ts). */
  let drawings: typeof DrawingsModule | undefined;
  /** What each character shows, once buildings have leaned. */
  let tiltRead: TiltRead | undefined;
  type Seen = ReturnType<TiltRead['at']>;
  /** Names move with their roofs, and are placed with the cells. */
  const placeNames = () => {
    cellsFor = null;
    cellDirty = drawDirty = true;
  };
  /** Where what is seen at a point of the canvas stands: with nothing that leans, there. */
  const footOf = (point: readonly [number, number]) => tiltRead?.at(point)?.foot ?? point;
  /** What answers a click on the map itself (touch.ts), and what of it is under way. */
  let touch: typeof TouchModule | undefined;
  let touches: Touches | undefined;
  let touching: LiveTouch[] = [];
  /** The wind a quick drag made, for as long as it blows. */
  let gusts: RollingGust | undefined;
  let lights: TrafficLights | undefined;
  const rollingGust = (now: number) => (lifeRunning() && !flight ? gusts?.now(now) : undefined);
  /** The streetlights someone has switched, and the brownout. It comes with them. */
  let power: Power | undefined;
  /** How they come on and go off, street by street. */
  let wave: LampWave | undefined;
  /** The visitor's little clouds, and where they rain in this frame. */
  let clouds: LittleClouds | undefined;
  /** The visitor's flashlight, where it is to shine, and when it last moved. */
  let flashlight: Flashlight | undefined;
  /** Where the mouse is over the canvas, CSS px, pressed or not, whether or not Life follows it. */
  let mouseAt: readonly [number, number] | null = null;
  /** Nowhere under a legend focus, which is told by what stays bright. */
  const shineAt = (): Aim | null => (flashlightOn && !isFocused(focus) ? mouseAt : null);
  let lightMovedAt = -Infinity;
  let fireflies: Fireflies | undefined;
  let showers: readonly Cloudburst[] = [];
  /** The wild animals, and the way the cursor cleared through the mist (wildlife/). */
  let wildlife: Wildlife | undefined;
  let mistTrail: MistTrail | undefined;
  /** Some of the mist or the fog is in view, as last looked for. */
  let mistShows = false;
  const loadWildlife = () =>
    void import('./wildlife').then(
      (wild) => {
        wildlife = new wild.Wildlife();
        mistTrail = new wild.MistTrail();
      },
      // The map does without.
      () => {},
    );
  /** The water in the low streets (storm/waters.ts), the lines a storm brings down (storm/cuts.ts), and what else it shows. */
  let waters: Waters | undefined;
  let cuts: Cuts | undefined;
  let drains: Drains | undefined;
  let sights: Sights | undefined;
  const loadStorm = () =>
    void import('./storm').then(
      (storm) => {
        waters = new storm.Waters(sky, options.climate?.floods);
        cuts = new storm.Cuts({
          power: power!,
          seed: sky.seed,
          fixtures: () => fixtures,
          poles: () => (options.utilities?.derive ? fixtureInputs : []),
          streets: streetsAround,
          stir: (touch) => touches!.add([touch], performance.now()),
          report: reportOutage,
          crackled: ([lng, lat], loud) => emit('interact', { kind: 'sparks', loud, lng, lat }),
        });
        drains = new storm.Drains();
        sights = new storm.Sights([
          drains,
          new storm.Whirls(drains.stuck),
          new storm.Rafts(),
          new storm.Wire(),
          new storm.Generators(),
          new storm.Sparks(),
          new storm.CrewLight(),
          new storm.Cheers(([lng, lat], houses) =>
            emit('interact', { kind: 'cheers', houses, lng, lat }),
          ),
          ...storm.windSights(
            sky.seed,
            (did, [lng, lat], mood) => {
              emit('interact', { kind: 'roofing', did, lng, lat });
              if (mood) touches!.add([storm.bubbleOver([lng, lat], mood, [0, 3], 'tarp')], performance.now()); // prettier-ignore
              // It comes down where nobody is, so those next to it are a few steps off.
              if (did === 'lands') feelAt([lng, lat], ['scared'], 16, 3);
            },
            ([lng, lat], force, fence, told) => {
              emit('interact', { kind: 'slap', force, fence, lng, lat });
              if (told) feelAt([lng, lat], ['sideeye'], 14, 1, 'waves');
            },
          ),
        ]);
        drawDirty = true;
      },
      // It rains, and no more than that.
      () => {},
    );
  /** The house fires (fire/fires.ts), what shows of them, and whether the visitor asked for one before they were loaded. */
  let fires: Fires | undefined;
  let fireSight: FireSight | undefined;
  let fireWished = false;
  /** How it lights the street by night, and as it last did. */
  let firelight: { breathing: typeof breathing; packFire: typeof packFire } | undefined;
  let shining: FireLight | undefined;
  const loadFire = () =>
    void import('./fire').then(
      (fire) => {
        fires = new fire.Fires({
          seed: sky.seed,
          houses: (bounds) =>
            fire.housesIn(streetsAround(), bounds, (id) => source.featureById(id)),
          report: (burning) => emit('firechange', burning),
          stir: (touch) => touches?.add([touch], performance.now()),
          broke: (did, [lng, lat]) => {
            emit('interact', { kind: 'fire', did, lng, lat });
            feelAt([lng, lat], ['scared'], 24, 3);
          },
        });
        fireSight = new fire.FireSight(fires);
        firelight = fire;
        if (fireWished) fires.start({ camera, lively: lifeActive() && stormsHere() });
        drawDirty = true;
      },
      // No house burns, and that is fine.
      () => {},
    );
  const stepFires = (at: number) =>
    fires?.step({
      time: lifePause.time,
      camera,
      bounds: viewBounds(),
      lively: lifeActive() && stormsHere(),
      open: lifeRunning() && !flight,
      quiet: !drawnLife?.procession && !storming() && !lifeAgents.some(({ wreck }) => wreck),
      rain: currentRain(),
      wind: reducedMotion ? undefined : worldWind((at - start) / 1000),
      receipt: lifeView()?.fire,
    });
  /** Whether a storm leaves its marks on the streets: none in a year of the past, nor in a story. */
  const stormsHere = () => !inPast() && !playbill.story;
  /** `dt` seconds later. A still map has no water in its streets. */
  const stepWaters = (dt: number) => {
    if (!waters) return;
    if (reducedMotion || !stormsHere()) return waters.clear();
    waters.step(dt, {
      rain: cityRain(),
      storm: storming(),
      ago: (seconds) => passingShower(new Date(now().getTime() - seconds * 1000))?.rain ?? 0,
      ponds: (gutter) => drains?.ponds(gutter, performance.now()) ?? [],
    });
    // The streets are wet for as long as water stands in them.
    const { flood } = waters;
    if (flood && wetness)
      wetness = { ...wetness, wet: Math.max(wetness.wet, Math.min(1, 8 * flood.level)) };
  };
  const stepCuts = (at: number) => {
    const here = stormsHere();
    const changed = cuts?.step({
      time: lifePause.time,
      now: at,
      camera,
      bounds: viewBounds(),
      lively: lifeActive() && here,
      open: lifeRunning() && !flight && here,
      storm: storming(),
      shower,
      moment: now().getTime() / 1000,
      // A strike that comes within 2.2 s, or came up to 1.1 s ago.
      bright: (lightning(2200)?.since ?? 9) < 3.3,
      receipt: lifeView()?.repair,
    });
    if (changed) drawDirty = true;
  };
  let fireTouches: readonly LiveTouch[] = [];
  /** `dt` seconds later, once it is known where the water stands. */
  const stepSights = (at: number, dt: number, wind: WindNow | null) => {
    if (reducedMotion || !stormsHere()) {
      sights?.clear();
      fireSight?.clear();
      return;
    }
    if (!sights && !fires?.blaze) return;
    const scene: SightScene = {
      now: at,
      time: lifePause.time,
      dt,
      camera,
      bounds: viewBounds(),
      tilt: tiltOf(tilt, view()),
      night: 1 - daylight,
      lively: lifeActive(),
      storm: storming(),
      rain: cityRain(),
      level: flooding()?.level ?? 0,
      depth: waters?.depth ?? (() => 0),
      wind,
      gustOffset,
      anchor: sky,
      streets: streetsAround,
      agents: lifeAgents,
      outage: power?.outage,
      ground: (at) =>
        targets && placement ? { reads: readback, frame: groundFrame(at, targets) } : undefined,
      fixtures: shownFixtures,
      roofPaints: () => themeRes!.uniforms.roofs,
    };
    sights?.step(scene);
    fireTouches = fireSight?.step(scene) ?? [];
  };
  /** The water that shows: on a tier without the streets' drawings nobody wades either. */
  const watersHere = () =>
    knobs.surfaces && (programs?.roads || isFar(camera)) ? waters : undefined;
  const flooding = () => watersHere()?.flood;
  /** Also of the mud that it leaves. */
  const floodHere = () =>
    placement?.world && targets
      ? watersHere()?.view(placement.world, [targets.cols, targets.rows])
      : undefined;
  /** The light and the boats' waves on the water (river/), and where it is drawn: on the city of today. */
  let water: River | undefined;
  const watered = () => (inPast() || playbill.story ? undefined : water);
  const loadWater = () =>
    void import('./river').then(
      (of) => {
        water = new of.River();
        drawDirty = true;
      },
      // The water stays as the ground has it.
      () => {},
    );
  /** The LED screens, and the colored light by night (screens/). */
  let screens: Screens | undefined;
  const loadScreens = () =>
    void import('./screens').then(
      (of) => {
        screens = new of.Screens(options.screens ?? []);
        drawDirty = true;
      },
      // The streets have the light of their lamps alone.
      () => {},
    );
  /** What the screens show now: they are of our own day, and no story is told with them. */
  const stepScreens = (time: number) => {
    if (!screens) return;
    // As far around the view as their light reaches.
    const [[west, south, east, north], by] = [viewBounds(), 1e-3];
    const view = [west - by, south - by, east + by, north + by] as const;
    const scene = { time: reducedMotion ? 0 : time, minutes: cityMinutes, still: reducedMotion, unpowered: isDark, view }; // prettier-ignore
    const cues = screens.step(stormsHere() ? scene : undefined);
    if (lifeActive()) for (const cue of cues) emit('cue', cue);
  };
  /** How far beside a screen a click still counts, m: a character or so, and more under a finger. */
  const screenSlack = (pointerType: string) =>
    (pointerType === 'mouse' ? 1 : 2) * characterMeters(camera);
  const screenAt = (point: readonly [number, number], pointerType: string) =>
    !isFar(camera) && !!screens?.at(groundAt(point), screenSlack(pointerType));
  /** The visitor clicked a screen: it goes on to its next ad, and whoever is before it looks up. */
  const pressScreen = (point: readonly [number, number], pointerType: string) => {
    if (isFar(camera)) return false;
    const pressed = screens?.press(
      groundAt(point),
      screenSlack(pointerType),
      performance.now() / 1000,
    );
    if (!pressed) return false;
    drawDirty = true;
    emit('cue', pressed.cue);
    feelAt(pressed.at, ['bigscreen'], 22, 2);
    return true;
  };
  /** The rice fields, for a city that has them (fields/). */
  let fields: Fields | undefined;
  const loadFields = () => {
    const rice = options.climate?.crops?.rice;
    if (!rice) return;
    void import('./fields').then(
      (of) => {
        fields = new of.Fields(sky, rice);
        drawDirty = true;
      },
      // Farmland keeps its plain rows.
      () => {},
    );
  };
  /** The streams that hard rain makes in the streets (runoff/), once it has rained that hard. */
  let runoff: Runoff | undefined;
  let runoffAsked = false;
  let runoffMissed = false;
  const loadRunoff = () => {
    if (runoffAsked || !options.runoff) return;
    runoffAsked = true;
    void Promise.all([import('./runoff'), options.runoff()])
      .then(([of, data]) => {
        runoff = new of.Runoff(data);
        drawDirty = true;
      })
      // The map does without, until the next hard rain.
      .catch(() => {
        runoffMissed = true;
      });
  };
  /** Asks for them in the first hard rain, once the map stands, and after a failure in the next one. */
  const askForRunoff = (rain: number) => {
    const hard = rain > RUNOFF.rain[0];
    if (!hard && runoffMissed) runoffAsked = runoffMissed = false;
    if (hard && readyMs !== null && stormsHere()) loadRunoff();
  };
  /** What there is of it to point at and to hear. From close by, a low tier draws none. */
  const waterInReach = () =>
    stormsHere() && (isFar(camera) || programs?.roads) ? runoff?.reach : undefined;
  /** What the water under the mouse is called, unless a landmark, a tree or a flood is there. */
  const waterNamed = (point: readonly [number, number]) => {
    if (mouseIndex === undefined) return;
    const { class: cls, name = 'the street' } = source.feature(mouseIndex) ?? {};
    if (hoverIndex || (cls && !cls.startsWith('road_'))) return;
    const place = groundAt(point);
    if (flooding() && waters!.depth(...place) > 0) return;
    const here = waterInReach()?.at(...place, characterMeters(camera));
    return here && `Rainwater running down ${name} (simulated)`;
  };
  /** The clouds on the pack's mountain, once its relief has come (mountain/). */
  let mountain: MountainClouds | undefined;
  let heights: Relief | undefined;
  const loadMountain = (relief: Relief) => {
    const config = options.climate?.mountain;
    if (!config) return;
    void import('./mountain').then(
      (of) => {
        // Another may have come by now, or none.
        if (relief !== heights) return;
        mountain = new of.MountainClouds(config, relief);
        couldRain = canRainOnMountain();
        emit('mountainrainchange', null);
        lastSun = -Infinity;
        drawDirty = true;
      },
      // Its slopes stay as clear as they were.
      () => {},
    );
  };
  /** The mud that its rain washes into the city's rivers, once those have come (silt/). */
  let mud: MuddyWater | undefined;
  let rivers: Silt | undefined;
  const loadMud = (silt: Silt) => {
    const view = options.climate?.mountain?.rain?.river.view;
    if (!view) return;
    void import('./silt').then(
      (of) => {
        if (silt !== rivers) return;
        mud = new of.MuddyWater(silt, [view.lng, view.lat]);
        lastSun = -Infinity;
      },
      // The rivers rise without it.
      () => {},
    );
  };
  /** How many of their programs have linked, for the view. */
  let drawingsLinked = 0;
  let roadsSince: number | undefined;
  let shadowsSince: number | undefined;
  let cityTrees: CityTrees | undefined;
  /** Which trees the city has, once the surfaces have loaded. */
  const species = () => (cityTrees ??= surfaces!.cityTrees(options.climate?.trees));
  /** When they first drew on this context, ms; they fade in from there. */
  let surfacesSince: number | undefined;
  /** Whether this frame draws them. Off once the legend's focus on a class shows. */
  const surfacesShow = (v: View): boolean => {
    // They come after the first frame, while the full shaders compile: theirs are to be next.
    if (!programs || (programs.boot && readyMs === null)) return false;
    // Fetched even for a tier that goes without them: the drawings come with them, and nothing else
    // draws whoever moves.
    if (!surfaces) {
      if (!surfacesAsked) {
        surfacesAsked = true;
        Promise.all([
          import('./surfaces'),
          import('./roads'),
          import('./drawings'),
          import('./touch'),
          import('./power'),
        ]).then(
          (modules) => {
            [surfaces, roads, drawings, touch] = modules;
            glide = new touch.Glide();
            // Whom the pointer holds already stays there.
            glide.accept(lifeView(), lifePause.time);
            touches = new touch.Touches();
            breaking = new touch.Breaking();
            hand = new touch.Hand(handMap);
            gusts = new touch.RollingGust();
            lights = new touch.TrafficLights();
            power = new modules[4].Power();
            power.dawn(lampsDay());
            wave = new modules[4].LampWave({
              cue: (cue) => emit('cue', cue),
              feel: feelAt,
              show: (glint) => touches!.add([glint], performance.now()),
            });
            clouds = new touch.LittleClouds();
            flashlight = new touch.Flashlight();
            fireflies = new touch.Fireflies();
            chickens = new touch.Chickens(feelAt, (shown) =>
              touches!.add(shown, performance.now()),
            );
            lookout = drawings.createLookout((view) => {
              mistShows = view.seen.includes('mist');
              emit('inviewchange', view);
            });
            // With the crowns of trees that have lost their leaves left out from here.
            surfacesLoaded = drawDirty = cursorCrownDirty = true;
            loadWildlife();
            loadStorm();
            loadFire();
            loadFields();
            loadWater();
            loadScreens();
          },
          // Offline or a stale deploy: the cells alone still make the map.
          () => (surfacesLoaded = true),
        );
      }
      return false;
    }
    return (
      !programs.boot &&
      knobs.surfaces &&
      surfaces.surfaceStrength(v.camera.zoom) > 0 &&
      !(isFocused(focus) && focusLinked(programs))
    );
  };
  /**
   * Whether the still map has all it asked for, so the simulation may start: its worker would take
   * the cores that are compiling. After `LIFE_START_MS` it starts anyway.
   */
  const mapSettled = (now: number) =>
    !!programs &&
    ((!programs.boot && surfacesLoaded && !programs.waiting && !linking(programs)) ||
      now - (readyAt ?? now) >= LIFE_START_MS);
  /** The lights drawn into their halo's target, when there is a halo to draw this frame. */
  const bloomFrame = (
    v: View,
    frameTargets: NonNullable<typeof targets>,
    rain: number,
    lighting: FrameLighting,
    time: number,
  ) => {
    const bloom = late();
    const strength =
      bloom && knobs.bloom && theme === themes.dark
        ? bloom.bloomStrength(lampsDay(), lampShow(), rain, !!season?.fireworks)
        : 0;
    if (!bloom || strength <= 0 || !programs) {
      endBloom();
      return undefined;
    }
    const linked = bloom.bloomPrograms(gl, programs);
    if (!linked) return undefined;
    if (bloomTarget?.cols !== frameTargets.cols || bloomTarget.rows !== frameTargets.rows) {
      endBloom();
      bloomTarget = bloom.createBloomTarget(gl, frameTargets.cols, frameTargets.rows);
    }
    const { lightTex } = frameTargets;
    bloom.bloomExtractPass(gl, programs, linked, bloomTarget, lightTex, lighting, time);
    return { bloom, programs: linked, target: bloomTarget, strength };
  };
  const drawGlyphPass = (input: GlyphPassInput, snapshot?: WebGLFramebuffer) =>
    glyphPass(
      gl,
      programs!,
      targets!,
      themeRes!,
      theme,
      input.view,
      input.grid,
      input.cover,
      input.time,
      reducedMotion,
      daylight,
      input.weather,
      input.lampShow,
      moon,
      sun,
      focus,
      input.lifeTime,
      input.folklore,
      cropPass,
      input.carnival,
      input.flare,
      input.lighting,
      snapshot,
    );
  const endMorph = () => {
    if (morph && !gl.isContextLost()) releaseMorph(gl, morph);
    morph = undefined;
  };
  /** Before the map changes: keep the last frame to dissolve from (morph.ts). */
  const beginMorph = (now: number, duration?: number) => {
    endMorph();
    const last = lastGlyphPass;
    if (!last || !programs || !targets || !themeRes) return;
    if (reducedMotion || !knobs.morph || !watch.watched()) return;
    if (!optionalProgram(gl, programs, 'morph', fullscreenVertex, morphFragment)) return;
    morph = createMorphSnapshot(
      gl,
      now,
      last.view.camera,
      last.view.frame?.width ?? last.view.width,
      last.view.frame?.height ?? last.view.height,
      duration,
    );
    drawGlyphPass(last, morph.framebuffer);
  };
  /** Ask for the stop of the timeline that `year` falls on. */
  const chooseEra = (animate: boolean) => {
    if (!history) return;
    const stop = stopFor(history.stops, year);
    const next = stop === history.stops.at(-1) ? undefined : stop?.year;
    if (nextEra ? next === nextEra.era : next === era) return;
    nextEra = next === era ? undefined : { era: next, animate };
    emit('yearchange', { year, ready: !nextEra });
  };
  /** Its tiles are here: draw them from this frame on. */
  const showEra = (now: number, next: NonNullable<typeof nextEra>) => {
    if (next.animate) beginMorph(now, YEAR_MORPH_MS);
    const wasPast = inPast();
    nextEra = undefined;
    era = next.era;
    tileCache.setEra(era);
    endRide();
    dropHold();
    power?.end();
    clearHover();
    clearLifePointer();
    if (inPast() !== wasPast) {
      // The season, its events, the emergency crews and what people talk about are of today.
      host.setEmergency(inPast() ? undefined : emergency);
      played = undefined;
      host.stop();
      reportProcession();
      speech.clear();
      emoji.clear();
      lastSun = -Infinity;
      updateSun(now);
    }
    settleEveryday();
    lifeAgents = [];
    hand?.clear();
    outageCrowd = undefined;
    touches?.clear();
    gusts?.clear();
    wildlife?.clear();
    sights?.clear();
    fires?.clear();
    fireSight?.clear();
    clouds?.clear();
    fireflies?.clear();
    chickens?.clear();
    cellDirty = true;
    cellsFor = null;
    drawDirty = true;
    emit('yearchange', { year, ready: true });
  };
  /** Before anything else asks for a program, and with a frame for each that has linked. */
  const linkDrawings = () => {
    if (!drawings || !programs) return;
    const streets = knobs.surfaces && surfaces!.surfaceStrength(camera.zoom) > 0;
    const linked = drawings.linkDrawings(gl, programs, camera, streets);
    if (linked !== drawingsLinked) drawDirty = true;
    drawingsLinked = linked;
  };
  /** How far beside its cells a person's drawing reaches (drawings/agents.ts), in cells. */
  const drawingReach = (): [number, number] => {
    const [wide, tall] = asciiBox(camera.zoom, dpr);
    return [(1.5 * wide) / cellDev().w, tall / cellDev().h];
  };
  /** Of `roadLayers`, the tiles on screen: the same object for as long as nothing has moved. */
  let shownLayers: { of: unknown[]; layers: RoadsModule.RoadLayers | undefined } | undefined;
  const layersShown = () => {
    const of = [roadLayers, placement, camera, roads];
    if (!shownLayers || of.some((part, i) => part !== shownLayers!.of[i]))
      shownLayers = {
        of,
        layers:
          roadLayers && placement && roads
            ? roads.layersInView(roadLayers, placement, targets!, view(), grid)
            : roadLayers,
      };
    return shownLayers.layers;
  };
  /** The last picture of what stands still (`fresh`), and what whoever moves over it needs of it. */
  let still:
    | {
        at: number;
        scene: SceneTarget;
        lighting: FrameLighting;
        crowned: boolean;
        lined: boolean;
        /** How much of what buildings and trees cast has come in (shadows.ts). */
        shadows: number;
      }
    | undefined;
  /** How long the display takes with such a picture (smoothed), and whether it is at one. */
  let stillCostMs = 0,
    stillPending = false;
  /** Whether the last frame kept to the interactive rate by itself. */
  let lightRan = false;
  const frame = (now: number) => {
    if (destroyed || lost) return;
    if (stillPending) {
      stillPending = false;
      stillCostMs = smooth(stillCostMs, stillCost(now, lastDraw));
    }
    lifePause.tick(now, lifeRunning());
    profiler?.begin(now);
    raf = requestAnimationFrame(frame);
    gpuTimer.poll();
    if (previousDraw && watch.watched() && !programs?.boot) {
      quality.sample({
        at: now,
        intervalMs: now - previousDraw.at,
        cpuMs: previousDraw.cpuMs,
        gpuMs: gpuTimer.milliseconds,
      });
    }
    previousDraw = undefined;
    // Zooming across a cell size step rebuilds the grid at the new size (density.ts).
    if (step !== undefined && cellStep(schedule, camera.zoom, step) !== step) {
      // A resize or new pixel ratio at the same moment gets no dissolve.
      if (!sizeDirty) beginMorph(now);
      sizeDirty = true;
    }
    if (sizeDirty) {
      sizeDirty = false;
      resize();
    }
    advanceFlight(now);
    advanceRide(now);
    const deviceDpr = window.devicePixelRatio || 1;
    // A tier with another pixel ratio or cell floor resizes the targets, so it waits for quiet.
    const nextTier = quality.decide(
      now,
      !flight && now - lastInput >= 1000,
      (tier) => Math.min(deviceDpr, TIERS[tier]!.knobs.maxDpr) + 100 * TIERS[tier]!.knobs.minCell,
    );
    if (nextTier !== undefined) {
      const nextKnobs = TIERS[nextTier]!.knobs;
      // Only a change in the pixel ratio actually drawn resizes the targets.
      if (Math.min(deviceDpr, nextKnobs.maxDpr) !== dpr) sizeDirty = true;
      if (nextKnobs.minCell !== knobs.minCell) {
        schedule = coarsened(fullSchedule, nextKnobs.minCell);
        sizeDirty = true;
      }
      knobs = nextKnobs;
      drawDirty = true;
      resetQualitySamples();
      emit('qualitychange', quality.state);
      if (sizeDirty) {
        sizeDirty = false;
        resize();
      }
    }
    if (cameraMoved) {
      cameraMoved = false;
      emit('camerachange', { ...camera });
    }
    updateSun(now);
    advanceNature(now);
    if (nextEra && targets && programs && tileCache.prepare(nextEra.era, camera, cssSize()))
      showEra(now, nextEra);
    if (sideSettle && now - movedAt >= SETTLE_MS && !cellDirty) syncView(viewTiles(), now);
    if (!targets || !programs || !themeRes) {
      profiler?.end();
      return;
    }
    if (!programs.boot) linkDrawings();
    let bootStage: BootStage | undefined;
    if (programs.boot) {
      bootStage = programs.boot.poll(now, knobs.shadows);
      if (bootStage === 'wait') {
        profiler?.end();
        return;
      }
      if (bootStage === 'full') {
        linkDrawings();
        beginMorph(now);
        programs.boot?.commit();
        drawDirty = true;
        resetQualitySamples();
      }
    } else if (
      programs.lite &&
      programs.upgrade?.(
        (programs.weak ? quality.choice === 'high' : knobs.shadows) && now - lastInput >= 1000,
      )
    ) {
      // Shadows and water depth arrive with the full select program. It waits for a
      // moment without input, for a tier that shows them, and on a weak machine to be asked for.
      beginMorph(now);
      drawDirty = true;
      resetQualitySamples();
    }
    // A pass went without its program: draw again once the compiler is free, as nothing else may.
    if (programs.waiting && !linking(programs)) {
      programs.waiting = false;
      drawDirty = true;
    }
    const woken = wave?.version;
    wave?.tick(now, {
      day: lampDay,
      lamps,
      bounds: viewBounds(),
      center: [camera.lng, camera.lat],
      zoom: camera.zoom,
      people: lifeAgents,
      still: !lifeRunning(),
      told: playbill.story ?? era,
    });
    if (wave?.version !== woken) drawDirty = true;
    power?.dawn(lampsDay());
    stepCuts(now);
    stepWish(now);
    stepFires(now);
    if (power?.busy) {
      const { version } = power;
      if (power.tick(now, !lifeActive(), 1000 * lifePause.time)) reportOutage(false);
      if (power.version !== version) drawDirty = true;
    }
    // It may also have ended without a word.
    tellOutage();
    const lightMoved =
      (mouseAt || flashlight?.beam) &&
      flashlight?.update(now, shineAt(), {
        camera,
        size: cssSize(),
        dpr,
        daylight,
        lively: lifeRunning(),
        reducedMotion,
      });
    if (lightMoved) lightMovedAt = now;
    // Where nothing else moves, the light alone is drawn again, over the picture as it is.
    const lightOnly = lightMoved && (reducedMotion || !watch.watched());
    const animating = animationDue(now, frameAnchor, Math.max(lastInput, carriedAt, lightMovedAt), {
      reducedMotion,
      watched: watch.watched(),
      light: framesLight,
    });
    const cursorPoint = lifeRunning() && !flight ? lifePointer(cssSize()) : undefined;
    if (cursorPoint && lifeHover.pointerPoint) {
      const cell = stepCell(schedule, step ?? 0);
      cursorEffects.move(
        lifeHover.pointerPoint,
        cursorPoint,
        now,
        { w: cell.width, h: cell.height },
        cursorRipplesEnabled(),
      );
    }
    const rolling = rollingGust(now);
    const aspect = cellDev().h / cellDev().w;
    const cursor =
      placement && lifeRunning() && !flight
        ? rolling
          ? cursorWindOf(rolling, placement, aspect, (metersPerCssPx(camera) * cellDev().w) / dpr)
          : cursorEffects.wind(placement, now, aspect)
        : undefined;
    cursorCrownDirty ||= cursorCrownActive && !cursor;
    // A moved camera waits for its interactive slot; discrete changes draw at once.
    const paced =
      cameraPending &&
      !drawNow &&
      !cameraDue(now, frameAnchor, { reducedMotion, watched: watch.watched() });
    if (
      drawNow ||
      drawDirty ||
      lightOnly ||
      (!paced && (cellDirty || animating || cursorCrownDirty))
    ) {
      drawNow = false;
      cameraPending = false;
      const time = (now - start) / 1000;
      const frameStart = performance.now();
      gpuTimer.begin(now);
      let cellsDrawn = false;
      if (cellDirty) {
        cellDirty = false;
        if (!shiftCells(now)) {
          drawCells(now);
          cellsDrawn = true;
          cellPassMs = smooth(cellPassMs, performance.now() - frameStart);
        }
      }
      const v = view();
      // Only the rivers have moved in them: labels, Life and whoever is clicked stay as they are.
      const risen = riverDirty;
      if (risen) drawMap(v);
      touching = touches?.now(now) ?? [];
      const ring = hold?.ring(now);
      if (ring) touching = [...touching, ring];
      carried = hand?.full
        ? hand.look(
            now,
            (at) => viewportFor(camera, cssSize()).unproject([...at]) as [number, number],
          )
        : undefined;
      if (carried) {
        carriedAt = now;
        touching = [...touching, touch!.bubbleOf(carried, camera.zoom)];
      }
      showers = clouds?.bursts(now) ?? showers;
      if (showers.length) touching = [...touching, ...clouds!.drawn(now)];
      // By the clock, like the rest here: a window without the focus still draws a light that moves.
      const lively = lifeActive() && !lost;
      const moths = lively && flashlight?.moths(now, asciiBox(camera.zoom, dpr));
      if (moths) touching = [...touching, moths];
      const nests = lively && !playbill.story?.quiet && chickens?.around(now);
      if (nests && nests.length) touching = [...touching, ...nests];
      if (lively && fireflies && !fireflies.idle(1 - daylight, camera.zoom))
        touching = [...touching, ...fireflies.drawn(now, fireflyScene(rolling))];
      const misty = mist > 0 || fog > 0;
      // Between two pictures of what stands still, only whoever moves is drawn again.
      const fresh =
        !still ||
        drawDirty ||
        cellsDrawn ||
        risen ||
        !!morph ||
        !!requestedFireworks ||
        drawnCamera !== camera ||
        !programs.ascii ||
        (!lightOnly &&
          stillDue(
            now,
            still.at,
            stillCostMs,
            folkloreQuads.length ||
              rolling ||
              (season?.fireworks && camera.zoom < FIREWORKS.hideZoom) ||
              touching.some(({ shake }) => shake) ||
              (misty && mistShows && mistTrail?.lively(now))
              ? LIVELY_FRAME_MS
              : STILL_FRAME_MS,
          ));
      if (!cellsDrawn) {
        const relabeled = names.relabel(
          gl,
          targets,
          themeRes,
          v,
          programs,
          selectedIndex(),
          hoverIndex,
          labelGrid,
        );
        if (relabeled !== undefined) {
          labelsForReport = relabeled;
          speechGeometry++;
        }
      }
      // Publish only the final overlay for this frame, including sub-cell visibility changes.
      if (labelsForReport || labelVisibilityDirty) {
        reportLabels(labelsForReport ?? names.inView(targets, v, labelGrid));
        labelsForReport = undefined;
        labelVisibilityDirty = false;
      }
      const playing = sceneNow(now);
      const stormy = playing && !reducedMotion && scenes!.windOf(playing.of, playing.time);
      const wind = stormy || worldWind(time);
      if (watch.watched() && !reducedMotion)
        cloudOffset = driftClouds(cloudOffset, wind, (now - lastCloudAt) / 1000, false);
      if (watch.watched() && !reducedMotion)
        gustOffset = carryGusts(gustOffset, wind, (now - lastCloudAt) / 1000);
      const drying = Math.max(0, now - wetAt) / 1000;
      wetness = stepWet(drying, wind);
      soak();
      dust = stepDust(dust, wetness.rain, drying);
      washed = stepWashed(washed, showers, drying);
      if (options.unpaved)
        dirtMud = stepMud(dirtMud ?? rainedBefore(), wetness.rain, drying, showerSlot());
      wetAt = now;
      stepWaters(drying);
      stepSights(now, drying, wind);
      // Nobody watches it, or the legend's focus has to stay plain to see: no light then.
      const strike =
        watch.watched() && !isFocused(focus) && !wave?.striking ? lightning() : undefined;
      const seen = strike && now - 1000 * strike.since >= (cuts?.calm ?? 0);
      flash = seen ? glowOf(strike, daylight, camera.zoom) : 0;
      if (flash > 0) struck = strike!.id;
      if (watch.watched() && !reducedMotion)
        mistOffset = driftClouds(mistOffset, wind, (now - lastCloudAt) / 1000, false, MIST.speed);
      flow = stepFlow(flow, wetness.rain, drying);
      if (runoff) runoff.flow = flow;
      else askForRunoff(wetness.rain);
      if (watch.watched() && !reducedMotion && mountain) {
        mountain.step((now - lastCloudAt) / 1000, wind, sharedTime());
        const parts = mouseAt && !flight && !ride && !isFocused(focus);
        mountain.move(parts ? groundAt(mouseAt!) : undefined, now, camera);
      }
      lastCloudAt = now;
      if (misty && !reducedMotion)
        mistTrail?.move(
          mouseAt && !flight && !ride ? groundAt(mouseAt) : undefined,
          now,
          camera.zoom,
        );
      // Tree crowns go over the cells, and sway every frame while the wind blows through them. Once
      // trees draw themselves, these only say what is under one: they stand still over their trunks.
      const hidden = still?.crowned === false;
      const swaying =
        !hidden &&
        knobs.crownSway &&
        !reducedMotion &&
        (wind.strength > 0 || !!cursor) &&
        hasCrowns(crownTiles) &&
        bandVisibility(CLASS_ZOOM.tree, camera.zoom) > 0;
      if (
        fresh &&
        placement &&
        (cellsDrawn || risen || cursorCrownDirty || (swaying && animating))
      ) {
        const crownStart = performance.now();
        timed('crowns', () =>
          crownPass(
            gl,
            programs!,
            targets!,
            v,
            placement!,
            crownTiles,
            time,
            hidden ? { ...wind, strength: 0 } : wind,
            knobs.crownSway && !hidden ? cursor : undefined,
            surfaces?.bareTrees(species(), nature),
          ),
        );
        crownPassMs = smooth(crownPassMs, performance.now() - crownStart);
      }
      if (fresh) {
        cursorCrownActive = !!cursor && knobs.crownSway;
        cursorCrownDirty = false;
      }
      fields?.look({
        bounds: viewBounds(),
        tiles: landTiles,
        calendar: cropCalendar,
        time: lifeActive() ? (stormSince ?? sharedTime()) : undefined,
        minutes: cityMinutes,
        midnight,
      });
      water?.settle(landTiles, restRiver, viewBounds());
      gatherPalay();
      // Life, then its lights and candle clocks, before select: grass ink follows this frame's
      // lamps (passes.ts frameLighting). Neither reads the select pass's output.
      const lifeStart = performance.now();
      timed('lifePass', () => drawLife(now, wind));
      lifeMs = smooth(lifeMs, performance.now() - lifeStart);
      stepFestive(wind);
      if (fresh) timed('lights', () => drawLights(cellsDrawn));
      const weather: Weather = {
        rain: wetness.rain,
        gloom: gloomOf(raining, wetness.rain),
        kind: raining,
        wet: wetness.wet,
        under: wetness.under,
        fall: wetness.fall,
        flood: floodHere(),
        dust: inPast() ? undefined : (dust ?? 0) * dustSeason(nature),
        washed,
        mud: wildlife?.mud,
        bursts: showers,
        year: nature,
        shed: sights?.shed,
        littered: stormy && !!sights?.shed,
        wind,
        gustOffset,
        ripples: lifeRunning() && placement ? cursorEffects.project(placement, now) : [],
        cursorWind: cursor,
        detail: cursorRipplesEnabled(),
        fish: fishLeap(),
        cloudCover: cover,
        cloudSeed: sky.seed,
        cloudDetail: cloudDetail(),
        // Where the mountain's own clouds stand, the ground is dark below those.
        cloudShadows: 1 - (mountain?.high(viewBounds()) ?? 0),
        cloudOffset,
        ...(placement?.world ? skyGrid(sky, placement.world) : {}),
        // Off wherever clouds are, and without the world grid its patches are anchored to.
        mist: knobs.clouds && placement?.world ? mist : 0,
        mistOffset,
        fog: knobs.clouds && placement?.world ? fog : 0,
        fogOffset: fogOffset(),
        fogLies: fogLies(),
        mistTrail: misty && placement && mistTrail ? mistTrail.project(placement, now) : [],
        lay: leavesLie(),
        ...(placement && wildlife && { leafWakes: wildlife.leaves.project(placement) }),
        mistDetail:
          knobs.clouds &&
          sky.meters / (2 ** camera.zoom * dpr) <= SKY.wrap / MIST.fineCells / SKY.detailPixels,
        windowShare,
        windowSpell,
        waterFeatures: knobs.waterDetail && !programs.lite,
        sunGlint: knobs.waterDetail && !programs.lite ? glint : 0,
        lampDay: lampsDay(),
      };
      const flare =
        placement && candleFlare ? candleFlare.uniforms(time, placement.toCell) : undefined;
      if (bootStage === 'grace') {
        // Tiles and cells keep coming; the screen waits for the full shaders or the grace to end.
        drawDirty = true;
      } else {
        if (fresh) {
          const lighting = frameLighting(
            programs,
            targets,
            v,
            grid,
            reducedMotion,
            daylight,
            weather,
            lampShow(),
            lifePause.time,
            folklorePacket,
            flare,
          );
          const shown = surfacesShow(v);
          if (shown) surfacesSince ??= now;
          // The streets' own shapes and light (roads.ts).
          const roadInfo = shown && roads && roadLayers && roads.roadProgram(gl, programs);
          if (roadInfo) roadsSince ??= now;
          // Once trees are drawn as characters, nothing else draws their crowns (drawings/trees.ts).
          const crowns = !(placement && roadLayers && drawings?.treesReady(gl, programs, camera));
          // Shadows in their own shapes (shadows.ts), as far as they have taken over from the cells'.
          const shadowInfo = roadInfo && knobs.shadows && roads!.shadowPrograms(gl, programs);
          if (shadowInfo) shadowsSince ??= now;
          const shadowsIn = shadowInfo
            ? roads!.shadowStrength(camera.zoom) *
              (reducedMotion ? 1 : surfaces!.surfaceArrival(now - shadowsSince!))
            : 0;
          timed('select', () =>
            selectPass(
              gl,
              programs!,
              targets!,
              themeRes!,
              v,
              grid,
              reducedMotion ? 0 : time,
              highlights(),
              knobs.groundWind ? wind : { ...wind, strength: 0 },
              sun,
              knobs.shadows,
              cropPass,
              knobs.groundWind ? cursor : undefined,
              lighting,
              knobs.waterDetail,
              1 - shadowsIn,
            ),
          );
          const surfacesIn = shown
            ? surfaces!.surfaceStrength(camera.zoom) *
              (reducedMotion ? 1 : surfaces!.surfaceArrival(now - surfacesSince!))
            : 0;
          timed('fixtures', () => drawFixtures(cellsDrawn));
          const glyphStart = profiler?.time();
          const cellBits = shown && surfaces!.surfaceCellBits(cropPass?.stage ?? -1);
          const roadsIn = !roadInfo
            ? 0
            : reducedMotion
              ? 1
              : surfaces!.surfaceArrival(now - roadsSince!);
          const scene = sceneTarget(gl, programs, v);
          const whole = coarseView(v, scene);
          const half = sceneView(v, scene),
            halfGrid = sceneGrid(grid);
          lastGlyphPass = {
            view: whole,
            grid,
            time,
            weather,
            lampShow: lampShow(),
            lifeTime: lifePause.time,
            folklore: folklorePacket,
            carnival:
              placement && carnivalBoosts
                ? carnivalBoosts.uniforms(time, placement.toCell)
                : undefined,
            flare,
            lighting,
            cover: cellBits
              ? {
                  strength: surfacesIn,
                  cellBits: roadInfo ? roads!.roadCellBits(cellBits) : cellBits,
                  ...(roadInfo &&
                    roads!.streetFills(
                      themeRes.map.tables,
                      theme.background,
                      roads!.roadStrength(camera.zoom) * roadsIn,
                    )),
                }
              : undefined,
          };
          drawGlyphPass(lastGlyphPass);
          if (glyphStart !== undefined) profiler!.add('glyph', profiler!.time() - glyphStart);
          drawDirty = false;
          if (morph) {
            const program = optionalProgram(gl, programs, 'morph', fullscreenVertex, morphFragment);
            if (
              program &&
              !reducedMotion &&
              watch.watched() &&
              morphPass(gl, programs, program, morph, half, halfGrid, now)
            ) {
              // Keep drawing until it has gone, at every display frame.
              drawDirty = true;
            } else endMorph();
          }
          // The characters read the strips also while the legend has something in focus, but not in
          // a tier without them: then the ground has the streets' own.
          if (!knobs.surfaces && programs.roads) {
            roads!.releaseRoads(gl, programs.roads);
            programs.roads = undefined;
          }
          const stripInfo =
            roadInfo ||
            (knobs.surfaces &&
              !programs.boot &&
              surfaces &&
              surfaces.surfaceStrength(camera.zoom) > 0 &&
              roads!.roadProgram(gl, programs));
          if (stripInfo && placement && roadLayers) {
            if (roadsIn < 1 && roadInfo) drawDirty = true;
            roads!.roadStripPass(
              gl,
              programs,
              stripInfo,
              targets,
              half,
              halfGrid,
              placement,
              layersShown()!,
              // How old the asphalt was in an earlier year nobody knows.
              inPast()
                ? undefined
                : { day: folkloreDate.epochDay + daysOn(now), crews: drawnLife?.asphalt },
            );
          }
          if (shown) {
            // Keep drawing until they have come in, whatever else stands still.
            if (!reducedMotion && surfaces!.surfaceArrival(now - surfacesSince!) < 1)
              drawDirty = true;
          }
          let drawShadows: (() => void) | undefined;
          // Trees shade the characters in every tier (drawings/clouds.ts), whatever the scene has.
          let shadows = shadowsIn;
          const shades =
            !knobs.shadows &&
            drawings &&
            roadLayers &&
            drawings.sunShade(camera, { sun, daylight, weather, focused: isFocused(focus) }) > 0;
          if ((shadowInfo || shades) && placement) {
            if (shadowInfo && !reducedMotion && surfaces!.surfaceArrival(now - shadowsSince!) < 1)
              drawDirty = true;
            const shadowFrame = {
              view: half,
              grid: halfGrid,
              placement,
              layers: layersShown()!,
              species: species(),
              sun,
              time: reducedMotion ? 0 : time,
              weather,
              lighting,
              touches: touching,
              onDark: theme === themes.dark,
              trees: !crowns,
              strength: shadowsIn,
            };
            drawShadows = shadowInfo
              ? () => roads!.shadowPass(gl, programs!, shadowInfo, targets!, shadowFrame)
              : () => {
                  shadows = +roads!.treeShadows(gl, programs!, targets!, shadowFrame);
                };
          }
          // The ground first, and then the shadows on it: also the ones under the crowns.
          if (!crowns)
            surfaces!.clearCrowns(gl, programs, targets, {
              view: half,
              grid: halfGrid,
              placement: placement!,
              layers: layersShown()!,
              theme: themeRes,
              background: theme.background,
              species: species(),
              moon,
              lighting,
              streets: !!roadInfo,
              focused: isFocused(focus),
            });
          drawShadows?.();
          // The boot shaders stand in for everything that needs a full program.
          if (!programs.boot) {
            const glow = bloomFrame(whole, targets, weather.rain, lighting, time);
            fireworksPass(
              gl,
              programs,
              themeRes,
              whole,
              grid,
              season?.fireworks,
              time,
              reducedMotion,
              wind,
              daylight,
              fireworkSites,
              requestedFireworks,
              glow && {
                framebuffer: glow.target.lit.framebuffer,
                viewport: glow.bloom.sparkViewport(glow.target, whole, grid),
                rows: glow.target.rows,
              },
              shellShare(),
            );
            requestedFireworks = undefined;
            if (glow)
              glow.bloom.bloomCompositePass(
                gl,
                programs,
                glow.programs,
                glow.target,
                half,
                halfGrid,
                glow.strength,
              );
            folklorePass(gl, programs, themeRes, whole, folkloreQuads, focus, time, reducedMotion);
          }
          // Straighten the cells' crowns, which have swayed until now.
          if (!crowns && !hidden) cursorCrownDirty = true;
          still = {
            at: now,
            scene,
            lighting,
            crowned: crowns,
            shadows,
            lined: !!(placement && roadLayers && drawings?.streetsLined(gl, programs, camera)),
          };
        }
        const { scene, lighting, crowned, lined, shadows } = still!;
        stepScreens(time);
        const drawn = drawings &&
          placement &&
          roadLayers && {
            view: v,
            grid,
            placement: placement,
            layers: layersShown()!,
            agents: agentsShown(),
            // Known before anything is drawn: whoever is left out has no shadow either.
            staged: festive?.draws,
            followed: ride?.find(lifeAgents)?.agent,
            puffs:
              lifeActive() && !playing?.of.quiet
                ? fields?.puffs.length
                  ? [...(drawnLife?.puffs ?? []), ...fields.puffs]
                  : drawnLife?.puffs
                : undefined,
            touches:
              fields?.touches.length ||
              wildlife?.touches.length ||
              sights?.touches.length ||
              fireTouches.length
                ? [
                    ...(sights?.touches ?? []),
                    ...(fields?.touches ?? []),
                    ...touching,
                    ...(wildlife?.touches ?? []),
                    ...fireTouches,
                  ]
                : touching,
            paddies: inPast() ? undefined : fields?.draw,
            runoff: stormsHere() ? runoff : undefined,
            waterLit: watered()?.lit({ view: v, weather, focused: isFocused(focus) }),
            light: flashlight?.beam,
            carried,
            // Without those the festive stage has livelier ones of.
            fixtures: festive?.others(shownFixtures()) ?? shownFixtures(),
            clock: {
              at: drawnLife?.signalClock ?? 0,
              runs: !!drawnLife && lifeActive(),
              offsets: signalShifts(),
              drawn: glide?.drawnClock,
            },
            cut: !!currentOutage(),
            decked: festive?.decks,
            beams: knobs.beams,
            blackout: currentOutage()?.fault ? true : stormy || shower ? false : undefined,
            fire: shining,
            screens: screens?.lit,
            unpowered: isDark,
            theme: themeRes,
            lighting,
            weather,
            sun,
            sunAt,
            shadows,
            daylight,
            moon,
            awake:
              fresh && !isFocused(focus)
                ? drawings.awakeRoofs(daylight, cityMinutes, options.cityLife, vigilNow())
                : undefined,
            homes: tellHomes(now),
            glow: {
              tiles: roadLayers.tiles,
              minutes: cityMinutes,
              now,
              life: options.cityLife,
              past: inPast(),
              still: reducedMotion,
              figures: folkloreQuads,
            },
            species: species(),
            tilt: tiltOf(tilt, v),
            facades: options.facades,
            indexOf: source.indexOf.bind(source),
            time: reducedMotion ? 0 : time,
            flooded: flooding() && waters!.depth,
            focused: isFocused(focus),
            held: focus.mask,
            heldLife: focus.life,
          };
        let printVehicles: (() => void) | undefined;
        asciiPass(gl, programs, scene, targets, {
          view: v,
          grid,
          labelGrid,
          label: themeRes.label,
          labelColor: themeRes.uniforms.label,
          rainColor: themeRes.uniforms.rain,
          crowned,
          lined,
          fresh,
          weather,
          moonlight: moonShown(moon, daylight),
          time,
          daylight,
          light: flashlight?.beam,
          flash,
          dark: [ramp(1 - daylight, 0.45, 0.85), lampShow() * ramp(1 - lampsDay(), 0.25, 0.8)],
          beams: drawings?.beamUniforms,
          focused: isFocused(focus),
          accent: themeRes.uniforms.accent,
          ...(drawn && {
            awake: drawn.awake,
            drawMud: (at) => mud?.draw(gl, programs!, { ...drawn, ...at }, sharedTime()),
            drawGround: (at) => {
              drawings!.drawGround(gl, programs!, targets!, { ...drawn, ...at });
              if (drawn.tilt) tiltRead ??= new drawings!.TiltRead();
              const before = tiltRead?.leans;
              tiltRead?.drew(programs!, at, v, drawn.tilt, speechGeometry);
              // Names move once their roofs have.
              if (tiltRead?.leans !== before) placeNames();
            },
            shadeGround: (at, ground, shake) =>
              drawings!.shadeGround(gl, programs!, targets!, { ...drawn, ...at }, ground, shake),
            drawWet: (at) => drawings!.drawWet(gl, programs!, targets!, { ...drawn, ...at }),
            ...(drawn.waterLit !== undefined && {
              drawRiver: (at) => water!.draw(gl, programs!, targets!, { ...drawn, ...at }),
            }),
            drawMoving: (at) => {
              const all = drawings!.leaning(programs!, { ...drawn, ...at });
              festive?.draw(gl, programs!, targets!, all);
              mountain?.drawUnder(gl, programs!, targets!, all, now);
              drawings!.drawMoving(gl, programs!, targets!, all);
              screens?.draw(gl, programs!, targets!, all);
              drawings!.tellSplashes(lifeAgents, now, {
                cue: (cue) => emit('cue', cue),
                feel: feelAt,
              });
              drawings!.tellGlare(feelAt);
              if (playing) scenes!.drawScene(gl, programs!, targets!, all, playing, reducedMotion);
              mountain?.drawTops(gl, programs!, targets!, all, now);
            },
            ...(playing && !reducedMotion && { shake: scenes!.shakeOf(playing.of, playing.time) }),
            printMoving: (at, given) => {
              const print = (over: boolean) =>
                drawings!.printMoving(gl, programs!, { ...drawn, ...at }, given, over);
              print(false);
              printVehicles = () => print(true);
            },
          }),
          font,
        });
        stillPending = fresh;
        streetTextPass(gl, programs, themeRes, theme, v, labelGrid);
        // Names lie on the ground, under the wheels.
        printVehicles?.();
        if (readyMs === null && drawableBuffers && !destroyed && !lost) {
          readyMs = performance.now() - createdAt;
          if (typeof performance.mark === 'function') performance.mark('atlas:ready');
          readyAt = now;
          emit('ready', { firstTileFrame: readyMs });
        }
        if (drawableBuffers) programs.boot?.drewTiles();
        if (
          detailReadyMs === null &&
          readyMs !== null &&
          !programs.boot &&
          (!programs.lite || programs.weak || !knobs.shadows) &&
          !destroyed &&
          !lost
        ) {
          detailReadyMs = performance.now() - createdAt;
          if (typeof performance.mark === 'function') performance.mark('atlas:detail');
          emit('detailready', { firstDetailFrame: detailReadyMs });
        }
      }
      gpuTimer.end();
      if (programs.demandWaitMs) {
        profiler?.add('shaderWait', programs.demandWaitMs);
        programs.demandWaitMs = 0;
      }
      const drewWhole = fresh && drawnCamera === camera && !cellsDrawn && !risen;
      const previousDrawAt = lastDraw;
      lastDraw = now;
      frameAnchor = nextAnchor(now, frameAnchor, frameInterval(now, lastInput, framesLight));
      drawnCamera = camera;
      drawnSize = cssSize();
      frameMs = smooth(frameMs, performance.now() - frameStart);
      const lightRun = framesLight && animating && !cellsDrawn;
      const light = lightPace.drew(now, {
        // What stands still is drawn again as often at either rate, so it doesn't count.
        cpuMs: drewWhole ? undefined : performance.now() - frameStart,
        gpuMs: gpuTimer.milliseconds,
        // The first light frame follows an idle-rate gap, which says nothing.
        gapMs: lightRun && lightRan ? now - previousDrawAt : undefined,
        stillMs: stillCostMs,
      });
      lightRan = lightRun;
      framesLight =
        light &&
        (now - rideMovedAt < ACTIVE_MS ||
          // Moths and fireflies, which stay, are slow.
          touching.some(({ draw, seconds }) => draw && seconds < Infinity) ||
          wetness.rain > 0 ||
          outpacesIdle(
            Math.max(posed().fastest, wildlife?.fastest ?? 0, fields?.fastest ?? 0),
            metersPerCssPx(camera) / dpr,
          ));
      // Only whole pictures say what the tier costs: the rest are only whoever moves.
      if (!qualityWarmupDraw && fresh)
        previousDraw = { at: now, cpuMs: performance.now() - frameStart };
      qualityWarmupDraw = false;
      profiler?.draw(performance.now() - frameStart, agentsDrawn);
      drawTimes.push(now);
    }
    while (drawTimes.length > 0 && drawTimes[0]! <= now - 1000) drawTimes.shift();
    // The cell targets keep the last drawn frame, so a pick doesn't need a redraw.
    picker.issue({
      fbo: targets.cellFbo,
      attachment: gl.COLOR_ATTACHMENT2,
      cols: targets.cols,
      rows: targets.rows,
      dpr,
      grid: {
        shiftX: grid.shiftX,
        shiftY: grid.shiftY,
        cellWidth: cellDev().w,
        cellHeight: cellDev().h,
      },
      footOf,
      camera: { ...(drawnCamera ?? camera) },
      size: drawnCamera ? drawnSize : cssSize(),
      generation: targetsGeneration,
    });
    if (readyMs !== null && !host.started && mapSettled(now)) scheduleHost();
    readClasses(now);
    tiltRead?.read(gl, programs, readback, now);
    lookInView(now);
    // Deliver reads after drawing and issuing prioritized picks/class queries so a slow
    // frame cannot consume freshly confirmed speech before it is published.
    readback.poll();
    const raster = lifeRaster(targets);
    if (lastDraw !== -Infinity && !programs.boot) prebuildGlyphs();
    lifeHover.update(
      lifeHover.hasPointer &&
        !programs.boot &&
        (lifeShown || folkloreQuads.length > 0 || waterInReach()) &&
        lifeActive() &&
        !playbill.story?.quiet &&
        !flight &&
        watch.watched()
        ? {
            targets,
            generation: drawnLife?.generation,
            grid: {
              shiftX: grid.shiftX,
              shiftY: grid.shiftY,
              cellWidth: cellDev().w,
              cellHeight: cellDev().h,
            },
            dpr,
            reach: drawingReach(),
            geometry: `${targetsGeneration}/${speechGeometry}/${(drawnCamera ?? camera).lng}/${(drawnCamera ?? camera).lat}/${(drawnCamera ?? camera).zoom}/${grid.originCol}/${grid.originRow}/${grid.shiftX}/${grid.shiftY}/${dpr}/${cellDev().w}/${cellDev().h}`,
            revision: raster?.revision ?? 0,
            owners: raster?.owners ?? EMPTY_OWNERS,
            life: raster?.life ?? EMPTY_LIFE_CELLS,
            agents: lifeAgents,
            holds: handsOn(),
            folklore: folkloreQuads,
            hidden: tiltRead?.hidden,
            // Nothing on the ground is to be pointed at where a building leans over it.
            thing: (point) =>
              fireSight?.labelAt(groundAt(footOf(point)), characterMeters(camera)) ??
              (tiltRead?.at(point)?.built
                ? undefined
                : (sights?.labelAt(groundAt(point), characterMeters(camera)) ?? waterNamed(point))),
            labelsCover: (point) =>
              labelsCoverPoint(targets!, point, dpr, {
                shiftX: labelGrid.shiftX,
                shiftY: labelGrid.shiftY,
                cellWidth: view().labelDev.w,
                cellHeight: view().labelDev.h,
              }),
          }
        : null,
      performance.now(),
    );
    reportCues('speech', performance.now());
    reportCues('emoji', performance.now());
    reportTouchMoods();
    reportFestiveBubbles(performance.now());
    profiler?.end();
  };
  raf = requestAnimationFrame(frame);

  // A lost context (GPU reset, too many contexts, a backgrounded mobile tab) takes every GPU
  // handle with it. Ask for it back, then rebuild everything; the tiles are fetched again.
  const onContextLost = (event: Event) => {
    event.preventDefault();
    if (lost) return;
    lost = true;
    endRide('lost');
    clearTaps();
    readyMs = null;
    detailReadyMs = null;
    drawableBuffers = false;
    // Their handles went with the context.
    morph = undefined;
    bloomTarget = undefined;
    lastGlyphPass = undefined;
    tiltRead = undefined;
    cancelHostTurn();
    if (!host.started) host.clearTiles();
    lastCloudAt = performance.now();
    clearFolklore();
    host.invalidateFrame();
    names.clear();
    reportLabels([]);
    clearLifePointer();
    lifePause.tick(performance.now(), false);
    speech.clear();
    emoji.clear();
    canvas.style.cursor = hoverCursor = '';
    hoverIndex = 0;
    emit('hover', { featureId: null, feature: null, point: null });
    cancelAnimationFrame(raf);
    if (programs) deletePrograms(gl, programs);
    programs = undefined;
    surfacesSince = undefined;
    stillPending = false;
    stillCostMs = 0;
    roadsSince = undefined;
    shadowsSince = undefined;
    dropGlyphs(false);
    targets = undefined;
    targetsGeneration++;
    readback.reset(true);
    gpuTimer.reset(true);
    resetQualitySamples();
    profiler?.reset();
    tileCache.suspend();
    fixtures = [];
    fixtureInputs = [];
    cachedUtilities([]);
    fixturesKey = '';
    emit('fixtureschange', { streetlights: false, trafficSignals: false, utilities: false });
    emit('contextlost', undefined);
  };
  const onContextRestored = () => {
    if (!lost || destroyed) return;
    lost = false;
    lastCloudAt = performance.now();
    lifePause.tick(performance.now(), lifeRunning());
    resetQualitySamples();
    gpuRenderer = readGpuRenderer();
    programs = createPrograms(gl, options.fullUniforms, options.holdBootShaders);
    gpuTimer = createGpuTimer();
    tileCache.resume();
    // `resize` rebuilds the theme resources and render targets.
    sizeDirty = true;
    cellDirty = true;
    raf = requestAnimationFrame(frame);
    emit('contextrestored', undefined);
  };
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);

  // The map moves on its own only while someone can watch it (pacing.ts); back in view, the
  // agents carry on from where they stood.
  const watch = watchVisibility(canvas, (watched) => {
    lastCloudAt = performance.now();
    resetQualitySamples();
    if (!watched) {
      dropHold();
      clearLifePointer();
      // The map stands still from here on, and must not stay as lightning or a broken line lit it.
      if (flash > 0 || power?.outage?.fault) drawDirty = true;
      power?.douse();
      // Nor does its thunder wait for whoever comes back.
      struck = undefined;
    }
    lifePause.tick(performance.now(), watched && lifeActive() && !lost);
    if (!watched) {
      speech.clear();
      emoji.clear();
    }
  });

  /** Input moved the camera since the last frame: `camerachange` goes out once, from `frame`. */
  let cameraMoved = false;
  /** Move the camera; input (`batched`) tells of it once a frame, however many events came. */
  const applyCamera = (next: CameraState, batched = false) => {
    clearTaps();
    clearLifePointer();
    speech.clear();
    emoji.clear();
    camera = clampCamera(next, limits, dpr > 0 ? cssSize() : undefined);
    cellDirty = true;
    cameraPending = true;
    lastInput = performance.now();
    if (batched) cameraMoved = true;
    else emit('camerachange', { ...camera });
  };

  /** Input takes over from any flight. */
  const byUser =
    <A extends unknown[]>(action: (...args: A) => void) =>
    (...args: A) => {
      flight = null;
      action(...args);
      emit('input', { ...camera });
    };

  const labelOver = (point: readonly [number, number]) =>
    labelsCoverPoint(targets!, point, dpr, {
      shiftX: labelGrid.shiftX,
      shiftY: labelGrid.shiftY,
      cellWidth: view().labelDev.w,
      cellHeight: view().labelDev.h,
    });
  /** Whether a name is over what stands in the street at a point, or a building that leans. */
  const covered = (point: readonly [number, number]) =>
    labelOver(point) || tiltRead?.at(point)?.built;
  /** Who is where in the picture on screen, for a click or a hold. */
  const shownFrame = (): TapCaptureFrame | undefined => {
    const target = targets,
      raster = target && lifeRaster(target);
    if (
      !raster ||
      playbill.story?.quiet ||
      drawnLife?.generation === undefined ||
      drawnLife.tapFrame === undefined
    )
      return;
    return {
      targets: target,
      grid: {
        shiftX: grid.shiftX,
        shiftY: grid.shiftY,
        cellWidth: cellDev().w,
        cellHeight: cellDev().h,
      },
      dpr,
      reach: drawingReach(),
      geometry: `${speechGeometry}`,
      owners: raster.owners,
      crowdMask: raster.crowdMask,
      life: raster.life,
      agents: lifeAgents,
      generation: drawnLife.generation,
      frame: drawnLife.tapFrame,
      folklore: folkloreQuads,
      hidden: tiltRead?.hidden,
      labelsCover: labelOver,
    };
  };

  /** Where a point on the canvas is on the ground, by the picture on screen. */
  const groundAt = (point: readonly [number, number]) =>
    viewportFor(drawnCamera ?? camera, drawnCamera ? drawnSize : cssSize()).unproject([
      ...point,
    ]) as [number, number];

  const handMap: HandMap = {
    groundAt,
    generation: () => drawnLife?.generation,
    zoom: () => camera.zoom,
    find: (id) => lifeView()?.agents.find(({ inspectionId }) => inspectionId === id),
    shown: (id) => posed().agents.some(({ inspectionId }) => inspectionId === id),
    drop: dropHold,
    stir: (stirred, at) => touches!.add(stirred, at),
    heard: (what) => emit('interact', what),
  };
  /** The streetlight under a point, where it is dark enough for it to burn. */
  const lampAt = (
    point: readonly [number, number],
    pointerType: string,
  ): LampFixture | undefined => {
    if (!power || !touch || !placement || camera.zoom < touch.TOUCH_ZOOM) return;
    if (!targets || flight || lost || inPast() || covered(point)) return;
    // As far as its head reaches and a little further: a finger is not as sure as a mouse. From far
    // out that would be most of the street and the houses along it.
    const [wide, tall] = asciiBox(camera.zoom, dpr),
      least = (pointerType === 'mouse' ? 12 : 20) * dpr,
      most = (LAMP_REACH_M / metersPerCssPx(camera)) * dpr;
    const reach = [
      Math.min(most, Math.max(2 * wide, least)) / cellDev().w,
      Math.min(most, Math.max(1.5 * tall, least)) / cellDev().h,
    ] as const;
    return power.lampAt(wokenFixtures(), groundAt(point), placement.toCell, reach, lampDay);
  };
  /** The traffic light a click there is for, unless a streetlight is nearer. */
  const signalAt = (point: readonly [number, number], pointerType: string) => {
    if (!touch || !placement || !lifeActive() || camera.zoom < touch.TOUCH_ZOOM) return;
    if (!targets || flight || lost || covered(point)) return;
    const shown = viewportFor(drawnCamera ?? camera, drawnCamera ? drawnSize : cssSize());
    const [wide, tall] = asciiBox(camera.zoom, dpr);
    const sight = {
      project: (at: readonly [number, number]) => shown.project([...at]) as [number, number],
      box: [wide / dpr, tall / dpr],
      meters: metersPerCssPx(camera),
      walk: !!programs?.roads,
    } as const;
    return lights!.under(fixtures, point, sight, pointerType !== 'mouse', () =>
      lampAt(point, pointerType),
    );
  };
  const powerOut = () => !!power?.outage && power.outage.back === undefined;
  /** What `outagechange` last told. */
  let toldOut = false;
  const tellOutage = () => {
    if (powerOut() === toldOut) return;
    toldOut = !toldOut;
    emit('outagechange', toldOut);
  };
  const reportOutage = (on: boolean) => {
    const { lamp, fault } = power!.outage!;
    const [lng, lat] = fault?.at ?? lamp;
    const crowd = power!.crowd(lifeAgents);
    emit('interact', { kind: 'outage', on, crowd, ...(fault && { cause: 'storm' }), lng, lat });
    tellOutage();
  };
  /** The streets of the whole window: a block may go on past the screen. */
  const streetsAround = () =>
    tileCache.tilesToDraw(windowTiles.camera, windowTiles.size, false).flatMap((tile) => {
      const loaded = tile.z >= LIFE_TILE_MIN_ZOOM && tileCache.get(tile);
      return loaded ? [{ tile, life: loaded.life }] : [];
    });
  const cutPower = (from: Mains) => {
    power!.cut(from, streetsAround(), performance.now(), !lifeActive());
    drawDirty = true;
    reportOutage(true);
  };
  /** What a hold there takes the power by: a traffic light at any hour, or a streetlight that burns. */
  const mainsAt = (point: readonly [number, number], pointerType: string): Mains | undefined => {
    if (!power?.whole || inPast()) return;
    const light = signalAt(point, pointerType);
    if (light) return power.mainsOf(light.signal, fixtures);
    const lamp = lampAt(point, pointerType);
    return lamp && power.mayCut(lamp) ? lamp : undefined;
  };
  /** A brownout that is asked for, until it has begun or come to nothing (power/wish.ts). */
  let wish: Wish | undefined;
  const stepWish = (at: number) => {
    if (!wish) return;
    if (!stormsHere() || powerOut()) wish = undefined;
    // While the light is still on its way back there is no other.
    else if (power?.whole && !flight) {
      const placed = options.cityLife?.signals?.add?.map(({ position }) => position) ?? [];
      const scene = { now: at, camera, bounds: viewBounds(), fixtures, placed, fly: flyTo };
      const from = power.beginsAt(wish, scene);
      if (from === undefined) return;
      wish = undefined;
      if (from) cutPower(from);
    }
  };
  const switchLamp = (lamp: LampFixture) => {
    const [lng, lat] = lamp.base;
    const went = power!.press(lamp, performance.now(), !lifeActive());
    drawDirty = true;
    if (went === 'cut') return cutPower(lamp);
    if (went === 'back') return reportOutage(false);
    if (!went) return;
    emit('interact', { kind: 'lamp', on: went === 'on', lng, lat });
    // Now and then someone looks up.
    if (Math.random() < 0.4) feelAt([lng, lat], [went === 'on' ? 'happy' : 'confused'], 12, 1);
  };

  /** Who takes what a hold is on, each by its own rules. */
  const takers: {
    [Act in HoldThing['act']]?: (
      thing: Extract<HoldThing, { act: Act }>,
      point: [number, number],
      pointerType: string,
    ) => Grip | undefined;
  } = {
    pet: (...on) => hand!.take(...on),
    lift: (...on) => hand!.take(...on),
    brownout(_thing, point, pointerType) {
      const from = mainsAt(point, pointerType);
      if (!from) return;
      cutPower(from);
      return { end() {} };
    },
    // It can't be led: a drag lets go of the cloud, which finishes by itself, and pans the map.
    rain({ at }) {
      const now = performance.now();
      const release = clouds?.start(at, camera.zoom, worldWind((now - start) / 1000), now);
      return release && { end: () => release(performance.now()) };
    },
  };

  /** What a press that stays put is on (touch/hold.ts), and which part takes it. */
  const holdMap: HoldMap = {
    whoAt(point, reach) {
      const shown = shownFrame();
      if (!shown || nameHides(point, shown) || folkloreHit(folkloreQuads, point, dpr)) return;
      const [across, down] = shown.reach!;
      const { agent } = pointedAgent(point, { ...shown, reach: [across * reach, down * reach] });
      return agent && describeAgent(agent) ? agent : null;
    },
    find: (id) => lifeAgents.find(({ inspectionId }) => inspectionId === id),
    seen(agent, done) {
      const shown = shownFrame(),
        mine = hold;
      if (!shown) return;
      const { generation, frame } = shown;
      const at = [agent.lng, agent.lat] as const;
      captureTap(
        onScreen(at),
        { generation, frame, at, pointer: 'hold', cellMeters: 1 },
        shown,
        readback,
        gl.COLOR_ATTACHMENT0,
        () => hold === mine,
        ({ agent: found }) => done(found !== undefined),
      );
    },
    groundAt,
    groundAct: (point, pointerType) => (mainsAt(point, pointerType) ? 'brownout' : 'rain'),
    take(thing, point, pointerType) {
      const grip = takers[thing.act]?.(thing as never, point, pointerType);
      if (!grip) return;
      emit('input', { ...camera });
      if (!grip.move) return grip;
      canvas.style.cursor = 'grabbing';
      return {
        move(at) {
          carriedAt = performance.now();
          grip.move!(at);
        },
        end(broken) {
          canvas.style.cursor = hoverCursor = '';
          grip.end(broken);
        },
      };
    },
  };

  /** The picture round a place, to be read back from these cells (touch/ground.ts). */
  const groundFrame = (
    at: readonly [number, number],
    cells: GroundFrame['targets'],
  ): GroundFrame => {
    const perPx = metersPerCssPx(camera) / dpr;
    return {
      targets: cells,
      cell: placement!.toCell(...at),
      cellMeters: [cellDev().w * perPx, cellDev().h * perPx],
      attachments: [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT2],
      featureAt: (index) => source.feature(index) ?? null,
      flooded: flooding() ? waters!.depth(...at) : 0,
    };
  };

  /** A quick drag lets the wind loose along its way, and whatever lies there flies (touch/gust.ts). */
  const blow = ({ from, to, speed }: Flick) => {
    if (!touch || !targets || !placement || !handsOn()) return;
    const at = performance.now();
    const { zoom } = camera;
    const roll = gusts!.blow(groundAt(from), groundAt(to), speed, zoom, at);
    if (!roll) return;
    const middle = touch.middleOf(roll);
    touch.readWay(readback, roll, groundFrame(middle, targets), (patch) => {
      if (!lifeActive() || lost) return;
      const { touches: flying, ...heard } = touch!.carry(roll, patch, {
        zoom,
        night: 1 - daylight,
        past: inPast(),
        dry: !rainOnLife(),
        kite: touching.some(({ key }) => key === 'kite'),
        straw: { share: nature.dry, at: skyMeters(sky, middle) },
      });
      touches!.add(flying, at);
      drawDirty = true;
      const [lng, lat] = middle;
      emit('interact', { kind: 'gust', ...heard, again: touches!.press('gust', at), lng, lat });
    });
  };

  /** What fireflies go by; `gust` is the visitor's. */
  const fireflyScene = (gust: FireflyScene['gust']): FireflyScene => {
    const light = flashlight?.shines();
    return {
      zoom: camera.zoom,
      bounds: viewBounds(),
      tiles: crownTiles,
      fixtures: shownFixtures(),
      minutes: cityMinutes,
      night: 1 - daylight,
      rain: rainOnLife(),
      wind: windStrength(prevailingWind(life.wind, options.climate, weatherMonth), shower),
      light: light && { at: light.at, radius: light.radiusM },
      mouse: mouseAt && !flashlightOn && !isFocused(focus) ? groundAt(mouseAt) : undefined,
      gust,
    };
  };

  /** What a tap was on, by the picture it was in: a copy, so the camera may move on meanwhile. */
  const readTapped = (
    at: readonly [number, number],
    target: CellTargets,
    done: Parameters<typeof TouchModule.readGround>[3],
    seen?: Seen,
  ) => {
    // Where no leaves are seen, the crown that the cells have there leans elsewhere, or behind a house.
    const bare = seen && (seen.built || !seen.leaves);
    touch!.readGround(readback, at, groundFrame(at, bare ? { sub: target.subBase } : target), done);
  };
  /** A part of a landmark opens the landmark's facts, as it does for the picker. */
  const factual = (feature: FeatureInfo) =>
    interactive((feature.parentId && source.featureById(feature.parentId)) || feature);
  /** Whether a tap is the streetlight's, if there is one: not where what is under it has facts. */
  const lampAnswers = (lamp: LampFixture | undefined, feature: FeatureInfo | null) => {
    if (!lamp || (feature && factual(feature))) return false;
    if (!lost && !destroyed && !inPast()) switchLamp(lamp);
    return true;
  };

  /** A storm drain was clicked (storm/drains.ts): whoever is near is glad that the water goes down. */
  const answerDrain = ({ did, at }: DrainTap, tap: Parameters<TapQueue['add']>[0]) => {
    const [lng, lat] = at;
    drawDirty = true;
    emit('interact', { kind: 'drain', did, lng, lat });
    if (did === 'plop') return taps.add({ ...tap, ground: 'water' });
    if (did === 'raked') return feelAt(at, ['thumbs'], 14, 1);
    feelAt(at, ['happy', 'cheers', 'thumbs'], 40, 2, 'drained');
  };

  /**
   * A tap on nobody: whatever is there may answer (touch.ts), once it has been read back, or the
   * light it is for, at what was `seen` there. False where nothing can be read, and the
   * tap is only the simulation's.
   */
  const tapGround = (
    tap: Parameters<TapQueue['add']>[0],
    target: CellTargets,
    standing: () => boolean,
    lamp: LampFixture | undefined,
    light: ReturnType<typeof signalAt>,
    seen?: Seen,
  ): boolean => {
    if (!touch || !placement || camera.zoom < touch.TOUCH_ZOOM) return false;
    readTapped(tap.at, target, (ground, feature) => {
      // A lamp's own switch is at its head; what the season has hung beside that answers for itself.
      if (lamp && standing() && tapFestive({ at: tap.at, lamp: true })) return;
      if (lampAnswers(lamp, feature) || !standing()) return;
      const at = performance.now();
      // A crown hides whatever is under it, and is what was clicked.
      if (light && ground?.kind !== 'crown') {
        if (feature && factual(feature)) return;
        const { seed, midBlock, base } = light.signal;
        // It shows the click before its junction answers.
        touches!.add([touch!.pressed(light.signal)], at);
        drawDirty = true;
        // One without power has nothing to change, but that.
        if (power?.pressLight(light.signal, at, false)) reportOutage(false);
        else taps.add({ ...tap, signal: { seed, midBlock } }, { at: base });
        return;
      }
      const [lng, lat] = tap.at;
      // On a farm the water ripples and whoever is out waves, all by themselves (fields/).
      const field = ground?.kind === 'grass' ? fields?.under(tap.at) : undefined;
      if (!field && tapFestive({ at: tap.at, ground: ground?.kind, feature })) return;
      if (field && field !== 'crop') {
        const wet = field === 'water';
        if (wet) emit('interact', { kind: 'water', lng, lat });
        taps.add(wet ? { ...tap, ground: field } : tap);
        return;
      }
      const drain =
        ground && ground.kind !== 'flood'
          ? undefined
          : drains?.tap(tap.at, characterMeters(camera));
      if (drain) return answerDrain(drain, tap);
      // Rainwater ripples as well, and carries that off. Nothing falls or starts there.
      const stream = ground ? undefined : waterInReach()?.at(lng, lat, characterMeters(camera));
      if (stream) {
        touches!.add([touch!.ripple(tap.at, stream)], at);
        drawDirty = true;
        emit('interact', { kind: 'water', lng, lat });
        taps.add({ ...tap, ground: 'water' });
        return;
      }
      const falls = fallsAt(tap.at, showers, wetness ?? { rain: currentRain(), wet: 0 });
      const reaction =
        ground &&
        touch!.react(ground, {
          zoom: camera.zoom,
          night: 1 - daylight,
          minutes: cityMinutes,
          wind: worldWind((at - start) / 1000),
          past: inPast(),
          straw: { share: nature.dry, at: skyMeters(sky, tap.at) },
          dark: isDark(tap.at),
          mud: mud?.at([lng, lat], sharedTime()) ?? 0,
          tree: surfaces?.treeAt(crownTiles, tap.at, species(), nature),
          drips: dripping(falls.wet, falls.rain),
          dust: inPast() ? 0 : (dust ?? 0) * dustSeason(nature) * dustLeft(washed, tap.at),
          factual,
          rings: ({ id, parentId }) =>
            !!options.cityLife?.sounds?.bells?.places.some((at) => at === id || at === parentId),
          again: touches!.press(touch!.nameOf(ground), at),
        });
      if (!reaction) {
        taps.add(tap);
        return;
      }
      touches!.add(
        reaction.touches.map((one) => (one.layer === 'over' ? { ...one, high: seen?.high } : one)),
        at,
      );
      if (ground.kind === 'crown') fireflies?.scatter({ at: tap.at, radius: 2 }, at);
      drawDirty = true;
      const answer = () => emit('interact', { ...reaction.reply, lng, lat });
      // A lawn is also where rice falls and fireworks start, which are heard instead.
      const lawn = ground.kind === 'grass';
      if (!lawn) answer();
      taps.add({ ...tap, ground: ground.kind }, lawn ? { otherwise: answer } : undefined);
    });
    return true;
  };

  const detachInput = attachInput(canvas, {
    pan: (dx, dy, pinch) => {
      if (ride) {
        if (pinch) return;
        // A tap that slips a little still arrives here first.
        const at = performance.now();
        const more = at - pull.at < FOLLOW.pullMs;
        pull = { x: dx + (more ? pull.x : 0), y: dy + (more ? pull.y : 0), at };
        if (Math.hypot(pull.x, pull.y) < TAP_SLOP) return;
        endRide();
      }
      byUser(() => applyCamera(panBy(camera, dx, dy), true))();
    },
    zoom: byUser((delta: number, anchor: [number, number]) => {
      const zoom = Math.min(limits.maxZoom, Math.max(limits.minZoom, camera.zoom + delta));
      ride?.keepZoom();
      // Whoever is followed stays in the middle.
      applyCamera(zoomAround(camera, zoom, ride ? [0, 0] : anchor), true);
    }),
    mouse: (point) => (mouseAt = point),
    pointerActivity: (left) => {
      tapPointer = { revision: tapPointer.revision + 1, left };
    },
    hover: (point) => {
      if (point && !flight && !ride && lifeRunning()) {
        lifeHover.pointer(point);
        const at = dpr > 0 ? lifePointer(cssSize()) : undefined,
          css = stepCell(schedule, step ?? 0);
        if (at)
          cursorEffects.move(
            point,
            at,
            performance.now(),
            { w: css.width, h: css.height },
            cursorRipplesEnabled(),
          );
      } else clearLifePointer();
      if (point && ride?.kind === 'dog' && !flight && lifeRunning()) leash = point;
      if (point && !ride) {
        pointerOver = true;
        picker.hover(point);
      } else clearHover();
    },
    poking: (point, pointerType) =>
      poking(point, performance.now()) ||
      cloudAt(point) ||
      screenAt(point, pointerType) ||
      (!tapFactual && !!(lampAt(point, pointerType) || signalAt(point, pointerType))),
    flick: blow,
    press: (point, pointerType) => {
      dropHold();
      if (!touch || !handsOn() || cloudAt(point)) return;
      holdGeneration = drawnLife?.generation;
      return (hold = new touch.Hold(point, pointerType, holdMap));
    },
    tap: (point, pointerType) => {
      const eligible =
        lifeActive() &&
        !flight &&
        !lost &&
        targets &&
        drawnLife?.generation !== undefined &&
        drawnLife.tapFrame !== undefined;
      const target = targets;
      const source = drawnLife;
      // Where the tap lands on the map as drawn, even while a newer camera waits to draw: on the ground
      // seen there, or where the building seen there stands.
      const ground = groundAt(point),
        seen = tiltRead?.at(point),
        at = groundAt(seen?.foot ?? point);
      const epoch = tapEpoch;
      const geometry = speechGeometry;
      const capturedCamera = camera;
      const shown = shownFrame();
      // In a storm its rides stand still, and none of them is told to go faster.
      const carnival =
        placement && !storming() && tapCarnivalFixture(fixtures, [at[0], at[1]], placement.toCell);
      const candle = placement && tapCandleFixture(fixtures, [at[0], at[1]], placement.toCell);
      const light = eligible ? signalAt(point, pointerType) : undefined;
      const lamp = light ? undefined : lampAt(point, pointerType);
      const signal = light && { seed: light.signal.seed, midBlock: light.signal.midBlock };
      tapFollowed = tapFactual = false;
      if (blowCloud(point) || pressScreen(point, pointerType)) return;
      const falls = splashFalls([at[0], at[1]]);
      wildlife?.poke(at);
      fields?.poke(at);
      if (!reducedMotion) mistTrail?.clearing(ground, performance.now(), camera.zoom);
      picker.click(point);
      // No fish leap where it comes down.
      if (falls) return;
      if (!eligible || !target || !source || !shown) {
        // The light is no part of Life: it answers without it.
        if (lamp && target)
          readTapped([at[0], at[1]], target, (_ground, feature) => lampAnswers(lamp, feature));
        return;
      }
      const agents = lifeAgents;
      const missing = leftOut;
      const standing = () =>
        epoch === tapEpoch &&
        lifeActive() &&
        !flight &&
        !lost &&
        drawnLife?.generation === source.generation;
      const current = () =>
        standing() &&
        targets === target &&
        speechGeometry === geometry &&
        camera === capturedCamera;
      rideHeldUntil = performance.now() + FOLLOW.tapHoldMs;
      const reading = captureTap(
        point,
        {
          generation: source.generation!,
          frame: source.tapFrame!,
          at: [at[0], at[1]],
          pointer: pointerType,
          pointerRevision: tapPointer.revision,
          cellMeters: metersPerCssPx(camera) * lifeCell().width,
          // Beside it, whoever is near comes first.
          ...(light?.on && { signal }),
          ...(carnival && { carnival }),
          ...(candle && { candle }),
          ...(fireworkTapEligible(season?.fireworks, emojiSunAltitude ?? 90) && { firework: true }),
        },
        shown,
        readback,
        gl.COLOR_ATTACHMENT0,
        current,
        (tap) => {
          rideHeldUntil = 0;
          drawDirty = true;
          const at = performance.now();
          const placed = tap.crowd || tap.folklore || light?.on || tap.carnival || tap.candle;
          // Whoever is poked again has moved a little since, or the camera has with them.
          const again =
            tap.agent === undefined && !placed && poking(point, at)
              ? agents.findIndex((agent) => pokedAs(agent) === poked!.id)
              : -1;
          const who = tap.agent ?? (again < 0 ? undefined : again);
          const agent = who === undefined ? undefined : agents[who];
          const id = agent && pokedAs(agent);
          poked = id === undefined ? undefined : { id, point, at };
          const of =
            agent || placed
              ? tapFestive({
                  at: tap.at,
                  agent,
                  crowd: !!tap.crowd,
                  placed: tap.candle ? 'candle' : tap.carnival ? 'carnival' : undefined,
                })
              : undefined;
          if (!agent) {
            const lit = tap.crowd || tap.folklore ? undefined : light;
            // A ride that stands still in the rain only rocks: it is not told to go faster.
            if (!lit && (of === 'ride-rocks' || of === 'canvas')) return;
            // What is drawn there says whether it is the light's.
            const open = { ...tap, signal: undefined };
            if ((placed && !lit) || !tapGround(open, target, standing, lamp, lit, seen))
              taps.add(tap);
            return;
          }
          if (agent.fowl) {
            const scene = { minutes: cityMinutes, dark: isDark(tap.at), zoom: camera.zoom };
            const crow = chickens?.press(agent, at, scene);
            if (crow) emit('interact', crow);
            return;
          }
          if (followable(agent)) {
            tapFollowed = true;
            startRide(agent);
          }
          // The simulation goes by its own list.
          taps.add({ ...tap, at: ground, agent: who! < missing ? who : who! + 1 }, { agent });
        },
      );
      if (!reading) rideHeldUntil = 0;
    },
  });

  return {
    setFocus(input) {
      const next = normalizeFocus(input);
      if (next.key === focus.key) return;
      focus = next;
      drawDirty = true;
    },
    setSpeech(enabled) {
      if (speechEnabled === enabled) return;
      speechEnabled = enabled;
      if (!enabled) speech.clear();
      drawDirty = true;
    },
    setEmoji(enabled) {
      if (emojiEnabled === enabled) return;
      emojiEnabled = enabled;
      if (!enabled) emoji.clear();
      drawDirty = true;
    },
    setFlashlight(on) {
      if (flashlightOn === on) return;
      flashlightOn = on;
      if (lost || !touch?.mightOf(camera.zoom, daylight)) return;
      const [lng, lat] = mouseAt ? groundAt(mouseAt) : [camera.lng, camera.lat];
      emit('interact', { kind: 'flashlight', on, lng, lat });
    },
    getLabelObstacles: () =>
      !lost && themeRes ? labelObstacles(targets, labelGrid, themeRes.label.cellDev, dpr) : [],
    setQuality(choice) {
      quality.setChoice(choice);
    },
    getQuality: () => quality.choice,
    setTilt(choice) {
      if (tilt === choice) return;
      tilt = choice;
      placeNames();
    },
    setCamera(partial, opts) {
      if (opts?.animate) {
        flyTo(partial, opts);
        return;
      }
      flight = null;
      endRide();
      dropHold();
      applyCamera({ ...camera, ...partial });
    },
    stopFollowing: () => endRide(),
    flyTo,
    getCamera: () => ({ ...camera }),
    project: (lngLat) =>
      viewportFor(camera, {
        width: Math.max(1, canvas.clientWidth),
        height: Math.max(1, canvas.clientHeight),
      }).project([...lngLat]) as [number, number],
    setReducedMotion(enabled) {
      speech.clear();
      emoji.clear();
      if (reducedMotion === enabled) return;
      reducedMotion = enabled;
      // A still picture has no rain to end, and with motion again the map opens as it would be.
      wetness = cityWet = slopesWet = undefined;
      flow = undefined;
      dust = dirtMud = undefined;
      if (enabled) endRide();
      clearTaps();
      if (!enabled && life.enabled) host.start();
      else cancelHostTurn();
      lastCloudAt = performance.now();
      clearFolklore();
      host.invalidateFrame();
      clearLifePointer();
      lifePause.tick(performance.now(), lifeRunning());
      if (enabled) {
        host.stop();
        host.clearTiles();
        reportProcession();
      }
      lastSun = -Infinity;
      cellDirty = true;
      cellsFor = null;
      drawDirty = true;
      if (enabled && flight) {
        const destination = flight.path.at(1);
        flight = null;
        cameraMoved = false;
        applyCamera(destination);
        emit('flyend', { ...camera });
      }
    },
    setSelected(featureId) {
      selectedId = featureId;
      drawDirty = true;
    },
    setHighlighted(featureIds) {
      highlightedIds = featureIds.slice(0, MAX_HIGHLIGHT);
      drawDirty = true;
    },
    getFeature: (featureId) => source.featureById(featureId),
    getStats: () => ({
      readyMs,
      detailReadyMs,
      hasDrawnTileFrame: readyMs !== null,
      quality: quality.state,
      fps: drawTimes.length,
      frameMs,
      gpuFrameMs: gpuTimer.milliseconds,
      cellPassMs,
      crownPassMs,
      lifeMs,
      tilesLoaded: tileCache.size,
      tilesPending: source.pendingCount,
      decodeMs: source.decodeMsAverage,
      agents: agentsDrawn,
      shaders: programs?.timings ?? [],
      extensions: {
        parallelCompile: !!gl.getExtension('KHR_parallel_shader_compile'),
        timerQuery: !!gl.getExtension('EXT_disjoint_timer_query_webgl2'),
      },
    }),
    getSurroundings: () => ({
      zoom: camera.zoom,
      bounds: viewBounds(),
      watched: watch.watched() && !lost,
      minutes: cityMinutes,
      weekday: cityWeekday,
      month: cityMonth,
      sunAltitude: emojiSunAltitude ?? 90,
      rain: wetness?.rain ?? currentRain(),
      rainKind: raining,
      wet: wetness?.wet ?? 0,
      fog: drawings?.fogAround(fogLies(), [camera.lng, camera.lat]) ?? 0,
      flooded: (lng, lat) => (flooding() ? waters!.depth(lng, lat) : 0),
      muddy: (...at) => !!watersHere()?.muddy(...at),
      // With its surges and lulls; still with reduced motion.
      wind: windNow().strength,
      gust: reducedMotion
        ? 0
        : gustOverMap({ anchor: sky, offset: gustOffset }, { dir: windNow().dir, strength: 1 })(
            camera.lng,
            camera.lat,
          ),
      cloud: mountain?.around(viewBounds(), camera) ?? 0,
      mountainRain: {
        ...(mountain?.rainIn(viewBounds()) ?? { dark: 0, rain: 0 }),
        rise: mountain?.pour.rise ?? 0,
      },
      falls: mountain?.fallsIn(viewBounds(), camera) ?? { near: 0, flow: 0 },
      strike: thundering(),
      showers: showers.map(({ at: [lng, lat], rain }) => ({ lng, lat, rain })),
      runoff: waterInReach()?.heard(camera.lng, camera.lat),
      agents: lifeActive() ? agentsShown() : [],
      ...eventNow(),
      bursts:
        programs?.fireworks && season?.fireworks && !reducedMotion
          ? fireworkBursts(
              programs.fireworks.shells,
              programs.fireworks.display.flights,
              canvas.width,
            )
          : [],
      faults:
        lifeActive() && lights && drawnLife?.signalOffsets
          ? lights.faults(fixtures, drawnLife.signalOffsets, drawnLife.signalClock, viewBounds())
          : [],
      scene:
        playbill.shown && !reducedMotion
          ? soundingActs(
              playbill.shown,
              [camera.lng, camera.lat],
              metersPerCssPx(camera) * characterWidth(camera.zoom),
            )
          : [],
      festive: festive?.sounds ?? [],
      places: [
        ...fixturePlaces(shownFixtures()),
        ...folklorePacket.sprites
          .filter((sprite) => sprite.kind === 'ghost' && sprite.alpha > 0.2)
          .map(({ lng, lat }) => ({ kind: 'ghost' as const, lng, lat })),
        ...(power?.running() ?? []),
        ...(sights?.places ?? []),
        ...(fireSight?.places ?? []),
      ],
      cover: classShares,
      ...classesAround(),
      underfoot,
      past: inPast(),
      dark: isDark(),
      shops: density(
        viewBounds(),
        shops.map(({ lamp }) => lamp),
      ),
      frogs: wildlife?.chorus ?? { calls: [], hops: [], hush: 0, count: 0 },
      swarms: wildlife?.swarms ?? [],
      lampSwarms: wildlife?.lampSwarms,
      televisions: inPast() ? undefined : homes?.televisions.filter((at) => !isDark(at)),
    }),
    getProfile: () => profiler?.snapshot(gpuRenderer) ?? null,
    resetProfile: () => profiler?.reset(),
    setLife(settings) {
      const next = { ...life, ...settings };
      // Another month changes what grows, how high the rivers stand and how far the street works are
      // (`updateSun`), and nobody else on the map.
      const monthOnly =
        next.month !== life.month &&
        (Object.keys(next) as (keyof LifeSettings)[]).every(
          (key) => key === 'month' || next[key] === life[key],
        );
      if (monthOnly) {
        life = next;
        lastSun = -Infinity;
        cellDirty = true;
        cellsFor = null;
        return;
      }
      clearTaps();
      clearFolklore();
      host.invalidateFolklore();
      clearLifePointer();
      if (next.picked !== life.picked) sunPlayed = 0;
      if (settings.time !== undefined && settings.time !== life.time) {
        livePause.reset();
        power?.end();
      }
      const wasEnabled = life.enabled;
      const repicked = next.season !== life.season;
      life = next;
      if (!life.enabled) endRide();
      if (!wasEnabled && life.enabled) host.start();
      if (!life.enabled) cancelHostTurn();
      settleEveryday();
      if (repicked) endOtherReplay();
      updateSeason();
      lifePause.tick(performance.now(), lifeRunning());
      speech.clear();
      emoji.clear();
      if (!lifeActive()) {
        host.stop();
        host.clearTiles();
        reportProcession();
      }
      lastSun = -Infinity;
      // Spawn or drop agents for the tiles on screen.
      cellDirty = true;
      cellsFor = null;
    },
    getLife: () => ({ ...life }),
    getSeason: () => seasonSnapshot,
    startBrownout() {
      if (powerOut()) return;
      wish ??= {};
      stepWish(performance.now());
    },
    endBrownout() {
      wish = undefined;
      if (!power?.relight(performance.now(), !lifeActive())) return;
      drawDirty = true;
      reportOutage(false);
    },
    isBrownout: powerOut,
    getRain: falling,
    startFire() {
      const lively = lifeActive() && stormsHere();
      if (!fires) return (fireWished = lively);
      return fires.start({ camera, lively });
    },
    isBurning: () => !!fires?.burning,
    rainOnMountain: () => void rainOnMountain(),
    canRainOnMountain,
    getMountainRain: () => mountain?.pour.now ?? null,
    isDark: nightCame,
    setEmergency(data) {
      emergency = data;
      if (inPast()) return;
      host.setEmergency(data);
      lifeAgents = [];
      cellDirty = true;
      cellsFor = null;
      drawDirty = true;
    },
    setSilt(silt) {
      mud = undefined;
      rivers = silt;
      drawDirty = true;
      if (silt) loadMud(silt);
    },
    setRelief(relief) {
      mountain = undefined;
      heights = relief;
      if (relief) loadMountain(relief);
      else drawDirty = true;
    },
    setProcessions(routes) {
      clearFolklore();
      processions = routes;
      played = undefined;
      host.setProcessions(routes);
      lifeHover.clear();
      livePause.reset();
      liveOccurrence = undefined;
      lifeAgents = [];
      lastSun = -Infinity;
      cellDirty = true;
      cellsFor = null;
      reportProcession();
      drawDirty = true;
    },
    playProcession(id) {
      const route = processions.find((p) => p.id === id);
      if (
        !route ||
        inPast() ||
        !lifeActive() ||
        !host.play(id, eventOccurrence(route.schedule, now()))
      )
        return false;
      played = id;
      clearLifePointer();
      lastSun = -Infinity;
      reportProcession();
      drawDirty = true;
      return true;
    },
    stopProcession() {
      played = undefined;
      clearLifePointer();
      lastSun = -Infinity;
      host.stop();
      reportProcession();
      drawDirty = true;
    },
    setHistory(next) {
      if (history || !next) return;
      history = next;
      source.setHistory(next);
      chooseEra(false);
    },
    setYear(next, opts) {
      year = next;
      chooseEra(opts?.animate === true);
    },
    setScene(next) {
      if (!playbill.open(next ?? undefined)) return;
      lastSun = -Infinity;
      drawDirty = true;
      // Names come and go with it.
      cellsFor = null;
      loadScenes();
    },
    setTheme(name) {
      clearLifePointer();
      theme = themes[name];
      uniforms = themeUniforms(theme);
      // `resize` builds the new theme's glyphs (on restore, while the context is lost).
      dropGlyphs(!lost);
      sizeDirty = true;
      drawDirty = true;
    },
    on(event, handler) {
      const set = listeners.get(event) ?? new Set();
      set.add(handler);
      listeners.set(event, set);
      return () => {
        set.delete(handler);
      };
    },
    destroy() {
      dropHold();
      endMorph();
      endBloom();
      crowdPool?.destroy();
      names.clear();
      clearLifePointer();
      speech.clear();
      emoji.clear();
      cancelHostTurn();
      host.dispose();
      clearFolklore();
      destroyed = true;
      canvas.style.cursor = '';
      cancelAnimationFrame(raf);
      observer.disconnect();
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      watch.detach();
      detachInput();
      tileCache.destroy();
      readback.reset(lost);
      gpuTimer.reset(lost);
      profiler?.reset();
      if (!lost) {
        if (targets) deleteCellTargets(gl, targets);
        dropGlyphs(true);
        if (programs) deletePrograms(gl, programs);
      }
      listeners.clear();
    },
  };
}

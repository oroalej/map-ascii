import {
  EMERGENCY,
  emergencyBeacon,
  emergencyCraft,
  emergencyParked,
  isUrgent,
  sirenBeacon,
  type Beacon,
  type EmergencyState,
  type Siren,
} from './emergency';
import {
  EmergencyDispatch,
  type EmergencyOwner,
  type EmergencyRequest,
} from './emergency-dispatch';
import { EmergencyRouter } from './emergency-network';
import {
  isEmergencyData,
  type EmergencyConfig,
  type EmergencyData,
  type FlywayConfig,
  type ParkingSlot,
  type RainKind,
} from '@atlas/shared';
import {
  traitOf,
  type PeddlerConfig,
  type PeddlerProp,
  type PeddlerServing,
  type RuntimeAccidents,
  type RuntimeRoutes,
  type RuntimeStreetWorks,
  type RuntimeWaving,
  type SignalRestConfig,
  type Trait,
} from '@atlas/shared';
import { RouteCalls } from './route-calls';
import { Buyers, type Buying } from './buyers';
import type { FootWorld } from './on-foot';
import { Outings, outForAWhile, type Sent } from './outings';
import { Voices } from './say';
import { Narrows, NARROWS, type NarrowWorld, type TileNarrows } from './narrows';
import { bornLane, homeLane, laneFlow, laneIndex, lanePatience, lanesWanted } from './lane-choice';
import { NEWCOMERS, Newcomers, crossings, paceOn, type NewcomerWorld } from './newcomers';
import { Oncoming } from './oncoming';
import { comesThrough, MAKE_WAY, MakeWay } from './make-way';
import { endFlash, flashOf, OvertakingMoods } from './overtaking-moods';
import { SecondThoughts } from './second-thoughts';
import { Zipper } from './zipper';
import { Passing, PASSING } from './passing';
import { SERVICE, ServiceVehicles, type ServiceState } from './service-vehicles';
import { StreetWorks, type StreetWork, type Tool, type WorksThing } from './street-works';
import { Branches, type FallenBranch } from './branches';
import { RescueBoat, type RescueLook } from './rescue-boat';
import { REPAIRS } from './road-repair';
import { StalledCars, type Engine } from './stalled';
import { stripesFrom } from './unlit-junctions';
import { Enforcers } from './enforcers';
import { groundFor } from './branch-spots';
import type { Hose } from './fire-call';
import { FireCrew } from './fire-crew';
import { Crash, type CrashWorld } from './crash';
import type { Towing, Wreck } from './crash-look';
import { LineRepair, type Boom } from './line-repair';
import { WADE, type Flood } from './flood';
import { DeadEnds } from './dead-ends';
import type { Detours } from './detours';
import { turnedBy, Waders } from './waders';
import { onCall, Wading } from './wade';
import { WorksCues } from './works-cues';
import {
  peddlerBodies,
  PEDDLER_ROUTE_WORK,
  PeddlerPopulation,
  type BodyBox,
  type PeddlerSignals,
} from './peddlers';
import {
  CrossingReservations,
  CrossingWaits,
  type CrossingWaitState,
  type CrossingCursor,
} from './crossing-wait';
import type { SimulationSeason } from './seasonal-simulation';
import { gustStrength, metricGust, type CursorGust } from './pointer';
import { Blown, BLOWN, hatOn, outInWind } from './blown';
import { Bystanders, LOOKS, type Heard } from './bystander';
import { FolkloreObserver, type FolkloreCalendar, type FolkloreBody } from './folklore';
import type { RuntimeFolklore } from './folklore-config';
import { FOLKLORE } from './folklore-config';
import { seasonalCrowds } from './seasonal-crowds';
import { gathererShare } from './gatherer-share';
import { inCentre, moverShare, peopleShare, type Belonging } from './mover-share';
import {
  birdFlightMargin,
  stepBirdFlight,
  type BirdFlight,
  type BirdFlightStep,
} from './bird-flight';
import { DEFAULT_CELLS } from '../density';
import { MOMENTS } from './moments';
import { EventTaps } from './event-taps';
import { ProcessionGlyph } from './procession-glyphs';
import { feedSpot, feedCrumbs, type FeedPoint, type TapPointer } from './feed';
import {
  TapSources,
  TapReactions,
  resolveTap,
  type LifeTap,
  type TapReceipt,
  type TapReply,
  type TapTarget,
} from './tap';
import { HAILED, Patience, POKED, takesIt } from './pokes';
import { StepAside } from './step-aside';
import type { FogLies } from './street-fog';
import { DriverSight } from './sight';
import { FogMoods } from './fog-moods';
import { burst, CalledDogs, STARTLE, type Bolt } from './startle';
import { showerOver, showersIn, type Cloudburst } from './cloudburst';
import { Dazzle, type LifeLight } from './dazzle';
import { Drenched } from './drenched';
import { Thunder, THUNDER, thunderstruck } from './thunder';
import type {
  CloudsHere,
  DialogueProfile,
  EmojiMood,
  EmojiSubject,
  MountainRain,
  StallRow,
} from '@atlas/shared';
import {
  EMOJI,
  EmojiObserver,
  EmojiMemory,
  type EmojiCue,
  type EmojiObservation,
  type EmojiObserverOptions,
  type PointerEvent,
} from './emoji';
/**
 * The life layer's simulation (SPEC.md §4 "Life layer"): vehicles, people, and boats moving
 * along the lines of the tiles on screen, and flocks of birds circling over parks, trees, and
 * water. Agents live in tile units, per tile; a tile's agents are spawned from a seed made of its
 * key when it comes into view, so the same tile always starts with the same agents. Pure TS: the
 * renderer projects the agents onto the cell grid (passes.ts `lifePass`).
 */
import { makeCellGuard } from './cell-guard';
import { GroundProcessionScene } from './procession-street';
import { eventActor, identifyEventActor, eventBodySize } from './event-actors';
import {
  eventBridgeAllows,
  eventGroundBounds,
  groundsForRoutes,
  trafficRings,
} from './ground-events';
import { eventTime, type EventTiming, type EventTime } from '@atlas/shared';
import type { SpeechCue } from './moments';
import { frameBetween, metricFrame, overlaps, masked, cede, ownedFootprints } from './frames';
import {
  projectMover,
  SegmentGrid,
  nearestReplacement,
  walkingBefore,
  walkingTransfer,
  type AdoptionOptions,
} from './continuity';
import type { ContinuityCounter, ContinuityRejection, LifeDiagnostics } from './diagnostics';
import { seamAhead, SEAMS } from './seams';
import { complete } from './cooperate';
import {
  admitBirths,
  birthFits,
  entryDistances,
  outsideView,
  viewRect,
  BIRTHS,
  type LifeViewContext,
  type PendingSeed,
} from './births';
import type { FrameProfiler, ProfileStage } from '../profile';
import {
  bandVisibility,
  VEHICLE_TYPES,
  carnivalRing,
  type PlaceKind,
  type ProcessionRoute,
  type TrafficMix,
  type CityLifeConfig,
  type ShopSchedule,
} from '@atlas/shared';
import {
  EXTENT,
  lngLatToTile,
  MERCATOR_METERS,
  metersPerUnit,
  tileToLngLat,
} from '../raster/tile-space';
import type { TileId } from '../tiles';
import { speaksUp, type Tarp, type TarpLook } from './tarps';
import {
  activityLevels,
  type Activity,
  BIRD_SWAY,
  BIRD_BATH,
  BIRD_COVER,
  BIRD_WEATHER,
  BIRDS,
  FORAGE,
  CARABAO_SHARE,
  CAT,
  DOG,
  hotAt,
  isWalker,
  PERCH,
  BIRD_POINTER,
  POINTER,
  BIRD_TAKEOFF,
  BIRD_FLIGHT,
  DEFAULT_ROAD_WIDTH_M,
  FOLLOW,
  FILTER,
  inHours,
  DRIVE,
  DRIVER,
  frontClearance,
  laneLayout,
  TERMINAL,
  PEDESTRIAN,
  SQUEEZE,
  WAY_ROUND,
  STALL,
  STRANDED_WALK_M,
  CROSSING_WALK_PAST_M,
  WALK_GAP,
  SWING,
  TURN_AROUND,
  WALK_LANE,
  WALK_PACE,
  OVERTAKE,
  GLANCE,
  WALK_TURN,
  GATHERER_MOTION,
  HAILING,
  MINGLE,
  FILLET,
  FILLET_RUN_ON_M,
  JUNCTION,
  kinematicsOf,
  laneOffset,
  LIFE_ZOOM,
  MAX_STEP_S,
  RETIRE,
  RUN,
  ADOPT,
  MAX_TILE_AGENTS,
  MAX_TILE_GATHERERS,
  MAX_VISIBLE_AGENTS,
  PARKED,
  PEOPLE,
  PERSON_PAUSE,
  PERSON_TURN,
  WALK_RECOVERY,
  PLACES,
  SEASON_CROWD,
  ROAD_MARGIN_M,
  ROAD_AVOID,
  SHARP,
  TIGHT,
  LANE,
  MEET,
  RECOVERY,
  spawnRules,
  TRAIN,
  umbrellaShare,
  underUmbrella,
  UMBRELLA_MOTION,
  usableLines,
  STALL_ROWS,
  VENDORS,
  COMMERCE,
  boatWake,
  type AgentKind,
  type PlaceBehavior,
} from './config';
import {
  BIRD_SPECIES,
  BirdPose,
  Habitat,
  HABITAT_NAMES,
  pickSpecies,
  type BirdSpecies,
} from './birds';
import {
  inTile,
  LifeLine,
  PLACE_CODES,
  PLACE_STRIDE,
  vertexKey,
  sharedRoadVertexRecorder,
  physicalSeasonalRecords,
  type LifeGeometry,
} from './geometry';
import { DOG_PAINTS } from './dogs';
import {
  FORAGE_SPECIES,
  forageable,
  forageMovement,
  forageOffsets,
  forageSpot,
  isForager,
  prepareForageTerrainSteps,
  rebaseForagers,
  stepForager,
  type ForageTerrain,
  type ForageContext,
  type ForageMode,
  type GroundForager,
} from './forage';
import { CAT_PAINTS } from './cats';
import type { CurbSpot, RoadAhead } from './hailing';
import type { HoldReceipt, LifeHold, VisitorActs } from './hold';
import type { Fowl } from '../touch/brood';
import { LocalScenes, type YieldHooks } from './interactions';
import {
  faceGroup,
  headFor,
  restoreMover,
  snapshotMover,
  turningFacing,
  turnsSharply,
} from './mover-pose';
import {
  chooseHome,
  headHome,
  homeward,
  markTurn,
  PetCompany,
  petHabit,
  turnedHome,
  type PetHome,
} from './pet-habits';
import { petRest, plainHabit, stepCat, stepDog, type PetHabit } from './pet-motion';
import { isPet, leadPace, PETTING, Petting } from './petting';
import {
  liftable,
  LIFTING,
  nearTracks,
  onTracks,
  overWater,
  passerBy,
  pickUp,
  placesNear,
  standAt,
  type Lifted,
  type Place,
} from './lifting';
import {
  chases,
  choosePlay,
  gazeGatherer,
  joinCircle,
  keepOutside,
  leaveCircle,
  settleCircles,
  steerGatherer,
  type GatherCircle,
  traitShare,
} from './gatherer-motion';
import { edgeShift, isBed, isFlooded } from './river-level';
import { runPace } from './running';
import { glanceAngle } from './glances';
import { Overtaking } from './overtaking';
import {
  elderRest,
  familyPace,
  hurriedPace,
  lookKind,
  ownSpeed,
  pauseShare,
  walkerKind,
} from './walker-kinds';
import {
  easeBend,
  easeSpeed,
  exitWeight,
  facingNow,
  headingTurn,
  homeOffset,
  lateralStep,
  paceShare,
  strolling,
  walkerFacing,
  wrapTurn,
} from './walking';
import { cruise, foggyHeadway } from './driving';
import {
  brakeShare,
  extraGap,
  extraHeadway,
  greenReaction,
  hasTemperament,
  launchAccel,
  moveOffRoom,
  paceDrift,
} from './temperament';
import { LifeInspection } from './inspection';
import type { KiteForm } from '../drawings/kites';
import type { Drawn } from '../drawings/stamps';
import type { LifeClass } from '../classes';
import { dismissalLife } from './dismissal';
import { workAnimal } from './field-life';
import { flywayBirds } from './flyways';
import type { KiteDay } from './kite-day';
import { BareLand } from '../fields/bare';
import { Kites, KITES } from './kites';
import { placeSeed } from './lights';
import { ParkingLots } from './lots';
import type { LotConfig, LotDeed, LotTraffic } from './lots/types';
import { UmbrellaMotion } from './umbrellas';
import { MomentHost, type MomentOptions } from './moments-host';
import { assignEventCues, eventCheers } from './event-cues';
import { DialogueMemory } from './dialogue';
import { crossingBarriers, RAIL_CROSSING, RailCrossings } from './rail-crossings';
import { SignalControl, type SignalOffsets, type SignalWent } from './signals';
import { SignalTaps, type SignalStreets } from './signal-taps';
import { approach, nextSpeed, settleFrom, stopBefore, stoppingReach } from './motion';
import {
  bendReaches,
  cornerCurve,
  cornerPose,
  cornerReach,
  type Corner,
  type Pose,
} from './curves';
import { swingFrom, swingPose, type Swing } from './swing';
import { easeOver, roomLeft, sweepOf, WIDE_TURN, type TurnSweep, type WideTurn } from './wide-turns'; // prettier-ignore
import {
  steerLength,
  steerLimits,
  steerStep,
  steerStraight,
  pullOutPace,
  clearLength,
  squeezeLength,
} from './lane-steer';
import {
  bendAt,
  bendClears,
  bendSlope,
  giveRoom,
  laneBend,
  LANE_BEND,
  laneSweep,
  type LaneSpec,
  type LaneTerrain,
} from './lane-clearance';
import {
  boxAhead,
  JunctionIndex,
  JunctionTable,
  type JunctionRequest,
  type Movement,
} from './junctions';
import { JunctionTraffic } from './junction-traffic';
import { JunctionCrossings } from './junction-crossings';
import { TrainGreeting } from './train-greeting';
import { RoadTalk } from './road-talk';
import {
  crossingStates,
  runningTrains,
  secondsToView,
  trackAheadOf,
  trainLimits,
  type RunningTrain,
  type TrainLimit,
} from './train-motion';
import { Paint } from './vehicles';
import { walkFlap, SHIRT_PAINTS, UMBRELLA_PAINTS, type PersonLook } from './people';
import {
  pickVehicle,
  resolveTraffic,
  trafficRoadFor,
  TRAIN_PAINTS,
  VEHICLES,
  type CraftType,
  type RailCraft,
  type ResolvedTraffic,
} from './vehicles';
import { PROCESSION, type LngLatBounds } from './procession';
import { ProcessionScene } from './procession-scene';
import { hashString, random } from './random';
import { hazard, headlightsOn, visibleLamps, type VehicleLamps } from './lamps';
import { SPRAY, VehicleEffectTracker, vehicleEffects } from './vehicle-effects';
import type { HitWorld } from './pothole-hits';
import { Humps } from './humps';
import { Soaked } from './soaked';
import type { HoleLanes } from './pothole-lanes';
import {
  PuffStore,
  PuffSelector,
  PUFF,
  PUFF_STRIDE,
  sample as hashSample,
  exhaustKind,
  spawnPuff,
} from './exhaust';
import { EMPTY_PUFFS } from './agent-frame';
import { STAMP_MIN_CELLS } from './vehicles';
import {
  collectSeasonAnchors,
  seasonProximity,
  seasonMarkets,
  type SeasonAnchor,
} from './seasonal';
import { admitsInstallation } from './seasonal-installations';
import {
  hasTurnSignals,
  TURN_SIGNAL,
  turnSide,
  visibleTurnSignal,
  type TurnSignal,
  type VehicleRouting,
  type VehicleTurnPlan,
} from './turn-signals';
import {
  bodyInside,
  bodyCorners,
  bodiesOverlap,
  sweptBodyOverlap,
  segmentCrossing,
  Occupancy,
  BODY_KIND,
  PolygonIndex,
  segmentBody,
  memberSize,
  boundsOf,
  animalSize,
  reach,
  type Body,
  type Point,
  type Polygon,
} from './occupancy';
import {
  pedestrianView,
  EMPTY_PEDESTRIANS,
  pedestrianLimit,
  pedestrianRange,
  PedestrianCrossings,
  type PedestrianHold,
  type PedestrianView,
  type PedestrianSegment,
} from './pedestrians';
import {
  prepareRoadTerrainSteps,
  RoadAccess,
  WorldRoadCache,
  transformPolygon,
  type PreparedRoadTerrain,
} from './terrain';

export { hashString, random } from './random';

const NO_MOVERS: readonly Mover[] = [];
const compareJunctionRequests = (a: JunctionRequest, b: JunctionRequest) =>
  Number(b.inside) - Number(a.inside) ||
  (a.movement.boxAhead ?? a.movement.ahead) - (b.movement.boxAhead ?? b.movement.ahead);
const EMOJI_MOVER_KINDS: ReadonlySet<AgentKind> = new Set(['person', 'vehicle', 'dog', 'cat']);
const moverAttendance = (m: Mover, levels: Activity | undefined, crowd: number) =>
  !!m.train || !levels || m.rank < moverShare(m, levels) * crowd;
const isOut = (m: Mover, levels: Activity) => m.rank < moverShare(m, levels);
const vendorAttendance = (s: Stall, levels: Activity | undefined, crowd: number) =>
  s.open !== false && (!levels || s.rank < peopleShare(s, levels) * crowd);
let terminalLookaheadM: number | undefined;
function terminalReach(velocity: number, length: number, brake: number) {
  return stoppingReach(velocity, brake, frontClearance(length), TERMINAL.pad);
}

export type GroundAgent = Mover | Gatherer | Stall;
export type GroundGuard = ((
  owner: GroundAgent,
  before?: GroundAgent,
  reserve?: boolean,
  reject?: (reason: ContinuityRejection) => void,
) => boolean) &
  YieldHooks & {
    eventDenied?: (owner: object) => boolean;
    /**
     * Whether a parked vehicle is in the way of that pose: as fixed as any wall. With `standing`,
     * whether any that stands is.
     */
    parkedAhead?: (trial: Mover, standing?: boolean) => boolean;
    /** Has whoever queues behind a vehicle in the next tile back up, if it is in the way of that pose. */
    makeRoomBehind?: (trial: Mover) => void;
  };
type SuppressedActors<T extends object> = {
  hidden: T[];
  order: WeakMap<T, number>;
  next: number;
};
function suppressedActors<T extends object>(): SuppressedActors<T> {
  return { hidden: [], order: new WeakMap(), next: 0 };
}
/** Keep actor identity and original array order when a temporary display occupies its site. */
function reconcileActors<T extends object>(
  active: T[],
  state: SuppressedActors<T>,
  blocked: (actor: T) => boolean,
  hide?: (actor: T) => void,
  restore?: (actor: T) => void,
) {
  for (const actor of active) if (!state.order.has(actor)) state.order.set(actor, state.next++);
  let restored = false;
  for (let i = state.hidden.length - 1; i >= 0; i--) {
    const actor = state.hidden[i]!;
    if (blocked(actor)) continue;
    state.hidden.splice(i, 1);
    active.push(actor);
    restore?.(actor);
    restored = true;
  }
  if (restored) active.sort((a, b) => state.order.get(a)! - state.order.get(b)!);
  for (let i = active.length - 1; i >= 0; i--) {
    const actor = active[i]!;
    if (!blocked(actor)) continue;
    active.splice(i, 1);
    state.hidden.push(actor);
    hide?.(actor);
  }
}
export type WorldGroundGuard = ((
  life: TileLife,
  owner: GroundAgent,
  before?: GroundAgent,
  ignore?: object,
  reserve?: boolean,
  identity?: GroundAgent,
  reject?: (reason: ContinuityRejection) => void,
  previousLife?: TileLife,
) => boolean) &
  Required<YieldHooks<[life: TileLife]>> & {
    eventDenied(owner: object): boolean;
    parkedAhead(life: TileLife, trial: Mover, standing?: boolean): boolean;
    makeRoomBehind(life: TileLife, trial: Mover): void;
    /**
     * Has whoever stands in the way of that pose in the next tile back up, if it waits for the junction
     * that `m` is in, or else `m` itself.
     */
    makeWayOut(life: TileLife, trial: Mover, m: Mover, source: TileLife): void;
    remove(owner: object): void;
    reserveSeam(life: TileLife, preview: Mover, identity: Mover): void;
    clearSeam(
      life: TileLife,
      preview: Mover,
      identity: Mover,
      reject?: (reason: ContinuityRejection) => void,
    ): boolean;
    roadQueue(life: TileLife, preview: Mover, identity: Mover): boolean;
    pedestrians(life: TileLife): PedestrianView;
    pointerPeople(at: readonly [number, number], radiusM: number): ReadonlySet<object>;
  };
type SeamLimit = {
  room: number;
  crossing: boolean;
  boundary?: Pick<Mover, 'line' | 'dir'>;
};
export type StepPass = {
  /** The supplied world guard already composes transactional crossing checks. */
  crossingGuard?: boolean;
  pedestrians?: PedestrianView;
  junctions: JunctionTable;
  trains?: ReadonlyMap<Mover, TrainLimit>;
  owns?: (p: { x: number; y: number }) => boolean;
  seams?: ReadonlyMap<Mover, SeamLimit>;
  momentView?: { zoom: number; cellWidth: number; cellAspect: number };
  boatGuard?: (m: Mover, before?: Mover) => boolean;
  recoveredLines?: Set<number>;
  recoveryAttempts?: ReadonlySet<Mover>;
  recoveredNow?: ReadonlySet<Mover>;
  recovered?: (m: Mover) => void;
};

/** Hash tag of a parked car's share (exhaust.ts `sample`); position-only, so no stream moves. */
const PARKING_SHARE_TAG = 0x70a2c;

/** Agents this far outside the view's bounds are still placed, m: a vehicle half in view shows. */
const VIEW_MARGIN_M = 30;

/** Agents this far outside the view's bounds still move, m, so those panned into view are. */
const STEP_MARGIN_M = 100;
/**
 * Vehicles this close to that margin may be past it a step later, m; those who drive in start a `gap`
 * further in. Nobody `near` the view leaves the map or drives in.
 */
const RIM = { band: 10, near: 30, gap: 1 };
/** Whose places on the street are looked at as they come out (`comeOut`). */
const COMING_OUT: readonly AgentKind[] = ['vehicle', 'person', 'dog', 'cat'];

/**
 * Whether a point in `tile`'s units is inside `bounds` (none: everywhere), `margin` tile units
 * around them. The bounds' corners are enough: mercator keeps lines of longitude and latitude
 * straight.
 */
function viewIn(tile: TileId, bounds: LngLatBounds | undefined, margin: number) {
  if (!bounds) return () => true;
  const [west, south, east, north] = bounds;
  const nw = lngLatToTile(tile, west, north);
  const se = lngLatToTile(tile, east, south);
  const x0 = nw.x - margin;
  const x1 = se.x + margin;
  const y0 = nw.y - margin;
  const y1 = se.y + margin;
  return (x: number, y: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
}

const between = (rng: () => number, [lo, hi]: readonly [number, number]) => lo + (hi - lo) * rng();
const RUSH_KINDS: ReadonlySet<string> = new Set(DRIVE.rush.kinds);

/** Whether a corner turns so little that a vehicle just follows the road round it. */
const slight = (corner: Corner) => Math.abs(corner.turn) < (FILLET.minAngle * Math.PI) / 180;

/** Over how much of a corner's ends a lane's slope becomes what it is along the curve, m. */
const SETTLE_M = 3;

/** From 0 to 1, starting and ending level. */
function smooth(u: number): number {
  const at = Math.max(0, Math.min(1, u));
  return at * at * (3 - 2 * at);
}

/** Turn a pose's nose toward the way its body goes: `slope` metres right per metre on. */
function turnNose(pose: Pose, slope: number) {
  if (Math.abs(slope) <= 1e-4) return;
  const { hx, hy } = pose;
  const norm = Math.hypot(1, slope);
  pose.hx = (hx - hy * slope) / norm;
  pose.hy = (hy + hx * slope) / norm;
}

/** Craft kinds in a stable order, for lane bend keys. */
const VEHICLE_KINDS = Object.keys(VEHICLES) as CraftType[];
/** The longest road vehicle, m: how far any lane bend can reach past its road. */
const LONGEST_ROAD_VEHICLE_M = Math.max(
  ...VEHICLE_TYPES.map((type) => VEHICLES[type as CraftType].length),
);
/**
 * How far any body of a non-train actor lies from the point that stands for it, m, generously:
 * its own length plus lane offsets and a corner curve.
 */
const ACTOR_REACH_M = LONGEST_ROAD_VEHICLE_M + 20;

/** The segment a mover is on, by its end vertices; negated the other way along it. */
const legOf = (m: Mover) => m.dir * (2 * m.from + m.dir);
/** Sent out by the city, so it is never left behind for want of room among the ordinary traffic. */
/** Riders, who fit past a queue. */
const twoWheels = ({ vehicle }: Mover) => vehicle === 'motorcycle' || vehicle === 'bicycle';
const onDuty = (m: Mover) => !!(m.emergency || m.service);
/** The red lights that one on a call crosses slowly: kept with its call, or by itself with a siren. */
const creepOf = (m: Mover) => (m.emergency ? m.emergency.creep : m.creep);
function setCreep(m: Mover, creep?: EmergencyState['creep']) {
  if (!m.emergency) m.creep = creep;
  else if (creep) m.emergency = { ...m.emergency, creep };
  else {
    const { creep: _creep, ...state } = m.emergency;
    m.emergency = state;
  }
}
/** How much more room whoever comes behind it leaves a garbage truck, for its crew, m. */
const crewRoom = ({ vehicle }: Mover) => (vehicle === 'garbagetruck' ? 3 : 0);

/**
 * The lane `x` metres from a vertex (negative before it) where it moves `delta` metres over along a
 * smoothstep centred on the vertex, `half` metres long on either side (`handoffHalf`), and how fast
 * it moves there.
 */
function acrossVertex(delta: number, x: number, half: number): number {
  return Math.abs(delta) < 1e-3 ? (x < 0 ? 0 : delta) : delta * smooth((x + half) / (2 * half));
}
function acrossVertexSlope(delta: number, x: number, half: number): number {
  const u = (x + half) / (2 * half);
  return u > 0 && u < 1 && Math.abs(delta) >= 1e-3 ? (delta * 3 * u * (1 - u)) / half : 0;
}

/**
 * How far before and after a vertex a vehicle moves `delta` metres over, m: as gently as
 * `LANE_BEND.handoff` where the shorter of the two lines, `room` metres, has room for it, else no
 * steeper than `LANE_BEND.slope`, or twice that to be done by that line's other end.
 */
const handoffHalf = (delta: number, room: number) => {
  if (Math.abs(delta) < 1e-3) return 0;
  // A smoothstep's steepest slope is 1.5× its mean.
  const [least, most] = [LANE_BEND.slope, LANE_BEND.handoff].map(
    (slope) => (0.75 * Math.abs(delta)) / slope,
  );
  const half = Math.max(1, least!, Math.min(most!, room / 2));
  return Math.min(LANE_BEND.handoffMaxM / 2, half, Math.max(room, least! / 2));
};

/** How far a line carries its neighbour's bend on before its own lane has it back, m. */
const carryLength = (delta: number, room: number) =>
  Math.min(
    room,
    LANE_BEND.handoffMaxM,
    Math.max(LANE_BEND.smoothM, (1.5 * Math.abs(delta)) / LANE_BEND.handoff),
  );

/** Where even that touches something, it gets shorter by this until it is this steep. */
const CARRY = { shorter: 0.8, slope: 0.4 } as const;

/** What is left of a carried bend `u` of its length on: `carry` at first, and at a slope of `run`. */
const easedCarry = (carry: number, run: number, u: number) =>
  (carry * (1 + 2 * u) + run * u) * (1 - u) ** 2;

/** Where a road turns: the two legs that meet there, tile units, and the way the road takes. */
type RoadTurn = {
  id: number;
  x: number;
  y: number;
  /** Headings in and out. */
  ux: number;
  uy: number;
  wx: number;
  wy: number;
  /** How much of either leg a corner here may take up, and how long the leg out is. */
  before: number;
  after: number;
  out: number;
  /** How far it turns, radians, right being positive. */
  turn: number;
  /** One line ends here and another starts, or a closed one starts again. */
  joint: boolean;
  /** The road runs on roughly straight, so a bend round an obstacle carries across. */
  straight: boolean;
  /** Too sharp to drive round. */
  back: boolean;
  /** A turn from one street into another, round the kerb between them. */
  kerb: boolean;
  /** Half the width of either road, m. */
  halfIn: number;
  halfOut: number;
  /** How far along the line out it is entered, m. */
  entry: number;
  inLine: number;
  inDir: 1 | -1;
  outLine: number;
  outDir: 1 | -1;
  /** How far its curve runs either side of the vertex, by vehicle kind, tile units. */
  reaches: (number | undefined)[];
  /** The corner by vehicle kind and what lane bends it takes in. */
  corners: Map<number, Corner>;
  /** How a long vehicle swings out for it, by vehicle kind and lanes; null for one that doesn't. */
  wides?: Map<number, WideTurn | null>;
};

/** Replaced as a whole, so a shallow movement snapshot retains the accepted maneuver. */
export type RoadManeuver = Readonly<{
  kind: 'lane' | 'filter' | 'pass' | 'return';
  target: number;
  /** Passing (passing.ts): how far right of its own lane it keeps meanwhile, m, so below 0. */
  shift?: number;
  /** Filtering boundary as a fraction of the directional carriageway. */
  corridor?: number;
  queueSpeed?: number;
  /** Filtering up to a red light: how far past the line it may stand, before the junction, m. */
  front?: number;
  blocked?: number;
  returning?: boolean;
}>;

/** Something that moves along lines: a vehicle, a person, a dog, or a boat. */
export type Mover = {
  emergency?: EmergencyState;
  /** Only a vehicle the city has sent to work has it (life/service-vehicles.ts). */
  service?: ServiceState;
  /** Whether that one has its siren on, and the red lights it crosses then (`EmergencyState.creep`). */
  siren?: Siren;
  creep?: EmergencyState['creep'];
  crossingWait?: CrossingWaitState;
  /** Displayed social heading, separate from the navigation cursor and detour. */
  momentFacing?: { hx: number; hy: number };
  /** Cats' resting or grooming pose. */
  grooming?: boolean;
  /** Cursor-owned pet episode; absent in ordinary wandering. */
  pointerDog?: 'follow' | 'sit';
  /** Accepted lateral boat displacement in metres; absent in legacy runs. */
  boatShift?: number;
  kind: Exclude<AgentKind, 'bird'>;
  line: number;
  /** The vertex it last passed (an index into the tile's `coords` pairs). */
  from: number;
  /** Which way along the line it goes. */
  dir: 1 | -1;
  /** How far it is past `from`, in tile units. */
  d: number;
  /** Tile units per second. */
  speed: number;
  /** Accepted path velocity; undefined until the first controlled step. */
  v?: number;
  /** Vehicles and boats: which kind, and its paint (vehicles.ts `Paint`). */
  vehicle?: CraftType;
  paint: number;
  /** Vehicles: which of the lanes on its side of the road it keeps to, 0–1 (`laneOffset`). */
  lane: number;
  /** Normalized lane intent; lane remains the original spawn draw. */
  chosenLane?: number;
  /** Its lane on the line it came by (`came`), where that one had other lanes. */
  laneBefore?: number;
  /** Accepted maneuver displacement in metres, added to the ordinary routed offset. */
  lat?: number;
  /** Accepted maneuver heading slope, bounded to tan(15 degrees). */
  latYaw?: number;
  maneuver?: RoadManeuver;
  laneSignal?: 'left' | 'right';
  /** Vehicles: where it really is while it turns off its street into a parking bay, or out of one. */
  offRoad?: Pose;
  lanePatience?: number;
  laneCooldown?: number;
  filterRetry?: number;
  roadScan?: number;
  /** Checked within-road steering, in metres, relative to the seeded lane. */
  roadShift?: number;
  /** Retained direction of accepted steering during a forward-blocked episode. */
  roadSteering?: 1 | -1;
  /** Metres still to reverse in a straight line before steering out past what blocked it. */
  roadBackoff?: number;
  /** A checked shorter turn curve, in metres, after a blocked default arc. */
  curveLengthM?: number;
  curveCorner?: { x: number; y: number };
  /** Original incoming segment for the outgoing half of an endpoint-to-interior turn. */
  entered?: { vertex: number; x: number; y: number; offset: number };
  /**
   * Sideways metres per metre travelled while `roadShift` (or a walker's `avoid`) changes,
   * smoothed: the nose, or the walker, faces the way it actually goes.
   */
  roadYaw?: number;
  /** Walkers: how far their facing still is from the line's heading after a bend, radians. */
  bend?: number;
  /** Walkers: `walked` until which they keep where they are across the line (`WALK_LANE.holdM`). */
  laneHeld?: number;
  /** Vehicles: seconds in a row fixed obstacles have stopped it (`STALL`). */
  terrainWait?: number;
  /** Consecutive guard refusals, independent of the recovery progress timer. */
  guardWait?: number;
  /** People turning round where they stand: the facing they turned from, and seconds left. */
  turning?: { hx: number; hy: number; left: number };
  /** Vehicles and boats: still drawn coming about to where they are (life/swing.ts). */
  swing?: Swing;
  /** Walkers: `walked` when they last turned back from a blocked way (`WALK_RECOVERY`), or home. */
  turnedAt?: number;
  /** Dogs and cats: where they live (life/pet-habits.ts), from their first step in this tile. */
  home?: PetHome;
  /** Dogs: `walked` when they last met another dog or tired of following someone. */
  metAt?: number;
  /** Seconds left standing still (people and dogs). */
  pause: number;
  /** Dogs: seconds left trotting, and whether their pause is lying down (config.ts `DOG`). */
  trot?: number;
  lying?: boolean;
  /** Dogs: seconds to their next sniff. Cats: seconds they hold still before setting off. */
  beat?: number;
  /** People: seconds left of a run (config.ts `RUN`). */
  run?: number;
  /** Road vehicles: seconds left of a dry-weather burst (config.ts `DRIVE`). */
  rush?: number;
  /** Shows while this is below the kind's activity (config.ts `activity`). */
  rank: number;
  /** People: whose hours they keep (life/mover-share.ts). */
  district?: Belonging;
  /** Position and heading (a unit vector), in tile units. */
  x: number;
  y: number;
  hx: number;
  hy: number;
  /** Trains: their cars and the track behind the head (`Train`). */
  train?: Train;
  /** People: who walks together (the first leads), and how far they have walked, m. */
  group?: Walker[];
  walked?: number;
  /** Walkers: metres right of the walking line's middle; relaxes to `homeOffset` (walking.ts). */
  avoid?: number;
  waiting?: number;
  /** Motor vehicles: immutable exit intent and rear-clearance state for turn indicators. */
  routing?: VehicleRouting;
  /** Immutable endpoint choices through an explicitly linked signal zone. */
  junctionRoute?: { key: string; exits: readonly number[] };
  /** Immutable active crossing allowance, in geographic coordinates rather than tile geometry. */
  pedestrianHolds?: readonly PedestrianHold[];
  /** Exits given up on in this tile, and until when by its own time (second-thoughts.ts). */
  shunned?: ReadonlyMap<number, number>;
  /** Non-motor craft intent; motors use routing.plan.exit exclusively. */
  next?: number;
  /** Incoming endpoint code, retained for the outgoing half of a curve. */
  came?: number;
};

/**
 * What the flocks react to (`LifeWorld.step`): who is out (config.ts `activityLevels`), how hard
 * it rains (0–1), and the wind, its direction a unit vector in world axes (x east, y south, like
 * tile units) and its strength 0–1 (life/wind.ts).
 */
const NOWHERE: readonly number[] = [];

/** What a vehicle takes along from one line into the next. */
export type Arrival = Pick<Mover, 'came' | 'entered' | 'chosenLane' | 'laneBefore'>;

export type LifeEnv = {
  /** The mouse, which birds keep clear of; absent for touch, replays and tests. */
  pointer?: { lngLat: readonly [number, number]; cellMeters: number };
  tapPointer?: TapPointer;
  pointerRest?: number;
  gust?: CursorGust;
  pointerPeople?: ReadonlySet<object>;
  pointerDogs?: ReadonlySet<Mover>;
  /** Who keeps still: pets under a hand, whoever was just set down, and cats that stare into a light. */
  still?: { has(m: Mover): boolean };
  /** Cats that don't mind the mouse (life/petting.ts). */
  fond?: ReadonlyMap<Mover, unknown>;
  diagnostics?: LifeDiagnostics;
  /** Actual render scale, independent of synthetic movement clearance in benchmarks. */
  effectCellMeters?: number;
  nextSourceId?: () => number;
  inspecting?: object;
  clock?: number;
  /** Viewer elapsed time for read-only moods; movement keeps its capped step clock. */
  emojiTime?: { clock: number; dt: number };
  minutes?: number;
  cityLife?: Pick<CityLifeConfig, 'schedules'>;
  season?: string | null;
  /** Installed, composed observer metadata; schedules remain in cityLife. */
  emojiSeasons?: readonly SimulationSeason[];
  /** How high the rivers stand (life/year.ts `YearNow.river`). */
  river?: number;
  /** Observer-only city calendar and same-frame lighting/weather choice; `month` is one that is picked. */
  date?: { epochDay: number; weekday: number; preview: boolean; month?: number };
  folkloreDate?: FolkloreCalendar;
  /**
   * The city's day, only at the last stop of the timeline, which is today's city. No other stop has
   * street works, nor those of the last few years, whose people and traffic are today's.
   */
  today?: number;
  /**
   * How many whole days ahead of it the street works are shown, for a month that is picked: on the
   * way there it goes up or down with every step. Nobody else follows it.
   */
  ahead?: number;
  folkloreDisturber?: { lng: number; lat: number };
  sunAltitude?: number;
  /** How much of the sky is clouded, 0–1 (life/sky.ts `cloudCover`). */
  cover?: number;
  windPreset?: 'calm' | 'breeze' | 'gusty' | 'storm';
  /** The season's wind brings cool air (`climate.wind[].cool`). */
  chill?: boolean;
  /** Some of the city's trees have new leaves (species.ts `sprouting`). */
  sprouts?: boolean;
  /** Whether a storm may leave its marks here: it is today's city, and nothing of its past is told. */
  storms?: true;
  /** The clouds on the pack's mountain, where the view is on its slopes. */
  slopes?: CloudsHere | undefined;
  /** What rain on that mountain has come to, for the whole city. */
  mountainRain?: MountainRain | undefined;
  /** The strike whose thunder has just come (life/lightning.ts `rollingIn`). */
  thunder?: number;
  /** It struck right here, and cracked with its light (`LIGHTNING.here`). */
  bolt?: boolean;
  emojiView?: { levels: Activity; crowd: number; bounds?: LngLatBounds };
  levels?: Activity;
  rain: number;
  /** The morning's fog on the streets, as long as there is any. */
  fog?: FogLies | undefined;
  /** What kind of rain falls: `rain` only says how much whoever is out in it minds. */
  falls?: RainKind | undefined;
  /** How wet the streets are, 0–1 (rain.ts): what people say of them goes by it, not what they do. */
  wetStreets?: number;
  /** How hard it really rains, for the birds: a drizzle doesn't send them in. Without it, `rain`. */
  rainfall?: number;
  /** The water in the low streets (life/flood.ts); absent while they are dry. */
  flood?: Flood;
  /** How fast a car goes at most that has died in it, m/s (life/stalled.ts). */
  stalled?: ReadonlyMap<Mover, number>;
  wind?: { dir: readonly [number, number]; strength: number };
};

type FlockPointer = Point & { cellMeters: number; radius?: number };

/**
 * One of a group walking together (config.ts `PEOPLE`): an adult or a child, their shirt, their
 * umbrella (open while `umbrella` is below the share out under one, config.ts `umbrellaShare`),
 * their slot beside and behind the first, and which foot they lead with.
 */
export type Walker = {
  figure: 'adult' | 'child';
  shirt: number;
  umbrella: number;
  canopy: number;
  lateral: number;
  back: number;
  step: 0 | 1;
};

/** Slots in a group: the first, beside them on the right, then behind the two. */
const GROUP_SLOTS: readonly (readonly [number, number])[] = [
  [0, 0],
  [1, 0],
  [0, 1],
  [1, 1],
];

/**
 * A street vendor (config.ts `VENDORS`): their cart's position and heading (tile units), its
 * paint, the vendor's shirt, which side of the cart they stand (1 right of the heading, -1
 * left), and their rank (config.ts `activity`).
 */
export type Stall = {
  covered?: boolean;
  /** What its vendor does about the rain (life/tarps.ts); none before the first of it. */
  tarp?: Tarp;
  /** When it is open, minutes of the day; without them it keeps a shop's hours. */
  hours?: readonly [number, number];
  open?: boolean;
  x: number;
  y: number;
  hx: number;
  hy: number;
  paint: number;
  shirt: number;
  side: 1 | -1;
  rank: number;
  /** Whose hours its vendor keeps (life/mover-share.ts); seasonal stalls keep the city's. */
  district?: Belonging;
};

/**
 * Someone at a place (config.ts `PLACES`): the place's center and the ring they keep to (tile
 * units, `inner` to `outer` from it; `inner` is past a building's walls), where they are and
 * which way they face, where they are walking to, how fast (tile units per second), how long
 * they stand still, how far they have walked (m), how they look, and their rank (config.ts
 * `activityLevels`, by place). A farm worker walks the field's rows (`rx`, `ry`, turning at each
 * end: `sign`), leading a carabao in `carabao`'s paint.
 */
type TileEmojiOptions = Omit<EmojiObserverOptions, 'bound'> & {
  routes?: () => RouteCalls | undefined;
};

export type Gatherer = {
  crossingWait?: CrossingWaitState;
  seasonal?: 'visitors' | 'congregations';
  /** Original place ordinal; adjacent or coincident records retain separate ownership. */
  source?: number;
  momentFacing?: { hx: number; hy: number };
  place: PlaceKind;
  behavior: PlaceBehavior;
  cx: number;
  cy: number;
  inner: number;
  outer: number;
  x: number;
  y: number;
  hx: number;
  hy: number;
  tx: number;
  ty: number;
  speed: number;
  pause: number;
  walked: number;
  rank: number;
  walker: Walker;
  rx: number;
  ry: number;
  sign: 1 | -1;
  carabao?: number;
  /** Accepted pace, tile units per second, and the share of `speed` a player runs at. */
  pace?: number;
  drive?: number;
  /** The loose circle they stand in or walk to, shared by its members, and their place in it. */
  circle?: GatherCircle;
  slot?: number;
  /** When a refused turn on the spot may be tried again, in the tile's time. */
  gazeAt?: number;
  /** Came to a vendor who called: `Buyers` moves them. */
  buys?: Buying;
  /** Came out to do something: `Outings` moves them. */
  sent?: Sent;
};

/**
 * A train (config.ts `TRAIN`): one mover, its head at the front of the locomotive. Its cars sit
 * on the breadcrumbs the head leaves along the track, so they follow it round curves and
 * through junctions.
 */
export type Train = {
  /** Front to back. */
  cars: RailCraft[];
  /** Breadcrumbs behind the head, most recent first: x, y pairs in tile units. */
  trail: number[];
  /** At the end of the track: when its wait is over, it heads back the way it came. */
  reverse: boolean;
  /**
   * At the end of its tile's copy of the track, past the tile's edge: it waits there, hidden,
   * for `LifeWorld.step` to hand it to the next tile.
   */
  edge: boolean;
  /** Where it last stopped at a station (tile units), or NaN. */
  stopX: number;
  stopY: number;
};

/** A locomotive pulling `coaches`. */
const consist = (coaches: number): RailCraft[] => [
  'locomotive',
  ...Array<RailCraft>(coaches).fill('coach'),
];

/** A train of `cars` that hasn't moved yet. */
const newTrain = (cars: RailCraft[]): Train => ({
  cars,
  trail: [],
  reverse: false,
  edge: false,
  stopX: NaN,
  stopY: NaN,
});

/** A train's length, m: its cars and the couplings between them. */
export const trainLength = (cars: readonly RailCraft[]): number =>
  cars.reduce((sum, car) => sum + VEHICLES[car].length, 0) + (cars.length - 1) * TRAIN.coupling;

/**
 * The point `distance` along a polyline (x, y pairs), and the heading there, pointing back
 * toward the polyline's start; null past its end.
 */
export function alongTrail(
  points: readonly number[],
  distance: number,
): { x: number; y: number; hx: number; hy: number } | null {
  let left = distance;
  for (let i = 0; i + 3 < points.length; i += 2) {
    const [ax, ay, bx, by] = [points[i]!, points[i + 1]!, points[i + 2]!, points[i + 3]!];
    const length = Math.hypot(bx - ax, by - ay);
    if (length === 0) continue;
    if (left <= length) {
      const t = left / length;
      const [hx, hy] = [(ax - bx) / length, (ay - by) / length];
      return { x: ax + (bx - ax) * t, y: ay + (by - ay) * t, hx, hy };
    }
    left -= length;
  }
  return null;
}

/** A polyline (x, y pairs) cut to its first `length`. */
export function cutTrail(points: readonly number[], length: number): number[] {
  const out = points.slice(0, 2);
  let left = length;
  for (let i = 0; i + 3 < points.length; i += 2) {
    const [ax, ay, bx, by] = [points[i]!, points[i + 1]!, points[i + 2]!, points[i + 3]!];
    const segment = Math.hypot(bx - ax, by - ay);
    if (segment >= left) {
      const t = segment === 0 ? 0 : left / segment;
      out.push(ax + (bx - ax) * t, ay + (by - ay) * t);
      return out;
    }
    out.push(bx, by);
    left -= segment;
  }
  return out;
}

/** A parked vehicle: its position and heading (a unit vector) in tile units, kind, and paint. */
export type Parked = {
  x: number;
  y: number;
  hx: number;
  hy: number;
  vehicle: CraftType;
  paint: number;
  /** Whose hours it keeps, and its stable place in that slot's share (`classifyParked`). */
  slot?: ParkingSlot;
  share?: number;
  /** It stands in a bay that lots/ keeps, by hours of its own. */
  lot?: true;
};

export type Bird = {
  ox: number;
  oy: number;
  phase: number;
  /** Rendered offset retained when departing, independent of a replacement landing layout. */
  departure?: Point;
  /** Mouse-flushed birds retain their own position until their reaction begins. */
  takeoff?: Point & { delay: number; seconds: number; face: number };
  /** Independent airborne cursor avoidance, retaining position, heading and speed. */
  flight?: BirdFlight;
} & Partial<GroundForager>;

export type Flock = {
  species: BirdSpecies;
  /** The flock's center, in tile units. */
  x: number;
  y: number;
  /** Which way it last flew (a unit vector, tile units). */
  hx: number;
  hy: number;
  /** The roost it circles (an index into `roosts` pairs). */
  roost: number;
  /** The tree it flies to or sits in (an index into `perches` pairs), or -1. */
  perch: number;
  /** Sitting in that tree. */
  perched: boolean;
  /** Approaching a prepared suitable ground patch, and settled there (birds.ts `ground`). */
  landing: boolean;
  tapLanding?: true;
  landed: boolean;
  /** Feeding rather than resting during a ground visit. */
  feeding: boolean;
  /** Seconds left in the current feeding or ground-rest bout. */
  bout: number;
  /** Fixed landing-patch anchor, in tile units, retained through a tree rest. */
  lx: number;
  ly: number;
  /** Saved roost index for a tree return; -1 outside a committed tree rest. */
  home: number;
  /** Ground preparation was tried for this destination; bounds failed rain retries. */
  landingAttempted: boolean;
  /** Approach offset blend from 0 to 1; completed before touchdown. */
  landingBlend: number;
  /** Departure offset blend from 1 to 0, independent of approach preparation. */
  departureBlend?: number;
  /** Individual mouse-flush transitions share an elapsed clock, not a displacement. */
  takeoff?: Point & { age: number; seconds: number; extent: number };
  /** Where it was just clicked, which it keeps clear of like the mouse for a moment. */
  fright?: FlockPointer & { left: number };
  /** The tree whose leaves hide it from the rain (config.ts `BIRD_COVER`), in tile units. */
  cover?: BirdCover;
  /** Just out of the leaves, it goes round once and then comes down where it is wet. */
  bathes?: 'soon' | 'now';
  /** Bounds of independently flying members; absent during ordinary flock flight. */
  flightBounds?: { minX: number; minY: number; maxX: number; maxY: number };
  /** Seconds left of scattering, after a gust flushed it out of a tree. */
  scatter: number;
  /** Circling: angle (radians), radius (tile units), and seconds until it moves on. */
  angle: number;
  radius: number;
  stay: number;
  rank: number;
  birds: Bird[];
};

/** `x`, `y` is the trunk, and up to `reach` from it a bird can't be seen for the leaves. */
export type BirdCover = {
  x: number;
  y: number;
  reach: number;
  /** About to go there; on its way or in there; and on its way out. */
  stage: 'soon' | 'in' | 'out';
  /** Seconds until it goes, and once the rain is over, until it leaves. */
  wait: number;
  /** How far it still is from closing up, 1 to 0. */
  open: number;
};

/** A flock's own number, 0-1, for what no other flock should do at the same moment. */
const ownOf = (flock: Flock, what: number) => (flock.rank * 97.13 + what * 0.61803398875) % 1;

/** Whether the leaves of the tree it shelters in are over a place. */
const isCovered = ({ cover }: Flock, x: number, y: number) =>
  !!cover &&
  cover.stage !== 'soon' &&
  (x - cover.x) ** 2 + (y - cover.y) ** 2 < cover.reach * cover.reach;

/** Which of a flock in the leaves looks out of them at `time`, s, and how far through that, 0-1. */
function peeking(flock: Flock, time: number) {
  const [every, lasts] = BIRD_COVER.peeks;
  const turn = time / every + ownOf(flock, 3);
  const at = ((turn % 1) * every) / lasts;
  return flock.perched && flock.cover?.stage === 'in' && at < 1
    ? { bird: flock.birds[Math.floor(turn) % flock.birds.length], at }
    : undefined;
}

/** Smooth acceleration after this bird's own mouse-flush reaction delay. */
function takeoffProgress(flock: Flock, bird: Bird) {
  if (!flock.takeoff || !bird.takeoff) return 1;
  const t = Math.max(
    0,
    Math.min(1, (flock.takeoff.age - bird.takeoff.delay) / bird.takeoff.seconds),
  );
  return t * t * (3 - 2 * t);
}

/** Scale of the current resting or scattered flight formation. */
function birdSpread(flock: Flock) {
  const spread = flock.perched
    ? perchSpread(flock)
    : flock.landed
      ? 1
      : 1 + (3 * flock.scatter) / PERCH.scatter;
  const { cover } = flock;
  if (cover?.stage !== 'in') return spread;
  const far = Math.hypot(flock.x - cover.x, flock.y - cover.y) / cover.reach;
  return spread * Math.max(cover.open, Math.min(1, far / (BIRD_COVER.closes / BIRD_COVER.leaves)));
}
const perchSpread = ({ species }: Flock) => PERCH.spread / BIRD_SPECIES[species].spread[1];

function birdTurn(flock: Flock, bird: Bird, wobble: number) {
  return flock.perched || flock.landed ? bird.phase * 6 : wobble + bird.phase * 6;
}

/** One bird's rendered offset from its flock centre, written into caller-owned storage. */
function birdOffset(flock: Flock, bird: Bird, turn: number, spread: number, out: Point) {
  if (bird.flight) {
    out.x = bird.flight.x - flock.x;
    out.y = bird.flight.y - flock.y;
    return;
  }
  birdFormationOffset(flock, bird, turn, spread, out);
}

/** Navigation and regrouping retain the normal formation while members fly independently. */
function birdFormationOffset(flock: Flock, bird: Bird, turn: number, spread: number, out: Point) {
  const cos = Math.cos(turn) * spread;
  const sin = Math.sin(turn) * spread;
  const ground = isForager(bird) && flock.landed;
  const blend = ground ? 1 : flock.landing ? flock.landingBlend : 0;
  const ox = bird.ox * cos - bird.oy * sin;
  const oy = bird.ox * sin + bird.oy * cos;
  let x = ox + ((bird.gx ?? ox) - ox) * blend;
  let y = oy + ((bird.gy ?? oy) - oy) * blend;
  if (bird.departure && flock.departureBlend) {
    x += (bird.departure.x - x) * flock.departureBlend;
    y += (bird.departure.y - y) * flock.departureBlend;
  }
  if (bird.takeoff && flock.takeoff) {
    const progress = takeoffProgress(flock, bird);
    x = (bird.takeoff.x - flock.x) * (1 - progress) + x * progress;
    y = (bird.takeoff.y - flock.y) * (1 - progress) + y * progress;
  }
  out.x = x;
  out.y = y;
}

function flyingBirdNear(flock: Flock, near: (x: number, y: number) => boolean) {
  if (flock.flightBounds)
    for (const bird of flock.birds) {
      if (bird.flight && near(bird.flight.x, bird.flight.y)) return true;
    }
  return false;
}

/** The agents of one tile. */
export class TileLife {
  tapRequests?: TapReactions;
  private tapDash?: WeakMap<Mover, number>;
  private tapWake?: WeakMap<Mover, number>;
  tapFeed?: FeedPoint;
  wake(m: Mover, clock: number) {
    m.pause = 0;
    m.lying = m.grooming = false;
    m.beat = undefined;
    this.scenes.wake(m);
    (this.tapWake ??= new WeakMap()).set(m, clock + 2);
  }
  requestEmoji(
    owner: object,
    subject: EmojiSubject,
    mood: EmojiMood,
    clock: number,
    duration = 2.5,
    delay = 0,
    lifetime = 5,
    wordless = false,
    answers = false,
  ) {
    (this.tapRequests ??= new TapReactions()).add(
      {
        owner,
        subject,
        mood,
        eligible: true,
        speaking: false,
        duration,
        expires: clock + delay + lifetime,
        ...(answers && { answers }),
        ...(wordless && { wordless: true }),
      },
      clock + delay,
    );
  }
  /** Cats on the run from a click (life/startle.ts). */
  private readonly bolts = new Map<Mover, Bolt>();
  /** Sends a cat running from `at`; one on the run just keeps going. */
  bolt(m: Mover, at: Point) {
    const { x, y } = at;
    this.bolts.set(m, { ...(this.bolts.get(m) ?? { x, y }), left: STARTLE.cat.seconds });
    this.catPointer?.delete(m);
    this.scenes.wake(m);
  }
  /** It runs from nothing any more. */
  calm(m: Mover) {
    this.bolts.delete(m);
    this.catPointer?.delete(m);
  }
  /** Whether a resting cat runs from the mouse: not when it is fond of it, or the mouse comes softly. */
  private shy(cat: Mover, env: LifeEnv | undefined) {
    const gust = env?.gust;
    if (!gust || env.fond?.has(cat)) return false;
    // A gust that rolls comes in place of the mouse's own breeze, and may be far from here.
    const strength =
      gust.roll === undefined
        ? gust.strength
        : gustStrength(metricGust(gust, this.tile, this.perMeter), cat.x, cat.y);
    return strength > PETTING.startles;
  }
  fleeing(m: Mover) {
    return this.bolts.has(m) || (this.catPointer?.get(m)?.left ?? 0) > 0;
  }
  /** The answer to a poke: it takes the place of whatever they show or were just asked to say. */
  pokeEmoji(owner: object, subject: EmojiSubject, mood: EmojiMood, clock: number) {
    this.momentHost.scenes.quiet(owner);
    (this.tapRequests ??= new TapReactions()).add(
      {
        owner,
        subject,
        mood,
        eligible: true,
        speaking: false,
        poke: true,
        // Not a varied one: what a dog shows next waits for just this long (STARTLE.bubble).
        duration: EMOJI.duration,
        expires: clock + 5,
      },
      clock,
    );
  }
  /** Whether moving someone on would break off what they are at: a talk, a wait, a visit, work. */
  engaged(person: Mover | Gatherer): boolean {
    if (this.momentHost.moments.busy(person) || person.crossingWait?.waiting) return true;
    if ('kind' in person) return this.scenes.visits.has(person);
    return (
      !!person.buys ||
      !!person.sent ||
      ['sit', 'work'].includes(person.behavior) ||
      person.place === 'worship' ||
      !!person.seasonal
    );
  }
  hurry(m: Mover, clock: number, seconds: number = POKED.hurryS) {
    if (m.kind !== 'person') return;
    (this.tapDash ??= new WeakMap()).set(m, clock + seconds);
    m.pause = 0;
    this.scenes.letGo(m);
  }
  /** A cloud out of a vehicle's tailpipe, if it is near enough to have one. */
  cough(m: Mover, clock: number, aside: number) {
    const sourceId = vehicleEffects(m)?.sourceId,
      kind = exhaustKind(m.vehicle);
    if (sourceId === undefined || !kind || !m.vehicle) return;
    const pose = this.pose(m);
    this.puffs.add(
      spawnPuff(sourceId, m.vehicle, { kind, thick: true }, pose, pose, clock, PUFF.life[1], aside, clock, 1, this.perMeter, undefined), // prettier-ignore
    );
  }
  /**
   * A driver told to move on ends their stop, or backs up a little and tries again where something
   * keeps them from getting on. A light, a queue and whoever crosses hold them all the same.
   */
  moveOn(m: Mover) {
    if (m.emergency) return;
    if (this.scenes.services.has(m)) this.scenes.cutShort(m);
    else if ((m.guardWait ?? 0) >= LANE.yieldAfter) m.roadBackoff ??= POKED.backM;
  }
  /** Whether one that stops for a siren would do so half in the corner where that waits for it. */
  private keepsIn(siren: Mover, m: Mover): boolean {
    const { perMeter: pm } = this;
    if (siren.line === m.line || (siren.v ?? siren.speed) > 0.3 * pm) return false;
    const along = this.alongLine(m),
      from = (m.dir === 1 ? along : this.lineLength(m.line) - along) / pm;
    return from < VEHICLES[m.vehicle!].length / 2 + EMERGENCY.outOfCornerM;
  }
  private aside?: StepAside;
  /** Someone standing about at a place steps aside for a while. */
  shoo(g: Gatherer) {
    (this.aside ??= new StepAside()).ask(g, this.time);
  }
  emergencyRouter?: EmergencyRouter;
  /** Projection is local to this owner; geographic state survives seams and zoom changes. */
  private emergencyStops = new WeakMap<
    Mover,
    { target: string; line: number; dir: number; along: number; curb: number }
  >();
  emergencyArrival(m: Mover) {
    const state = m.emergency,
      target = state?.target && this.emergencyRouter?.targets.get(state.target);
    if (!target || !m.vehicle || this.geo.lineIds?.[m.line] !== hashString(target.road)) return;
    let stop = this.emergencyStops.get(m);
    if (!stop || stop.target !== target.id || stop.line !== m.line || stop.dir !== m.dir) {
      const p = lngLatToTile(this.tile, ...target.at),
        c = this.geo.coords;
      let best = 3 * this.perMeter,
        found: typeof stop;
      for (let v = this.geo.starts[m.line]!; v < this.geo.starts[m.line + 1]! - 1; v++) {
        const ax = c[v * 2]!,
          ay = c[v * 2 + 1]!,
          dx = c[v * 2 + 2]! - ax,
          dy = c[v * 2 + 3]! - ay;
        const length = Math.hypot(dx, dy);
        if (!length) continue;
        const t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / length ** 2));
        const error = Math.hypot(p.x - ax - t * dx, p.y - ay - t * dy);
        const alignment = (target.tangent[0] * dx) / length - (target.tangent[1] * dy) / length;
        if (error > best || Math.abs(alignment) < Math.cos(Math.PI / 6)) continue;
        best = error;
        const side = -target.side * Math.sign(alignment * m.dir),
          bounds = this.roadShiftBounds(m);
        found = {
          target: target.id,
          line: m.line,
          dir: m.dir,
          along: this.along[v]! + t * length,
          curb: side > 0 ? bounds[1] : bounds[0],
        };
      }
      if (!found) return;
      this.emergencyStops.set(m, (stop = found));
    }
    const { curb } = stop,
      remaining = ((stop.along - this.along[m.from]! - m.dir * m.d) * m.dir) / this.perMeter;
    if (this.narrows && remaining < EMERGENCY.approachM && remaining >= -0.3) {
      const there = Math.abs(curb - this.offsetOf(m)) <= EMERGENCY.curbToleranceM,
        near = this.narrows.curbFor(m, remaining, there);
      stop.along += m.dir * (near.remaining - remaining) * this.perMeter;
      return { ...near, curb };
    }
    return remaining >= -0.3 ? { remaining, curb, later: false } : undefined;
  }
  readonly puffs = new PuffStore();
  readonly effects = new VehicleEffectTracker(this, () => this.routingSeed);
  private eligible = new Uint8Array(0);

  private captureEffects(
    clock: number,
    dt: number,
    env?: LifeEnv,
    shows?: (kind: AgentKind) => boolean,
    near?: (x: number, y: number) => boolean,
    pass?: StepPass,
    gustAt?: (x: number, y: number) => number,
  ) {
    const enabled = this.effects.begin(
      clock,
      dt,
      env?.effectCellMeters ?? 0,
      env?.wind,
      env?.nextSourceId,
      env?.gust,
      gustAt,
    );
    const visits = this.scenes.visits.size > 0;
    const services = this.scenes.services.size > 0;
    const returned = this.scenes.hasReturnSteps;
    const movers = this.movers;
    if (this.eligible.length < movers.length) this.eligible = new Uint8Array(movers.length);
    const eligible = this.eligible;
    const unfiltered = !this.inspected && !pass?.owns && !shows && !near && !env?.levels && !visits;
    if (unfiltered) eligible.fill(1, 0, movers.length);
    for (let i = 0; i < movers.length; i++) {
      const m = movers[i]!;
      if (!unfiltered)
        eligible[i] = Number(
          this.inspected !== m &&
            (!pass?.owns || pass.owns(m)) &&
            (!shows || shows(m.kind)) &&
            (!near || m.train || near(m.x, m.y)) &&
            (!env?.levels || m.train || m.rank < moverShare(m, env.levels)) &&
            (!visits || !this.scenes.visits.has(m)),
        );
      if (returned && this.scenes.usedReturnStep(m)) eligible[i] = 0;
      if (enabled) {
        if (this.inspected === m) {
          const state = vehicleEffects(m);
          if (state && state.inactiveAt === undefined) state.inactiveAt = clock - dt;
          continue;
        }
        this.effects.capture(m, i, !!eligible[i], this.speeds[i]!, this.caps[i]!, services);
      }
    }
  }

  finishEffects(
    clock: number,
    dt: number,
    wind: LifeEnv['wind'],
    owners?: ReadonlyMap<Mover, TileLife>,
    gust?: CursorGust,
  ) {
    this.effects.finish(clock, dt, wind, owners, gust);
  }

  private readonly sharedRoadVertices = new Set<number>();
  inspected?: object;
  readonly momentHost: MomentHost;
  private readonly overtaking: Overtaking;
  readonly emoji: EmojiObserver;
  /** Observer events and ownership never enter physical flock state. */
  readonly startled: Flock[] = [];
  readonly birdEmojiOwners = new Set<Flock>();
  private pointerInside?: WeakSet<Flock>;
  private tilePointer?: FlockPointer;
  private catPointer?: WeakMap<Mover, { left: number }>;
  private readonly pointerEvents: PointerEvent[] = [];
  /** The city minute of the last step: who is in a hurry goes by it. */
  minutes?: number;
  private readonly followedDogs = new Set<Mover>();
  private readonly emojiInputs: EmojiObservation[] = [];
  private readonly emojiInputPool: Partial<EmojiObservation>[] = [];
  private readonly walkerRng: () => number;
  private seamLimits?: StepPass['seams'];
  private adoptionGrid?: SegmentGrid;
  private ownership?: (p: { x: number; y: number }) => boolean;
  private readonly commerceStallsRng: () => number;
  private readonly vendorRestrictedLineIds: ReadonlySet<number>;
  private readonly commercePeopleRng: () => number;
  private commerceAdmitted = false;
  junctionIndex!: JunctionIndex;
  private readonly localJunctions = new JunctionTable();
  private readonly localJunctionTraffic = new JunctionTraffic();
  private readonly clearingJunctions = new Set<string>();
  private readonly clearingCrossings = new Set<string>();
  readonly junctionCrossings = new JunctionCrossings(this);
  private readonly junctionRequests: JunctionRequest[] = [];
  private junctionMover!: Mover;
  junctionTable!: JunctionTable;
  private junctionTraffic!: JunctionTraffic;
  private junctionFar = false;
  /** Whether it was the exit that had no room, the last time that somebody asked (`junctionAllowed`). */
  private junctionShut = false;
  private junctionPedestrians: PedestrianView = EMPTY_PEDESTRIANS;
  private junctionClock = 0;
  private junctionTileKey = '';
  private junctionIndexInTile = 0;
  private junctionRoom = Infinity;
  private readonly junctionNext = (line: number, dir: 1 | -1) =>
    this.seamExit(this.junctionMover, line, dir);
  private readonly carriedReady = (movement: Movement) =>
    this.junctionAllowed(movement, this.junctionRoom);
  /** Vehicles that move now by line and direction (`line * 2`, 1 more the way it runs), last first. */
  readonly trafficGroups = new Map<number, number[]>();
  private roadRearReachM = 0;
  urgentCount = 0;
  private readonly emergencyYielders = new Map<
    Mover,
    { source: Mover; behind: number; feasible: boolean }
  >();
  readonly emergencyOffsets = new Map<Mover, number>();
  /** Accepted body headings include steering, so a yawed long nose cannot count as clear. */
  private emergencyPassFits(a: Mover, b: Mover) {
    const p = this.pose(a),
      q = this.pose(b),
      sa = VEHICLES[a.vehicle!],
      sb = VEHICLES[b.vehicle!];
    const separation = Math.abs((q.x - p.x) * -a.hy + (q.y - p.y) * a.hx) / this.perMeter;
    const width = (pose: { hx: number; hy: number }, spec: typeof sa) =>
      Math.abs(pose.hx * a.hx + pose.hy * a.hy) * spec.width +
      Math.abs(-pose.hy * a.hx + pose.hx * a.hy) * spec.length;
    return separation >= (width(p, sa) + width(q, sb)) / 2 + FOLLOW.roadGap + FOLLOW.lateralPad;
  }
  private readonly trafficGroupBuffers = new Map<number, number[]>();
  /** Aggregate controller counters for deterministic regression/performance fixtures. */
  readonly motionStats = { steps: 0, hardCaps: 0, waiting: 0 };
  private readonly recoveryProgress = new WeakMap<Mover, number>();
  private readonly blockedRestoration = new WeakMap<
    Mover,
    { line: number; dir: 1 | -1; x: number; y: number; hx: number; hy: number }
  >();
  private readonly recoveryLeaders = new Map<number, Mover>();
  /** Whether the one who means to turn round in a street is getting anywhere with that. */
  private makesRoom(leader: Mover): boolean {
    const approach = this.recoveryApproaches.get(leader);
    return !approach?.held && (approach?.blocked ?? 0) < RECOVERY.contactRetrySeconds;
  }
  private readonly blockedProgress = new WeakMap<
    Mover,
    {
      x: number;
      y: number;
      hx: number;
      hy: number;
      /** The step's way when it was measured from, as `legOf` tells it. */
      leg: number;
      ordinary?: boolean;
    }
  >();
  private readonly walkerRecoveryProgress = new WeakMap<
    Mover,
    { travelled: number; blocked: number }
  >();
  private readonly recoverySearchRetry = new WeakMap<Mover, number>();
  private readonly recoveryApproaches = new WeakMap<
    Mover,
    {
      line: number;
      from: number;
      dir: 1 | -1;
      d: number;
      shift: number;
      blocked?: number;
      /** It leaves the line of a junction to turn round. */
      leaves?: boolean;
      /** It has to wait for something else first. */
      held?: boolean;
    }
  >();
  signals!: SignalControl;
  /** Where roads meet running track here (life/rail-crossings.ts). */
  railCrossings!: RailCrossings;
  crossingWaits!: CrossingWaits;
  private crossingClock = 0;
  private crossingMinimum = 0;
  private readonly crossingCursor = { x: 0, y: 0, hx: 0, hy: 0 };
  private readonly crossingTarget = { x: 0, y: 0 };
  scenes!: LocalScenes;
  private readonly catRng: () => number;
  private readonly runRng: () => number;
  private readonly rushRng: () => number;
  readonly movers: Mover[] = [];
  /** Inert seeds: never stepped, drawn, colliding, visiting sites or donating. */
  readonly pending: PendingSeed[] = [];
  birthCredit = 0;
  readonly flocks: Flock[] = [];
  private readonly flockPointer: FlockPointer = { x: 0, y: 0, cellMeters: 0 };
  private readonly flockDetour: Point = { x: 0, y: 0 };
  private readonly birdOffset: Point = { x: 0, y: 0 };
  private readonly birdFlightStep: BirdFlightStep = { dt: 0, targetX: 0, targetY: 0, speed: 0 };
  private readonly birdFlightPointer = { x: 0, y: 0, reach: 0 };
  readonly parked: Parked[] = [];
  /** The parking lots cars come and go at, if the city has hours for them (life/lots). */
  lots?: LotTraffic;
  /** Trains standing by on sidings: one entry per car (`spawnStandby`). */
  readonly standby: Parked[] = [];
  /** Street vendors with their carts (`spawnStalls`). */
  readonly stalls: Stall[] = [];
  /** Temporary carts use their own population and never consume legacy random streams. */
  readonly seasonalStalls: Stall[] = [];
  private seasonalCandidates?: readonly Stall[];
  private suppressedGround?: {
    movers: SuppressedActors<Mover>;
    gatherers: SuppressedActors<Gatherer>;
    stalls: SuppressedActors<Stall>;
    parked: SuppressedActors<Parked>;
  };
  eventPopulation = 0;
  get population() {
    return (
      this.movers.length + (this.suppressedGround?.movers.hidden.length ?? 0) + this.eventPopulation
    );
  }
  /** Whether someone who stands about here is off the ground for as long as an event has it. */
  hides(g: Gatherer) {
    return !!this.suppressedGround?.gatherers.hidden.includes(g);
  }
  get hasSuppressedActors() {
    return (
      !!this.suppressedGround &&
      Object.values(this.suppressedGround).some((state) => state.hidden.length > 0)
    );
  }
  *residentMovers() {
    yield* this.movers;
    yield* this.suppressedGround?.movers.hidden ?? [];
  }
  /** Every car that stands here, also those that are out of sight while an event has the ground. */
  *residentParked() {
    yield* this.parked;
    yield* this.suppressedGround?.parked.hidden ?? [];
  }
  /** Takes a parked car away for good. */
  unpark(car: Parked) {
    for (const cars of [this.parked, this.suppressedGround?.parked.hidden]) {
      const at = cars?.indexOf(car) ?? -1;
      if (at >= 0) cars!.splice(at, 1);
    }
  }
  reconcileSeasonalActors(
    blocked: (owner: GroundAgent) => boolean,
    parkedBlocked: (owner: Parked) => boolean,
    active: boolean,
  ) {
    if (!active && !this.hasSuppressedActors) return;
    const state = (this.suppressedGround ??= {
      movers: suppressedActors<Mover>(),
      gatherers: suppressedActors<Gatherer>(),
      stalls: suppressedActors<Stall>(),
      parked: suppressedActors<Parked>(),
    });
    reconcileActors(
      this.stalls,
      state.stalls,
      blocked,
      (stall) => this.scenes.removeStall(stall),
      (stall) => this.scenes.addStall(stall),
    );
    reconcileActors(this.gatherers, state.gatherers, blocked);
    reconcileActors(
      this.movers,
      state.movers,
      (m) => (m.kind === 'vehicle' || isWalker(m.kind)) && blocked(m),
      (m) => this.scenes.release(m),
    );
    reconcileActors(this.parked, state.parked, parkedBlocked);
  }

  *allStalls() {
    yield* this.stalls;
    yield* this.seasonalStalls;
  }

  clearSeasonalStalls(limit = 0) {
    while (this.seasonalStalls.length > limit) this.scenes.removeStall(this.seasonalStalls.pop()!);
  }

  admitSeasonalStalls(
    config: NonNullable<SimulationSeason['stalls']>,
    anchors: readonly SeasonAnchor[],
    guard: GroundGuard,
  ) {
    const near = seasonProximity(
      this.tile,
      anchors,
      config.near,
      config.radius_m,
      seasonMarkets(config.near),
    );
    const limit = Math.min(config.per_tile, Math.max(0, MAX_TILE_AGENTS - this.population));
    for (const stall of (this.seasonalCandidates ??= this.prepareSeasonalCandidates())) {
      if (this.seasonalStalls.length >= limit) break;
      if (
        this.seasonalStalls.includes(stall) ||
        !near(stall.x, stall.y) ||
        !this.canIdle(stall) ||
        !guard(stall)
      )
        continue;
      this.seasonalStalls.push(stall);
      this.scenes.addStall(stall);
    }
  }

  private prepareSeasonalCandidates(): Stall[] {
    const rng = random(this.routingSeed ^ 0x3c6ef372);
    const result: Stall[] = [];
    const paints = VEHICLES.cart.paints;
    for (let line = 0; line < this.geo.kinds.length; line++) {
      const kind = this.geo.kinds[line]!;
      if (kind !== LifeLine.path && kind !== LifeLine.plaza) continue;
      const length = this.along[this.last(line)]!;
      if (!length) continue;
      const candidates = Math.min(96, Math.max(1, Math.ceil(length / this.perMeter / 12)));
      for (let n = 0; n < candidates; n++) {
        const p = this.pointAt(line, ((n + rng()) / candidates) * length);
        const side = rng() < 0.5 ? 1 : -1;
        const offset = VENDORS.beside * this.perMeter * side;
        const stall: Stall = {
          x: p.x - p.hy * offset,
          y: p.y + p.hx * offset,
          hx: p.hx,
          hy: p.hy,
          side,
          paint: paints[Math.floor(rng() * paints.length)]!,
          shirt: SHIRT_PAINTS[Math.floor(rng() * SHIRT_PAINTS.length)]!,
          rank: rng(),
          district: 'city',
        };
        if (inTile(stall) && !this.vendorRestrictedLineIds.has(this.geo.lineIds?.[line] ?? -1))
          result.push(stall);
      }
    }
    return result;
  }
  /** People at places: churches, schools, pitches, benches, fields (`spawnGatherers`). */
  readonly gatherers: Gatherer[] = [];
  private seasonalGatherersAdmitted = false;
  get ordinaryGatherers(): readonly Gatherer[] {
    return this.seasonalGatherersAdmitted
      ? this.gatherers.filter((g) => !g.seasonal)
      : this.gatherers;
  }

  /** A zoom transfer commits only after a detached preview passes every admission check. */
  projectFrom(m: Mover, source: TileLife, options: AdoptionOptions = {}): Mover | undefined {
    this.adoptionGrid ??= new SegmentGrid(this.geo, this.perMeter);
    return projectMover(this, source, m, this.adoptionGrid, options);
  }

  /** The street at a place, tile units, that runs the way (hx, hy) goes: its code as on `Mover`. */
  streetAt(x: number, y: number, hx: number, hy: number, id?: number): number | undefined {
    this.adoptionGrid ??= new SegmentGrid(this.geo, this.perMeter);
    let code: number | undefined,
      best = ADOPT.snap * this.perMeter;
    for (const { line, ax, ay, dx, dy, length } of this.adoptionGrid.near(x, y, best)) {
      if (!usableLines.vehicle.includes(this.geo.kinds[line]! as LifeLine)) continue;
      if (id && this.adoptionGrid.identified && this.geo.lineIds?.[line] !== id) continue;
      const along = (hx * dx + hy * dy) / length;
      if (Math.abs(along) < Math.cos((ADOPT.bearing * Math.PI) / 180)) continue;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length ** 2)),
        away = Math.hypot(ax + dx * t - x, ay + dy * t - y);
      if (away > best) continue;
      best = away;
      code = line * 2 + (along > 0 ? 0 : 1);
    }
    return code;
  }

  adoptFrom(
    m: Mover,
    source: TileLife,
    options: AdoptionOptions = {},
    admit?: (preview: Mover) => boolean,
  ): boolean {
    const replace = options.replace;
    if (source === this || !source.movers.includes(m)) {
      options.reject?.('ownership');
      return false;
    }
    if (
      !source.scenes.transferable(m) ||
      (replace && (!this.movers.includes(replace) || !this.scenes.transferable(replace)))
    ) {
      options.reject?.('localScene');
      return false;
    }
    if (this.population - (replace ? 1 : 0) >= MAX_TILE_AGENTS) {
      options.reject?.('capQuota');
      return false;
    }
    if (m.service) {
      const f = frameBetween(source.tile, this.tile);
      this.scenes.takeOver(m, source.scenes, (p) => ({
        x: f.x + p.x * f.scale,
        y: f.y + p.y * f.scale,
      }));
    }
    const preview = this.projectFrom(m, source, options);
    const clock = options.crossingClock ?? source.crossingClock;
    const minimum = options.crossingMinimum ?? source.crossingMinimum;
    if (
      !preview ||
      !this.crossingWaits.permits(preview, undefined, clock, minimum) ||
      (admit && !admit(preview))
    ) {
      if (m.service) this.scenes.release(m);
      return false;
    }
    if (replace) this.release(replace);
    const passing = source.passing.handOver(m);
    this.emoji.adopt(m, source.emoji);
    source.release(m, true);
    if (source.followedDogs.delete(m)) this.followedDogs.add(m);
    if (m.home) {
      const f = frameBetween(source.tile, this.tile);
      m.home = { ...m.home, x: f.x + m.home.x * f.scale, y: f.y + m.home.y * f.scale };
    }
    m.line = preview.line;
    m.from = preview.from;
    m.dir = preview.dir;
    m.d = preview.d;
    m.x = preview.x;
    m.y = preview.y;
    m.hx = preview.hx;
    m.hy = preview.hy;
    m.speed = preview.speed;
    m.v = preview.v;
    m.roadShift = preview.roadShift;
    m.roadSteering = preview.roadSteering;
    m.roadBackoff = preview.roadBackoff;
    if (preview.boatShift !== undefined) m.boatShift = preview.boatShift;
    if (
      m.chosenLane !== undefined ||
      m.lat !== undefined ||
      m.latYaw !== undefined ||
      m.maneuver ||
      preview.maneuver ||
      m.lanePatience !== undefined ||
      m.laneCooldown !== undefined ||
      m.filterRetry !== undefined ||
      m.roadScan !== undefined
    ) {
      m.chosenLane = preview.chosenLane;
      m.lat = preview.lat;
      m.latYaw = preview.latYaw;
      m.maneuver = preview.maneuver;
      m.laneSignal = preview.laneSignal;
      m.lanePatience = preview.lanePatience;
      m.laneCooldown = preview.laneCooldown;
      m.filterRetry = preview.filterRetry;
      m.roadScan = preview.roadScan;
    }
    if (m.swing) {
      const f = frameBetween(source.tile, this.tile);
      m.swing.x = f.x + m.swing.x * f.scale;
      m.swing.y = f.y + m.swing.y * f.scale;
    }
    m.curveLengthM = preview.curveLengthM;
    m.curveCorner = preview.curveCorner;
    m.next = preview.next;
    m.came = preview.came;
    m.entered = preview.entered;
    m.junctionRoute = preview.junctionRoute;
    m.waiting = preview.waiting;
    m.rush = preview.rush;
    if ((m.rush ?? 0) > 0)
      for (const resident of this.residentMovers())
        if ((resident.rush ?? 0) > 0) {
          m.rush = 0;
          break;
        }
    m.crossingWait = preview.crossingWait;
    m.routing = preview.routing;
    m.train = preview.train;
    if (m.service) this.scenes.settleStop(m);
    this.movers.push(m);
    this.passing.takeOver(m, passing);
    if (source.crossingWaits.registry !== this.crossingWaits.registry && m.crossingWait?.waiting)
      source.crossingWaits.registry.release(m.crossingWait.waiting.owner);
    this.crossingWaits.accept(m, undefined, clock, minimum);
    this.effects.adopt(m);
    return true;
  }

  release(m: Mover, transferring = false): void {
    if (!transferring) this.crossingWaits.release(m);
    this.emoji.release(m);
    const index = this.movers.indexOf(m);
    if (index >= 0) this.movers.splice(index, 1);
    if ((m.emergency || m.service) && this.suppressedGround) {
      const hidden = this.suppressedGround.movers.hidden;
      const at = hidden.indexOf(m);
      if (at >= 0) hidden.splice(at, 1);
    }
    this.scenes.release(m);
    this.momentHost.forget(m);
    this.localJunctions.release(m);
    this.recoveryApproaches.delete(m);
    this.blockedProgress.delete(m);
    this.blockedRestoration.delete(m);
    this.walkerRecoveryProgress.delete(m);
    this.recoveryProgress.delete(m);
    this.recoverySearchRetry.delete(m);
    if (this.recoveryLeaders.get(m.line) === m) this.recoveryLeaders.delete(m.line);
  }

  /** Someone who stood about here is no longer one of those who do. */
  releaseGatherer(g: Gatherer) {
    leaveCircle(g, this.gatherers);
    this.gatherers.splice(this.gatherers.indexOf(g), 1);
    this.crossingWaits.release(g);
    this.emoji.release(g);
    this.momentHost.forget(g);
  }

  /** Suspend leadership without discarding a frozen actor's checked retreat target. */
  prepareRecovery(active?: (m: Mover) => boolean, inspecting: object | undefined = this.inspected) {
    if (!this.recoveryLeaders.size) return;
    for (const [line, leader] of this.recoveryLeaders) {
      const index = this.movers.indexOf(leader);
      if (
        index < 0 ||
        leader.line !== line ||
        leader === inspecting ||
        !(active ? active(leader) : this.eligible[index])
      )
        this.recoveryLeaders.delete(line);
    }
  }
  /** Tile units per meter. */
  readonly perMeter: number;
  roadTerrain!: PreparedRoadTerrain;
  /** While water stands in the low streets. */
  wading?: Wading;
  /** What drivers do about a street that is blocked just now. */
  detours?: Detours | undefined;
  private idleGuard?: (owner: GroundAgent, minimum?: number) => boolean;
  private readonly idleBodies: Body[] = [];
  private readonly rng: () => number;
  private readonly routingSeed: number;
  private readonly routeRng: () => number;
  /** Scratch for `followSpeeds`, by mover: its speed, progress along its line, and offset. */
  private speeds = new Float64Array(0);
  private caps = new Float64Array(0);
  private progress = new Float64Array(0);
  offsets = new Float64Array(0);
  followLeaders = new Int32Array(0);
  private followTargets = new Float64Array(0);
  /** What a coasting mover loses in this step, tile units per second (`DRIVER.coast`). */
  private coasting = 0;
  /** How long this step is, s. */
  private stepSeconds = 0;
  private readonly driver = { brake: 1, reaction: 0 };
  /** How people look and where vendors stand: its own stream, so no one else moves for it. */
  private readonly looks: () => number;
  /** People at places: their own stream, so no one else moves for them. */
  private readonly placeRng: () => number;
  private readonly visitorsRng: () => number;
  private readonly congregationsRng: () => number;
  private gathererRng(g: Gatherer) {
    return g.seasonal === 'visitors'
      ? this.visitorsRng
      : g.seasonal === 'congregations'
        ? this.congregationsRng
        : this.placeRng;
  }
  /** Birds' species, landings, and bats: their own stream, so no one else moves for them. */
  private readonly birdRng: () => number;
  /** Ground choices cannot change flight, traffic, or walking random streams. */
  private readonly forageRng: () => number;
  private forageTerrain?: ForageTerrain;
  /** How high the rivers stand, for the birds at their edge. */
  private river = 0;
  private forageGuard?: (from: Point, to: Point) => boolean;
  private readonly forageContext: ForageContext & {
    species: BirdSpecies;
    habitat: Habitat;
    terrain?: ForageTerrain;
  } = {
    x: 0,
    y: 0,
    lx: 0,
    ly: 0,
    perMeter: 1,
    species: 'pigeon',
    habitat: Habitat.park,
    ok: (from, to) => {
      this.forageCheckCount++;
      const { species, habitat, terrain, perMeter } = this.forageContext;
      return (
        !!terrain &&
        forageMovement(species, habitat, from, to, terrain, perMeter, this.river) &&
        (!this.forageGuard || this.forageGuard(from, to))
      );
    },
  };
  private forageCheckCount = 0;
  /** Includes centre/layout candidates and complete ground movement validations. */
  get forageChecks() {
    return this.forageCheckCount;
  }

  /** Seasonal footprints change independently of immutable tile terrain. */
  setForageGuard(guard: ((from: Point, to: Point) => boolean) | undefined) {
    this.forageGuard = guard;
    if (!guard) return;
    for (const flock of this.flocks) {
      if (!flock.landed && !flock.landing) continue;
      let unsafe = false;
      for (const bird of flock.birds) {
        if (!isForager(bird)) continue;
        const p = {
          x: (flock.landing ? flock.lx : flock.x) + bird.gx,
          y: (flock.landing ? flock.ly : flock.y) + bird.gy,
        };
        const to = {
          x: (flock.landing ? flock.lx : flock.x) + bird.tx,
          y: (flock.landing ? flock.ly : flock.y) + bird.ty,
        };
        this.forageCheckCount++;
        if (!guard(p, to)) {
          const moving = bird.tx !== bird.gx || bird.ty !== bird.gy;
          if (moving) this.forageCheckCount++;
          if (!moving || !guard(p, p)) unsafe = true;
          else {
            bird.tx = bird.gx;
            bird.ty = bird.gy;
          }
        }
      }
      if (unsafe) {
        this.beginDeparture(flock);
        flock.landed = false;
        this.pickDestination(flock, { prepare: false });
        flock.perch = -1;
        flock.landing = false;
        flock.landingAttempted = false;
        flock.scatter = PERCH.scatter;
      }
    }
  }
  /** Dogs: their own stream, so no one else moves for them. */
  private readonly dogRng: () => number;
  private readonly petCompany: PetCompany;
  private readonly habit = plainHabit();
  /** Road lines with vehicles parked along their curbs; traffic drives on what is left. */
  private readonly parkingLines = new Set<number>();
  readonly roadVertices = new Map<number, { code: number; vertex: number }[]>();
  /** Per vertex, the distance along its line from the line's first vertex, in tile units. */
  readonly along: Float64Array;
  /** From the vertex before to each, tile units (`segment`). */
  private readonly segments: Float64Array;
  /** Line ends by packed position, holding line * 2 + (0 start, 1 end). */
  private readonly ends = new Map<number, number[]>();
  private readonly exitHeading = new Float64Array(4);
  private readonly seamExitOptions: number[] = [];
  private readonly curvable: Uint8Array;
  /** Fixed obstacles lanes bend around (`setLaneTerrain`); none without a world guard. */
  laneTerrain?: LaneTerrain;
  /** Per road vertex, how far its bend runs either way, tile units (`bendReaches`); by line. */
  private readonly reaches: (Float64Array | undefined)[] = [];
  /** Where the road turns: at a line's own vertices, and from one line into another. */
  private readonly turns = new Map<number, RoadTurn>();
  private readonly enteredTurns = new WeakMap<object, RoadTurn>();
  private turnCount = 0;
  /** How fast the lane last asked for moves sideways there, m per metre travelled. */
  private laneRun = 0;
  /** Lane bends by line, direction, vehicle and lane; null when the ordinary lane is clear. */
  private readonly laneBends = new Map<number, Float32Array | null>();
  private readonly bendIntervals = new WeakMap<Float32Array, readonly [number, number]>();
  /** Per line: 0 not yet looked at, 1 no fixed obstacle anywhere near it, 2 some near it. */
  private laneNear: Uint8Array = new Uint8Array(0);
  /** The same per vertex, for corner curves (`clearCorner`). */
  private cornerNear: Uint8Array = new Uint8Array(0);
  /** Corner curves already checked against fixed obstacles (`clearCorner`). */
  private readonly clearCorners = new Map<string, Corner>();
  /** Whether each vehicle gets round each turn (`getsRound`). */
  private readonly rounds = new Map<string, boolean>();
  /** How many more turns may be tried in this step for those who are not there yet. */
  private roundsLeft = 0;
  /** The last few a vehicle came up with on the move: its way ahead can hold several corners. */
  private transientCorners = new WeakMap<Mover, { key: string; curve: Corner }[]>();
  private laneQueryRegion?: readonly [number, number, number, number];
  /** Decisions made after line entry are shared by this mover's clearance retries. */
  private readonly enteredExits = new Map<number, number>();
  time = 0;
  private junctions: { x: number; y: number; radius: number }[] = [];

  pedestrianCrossings!: PedestrianCrossings;
  private readonly pathScratch: { cursor: Mover; at: Pose; next: Pose }[] = [];
  private readonly pedestrianPose: Pose = { x: 0, y: 0, hx: 1, hy: 0 };
  private readonly followingPose: Pose = { x: 0, y: 0, hx: 1, hy: 0 };
  private readonly leaderPose: Pose = { x: 0, y: 0, hx: 1, hy: 0 };
  private readonly envelopePose: Pose = { x: 0, y: 0, hx: 1, hy: 0 };
  private readonly followingEnvelopes: { length: number; width: number }[] = [];
  private readonly followingEnvelopeEpochs: number[] = [];
  private followingEnvelopeEpoch = 0;
  private readonly followingManeuverOffsets: number[] = [];
  private readonly followingManeuverEpochs: number[] = [];
  private readonly followingVaries: boolean[] = [];
  private readonly followingVariesEpochs: number[] = [];
  private readonly followingEnds: number[] = [];
  private readonly followingEndEpochs: number[] = [];
  /** Borrowed only by the synchronous physical query; generator/cache results remain detached. */
  private readonly straightSegments: PedestrianSegment[] = [
    { x: 0, y: 0, hx: 1, hy: 0, length: 0, ahead: 0, line: 0 },
  ];
  private stoppedPaths?: WeakMap<
    Mover,
    {
      at: Pick<
        Mover,
        | 'x'
        | 'y'
        | 'hx'
        | 'hy'
        | 'line'
        | 'from'
        | 'dir'
        | 'd'
        | 'lane'
        | 'chosenLane'
        | 'laneBefore'
        | 'lat'
        | 'latYaw'
        | 'maneuver'
        | 'roadShift'
        | 'roadYaw'
        | 'came'
        | 'next'
        | 'curveLengthM'
        | 'curveCorner'
        | 'entered'
      >;
      exit: number | undefined;
      route: Mover['junctionRoute'];
      range: number;
      physicalRange: number;
      segments: PedestrianSegment[];
    }
  >;

  constructor(
    readonly tile: TileId,
    readonly geo: LifeGeometry,
    seed: number,
    private readonly traffic: ResolvedTraffic = resolveTraffic(),
    deferred = false,
    momentOptions?: MomentOptions,
    private readonly forageMode: ForageMode = 'standalone',
    emojiOptions?: TileEmojiOptions,
    /** Streets that are lined with stalls (the pack's `life.stalls`). */
    private readonly stallRows: readonly StallRow[] = [],
  ) {
    this.perMeter = 1 / metersPerUnit(tile);
    this.rng = random(seed);
    this.walkerRng = random(seed ^ 0x3c6ef372);
    this.routingSeed = seed;
    this.routeRng = random(seed ^ 0x2545f491);
    this.looks = random(seed ^ 0xc2b2ae35);
    this.placeRng = random(seed ^ 0x27d4eb2f);
    this.visitorsRng = random(seed ^ 0x63a8f127);
    this.congregationsRng = random(seed ^ 0x4e19b6cd);
    this.birdRng = random(seed ^ 0x165667b1);
    this.forageRng = random(seed ^ 0x4f1bbcdc);
    this.dogRng = random(seed ^ 0xd3a2646c);
    this.catRng = random(seed ^ 0x68e31da4);
    this.petCompany = new PetCompany(random(seed ^ 0x7c4a91d3), this.perMeter);
    this.runRng = random(seed ^ 0xcc9e2d51);
    this.rushRng = random(seed ^ 0x5a17d3e9);
    this.commerceStallsRng = random(seed ^ 0xa24baed5);
    this.vendorRestrictedLineIds = new Set(geo.vendorRestrictedLineIds);
    this.commercePeopleRng = random(seed ^ 0x9fb21c65);
    const lines = geo.kinds.length;
    this.along = new Float64Array(geo.coords.length / 2);
    this.segments = new Float64Array(geo.coords.length / 2).fill(NaN, 0, 1);
    for (let v = 1, c = geo.coords; v < this.segments.length; v++)
      this.segments[v] = Math.hypot(c[v * 2]! - c[v * 2 - 2]!, c[v * 2 + 1]! - c[v * 2 - 1]!);
    this.curvable = new Uint8Array(lines);
    this.momentHost = new MomentHost(this, seed, momentOptions);
    this.overtaking = new Overtaking(this.perMeter);
    if (geo.humps?.length) this.humps = new Humps(this);
    this.emoji = new EmojiObserver(seed, this.perMeter, {
      ...emojiOptions,
      byRiver: ({ x, y }) =>
        edgeShift(this.geo.banks, x, y, 1, EMOJI.riverReach * this.perMeter) !== 0,
      bound: (m) =>
        m.vehicle &&
        emojiOptions?.routes?.()?.bound(
          m,
          m.vehicle,
          tileToLngLat(tile, m),
          tileToLngLat(tile, {
            x: m.x + m.hx * this.perMeter,
            y: m.y + m.hy * this.perMeter,
          }),
        ),
      outlook: (at) => this.momentHost.outlook(at),
    });
    if (!deferred) complete(this.prepare());
  }

  /** The instance remains private to its preparation job until this iterator completes. */
  *prepare(): Generator<void, TileLife, void> {
    const { tile, geo, routingSeed: seed } = this;
    const lines = geo.kinds.length;
    const recordRoadVertex = sharedRoadVertexRecorder(
      geo.coords,
      geo.kinds,
      this.sharedRoadVertices,
    );
    this.roadTerrain = yield* prepareRoadTerrainSteps(geo, this.perMeter);
    if (geo.roosts.length)
      this.forageTerrain = yield* prepareForageTerrainSteps(geo, this.perMeter, this.forageMode);
    for (let line = 0; line < lines; line++) {
      this.addEnd(this.first(line), line * 2);
      this.addEnd(this.last(line), line * 2 + 1);
      recordRoadVertex(this.first(line), line);
      for (let v = this.first(line) + 1; v <= this.last(line); v++) {
        recordRoadVertex(v, line);
        this.along[v] = this.along[v - 1]! + this.segment(v - 1, v);
        if ((v & 127) === 0) yield;
      }
      if (geo.kinds[line]! <= LifeLine.roadMinor) {
        for (let v = this.first(line); v <= this.last(line); v++) {
          const key = this.endKey(v),
            list = this.roadVertices.get(key) ?? [];
          if (v < this.last(line)) list.push({ code: line * 2, vertex: v });
          if (v > this.first(line)) list.push({ code: line * 2 + 1, vertex: v });
          this.roadVertices.set(key, list);
        }
      }
      yield;
    }
    for (let line = 0; line < lines; line++)
      this.curvable[line] = Number(
        this.last(line) - this.first(line) > 1 ||
          (this.ends.get(this.endKey(this.first(line)))?.length ?? 0) > 1 ||
          (this.ends.get(this.endKey(this.last(line)))?.length ?? 0) > 1 ||
          (this.roadVertices.get(this.endKey(this.first(line)))?.length ?? 0) > 1 ||
          (this.roadVertices.get(this.endKey(this.last(line)))?.length ?? 0) > 1,
      );
    this.signals = new SignalControl(tile, geo, this.perMeter, this.along, true);
    yield* this.signals.prepare(tile, geo);
    this.railCrossings = new RailCrossings(geo, this.perMeter, this.along, true);
    yield* this.railCrossings.prepare();
    this.crossingWaits = new CrossingWaits(
      geo,
      this.perMeter,
      (owner, minimum, natural, cursor) =>
        this.groundBodies(
          natural && 'crossingWait' in owner ? { ...owner, crossingWait: undefined } : owner,
          minimum,
          undefined,
          owner,
          cursor,
        ),
      this.roadTerrain.access,
      (owner, minimum) => this.crossingRadius(owner, minimum),
    );
    const crossings = new PedestrianCrossings(tile, this.perMeter);
    this.pedestrianCrossings = crossings;
    yield* crossings.prepare(geo, this.signals);
    this.junctionIndex = new JunctionIndex(tile, geo, this.perMeter, this.along, true);
    yield* this.junctionIndex.prepare(tile);
    this.junctionCrossings.prepare([this]);
    // Parking first, on its own random stream: it narrows the lanes, but doesn't change who
    // else is out.
    yield* this.findJunctions();
    yield* this.spawnParked(random(seed ^ 0x9e3779b9));
    yield* this.spawnStandby(random(seed ^ 0x85ebca6b));
    for (let line = 0; line < lines;) {
      const { end } = this.populationRange(line);
      yield* this.spawnOn(line, false, end);
      line = end;
    }
    // Dogs last, on their own stream: they don't change who else is out.
    for (let line = 0; line < lines;) {
      const kind = geo.kinds[line];
      const end =
        kind === LifeLine.path || kind === LifeLine.plaza
          ? this.populationRange(line).end
          : line + 1;
      yield* this.spawnOn(line, true, end);
      line = end;
    }
    yield* this.spawnStalls();
    yield* this.spawnStallRows();
    yield* this.spawnGatherers();
    yield* this.spawnFlocks();
    this.scenes = new LocalScenes(
      geo,
      this.perMeter,
      seed,
      this.stalls,
      (m) => this.canIdle(m),
      (m) => !!m.offRoad || this.momentHost.holds(m) || (m.kind === 'cat' && this.fleeing(m)),
      true,
      { x: tile.x * EXTENT, y: tile.y * EXTENT },
    );
    this.scenes.curbShift = (m, line) => Math.abs(this.curbLane(m, line) - this.mergeLane(m, line));
    this.scenes.curbside = (spot) => this.curbside(spot);
    this.scenes.roadsAhead = (m, metres) => this.roadsAhead(m, metres);
    this.scenes.takeRoad = (m, { route }) => {
      if (m.routing && route.length)
        m.routing = { ...m.routing, route: { from: m.routing.turns, exits: route } };
    };
    this.scenes.relocated = (m) => this.relocated(m);
    this.scenes.stride = (m) => this.stride(m);
    this.scenes.cell = () => this.crossingMinimum;
    yield* this.scenes.prepare(geo, this.stalls);
    yield* this.spawnCats();
    return this;
  }

  private first(line: number) {
    return this.geo.starts[line]!;
  }

  private last(line: number) {
    return this.geo.starts[line + 1]! - 1;
  }

  endKey(vertex: number) {
    return vertexKey(this.geo.coords[vertex * 2]!, this.geo.coords[vertex * 2 + 1]!);
  }

  private addEnd(vertex: number, code: number) {
    const key = this.endKey(vertex);
    const list = this.ends.get(key);
    if (list) list.push(code);
    else this.ends.set(key, [code]);
  }

  /** Connected road ends are off-screen entrances, never in-view replacement spawn points. */
  continuesRoad(line: number, atStart: boolean): boolean {
    const vertex = atStart ? this.first(line) : this.last(line);
    const endpoint = line * 2 + (atStart ? 0 : 1);
    return (
      (this.sharedRoadVertices.has(this.endKey(vertex)) ||
        this.ends
          .get(this.endKey(vertex))
          ?.some(
            (code) => code !== endpoint && this.geo.kinds[code >> 1]! <= LifeLine.roadMinor,
          )) ??
      false
    );
  }

  /** The road between two vertices next to each other, tile units. */
  private segment(a: number, b: number) {
    return this.segments[Math.max(a, b)]!;
  }

  /** A line's length in tile units. */
  lineLength(line: number) {
    return this.along[this.last(line)]!;
  }

  populationRange(line: number): { first: number; end: number } {
    let first = line;
    let end = line + 1;
    const group = this.geo.spawnGroups?.[line];
    while (group !== undefined && first > 0 && this.geo.spawnGroups![first - 1] === group) first--;
    while (
      group !== undefined &&
      end < this.geo.kinds.length &&
      this.geo.spawnGroups![end] === group
    )
      end++;
    return { first, end };
  }

  /** Combined length of a population's contiguous routing pieces, in tile units. */
  populationLength(first: number, end: number): number {
    let length = 0;
    for (let piece = first; piece < end; piece++) length += this.lineLength(piece);
    return length;
  }

  /** Locate a distance measured from the chosen end of a population line. */
  populationPiece(first: number, end: number, distance: number, dir: 1 | -1) {
    let line = dir === 1 ? first : end - 1;
    for (let count = 1; count < end - first; count++) {
      const length = this.lineLength(line);
      if (distance < length) break;
      distance -= length;
      line += dir;
    }
    return { line, distance };
  }

  /**
   * A crossing, or another short walking line, joined to no other walking line at either end (no
   * mapped sidewalk): nobody lives there, or they would only pace back and forth across the road.
   */
  strandedWalk(line: number): boolean {
    const kind = this.geo.kinds[line]!;
    if (kind !== LifeLine.path && kind !== LifeLine.plaza) return false;
    const range = this.populationRange(line);
    if (
      this.populationLength(range.first, range.end) / this.perMeter >= STRANDED_WALK_M &&
      !this.crossingLine(range.first)
    )
      return false;
    const joined = (atStart: boolean) => {
      const v = atStart ? this.first(range.first) : this.last(range.end - 1);
      const x = this.geo.coords[v * 2]!,
        y = this.geo.coords[v * 2 + 1]!;
      // Cut at the tile's edge, it goes on in the next tile.
      if (x <= 0 || y <= 0 || x >= EXTENT || y >= EXTENT) return true;
      return (
        this.ends
          .get(this.endKey(v))
          ?.some(
            (code) =>
              (code >> 1 < range.first || code >> 1 >= range.end) &&
              !this.geo.navigationOnly?.[code >> 1] &&
              (this.geo.kinds[code >> 1] === LifeLine.path ||
                this.geo.kinds[code >> 1] === LifeLine.plaza),
          ) ?? false
      );
    };
    return !joined(true) && !joined(false);
  }

  /**
   * Crossing stripes by centre, with how far they reach across the road: raster/geometry.ts
   * centres each crossing's walking line on its stripes, `CROSSING_WALK_PAST_M` beyond them.
   */
  private crossingReach?: Map<number, Point[]>;

  /** Whether a walking line is a crossing's own: two points, centred on its stripes. */
  private crossingLine(line: number): boolean {
    if (this.last(line) - this.first(line) !== 1) return false;
    if (!this.crossingReach) {
      this.crossingReach = new Map();
      for (const area of this.geo.areas ?? []) {
        const ring = area.rings[0];
        if (area.kind !== 'crossing' || !ring || ring.length < 4) continue;
        let x = 0,
          y = 0;
        for (let i = 0; i < 4; i++) {
          x += ring[i]!.x / 4;
          y += ring[i]!.y / 4;
        }
        this.crossingReach.set(vertexKey(Math.round(x), Math.round(y)), ring.slice(0, 4));
      }
    }
    const c = this.geo.coords,
      a = this.first(line);
    const x = (c[a * 2]! + c[a * 2 + 2]!) / 2,
      y = (c[a * 2 + 1]! + c[a * 2 + 3]!) / 2;
    const ring = this.crossingReach.get(vertexKey(Math.round(x), Math.round(y)));
    if (!ring) return false;
    const half = this.lineLength(line) / 2;
    const hx = (c[a * 2 + 2]! - c[a * 2]!) / (2 * half),
      hy = (c[a * 2 + 3]! - c[a * 2 + 1]!) / (2 * half);
    let reach = 0;
    for (const p of ring) reach = Math.max(reach, Math.abs((p.x - x) * hx + (p.y - y) * hy));
    return Math.abs(half - reach - CROSSING_WALK_PAST_M * this.perMeter) < 0.5 * this.perMeter;
  }

  /** Spawn the movers of `line`: its dogs with `dogs`, else everyone else. */
  private *spawnOn(line: number, dogs = false, endLine = line + 1): Generator<void, void, void> {
    if (this.geo.navigationOnly?.[line]) return;
    const kind = this.geo.kinds[line]! as LifeLine;
    const rules = spawnRules[kind];
    const road = trafficRoadFor[kind];
    const length = this.populationLength(line, endLine);
    const meters = length / this.perMeter;
    if (!rules || meters === 0) return;
    const rng = dogs ? this.dogRng : this.rng;
    for (const rule of rules) {
      // Cats spawn last on their own stream and with their own tile cap.
      if (rule.kind === 'cat') continue;
      if ((rule.kind === 'dog') !== dogs) continue;
      const count = Math.floor(meters / rule.spacing + rng());
      for (let i = 0; i < count && this.population < MAX_TILE_AGENTS; i++) {
        yield;
        let dir: 1 | -1 = rng() < 0.5 ? 1 : -1;
        const flow = this.geo.oneway?.[line];
        if (rule.kind === 'vehicle' && flow) dir = flow === 1 ? 1 : -1;
        let speed = between(rng, rule.speed);
        let vehicle: CraftType | undefined;
        let paint = 0;
        let lane = 0;
        let train: Train | undefined;
        if (rule.kind === 'train') {
          const cars = consist(Math.round(between(rng, TRAIN.coaches)));
          paint = TRAIN_PAINTS[Math.floor(rng() * TRAIN_PAINTS.length)]!;
          train = newTrain(cars);
        }
        if ((rule.kind === 'vehicle' || rule.kind === 'boat') && road) {
          vehicle = pickVehicle(this.traffic[road], rng());
          const spec = VEHICLES[vehicle];
          speed = Math.min(speed * spec.speed, spec.maxSpeed ?? Infinity);
          paint = spec.paints[Math.floor(rng() * spec.paints.length)]!;
          if (rule.kind === 'vehicle') lane = bornLane(vehicle, rng());
        }
        if (rule.kind === 'dog') paint = DOG_PAINTS[Math.floor(rng() * DOG_PAINTS.length)]!;
        const mover: Mover = {
          kind: rule.kind,
          line,
          from: dir === 1 ? this.first(line) : this.last(line),
          dir,
          d: 0,
          speed: speed * this.perMeter,
          vehicle,
          paint,
          lane,
          pause: 0,
          rank: rng(),
          x: 0,
          y: 0,
          hx: 1,
          hy: 0,
          train,
        };
        if (mover.kind === 'vehicle' && hasTurnSignals(vehicle))
          mover.routing = this.newRouting(this.movers.length);
        if (rule.kind === 'person') {
          mover.group = this.spawnGroup();
          // Somewhere in their stride, so a crowd doesn't step in time.
          mover.walked = this.looks() * 2 * PEOPLE.stride;
          if (mover.group.some((w) => w.figure === 'child')) mover.speed *= WALK_PACE.withChild;
          mover.speed = ownSpeed(mover, mover.speed, this.perMeter);
        }
        if (rule.kind === 'dog') mover.walked = rng() * 2 * DOG.stride;
        // Routing splits keep the original population and random draws in their original order.
        const position = this.populationPiece(line, endLine, rng() * length, dir);
        mover.line = position.line;
        mover.from = dir === 1 ? this.first(position.line) : this.last(position.line);
        this.advance(mover, position.distance, false);
        if (rule.kind === 'person') this.placeInDistrict(mover);
        if (
          rule.kind === 'vehicle' &&
          (this.trapped(mover) || !this.junctionIndex.canSpawnVehicle(mover))
        )
          continue;
        // A train pulls in until the track behind it holds all its cars.
        if (train) {
          this.moveTrain(mover, trainLength(train.cars) * this.perMeter);
          mover.pause = 0;
        }
        if (
          rule.kind !== 'person' ||
          (usableLines.person.includes(kind) && !this.strandedWalk(position.line))
        )
          this.movers.push(mover);
      }
    }
  }

  /** Whether one that the city has sent doesn't drive past others on a street, as whoever comes the
   * other way would be in front of it as it goes by. */
  staysInLine(siren: Mover, line = siren.line): boolean {
    const { width } = VEHICLES[siren.vehicle!];
    return !!siren.service && this.roadWidth(line) < 2 * EMERGENCY.carM + width;
  }

  /** A road line's width for driving: less the parking strips along its curbs, if any. */
  roadWidth(line: number) {
    const width = this.geo.widths[line] || DEFAULT_ROAD_WIDTH_M;
    return this.parkingLines.has(line) ? width - 2 * PARKED.strip : width;
  }

  /** Each line's lanes once asked for, until the parking strips along it change. */
  private readonly laneLayouts: Readonly<ReturnType<typeof laneLayout>>[] = [];
  /** The same driving width used by poses, including retained parking strip decisions. */
  directionalLanes(line: number) {
    return (this.laneLayouts[line] ??= laneLayout(
      this.roadWidth(line),
      this.geo.oneway?.[line] ?? 0,
    ));
  }

  private readonly laneEnds = new Map<number, boolean>();
  /** Whether a street that one can go on into at the end of a line has fewer lanes than that line. */
  lanesEnd(line: number, dir: 1 | -1): boolean {
    const code = line * 2 + (dir === 1 ? 1 : 0);
    let ends = this.laneEnds.get(code);
    if (ends === undefined) {
      const { count } = this.directionalLanes(line);
      ends =
        count > 1 &&
        this.exitOptions(
          { kind: 'vehicle', line, dir },
          dir === 1 ? this.last(line) : this.first(line),
        ).some((exit) => this.directionalLanes(exit >> 1).count < count);
      this.laneEnds.set(code, ends);
    }
    return ends;
  }
  /** Which lane of `line` a vehicle comes out in, and how far to the right of its own that lies, m. */
  laneInto(m: Mover, line: number): { lane: number; shift: number } {
    return {
      lane: laneIndex(this.laneOf(m, line), this.directionalLanes(line).count),
      shift: this.mergeLane(m, line) - this.mergeLane(m),
    };
  }

  private shiftedOffset(m: Mover, offset: number, line = m.line): number {
    if (m.roadShift === undefined) return offset;
    const [minimum, maximum] = this.roadShiftBounds(m, line);
    return Math.max(minimum, Math.min(maximum, offset + m.roadShift));
  }

  roadShiftBounds(m: Mover, line = m.line): readonly [number, number] {
    return this.laneBounds(VEHICLES[m.vehicle!].width, line);
  }

  /**
   * Where a vehicle may drive to clear a fixed obstacle, m right of the centre line: the whole
   * road, as a driver passes a curb across the centre line when it must (the guard still keeps
   * it off oncoming traffic). Inferred widths get `ROAD_AVOID.shoulder` at the edge.
   */
  private laneBounds(width: number, line: number): readonly [number, number] {
    const edge = Math.max(0, this.roadWidth(line) / 2 - width / 2 + ROAD_AVOID.shoulder);
    return [-edge, edge];
  }

  /** Points in travel order for lane bends, metres apart from the line's own vertices. */
  private travelPoints(line: number, dir: 1 | -1): Float64Array {
    const first = this.first(line),
      last = this.last(line);
    const out = new Float64Array((last - first + 1) * 2);
    const c = this.geo.coords;
    for (let i = 0, v = dir === 1 ? first : last; i <= last - first; i++, v += dir) {
      out[i * 2] = c[v * 2]!;
      out[i * 2 + 1] = c[v * 2 + 1]!;
    }
    return out;
  }

  /** Lane bends follow the movement guard's fixed obstacles; set by the world with its terrain. */
  setLaneTerrain(terrain: LaneTerrain | undefined) {
    if (terrain === this.laneTerrain) return;
    this.laneTerrain = terrain;
    this.laneBends.clear();
    this.tights.clear();
    this.carries.clear();
    this.sweeps.clear();
    this.oncoming.reground();
    this.narrows?.reground();
    this.holes?.reground();
    this.clearCorners.clear();
    this.rounds.clear();
    this.deadEnds.reground();
    this.transientCorners = new WeakMap();
    this.laneNear = new Uint8Array(this.geo.kinds.length);
    this.cornerNear = new Uint8Array(this.geo.coords.length / 2);
  }

  /**
   * Has a copy of a vehicle go so many m along its way, unless its body hits something fixed before:
   * whether it does. Others in traffic don't count. Unless it `plans`, it knows its way already.
   */
  hitches(ghost: Mover, metres: number, step: number, plans = true): boolean {
    const hits = (body: Body) => !!this.laneTerrain?.hits(body);
    let before: Body | undefined;
    for (let gone = 0; ; gone += step) {
      if (plans) this.prepareTurn(ghost);
      const body = { ...this.groundBodies(ghost)[0]! };
      if (hits(body)) return true;
      // At the end of a street it turns on the spot, as the movement guard has it.
      if (before && before.hx * body.hx + before.hy * body.hy < -0.95)
        for (let i = 1; i < 8; i++) {
          const turned = Math.atan2(before.hy, before.hx) + (Math.PI * i) / 8,
            x = before.x + ((body.x - before.x) * i) / 8,
            y = before.y + ((body.y - before.y) * i) / 8;
          if (hits({ ...body, x, y, hx: Math.cos(turned), hy: Math.sin(turned) })) return true;
        }
      if (gone >= metres) return false;
      before = body;
      this.advance(ghost, step * this.perMeter);
    }
  }

  /** All lane and corner queries fit inside these tile-metre bounds. Geometry is immutable. */
  laneQueryBounds(): readonly [number, number, number, number] {
    if (this.laneQueryRegion) return this.laneQueryRegion;
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (let line = 0; line < this.geo.kinds.length; line++) {
      if (this.geo.kinds[line]! > LifeLine.roadMinor) continue;
      const reach =
        this.roadWidth(line) / 2 + ROAD_AVOID.shoulder + LONGEST_ROAD_VEHICLE_M + FILLET_RUN_ON_M;
      for (let v = this.first(line); v <= this.last(line); v++) {
        const x = this.geo.coords[v * 2]! / this.perMeter,
          y = this.geo.coords[v * 2 + 1]! / this.perMeter;
        x0 = Math.min(x0, x - reach);
        y0 = Math.min(y0, y - reach);
        x1 = Math.max(x1, x + reach);
        y1 = Math.max(y1, y + reach);
      }
    }
    return (this.laneQueryRegion = [x0, y0, x1, y1]);
  }

  /** How a vehicle's lane bends around all that is in its way along `line` (lane-clearance.ts). */
  private laneBendOf(m: Mover, line: number, dir: 1 | -1): Float32Array | undefined {
    if (!this.laneTerrain || m.kind !== 'vehicle' || !m.vehicle) return;
    if (this.geo.kinds[line]! > LifeLine.roadMinor) return;
    const preference = this.laneOf(m, line),
      bend = this.fixedBend(m.vehicle, line, dir, preference);
    const under = this.narrows ? this.narrows.bend(m.vehicle, line, dir, preference, bend) : bend;
    return this.holes ? this.holes.bend(m, m.vehicle, line, dir, preference, under) : under;
  }

  /** Its potholes, where the pack has them and it is known where they are (potholes.ts). */
  holes?: HoleLanes | undefined;
  /** Its speed humps, if it has any (humps.ts). */
  readonly humps?: Humps;

  /** Whatever stands in the streets here for a while, if anything does (narrows.ts). */
  narrows?: TileNarrows;
  /** Who gives way where two can't meet, and who overtakes on a street of one lane each way. */
  readonly oncoming = new Oncoming(this);
  readonly passing = new Passing(this);
  /** How the traffic makes way for a siren (make-way.ts). */
  readonly makeWay = new MakeWay(this);
  /** What drivers think of it (overtaking-moods.ts). */
  readonly overtakes = new OvertakingMoods();
  /** Who goes first where two lanes run into one (zipper.ts). */
  readonly zipper = new Zipper(this);

  /** How a craft drives along a road before anyone puts something in its way, and round what. */
  laneOn(vehicle: CraftType, line: number, dir: 1 | -1, preference: number) {
    return {
      lane: this.laneSpec(vehicle, line, dir, preference),
      bend: this.laneTerrain && this.fixedBend(vehicle, line, dir, preference),
      terrain: this.laneTerrain,
    };
  }
  /** Only where that lane runs, for those who look at many: its middle, m, and how it bends. */
  laneCourse(vehicle: CraftType, line: number, dir: 1 | -1, preference: number) {
    return {
      base: this.laneMiddle(vehicle, line, preference),
      bend: this.laneTerrain && this.fixedBend(vehicle, line, dir, preference),
    };
  }

  /** How far along its line a mover is, whichever way it goes, tile units. */
  alongLine(m: Mover): number {
    return this.along[m.from]! + m.dir * m.d;
  }

  private laneSpec(vehicle: CraftType, line: number, dir: 1 | -1, preference: number): LaneSpec {
    const spec = VEHICLES[vehicle],
      base = this.laneMiddle(vehicle, line, preference);
    const [lo, hi] = this.laneBounds(spec.width, line);
    return {
      points: this.travelPoints(line, dir),
      perMeter: this.perMeter,
      base,
      lo: Math.min(lo, base),
      hi: Math.max(hi, base),
      length: spec.length,
      width: spec.width,
      shared: !this.geo.oneway?.[line],
    };
  }

  /** How a lane bends around the fixed obstacles along `line`. */
  private fixedBend(
    vehicle: CraftType,
    line: number,
    dir: 1 | -1,
    preference: number,
  ): Float32Array | undefined {
    if (this.laneNear[line] === 0) {
      // Any lane of any vehicle reaches at most this far from the centre line.
      const reach = this.roadWidth(line) / 2 + ROAD_AVOID.shoulder + LONGEST_ROAD_VEHICLE_M;
      const c = this.geo.coords;
      let x0 = Infinity,
        y0 = Infinity,
        x1 = -Infinity,
        y1 = -Infinity;
      for (let v = this.first(line); v <= this.last(line); v++) {
        x0 = Math.min(x0, c[v * 2]!);
        y0 = Math.min(y0, c[v * 2 + 1]!);
        x1 = Math.max(x1, c[v * 2]!);
        y1 = Math.max(y1, c[v * 2 + 1]!);
      }
      const pm = this.perMeter;
      this.laneNear[line] = this.laneTerrain!.near(
        x0 / pm - reach,
        y0 / pm - reach,
        x1 / pm + reach,
        y1 / pm + reach,
      )
        ? 2
        : 1;
    }
    if (this.laneNear[line] === 1) return;
    const key = this.laneKey(vehicle, line, dir, preference);
    let bend = this.laneBends.get(key);
    if (bend === undefined) {
      const spec = this.laneSpec(vehicle, line, dir, preference),
        round = laneBend(spec, this.laneTerrain!),
        against = this.geo.oneway?.[line] ? undefined : this.sweepAgainst(line, dir);
      bend = (against ? giveRoom(spec, round, against, this.laneTerrain!) : round) ?? null;
      this.laneBends.set(key, bend);
    }
    return bend ?? undefined;
  }

  /** One number for a lane of a line, a way along it and a craft. */
  private laneKey(vehicle: CraftType, line: number, dir: 1 | -1, preference: number): number {
    const lanes = this.directionalLanes(line).count;
    const index = VEHICLES[vehicle].curb
      ? lanes
      : Math.min(lanes - 1, Math.floor(preference * lanes));
    return (
      (line * 2 + (dir === 1 ? 1 : 0)) * VEHICLE_KINDS.length +
      VEHICLE_KINDS.indexOf(vehicle) +
      index / (lanes + 1)
    );
  }

  /** Where no lane gets past what stands by the road, by `laneKey`: metres along, from and to. */
  private readonly tights = new Map<number, readonly number[]>();
  private tightsOf(vehicle: CraftType, line: number, dir: 1 | -1, preference: number) {
    const bend = this.fixedBend(vehicle, line, dir, preference);
    if (this.laneNear[line] === 1) return NOWHERE;
    const key = this.laneKey(vehicle, line, dir, preference);
    let spots = this.tights.get(key);
    if (spots === undefined) {
      const spec = this.laneSpec(vehicle, line, dir, preference),
        total = this.lineLength(line) / this.perMeter - TIGHT.end,
        found: number[] = [];
      for (let s = TIGHT.end; s <= total; s += TIGHT.sampleM) {
        if (bendClears(spec, bend, this.laneTerrain!, s, s)) continue;
        if (found.length && s - found[found.length - 1]! <= TIGHT.gap) found[found.length - 1] = s;
        else found.push(s, s);
      }
      this.tights.set(key, (spots = found.length ? found : NOWHERE));
    }
    return spots;
  }

  /**
   * Nobody drives fast into a gap too tight for it: it slows down, and feels its way through. Once
   * something has stopped it, its recovery sets the pace.
   */
  private tightTarget(m: Mover, target: number): number {
    if (!this.laneTerrain || this.laneNear[m.line] === 1) return target;
    if (m.terrainWait !== undefined || m.roadBackoff !== undefined || m.roadSteering !== undefined)
      return target;
    if (this.geo.kinds[m.line]! > LifeLine.roadMinor) return target;
    const spots = this.tightsOf(m.vehicle!, m.line, m.dir, m.chosenLane ?? m.lane);
    if (!spots.length) return target;
    const at = this.travelled(m),
      pm = this.perMeter;
    for (let i = 0; i < spots.length; i += 2) {
      if (at > spots[i + 1]!) continue;
      const room = Math.max(0, spots[i]! - at - TIGHT.sampleM) * pm;
      return Math.min(target, approach(room, TIGHT.pace * pm, TIGHT.brake * pm));
    }
    return target;
  }

  /** By line and direction, how far over the middle the others come (`laneSweep`), if they do. */
  private readonly sweeps = new Map<number, Float32Array | null>();
  /** The same for whoever comes against `dir`: a jeepney's lane, as wide as most of them get. */
  private sweepAgainst(line: number, dir: 1 | -1): Float32Array | undefined {
    const key = line * 2 + (dir === 1 ? 1 : 0);
    let sweep = this.sweeps.get(key);
    if (sweep === undefined) {
      const spec = this.laneSpec('jeepney', line, dir === 1 ? -1 : 1, 0),
        bend = laneBend(spec, this.laneTerrain!);
      this.sweeps.set(key, (sweep = bend ? laneSweep(spec, bend) : null));
    }
    return sweep ?? undefined;
  }

  /** How far a line's own bend moves a vehicle's lane there, m. */
  private bendOn(m: Mover, line: number, dir: 1 | -1, travelled: number): number {
    const bend = this.laneBendOf(m, line, dir);
    return bend ? bendAt(bend, travelled) : 0;
  }

  /**
   * Whether the road runs on roughly straight from one line into the next, so a bend around an
   * obstacle carries across their shared vertex. At a turn the corner's own curve decides.
   */
  private straightOn(inLine: number, inDir: 1 | -1, outLine: number, outDir: 1 | -1): boolean {
    const [ix, iy] = this.endHeading(inLine * 2 + (inDir === 1 ? 1 : 0));
    const [ox, oy] = this.endHeading(outLine * 2 + (outDir === 1 ? 0 : 1));
    return -ix * ox - iy * oy > Math.cos(Math.PI / 4);
  }

  /** What a neighbouring line does to a lane near their shared vertex (`joinLanes`). */
  private readonly joined = { delta: 0, half: 0, carry: 0, run: 0, length: 0, hold: 0 };

  /**
   * How a vehicle's lane on `line` meets its lane on the next line (`code` its exit, `ahead`) or the
   * last one (`code` its arrival) where the road runs on straight. It moves `delta` over to the
   * other's lane across the vertex. The larger of two bends round obstacles holds there, and the
   * other line eases it off, starting at its slope. At a turn the corner takes all that in.
   */
  private joinLanes(
    m: Mover,
    line: number,
    dir: 1 | -1,
    code: number | undefined,
    ahead: boolean,
    entered?: Mover['entered'],
  ) {
    const out = this.joined;
    out.delta = out.half = out.carry = out.run = out.length = out.hold = 0;
    const start = dir === 1 ? this.first(line) : this.last(line),
      vertex = ahead ? this.last(line) + this.first(line) - start : (entered?.vertex ?? start);
    const turn =
      code === undefined
        ? entered && this.enteredTurn(m, entered)
        : ahead
          ? this.jointTurn(line * 2 + (dir === 1 ? 1 : 0), code, vertex)
          : this.jointTurn(code, line * 2 + (dir === 1 ? 0 : 1), vertex);
    const wide = turn && this.wideTurn(turn, m);
    if (wide) {
      out.carry = ahead ? -wide.in : -wide.out;
      out.length = ahead ? wide.easeIn : wide.easeOut;
      out.hold = ahead ? wide.holdIn : wide.holdOut;
    }
    if (!turn?.straight) return out;
    const other = ahead ? turn.outLine : turn.inLine,
      otherDir = ahead ? turn.outDir : turn.inDir;
    const length = this.lineLength(line) / this.perMeter,
      their = this.lineLength(other) / this.perMeter,
      lane = this.mergeLane(m, line);
    out.delta = (entered && !ahead ? entered.offset : this.mergeLane(m, other)) - lane;
    out.half = handoffHalf(out.delta, Math.min(length, their));
    // Only a point is left of a line in another tile (`enteredTurn`).
    if (!turn.joint) return out;
    const own = this.laneBendOf(m, line, dir),
      theirs = this.laneBendOf(m, other, otherDir);
    if (!own && !theirs) return out;
    const at = ahead ? length : turn.entry,
      there = ahead ? turn.entry : their;
    const a = own ? bendAt(own, at) : 0,
      b = theirs ? bendAt(theirs, there) : 0;
    // Of two that are alike, to either side, both lines keep to the right one.
    if (Math.abs(b) > Math.abs(a) || (b > a && b === -a)) {
      out.carry = b - a;
      const run = (theirs ? bendSlope(theirs, there) : 0) - (own ? bendSlope(own, at) : 0);
      // Away from the vertex, whichever way that is.
      out.run = ahead ? -run : run;
      out.length = this.carriedOver(m, line, dir, turn, ahead, lane, own, carryLength(out.carry, length)); // prettier-ignore
    }
    return out;
  }

  /** How far bends are carried on by line, craft and lane, then by the turn they come from, m. */
  private readonly carries = new Map<number, Map<number, number>>();
  /**
   * The length over which a line eases off its neighbour's bend (`joined`): as gentle as `gentlest`,
   * m, unless that runs into something beside the road there and a shorter one doesn't.
   */
  private carriedOver(
    m: Mover,
    line: number,
    dir: 1 | -1,
    turn: RoadTurn,
    ahead: boolean,
    lane: number,
    own: Float32Array | undefined,
    gentlest: number,
  ): number {
    const vehicle = m.vehicle!,
      lanes = (l: number) => (VEHICLES[vehicle].curb ? 1 : this.directionalLanes(l).count),
      other = ahead ? turn.outLine : turn.inLine,
      index = (l: number) => Math.min(lanes(l) - 1, Math.floor(this.laneOf(m, l) * lanes(l)));
    const key =
      ((line * 2 + (dir === 1 ? 1 : 0)) * VEHICLE_KINDS.length + VEHICLE_KINDS.indexOf(vehicle)) *
        8 +
      index(line);
    let known = this.carries.get(key);
    if (!known) this.carries.set(key, (known = new Map<number, number>()));
    const from = (turn.id * 8 + index(other)) * 2 + Number(ahead);
    let length = known.get(from);
    if (length !== undefined) return length;
    const { carry, run } = this.joined,
      total = this.lineLength(line) / this.perMeter,
      spec = this.laneSpec(vehicle, line, dir, this.laneOf(m, line));
    /** On how much of the way, m, it would touch something. */
    const terrain = this.laneTerrain;
    const touches = (over: number) => {
      if (!terrain) return 0;
      const bend = Float32Array.from({ length: Math.floor(total) + 1 }, (_, i) => {
        const u = (ahead ? total - i : i - turn.entry) / over;
        return (
          (own ? bendAt(own, i) : 0) + (u >= 1 ? 0 : easedCarry(carry, run * over, Math.max(0, u)))
        );
      });
      const from = ahead ? total - gentlest : turn.entry;
      let sum = 0;
      for (let s = from; s <= from + gentlest; s++)
        if (!bendClears({ ...spec, base: lane }, bend, terrain, s, s)) sum++;
      return sum;
    };
    length = gentlest;
    const steepest = (1.5 * Math.abs(carry)) / CARRY.slope;
    let least = touches(gentlest);
    for (let over = gentlest * CARRY.shorter; least && over >= steepest; over *= CARRY.shorter) {
      const sum = touches(over);
      if (sum >= least) continue;
      least = sum;
      length = over;
    }
    known.set(from, length);
    return length;
  }

  /**
   * A vehicle's lane `travelled` metres along `line`, m right of centre; `laneRun` is how fast it
   * moves sideways there. Its bend keeps clear of fixed obstacles, and it meets the lanes of the
   * lines before and after it (`joinLanes`). `came` and `next` are line end codes as on `Mover`.
   */
  private routeLane(
    m: Mover,
    line: number,
    dir: 1 | -1,
    travelled: number,
    came: number | undefined,
    next: number | undefined,
    entered?: Mover['entered'],
  ): number {
    const bend = this.laneBendOf(m, line, dir);
    let at = this.mergeLane(m, line),
      run = 0;
    if (bend) {
      at += bendAt(bend, travelled);
      run = bendSlope(bend, travelled);
    }
    const eased = (distance: number, way: 1 | -1) => {
      const { carry, run: slope, length, hold } = this.joined;
      if (!length || distance >= hold + length) return;
      const u = Math.max(0, distance - hold) / length;
      at += easedCarry(carry, slope * length, u);
      run += way * ((carry * 6 * u * (u - 1)) / length + slope * (1 - u) * (1 - 3 * u));
    };
    if (next !== undefined && next >= 0) {
      const ahead = this.lineLength(line) / this.perMeter - travelled;
      const { delta, half } = this.joinLanes(m, line, dir, next, true);
      at += acrossVertex(delta, -ahead, half);
      run += acrossVertexSlope(delta, -ahead, half);
      eased(ahead, -1);
    }
    if (came !== undefined || entered) {
      const since = entered ? travelled - this.alongFrom(line, dir, entered.vertex) : travelled;
      const { delta, half } = this.joinLanes(m, line, dir, came, false, entered);
      at += delta - acrossVertex(delta, since, half);
      run -= acrossVertexSlope(delta, since, half);
      eased(since, 1);
    }
    this.laneRun = run;
    return at;
  }

  /** Metres from a line's start, the way it is travelled, to a vertex. */
  alongFrom(line: number, dir: 1 | -1, vertex: number): number {
    const along = this.along[vertex]!;
    return (dir === 1 ? along : this.lineLength(line) - along) / this.perMeter;
  }

  /** Metres a mover has travelled along its line. */
  travelled(m: Mover): number {
    const progress = this.along[m.from]! + m.dir * m.d;
    return (m.dir === 1 ? progress : this.lineLength(m.line) - progress) / this.perMeter;
  }

  /** Whether lane variation can affect this entire metre interval around a vehicle. */
  offsetVaries(m: Mover, ahead = 0, behind = 0): boolean {
    if (m.kind !== 'vehicle' || !m.vehicle || m.train) return false;
    if (m.roadShift !== undefined || m.lat !== undefined || m.latYaw !== undefined || m.maneuver)
      return true;
    const profile = this.laneTerrain ? this.laneBendOf(m, m.line, m.dir) : undefined;
    const next = m.routing?.plan?.exit ?? m.next;
    if (!profile && (next === undefined || next < 0) && m.came === undefined && !m.entered)
      return false;
    const length = this.lineLength(m.line) / this.perMeter,
      travelled = this.travelled(m),
      low = Math.max(0, travelled - behind),
      high = Math.min(length, travelled + ahead);
    if (profile) {
      let interval = this.bendIntervals.get(profile);
      if (!interval) {
        let first = Infinity,
          last = -Infinity;
        for (let i = 0; i < profile.length; i++)
          if (profile[i] !== 0) {
            first = Math.min(first, (i - 1) * LANE_BEND.sampleM);
            last = (i + 1) * LANE_BEND.sampleM;
          }
        this.bendIntervals.set(profile, (interval = [first, last]));
      }
      if (high >= interval[0] && low <= interval[1]) return true;
    }
    if (next !== undefined && next >= 0) {
      const { half, length: carried, hold } = this.joinLanes(m, m.line, m.dir, next, true);
      const reach = Math.max(half, hold + carried);
      if (reach > 0 && high >= length - reach) return true;
    }
    if (m.came === undefined && !m.entered) return false;
    const since = m.entered ? this.alongFrom(m.line, m.dir, m.entered.vertex) : 0;
    const { half, length: carried, hold } = this.joinLanes(m, m.line, m.dir, m.came, false, m.entered); // prettier-ignore
    const reach = Math.max(half, hold + carried);
    return reach > 0 && low - since <= reach;
  }

  /** Where a vehicle's lane runs beside it, m right of centre, but for what moves it off that. */
  private laneBeside(m: Mover): number {
    const next = m.routing?.plan?.exit ?? m.next;
    return !this.laneTerrain &&
      m.came === undefined &&
      !m.entered &&
      (next === undefined || next < 0)
      ? this.mergeLane(m)
      : this.routeLane(m, m.line, m.dir, this.travelled(m), m.came, next, m.entered);
  }

  /** How far right of its line's center a mover keeps, m: a vehicle's lane, else 0. */
  offsetOf(m: Mover, identity = m): number {
    this.laneRun = 0;
    if (isWalker(m.kind)) return this.scenes.walkingOffset(m, identity);
    if (m.kind === 'boat') return m.boatShift ?? 0;
    if (m.kind !== 'vehicle' || !m.vehicle) return 0;
    const normal = this.laneBeside(m);
    if (!this.scenes.hasCurbScenes) return this.shiftedOffset(m, normal) + (m.lat ?? 0);
    const curb = this.curbLane(m);
    const offset =
      identity === m
        ? this.scenes.offset(m, normal, curb)
        : this.scenes.offsetAt(identity, m, normal, curb);
    return this.shiftedOffset(m, offset) + (m.lat ?? 0);
  }

  vehicleLane(m: Mover, line: number) {
    const spec = VEHICLES[m.vehicle!],
      road = this.roadWidth(line);
    const normal = laneOffset(
      road,
      spec.width,
      this.laneOf(m, line),
      spec.curb,
      this.geo.oneway?.[line] ?? 0,
    );
    return this.shiftedOffset(m, normal, line) + (m.lat ?? 0);
  }

  /** How far each bend of a line runs, tile units, by its place on the line. */
  private bendsOf(line: number): Float64Array {
    return (this.reaches[line] ??= bendReaches(
      this.geo.coords.subarray(this.first(line) * 2, this.last(line) * 2 + 2),
      this.perMeter,
    ));
  }

  /** The turn from one line into another, by line end codes as on `Mover`, at vertex `shared`. */
  private jointTurn(came: number, next: number, shared: number): RoadTurn | undefined {
    const key = came * 2 * this.geo.kinds.length + next;
    const known = this.turns.get(key);
    if (known) return known;
    const inLine = came >> 1,
      outLine = next >> 1,
      inDir: 1 | -1 = came & 1 ? 1 : -1,
      outDir: 1 | -1 = next & 1 ? -1 : 1;
    if (Math.max(inLine, outLine) >= this.geo.kinds.length) return;
    const vertex = this.directedVertex(next, shared);
    const from = (inDir === 1 ? this.last(inLine) : this.first(inLine)) - inDir;
    return this.addTurn(key, from, vertex, vertex + outDir, inLine, inDir, outLine, outDir);
  }

  /** The turn a mover takes at a vertex of its line, if it is known where it comes from or goes. */
  private turnAt(m: Mover, vertex: number): RoadTurn | undefined {
    const first = this.first(m.line),
      last = this.last(m.line);
    // A recovery trial can advance onto another line before rechecking its old corner.
    if (vertex < first || vertex > last) return;
    const { line, dir, entered } = m;
    if (entered?.vertex === vertex)
      return m.came === undefined
        ? this.enteredTurn(m, entered)
        : this.jointTurn(m.came, line * 2 + (dir === 1 ? 0 : 1), vertex);
    if (vertex === (dir === 1 ? first : last))
      // A line entered further on has nothing before its start, should a vehicle back up to it.
      return m.came === undefined || entered
        ? undefined
        : this.jointTurn(m.came, line * 2 + (dir === 1 ? 0 : 1), vertex);
    if (vertex === (dir === 1 ? last : first)) {
      const next = m.routing?.plan?.exit ?? m.next;
      if (next === undefined || next < 0) return;
      return this.jointTurn(line * 2 + (dir === 1 ? 1 : 0), next, vertex);
    }
    const key = -1 - (vertex * 2 + (dir === 1 ? 0 : 1));
    return (
      this.turns.get(key) ??
      this.addTurn(key, vertex - dir, vertex, vertex + dir, line, dir, line, dir)
    );
  }

  /** A corner whose first leg is only remembered: the line it came from is in another tile. */
  private enteredTurn(m: Mover, entered: NonNullable<Mover['entered']>): RoadTurn | undefined {
    let turn = this.enteredTurns.get(entered);
    if (!turn) {
      const { vertex, x, y } = entered;
      turn = this.roadTurn(x, y, vertex, vertex + m.dir, m.line, m.dir, m.line, m.dir);
      this.enteredTurns.set(entered, turn);
    }
    return turn;
  }

  private addTurn(
    key: number,
    from: number,
    vertex: number,
    to: number,
    inLine: number,
    inDir: 1 | -1,
    outLine: number,
    outDir: 1 | -1,
  ): RoadTurn {
    const c = this.geo.coords;
    const turn = this.roadTurn(
      c[from * 2]!,
      c[from * 2 + 1]!,
      vertex,
      to,
      inLine,
      inDir,
      outLine,
      outDir,
      inLine !== outLine || from !== vertex - outDir,
    );
    if (!turn.joint) turn.before = turn.after = this.bendsOf(inLine)[vertex - this.first(inLine)]!; // prettier-ignore
    else turn.before = this.cornerRoom(inLine, from, Math.hypot(turn.x - c[from * 2]!, turn.y - c[from * 2 + 1]!)); // prettier-ignore
    this.turns.set(key, turn);
    return turn;
  }

  /** How much of a leg a corner at its other end may take: the bend at `vertex` keeps its own. */
  private cornerRoom(line: number, vertex: number, length: number): number {
    const end = vertex === this.first(line) || vertex === this.last(line);
    return end ? length / 2 : length - this.bendsOf(line)[vertex - this.first(line)]!;
  }

  private roadTurn(
    fromX: number,
    fromY: number,
    vertex: number,
    to: number,
    inLine: number,
    inDir: 1 | -1,
    outLine: number,
    outDir: 1 | -1,
    joint = inLine !== outLine,
  ): RoadTurn {
    const c = this.geo.coords;
    const x = c[vertex * 2]!,
      y = c[vertex * 2 + 1]!;
    const li = Math.hypot(x - fromX, y - fromY),
      lo = Math.hypot(c[to * 2]! - x, c[to * 2 + 1]! - y);
    const flat = !li || !lo;
    const ux = flat ? 1 : (x - fromX) / li,
      uy = flat ? 0 : (y - fromY) / li,
      wx = flat ? 1 : (c[to * 2]! - x) / lo,
      wy = flat ? 0 : (c[to * 2 + 1]! - y) / lo;
    const turn = Math.atan2(ux * wy - uy * wx, ux * wx + uy * wy),
      degrees = (Math.abs(turn) * 180) / Math.PI;
    return {
      id: this.turnCount++,
      x,
      y,
      ux,
      uy,
      wx,
      wy,
      before: li / 2,
      after: joint ? this.cornerRoom(outLine, to, lo) : lo / 2,
      out: lo,
      turn,
      joint,
      straight: !joint
        ? degrees < 45
        : vertex === (outDir === 1 ? this.first(outLine) : this.last(outLine))
          ? this.straightOn(inLine, inDir, outLine, outDir)
          : degrees < FILLET.minAngle,
      back: degrees > FILLET.maxAngle,
      kerb:
        joint &&
        degrees >= FILLET.kerbAngle &&
        (this.roadVertices.get(this.endKey(vertex))?.length ?? 0) > 2,
      halfIn: (this.geo.widths[inLine] || DEFAULT_ROAD_WIDTH_M) / 2,
      halfOut: (this.geo.widths[outLine] || DEFAULT_ROAD_WIDTH_M) / 2,
      entry: this.alongFrom(outLine, outDir, vertex),
      inLine,
      inDir,
      outLine,
      outDir,
      reaches: [],
      corners: new Map(),
    };
  }

  /**
   * The radius, m, of the widest turn at a junction that keeps the inner side of a vehicle off the
   * kerb, which rounds the corner between the two streets.
   */
  private kerbRadius(turn: RoadTurn, vehicle: CraftType, wide = { in: 0, out: 0 }): number {
    const { width, curb } = VEHICLES[vehicle];
    const right = turn.turn > 0;
    const inner = (line: number) =>
      (right ? 1 : -1) *
      laneOffset(
        this.roadWidth(line),
        width,
        right ? 0.999 : 0,
        curb,
        this.geo.oneway?.[line] ?? 0,
      );
    const side =
      Math.max(inner(turn.inLine) - wide.in, inner(turn.outLine) - wide.out) +
      width / 2 +
      FILLET.kerbM;
    const cos = Math.cos(turn.turn),
      sin = Math.sin(turn.turn) ** 2;
    let radius: number = FILLET.maxM / Math.tan(Math.abs(turn.turn) / 2);
    for (; radius > side; radius -= 0.25) {
      // How far the turn's centre lies past the kerb's, off either road.
      const p = Math.max(0, radius - turn.halfIn - FILLET.kerbM),
        q = Math.max(0, radius - turn.halfOut - FILLET.kerbM);
      if (Math.sqrt((p * p + q * q - 2 * p * q * cos) / sin) <= radius - side) break;
    }
    return radius;
  }

  /** How far a turn's curve runs either side of where its two roads meet, tile units. */
  private turnReach(
    turn: RoadTurn,
    vehicle: CraftType,
    wide?: { in: number; out: number },
  ): number {
    if (wide) {
      const need = Math.tan(Math.abs(turn.turn) / 2),
        radius = this.kerbRadius(turn, vehicle, wide);
      return Math.min(
        cornerReach(need, turn.before, turn.after, this.perMeter),
        Math.max(FILLET.leastKerbM, radius * need) * this.perMeter,
      );
    }
    const kind = VEHICLE_KINDS.indexOf(vehicle);
    let reach = turn.reaches[kind];
    if (reach === undefined) {
      const need = Math.tan(Math.abs(turn.turn) / 2);
      reach = cornerReach(need, turn.before, turn.after, this.perMeter);
      if (turn.kerb)
        reach = Math.min(
          reach,
          Math.max(FILLET.leastKerbM, this.kerbRadius(turn, vehicle) * need) * this.perMeter,
        );
      if (turn.kerb && turn.turn < 0) reach = this.leftReach(turn, vehicle, reach, need);
      turn.reaches[kind] = reach;
    }
    return reach;
  }

  /**
   * A turn to the left cuts across the street it goes into. It is no wider than keeps it out of the
   * lane of whoever comes from there and waits at the corner, as far as the vehicle can turn.
   */
  private leftReach(turn: RoadTurn, vehicle: CraftType, reach: number, need: number): number {
    const { inLine, outLine } = turn,
      { perMeter: pm } = this,
      { length, width } = VEHICLES[vehicle];
    const shared = (line: number) => !this.geo.oneway?.[line];
    const shiftIn = this.laneMiddle(vehicle, inLine, 0),
      shiftOut = this.laneMiddle(vehicle, outLine, 0);
    const least = Math.min(
      reach,
      Math.max(FILLET.leastKerbM, WIDE_TURN.left * kinematicsOf(vehicle).turnRadius * need) * pm,
    );
    for (; reach > least; reach = Math.max(least, reach - 0.5 * pm)) {
      const corner = this.buildCorner(turn, shiftIn * pm, shiftOut * pm, reach);
      const sweep = sweepOf(turn, corner, undefined, length, width, pm);
      if ((!shared(inLine) || sweep.in.least >= 0) && (!shared(outLine) || sweep.out.least >= 0)) break; // prettier-ignore
    }
    return reach;
  }

  /** How far a vehicle's own curve at a turn runs, tile units. */
  private reachOf(turn: RoadTurn, m: Mover): number {
    return this.wideTurn(turn, m)?.reach ?? this.turnReach(turn, m.vehicle!);
  }

  /** How a long vehicle swings out for a tight right turn, if it needs to and can (wide-turns.ts). */
  private wideTurn(turn: RoadTurn, m: Mover): WideTurn | undefined {
    if (!turn.kerb || turn.back || turn.straight || turn.turn <= 0) return;
    const { length, curb } = VEHICLES[m.vehicle!];
    if (m.kind !== 'vehicle' || length < WIDE_TURN.from) return;
    const lane = (line: number) => {
      const { count } = this.directionalLanes(line);
      return curb ? 0 : Math.min(count - 1, Math.floor(this.laneOf(m, line) * count));
    };
    const key =
      (VEHICLE_KINDS.indexOf(m.vehicle!) * 8 + lane(turn.inLine)) * 8 + lane(turn.outLine);
    turn.wides ??= new Map();
    let wide = turn.wides.get(key);
    if (wide === undefined) turn.wides.set(key, (wide = this.swingOut(turn, m) ?? null));
    return wide ?? undefined;
  }

  /** The least it has to swing out for a turn as wide as it likes, or else the most it can. */
  private swingOut(turn: RoadTurn, m: Mover): WideTurn | undefined {
    const { inLine, inDir, outLine, outDir } = turn,
      { perMeter: pm } = this,
      vehicle = m.vehicle!;
    const goal = WIDE_TURN.radius * kinematicsOf(vehicle).turnRadius;
    const leg = (line: number, dir: 1 | -1, over: number) => {
      const lane = this.mergeLane(m, line),
        total = this.lineLength(line) / pm;
      return {
        lane,
        total,
        bend: this.laneBendOf(m, line, dir),
        spec: this.laneSpec(vehicle, line, dir, this.laneOf(m, line)),
        room: roomLeft(lane, VEHICLES[vehicle].width, this.roadWidth(line), !!this.geo.oneway?.[line], over), // prettier-ignore
      };
    };
    const into = leg(inLine, inDir, WIDE_TURN.over.in),
      on = leg(outLine, outDir, WIDE_TURN.over.out);
    const shiftIn = into.lane + (into.bend ? bendAt(into.bend, into.total) : 0),
      shiftOut = on.lane + (on.bend ? bendAt(on.bend, turn.entry) : 0);
    /** Whether something beside the street would be in the way of moving over, and isn't already. */
    const touches = (
      { lane, total, bend, spec }: typeof into,
      by: number,
      hold: number,
      ease: number,
      from: number,
    ) => {
      // prettier-ignore
      const terrain = this.laneTerrain;
      if (!terrain || !by) return false;
      const over = Float32Array.from({ length: Math.floor(total) + 1 }, (_, i) => {
        const u = Math.max(0, Math.abs(i - from) - hold) / ease;
        return (bend ? bendAt(bend, i) : 0) - (u >= 1 ? 0 : easedCarry(by, 0, u));
      });
      const base = { ...spec, base: lane };
      const [lo, hi] = from ? [from - hold - ease, from - hold] : [hold, hold + ease];
      for (let s = Math.max(0, lo); s <= Math.min(total, hi); s++)
        if (!bendClears(base, over, terrain, s, s) && bendClears(base, bend, terrain, s, s))
          return true;
      return false;
    };
    let best: WideTurn | undefined,
      radius = this.buildCorner(turn, shiftIn * pm, shiftOut * pm, this.turnReach(turn, vehicle)).radius; // prettier-ignore
    const { steps, share } = WIDE_TURN;
    for (let step = 1; step <= 2 * steps && radius < goal * pm; step++) {
      const own = Math.min(1, step / steps),
        past = Math.max(0, step / steps - 1);
      const by = {
        in: own * into.room.own + past * into.room.over,
        out: own * on.room.own + past * on.room.over,
      };
      const reach = this.turnReach(turn, vehicle, by),
        corner = this.buildCorner(turn, (shiftIn - by.in) * pm, (shiftOut - by.out) * pm, reach);
      const holdIn = corner.before / pm,
        holdOut = corner.after / pm;
      const easeIn = easeOver(by.in, share * into.total - holdIn),
        easeOut = easeOver(by.out, share * (on.total - turn.entry) - holdOut);
      if (easeIn === undefined || easeOut === undefined) break;
      if (corner.radius <= radius) continue;
      if (
        touches(into, by.in, holdIn, easeIn, into.total) ||
        touches(on, by.out, holdOut, easeOut, turn.entry)
      )
        break;
      radius = corner.radius;
      best = { ...by, holdIn, easeIn, holdOut, easeOut, reach };
    }
    return best;
  }

  /**
   * The way a vehicle's lane takes at a turn, from where it is on the road in to where it is on the
   * road out. What else moves the vehicle sideways is added beside it (`pose`).
   */
  private cornerOf(turn: RoadTurn, m: Mover, vertex: number): Corner | undefined {
    if (turn.back || Math.abs(turn.turn) < (FILLET.leastAngle * Math.PI) / 180) return;
    const { inLine, inDir, outLine, outDir } = turn;
    let shiftIn = 0,
      shiftOut = 0;
    // A boat has no lane of its own.
    if (m.kind === 'vehicle') {
      const end = turn.joint ? this.lineLength(inLine) / this.perMeter : turn.entry;
      shiftIn = m.entered?.vertex === vertex ? m.entered.offset : this.mergeLane(m, inLine);
      shiftIn += this.bendOn(m, inLine, inDir, end);
      shiftOut = this.mergeLane(m, outLine) + this.bendOn(m, outLine, outDir, turn.entry);
      // It moves over gradually where the road runs on, so both sides are alike at the vertex.
      if (turn.straight) shiftIn = shiftOut = (shiftIn + shiftOut) / 2;
      const wide = this.wideTurn(turn, m);
      if (wide) {
        shiftIn -= wide.in;
        shiftOut -= wide.out;
      }
    }
    // Lanes are few and bends planned, so a millimetre tells them apart.
    const key =
      (Math.round(shiftIn * 1e3) * 1e5 + Math.round(shiftOut * 1e3)) * VEHICLE_KINDS.length +
      VEHICLE_KINDS.indexOf(m.vehicle!);
    let corner = turn.corners.get(key);
    if (!corner) {
      const pm = this.perMeter,
        reach = this.reachOf(turn, m);
      corner = this.buildCorner(turn, shiftIn * pm, shiftOut * pm, reach);
      turn.corners.set(key, corner);
    }
    return corner;
  }

  /**
   * A turn's curve between two lanes, `shiftIn` and `shiftOut` right of the middle of their roads. It
   * runs `reachIn` and `reachOut` either side of where the two meet, where there is room; without
   * those, as far as the middle of the road would, but neither lane gets less than half of that.
   */
  private buildCorner(
    turn: RoadTurn,
    shiftIn: number,
    shiftOut: number,
    reach: number,
    reachIn?: number,
    reachOut?: number,
  ) {
    const { x, y, ux, uy, wx, wy, kerb } = turn,
      half = Math.tan(turn.turn / 2),
      over = shiftIn === shiftOut ? 0 : (shiftIn - shiftOut) / Math.sin(turn.turn);
    // How far past the vertex the lanes meet, along the way in and back along the way out.
    const past = over - shiftIn * half,
      back = -over - shiftOut * half;
    const wantIn = reachIn ?? Math.max(reach + past, reach / 2),
      wantOut = reachOut ?? Math.max(reach + back, reach / 2);
    const most = FILLET_RUN_ON_M * this.perMeter;
    const span = (want: number, meets: number, room: number) =>
      Math.min(
        most,
        Math.max(Math.min(want, reach) / 2, Math.min(Math.max(room, want), want - meets)),
      );
    const before = span(wantIn, past, turn.before),
      after = span(wantOut, back, turn.after);
    // On the inside of a tight bend there may be no room for that: it turns further out, at most
    // where the middle of the road does, and the vehicle keeps beside it. Different lanes hardly
    // meet where the road hardly turns: there it just swings over from one to the other.
    const lack = Math.max(
      0,
      Math.min(wantIn, reach / 2) - before - past,
      Math.min(wantOut, reach / 2) - after - back,
    );
    const beside =
      shiftIn !== shiftOut && Math.abs(turn.turn) < Math.PI / 4
        ? 0
        : Math.sign(half) *
          Math.min(lack / Math.abs(half), Math.max(Math.abs(shiftIn), Math.abs(shiftOut)));
    const corner = cornerCurve(x, y, ux, uy, wx, wy, before, after, kerb, shiftIn - beside, shiftOut - beside); // prettier-ignore
    corner.radius -= Math.abs(beside);
    corner.beside = beside;
    return corner;
  }

  private readonly sweepsOf = new WeakMap<Corner, TurnSweep>();
  /**
   * How far left a vehicle reaches over the two streets of its turn while it goes round, beside its
   * lanes: who comes the other way has to keep clear of that. Undefined where the road just runs on.
   */
  turnSweep(m: Mover, came: number, next: number): TurnSweep | undefined {
    const inLine = came >> 1,
      outLine = next >> 1;
    if (m.kind !== 'vehicle' || !m.vehicle) return;
    if (Math.max(inLine, outLine) >= this.geo.kinds.length || inLine === outLine) return;
    const vertex = came & 1 ? this.last(inLine) : this.first(inLine),
      start = this.directedVertex(next, vertex),
      c = this.geo.coords;
    if (c[start * 2] !== c[vertex * 2] || c[start * 2 + 1] !== c[vertex * 2 + 1]) return;
    const turn = this.jointTurn(came, next, vertex);
    if (!turn?.kerb || turn.straight || turn.back) return;
    const corner = this.cornerOf(turn, m, vertex);
    if (!corner) return;
    let sweep = this.sweepsOf.get(corner);
    if (!sweep) {
      const { length, width } = VEHICLES[m.vehicle];
      sweep = sweepOf(turn, corner, this.wideTurn(turn, m), length, width, this.perMeter);
      this.sweepsOf.set(corner, sweep);
    }
    return sweep;
  }

  /** The curve a mover takes at a vertex of its line. */
  private corner(m: Mover, vertex: number, identity = m): Corner | undefined {
    const turn = this.turnAt(m, vertex);
    let curve = turn && this.cornerOf(turn, m, vertex);
    if (!turn || !curve) return;
    const pm = this.perMeter;
    const reduced =
      !m.curveCorner || (m.curveCorner.x === turn.x && m.curveCorner.y === turn.y)
        ? m.curveLengthM
        : undefined;
    if (reduced !== undefined && reduced * pm < this.reachOf(turn, m))
      curve = this.buildCorner(
        turn,
        curve.shiftIn + curve.beside,
        curve.shiftOut + curve.beside,
        reduced * pm,
      );
    if (m.kind !== 'vehicle' || !this.laneTerrain || slight(curve)) return curve;
    return this.clearCorner(m, vertex, turn, curve, identity);
  }

  /**
   * A corner whose body keeps off fixed obstacles: lane bends only plan the straights, so where the
   * full curve would touch an obstacle near its vertex, the turn starts later or runs on further.
   * Remembered per corner, vehicle and lane while no recovery or curb scene moves the lane.
   */
  private clearCorner(
    m: Mover,
    vertex: number,
    turn: RoadTurn,
    curve: Corner,
    identity: Mover,
  ): Corner {
    const pm = this.perMeter;
    const spec = VEHICLES[m.vehicle!];
    if (this.cornerNear[vertex] === 0) {
      // As far as any corner curve and vehicle reach from it.
      const reach = FILLET_RUN_ON_M + LONGEST_ROAD_VEHICLE_M;
      const x = turn.x / pm,
        y = turn.y / pm;
      this.cornerNear[vertex] = this.laneTerrain!.near(x - reach, y - reach, x + reach, y + reach)
        ? 2
        : 1;
    }
    if (this.cornerNear[vertex] === 1) return curve;
    const { inLine, inDir, outLine, outDir, joint } = turn;
    const site = this.scenes.curbSite(identity);
    // The lane it had when it left the last line can differ from the one it has chosen since.
    const from = m.entered?.vertex === vertex ? m.entered.offset : undefined;
    // A turn out of another tile's line is its own (`enteredTurn`), so nobody else asks for it.
    const steady =
      (joint || from === undefined) &&
      m.roadShift === undefined &&
      m.lat === undefined &&
      !m.maneuver &&
      m.curveLengthM === undefined &&
      site === undefined;
    // On one line, the lanes before and after it matter too. Where two lines meet, only those two
    // do: what follows isn't known yet on the way in, and the way round can't change in the middle.
    const came = joint ? undefined : m.came,
      next = joint ? undefined : (m.routing?.plan?.exit ?? m.next);
    let key = `${turn.id}/${m.vehicle}/${this.laneOf(m, inLine)}/${this.laneOf(m, outLine)}/${from}/${came}/${next}`;
    if (steady) {
      const known = this.clearCorners.get(key);
      if (known) return known;
    } else {
      key += `/${m.lat}/${m.roadShift}/${m.curveLengthM}`;
      if (site) key += `/${site.x}/${site.y}/${m.x}/${m.y}`;
      const cached = this.transientCorners.get(identity)?.find((corner) => corner.key === key);
      if (cached) return cached.curve;
    }
    const curb = this.curbLane(m);
    const length = this.lineLength(inLine) / pm;
    const lane = (metres: number) => {
      const before = joint && metres < 0;
      const value = before
        ? this.routeLane(m, inLine, inDir, length + metres, undefined, outLine * 2 + (outDir === 1 ? 0 : 1)) // prettier-ignore
        : joint
          ? this.routeLane(m, outLine, outDir, turn.entry + metres, inLine * 2 + (inDir === 1 ? 1 : 0), undefined, m.line === outLine ? m.entered : undefined) // prettier-ignore
          : this.routeLane(m, inLine, inDir, this.alongFrom(inLine, inDir, vertex) + metres, came, next, m.entered); // prettier-ignore
      const line = before ? inLine : outLine;
      // A body between lanes turns from where it is: its held offset carries through the arc.
      const scene =
        line !== m.line || !this.scenes.hasCurbScenes
          ? value
          : identity === m
            ? this.scenes.offset(m, value, curb)
            : this.scenes.offsetAt(identity, m, value, curb);
      return this.shiftedOffset(m, scene, line) + (m.lat ?? 0);
    };
    // The guard's own body, with a hair of room so samples between checks stay clear too.
    const body: Body = {
      x: 0,
      y: 0,
      hx: 0,
      hy: 0,
      length: spec.length + 0.1,
      width: spec.width + 0.1,
    };
    const pose: Pose = { x: 0, y: 0, hx: 0, hy: 0 };
    const clear = (c: Corner) => {
      const span = c.before + c.after;
      const steps = Math.max(2, Math.ceil(span / pm / 0.25));
      for (let i = 0; i <= steps; i++) {
        const at = -c.before + (span * i) / steps;
        cornerPose(c, at, lane(at / pm) * pm - (at < 0 ? c.shiftIn : c.shiftOut), pose);
        turnNose(pose, this.slopeIn(c, at));
        body.x = pose.x / pm;
        body.y = pose.y / pm;
        body.hx = pose.hx;
        body.hy = pose.hy;
        if (this.laneTerrain!.hits(body)) return false;
      }
      return true;
    };
    let found = curve;
    if (!clear(curve)) {
      const full = Math.min(this.reachOf(turn, m), (m.curveLengthM ?? Infinity) * pm);
      // A turn may run on past its vertex (a long vehicle's rear clears an island before it
      // swings), leaving the outgoing segment's far end to the next corner.
      const longest = Math.max(full, Math.min(turn.out - FILLET.maxM * pm, FILLET_RUN_ON_M * pm));
      const tries: [number, number][] = [];
      for (const share of [0.75, 0.5, 0.35, 0.25]) tries.push([full * share, full * share]);
      for (const lead of [0.5, 0.25, 0.1])
        for (const run of [1, 1.5, 2]) tries.push([full * lead, Math.min(longest, full * run)]);
      for (const [reachIn, reachOut] of tries) {
        const other = this.buildCorner(
          turn,
          curve.shiftIn + curve.beside,
          curve.shiftOut + curve.beside,
          full,
          reachIn,
          reachOut,
        );
        if (clear(other)) {
          found = other;
          break;
        }
      }
    }
    if (steady) this.clearCorners.set(key, found);
    else {
      const recent = this.transientCorners.get(identity) ?? [];
      recent.unshift({ key, curve: found });
      recent.length = Math.min(recent.length, 6);
      this.transientCorners.set(identity, recent);
    }
    return found;
  }

  /** How fast a curb stop's approach moves the lane sideways here, m per metre travelled. */
  private curbSlope(m: Mover, identity: Mover): number {
    const pm = this.perMeter,
      normal = this.mergeLane(m),
      curb = this.curbLane(m);
    const at = (metres: number) => ({
      x: m.x + m.hx * metres * pm,
      y: m.y + m.hy * metres * pm,
    });
    return (
      this.scenes.offsetAt(identity, at(0.5), normal, curb) -
      this.scenes.offsetAt(identity, at(-0.5), normal, curb)
    );
  }

  /** Where a vehicle keeps at a curb, m right of its line's centre. */
  private curbLane(m: Mover, line = m.line): number {
    return Math.max(0, this.roadWidth(line) / 2 - VEHICLES[m.vehicle!].width / 2 - ROAD_MARGIN_M);
  }

  /**
   * The corner a mover is going round, if any. `cornerAt` is where it is on it, tile units from the
   * corner's vertex.
   */
  private cornerOn(m: Mover, identity = m): Corner | undefined {
    if (!m.vehicle || m.train || !this.curvable[m.line]) return;
    // A curve can run on past its vertex for up to twice its usual length (`clearCorner`).
    const reach = FILLET_RUN_ON_M * this.perMeter;
    const behind = m.d <= reach ? this.corner(m, m.from, identity) : undefined;
    if (behind && m.d <= behind.after) {
      this.cornerAt = m.d;
      return behind;
    }
    const remaining = this.segment(m.from, m.from + m.dir) - m.d;
    const ahead = remaining <= reach ? this.corner(m, m.from + m.dir, identity) : undefined;
    if (!ahead || remaining > ahead.before) return;
    this.cornerAt = -remaining;
    return ahead;
  }
  private cornerAt = 0;

  /**
   * How a lane's sideways slope looks in a corner: its curve is shorter or longer than the route, so
   * a vehicle moves over in less or more of its own way. At either end it is as on the road.
   */
  private slopeIn({ before, after, length }: Corner, at: number): number {
    const inside = Math.min(at + before, after - at) / Math.min(SETTLE_M * this.perMeter, (before + after) / 2); // prettier-ignore
    return this.laneRun * (1 + ((before + after) / length - 1) * smooth(inside));
  }

  /**
   * Pure render/clearance pose; the route cursor stays on the centreline. A vehicle keeps to its
   * lane beside the middle of the road, which rounds the corners the cursor cuts sharp.
   */
  pose(m: Mover, out: Pose = { x: 0, y: 0, hx: 0, hy: 0 }, identity = m): Pose {
    if (m.offRoad) return Object.assign(out, m.offRoad);
    const corner = this.cornerOn(m, identity),
      at = this.cornerAt;
    const offset = this.offsetOf(m, identity) * this.perMeter;
    if (corner) cornerPose(corner, at, offset - (at < 0 ? corner.shiftIn : corner.shiftOut), out);
    else {
      out.x = m.x - m.hy * offset;
      out.y = m.y + m.hx * offset;
      out.hx = m.hx;
      out.hy = m.hy;
    }
    // Where the lane moves sideways, the nose points along the way the body actually goes.
    if (m.kind === 'vehicle' && m.vehicle && !m.train)
      turnNose(
        out,
        (corner ? this.slopeIn(corner, at) : this.laneRun) +
          (m.roadYaw ?? 0) +
          (m.latYaw ?? 0) +
          (this.scenes.hasCurbScenes && this.scenes.merging(identity)
            ? this.curbSlope(m, identity)
            : 0),
      );
    if (corner) return out;
    if (m.momentFacing) Object.assign(out, m.momentFacing);
    else if (m.turning) Object.assign(out, turningFacing(m.turning, m));
    else if (isWalker(m.kind) && (m.roadYaw || m.bend)) {
      const facing = walkerFacing(m),
        yaw = m.roadYaw ?? 0;
      const hx = facing.hx - facing.hy * yaw,
        hy = facing.hy + facing.hx * yaw;
      const norm = Math.hypot(hx, hy);
      out.hx = hx / norm;
      out.hy = hy / norm;
    }
    const wait = m.crossingWait?.waiting;
    if (wait) {
      const facing = wait.poses[0];
      if (facing) {
        out.hx = facing.hx;
        out.hy = facing.hy;
      }
      if (m.kind === 'dog' || m.kind === 'cat') {
        if (facing) {
          out.x = m.x + facing.x * this.perMeter;
          out.y = m.y + facing.y * this.perMeter;
        }
      }
    }
    return out;
  }

  /**
   * Pure lookup within the maximum reach; callers retain their actual-arc predicates. A road that
   * barely turns is no corner to steer for.
   */
  cornerWithin(m: Mover, vertex: number, distance: number, identity = m) {
    if (distance > FILLET_RUN_ON_M * this.perMeter) return;
    const corner = this.corner(m, vertex, identity);
    return corner && !slight(corner) ? corner : undefined;
  }

  /**
   * The pace at which a vehicle takes a corner in comfort. On the outside of a turn its lane is
   * longer than the route, which it follows that much slower.
   */
  private cornerPace(corner: Corner, lateral: number): number {
    const pace = Math.sqrt(lateral * this.perMeter * Math.max(corner.radius, this.perMeter / 2));
    return pace * Math.min(1, (corner.before + corner.after) / corner.length || 1);
  }

  /**
   * How much further along the route a vehicle gets than it drives, inside a turn it is taking; at
   * most `most`. A turn tighter than its lane lies inside it swings the whole body back round, which
   * is a longer way than the route's, so there it gets less far.
   */
  private innerPace(m: Mover, most: number): number {
    const corner = this.cornerOn(m);
    if (!corner || slight(corner)) return 1;
    const { before, after, length, radius, beside, turn } = corner;
    const swung = radius < 0 ? Math.abs(beside * turn) - length : 0;
    if (swung > before + after) return Math.min(most, (before + after) / swung);
    const pace = (before + after) / length || 1;
    return Math.max(1, Math.min(FILLET.innerPace, most, pace));
  }

  private matchesCurve(m: Mover, vertex: number) {
    return (
      !!m.curveCorner &&
      this.geo.coords[vertex * 2] === m.curveCorner.x &&
      this.geo.coords[vertex * 2 + 1] === m.curveCorner.y
    );
  }

  private clearPastCurve(m: Mover) {
    const corner = m.curveCorner;
    if (!corner) return;
    // Keep the shortened shape until even the default outgoing arc is behind us;
    // clearing at the smaller arc's end would re-enter the wider default curve.
    const reach = FILLET.maxM * this.perMeter;
    if (this.matchesCurve(m, m.from) && m.d <= reach) return;
    if (this.matchesCurve(m, m.from + m.dir) && this.segment(m.from, m.from + m.dir) - m.d <= reach)
      return;
    m.curveLengthM = undefined;
    m.curveCorner = undefined;
  }

  /** How little each driver sees in fog and in a downpour. */
  readonly sight = new DriverSight();
  /** Whether a driver sees too little to pass anyone who drives, or to hurry. */
  blind(m: Mover): boolean {
    return this.sight.of(m) >= DRIVE.fog.blind;
  }

  /** The pace a mover wants now. The drift eases a vehicle down; it never makes one brake. */
  private cruise(m: Mover): number {
    const speed = this.dryCruise(m);
    return this.wading?.drive(m, speed) ?? speed;
  }
  private dryCruise(m: Mover): number {
    const own = cruise(m, this.scenes.raining, this.sight.of(m));
    const speed = this.passing.pace(m, own, this.coasting);
    if (m.kind !== 'boat' && !hasTemperament(m)) return speed;
    const eased = speed * paceDrift(m, this.crossingClock),
      v = m.v ?? m.speed;
    return v <= eased ? eased : Math.max(eased, Math.min(speed, v - this.coasting));
  }

  /** Target speed for stopping within `room`: drivers let the brake go gently, urgent runs don't. */
  stopTarget(m: Mover, room: number, lead = 0): number {
    const brake = kinematicsOf(m.vehicle).brake * this.perMeter;
    return hasTemperament(m)
      ? settleFrom(
          m.v ?? m.speed,
          room,
          lead,
          brake * brakeShare(m),
          this.perMeter,
          this.stepSeconds,
        )
      : approach(room, lead, brake);
  }

  private curveTarget(m: Mover, pace = this.cruise(m)): number {
    return this.sharpTarget(m, this.ownCurveTarget(m, pace));
  }

  /** Whether a vehicle will turn at the far end of its next line, for as long as that is `code`. */
  private readonly sharpEnds = new WeakMap<Mover, { code: number; sharp: boolean }>();
  /** A short line that ends in a turn is too short to brake on, so it slows down before it. */
  private sharpTarget(m: Mover, target: number): number {
    const code = m.routing?.plan?.exit;
    if (code === undefined || m.kind !== 'vehicle') return target;
    const pm = this.perMeter,
      line = code >> 1,
      length = this.lineLength(line),
      own = this.lineLength(m.line) - this.travelled(m) * pm;
    // Into a street that runs nearly back the way it came it comes about, as at a dead end.
    const vertex = m.dir === 1 ? this.last(m.line) : this.first(m.line);
    if (this.jointTurn(m.line * 2 + (m.dir === 1 ? 1 : 0), code, vertex)?.back)
      return Math.min(target, approach(Math.max(0, own), SWING.pace * pm, SHARP.brake * pm));
    if (length > SHARP.within * pm) return target;
    let known = this.sharpEnds.get(m);
    if (known?.code !== code) {
      const dir = code & 1 ? -1 : 1,
        end = dir === 1 ? this.last(line) : this.first(line),
        there: Mover = {
          ...m,
          line,
          dir,
          from: dir === 1 ? this.first(line) : this.last(line),
          d: 0,
          routing: { ...m.routing!, turns: m.routing!.turns + 1, plan: undefined },
        },
        exit = this.plannedExit(there, end, this.exitOptions(there, end))?.exit;
      let sharp = false;
      if (exit !== undefined) {
        const [hx, hy] = this.endHeading(line * 2 + (dir === 1 ? 1 : 0), end),
          [x, y] = this.endHeading(exit, end);
        sharp = -hx * x - hy * y < Math.cos((SHARP.angle * Math.PI) / 180);
      }
      this.sharpEnds.set(m, (known = { code, sharp }));
    }
    if (!known.sharp) return target;
    const room = Math.max(0, own + length - SHARP.before * pm);
    return Math.min(target, approach(room, SHARP.pace * pm, SHARP.brake * pm));
  }

  private ownCurveTarget(m: Mover, speed: number): number {
    if (!this.curvable[m.line]) return speed;
    if (
      this.last(m.line) - this.first(m.line) === 1 &&
      m.came === undefined &&
      m.routing?.plan === undefined &&
      m.next === undefined
    )
      return speed;
    const k = kinematicsOf(m.vehicle),
      pm = this.perMeter,
      lateral =
        k.lateral *
        (this.scenes.raining && m.kind === 'vehicle' && m.vehicle ? DRIVE.rain.lateral : 1);
    let target = speed;
    const behind = this.corner(m, m.from);
    if (behind && m.d <= behind.after) target = Math.min(target, this.cornerPace(behind, lateral));
    let distance = -m.d;
    let v = m.from;
    const end = m.dir === 1 ? this.last(m.line) : this.first(m.line);
    for (let count = 0; count < 3 && v !== end; count++) {
      distance += this.segment(v, v + m.dir);
      v += m.dir;
      if (distance > FILLET.lookaheadM * pm) break;
      const curve = this.corner(m, v);
      if (curve)
        target = Math.min(
          target,
          approach(distance - curve.before, this.cornerPace(curve, lateral), k.brake * pm),
        );
    }
    return target;
  }

  private straightPedestrianSegment(m: Mover, range: number, out?: PedestrianSegment) {
    const pm = this.perMeter;
    const remaining = this.segment(m.from, m.from + m.dir) - m.d;
    const reach = FILLET_RUN_ON_M * pm;
    if (
      this.scenes.curbSite(m) === undefined &&
      !this.offsetVaries(m, range) &&
      remaining >= range * pm &&
      (!this.curvable[m.line] || (m.d > reach && remaining - range * pm > reach))
    ) {
      // No bend or changing curb offset can affect this entire lookahead chord.
      const at = this.pose(m, this.pedestrianPose);
      if (!out)
        return {
          x: at.x / pm,
          y: at.y / pm,
          hx: at.hx,
          hy: at.hy,
          length: range,
          ahead: 0,
          line: m.line,
        };
      out.x = at.x / pm;
      out.y = at.y / pm;
      out.hx = at.hx;
      out.hy = at.hy;
      out.length = range;
      out.ahead = 0;
      out.line = m.line;
      return out;
    }
    return undefined;
  }

  /** Pure lookahead over known exits, using the same fillet poses as clearance. */
  private *pedestrianPath(
    m: Mover,
    range: number,
    physicalRange = range,
  ): Generator<PedestrianSegment> {
    const straight = this.straightPedestrianSegment(m, range);
    if (straight) {
      yield straight;
      return;
    }
    const pm = this.perMeter,
      c = this.geo.coords;
    const exits = m.junctionRoute?.exits;
    const firstExit = m.routing?.plan?.exit ?? m.next;
    const curbScenes = this.scenes.curbSite(m) !== undefined;
    let exitIndex = 0;
    const scratch: { cursor: Mover; at: Pose; next: Pose } = this.pathScratch.pop() ?? {
      cursor: {
        kind: 'vehicle',
        line: 0,
        from: 0,
        dir: 1,
        d: 0,
        speed: 0,
        paint: 0,
        lane: 0,
        pause: 0,
        rank: 0,
        x: 0,
        y: 0,
        hx: 1,
        hy: 0,
      },
      at: { x: 0, y: 0, hx: 0, hy: 0 },
      next: { x: 0, y: 0, hx: 0, hy: 0 },
    };
    const cursor = scratch.cursor;
    cursor.kind = m.kind;
    cursor.vehicle = m.vehicle;
    cursor.line = m.line;
    cursor.from = m.from;
    cursor.dir = m.dir;
    cursor.d = m.d;
    cursor.x = m.x;
    cursor.y = m.y;
    cursor.hx = m.hx;
    cursor.hy = m.hy;
    cursor.lane = m.lane;
    cursor.chosenLane = m.chosenLane;
    cursor.laneBefore = m.laneBefore;
    cursor.lat = m.lat;
    cursor.latYaw = m.latYaw;
    cursor.maneuver = m.maneuver;
    cursor.roadYaw = m.roadYaw;
    cursor.roadShift = m.roadShift;
    cursor.came = m.came;
    cursor.curveLengthM = m.curveLengthM;
    cursor.curveCorner = m.curveCorner;
    cursor.entered = m.entered;
    cursor.next = exits ? exits[0] : firstExit;
    cursor.momentFacing = m.momentFacing;
    try {
      let at = this.pose(cursor, scratch.at, m),
        next = scratch.next,
        ahead = 0;
      let curveLine = -1,
        curveFrom = -1,
        curveDir = 0,
        curveNext: number | undefined,
        curveCame: number | undefined,
        offset = 0,
        behind: Corner | undefined,
        front: Corner | undefined;
      while (ahead < range - 1e-7) {
        const end = cursor.dir === 1 ? this.last(cursor.line) : this.first(cursor.line);
        let vertex = cursor.from + cursor.dir;
        let remaining =
          vertex >= this.first(cursor.line) && vertex <= this.last(cursor.line)
            ? this.segment(cursor.from, vertex) - cursor.d
            : 0;
        if (remaining <= 1e-9) {
          if (
            vertex !== end &&
            vertex >= this.first(cursor.line) &&
            vertex <= this.last(cursor.line)
          ) {
            cursor.from = vertex;
            cursor.d = 0;
          } else {
            const code = exits ? exits[exitIndex++] : exitIndex++ === 0 ? firstExit : undefined;
            if (code === undefined || code < 0) break;
            const target = this.directedExit(code, vertex);
            const previous = cursor.from;
            const entered = {
              vertex: target.vertex,
              x: c[previous * 2]!,
              y: c[previous * 2 + 1]!,
              offset: m.kind === 'vehicle' ? this.mergeLane(cursor) : 0,
            };
            cursor.came = cursor.line * 2 + (cursor.dir === 1 ? 1 : 0);
            this.takeLane(cursor, target.line);
            cursor.line = target.line;
            cursor.dir = target.dir;
            cursor.from = target.vertex;
            cursor.entered =
              target.vertex !== this.first(target.line) && target.vertex !== this.last(target.line)
                ? entered
                : undefined;
            cursor.d = 0;
            cursor.next = exits?.[exitIndex];
          }
          vertex = cursor.from + cursor.dir;
          remaining = this.segment(cursor.from, vertex);
          if (remaining <= 1e-9) continue;
        }
        const dx = c[vertex * 2]! - c[cursor.from * 2]!,
          dy = c[vertex * 2 + 1]! - c[cursor.from * 2 + 1]!;
        const full = Math.hypot(dx, dy);
        cursor.hx = dx / full;
        cursor.hy = dy / full;
        // A curb scene or a lane that moves sideways changes the offset within a segment; a
        // moving lane is followed a metre at a time so the chords keep to its bends.
        const bends = this.offsetVaries(cursor, Math.min(remaining / pm, range - ahead));
        const vary = curbScenes || bends;
        if (
          vary ||
          curveLine !== cursor.line ||
          curveFrom !== cursor.from ||
          curveDir !== cursor.dir ||
          curveNext !== cursor.next ||
          curveCame !== cursor.came
        ) {
          curveLine = cursor.line;
          curveFrom = cursor.from;
          curveDir = cursor.dir;
          curveNext = cursor.next;
          curveCame = cursor.came;
          offset = this.offsetOf(cursor, m) * pm;
          behind = this.curvable[cursor.line] ? this.corner(cursor, cursor.from, m) : undefined;
          front = this.curvable[cursor.line] ? this.corner(cursor, vertex, m) : undefined;
        }
        let delta = Math.min(remaining, (range - ahead) * pm);
        // Reusing a longer courtesy path must retain the physical query's exact final chord.
        if (physicalRange < range && ahead < physicalRange - 1e-7)
          delta = Math.min(delta, (physicalRange - ahead) * pm);
        if (this.curvable[cursor.line]) {
          if (behind && cursor.d < behind.after - 1e-9)
            delta = Math.min(delta, pm, behind.after - cursor.d);
          else if (front && remaining <= front.before + 1e-9) delta = Math.min(delta, pm);
          else if (front) delta = Math.min(delta, remaining - front.before);
        }
        if (bends) delta = Math.min(delta, pm);
        if (delta <= 1e-9) delta = Math.min(remaining, pm);
        cursor.d += delta;
        cursor.x = c[cursor.from * 2]! + cursor.hx * cursor.d;
        cursor.y = c[cursor.from * 2 + 1]! + cursor.hy * cursor.d;
        // Otherwise lane offsets and fillets are constant over this route segment.
        if (vary) this.pose(cursor, next, m);
        else if (behind && cursor.d <= behind.after)
          cornerPose(behind, cursor.d, offset - behind.shiftOut, next);
        else if (front && full - cursor.d <= front.before)
          cornerPose(front, cursor.d - full, offset - front.shiftIn, next);
        else {
          next.x = cursor.x - cursor.hy * offset;
          next.y = cursor.y + cursor.hx * offset;
          next.hx = cursor.hx;
          next.hy = cursor.hy;
        }
        const vx = (next.x - at.x) / pm,
          vy = (next.y - at.y) / pm,
          length = Math.hypot(vx, vy);
        if (length > 1e-9) {
          yield {
            x: at.x / pm,
            y: at.y / pm,
            hx: vx / length,
            hy: vy / length,
            length: Math.min(length, range - ahead),
            ahead,
            line: cursor.line,
          };
          ahead += length;
        }
        const previous = at;
        at = next;
        next = previous;
      }
    } finally {
      cursor.momentFacing = undefined;
      this.pathScratch.push(scratch);
    }
  }

  /** The way a vehicle takes from here, for so many m or as far as it is settled yet. */
  wayAhead(m: Mover, range: number): Iterable<PedestrianSegment> {
    return this.pedestrianPath(m, range);
  }

  /** Only route geometry is cached; pedestrian positions and crossing timers stay live. */
  private pedestrianSegments(m: Mover, range: number, physicalRange: number) {
    if (m.v !== 0 || this.scenes.curbSite(m) !== undefined || m.momentFacing)
      return [...this.pedestrianPath(m, range, physicalRange)];
    const previous = this.stoppedPaths?.get(m);
    const at = previous?.at;
    const exit = m.routing?.plan?.exit;
    if (
      previous &&
      at &&
      at.x === m.x &&
      at.y === m.y &&
      at.hx === m.hx &&
      at.hy === m.hy &&
      at.line === m.line &&
      at.from === m.from &&
      at.dir === m.dir &&
      at.d === m.d &&
      at.lane === m.lane &&
      at.chosenLane === m.chosenLane &&
      at.laneBefore === m.laneBefore &&
      at.lat === m.lat &&
      at.latYaw === m.latYaw &&
      at.roadYaw === m.roadYaw &&
      at.maneuver === m.maneuver &&
      at.roadShift === m.roadShift &&
      at.came === m.came &&
      at.next === m.next &&
      at.curveLengthM === m.curveLengthM &&
      at.curveCorner?.x === m.curveCorner?.x &&
      at.curveCorner?.y === m.curveCorner?.y &&
      at.entered?.vertex === m.entered?.vertex &&
      at.entered?.x === m.entered?.x &&
      at.entered?.y === m.entered?.y &&
      at.entered?.offset === m.entered?.offset &&
      previous.exit === exit &&
      previous.route === m.junctionRoute &&
      previous.range === range &&
      previous.physicalRange === physicalRange
    )
      return previous.segments;
    const segments = [...this.pedestrianPath(m, range, physicalRange)];
    (this.stoppedPaths ??= new WeakMap()).set(m, {
      at: {
        x: m.x,
        y: m.y,
        hx: m.hx,
        hy: m.hy,
        line: m.line,
        from: m.from,
        dir: m.dir,
        d: m.d,
        lane: m.lane,
        chosenLane: m.chosenLane,
        laneBefore: m.laneBefore,
        lat: m.lat,
        latYaw: m.latYaw,
        maneuver: m.maneuver,
        roadShift: m.roadShift,
        roadYaw: m.roadYaw,
        came: m.came,
        next: m.next,
        curveLengthM: m.curveLengthM,
        curveCorner: m.curveCorner && { ...m.curveCorner },
        entered: m.entered && { ...m.entered },
      },
      exit,
      route: m.junctionRoute,
      range,
      physicalRange,
      segments,
    });
    return segments;
  }

  private hasPedestrianCrossing(m: Mover): boolean {
    const crossings = this.pedestrianCrossings;
    if (m.pedestrianHolds?.length || crossings.hasLine(m.line)) return true;
    const planned = m.routing?.plan?.exit;
    if (planned !== undefined && planned >= 0 && crossings.hasLine(planned >> 1)) return true;
    if (m.next !== undefined && m.next >= 0 && crossings.hasLine(m.next >> 1)) return true;
    const exits = m.junctionRoute?.exits;
    if (exits) for (const code of exits) if (code >= 0 && crossings.hasLine(code >> 1)) return true;
    return false;
  }

  /** Target-only limits from the live post-walker index, leaving safety caps to the guard. */
  private pedestrianTarget(m: Mover, target: number, pedestrians: PedestrianView, dt: number) {
    return this.pedestrianControl(m, target, pedestrians, dt).target;
  }

  courtesyHeld(m: Mover, pedestrians: PedestrianView, dt: number): boolean {
    return (
      m.kind === 'vehicle' &&
      !!m.vehicle &&
      this.pedestrianControl(m, m.speed, pedestrians, dt, false).held
    );
  }

  private pedestrianControl(
    m: Mover,
    target: number,
    pedestrians: PedestrianView,
    dt: number,
    commit = true,
  ) {
    const crossings = this.pedestrianCrossings;
    if (crossings.empty && target <= 0) {
      if (commit) m.pedestrianHolds = undefined;
      return { target, held: false };
    }
    const spec = VEHICLES[m.vehicle!],
      k = kinematicsOf(m.vehicle);
    const length = Math.max(spec.length, pedestrians.minimum);
    const range = pedestrianRange((m.v ?? m.speed) / this.perMeter, length, k);
    const halfWidth =
      spec.width / 2 + (m.siren === 'on' ? -SERVICE.brushes : PEDESTRIAN.corridorPad);
    let fullRange = range;
    if (m.pedestrianHolds?.length) {
      const straight =
        !m.momentFacing &&
        this.straightPedestrianSegment(m, PEDESTRIAN.maxRange, this.straightSegments[0]);
      fullRange = straight
        ? crossings.heldRange(m.pedestrianHolds, straight, range)
        : PEDESTRIAN.maxRange;
    }
    const segments = this.hasPedestrianCrossing(m)
      ? this.pedestrianSegments(m, fullRange, range)
      : undefined;
    const clearing = this.clearingCrossings;
    clearing.clear();
    // The entry gate already admitted this occupant. It must clear the box,
    // retaining physical pedestrian braking and courtesy at unrelated crossings.
    for (const r of this.junctionTable?.holds(m) ?? []) {
      if (!r.inside) continue;
      for (let i = 0; i < 2; i++) {
        const arm = i === 0 ? r.movement.entry : r.movement.exit;
        for (const c of this.junctionCrossings.forArm(r.movement.junction, arm))
          clearing.add(c.identity.key);
      }
    }
    const crossing =
      segments &&
      crossings.limit(
        pedestrians,
        segments,
        halfWidth,
        length,
        range,
        target,
        k,
        dt,
        m.pedestrianHolds,
        (m.v ?? m.speed) / this.perMeter,
        clearing,
      );
    if (commit) m.pedestrianHolds = crossing?.holds;
    const physicalTarget = crossing?.target ?? target;
    const held = crossing?.held ?? false;
    if (!commit) return { target: physicalTarget, held };
    if (physicalTarget <= 0 || pedestrians.empty) return { target: physicalTarget, held };
    const straight =
      !segments && this.straightPedestrianSegment(m, range, this.straightSegments[0]);
    return {
      held,
      target: pedestrianLimit(
        pedestrians,
        segments ?? (straight ? this.straightSegments : this.pedestrianPath(m, fullRange, range)),
        halfWidth,
        length,
        physicalTarget,
        k,
        this.perMeter,
        dt,
        range,
      ),
    };
  }

  /** The same meters and group slots used by the life drawing pass. */
  groundBodies(
    a: GroundAgent,
    minimum = 0,
    out: Body[] = [],
    identity: GroundAgent = a,
    cursor: CrossingCursor = a,
  ): Body[] {
    if (!('kind' in a) && !('walker' in a)) {
      const cart = VEHICLES.cart;
      const put = (i: number, x: number, y: number, length: number, width: number) => {
        const b = out[i] ?? (out[i] = { x: 0, y: 0, hx: 0, hy: 0, length: 0, width: 0 });
        Object.assign(b, {
          x,
          y,
          hx: a.hx,
          hy: a.hy,
          length: Math.max(length, minimum),
          width: Math.max(width, minimum),
          kind: i === 0 ? BODY_KIND.fixed : BODY_KIND.human,
        });
      };
      put(0, a.x / this.perMeter, a.y / this.perMeter, cart.length, cart.width);
      put(
        1,
        a.x / this.perMeter - a.hy * a.side * 1.3,
        a.y / this.perMeter + a.hx * a.side * 1.3,
        memberSize('adult').length,
        memberSize('adult').width,
      );
      out.length = 2;
      return out;
    }
    const mover = 'kind' in a;
    if (mover && a.train) {
      const train = this.birthBodies(a);
      out.length = train.length;
      train.forEach((b, i) => {
        out[i] = { ...b, length: Math.max(b.length, minimum), kind: BODY_KIND.vehicle };
      });
      return out;
    }
    const sceneOwner = 'kind' in identity ? identity : undefined;
    const lane = mover ? this.offsetOf(a, sceneOwner) : 0;
    const x = cursor.x / this.perMeter - cursor.hy * lane;
    const y = cursor.y / this.perMeter + cursor.hx * lane;

    if (mover && (a.kind === 'dog' || a.kind === 'cat')) {
      const size = animalSize(a.kind);
      const b = out[0] ?? (out[0] = { x: 0, y: 0, hx: 0, hy: 0, length: 0, width: 0 });
      Object.assign(b, {
        x,
        y,
        hx: cursor.hx,
        hy: cursor.hy,
        length: Math.max(size.length, minimum),
        width: Math.max(size.width, minimum),
        kind: BODY_KIND.animal,
      });
      const waiting = a.crossingWait?.waiting?.poses[0];
      if (waiting)
        Object.assign(b, waiting, {
          x: cursor.x / this.perMeter + waiting.x,
          y: cursor.y / this.perMeter + waiting.y,
        });
      out.length = 1;
      return out;
    }
    if (mover && a.vehicle) {
      const s = VEHICLES[a.vehicle];
      const b = out[0] ?? (out[0] = { x: 0, y: 0, hx: 0, hy: 0, length: 0, width: 0 });
      this.pose(a, b, sceneOwner);
      b.x /= this.perMeter;
      b.y /= this.perMeter;
      b.length = Math.max(s.length, minimum);
      b.width = Math.max(s.width, minimum);
      b.kind = BODY_KIND.vehicle;
      out.length = 1;
      return out;
    }
    const sent = mover ? undefined : a.sent;
    const walkers = mover ? (a.group ?? []) : (sent?.company ?? [a.walker]);
    // Whoever is out to do something takes no more room than they do, however wide a character is,
    // and nobody brakes for them unless they are in the street.
    if (sent) minimum = 0;
    let { hx, hy } = a.momentFacing ?? cursor;
    if (mover && a.bend && !a.momentFacing) {
      // The company swings round a bend with its leader (life/walking.ts).
      const c = Math.cos(a.bend),
        s = Math.sin(a.bend),
        x = hx;
      hx = x * c - hy * s;
      hy = x * s + hy * c;
    }

    for (let i = 0; i < walkers.length; i++) {
      const w = walkers[i]!;
      const b = out[i] ?? (out[i] = { x: 0, y: 0, hx: 0, hy: 0, length: 0, width: 0 });
      b.x = x - hy * w.lateral - hx * w.back;
      b.y = y + hx * w.lateral - hy * w.back;
      b.hx = hx;
      b.hy = hy;
      b.length = Math.max(memberSize(w.figure).length, minimum);
      b.width = Math.max(memberSize(w.figure).width, minimum);
      b.kind = sent && !sent.inStreet ? BODY_KIND.fixed : BODY_KIND.human;
      // Right at what they push they leave it room to go.
      if (sent?.work === 'push' || sent?.slim) b.length = b.width = 0.6;
      const waiting = a.crossingWait?.waiting?.poses[i];
      if (waiting)
        Object.assign(b, waiting, {
          x: cursor.x / this.perMeter + waiting.x,
          y: cursor.y / this.perMeter + waiting.y,
        });
    }
    out.length = walkers.length;
    return out;
  }

  /** Conservative complete formation radius, without constructing individual bodies. */
  private crossingRadius(a: GroundAgent, minimum: number): number {
    const mover = 'kind' in a;
    const lane = mover ? Math.abs(this.offsetOf(a)) : 0;
    if (mover && (a.kind === 'dog' || a.kind === 'cat')) {
      const size = animalSize(a.kind);
      return lane + Math.hypot(Math.max(size.length, minimum), Math.max(size.width, minimum)) / 2;
    }
    if (!mover && !('walker' in a)) return 0;
    const facing = a.momentFacing ?? a;
    const scale = Math.hypot(facing.hx, facing.hy);
    let radius = 0;
    const count = mover ? (a.group?.length ?? 0) : 1;
    for (let i = 0; i < count; i++) {
      const w = mover ? a.group![i]! : a.walker;
      const size = memberSize(w.figure);
      const footprint =
        Math.hypot(Math.max(size.length, minimum), Math.max(size.width, minimum)) / 2;
      const extent = lane + Math.hypot(w.lateral, w.back) * scale + footprint;
      radius = Math.max(radius, extent);
    }
    return radius;
  }

  /** World terrain supplies neighboring carriageways; standalone tiles use their own roads. */
  setIdleGuard(guard: (owner: GroundAgent, minimum?: number) => boolean) {
    this.idleGuard = guard;
  }

  /** Whether somebody on foot stands in the water: they go slowly there, and don't linger. */
  wades(owner: GroundAgent): boolean {
    return !!this.wading && this.wading.afoot(owner) > WADE.wet;
  }
  /** How fast they get on in it at most, tile units per second. */
  stride(owner: GroundAgent): number {
    return this.wading?.stride(owner) ?? Infinity;
  }
  /**
   * Idle opportunities require every physical body to be entirely off the carriageway, or even a
   * space `minimum` m wide round each.
   */
  canIdle(owner: GroundAgent, minimum = 0): boolean {
    return this.idleGuard
      ? this.idleGuard(owner, minimum)
      : this.roadTerrain.access.allows(this.groundBodies(owner, minimum, this.idleBodies), false);
  }

  /** Resolve invalid initial positions instead of leaving an overlapping agent stuck. */
  settleGround(guard: GroundGuard) {
    complete(this.settleGroundSteps(guard));
  }
  *settleGroundSteps(guard: GroundGuard): Generator<void, void, void> {
    for (let i = this.stalls.length - 1; i >= 0; i--)
      if (!guard(this.stalls[i]!)) {
        this.scenes.removeStall(this.stalls[i]!);
        this.stalls.splice(i, 1);
      }
    for (let i = this.movers.length - 1; i >= 0; i--) {
      yield;
      const m = this.movers[i]!;
      if (m.kind !== 'vehicle' && m.kind !== 'person') continue;
      if (m.kind === 'person' && m.avoid === undefined) {
        // Already on their own part of the width, where it is free.
        m.avoid = homeOffset(m, this.geo.widths[m.line] || 4);
        if (guard(m)) continue;
        m.avoid = undefined;
      }
      let fits = (m.kind !== 'vehicle' || this.junctionIndex.canSpawnVehicle(m)) && guard(m);

      for (let attempt = 0; !fits && attempt < 24; attempt++) {
        yield;
        this.advance(m, (3 + attempt) * this.perMeter, false);
        fits =
          inTile(m) && (m.kind !== 'vehicle' || this.junctionIndex.canSpawnVehicle(m)) && guard(m);
      }
      if (!fits) this.movers.splice(i, 1);
    }
    for (let i = this.gatherers.length - 1; i >= 0; i--) {
      yield;
      const g = this.gatherers[i]!;
      let fits = this.canIdle(g) && guard(g);
      for (let attempt = 0; !fits && g.behavior !== 'sit' && attempt < 24; attempt++) {
        yield;
        this.nextTarget(g);
        g.x = g.tx;
        g.y = g.ty;
        fits = this.canIdle(g) && guard(g);
      }
      if (!fits) this.gatherers.splice(i, 1);
    }
  }

  /** Animals reserve only the space left after all legacy ground actors settle. */
  settleAnimals(guard: GroundGuard) {
    complete(this.settleAnimalsSteps(guard));
  }
  *settleAnimalsSteps(guard: GroundGuard): Generator<void, void, void> {
    for (let i = this.movers.length - 1; i >= 0; i--) {
      yield;
      const m = this.movers[i]!;
      if (m.kind !== 'cat' && m.kind !== 'dog') continue;
      let fits = inTile(m) && guard(m);
      for (let attempt = 0; !fits && attempt < 24; attempt++) {
        yield;
        this.advance(m, (3 + attempt) * this.perMeter, false);
        fits = inTile(m) && guard(m);
      }
      if (!fits) this.movers.splice(i, 1);
    }
  }

  /** Legacy actors settle first. New streams only append candidates that fit the reserved scene. */
  admitCommerce(guard: GroundGuard) {
    complete(this.admitCommerceSteps(guard));
  }
  *admitCommerceSteps(guard: GroundGuard): Generator<void, void, void> {
    if (this.commerceAdmitted) return;
    const commerce = this.geo.commerce ?? [];
    if (!commerce.length) {
      this.commerceAdmitted = true;
      return;
    }
    for (const shoppers of [false, true]) {
      const rng = shoppers ? this.commercePeopleRng : this.commerceStallsRng;
      for (let line = 0, end = 0; line < this.geo.kinds.length; line = end) {
        end = this.populationRange(line).end;
        if (this.geo.navigationOnly?.[line]) continue;
        yield;
        const kind = this.geo.kinds[line];
        if (kind !== LifeLine.path && kind !== LifeLine.plaza) continue;
        const length = this.populationLength(line, end),
          meters = length / this.perMeter;
        if (!length) continue;
        let shops = 0;
        for (let i = 0; i < commerce.length; i += 2) {
          const p = { x: commerce[i]!, y: commerce[i + 1]! };
          let matched = false;
          for (let piece = line; piece < end; piece++) {
            for (let v = this.first(piece); v < this.last(piece); v++) {
              if ((v & 63) === 0) yield;
              const x = this.geo.coords[v * 2]!,
                y = this.geo.coords[v * 2 + 1]!,
                dx = this.geo.coords[(v + 1) * 2]! - x,
                dy = this.geo.coords[(v + 1) * 2 + 1]! - y;
              const t = Math.max(
                0,
                Math.min(1, ((p.x - x) * dx + (p.y - y) * dy) / (dx * dx + dy * dy || 1)),
              );
              if (
                Math.hypot(p.x - x - dx * t, p.y - y - dy * t) <=
                COMMERCE.reach * this.perMeter
              ) {
                shops++;
                matched = true;
                break;
              }
            }
            if (matched) break;
          }
        }
        const count = Math.min(
          shoppers ? 40 : 20,
          Math.floor((meters / 100) * Math.min(COMMERCE.max, shops * COMMERCE.perShop) + rng()),
        );
        for (let i = 0; i < count; i++) {
          yield;
          if (
            shoppers ? this.population >= MAX_TILE_AGENTS : this.stalls.length >= VENDORS.maxPerTile
          )
            break;
          const dir = rng() < 0.5 ? 1 : -1;
          const m: Mover = {
            kind: 'person',
            line,
            from: dir === 1 ? this.first(line) : this.last(line),
            dir,
            d: 0,
            speed: (1 + rng() * 0.5) * this.perMeter,
            paint: 0,
            lane: 0,
            pause: 0,
            rank: rng(),
            x: 0,
            y: 0,
            hx: 1,
            hy: 0,
            walked: rng() * 2 * PEOPLE.stride,
          };
          const position = this.populationPiece(line, end, rng() * length, dir);
          m.line = position.line;
          m.from = dir === 1 ? this.first(position.line) : this.last(position.line);
          this.advance(m, position.distance, false);
          if (!inTile(m)) continue;
          let close = false;
          for (let j = 0; j < commerce.length; j += 2)
            if (
              Math.hypot(m.x - commerce[j]!, m.y - commerce[j + 1]!) <
              COMMERCE.reach * this.perMeter
            )
              close = true;
          if (!close) continue;
          if (shoppers) {
            m.group = [
              {
                figure: 'adult',
                shirt: SHIRT_PAINTS[Math.floor(rng() * SHIRT_PAINTS.length)]!,
                umbrella: rng(),
                canopy: UMBRELLA_PAINTS[Math.floor(rng() * UMBRELLA_PAINTS.length)]!,
                lateral: 0,
                back: 0,
                step: rng() < 0.5 ? 0 : 1,
              },
            ];
            this.placeInDistrict(m);
            if (!this.strandedWalk(m.line) && guard(m)) this.movers.push(m);
          } else {
            let market = false;
            for (let j = 0; j < this.geo.markets.length; j += 2)
              if (
                Math.hypot(m.x - this.geo.markets[j]!, m.y - this.geo.markets[j + 1]!) <
                VENDORS.marketReach * this.perMeter
              )
                market = true;
            if (market) continue;
            const side = dir;
            const stall: Stall = {
              x: m.x - m.hy * VENDORS.beside * this.perMeter,
              y: m.y + m.hx * VENDORS.beside * this.perMeter,
              hx: m.hx,
              hy: m.hy,
              paint: Paint.cream,
              shirt: SHIRT_PAINTS[Math.floor(rng() * SHIRT_PAINTS.length)]!,
              side,
              rank: rng(),
            };
            this.placeInDistrict(stall);
            if (!this.vendorRestrictedLineIds.has(this.geo.lineIds?.[line] ?? -1) && guard(stall)) {
              this.stalls.push(stall);
              this.scenes.addStall(stall);
            }
          }
        }
      }
    }
    this.commerceAdmitted = true;
  }

  /** Marks someone starting among enough shops as belonging to a centre. */
  private placeInDistrict(owner: { x: number; y: number; district?: Belonging }) {
    if (inCentre(owner.x, owner.y, this.geo.commerce, this.perMeter)) owner.district = 'centre';
  }

  private *spawnCats(): Generator<void, void, void> {
    const rng = this.catRng;
    let count = 0;
    for (
      let line = 0, end = 0;
      line < this.geo.kinds.length && count < CAT.maxPerTile;
      line = end
    ) {
      const kind = this.geo.kinds[line];
      end =
        kind === LifeLine.path || kind === LifeLine.plaza
          ? this.populationRange(line).end
          : line + 1;
      yield;
      if (this.geo.navigationOnly?.[line]) continue;
      if (!usableLines.cat.includes(this.geo.kinds[line]! as LifeLine)) continue;
      const rule = spawnRules[this.geo.kinds[line]! as LifeLine].find((r) => r.kind === 'cat');
      if (!rule) continue;
      const length = this.populationLength(line, end);
      const cats = Math.floor(length / this.perMeter / rule.spacing + rng());
      for (
        let i = 0;
        i < cats && count < CAT.maxPerTile && this.population < MAX_TILE_AGENTS;
        i++
      ) {
        yield;
        const dir = rng() < 0.5 ? 1 : -1;
        const m: Mover = {
          kind: 'cat',
          line,
          from: dir === 1 ? this.first(line) : this.last(line),
          dir,
          d: 0,
          speed: between(rng, rule.speed) * this.perMeter,
          paint: CAT_PAINTS[Math.floor(rng() * CAT_PAINTS.length)]!,
          lane: 0,
          pause: between(rng, CAT.initialPause),
          rank: rng(),
          x: 0,
          y: 0,
          hx: 1,
          hy: 0,
          walked: 0,
        };
        const position = this.populationPiece(line, end, rng() * length, dir);
        m.line = position.line;
        m.from = dir === 1 ? this.first(position.line) : this.last(position.line);
        this.advance(m, position.distance, false);
        if (
          !inTile(m) ||
          !this.scenes.walkable(m, m) ||
          !this.roadTerrain.access.allows(this.groundBodies(m))
        )
          continue;
        this.movers.push(m);
        count++;
      }
    }
  }

  /** The point `distance` tile units along `line`, and the line's heading there. */
  pointAt(line: number, distance: number) {
    const { coords } = this.geo;
    let v = this.first(line);
    while (v < this.last(line) - 1 && this.along[v + 1]! <= distance) v++;
    const length = this.segment(v, v + 1) || 1;
    const hx = (coords[(v + 1) * 2]! - coords[v * 2]!) / length;
    const hy = (coords[(v + 1) * 2 + 1]! - coords[v * 2 + 1]!) / length;
    const t = distance - this.along[v]!;
    return { x: coords[v * 2]! + hx * t, y: coords[v * 2 + 1]! + hy * t, hx, hy };
  }
  /** Pure candidate placement on the seed's original route; complete trains need a real trail. */
  placeSeed(m: Mover, distance: number): Mover | undefined {
    const line = m.line,
      first = this.first(line),
      last = this.last(line);
    const d = Math.max(0, Math.min(this.lineLength(line), distance));
    let v = first;
    while (v < last - 1 && this.along[v + 1]! <= d) v++;
    const length = this.segment(v, v + 1);
    if (!length) return;
    const point = this.pointAt(line, d);
    const candidate: Mover = {
      ...m,
      ...point,
      hx: point.hx * m.dir,
      hy: point.hy * m.dir,
      from: m.dir === 1 ? v : v + 1,
      d: m.dir === 1 ? d - this.along[v]! : this.along[v + 1]! - d,
      v: 0,
      next: undefined,
      came: undefined,
      junctionRoute: undefined,
    };
    if (m.routing) candidate.routing = { seed: m.routing.seed, turns: m.routing.turns };
    if (m.train) {
      const length = trainLength(m.train.cars) * this.perMeter;
      if (m.dir === 1 ? d < length : this.lineLength(line) - d < length) return;
      const trail: number[] = [];
      for (
        let back = TRAIN.crumb * this.perMeter;
        back < length + TRAIN.crumb * this.perMeter;
        back += TRAIN.crumb * this.perMeter
      ) {
        const p = this.pointAt(line, d - m.dir * Math.min(length, back));
        trail.push(p.x, p.y);
      }
      candidate.train = { ...m.train, trail, stopX: NaN, stopY: NaN, edge: false, reverse: false };
    }
    return candidate;
  }

  /** Somebody new who drives along `line` there, already at the pace of that street. */
  newcomer(
    line: number,
    distance: number,
    dir: 1 | -1,
    rank: number,
    rng: () => number,
  ): Mover | undefined {
    const kind = this.geo.kinds[line]! as LifeLine,
      road = trafficRoadFor[kind];
    if (!road) return;
    const vehicle = pickVehicle(this.traffic[road], rng()),
      spec = VEHICLES[vehicle],
      speed = Math.min(paceOn(kind, rng) * spec.speed, spec.maxSpeed ?? Infinity) * this.perMeter;
    const m = this.placeSeed(
      {
        kind: 'vehicle',
        vehicle,
        line,
        from: 0,
        dir,
        d: 0,
        speed,
        paint: spec.paints[Math.floor(rng() * spec.paints.length)]!,
        lane: bornLane(vehicle, rng()),
        pause: 0,
        rank,
        x: 0,
        y: 0,
        hx: 1,
        hy: 0,
      },
      distance,
    );
    if (!m) return;
    m.v = speed;
    if (hasTurnSignals(vehicle)) m.routing = { seed: Math.floor(rng() * 2 ** 32), turns: 0 };
    return m;
  }

  birthBodies(m: Mover): Body[] {
    if (!m.train) return this.groundBodies(m);
    const trail = [m.x, m.y, ...m.train.trail],
      bodies: Body[] = [];
    let back = 0;
    for (const car of m.train.cars) {
      const spec = VEHICLES[car],
        at = alongTrail(trail, (back + spec.length / 2) * this.perMeter);
      if (!at) return [];
      bodies.push({
        x: at.x / this.perMeter,
        y: at.y / this.perMeter,
        hx: at.hx,
        hy: at.hy,
        length: spec.length,
        width: spec.width,
      });
      back += spec.length + TRAIN.coupling;
    }
    return bodies;
  }

  /** Who walks together (config.ts `PEOPLE`): one to four, led by an adult. */
  private spawnGroup(): Walker[] {
    const { looks } = this;
    const pick = (paints: readonly number[]) => paints[Math.floor(looks() * paints.length)]!;
    const r = looks();
    const size = PEOPLE.groups.findIndex((upTo) => r < upTo) + 1;
    return GROUP_SLOTS.slice(0, size).map(([lateral, back], i) => ({
      figure: i > 0 && looks() < PEOPLE.child ? 'child' : 'adult',
      shirt: pick(SHIRT_PAINTS),
      umbrella: looks(),
      canopy: pick(UMBRELLA_PAINTS),
      lateral,
      back,
      step: looks() < 0.5 ? 0 : 1,
    }));
  }

  /**
   * Street vendors beside walking paths and parks. Legacy road candidates consume their
   * appearance stream but are omitted, keeping the other vendors deterministic.
   */
  private *spawnStalls(): Generator<void, void, void> {
    const { geo, looks, perMeter } = this;
    const grounds = new PolygonIndex();
    for (const area of geo.areas ?? [])
      if (area.kind === 'peddler-exclusion')
        grounds.add(
          area.rings.map((ring) => ring.map((p) => ({ x: p.x / perMeter, y: p.y / perMeter }))),
        );
    const reach = VENDORS.marketReach * perMeter;
    const nearMarket = (x: number, y: number) => {
      for (let i = 0; i < geo.markets.length; i += 2) {
        if (Math.hypot(geo.markets[i]! - x, geo.markets[i + 1]! - y) <= reach) return true;
      }
      return false;
    };
    const paints = VEHICLES.cart.paints;
    for (let line = 0, end = 0; line < geo.kinds.length; line = end) {
      end = this.populationRange(line).end;
      if (geo.navigationOnly?.[line]) continue;
      const kind = geo.kinds[line]! as LifeLine;
      const spacing = VENDORS.spacing[kind];
      const length = this.populationLength(line, end);
      if (!spacing || length === 0) continue;
      const point = (distance: number) => {
        const position = this.populationPiece(line, end, distance, 1);
        return this.pointAt(position.line, position.distance);
      };
      const middle = point(length / 2);
      const boost = nearMarket(middle.x, middle.y) ? VENDORS.marketBoost : 1;
      const count = Math.floor(((length / perMeter) * boost) / spacing + looks());
      for (let i = 0; i < count && this.stalls.length < VENDORS.maxPerTile; i++) {
        yield;
        const p = point(looks() * length);
        const side = looks() < 0.5 ? 1 : -1;
        // Right of the line's direction for `side` 1; the vendor stands on the far side.
        const o = VENDORS.beside * perMeter * side;
        const stall: Stall = {
          x: p.x - p.hy * o,
          y: p.y + p.hx * o,
          hx: p.hx,
          hy: p.hy,
          paint: paints[Math.floor(looks() * paints.length)]!,
          shirt: SHIRT_PAINTS[Math.floor(looks() * SHIRT_PAINTS.length)]!,
          side,
          rank: looks(),
        };
        const bodies = this.groundBodies(stall);
        if (
          kind !== LifeLine.roadMinor &&
          !this.vendorRestrictedLineIds.has(geo.lineIds?.[line] ?? -1) &&
          this.roadTerrain.access.allows(bodies, false) &&
          !grounds.hits(bodies)
        ) {
          this.placeInDistrict(stall);
          this.stalls.push(stall);
        }
      }
    }
  }

  /**
   * The stalls that line a street on both sides, just off its curbs, with their goods to the street
   * and the vendor behind them. Each row has a stream of its own: nobody else changes for it.
   */
  private *spawnStallRows(): Generator<void, void, void> {
    const { geo, perMeter } = this;
    const paints = VEHICLES.cart.paints;
    for (const row of this.stallRows) {
      const rng = random(this.routingSeed ^ hashString(row.id));
      const roads = new Set(row.roads.map(hashString));
      const hours = [row.hours.from * 60, row.hours.to * 60] as const;
      const spacing = row.spacing_m * perMeter;
      const pick = <T>(among: readonly T[]) => among[Math.floor(rng() * among.length)]!;
      for (const side of [1, -1] as const) {
        /** How far on along the road the next one stands: it goes on over the road's next piece. */
        let ahead = rng() * spacing;
        for (let line = 0; line < geo.kinds.length; line++) {
          if (!roads.has(geo.lineIds?.[line] ?? -1) || geo.navigationOnly?.[line]) continue;
          const length = this.along[this.last(line)]!;
          for (; ahead < length; ahead += spacing * (0.9 + 0.2 * rng())) {
            if (this.stalls.length >= STALL_ROWS.maxPerTile) return;
            yield;
            const p = this.pointAt(line, ahead);
            const out = (geo.widths[line]! / 2 + STALL_ROWS.curb) * perMeter * side;
            const stall: Stall = {
              x: p.x - p.hy * out,
              y: p.y + p.hx * out,
              hx: p.hx,
              hy: p.hy,
              side,
              paint: pick(paints),
              shirt: pick(SHIRT_PAINTS),
              rank: STALL_ROWS.rank * rng(),
              district: 'city',
              hours,
            };
            if (
              inTile(stall) &&
              this.roadTerrain.access.allows(this.groundBodies(stall), false) &&
              this.stalls.every((s) => Math.hypot(s.x - stall.x, s.y - stall.y) > 0.8 * spacing)
            )
              this.stalls.push(stall);
          }
          ahead -= length;
        }
      }
    }
  }

  /**
   * People at places (config.ts `PLACES`): around churches and schools (on their grounds, or
   * around their buildings), running about pitches, at monuments and fountains, on benches, and
   * working the fields, at most `MAX_TILE_GATHERERS`. At a school, most are children.
   */
  private *spawnGatherers(): Generator<void, void, void> {
    const { geo, perMeter } = this;
    const rng = this.placeRng;
    for (let i = 0; i < geo.places.length; i += PLACE_STRIDE) {
      yield;
      const place = PLACE_CODES[geo.places[i + 2]!];
      if (!place) continue;
      const rule = PLACES[place];
      const cx = geo.places[i]!;
      const cy = geo.places[i + 1]!;
      const radius = geo.places[i + 3]!;
      // Around a building, a monument, or a fountain, never on it; else anywhere on the area.
      const around = geo.places[i + 4] === 1 || place === 'monument' || place === 'fountain';
      const inner = around ? radius + 1.5 * perMeter : 0;
      const outer = around ? radius + (1.5 + rule.wander) * perMeter : radius * 0.85;
      const count = Math.min(
        rule.max,
        Math.floor(rule.base + (rule.perMeter * radius) / perMeter + rng()),
      );
      const row = rng() * Math.PI;
      const first = this.gatherers.length;
      for (
        let n = 0;
        n < count &&
        this.gatherers.length + (this.suppressedGround?.gatherers.hidden.length ?? 0) <
          MAX_TILE_GATHERERS;
        n++
      ) {
        yield;
        const figure = place === 'school' && rng() < 0.6 ? 'child' : 'adult';
        const g: Gatherer = {
          source: i / PLACE_STRIDE,
          place,
          behavior: rule.behavior,
          cx,
          cy,
          inner,
          outer,
          x: cx,
          y: cy,
          hx: 1,
          hy: 0,
          tx: cx,
          ty: cy,
          speed: between(rng, rule.speed) * perMeter,
          pause: between(rng, rule.pause),
          walked: 0,
          rank: rng(),
          walker: {
            figure,
            shirt: SHIRT_PAINTS[Math.floor(rng() * SHIRT_PAINTS.length)]!,
            umbrella: rng(),
            canopy: UMBRELLA_PAINTS[Math.floor(rng() * UMBRELLA_PAINTS.length)]!,
            lateral: 0,
            back: 0,
            step: rng() < 0.5 ? 0 : 1,
          },
          rx: Math.cos(row),
          ry: Math.sin(row),
          sign: rng() < 0.5 ? 1 : -1,
        };
        if (g.behavior === 'sit') {
          // Side by side on the bench.
          const bearing = geo.seatBearings?.[i / PLACE_STRIDE];
          const offset = (n - (count - 1) / 2) * 0.5 * perMeter;
          if (bearing !== undefined && Number.isFinite(bearing)) {
            const angle = (bearing * Math.PI) / 180;
            g.hx = Math.sin(angle);
            g.hy = -Math.cos(angle);
            g.x = cx - g.hy * offset;
            g.y = cy + g.hx * offset;
          } else g.x = cx + offset;
        } else {
          const a = rng() * Math.PI * 2;
          const d = Math.sqrt(inner * inner + rng() * (outer * outer - inner * inner));
          g.x = cx + Math.cos(a) * d;
          g.y = cy + Math.sin(a) * d;
          g.hx = -Math.sin(a);
          g.hy = Math.cos(a);
          if (g.behavior === 'work') {
            g.hx = g.rx;
            g.hy = g.ry;
            if (rng() < CARABAO_SHARE) {
              const paints = VEHICLES.carabao.paints;
              g.carabao = paints[Math.floor(rng() * paints.length)]!;
            }
          }
          this.nextSpot(g);
        }
        if (this.canIdle(g)) this.gatherers.push(g);
      }
      if (rule.behavior === 'gather')
        settleCircles(this.gatherers, first, perMeter, this.circleFits);
    }
  }

  /**
   * Where someone at a place walks next: round the play on their pitch (players); to the end of their row,
   * then along the next row over, back the other way (farm workers); or a few meters round the
   * building, monument, or fountain they stand by, or across the grounds they stand on.
   */
  admitSeasonalGatherers(
    config: SimulationSeason,
    guard: GroundGuard,
    remove: (owner: Gatherer) => void = () => {},
  ) {
    this.seasonalGatherersAdmitted = true;
    this.gatherers.push(
      ...seasonalCrowds(config, {
        tile: this.tile,
        geo: this.geo,
        perMeter: this.perMeter,
        count: this.gatherers.length + (this.suppressedGround?.gatherers.hidden.length ?? 0),
        visitorsRng: this.visitorsRng,
        congregationsRng: this.congregationsRng,
        target: (g) => this.nextTarget(g),
        guard: (g) => this.canIdle(g) && guard(g),
        remove,
      }),
    );
  }

  clearSeasonalGatherers(remove: (owner: Gatherer) => void = () => {}) {
    this.seasonalGatherersAdmitted = false;
    const clear = (owners: Gatherer[]) => {
      for (let i = owners.length - 1; i >= 0; i--) {
        const g = owners[i]!;
        if (!g.seasonal) continue;
        remove(g);
        if (this.inspected === g) this.inspected = undefined;
        delete g.momentFacing;
        owners.splice(i, 1);
      }
    };
    clear(this.gatherers);
    if (this.suppressedGround) clear(this.suppressedGround.gatherers.hidden);
  }

  private readonly circleFits = (g: Gatherer) => this.canIdle(this.targetBody(g));

  /** Someone moving on joins people standing nearby, or goes somewhere of their own. */
  private nextTarget(g: Gatherer) {
    leaveCircle(g, this.gatherers);
    if (
      g.behavior === 'gather' &&
      !g.seasonal &&
      this.gathererRng(g)() < MINGLE.join &&
      joinCircle(g, this.gatherers, this.perMeter, this.circleFits)
    )
      return;
    this.nextSpot(g);
  }

  private nextSpot(g: Gatherer) {
    const previous = { tx: g.tx, ty: g.ty, sign: g.sign };
    this.chooseTarget(g);
    if (!this.canIdle(this.targetBody(g))) {
      Object.assign(g, previous);
      if (!this.canIdle(this.targetBody(g))) {
        g.tx = g.x;
        g.ty = g.y;
      }
    }
  }

  private targetBody(g: Gatherer): Gatherer {
    const dx = g.tx - g.x,
      dy = g.ty - g.y;
    const length = Math.hypot(dx, dy);
    return {
      ...g,
      x: g.tx,
      y: g.ty,
      hx: length > 0 ? dx / length : g.hx,
      hy: length > 0 ? dy / length : g.hy,
    };
  }

  private chooseTarget(g: Gatherer) {
    const rng = this.gathererRng(g);
    const { perMeter } = this;
    const reach = 8 * perMeter;
    switch (g.behavior) {
      case 'sit':
        return;
      case 'play':
        choosePlay(g, rng, this.time, perMeter);
        return;
      case 'work': {
        // The next row over, then to its end in the new direction (at most 40 m on).
        g.sign = g.sign === 1 ? -1 : 1;
        let x = g.x - g.ry * 2 * perMeter;
        let y = g.y + g.rx * 2 * perMeter;
        if (Math.hypot(x - g.cx, y - g.cy) > g.outer) {
          // Out of the field: start again from the middle row.
          x = g.cx;
          y = g.cy;
        }
        const qx = x - g.cx;
        const qy = y - g.cy;
        const b = qx * g.rx + qy * g.ry;
        const disc = b * b - (qx * qx + qy * qy - g.outer * g.outer);
        const end = disc > 0 ? -b + g.sign * Math.sqrt(disc) : 0;
        const t = Math.max(-40 * perMeter, Math.min(40 * perMeter, end));
        g.tx = x + g.rx * t;
        g.ty = y + g.ry * t;
        return;
      }
      case 'gather': {
        if (g.inner > 0) {
          // A few meters round the ring, at a new distance from the walls.
          const at = Math.atan2(g.y - g.cy, g.x - g.cx);
          const a = at + ((rng() * 2 - 1) * reach) / Math.max(g.inner, perMeter);
          const d = g.inner + rng() * (g.outer - g.inner);
          g.tx = g.cx + Math.cos(a) * d;
          g.ty = g.cy + Math.sin(a) * d;
        } else {
          // Towards a spot on the grounds, at most `reach` away.
          const a = rng() * Math.PI * 2;
          const d = Math.sqrt(rng()) * g.outer;
          const dx = g.cx + Math.cos(a) * d - g.x;
          const dy = g.cy + Math.sin(a) * d - g.y;
          const k = Math.min(1, reach / (Math.hypot(dx, dy) || 1));
          g.tx = g.x + dx * k;
          g.ty = g.y + dy * k;
        }
        return;
      }
    }
  }

  /** People at places walk to their next spot, and stand there a while (`PLACES` `pause`). */
  private stepGatherers(dt: number, near?: (x: number, y: number) => boolean, guard?: GroundGuard) {
    for (const g of this.gatherers) {
      if (g.buys || g.sent) continue;
      const rng = this.gathererRng(g);
      if (this.inspected === g) continue;
      if (this.ownership && !this.ownership(g)) continue;
      if (g.behavior === 'sit' || (near && !near(g.x, g.y))) continue;
      if (g.momentFacing) {
        // The way they already face, so that ending a look or a talk turns nobody at once.
        g.hx = g.momentFacing.hx;
        g.hy = g.momentFacing.hy;
      }
      if (this.momentHost.moments.busy(g)) {
        g.pause = Math.max(0, g.pause - dt);
        g.pace = 0;
        continue;
      }
      this.aside?.step(
        g,
        this.time,
        this.perMeter,
        (before, minimum) => this.canIdle(g, minimum) && (!guard || guard(g, before, false)),
      );
      if (!this.canIdle(g) || this.wades(g)) g.pause = 0;
      if (g.pause > 0) {
        g.pace = 0;
        g.pause -= dt;
        this.gaze(g, dt, guard);
        continue;
      }
      if (g.tx === g.x && g.ty === g.y) {
        this.nextTarget(g);
        if (g.tx === g.x && g.ty === g.y) {
          // Nowhere to go: stand on where that is allowed.
          if (this.canIdle(g)) g.pause = between(rng, PLACES[g.place].pause);
          continue;
        }
      }
      const before = guard && { ...g };
      const { x, y } = g;
      delete g.momentFacing;
      const wanted = steerGatherer(g, dt, this.perMeter, this.aside?.hurries(g));
      const dist = Math.hypot(g.tx - x, g.ty - y);
      this.crossingTarget.x = x + g.hx * this.perMeter;
      this.crossingTarget.y = y + g.hy * this.perMeter;
      const move = this.crossingWaits.limit(
        g,
        this.crossingTarget,
        Math.min(wanted, this.stride(g) * dt),
        this.crossingClock,
        this.crossingMinimum,
      );
      if (move < wanted) g.pace = move / dt;
      const arrived = dist <= Math.max(move, 0.08 * this.perMeter);
      if (!arrived) {
        g.x += g.hx * move;
        g.y += g.hy * move;
        keepOutside(g, x, y);
        g.walked += move / this.perMeter;
      } else if (dist <= move) {
        g.x = g.tx;
        g.y = g.ty;
      }
      if (before && guard && !guard(g, before)) {
        Object.assign(g, before);
        g.pace = 0;
        // Close enough to the people they were joining: they stop there.
        if (g.circle && dist < MINGLE.radius * this.perMeter && this.canIdle(g)) this.stand(g, rng);
        else {
          this.nextTarget(g);
          g.pause = GATHERER_MOTION.balk;
        }
      } else if (arrived) this.stand(g, rng);
    }
  }

  /** Someone who reached their spot stays a while; people talking stay longer. */
  private stand(g: Gatherer, rng: () => number) {
    g.tx = g.x;
    g.ty = g.y;
    g.pace = 0;
    g.pause = this.canIdle(g)
      ? between(
          rng,
          g.seasonal ? SEASON_CROWD.pause : g.circle ? MINGLE.pause : PLACES[g.place].pause,
        ) * (g.behavior === 'play' && chases(g) ? 0.4 : 1)
      : 0;
  }

  /** Standing, they turn gently to what they attend to, through the same guard as a step. */
  private gaze(g: Gatherer, dt: number, guard?: GroundGuard) {
    if (g.momentFacing || (g.gazeAt ?? 0) > this.time) return;
    const { hx, hy } = g;
    if (!gazeGatherer(g, dt, this.time, this.perMeter)) {
      if (!g.seasonal && !g.circle) this.momentHost.attend(g, guard);
      return;
    }
    if (this.canIdle(g) && (!guard || guard(g, { ...g, hx, hy }))) return;
    g.hx = hx;
    g.hy = hy;
    g.gazeAt = this.time + 1;
  }

  /**
   * Parked vehicles (config.ts `PARKED`): on parking lots' stalls, and along both curbs of
   * some wide roads, facing the traffic on their side.
   */
  private *spawnParked(rng: () => number): Generator<void, void, void> {
    const { geo, perMeter } = this;
    const shares = this.traffic.parked;
    const excluded = new PolygonIndex();
    for (const a of geo.areas ?? [])
      if (a.kind === 'blocked' || a.kind === 'vehicle-blocked' || a.kind === 'parking-exclusion')
        yield* excluded.addSteps(transformPolygon(a.rings, 0, 0, 1 / perMeter));
    const sample: Body[] = [];
    const curbSources = new Map<Parked, number>();
    const bodyOf = (x: number, y: number, hx: number, hy: number, vehicle: CraftType) => ({
      x,
      y,
      hx,
      hy,
      length: VEHICLES[vehicle].length * perMeter,
      width: VEHICLES[vehicle].width * perMeter,
    });
    const park = (
      x: number,
      y: number,
      hx: number,
      hy: number,
      vehicle: CraftType,
      line?: number,
    ) => {
      if (
        this.parked.length + (this.suppressedGround?.parked.hidden.length ?? 0) >=
          MAX_TILE_AGENTS ||
        !inTile({ x, y })
      )
        return;
      const body = bodyOf(x, y, hx, hy, vehicle);
      sample[0] = {
        ...body,
        x: x / perMeter,
        y: y / perMeter,
        length: body.length / perMeter,
        width: body.width / perMeter,
      };
      if (excluded.hits(sample)) return;
      const gap = 0.2 * perMeter;
      if (
        this.parked.some((p) => bodiesOverlap(body, bodyOf(p.x, p.y, p.hx, p.hy, p.vehicle), gap))
      )
        return;
      const paints = VEHICLES[vehicle].paints;
      const paint = paints[Math.floor(rng() * paints.length)]!;
      // Consume the original paint draw before this added rejection, preserving
      // all later placements on the independent parking stream.
      if (
        this.junctionIndex.junctions.some((j) => {
          const dx = j.x - x,
            dy = j.y - y;
          const along = Math.max(0, Math.abs(dx * hx + dy * hy) - body.length / 2);
          const across = Math.max(0, Math.abs(-dx * hy + dy * hx) - body.width / 2);
          return Math.hypot(along, across) < j.radius + PARKED.junctionGap * perMeter;
        })
      )
        return;
      const record = { x, y, hx, hy, vehicle, paint };
      this.parked.push(record);
      if (line !== undefined) curbSources.set(record, line);
    };
    const lots = geo.areas?.filter((a) => a.kind === 'parking');
    for (let i = 0; i < geo.spots.length; i += 4) {
      yield;
      const vehicle = pickVehicle(shares, rng());
      if (rng() < PARKED.lotTaken) {
        const [x, y, hx, hy] = [
          geo.spots[i]!,
          geo.spots[i + 1]!,
          geo.spots[i + 2]!,
          geo.spots[i + 3]!,
        ];
        const body = bodyOf(x, y, hx, hy, vehicle);
        if (lots?.length && !lots.some((a) => bodyInside(body, a.rings))) continue;
        park(x, y, hx, hy, vehicle);
      }
    }
    const curbParking = new Map<number, boolean>();
    for (let line = 0; line < geo.kinds.length; line++) {
      const road = trafficRoadFor[geo.kinds[line]! as LifeLine];
      const width = geo.widths[line] ?? 0;
      const onWater = road === 'river' || road === 'canal';
      if (!road || onWater || width < PARKED.minWidth) continue;
      const id = geo.lineIds?.[line] ?? 0;
      let chosen = id ? curbParking.get(id) : undefined;
      if (chosen === undefined) {
        chosen = rng() < PARKED.chance;
        if (id) curbParking.set(id, chosen);
      }
      if (!chosen) continue;
      this.parkingLines.add(line);
      this.laneLayouts.length = 0;
      this.laneEnds.clear();
      const length = this.along[this.last(line)]!;
      for (const side of [1, -1]) {
        for (let at = 0; ;) {
          yield;
          const vehicle = pickVehicle(shares, rng());
          const spec = VEHICLES[vehicle];
          const center = at + (spec.length / 2) * perMeter;
          at += (spec.length + PARKED.gap) * perMeter;
          if (at > length) break;
          if (rng() >= PARKED.taken) continue;
          if (spec.width > PARKED.strip - ROAD_MARGIN_M) continue;
          const p = this.pointAt(line, center);
          if (
            this.junctions.some(
              (j) =>
                Math.hypot(p.x - j.x, p.y - j.y) <
                j.radius + (PARKED.junctionGap + spec.length / 2) * perMeter,
            )
          )
            continue;
          const offset = (width / 2 - spec.width / 2 - ROAD_MARGIN_M) * perMeter * side;
          // At a bend, both ends of a long vehicle must fit the actual carriageway.
          const fits = [-spec.length / 2, spec.length / 2].every((d) => {
            const q = this.pointAt(line, center + d * perMeter);
            const x = p.x - p.hy * offset + p.hx * d * perMeter;
            const y = p.y + p.hx * offset + p.hy * d * perMeter;
            return (
              Math.hypot(x - q.x, y - q.y) + (spec.width / 2) * perMeter <=
              (width / 2) * perMeter + 0.01
            );
          });
          if (!fits) continue;
          // Right of the line's own direction for `side` 1, facing along it; left, facing back.
          park(p.x - p.hy * offset, p.y + p.hx * offset, p.hx * side, p.hy * side, vehicle, line);
        }
      }
    }
    // Finish every legacy placement and conditional RNG draw before changing live parking.
    const eligible = (line: number) => PARKED.classes.some((kind) => kind === geo.kinds[line]);
    const ways = yield* this.parkingWays();
    let kept = 0;
    for (const record of this.parked) {
      const line = curbSources.get(record);
      if (line === undefined ? !ways?.hits([this.parkedBody(record)]) : eligible(line))
        this.parked[kept++] = record;
    }
    this.parked.length = kept;
    for (const line of this.parkingLines) if (!eligible(line)) this.parkingLines.delete(line);
    this.laneLayouts.length = 0;
    this.laneEnds.clear();
    yield* this.classifyParked(curbSources);
  }

  /** A parked vehicle's body, m. */
  private parkedBody({ x, y, hx, hy, vehicle }: Parked): Body {
    const { length, width } = VEHICLES[vehicle];
    return { x: x / this.perMeter, y: y / this.perMeter, hx, hy, length, width };
  }

  /** The middle of each street near a lot's stalls, which whoever parks there leaves free, m. */
  private *parkingWays(): Generator<void, PolygonIndex | undefined, void> {
    const { geo, perMeter } = this;
    if (!geo.spots.length) return;
    const near = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < geo.spots.length; i += 4)
      for (const axis of [0, 1]) {
        near[axis] = Math.min(near[axis]!, geo.spots[i + axis]! / perMeter);
        near[axis + 2] = Math.max(near[axis + 2]!, geo.spots[i + axis]! / perMeter);
      }
    const ways = new PolygonIndex(),
      at = (v: number) => ({
        x: geo.coords[v * 2]! / perMeter,
        y: geo.coords[v * 2 + 1]! / perMeter,
      });
    for (let line = 0; line < geo.kinds.length; line++) {
      if (geo.kinds[line]! > LifeLine.roadMinor) continue;
      const width = geo.widths[line] || DEFAULT_ROAD_WIDTH_M,
        way = Math.max(Math.min(width, PARKED.way), width - 2 * PARKED.strip);
      for (let v = this.first(line); v < this.last(line); v++) {
        const body = { ...segmentBody(at(v), at(v + 1)), width: way };
        const corners = bodyCorners(body),
          [x0, y0, x1, y1] = boundsOf(corners);
        const reach = LONGEST_ROAD_VEHICLE_M / 2;
        if (x0 - reach > near[2]! || x1 + reach < near[0]!) continue;
        if (y0 - reach > near[3]! || y1 + reach < near[1]!) continue;
        yield* ways.addSteps([corners]);
      }
    }
    return ways;
  }

  /**
   * Whose hours each parked car keeps: a lot's, or by its line's place among the shops. No random
   * stream moves; a car's share comes from where it stands in the world.
   */
  private *classifyParked(curbSources: ReadonlyMap<Parked, number>): Generator<void, void, void> {
    const { geo, perMeter, tile } = this;
    const metersPerTile = MERCATOR_METERS / (EXTENT * 2 ** tile.z);
    const centres = new Map<number, boolean>();
    for (const car of this.parked) {
      yield;
      const line = curbSources.get(car);
      if (line === undefined) car.slot = 'lot';
      else {
        let centre = centres.get(line);
        if (centre === undefined) {
          const middle = this.pointAt(line, this.along[this.last(line)]! / 2);
          centre = inCentre(middle.x, middle.y, geo.commerce, perMeter);
          centres.set(line, centre);
        }
        car.slot = centre ? 'centre' : 'home';
      }
      car.share = hashSample(
        placeSeed(
          (tile.x * EXTENT + car.x) * metersPerTile,
          (tile.y * EXTENT + car.y) * metersPerTile,
        ),
        0,
        PARKING_SHARE_TAG,
      );
    }
  }

  /** Shared vertices, T-junctions and crossings; two continuation arms are just a bend. */
  private *findJunctions(): Generator<void, void, void> {
    const { geo } = this;
    const segments: {
      line: number;
      a: { x: number; y: number };
      b: { x: number; y: number };
      width: number;
    }[] = [];
    for (let line = 0; line < geo.kinds.length; line++) {
      if (geo.kinds[line]! > LifeLine.roadMinor) continue;
      for (let v = this.first(line); v < this.last(line); v++) {
        if ((v & 127) === 0) yield;
        segments.push({
          line,
          a: { x: geo.coords[v * 2]!, y: geo.coords[v * 2 + 1]! },
          b: { x: geo.coords[v * 2 + 2]!, y: geo.coords[v * 2 + 3]! },
          width: (geo.widths[line]! / 2) * this.perMeter,
        });
      }
    }
    const found = new Map<string, { x: number; y: number; radius: number; arms: Set<number> }>();
    let pairs = 0;
    for (let i = 0; i < segments.length; i++)
      for (let j = i + 1; j < segments.length; j++) {
        if ((++pairs & 127) === 0) yield;
        const a = segments[i]!,
          b = segments[j]!;
        if (a.line === b.line) continue;
        if (
          Math.max(a.a.x, a.b.x) < Math.min(b.a.x, b.b.x) ||
          Math.max(b.a.x, b.b.x) < Math.min(a.a.x, a.b.x) ||
          Math.max(a.a.y, a.b.y) < Math.min(b.a.y, b.b.y) ||
          Math.max(b.a.y, b.b.y) < Math.min(a.a.y, a.b.y)
        )
          continue;
        const p = segmentCrossing(a.a, a.b, b.a, b.b);
        if (!p) continue;
        const key = `${Math.round(p.x)}/${Math.round(p.y)}`;
        let hit = found.get(key);
        if (!hit) found.set(key, (hit = { ...p, radius: 0, arms: new Set() }));
        hit.radius = Math.max(hit.radius, a.width, b.width);
        for (const q of [a.a, a.b, b.a, b.b]) {
          if (Math.hypot(q.x - p.x, q.y - p.y) < 1) continue;
          hit.arms.add(
            Math.round((Math.atan2(q.y - p.y, q.x - p.x) + Math.PI) / (Math.PI / 16)) % 32,
          );
        }
      }
    this.junctions = [...found.values()].filter((j) => j.arms.size >= 3);
  }

  /**
   * A train standing by on each siding, spur, or yard track (config.ts `TRAIN.standby`): a
   * locomotive and as many coaches as fit, from `margin` m in from the siding's start. A siding
   * belongs to the tile holding its first vertex, so each gets one train, however many tiles'
   * buffers it reaches into.
   */
  private *spawnStandby(rng: () => number): Generator<void, void, void> {
    const { geo, perMeter } = this;
    const { margin, coaches } = TRAIN.standby;
    for (let line = 0; line < geo.kinds.length; line++) {
      yield;
      if (geo.kinds[line] !== LifeLine.siding) continue;
      const x = geo.coords[this.first(line) * 2]!;
      const y = geo.coords[this.first(line) * 2 + 1]!;
      if (!inTile({ x, y })) continue;
      const cars = consist(Math.round(between(rng, coaches)));
      const paint = TRAIN_PAINTS[Math.floor(rng() * TRAIN_PAINTS.length)]!;
      const room = this.along[this.last(line)]! / perMeter - margin;
      let at = margin;
      for (const car of cars) {
        const { length } = VEHICLES[car];
        if (at + length > room) break;
        const p = this.pointAt(line, (at + length / 2) * perMeter);
        // Facing back toward the siding's start, the way it would pull out.
        this.standby.push({ x: p.x, y: p.y, hx: -p.hx, hy: -p.hy, vehicle: car, paint });
        at += length + TRAIN.coupling;
      }
    }
  }

  /**
   * Admit a complete train on a running line, with enough trail for every coach: near its end, or
   * anywhere on it, whichever way it goes, where it `suits`.
   */
  arrive(
    line: number,
    rng: () => number,
    owns?: (m: Mover) => boolean,
    suits?: (m: Mover) => boolean,
  ): boolean {
    if (this.geo.kinds[line] !== LifeLine.rail || this.population >= MAX_TILE_AGENTS) return false;
    const cars = consist(Math.round(between(rng, TRAIN.coaches)));
    const length = trainLength(cars) * this.perMeter;
    if (this.lineLength(line) < length + 10 * this.perMeter) return false;
    const dir = rng() < 0.5 ? 1 : -1;
    const speed = between(rng, [8, 14]) * this.perMeter;
    const paint = TRAIN_PAINTS[Math.floor(rng() * TRAIN_PAINTS.length)]!;
    const places: [number, 1 | -1][] = [5, 15, 30].map((progress) => [progress, dir]);
    if (suits)
      for (const way of [dir, dir === 1 ? -1 : 1] as const)
        for (let at = 60; at < this.lineLength(line) / this.perMeter; at += 40)
          places.push([at, way]);
    // Stay inside the owning tile even when the source line includes a tile buffer. Each attempt
    // starts afresh: a failed one may have turned the train onto another line or reversed it.
    for (const [progress, dir] of places) {
      const m: Mover = {
        kind: 'train',
        line,
        from: dir === 1 ? this.first(line) : this.last(line),
        dir,
        d: 0,
        speed,
        paint,
        lane: 0,
        pause: 0,
        rank: 0,
        x: 0,
        y: 0,
        hx: 1,
        hy: 0,
        train: newTrain(cars),
      };
      this.advance(m, progress * this.perMeter, false);
      this.moveTrain(m, length);
      if (
        inTile(m) &&
        (!owns || owns(m)) &&
        !m.train!.edge &&
        trainCars(this, m).length === cars.length &&
        (!suits || suits(m))
      ) {
        this.movers.push(m);
        return true;
      }
    }
    return false;
  }

  private *spawnFlocks(): Generator<void, void, void> {
    const { rng, geo } = this;
    const roosts = geo.roosts.length / 2;
    const perches = geo.perches.length / 2;
    const flocks = Math.min(BIRDS.flocksPerTile, roosts + perches);
    for (let f = 0; f < flocks; f++) {
      yield;
      // A tile with only trees starts its flocks in them.
      const inTree = roosts === 0;
      const roost = inTree ? 0 : Math.floor(rng() * roosts);
      const perch = inTree ? Math.floor(rng() * perches) : -1;
      const home = inTree ? geo.perches : geo.roosts;
      const at = inTree ? perch : roost;
      // The species that gather over its home.
      const habitat = inTree ? Habitat.trees : ((geo.roostHabitats[roost] ?? 0) as Habitat);
      const species = pickSpecies(habitat, this.birdRng);
      const spec = BIRD_SPECIES[species];
      const size = Math.round(between(rng, spec.flockSize));
      const birds: Bird[] = [];
      for (let b = 0; b < size; b++) {
        const angle = rng() * 2 * Math.PI;
        const spread = between(rng, spec.spread) * this.perMeter;
        birds.push({ ox: Math.cos(angle) * spread, oy: Math.sin(angle) * spread, phase: rng() });
      }
      this.flocks.push({
        species,
        x: home[at * 2]!,
        y: home[at * 2 + 1]!,
        hx: 0,
        hy: -1,
        roost,
        perch,
        perched: inTree,
        landing: false,
        landed: false,
        feeding: false,
        bout: 0,
        lx: NaN,
        ly: NaN,
        home: -1,
        landingAttempted: false,
        landingBlend: 0,
        scatter: 0,
        angle: rng() * 2 * Math.PI,
        radius: between(rng, spec.orbit) * this.perMeter,
        stay: between(rng, BIRDS.stay),
        rank: rng(),
        birds,
      });
    }
    // By night, bats: a few flocks over the tile's roosts (the trees and water they favor), on
    // their own stream.
    if (roosts === 0) return;
    const brng = this.birdRng;
    const bats = Math.floor(brng() * 3);
    const spec = BIRD_SPECIES.bat;
    for (let f = 0; f < bats; f++) {
      const roost = this.pickRoost('bat', brng);
      const birds: Bird[] = [];
      const size = Math.round(between(brng, spec.flockSize));
      for (let b = 0; b < size; b++) {
        const angle = brng() * 2 * Math.PI;
        const spread = between(brng, spec.spread) * this.perMeter;
        birds.push({ ox: Math.cos(angle) * spread, oy: Math.sin(angle) * spread, phase: brng() });
      }
      this.flocks.push({
        species: 'bat',
        x: geo.roosts[roost * 2]!,
        y: geo.roosts[roost * 2 + 1]!,
        hx: 0,
        hy: -1,
        roost,
        perch: -1,
        perched: false,
        landing: false,
        landed: false,
        feeding: false,
        bout: 0,
        lx: NaN,
        ly: NaN,
        home: -1,
        landingAttempted: false,
        landingBlend: 0,
        scatter: 0,
        angle: brng() * 2 * Math.PI,
        radius: between(brng, spec.orbit) * this.perMeter,
        stay: between(brng, BIRDS.stay),
        rank: brng(),
        birds,
      });
    }
  }

  /** Room before a one-way endpoint with no legal continuation, including the front bumper. */
  private oneWayEndRoom(m: Mover, junctions = true): number | undefined {
    if (m.kind !== 'vehicle' || !this.geo.oneway?.[m.line]) return;
    return this.endpointRoom(m, undefined, junctions);
  }

  private endpointRoom(m: Mover, remaining?: number, junctions = true): number | undefined {
    if (this.crossesSeamLine(m)) return;
    const end = m.dir === 1 ? this.last(m.line) : this.first(m.line);
    if (junctions ? this.hasExit(m, end) : this.populationContinuation(m, end) !== undefined)
      return;
    const length = m.vehicle ? VEHICLES[m.vehicle].length : 0;
    const distance = remaining ?? m.dir * (this.along[end]! - this.along[m.from]!) - m.d;
    return Math.max(0, distance - frontClearance(length) * this.perMeter);
  }

  /** Whether one goes along beside the others: past a queue, or not in the lane by the curb. */
  private besideOthers(m: Mover): boolean {
    if (m.kind !== 'vehicle' || !m.vehicle) return false;
    if (m.maneuver) return m.maneuver.corridor !== undefined;
    if (VEHICLES[m.vehicle].curb) return false;
    const { count } = this.directionalLanes(m.line);
    return count > 1 && laneIndex(m.chosenLane ?? m.lane, count) < count - 1;
  }
  /**
   * How far a rider beside a queue may go, tile units, before it is in the way of a vehicle
   * turning round at a dead end; no limit for anyone else, or where the road goes on.
   */
  private deadEndRoom(m: Mover): number {
    if (!this.besideOthers(m)) return Infinity;
    const room = this.endpointRoom(m);
    return room === undefined
      ? Infinity
      : Math.max(0, room - (LONGEST_ROAD_VEHICLE_M / 2) * this.perMeter);
  }

  /** A legal continuation on the original population line, without changing a cursor or RNG. */
  private populationContinuation(m: Mover, end: number): number | undefined {
    const group = this.geo.spawnGroups?.[m.line];
    const line = m.line + m.dir;
    if (group === undefined || this.geo.spawnGroups?.[line] !== group) return;
    const vertex = m.dir === 1 ? this.first(line) : this.last(line);
    if (this.endKey(end) !== this.endKey(vertex)) return;
    const code = line * 2 + (m.dir === 1 ? 0 : 1);
    if (this.exitOptions(m, end).includes(code)) return code;
  }

  /** Initial settlement follows the original line without choosing a random junction exit. */
  private continuePopulation(m: Mover): boolean {
    const code = this.populationContinuation(m, m.from);
    if (code === undefined) return false;
    const line = code >> 1;
    const vertex = code & 1 ? this.last(line) : this.first(line);
    m.line = line;
    m.from = vertex;
    m.next = undefined;
    if (m.routing) m.routing = { ...m.routing, plan: undefined };
    return true;
  }

  /** Read the committed next exit, or the only legal exit, without advancing a random stream. */
  seamExit(m: Mover, line: number, dir: 1 | -1, consumed?: number): number | undefined {
    const end = dir === 1 ? this.last(line) : this.first(line);
    const current = line === m.line && dir === m.dir && (consumed === undefined || consumed === 0);

    const route = m.junctionRoute?.exits;
    const enteredAt = route?.indexOf(line * 2 + (dir === 1 ? 0 : 1)) ?? -1;
    const routeIndex = consumed ?? (current ? 0 : enteredAt >= 0 ? enteredAt + 1 : -1);
    const reserved = routeIndex >= 0 ? route?.[routeIndex] : undefined;
    const plan = m.routing?.plan;
    const planned =
      current && plan?.line === line && plan.dir === dir && plan.vertex === end
        ? plan.exit
        : undefined;
    const remembered = current ? m.next : undefined;
    const options = this.seamExitOptions;
    this.writeExitOptions(m.kind, line, dir, end, options);
    return (
      this.committedExit(options, reserved, planned, remembered) ??
      (options.length === 1 ? options[0] : undefined)
    );
  }

  /** An accepted boundary belongs to its actual routing piece, rather than earlier junctions. */
  private crossesSeamLine(m: Mover): boolean {
    const seam = this.seamLimits?.get(m);
    return (
      !!seam?.crossing &&
      (!seam.boundary || (seam.boundary.line === m.line && seam.boundary.dir === m.dir))
    );
  }

  /** Move along legal lines; one-way dead ends hold instead of reversing. */
  private advance(
    m: Mover,
    distance: number,
    junctions = true,
    enteredExits?: Map<number, number>,
  ) {
    const { coords } = this.geo;
    let left = distance;
    let moved = 0;
    // Bounded, so zero-length segments can't loop forever.
    for (let guard = 0; guard < 256 && left > 0; guard++) {
      // Also protects initial placement, oversized steps, and collision retries. Re-evaluate
      // after each junction in case this step enters a one-way line ending at a dead end.
      const room =
        m.kind === 'vehicle' && this.geo.oneway?.[m.line]
          ? this.oneWayEndRoom(m, junctions)
          : undefined;
      if (room !== undefined) left = Math.min(left, room);
      if (left <= 0) break;
      const to = m.from + m.dir;
      const length = this.segment(m.from, to);
      if (junctions && this.crossingWaits.records.length && isWalker(m.kind) && length > 0) {
        const hx = (coords[to * 2]! - coords[m.from * 2]!) / length;
        const hy = (coords[to * 2 + 1]! - coords[m.from * 2 + 1]!) / length;
        const cursor = this.crossingCursor;
        cursor.x = coords[m.from * 2]! + hx * m.d;
        cursor.y = coords[m.from * 2 + 1]! + hy * m.d;
        cursor.hx = hx;
        cursor.hy = hy;
        this.crossingTarget.x = coords[to * 2]!;
        this.crossingTarget.y = coords[to * 2 + 1]!;
        const cap = this.crossingWaits.limit(
          m,
          this.crossingTarget,
          Math.min(left, length - m.d),
          this.crossingClock,
          this.crossingMinimum,
          cursor,
        );
        if (cap < Math.min(left, length - m.d)) left = cap;
      }
      const traveled = Math.min(left, Math.max(0, length - m.d));
      moved += traveled;
      if (m.routing?.signal && traveled > 0) {
        const remaining = m.routing.signal.remaining - traveled / this.perMeter;
        m.routing = {
          ...m.routing,
          signal: remaining > 0 ? { ...m.routing.signal, remaining } : undefined,
        };
      }
      if (m.d + left < length) {
        m.d += left;
        break;
      }
      const walking = isWalker(m.kind);
      const past = walking ? Math.max(0, m.d - length) : 0;
      left -= walking ? traveled : length - m.d;
      if (walking && length > 0) {
        m.hx = (coords[to * 2]! - coords[m.from * 2]!) / length;
        m.hy = (coords[to * 2 + 1]! - coords[m.from * 2 + 1]!) / length;
      }
      m.d = 0;
      m.from = to;
      const wasLine = m.line,
        wasDir = m.dir;
      const atEnd = m.dir === 1 ? to === this.last(m.line) : to === this.first(m.line);
      if (atEnd) {
        // The clipped line end is a geographic seam, not a route choice.
        if (this.crossesSeamLine(m)) {
          m.from -= m.dir;
          m.d = length + past;
          break;
        }
        if (junctions) {
          this.turn(m);
          if (enteredExits && m.kind === 'vehicle') this.prepareTurn(m, undefined, enteredExits);
        } else if (!this.continuePopulation(m)) {
          if (m.kind === 'vehicle' && this.geo.oneway?.[m.line]) {
            m.from -= m.dir;
            m.d = length;
            break;
          }
          m.dir = m.dir === 1 ? -1 : 1;
        }
        // A train at the end of the track stops there (`step` turns it round).
        if (m.train?.reverse || m.train?.edge) break;
      }
      if (walking && junctions)
        this.roundCorner(m, past, m.line === wasLine && m.dir !== wasDir, left);
    }
    const to = m.from + m.dir;
    const length = this.segment(m.from, to);
    const ax = coords[m.from * 2]!;
    const ay = coords[m.from * 2 + 1]!;
    if (length > 0) {
      m.hx = (coords[to * 2]! - ax) / length;
      m.hy = (coords[to * 2 + 1]! - ay) / length;
    }
    m.x = ax + m.hx * m.d;
    m.y = ay + m.hy * m.d;
    return moved;
  }

  readonly deadEnds = new DeadEnds(this);
  /** Whether a vehicle that isn't sent there would never get out of the street that it drives along. */
  trapped(m: Mover): boolean {
    if (m.kind !== 'vehicle' || !m.vehicle || m.emergency || m.service || onCall(m)) return false;
    const code = m.line * 2 + (m.dir === 1 ? 0 : 1);
    return this.deadEnds.traps(m.vehicle, code) || this.deadEnds.walledIn(m.vehicle, code);
  }

  /** A vehicle by itself at the end of the street that `code` leads into, with nothing to steer round. */
  private arriving(vehicle: CraftType, code: number, lane = 0.5): Mover {
    const line = code >> 1,
      dir = code & 1 ? -1 : 1,
      from = (dir === 1 ? this.last(line) : this.first(line)) - dir;
    const m: Mover = {
      ...{ kind: 'vehicle', vehicle, line, from, dir, d: this.segment(from, from + dir) },
      ...{ x: 0, y: 0, hx: 0, hy: 0, speed: 0, paint: 0, lane, pause: 0, rank: 0 },
    };
    this.advance(m, 0, false);
    return m;
  }

  /**
   * The exit that a vehicle chooses among some, unless it doesn't get round the corner to that one, or
   * out of the street behind it again. Then it chooses among those where it does.
   */
  private leading(
    m: Mover,
    exits: readonly number[],
    choose: (from: readonly number[]) => number,
  ): number {
    const exit = choose(exits),
      code = m.line * 2 + (m.dir === 1 ? 0 : 1),
      leadsOn = (to: number) =>
        this.getsRound(m.vehicle!, code, to) && !this.deadEnds.walledIn(m.vehicle!, to);
    // Only its own choice is tried at first, as that takes a while.
    if (exits.length < 2 || leadsOn(exit)) return exit;
    const wide = exits.filter(leadsOn);
    return wide.length ? choose(wide) : exit;
  }

  /**
   * Whether a vehicle gets from one street into another, and some way down that, without touching a
   * wall, whichever lane it is in.
   */
  getsRound(vehicle: CraftType, code: number, exit: number): boolean {
    if (!this.laneTerrain) return true;
    const key = `${vehicle}/${code}/${exit}`;
    let round = this.rounds.get(key);
    if (round !== undefined) return round;
    this.roundsLeft--;
    const { before, past, step } = WAY_ROUND,
      { perMeter: pm } = this,
      { count } = this.directionalLanes(code >> 1);
    round = true;
    for (let lane = 0; lane < count && round; lane++) {
      const m = this.arriving(vehicle, code, (lane + 0.5) / count),
        back = Math.min(before, m.d / pm);
      const { line, dir, vertex } = this.directedExit(exit, m.from + m.dir),
        end = dir === 1 ? this.last(line) : this.first(line),
        // As far as the next corner at most: which way it goes there is not known.
        on = Math.min(past, Math.abs(this.along[end]! - this.along[vertex]!) / pm - step);
      m.d -= back * pm;
      m.next = exit;
      this.advance(m, 0, false);
      round = !this.hitches(m, Math.max(0, back + on), step, false);
    }
    this.rounds.set(key, round);
    return round;
  }

  /** Whether a vehicle has the room to turn round at the end of a street, or a little before it. */
  turnsRound(vehicle: CraftType, code: number): boolean {
    const terrain = this.laneTerrain;
    if (!terrain) return true;
    const { length, width } = VEHICLES[vehicle],
      pm = this.perMeter;
    return [0, ...RECOVERY.retreats].some((back) => {
      const m = this.arriving(vehicle, code);
      if (back * pm > m.d) return false;
      m.d -= back * pm;
      this.advance(m, 0, false);
      const a = this.pose(m);
      this.turnRound(m);
      const b = this.pose(m),
        heading = Math.atan2(a.hy, a.hx);
      for (let i = 0; i <= 16; i++) {
        const t = i / 16,
          at = heading + Math.PI * t;
        const [x, y] = [(a.x + (b.x - a.x) * t) / pm, (a.y + (b.y - a.y) * t) / pm];
        if (terrain.hits({ x, y, hx: Math.cos(at), hy: Math.sin(at), length, width })) return false;
      }
      return true;
    });
  }

  /**
   * The exits a vehicle chooses from: a long one leaves dead ends alone, a light one deep water, and
   * many a one a street that is blocked.
   */
  private openExits(
    m: Mover,
    vertex: number,
    options: readonly number[] = this.exitOptions(m, vertex),
  ): readonly number[] {
    const through =
      options.length > 1
        ? options.filter((code) => !this.deadEnds.traps(m.vehicle!, code))
        : options;
    const some = this.secondThoughts.open(m, through.length ? through : options);
    const dry = this.wading?.open(m, some, vertex) ?? some;
    return this.detours?.open(m, dry) ?? dry;
  }
  /** A street that has filled up since a light vehicle chose it, with water or with a queue, is no longer its choice. */
  private replan(m: Mover) {
    const exit = m.routing?.plan?.exit ?? m.next;
    if (exit === undefined || exit < 0 || m.junctionRoute?.key || onCall(m)) return;
    const vertex = m.dir === 1 ? this.last(m.line) : this.first(m.line);
    if (this.junctionTable?.granted(m)) return;
    const options = this.exitOptions(m, vertex);
    if (!this.wading?.shut(m, exit, vertex) && !this.detours?.shut(m, exit, options)) return;
    if (this.openExits(m, vertex, options).includes(exit)) return;
    this.forgetWay(m);
  }
  private readonly secondThoughts = new SecondThoughts(this);
  /** Has a vehicle choose anew where it goes at the end of its street. */
  private forgetWay(m: Mover) {
    m.next = undefined;
    m.junctionRoute = undefined;
    if (m.routing?.plan)
      m.routing = { ...m.routing, plan: undefined, signal: undefined, indicating: false };
  }

  exitOptions(m: Pick<Mover, 'kind' | 'line' | 'dir'>, vertex: number): number[] {
    const options: number[] = [];
    this.writeExitOptions(m.kind, m.line, m.dir, vertex, options);
    return options;
  }
  /** Owned routing arrays and scratch-only previews use the same future-cursor policy. */
  private writeExitOptions(
    kind: Mover['kind'],
    line: number,
    dir: 1 | -1,
    vertex: number,
    out: number[],
  ): void {
    out.length = 0;
    const arrived = line * 2 + (dir === 1 ? 1 : 0);
    if (kind === 'vehicle') {
      for (const arm of this.roadVertices.get(this.endKey(vertex)) ?? [])
        if (this.legalExit(kind, arm.code, arrived)) out.push(arm.code);
    } else
      for (const code of this.ends.get(this.endKey(vertex)) ?? [])
        if (this.legalExit(kind, code, arrived)) out.push(code);
    if (kind !== 'vehicle' || out.length < 2) return;
    // A vehicle doesn't double back sharper than a corner can curve (`FILLET.maxAngle`), which
    // would spin it on the spot, unless that is the only way on.
    const headings = this.exitHeading;
    this.writeEndHeading(arrived, headings, 0, vertex);
    const limit = Math.cos((FILLET.maxAngle * Math.PI) / 180);
    let turnable = 0;
    for (const code of out) {
      this.writeEndHeading(code, headings, 2, vertex);
      if (-headings[0]! * headings[2]! - headings[1]! * headings[3]! >= limit)
        out[turnable++] = code;
    }
    if (turnable) out.length = turnable;
  }
  private legalExit(kind: Mover['kind'], code: number, arrived: number): boolean {
    return (
      code !== arrived &&
      usableLines[kind].includes(this.geo.kinds[code >> 1]! as LifeLine) &&
      !(
        kind === 'vehicle' &&
        this.geo.oneway?.[code >> 1] &&
        this.geo.oneway[code >> 1] !== (code & 1 ? -1 : 1)
      )
    );
  }
  private vehicleExitDraw(m: Mover, vertex: number): number {
    const arrived = m.line * 2 + (m.dir === 1 ? 1 : 0);
    const legacy = this.ends.get(this.endKey(vertex)) ?? [];
    if (legacy.some((code) => this.legalExit(m.kind, code, arrived))) return this.routeRng();
    return hashString(`${this.routingSeed}/${m.rank}/${m.line}/${m.dir}`) / 0x1_0000_0000;
  }

  private hasExit(m: Pick<Mover, 'kind' | 'line' | 'dir'>, vertex: number): boolean {
    const arrived = m.line * 2 + (m.dir === 1 ? 1 : 0);
    if (m.kind === 'vehicle') {
      for (const arm of this.roadVertices.get(this.endKey(vertex)) ?? [])
        if (this.legalExit(m.kind, arm.code, arrived)) return true;
    } else
      for (const code of this.ends.get(this.endKey(vertex)) ?? [])
        if (this.legalExit(m.kind, code, arrived)) return true;

    return false;
  }

  /** Vertex-only callers share the directed reference without allocating a plan. */
  private directedVertex(code: number, shared?: number): number {
    if (shared !== undefined) {
      const arms = this.roadVertices.get(this.endKey(shared));
      if (arms) for (const arm of arms) if (arm.code === code) return arm.vertex;
    }
    return code & 1 ? this.last(code >> 1) : this.first(code >> 1);
  }

  /** Resolve the same directed reference for planning, curves, following and entry. */
  directedExit(code: number, shared?: number) {
    const line = code >> 1,
      dir: 1 | -1 = code & 1 ? -1 : 1,
      entry = this.directedVertex(code, shared);
    return { line, dir, vertex: entry, along: this.along[entry]! };
  }

  private newRouting(index: number): VehicleRouting {
    return { seed: hashString(`${this.routingSeed}/turns/${index}`), turns: 0 };
  }

  /** Heading from a line end into that line, skipping repeated endpoint coordinates. */
  endHeading(code: number, shared?: number): readonly [number, number] {
    const result: [number, number] = [0, 0];
    this.writeEndHeading(code, result, 0, shared);
    return result;
  }
  private writeEndHeading(
    code: number,
    result: number[] | Float64Array,
    offset = 0,
    shared?: number,
  ): void {
    const line = code >> 1;
    const dir = (code & 1) === 0 ? 1 : -1;
    const end = this.directedVertex(code, shared);
    const opposite = dir === 1 ? this.last(line) : this.first(line);
    for (let v = end + dir; dir === 1 ? v <= opposite : v >= opposite; v += dir) {
      const dx = this.geo.coords[v * 2]! - this.geo.coords[end * 2]!;
      const dy = this.geo.coords[v * 2 + 1]! - this.geo.coords[end * 2 + 1]!;
      const length = Math.hypot(dx, dy);
      if (length > 0) {
        result[offset] = dx / length;
        result[offset + 1] = dy / length;
        return;
      }
    }
    result[offset] = result[offset + 1] = 0;
  }

  private plannedExit(
    m: Mover,
    vertex: number,
    options: readonly number[],
    /** Where it means to go, whichever lane it is in. */
    intended = false,
  ): VehicleTurnPlan | undefined {
    if (!options.length || !m.routing) return;
    const pick = hashString(`${m.routing.seed}/${m.routing.turns}/${this.endKey(vertex)}`);
    const routed =
      m.emergency?.target &&
      this.emergencyRouter?.scoreExits(
        tileToLngLat(this.tile, {
          x: this.geo.coords[vertex * 2]!,
          y: this.geo.coords[vertex * 2 + 1]!,
        }),
        options,
        (code) => this.endHeading(code, vertex),
        m.emergency.target,
      );
    const { route, turns } = m.routing,
      called = route?.exits[turns - route.from],
      open = this.openExits(m, vertex, options);
    const arrived = m.line * 2 + (m.dir === 1 ? 1 : 0);
    const back = this.endHeading(arrived, vertex);
    const reserved = m.junctionRoute?.exits[0],
      committed = reserved !== undefined && options.includes(reserved);
    const { count, width } = this.directionalLanes(m.line);
    const choose = (from: readonly number[]) => {
      const exit = from[Math.floor((pick / 0x1_0000_0000) * from.length)]!;
      if (count < 2 || from.length < 2 || intended) return exit;
      const lane = laneIndex(m.chosenLane ?? m.lane, count);
      const crosses = (code: number) => {
        const side = turnSide([-back[0], -back[1]], this.endHeading(code, vertex));
        return side === 'left' ? lane : side === 'right' ? count - 1 - lane : 0;
      };
      // Whoever has no road left to get into the lane for its turn goes on straight, or the way it
      // can.
      const left = (m.dir * (this.along[vertex]! - this.along[m.from]!) - m.d) / this.perMeter;
      const limits = steerLimits(m.vehicle, m.speed / this.perMeter);
      return left - LANE.clear < crosses(exit) * steerLength(width, 0, limits)
        ? from.reduce((best, code) => (crosses(code) < crosses(best) ? code : best), exit)
        : exit;
    };
    const exit = committed
      ? reserved
      : routed
        ? routed.option
        : called !== undefined && options.includes(called)
          ? called
          : this.leading(m, open, choose);
    const outward = [arrived, ...options].map((code) => this.endHeading(code, vertex));
    const arms = new Set(
      outward
        .filter(([x, y]) => x !== 0 || y !== 0)
        .map(([x, y]) => Math.round((Math.atan2(y, x) + Math.PI) / (Math.PI / 16)) % 32),
    );
    const radius = Math.max(
      ...[arrived, ...options].map(
        (code) => (this.geo.widths[code >> 1] || DEFAULT_ROAD_WIDTH_M) / 2,
      ),
    );
    return {
      line: m.line,
      dir: m.dir,
      vertex,
      exit,
      target: this.directedExit(exit, vertex),
      radius,
      side:
        arms.size >= 3 ? turnSide([-back[0], -back[1]], this.endHeading(exit, vertex)) : undefined,
    };
  }

  /** Plan before speed restrictions, so waiting traffic keeps its original intention. */
  private prepareTurn(m: Mover, index?: number, enteredExits?: Map<number, number>) {
    if (!m.vehicle) return;
    if (!this.curvable[m.line]) {
      if (hasTurnSignals(m.vehicle) && index !== undefined) m.routing ??= this.newRouting(index);
      return;
    }
    const vertex = m.dir === 1 ? this.last(m.line) : this.first(m.line);
    const progress = this.along[m.from]! + m.dir * m.d;
    const remaining = m.dir * (this.along[vertex]! - progress);
    const brake = kinematicsOf(m.vehicle).brake * this.perMeter;
    const reach = Math.max(
      FILLET.lookaheadM * this.perMeter,
      (m.v ?? m.speed) ** 2 / (2 * brake) + FILLET.maxM * this.perMeter,
    );
    if (!hasTurnSignals(m.vehicle)) {
      if (remaining <= reach && m.next === undefined) {
        const options = this.openExits(m, vertex);
        const key = m.line * 2 + (m.dir === 1 ? 1 : 0);
        const drawn = () => {
          const share = this.vehicleExitDraw(m, vertex);
          return this.leading(m, options, (from) => from[Math.floor(share * from.length)]!);
        };
        m.next = enteredExits?.get(key) ?? (options.length ? drawn() : -1);
        enteredExits?.set(key, m.next);
      }
      return;
    }
    if (!m.routing) {
      if (index === undefined) return;
      m.routing = this.newRouting(index);
    }
    const plan = m.routing.plan;
    if (plan && (plan.line !== m.line || plan.dir !== m.dir))
      m.routing = { ...m.routing, plan: undefined, signal: undefined, indicating: false };
    const lead = Math.max(
      TURN_SIGNAL.leadMeters * this.perMeter,
      TURN_SIGNAL.leadSeconds * m.speed,
    );
    if (
      !m.routing.plan &&
      remaining <= Math.max(reach, lead) &&
      // Whoever is not at the corner yet waits until the ones before it have tried theirs.
      (this.roundsLeft > 0 || remaining <= WAY_ROUND.before * this.perMeter)
    )
      m.routing = { ...m.routing, plan: this.plannedExit(m, vertex, this.exitOptions(m, vertex)) };
    if (remaining <= lead && !m.routing.indicating) m.routing = { ...m.routing, indicating: true };
  }

  /**
   * Has a vehicle settle, along with its next exit, the ones after it that it has no room to stop
   * before: whoever goes into the first of two junctions a few meters apart has to know its way out
   * of the second.
   */
  private prepareChain(m: Mover) {
    if (m.kind !== 'vehicle' || m.junctionRoute?.key || this.junctionIndex.linkedOn(m.line)) return;
    const first = m.junctionRoute?.exits[0] ?? m.routing?.plan?.exit ?? m.next;
    if (first === undefined || first < 0) return;
    const room = (VEHICLES[m.vehicle!].length + JUNCTION.chain) * this.perMeter;
    let shared = m.dir === 1 ? this.last(m.line) : this.first(m.line),
      left = room,
      exits: number[] | undefined;
    const known = m.junctionRoute?.exits ?? [first];
    for (let i = 0; i < JUNCTION.chained; i++) {
      const code = exits?.[i] ?? known[i]!,
        { line, dir, vertex } = this.directedExit(code, shared);
      shared = dir === 1 ? this.last(line) : this.first(line);
      left -= dir * (this.along[shared]! - this.along[vertex]!);
      // From here on it can stop and choose again.
      if (left <= 0 || this.junctionIndex.linkedOn(line)) break;
      if (known[i + 1] !== undefined) continue;
      const next = this.futureExit(m, i + 1, { line, dir, vertex }, shared);
      if (!next || (exits ?? known).includes(next.exit)) break;
      (exits ??= [...known]).push(next.exit);
      // The room starts anew behind a junction.
      if (next.choice) left = room;
    }
    if (exits) m.junctionRoute = { key: '', exits };
  }
  /** Where a vehicle will go at the end of a line that it comes to after `turns` more turns. */
  private futureExit(
    m: Mover,
    turns: number,
    { line, dir, vertex: from }: { line: number; dir: 1 | -1; vertex: number },
    vertex: number,
  ) {
    const future: Mover = {
      ...m,
      line,
      dir,
      from,
      d: 0,
      next: undefined,
      junctionRoute: undefined,
      routing: m.routing && { ...m.routing, turns: m.routing.turns + turns, plan: undefined },
    };
    const options = this.exitOptions(future, vertex);
    if (options.length < 2)
      return options.length ? { exit: options[0]!, choice: false } : undefined;
    const draw = hashString(`${this.routingSeed}/${m.rank}/${line}/${dir}`) / 0x1_0000_0000;
    return {
      exit:
        this.plannedExit(future, vertex, options)?.exit ??
        options[Math.floor(draw * options.length)]!,
      choice: true,
    };
  }

  private prepareSignalRoute(m: Mover) {
    if (!this.junctionIndex.hasLinked || m.kind !== 'vehicle' || m.junctionRoute?.key) return;
    const movement = this.junctionIndex.movement(m, JUNCTION.linkedLookaheadM * this.perMeter);
    if (!movement?.junction.linked || movement.ahead < 0) return;
    const end = m.dir === 1 ? this.last(m.line) : this.first(m.line);
    const options = this.exitOptions(m, end);
    if (hasTurnSignals(m.vehicle) && m.routing && !m.routing.plan)
      m.routing = { ...m.routing, plan: this.plannedExit(m, end, options) };
    let code = m.routing?.plan?.exit ?? m.next;
    if (code === undefined && options.length) {
      const open = this.openExits(m, end, options);
      code =
        open[
          Math.floor(
            (hashString(`${this.routingSeed}/${m.rank}/${m.line}/${m.dir}`) / 0x1_0000_0000) *
              open.length,
          )
        ];
      m.next = code;
    }
    if (code === undefined || code < 0) return;
    const exits: number[] = [];
    const future = { ...m };
    for (let step = 0; step < 16; step++) {
      if (exits.includes(code)) return; // Do not reserve a route trapped inside the zone.
      exits.push(code);
      const line: number = code >> 1,
        dir: 1 | -1 = code & 1 ? -1 : 1;
      if (
        movement.junction.arms.some((a) => a.line === line && a.out === dir && a.outbound !== false)
      ) {
        m.junctionRoute = { key: movement.key, exits };
        return;
      }
      future.line = line;
      future.dir = dir;
      const vertex: number = dir === 1 ? this.last(line) : this.first(line);
      future.from = vertex;
      if (future.routing) future.routing = { ...future.routing, turns: future.routing.turns + 1 };
      const next = this.exitOptions(future, vertex);
      if (!next.length) return;
      code =
        this.plannedExit(future, vertex, next)?.exit ??
        next[
          Math.floor(
            (hashString(`${this.routingSeed}/${future.rank}/${line}/${dir}`) / 0x1_0000_0000) *
              next.length,
          )
        ]!;
    }
  }

  /** At a line's end: consume a remembered exit, else keep the existing non-motor routing. */
  private turn(m: Mover) {
    const vertex = m.from;
    if (m.vehicle) m.came = m.line * 2 + (m.dir === 1 ? 1 : 0);
    const options = this.exitOptions(m, m.from);
    if (!options.length && m.kind === 'vehicle' && this.geo.oneway?.[m.line]) {
      // Defensive terminal clamp: keep a valid incoming cursor, never point against flow.
      // Normal movement brakes before this endpoint through oneWayEndRoom.
      m.from -= m.dir;
      m.d = this.segment(m.from, m.from + m.dir);
      m.next = undefined;
      return;
    }
    const motor = m.kind === 'vehicle' && hasTurnSignals(m.vehicle);
    const planned = m.routing?.plan;
    const plan = motor
      ? planned &&
        planned.line === m.line &&
        planned.dir === m.dir &&
        planned.vertex === m.from &&
        options.includes(planned.exit)
        ? planned
        : this.plannedExit(m, m.from, options)
      : undefined;
    if (motor && m.routing)
      m.routing = {
        ...m.routing,
        turns: m.routing.turns + 1,
        plan: undefined,
        indicating: false,
        signal: plan?.side
          ? {
              side: plan.side,
              remaining: plan.radius + VEHICLES[m.vehicle!].length / 2 + TURN_SIGNAL.gap,
            }
          : undefined,
      };
    if (options.length === 0) {
      m.next = undefined;
      this.beginTurn(m);
      if (m.home) markTurn(m);
      m.dir = m.dir === 1 ? -1 : 1;
      if (m.train) {
        // A real end of the track: it waits, then heads back. Past the tile's edge, the track
        // only ends where the tile's copy of it was cut: it runs on in the next tile.
        const { coords } = this.geo;
        const x = coords[m.from * 2]!;
        const y = coords[m.from * 2 + 1]!;
        if (x >= 0 && x < EXTENT && y >= 0 && y < EXTENT) {
          m.train.reverse = true;
          m.pause = between(this.rng, TRAIN.dwell);
        } else {
          m.train.edge = true;
        }
      }
      return;
    }
    const drawn = () => {
      const open = this.openExits(m, vertex, options);
      return open[Math.floor(this.vehicleExitDraw(m, vertex) * open.length)]!;
    };
    const code =
      this.committedExit(
        options,
        m.junctionRoute?.exits[0],
        plan?.exit,
        m.vehicle ? m.next : undefined,
      ) ??
      this.pointerExit(m, options, vertex) ??
      (m.train
        ? this.straightest(m, options)
        : m.vehicle
          ? drawn()
          : this.walkerExit(
              m,
              options,
              vertex,
              m.kind === 'cat'
                ? this.catRng()
                : m.kind === 'dog'
                  ? this.dogRng()
                  : m.kind === 'person'
                    ? this.walkerRng()
                    : this.rng(),
            ));
    m.next = undefined;
    if (m.junctionRoute)
      m.junctionRoute =
        m.junctionRoute.exits.length > 1
          ? { ...m.junctionRoute, exits: m.junctionRoute.exits.slice(1) }
          : undefined;
    const target = this.directedExit(code, vertex);
    m.entered = m.vehicle && this.arrival(m, m.line, m.dir, code).entered;
    if (m.kind === 'vehicle') this.takeLane(m, target.line);
    m.line = target.line;
    m.from = target.vertex;
    m.dir = target.dir;
  }

  /** What a vehicle that leaves `line` at its end for `exit` will know of it, for its corner there. */
  arrival(m: Mover, line: number, dir: 1 | -1, exit: number): Arrival {
    const end = dir === 1 ? this.last(line) : this.first(line),
      { coords } = this.geo;
    const { line: out, vertex } = this.directedExit(exit, end);
    const within = m.kind === 'vehicle' && vertex !== this.first(out) && vertex !== this.last(out);
    const lane = this.laneOf(m, line);
    return {
      came: line * 2 + (dir === 1 ? 1 : 0),
      chosenLane: m.kind === 'vehicle' ? this.laneOf(m, out) : m.chosenLane,
      laneBefore: m.kind === 'vehicle' ? lane : undefined,
      entered: within
        ? {
            vertex,
            x: coords[(end - dir) * 2]!,
            y: coords[(end - dir) * 2 + 1]!,
            offset: this.mergeLane(m, line),
          }
        : undefined,
    };
  }

  /** Reservations, valid plans and remembered exits share the same legal priority. */
  private committedExit(
    options: readonly number[],
    reserved: number | undefined,
    planned: number | undefined,
    remembered: number | undefined,
  ): number | undefined {
    if (reserved !== undefined && options.includes(reserved)) return reserved;
    if (planned !== undefined && options.includes(planned)) return planned;
    if (remembered !== undefined && options.includes(remembered)) return remembered;
  }

  /**
   * One draw (0–1) picks a walker's way on, mostly roughly straight ahead (life/walking.ts), and
   * for an animal far out, homeward (life/pet-habits.ts).
   */
  private walkerExit(m: Mover, options: readonly number[], vertex: number, draw: number): number {
    if (options.length === 1) return options[0]!;
    const headings = this.exitHeading;
    this.writeEndHeading(m.line * 2 + (m.dir === 1 ? 1 : 0), headings, 0, vertex);
    const weight = (code: number) => {
      this.writeEndHeading(code, headings, 2, vertex);
      return (
        exitWeight(-headings[0]! * headings[2]! - headings[1]! * headings[3]!) *
        homeward(m, headings[2]!, headings[3]!, this.perMeter)
      );
    };
    let left = 0;
    for (const code of options) left += weight(code);
    left *= draw;
    for (const code of options) if ((left -= weight(code)) < 0) return code;
    return options[options.length - 1]!;
  }

  /** Of the line ends meeting at a mover's vertex, the one carrying on straightest. */
  private straightest(m: Mover, options: readonly number[]): number {
    const { coords } = this.geo;
    const back = m.from - m.dir;
    const inX = coords[m.from * 2]! - coords[back * 2]!;
    const inY = coords[m.from * 2 + 1]! - coords[back * 2 + 1]!;
    let best = options[0]!;
    let bestScore = -Infinity;
    for (const code of options) {
      const line = code >> 1;
      const fromStart = (code & 1) === 0;
      const a = fromStart ? this.first(line) : this.last(line);
      const b = fromStart ? a + 1 : a - 1;
      const outX = coords[b * 2]! - coords[a * 2]!;
      const outY = coords[b * 2 + 1]! - coords[a * 2 + 1]!;
      const norm = Math.hypot(inX, inY) * Math.hypot(outX, outY) || 1;
      const score = (inX * outX + inY * outY) / norm;
      if (score > bestScore) {
        bestScore = score;
        best = code;
      }
    }
    return best;
  }

  /** Move a train on `distance` tile units, leaving breadcrumbs for its cars. */
  private moveTrain(m: Mover, distance: number) {
    const train = m.train!;
    const crumb = TRAIN.crumb * this.perMeter;
    let moved = 0;
    for (let left = distance; left > 0 && !train.reverse && !train.edge; left -= crumb) {
      const [px, py] = [m.x, m.y];
      moved += this.advance(m, Math.min(left, crumb));
      const [tx, ty] = train.trail.length ? [train.trail[0]!, train.trail[1]!] : [px, py];
      if (train.trail.length === 0 || Math.hypot(m.x - tx, m.y - ty) >= crumb) {
        train.trail.unshift(px, py);
      }
    }
    // Keep only as much track as the cars need.
    const keep = (trainLength(train.cars) + 2 * TRAIN.crumb) * this.perMeter;
    const { trail } = train;
    let length = trail.length ? Math.hypot(m.x - trail[0]!, m.y - trail[1]!) : 0;
    for (let i = 0; i + 3 < trail.length; i += 2) {
      if (length > keep) {
        trail.length = i + 2;
        break;
      }
      length += Math.hypot(trail[i + 2]! - trail[i]!, trail[i + 3]! - trail[i + 1]!);
    }
    return moved;
  }

  /** Pure rail projection using the same nearest-track tolerance as adoption. */
  projectRail(m: Mover): Mover | undefined {
    const c = this.geo.coords;
    let best = TRAIN.handover * this.perMeter;
    let result: Mover | undefined;
    for (let line = 0; line < this.geo.kinds.length; line++) {
      if (this.geo.kinds[line] !== LifeLine.rail) continue;
      for (let v = this.first(line); v < this.last(line); v++) {
        const x = c[v * 2]!,
          y = c[v * 2 + 1]!,
          dx = c[(v + 1) * 2]! - x,
          dy = c[(v + 1) * 2 + 1]! - y;
        const length = Math.hypot(dx, dy);
        if (!length) continue;
        const t = Math.max(0, Math.min(1, ((m.x - x) * dx + (m.y - y) * dy) / (length * length)));
        const distance = Math.hypot(m.x - x - t * dx, m.y - y - t * dy);
        if (distance > best || (result && distance === best)) continue;
        best = distance;
        const dir = m.hx * dx + m.hy * dy >= 0 ? 1 : -1;
        result = {
          ...m,
          line,
          from: dir === 1 ? v : v + 1,
          dir,
          d: (dir === 1 ? t : 1 - t) * length,
          x: x + t * dx,
          y: y + t * dy,
          hx: (dir * dx) / length,
          hy: (dir * dy) / length,
        };
      }
    }
    return result;
  }

  /** Walk a copied rail cursor without RNG, breadcrumbs, stops, or simulation mutation. */
  trackAhead(
    m: Mover,
    reach: number,
    visit: (p: Pose & { distance: number }) => void,
    owns?: (p: { x: number; y: number }) => boolean,
  ) {
    const cursor = { ...m },
      c = this.geo.coords;
    let distance = 0,
      end = false,
      edge = false;
    const place = () => {
      const to = cursor.from + cursor.dir,
        length = this.segment(cursor.from, to);
      cursor.hx = length ? (c[to * 2]! - c[cursor.from * 2]!) / length : cursor.hx;
      cursor.hy = length ? (c[to * 2 + 1]! - c[cursor.from * 2 + 1]!) / length : cursor.hy;
      cursor.x = c[cursor.from * 2]! + cursor.hx * cursor.d;
      cursor.y = c[cursor.from * 2 + 1]! + cursor.hy * cursor.d;
    };
    place();
    visit({ x: cursor.x, y: cursor.y, hx: cursor.hx, hy: cursor.hy, distance });
    for (let guard = 0; guard < 2048 && distance < reach; guard++) {
      const to = cursor.from + cursor.dir,
        length = this.segment(cursor.from, to);
      const step = Math.min(
        TRAIN.crumb * this.perMeter,
        reach - distance,
        Math.max(0, length - cursor.d),
      );
      cursor.d += step;
      distance += step;
      place();
      visit({ x: cursor.x, y: cursor.y, hx: cursor.hx, hy: cursor.hy, distance });
      if (!inTile(cursor) || (owns && !owns(cursor))) {
        edge = true;
        break;
      }
      if (cursor.d >= length - 1e-9) {
        cursor.from = to;
        cursor.d = 0;
        if (to === (cursor.dir === 1 ? this.last(cursor.line) : this.first(cursor.line))) {
          const options = this.exitOptions(cursor, to);
          if (!options.length) {
            end = true;
            break;
          }
          const code = this.straightest(cursor, options);
          cursor.line = code >> 1;
          cursor.dir = code & 1 ? -1 : 1;
          cursor.from = cursor.dir === 1 ? this.first(cursor.line) : this.last(cursor.line);
        }
      }
    }
    return { cursor, distance, end, edge };
  }

  /**
   * A train at the end of the track heads back the way it came: its head moves to where its
   * tail was, and the track it stood on is now behind it.
   */
  private reverseTrain(m: Mover) {
    const train = m.train!;
    const length = trainLength(train.cars) * this.perMeter;
    const body = cutTrail([m.x, m.y, ...train.trail], length);
    train.reverse = false;
    // `turn` already pointed it back along the line.
    this.advance(m, length);
    const back: number[] = [];
    for (let i = body.length - 2; i >= 0; i -= 2) back.push(body[i]!, body[i + 1]!);
    train.trail = back.slice(2);
  }

  /** Take out the trains whose head has left the tile, for `LifeWorld.step` to hand over. */
  takeLeavers(reowned?: (m: Mover) => boolean): readonly Mover[] {
    let out: Mover[] | undefined;
    for (let i = this.movers.length - 1; i >= 0; i--) {
      const m = this.movers[i]!;
      if (!m.train || (inTile(m) && !reowned?.(m))) continue;
      (out ??= []).push(m);
      this.movers.splice(i, 1);
    }
    return out ?? NO_MOVERS;
  }

  /**
   * Take over a train from the neighboring tile (`dx`, `dy` tiles over), on this tile's copy of
   * the track, going the same way. Returns false (and the train is lost) if this tile has no
   * track near where it arrives.
   */
  adopt(m: Mover, dx: number, dy: number): boolean {
    const train = m.train!;
    const [ox, oy] = [dx * EXTENT, dy * EXTENT];
    const hx0 = train.trail.length ? m.x - train.trail[0]! : m.hx;
    const hy0 = train.trail.length ? m.y - train.trail[1]! : m.hy;
    const x = m.x - ox;
    const y = m.y - oy;
    const { coords, kinds } = this.geo;
    let best: { v: number; line: number; t: number; distance: number } | undefined;
    for (let line = 0; line < kinds.length; line++) {
      if (kinds[line] !== LifeLine.rail) continue;
      for (let v = this.first(line); v < this.last(line); v++) {
        const [ax, ay] = [coords[v * 2]!, coords[v * 2 + 1]!];
        const [sx, sy] = [coords[(v + 1) * 2]! - ax, coords[(v + 1) * 2 + 1]! - ay];
        const length2 = sx * sx + sy * sy;
        if (length2 === 0) continue;
        const t = Math.max(0, Math.min(1, ((x - ax) * sx + (y - ay) * sy) / length2));
        const distance = Math.hypot(ax + sx * t - x, ay + sy * t - y);
        if (!best || distance < best.distance) best = { v, line, t, distance };
      }
    }
    if (!best || best.distance > TRAIN.handover * this.perMeter) return false;
    const { v, line, t } = best;
    const length = this.segment(v, v + 1);
    const forward =
      hx0 * (coords[(v + 1) * 2]! - coords[v * 2]!) +
        hy0 * (coords[(v + 1) * 2 + 1]! - coords[v * 2 + 1]!) >=
      0;
    m.line = line;
    m.dir = forward ? 1 : -1;
    m.from = forward ? v : v + 1;
    m.d = (forward ? t : 1 - t) * length;
    train.trail = train.trail.map((value, i) => value - (i % 2 === 0 ? ox : oy));
    train.stopX -= ox;
    train.stopY -= oy;
    train.edge = false;
    train.reverse = false;
    m.pause = 0;
    // Places it on the segment and sets its heading.
    this.advance(m, 0);
    this.movers.push(m);
    return true;
  }

  /** Whether a train has come to a station it hasn't just stopped at (and if so, stops there). */
  private atStation(m: Mover, remaining: number): boolean {
    const train = m.train!;
    const { stations } = this.geo;
    const reach = TRAIN.stationReach * this.perMeter;
    // Pulling out of its last stop; once well clear of it, it may stop there again on its way
    // back.
    if (Math.hypot(m.x - train.stopX, m.y - train.stopY) < TRAIN.stationGap * this.perMeter) {
      return false;
    }
    train.stopX = train.stopY = NaN;
    if (remaining > this.perMeter) return false;
    for (let i = 0; i < stations.length; i += 2) {
      if (Math.hypot(stations[i]! - m.x, stations[i + 1]! - m.y) <= reach) {
        train.stopX = m.x;
        train.stopY = m.y;
        return true;
      }
    }
    return false;
  }

  /** Route plans and lane progress are prepared for every tile before world arbitration. */
  /**
   * The water stands so high in the streets now. Where a tile comes with it standing there already,
   * these are the light vehicles in it that were only just put down: they wouldn't have gone in.
   */
  comesUnder(flood: Flood | undefined): Mover[] {
    const { wading } = this;
    this.wading = flood && (wading ?? new Wading(this, this.along, flood));
    if (!flood) return [];
    this.wading!.rise(flood);
    return wading
      ? []
      : this.movers.filter((m) => m.v === undefined && !m.emergency && this.wading!.floods(m));
  }
  prepareTraffic(active: (m: Mover) => boolean, flood?: Flood) {
    this.roundsLeft = WAY_ROUND.tries;
    const { movers, perMeter: pm } = this;
    this.comesUnder(flood);
    if (this.speeds.length < movers.length) {
      const size = Math.max(movers.length, 2 * this.speeds.length);
      this.speeds = new Float64Array(size);
      this.caps = new Float64Array(size);
      this.progress = new Float64Array(size);
      this.offsets = new Float64Array(size);
      this.followLeaders = new Int32Array(size);
      this.followTargets = new Float64Array(size);
    }
    for (const group of this.trafficGroups.values()) group.length = 0;
    this.roadRearReachM = 0;
    this.urgentCount = 0;
    this.emergencyYielders.clear();
    this.emergencyOffsets.clear();
    for (let i = 0; i < movers.length; i++) {
      const m = movers[i]!;
      if (!m.vehicle || !active(m)) continue;
      if (m.kind === 'vehicle') {
        // Include a possible burst/call start and residual accepted speed before later movers step.
        const velocity = Math.max(m.speed * DRIVE.rush.pace[1], m.v ?? m.speed) / pm;
        const spec = VEHICLES[m.vehicle];
        this.roadRearReachM = Math.max(
          this.roadRearReachM,
          FOLLOW.minGap +
            velocity ** 2 / (2 * kinematicsOf(m.vehicle).brake) +
            (spec.length + spec.width) / 2,
        );
      }
      if (comesThrough(m)) this.urgentCount++;
      if (this.wading || (this.detours && m.kind === 'vehicle')) this.replan(m);
      this.prepareTurn(m, i);
      this.prepareChain(m);
      if (this.junctionIndex.hasLinked) this.prepareSignalRoute(m);
      this.progress[i] = (m.dir * this.along[m.from]! + m.d) / pm;
      this.offsets[i] = this.offsetOf(m);
      const key = m.line * 2 + (m.dir === 1 ? 1 : 0);
      let group = this.trafficGroups.get(key);
      if (!group) {
        group = this.trafficGroupBuffers.get(key);
        if (!group) this.trafficGroupBuffers.set(key, (group = []));
        group.length = 0;
        this.trafficGroups.set(key, group);
      }
      group.push(i);
    }
    for (const [key, group] of this.trafficGroups) {
      if (group.length) group.sort((a, b) => this.progress[a]! - this.progress[b]! || a - b);
      else this.trafficGroups.delete(key);
    }
    if (this.urgentCount) {
      const mark = (source: Mover, index: number, behind: number) => {
        const m = movers[index]!;
        // Until the end of it is past, whoever pulled over stays there.
        const past = (VEHICLES[m.vehicle!].length + VEHICLES[source.vehicle!].length) / 2;
        if (m === source || isUrgent(m) || behind <= -past || behind > EMERGENCY.yieldAheadM)
          return;
        // Aside is where the street is narrow: everyone goes on in line, and gets the turn at once.
        if (this.narrows?.ahead(source) || this.narrows?.ahead(m)) return;
        if (this.staysInLine(source, m.line)) return;
        const old = this.emergencyYielders.get(m);
        if (old && old.behind <= behind) return;
        const bounds = this.roadShiftBounds(m),
          passing = this.roadShiftBounds(source),
          gap =
            (VEHICLES[m.vehicle!].width + VEHICLES[source.vehicle!].width) / 2 +
            FOLLOW.roadGap +
            FOLLOW.lateralPad +
            0.2;
        const offset = Math.max(passing[0], Math.min(passing[1], bounds[1] - gap));
        const feasible = bounds[1] - offset >= gap - 1e-8;
        this.emergencyYielders.set(m, { source, behind, feasible });
        this.emergencyOffsets.set(m, bounds[1]);
        if (feasible) this.emergencyOffsets.set(source, offset);
      };
      for (const group of this.trafficGroups.values())
        for (let k = 0; k < group.length; k++) {
          const i = group[k]!,
            source = movers[i]!;
          if (!comesThrough(source) || !this.makeWay.drives(source)) continue;
          for (let n = 0; n < group.length; n++)
            mark(source, group[n]!, this.progress[group[n]!]! - this.progress[i]!);
          const code = source.routing?.plan?.exit;
          if (code === undefined || code < 0) continue;
          const line = code >> 1,
            dir = code & 1 ? -1 : 1,
            end = source.dir === 1 ? this.last(source.line) : this.first(source.line),
            remaining = (source.dir * this.along[end]!) / pm - this.progress[i]!,
            entry = (dir * this.directedExit(code, end).along) / pm;
          for (const j of this.trafficGroups.get(line * 2 + (dir === 1 ? 1 : 0)) ?? [])
            if (this.progress[j]! >= entry) mark(source, j, remaining + this.progress[j]! - entry);
        }
    }
    this.makeWay.prepare();
    this.passing.prepare();
    if (this.urgentCount) this.makeWay.without(() => this.oncoming.prepare());
    else this.oncoming.prepare();
  }

  requestJunctions(
    table: JunctionTable,
    active: (m: Mover) => boolean,
    clock: number,
    tileKey = '',
    traffic?: JunctionTraffic,
    pedestrians: PedestrianView = EMPTY_PEDESTRIANS,
  ) {
    if (!this.junctionIndex.junctions.length && table.empty) return;
    traffic ??= this.localJunctionTraffic;
    if (traffic === this.localJunctionTraffic) {
      traffic.begin(this);
      for (const m of this.movers) if (active(m)) traffic.add(this, m);
    }
    this.junctionTable = table;
    this.junctionTraffic = traffic;
    this.junctionPedestrians = pedestrians;
    this.junctionClock = clock;
    this.junctionTileKey = tileKey;
    for (let index = 0; index < this.movers.length; index++) {
      const m = this.movers[index]!;
      if (m.kind !== 'vehicle' || !m.vehicle || !active(m)) continue;
      this.junctionMover = m;
      this.junctionIndexInTile = index;
      const pm = this.perMeter,
        length = VEHICLES[m.vehicle].length * pm;
      const movements = this.junctionIndex.movements(
        m,
        Math.max(
          60 * pm,
          (m.v ?? m.speed) ** 2 / (2 * kinematicsOf(m.vehicle).brake * pm) + 20 * pm,
        ),
        this.junctionNext,
      );
      // Whoever doesn't know yet which way it goes there takes no turn: it would take that of
      // somebody who turns round.
      for (let i = movements.length - 1; i >= 0; i--)
        if (this.undecided(movements[i]!)) movements.splice(i, 1);
      this.signals.unlit?.nose(this, m, movements);
      if (m.maneuver?.corridor !== undefined) this.toTheFront(m, movements);
      const requests = this.junctionRequests;
      requests.length = 0;
      // Whoever stands well short of the next one takes no turn yet: nobody else could have it, and
      // it may itself be waiting for whoever wants that.
      this.junctionFar =
        (m.v ?? m.speed) < JUNCTION.standing * pm &&
        movements.every((p) => p.ahead > JUNCTION.near * pm) &&
        ![...table.holds(m)].some((r) => r.inside);
      for (const r of table.holds(m)) {
        const previous = r.movement,
          j = previous.junction;
        const past =
          (m.x - (previous.exit.x ?? j.x)) * previous.outHx +
          (m.y - (previous.exit.y ?? j.y)) * previous.outHy;
        const candidate = movements.find((p) => p.key === previous.key);
        const sameApproach =
          m.line === previous.line &&
          m.dir === previous.dir &&
          m.dir * (previous.stop - this.along[m.from]! - m.dir * m.d) > 0;
        if (
          !sameApproach &&
          (((r.inside || !candidate) && past > j.radius + length / 2) ||
            // The exit bends off right behind the box, or it left by another arm than expected.
            (r.inside && this.farFrom(m, previous)))
        ) {
          table.release(m, previous.key);
          continue;
        }
        if (r.carried && !r.inside && candidate) {
          r.carried = false;
          this.submitJunction(candidate, this.inJunction(candidate, r.since !== undefined));
        } else if (r.carried) {
          const availableRoom = traffic.room(m, previous, this);
          this.junctionRoom = availableRoom;
          const refreshed = table.refreshCarried(
            m,
            this.carriedReady,
            availableRoom,
            previous.key,
            traffic,
            this.junctionIndexInTile,
          );
          if (refreshed) requests.push(refreshed);
        } else if (r.inside) {
          previous.ahead = boxAhead(m, previous, pm);
          previous.boxAhead = previous.ahead;
          this.submitJunction(previous, true);
        } else if (candidate)
          this.submitJunction(candidate, this.inJunction(candidate, r.since !== undefined));
        else table.release(m, previous.key); // A committed route was abandoned, not rear-cleared.
        if (candidate) movements.splice(movements.indexOf(candidate), 1);
      }
      for (const movement of movements)
        this.submitJunction(movement, this.inJunction(movement, false));
      if (requests.length > 1) requests.sort(compareJunctionRequests);
      for (let i = 0; i < requests.length; i++)
        requests[i]!.precedingKey = requests[i - 1]?.movement.key;
    }
  }

  /** Whether a movement leads back where it came from only as nobody has chosen its way out yet. */
  private undecided({ exit, entry, line, dir }: Movement): boolean {
    if (exit !== entry) return false;
    const end = dir === 1 ? this.last(line) : this.first(line);
    return this.hasExit({ kind: 'vehicle', line, dir }, end);
  }
  /**
   * A rider who comes past the queue at a red light stands past the line, before those who wait there,
   * and is still before the junction for that.
   */
  private toTheFront(m: Mover, movements: readonly Movement[]) {
    const next = movements.find(
      ({ line, entry }) => line === m.line && entry?.stopAlong !== undefined,
    );
    if (!next) return;
    const state = m.maneuver!,
      red = this.signals.redAhead(m, this.junctionClock);
    if (state.front === undefined && state.kind === 'filter' && next.ahead >= 0 && red) {
      const front = Math.min(FILTER.front, stripesFrom(this, next) + FILTER.onto);
      m.maneuver = { ...state, front: Math.max(0, front) };
    } else if (
      state.front &&
      !red &&
      next.ahead * kinematicsOf(m.vehicle).brake * this.perMeter > (m.v ?? m.speed) ** 2
    )
      // Too late for that: whoever turns in front of it needs the room.
      m.maneuver = { ...state, front: undefined };
    next.ahead += (m.maneuver!.front ?? 0) * this.perMeter;
  }

  /**
   * Whether this step's vehicle is in a junction's box: past its stop on a grant, or with its nose
   * in it. One that was put or turned round between the stop and the box still has to wait there.
   */
  private inJunction(movement: Movement, granted: boolean): boolean {
    const m = this.junctionMover,
      past = -JUNCTION.insideToleranceM * this.perMeter;
    return (
      movement.line === m.line &&
      movement.ahead < past &&
      (granted || this.boxRoom(m, movement) < past)
    );
  }
  /** Whether a vehicle is clear of a junction it was in, whichever way it went. */
  private farFrom(m: Mover, { junction: j, entry, inHx, inHy }: Movement): boolean {
    const reach = Math.SQRT2 * j.radius + (VEHICLES[m.vehicle!].length * this.perMeter) / 2;
    // One from another tile may still be on its way from the stop to the box.
    if (
      m.hx * inHx + m.hy * inHy > 0 &&
      (m.x - (entry?.x ?? j.x)) * inHx + (m.y - (entry?.y ?? j.y)) * inHy < 0
    )
      return false;
    let x0 = j.x,
      x1 = j.x,
      y0 = j.y,
      y1 = j.y;
    for (const { x = j.x, y = j.y } of j.arms) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    return m.x < x0 - reach || m.x > x1 + reach || m.y < y0 - reach || m.y > y1 + reach;
  }
  /** From a vehicle's nose to the box of a junction on its own line, or to its painted stop. */
  private boxRoom(m: Mover, { ahead, entry, stop, junction }: Movement): number {
    if (entry?.stopAlong !== undefined) return ahead;
    return (
      m.dir * (stop - this.along[m.from]!) -
      m.d -
      junction.radius -
      (VEHICLES[m.vehicle!].length * this.perMeter) / 2
    );
  }

  private junctionAllowed(movement: Movement, availableRoom?: number): boolean {
    const m = this.junctionMover;
    this.junctionShut = false;
    this.junctionCrossings.holdAhead(movement, this.junctionControlled(movement));
    this.junctionRoom = availableRoom ?? this.junctionTraffic.room(m, movement, this);
    // Without lights they take turns, however long that takes them to dare.
    if (
      this.signals.junctionOut(movement) &&
      !isUrgent(m) &&
      this.signals.unlit!.waits(
        this,
        m,
        movement,
        this.junctionTraffic.atLine(m, movement, this, this.junctionTable),
        this.junctionClock,
      )
    )
      return false;
    if (this.cutsAcross(m, movement)) return false;
    if (this.urgentCount && this.makeWay.waits(m, movement, this.junctionTable)) return false;
    if (
      this.junctionRoom < VEHICLES[m.vehicle!].length + JUNCTION.gap ||
      this.narrows?.entryBlocked(m, movement.exit, movement.junction.radius)
    ) {
      this.junctionShut = true;
      return false;
    }
    const allowed =
      !this.railCrossings.entryBlocked(
        m,
        movement.exit,
        movement.junction.radius,
        Math.max(0, movement.ahead),
      ) &&
      (this.signals.allows(
        m,
        movement.entry?.x ?? movement.junction.x,
        movement.entry?.y ?? movement.junction.y,
        this.junctionClock,
        Math.max(0, movement.ahead),
        movement,
      ) ||
        (isUrgent(m) &&
          (((movement.ahead <= 0.5 * this.perMeter || this.signals.atStoppingLine(m, movement)) &&
            (m.v ?? m.speed) <= EMERGENCY.creepMps * this.perMeter) ||
            [...this.junctionTable.holds(m)].some(
              (r) =>
                r.movement.key === movement.key && r.authorizedOutside && r.since !== undefined,
            )))) &&
      this.junctionClear(movement, this.junctionPedestrians);
    if (!allowed) return false;
    // Last, as whoever could go but for this gets its turn from the ones out there.
    this.junctionShut = this.oncoming.entryBlocked(m, movement, this.heldBefore(m, movement));
    if (this.junctionShut) return false;
    // Whoever lets somebody out of its own street first leaves the junction to that one.
    const { ahead, junction } = movement;
    return !this.oncoming.holdsBefore(m, (ahead + junction.radius) / this.perMeter);
  }
  /**
   * Whether a rider and somebody of the queue are beside each other at a junction where one of them
   * turns. Whoever has its nose ahead goes first.
   */
  private cutsAcross(m: Mover, movement: Movement): boolean {
    const group = this.trafficGroups.get(m.line * 2 + (m.dir === 1 ? 1 : 0));
    if (!group || movement.line !== m.line || !m.vehicle) return false;
    const rides = m.maneuver?.corridor !== undefined,
      half = VEHICLES[m.vehicle].length / 2,
      progress = this.progressOf(m);
    /** How far to the right it goes: 0 is straight on. */
    const turnOf = ({ inHx, inHy, outHx, outHy }: Movement) => {
      const right = inHx * outHy - inHy * outHx;
      return Math.abs(right) < Math.SQRT1_2 && inHx * outHx + inHy * outHy > 0 ? 0 : right;
    };
    for (const index of group) {
      const peer = this.movers[index]!;
      if (peer === m || !peer.vehicle) continue;
      const pair = peer.maneuver?.corridor !== undefined;
      if (!rides && !pair) continue;
      const apart = this.progressOf(peer) - progress,
        reach = VEHICLES[peer.vehicle].length / 2,
        abreast = rides && pair;
      // Its nose is behind, so it lets this one go. Between two riders the one who turns waits.
      if (apart > half + reach + (abreast ? 0 : FILTER.gone)) continue;
      if (
        abreast
          ? apart < -half - reach
          : apart + reach - half < 0 || (apart + reach === half && rides)
      )
        continue;
      const theirs = [...this.junctionTable.holds(peer)].find(
        ({ movement: p }) => p.junction === movement.junction,
      )?.movement;
      if (!theirs) continue;
      const mine = turnOf(movement),
        other = turnOf(theirs);
      // The tail of whoever turns swings out to the other side too.
      if (!mine && !other) continue;
      if (
        !abreast ||
        (mine && (!other || mine < other || (mine === other && index < this.junctionIndexInTile)))
      )
        return true;
    }
    return false;
  }
  /** Whether a vehicle stands at an earlier junction, as it can't stop between that one and this. */
  private heldBefore(m: Mover, { line, dir }: Movement): boolean {
    return (
      !!m.junctionRoute?.exits.includes(line * 2 + (dir === 1 ? 0 : 1)) &&
      this.junctionRequests.some(({ atLine, inside }) => atLine && !inside)
    );
  }
  private submitJunction(movement: Movement, inside: boolean): void {
    const m = this.junctionMover;
    const ready = (inside || !this.junctionFar) && this.junctionAllowed(movement);
    const request: JunctionRequest = {
      m,
      life: this,
      tileKey: this.junctionTileKey,
      index: this.junctionIndexInTile,
      movement,
      ready,
      inside,
      // Beside a queue a siren is at the line as well.
      atLine:
        (isUrgent(m) && movement.ahead <= JUNCTION.atLine * this.perMeter) ||
        this.junctionTraffic.atLine(m, movement, this, this.junctionTable),
      room: this.junctionRoom,
      traffic: this.junctionTraffic,
    };
    this.junctionRequests.push(request);
    this.junctionTable.request(request);
    if (
      this.junctionShut &&
      !inside &&
      movement.entry?.stopAlong === undefined &&
      Math.abs(m.v ?? m.speed) < JUNCTION.standing * this.perMeter &&
      (request.atLine || this.heldBefore(m, movement)) &&
      this.secondThoughts.shut(m, movement)
    )
      this.forgetWay(m);
  }

  private junctionControlled(movement: Movement): boolean {
    return this.junctionCrossings.controlled(movement);
  }
  junctionClear(movement: Movement, pedestrians: PedestrianView): boolean {
    return this.junctionCrossings.clear(movement, pedestrians, this.junctionControlled(movement));
  }

  private terminalTarget(m: Mover, target: number, remaining: number): number {
    if (m.kind !== 'vehicle' || !m.vehicle || this.geo.oneway?.[m.line]) return target;
    const pm = this.perMeter;
    const k = kinematicsOf(m.vehicle);
    if (remaining >= terminalReach((m.v ?? m.speed) / pm, VEHICLES[m.vehicle].length, k.brake) * pm)
      return target;
    const room = this.endpointRoom(m, remaining);
    return room === undefined
      ? target
      : Math.min(target, stopBefore(room, TERMINAL.creep * pm, k.brake * pm));
  }

  /** A vehicle's lane `FOLLOW.laneAheadM` further along its line, m right of centre. */
  private laneAhead(m: Mover): number {
    const length = this.lineLength(m.line) / this.perMeter;
    const at = Math.min(length, this.travelled(m) + FOLLOW.laneAheadM);
    const next = m.routing?.plan?.exit ?? m.next;
    return (
      this.shiftedOffset(m, this.routeLane(m, m.line, m.dir, at, m.came, next, m.entered)) +
      (m.lat ?? 0)
    );
  }

  /**
   * Which of `line`'s lanes a vehicle takes, 0 to 1. Where the road runs on with other lanes than
   * here, it is the one straight ahead, so nobody swerves across. At a turn the corner takes it in.
   */
  private laneOf(m: Mover, line: number): number {
    const lane = this.supposedLane ?? m.chosenLane ?? m.lane;
    if (line === m.line || m.kind !== 'vehicle' || !m.vehicle) return lane;
    if (m.laneBefore !== undefined && m.came !== undefined && m.came >> 1 === line)
      return m.laneBefore;
    return this.laneAcross(m.vehicle, m.line, line, lane);
  }

  /** The lane of line `to` that lies ahead of `lane` on line `from`. */
  private laneAcross(vehicle: CraftType, from: number, to: number, lane: number): number {
    const { width, curb } = VEHICLES[vehicle],
      count = this.directionalLanes(to).count;
    const here = this.geo.oneway?.[from] ?? 0,
      there = this.geo.oneway?.[to] ?? 0;
    if (curb || count < 2) return lane;
    if (count === this.directionalLanes(from).count && !here === !there) return lane;
    if (!this.runsOn(from, to)) return lane;
    const offset = laneOffset(this.roadWidth(from), width, lane, false, here);
    const away = (index: number) =>
      Math.abs(laneOffset(this.roadWidth(to), width, (index + 0.5) / count, false, there) - offset);
    let best = laneIndex(lane, count);
    // Of two as near, the right one.
    for (let index = count - 1; index >= 0; index--)
      if (away(index) < away(best) - 1e-6) best = index;
    return best === laneIndex(lane, count) ? lane : (best + 0.5) / count;
  }

  private readonly runs = new Map<number, boolean>();
  /** Whether two lines meet end to end and run on roughly straight. */
  private runsOn(a: number, b: number): boolean {
    const key = Math.min(a, b) * this.geo.kinds.length + Math.max(a, b);
    let known = this.runs.get(key);
    if (known !== undefined) return known;
    const { coords } = this.geo;
    known = false;
    for (const i of [0, 1])
      for (const j of [0, 1]) {
        const v = i ? this.last(a) : this.first(a),
          w = j ? this.last(b) : this.first(b);
        if (coords[v * 2] !== coords[w * 2] || coords[v * 2 + 1] !== coords[w * 2 + 1]) continue;
        const [ax, ay] = this.endHeading(a * 2 + i),
          [bx, by] = this.endHeading(b * 2 + j);
        if (-ax * bx - ay * by > Math.cos(Math.PI / 4)) known = true;
      }
    this.runs.set(key, known);
    return known;
  }

  /** Has a vehicle that goes on into `line` take the lane there that lies ahead of it. */
  private takeLane(m: Mover, line: number) {
    if (m.kind !== 'vehicle' || !m.vehicle || line === m.line) return;
    const lane = m.chosenLane ?? m.lane,
      next = this.laneOf(m, line);
    if (m.maneuver) {
      const target = this.laneAcross(m.vehicle, m.line, line, m.maneuver.target);
      if (target !== m.maneuver.target) m.maneuver = { ...m.maneuver, target };
    }
    const lanes = this.directionalLanes(m.line).count;
    m.laneBefore = next !== lane || lanes !== this.directionalLanes(line).count ? lane : undefined;
    if (next !== lane) m.chosenLane = next;
  }

  /** A vehicle's ordinary lane on `line`, m right of centre. */
  private mergeLane(m: Mover, line = m.line): number {
    return this.laneMiddle(m.vehicle!, line, this.laneOf(m, line));
  }
  /** Where a craft drives in a lane of `line` that nothing bends, m right of centre. */
  private laneMiddle(vehicle: CraftType, line: number, lane: number): number {
    const { width, curb } = VEHICLES[vehicle];
    return laneOffset(this.roadWidth(line), width, lane, curb, this.geo.oneway?.[line] ?? 0);
  }

  /** Prospective routed pose, without changing the accepted actor or its seeded lane. */
  private maneuverOffset(m: Mover): number {
    const state = m.maneuver;
    if (!state) return this.offsetOf(m);
    const normal = this.laneTargetOffset(m, state.target);
    if (state.kind === 'pass') return normal + (state.shift ?? 0);
    if (state.kind !== 'filter' || state.corridor === undefined) return normal;
    const layout = this.directionalLanes(m.line);
    return (
      normal +
      layout.start +
      layout.span * state.corridor -
      this.laneMiddle(m.vehicle!, m.line, state.target)
    );
  }

  /** Complete-rider corridor fit shared by entry and detached continuity previews. */
  filterCorridor(m: Mover, candidate: RoadManeuver) {
    if (!m.vehicle || candidate.corridor === undefined) return;
    const layout = this.directionalLanes(m.line);
    const target = this.maneuverOffset({ ...m, maneuver: candidate });
    const half = VEHICLES[m.vehicle].width / 2;
    const edge = layout.count === 1 && candidate.corridor === 1;
    const offset = edge ? layout.start + layout.span - half - ROAD_MARGIN_M : target;
    const margin = edge || layout.count > 1 ? ROAD_MARGIN_M : FILTER.margin;
    if (
      offset - half < layout.start + margin - 1e-9 ||
      offset + half > layout.start + layout.span - margin + 1e-9
    )
      return;
    return {
      offset,
      maneuver: edge
        ? { ...candidate, corridor: candidate.corridor + (offset - target) / layout.span }
        : candidate,
    };
  }
  /**
   * Where a rider fits past the queue, the best first: `corridor` as a fraction of its side of the
   * street, for `reach` m. On the lines between the lanes, or where there is only one at the curb; and
   * in the room that those who stand in line really leave there, two abreast if it is wide enough.
   */
  private filterCorridors(m: Mover, group: readonly number[], progress: number, at: number) {
    const { count, start, span, width } = this.directionalLanes(m.line);
    const lines =
      count > 1
        ? Array.from({ length: count - 1 }, (_, n) => start + (n + 1) * width).sort(
            (a, b) => Math.abs(a - at) - Math.abs(b - at) || a - b,
          )
        : [start + span];
    const found: { corridor: number; reach: number }[] = lines.map((line) => ({
      corridor: (line - start) / span,
      reach: FILTER.queue,
    }));
    const rider = VEHICLES[m.vehicle!].width,
      gap = FOLLOW.roadGap;
    const queue = group.flatMap((j) => {
      const peer = this.movers[j]!,
        ahead = this.progressOf(peer) - progress;
      if (twoWheels(peer) || ahead < 0 || ahead > FILTER.queue) return [];
      const middle = this.offsetOf(peer),
        half = VEHICLES[peer.vehicle!].width / 2;
      return [{ middle, from: middle - half, to: middle + half, ahead }];
    });
    if (!queue.length) return found;
    queue.sort((a, b) => a.ahead - b.ahead);
    /** Between `from` and `to`, up to the first of the queue who leaves too little of it. */
    const room = (
      from: number,
      to: number,
      line: number,
      leftOf = (middle: number) => middle < line,
    ) => {
      let reach: number = FILTER.queue;
      for (const [n, peer] of queue.entries()) {
        const left = leftOf(peer.middle) ? Math.max(from, peer.to) : from,
          right = leftOf(peer.middle) ? to : Math.min(to, peer.from);
        if (right - left < rider + 2 * gap + FILTER.slack) {
          if (!n) return [];
          reach = (queue[n - 1]!.ahead + peer.ahead) / 2;
          break;
        }
        from = left;
        to = right;
      }
      // Close to the line, and to each other.
      const wide = to - from,
        abreast = wide >= 2 * rider + 3 * gap + FILTER.slack ? 2 : 1,
        apart = Math.min((wide - abreast * rider) / (abreast + 1), 2 * gap),
        half = (abreast * rider + (abreast - 1) * apart) / 2,
        middle = Math.max(from + apart + half, Math.min(to - apart - half, line));
      // Where fewer of them are before it.
      const taken = (slot: number) =>
        group.filter((j) => {
          const peer = this.movers[j]!;
          return (
            peer !== m &&
            twoWheels(peer) &&
            this.progressOf(peer) > progress &&
            Math.abs(this.maneuverOffset(peer) - slot) < rider
          );
        }).length;
      return Array.from(
        { length: abreast },
        (_, n) => middle + (n - (abreast - 1) / 2) * (rider + apart),
      )
        .map((slot) => ({ slot, taken: taken(slot) }))
        .sort((a, b) => a.taken - b.taken || Math.abs(a.slot - at) - Math.abs(b.slot - at))
        .map(({ slot }) => ({ corridor: (slot - start) / span, reach }));
    };
    if (count > 1)
      for (const line of lines) found.unshift(...room(line - width, line + width, line));
    else {
      const edge = gap - FILTER.margin;
      found.push(
        ...room(start, start + span + edge, start + span, () => true),
        ...room(start - edge, start + span, start, () => false),
      );
    }
    return found;
  }
  /** How far a vehicle is along its line, the way it goes, m. */
  private progressOf(m: Mover) {
    return (m.dir * this.along[m.from]! + m.d) / this.perMeter;
  }

  private tickRoadTimers(m: Mover, dt: number) {
    if (m.laneCooldown !== undefined) m.laneCooldown = Math.max(0, m.laneCooldown - dt);
    if (m.filterRetry !== undefined) m.filterRetry = Math.max(0, m.filterRetry - dt);
    if (m.roadScan !== undefined) m.roadScan = Math.max(0, m.roadScan - dt);
  }

  /** A body following a turn's arc takes its heading from the arc, so its steering waits. */
  onCornerArc(m: Mover, identity: Mover): boolean {
    if (!this.curvable[m.line]) return false;
    const behind = this.cornerWithin(m, m.from, m.d, identity);
    if (behind && m.d <= behind.after) return true;
    const remaining = this.segment(m.from, m.from + m.dir) - m.d;
    const ahead = this.cornerWithin(m, m.from + m.dir, remaining, identity);
    return !!ahead && remaining <= ahead.before;
  }

  /** One steering step from the accepted state; retries start from the same immutable state. */
  private steerFrom(m: Mover, before: Mover, dx: number) {
    const slope = before.latYaw ?? 0;
    const limits = steerLimits(m.vehicle, (before.v ?? before.speed) / this.perMeter);
    const state = before.maneuver;
    if (
      state &&
      !(state.returning && state.kind !== 'return') &&
      !this.onCornerArc(before, m) &&
      !this.arcWithin(before, m, Math.abs(slope) / limits.curvature + dx)
    ) {
      const left = this.maneuverOffset(before) - this.offsetOf(before, m);
      // The last bit back is hardly worth a turn of the wheel: it drifts in.
      if (state.kind === 'return' && Math.abs(left) < LANE.drift.within)
        limits.maxSlope = Math.min(
          limits.maxSlope,
          Math.max(LANE.drift.least, Math.abs(slope), LANE.drift.share * Math.abs(left)),
        );
      return steerStep(slope, left, dx, limits);
    }
    // A held return, any heading left over, and a nose about to take a turn or in it all
    // straighten without seeking the target.
    return steerStraight(slope, dx, limits);
  }

  /** Whether the arc of the turn ahead begins within `metres`. */
  private arcWithin(m: Mover, identity: Mover, metres: number): boolean {
    if (!this.curvable[m.line]) return false;
    const remaining = this.segment(m.from, m.from + m.dir) - m.d;
    const ahead = this.cornerWithin(m, m.from + m.dir, remaining, identity);
    return !!ahead && remaining - ahead.before <= metres * this.perMeter;
  }

  /** Forward travel, tile units, that uses `distance` of path at the heading this step holds. */
  private steerForward(m: Mover, before: Mover, distance: number): number {
    const slope = before.latYaw ?? 0;
    const estimate = this.steerFrom(m, before, distance / this.perMeter / Math.hypot(1, slope));
    return distance / Math.hypot(1, (slope + estimate.slope) / 2);
  }

  /** Sideways motion is what the accepted heading makes of the forward travel actually taken. */
  private steerMoved(m: Mover, before: Mover, moved: number) {
    if (moved < 0) {
      m.lat = before.latYaw
        ? (before.lat ?? 0) + (moved / this.perMeter) * before.latYaw
        : before.lat;
      m.latYaw = before.latYaw;
      return;
    }
    const { slope, sideways } = this.steerFrom(m, before, moved / this.perMeter);
    m.lat = sideways === 0 ? before.lat : (before.lat ?? 0) + sideways;
    m.latYaw = Math.abs(slope) > 1e-6 ? slope : undefined;
  }

  /**
   * Steer the checked road shift over `travel` metres toward `remaining` metres (or straight,
   * if undefined), at most `sideLimit` metres this step. Sets the heading and returns the
   * sideways metres it produced.
   */
  private steerShift(
    m: Mover,
    before: Mover,
    travel: number,
    remaining: number | undefined,
    sideLimit: number,
  ): number {
    this.shiftSteered = true;
    if (travel <= 0) return 0;
    const limits = steerLimits(m.vehicle, (before.v ?? before.speed) / this.perMeter);
    limits.maxSlope = Math.min(ROAD_AVOID.slope, sideLimit / travel);
    const slope = before.roadYaw ?? 0;
    const step =
      remaining === undefined
        ? steerStraight(slope, travel, limits)
        : steerStep(slope, remaining, travel, limits);
    m.roadYaw = Math.abs(step.slope) > 1e-6 ? step.slope : undefined;
    return step.sideways;
  }

  /** Whoever queued up right behind a vehicle that can't go on backs off too. */
  private makeRoomBehind(index: number) {
    const leader = this.movers[index]!;
    for (let j = 0; j < this.movers.length; j++) {
      if (this.followLeaders[j] !== index) continue;
      const m = this.movers[j]!;
      const bodies = (VEHICLES[m.vehicle!].length + VEHICLES[leader.vehicle!].length) / 2;
      const apart = Math.hypot(m.x - leader.x, m.y - leader.y) / this.perMeter - bodies;
      if (apart < ROAD_AVOID.room) m.roadBackoff ??= ROAD_AVOID.room;
    }
  }
  /** When a vehicle last found no room behind it, by this tile's own time. */
  readonly cornered = new WeakMap<Mover, number>();
  /** Ask a vehicle to back up, unless it has just tried and found no room. */
  askBack(m: Mover) {
    if (this.time - (this.cornered.get(m) ?? -Infinity) < RECOVERY.backoffRetrySeconds) return;
    m.roadBackoff ??= ROAD_AVOID.room;
  }

  /** Whether a vehicle keeps behind that one. */
  waitsBehind(m: Mover, leader: Mover): boolean {
    return this.movers[this.followLeaders[this.movers.indexOf(m)] ?? -1] === leader;
  }

  /** Move a cursor back along its line, across interior vertices. Returns how far it went. */
  private reverseOnLine(m: Mover, distance: number): number {
    const start = m.dir === 1 ? this.first(m.line) : this.last(m.line);
    let left = distance;
    while (left > m.d && m.from !== start) {
      left -= m.d;
      m.from -= m.dir;
      m.d = this.segment(m.from, m.from + m.dir);
    }
    const last = Math.min(left, m.d);
    m.d -= last;
    return distance - left + last;
  }

  /** The same, and on round the corner into the street it came from. Returns how far it went. */
  private reverse(m: Mover, distance: number): number {
    const gone = this.reverseOnLine(m, distance),
      left = distance - gone;
    return left > 1e-8 * this.perMeter && this.backRound(m)
      ? gone + this.reverseOnLine(m, left)
      : gone;
  }

  /** Puts a vehicle at the very start of its street back at the end of the one before, if it can. */
  private backRound(m: Mover): boolean {
    const { came, line, dir } = m;
    if (came === undefined || m.entered || this.junctionIndex.linkedOn(came >> 1)) return false;
    const exit = line * 2 + (dir === 1 ? 0 : 1);
    m.line = came >> 1;
    m.dir = came & 1 ? 1 : -1;
    m.from = (m.dir === 1 ? this.last(m.line) : this.first(m.line)) - m.dir;
    m.d = this.segment(m.from, m.from + m.dir);
    // It means to take the same turn again.
    m.next = exit;
    m.junctionRoute = {
      key: m.junctionRoute?.key ?? '',
      exits: [exit, ...(m.junctionRoute?.exits ?? [])],
    };
    if (m.routing) m.routing = { ...m.routing, turns: m.routing.turns - 1, plan: undefined };
    m.chosenLane = m.laneBefore ?? m.chosenLane;
    m.laneBefore = undefined;
    m.came = undefined;
    return true;
  }

  /** Those who squeeze past something that kept them for too long (`SQUEEZE`). */
  readonly squeezes = new WeakSet<object>();
  private touchesTerrain(m: Mover): boolean {
    return !!this.laneTerrain && this.groundBodies(m).some((body) => this.laneTerrain!.hits(body));
  }

  /** The body stays where it is; its displacement becomes an ordinary road shift to recover. */
  private abandonManeuver(m: Mover) {
    if (m.lat) m.roadShift = (m.roadShift ?? 0) + m.lat;
    if (m.latYaw) m.roadYaw = (m.roadYaw ?? 0) + m.latYaw;
    m.lat = m.latYaw = m.maneuver = m.laneSignal = undefined;
    m.laneCooldown = LANE.cooldown;
    m.filterRetry = FILTER.retry;
  }

  /**
   * The road shift after `travel` metres of steering out toward `side`, braking its heading to
   * reach the edge of the road straight. A narrower road can clamp a retained shift well before
   * its stored value, so this starts from the same effective lane, and its first increment moves.
   */
  private steerOut(
    m: Mover,
    before: Mover,
    side: 1 | -1,
    travel: number,
    dt: number,
  ): number | undefined {
    const spec = VEHICLES[m.vehicle!];
    const [low, high] = this.laneBounds(spec.width, before.line);
    const at = this.offsetOf(before, m);
    // Heading back to its own lane it stops there; otherwise it can use the road to the edge.
    const home = at - this.offsetOf({ ...before, roadShift: undefined }, m);
    const edge = side * home < 0 ? -home : (side > 0 ? high : low) - at;
    const stored = before.roadShift ?? 0;
    const effective =
      this.vehicleLane(before, before.line) -
      laneOffset(
        this.roadWidth(before.line),
        spec.width,
        before.chosenLane ?? before.lane,
        spec.curb,
        this.geo.oneway?.[before.line] ?? 0,
      ) -
      (before.lat ?? 0);
    const behind = this.cornerWithin(before, before.from, before.d, m);
    const remaining = this.segment(before.from, before.from + before.dir) - before.d;
    const ahead = this.cornerWithin(before, before.from + before.dir, remaining, m);
    // Active arcs keep both existing tangent offsets.
    const origin =
      (behind && before.d <= behind.after) || (ahead && remaining <= ahead.before)
        ? stored
        : effective;
    const limit = this.geo.oneway?.[before.line] ? this.roadWidth(before.line) : 1;
    const change = this.steerShift(m, before, travel, edge, ROAD_AVOID.steer * dt);
    return Math.max(-limit, Math.min(limit, origin + change));
  }

  /**
   * Plan or continue a straight reverse. Steering out needs travel, so a vehicle stopped against
   * something backs up far enough for the shortest way past to clear it: its own lane if that
   * is clear ahead, else whichever side is.
   */
  private commitBackoff(m: Mover, before: Mover, reversed: number, fits: GroundGuard) {
    if (before.roadBackoff !== undefined) {
      const left = before.roadBackoff - reversed;
      m.roadBackoff = left > 1e-6 ? left : undefined;
      return;
    }
    const limits = steerLimits(m.vehicle, 0);
    limits.maxSlope = ROAD_AVOID.slope;
    const [low, high] = this.laneBounds(VEHICLES[m.vehicle!].width, before.line);
    const at = this.offsetOf(before, m);
    const home = at - this.offsetOf({ ...before, roadShift: undefined }, m);
    const preferred: 1 | -1 =
      before.roadSteering ?? (Math.sign(before.roadShift ?? 0) > 0 ? 1 : -1);
    let side: 1 | -1 | undefined;
    let shift = 0;
    if (Math.abs(home) > 0.25 && this.clearAhead(m, before, -home, fits)) {
      side = home > 0 ? -1 : 1;
      shift = Math.abs(home);
    }
    for (let step = 0.5; side === undefined && step <= high - low; step += 0.5)
      for (const candidate of [preferred, -preferred as 1 | -1]) {
        const to = at + candidate * step;
        if (to < low || to > high || !this.clearAhead(m, before, candidate * step, fits)) continue;
        side = candidate;
        shift = step;
        break;
      }
    // No side clears fixed ground: whatever stopped it moves, so try the other way next time.
    side ??= before.roadSteering ? (-preferred as 1 | -1) : preferred;
    shift ||= ROAD_AVOID.backoffShift;
    m.roadSteering = side;
    const needed = steerLength(side * shift, before.roadYaw ?? 0, limits) + ROAD_AVOID.backoffPad;
    m.roadBackoff = Math.max(0, needed - reversed) || undefined;
  }

  /** Whether the road is clear ahead of a vehicle `shift` metres to its side, without moving it. */
  private clearAhead(m: Mover, before: Mover, shift: number, fits: GroundGuard): boolean {
    const trial = snapshotMover(m);
    let clear = true;
    for (const metres of ROAD_AVOID.backoffLook) {
      const ahead = metres * this.perMeter;
      m.d = before.d + ahead;
      m.x = before.x + before.hx * ahead;
      m.y = before.y + before.hy * ahead;
      m.roadShift = (before.roadShift ?? 0) + shift;
      m.roadYaw = m.lat = m.latYaw = undefined;
      if (!fits(m)) {
        clear = false;
        break;
      }
    }
    restoreMover(m, trial);
    return clear;
  }

  /**
   * Whether a rider has the road to steer past a leader that isn't opening the way. Steering needs
   * travel, so one already boxed in behind a stopped vehicle keeps its place.
   */
  private roomToSteerOut(m: Mover, leader: Mover, target: number): boolean {
    if (Math.max(0, (leader.v ?? leader.speed) / this.perMeter) >= LANE.rolling) return true;
    const delta = target - this.offsetOf(m),
      slope = (m.latYaw ?? 0) * (delta < 0 ? -1 : 1),
      v = (m.v ?? m.speed) / this.perMeter;
    // It brakes to the pace it goes past the queue at as it steers out.
    const { brake } = kinematicsOf(m.vehicle),
      out = squeezeLength(m.vehicle, Math.abs(delta), slope, v, FILTER.gain, brake);
    return this.followGap(m, leader) >= out;
  }

  /** Road a vehicle needs to get its full width past a stationary leader, m. */
  steerOutLength(m: Mover, leader: Mover, target: number): number {
    const at = this.offsetOf(m);
    const clear =
      this.roadEnvelope(m, undefined, target).width +
      this.roadEnvelope(leader).width +
      FOLLOW.roadGap -
      Math.abs(at - this.offsetOf(leader));
    if (clear <= 0) return 0;
    // It may be on its way over there already.
    const delta = target - at,
      slope = (m.latYaw ?? 0) * (delta < 0 ? -1 : 1),
      limits = steerLimits(m.vehicle, (m.v ?? m.speed) / this.perMeter);
    return clearLength(clear, Math.abs(delta), slope, limits) + 1;
  }

  /** Metres from a vehicle's nose to its minimum following gap behind `leader`, straight. */
  private followGap(m: Mover, leader: Mover): number {
    const next = leader.line === m.line ? undefined : this.plainJoint(m);
    return (
      (leader.dir * this.along[leader.from]! + leader.d) / this.perMeter +
      (next ? next.left - next.entry : (-m.dir * this.along[m.from]! - m.d) / this.perMeter) -
      (VEHICLES[m.vehicle!].length + VEHICLES[leader.vehicle!].length) / 2 -
      FOLLOW.minGap -
      crewRoom(leader)
    );
  }

  private finishLateral(m: Mover, _before: Mover) {
    const state = m.maneuver;
    if (!state) return;
    if (state.kind === 'filter' || state.kind === 'pass') return;
    // Completion and retained displacement share the continuity numerical-noise tolerance.
    if (Math.abs(this.maneuverOffset(m) - this.offsetOf(m)) > 1e-8 || m.latYaw !== undefined)
      return;
    const accepted = this.offsetOf(m);
    m.chosenLane = state.target;
    m.lat = undefined;
    const residual = accepted - this.offsetOf(m);
    m.lat = Math.abs(residual) > 1e-8 ? residual : undefined;
    m.maneuver = undefined;
    m.laneSignal = undefined;
    m.laneCooldown = LANE.cooldown;
  }

  /** The roads a vehicle can get to within `metres`, its own first, then nearest first. */
  private roadsAhead(m: Mover, metres: number): RoadAhead[] {
    const own = m.line * 2 + (m.dir === 1 ? 0 : 1);
    const roads: RoadAhead[] = [
      { code: own, along: this.along[m.from]! + m.dir * m.d, at: 0, route: [] },
    ];
    for (let i = 0; i < roads.length && roads.length < 40; i++) {
      const { code, along, at, route } = roads[i]!,
        line = code >> 1,
        vertex = code & 1 ? this.first(line) : this.last(line);
      const there = at + Math.abs(this.along[vertex]! - along) / this.perMeter;
      if (there >= metres) continue;
      const options = this.exitOptions({ kind: 'vehicle', line, dir: code & 1 ? -1 : 1 }, vertex);
      const settled = i === 0 ? (m.routing?.plan?.exit ?? m.next) : undefined;
      for (const exit of options)
        if (settled === undefined || exit === settled)
          roads.push({
            code: exit,
            along: this.directedExit(exit, vertex).along,
            at: there,
            route: [...route, exit],
          });
    }
    return roads.sort((a, b) => a.at - b.at);
  }

  /** Someone who stands elsewhere now has nothing to do with what was in their way before. */
  private relocated(m: Mover) {
    m.waiting = 0;
    this.blockedProgress.delete(m);
    this.walkerRecoveryProgress.delete(m);
    this.recoverySearchRetry.delete(m);
    this.overtaking.forget(m);
  }

  /** Whether a curb is clear of junctions, lights, crossings, road ends and parked vehicles. */
  private curbside({ road: line, along, x, y }: CurbSpot): boolean {
    const pm = this.perMeter;
    return (
      this.quietStreet(line, along, HAILING.clear) &&
      !this.parked.some(
        (p) => Math.hypot(p.x - x, p.y - y) / pm < VEHICLES[p.vehicle].length / 2 + HAILING.parked,
      )
    );
  }
  /** Whether a street is clear of junctions, lights, crossings and its ends for so many m each way. */
  quietStreet(line: number, along: number, clear: number): boolean {
    const pm = this.perMeter,
      reach = clear * pm,
      room = [along, this.lineLength(line) - along] as const;
    if (Math.min(...room) < reach) return false;
    for (const i of [0, 1] as const)
      if (room[i] < HAILING.deadEnd * pm && !this.continuesRoad(line, i === 0)) return false;
    const middle = this.pointAt(line, along);
    return (
      !this.junctionIndex.near(line, along, reach) &&
      !this.signals.near(line, along, reach) &&
      !this.railCrossings.near(line, along, reach) &&
      !this.narrows?.near(line, along, reach) &&
      !this.pedestrianCrossings.near(line, { x: middle.x / pm, y: middle.y / pm }, clear)
    );
  }

  /** Next protected approach in metres; following room is deliberately excluded. */
  roadProtectedRoom(m: Mover, table: JunctionTable): number {
    let room = this.lineLength(m.line) / this.perMeter - this.travelled(m);
    room = Math.min(room, this.signals.protectedRoom(m) / this.perMeter);
    room = Math.min(room, this.railCrossings.protectedRoom(m) / this.perMeter);
    if (this.narrows) room = Math.min(room, this.narrows.room(m));
    for (const r of table.holds(m)) {
      if (r.inside) return 0;
      if (r.movement.ahead >= -JUNCTION.insideToleranceM * this.perMeter)
        room = Math.min(room, Math.max(0, r.movement.ahead / this.perMeter));
    }
    const site = this.scenes.services.get(m)?.site;
    if (site?.road === m.line && site.direction === m.dir) {
      const ahead = ((site.x - m.x) * m.hx + (site.y - m.y) * m.hy) / this.perMeter;
      if (ahead >= 0) room = Math.min(room, ahead);
    }
    return room;
  }

  /** Project the accepted physical body onto its current travel axes. */
  private roadEnvelope(m: Mover, out = { length: 0, width: 0 }, future?: number) {
    const spec = VEHICLES[m.vehicle!],
      pose = this.pose(m, this.envelopePose);
    const length = spec.length;
    const width = spec.width;
    const along = Math.abs(pose.hx * m.hx + pose.hy * m.hy);
    const across = Math.abs(-pose.hy * m.hx + pose.hx * m.hy);
    // A rider who waits to go back in keeps straight on until then.
    const held = m.maneuver?.kind === 'filter' && m.maneuver.returning;
    const lateral =
      (!!m.maneuver || future !== undefined) &&
      (!!m.latYaw ||
        (!held && Math.abs((future ?? this.maneuverOffset(m)) - this.offsetOf(m)) > 1e-6));
    out.length = Math.max(
      (along * length + across * width) / 2,
      lateral ? (Math.cos(Math.PI / 12) * length + Math.sin(Math.PI / 12) * width) / 2 : 0,
    );
    out.width = Math.max(
      (along * width + across * length) / 2,
      lateral ? (Math.cos(Math.PI / 12) * width + Math.sin(Math.PI / 12) * length) / 2 : 0,
    );
    return out;
  }

  /** Full lateral sweep plus both longitudinal gaps, in metres and m/s. */
  roadGapSafe(
    m: Mover,
    target: number,
    continuing = false,
    /** Someone ahead whose side it is past by the time it gets there (`clearsLeader`). */
    cleared?: Mover,
    /** It isn't turned yet, but would be all the way over. */
    turned = false,
  ): boolean {
    const at = this.offsetOf(m),
      body = this.roadEnvelope(m, undefined, turned ? target : undefined);
    const progress = (m.dir * this.along[m.from]! + m.d) / this.perMeter;
    const velocity = Math.max(0, (m.v ?? m.speed) / this.perMeter);
    // The groups are this step's from its start, and whoever leads may have gone over since.
    const next = this.plainJoint(m);
    for (const code of next
      ? [m.line * 2 + (m.dir === 1 ? 1 : 0), next.line * 2 + (next.dir === 1 ? 1 : 0)]
      : [m.line * 2 + (m.dir === 1 ? 1 : 0)])
      for (const index of this.trafficGroups.get(code) ?? []) {
        const other = this.movers[index]!;
        if (other === m || other === cleared) continue;
        const along = (other.dir * this.along[other.from]! + other.d) / this.perMeter;
        let separation;
        if (other.line === m.line && other.dir === m.dir) separation = along - progress;
        else if (next && other.line === next.line && other.dir === next.dir)
          separation = next.left + along - next.entry;
        else continue;
        if (!this.roadGapClear(m, other, separation, at, target, body, velocity, continuing))
          return false;
      }
    // All passed junctions matter, including interior vertices and routes the mover did not take.
    // The road population's stopping/body bound excludes distant approaches before pose queries.
    const exit = m.line * 2 + (m.dir === 1 ? 0 : 1);
    const start = m.dir === 1 ? this.first(m.line) : this.last(m.line);
    for (let vertex = m.from; m.dir === 1 ? vertex >= start : vertex <= start; vertex -= m.dir) {
      const travelled = (m.dir * (this.along[m.from]! - this.along[vertex]!) + m.d) / this.perMeter;
      if (travelled > body.length + this.roadRearReachM + 1e-6) break;
      for (const arm of this.roadVertices.get(this.endKey(vertex)) ?? []) {
        if (arm.code >> 1 === m.line) continue;
        for (const index of this.trafficGroups.get(arm.code) ?? []) {
          const other = this.movers[index]!;
          if ((other.routing?.plan?.exit ?? other.next) !== exit) continue;
          const remaining =
            (other.dir * (this.along[arm.vertex]! - this.along[other.from]!) - other.d) /
            this.perMeter;
          if (remaining < -JUNCTION.insideToleranceM) continue;
          if (
            !this.roadGapClear(
              m,
              other,
              -remaining - travelled,
              at,
              target,
              body,
              velocity,
              continuing,
              true,
            )
          )
            return false;
        }
      }
    }
    return true;
  }

  private roadGapClear(
    m: Mover,
    other: Mover,
    separation: number,
    at: number,
    target: number,
    body: { length: number; width: number },
    velocity: number,
    continuing: boolean,
    incoming = false,
  ): boolean {
    const peerVelocity =
      this.inspected === other ? 0 : Math.max(0, (other.v ?? other.speed) / this.perMeter);
    const required =
      FOLLOW.minGap +
      (separation >= 0
        ? continuing
          ? Math.max(0, (velocity ** 2 - peerVelocity ** 2) / (2 * kinematicsOf(m.vehicle).brake))
          : FOLLOW.headway * velocity
        : Math.max(
            0,
            (peerVelocity ** 2 - velocity ** 2) / (2 * kinematicsOf(other.vehicle).brake),
          ));
    const spec = VEHICLES[other.vehicle!];
    // A projected half-length cannot exceed half the sum of the physical sides at any yaw.
    // This bounds the exact gap inequalities before constructing a distant actor's pose.
    if (Math.abs(separation) > required + body.length + (spec.length + spec.width) / 2 + 1e-6)
      return true;
    const peerPose = incoming ? this.pose(other, this.leaderPose) : undefined;
    const offset = peerPose
        ? ((peerPose.x - m.x) * -m.hy + (peerPose.y - m.y) * m.hx) / this.perMeter
        : this.offsetOf(other),
      peer = this.roadEnvelope(other);
    let future = other.maneuver ? this.maneuverOffset(other) : offset;
    if (incoming) {
      const state = other.maneuver;
      future = state
        ? this.vehicleLane({ ...other, chosenLane: state.target }, m.line)
        : this.vehicleLane(other, m.line) + (other.lat ?? 0);
      if (state?.kind === 'filter' && state.corridor !== undefined) {
        const layout = this.directionalLanes(m.line);
        future =
          layout.count === 1
            ? layout.start + layout.span - spec.width / 2 - ROAD_MARGIN_M
            : layout.start + layout.span * state.corridor;
      }
      future += other.roadShift ?? 0;
      const along = Math.abs(other.hx * m.hx + other.hy * m.hy),
        across = Math.abs(other.hy * m.hx - other.hx * m.hy);
      const length = peer.length,
        width = peer.width;
      peer.length = Math.max(length, along * length + across * width);
      peer.width = Math.max(width, along * width + across * length);
    }
    const lateral = Math.max(
      Math.min(at, target) - Math.max(offset, future),
      Math.min(offset, future) - Math.max(at, target),
    );
    if (lateral >= body.width + peer.width + FOLLOW.roadGap) return true;
    const gap = Math.abs(separation) - body.length - peer.length;
    if (gap < FOLLOW.minGap) return false;
    if (separation >= 0) {
      if (!continuing && gap + 1e-8 < FOLLOW.minGap + FOLLOW.headway * velocity) return false;
      const lead =
        this.inspected === other ? 0 : Math.max(0, (other.v ?? other.speed) / this.perMeter);
      if (
        continuing &&
        approach(gap - FOLLOW.minGap, lead, kinematicsOf(m.vehicle).brake) + 1e-8 < velocity
      )
        return false;
    } else {
      const rearSpeed =
        this.inspected === other ? 0 : Math.max(0, (other.v ?? other.speed) / this.perMeter);
      if (
        approach(gap - FOLLOW.minGap, velocity, kinematicsOf(other.vehicle).brake) + 1e-8 <
        rearSpeed
      )
        return false;
    }
    return true;
  }

  /** The lane a vehicle is taken to be in instead of its own, while `laneTargetOffset` asks. */
  private supposedLane: number | undefined;
  /** Where a vehicle would drive just now in the lane of that `preference`, m right of centre. */
  laneTargetOffset(m: Mover, preference: number): number {
    this.supposedLane = preference;
    const normal = this.laneBeside(m);
    this.supposedLane = undefined;
    const offset = this.scenes.hasCurbScenes
      ? this.scenes.offset(m, normal, this.curbLane(m))
      : normal;
    return this.shiftedOffset(m, offset);
  }

  private filterCap(m: Mover, clock: number): number {
    const queue = m.maneuver?.queueSpeed ?? 0;
    // With nobody beside it any more, and no light to stop at, it goes as fast as it likes.
    if (queue === Infinity && !this.signals.redAhead(m, clock)) return m.speed;
    return Math.min(m.speed / this.perMeter, queue + FILTER.gain, FILTER.max) * this.perMeter;
  }

  /** An inherited too-small source gap already fails every full-sweep entry check. */
  private roadSourceBlocked(index: number): boolean {
    if (this.caps[index] !== 0) return false;
    const m = this.movers[index]!,
      j = this.followLeaders[index]!;
    if (j < 0) return false;
    const leader = this.movers[j]!;
    if (leader.line !== m.line || leader.dir !== m.dir) return false;
    // This cheap branch is only for straight accepted poses. Curves and existing maneuvers
    // retain the full projection/sweep query, including every source and rear follower.
    if (
      m.maneuver ||
      leader.maneuver ||
      m.roadYaw ||
      leader.roadYaw ||
      m.latYaw ||
      leader.latYaw ||
      m.came !== undefined ||
      leader.came !== undefined ||
      m.routing?.plan ||
      leader.routing?.plan ||
      m.next !== undefined ||
      leader.next !== undefined ||
      this.last(m.line) - this.first(m.line) !== 1
    )
      return false;
    const gap =
      (leader.dir * this.along[leader.from]! + leader.d - m.dir * this.along[m.from]! - m.d) /
        this.perMeter -
      (VEHICLES[m.vehicle!].length + VEHICLES[leader.vehicle!].length) / 2;
    return gap < FOLLOW.minGap - 1e-6;
  }

  /** Queue identity can change as the rider passes; its velocity remains meaningful meanwhile. */
  /** Whether nobody would have to brake for a rider who goes back in before them. */
  private wellAhead(m: Mover, group: readonly number[], lane: number, progress: number): boolean {
    return group.every((index) => {
      const peer = this.movers[index]!,
        behind = progress - this.progressOf(peer),
        gap = behind - (VEHICLES[m.vehicle!].length + VEHICLES[peer.vehicle!].length) / 2;
      const velocity = Math.max(0, (peer.v ?? peer.speed) / this.perMeter);
      return (
        behind <= 0 ||
        velocity < LANE.rolling ||
        gap > FOLLOW.minGap + extraGap(peer) + (FOLLOW.headway + extraHeadway(peer)) * velocity ||
        Math.abs(this.offsetOf(peer) - lane) >=
          (VEHICLES[m.vehicle!].width + VEHICLES[peer.vehicle!].width) / 2 + FOLLOW.roadGap
      );
    });
  }
  /** How much road a rider needs before the next stop to set out past the queue, m: less at a red light. */
  private filterRoom(m: Mover, clock: number) {
    return this.signals.redAhead(m, clock) ? FILTER.least : FILTER.clear;
  }
  private updateFilter(index: number, table: JunctionTable, clock: number) {
    const m = this.movers[index]!;
    if (m.kind !== 'vehicle' || !twoWheels(m)) return;
    let state = m.maneuver;
    if (state && state.corridor === undefined && state.kind !== 'filter') {
      // Whoever has given up a change of lanes before a red light can still go in between.
      if (!state.returning || !this.signals.redAhead(m, clock)) return;
      state = undefined;
    }
    if (
      !state &&
      (this.followLeaders[index]! < 0 ||
        // Blind, it only goes round whoever has stopped at the roadside.
        (this.blind(m) && !this.scenes.held(this.movers[this.followLeaders[index]!]!)) ||
        (m.filterRetry ?? 0) > 0 ||
        (m.roadScan ?? 0) > 0 ||
        // A rider commits while there is still road left to steer out in.
        ((m.v ?? m.speed) / this.perMeter > FILTER.max &&
          this.followGap(m, this.movers[this.followLeaders[index]!]!) > FILTER.reach) ||
        m.roadShift !== undefined ||
        m.curveLengthM !== undefined ||
        this.scenes.merging(m) ||
        this.roadSourceBlocked(index) ||
        this.roadProtectedRoom(m, table) <= this.filterRoom(m, clock))
    )
      return;
    const refresh = !state || (m.roadScan ?? 0) <= 0;
    if (refresh) m.roadScan = 0.5;
    const group = this.trafficGroups.get(m.line * 2 + (m.dir === 1 ? 1 : 0)) ?? [];
    const at = this.offsetOf(m),
      layout = this.directionalLanes(m.line);
    const original = this.laneTargetOffset(m, m.chosenLane ?? m.lane);
    const progress = (m.dir * this.along[m.from]! + m.d) / this.perMeter;
    let queue: Mover | undefined,
      nearest = Infinity,
      passed = true;
    const reference = state ? original : at;
    if (refresh)
      for (const j of group) {
        const peer = this.movers[j]!;
        if (peer === m || peer.line !== m.line || peer.dir !== m.dir || twoWheels(peer)) continue;
        const ahead = this.progressOf(peer) - progress,
          separation = Math.abs(ahead);
        if (
          ahead < FILTER.queue &&
          ahead > -(VEHICLES[m.vehicle!].length + VEHICLES[peer.vehicle!].length) / 2
        )
          passed = false;
        if (
          separation > 60 ||
          separation >= nearest ||
          Math.abs(reference - this.offsetOf(peer)) >=
            (VEHICLES[m.vehicle!].width + VEHICLES[peer.vehicle!].width) / 2 + FOLLOW.roadGap
        )
          continue;
        nearest = separation;
        queue = peer;
      }
    const velocity =
      state && refresh && passed
        ? Infinity
        : queue
          ? this.inspected === queue
            ? 0
            : Math.max(0, (queue.v ?? queue.speed) / this.perMeter)
          : state?.queueSpeed;
    if (state) {
      if (velocity !== undefined && velocity !== state.queueSpeed) {
        state = { ...state, queueSpeed: velocity };
        m.maneuver = state;
      }
      // Before a red light it is as far as it gets.
      if (refresh && state.front !== undefined && (m.v ?? 0) < DRIVER.standing * this.perMeter)
        this.overtakes.front(m, queue);
      const transit = this.scenes.services.get(m)?.site;
      const request =
        state.returning ||
        (velocity ?? 0) > FILTER.leave ||
        this.narrows?.room(m) === 0 ||
        (transit?.road === m.line && this.roadProtectedRoom(m, table) < FILTER.clear);
      if (request && state.kind === 'filter') {
        if (
          // Not with a junction right ahead or in it.
          this.roadProtectedRoom(m, table) > FILTER.least &&
          this.wellAhead(m, group, original, progress) &&
          this.roadGapSafe(m, original)
        ) {
          m.maneuver = {
            ...state,
            kind: 'return',
            target: m.chosenLane ?? m.lane,
            returning: true,
          };
          if (Math.abs(original - at) > 1e-6) m.laneSignal = original < at ? 'left' : 'right';
        } else if (!state.returning) m.maneuver = { ...state, returning: true };
      } else if (state.kind === 'return' && !this.roadGapSafe(m, original, true)) {
        m.maneuver = { ...state, kind: 'filter', returning: true };
      }
      return;
    }
    const leaderIndex = this.followLeaders[index]!,
      red = this.signals.redAhead(m, clock);
    if (
      leaderIndex < 0 ||
      !queue ||
      // Behind riders alone there is no queue to pass.
      passed ||
      velocity === undefined ||
      velocity >= (red ? FILTER.leave : FILTER.enter) ||
      ((m.v ?? m.speed) / this.perMeter > FILTER.max &&
        this.followGap(m, this.movers[leaderIndex]!) > FILTER.reach) ||
      (m.filterRetry ?? 0) > 0 ||
      m.roadShift !== undefined ||
      m.curveLengthM !== undefined ||
      this.scenes.merging(m) ||
      this.roadProtectedRoom(m, table) <= this.filterRoom(m, clock)
    )
      return;
    // Where the next lane is free it takes that instead (`updateLane`).
    if (layout.count > 1) {
      const lanes = this.lanesFor(index, layout);
      // At a red light only one that nobody stands in up to the line.
      const taken = (lane: number) =>
        group.some((j) => {
          const peer = this.movers[j]!,
            ahead = this.progressOf(peer) - progress;
          return (
            ahead > 0 &&
            ahead < FILTER.queue &&
            !twoWheels(peer) &&
            laneIndex(peer.chosenLane ?? peer.lane, layout.count) === lane
          );
        });
      // And only while there is road left to change lanes in: later it goes in between.
      const leader = this.movers[leaderIndex]!;
      const free = (lane: number) =>
        !taken(lane) &&
        this.reachesLane(
          m,
          this.laneTargetOffset(m, (lane + 0.5) / layout.count),
          this.laneRoom(m, table) - LANE.clear,
          leader,
        );
      if (red ? lanes.some(free) : lanes.length) return;
    }
    const leaderAhead = this.progressOf(this.movers[leaderIndex]!) - progress;
    for (const { corridor, reach } of this.filterCorridors(m, group, progress, at)) {
      // Not to stand behind the same one again.
      if (reach < leaderAhead) continue;
      const candidate: RoadManeuver = {
        kind: 'filter',
        target: m.chosenLane ?? m.lane,
        corridor,
        queueSpeed: velocity,
      };
      const fit = this.filterCorridor(m, candidate);
      if (!fit) continue;
      const half = VEHICLES[m.vehicle!].width / 2;
      const { offset, maneuver: chosen } = fit;
      let clear = true;
      for (const j of group) {
        const peer = this.movers[j]!;
        const ahead = this.progressOf(peer) - progress;
        if (
          peer === m ||
          ahead > reach ||
          // They go one behind the other, and those they have passed are no matter.
          (twoWheels(peer) && peer.maneuver?.corridor !== undefined) ||
          ahead < -VEHICLES[peer.vehicle!].length
        )
          continue;
        if (
          Math.abs(offset - this.offsetOf(peer)) <
          half + this.roadEnvelope(peer).width + FOLLOW.roadGap
        ) {
          clear = false;
          break;
        }
      }
      if (
        !clear ||
        !this.roadGapSafe(m, offset) ||
        !this.roomToSteerOut(m, this.movers[leaderIndex]!, offset)
      )
        continue;
      m.maneuver = chosen;
      m.laneSignal = offset < at ? 'left' : 'right';
      m.lanePatience = undefined;
      return;
    }
  }

  /** Count final simulation outcomes once, including a step whose every guard trial failed. */
  private recordFilterStep(m: Mover, before: Mover) {
    const state = m.maneuver;
    if (state?.kind !== 'filter') return;
    const displaced =
      Math.abs((m.lat ?? 0) - (before.lat ?? 0)) > 1e-8 ||
      Math.hypot(m.x - before.x, m.y - before.y) > 1e-8 * this.perMeter;
    const blocked = displaced ? 0 : (state.blocked ?? 0) + 1;
    if (blocked !== (state.blocked ?? 0) || (blocked >= 2 && !state.returning))
      m.maneuver = { ...state, blocked, returning: state.returning || blocked >= 2 };
    if (blocked >= 2) m.filterRetry = FILTER.retry;
  }

  /** Road left to change lanes in, m: on past a plain joint too, where as many go on straight. */
  private laneRoom(m: Mover, table: JunctionTable): number {
    const room = this.roadProtectedRoom(m, table);
    if (room + 1e-6 < this.lineLength(m.line) / this.perMeter - this.travelled(m)) return room;
    const next = this.plainJoint(m);
    return next ? room + this.lineLength(next.line) / this.perMeter : room;
  }
  /**
   * The street that a vehicle's own goes on in, near the end of it: straight, with as many lanes and
   * no other to turn into. `left` is the road up to there, `entry` where it comes in, m.
   */
  private plainJoint(
    m: Mover,
  ): { line: number; dir: 1 | -1; left: number; entry: number } | undefined {
    const exit = m.routing?.plan?.exit ?? m.next;
    if (exit === undefined || exit < 0) return;
    const left = this.lineLength(m.line) / this.perMeter - this.travelled(m);
    if (left > LANE.look) return;
    const line = exit >> 1,
      dir = exit & 1 ? -1 : 1,
      end = this.endOf(m);
    if (
      (this.roadVertices.get(this.endKey(end))?.length ?? 0) !== 2 ||
      this.directionalLanes(line).count !== this.directionalLanes(m.line).count ||
      !this.straightOn(m.line, m.dir, line, dir)
    )
      return;
    const entry = (dir * this.directedExit(exit, end).along) / this.perMeter;
    return { line, dir, left, entry };
  }
  private endOf(m: Mover): number {
    return m.dir === 1 ? this.last(m.line) : this.first(m.line);
  }

  /**
   * How a vehicle would get on with its body `target` m right of the centre line, m/s: behind the
   * nearest ahead on its street, or at the start of the next one where it goes straight on.
   */
  private flowAt(index: number, target: number, wanted: number): number {
    const m = this.movers[index]!,
      half = VEHICLES[m.vehicle!].width / 2 + FOLLOW.roadGap,
      long = VEHICLES[m.vehicle!].length / 2 + FOLLOW.minGap;
    let flow = wanted;
    const behind = (j: number, ahead: number, at: number) => {
      const o = this.movers[j]!;
      if (o === m || ahead <= 0) return;
      const spec = VEHICLES[o.vehicle!],
        future = o.maneuver && !o.maneuver.returning ? this.maneuverOffset(o) : at;
      if (
        Math.max(Math.min(at, future) - target, target - Math.max(at, future)) >=
        half + spec.width / 2
      )
        return;
      const lead = this.inspected === o ? 0 : Math.max(0, o.v ?? o.speed) / this.perMeter;
      flow = Math.min(flow, laneFlow(wanted, ahead - long - spec.length / 2, lead));
    };
    const here = this.progress[index]!;
    for (const j of this.trafficGroups.get(m.line * 2 + (m.dir === 1 ? 1 : 0)) ?? []) {
      const ahead = this.progress[j]! - here;
      if (ahead > LANE.look) break;
      behind(j, ahead, this.offsets[j]!);
    }
    const exit = m.routing?.plan?.exit ?? m.next;
    const left = this.lineLength(m.line) / this.perMeter - this.travelled(m);
    if (exit === undefined || exit < 0 || left > LANE.look) return flow;
    const line = exit >> 1,
      dir = exit & 1 ? -1 : 1;
    if (!this.straightOn(m.line, m.dir, line, dir)) return flow;
    const entry = (dir * this.directedExit(exit, this.endOf(m)).along) / this.perMeter;
    for (const j of this.trafficGroups.get(line * 2 + (dir === 1 ? 1 : 0)) ?? []) {
      const ahead = left + this.progress[j]! - entry;
      if (ahead > LANE.look) break;
      behind(j, ahead, this.offsets[j]!);
    }
    return flow;
  }

  /** The lane on the side of the turn that a vehicle takes at the end of its street, if any. */
  private turnLane(m: Mover, count: number): number | undefined {
    const left = this.lineLength(m.line) / this.perMeter - this.travelled(m);
    if (left > LANE.turn || !m.routing || !this.curvable[m.line]) return;
    const end = this.endOf(m),
      { side } =
        m.routing.plan ?? this.plannedExit(m, end, this.exitOptions(m, end), true) ?? ({} as { side?: 'left' }); // prettier-ignore
    return side === 'left' ? 0 : side === 'right' ? count - 1 : undefined;
  }

  /** The lanes a vehicle would change to now, the best first (lane-choice.ts). */
  private lanesFor(index: number, layout: { count: number }): number[] {
    const m = this.movers[index]!,
      lane = laneIndex(m.chosenLane ?? m.lane, layout.count),
      wanted = this.cruise(m) / this.perMeter;
    const flow: number[] = [];
    for (let to = 0; to < layout.count; to++)
      flow.push(
        Math.abs(to - lane) > 1
          ? 0
          : this.flowAt(index, this.laneTargetOffset(m, (to + 0.5) / layout.count), wanted),
      );
    // Those who turn round at a dead end, or take turns past something, do it one after the other,
    // all out of the same lane.
    if (
      (this.endpointRoom(m) ?? Infinity) < LANE.look * this.perMeter ||
      (this.narrows && !this.geo.oneway?.[m.line] && this.narrows.room(m) < LANE.look)
    )
      return lanesWanted(lane, layout.count - 1, flow, 0);
    // Blind, it passes nobody who drives.
    const leader = this.movers[this.followLeaders[index]!],
      stands = leader && Math.abs(leader.v ?? leader.speed) < LANE.rolling * this.perMeter,
      passes = stands || !this.blind(m);
    return lanesWanted(
      lane,
      homeLane(m.vehicle!, m.lane, layout.count),
      flow,
      passes ? wanted : 0,
      this.turnLane(m, layout.count),
    );
  }

  /**
   * Whether a vehicle that pulls out now is clear of its leader's side before it gets there. One on its
   * way already may go so much faster than that takes (`pullOutPace`).
   */
  private clearsLeader(m: Mover, leader: Mover, target: number, spare = 1): boolean {
    const v = Math.max(0, m.v ?? m.speed) / this.perMeter / (spare + 1e-6),
      lead = this.inspected === leader ? 0 : Math.max(0, leader.v ?? leader.speed) / this.perMeter;
    if (lead >= v && lead >= LANE.rolling) return true;
    return (
      this.followGap(m, leader) >=
      this.steerOutLength(m, leader, target) * (1 - (v ? Math.min(1, lead / v) : 0))
    );
  }

  /** Nobody waits for a lane any more, nor shows that they do. */
  private settleLane(m: Mover) {
    if (m.lanePatience === undefined) return;
    m.lanePatience = undefined;
    m.laneSignal = undefined;
  }

  private updateLane(index: number, dt: number, table: JunctionTable, held: boolean) {
    const m = this.movers[index]!;
    if (!m.vehicle || m.kind !== 'vehicle') return;
    const state = m.maneuver;
    if (state) {
      if (state.kind === 'filter' || state.corridor !== undefined || state.shift !== undefined)
        return;
      this.continueLane(index, state, table);
      return;
    }
    // Between two looks there is only something to give up.
    if ((m.laneCooldown ?? 0) > 0 && m.lanePatience === undefined) return;
    const layout = this.directionalLanes(m.line);
    if (
      layout.count < 2 ||
      !hasTurnSignals(m.vehicle) ||
      held ||
      m.roadShift !== undefined ||
      m.curveLengthM !== undefined ||
      (m.guardWait ?? 0) > 0 ||
      this.scenes.merging(m) ||
      this.emergencyOffsets.has(m) ||
      this.zipper.holds(m) ||
      this.roadSourceBlocked(index)
    ) {
      this.settleLane(m);
      return;
    }
    if ((m.laneCooldown ?? 0) > 0) return;
    m.laneCooldown = LANE.every;
    const lanes = this.lanesFor(index, layout);
    if (!lanes.length) {
      this.settleLane(m);
      return;
    }
    const at = this.offsetOf(m),
      lane = laneIndex(m.chosenLane ?? m.lane, layout.count),
      limits = steerLimits(m.vehicle, Math.max(this.lanePace(m), 0)),
      room = this.laneRoom(m, table) - LANE.clear;
    const reachable = lanes
      .map((to) => {
        const preference = (to + 0.5) / layout.count;
        return { to, preference, target: this.laneTargetOffset(m, preference) };
      })
      .filter(({ target }) => steerLength(target - at, 0, limits) <= room + 1e-8);
    if (!reachable.length) {
      this.settleLane(m);
      return;
    }
    const waited = (m.lanePatience ?? 0) + LANE.every;
    m.lanePatience = waited;
    m.laneSignal = reachable[0]!.to < lane ? 'left' : 'right';
    const j = this.followLeaders[index]!,
      line = j >= 0 ? this.movers[j]!.line : undefined,
      leader =
        line === m.line || (line !== undefined && line === this.plainJoint(m)?.line)
          ? this.movers[j]!
          : undefined;
    // Pulling out takes road, so there is no waiting for someone who stands.
    const stands = leader && Math.abs(leader.v ?? leader.speed) < LANE.rolling * this.perMeter;
    if (!stands && waited + 1e-8 < lanePatience(m.vehicle)) return;
    for (const { to, preference, target } of reachable) {
      const clears = leader && this.clearsLeader(m, leader, target);
      if (leader && !clears && this.sharesWay(m, leader, target)) continue;
      if (!this.roadGapSafe(m, target, false, clears ? leader : undefined, true)) continue;
      m.maneuver = { kind: 'lane', target: preference };
      m.laneSignal = to < lane ? 'left' : 'right';
      m.lanePatience = undefined;
      if (to < lane && leader?.line === m.line) this.overtakes.out(m, true);
      return;
    }
  }
  /** Whether there is road enough to change lanes in, up to `room` m ahead and to whoever is there. */
  private reachesLane(m: Mover, target: number, room: number, leader: Mover): boolean {
    const limits = steerLimits(m.vehicle, Math.max(this.lanePace(m), 0));
    return (
      steerLength(target - this.offsetOf(m), 0, limits) <= room &&
      (this.clearsLeader(m, leader, target) || !this.sharesWay(m, leader, target))
    );
  }
  /** Road to keep behind someone who stands at the curb, to get round them in the next lane, m. */
  private standOff(m: Mover, leader: Mover, table: JunctionTable): number {
    if (m.line !== leader.line || m.dir !== leader.dir || m.maneuver || !hasTurnSignals(m.vehicle))
      return 0;
    const { count } = this.directionalLanes(m.line),
      lane = laneIndex(m.chosenLane ?? m.lane, count);
    if (count < 2 || lane === 0) return 0;
    const out = this.steerOutLength(m, leader, this.laneTargetOffset(m, (lane - 0.5) / count));
    return this.laneRoom(m, table) > out + LANE.clear ? out + 0.5 : 0;
  }
  /** Speed to reckon a lane change with, m/s: whoever crawls picks up some on the way. */
  private lanePace(m: Mover): number {
    return Math.max((m.v ?? m.speed) / this.perMeter, LANE.pace);
  }
  /** Whether a vehicle ahead is in the way of one that moves over to `target`. */
  private sharesWay(m: Mover, other: Mover, target: number): boolean {
    const at = this.offsetOf(m),
      there = this.offsetOf(other);
    return (
      Math.max(Math.min(at, target) - there, there - Math.max(at, target)) <
      (VEHICLES[m.vehicle!].width + VEHICLES[other.vehicle!].width) / 2 + FOLLOW.roadGap
    );
  }

  /** Once under way a lane change is finished, unless that is unsafe, or going back is shorter. */
  private continueLane(index: number, state: RoadManeuver, table: JunctionTable) {
    const m = this.movers[index]!,
      leader = this.movers[this.followLeaders[index]!];
    const at = this.offsetOf(m),
      preference = m.chosenLane ?? m.lane,
      goal = this.laneTargetOffset(m, preference);
    if (!state.returning || (state.kind === 'lane' && state.target !== preference)) {
      const target = this.maneuverOffset(m),
        limits = steerLimits(m.vehicle, (m.v ?? m.speed) / this.perMeter);
      const across =
        Math.abs(target - at) <= Math.abs(goal - at) ||
        steerLength(target - at, m.latYaw ?? 0, limits) <= this.laneRoom(m, table);
      // Out from behind whoever leads in time it drives on, though it couldn't stay behind them.
      const cleared = () =>
        leader && state.kind === 'lane' && this.clearsLeader(m, leader, target, LANE.near)
          ? leader
          : undefined;
      // Hardly any of the way left, there is nothing to go back for.
      const there = Math.abs(target - at) < LANE.settles;
      if (across && (there || this.roadGapSafe(m, target, true, cleared()))) {
        if (state.returning) {
          m.maneuver = { ...state, returning: undefined };
          if (Math.abs(target - at) > LANE.settles) m.laneSignal = target < at ? 'left' : 'right';
        }
        return;
      }
    }
    if (this.roadGapSafe(m, goal, true)) {
      m.maneuver = { ...state, kind: 'return', target: preference, returning: true };
      // Settling may cross the lane's middle by a hair; that is no reason to signal back.
      if (Math.abs(goal - at) > LANE.settles) m.laneSignal = goal < at ? 'left' : 'right';
    } else if (state.kind === 'return' || !state.returning)
      m.maneuver = { ...state, kind: 'lane', returning: true };
  }

  /**
   * A vehicle between lanes that the guard keeps refusing isn't going anywhere yet. Traffic beside
   * it passes by where it stands, which is often what it is waiting for.
   */
  private pinned(m: Mover): boolean {
    return !!m.maneuver && (m.guardWait ?? 0) >= LANE.yieldAfter;
  }

  /** Room beside itself that a long vehicle's tail takes in a bend it is about to go round, m. */
  private tailSwing(m: Mover): number {
    const { length } = VEHICLES[m.vehicle!];
    if (length < LANE.long || m.kind !== 'vehicle' || this.directionalLanes(m.line).count < 2)
      return 0;
    const vertex = m.from + m.dir,
      left = this.segment(m.from, vertex) - m.d;
    return left <= (length + FOLLOW.laneAheadM) * this.perMeter &&
      this.cornerWithin(m, vertex, left)
      ? length * LANE.swing
      : 0;
  }

  private mergingOverlap(
    i: number,
    j: number,
    lane: number,
    envelope: (index: number) => { length: number; width: number },
    futureOffset: (index: number) => number,
    varies: (index: number) => boolean,
  ): boolean {
    const { movers, offsets } = this;
    const a = movers[i]!,
      b = movers[j]!;
    // Terrain recovery can use the clear part of the road and then return to the lane.
    // Keep a following gap throughout that maneuver, including both lateral directions.
    if (a.roadShift !== undefined || b.roadShift !== undefined) return true;
    if (a.maneuver || b.maneuver) {
      // A held return is going nowhere yet; the gap check before it moves protects that lane.
      const seeks = (o: Mover) =>
        !this.pinned(o) && !!o.maneuver && (!o.maneuver.returning || o.maneuver.kind === 'return');
      const futureA = seeks(a) ? futureOffset(i) : lane;
      const futureB = seeks(b) ? futureOffset(j) : offsets[j]!;
      const gap = Math.max(
        Math.min(lane, futureA) - Math.max(offsets[j]!, futureB),
        Math.min(offsets[j]!, futureB) - Math.max(lane, futureA),
      );
      if (gap < envelope(i).width + envelope(j).width + FOLLOW.roadGap) return true;
    }
    const mergingA = this.scenes.merging(a),
      mergingB = this.scenes.merging(b);
    // A lane that bends or meets a narrower road moves sideways: compare where it goes next.
    const bendsA = !mergingA && varies(i) && !this.pinned(a),
      bendsB = !mergingB && varies(j) && !this.pinned(b);
    const width = (VEHICLES[a.vehicle!].width + VEHICLES[b.vehicle!].width) / 2;
    if (!mergingA && !mergingB && !bendsA && !bendsB) return false;
    const futureA =
        mergingA && lane === offsets[i]
          ? this.mergeLane(a)
          : bendsA && lane === offsets[i]
            ? this.laneAhead(a)
            : lane,
      futureB = mergingB ? this.mergeLane(b) : bendsB ? this.laneAhead(b) : offsets[j]!;
    const separation = Math.max(
      Math.min(lane, futureA) - Math.max(offsets[j]!, futureB),
      Math.min(offsets[j]!, futureB) - Math.max(lane, futureA),
    );
    // Riders who are past steering out squeeze by the queue as close as anyone does.
    const settled = (o: Mover) => o.maneuver?.corridor !== undefined && !o.latYaw;
    return separation < width + (settled(a) || settled(b) ? FOLLOW.roadGap : FOLLOW.lateralPad);
  }

  private capJunction(index: number, movement: Movement, dt: number): void {
    const pm = this.perMeter;
    const ahead =
      movement.ahead >= -JUNCTION.insideToleranceM * pm
        ? movement.ahead
        : (movement.boxAhead ?? movement.ahead);
    const m = this.movers[index]!;
    if (ahead < -JUNCTION.insideToleranceM * pm) {
      // Past its stop, but not in the box yet: it brakes hard in what is left, never on the spot.
      const room = movement.line === m.line ? this.boxRoom(m, movement) : -Infinity;
      if (room < -JUNCTION.insideToleranceM * pm) return;
      const v = m.v ?? 0,
        brake = Math.max(JUNCTION.brake * pm, room > 0 ? v ** 2 / (2 * room) : Infinity);
      this.speeds[index] = 0;
      this.caps[index] = Math.min(this.caps[index]!, v > 0 ? Math.max(0, v - brake * dt) : 0);
      return;
    }
    this.speeds[index] = Math.min(this.speeds[index]!, this.stopTarget(m, ahead));
    this.caps[index] = Math.min(this.caps[index]!, Math.max(0, ahead) / dt);
  }

  /** Nearest overlapping leader, including the chosen exit when this line is clear. */
  private followLimits(
    dt: number,
    table: JunctionTable,
    diagnostics?: LifeDiagnostics,
  ): Float64Array {
    const { movers, perMeter: pm, speeds, caps, progress, offsets } = this;
    const epoch = ++this.followingEnvelopeEpoch;
    this.stepSeconds = dt;
    this.coasting = DRIVER.coast * pm * dt;
    const futureOffset = (index: number) => {
      if (this.followingManeuverEpochs[index] !== epoch) {
        this.followingManeuverOffsets[index] = this.maneuverOffset(movers[index]!);
        this.followingManeuverEpochs[index] = epoch;
      }
      return this.followingManeuverOffsets[index]!;
    };
    const envelope = (index: number) => {
      const out = (this.followingEnvelopes[index] ??= { length: 0, width: 0 });
      if (this.followingEnvelopeEpochs[index] !== epoch) {
        const m = movers[index]!;
        this.roadEnvelope(m, out, m.maneuver ? futureOffset(index) : undefined);
        this.followingEnvelopeEpochs[index] = epoch;
      }
      return out;
    };
    const varies = (index: number) => {
      if (this.followingVariesEpochs[index] !== epoch) {
        this.followingVaries[index] = this.offsetVaries(movers[index]!, FOLLOW.laneAheadM);
        this.followingVariesEpochs[index] = epoch;
      }
      return this.followingVaries[index]!;
    };
    const deadEndRoom = (index: number) => {
      if (this.followingEndEpochs[index] !== epoch) {
        this.followingEnds[index] = this.deadEndRoom(movers[index]!);
        this.followingEndEpochs[index] = epoch;
      }
      return this.followingEnds[index]!;
    };
    for (let i = 0; i < movers.length; i++) {
      const m = movers[i]!;
      speeds[i] = this.cruise(m);
      this.followLeaders[i] = -1;
      this.followTargets[i] = speeds[i]!;
      caps[i] = Infinity;
      if (this.urgentCount) speeds[i] = Math.min(speeds[i]!, this.makeWay.pace(m) * pm);
      // It only creeps on while it comes about, or the drawing would have to catch up with it.
      if (m.swing) speeds[i] = caps[i] = Math.min(speeds[i]!, SWING.pace * pm);
      const yielding = this.urgentCount && this.emergencyYielders.get(m);
      if (yielding && yielding.feasible) {
        speeds[i] = Math.min(speeds[i]!, EMERGENCY.yieldMps * pm);
        if (
          yielding.behind <= EMERGENCY.stopBehindM &&
          this.emergencyPassFits(yielding.source, m) &&
          !this.keepsIn(yielding.source, m)
        ) {
          speeds[i] = 0;
          caps[i] = 0;
        }
      }
      const room =
        m.kind === 'vehicle' && this.geo.oneway?.[m.line] ? this.oneWayEndRoom(m) : undefined;
      if (room !== undefined) {
        speeds[i] = Math.min(speeds[i]!, approach(room, 0, kinematicsOf(m.vehicle).brake * pm));
        caps[i] = room / dt;
      }
    }
    this.zipper.prepare(table, dt);
    const limit = (i: number, j: number, separation: number) => {
      const previous = speeds[i]!;
      const m = movers[i]!,
        leader = movers[j]!;
      const spec = VEHICLES[m.vehicle!],
        leaderSpec = VEHICLES[leader.vehicle!];
      let gap = separation - (spec.length + leaderSpec.length) / 2;
      if (
        m.chosenLane !== undefined ||
        leader.chosenLane !== undefined ||
        m.maneuver ||
        leader.maneuver ||
        m.lat !== undefined ||
        leader.lat !== undefined
      )
        gap = Math.min(gap, separation - envelope(i).length - envelope(j).length);
      if (
        (m.roadShift !== undefined ||
          leader.roadShift !== undefined ||
          m.latYaw ||
          leader.latYaw) &&
        // Only where they are close and head the same way: round a corner it says nothing.
        gap < FOLLOW.footprint.near &&
        m.hx * leader.hx + m.hy * leader.hy > FOLLOW.footprint.along
      ) {
        // Offset turns compress centreline progress. Leave room behind the actual rear
        // footprint so a following vehicle cannot pin a terrain recovery against its curb.
        const at = this.pose(m, this.followingPose),
          ahead = this.pose(leader, this.leaderPose);
        const front =
          (Math.abs(at.hx * m.hx + at.hy * m.hy) * spec.length +
            Math.abs(-at.hy * m.hx + at.hx * m.hy) * spec.width) /
          2;
        const rear =
          (Math.abs(ahead.hx * m.hx + ahead.hy * m.hy) * leaderSpec.length +
            Math.abs(-ahead.hy * m.hx + ahead.hx * m.hy) * leaderSpec.width) /
          2;
        gap = Math.min(
          gap,
          ((ahead.x - at.x) * m.hx + (ahead.y - at.y) * m.hy) / pm - front - rear,
        );
      }
      // A vehicle working its way out of a blockage needs road behind it to back into. Whoever is
      // in that already, or finds itself alongside, brakes hard, but not on the spot.
      const real = gap < 0 ? Infinity : Math.max(0, gap - FOLLOW.least) * pm;
      if (
        leader.roadBackoff !== undefined ||
        leader.roadSteering !== undefined ||
        (leader.terrainWait ?? 0) > 0
      )
        gap -= ROAD_AVOID.room;
      gap -= crewRoom(leader);
      const room = Math.max(0, gap - FOLLOW.minGap) * pm;
      if (room < 0.5 * pm) diagnostics?.following(m, leader);
      const wetRoad = this.scenes.raining && m.kind === 'vehicle' && !!m.vehicle;
      let targetGap: number = wetRoad ? DRIVE.rain.gap : FOLLOW.minGap;
      let headway: number = wetRoad ? DRIVE.rain.headway : FOLLOW.headway;
      const blind = this.sight.of(m);
      if (blind) {
        targetGap += blind * (DRIVE.fog.gap - targetGap);
        headway = foggyHeadway(headway, blind);
      }
      const driver = hasTemperament(m);
      if (driver) {
        targetGap += extraGap(m);
        headway += extraHeadway(m);
      }
      // To pull out past someone, a driver closes up, and behind one who stands it leaves room to.
      // Whoever is on the way out from behind it needn't fall back first, and whoever wants to be
      // keeps the road that takes.
      const pullsOut =
        m.maneuver?.kind === 'lane' &&
        !m.maneuver.returning &&
        Math.abs(
          (leader.line === m.line ? this.laneTargetOffset(m, m.maneuver.target) : futureOffset(i)) -
            offsets[j]!,
        ) >=
          (spec.width + leaderSpec.width) / 2 + FOLLOW.roadGap;
      const closes = this.passing.closesUp(m, leader);
      if (pullsOut || closes) {
        targetGap = FOLLOW.minGap;
        headway = closes ? PASSING.headway : LANE.headway;
      } else {
        targetGap = Math.max(targetGap, this.passing.hangsBack(m, leader));
        if (this.urgentCount) targetGap = Math.max(targetGap, this.makeWay.hangsBack(m, leader));
        if (
          m.kind === 'vehicle' &&
          (this.scenes.held(leader) ||
            (m.lanePatience !== undefined &&
              Math.abs(leader.v ?? leader.speed) < LANE.rolling * pm))
        )
          targetGap = Math.max(targetGap, FOLLOW.minGap + this.standOff(m, leader, table));
      }
      let clearing = false;
      // Admission reserves the physical gap; clear that box before seeking any extra room.
      if ((wetRoad || driver) && !pullsOut && (gap - targetGap) * pm < speeds[i]! * headway)
        for (const r of table.holds(m))
          if (r.inside && r.since !== undefined) {
            targetGap = FOLLOW.minGap;
            clearing = true;
            break;
          }
      let targetRoom = Math.max(0, gap - targetGap) * pm;
      // A standing driver moves off once the road ahead has visibly opened, so queues unfold.
      if (
        driver &&
        !clearing &&
        !closes &&
        targetRoom < moveOffRoom(m) * pm &&
        (m.v ?? m.speed) < DRIVER.standing * pm
      )
        targetRoom = 0;
      const target = Math.min(speeds[i]!, targetRoom / headway);
      const lead = this.inspected === leader ? 0 : (leader.v ?? leader.speed);
      // Comfortable braking cannot lower a target already below the lead speed.
      const behind =
        target <= Math.abs(lead)
          ? target
          : Math.min(
              target,
              // Whoever steers clear of it needn't brake as if it were to stay behind.
              closes || pullsOut
                ? approach(targetRoom, lead, kinematicsOf(m.vehicle).brake * pm)
                : this.stopTarget(m, targetRoom, lead),
            );
      speeds[i] = behind;
      if (closes || pullsOut) {
        // Nor at all if it is out from behind it in time.
        const out = this.steerOutLength(m, leader, futureOffset(i)),
          pace = pullOutPace(
            (m.v ?? m.speed) / pm,
            Math.max(0, lead) / pm,
            this.followGap(m, leader),
            out,
            behind / pm,
          );
        speeds[i] = Math.min(previous, pace * pm);
      }
      // Whoever goes back in before it drives off by itself: it only eases off for them.
      const now = m.v ?? m.speed;
      if (speeds[i] < now && lead >= now && this.passing.letsIn(m, leader))
        speeds[i] = Math.min(previous, Math.max(speeds[i], now - PASSING.ease * pm * dt));
      const braked = Math.min(real / dt, (m.v ?? 0) - FOLLOW.hard * pm * dt);
      caps[i] = Math.min(caps[i]!, Math.max(room / dt, braked));
      this.followLeaders[i] = j;
      if (speeds[i] + 1e-9 < previous) this.followTargets[i] = speeds[i]!;
    };
    const curbScenes = this.scenes.hasCurbScenes || movers.some((_, i) => varies(i));
    const overlaps = (i: number, j: number, lane = offsets[i]!) => {
      const a = movers[i]!,
        b = movers[j]!;
      if (this.zipper.leads(a, b)) return false;
      const behind = a.line === b.line ? this.passing.follows(a, b, lane, offsets[j]!) : undefined;
      if (behind !== undefined) return behind;
      const width =
        a.kind === 'vehicle' &&
        b.kind === 'vehicle' &&
        (a.chosenLane !== undefined ||
          b.chosenLane !== undefined ||
          a.maneuver ||
          b.maneuver ||
          a.lat !== undefined ||
          b.lat !== undefined)
          ? envelope(i).width + envelope(j).width
          : (VEHICLES[a.vehicle!].width + VEHICLES[b.vehicle!].width) / 2;
      return (
        Math.abs(lane - offsets[j]!) <
          width +
            this.tailSwing(b) +
            (a.kind === 'vehicle' && b.kind === 'vehicle' ? FOLLOW.roadGap : -FOLLOW.squeeze) ||
        (curbScenes &&
          !(
            this.urgentCount &&
            ((isUrgent(a) && this.emergencyYielders.get(b)?.source === a) ||
              (isUrgent(b) && this.emergencyYielders.get(a)?.source === b))
          ) &&
          this.mergingOverlap(i, j, lane, envelope, futureOffset, varies))
      );
    };
    for (const group of this.trafficGroups.values())
      for (let k = 0; k < group.length; k++) {
        const i = group[k]!,
          m = movers[i]!;
        // It is still the pace of its own that it was given above.
        const own = this.followTargets[i]!;
        const pace = this.tightTarget(m, this.curveTarget(m, own));
        const slow = this.humps?.target(m, pace) ?? pace;
        speeds[i] = Math.min(speeds[i]!, this.holes?.target(m, slow) ?? slow);
        // Beside a queue, a rider waits short of a dead end while anyone is ahead of it: whoever
        // is at the front turns there, and neither could with the other alongside.
        const room = deadEndRoom(i);
        if (room < FILTER.clear * pm)
          for (let n = k + 1; n < group.length; n++) {
            if (this.besideOthers(movers[group[n]!]!)) continue;
            const brake = kinematicsOf(m.vehicle).brake * pm;
            speeds[i] = Math.min(speeds[i], approach(room, 0, brake));
            caps[i] = Math.min(caps[i]!, room / dt);
            break;
          }
        let found = false;
        for (let n = k + 1; n < group.length; n++) {
          const j = group[n]!;
          // In turn, those behind a rider that got there first leave it room to turn.
          if (!overlaps(i, j) && deadEndRoom(j) > pm) continue;
          limit(i, j, progress[j]! - progress[i]!);
          found = true;
          break;
        }
        if (!found) {
          const code = m.routing?.plan?.exit ?? m.next;
          if (code !== undefined && code >= 0) {
            const line = code >> 1,
              dir = code & 1 ? -1 : 1;
            const end = m.dir === 1 ? this.last(m.line) : this.first(m.line);
            const remaining = (m.dir * this.along[end]!) / pm - progress[i]!;
            const entry = (dir * this.directedExit(code, end).along) / pm;
            const lane = m.kind === 'vehicle' ? this.vehicleLane(m, line) : 0;
            for (const j of this.trafficGroups.get(line * 2 + (dir === 1 ? 1 : 0)) ?? []) {
              // An interior entry joins ahead of traffic on the through line's
              // preceding segment. That traffic competes for its junction grant;
              // it is not an outgoing leader with negative following room.
              if (j === i || progress[j]! < entry || !overlaps(i, j, lane)) continue;
              limit(i, j, remaining + progress[j]! - entry);
              break;
            }
            // Whoever turns off elsewhere there has its tail in the way for a little longer.
            if (m.kind === 'vehicle' && remaining < FOLLOW.footprint.near)
              for (const arm of this.roadVertices.get(this.endKey(end)) ?? []) {
                if (arm.code === code || arm.code >> 1 === m.line) continue;
                const start = ((arm.code & 1 ? -1 : 1) * this.along[arm.vertex]!) / pm;
                for (const j of this.trafficGroups.get(arm.code ^ 1) ?? []) {
                  const out = progress[j]! - start;
                  if (out < 0) continue;
                  const apart = this.tailAhead(m, movers[j]!);
                  if (apart !== undefined) limit(i, j, Math.min(remaining + out, apart));
                  break;
                }
              }
          }
        }
        for (const { movement } of table.holds(m)) {
          if (!table.canEnter(m, movement.key)) this.capJunction(i, movement, dt);
        }
        this.zipper.limit(m, speeds, caps, i, dt);
      }
    return speeds;
  }

  /** How far `other`, who turns off ahead, is along the lane of `m` while its rear end is in it, m. */
  private tailAhead(m: Mover, other: Mover): number | undefined {
    const { length, width } = VEHICLES[other.vehicle!],
      at = this.pose(m, this.followingPose),
      ahead = this.pose(other, this.leaderPose);
    const along = ahead.hx * m.hx + ahead.hy * m.hy,
      across = Math.abs(ahead.hy * m.hx - ahead.hx * m.hy);
    const x = (ahead.x - at.x) / this.perMeter - (ahead.hx * length) / 2,
      y = (ahead.y - at.y) / this.perMeter - (ahead.hy * length) / 2;
    const rear = x * m.hx + y * m.hy - (across * width) / 2;
    if (rear <= 0 || along < 0.1) return;
    const side = (VEHICLES[m.vehicle!].width + along * width) / 2 + FOLLOW.roadGap;
    return Math.abs(y * m.hx - x * m.hy) < side ? rear + length / 2 : undefined;
  }

  private terminalLimits(speeds: Float64Array) {
    const pm = this.perMeter;
    const lookahead = (terminalLookaheadM ??= Math.max(
      ...VEHICLE_TYPES.map((type) =>
        terminalReach(TERMINAL.cruise, VEHICLES[type].length, kinematicsOf(type).brake),
      ),
    ));
    for (const group of this.trafficGroups.values())
      for (const i of group) {
        const m = this.movers[i]!;
        if (m.kind !== 'vehicle' || !m.vehicle) continue;
        const remaining =
          (m.dir === 1 ? this.along[this.last(m.line)]! / pm : 0) - this.progress[i]!;
        if (remaining <= lookahead || (m.v ?? m.speed) > TERMINAL.cruise * pm)
          speeds[i] = this.terminalTarget(m, speeds[i]!, remaining * pm);
      }
  }

  private prepareLocalTraffic(
    table: JunctionTable,
    clock: number,
    shows?: (kind: AgentKind) => boolean,
    near?: (x: number, y: number) => boolean,
    env?: LifeEnv,
  ) {
    const active = (m: Mover) =>
      (!shows || shows(m.kind)) &&
      (!near || near(m.x, m.y)) &&
      (!env?.levels || m.rank < moverShare(m, env.levels)) &&
      !this.scenes.hidden(m);
    this.prepareTraffic(active, env?.flood);
    table.begin(new Set([this]));
    this.requestJunctions(
      table,
      active,
      clock,
      '',
      undefined,
      this.standalonePedestrians(shows, near, env),
    );
    table.resolve(clock);
  }

  /** Already ordered actors need neither wrapper objects nor another stable sort. */
  private movementOrder(): number[] | undefined {
    const { movers } = this;
    let previousWalker = 1,
      previousWait = Infinity;
    for (const m of movers) {
      const walker = Number(isWalker(m.kind)),
        waiting = m.waiting ?? 0;
      if (walker > previousWalker || (walker === previousWalker && waiting > previousWait)) {
        return Array.from(movers.keys()).sort(
          (a, b) =>
            Number(isWalker(movers[b]!.kind)) - Number(isWalker(movers[a]!.kind)) ||
            (movers[b]!.waiting ?? 0) - (movers[a]!.waiting ?? 0) ||
            a - b,
        );
      }
      previousWalker = walker;
      previousWait = waiting;
    }
  }

  /**
   * Move everything on by `dt` seconds. `gustAt` is how hard the wind blows in a tree's crown at
   * a point (tile units), which can flush birds out of it. With `shows`, only the kinds it shows
   * move, and with `near` (tile units), only those near the view, trains aside (they run on
   * from tile to tile); the others wait where they are, unseen.
   */
  step(
    dt: number,
    gustAt?: (x: number, y: number) => number,
    shows?: (kind: AgentKind) => boolean,
    near?: (x: number, y: number) => boolean,
    env?: LifeEnv,
    guard?: GroundGuard,
    pass?: StepPass,
  ) {
    if (dt <= 0) return;
    const pedestrians = this.pedestrianLimiter(dt, pass?.pedestrians, shows, near, env);
    this.stepFrame(dt, gustAt, shows, near, env, guard, pass, pedestrians);
  }

  private clearEmojiInput(input: Partial<EmojiObservation>) {
    input.peddler = undefined;
    input.owner = undefined;
    input.mover = undefined;
    input.gatherer = undefined;
    input.wading = undefined;
    input.visit = undefined;
    input.passenger = undefined;
    input.cursorShaded = false;
  }
  private releaseEmojiInputs() {
    for (const input of this.emojiInputs) this.clearEmojiInput(input);
    this.emojiInputs.length = 0;
  }
  private emojiInput(
    owner: EmojiObservation['owner'],
    subject: EmojiObservation['subject'],
    eligible: boolean,
  ): EmojiObservation {
    const index = this.emojiInputs.length;
    const input = this.emojiInputPool[index] ?? (this.emojiInputPool[index] = {});
    input.owner = owner;
    input.subject = subject;
    input.eligible = eligible;
    input.speaking = subject === 'bird' ? false : this.momentHost.speaking(owner);
    // Required fields are populated before lending this pooled record to the observer.
    const observation = input as EmojiObservation;
    this.emojiInputs.push(observation);
    return observation;
  }
  private emojiArrival(mover: Mover): boolean {
    for (const event of this.scenes.speechEvents)
      if (event.kind === 'arrival' && event.mover === mover) return true;
    return false;
  }
  private emojiObservations(
    env: LifeEnv,
    near?: (x: number, y: number) => boolean,
    owns?: (p: { x: number; y: number }) => boolean,
  ): EmojiObservation[] {
    this.releaseEmojiInputs();
    const levels = env.emojiView?.levels ?? env.levels;
    const crowd = env.emojiView?.crowd ?? 1;
    const visible = viewIn(this.tile, env.emojiView?.bounds, 0);
    const eligible = (p: { x: number; y: number }) =>
      inTile(p) && (!owns || owns(p)) && visible(p.x, p.y) && (!near || near(p.x, p.y));
    const observations = this.emojiInputs;
    const visits = this.scenes.visits.size > 0;
    const services = this.scenes.services.size > 0;
    const arrivals = this.scenes.speechEvents.length > 0;
    for (const m of this.movers) {
      if (m.train || !EMOJI_MOVER_KINDS.has(m.kind)) continue;
      const subject = m.kind === 'vehicle' ? 'driver' : (m.kind as 'person' | 'dog' | 'cat');
      if (subject === 'person' && !m.group) continue;
      const admitted = eligible(m) && this.visibleMover(m, levels, crowd);
      if (!admitted && this.emoji.memory.get(m)?.clock === undefined) continue;
      const input = this.emojiInput(m, subject, admitted);
      input.cursorShaded = subject === 'person' && this.scenes.cursorShaded(m);
      input.mover = m;
      input.wading = this.wading;
      input.figure = m.group?.[0]?.figure;
      input.vendor = undefined;
      input.visit = visits ? this.scenes.visits.get(m) : undefined;
      input.held = services ? this.scenes.held(m) : false;
      input.passenger = services ? this.scenes.services.get(m)?.passenger : undefined;
      input.arrival = arrivals ? this.emojiArrival(m) : false;
      input.still = m.pause > 0 || (!!input.visit && this.scenes.still(m));
    }
    for (const g of this.gatherers) {
      if (g.carabao !== undefined) continue;
      const admitted = eligible(g) && (!levels || g.rank < gathererShare(g, levels) * crowd);
      if (!admitted && this.emoji.memory.get(g)?.clock === undefined) continue;
      const input = this.emojiInput(g, 'person', admitted);
      input.cursorShaded = this.scenes.cursorShaded(g);
      input.gatherer = g;
      input.wading = this.wading;
      input.figure = g.walker.figure;
      input.held = input.arrival = input.still = input.vendor = undefined;
    }
    for (const s of this.seasonalStalls.length ? this.allStalls() : this.stalls) {
      const admitted = eligible(s) && vendorAttendance(s, levels, crowd);
      if (!admitted && this.emoji.memory.get(s)?.clock === undefined) continue;
      const input = this.emojiInput(s, 'person', admitted);
      input.cursorShaded = this.scenes.cursorShaded(s);
      input.figure = 'adult';
      input.vendor = true;
      input.held = input.arrival = input.still = undefined;
    }
    for (const flock of this.birdEmojiOwners) {
      const spec = BIRD_SPECIES[flock.species];
      const share = levels ? (spec.nocturnal ? levels.night : levels.bird) : 1;
      const admitted = eligible(flock) && flock.rank < share * crowd;
      this.emojiInput(flock, 'bird', admitted);
    }
    return observations;
  }
  /** Freeze pending/active cues, but never replay an undelivered physical event. */
  freezeEmoji() {
    this.overtakes.clear();
    this.tapRequests?.clear();
    this.startled.length = 0;
    this.pointerEvents.length = 0;
    this.pointerInside = undefined;
    this.emoji.freeze();
  }
  private clearBirdEmojiOwners() {
    for (const flock of this.birdEmojiOwners) this.emoji.memory.get(flock)?.edges.clear();
    this.birdEmojiOwners.clear();
  }
  disposeEmoji() {
    this.startled.length = 0;
    this.pointerEvents.length = 0;
    this.pointerInside = undefined;
    this.clearBirdEmojiOwners();
    this.emoji.dispose();
  }
  visibleMover(m: Mover, levels: Activity | undefined, crowd: number) {
    return moverAttendance(m, levels, crowd) && !this.scenes.hidden(m);
  }
  private motionFits(
    m: Mover,
    before: Mover,
    distance: number,
    dt: number,
    guarded: boolean,
    fitsGround: GroundGuard,
    rejected: (reason: ContinuityRejection) => void,
    trial: { origin?: Pose; varies?: boolean },
  ) {
    if (
      guarded &&
      m.kind === 'vehicle' &&
      m.vehicle &&
      (m.roadShift !== undefined ||
        m.curveLengthM !== undefined ||
        (trial.varies ??= this.offsetVaries(before, distance / this.perMeter))) &&
      m.line === before.line &&
      m.from === before.from &&
      m.dir === before.dir
    ) {
      const origin = (trial.origin ??= this.pose(before, undefined, m)),
        pose = this.pose(m);
      if (
        Math.hypot(pose.x - origin.x, pose.y - origin.y) >
        Math.max(distance, m.speed * dt) + 1e-8 * this.perMeter
      )
        return false;
    }
    return fitsGround(m, before, undefined, rejected);
  }
  /** Whether the current trial has already steered its road shift. */
  private shiftSteered = false;
  private readonly standaloneGround: GroundGuard = (owner, before) =>
    !('kind' in owner) ||
    (owner.kind !== 'cat' && owner.kind !== 'dog') ||
    (this.scenes.walkable(before ?? owner, owner) &&
      this.roadTerrain.access.allows(this.groundBodies(owner)));

  private stepFrame(
    dt: number,
    gustAt?: (x: number, y: number) => number,
    shows?: (kind: AgentKind) => boolean,
    near?: (x: number, y: number) => boolean,
    env?: LifeEnv,
    guard?: GroundGuard,
    pass?: StepPass,
    pedestrianTarget?: (m: Mover, target: number) => { target: number; held: boolean },
  ) {
    if (dt <= 0) return;
    if (!env?.pointer) this.pointerInside = undefined;
    if (!env?.pointer) {
      this.catPointer = undefined;
      this.pointerEvents.length = 0;
    }
    this.tilePointer = undefined;
    if (env?.pointer) {
      const at = lngLatToTile(this.tile, ...env.pointer.lngLat);
      Object.assign(this.flockPointer, at, { cellMeters: env.pointer.cellMeters });
      this.tilePointer = this.flockPointer;
    }
    for (const dog of this.followedDogs)
      if (!env?.pointerDogs?.has(dog)) {
        if (dog.pointerDog === 'sit') {
          dog.pause = 0;
          dog.momentFacing = undefined;
        }
        delete dog.pointerDog;
        // Led into another tile, it stays where it was left: it can't walk back over the edge.
        if (dog.home && !inTile(dog.home)) dog.home = this.homeFor(dog);
        headHome(dog);
        this.followedDogs.delete(dog);
      }
    for (const dog of env?.pointerDogs ?? [])
      if (this.movers.includes(dog) && !dog.pointerDog) {
        dog.pointerDog = 'follow';
        dog.pause = 0;
        dog.lying = false;
        dog.trot = 0;
        dog.beat = dog.turning = undefined;
        dog.home ??= this.homeFor(dog);
        this.followedDogs.add(dog);
      }
    this.inspected = env?.inspecting;
    this.ownership = pass?.owns;
    this.seamLimits = pass?.seams;
    this.time += dt;
    const { rng } = this;
    const clock = env?.clock ?? this.time;
    this.crossingClock = clock;
    this.sight.step(this, env ?? {}, dt);
    const minimum = pass?.momentView?.cellWidth ?? 0;
    this.crossingMinimum = minimum;
    this.crossingWaits.beginStep();
    if (this.crossingWaits.records.length) {
      if (!guard || !pass?.crossingGuard) {
        const physical = guard ?? this.standaloneGround;
        guard = Object.assign(
          (
            owner: GroundAgent,
            before?: GroundAgent,
            reserve?: boolean,
            reject?: (reason: ContinuityRejection) => void,
          ) => {
            const trial = this.crossingWaits.prepare(owner, before, minimum);
            if (!this.crossingWaits.permits(owner, before, clock, minimum, trial)) return false;
            if (!physical(owner, before, reserve, reject)) return false;
            if (reserve !== false)
              this.crossingWaits.accept(
                owner,
                before,
                clock,
                minimum,
                () => this.movers.indexOf(owner as Mover),
                trial,
              );
            return true;
          },
          physical,
        );
      }
      for (const owner of this.movers) {
        if (
          owner === this.inspected ||
          (near && !near(owner.x, owner.y)) ||
          (pass?.owns && !pass.owns(owner))
        )
          continue;
        if (env?.levels && !isOut(owner, env.levels)) this.crossingWaits.stepAside(owner);
        else this.crossingWaits.tick(owner, dt, clock, minimum, guard);
      }
      for (const owner of this.gatherers) {
        if (
          owner === this.inspected ||
          (near && !near(owner.x, owner.y)) ||
          (pass?.owns && !pass.owns(owner))
        )
          continue;
        this.crossingWaits.tick(owner, dt, clock, minimum, guard);
      }
    }
    const walkDistance = (m: Mover, target: { x: number; y: number }, distance: number) =>
      this.crossingWaits.limit(m, target, distance, clock, minimum);

    if (this.tilePointer)
      for (const [m, visit] of this.scenes.visits) {
        if (
          m.kind !== 'cat' ||
          this.bolts.has(m) ||
          (pass?.owns && !pass.owns(m)) ||
          (near && !near(m.x, m.y)) ||
          (shows && !shows('cat'))
        )
          continue;
        let flee = this.catPointer?.get(m);
        if (
          !flee &&
          visit.state === 'rest' &&
          !env?.still?.has(m) &&
          this.shy(m, env) &&
          (m.x - this.tilePointer.x) ** 2 + (m.y - this.tilePointer.y) ** 2 <
            (POINTER.cat * this.tilePointer.cellMeters * this.perMeter) ** 2
        ) {
          flee = { left: POINTER.fleeSeconds };
          (this.catPointer ??= new WeakMap()).set(m, flee);
          this.pointerEvents.push({ owner: m, mood: 'scared' });
        }
        if (flee) flee.left = Math.max(0, flee.left - dt);
      }
    this.scenes.step(
      dt,
      this.movers,
      this.tilePointer || this.bolts.size
        ? { ...env, cursorCatFlee: (m: Mover) => this.fleeing(m) }
        : (env ?? {}),
      near,
      shows,
      guard,
      (m) => this.offsetOf(m),
      walkDistance,

      pass?.owns,
      this.inspected,
      env?.diagnostics,
    );
    const momentView = pass?.momentView;
    for (const m of this.scenes.cursorAdmissions)
      this.pointerEvents.push({ owner: m, mood: 'relaxed' });
    for (const stall of this.scenes.tarpsMoved)
      if (speaksUp(stall.rank, stall.tarp!.out))
        this.requestEmoji(
          stall,
          'person',
          stall.tarp!.out ? 'tarp' : 'cleared',
          env?.emojiTime?.clock ?? clock,
        );
    this.momentHost.step(
      dt,
      momentView?.zoom ?? (!shows || shows('person') ? MOMENTS.zoom : 0),
      env,
      pass?.owns ? (x, y) => (!near || near(x, y)) && pass.owns!({ x, y }) : near,
      guard,
      momentView?.cellWidth ?? 0,
      momentView?.cellAspect ?? DEFAULT_CELLS.aspect,
      this.inspected,
    );
    if (!shows || shows('person')) this.lookAbout(dt, clock, guard, near, pass?.owns);
    const emojiEnv = env ?? { rain: 0, clock };
    const emojiZoom = momentView?.zoom ?? (!shows || shows('person') ? MOMENTS.zoom : 0);
    const observing = this.emoji.observes(emojiZoom);
    if (this.inspected) endFlash(this.inspected);
    // Headlights blink also where no bubbles show.
    const night = headlightsOn(env?.sunAltitude) ? clock : undefined;
    const overtaking =
      observing || night !== undefined
        ? this.overtakes.drain(emojiEnv.emojiTime?.clock ?? clock, night)
        : [];
    if (observing) {
      for (const flock of this.startled) this.birdEmojiOwners.add(flock);
      const now = emojiEnv.emojiTime?.clock ?? clock;
      for (const { owner, mood, after } of overtaking)
        this.requestEmoji(owner, 'driver', mood, now, EMOJI.duration, after);
      for (const { owner, mood, after } of this.humps?.drain() ?? [])
        this.requestEmoji(owner, 'driver', mood, now, EMOJI.duration, after);
      this.emoji.step(
        dt,
        emojiZoom,
        emojiEnv,
        this.emojiObservations(emojiEnv, near, pass?.owns),
        this.scenes.purchaseCompletions,
        this.momentHost.voiceCompletions,
        this.startled,
        this.pointerEvents,
        this.tapRequests?.drain(
          emojiEnv.emojiTime?.clock ?? clock,
          (owner) => {
            const out = (m: { x: number; y: number }) =>
              m === owner && (!near || near(m.x, m.y)) && (!pass?.owns || pass.owns(m));
            return (
              this.emojiInputs.some((o) => o.owner === owner && o.eligible) ||
              this.movers.some((m) => (!!m.train || m.kind === 'boat') && out(m)) ||
              this.parked.some(out)
            );
          },
          (owner) => this.momentHost.speaking(owner),
        ),
      );
      for (const flock of this.birdEmojiOwners) {
        const track = this.emoji.memory.get(flock);
        if (!track?.edges.has('scared') && !track?.group) this.birdEmojiOwners.delete(flock);
      }
    } else {
      this.emoji.step(dt, emojiZoom, emojiEnv, []);
      this.tapRequests?.clear();
      this.overtakes.clear();
      this.humps?.drain();
      this.clearBirdEmojiOwners();
    }
    this.startled.length = 0;
    this.pointerEvents.length = 0;
    // Inputs are borrowed only for this observer call; do not retain actor references.
    this.releaseEmojiInputs();
    const table = pass?.junctions ?? this.localJunctions;
    let rushing = this.reconcileRush();
    if (!pass) this.prepareLocalTraffic(table, clock, shows, near, env);
    const speeds = this.followLimits(dt, table, env?.diagnostics);
    if (guard) this.terminalLimits(speeds);
    // Scenes can begin/end visits in this step. Share the main loop's eligibility after that.
    this.captureEffects(clock, dt, env, shows, near, pass, gustAt);
    this.minutes = env?.minutes;
    this.lookAhead(dt, env?.minutes);
    this.prepareRecovery();
    const trains = pass?.trains ?? trainLimits([this], dt);
    if (!pass?.trains && this.railCrossings.crossings.length) crossingStates([this]);
    const limit = { target: 0, cap: Infinity };
    let recoveredLines = pass?.recoveredLines;
    // Walkers get a chance to clear a crossing; waiting traffic wins ties among cars.
    const order = this.movementOrder();
    const motionTrial: { origin?: Pose; varies?: boolean } = {};
    let terrainRejected = false;
    const rejected = (reason: ContinuityRejection) => {
      terrainRejected ||= reason === 'terrain';
    };
    const physicalGuard = guard ?? this.standaloneGround;
    const fitsGround: GroundGuard = pass?.boatGuard
      ? (owner, before, reserve, reject) =>
          'kind' in owner && owner.kind === 'boat' && owner.boatShift !== undefined
            ? pass.boatGuard!(owner, before as Mover | undefined)
            : physicalGuard(owner, before, reserve, reject)
      : physicalGuard;
    let livePedestrians = pass?.pedestrians;

    // Scene visitors drop runs; other frozen runners keep their timer. Resumed runs share
    // the cap in stable mover order.
    let running = 0;
    for (let i = 0; i < this.movers.length; i++) {
      const m = this.movers[i]!;
      if ((m.run ?? 0) <= 0) continue;
      else if (this.scenes.visits.has(m)) this.stopRun(m);
      else if (this.eligible[i]) {
        if (running < RUN.maxPerTile) running++;
        else this.stopRun(m);
      }
    }
    if (!shows || shows('dog')) this.petCompany.look(dt, this.movers, this.eligible);
    for (let slot = 0; slot < this.movers.length; slot++) {
      const i = order?.[slot] ?? slot,
        m = this.movers[i]!;
      if (this.inspected === m) {
        env?.diagnostics?.eligible(m, m.kind);
        env?.diagnostics?.hold(m, 'inspection');
        continue;
      }
      if (env?.still?.has(m)) {
        m.v = 0;
        continue;
      }
      if (!this.eligible[i]) continue;
      env?.diagnostics?.eligible(m, m.kind);
      if (m.kind === 'person' && this.scenes.cursorHolding(m)) {
        m.waiting = 0;
        if (m.v) m.v = 0;
        running -= Number(this.stopRun(m));
        env?.diagnostics?.hold(m, 'pause');
        continue;
      }
      if (isWalker(m.kind) && this.scenes.yieldStep(m, dt, guard, walkDistance, pass?.owns))
        continue;
      const maneuver = m.vehicle && this.recoveryLeaders.get(m.line);
      if (
        maneuver &&
        maneuver !== m &&
        maneuver.dir !== m.dir &&
        this.makesRoom(maneuver) &&
        Math.hypot(m.x - maneuver.x, m.y - maneuver.y) <
          ((VEHICLES[m.vehicle!].length + VEHICLES[maneuver.vehicle!].length) / 2 + 2) *
            this.perMeter
      ) {
        // The opposed actor retains its route while the selected recovery makes
        // room to rotate; advancing into the vacated retreat space would cancel it.
        m.v = 0;
        continue;
      }
      let intentionalHold = false;
      let turnsBack = false;
      if (m.kind === 'vehicle') {
        if (!this.scenes.held(m)) this.updateFilter(i, table, clock);
        if (m.vehicle) {
          limit.target =
            m.maneuver?.corridor !== undefined
              ? Math.min(speeds[i]!, this.filterCap(m, clock))
              : speeds[i]!;
          limit.cap = this.caps[i]!;
          this.scenes.limit(m, dt, kinematicsOf(m.vehicle).brake * this.perMeter, limit);
          if (m.emergency?.target) {
            const stop = this.emergencyArrival(m);
            if (stop) {
              const room = Math.max(0, stop.remaining) * this.perMeter;
              limit.target = Math.min(
                limit.target,
                stopBefore(room, 0, kinematicsOf(m.vehicle).brake * this.perMeter),
              );
              limit.cap = Math.min(limit.cap, room / dt);
              if (
                stop.remaining < EMERGENCY.approachM &&
                !stop.later &&
                Math.abs(stop.curb - this.offsetOf(m)) > EMERGENCY.curbToleranceM
              )
                limit.target = Math.min(limit.target, 1.2 * this.perMeter);
            }
          }
          const clearing = this.clearingJunctions;
          clearing.clear();
          for (const r of table.holds(m))
            if (r.inside && r.since !== undefined && r.authorizedOutside)
              clearing.add(r.movement.key);
          if (isUrgent(m))
            for (const r of table.holds(m)) {
              if (
                !r.authorizedOutside ||
                r.since === undefined ||
                !table.canEnter(m, r.movement.key)
              )
                continue;
              clearing.add(r.movement.key);
              const path = r.movement;
              for (const key of this.signals.controllerKeys(path)) clearing.add(key);
              if (
                !this.signals.allows(
                  m,
                  path.entry?.x ?? path.junction.x,
                  path.entry?.y ?? path.junction.y,
                  clock,
                  Math.max(0, path.ahead),
                  path,
                )
              ) {
                const at = tileToLngLat(this.tile, path.junction),
                  old = creepOf(m) ?? [];
                if (
                  !old.some(
                    (p) => Math.abs(p.at[0] - at[0]) < 1e-9 && Math.abs(p.at[1] - at[1]) < 1e-9,
                  )
                )
                  setCreep(m, [
                    ...old,
                    {
                      at,
                      out: [path.outHx, path.outHy],
                      radiusM: Math.max(
                        path.junction.radius / this.perMeter,
                        this.signals.controllerRadius(path),
                      ),
                    },
                  ]);
                limit.target = Math.min(limit.target, EMERGENCY.creepMps * this.perMeter);
                limit.cap = Math.min(limit.cap, EMERGENCY.creepMps * this.perMeter);
              }
            }
          const creep = creepOf(m);
          if (creep) {
            const retained = isUrgent(m)
              ? creep.filter((p) => {
                  const center = lngLatToTile(this.tile, ...p.at);
                  return this.groundBodies(m).some((body) =>
                    bodyCorners(body).some(
                      (c) =>
                        ((c.x * this.perMeter - center.x) * p.out[0] +
                          (c.y * this.perMeter - center.y) * p.out[1]) /
                          this.perMeter <=
                        p.radiusM,
                    ),
                  );
                })
              : [];
            if (retained.length) {
              limit.target = Math.min(limit.target, EMERGENCY.creepMps * this.perMeter);
              limit.cap = Math.min(limit.cap, EMERGENCY.creepMps * this.perMeter);
            } else setCreep(m);
          }
          this.lots?.limit(m, dt, kinematicsOf(m.vehicle).brake * this.perMeter, limit);
          const driver = hasTemperament(m) ? this.driver : undefined;
          if (driver) {
            driver.brake = brakeShare(m);
            // Riders watch the light, and are off first.
            driver.reaction = greenReaction(m) * (twoWheels(m) ? FILTER.quick : 1);
          }
          intentionalHold = this.signals.vehicleLimit(
            m,
            dt,
            clock,
            limit,
            clearing,
            env?.diagnostics,
            driver,
          );
          if (this.railCrossings.vehicleLimit(m, dt, limit, env?.diagnostics, this.movers))
            intentionalHold = true;
          if (this.narrows?.vehicleLimit(m, dt, limit, env?.diagnostics)) intentionalHold = true;
          if (this.oncoming.vehicleLimit(m, dt, limit, env?.diagnostics)) intentionalHold = true;
          turnsBack = !!this.wading?.halt(m, dt, limit) && !m.maneuver;
          if (this.detours?.turnsBack(m) || this.oncoming.turnsBack(m)) {
            turnsBack = true;
            intentionalHold = false;
          } else if (this.recoveryApproaches.get(m)?.leaves) intentionalHold = false;
          const stalled = env?.stalled?.get(m);
          if (stalled !== undefined) {
            limit.target = Math.min(limit.target, stalled * this.perMeter);
            // Whoever pushes it steers round what is in its way.
            if (!stalled) intentionalHold = true;
            turnsBack = false;
          }
          const careful = this.signals.mute?.size
            ? this.signals.unlit!.pace(this, m, dt, clock)
            : undefined;
          if (careful !== undefined) limit.target = Math.min(limit.target, careful * this.perMeter);

          speeds[i] = limit.target;
          this.caps[i] = limit.cap;
        } else
          speeds[i] = Math.min(
            speeds[i]!,
            this.scenes.speed(m, dt),
            this.signals.vehicleSpeed(m, dt, clock),
          );
        if (m.swing && (m.swing.left -= dt) <= 0) m.swing = undefined;
        // On its way into a bay or out of one: lots/ moves it.
        if (m.offRoad) {
          m.waiting = 0;
          m.v = 0;
          continue;
        }
        if (this.scenes.held(m) || emergencyParked(m)) {
          m.waiting = 0;
          env?.diagnostics?.hold(m, 'service');
          if (m.vehicle) m.v = 0;
          continue;
        }
      }
      if (m.train) {
        if (m.train.edge) continue;
        if (m.pause > 0) {
          m.v = 0;
          m.pause -= dt;
          continue;
        }
        if (m.train.reverse) {
          this.reverseTrain(m);
          m.v = 0;
          continue;
        }
        const trainLimit = trains.get(m) ?? { target: m.speed, cap: Infinity, station: Infinity };
        if (this.atStation(m, trainLimit.station)) {
          m.pause = between(rng, TRAIN.dwell);
          m.v = 0;
          continue;
        }
        const v = nextSpeed(
          m.v ?? m.speed,
          trainLimit.target,
          trainLimit.cap,
          kinematicsOf('locomotive'),
          this.perMeter,
          dt,
        );
        const moved = this.moveTrain(m, v * dt);
        m.v = m.pause > 0 || m.train.reverse || m.train.edge ? 0 : moved / dt;
        continue;
      }
      if (m.kind === 'dog') {
        const speed =
          m.pointerDog && this.tilePointer
            ? this.followPointer(m, this.tilePointer, fitsGround, dt)
            : this.dogSpeed(
                m,
                dt,
                this.canIdle(m) && !this.wades(m) && !((this.tapWake?.get(m) ?? 0) > clock),
                fitsGround,
                env,
              );
        if (speed === undefined) {
          m.waiting = 0;
          continue;
        }
        speeds[i] = speed;
      }
      if (m.kind === 'cat') {
        const pointer = this.tilePointer;
        const bolt = this.bolts.get(m);
        let flee = bolt ?? this.catPointer?.get(m);
        if (pointer && !bolt) {
          const close =
            (m.x - pointer.x) ** 2 + (m.y - pointer.y) ** 2 <
            (POINTER.cat * pointer.cellMeters * this.perMeter) ** 2;
          if (!close && flee && flee.left <= 0) {
            this.catPointer!.delete(m);
            flee = undefined;
          }
          if (close && !flee && (m.pause > 0 || m.grooming) && this.shy(m, env)) {
            flee = { left: POINTER.fleeSeconds };
            (this.catPointer ??= new WeakMap()).set(m, flee);
            this.pointerEvents.push({ owner: m, mood: 'scared' });
          }
        }
        if (flee && flee.left > 0) {
          m.pause = 0;
          m.grooming = false;
          m.beat = m.turning = undefined;
          flee.left = Math.max(0, flee.left - dt);
          if (flee.left === 0) headHome(m);
          if (bolt?.left === 0) {
            this.bolts.delete(m);
            m.pause = STARTLE.cat.wary;
          }
          const from = bolt ? !bolt.off && bolt : pointer;
          if (from && (from.x - m.x) * m.hx + (from.y - m.y) * m.hy > 0) {
            const before = snapshotMover(m);
            this.turnBack(m);
            this.advance(m, 0, false);
            if (!fitsGround(m, before)) {
              restoreMover(m, before);
              // With no room to turn, a clicked one runs on past the click.
              if (!bolt) continue;
            }
          }
          if (bolt) bolt.off = true;
          const pace = bolt ? STARTLE.cat.pace : POINTER.fleePace;
          speeds[i] = m.v = Math.max(m.speed, pace * this.perMeter);
        } else if (m.pointerDog && pointer) {
          const speed = this.followPointer(m, pointer, fitsGround, dt);
          if (speed === undefined) continue;
          speeds[i] = speed;
        } else {
          const idle = this.canIdle(m) && !this.wades(m) && !((this.tapWake?.get(m) ?? 0) > clock);
          const habit = this.habitOf(m, env);
          // Not back past a mouse that is still where it chased the cat from.
          if (flee) habit.turn = false;
          const speed = stepCat(m, dt, idle, this.catRng, this.perMeter, habit);
          if (speed === 'turn') {
            this.turnForHome(m, fitsGround);
            continue;
          }
          if (speed === undefined) continue;
          speeds[i] = speed;
        }
      }
      let stopping = false;
      if (m.kind === 'person') {
        if (m.turning) {
          // Turning round on the spot (`beginTurn`).
          const stands = turnsSharply(m);
          if (stands && m.v) m.v = 0;
          m.turning.left -= dt;
          if (m.turning.left <= 0) m.turning = undefined;
          else if (stands) continue;
        }
        if (this.momentHost.holds(m)) {
          m.waiting = 0;
          env?.diagnostics?.hold(m, 'moment');
          m.pause = Math.max(0, m.pause - dt);
          running -= Number(this.stopRun(m));
          // The last step or two before standing still, and then they turn.
          stopping = (m.v ?? 0) > WALK_PACE.brake * dt * this.perMeter;
          if (!stopping) {
            m.v = 0;
            continue;
          }
        }
        const idle = this.canIdle(m) && !this.wades(m);
        const dash =
          this.scenes.dashPace(m) ??
          ((this.tapDash?.get(m) ?? 0) > clock ? runPace(m, RUN.speed, this.perMeter) : undefined);
        const dashing = dash !== undefined;
        if (!idle || dashing) m.pause = 0;
        if (m.pause > 0) {
          m.waiting = 0;
          env?.diagnostics?.hold(m, 'pause');
          // The last step or two before standing still.
          stopping = (m.v ?? 0) > WALK_PACE.brake * dt * this.perMeter;
          if (!stopping) {
            if (m.v) m.v = 0;
            m.pause -= dt;
            continue;
          }
        }
        const stroll = strolling(this.geo.kinds[m.line]);
        const kind = walkerKind(m, env?.minutes);
        const stops = pauseShare(kind);
        if (stopping) {
          // Neither pauses nor turns back again on the way to a standstill.
        } else if (
          idle &&
          this.walkerRng() < (stroll ? PERSON_PAUSE.stroll : PERSON_PAUSE.chance) * stops * dt
        ) {
          const pause = between(this.walkerRng, PERSON_PAUSE.seconds);
          if (!dashing) {
            m.waiting = 0;
            env?.diagnostics?.hold(m, 'pause');
            m.pause = pause;
            running -= Number(this.stopRun(m));
            stopping = !!m.v;
            if (!stopping) continue;
          }
        } else if (
          idle &&
          this.walkerRng() < (stroll ? PERSON_TURN.stroll : PERSON_TURN.chance) * stops * dt &&
          !dashing &&
          !m.crossingWait?.waiting
        ) {
          running -= Number(this.stopRun(m));
          const previous = snapshotMover(m);
          const heading = facingNow(m);
          this.beginTurn(m);
          this.turnBack(m);
          // The group turns round where it stands: the one on the right is now on the left.
          this.advance(m, 0, false);
          faceGroup(m, m.hx, m.hy, heading);
          if (guard && !guard(m, previous)) restoreMover(m, previous);
        }
        const was = (m.run ?? 0) > 0;
        const sheltered = this.scenes.cursorSheltered(m);
        const randomPace = sheltered
          ? (this.stopRun(m), m.speed)
          : this.runSpeed(m, dt, running < RUN.maxPerTile);
        const pace = dash ?? randomPace;
        running += Number((m.run ?? 0) > 0) - Number(was);
        if (pace !== undefined) speeds[i] = pace;
        const quick = dashing || pace !== undefined;
        if (!quick && kind === 'hurried') speeds[i] = speeds[i]! * hurriedPace(m);
        // Nobody dawdles on a crossing.
        const share =
          quick || !idle || kind === 'hurried'
            ? 1
            : paceShare(m) * (kind === 'family' ? familyPace(m) : 1);
        const behind = quick ? undefined : this.overtaking.of(m)?.pace;
        const target = stopping
          ? 0
          : Math.min(speeds[i]! * share, (behind ?? Infinity) * this.perMeter, this.stride(m));
        speeds[i] =
          easeSpeed(
            (m.v ?? target) / this.perMeter,
            target / this.perMeter,
            dt,
            quick ? WALK_PACE.dash : WALK_PACE.accel,
          ) * this.perMeter;
        m.v = speeds[i];
      }
      const walking = isWalker(m.kind);
      if (walking) {
        if (this.wading && m.kind !== 'person')
          speeds[i] = m.v = Math.min(speeds[i]!, this.stride(m));
        if (m.kind === 'person' && speeds[i]! > 0 && this.trafficTooClose(m, speeds[i]! * dt))
          speeds[i] = m.v = 0;
      }
      if (m.kind === 'boat' && (this.tilePointer || m.boatShift !== undefined)) {
        const p = this.tilePointer,
          pose = this.pose(m);
        const close =
          p &&
          (pose.x - p.x) ** 2 + (pose.y - p.y) ** 2 <
            (POINTER.boat * p.cellMeters * this.perMeter) ** 2;
        const before = { ...m },
          old = m.boatShift ?? 0;
        const side = p ? (p.x - m.x) * -m.hy + (p.y - m.y) * m.hx : 0;
        const target = close ? -(side >= 0 ? 1 : -1) * Math.min(3, p.cellMeters * 2) : 0;
        const shift = old + Math.sign(target - old) * Math.min(Math.abs(target - old), dt * 1.5);
        if (shift !== old) {
          m.boatShift = shift;
          if (!pass?.boatGuard?.(m, before)) {
            if (before.boatShift === undefined) delete m.boatShift;
            else m.boatShift = old;
          } else if (Math.abs(shift) < 1e-9) delete m.boatShift;
        }
        if (close) {
          speeds[i] = Math.min(speeds[i]!, this.perMeter);
          this.caps[i] = Math.min(this.caps[i]!, this.perMeter);
        }
      }
      let seamRoom = Infinity;
      if (m.vehicle) {
        this.motionStats.steps++;
        const seam = pass?.seams?.get(m);
        if (seam) seamRoom = Math.max(0, seam.room);
        if (seam && !seam.crossing)
          speeds[i] = Math.min(
            speeds[i]!,
            approach(seam.room, 0, kinematicsOf(m.vehicle).brake * this.perMeter),
          );
        if (m.kind === 'vehicle') {
          livePedestrians ??= this.standalonePedestrians(shows, near, env);
          let revoked = false;
          for (const r of table.holds(m)) {
            const p = r.movement;
            if (r.inside || r.since === undefined || this.junctionClear(p, livePedestrians))
              continue;
            table.revokeGrant(m, p.key);
            this.capJunction(i, p, dt);
            revoked = true;
          }
          if (revoked)
            for (const r of table.holds(m))
              if (!r.inside && !table.canEnter(m, r.movement.key))
                this.capJunction(i, r.movement, dt);
        }
        // Those who push it are all round it.
        if (pedestrianTarget && m.kind === 'vehicle' && !env?.stalled?.has(m)) {
          const decision = pedestrianTarget(m, speeds[i]!);
          speeds[i] = decision.target;
          intentionalHold ||= decision.held;
          if (decision.held) env?.diagnostics?.hold(m, 'signal');
        }

        if (m.v === undefined && (guard || pedestrianTarget || this.scenes.hasCurbScenes))
          m.v = Math.min(m.speed, speeds[i]!, this.caps[i]!);
        if (m.kind === 'vehicle') {
          const was = (m.rush ?? 0) > 0;
          const openRoad =
            !was &&
            rushing < DRIVE.rush.maxPerTile &&
            Math.min(speeds[i]!, this.caps[i]!) + 1e-8 * this.perMeter >= this.cruise(m);
          this.rushTick(m, dt, openRoad);
          rushing += Number((m.rush ?? 0) > 0) - Number(was);
          // New starts keep this step's traffic limits; expiry eases back immediately.
          if (was && (m.rush ?? 0) <= 0) speeds[i] = Math.min(speeds[i]!, this.cruise(m));
        }
        const next = nextSpeed(
          m.v ?? m.speed,
          speeds[i]!,
          Infinity,
          kinematicsOf(m.vehicle),
          this.perMeter,
          dt,
          hasTemperament(m)
            ? launchAccel(m, kinematicsOf(m.vehicle).accel, (m.v ?? m.speed) / this.perMeter)
            : undefined,
        );
        if (this.caps[i]! + 1e-9 < next) this.motionStats.hardCaps++;
        speeds[i] = Math.min(next, this.caps[i]!);
        speeds[i] = Math.min(speeds[i], seamRoom / dt);
      }
      let distance = speeds[i]! * dt;
      if (pass?.recoveredNow?.has(m)) {
        m.v = 0;
        continue;
      }
      const turning = this.recoveryApproaches.get(m);
      // As long as it is kept from making that room, others may pass.
      if (turning) turning.held = intentionalHold;
      if (turnsBack || turning) {
        // Retain the selected retreat instead of returning to the blocked nose
        // between attempts. Signal/service holds freeze it. A following cap
        // limits forward travel, while this already selected retreat stays swept.
        if (guard && m.speed > 0 && !intentionalHold && !pass?.recoveryAttempts?.has(m)) {
          recoveredLines ??= new Set();
          if (this.recoverVehicle(m, guard, table, recoveredLines, pass?.owns, dt)) {
            pass?.recovered?.(m);
            env?.diagnostics?.recovery(m, 'vehicle');
            this.wading?.turned(m);
            this.oncoming.turned(m);
            // A driver minds it who has to turn round for the water.
            const mood = turnsBack && turnedBy(m);
            if (mood && env?.emojiTime)
              this.requestEmoji(m, 'driver', mood, env.emojiTime.clock, 2.5, 0, 5, true);
          }
        }
        m.v = 0;
        continue;
      }
      this.enteredExits.clear();
      if (m.kind === 'vehicle') {
        this.tickRoadTimers(m, dt);
        // Nor does one that is pushed change lanes or overtake.
        const pushed = !!env?.stalled?.has(m);
        this.updateLane(i, dt, table, intentionalHold || pushed);
        if (!pushed || m.maneuver) this.passing.update(i, dt, table);
      }
      // What caps its step does so along the route.
      const inner =
        m.vehicle && distance > 0
          ? this.innerPace(m, Math.min(this.caps[i]! * dt, seamRoom) / distance)
          : 1;
      const swung = Math.min(1, inner);
      // Unguarded craft have no rejected trials; avoid allocating rollback snapshots for them.
      if (
        m.vehicle &&
        (!guard || m.kind !== 'vehicle') &&
        !m.maneuver &&
        !m.latYaw &&
        m.boatShift === undefined
      ) {
        const ending = m.d + distance * inner >= this.segment(m.from, m.from + m.dir) && {
          ...this.pose(m),
        };
        m.v =
          distance === 0 && m.v === 0
            ? 0
            : this.advance(m, distance * inner, true, this.enteredExits) / inner / dt;
        if (ending) this.comeAbout(m, ending);
        m.waiting = 0;
        continue;
      }
      // A trial may re-seat a group: held by a moment, or turning round at the end of its line.
      const reseats =
        walking &&
        (!!m.momentFacing ||
          ((m.group?.length ?? 1) > 1 &&
            m.d + distance >= this.segment(m.from, m.from + m.dir) - 1e-9));
      const before = reseats ? snapshotMover(m) : { ...m };
      const backing = m.kind === 'vehicle' && (before.roadBackoff ?? 0) > 0;
      motionTrial.origin = undefined;
      motionTrial.varies = undefined;
      const restoreBlock = m.kind === 'vehicle' ? this.blockedRestoration.get(m) : undefined;
      if (
        restoreBlock &&
        (m.roadShift === undefined ||
          m.line !== restoreBlock.line ||
          m.dir !== restoreBlock.dir ||
          (m.x - restoreBlock.x) * restoreBlock.hx + (m.y - restoreBlock.y) * restoreBlock.hy >=
            ((m.vehicle ? VEHICLES[m.vehicle].length : 0) + FOLLOW.minGap) * this.perMeter)
      )
        this.blockedRestoration.delete(m);
      const parking = m.emergency?.target && this.emergencyArrival(m);
      const curbTarget =
        parking && parking.remaining < EMERGENCY.approachM && !parking.later
          ? parking.curb - (this.offsetOf(m) - (m.roadShift ?? 0))
          : // One that steers out round somebody gets past them first.
            this.urgentCount &&
              this.emergencyOffsets.has(m) &&
              !(m.siren === 'on' && m.roadSteering !== undefined)
            ? this.emergencyOffsets.get(m)! - (this.offsetOf(m) - (m.roadShift ?? 0))
            : undefined;
      if (
        curbTarget !== undefined &&
        !this.cornerWithin(m, m.from, m.d) &&
        !this.cornerWithin(m, m.from + m.dir, this.segment(m.from, m.from + m.dir) - m.d)
      ) {
        const old = m.roadShift ?? 0;
        const change = this.steerShift(
          m,
          before,
          distance / this.perMeter,
          curbTarget - old,
          (isUrgent(m) ? MAKE_WAY.lateral : ROAD_AVOID.restore) * dt,
        );
        if (change) m.roadShift = old + change;
      } else if (
        m.kind === 'vehicle' &&
        !m.maneuver &&
        m.roadSteering !== undefined &&
        !backing &&
        distance > 0 &&
        !this.cornerWithin(m, m.from, m.d) &&
        !this.cornerWithin(m, m.from + m.dir, this.segment(m.from, m.from + m.dir) - m.d)
      ) {
        // Drive out on full lock: slowly enough that the heading's limit, not its speed, decides.
        distance = Math.min(distance, (ROAD_AVOID.steer / ROAD_AVOID.slope) * dt * this.perMeter);
        m.roadShift = this.steerOut(m, before, m.roadSteering, distance / this.perMeter, dt);
      } else if (
        m.kind === 'vehicle' &&
        !m.maneuver &&
        m.speed > 0 &&
        m.roadShift !== undefined &&
        m.roadSteering === undefined &&
        !this.blockedRestoration.has(m) &&
        !this.cornerWithin(m, m.from, m.d) &&
        !this.cornerWithin(m, m.from + m.dir, this.segment(m.from, m.from + m.dir) - m.d)
      ) {
        m.roadShift += this.steerShift(
          m,
          before,
          distance / this.perMeter,
          -m.roadShift,
          ROAD_AVOID.restore * dt,
        );
        if (Math.abs(m.roadShift) < 1e-8 && m.roadYaw === undefined) m.roadShift = undefined;
      }
      const steering = m.kind === 'vehicle' && (!!before.maneuver || before.latYaw !== undefined);
      const passing = m.kind === 'person' ? this.overtaking.of(m) : undefined;
      const home = walking ? (passing?.offset ?? homeOffset(m, this.geo.widths[m.line] || 4)) : 0;
      let drift = 0;
      if (walking) {
        if (m.momentFacing) headFor(m, m.hx, m.hy);
        // Waiting at a crossing or just refused a place, they keep where they are on the line.
        if (!m.crossingWait && !((m.walked ?? 0) < (m.laneHeld ?? 0))) {
          drift = lateralStep(
            m.avoid ?? 0,
            home,
            distance / this.perMeter,
            passing?.offset === undefined ? undefined : OVERTAKE.restore,
          );
          if (drift) m.avoid = (m.avoid ?? 0) + drift;
        }
      }
      const restored =
        m.kind === 'vehicle' && before.roadShift !== m.roadShift
          ? Math.abs(this.offsetOf(m) - this.offsetOf(before, m)) * this.perMeter
          : drift * this.perMeter;
      const available = Math.sqrt(Math.max(0, distance * distance - restored * restored));
      const forwardDistance =
        (steering ? this.steerForward(m, before, available) : available) * inner;
      let moved =
        distance === 0 && m.vehicle && m.v === 0
          ? 0
          : this.advance(m, forwardDistance, true, this.enteredExits);
      if (steering) this.steerMoved(m, before, moved);
      if (
        guard &&
        m.kind === 'vehicle' &&
        (m.roadShift !== undefined ||
          m.curveLengthM !== undefined ||
          (motionTrial.varies ??= this.offsetVaries(before, distance / this.perMeter))) &&
        m.line === before.line &&
        m.from === before.from &&
        m.dir === before.dir
      ) {
        const origin = (motionTrial.origin ??= this.pose(before, undefined, m));
        for (let retry = 0; retry < 3; retry++) {
          const pose = this.pose(m);
          const travel = Math.hypot(pose.x - origin.x, pose.y - origin.y);
          if (travel <= distance + 1e-8 * this.perMeter || travel === 0) break;
          m.d = before.d + ((m.d - before.d) * distance) / travel;
          this.advance(m, 0, false);
          moved = Math.max(0, m.d - before.d);
          if (steering) this.steerMoved(m, before, moved);
        }
      }
      let curveForward = 0;
      terrainRejected = false;

      if (m.kind === 'vehicle' || walking) {
        this.trialYaw(m, before, moved, drift);
        // A committed reverse doesn't probe forward: the room it just made would cancel it.
        let fits =
          !backing &&
          this.motionFits(m, before, distance, dt, !!guard, fitsGround, rejected, motionTrial);
        // A parked vehicle won't go away either.
        terrainRejected ||= !fits && !backing && !walking && !!guard?.parkedAhead?.(m);
        const forwardTerrainRejected = terrainRejected;
        if (!fits && m.kind === 'vehicle' && guard?.eventDenied?.(m)) {
          // A live street closure is deliberate. Stop at its checked edge
          // instead of creeping sideways or entering blocked-road recovery.
          restoreMover(m, before);
          m.v = 0;
          env?.diagnostics?.tag(m, 'eventClosure');
          continue;
        }
        if (!fits && !backing && distance > 0 && guard?.contact) {
          const trial = snapshotMover(m);
          restoreMover(m, before);
          guard.contact(m, trial);
          // It may be the one that has to back up.
          const { roadBackoff } = m;
          restoreMover(m, trial);
          if (roadBackoff !== undefined) before.roadBackoff = m.roadBackoff = roadBackoff;
        }
        const correctingCurve =
          m.curveLengthM !== undefined &&
          m.curveCorner !== undefined &&
          m.vehicle &&
          (m.v ?? m.speed) < m.speed / 2 &&
          ((this.matchesCurve(m, before.from) &&
            this.cornerWithin(before, before.from, before.d, m)) ||
            (this.matchesCurve(m, before.from + before.dir) &&
              this.cornerWithin(
                before,
                before.from + before.dir,
                this.segment(before.from, before.from + before.dir) - before.d,
                m,
              )));
        if (!fits || correctingCurve) {
          if (!fits && !backing && m.kind === 'vehicle') {
            // Keep the checked bypass until its complete footprint has departed
            // this rejection. Recentering then uses the ordinary swept guard.
            this.blockedRestoration.set(m, {
              line: before.line,
              dir: before.dir,
              x: before.x,
              y: before.y,
              hx: before.hx,
              hy: before.hy,
            });
          }
          const ordinary = fits ? { ...m } : undefined,
            ordinaryMoved = moved;
          fits = false;
          // Vehicles creep; walkers also step aside, preferring the same side on successive
          // steps so detours don't oscillate. Each try is [side, share of the step].
          let tries = [
            [0, 0.5],
            [0, 0.25],
          ];
          if (m.kind === 'vehicle' && before.roadShift !== undefined) tries.unshift([0, 1]);
          let limit = 0;
          /** How fast somebody blocked steps aside, m/s: slower in water. */
          let aside = 1.5;
          const steeringSpeed = Math.min(ROAD_AVOID.steer, m.speed / this.perMeter / Math.SQRT2);
          if (
            m.kind === 'vehicle' &&
            !before.maneuver &&
            !backing &&
            m.vehicle &&
            this.curvable[m.line] &&
            distance > 1e-8 * this.perMeter &&
            !intentionalHold &&
            this.scenes.transferable(m)
          ) {
            const vertex = this.cornerWithin(before, before.from, before.d, m)
                ? before.from
                : before.from + before.dir,
              corner = {
                x: this.geo.coords[vertex * 2]!,
                y: this.geo.coords[vertex * 2 + 1]!,
              },
              length =
                !before.curveCorner ||
                (before.curveCorner.x === corner.x && before.curveCorner.y === corner.y)
                  ? (before.curveLengthM ?? FILLET.maxM)
                  : FILLET.maxM,
              shape = this.corner(before, vertex, m),
              // Short mapped segments can cap the arc below its retained maximum.
              // Start at that cap so accepted retries actually change the physical pose.
              effective =
                shape &&
                (vertex === before.from
                  ? before.d <= shape.after
                  : this.segment(before.from, before.from + before.dir) - before.d <=
                    shape.before) &&
                Math.min(length, Math.min(shape.before, shape.after) / this.perMeter);
            if (effective && effective > 2) {
              const oldPose = (motionTrial.origin ??= this.pose(before, undefined, m));
              for (const share of [1, 0.25]) {
                restoreMover(m, before);
                m.curveLengthM = Math.max(2, effective - dt * steeringSpeed);
                m.curveCorner = corner;
                moved = this.advance(m, distance * share * swung, true, this.enteredExits);
                this.trialYaw(m, before, moved);
                const pose = this.pose(m),
                  spec = VEHICLES[m.vehicle];
                const cornerTravel =
                  Math.hypot(pose.x - oldPose.x, pose.y - oldPose.y) +
                  (Math.hypot(pose.hx - oldPose.hx, pose.hy - oldPose.hy) *
                    Math.hypot(spec.length, spec.width) *
                    this.perMeter) /
                    2;
                if (
                  cornerTravel > 1e-8 * this.perMeter &&
                  cornerTravel <= distance * share + dt * steeringSpeed * this.perMeter + 1e-8 &&
                  this.bodyCentresOwned(m, pass?.owns) &&
                  this.motionFits(
                    m,
                    before,
                    distance,
                    dt,
                    !!guard,
                    fitsGround,
                    rejected,
                    motionTrial,
                  )
                ) {
                  fits = true;
                  curveForward = Math.max(
                    0,
                    (pose.x - oldPose.x) * pose.hx + (pose.y - oldPose.y) * pose.hy,
                  );
                  break;
                }
              }
            }
          }
          if (!fits && ordinary) {
            restoreMover(m, ordinary);
            moved = ordinaryMoved;
            fits = true;
          }
          if (walking) {
            // Mapped sidewalk/path widths bound detours; unmeasured paths retain 1.5 m.
            const width = m.kind === 'dog' || m.kind === 'cat' ? animalSize(m.kind).width : 1;
            limit = Math.max(0, (this.geo.widths[m.line] || 4) / 2 - width / 2);
            const from = (before.avoid ?? 0) - home;
            // Past a wall or a curb they move in along the line; past each other, out from home.
            const side =
              forwardTerrainRejected && Math.abs(before.avoid ?? 0) > 0.05
                ? -Math.sign(before.avoid!)
                : (passing?.side ?? (Math.abs(from) > 0.05 ? Math.sign(from) : 1));
            tries = [
              [side, 0.5],
              [0, 0.5],
              [0, 0.25],
              [side, 0],
              [-side, 0.5],
              [-side, 0],
            ];
            // Refused only the way back to their own place: walk on at full pace beside it.
            if (drift) tries.unshift([0, 1]);
            aside = Math.min(aside, this.stride(m) / this.perMeter);
          } else if (
            m.kind === 'vehicle' &&
            (!before.maneuver || backing) &&
            m.vehicle &&
            (distance > 1e-8 * this.perMeter || backing) &&
            !intentionalHold &&
            this.scenes.transferable(m)
          ) {
            const side = before.roadSteering ?? (Math.sign(before.roadShift ?? 0) || -1);
            // Only fixed ground calls for reversing; other traffic gets waited out.
            tries = backing
              ? [[0, -1]]
              : [[side, 0.5], [-side, 0.5], ...tries, ...(forwardTerrainRejected ? [[0, -1]] : [])];
          }
          for (const [side, share] of tries) {
            if (fits) break;
            restoreMover(m, before);
            if (walking) {
              const was = before.avoid ?? 0;
              m.avoid = Math.max(
                Math.min(was, -limit),
                Math.min(Math.max(was, limit), was + side! * dt * aside),
              );
              drift = m.avoid - was;
              if (share === 0 && !drift) continue;
              m.walked = (m.walked ?? 0) + (distance * share!) / this.perMeter;
            } else if (side) {
              m.roadShift = this.steerOut(
                m,
                before,
                side as 1 | -1,
                (distance * share!) / this.perMeter,
                dt,
              );
              const lateral = Math.abs(this.offsetOf(m) - this.offsetOf(before, m));
              if (lateral < 1e-8 || lateral > dt * steeringSpeed + 1e-8) continue;
            }
            if (!walking && share! < 0) {
              const retreat = this.reverse(
                m,
                dt *
                  this.perMeter *
                  swung *
                  Math.min(ROAD_AVOID.reverse, m.speed / this.perMeter / Math.SQRT2),
              );
              if (retreat <= 1e-8 * this.perMeter || this.railCrossings.backsOnto(m)) continue;
              this.advance(m, 0, false);
              moved = -retreat;
              if (steering) this.steerMoved(m, before, moved);
            } else {
              const portion = distance * share! * swung;
              moved = this.advance(
                m,
                steering ? this.steerForward(m, before, portion) : portion,
                true,
                this.enteredExits,
              );
              if (steering) this.steerMoved(m, before, moved);
            }
            this.trialYaw(m, before, moved, drift);
            // One whose middle is past the tile's edge already may still get out of someone's way.
            if (
              !walking &&
              (side || share! < 0) &&
              !this.bodyCentresOwned(m, pass?.owns) &&
              (side || this.bodyCentresOwned(before, pass?.owns))
            )
              continue;
            if (
              (fits = this.motionFits(
                m,
                before,
                distance,
                dt,
                !!guard,
                fitsGround,
                rejected,
                motionTrial,
              ))
            ) {
              if (walking && share === 1) m.laneHeld = (before.walked ?? 0) + WALK_LANE.holdM;
              if (!walking && side) m.roadSteering = side as 1 | -1;
              if (!walking && share! < 0)
                this.commitBackoff(m, before, -moved / this.perMeter, fitsGround);
              break;
            }
          }
        }
        if (!fits) {
          restoreMover(m, before);
          moved = 0;
          // Nowhere left to reverse into: steer out from here with the room it made.
          if (backing) {
            this.cornered.set(m, this.time);
            this.turnsAfter.delete(m);
            this.makeRoomBehind(i);
            if (guard?.makeRoomBehind) {
              this.reverse(m, FOLLOW.minGap * this.perMeter);
              this.advance(m, 0, false);
              guard.makeRoomBehind(m);
              restoreMover(m, before);
            }
            m.roadBackoff = undefined;
          }
        } else if (m.kind === 'vehicle') this.clearPastCurve(m);
        if (m.kind === 'vehicle') this.finishLateral(m, before);
        if (walking && fits) {
          m.walked = (before.walked ?? 0) + Math.max(0, moved) / this.perMeter;
          // Nobody is carried sideways through the water: that takes steps as well.
          if (drift && moved <= 0 && this.wades(m)) m.walked += Math.abs(drift);
          const rest = elderRest(m, before.walked ?? 0, m.walked);
          if (rest && this.canIdle(m)) m.pause = Math.max(m.pause, rest);
        }
        if (m.kind === 'vehicle' && !intentionalHold) {
          const refused = distance > 1e-8 * this.perMeter && (!fits || moved <= distance * 1e-6);
          // A recovery's forward run still hasn't passed what stopped it, so it keeps counting.
          const unresolved = distance > 1e-8 * this.perMeter && this.blockedProgress.has(m);
          m.terrainWait =
            (refused && terrainRejected) || ((unresolved || backing) && before.terrainWait)
              ? (before.terrainWait ?? 0) + dt
              : undefined;
          m.guardWait =
            refused || (unresolved && before.guardWait) ? (before.guardWait ?? 0) + dt : undefined;
          // Pinned beside something on its way into a junction, a vehicle between lanes can't
          // move until that body leaves, which its own grant may be preventing. It gives up its
          // place in the queue and goes after it; if the other is waiting on it regardless, it
          // backs up out of the way.
          if (before.roadBackoff !== undefined && m.roadBackoff === undefined)
            // Having reversed, it tries again from scratch.
            m.guardWait = undefined;
          else if (this.pinned(m)) {
            // Whoever is in a box keeps it: others would drive into it there.
            for (const r of [...table.holds(m)]) if (!r.inside) table.release(m, r.movement.key);
            if (m.roadBackoff === undefined && m.guardWait! >= 2 * LANE.yieldAfter)
              m.roadBackoff = ROAD_AVOID.room;
          }
          // Fixed ground won't move: stop reserving the lane and recover like any blocked vehicle.
          if (m.maneuver && (m.terrainWait ?? 0) >= LANE.yieldAfter) this.abandonManeuver(m);
          // Pinned both ways: whoever queued up behind backs off to give it room.
          if (!fits && !m.maneuver && (m.terrainWait ?? 0) >= LANE.yieldAfter)
            this.makeRoomBehind(i);
          // Two that have got caught on each other rub past as well.
          if (Math.max(m.terrainWait ?? 0, m.guardWait ?? 0) >= SQUEEZE.after) this.squeezes.add(m);
          else if (
            fits &&
            this.squeezes.has(m) &&
            !this.touchesTerrain(m) &&
            !guard?.parkedAhead?.(m, true)
          )
            this.squeezes.delete(m);
        }
        const commanded = distance;
        let ordinaryForward = false;
        if (!guard) {
          m.waiting =
            !intentionalHold &&
            commanded > 1e-8 * this.perMeter &&
            Math.max(moved, curveForward) < commanded * 0.25
              ? (before.waiting ?? 0) + dt
              : 0;
        } else if (!intentionalHold && commanded > 1e-8 * this.perMeter) {
          let progress = this.blockedProgress.get(m);
          const afterPose =
            fits && progress && (walking || m.kind === 'vehicle') ? this.pose(m) : undefined;
          const previousPose = afterPose && (motionTrial.origin ?? this.pose(before, undefined, m));
          const forward =
            afterPose && previousPose
              ? (afterPose.x - previousPose.x) * m.hx + (afterPose.y - previousPose.y) * m.hy
              : 0;
          if (
            progress &&
            m.kind === 'vehicle' &&
            moved > commanded * 0.25 &&
            forward >= commanded * 0.25 &&
            m.hx * progress.hx + m.hy * progress.hy < 0.95
          ) {
            // Accepted forward travel after a mapped turn changes route intent.
            // Keep its blockage age until half a metre in that new direction;
            // refused, sideways-only and backward trials cannot rearm recovery.
            progress.x = previousPose!.x;
            progress.y = previousPose!.y;
            progress.hx = m.hx;
            progress.hy = m.hy;
          }
          if (
            progress &&
            walking &&
            forward >= commanded * 0.25 &&
            ((!progress.ordinary &&
              !this.walkerRecoveryProgress.has(m) &&
              m.hx * progress.hx + m.hy * progress.hy < 0) ||
              // Round a corner, or let off elsewhere, the old way measures nothing.
              (legOf(m) !== progress.leg && legOf(m) !== -progress.leg))
          ) {
            // An accepted ordinary reversal changes route intent. Keep the
            // blockage age until half a metre of checked new forward travel.
            progress.x = previousPose!.x;
            progress.y = previousPose!.y;
            progress.hx = m.hx;
            progress.hy = m.hy;
            progress.leg = legOf(m);
            progress.ordinary = true;
          }
          ordinaryForward =
            !!progress?.ordinary &&
            m.hx * progress.hx + m.hy * progress.hy > 0.95 &&
            forward >= commanded * 0.25;
          if (
            !progress &&
            (m.roadSteering !== undefined || Math.max(moved, curveForward) < commanded * 0.25)
          ) {
            const pose = this.pose(before, undefined, m);
            progress = { x: pose.x, y: pose.y, hx: before.hx, hy: before.hy, leg: legOf(before) };
            this.blockedProgress.set(m, progress);
          }
          const pose = progress && (afterPose ?? this.pose(m));
          if (
            progress &&
            pose &&
            (pose.x - progress.x) * progress.hx + (pose.y - progress.y) * progress.hy <
              0.5 * this.perMeter
          ) {
            m.waiting = (before.waiting ?? 0) + dt;
          } else {
            m.waiting = 0;
            if (progress) this.blockedProgress.delete(m);
            this.fixedStops.delete(m);
            if (m.roadSteering !== undefined) m.roadSteering = undefined;
          }
        } else m.waiting = before.waiting ?? 0;

        if (m.kind === 'person' && moved <= 0)
          m.v = Math.min(m.v ?? 0, m.speed * WALK_PACE.blockedShare);
        const walledIn =
          forwardTerrainRejected &&
          // Someone to one side of the line still has its middle to walk on.
          !(walking && fits && Math.abs(before.avoid ?? 0) > 0.05) &&
          !(walking && fits && moved >= distance * 0.75) &&
          (m.turnedAt === undefined ||
            (m.walked ?? 0) - m.turnedAt >= WALK_RECOVERY.terrainMinWalkM);
        if (
          (m.kind === 'person' || m.kind === 'dog') &&
          !m.crossingWait?.waiting &&
          (m.waiting >= WALK_RECOVERY.blockedTurnSeconds ||
            (m.kind === 'person' && walledIn && !m.momentFacing)) &&
          !this.walkerRecoveryProgress.has(m) &&
          !ordinaryForward &&
          this.recoverySearchReady(m, dt)
        ) {
          const accepted = snapshotMover(m);
          // Replace an unpublished sideways-only trial rather than adding a
          // retreat to a frame whose translation budget it already consumed.
          const snapshot = moved <= 1e-8 * this.perMeter ? snapshotMover(before) : accepted;
          snapshot.waiting = accepted.waiting;
          restoreMover(m, snapshot);
          const guardBefore = snapshot;
          const at = this.pose(snapshot, undefined, m),
            start = this.pose(before, undefined, m);
          const remaining = Math.max(
            0,
            speeds[i]! * dt - Math.hypot(at.x - start.x, at.y - start.y),
          );
          let recovered = false;
          let lastRetreat = -1;
          for (const metres of RECOVERY.walkerRetreats) {
            const retreat = Math.min(metres * this.perMeter, remaining);
            if (retreat === lastRetreat) continue;
            lastRetreat = retreat;
            restoreMover(m, snapshot);
            // Just past the outside of a corner `d` is below 0, where turning in place still works.
            if (retreat > 0 && retreat > m.d) continue;
            m.d -= retreat;
            this.advance(m, 0, false);
            if (retreat && !fitsGround(m, guardBefore, false)) continue;
            const retreated = snapshotMover(m);
            const heading = facingNow(m);
            this.beginTurn(m);
            this.turnBack(m);
            this.advance(m, 0, false);
            faceGroup(m, m.hx, m.hy, heading);
            if (fitsGround(m, retreated)) {
              m.walked = (snapshot.walked ?? 0) + retreat / this.perMeter;
              recovered = true;
              break;
            }
          }
          if (!recovered && m.kind === 'person') {
            // A curbside walker can back away while retaining its physical facing,
            // then take the guarded rotation once there is enough room for it.
            restoreMover(m, snapshot);
            const heading = facingNow(m);
            const retreat = Math.min(remaining, m.d);
            if (retreat > 0) {
              m.d -= retreat;
              this.advance(m, 0, false);
              if (!fitsGround(m, guardBefore, false)) restoreMover(m, snapshot);
            }
            this.turnBack(m);
            this.advance(m, 0, false);
            m.momentFacing = { ...heading };
            m.bend = undefined;
            recovered = fitsGround(m, guardBefore);
            if (recovered) {
              const at = this.pose(m),
                start = this.pose(snapshot, undefined, m);
              m.walked =
                (snapshot.walked ?? 0) + Math.hypot(at.x - start.x, at.y - start.y) / this.perMeter;
            }
          }
          if (recovered) {
            if (
              m.kind === 'person' &&
              forwardTerrainRejected &&
              snapshot.turnedAt !== undefined &&
              (snapshot.walked ?? 0) - snapshot.turnedAt < WALK_RECOVERY.pocketM &&
              this.canIdle(m)
            ) {
              const [least, most] = WALK_RECOVERY.linger;
              m.pause = least + (most - least) * traitShare(m.rank, Math.floor(m.walked ?? 0));
            }
            m.turnedAt = m.walked ?? 0;
            this.walkerRecoveryProgress.set(m, { travelled: 0, blocked: 0 });
            const pose = this.pose(m);
            this.blockedProgress.set(m, {
              x: pose.x,
              y: pose.y,
              hx: m.hx,
              hy: m.hy,
              leg: legOf(m),
            });
            env?.diagnostics?.recovery(m, 'walker');
          } else {
            restoreMover(m, accepted);
            this.recoverySearchRetry.set(m, RECOVERY.contactRetrySeconds);
          }
        }
        if (!fits && m.kind === 'cat') {
          m.pause = CAT.blockedPause;
          markTurn(m);
          if (!this.turnAnimal(m, fitsGround)) this.turnBack(m);
        }
        const fixedAhead =
          m.kind === 'vehicle' && forwardTerrainRejected && this.stoppedForGood(before, m);
        if (
          m.kind === 'vehicle' &&
          // An unsafe lateral return holds its accepted body until the sweep opens;
          // ordinary give-up recovery would abandon that reserved pose mid-maneuver.
          !m.maneuver &&
          (this.turnsAfter.has(m)
            ? m.roadBackoff === undefined
            : m.waiting >= (this.wading?.giveUp(m) ?? JUNCTION.giveUp) || fixedAhead) &&
          !intentionalHold &&
          !env?.stalled?.has(m) &&
          !pass?.recoveryAttempts?.has(m) &&
          distance > 1e-8 * this.perMeter
        ) {
          recoveredLines ??= new Set();
          if (this.turnsAfter.delete(m)) {
            // It has backed up to where it can turn: from there, not from a step further on again.
            restoreMover(m, before);
            m.roadBackoff = undefined;
            m.waiting = JUNCTION.giveUp;
            moved = curveForward = 0;
            fitsGround(m, m);
          }
          if (this.recoverVehicle(m, fitsGround, table, recoveredLines, pass?.owns, dt)) {
            moved = 0;
            curveForward = 0;
            pass?.recovered?.(m);
            env?.diagnostics?.recovery(m, 'vehicle');
          } else if (this.recoverySearchRetry.get(m) === RECOVERY.contactRetrySeconds)
            // It has just looked for room to turn close by, and found none.
            this.backUpToTurn(m, fitsGround, pass?.owns);
        }
      }
      if (m.vehicle) {
        let travelled = Math.max(0, moved / inner, curveForward);
        if (guard && m.kind === 'vehicle' && travelled > 0 && motionTrial.origin) {
          // Expanded curves and merges can use the whole physical budget with
          // less cursor travel. Do not brake again for that accepted distance.
          const pose = this.pose(m);
          travelled = Math.max(
            travelled,
            Math.hypot(pose.x - motionTrial.origin.x, pose.y - motionTrial.origin.y),
          );
        }
        m.v = travelled / dt;
      }
      const walkingRecovery = isWalker(m.kind) ? this.walkerRecoveryProgress.get(m) : undefined;
      this.recordFilterStep(m, before);
      if (m.vehicle && m.hx * before.hx + m.hy * before.hy <= SWING.cos)
        this.comeAbout(m, { ...this.pose(before, undefined, m) });
      if (walkingRecovery !== undefined) {
        if (moved > 0) {
          walkingRecovery.travelled += moved / this.perMeter;
          walkingRecovery.blocked = 0;
          if (walkingRecovery.travelled >= 0.5) this.walkerRecoveryProgress.delete(m);
        } else if (!intentionalHold && distance > 1e-8 * this.perMeter) {
          // An accepted reversal can have a blocked departure too. Allow
          // another checked recovery after a full eligible wait, rather than
          // requiring forward progress that the new obstacle makes impossible.
          walkingRecovery.blocked += dt;
          if (walkingRecovery.blocked >= WALK_RECOVERY.blockedTurnSeconds)
            this.walkerRecoveryProgress.delete(m);
        }
      }
      const recoveryProgress = m.kind === 'vehicle' ? this.recoveryProgress.get(m) : undefined;
      if (recoveryProgress !== undefined && moved > 0) {
        const travel = recoveryProgress + moved / this.perMeter;
        if (travel >= VEHICLES[m.vehicle!].length) this.recoveryProgress.delete(m);
        else this.recoveryProgress.set(m, travel);
      }
      if (env?.diagnostics && m.kind === 'person') {
        const width = this.geo.widths[m.line] || 4;
        if (Math.abs(m.avoid ?? 0) >= Math.max(0, width / 2 - 0.5) - 1e-8)
          env.diagnostics.tag(m, 'avoidanceLimit');
      }
      if (m.vehicle && (m.waiting ?? 0) > 0) this.motionStats.waiting++;
    }
    if (!shows || shows('person')) this.stepGatherers(dt, near, guard);
    if (!shows || shows('bird')) this.stepFlocks(dt, gustAt, near, env, observing);
    if (!this.crossingWaits.shared) this.crossingWaits.registry.resolve();
    if (!pass) this.finishEffects(clock, dt, env?.wind, undefined, env?.gust);
  }

  /**
   * Someone waiting alone at a stop, a stall or under cover turns to it gently as they arrive, and
   * glances aside now and then (life/glances.ts). A company stands as it is: it turns as one body.
   */
  private lookAbout(
    dt: number,
    clock: number,
    guard?: GroundGuard,
    near?: (x: number, y: number) => boolean,
    owns?: (p: { x: number; y: number }) => boolean,
  ) {
    for (const [m, { state }] of this.scenes.visits) {
      if (m.kind !== 'person' || m.group?.length !== 1 || m === this.inspected) continue;
      const waits = state === 'wait' || state === 'shelter' || state === 'shade';
      if (!waits && state !== 'purchase') continue;
      const angle = waits ? glanceAngle(m.rank, clock) : 0;
      if ((!angle && !m.momentFacing) || (near && !near(m.x, m.y)) || (owns && !owns(m))) continue;
      const c = Math.cos(angle),
        s = Math.sin(angle);
      this.momentHost.turn(
        m,
        angle ? { hx: m.hx * c - m.hy * s, hy: m.hx * s + m.hy * c } : undefined,
        GLANCE.radPerS * dt,
        guard,
      );
    }
  }

  /** Walkers see who is ahead of them on their line (life/overtaking.ts); a runner just runs. */
  private lookAhead(dt: number, minutes?: number) {
    this.overtaking.step(
      dt,
      this.movers,
      this.geo.widths,
      (m, i) => !!this.eligible[i] || m === this.inspected,
      (m) => this.scenes.visits.has(m) && !this.scenes.hidden(m),
      (m) =>
        m.pause > 0 || m.turning || (m.run ?? 0) > 0 || this.momentHost.holds(m)
          ? 0
          : Math.max(
              m.v ?? 0,
              m.speed * (walkerKind(m, minutes) === 'hurried' ? hurriedPace(m) : 1),
            ),
      this.inspected,
    );
  }

  /** Turned about in one step, a vehicle or boat is drawn swinging round to where it is. */
  private comeAbout(m: Mover, was: Pose) {
    m.swing = swingFrom(was, this.pose(m), VEHICLES[m.vehicle!].length, this.perMeter);
  }

  /** Trial heading is part of the body accepted by the guard, including retry and rollback. */
  private trialYaw(m: Mover, before: Mover, moved: number, sideways = 0) {
    if (m.kind === 'vehicle') {
      // A retained heading keeps carrying the body sideways until driving straightens it out.
      const steered = this.shiftSteered;
      this.shiftSteered = false;
      if (steered) return;
      m.roadYaw = before.roadYaw;
      if (moved < 0 && before.roadShift && this.turnsAfter.has(m)) {
        // Backing up a long way it steers to the middle of its lane, off whatever it scraped along.
        const shift = before.roadShift,
          back = Math.min(Math.abs(shift), (-moved / this.perMeter) * ROAD_AVOID.straighten);
        m.roadShift = shift - Math.sign(shift) * back;
        m.roadYaw = undefined;
        return;
      }
      if (!before.roadYaw) return;
      if (moved < 0) {
        // Backing straight out along its heading: the body retraces its path without turning.
        m.roadShift = (before.roadShift ?? 0) + (moved / this.perMeter) * before.roadYaw;
        return;
      }
      const change = this.steerShift(m, before, moved / this.perMeter, undefined, Infinity);
      this.shiftSteered = false;
      if (change) m.roadShift = (before.roadShift ?? 0) + change;
      return;
    }
    m.roadYaw = before.roadYaw;
    if (!isWalker(m.kind)) return;
    const forward = moved / this.perMeter;
    if (m.bend) m.bend = easeBend(m, forward);
    if (!sideways && before.roadYaw === undefined) return;
    const target =
      forward > 1e-4
        ? Math.max(-2 * ROAD_AVOID.slope, Math.min(2 * ROAD_AVOID.slope, sideways / forward))
        : 0;
    const previous = before.roadYaw ?? 0;
    // Distance easing leaves stopped actors' headings unchanged.
    const yaw = previous + (target - previous) * Math.max(0, Math.min(1, forward * 1.5));
    m.roadYaw = !sideways && Math.abs(yaw) < 1e-3 ? undefined : yaw;
  }

  private pedestrianLimiter(
    dt: number,
    view?: PedestrianView,
    shows?: (kind: AgentKind) => boolean,
    near?: (x: number, y: number) => boolean,
    env?: LifeEnv,
  ): ((m: Mover, target: number) => { target: number; held: boolean }) | undefined {
    const localHumans = !shows || shows('person');
    // World occupancy can gain a returning person during scene stepping; keep its reader live.
    if (
      (!view || view.empty) &&
      (!localHumans || (!this.gatherers.length && !this.stalls.length))
    ) {
      let present = false;
      for (const m of this.movers)
        if (m.pedestrianHolds !== undefined || (localHumans && m.kind === 'person')) {
          present = true;
          break;
        }
      if (!present) return;
    }
    return (m, target) => {
      view ??= this.standalonePedestrians(shows, near, env);
      return view.empty && !m.pedestrianHolds
        ? { target, held: false }
        : this.pedestrianControl(m, target, view, dt);
    };
  }

  private standalonePedestrians(
    shows?: (kind: AgentKind) => boolean,
    near?: (x: number, y: number) => boolean,
    env?: LifeEnv,
  ): PedestrianView {
    if (shows && !shows('person')) return EMPTY_PEDESTRIANS;
    if (!this.movers.some((m) => isWalker(m.kind)) && !this.gatherers.length && !this.stalls.length)
      return EMPTY_PEDESTRIANS;
    const occupied = new Occupancy();
    const add = (owner: GroundAgent) => {
      if (near && !near(owner.x, owner.y)) return;
      const bodies = this.groundBodies(owner);
      occupied.set(owner, bodies);
    };
    for (const m of this.movers)
      if (
        isWalker(m.kind) &&
        !this.scenes.hidden(m) &&
        (!env?.levels || m.rank < (m.kind === 'person' ? peopleShare : moverShare)(m, env.levels))
      )
        add(m);
    for (const g of this.gatherers) if (g.rank < gathererShare(g, env?.levels)) add(g);
    for (const s of this.stalls)
      if (s.open !== false && (!env?.levels || s.rank < peopleShare(s, env.levels))) add(s);
    return pedestrianView(occupied, 0);
  }

  /** Any physical member footprint reaches a junction's protected area. */
  junctionFootprint(m: Mover): boolean {
    return this.groundBodies(m).some((body) => {
      const dx = reach(body, 1, 0) * this.perMeter;
      const dy = reach(body, 0, 1) * this.perMeter;
      return this.junctionIndex.junctions.some(
        (junction) =>
          Math.abs(body.x * this.perMeter - junction.x) <= junction.radius + dx &&
          Math.abs(body.y * this.perMeter - junction.y) <= junction.radius + dy,
      );
    });
  }

  private bodyCentresOwned(
    m: Mover,
    owns?: (p: { x: number; y: number }) => boolean,
    bodies = this.groundBodies(m),
  ) {
    return bodies.every((body) => {
      const p = { x: body.x * this.perMeter, y: body.y * this.perMeter };
      return inTile(p) && (!owns || owns(p));
    });
  }

  /** Cooldown applies to failed selection only and advances on eligible simulation steps. */
  private recoverySearchReady(m: Mover, dt: number) {
    const left = (this.recoverySearchRetry.get(m) ?? 0) - dt;
    if (left > 1e-9) {
      this.recoverySearchRetry.set(m, left);
      return false;
    }
    this.recoverySearchRetry.delete(m);
    return true;
  }

  /** Where fixed ground last stopped a vehicle, m along its line, and since when. */
  private readonly fixedStops = new WeakMap<
    Mover,
    { line: number; dir: 1 | -1; at: number; since: number }
  >();

  /** Whether one that fixed ground stops now has tried to get past there for long enough. */
  private stoppedForGood(m: Mover, owner: Mover): boolean {
    const at = this.travelled(m);
    const stop = this.fixedStops.get(owner);
    if (
      !stop ||
      stop.line !== m.line ||
      stop.dir !== m.dir ||
      Math.abs(at - stop.at) > RECOVERY.sameStopM
    ) {
      this.fixedStops.set(owner, { line: m.line, dir: m.dir, at, since: this.time });
      return false;
    }
    return this.time - stop.since >= RECOVERY.fixedSeconds;
  }

  /** Whoever backs up to where there is room to turn round. */
  private readonly turnsAfter = new WeakSet<Mover>();
  /** And when it last set out to, by this tile's own time. */
  private readonly retreated = new WeakMap<Mover, number>();

  /** Whether no body reaches a junction on its way from `before`. */
  private offJunctions(bodies: readonly Body[], before: readonly Body[]): boolean {
    const pm = this.perMeter;
    return bodies.every((b, index) => {
      const old = before[index]!;
      const radius = (Math.hypot(b.length, b.width) * pm) / 2;
      return !this.junctionIndex.junctions.some(
        (j) =>
          Math.min(old.x, b.x) * pm - radius <= j.x + j.radius &&
          Math.max(old.x, b.x) * pm + radius >= j.x - j.radius &&
          Math.min(old.y, b.y) * pm - radius <= j.y + j.radius &&
          Math.max(old.y, b.y) * pm + radius >= j.y - j.radius,
      );
    });
  }

  /** Turns a vehicle round where it is, and has it forget where it was going. */
  private turnRound(m: Mover) {
    this.turnBack(m);
    m.curveLengthM = undefined;
    m.curveCorner = undefined;
    delete m.next;
    delete m.came;
    delete m.entered;
    delete m.junctionRoute;
    if (m.routing) m.routing = { seed: m.routing.seed, turns: m.routing.turns };
    this.advance(m, 0, false);
  }

  /**
   * Has a vehicle that nothing lets past, and that can't turn round there, back up along its street
   * to where it can (`turnsAfter`).
   */
  private backUpToTurn(m: Mover, guard: GroundGuard, owns: StepPass['owns']) {
    // Not again right after something behind it was in the way: steering out may do meanwhile. One
    // that has tried that for long enough has only scraped along.
    const since = m.waiting! < JUNCTION.giveUp ? this.cornered : this.retreated;
    if (this.time - (since.get(m) ?? -Infinity) < MEET.retry) return;
    const before = snapshotMover(m);
    // Each place is compared only with itself: the way there is checked as it goes.
    const fits = () => {
      const bodies = this.groundBodies(m);
      return (
        inTile(m) &&
        (!owns || owns(m)) &&
        this.bodyCentresOwned(m, owns, bodies) &&
        this.offJunctions(bodies, bodies) &&
        guard(m, undefined, false)
      );
    };
    let found: number | undefined;
    for (const metres of RECOVERY.longRetreats) {
      restoreMover(m, before);
      m.roadShift = undefined;
      if (this.reverseOnLine(m, metres * this.perMeter) < metres * this.perMeter - 1e-6) break;
      this.advance(m, 0, false);
      if (!fits()) continue;
      const approached = { ...m };
      this.turnRound(m);
      // It must also have room to swing round, as when it gets there (`recoverVehicle`).
      if (!fits() || !guard(m, approached)) continue;
      found = metres;
      break;
    }
    restoreMover(m, before);
    if (found === undefined) return;
    this.retreated.set(m, this.time);
    m.roadBackoff = found;
    this.turnsAfter.add(m);
  }

  /** A recovery reverses a two-way road vehicle only through checked, source-owned space. */
  recoverVehicle(
    m: Mover,
    guard: GroundGuard,
    table: JunctionTable,
    lines: Set<number>,
    owns: ((p: { x: number; y: number }) => boolean) | undefined,
    dt: number,
  ): boolean {
    if (
      dt <= 0 ||
      m.kind !== 'vehicle' ||
      !m.vehicle ||
      this.geo.oneway?.[m.line] ||
      (lines.has(m.line) && !this.recoveryApproaches.has(m)) ||
      (this.recoveryLeaders.has(m.line) && this.recoveryLeaders.get(m.line) !== m) ||
      this.recoveryProgress.has(m)
    )
      return false;
    // At the line it is at the junction's edge: it backs up from there before it turns.
    const leaves =
      this.recoveryApproaches.get(m)?.leaves ??
      (this.oncoming.turnsBack(m) &&
        ![...(this.junctionTable?.holds(m) ?? [])].some(({ inside }) => inside));
    if (!leaves && this.junctionFootprint(m)) return false;
    if (this.narrows?.keeps(m) && !this.detours?.turnsBack(m)) return false;
    const before = { ...m };
    const sourceOwned = (previous = m, leaving = false) => {
      const bodies = this.groundBodies(m);
      return (
        inTile(m) &&
        (!owns || owns(m)) &&
        this.bodyCentresOwned(m, owns, bodies) &&
        (leaving || this.offJunctions(bodies, this.groundBodies(previous)))
      );
    };
    let candidate = this.recoveryApproaches.get(m);
    if (
      candidate &&
      (candidate.line !== m.line || candidate.from !== m.from || candidate.dir !== m.dir)
    ) {
      this.recoveryApproaches.delete(m);
      if (this.recoveryLeaders.get(candidate.line) === m)
        this.recoveryLeaders.delete(candidate.line);
      return false;
    }
    if (!candidate) {
      if (!this.recoverySearchReady(m, dt)) return false;
      // Reject-only whole-corridor inspection, including usable departure space.
      // The actual translation is executed in subsequent speed-bounded steps.
      for (const retreat of RECOVERY.retreats) {
        for (const shift of [...new Set([before.roadShift ?? 0, 0])]) {
          restoreMover(m, before);
          if (retreat * this.perMeter > m.d) continue;
          m.d -= retreat * this.perMeter;
          m.roadShift = shift;
          this.advance(m, 0, false);
          if (!sourceOwned(leaves ? m : before) || !guard(m, before, false)) continue;
          const approach = { ...m };
          this.turnRound(m);
          if (!sourceOwned(approach) || !guard(m, approach, false)) continue;
          const reversed = { ...m };
          const { length } = VEHICLES[m.vehicle];
          if (this.lineLength(m.line) / this.perMeter - this.travelled(m) < length) continue;
          this.advance(m, length * this.perMeter, false);
          // It may drive on over the edge of the tile, like anyone.
          if (!this.offJunctions(this.groundBodies(m), this.groundBodies(reversed))) continue;
          if (!guard(m, reversed, false)) continue;
          candidate = {
            line: before.line,
            from: before.from,
            dir: before.dir,
            d: approach.d,
            shift,
            leaves,
          };
          break;
        }
        if (candidate) break;
      }
      restoreMover(m, before);
      if (!candidate) {
        this.recoverySearchRetry.set(m, RECOVERY.contactRetrySeconds);
        return false;
      }
      this.recoveryApproaches.set(m, candidate);
    }
    if (this.recoveryLeaders.get(m.line) !== m) this.recoveryLeaders.set(m.line, m);
    lines.add(m.line);
    const rejected = () => {
      candidate.blocked = (candidate.blocked ?? 0) + dt;
      if (candidate.blocked >= RECOVERY.vehicleApproachSeconds - 1e-9) {
        this.recoveryApproaches.delete(m);
        if (this.recoveryLeaders.get(candidate.line) === m)
          this.recoveryLeaders.delete(candidate.line);
        // The road ahead may be free by now, so it tries that for as long.
        this.recoverySearchRetry.set(m, RECOVERY.vehicleApproachSeconds);
      }
      restoreMover(m, before);
      return false;
    };
    const dx = (candidate.d - m.d) / this.perMeter,
      dy = candidate.shift - (m.roadShift ?? 0);
    const distance = Math.hypot(dx, dy);
    const share = distance
      ? Math.min(1, (dt * Math.min(ROAD_AVOID.steer, m.speed / this.perMeter)) / distance)
      : 1;
    m.d += dx * this.perMeter * share;
    m.roadShift = (m.roadShift ?? 0) + dy * share;
    this.advance(m, 0, false);
    if (!sourceOwned(before, leaves) || !guard(m, before, false)) {
      return rejected();
    }
    if (share < 1) {
      candidate.blocked = 0;
      m.guardWait = undefined;
      m.terrainWait = undefined;
      guard(m, m);
      return false;
    }
    const approached = { ...m };
    this.turnRound(m);
    if (!sourceOwned(approached) || !guard(m, approached)) {
      return rejected();
    }
    this.recoveryApproaches.delete(m);
    this.recoveryLeaders.delete(m.line);
    m.roadSteering = undefined;
    m.roadBackoff = undefined;
    m.guardWait = undefined;
    m.terrainWait = undefined;
    table.release(m);
    lines.add(m.line);
    m.v = 0;
    m.waiting = before.waiting ?? 0;
    // Rearm only after sustained accepted travel clears the previous vehicle footprint.
    this.recoveryProgress.set(m, 0);
    this.comeAbout(m, { ...this.pose(approached, undefined, m) });
    const pose = this.pose(m);
    this.blockedProgress.set(m, { x: pose.x, y: pose.y, hx: m.hx, hy: m.hy, leg: legOf(m) });
    return true;
  }

  /**
   * Whether a step would take someone off the curb onto a crossing in front of a vehicle that
   * couldn't stop for them. One that can stop yields (pedestrians.ts), and they cross.
   */
  private trafficTooClose(m: Mover, distance: number): boolean {
    if (this.pedestrianCrossings.empty) return false;
    const pm = this.perMeter;
    const from = this.pose(m, this.pedestrianPose);
    const fx = from.x / pm,
      fy = from.y / pm;
    const crossings = this.pedestrianCrossings.entered(
      { x: fx, y: fy },
      { x: fx + (m.hx * distance) / pm, y: fy + (m.hy * distance) / pm },
    );
    if (!crossings.length) return false;
    const at: Pose = { x: 0, y: 0, hx: 0, hy: 0 };
    for (const c of crossings)
      for (const v of this.movers) {
        if (v.kind !== 'vehicle' || !v.vehicle || v.line !== c.line) continue;
        const speed = (v.v ?? v.speed) / pm;
        if (speed < WALK_GAP.movingMs) continue;
        this.pose(v, at);
        const ahead = (c.body.x - at.x / pm) * at.hx + (c.body.y - at.y / pm) * at.hy;
        const { length } = VEHICLES[v.vehicle];
        const stopping =
          (speed * speed) / (2 * kinematicsOf(v.vehicle).brake) +
          length / 2 +
          WALK_GAP.marginM +
          WALK_GAP.fogM * this.sight.of(v);
        if (ahead > -length / 2 - c.body.length / 2 && ahead < stopping) return true;
      }
    return false;
  }

  /** Someone on foot starts turning round where they stand, from the way they face now. */
  private beginTurn(m: Mover) {
    // A dog after the cursor doesn't stop for it: it comes round as it goes (`Mover.bend`).
    if (!isWalker(m.kind) || m.pointerDog) return;
    const { hx, hy } = m.turning ? turningFacing(m.turning, m) : walkerFacing(m);
    m.turning = { hx, hy, left: TURN_AROUND.seconds };
  }

  /** Turn a walker back where it stands: now heading for the vertex it was walking away from. */
  private turnBack(m: Mover) {
    const to = m.from + m.dir;
    m.d = this.segment(m.from, to) - m.d;
    m.from = to;
    m.dir = m.dir === 1 ? -1 : 1;
    if (!isWalker(m.kind)) return;
    // The body stays put: what was on the right of the line is now on the left.
    if (m.avoid) m.avoid = -m.avoid;
    m.hx = -m.hx;
    m.hy = -m.hy;
    // People turn on the spot (`beginTurn`), and animals with a moment to; a fleeing cat or a dog
    // after the cursor comes round as it sets off.
    if (m.kind !== 'person') m.bend = m.turning ? undefined : wrapTurn((m.bend ?? 0) + Math.PI);
  }

  /**
   * A walker passing a vertex keeps its body where it is: `past` (tile units beyond the vertex) and
   * its offset, both along the old segment, become a place along the new one. On the inside of a
   * corner that is a little way in; on the outside, a little short of its start.
   */
  private roundCorner(m: Mover, past: number, turned: boolean, left: number) {
    const { coords } = this.geo;
    const to = m.from + m.dir;
    const length = this.segment(m.from, to);
    m.d = past;
    if (length <= 0) return;
    const hx = (coords[to * 2]! - coords[m.from * 2]!) / length,
      hy = (coords[to * 2 + 1]! - coords[m.from * 2 + 1]!) / length;
    const cos = m.hx * hx + m.hy * hy,
      sin = m.hx * hy - m.hy * hx;
    if (past || m.avoid) {
      const lane = (m.avoid ?? 0) * this.perMeter;
      m.d = past * cos + lane * sin;
      m.avoid = (lane * cos - past * sin) / this.perMeter;
    }
    // At a dead end walkers turn on the spot (`beginTurn`), each where they stand.
    if (turned && m.turning) {
      faceGroup(m, hx, hy);
      if (m.kind !== 'person') m.bend = undefined;
    }
    // A step long enough to be well past the corner has already come round it.
    else if (left * WALK_TURN.perM > 5 * this.perMeter) m.bend = undefined;
    else if (m.bend || cos < 1 - 1e-9)
      m.bend = wrapTurn((m.bend ?? 0) + headingTurn(hx, hy, m.hx, m.hy));
    m.hx = hx;
    m.hy = hy;
  }

  /** A dog or cat turns back on the spot, if it has the room to. */
  private turnAnimal(m: Mover, guard: GroundGuard): boolean {
    const before = snapshotMover(m);
    this.beginTurn(m);
    this.turnBack(m);
    this.advance(m, 0, false);
    if (guard(m, before)) return true;
    restoreMover(m, before);
    return false;
  }

  /** Frozen and seasonally hidden residents retain a burst slot until it ends. */
  private reconcileRush(): number {
    let count = 0;
    for (let pool = 0; pool < 2; pool++) {
      const movers = pool === 0 ? this.movers : this.suppressedGround?.movers.hidden;
      if (!movers) continue;
      for (let i = 0; i < movers.length; i++) {
        const m = movers[i]!;
        if ((m.rush ?? 0) <= 0) continue;
        if (
          this.scenes.raining ||
          m.kind !== 'vehicle' ||
          !RUSH_KINDS.has(m.vehicle!) ||
          this.scenes.visits.has(m) ||
          this.scenes.services.has(m) ||
          count >= DRIVE.rush.maxPerTile
        )
          m.rush = 0;
        else count++;
      }
    }
    return count;
  }

  /** Own random stream: admissions never perturb population, appearance or routing seeds. */
  private rushTick(m: Mover, dt: number, room: boolean) {
    if (this.scenes.raining || this.scenes.visits.has(m) || this.scenes.services.has(m)) {
      if (m.rush) m.rush = 0;
    } else if ((m.rush ?? 0) > 0) {
      m.rush = (m.waiting ?? 0) > 0 ? 0 : Math.max(0, m.rush! - dt);
    } else if (
      room &&
      (m.waiting ?? 0) <= 0 &&
      RUSH_KINDS.has(m.vehicle!) &&
      !this.blind(m) &&
      this.rushRng() < DRIVE.rush.chance * dt
    )
      m.rush = between(this.rushRng, DRIVE.rush.seconds);
  }

  /** Cancel a live run, reporting whether it occupied a running slot. */
  private stopRun(m: Mover): boolean {
    if ((m.run ?? 0) <= 0) return false;
    m.run = 0;
    return true;
  }

  /**
   * A random run's pace (config.ts `RUN`), or undefined while walking or in rain. Someone
   * walking alone now and then runs a few seconds while there is `room` (fewer than
   * `RUN.maxPerTile` in the tile running). A run ends early when held up or rain starts.
   */
  private runSpeed(m: Mover, dt: number, room: boolean): number | undefined {
    if (this.scenes.raining) {
      if (m.run) m.run = 0;
      return;
    }
    if ((m.run ?? 0) > 0) m.run = (m.waiting ?? 0) > 0 ? 0 : Math.max(0, m.run! - dt);
    else if (
      room &&
      (m.waiting ?? 0) <= 0 &&
      m.group?.length === 1 &&
      m.group[0]!.figure === 'adult' &&
      this.runRng() < RUN.chance * dt &&
      walkerKind(m) !== 'elder'
    )
      m.run = between(this.runRng, RUN.seconds);
    return (m.run ?? 0) > 0 ? runPace(m, RUN.speed, this.perMeter) : undefined;
  }

  /** A pet going after the cursor: along its walking lines, to sit where it is nearest. */
  private followPointer(
    m: Mover,
    pointer: FlockPointer,
    guard: GroundGuard,
    dt: number,
  ): number | undefined {
    const pose = this.pose(m),
      dx = pointer.x - pose.x,
      dy = pointer.y - pose.y;
    const distance = Math.hypot(dx, dy),
      speed = Math.max(m.speed, leadPace(m.kind) * this.perMeter),
      tolerance = Math.max(0.5 * this.perMeter, speed * dt),
      along = dx * m.hx + dy * m.hy,
      to = m.from + m.dir;
    const lineEnd = to === this.first(m.line) || to === this.last(m.line);
    const toward = (from: number, next: number) => {
      const c = this.geo.coords;
      return (
        (pointer.x - c[to * 2]!) * (c[next * 2]! - c[from * 2]!) +
          (pointer.y - c[to * 2 + 1]!) * (c[next * 2 + 1]! - c[from * 2 + 1]!) >
        0
      );
    };
    const onward = lineEnd
      ? this.exitOptions(m, to).some((code) => {
          const exit = this.directedExit(code, to),
            next = exit.vertex + exit.dir;
          return toward(exit.vertex, next);
        })
      : toward(to, to + m.dir);
    const blockedEnd = lineEnd && this.segment(m.from, to) - m.d <= tolerance && !onward;
    const arrived = distance <= POINTER.sit * pointer.cellMeters * this.perMeter;
    if ((arrived || (Math.abs(along) <= tolerance && !onward) || blockedEnd) && this.canIdle(m)) {
      const before = snapshotMover(m);
      if (distance > 1e-9) m.momentFacing = { hx: dx / distance, hy: dy / distance };
      if (guard(m, before)) {
        if (arrived && m.pointerDog !== 'sit') this.pointerEvents.push({ owner: m, mood: 'happy' });
        m.pointerDog = arrived ? 'sit' : 'follow';
        m.pause = arrived ? 1 : 0;
        m.v = 0;
        m.lying = false;
        m.waiting = 0;
        return;
      }
      restoreMover(m, before);
    }
    m.pointerDog = 'follow';
    m.pause = 0;
    m.momentFacing = undefined;
    if (along < 0 && !onward) {
      const before = snapshotMover(m);
      this.turnBack(m);
      this.advance(m, 0, false);
      if (!guard(m, before)) {
        restoreMover(m, before);
        return;
      }
    }
    m.v = speed;
    return speed;
  }

  private pointerExit(m: Mover, options: readonly number[], vertex: number) {
    const pointer = m.pointerDog && this.tilePointer;
    if (!pointer || !options.length) return;
    let best = options[0]!,
      score = -Infinity;
    const dx = pointer.x - m.x,
      dy = pointer.y - m.y;
    for (const code of options) {
      const target = this.directedExit(code, vertex),
        next = target.vertex + target.dir;
      const x = this.geo.coords[next * 2]! - this.geo.coords[target.vertex * 2]!,
        y = this.geo.coords[next * 2 + 1]! - this.geo.coords[target.vertex * 2 + 1]!;
      const value = (dx * x + dy * y) / (Math.hypot(x, y) || 1);
      if (value > score || (value === score && code < best)) {
        best = code;
        score = value;
      }
    }
    return best;
  }

  private homeFor(m: Mover): PetHome {
    const { coords } = this.geo;
    const [first, last] = [this.first(m.line), this.last(m.line)];
    return chooseHome(m, coords, first, last, this.scenes.sites, this.perMeter);
  }

  /** How a dog or cat behaves this far from home, at this hour; borrowed until the next call. */
  private habitOf(m: Mover, env: LifeEnv | undefined): PetHabit {
    m.home ??= this.homeFor(m);
    const minutes = env?.minutes;
    const hot = hotAt(minutes, env?.rain ?? 0, env?.sunAltitude);
    return petHabit(m, this.perMeter, minutes, hot, this.habit);
  }

  /** A street dog wandering about its home (life/pet-motion.ts, life/pet-habits.ts). */
  private dogSpeed(
    m: Mover,
    dt: number,
    idle: boolean,
    guard: GroundGuard,
    env: LifeEnv | undefined,
  ): number | undefined {
    const habit = this.habitOf(m, env);
    habit.pace = this.petCompany.pace(m);
    const speed = stepDog(m, dt, idle, this.dogRng, this.perMeter, habit);
    if (speed !== 'turn') return speed;
    if (habit.turn) this.turnForHome(m, guard);
    else this.turnAnimal(m, guard);
    return undefined;
  }

  /** One with no room to turn for home walks on, and tries again a little further. */
  private turnForHome(m: Mover, guard: GroundGuard) {
    if (this.turnAnimal(m, guard)) turnedHome(m);
    else markTurn(m);
  }

  /**
   * Where a flock goes next: a tree to land in (with its species' chance, life/birds.ts
   * `BirdSpec.perch`, or always if the tile has no roost), else a roost to circle, more likely
   * one of a habitat its species favors.
   */
  private pickDestination(flock: Flock, { prepare = true }: { prepare?: boolean } = {}) {
    delete flock.tapLanding;
    const roosts = this.geo.roosts.length / 2;
    const perches = this.geo.perches.length / 2;
    const spec = BIRD_SPECIES[flock.species];
    flock.stay = between(this.birdRng, BIRDS.stay);
    flock.landing = false;
    flock.feeding = false;
    flock.home = -1;
    flock.landingAttempted = false;
    flock.landingBlend = 0;
    // Those that are fresh out of the leaves come down to bathe, right where they went round.
    const bathes = flock.bathes === 'soon' && spec.ground > 0 && prepare;
    delete flock.bathes;
    if (bathes && this.prepareLanding(flock)) {
      flock.bathes = 'now';
      return;
    }
    if (perches > 0 && !spec.nocturnal && (roosts === 0 || this.birdRng() < spec.perch)) {
      flock.perch = Math.floor(this.birdRng() * perches);
    } else {
      flock.perch = -1;
      if (roosts > 1) flock.roost = this.pickRoost(flock.species, this.birdRng);
      if (roosts > 0 && spec.ground > 0 && this.birdRng() < spec.ground && prepare)
        this.prepareLanding(flock);
    }
  }

  /** Stage a complete safe layout before changing the flock or any of its bird identities. */
  flushFlock(flock: Flock, zoom = 19) {
    this.beginPointerTakeoff(flock);
    this.beginDeparture(flock);
    this.recordStartle(flock, this.emoji.observes(zoom));
    flock.perched = flock.landed = flock.landing = flock.feeding = false;
    flock.perch = flock.home = -1;
    flock.landingAttempted = false;
    flock.landingBlend = 0;
    flock.scatter = PERCH.scatter;
    delete flock.tapLanding;
    delete flock.cover;
    delete flock.bathes;
    flock.stay = 20 + (flock.birds[0]?.phase ?? 0) * 10;
    this.toNearestRoost(flock);
  }
  private toNearestRoost(flock: Flock) {
    let closest = Infinity;
    for (let i = 0; i < this.geo.roosts.length / 2; i++) {
      const distance = Math.hypot(
        this.geo.roosts[i * 2]! - flock.x,
        this.geo.roosts[i * 2 + 1]! - flock.y,
      );
      if (distance < closest) {
        closest = distance;
        flock.roost = i;
      }
    }
  }
  /**
   * Someone clicked one of its birds. Those that sit burst out all ways from the middle of them, and
   * those in the air make off from `at`.
   */
  frighten(flock: Flock, at: Point, cell: number, zoom: number) {
    const { reach, seconds } = STARTLE.birds;
    const sitting = flock.perched || flock.landed;
    const { x, y } = sitting ? flock : at;
    const cellMeters = Math.max(cell, reach / BIRD_POINTER.cells);
    flock.fright = { x, y, cellMeters, left: seconds };
    const observing = this.emoji.observes(zoom);
    this.recordStartle(flock, observing);
    if (!sitting) return;
    this.beginBirdFlights(flock, flock.fright, observing);
    for (const { flight } of flock.birds) if (flight) burst(flight, flock.fright);
    this.flushFlock(flock, zoom);
  }
  scatterFeed(at: Point, tap: LifeTap, clock: number) {
    const terrain = (this.forageTerrain ??= complete(
      prepareForageTerrainSteps(this.geo, this.perMeter, this.forageMode),
    ));
    if (!forageable('pigeon', Habitat.park, at.x, at.y, terrain, this.perMeter)) return false;
    this.tapFeed = {
      ...at,
      until: clock + 20,
      inhibited: tap.pointer === 'mouse',
      revision: tap.pointerRevision ?? 0,
      cellMeters: tap.cellMeters,
      seed: hashString(`${tap.at[0]}/${tap.at[1]}`),
    };
    return true;
  }
  /** Feed targets use fixed samples; saved tree-return anchors remain exact in prepareLanding. */
  prepareFeedLanding(flock: Flock, at: Point) {
    const spec = FORAGE_SPECIES[flock.species],
      terrain = this.forageTerrain;
    if (!spec || !terrain) return false;
    const habitat = (this.geo.roostHabitats[flock.roost] ?? Habitat.park) as Habitat;
    const ok = (p: Point) => {
      this.forageCheckCount++;
      return (
        forageable(flock.species, habitat, p.x, p.y, terrain, this.perMeter, this.river) &&
        (!this.forageGuard || this.forageGuard(p, p))
      );
    };
    const radius = Math.min(2, spec.patch) * this.perMeter;
    const center = feedSpot(at, radius, ok);
    if (!center) return false;
    const placements: Point[] = [];
    for (let i = 0; i < flock.birds.length; i++) {
      const bird = flock.birds[i]!,
        angle = bird.phase * 2 * Math.PI + i * 2.399963229728653;
      const desired = {
        x: center.x + Math.cos(angle) * radius * 0.5,
        y: center.y + Math.sin(angle) * radius * 0.5,
      };
      const fits = (p: Point) => Math.hypot(p.x - at.x, p.y - at.y) <= radius && ok(p);
      const p = fits(desired) ? desired : feedSpot(center, radius, fits, angle);
      if (!p) return false;
      placements.push({ x: p.x - center.x, y: p.y - center.y });
    }
    if (flock.perched || flock.landed) this.beginPointerTakeoff(flock);
    this.beginDeparture(flock);
    for (let i = 0; i < flock.birds.length; i++) {
      const bird = flock.birds[i]!,
        p = placements[i]!;
      bird.gx = bird.tx = p.x;
      bird.gy = bird.ty = p.y;
      bird.face = bird.phase * 2 * Math.PI;
      bird.wait = 0;
    }
    flock.lx = center.x;
    flock.ly = center.y;
    flock.landing = true;
    flock.tapLanding = true;
    flock.landingBlend = 0;
    flock.landed = flock.perched = false;
    flock.perch = -1;
    flock.home = -1;
    return true;
  }
  private prepareLanding(flock: Flock, preferred?: Point): boolean {
    flock.landingAttempted = true;
    const spec = FORAGE_SPECIES[flock.species];
    if (!spec || !this.geo.roosts.length) return false;
    const terrain = this.forageTerrain;
    if (!terrain) return false;
    const habitat = (this.geo.roostHabitats[flock.roost] ?? Habitat.park) as Habitat;
    const ok = (p: Point) => {
      this.forageCheckCount++;
      return (
        forageable(flock.species, habitat, p.x, p.y, terrain, this.perMeter, this.river) &&
        (!this.forageGuard || this.forageGuard(p, p))
      );
    };
    const origin = {
      x: this.geo.roosts[flock.roost * 2]!,
      y: this.geo.roosts[flock.roost * 2 + 1]!,
    };
    const centre = forageSpot(
      flock.species,
      habitat,
      origin,
      terrain,
      this.perMeter,
      this.forageRng,
      // A tree return retains the exact saved patch. An unsafe saved anchor declines the return.
      (p) => ok(p) && (!preferred || (p.x === preferred.x && p.y === preferred.y)),
      preferred,
      this.river,
    );
    if (!centre) return false;
    const patch = spec.patch * this.perMeter;
    const pickOffset = forageOffsets(
      flock.species,
      habitat,
      centre,
      terrain,
      this.perMeter,
      this.forageRng,
      this.river,
    );
    const placements: Point[] = [];
    for (const bird of flock.birds) {
      const turn = bird.phase * 6;
      let offset = {
        x: bird.ox * Math.cos(turn) - bird.oy * Math.sin(turn),
        y: bird.ox * Math.sin(turn) + bird.oy * Math.cos(turn),
      };
      const fits = (p: Point) =>
        ok({ x: centre.x + p.x, y: centre.y + p.y }) && Math.hypot(p.x, p.y) <= patch;
      if (!fits(offset)) {
        let found = false;
        for (let attempt = 0; attempt < FORAGE.attempts; attempt++) {
          const candidate = pickOffset();
          if (!candidate) continue;
          offset = candidate;
          if (fits(offset)) {
            found = true;
            break;
          }
        }
        if (!found) return false;
      }
      placements.push(offset);
    }
    for (let i = 0; i < flock.birds.length; i++) {
      const bird = flock.birds[i]!,
        p = placements[i]!;
      bird.gx = bird.tx = p.x;
      bird.gy = bird.ty = p.y;
      bird.face = bird.phase * 2 * Math.PI;
      bird.wait = 0;
    }
    flock.lx = centre.x;
    flock.ly = centre.y;
    flock.landing = true;
    delete flock.tapLanding;
    flock.landingBlend = 0;
    flock.landed = flock.perched = false;
    flock.perch = -1;
    return true;
  }

  /** Capture the visible layout before destination selection can replace ground offsets. */
  private beginDeparture(flock: Flock): void {
    if (!flock.landed && !flock.landing) return;
    const approach = flock.landed ? 1 : flock.landingBlend;
    const departure = flock.departureBlend ?? 0;
    const spread = flock.landed ? 1 : 1 + (3 * flock.scatter) / PERCH.scatter;
    for (const bird of flock.birds) {
      const turn = (flock.landed ? 0 : this.time * 0.8) + bird.phase * 6;
      const cos = Math.cos(turn) * spread,
        sin = Math.sin(turn) * spread;
      const ox = bird.ox * cos - bird.oy * sin,
        oy = bird.ox * sin + bird.oy * cos;
      let x = ox + ((bird.gx ?? ox) - ox) * approach,
        y = oy + ((bird.gy ?? oy) - oy) * approach;
      if (bird.departure && departure > 0) {
        x += (bird.departure.x - x) * departure;
        y += (bird.departure.y - y) * departure;
      }
      bird.departure = { x, y };
    }
    flock.departureBlend = 1;
  }

  private stepGroundFlock(flock: Flock, dt: number): void {
    const spec = FORAGE_SPECIES[flock.species];
    if (!spec) return;
    flock.bout -= dt;
    if (flock.bout <= 0) {
      flock.feeding = !flock.feeding;
      flock.bout = between(this.forageRng, flock.feeding ? spec.feed : spec.rest);
      if (!flock.feeding) {
        for (const bird of flock.birds)
          if (isForager(bird)) {
            bird.tx = bird.gx;
            bird.ty = bird.gy;
          }
        let nearest = -1,
          reach = FORAGE.reach * this.perMeter;
        if (spec.treeRest > 0 && this.geo.perches.length > 0 && this.forageRng() < spec.treeRest)
          for (let i = 0; i < this.geo.perches.length / 2; i++) {
            const distance = Math.hypot(
              this.geo.perches[i * 2]! - flock.x,
              this.geo.perches[i * 2 + 1]! - flock.y,
            );
            if (distance <= reach) {
              nearest = i;
              reach = distance;
            }
          }
        if (nearest >= 0) {
          this.beginDeparture(flock);
          flock.home = flock.roost;
          flock.landed = flock.perched = flock.landing = false;
          flock.perch = nearest;
          return;
        }
      }
    }
    if (!flock.feeding) return;
    const terrain = this.forageTerrain;
    if (!terrain) return;
    const habitat = (this.geo.roostHabitats[flock.roost] ?? Habitat.park) as Habitat;
    const context = this.forageContext;
    context.x = flock.x;
    context.y = flock.y;
    context.lx = flock.lx;
    context.ly = flock.ly;
    context.perMeter = this.perMeter;
    context.species = flock.species;
    context.habitat = habitat;
    context.terrain = terrain;
    for (const bird of flock.birds)
      if (isForager(bird)) stepForager(bird, spec, dt, this.forageRng, context);
    rebaseForagers(flock, flock.birds, spec.patch * this.perMeter);
  }

  /**
   * Whether someone out (below their kind's `levels`, if given) comes within a sitting flock's
   * `wary` distance (life/birds.ts): walking or driving by, a dog twice as far. People standing
   * still, sitting, and dogs lying down leave it be.
   */
  private disturbed(flock: Flock, levels?: Activity, folklore?: { x: number; y: number }): boolean {
    if (
      folklore &&
      Math.hypot(folklore.x - flock.x, folklore.y - flock.y) < FOLKLORE.flockRadius * this.perMeter
    )
      return true;
    const { wary } = BIRD_SPECIES[flock.species];
    if (wary <= 0) return false;
    const reach = wary * this.perMeter;
    const within = (x: number, y: number, r: number) =>
      (x - flock.x) ** 2 + (y - flock.y) ** 2 < r * r;
    for (const m of this.movers) {
      if (this.ownership && !this.ownership(m)) continue;
      if (levels && m.rank >= moverShare(m, levels)) continue;
      if (this.momentHost.moments.busy(m)) continue;
      if (m.pause > 0 && m.kind !== 'train') continue;
      if (within(m.x, m.y, m.kind === 'dog' ? 2 * reach : reach)) return true;
    }
    for (const g of this.gatherers) {
      if (this.momentHost.moments.busy(g)) continue;
      if (this.ownership && !this.ownership(g)) continue;
      if (g.behavior === 'sit' || g.pause > 0) continue;
      if (g.rank >= gathererShare(g, levels)) continue;
      if (within(g.x, g.y, reach)) return true;
    }
    return false;
  }

  /** A roost for a flock of `species`, weighted by how much it favors each one's habitat. */
  private pickRoost(species: BirdSpecies, rng: () => number): number {
    const { habitats } = BIRD_SPECIES[species];
    const kinds = this.geo.roostHabitats;
    const weight = (i: number) =>
      // Any roost now and then, so a flock is never stuck over one.
      0.1 + habitats[HABITAT_NAMES[kinds[i] ?? Habitat.park]!];
    let total = 0;
    for (let i = 0; i < kinds.length; i++) total += weight(i);
    let pick = rng() * total;
    for (let i = 0; i < kinds.length; i++) {
      pick -= weight(i);
      if (pick < 0) return i;
    }
    return kinds.length - 1;
  }

  /** Whether one of the visitor's little clouds rains on a flock, or so close to it that it minds. */
  private isRainedOn(flock: Flock) {
    const minds = +!!flock.cover;
    const beyond = BIRD_COVER.cloud[minds]! * this.perMeter;
    return this.scenes.clouds.some(
      ({ x, y, reach, rain }) =>
        rain >= BIRD_COVER.rain[minds]! && Math.hypot(flock.x - x, flock.y - y) < reach + beyond,
    );
  }

  /** It makes for the nearest tree, or stays in its own; none that the pointer is over. */
  private chooseCover(flock: Flock, pointer?: FlockPointer) {
    const { perches } = this.geo;
    let [closest, tree] = [Infinity, flock.perched ? flock.perch : -1];
    if (tree < 0)
      for (let i = 0; i < perches.length / 2; i++) {
        const at = { x: perches[i * 2]!, y: perches[i * 2 + 1]! };
        const distance = Math.hypot(at.x - flock.x, at.y - flock.y);
        if (distance >= closest || (pointer && this.pointerNear(flock, pointer, at, true)))
          continue;
        [closest, tree] = [distance, i];
      }
    if (tree < 0) return;
    flock.cover = {
      x: perches[tree * 2]!,
      y: perches[tree * 2 + 1]!,
      reach: BIRD_COVER.leaves * this.perMeter,
      stage: 'soon',
      wait: BIRD_COVER.starts * ownOf(flock, 1),
      open: 1,
    };
    return tree;
  }

  /**
   * From the first drops on, whoever perches is in the leaves of a tree, and nothing brings it out
   * until the rain is over and it is day: then the whole flock bursts out, one bird after another.
   * Whether it sits in there, and the rest of its step is off.
   */
  private stepCover(flock: Flock, dt: number, sheltering: boolean, env?: LifeEnv) {
    const cover = flock.cover!;
    if (cover.stage === 'soon') {
      if (!sheltering) delete flock.cover;
      else if ((cover.wait -= dt) <= 0) {
        const { perches } = this.geo;
        for (let i = 0; i < perches.length / 2; i++)
          if (perches[i * 2] === cover.x && perches[i * 2 + 1] === cover.y) {
            this.beginDeparture(flock);
            flock.landing = flock.landed = flock.feeding = false;
            flock.home = -1;
            flock.perched &&= flock.perch === i;
            flock.perch = i;
          }
        const [least, most] = BIRD_COVER.leaving;
        cover.wait = least + (most - least) * ownOf(flock, 2);
        cover.stage = 'in';
        delete flock.bathes;
      }
      return false;
    }
    if (cover.stage === 'out') return false;
    cover.open = Math.max(0, cover.open - dt);
    if (!flock.perched) return false;
    if (!sheltering && (env?.levels?.bird ?? 1) > flock.rank && (cover.wait -= dt) <= 0)
      this.burstOut(flock);
    return true;
  }

  private burstOut(flock: Flock) {
    this.beginPointerTakeoff(flock, BIRD_COVER.apart);
    flock.perched = false;
    flock.perch = flock.home = -1;
    flock.landingAttempted = false;
    flock.scatter = PERCH.scatter;
    flock.cover!.stage = 'out';
    flock.bathes = 'soon';
    const [least, most] = BIRD_COVER.round;
    flock.stay = least + (most - least) * ownOf(flock, 4);
    this.toNearestRoost(flock);
    const { roosts } = this.geo;
    if (roosts.length)
      flock.angle = Math.atan2(
        flock.y - roosts[flock.roost * 2 + 1]!,
        flock.x - roosts[flock.roost * 2]!,
      );
  }

  /**
   * Move the flocks on. A sitting flock (in a tree, or on the ground) stays its while, unless a
   * gust through the crown or someone coming near flushes it; from the rain (`env`) flocks that
   * perch hide in the trees (`stepCover`), and those that only land sit it out on a safe ground
   * patch. The wind pushes circling flocks downwind, and faster round the downwind side. Bats flit.
   */
  private stepFlocks(
    dt: number,
    gustAt?: (x: number, y: number) => number,
    near?: (x: number, y: number) => boolean,
    env?: LifeEnv,
    observing = false,
  ) {
    const { roosts, perches } = this.geo;
    this.river = env?.river ?? 0;
    const count = roosts.length / 2;
    const rains = env?.rainfall ?? env?.rain ?? 0;
    const [hard, over] = BIRD_COVER.rain;
    // The wind, scaled by its strength, in tile axes.
    const wind = env?.wind;
    const wx = wind ? wind.dir[0] * wind.strength : 0;
    const wy = wind ? wind.dir[1] * wind.strength : 0;
    const folklore =
      env?.folkloreDisturber &&
      lngLatToTile(this.tile, env.folkloreDisturber.lng, env.folkloreDisturber.lat);
    const mouse = this.tilePointer;
    const front =
      env?.gust?.roll === undefined ? undefined : metricGust(env.gust, this.tile, this.perMeter);
    this.birdFlightStep.dt = dt;
    let feed = this.tapFeed;
    if (feed && (env?.emojiTime?.clock ?? env?.clock ?? this.time) >= feed.until)
      this.tapFeed = feed = undefined;
    if (feed?.inhibited && env?.tapPointer && env.tapPointer.revision > feed.revision) {
      const reach =
        Math.max(
          ...this.flocks
            .filter((f) => !!FORAGE_SPECIES[f.species])
            .map((f) => BIRD_SPECIES[f.species].wary + this.flockExtent(f) / this.perMeter),
          BIRD_POINTER.cells * feed.cellMeters,
        ) * this.perMeter;
      if (env.tapPointer.left || (mouse && Math.hypot(mouse.x - feed.x, mouse.y - feed.y) > reach))
        feed.inhibited = false;
    }
    for (const flock of this.flocks) {
      const pointer = flock.fright ?? mouse;
      if (pointer) {
        this.pointerInside ??= new WeakSet();
        pointer.radius = undefined;
      }
      if (near && !near(flock.x, flock.y) && !flyingBirdNear(flock, near)) continue;
      if (this.ownership && !this.ownership(flock)) continue;
      if (flock.fright && (flock.fright.left -= dt) <= 0) delete flock.fright;
      const spec = BIRD_SPECIES[flock.species];
      const sheltering =
        rains >= (flock.cover ? over : hard) ||
        (this.scenes.clouds.length > 0 && this.isRainedOn(flock));
      const hides = sheltering && spec.perch > 0 && perches.length > 0;
      if (hides && !flock.cover && !flock.takeoff && flock.scatter === 0)
        this.chooseCover(flock, pointer);
      if (flock.cover && this.stepCover(flock, dt, sheltering, env)) {
        if (flock.flightBounds) this.stepBirdFlights(flock);
        continue;
      }
      if (
        feed &&
        !flock.cover &&
        !feed.inhibited &&
        FORAGE_SPECIES[flock.species] &&
        !flock.landing &&
        !flock.landed &&
        !flock.takeoff &&
        flock.scatter <= 0 &&
        !flock.birds.some((b) => !!b.flight) &&
        Math.hypot(flock.x - feed.x, flock.y - feed.y) <= FORAGE.reach * this.perMeter &&
        (!pointer || !this.pointerNear(flock, pointer, feed, true))
      )
        this.prepareFeedLanding(flock, feed);
      if (flock.takeoff) {
        flock.takeoff.age += dt;
        if (flock.takeoff.age >= flock.takeoff.seconds) {
          delete flock.takeoff;
          for (const bird of flock.birds) delete bird.takeoff;
          if (flock.cover?.stage === 'out') {
            delete flock.cover;
            if (observing && ownOf(flock, 5) < BIRD_COVER.sings) this.sing(flock, env);
          }
        }
      }
      if (flock.departureBlend)
        flock.departureBlend = Math.max(0, flock.departureBlend - dt / FORAGE.settleSeconds);
      const speed = spec.speed * this.perMeter;
      const sitting = flock.perched || flock.landed;
      if (pointer && !sitting && !flock.takeoff) this.beginBirdFlights(flock, pointer, observing);
      flock.scatter = Math.max(0, flock.scatter - dt);
      // Sitting out the rain, a flock doesn't count down its stay.
      const committed =
        flock.landing ||
        (flock.perch >= 0 && !flock.perched && (flock.home >= 0 || flock.cover?.stage === 'in'));
      if (!(sheltering && sitting) && !committed) flock.stay -= dt;
      if (sitting) {
        // On the ground they mind only the visitor's gust.
        const gust = flock.perched
          ? (gustAt?.(flock.x, flock.y) ?? 0)
          : gustStrength(front, flock.x, flock.y);
        const pointerFlush = pointer ? this.pointerNear(flock, pointer) : false;
        if (pointerFlush) this.recordStartle(flock, observing);
        const flushed =
          gust >= PERCH.flush || this.disturbed(flock, env?.levels, folklore) || pointerFlush;
        if (flushed || (!sheltering && flock.stay <= 0)) {
          if (!flushed && flock.perched && flock.home >= 0) {
            flock.roost = flock.home;
            if (
              this.forageRng() < FORAGE.returnChance &&
              this.prepareLanding(flock, { x: flock.lx, y: flock.ly })
            ) {
              flock.home = -1;
              if (flock.flightBounds) this.stepBirdFlights(flock, pointer);
              continue;
            }
          }
          if (pointerFlush) this.beginPointerTakeoff(flock);
          this.beginDeparture(flock);
          flock.perched = false;
          flock.landed = false;
          if (flushed) flock.scatter = PERCH.scatter;
          this.pickDestination(flock, { prepare: !flushed });
          // Flushed, it keeps clear a while (circling a roost, or hovering where it is if the
          // tile has none) before settling again.
          if (flushed) {
            flock.perch = -1;
            flock.landing = false;
            flock.landingAttempted = false;
          }
        } else if (flock.landed && !sheltering) {
          this.stepGroundFlock(flock, dt);
        }
        if (flock.flightBounds) this.stepBirdFlights(flock, pointer);
        continue;
      }
      if (
        !committed &&
        flock.stay <= 0 &&
        (count > 1 || perches.length > 0 || (spec.ground > 0 && count > 0))
      ) {
        this.pickDestination(flock);
      }
      // Rain, and no tree to hide in: those that land seek a safe ground patch.
      if (sheltering && !hides && flock.scatter === 0 && flock.perch < 0 && !flock.landing) {
        if (spec.ground > 0 && count > 0 && !flock.landingAttempted) this.prepareLanding(flock);
      }
      if (flock.landing)
        flock.landingBlend = Math.min(1, flock.landingBlend + dt / FORAGE.settleSeconds);
      // Flying to a tree or prepared ground patch: straight there, nudged downwind, then settle.
      let to =
        flock.perch >= 0
          ? { x: perches[flock.perch * 2]!, y: perches[flock.perch * 2 + 1]! }
          : flock.landing && (count > 0 || flock.tapLanding)
            ? { x: flock.lx, y: flock.ly }
            : undefined;
      if (pointer && to && this.pointerNear(flock, pointer, to, true)) {
        this.recordStartle(flock, observing);
        pointer.radius = undefined;
        this.beginDeparture(flock);
        flock.scatter = PERCH.scatter;
        this.pickDestination(flock, { prepare: false });
        delete flock.cover;
        flock.perch = -1;
        flock.landing = false;
        flock.landingAttempted = false;
        to = undefined;
      }
      if (to) {
        const dx = to.x - flock.x;
        const dy = to.y - flock.y;
        const distance = Math.hypot(dx, dy);
        const step = speed * 1.4 * dt;
        const detour =
          pointer && distance > step
            ? this.pointerDetour(flock, pointer, step, dx / distance, dy / distance)
            : undefined;
        if (detour) {
          flock.x += detour.x * step;
          flock.y += detour.y * step;
          [flock.hx, flock.hy] = [detour.x, detour.y];
        } else if (distance <= step) {
          if (pointer) pointer.radius = undefined;
          flock.x = to.x;
          flock.y = to.y;
          if (flock.perch >= 0) {
            flock.perched = true;
            if (flock.home >= 0)
              flock.stay = between(this.forageRng, FORAGE_SPECIES[flock.species]!.rest);
          } else if (flock.landingBlend === 1) {
            flock.landed = true;
            flock.landing = false;
            const forage = FORAGE_SPECIES[flock.species]!;
            flock.stay = between(this.forageRng, FORAGE.visit);
            flock.feeding = true;
            flock.bout = between(this.forageRng, forage.feed);
            for (const bird of flock.birds)
              if (isForager(bird)) {
                bird.tx = bird.gx;
                bird.ty = bird.gy;
                bird.face = this.forageRng() * 2 * Math.PI;
                bird.wait = between(this.forageRng, forage.peck);
              }
          }
        } else {
          // Less as it comes in, so it still arrives.
          const nudge = speed * 0.2 * dt * Math.min(1, distance / (20 * this.perMeter));
          flock.x += (dx / distance) * step + wx * nudge;
          flock.y += (dy / distance) * step + wy * nudge;
        }
        if (distance > 0 && !detour) [flock.hx, flock.hy] = [dx / distance, dy / distance];
        if (pointer) this.avoidPointer(flock, pointer, dt, speed, observing);
        if (flock.flightBounds) this.stepBirdFlights(flock, pointer);
        continue;
      }
      if (count === 0) {
        if (pointer) this.avoidPointer(flock, pointer, dt, speed, observing);
        if (flock.flightBounds) this.stepBirdFlights(flock, pointer);
        continue;
      }
      // Circle the roost, its circle pushed downwind; the flock's center chases the point on the
      // circle a little faster than it moves, so it catches up after moving on to another roost.
      const drift = BIRD_WEATHER.drift * this.perMeter;
      // Round either way, at a pace and width that drift, each flock in its own time (bats have
      // their own flit below).
      const way = flock.rank < 0.5 ? 1 : -1;
      const loose = spec.nocturnal ? 0 : 1;
      const sway = this.time * BIRD_SWAY.rate + flock.rank * 40;
      const along = way * (-Math.sin(flock.angle) * wx + Math.cos(flock.angle) * wy);
      flock.angle +=
        ((way * speed) / flock.radius) *
        dt *
        (1 +
          BIRD_WEATHER.push * Math.max(0, along) +
          loose * BIRD_SWAY.pace * Math.sin(sway * 1.7));
      let radius =
        flock.radius *
        (1 + loose * BIRD_SWAY.width * (Math.sin(sway) + Math.sin(sway * 2.3 + 1)) * 0.5);
      let jx = 0;
      let jy = 0;
      if (spec.nocturnal) {
        // Bats flit: the circle breathes, and they jink side to side.
        radius *= 1 + 0.3 * Math.sin(this.time * 2.3 + flock.rank * 17);
        jx = Math.sin(this.time * 7 + flock.rank * 31) * 2 * this.perMeter;
        jy = Math.cos(this.time * 5 + flock.rank * 23) * 2 * this.perMeter;
      }
      const tx = roosts[flock.roost * 2]! + wx * drift + Math.cos(flock.angle) * radius + jx;
      const ty = roosts[flock.roost * 2 + 1]! + wy * drift + Math.sin(flock.angle) * radius + jy;
      const dx = tx - flock.x;
      const dy = ty - flock.y;
      const distance = Math.hypot(dx, dy);
      // Not off yet while some are still in the leaves.
      const off = flock.cover?.stage === 'out' && flock.takeoff ? flock.takeoff.age / flock.takeoff.seconds : 1; // prettier-ignore
      const reach = Math.min(distance, speed * 1.4 * dt * Math.min(1, off));
      if (distance > 0) {
        flock.x += (dx / distance) * reach;
        flock.y += (dy / distance) * reach;
        [flock.hx, flock.hy] = [dx / distance, dy / distance];
      }
      if (pointer) this.avoidPointer(flock, pointer, dt, speed, observing);
      if (flock.flightBounds) this.stepBirdFlights(flock, pointer);
    }
  }

  /** Nearby airborne birds retain their velocity and respond individually, without RNG draws. */
  private beginBirdFlights(flock: Flock, pointer: FlockPointer, observing: boolean) {
    const spec = BIRD_SPECIES[flock.species];
    const speed = spec.speed * this.perMeter * 1.4;
    const reach = Math.max(spec.wary, BIRD_POINTER.cells * pointer.cellMeters) * this.perMeter;
    const margin = birdFlightMargin(speed, BIRD_FLIGHT);
    const bound = this.flockBound(flock);
    const bounds = flock.flightBounds;
    if (
      (flock.x - pointer.x) ** 2 + (flock.y - pointer.y) ** 2 > (reach + margin + bound) ** 2 &&
      (!bounds ||
        pointer.x < bounds.minX - reach - margin ||
        pointer.x > bounds.maxX + reach + margin ||
        pointer.y < bounds.minY - reach - margin ||
        pointer.y > bounds.maxY + reach + margin)
    )
      return;
    const spread = birdSpread(flock);
    const wobble = this.time * 0.8;
    for (let i = 0; i < flock.birds.length; i++) {
      const bird = flock.birds[i]!;
      if (bird.flight) continue;
      birdOffset(flock, bird, birdTurn(flock, bird, wobble), spread, this.birdOffset);
      const x = flock.x + this.birdOffset.x;
      const y = flock.y + this.birdOffset.y;
      const distance2 = (x - pointer.x) ** 2 + (y - pointer.y) ** 2;
      if (distance2 >= (reach + margin) ** 2) continue;
      bird.flight = {
        x,
        y,
        hx: flock.hx,
        hy: flock.hy,
        speed,
        phase: (bird.phase + i * 0.61803398875) % 1,
      };
      flock.flightBounds ??= { minX: x, minY: y, maxX: x, maxY: y };
      if (distance2 < reach * reach) this.recordStartle(flock, observing);
    }
  }

  /** Follow independent escape curves, then rejoin the moving formation when the route is clear. */
  private stepBirdFlights(flock: Flock, pointer?: FlockPointer) {
    const step = this.birdFlightStep;
    const spec = BIRD_SPECIES[flock.species];
    step.speed = spec.speed * this.perMeter * 1.4;
    step.resting = flock.perched || flock.landed;
    if (pointer) {
      step.pointer = this.birdFlightPointer;
      step.pointer.x = pointer.x;
      step.pointer.y = pointer.y;
      step.pointer.reach =
        Math.max(spec.wary, BIRD_POINTER.cells * pointer.cellMeters) * this.perMeter;
    } else step.pointer = undefined;
    const bounds = flock.flightBounds!;
    bounds.minX = bounds.minY = Infinity;
    bounds.maxX = bounds.maxY = -Infinity;
    const spread = birdSpread(flock);
    const wobble = this.time * 0.8;
    for (const bird of flock.birds) {
      if (!bird.flight) continue;
      birdFormationOffset(flock, bird, birdTurn(flock, bird, wobble), spread, this.birdOffset);
      step.targetX = flock.x + this.birdOffset.x;
      step.targetY = flock.y + this.birdOffset.y;
      if (stepBirdFlight(bird.flight, step, BIRD_FLIGHT)) {
        delete bird.flight;
        continue;
      }
      bounds.minX = Math.min(bounds.minX, bird.flight.x);
      bounds.minY = Math.min(bounds.minY, bird.flight.y);
      bounds.maxX = Math.max(bounds.maxX, bird.flight.x);
      bounds.maxY = Math.max(bounds.maxY, bird.flight.y);
    }
    if (bounds.minX === Infinity) delete flock.flightBounds;
  }

  /** One of a flock that is out again sings, next to those that show how scared they are. */
  private sing(flock: Flock, env?: LifeEnv) {
    this.birdEmojiOwners.add(flock);
    this.requestEmoji(flock, 'bird', 'music', env?.emojiTime?.clock ?? env?.clock ?? this.time);
  }

  /** Preserve each bird's position through a staggered, smoothly accelerated mouse flush. */
  private beginPointerTakeoff(flock: Flock, stagger: number = BIRD_TAKEOFF.stagger) {
    const spread = birdSpread(flock);
    const wobble = this.time * 0.8;
    let seconds = 0;
    let extent = 0;
    for (let i = 0; i < flock.birds.length; i++) {
      const bird = flock.birds[i]!;
      if (bird.flight) continue;
      const turn = birdTurn(flock, bird, wobble);
      birdOffset(flock, bird, turn, spread, this.birdOffset);
      // Existing phase plus slot identity separates even coincident birds without RNG draws.
      const reaction = (bird.phase + i * 0.61803398875) % 1;
      const delay = reaction * stagger;
      const duration =
        BIRD_TAKEOFF.seconds[0] +
        (BIRD_TAKEOFF.seconds[1] - BIRD_TAKEOFF.seconds[0]) * ((reaction * 1.7) % 1);
      bird.takeoff = {
        x: flock.x + this.birdOffset.x,
        y: flock.y + this.birdOffset.y,
        delay,
        seconds: duration,
        face: isForager(bird) && flock.landed ? bird.face : bird.phase * 2 * Math.PI,
      };
      extent = Math.max(extent, Math.hypot(this.birdOffset.x, this.birdOffset.y));
      seconds = Math.max(seconds, delay + duration);
    }
    flock.takeoff = { x: flock.x, y: flock.y, age: 0, seconds, extent };
  }

  /** Rendered offsets are evaluated only near the mouse or its target. */
  private flockExtent(flock: Flock, formation = false) {
    const spread = birdSpread(flock);
    const wobble = this.time * 0.8;
    let extent = 0;
    for (const bird of flock.birds) {
      const turn = birdTurn(flock, bird, wobble);
      if (formation) birdFormationOffset(flock, bird, turn, spread, this.birdOffset);
      else birdOffset(flock, bird, turn, spread, this.birdOffset);
      extent = Math.max(extent, Math.hypot(this.birdOffset.x, this.birdOffset.y));
    }
    return extent;
  }

  /** Conservative formation envelope, including resting birds still waiting to take off. */
  private flockBound(flock: Flock) {
    const spec = BIRD_SPECIES[flock.species];
    let bound =
      Math.max(4 * spec.spread[1], 2 * (FORAGE_SPECIES[flock.species]?.patch ?? 0), PERCH.spread) *
      this.perMeter;
    if (flock.takeoff)
      bound = Math.max(
        bound,
        Math.hypot(flock.x - flock.takeoff.x, flock.y - flock.takeoff.y) + flock.takeoff.extent,
      );
    return bound;
  }

  private pointerRadius(flock: Flock, pointer: FlockPointer, target?: Point, destination = false) {
    const spec = BIRD_SPECIES[flock.species];
    const reach = Math.max(spec.wary, BIRD_POINTER.cells * pointer.cellMeters) * this.perMeter;
    const margin =
      flock.flightBounds && (!target || destination)
        ? birdFlightMargin(spec.speed * this.perMeter * 1.4, BIRD_FLIGHT)
        : 0;
    const bound = this.flockBound(flock);
    const distance2 = (flock.x - pointer.x) ** 2 + (flock.y - pointer.y) ** 2;
    if (
      distance2 > (reach + margin + bound) ** 2 &&
      (!target ||
        (target.x - pointer.x) ** 2 + (target.y - pointer.y) ** 2 > (reach + margin + bound) ** 2)
    )
      return 0;
    // The navigation anchor stays clear, while each independent bird steers around the mouse.
    return (
      (pointer.radius ??= reach + this.flockExtent(flock, flock.flightBounds !== undefined)) +
      margin
    );
  }

  private pointerNear(flock: Flock, pointer: FlockPointer, target?: Point, destination = false) {
    const radius = this.pointerRadius(flock, pointer, target, destination);
    const at = target ?? flock;
    return radius > 0 && (at.x - pointer.x) ** 2 + (at.y - pointer.y) ** 2 < radius ** 2;
  }

  private recordStartle(flock: Flock, observing: boolean) {
    if (observing && !this.startled.includes(flock)) this.startled.push(flock);
  }

  private avoidPointer(
    flock: Flock,
    pointer: FlockPointer,
    dt: number,
    speed: number,
    observing: boolean,
  ) {
    const radius = this.pointerRadius(flock, pointer);
    const dx = flock.x - pointer.x;
    const dy = flock.y - pointer.y;
    const distance2 = dx * dx + dy * dy;
    if (radius <= 0 || distance2 >= radius * radius) {
      this.pointerInside!.delete(flock);
      return;
    }
    if (!this.pointerInside!.has(flock)) this.recordStartle(flock, observing);
    this.pointerInside!.add(flock);
    const distance = Math.sqrt(distance2);
    const hx = distance > 1e-8 ? dx / distance : flock.hx;
    const hy = distance > 1e-8 ? dy / distance : flock.hy;
    const move = Math.min(radius - distance, BIRD_POINTER.flee * speed * 1.4 * dt);
    flock.x += hx * move;
    flock.y += hy * move;
    [flock.hx, flock.hy] = [hx, hy];
  }

  /** A blocked target leg spends its normal flight step tangentially instead of stalling. */
  private pointerDetour(
    flock: Flock,
    pointer: FlockPointer,
    step: number,
    hx: number,
    hy: number,
  ): Point | undefined {
    const radius = this.pointerRadius(flock, pointer);
    if (radius === 0) return;
    const dx = flock.x - pointer.x;
    const dy = flock.y - pointer.y;
    const distance2 = dx * dx + dy * dy;
    if (distance2 < radius * radius) {
      // Independent flyers need room to bank, even before the navigation anchor clears that margin.
      const physical = this.pointerRadius(flock, pointer, flock);
      if (!flock.flightBounds || distance2 < physical * physical || dx * hx + dy * hy >= 0) return;
    } else if ((dx + hx * step) ** 2 + (dy + hy * step) ** 2 >= radius * radius) return;
    const distance = Math.sqrt(distance2);
    const cross = dx * hy - dy * hx;
    const side = Math.abs(cross) > 1e-8 ? Math.sign(cross) : flock.rank < 0.5 ? 1 : -1;
    this.flockDetour.x = (-dy / distance) * side;
    this.flockDetour.y = (dx / distance) * side;
    return this.flockDetour;
  }

  /** Seconds simulated so far. */
  get elapsed() {
    return this.time;
  }
  /** What it was when it came into the world, for the first time or again. */
  cameIn = 0;
  /** Seconds simulated since then. */
  get present() {
    return this.time - this.cameIn;
  }
}

/** A train's cars to draw, front to back, each on the track behind the head. */
export function trainCars(life: TileLife, m: Mover): VisibleAgent[] {
  const { tile, perMeter } = life;
  const trail = [m.x, m.y, ...m.train!.trail];
  const out: VisibleAgent[] = [];
  let back = 0;
  for (const car of m.train!.cars) {
    const { length } = VEHICLES[car];
    // It stands on the track near its front and near its rear: where the track has a corner it turns
    // little by little, and its ends don't swing round at once.
    const [front, rear] = [TRAIN.bogies, 1 - TRAIN.bogies].map((share) =>
      alongTrail(trail, (back + share * length) * perMeter),
    );
    back += length + TRAIN.coupling;
    if (!front || !rear) break;
    const [dx, dy] = [front.x - rear.x, front.y - rear.y];
    const [x, y] = [(front.x + rear.x) / 2, (front.y + rear.y) / 2];
    const a = perMeter / (Math.hypot(dx, dy) || 1);
    const [lng, lat] = tileToLngLat(tile, { x, y });
    out.push({
      kind: 'train',
      lng,
      lat,
      ahead: tileToLngLat(tile, { x: x + dx * a, y: y + dy * a }),
      side: tileToLngLat(tile, { x: x - dy * a, y: y + dx * a }),
      vehicle: car,
      paint: m.paint,
      flap: 0,
    });
  }
  return out;
}

/** An agent to draw. */
export type VisibleAgent = {
  peddler?: {
    id: string;
    label: string;
    prop: PeddlerProp;
    parasol: number;
    lamp: number;
    steams?: true;
    /** How often they have called so far, and while they sell in one place, to how many. */
    calls?: number;
    stand?: { ready: boolean; served: number; serves?: PeddlerServing };
  };
  /** What someone who bought from a vendor has in their hand. */
  holds?: PeddlerServing;
  /** Somebody by themselves: what they are like. */
  trait?: Trait;
  /** Where the ice cream lies that they dropped. */
  dropped?: [number, number];
  /** People with a bag of garbage for the truck. */
  bag?: true;
  /** People who wave for the rescue boat. */
  hails?: true;
  /** One of a crew at work on the street: what they do there, and what a flagger shows. */
  work?: StreetWork;
  /**
   * How many strokes of it they have done, and how far they are with the next; how far a sign has
   * turned. For how long those who were sent out have been at it, s (life/outings.ts).
   */
  worked?: number | undefined;
  /** Whose tool they carry while they do nothing, and where what they dig up is thrown. */
  carries?: Tool | undefined;
  throws?: { to: [number, number]; what: 'soil' | 'gravel' };
  /** Whoever directs traffic has a lit wand in the dark. */
  wand?: true;
  /** What lies or stands about where the street is dug up, with `prop: 'works'`. */
  works?: WorksThing;
  /** Whoever and whatever belongs to a construction site. */
  builds?: true;
  /** A garbage truck with its hopper open, or a truck that brings sacks. */
  loading?: true;
  /** A line truck with somebody in its basket; and on its job, with the light on its roof, whether its cones are out, the front one first. */
  boom?: Boom;
  /** Whoever holds the end of a fire hose. */
  hose?: Hose;
  cones?: readonly boolean[];
  /** A vehicle that has been in an accident (life/crash.ts), and its tires while they screech. */
  wreck?: Wreck;
  skids?: true;
  /** One that drives backward: its white lamps are on, and a truck beeps. */
  backs?: true;
  /** What a tow truck is at, with `vehicle: 'towtruck'`. */
  tow?: Towing;
  /** A vehicle whose engine is off, and so its headlights throw no light any more. */
  dim?: true;
  /** One whose driver has got out. */
  empty?: true;
  /** What the engine of one does that has died in the flood, until it runs again. */
  engine?: Engine;
  /** What a storm broke off a tree, with `prop: 'branch'`. */
  branch?: FallenBranch;
  /** Who is in a rescue boat, with `vehicle: 'rescueboat'`. */
  rescue?: RescueLook;
  beacon?: Beacon;
  /** Source provenance, stable through holds; only ordinary mapped person movers set this. */
  mappedPersonMover?: boolean;
  /** Serializable event membership for discarding a superseded formation on host commands. */
  event?: true;
  emoji?: EmojiCue;
  /** Assigned only in item mode; global fallback keeps the ordinary agent shape. */
  inspectionId?: number;
  /** Tells apart those nobody can inspect, so each is drawn as someone of their own. */
  drawSeed?: number;
  /** Candle clock token: running offset >= 0, held time encoded as -time - 2. */
  effectClock?: number;
  /** Stable candle-pool phase seed in per-item mode. */
  candleSeed?: number;
  speech?: SpeechCue;
  /** What it looks like, from the lowest to the top, instead of what its kind does; the main thread's own only. */
  drawn?: readonly Drawn[];
  /** A transient airborne ball, packed before the ordinary person figure dispatch. */
  prop?: 'ball' | 'event' | 'works' | 'branch';
  eventGround?: string;
  eventRole?: 'altar' | 'seated';
  eventFootprint?: { length: number; width: number };
  eventScenery?: boolean;
  glyph?: string;
  /** Cars of a train are admitted together under the visible-agent cap. */
  consist?: object;
  covered?: boolean;
  /** A dog out of the rain, shaking itself. */
  shakes?: true;
  /** Splashed from a pothole (life/soaked.ts), and how wet they still are, 0-1: they drip. */
  soaked?: number;
  kind: AgentKind;
  lng: number;
  lat: number;
  /** A point 1 m ahead, for the heading on screen (movers only). */
  ahead?: [number, number];
  /**
   * How fast it goes, m/s: a locomotive, all who go through water, and a motor vehicle that throws up
   * spray, which is heard (`Surroundings`) also where it is too small to be seen.
   */
  speed?: number;
  /** How high its front and rear wheels are on a speed hump now, 0-1 (humps.ts). */
  bump?: readonly [number, number];
  /** A moving boat's wake, 0–1 by its speed (life/wakes.ts); absent when it leaves none. */
  wake?: number;
  /**
   * Vehicles and boats: a point 1 m to the right, for their width on screen; their kind and
   * paint; and whether it is parked (lamps off).
   */
  side?: [number, number];
  vehicle?: CraftType;
  paint?: number;
  parked?: boolean;
  /** Detailed motor vehicles only: local side and simulation-clock blink phase. */
  turnSignal?: TurnSignal;
  lamps?: VehicleLamps;
  /** How long it has been blinking its headlights, s, as one that pulls out at night does (life/lamps.ts `flashLit`). */
  flash?: number;
  /** A bus or truck that backs up, or is about to: it beeps. */
  backing?: true;
  /** People: holding a candle (lit at dusk and night). */
  candle?: boolean;
  /** People: holding a flashlight, given to them on the main thread only (power/people.ts). */
  torch?: true;
  /**
   * People walking together, or a vendor beside their cart (life/draw.ts `drawPeople`). Without
   * it, a person is one adult in `paint` (or the theme's person color), stepping with `flap`.
   */
  people?: readonly PersonLook[];
  /** People in a boat (a procession's paddlers): drawn over the water, not on land. */
  aboard?: boolean;
  /** Paddlers: at the reach (0) or the pull (1) of their stroke (life/people.ts). */
  stroke?: 0 | 1;
  /**
   * People who fish from a boat, and what one does (wildlife/fishers.ts): waits with the net over an
   * arm (0), swings it back (1), throws it (2), hauls it in with one hand and then the other (3, 4),
   * bends down to the catch (5), or dips a hand net (6).
   */
  fishes?: number;
  /**
   * Boats: a lamp that lights the water, so many m ahead of their middle, `glow` 0-1 bright
   * (life/lights.ts `packCandles`), set on the main thread only (wildlife/fishers.ts).
   */
  lantern?: { ahead: number; glow: number };
  /**
   * A line over the water instead of a boat (life/draw.ts `drawLine`): a rope or a pole, as
   * [lng, lat] points, its cells painted in turn from `paints`, and a glyph at its tip.
   */
  line?: LifeLineShape;
  /**
   * Dogs and cats: how one that keeps still holds itself (life/pet-motion.ts `petRest`). In the
   * visitor's flashlight a cat hops, and stares into it (life/dazzle.ts).
   */
  rest?: 'sit' | 'lie' | 'groom' | 'sniff' | 'purr' | 'hop' | 'stare';
  /** Dogs and cats: lying down or pausing, so a tap wakes them. */
  resting?: boolean;
  /** People nobody picks up, though they look like the rest (life/lifting.ts `liftable`). */
  stays?: true;
  /** Just set down by the visitor, and still seeing stars. */
  dizzy?: true;
  /**
   * People in the visitor's gust (life/blown.ts): whose hat flies, 0-1 of the way through; or all hold
   * on, as those do whom the flashlight dazzles.
   */
  hat?: { of: number; at: number };
  brace?: true;
  /** Birds: which wing glyph (0 or 1). */
  flap: number;
  /** Birds: their species and pose (life/birds.ts); `ahead` is where they face. */
  bird?: {
    species: BirdSpecies;
    pose: BirdPose;
    /** On its way out of the pointer's reach, or off a perch where someone tapped. */
    flees?: true;
    /** Just off, or about to come down: its wings beat hard, and it never glides. */
    flutters?: true;
    /** It walks on open ground, so trees are over it as over people. */
    afoot?: true;
    /**
     * One of a flock (wildlife/swallows.ts): a character in a color of its own, 0xRRGGBB, that up close
     * gets wings (drawings/stamps.ts `FLOCKING`).
     */
    mark?: { glyph: string; color: number };
    /**
     * How it holds its head as it stands, where whoever adds it says so (wildlife/flock.ts): up (0),
     * drawn back in a step (1), down to peck (2) or turned to its back (3). Others do as they please.
     */
    head?: 0 | 1 | 2 | 3;
  };
  /**
   * A kite (life/kites.ts): how hard the wind pulls at it, 0-1, and how many meters behind it the hand
   * is. `held`: with no string out it is carried, down among people.
   */
  kite?: {
    pull: number;
    off?: number;
    held?: true;
    /** Its kind, and the paint of its pattern: a diamond's spars are cream unless it says so. */
    form?: KiteForm;
    trim?: number;
    /** How high up it is, as a share of the usual, and how far its tail bends, radians a meter. */
    high?: number;
    bend?: number;
    /** Its string has snapped: it tumbles down, or lies on the ground, `held` there. */
    loose?: 'falls' | 'lies';
  };
  /** One of those who are out with a kite: found from as far as the kite is. */
  kiting?: true;
  /** A chicken beside a house (touch/chickens.ts), and what it does. */
  fowl?: Fowl;
  /**
   * Carabaos: the egret that sits on its back, so many m behind its middle, set on the main thread
   * only (wildlife/egrets.ts).
   */
  rider?: { drawSeed: number; back: number };
  /**
   * Carabaos: lying in the water, or in the mud where it is a `person`, and what one does there
   * (wildlife/wallow.ts): rests (0, 1), flicks an ear or its tail (2), looks to its left (3) or its
   * right (4), or heaves itself about (5).
   */
  bathes?: number;
  /** The name of one that nobody simulates (fields/, life/flyways.ts), so has nothing to describe. */
  fieldLabel?: string;
  /** Cars at a parking lot: what they are up to there; and the attendant, who waves them in. */
  parking?: LotDeed | 'guides';
  /** Out only for the season, as whom its legend names: at the graves, at Mass, or at a stall. */
  season?: 'visitors' | 'congregations' | 'stalls';
  /** A stall's tarp, while any of it is out. */
  tarp?: TarpLook;
  /** What the legend lists it as, instead of by its kind (in-view.ts); the main thread's own only. */
  known?: Known;
};
/** What the wild scenes of the main thread go by in the legend (wildlife/, legend.ts `WILD`). */
export type Known =
  'bathers' | 'net-fishing' | 'lamp-fishing' | 'hyacinths' | 'scarecrows' | 'straw-fires';

export type LifeTile = { key: string; tile: TileId; life: LifeGeometry };
type LifeHistory = { ceded: TileId[]; quotas: Partial<Record<Mover['kind'], number>> };
type LifeDonor = {
  key: string;
  life: TileLife;
  masks: readonly TileId[];
  movers: readonly Mover[];
};

/** The weather people react to: how hard it rains (0–1) and the sun's altitude (degrees). */
export type LifeWeather = {
  rain: number;
  /** How wet the streets are, 0–1 (life/rain.ts), if not as wet as it rains. */
  wet?: number;
  sunAltitude: number;
  /** Shared time for stateless actors (life/dismissal.ts, life/flyways.ts, life/kites.ts). */
  field?: {
    time: number;
    /** The way the season's wind blows. */
    wind?: readonly [number, number];
    /** Local minutes past midnight, for those that keep to the clock. */
    minutes?: number;
    /** Minutes since classes ended, while school is letting out (rhythm.ts `dismissalNow`). */
    dismissal?: number;
    /** For the kites over the fields (life/kites.ts), which need the `minutes` too. */
    kites?: KiteDay;
  };
};

/** Every tile's agents: kept in step with the tiles on screen. */
/** A line the life layer draws over the water (`VisibleAgent.line`). */
export type LifeLineShape = {
  points: readonly [number, number][];
  paints: readonly number[];
  tip?: { glyph: string; paint: number };
  /**
   * Which class and allowed bit its cells take; a boat's when absent, so it stays on water.
   * `string`: it holds a kite (life/kites.ts), always by as many points.
   */
  layer?: { cls: LifeClass; bit: number; string?: true };
  /** Draw it even when it falls within a single cell, as a crossing's barrier on a narrow road. */
  short?: boolean;
};

/** Whether a body on the ground is that of a parked vehicle. */
const isParked = (owner: object) => !('kind' in owner) && 'vehicle' in owner && 'paint' in owner;

/** Whether it is a vehicle that is parked, or stands just now. */
const stands = (owner: object) => {
  const { kind, v } = owner as Partial<Mover>;
  return isParked(owner) || (kind === 'vehicle' && v !== undefined && Math.abs(v) < 1e-6);
};

/** Bodies as they count while they squeeze past something. */
const squeezed = (bodies: readonly Body[]): Body[] =>
  bodies.map((b) => ({
    ...b,
    width: Math.max(0.4, b.width - SQUEEZE.width),
    length: Math.max(0.4, b.length - SQUEEZE.length),
  }));

/** The procession under way: which, how far through (0–1), and whether it is the live one. */
export type ProcessionRun = { id: string; progress: number; live: boolean; time?: EventTime };

type GroundTerrain = {
  key: string;
  seasonalKey: string;
  blocked: PolygonIndex;
  hardBlocked: PolygonIndex;
  vehicleBlocked: PolygonIndex;
  seasonal: PolygonIndex;
  water: PolygonIndex;
  roadAccess: RoadAccess;
  trees: PolygonIndex;
  origins: Map<TileLife, { x: number; y: number; scale: number }>;
  ref?: TileLife;
};
/** How somebody comes back into the traffic: right in their lane, with nothing left of what they were at. */
const STRAIGHT = {
  ...{ rank: 0, pause: 0, waiting: 0, terrainWait: 0, guardWait: 0 },
  ...{ entered: undefined, curveCorner: undefined, curveLengthM: undefined },
  ...{ roadShift: undefined, roadSteering: undefined, roadBackoff: undefined, roadYaw: undefined },
  ...{ lat: undefined, latYaw: undefined, laneSignal: undefined, maneuver: undefined },
} satisfies Partial<Mover>;

export class LifeWorld {
  /** The traffic lights visitors have clicked (life/signal-taps.ts). */
  private signalTaps?: SignalTaps;
  get signalOffsets(): SignalOffsets | undefined {
    return this.signalTaps?.offsets;
  }
  private signalStreets(): SignalStreets {
    const { clock, emojiClock } = this;
    return {
      clock,
      emojiClock,
      tiles: () => this.tiles.values(),
      shown: (life, owner) => this.standsFree(life, owner),
      temper: (owner, from) => this.patience.poke(owner, emojiClock, from),
      people: (at, reach, moods) => this.tapPeople({ at }, reach, moods.length, moods),
    };
  }
  private fogMoods = new FogMoods();
  /** The same for whatever only happens where the visitor looks. */
  private streetsIn(bounds: LngLatBounds | undefined): SignalStreets {
    const streets = this.signalStreets();
    return {
      ...streets,
      shown: (life, owner) =>
        viewIn(life.tile, bounds, 0)(owner.x, owner.y) && streets.shown(life, owner),
    };
  }
  private tapSignal({ signal }: LifeTap): SignalWent | undefined {
    return signal && (this.signalTaps ??= new SignalTaps()).tap(signal, this.signalStreets());
  }
  /** Whether someone is there to be seen, and nobody has a hand on them. */
  private standsFree(life: TileLife, owner: Mover | Gatherer | Stall | Flock) {
    return (
      this.owns(life, owner) &&
      !this.inspection?.held(owner) &&
      !this.keepsStill(owner) &&
      (!('kind' in owner) || life.visibleMover(owner, this.lastLevels, this.lastCrowd))
    );
  }
  private barkUntil?: WeakMap<Mover, number>;
  tapSources?: TapSources;
  tapReceipts?: readonly TapReceipt[];
  /** How the hold sent with the last step stands (life/hold.ts). */
  holdReceipt?: HoldReceipt;
  enableTaps() {
    this.tapSources ??= new TapSources();
  }
  private tapOwner(owner: object) {
    for (const life of this.tiles.values()) {
      const mover = life.movers.find((m) => m === owner);
      if (mover) return { life, mover };
    }
  }
  private tapPerson(owner: object) {
    for (const life of this.tiles.values()) {
      const person =
        life.movers.find((m) => m === owner && m.kind === 'person') ??
        life.gatherers.find((g) => g === owner);
      if (person) return { life, person };
    }
  }
  private eventTaps?: EventTaps;
  private syncEventTaps(create = false) {
    if (!create && !this.eventTaps) return;
    const run = this.procession();
    const scope = run && `${run.id}/${this.eventScope(run)}`;
    if (this.eventTaps && this.eventTaps.scope !== scope) {
      this.eventTaps.clear();
      this.eventTaps = undefined;
    }
    if (create && scope)
      this.eventTaps ??= new EventTaps(
        scope,
        this.momentOptions,
        this.emojiMemory,
        this.emojiObserver,
        this.scenes.get(run.id)!.route.kind,
      );
    return this.eventTaps;
  }
  private stepEventTaps(dt: number, zoom = 19) {
    this.worksCues?.stepTaps(dt, zoom, this.emojiClock);
    const state = this.syncEventTaps();
    if (!state) return;
    const visible = new Set(
      (this.tapSources?.latest() ?? []).flatMap((t) => (t?.agent.event ? [t.owner] : [])),
    );
    state.step(dt, zoom, this.emojiClock, visible);
    if (state.idle) {
      state.clear();
      this.eventTaps = undefined;
    }
  }
  private tapProcession(tap: LifeTap, minutes: number, zoom: number) {
    if (!this.procession()) return false;
    const targets = this.tapSources?.read(tap)?.targets ?? [];
    const distance = (agent: VisibleAgent) => {
      return (
        (Math.hypot(
          (agent.lng - tap.at[0]) * Math.cos((tap.at[1] * Math.PI) / 180),
          agent.lat - tap.at[1],
        ) *
          MERCATOR_METERS) /
        360
      );
    };
    if (
      !targets.some(
        (t) =>
          t?.agent.event &&
          (t.agent.vehicle === 'pagoda' || t.agent.glyph === ProcessionGlyph.andas) &&
          distance(t.agent) <= 6 * tap.cellMeters,
      )
    )
      return tap.crowd === true;
    if (zoom < MOMENTS.zoom) return true;
    const seen = new Set<object>();
    const crowd = targets
      .flatMap((target, index) => {
        if (
          !target?.agent.event ||
          target.agent.kind !== 'person' ||
          target.agent.prop ||
          target.agent.vehicle ||
          target.agent.aboard ||
          seen.has(target.owner)
        )
          return [];
        seen.add(target.owner);
        return [{ target, index, distance: distance(target.agent) }];
      })
      .sort((a, b) => a.distance - b.distance || a.index - b.index)
      .slice(0, 8);
    const state = this.syncEventTaps(true)!;
    for (const { target } of crowd) state.react(target.owner, this.emojiClock, 'festive', 3);
    for (const { target } of crowd)
      if (state.request(target, this.emojiClock, minutes, 'procession-cheer')) break;
    return true;
  }
  private tapPeople(
    tap: Pick<LifeTap, 'at'>,
    reach: number,
    cap: number,
    moods: EmojiMood | readonly EmojiMood[],
    how: {
      eligible?: (target: TapTarget) => boolean;
      /** The nearest one who can says a line of this scene instead, at this time of day. */
      says?: readonly [minutes: number, scene: DialogueProfile] | undefined;
    } = {},
  ) {
    const ref = this.tiles.values().next().value;
    if (!ref) return;
    const at = lngLatToTile(ref.tile, ...tap.at),
      seen = new Set<object>();
    const people = (this.tapSources?.latest() ?? [])
      .flatMap((target, index) => {
        if (
          !target ||
          target.agent.kind !== 'person' ||
          target.agent.vehicle ||
          target.agent.prop ||
          target.agent.aboard ||
          target.agent.peddler ||
          (how.eligible && !how.eligible(target)) ||
          seen.has(target.owner)
        )
          return [];
        seen.add(target.owner);
        const p = lngLatToTile(ref.tile, target.agent.lng, target.agent.lat),
          distance = Math.hypot(p.x - at.x, p.y - at.y) / ref.perMeter;
        return distance <= reach ? [{ target, distance, index }] : [];
      })
      .sort((a, b) => a.distance - b.distance || a.index - b.index)
      .slice(0, cap);
    let { says } = how;
    const duration = 2.5;
    for (const [i, { target }] of people.entries()) {
      const found = this.tapPerson(target.owner);
      const host = found?.life.momentHost.sceneHost;
      if (says && host?.request(found!.person, this.emojiClock, ...says)) {
        says = undefined;
        continue;
      }
      let mood = typeof moods === 'string' ? moods : moods[i % moods.length]!;
      // It takes more than that to frighten a firefighter.
      const { people: looks } = target.agent;
      if (mood === 'scared' && looks?.[0]?.kind === 'firefighter') mood = 'working';
      found?.life.requestEmoji(target.owner, 'person', mood, this.emojiClock, duration);
      this.worksCues?.react(target.owner, this.emojiClock, mood, duration);
    }
  }
  /** Clicked dogs, which come along with the pointer (life/startle.ts). */
  private readonly called = new CalledDogs();
  /** How an animal takes a click, or nothing if it wasn't on one. */
  private tapAnimal({ owner, agent }: TapTarget, tap: LifeTap, zoom = 19): TapReply | undefined {
    for (const life of this.tiles.values()) {
      const at = lngLatToTile(life.tile, ...tap.at);
      const flock =
        agent.kind === 'bird' &&
        life.flocks.find(({ birds }) => birds.some((bird) => bird === owner));
      if (flock) {
        life.frighten(flock, at, tap.cellMeters, zoom);
        return { mood: 'scared', temper: 1 };
      }
      const grazer =
        agent.vehicle === 'carabao' && life.gatherers.find((gatherer) => gatherer === owner);
      if (grazer) {
        // Nothing frightens it: it takes a step, or stops one and swishes its tail.
        grazer.pause = grazer.pause > 0 ? 0 : STARTLE.carabao;
        return { mood: 'sideeye', temper: 0 };
      }
      const pet = life.movers.find((m) => m === owner);
      if (pet?.kind === 'dog') return this.tapDog(life, pet, tap);
      if (pet?.kind === 'cat') {
        if (this.petting.likes(pet)) {
          life.pokeEmoji(pet, 'cat', 'happy', this.emojiClock);
          return { mood: 'happy', temper: 0 };
        }
        this.called.forget(pet);
        if (this.still.delete(pet)) pet.lying = false;
        life.bolt(pet, at);
        life.pokeEmoji(pet, 'cat', 'scared', this.emojiClock);
        return { mood: 'scared', temper: 1 };
      }
    }
  }
  /** It barks, or yawns first if it was resting, and comes along with the mouse if there is one. */
  private tapDog(life: TileLife, dog: Mover, tap: LifeTap): TapReply {
    const clock = this.emojiClock;
    const resting = !dog.pointerDog && (dog.lying || dog.pause > 0);
    const clicks = this.called.click(dog, clock, tap.pointer !== 'mouse');
    this.still.delete(dog);
    if (resting) {
      life.wake(dog, this.clock);
      life.pokeEmoji(dog, 'dog', 'yawn', clock);
      return { mood: 'yawn', temper: 0 };
    }
    life.scenes.wake(dog);
    if (clicks > 2) {
      life.pokeEmoji(dog, 'dog', 'furious', clock);
      return { mood: 'furious', temper: 3 };
    }
    this.barkBack(life, dog);
    return { mood: 'bark', temper: clicks > 1 ? 2 : 0 };
  }
  /** The other dogs around answer it, the nearest first. */
  private barkBack(life: TileLife, dog: Mover) {
    const barking = (m: Mover) => (this.barkUntil?.get(m) ?? 0) > this.emojiClock;
    if (barking(dog)) return;
    const dogs = life.movers
      .map((m, index) => ({ m, index, distance: Math.hypot(m.x - dog.x, m.y - dog.y) }))
      .filter(
        ({ m, distance }) => m.kind === 'dog' && distance <= 40 * life.perMeter && !barking(m),
      )
      .sort(
        (a, b) =>
          Number(b.m === dog) - Number(a.m === dog) ||
          a.distance - b.distance ||
          a.m.rank - b.m.rank ||
          a.index - b.index,
      )
      .slice(0, 6);
    this.barkInTurn(
      dogs.map(({ m }) => ({ life, dog: m })),
      dog,
    );
  }
  /** They bark one after another, the first in `after` seconds. The `clicked` one does so at once. */
  private barkInTurn(dogs: readonly { life: TileLife; dog: Mover }[], clicked?: Mover, after = 0) {
    const clock = this.emojiClock;
    this.barkUntil ??= new WeakMap();
    dogs.forEach(({ life, dog }, index) => {
      const delay =
        after + (index === 0 ? 0 : 0.4 + ((index - 1) * 0.8) / Math.max(1, dogs.length - 2));
      this.barkUntil!.set(dog, clock + delay + 2.5);
      if (dog === clicked) life.pokeEmoji(dog, 'dog', 'bark', clock);
      else life.requestEmoji(dog, 'dog', 'bark', clock, 2.5, delay);
    });
  }
  /** The dogs around a place take up the noise there, the nearest first. */
  private barkAt({ at: [lng, lat] }: Pick<LifeTap, 'at'>, reach: number) {
    const first = this.dogNear({ lng, lat }, reach);
    if (first) this.barkBack(first.life, first.dog);
  }
  /** The dog nearest to a place, no more than so many m off. */
  private dogNear({ lng, lat }: { lng: number; lat: number }, reach: number) {
    let first: { life: TileLife; dog: Mover; far: number } | undefined;
    for (const life of this.tiles.values()) {
      const from = lngLatToTile(life.tile, lng, lat);
      for (const dog of life.movers) {
        if (dog.kind !== 'dog' || !this.owns(life, dog)) continue;
        const far = Math.hypot(dog.x - from.x, dog.y - from.y) / life.perMeter;
        if (far <= (first?.far ?? reach)) first = { life, dog, far };
      }
    }
    return first;
  }
  private readonly thunder = new Thunder();
  /** The dogs bark at the thunder that has just come. One that shelters or rests by a stall stays there. */
  private barkAtThunder(view: LngLatBounds) {
    const dogs = thunderstruck(this.tiles.values(), view, (life, dog) =>
      this.standsFree(life, dog),
    );
    for (const { life, dog } of dogs) if (!life.engaged(dog)) life.wake(dog, this.clock);
    this.barkInTurn(dogs, undefined, THUNDER.after);
  }
  /** The clicked and petted ones on the map that are free to come; one that got there shows it is happy. */
  private comingAlong() {
    const dogs = this.called.coming(this.emojiClock);
    if (!dogs.length) return dogs;
    const here = new Set<Mover>();
    for (const life of this.tiles.values())
      for (const m of life.movers) {
        if (!isPet(m) || !dogs.includes(m) || !this.owns(life, m) || this.still.has(m)) continue;
        const wait = this.called.greeting(m, this.emojiClock);
        if (wait !== undefined) life.requestEmoji(m, m.kind, 'happy', this.emojiClock, 2.5, wait);
        // One that was with a cart or a tree is on its way from there first (`LocalScenes.wake`).
        if ((life.scenes.visits.get(m)?.state ?? 'return') === 'return') here.add(m);
      }
    return dogs.filter((dog) => here.has(dog));
  }
  /** Who keeps still, and until when on `emojiClock`: petted animals, and whoever was set down. */
  private readonly still = new Map<Mover, number>();
  private readonly keepsStill = (owner: object) => this.still.has(owner as Mover);
  private readonly petting = new Petting();
  private readonly lifted = new Set<Lifted>();
  /** Takes up, goes on with or ends what the visitor holds, and says how that stands. */
  private resolveHold(hold: LifeHold | undefined) {
    if (hold?.id !== this.holdReceipt?.id) {
      // Whatever isn't sent any more was let go, even if nobody said so.
      if (this.petting.pet) this.stopPetting();
      for (const lifted of this.lifted) this.letGo(lifted, 'back');
      this.holdReceipt = hold && { id: hold.id, state: this.takeUp(hold) ? 'held' : 'refused' };
    }
    if (hold && this.holdReceipt?.state === 'held') this.goOn(hold);
  }
  private takeUp({ id, act, who, pointer }: LifeHold) {
    const owner = this.inspection?.ownerOf(who);
    if (!owner) return false;
    if (act === 'lift') return this.lift(id, owner);
    const found = this.tapOwner(owner);
    if (!found || !isPet(found.mover)) return false;
    const { life, mover } = found;
    life.calm(mover);
    this.called.forget(mover);
    this.petting.begin(mover, pointer === 'mouse', this.emojiClock);
    this.still.set(mover, Infinity);
    return true;
  }
  private goOn({ id, at, done }: LifeHold) {
    const { pet } = this.petting;
    if (!pet) {
      if (done)
        for (const lifted of this.lifted) if (lifted.id === id) this.letGo(lifted, done, at);
      return;
    }
    const life = this.tapOwner(pet)?.life;
    if (!life || done) {
      this.stopPetting();
      this.holdReceipt = { id, state: 'over' };
    } else if (this.petting.heart(this.emojiClock))
      life.pokeEmoji(pet, pet.kind, 'love', this.emojiClock);
  }
  private stopPetting() {
    this.still.set(this.petting.pet!, this.emojiClock + PETTING.after);
    this.petting.end(this.called, this.emojiClock);
  }
  /** Whoever kept still for long enough goes on. */
  private rouse() {
    for (const [m, until] of this.still) {
      if (until > this.emojiClock) continue;
      this.still.delete(m);
      m.pause = 0;
      if (!isPet(m)) continue;
      m.lying = false;
      this.tapOwner(m)?.life.wake(m, this.clock);
    }
    this.petting.tick(this.emojiClock);
  }
  /** Takes someone off the map, into the visitor's hand (life/lifting.ts). */
  private lift(id: number, owner: object) {
    const someone = owner as Mover | Gatherer;
    const life = [...this.tiles.values()].find(
      ({ movers, gatherers }) =>
        movers.includes(owner as Mover) || gatherers.includes(owner as Gatherer),
    );
    if (!life || !liftable(someone)) return false;
    let mover: Mover | undefined;
    let pose: Pose = someone;
    if ('kind' in someone) {
      if (life.scenes.hidden(someone)) return false;
      mover = someone;
      pose = life.pose(mover);
      this.takeOff(life, mover);
      pickUp(mover);
    } else {
      mover = passerBy(life, someone);
      if (!mover) return false;
      life.releaseGatherer(someone);
      this.inspection!.handOver(someone, mover);
      this.buyers.lifted(someone, mover);
      this.outings.lifted(someone, mover);
    }
    const from = { at: tileToLngLat(life.tile, pose), hx: pose.hx, hy: pose.hy };
    this.lifted.add({ id, mover, pace: mover.speed / life.perMeter, life, from });
    const { reach, most } = LIFTING.stare;
    this.tapPeople(from, reach, most, 'gossip', { eligible: (target) => target.owner !== owner });
    return true;
  }
  private takeOff(life: TileLife, mover: Mover) {
    this.junctions.release(mover);
    this.clearSeamRecovery(mover);
    this.seamWait.delete(mover);
    this.yieldingActors.delete(mover);
    this.passingActors.delete(mover);
    life.release(mover);
    // Whoever comes back to the street starts in a lane.
    if (mover.offRoad) delete mover.offRoad;
  }
  private letGo(lifted: Lifted, done: 'down' | 'back', at = lifted.from.at) {
    const back = done === 'back';
    const spot = back ? lifted.from : { ...lifted.from, at };
    lifted.drop ??= { ...spot, back, since: this.emojiClock, next: 0 };
  }
  /** Sets whoever was let go down on the best place that is free, a few tries in each step. */
  private setDown(guard: WorldGroundGuard) {
    let tries: number = LIFTING.tries;
    for (const lifted of this.lifted) {
      const { drop, id } = lifted;
      if (!drop) continue;
      drop.places ??= placesNear(this.tiles.values(), lifted.mover, drop);
      let place: Place | undefined;
      while (!place && tries-- > 0 && drop.next < drop.places.length) {
        const next = drop.places[drop.next++]!;
        if (this.standsAt(lifted, next, guard)) place = next;
      }
      if (!place) {
        if (drop.next < drop.places.length) continue;
        if (drop.places.length && this.emojiClock - drop.since < LIFTING.patience) {
          drop.next = 0;
          drop.places = undefined;
          continue;
        }
        if (!drop.back) {
          lifted.drop = undefined;
          this.letGo(lifted, 'back');
          continue;
        }
        // No room even there: they turn up again out of sight, like anyone new.
        lifted.life.pending.push({ mover: lifted.mover, at: lifted.life.elapsed });
      }
      this.lifted.delete(lifted);
      if (this.holdReceipt?.id === id)
        this.holdReceipt = { id, state: 'over', landed: this.landing(drop, place) };
    }
  }
  private landing(drop: NonNullable<Lifted['drop']>, place?: Place): HoldReceipt['landed'] {
    if (!place) return 'gone';
    if (drop.back) return 'back';
    if (!place.on && !place.open && this.inWater(drop.at)) return 'water';
    return place.open || place.way <= LIFTING.there ? 'there' : 'near';
  }
  private inWater(at: readonly [number, number]) {
    // A bar or high water at a tile's edge may be the next one's, whose bank it is.
    for (const { tile, geo } of this.tiles.values()) {
      const { x, y } = lngLatToTile(tile, ...at);
      if (isBed(geo.banks, x, y, this.river)) return false;
      if (isFlooded(geo.banks, x, y, this.river)) return true;
    }
    for (const life of this.tiles.values()) {
      const p = lngLatToTile(life.tile, ...at);
      if (!inTile(p) || !this.owns(life, p)) continue;
      const o = this.groundTerrain!.origins.get(life)!;
      const { perMeter } = life;
      const body = segmentBody(p, p);
      body.x = o.x + (p.x / perMeter) * o.scale;
      body.y = o.y + (p.y / perMeter) * o.scale;
      return this.groundTerrain!.water.hits([body]) || overWater(life, p, p);
    }
    return false;
  }
  /** Whether there is room for them at a place, and if so they stand there, dazed. */
  private standsAt({ mover, pace, drop }: Lifted, place: Place, guard: WorldGroundGuard) {
    const { life, open } = place;
    const trial = standAt(mover, place, drop!);
    if (!trial || !inTile(trial) || !this.owns(life, trial)) return false;
    if (life.population >= MAX_TILE_AGENTS) return false;
    if (mover.kind === 'vehicle' && !life.junctionIndex.canSpawnVehicle(trial)) return false;
    if (mover.kind === 'person' && !this.canIdle(life, trial)) return false;
    if (onTracks(life, trial)) return false;
    if (open && !life.scenes.canCross(trial, place)) return false;
    // Drawn larger than life where cells are wide, they only need the room they really take up.
    if (!guard(life, trial, trial, undefined, false, mover)) return false;
    Object.assign(mover, trial, { speed: pace * life.perMeter, pause: LIFTING.dizzy });
    life.movers.push(mover);
    if (open) life.scenes.setDown(mover, place);
    guard.remove(mover);
    guard(life, mover, mover);
    this.still.set(mover, this.emojiClock + LIFTING.dizzy);
    const subject = mover.kind === 'person' ? 'person' : 'driver';
    life.pokeEmoji(mover, subject, 'dizzy', this.emojiClock);
    return true;
  }
  private readonly patience = new Patience();
  /** Parked cars whose alarm is going: since when and until when, on `emojiClock`. */
  private alarms?: WeakMap<Parked, { from: number; until: number }>;
  /** Cars that come and go at the parking lots, and the people around them. */
  readonly lots = new ParkingLots({
    tiles: () => this.tiles.values(),
    owns: (life, p) => this.owns(life, p),
    clock: (owner) => (owner && this.inspection?.clock(owner, this.clock)) ?? this.clock,
    emojiClock: () => this.emojiClock,
    levels: () => this.lastLevels,
    shown: (life, m) =>
      life.visibleMover(
        m,
        this.lastLevels,
        this.inspection?.crowd(m, this.lastCrowd) ?? this.lastCrowd,
      ),
    free: (life, m) => this.owns(life, m) && !this.inspection?.held(m) && !this.keepsStill(m),
    held: (owner) => !!this.inspection?.held(owner),
    takeOff: (life, m) => this.takeOff(life, m),
    handOver: (from, to) => this.inspection?.handOver(from, to),
    crossings: () => this.junctions,
    talk: () => ({
      emoji: this.emojiObserver,
      dialogue: this.momentOptions?.enabled === false ? undefined : this.momentOptions?.dialogue,
      periods: this.momentOptions?.periods,
    }),
  });
  /** Someone on foot greets the visitor once, and then wants to be left alone. */
  private pokePerson(life: TileLife, person: Mover | Gatherer, minutes: number): TapReply {
    const clock = this.emojiClock;
    const mover = 'kind' in person;
    const engaged = life.engaged(person);
    const steady = person.pause > 0 || (mover && person.v === 0);
    const inRoad = steady && !engaged && !life.canIdle(person, POKED.roadM);
    const figure = (mover ? person.group?.[0] : person.walker)?.figure ?? 'adult';
    const reply = takesIt(figure, this.patience.poke(person, clock, inRoad ? 1 : 0), inRoad);
    if (reply.temper && !engaged) {
      if (mover) life.hurry(person, this.clock, POKED.hurryS + reply.temper - 1);
      else life.shoo(person);
    }
    if (!reply.temper && life.momentHost.sceneHost.request(person, clock, minutes))
      life.requestEmoji(person, 'person', reply.mood, clock, 2.5, 0, 8);
    else life.pokeEmoji(person, 'person', reply.mood, clock);
    return reply;
  }
  /**
   * People up to 25 m before a horn hurry on, and whoever stands about right in its way steps aside.
   * Where it is and which way it faces are in `life`'s tile units; `side`: how far off its line, m.
   */
  hurryAhead(
    life: TileLife,
    at: { x: number; y: number },
    { hx, hy }: { hx: number; hy: number },
    side = 3,
  ) {
    const seen = new Set<object>();
    let count = 0;
    for (const candidate of this.tapSources?.latest() ?? []) {
      if (
        !candidate ||
        candidate.agent.kind !== 'person' ||
        candidate.agent.vehicle ||
        seen.has(candidate.owner)
      )
        continue;
      seen.add(candidate.owner);
      const p = lngLatToTile(life.tile, candidate.agent.lng, candidate.agent.lat);
      const dx = p.x - at.x,
        dy = p.y - at.y;
      const ahead = (dx * hx + dy * hy) / life.perMeter;
      const off = Math.abs(dx * hy - dy * hx) / life.perMeter;
      if (ahead < 0 || ahead > 25 || off > side) continue;
      const found = this.tapPerson(candidate.owner);
      if (!found) continue;
      const { life: tile, person } = found;
      if ('kind' in person) {
        if (tile.scenes.visits.has(person)) continue;
        tile.hurry(person, this.clock);
      } else {
        const { before } = POKED;
        if (ahead > before.ahead || off > before.side || tile.engaged(person)) continue;
        tile.shoo(person);
      }
      tile.requestEmoji(person, 'person', 'rushing', this.emojiClock);
      if (++count >= 8) break;
    }
  }
  private bystanders?: Bystanders;
  /** Someone near to what was heard at the banks looks up (life/bystander.ts). */
  private notice(heard: readonly Heard[] = [], sunAltitude = 90, view?: LngLatBounds) {
    for (const cue of heard) {
      const bystanders = (this.bystanders ??= new Bystanders());
      const people = this.tapSources?.latest() ?? [];
      for (const { owner } of bystanders.near(cue, people, this.emojiClock, view)) {
        const found = this.tapPerson(owner);
        if (!found || this.keepsStill(owner)) continue;
        const { life, person } = found;
        if (life.momentHost.moments.busy(person) || person.crossingWait?.waiting) continue;
        const spooked = sunAltitude < LOOKS.dark && cue.kind === 'creak';
        // Whoever sits, works or waits for something only looks up from it.
        if (!life.engaged(person)) {
          if (spooked && 'kind' in person) life.hurry(person, this.clock);
          else if (life.canIdle(person, LOOKS.room))
            person.pause = Math.max(person.pause, LOOKS.seconds);
        }
        life.requestEmoji(person, 'person', spooked ? 'scared' : 'curious', this.emojiClock);
        bystanders.noticed(cue, owner, this.emojiClock);
        break;
      }
    }
  }
  /** Whom the visitor's gusts have caught, while it shows. */
  private blown?: Blown;
  private blow(gust: CursorGust, roll: number) {
    const ref = this.tiles.values().next().value;
    if (!ref) return;
    const front = metricGust(gust, ref.tile, ref.perMeter);
    const blown = (this.blown ??= new Blown());
    for (const target of this.tapSources?.latest() ?? []) {
      if (!target || !outInWind(target.agent)) continue;
      const { owner, agent } = target;
      const { x, y } = lngLatToTile(ref.tile, agent.lng, agent.lat);
      if (gustStrength(front, x, y) < BLOWN.from || !blown.meets(owner, roll, this.clock)) continue;
      const found = this.tapPerson(owner);
      if (!found || this.keepsStill(owner) || found.life.engaged(found.person)) continue;
      const { life, person } = found;
      if ('kind' in person && !person.crossingWait?.commitments.length) {
        const hat = hatOn(agent);
        const along = person.hx * gust.dir[0] + person.hy * gust.dir[1];
        if (hat !== undefined && along > BLOWN.with && blown.takes(owner, hat, this.clock)) {
          life.hurry(person, this.clock, BLOWN.flies);
          continue;
        }
      }
      if (!life.canIdle(person, BLOWN.roomM)) continue;
      person.pause = Math.max(person.pause, BLOWN.holds);
      if (blown.holds(owner, this.clock))
        life.requestEmoji(person, 'person', 'windy', this.emojiClock);
    }
  }
  private tapAgent(target: TapTarget, minutes = 720, zoom = 19, rain = 0): TapReply | undefined {
    const clock = this.emojiClock;
    if (target.agent.peddler) {
      for (const [life, population] of this.peddlers) {
        const owner = population.owners.find((o) => o === target.owner);
        if (!owner) continue;
        // They call for whoever asks, and only find it funny.
        const mood = HAILED[this.patience.poke(owner, clock)]!;
        owner.hailed = mood;
        if (!life.scenes.raining && this.buyers.call(life, owner)) {
          // In the dark a dog has something to say about it, once the call has died away.
          const dark = (this.peddlerWeather?.sunAltitude ?? 0) < 0;
          const near = dark && this.dogNear(target.agent, 120);
          if (near) near.life.requestEmoji(near.dog, 'dog', 'bark', clock, 2.5, 3.5);
        }
        return { mood, temper: 0 };
      }
      return;
    }
    if (target.agent.vehicle === 'cart') {
      for (const life of this.tiles.values()) {
        const stall = [...life.allStalls()].find((s) => s === target.owner);
        if (!stall) continue;
        if (stall.open === false) return;
        const { tarp } = stall;
        if (!tarp?.open && rain >= MOMENTS.rain) return;
        const reply = takesIt('adult', this.patience.poke(stall, clock));
        // They sell nothing from under a tarp, and talk of the weather instead.
        if (tarp?.open && !reply.temper)
          reply.mood = !tarp.out ? 'cleared' : tarp.open < 1 ? 'tarp' : 'rained';
        else if (!reply.temper) {
          const visible = new Set(
            this.tapSources?.latest().flatMap((t) => (t ? [t.owner] : [])) ?? [],
          );
          life.scenes.purchase(
            stall,
            life.movers.filter((m) => visible.has(m) && this.owns(life, m)),
          );
        }
        life.pokeEmoji(stall, 'person', reply.mood, clock);
        return reply;
      }
    }
    if (target.agent.kind === 'person' && !target.agent.vehicle && zoom >= MOMENTS.zoom) {
      if (target.agent.event && !target.agent.prop)
        return this.syncEventTaps(true)?.answer(target, clock, minutes, this.patience);
      const crew = this.worksCues?.tapped(target, clock, minutes, this.patience);
      if (crew) return crew;
      for (const life of this.tiles.values()) {
        const person =
          life.movers.find((m) => m === target.owner && m.kind === 'person') ??
          life.gatherers.find((g) => g === target.owner);
        if (person) return this.pokePerson(life, person, minutes);
      }
    }
    for (const life of target.agent.parked ? this.tiles.values() : []) {
      const parked = life.parked.find((p) => p === target.owner);
      if (!parked) continue;
      if (!hasTurnSignals(parked.vehicle) || parked.vehicle === 'tricycle') return;
      const seconds = POKED.alarmS[this.patience.poke(parked, clock) ? 1 : 0];
      (this.alarms ??= new WeakMap()).set(parked, { from: clock, until: clock + seconds });
      life.pokeEmoji(parked, 'driver', 'honk', clock);
      return { mood: 'honk', temper: 1 };
    }
    const owned = this.tapOwner(target.owner);
    if (!owned) return this.crash?.tapped(target.owner);
    const { life, mover } = owned;
    if (mover.kind === 'boat') {
      const reply = takesIt('adult', this.patience.poke(mover, clock));
      life.pokeEmoji(mover, 'person', reply.mood, clock);
      return reply;
    }
    if (mover.kind !== 'vehicle' && !mover.train) return;
    const stopped = !mover.train && (mover.v ?? mover.speed) < EMOJI.stoppedSpeed * life.perMeter;
    const temper = mover.train ? 0 : this.patience.poke(mover, clock, stopped ? 1 : 0);
    const reply = takesIt('driver', temper);
    life.pokeEmoji(mover, 'driver', reply.mood, clock);
    if (stopped) life.moveOn(mover);
    const at = mover.train
      ? life.pose(mover)
      : lngLatToTile(life.tile, target.agent.lng, target.agent.lat);
    const forward = mover.train
      ? { x: at.x + mover.hx, y: at.y + mover.hy }
      : lngLatToTile(life.tile, ...(target.agent.ahead ?? [target.agent.lng, target.agent.lat]));
    const distance = Math.hypot(forward.x - at.x, forward.y - at.y) || 1;
    const hx = (forward.x - at.x) / distance,
      hy = (forward.y - at.y) / distance;
    this.hurryAhead(life, at, { hx, hy }, mover.train ? 8 : 3);
    return reply;
  }
  private tapTree(tap: LifeTap, zoom: number) {
    let selected: { life: TileLife; perch: number; distance: number } | undefined;
    const offer = (life: TileLife, perch: number, x: number, y: number, reach: number) => {
      const at = lngLatToTile(life.tile, ...tap.at);
      const distance = Math.hypot(x - at.x, y - at.y) / life.perMeter;
      if (distance <= reach && (!selected || distance < selected.distance))
        selected = { life, perch, distance };
    };
    for (const life of this.tiles.values()) {
      const { perches } = life.geo;
      // On a crown it is on the nearest tree, whoever sits in it; else on a flock.
      if (tap.ground === 'crown')
        for (let i = 0; i < perches.length; i += 2) {
          const [x, y] = [perches[i]!, perches[i + 1]!];
          if (this.owns(life, { x, y })) offer(life, i / 2, x, y, STARTLE.crown);
        }
      else
        for (const flock of life.flocks)
          if (flock.perched && this.owns(life, flock))
            offer(life, flock.perch, flock.x, flock.y, 1.5 * tap.cellMeters);
    }
    if (!selected) return false;
    const { life, perch } = selected;
    const flocks = life.flocks.filter((f) => f.perched && f.perch === perch && this.owns(life, f));
    for (const flock of flocks)
      if (tap.ground === 'crown') life.frighten(flock, flock, tap.cellMeters, zoom);
      else life.flushFlock(flock, zoom);
    return flocks.length > 0;
  }
  private tapRice(tap: LifeTap) {
    for (const life of this.tiles.values()) {
      const at = lngLatToTile(life.tile, ...tap.at);
      if (inTile(at) && this.owns(life, at)) return life.scatterFeed(at, tap, this.emojiClock);
    }
    return false;
  }
  private resolveTaps(taps: readonly LifeTap[] | undefined, minutes = 720, zoom = 19, rain = 0) {
    this.tapReceipts =
      taps?.length && this.tapSources
        ? taps.slice(0, 4).map((tap) =>
            resolveTap(tap, this.tapSources!, {
              folklore: (id, tap) => {
                if (!this.folklore.tap(id, this.emojiClock)) return false;
                this.tapPeople(tap, 10, 6, 'scared');
                return true;
              },
              agent: (target, tap) =>
                this.kites.wave(target.owner, target.agent) ??
                this.lots.people.wave(target.owner) ??
                this.rescue.wave(target.owner) ??
                this.tapAnimal(target, tap, zoom) ??
                this.tapAgent(target, minutes, zoom, rain),
              signal: (tap) => this.tapSignal(tap),
              procession: (tap) => this.tapProcession(tap, minutes, zoom),
              carnival: (tap) => this.tapPeople({ ...tap, at: tap.carnival!.at }, 15, 8, 'party'),
              candle: (tap) => {
                if (!this.seasonalConfig?.visitors) return;
                this.tapPeople({ ...tap, at: tap.candle!.at }, 6, 8, 'pray', {
                  eligible: (target) => {
                    const person = this.tapPerson(target.owner)?.person;
                    return !!person && 'seasonal' in person && person.seasonal === 'visitors';
                  },
                });
              },
              tree: (tap) => this.tapTree(tap, zoom),
              rice: (tap) => this.tapRice(tap),
              feel: (tap, { moods, reach, cap, says }) =>
                moods[0] === 'bark'
                  ? this.barkAt(tap, reach)
                  : this.tapPeople(tap, reach, cap, moods, { says: says && [minutes, says] }),
            }),
          )
        : undefined;
  }
  private drenched?: Drenched;
  /** The visitor's little clouds rain on whoever is under them, until the ground is dry again. */
  private shower(bursts: readonly Cloudburst[] = [], zoom = 19, cellMeters: number) {
    if (!bursts.length && !this.drenched) return;
    this.drenched = bursts.length ? (this.drenched ?? new Drenched()) : undefined;
    for (const { life } of this.retired.values()) life.scenes.clouds = [];
    for (const life of this.tiles.values()) {
      life.scenes.clouds = showersIn(life.tile, life.perMeter, bursts);
      this.drenched?.step(life, {
        clock: this.clock,
        emojiClock: this.emojiClock,
        zoom,
        cellMeters,
        free: (owner) => this.standsFree(life, owner),
      });
    }
  }
  private dazzle?: Dazzle;
  /** The visitor's flashlight falls on whoever is in it, until the last has got over it. */
  private shine(light: LifeLight | undefined, minutes = 720) {
    if (!light && !this.dazzle) return;
    this.dazzle ??= new Dazzle();
    const along = light ? this.called.coming(this.emojiClock) : [];
    this.dazzle.step(light, this.tiles.values(), {
      clock: this.clock,
      emojiClock: this.emojiClock,
      minutes,
      free: (life, m) =>
        this.owns(life, m) &&
        !this.inspection?.held(m) &&
        !this.keepsStill(m) &&
        life.visibleMover(m, this.lastLevels, this.lastCrowd) &&
        (m.kind === 'cat'
          ? !life.fleeing(m) && !this.petting.fond.has(m) && !along.includes(m)
          : !m.vehicle &&
            !m.crossingWait?.commitments.length &&
            !life.engaged(m) &&
            !life.scenes.held(m)),
    });
    if (!light && this.dazzle.over(this.clock)) this.dazzle = undefined;
  }
  private peddlerConfig: readonly PeddlerConfig[] = [];
  private readonly peddlers = new Map<TileLife, PeddlerPopulation>();
  private peddlerWeather?: Omit<PeddlerSignals, 'wet'>;
  private peddlerGeneration = 0;
  private readonly vendorGrounds = new WeakMap<GroundTerrain, PolygonIndex>();
  private vendorGroundIndex(terrain: GroundTerrain) {
    const saved = this.vendorGrounds.get(terrain);
    if (saved) return saved;
    const index = new PolygonIndex();
    for (const [life, frame] of terrain.origins)
      for (const area of life.geo.areas ?? [])
        if (area.kind === 'peddler-exclusion')
          index.add(
            area.rings.map((ring) =>
              ring.map((p) => ({
                x: frame.x + (p.x / life.perMeter) * frame.scale,
                y: frame.y + (p.y / life.perMeter) * frame.scale,
              })),
            ),
          );
    this.vendorGrounds.set(terrain, index);
    return index;
  }
  /** Per step: each actor's bodies in the reference tile's metres, worked out on first use. */
  private peddlerOrdinarySnapshot?: {
    ref: TileLife;
    bodies: Map<object, Body[]>;
  };
  /**
   * Ordinary bodies a peddler of `life` could touch, in its metres. With `near`, only actors
   * that can reach that box are posed: posing every mover of every tile each step cost more
   * than the rest of the peddlers together.
   */
  private ordinaryPeddlerBodies(life: TileLife, near?: BodyBox): Body[] {
    const snapshot = (this.peddlerOrdinarySnapshot ??= {
      ref: this.groundTerrain?.ref ?? life,
      bodies: new Map<object, Body[]>(),
    });
    const frame = metricFrame(snapshot.ref, life),
      bodies: Body[] = [];
    for (const other of this.tiles.values()) {
      const neighbor = metricFrame(other, life);
      if (
        Math.abs(neighbor.x) > EXTENT / life.perMeter + 20 ||
        Math.abs(neighbor.y) > EXTENT / life.perMeter + 20
      )
        continue;
      const toRef = metricFrame(other, snapshot.ref);
      const far = (x: number, y: number, reach: number) => {
        if (!near) return false;
        const lx = neighbor.x + (x / other.perMeter) * neighbor.scale,
          ly = neighbor.y + (y / other.perMeter) * neighbor.scale;
        return (
          lx < near.x0 - reach ||
          lx > near.x1 + reach ||
          ly < near.y0 - reach ||
          ly > near.y1 + reach
        );
      };
      const add = (key: object, build: () => Body[]) => {
        let own = snapshot.bodies.get(key);
        if (!own) snapshot.bodies.set(key, (own = build()));
        for (const body of own)
          bodies.push({
            ...body,
            x: frame.x + body.x * frame.scale,
            y: frame.y + body.y * frame.scale,
            length: body.length * frame.scale,
            width: body.width * frame.scale,
          });
      };
      for (const actors of [other.movers, other.gatherers, other.stalls])
        for (const actor of actors) {
          // A train's cars trail far behind the point that stands for it.
          const train = 'kind' in actor && !!actor.train;
          if (!train && far(actor.x, actor.y, ACTOR_REACH_M)) continue;
          add(actor, () =>
            this.owns(other, actor)
              ? other.groundBodies(actor).map((body) => ({
                  ...body,
                  x: toRef.x + body.x * toRef.scale,
                  y: toRef.y + body.y * toRef.scale,
                  length: body.length * toRef.scale,
                  width: body.width * toRef.scale,
                }))
              : [],
          );
        }
      for (const parked of other.parked) {
        if (far(parked.x, parked.y, ACTOR_REACH_M)) continue;
        add(parked, () => {
          const spec = VEHICLES[parked.vehicle];
          return [
            {
              x: toRef.x + (parked.x / other.perMeter) * toRef.scale,
              y: toRef.y + (parked.y / other.perMeter) * toRef.scale,
              hx: parked.hx,
              hy: parked.hy,
              length: spec.length * toRef.scale,
              width: spec.width * toRef.scale,
            },
          ];
        });
      }
    }
    return bodies;
  }
  private kites = new Kites();
  /** Which crops the city's farms grow, and the city's bounds: where kites have room (fields/). */
  setFarmland(farmland: ConstructorParameters<typeof BareLand> | undefined) {
    this.kites = new Kites(farmland && new BareLand(...farmland));
  }
  private flyways: readonly FlywayConfig[] = [];
  setFlyways(config: readonly FlywayConfig[] | undefined) {
    this.flyways = config ?? [];
  }
  /** The hours of the lots are in the levels of `visible()`; without them no car comes or goes. */
  setParking(config: LotConfig | undefined) {
    this.lots.configure(config);
  }
  /** Whatever is in the way over part of a street. */
  readonly narrows = new Narrows();
  private narrowWorld(
    shown: boolean,
    drop: (life: TileLife, m: Mover) => void,
    bounds?: LngLatBounds,
  ): NarrowWorld {
    const tiles = [...this.tiles.values()],
      near = new Map(
        tiles.map((life) => [life, this.activityNear(life, bounds, STEP_MARGIN_M * life.perMeter)]),
      );
    return {
      clock: this.clock,
      tiles,
      owns: (life, p) => this.owns(life, p),
      shown,
      out: (life, m) => this.onFoot.out(life, m),
      moves: (life, m) => near.get(life)!(m.x, m.y),
      unseen: (life, body) =>
        life.present < NARROWS.unseen ||
        (!!this.viewContext && outsideView(life, [body], this.viewContext, 0)),
      leaps: !!this.works?.leaps,
      afloat: (life, at, reach) => this.rescue.near(life, at, reach),
      drop: (life, m) => {
        if (this.inspection?.held(m) || this.inspection?.follows(m)) return;
        drop(life, m);
      },
    };
  }
  /** The street goes on without a vehicle that nobody sees leave it. */
  private dropVehicle(life: TileLife, m: Mover) {
    this.junctions.release(m);
    if (m.emergency) this.releaseEmergency({ life, mover: m });
    else life.release(m);
  }
  private narrowRings?: { terrain: GroundTerrain; version: number; index: PolygonIndex };
  /** Where the streets are narrow now, which vehicles keep out of (`trafficClosure`). */
  private narrowIndex(): PolygonIndex | undefined {
    const terrain = this.groundTerrain,
      { version } = this.narrows;
    if (!this.narrows.size || !terrain?.ref) return;
    if (this.narrowRings?.terrain !== terrain || this.narrowRings.version !== version) {
      const { ref } = terrain,
        index = new PolygonIndex();
      for (const ring of this.narrows.rings())
        index.add([
          ring.map(([lng, lat]) => {
            const q = lngLatToTile(ref.tile, lng, lat);
            return { x: q.x / ref.perMeter, y: q.y / ref.perMeter };
          }),
        ]);
      this.narrowRings = { terrain, version, index };
    }
    return this.narrowRings.index;
  }
  /** Whatever the city has sent to work on its streets. */
  readonly service = new ServiceVehicles({
    lives: () => this.tiles.values(),
    resting: (m) =>
      !!this.crash?.has(m) ||
      [...this.retired.values()].some(({ life }) => life.movers.includes(m)),
    owns: (life, p) => this.owns(life, p),
    view: () => this.viewContext,
    held: (m) => !!this.inspection?.held(m),
    narrows: () => this.narrows.all(),
    comingIn: () => this.comingIn(),
    takeAway: (life, m) => this.takeAway(life, m),
  });
  /** The garbage round, road repairs and construction sites, where the pack has them. */
  private works?: StreetWorks;
  /** The crew that mends a line after a storm. */
  readonly repair = new LineRepair(this);
  setWorks(config: RuntimeStreetWorks | undefined) {
    this.works?.clear();
    this.works = config && new StreetWorks(config, this);
    this.clearWorksCues();
  }
  /** Two cars that bump now and then, and whoever clears them away, where the pack has them. */
  private crash?: Crash | undefined;
  setAccidents(config: RuntimeAccidents | undefined) {
    this.crash?.clear();
    this.crash = config && new Crash(config, this.crashWorld());
    this.clearWorksCues();
  }
  /** A button in the page: one comes about as soon as there is a street for it in view. */
  crashSoon() {
    this.crash?.soon();
  }
  private crashWorld(): CrashWorld {
    /** Whoever is out of the traffic, and in which tile they were. */
    const lent = new WeakMap<Mover, TileLife>();
    return {
      ...{ tiles: this.tiles, narrows: this.narrows, outings: this.outings, service: this.service },
      owns: (life, p) => this.owns(life, p),
      closes: (life) => this.closes(life),
      busy: () => this.fire.busy,
      view: () => this.viewContext,
      free: (life, m) =>
        this.owns(life, m) &&
        life.visibleMover(m, this.lastLevels, this.lastCrowd) &&
        !m.emergency &&
        !m.siren &&
        !m.offRoad &&
        !m.maneuver &&
        !m.swing &&
        !m.lat &&
        !life.scenes.held(m) &&
        !life.scenes.services.has(m) &&
        !this.stalled.lookOf(m) &&
        !this.still.has(m) &&
        !this.inspection?.held(m),
      takeOver: (life, m) => {
        lent.set(m, life);
        this.takeOff(life, m);
      },
      forget: (m) => {
        this.inspection?.forgetOwner(m, this.clock);
      },
      handBack: (life, m, line, dir, at, v) => {
        const { perMeter: pm } = life,
          along = dir === 1 ? at * pm : life.lineLength(line) - at * pm,
          trial = life.placeSeed({ ...m, line, dir }, along);
        if (!trial || !inTile(trial) || !this.owns(life, trial)) return false;
        // Where it was going to go it still goes, unless its tile has changed.
        const { next, junctionRoute, routing } = m;
        if (lent.get(m) === life && m.line === line && m.dir === dir)
          Object.assign(trial, { next, junctionRoute, routing });
        Object.assign(trial, STRAIGHT, { v: v * pm });
        return this.comingIn()(life, trial, m);
      },
    };
  }
  /** The asphalt where the repair crews work, the same object while it is as it was. */
  get crewAsphalt() {
    return this.works?.asphalt;
  }
  /** What drivers say of the asphalt. */
  private readonly roadTalk = new RoadTalk();
  /** What everyone at the works says, and whoever waves at a train. */
  private worksCues?: WorksCues | undefined;
  private worksEnv?: LifeEnv;
  private clearWorksCues() {
    this.worksCues?.clear();
    this.worksCues = undefined;
  }
  /** Adds what the works have in view once all others are there, and then the bubbles round them. */
  private withWorks(
    agents: VisibleAgent[],
    zoom: number,
    bounds: LngLatBounds | undefined,
    owners: ReadonlyMap<object, VisibleAgent> | undefined,
  ) {
    const { works, crash, greeting, worksEnv: env, clock } = this;
    const from = agents.length;
    works?.show(agents, zoom, bounds);
    const cast = crash?.show(agents, zoom, bounds, clock, (m, agent) => {
      const one = this.inspection?.present(m, agent) ?? agent;
      this.tapSources?.present(m, one);
      return one;
    });
    // `owners` are there from where bubbles are.
    if (!owners || !env || !(works || greeting || crash?.scene)) return;
    this.worksCues ??= new WorksCues(
      works?.config,
      this.momentOptions,
      this.emojiMemory,
      this.emojiObserver,
    );
    crash?.speak(
      (one) => cast!.get(one) ?? owners.get(one),
      this.worksCues.lines,
      this.emojiObserver,
    );
    const wavers = greeting?.wavers();
    const flying = !!works?.flying;
    this.worksCues.show(
      {
        ...{ agents, from, owners, wavers, flying, bounds, clock, env },
        ...(cast?.size && { accident: new Set(cast.values()) }),
      },
      this.tapSources,
    );
  }
  /** When the traffic lights only blink, late at night, min of the day. */
  private signalRest?: readonly [number, number] | undefined;
  setSignalRest(hours: SignalRestConfig['hours'] | undefined) {
    this.signalRest = hours && [hours.from * 60, hours.to * 60];
  }
  /** Those who come out to wave at trains, where the pack has them. */
  private greeting?: TrainGreeting;
  setWaving(config: RuntimeWaving | undefined) {
    this.greeting?.clear();
    this.greeting = config && new TrainGreeting(config, this);
  }
  /** The trains that run, and what they run through, for whoever comes to see one. */
  readonly tracks = {
    trains: () => runningTrains([...this.tiles.values()], this.trainOwner()),
    ahead: (train: RunningTrain) =>
      trackAheadOf(train, [...this.tiles.values()], this.trainOwner()),
    view: () => this.viewContext,
  };
  /** What a wheel that goes through a pothole does to others (pothole-hits.ts). */
  readonly holed: HitWorld = {
    clock: () => this.clock,
    emojiClock: () => this.emojiClock,
    tiles: () => this.tiles.values(),
    free: (life, owner) =>
      this.standsFree(life, owner) &&
      ('kind' in owner ||
        ('walker' in owner
          ? owner.rank < gathererShare(owner, this.lastLevels) * this.lastCrowd
          : vendorAttendance(owner, this.lastLevels, this.lastCrowd))),
    startle: (person, seconds, leaves) => this.outings.startle(person, seconds, leaves),
    soaked: new Soaked(),
  };
  private trainOwner() {
    return this.mixedZoom ? (life: TileLife, p: Point) => this.owns(life, p) : undefined;
  }
  setPeddlers(config: readonly PeddlerConfig[] | undefined) {
    this.peddlerOrdinarySnapshot = undefined;
    this.peddlerGeneration++;
    for (const population of this.peddlers.values()) population.clear();
    this.peddlers.clear();
    this.peddlerConfig = config ?? [];
  }
  private readonly peddlerRouteWork = { left: 0 };
  private stepPeddlers(dt: number, zoom: number | undefined, env: LifeEnv) {
    this.peddlerOrdinarySnapshot = undefined;
    if (!this.peddlerConfig.length) return;
    const retained = new Set([
      ...this.tiles.values(),
      ...[...this.retired.values()].map((r) => r.life),
    ]);
    for (const [life, population] of this.peddlers)
      if (!retained.has(life)) {
        population.clear();
        this.peddlers.delete(life);
      }
    this.peddlerWeather = env;
    this.peddlerRouteWork.left = PEDDLER_ROUTE_WORK;
    if (zoom !== undefined && zoom < LIFE_ZOOM.person.min) {
      for (const population of this.peddlers.values()) population.hide();
      return;
    }
    const active = new Set(this.tiles.values());
    for (const [life, population] of this.peddlers) if (!active.has(life)) population.hide();
    for (const [key, life] of this.tiles) {
      let population = this.peddlers.get(life);
      if (!population) {
        population = new PeddlerPopulation(
          {
            tile: life.tile,
            geo: life.geo,
            perMeter: life.perMeter,
            seed: hashString(key),
            generation: this.peddlerGeneration,
            held: (owner) => this.inspection?.held(owner) ?? false,
            forget: (owner) => this.inspection?.forgetOwner(owner, this.clock),
            safe: (from, to, cleared) => {
              const terrain = this.groundTerrain;
              if (!terrain?.ref) return false;
              const indexes = [
                terrain.blocked,
                terrain.water,
                terrain.seasonal,
                terrain.roadAccess.roads,
                this.vendorGroundIndex(terrain),
              ];
              const frame = metricFrame(life, terrain.ref),
                project = (body: Body): Body => ({
                  ...body,
                  x: frame.x + body.x * frame.scale,
                  y: frame.y + body.y * frame.scale,
                  length: body.length * frame.scale,
                  width: body.width * frame.scale,
                });
              const start = from.map(project),
                end = to.map(project);
              return indexes.every((index, bit) => {
                if (!index.polygons.length || (cleared && cleared.ground & (1 << bit))) return true;
                if (start.some((body, i) => index.sweptHits(body, end[i]!))) return false;
                if (cleared) cleared.ground |= 1 << bit;
                return true;
              });
            },
            routeWork: this.peddlerRouteWork,
            ordinary: (near) => this.ordinaryPeddlerBodies(life, near),
          },
          this.peddlerConfig,
          {
            dialogue: this.momentOptions?.dialogue,
            periods: this.momentOptions?.periods,
            emoji: this.emojiObserver,
          },
        );
        this.peddlers.set(life, population);
      }
      population.step(dt, { ...env, zoom, wet: life.scenes.raining }, life.population);
    }
    this.peddlerOrdinarySnapshot = undefined;
  }
  /** What people who walk over open ground ask of it. */
  private readonly onFoot: FootWorld = {
    open: (life, at, side, street) => this.openGround(life, at, side, street),
    fixed: (life, caller) => [
      ...((caller && this.peddlers.get(life)?.owners) ?? [])
        .filter((other) => other !== caller)
        .flatMap((other) => peddlerBodies(other.config.prop, other, other.hx, other.hy)),
      ...life.parked.map((p) => {
        const { length, width } = VEHICLES[p.vehicle];
        return { ...p, x: p.x / life.perMeter, y: p.y / life.perMeter, length, width };
      }),
      ...[...life.allStalls()].flatMap((stall) => life.groundBodies(stall)),
    ],
    out: (life, m) => (!this.outLevels || isOut(m, this.outLevels)) && !life.scenes.hidden(m),
    held: (owner) => !!this.inspection?.held(owner),
    state: (life) => {
      if ([...this.tiles.values()].includes(life)) return 'here';
      return [...this.retired.values()].some((one) => one.life === life) ? 'kept' : 'gone';
    },
    dismiss: (m) => this.dismiss(m),
  };
  /** People who come out to do something and go back. */
  readonly outings = new Outings(this.onFoot);
  /** What they say and show meanwhile. */
  private readonly voices = new Voices(this.outings, () => this.emojiClock);
  /** The branches a storm brings down. */
  private readonly branches: Branches = new Branches({
    tiles: () => this.tiles.values(),
    owns: (life, at) => inTile(at) && this.owns(life, at),
    ground: (life) => groundFor(life, this.groundTerrain, this.onFoot.fixed(life)),
    empty: (life, at, reach) =>
      life.movers.every(
        (m) =>
          Math.hypot(m.x / life.perMeter - at.x, m.y / life.perMeter - at.y) > reach ||
          !life.visibleMover(m, this.lastLevels, this.lastCrowd),
      ) && !this.rescue.near(life, at, reach),
    narrows: this.narrows,
    outings: this.outings,
    voices: this.voices,
    startle: (life, { x, y }, reach, most) => {
      const at = tileToLngLat(life.tile, { x: x * life.perMeter, y: y * life.perMeter });
      this.tapPeople({ at }, reach, most, 'scared');
    },
  });
  /** The boat that goes up and down a flooded street. */
  private readonly rescue: RescueBoat = new RescueBoat({
    ...this.onFoot,
    tiles: () => this.tiles.values(),
    fallen: (life) => [...this.branches.lying(life), ...this.narrows.closed(life, REPAIRS)],
    out: (life, m) => life.visibleMover(m, this.lastLevels, this.lastCrowd),
    outings: this.outings,
    voices: this.voices,
  });
  /** The cars that die in the water of a flooded street. */
  private readonly stalled = new StalledCars({
    tiles: () => this.tiles.values(),
    free: (life, m) =>
      this.owns(life, m) &&
      life.visibleMover(m, this.lastLevels, this.lastCrowd) &&
      !m.emergency &&
      !m.service &&
      !m.maneuver &&
      !life.scenes.services.has(m) &&
      !this.inspection?.held(m),
    parked: (life) =>
      life.parked.filter(
        (p) =>
          hasTurnSignals(p.vehicle) &&
          p.vehicle !== 'tricycle' &&
          this.owns(life, p) &&
          !(p.slot && p.share! >= (this.lastLevels?.parking?.[p.slot] ?? Infinity)),
      ),
    alarm: (parked, seconds) => {
      const from = this.emojiClock;
      (this.alarms ??= new WeakMap()).set(parked, { from, until: from + seconds });
    },
    puff: (life, m, aside) => life.cough(m, this.clock, aside),
    outings: this.outings,
    voices: this.voices,
  });
  /** The enforcers who direct traffic where the lights have no power. */
  private readonly enforcers = new Enforcers({
    clock: () => this.clock,
    tiles: () => this.tiles.values(),
    owns: (life, at) => inTile(at) && this.owns(life, at),
    shown: (life, m) => this.owns(life, m) && life.visibleMover(m, this.lastLevels, this.lastCrowd),
    dark: () => this.signalTaps?.dark() ?? [],
    direct: (light, directed) => this.signalTaps?.direct(light, directed, this.signalStreets()),
    open: (...where) => this.onFoot.open(...where),
    fixed: (life) => this.onFoot.fixed(life),
    outings: this.outings,
    voices: this.voices,
  });
  /** Whoever comes to a house on fire. */
  readonly fire: FireCrew = new FireCrew({
    ...this.onFoot,
    tiles: () => this.tiles.values(),
    owns: (life, p) => this.owns(life, p),
    service: this.service,
    outings: this.outings,
    voices: this.voices,
    passers: (at, reach, most, moods) =>
      this.tapPeople({ at }, reach, most, moods, {
        eligible: ({ owner }) => !('sent' in owner && owner.sent),
      }),
  });
  /** What people say to the water they wade through. */
  private readonly waders = new Waders({
    tiles: () => this.tiles.values(),
    free: (life, m) => this.standsFree(life, m) && !life.scenes.hidden(m) && !life.engaged(m),
    clock: () => this.emojiClock,
  });
  /** Whoever comes to a vendor the visitor asked to call. */
  private readonly buyers = new Buyers({
    ...this.onFoot,
    free: (life, m) =>
      m.group?.length === 1 &&
      !m.vehicle &&
      !m.pause &&
      life.movers.includes(m) &&
      inTile(m) &&
      this.owns(life, m) &&
      life.visibleMover(m, this.lastLevels, this.lastCrowd) &&
      !life.engaged(m) &&
      !this.keepsStill(m) &&
      !this.inspection?.held(m) &&
      life.canIdle(m),
    now: () => this.peddlerWeather!,
    handOver: (life, from, to) => {
      if ('kind' in from) this.takeOff(life, from);
      this.inspection?.handOver(from, to);
    },
    feel: (life, person, mood) => life.requestEmoji(person, 'person', mood, this.emojiClock),
    shrug: (owner) => {
      for (const { emoji } of this.peddlers.values()) emoji.poke(owner, 'confused');
    },
  });
  /**
   * Where in a tile, in its meters, there is a space so wide for someone to stand: on no track, wall
   * or water, and on no street unless they may be there.
   */
  private openGround(life: TileLife, at: Point, wide = 1.05, street = false): boolean {
    const terrain = this.groundTerrain,
      frame = terrain?.origins.get(life);
    const p = { x: at.x * life.perMeter, y: at.y * life.perMeter };
    if (!terrain || !frame || !inTile(p) || !this.owns(life, p)) return false;
    if (this.works?.fenced(life, at)) return false;
    const side = wide * frame.scale;
    const { x, y } = { x: frame.x + at.x * frame.scale, y: frame.y + at.y * frame.scale };
    const body = [{ x, y, hx: 1, hy: 0, length: side, width: side }];
    const { blocked, water, seasonal, roadAccess } = terrain;
    return (
      ![blocked, water, seasonal].some((index) => index.hits(body)) &&
      (street || !roadAccess.roads.hits(body)) &&
      !nearTracks(life, at)
    );
  }
  /** Takes someone off the map once nobody sees them; true when they are gone. */
  private dismiss(m: Mover): boolean {
    for (const life of [...this.tiles.values(), ...[...this.retired.values()].map((r) => r.life)]) {
      const waits = life.pending.findIndex(({ mover }) => mover === m);
      if (waits >= 0) life.pending.splice(waits, 1);
      if (!life.movers.includes(m)) continue;
      const view = this.viewContext;
      if (!view || !outsideView(life, life.groundBodies(m), view, 0)) return false;
      this.takeOff(life, m);
      return true;
    }
    return ![...this.lifted].some(({ mover }) => mover === m);
  }
  private readonly folklore: FolkloreObserver;
  setFolklore(config: RuntimeFolklore | undefined) {
    this.folklore.setConfig(config);
  }
  visibleFolklore(zoom: number, center: readonly [number, number]) {
    return this.folklore.packet(zoom, center);
  }
  private sampleFolklore(
    weather: Pick<LifeEnv, 'minutes' | 'folkloreDate'> | undefined,
    dt: number,
    pointer?: readonly [number, number],
    cellMeters = 0,
  ) {
    if (!this.folklore.configured) return;
    const sources = [...this.tiles].map(([key, life]) => ({
      key,
      tile: life.tile,
      geo: life.geo,
      perMeter: life.perMeter,
      owns: (p: { x: number; y: number }) => this.owns(life, p),
    }));
    this.folklore.step(
      sources,
      {
        minutes: weather?.minutes,
        calendar: weather?.folkloreDate,
        clock: this.emojiClock,
        dt,
        ...(pointer ? { pointer: { lngLat: pointer, reachM: POINTER.folklore * cellMeters } } : {}),
      },
      (geometry, ghosts) => {
        const bodies: FolkloreBody[] = [],
          pose: Pose = { x: 0, y: 0, hx: 0, hy: 0 };
        const minX = Math.min(...ghosts.map((p) => p.x)),
          maxX = Math.max(...ghosts.map((p) => p.x)),
          minY = Math.min(...ghosts.map((p) => p.y)),
          maxY = Math.max(...ghosts.map((p) => p.y));
        for (const life of this.tiles.values()) {
          const frame = frameBetween(life.tile, geometry.ref.tile),
            scale = frame.scale / geometry.ref.perMeter;
          for (const m of life.movers) {
            if (
              (m.kind !== 'person' && m.kind !== 'vehicle') ||
              !inTile(m) ||
              !this.owns(life, m) ||
              !life.visibleMover(m, this.lastLevels, this.lastCrowd)
            )
              continue;
            const p = life.pose(m, pose),
              x = frame.x / geometry.ref.perMeter + p.x * scale,
              y = frame.y / geometry.ref.perMeter + p.y * scale,
              size = m.vehicle ? VEHICLES[m.vehicle] : undefined;
            const length = size?.length ?? 0.6,
              width = size?.width ?? 0.5,
              reach = Math.max(
                m.kind === 'person' ? 3 : 0,
                Math.hypot(length / 2 + 0.35, width / 2 + 0.35),
              );
            // Filter the posed center, including lane/curve displacement and any body rotation.
            if (x + reach < minX || x - reach > maxX || y + reach < minY || y - reach > maxY)
              continue;
            bodies.push({
              x,
              y,
              hx: p.hx,
              hy: p.hy,
              length,
              width,
              walker: m.kind === 'person',
            });
          }
        }
        return bodies;
      },
    );
  }
  private emergencyConfig?: EmergencyConfig;
  emergencyRouter?: EmergencyRouter;
  emergencyDispatch?: EmergencyDispatch;
  private emergencyRegions?: readonly (readonly [number, number])[];
  private emergencyOwners(): EmergencyOwner[] {
    const owners: EmergencyOwner[] = [],
      seen = new Set<Mover>();
    for (const life of new Set([
      ...this.tiles.values(),
      ...[...this.retired.values()].map((r) => r.life),
    ]))
      for (const mover of [...life.residentMovers(), ...life.pending.map((p) => p.mover)])
        if (mover.emergency && !seen.has(mover)) {
          seen.add(mover);
          owners.push({ life, mover });
        }
    return owners;
  }
  /** Where things move: within `margin` tile units of the view, and `inset` less than 120 m of help. */
  private activityNear(
    life: TileLife,
    bounds: LngLatBounds | undefined,
    margin: number,
    inset = 0,
  ) {
    const ordinary = viewIn(life.tile, bounds, margin);
    if (!this.emergencyDispatch || !this.emergencyRegions?.length) return ordinary;
    const centers = this.emergencyRegions.map((p) => lngLatToTile(life.tile, ...p)),
      radius = 120 * life.perMeter - inset;
    return (x: number, y: number) =>
      ordinary(x, y) || centers.some((p) => Math.hypot(x - p.x, y - p.y) <= radius);
  }
  private releaseEmergency({ life, mover }: EmergencyOwner) {
    this.takeAway(life, mover);
    this.emergencyDispatch?.release(mover);
  }
  private takeAway(life: TileLife, mover: Mover) {
    this.junctions.release(mover);
    this.inspection?.forgetOwner(mover, this.clock);
    life.release(mover);
  }

  configureEmergency(config?: EmergencyConfig, data?: EmergencyData) {
    if (!config && !data && !this.emergencyConfig && !this.emergencyRouter) return;
    this.emergencyConfig = config;
    this.setEmergency(data);
  }
  /** Optional geography changes preserve ordinary populations and static terrain. */
  setEmergency(data?: EmergencyData) {
    const lives = [
      ...this.tiles.values(),
      ...[...this.retired.values()].map((entry) => entry.life),
    ];
    for (const life of lives) {
      for (const mover of [...life.residentMovers()])
        if (mover.emergency) {
          this.junctions.release(mover);
          this.inspection?.forgetOwner(mover, this.clock);
          life.release(mover);
        }
      for (let i = life.pending.length - 1; i >= 0; i--)
        if (life.pending[i]!.mover.emergency) life.pending.splice(i, 1);
    }
    const config = this.emergencyConfig;
    this.emergencyRouter = undefined;
    this.emergencyDispatch = undefined;
    this.emergencyRegions = undefined;
    if (
      config &&
      (config.ambulance?.max || config.police?.max || config.fire?.max) &&
      data &&
      isEmergencyData(data)
    ) {
      const router = new EmergencyRouter(data);
      if (
        router.network.nodes.length &&
        router.network.edges.length &&
        (!config.ambulance?.max ||
          router.network.targets.some((target) => target.kind === 'hospital')) &&
        (!config.police?.max ||
          router.network.targets.some((target) => target.kind === 'police')) &&
        (!config.fire?.max ||
          (router.network.targets.some((target) => target.kind === 'fire') &&
            router.network.targets.some((target) => target.kind === 'building')))
      )
        this.emergencyRouter = router;
    }
    for (const life of lives) life.emergencyRouter = this.emergencyRouter;
    if (config && this.emergencyRouter)
      this.emergencyDispatch = new EmergencyDispatch(config, this.emergencyRouter);
  }
  readonly crossingReservations = new CrossingReservations();
  private crossingCellMeters = 0;
  private retainCrossingClaims() {
    if (this.crossingReservations.empty) return;
    const active = new Set<string>();
    for (const life of this.tiles.values()) {
      if (!life.crossingWaits.records.length) continue;
      for (const owner of life.movers) {
        const wait = owner.crossingWait?.waiting;
        if (wait && this.owns(life, owner)) active.add(wait.owner);
      }
      for (const owner of life.gatherers) {
        const wait = owner.crossingWait?.waiting;
        if (wait && this.owns(life, owner)) active.add(wait.owner);
      }
    }
    this.crossingReservations.retain(active);
  }
  private sourceSerial = 0;
  private readonly nextSourceId = () => ++this.sourceSerial;
  private puffPacket = EMPTY_PUFFS;
  private effectCellMeters = 0;
  private readonly puffSources = new Map<number, number>();
  private readonly actorSources = new Map<VisibleAgent, number>();
  private readonly birdOffset: Point = { x: 0, y: 0 };
  private readonly puffSelector = new PuffSelector();
  /** Reply-owned storage: transferring a frame cannot detach simulation state. */
  get visiblePuffs() {
    return this.puffPacket;
  }
  private readonly umbrellas = new UmbrellaMotion();
  private umbrellaMotionVisible = false;
  private cityLife: Pick<CityLifeConfig, 'schedules'> | undefined;
  setShopSchedule(shops: ShopSchedule | undefined) {
    this.cityLife = shops ? { schedules: { shops } } : undefined;
  }
  private seasons: readonly SimulationSeason[] = [];
  private seasonalConfig: SimulationSeason | undefined;
  private seasonalTerrainKey = '';
  setSeasons(seasons: readonly SimulationSeason[]) {
    if (seasons === this.seasons) return;
    this.seasons = seasons;
    this.seasonsDirty = true;
  }
  private seasonsDirty = false;
  private readonly eventTrimmedStalls = new Set<TileLife>();
  /** Retired tiles retain their carts and reconcile the season when they return. */
  private readonly appliedSeasons = new WeakMap<TileLife, SimulationSeason | null>();
  private readonly stallAnchors = new WeakMap<TileLife, readonly SeasonAnchor[]>();
  private readonly stallBounds = new WeakMap<TileLife, readonly number[]>();
  private readonly stallInputs = new WeakMap<
    TileLife,
    {
      config: SimulationSeason;
      anchors: readonly SeasonAnchor[];
      neighbors: readonly TileLife[];
      quota: number;
    }
  >();

  /** Include buffered geography so neighboring roads and finer owners invalidate admission. */
  private seasonalBounds(life: TileLife): readonly number[] {
    const saved = this.stallBounds.get(life);
    if (saved) return saved;
    let minX = 0,
      minY = 0,
      maxX = EXTENT,
      maxY = EXTENT;
    const add = (x: number, y: number) => {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    };
    for (let i = 0; i < life.geo.coords.length; i += 2)
      add(life.geo.coords[i]!, life.geo.coords[i + 1]!);
    for (const area of life.geo.areas ?? [])
      for (const ring of area.rings) for (const p of ring) add(p.x, p.y);
    let margin = 100;
    for (const width of life.geo.widths) margin = Math.max(margin, width);
    for (const r of physicalSeasonalRecords(life.geo)) {
      const points = r.kind === 'carnival' ? carnivalRing(r) : [r.at];
      for (const p of points) {
        const q = lngLatToTile(life.tile, ...p);
        add(q.x, q.y);
      }
      if (r.kind === 'christmas-tree') margin = Math.max(margin, r.radius_m);
    }
    const padding = margin * life.perMeter,
      scale = EXTENT * 2 ** life.tile.z;
    const bounds = [
      (life.tile.x * EXTENT + minX - padding) / scale,
      (life.tile.y * EXTENT + minY - padding) / scale,
      (life.tile.x * EXTENT + maxX + padding) / scale,
      (life.tile.y * EXTENT + maxY + padding) / scale,
    ];
    this.stallBounds.set(life, bounds);
    return bounds;
  }

  private readonly appliedCrowds = new WeakMap<TileLife, string>();

  private syncSeason(season: string | null | undefined) {
    const config = this.seasons.find(
      (s) =>
        s.id === season && (s.stalls || s.installations?.length || s.visitors || s.congregations),
    );
    const changed = config?.id !== this.seasonalConfig?.id;
    if (!changed && !this.seasonsDirty) {
      this.seasonalConfig = config;
      return;
    }
    const physical = (s: SimulationSeason | undefined) =>
      s?.installations?.some((i) => i.kind === 'christmas-tree' || i.kind === 'carnival');
    const hadPhysical = physical(this.seasonalConfig);
    const seasonalKey = this.physicalSeasonKey(this.tiles.values(), config);
    if (seasonalKey !== this.seasonalTerrainKey) {
      this.groundTerrain = undefined;
      this.eventTileDescriptors = undefined;
    }
    this.seasonalTerrainKey = seasonalKey;
    this.seasonalConfig = config;
    this.seasonsDirty = false;
    const crowdKey =
      config?.visitors || config?.congregations
        ? JSON.stringify([config.visitors, config.congregations])
        : '';
    for (const life of this.tiles.values()) {
      if ((this.appliedCrowds.get(life) ?? '') !== crowdKey) {
        life.clearSeasonalGatherers((owner) => this.inspection?.forgetOwner(owner, this.clock));
        this.appliedCrowds.delete(life);
      }
      const previous = this.appliedSeasons.get(life) ?? null;
      if (previous !== (config ?? null)) {
        const before = previous?.stalls,
          after = config?.stalls;
        if (
          !before ||
          !after ||
          before.radius_m !== after.radius_m ||
          before.per_tile !== after.per_tile ||
          before.near.length !== after.near.length ||
          !before.near.every((kind) => after.near.includes(kind))
        )
          life.clearSeasonalStalls();
        // Equivalent carts keep their scenes, but still recheck terrain and ownership.
        this.stallInputs.delete(life);
      }
      this.appliedSeasons.set(life, config ?? null);
    }
    if (
      !this.groundTerrain &&
      this.tiles.size &&
      (hadPhysical ||
        physical(config) ||
        [...this.tiles.values()].some((life) => life.hasSuppressedActors))
    )
      this.groundGuard();
    let admissionGuard: ReturnType<typeof this.groundGuard> | undefined;
    const guardForAdmission = () =>
      (admissionGuard ??= this.groundGuard(0, undefined, undefined, true));
    if (crowdKey && config) {
      const pending: TileLife[] = [];
      for (const life of this.tiles.values()) {
        if (this.appliedCrowds.get(life) === crowdKey) continue;
        const visitors =
          config.visitors &&
          (life.geo.graves?.length ||
            life.geo.memorialSites?.length ||
            (!life.geo.memorialSites && life.geo.cemeteryAreas?.some((area) => !area.hasBurials)));
        const congregations =
          config.congregations &&
          life.geo.placeLandmarks?.some(([, id]) => config.congregations!.landmarks.includes(id));
        if (visitors || congregations) pending.push(life);
        else this.appliedCrowds.set(life, crowdKey);
      }
      if (pending.length) {
        const guard = guardForAdmission();
        for (const life of pending) {
          life.admitSeasonalGatherers(
            config,
            (owner, before) => this.owns(life, owner) && guard(life, owner, before),
            (owner) => guard.remove(owner),
          );
          this.appliedCrowds.set(life, crowdKey);
        }
      }
    }
    if (!config?.stalls) return;
    const lives = [...this.tiles.values()];
    const anchors = lives.flatMap((life) => {
      let found = this.stallAnchors.get(life);
      if (!found) {
        found = collectSeasonAnchors([{ tile: life.tile, life: life.geo }]);
        this.stallAnchors.set(life, found);
      }
      return found;
    });
    const changedTiles = lives.flatMap((life) => {
      const nearby = anchors.filter((a) => {
        if (
          a.kind === 'market'
            ? !seasonMarkets(config.stalls!.near)
            : !config.stalls!.near.includes(a.kind)
        )
          return false;
        const reach = (config.stalls!.radius_m + (a.radius_m ?? 0)) * life.perMeter;
        const p = lngLatToTile(life.tile, ...a.at);
        return p.x >= -reach && p.y >= -reach && p.x <= EXTENT + reach && p.y <= EXTENT + reach;
      });
      const bounds = this.seasonalBounds(life);
      const neighbors = lives.filter((other) => {
        const b = this.seasonalBounds(other);
        return (
          b[0]! <= bounds[2]! && b[2]! >= bounds[0]! && b[1]! <= bounds[3]! && b[3]! >= bounds[1]!
        );
      });
      const previous = this.stallInputs.get(life);
      const quota = Math.max(0, MAX_TILE_AGENTS - life.population);
      this.stallInputs.set(life, { config, anchors: nearby, neighbors, quota });
      if (
        previous?.config === config &&
        previous.quota === quota &&
        nearby.length === previous.anchors.length &&
        nearby.every((a) => previous.anchors.includes(a)) &&
        neighbors.length === previous.neighbors.length &&
        neighbors.every((n) => previous.neighbors.includes(n))
      )
        return [];
      if (!nearby.length && !life.seasonalStalls.length) return [];
      return [{ life, anchors: nearby }];
    });
    if (!changedTiles.length) return;
    const guard = guardForAdmission();
    for (const { life, anchors } of changedTiles) {
      const near = seasonProximity(
        life.tile,
        anchors,
        config.stalls.near,
        config.stalls.radius_m,
        seasonMarkets(config.stalls.near),
      );
      for (let i = life.seasonalStalls.length - 1; i >= 0; i--) {
        const stall = life.seasonalStalls[i]!;
        if (
          this.owns(life, stall) &&
          near(stall.x, stall.y) &&
          life.canIdle(stall) &&
          guard(life, stall)
        )
          continue;
        guard.remove(stall);
        life.scenes.removeStall(stall);
        life.seasonalStalls.splice(i, 1);
      }
      life.clearSeasonalStalls(
        Math.min(config.stalls.per_tile, Math.max(0, MAX_TILE_AGENTS - life.population)),
      );
      life.admitSeasonalStalls(
        config.stalls,
        anchors,
        (owner, before) => this.owns(life, owner) && guard(life, owner, before),
      );
    }
  }
  /** Called on season/tile changes or preparation, never by ordinary terrain-key reads. */
  private physicalSeasonKey(lives: Iterable<TileLife>, config: SimulationSeason | undefined) {
    if (!config?.installations?.length) return '';
    const records: string[] = [];
    const found = new Set<string>();
    for (const life of lives)
      for (const record of physicalSeasonalRecords(life.geo)) {
        if (
          found.has(record.id) ||
          (record.kind !== 'christmas-tree' &&
            (record.kind !== 'carnival' || record.style === 'midway')) ||
          !admitsInstallation(record, config)
        )
          continue;
        found.add(record.id);
        records.push(
          JSON.stringify([
            record.id,
            record.season,
            record.installation,
            record.anchor,
            record.kind,
            record.at,
            record.kind === 'carnival'
              ? [record.style, record.size_m, record.angle_deg]
              : record.radius_m,
          ]),
        );
      }
    return records.length ? JSON.stringify(records.sort()) : '';
  }
  private terrainKey(keys: readonly string[], seasonalKey = this.seasonalTerrainKey) {
    return keys.join('|') + (seasonalKey ? `|installations:${seasonalKey}` : '');
  }
  readonly inspection?: LifeInspection;
  preparationEpoch = 0;
  hasBootstrapped() {
    return this.bootstrapped;
  }
  updateView(view: LifeViewContext) {
    this.viewContext = view;
  }
  *prepareTile(entry: LifeTile): Generator<void, TileLife, void> {
    const life = yield* new TileLife(
      entry.tile,
      entry.life,
      hashString(entry.key),
      this.traffic,
      true,
      this.momentOptions,
      'world',
      this.emojiOptions,
      this.stallRows,
    ).prepare();
    if (this.emergencyRouter) life.emergencyRouter = this.emergencyRouter;
    if (this.profiler) {
      this.profiler.registerPopulation(entry.key, life.movers);
      (this.preparedRegistered ??= new WeakSet()).add(life);
    }
    yield* this.lots.prepare(life);
    return life;
  }
  resident(key: string): TileLife | undefined {
    const saved = this.retired.get(key);
    return (
      this.tiles.get(key) ??
      (saved && this.clock - saved.at < RETIRE.seconds ? saved.life : undefined)
    );
  }
  active(key: string): TileLife | undefined {
    return this.tiles.get(key);
  }
  preparedExpired(key: string, life: TileLife) {
    return this.history.has(life) && this.resident(key) !== life;
  }
  activeEntries(): LifeTile[] {
    return [...this.tiles].map(([key, life]) => ({ key, tile: life.tile, life: life.geo }));
  }
  private viewContext?: LifeViewContext;
  private bootstrapped = false;
  private previouslyVisible = new WeakSet<Mover>();
  private birthCursor = 0;
  private birthCredit = 0;
  private readonly junctions = new JunctionTable();
  private readonly reciprocalBlockers = new WeakMap<Mover, { other: Mover; at: number }>();
  private readonly passingActors = new WeakMap<Mover, Mover>();
  private readonly failedYield = new WeakMap<Mover, number>();
  private readonly yieldingActors = new WeakMap<
    Mover,
    {
      priority: Mover;
      tile: TileId;
      x: number;
      y: number;
      clearance: number;
      anchor: readonly Body[];
      travelled: number;
      route?: readonly { x: number; y: number }[];
    }
  >();
  private readonly junctionTraffic = new JunctionTraffic();
  private crossingGeometryVersion = 0;
  private preparedCrossingVersion = -1;
  private readonly dirtyCrossingConsumers = new Set<TileLife>();

  private roadCache = new WorldRoadCache();
  private readonly metricTerrain = new WeakMap<
    TileLife,
    {
      origin: string;
      laneBounds: readonly [number, number, number, number];
      blocked: Polygon[];
      hardBlocked: Polygon[];
      vehicleBlocked: Polygon[];
      water: Polygon[];
      trees: Polygon[];
    }
  >();
  private readonly laneReaders = new WeakMap<
    TileLife,
    {
      ref: TileLife | undefined;
      origin: string;
      sources: TileLife[];
      seasonal: string;
      parking: string;
      closure: PolygonIndex | undefined;
      reader: LaneTerrain;
    }
  >();
  /** Weak ownership releases evicted agents. A stored body never aliases the next trial. */
  private groundBuffers = new WeakMap<object, { live: Body[]; trial: Body[] }>();
  private readonly groundPrevious: Body[] = [];
  private readonly groundSample: Body[] = [];
  private railTopology?: {
    key: string;
    routes: { life: TileLife; line: number; id: number; ends: string[] }[][];
  };
  private groundTerrain?: GroundTerrain;
  private eventTileDescriptors?: {
    terrain: GroundTerrain;
    tiles: { life: TileLife; x: number; y: number; endX: number; endY: number; units: number }[];
  };
  private preparedTerrain = new WeakMap<TileLife, GroundTerrain>();
  private preparedSettled = new WeakSet<TileLife>();
  private preparationTouched = new WeakSet<TileLife>();
  private seamWait = new WeakMap<Mover, { key: string; at: number }>();
  private rejectedSeams = new WeakMap<
    Mover,
    { key: string; seconds: number; at: number; queued: boolean; final?: boolean }
  >();
  private readonly queuedSeams = new Map<Mover, TileLife>();
  /** Those whom a wall kept from crossing into the next tile for too long (`SQUEEZE`). */
  private readonly seamSqueezes = new WeakSet<object>();
  /** Whether a vehicle has to stop for a junction that it comes to within `distance`. */
  private waitsBefore(m: Mover, distance: number): boolean {
    for (const { inside, movement } of this.junctions.holds(m))
      if (
        !inside &&
        movement.ahead >= 0 &&
        movement.ahead < distance &&
        !this.junctions.canEnter(m, movement.key)
      )
        return true;
    return false;
  }
  private seamRejectionKey(source: TileLife, m: Pick<Mover, 'line' | 'dir'>, target?: TileLife) {
    return `${source.tile.z}/${source.tile.x}/${source.tile.y}/${m.line}/${m.dir}/${target?.tile.z}/${target?.tile.x}/${target?.tile.y}`;
  }
  private clearSeamRecovery(m: Mover) {
    this.rejectedSeams.delete(m);
    this.queuedSeams.delete(m);
  }
  private preparedRegistered?: WeakSet<TileLife>;
  private readonly idleSample: Body[] = [];

  private canIdle(life: TileLife, owner: GroundAgent, minimum = 0): boolean {
    // Eviction releases cached origins immediately; rebuild before using surviving visitors.
    if (!this.groundTerrain) this.groundGuard();
    const terrain = this.groundTerrain!;
    const o = terrain.origins.get(life);
    if (!o) return life.roadTerrain.access.allows(life.groundBodies(owner, minimum), false);
    const bodies = life.groundBodies(owner, minimum, this.idleSample);
    for (const b of bodies) {
      b.x = o.x + b.x * o.scale;
      b.y = o.y + b.y * o.scale;
      b.length *= o.scale;
      b.width *= o.scale;
    }
    return terrain.roadAccess.allows(bodies, false) && !terrain.seasonal.hits(bodies);
  }
  private arrivals = new Map<string, { rng: () => number; left: number; occupied: boolean }>();
  readonly tiles = new Map<string, TileLife>();
  private readonly retired = new Map<string, { life: TileLife; at: number }>();
  private readonly history = new WeakMap<TileLife, LifeHistory>();
  private covers = new Map<TileLife, readonly TileId[]>();
  private mixedZoom = false;
  private traffic: ResolvedTraffic;
  private readonly scenes = new Map<string, ProcessionScene | GroundProcessionScene>();
  /** Seconds simulated, for played processions. */
  private clock = 0;
  private emojiClock = 0;
  private played:
    | {
        id: string;
        start: number;
        elapsed: number;
        timing?: EventTiming;
        time?: { progress: number; value: EventTime };
      }
    | undefined;
  private suspendedLiveOwners?: {
    id: string;
    occurrence?: string;
    owners: Map<string, object>;
    adoption?: {
      scene: GroundProcessionScene;
      state: ReturnType<GroundProcessionScene['saveAdoption']>;
    };
  };
  private eventAgents: VisibleAgent[] = [];
  private eventReservations?: {
    terrain: GroundTerrain;
    scope: string;
    scene: GroundProcessionScene;
    actors: { token: object; body: Body; owner: TileLife }[];
    spans: { token: object; body: Body }[];
  };
  private eventOwners = new Map<string, object>();
  private eventGrounds = groundsForRoutes([]);
  /** The city's events, whose streets its own crews leave alone. */
  eventRoutes: readonly ProcessionRoute[] = [];
  /** Event cheer exchange ids by event kind, from the dialogue catalog. */
  private cheers?: ReturnType<typeof eventCheers>;
  private trafficClosureCache?: {
    scene: GroundProcessionScene | ProcessionScene;
    terrain: GroundTerrain;
    index: PolygonIndex | undefined;
  };
  private readonly reconciledActors = new WeakMap<
    TileLife,
    {
      terrain: GroundTerrain;
      closure?: PolygonIndex;
      movers: number;
      parked: number;
      stalls: number;
      gatherers: number;
    }
  >();
  private live: { id: string; progress: number; occurrence?: string } | undefined;
  /** Who is out and how hard it rains, as last drawn (`visible`): the flocks react to them. */
  private lastLevels: Activity | undefined;
  private lastCrowd = 1;
  private thinned?: { of: Activity; crowd: number; levels: Activity };
  /**
   * Who is out for whoever moves: at a lower quality only those who are drawn, or a car would stop
   * for someone nobody sees.
   */
  private get outLevels(): Activity | undefined {
    const of = this.lastLevels,
      crowd = this.lastCrowd;
    if (!of || crowd >= 1) return of;
    if (this.thinned?.of !== of || this.thinned.crowd !== crowd)
      this.thinned = {
        of,
        crowd,
        // Trains are few, and drawn at any quality.
        levels: {
          ...of,
          drawn: (owner) =>
            (owner as Partial<Mover>).train ? 1 : (this.inspection?.crowd(owner, crowd) ?? crowd),
        },
      };
    return this.thinned.levels;
  }
  /** Who was out on each tile, and what of them showed, when it was last looked at. */
  private wasOut = new WeakMap<TileLife, { levels: Activity; shown: number }>();
  /**
   * More are to be seen than the last time: the hour changed, the quality went up, or the map was
   * zoomed in to where they show. Whoever isn't seen stands still while others go through, so one who
   * would show up on top of a vehicle, or a vehicle on top of somebody, leaves the map instead.
   */
  private comeOut(zoom: number) {
    const levels = this.outLevels;
    if (!levels) return;
    let shown = 0;
    COMING_OUT.forEach((kind, i) => {
      if (bandVisibility(LIFE_ZOOM[kind], zoom) >= 1) shown |= 1 << i;
    });
    const fresh: { life: TileLife; m: Mover }[] = [];
    for (const life of this.tiles.values()) {
      const was = this.wasOut.get(life);
      this.wasOut.set(life, { levels, shown });
      if (!was || !shown || (was.levels === levels && was.shown === shown)) continue;
      for (const m of life.movers) {
        const kind = 1 << COMING_OUT.indexOf(m.kind);
        if (
          shown & kind &&
          isOut(m, levels) &&
          !(was.shown & kind && isOut(m, was.levels)) &&
          this.owns(life, m) &&
          // Whoever is about to get on or off is right beside one, and knows what to do.
          life.scenes.transferable(m) &&
          !this.inspection?.held(m) &&
          !this.inspection?.follows(m)
        )
          fresh.push({ life, m });
      }
    }
    if (!fresh.length) return;
    const waiting = new Set(fresh.map(({ m }) => m));
    for (const { life, m } of fresh) {
      waiting.delete(m);
      if (this.onTop(life, m, levels, waiting)) this.takeAway(life, m);
    }
  }
  /**
   * Whether `m` stands on a vehicle that is out, or as a vehicle on whoever else is on wheels or on
   * foot, but for those in `without`: also on the next tile.
   */
  private onTop(life: TileLife, m: Mover, levels: Activity, without: ReadonlySet<Mover>): boolean {
    const [body] = life.groundBodies(m);
    if (!body) return false;
    for (const next of this.tiles.values()) {
      const { x, y, scale } = frameBetween(life.tile, next.tile),
        at = { x: x + m.x * scale, y: y + m.y * scale },
        reach = RIM.near * next.perMeter;
      if (at.x < -reach || at.y < -reach || at.x > EXTENT + reach || at.y > EXTENT + reach)
        continue;
      const there =
        next === life
          ? body
          : {
              ...body,
              x: (x + body.x * life.perMeter * scale) / next.perMeter,
              y: (y + body.y * life.perMeter * scale) / next.perMeter,
            };
      for (const o of next.movers)
        if (
          o !== m &&
          (o.kind === 'vehicle' || (m.kind === 'vehicle' && isWalker(o.kind))) &&
          Math.abs(o.x - at.x) < reach &&
          Math.abs(o.y - at.y) < reach &&
          isOut(o, levels) &&
          !without.has(o) &&
          this.owns(next, o) &&
          !next.scenes.hidden(o) &&
          next.groundBodies(o).some((b) => bodiesOverlap(there, b))
        )
          return true;
    }
    return false;
  }
  private lastRain = 0;
  private river = 0;
  readonly emojiMemory = new EmojiMemory();
  private routeCalls?: RouteCalls;
  /** Where the city's jeepneys and buses go, for their drivers to call out. */
  setRoutes(routes: RuntimeRoutes | undefined) {
    this.routeCalls = routes && new RouteCalls(routes);
  }
  private stallRows: readonly StallRow[] = [];
  /** Which streets are lined with stalls; before the tiles come, which get theirs as they are made. */
  setStallRows(rows: readonly StallRow[] = []) {
    this.stallRows = rows;
  }
  private get emojiOptions(): TileEmojiOptions {
    return {
      memory: this.emojiMemory,
      enabled: this.emojiObserver,
      routes: () => this.routeCalls,
    };
  }
  private emojiView?: LifeEnv['emojiView'];
  setEmojiView(view: Parameters<LifeWorld['visible']>) {
    this.emojiView = {
      levels: typeof view[1] === 'number' ? activityLevels(view[1]) : view[1],
      crowd: view[5] ?? 1,
      bounds: view[4],
    };
  }

  /** `traffic`: the city's vehicle mix (its pack's `traffic`), over the default. */
  constructor(
    traffic?: TrafficMix,
    private readonly profiler?: FrameProfiler,
    private readonly momentOptions?: MomentOptions,
    itemInspection = false,
    private readonly emojiObserver = true,
    folklore = true,
  ) {
    this.folklore = new FolkloreObserver(folklore);
    this.traffic = resolveTraffic(traffic);
    if (itemInspection) this.inspection = new LifeInspection();
    this.momentOptions = { ...momentOptions, memory: new DialogueMemory() };
  }

  /** Change the vehicle mix: every tile's agents spawn again with it. */
  setTraffic(traffic?: TrafficMix) {
    this.traffic = resolveTraffic(traffic);
    this.clearTiles();
  }

  /** Explicit reset; an empty view sync instead retains frozen agents briefly. */
  clearTiles() {
    this.works?.clear();
    this.clearWorksCues();
    this.narrows.clear();
    this.greeting?.clear();
    this.repair.clear();
    this.fire.clear();
    this.branches.clear();
    this.rescue.clear();
    this.stalled.clear();
    this.enforcers.clear();
    this.crash?.clear();
    this.service.clear();
    this.eventTaps?.clear();
    this.eventTaps = undefined;
    this.signalTaps = undefined;
    this.fogMoods = new FogMoods();
    this.barkUntil = undefined;
    this.called.clear();
    this.lots.clear();
    this.petting.clear();
    this.still.clear();
    this.dazzle = undefined;
    this.lifted.clear();
    this.holdReceipt = undefined;
    this.tapSources?.clear();
    this.tapReceipts = undefined;
    this.peddlerGeneration++;
    for (const population of this.peddlers.values()) population.clear();
    this.peddlers.clear();
    this.peddlerWeather = undefined;
    this.buyers.clear();
    this.outings.clear();
    this.newcomers.clear();
    this.folklore.clear();
    this.emergencyDispatch?.clear();
    this.emergencyRegions = undefined;
    this.releaseEventActors(false, true);
    for (const tile of this.tiles.values()) tile.disposeEmoji();
    for (const { life } of this.retired.values()) life.disposeEmoji();
    this.emojiMemory.reset();
    this.emojiView = undefined;
    this.puffPacket = EMPTY_PUFFS;
    this.puffSources.clear();
    this.actorSources.clear();
    this.puffSelector.clear();
    this.seasonalConfig = undefined;
    this.seasonalTerrainKey = '';
    this.seasonsDirty = false;
    this.inspection?.clear();
    this.momentOptions?.memory?.clear();
    this.preparationEpoch++;
    this.preparedTerrain = new WeakMap();
    this.preparedSettled = new WeakSet();
    this.preparationTouched = new WeakSet();
    this.seamWait = new WeakMap();
    this.rejectedSeams = new WeakMap();
    this.queuedSeams.clear();
    this.preparedRegistered = undefined;
    this.profiler?.clearContinuity();
    for (const tile of this.tiles.values()) tile.momentHost.clear();
    for (const { life } of this.retired.values()) life.momentHost.clear();
    this.tiles.clear();
    this.crossingGeometryVersion++;
    this.retired.clear();
    this.covers.clear();
    this.mixedZoom = false;
    this.junctions.clear();
    this.dirtyCrossingConsumers.clear();
    this.crossingReservations.clear();
    this.arrivals.clear();
    this.groundTerrain = undefined;
    this.eventTileDescriptors = undefined;
    this.groundBuffers = new WeakMap();
    this.roadCache = new WorldRoadCache();
    this.railTopology = undefined;
    this.viewContext = undefined;
    this.bootstrapped = false;
    this.previouslyVisible = new WeakSet();
    this.birthCursor = this.birthCredit = 0;
  }

  private pruneRetired(cap = true) {
    for (const [key, entry] of this.retired)
      if (this.clock - entry.at >= RETIRE.seconds) {
        entry.life.momentHost.clear();
        for (const owner of [...entry.life.movers, ...entry.life.gatherers])
          entry.life.crossingWaits.release(owner);
        entry.life.disposeEmoji();
        if (this.emergencyDispatch)
          for (const mover of [...entry.life.residentMovers()])
            if (mover.emergency) this.releaseEmergency({ life: entry.life, mover });
        this.retired.delete(key);
      }
    if (cap)
      while (this.retired.size > RETIRE.max) {
        const key = this.retired.keys().next().value!;
        const life = this.retired.get(key)!.life;
        life.momentHost.clear();
        for (const owner of [...life.movers, ...life.gatherers]) life.crossingWaits.release(owner);
        life.disposeEmoji();
        if (this.emergencyDispatch)
          for (const mover of [...life.residentMovers()])
            if (mover.emergency) this.releaseEmergency({ life, mover });
        this.retired.delete(key);
      }
  }

  /** Whether a tile's agents are drawn there, where a finer one covers part of it. */
  owns(life: TileLife, p: { x: number; y: number }) {
    // Uniform-zoom steady state has no covered footprints.
    return !this.mixedZoom || !masked(life.tile, p, this.covers.get(life));
  }

  /** Where a street that leaves its tile goes on in the next. */
  private streetBeyond(source: TileLife, code: number) {
    const { starts, coords, lineIds } = source.geo,
      line = code >> 1,
      end = code & 1 ? starts[line]! : starts[line + 1]! - 1;
    const [hx, hy] = source.endHeading(code ^ 1, end);
    for (const life of this.tiles.values()) {
      if (life === source || life.tile.z !== source.tile.z) continue;
      const f = frameBetween(source.tile, life.tile),
        at = { x: f.x + coords[end * 2]! * f.scale, y: f.y + coords[end * 2 + 1]! * f.scale };
      if (!inTile(at)) continue;
      const on = life.streetAt(at.x, at.y, -hx, -hy, lineIds?.[line]);
      return on === undefined ? undefined : { life, code: on };
    }
    return undefined;
  }

  /** Revive frozen tiles, then reconcile only regions whose zoom ownership changed. */
  sync(
    tiles: readonly LifeTile[],
    focus?: readonly [number, number],
    view?: LifeViewContext,
    prepared?: ReadonlyMap<string, TileLife>,
    bootstrap = false,
  ) {
    if (!tiles.length) this.folklore.clear(true);
    if (view) this.viewContext = view;
    const gradual = !!this.viewContext && this.bootstrapped && !bootstrap;
    const start = this.profiler?.time();
    try {
      this.pruneRetired(false);
      const previous = new Set(this.tiles.values());
      const oldCovers = this.covers;
      const before: LifeDonor[] = [...this.tiles].map(([key, life]) => ({
        key,
        life,
        movers: [...life.movers],
        masks: [...(oldCovers.get(life) ?? []), ...(this.history.get(life)?.ceded ?? [])],
      }));
      for (const [key, { life }] of this.retired)
        before.push({
          key,
          life,
          movers: [...life.movers],
          masks: [...(this.history.get(life)?.ceded ?? [])],
        });
      const keep = new Set<string>();
      const added = new Set<TileLife>();
      let changed = false;
      const spawnStart = this.profiler?.time();
      for (const { key, tile, life } of tiles) {
        keep.add(key);
        if (!this.tiles.has(key)) {
          const saved = this.retired.get(key);
          const fresh =
            saved?.life ??
            prepared?.get(key) ??
            new TileLife(
              tile,
              life,
              hashString(key),
              this.traffic,
              false,
              this.momentOptions,
              'world',
              this.emojiOptions,
              this.stallRows,
            );
          this.retired.delete(key);
          if (this.emergencyRouter) fresh.emergencyRouter = this.emergencyRouter;
          fresh.crossingWaits.registry = this.crossingReservations;
          fresh.crossingWaits.shared = true;
          this.signalTaps?.adopt(fresh, this.clock);
          this.tiles.set(key, fresh);
          if (!saved) this.lots.adopt(fresh);
          fresh.cameIn = fresh.elapsed;
          if (saved)
            for (const m of fresh.movers)
              if (this.rejectedSeams.get(m)?.queued) this.queuedSeams.set(m, fresh);
          this.reconciledActors.delete(fresh);
          if (!saved) {
            if (!this.preparedRegistered?.has(fresh))
              this.profiler?.registerPopulation(key, fresh.movers);
            added.add(fresh);
            this.history.set(fresh, { ceded: [], quotas: {} });
          } else this.profiler?.countContinuity('revivals', fresh.movers.length);
          changed = true;
        }
      }
      if (added.size && spawnStart !== undefined)
        this.profiler!.add('spawn', this.profiler!.time() - spawnStart);
      for (const key of this.tiles.keys())
        if (!keep.has(key)) {
          const life = this.tiles.get(key)!;
          this.roadCache.forget(life);
          life.effects.pause(this.clock);
          life.freezeEmoji();
          life.clearSeasonalGatherers((owner) => this.inspection?.forgetOwner(owner, this.clock));
          this.appliedCrowds.delete(life);
          this.retired.set(key, { life, at: this.clock });
          this.tiles.delete(key);
          for (const [m, owner] of this.queuedSeams) if (owner === life) this.queuedSeams.delete(m);
          changed = true;
        }
      if (changed) {
        this.crossingGeometryVersion++;
        this.releaseEventActors(false, true);
        this.seasonsDirty = true;
        this.seasonalTerrainKey = this.physicalSeasonKey(this.tiles.values(), this.seasonalConfig);
        this.groundTerrain = undefined;
        this.eventTileDescriptors = undefined;
        for (const life of prepared?.values() ?? []) {
          const terrain = this.preparedTerrain.get(life);
          if (terrain?.key === this.terrainKey([...this.tiles.keys()]))
            this.groundTerrain = terrain;
          this.preparedTerrain.delete(life);
        }
        this.railTopology = undefined;
        this.covers = new Map();
        const live = [...this.tiles.values()];
        for (const life of live) life.deadEnds.connect((code) => this.streetBeyond(life, code));
        this.mixedZoom = live.some((life) => life.tile.z !== live[0]!.tile.z);
        for (const life of live) {
          const finer = live.filter(
            (other) => other.tile.z > life.tile.z && overlaps(life.tile, other.tile),
          );
          if (finer.length) {
            const masks: TileId[] = [];
            for (const other of finer) cede(masks, other.tile, life.tile);
            this.covers.set(life, masks);
          }
        }
      }
      if (changed && this.groundTerrain) this.revalidateTerrain();
      let activationGuard: WorldGroundGuard | undefined;
      if (added.size) {
        const guard = this.groundGuard(0, added);
        if ([...added].every((life) => this.preparedSettled.has(life))) activationGuard = guard;
        const settleStart = this.profiler?.time();
        for (const tile of added)
          if (!this.preparedSettled.has(tile))
            tile.settleGround((owner, before) => guard(tile, owner, before));
        for (const tile of added)
          if (!this.preparedSettled.has(tile))
            tile.settleAnimals((owner, before) => guard(tile, owner, before));
        if (
          [...added].some((tile) => !this.preparedSettled.has(tile) && tile.geo.commerce?.length)
        ) {
          const commerceGuard = this.groundGuard();
          for (const tile of added)
            tile.admitCommerce((owner, before) => commerceGuard(tile, owner, before));
        }
        if (settleStart !== undefined)
          this.profiler!.add('settle', this.profiler!.time() - settleStart);
        for (const life of added) {
          const quotas = this.history.get(life)!.quotas;
          for (const m of life.residentMovers())
            if (inTile(m)) quotas[m.kind] = (quotas[m.kind] ?? 0) + 1;
          if (!gradual) this.profiler?.countContinuity('births', life.movers.length);
          if (gradual)
            for (const m of [...life.movers]) {
              if (
                !['vehicle', 'boat', 'person', 'train'].includes(m.kind) ||
                !life.scenes.transferable(m)
              )
                continue;
              life.pending.push({ mover: m, at: life.elapsed });
              life.release(m);
            }
          if (this.preparedSettled.has(life)) {
            // Prepared ordinary travelers are checked on birth; local actors and bootstrap
            // residents must fit the occupancy at this actual frame boundary.
            for (let i = life.movers.length - 1; i >= 0; i--) {
              const m = life.movers[i]!;
              if ((m.kind === 'vehicle' || isWalker(m.kind)) && !guard(life, m))
                life.movers.splice(i, 1);
            }
            for (let i = life.gatherers.length - 1; i >= 0; i--)
              if (!guard(life, life.gatherers[i]!)) life.gatherers.splice(i, 1);
          }
          // Only those still here once the checks above are done may be indoors.
          if (!gradual) life.scenes.settleIndoors(life.movers);
        }
      }
      if (changed && this.narrows.size) {
        if (!this.groundTerrain) this.groundGuard();
        this.narrows.attach(
          this.narrowWorld(true, (life, m) => {
            activationGuard?.remove(m);
            this.dropVehicle(life, m);
          }),
          (life) => !previous.has(life),
        );
      }
      if (changed) {
        const destinations = [...this.tiles.values()].sort(
          (a, b) =>
            b.tile.z - a.tile.z ||
            `${a.tile.z}/${a.tile.x}/${a.tile.y}`.localeCompare(
              `${b.tile.z}/${b.tile.x}/${b.tile.y}`,
            ),
        );
        const transferred = new Set<Mover>();
        let guard = activationGuard;
        for (const target of destinations) {
          const donors = before.filter(
            (d) => d.life.tile.z !== target.tile.z && overlaps(d.life.tile, target.tile),
          );
          const was = oldCovers.get(target);
          if (!donors.length || (previous.has(target) && !was?.length)) continue;
          const gained = (p: { x: number; y: number }) =>
            inTile(p) &&
            this.owns(target, p) &&
            (!previous.has(target) || masked(target.tile, p, was));
          guard ??= this.groundGuard();
          this.carry(target, donors, gained, transferred, guard, focus);
        }
        // Cede geographic territory, not just successfully snapped individual movers.
        for (const donor of before) {
          const history = this.history.get(donor.life)!;
          for (const target of destinations) {
            if (
              target === donor.life ||
              target.tile.z === donor.life.tile.z ||
              !overlaps(target.tile, donor.life.tile)
            )
              continue;
            for (const footprint of ownedFootprints(target.tile, this.covers.get(target)))
              cede(history.ceded, footprint, donor.life.tile);
          }
        }
        // Live owners reclaim their uncovered territory; retired owners retain their tombstones.
        for (const life of this.tiles.values())
          this.history.get(life)!.ceded = [...(this.covers.get(life) ?? [])];
        // Revivals need the same immediately available cell guard as fresh settlement.
        if (this.tiles.size && !this.groundTerrain) this.groundGuard();
      }
      for (const life of this.tiles.values())
        for (const m of life.movers) if (!this.owns(life, m)) this.junctions.release(m);
      this.junctions.begin(new Set(this.tiles.values()));
      this.pruneRetired();
      this.retainCrossingClaims();
      if (tiles.length) this.bootstrapped = true;
    } finally {
      if (start !== undefined) this.profiler!.add('sync', this.profiler!.time() - start);
    }
  }

  private carry(
    target: TileLife,
    donors: readonly LifeDonor[],
    gained: (p: { x: number; y: number }) => boolean,
    transferred: Set<Mover>,
    guard: ReturnType<LifeWorld['groundGuard']>,
    focus?: readonly [number, number],
  ) {
    const center = focus
      ? lngLatToTile(target.tile, focus[0], focus[1])
      : { x: EXTENT / 2, y: EXTENT / 2 };
    const membership = new Map(donors.map((donor) => [donor.life, new Set(donor.life.movers)]));
    for (const kind of ['vehicle', 'boat', 'train', 'person'] as const) {
      const quota = this.history.get(target)!.quotas[kind] ?? 0;
      let count =
        target.movers.filter((m) => m.kind === kind && inTile(m)).length +
        target.pending.filter((p) => p.mover.kind === kind && inTile(p.mover)).length;
      const limit = Math.max(quota, count);
      const candidates = donors
        .flatMap((d) => {
          const f = frameBetween(d.life.tile, target.tile);
          return d.movers.flatMap((m, index) => {
            if (
              transferred.has(m) ||
              m.kind !== kind ||
              !inTile(m) ||
              masked(d.life.tile, m, d.masks)
            )
              return [];
            const x = f.x + m.x * f.scale,
              y = f.y + m.y * f.scale;
            if (gained({ x, y }) && !d.life.scenes.transferable(m)) {
              this.profiler?.countContinuity('attempts');
              this.profiler?.countContinuity('localScene');
              return [];
            }
            return gained({ x, y })
              ? [{ ...d, m, index, x, y, distance: (x - center.x) ** 2 + (y - center.y) ** 2 }]
              : [];
          });
        })
        .sort(
          (a, b) =>
            Number(onDuty(b.m)) - Number(onDuty(a.m)) ||
            a.m.rank - b.m.rank ||
            a.distance - b.distance ||
            a.key.localeCompare(b.key) ||
            a.index - b.index,
        );
      const consumed = new Set<PendingSeed>();
      const pendingPool = new Set(
        target.pending.filter(
          (p) => !p.mover.emergency && p.mover.kind === kind && gained(p.mover),
        ),
      );
      const replacements = new Set(
        target.movers.filter(
          (m) =>
            m.kind === kind &&
            !onDuty(m) &&
            gained(m) &&
            !transferred.has(m) &&
            !(this.viewContext && this.previouslyVisible.has(m)) &&
            target.scenes.transferable(m),
        ),
      );
      for (const c of candidates) {
        if (!membership.get(c.life)!.has(c.m)) continue;
        this.profiler?.countContinuity('attempts');
        let replace: Mover | undefined;
        const pending = onDuty(c.m)
          ? undefined
          : nearestReplacement(pendingPool, c, (seed) => seed.mover);
        if (
          !pending &&
          ((onDuty(c.m) ? target.population >= MAX_TILE_AGENTS : count >= limit) ||
            kind === 'train')
        ) {
          replace = nearestReplacement(replacements, c, (m) => m);
          if (!replace && kind !== 'train') {
            this.profiler?.countContinuity('capQuota');
            continue;
          }
        }
        const accepted = target.adoptFrom(
          c.m,
          c.life,
          {
            replace,
            crossingClock: this.clock,
            crossingMinimum: this.crossingCellMeters,
            snapM: kind === 'train' ? TRAIN.handover : ADOPT.snap,
            reject: this.profiler && ((reason) => this.profiler!.countContinuity(reason)),
          },
          (preview) =>
            gained(preview) &&
            (kind !== 'person' || walkingTransfer(target, c.life, c.m, preview)) &&
            (kind !== 'boat' ||
              c.m.boatShift === undefined ||
              this.boatTransfer(target, preview, c.m, c.life)) &&
            ((kind !== 'vehicle' && kind !== 'person') ||
              guard(
                target,
                preview,
                kind === 'person' ? walkingBefore(target, c.life, c.m, preview) : undefined,
                replace,
                false,
                c.m,
                this.profiler && ((reason) => this.profiler!.countContinuity(reason)),
              )),
        );
        if (!accepted) continue;
        membership.get(c.life)!.delete(c.m);
        if (pending) {
          pendingPool.delete(pending);
          consumed.add(pending);
        }
        if (replace) replacements.delete(replace);
        this.profiler?.countContinuity('transfers');
        this.junctions.rebind(
          c.m,
          target,
          [...this.tiles].find(([, life]) => life === target)![0],
          c.life,
        );
        if (this.junctions.movement(c.m)) this.dirtyCrossingConsumers.add(target);
        if (replace) {
          this.junctions.release(replace);
          guard.remove(replace);
        }
        guard.remove(c.m);
        if (kind === 'vehicle' || kind === 'person') guard(target, c.m);
        if (!replace && !pending) count++;
        transferred.add(c.m);
      }
      if (consumed.size) {
        let kept = 0;
        for (const seed of target.pending) if (!consumed.has(seed)) target.pending[kept++] = seed;
        target.pending.length = kept;
      }
    }
  }

  /** One metric coordinate system for all tiles, so clearance also works across a seam. */
  private *prepareGroundTerrain(
    entries: readonly [string, TileLife][],
    profile = false,
  ): Generator<void, GroundTerrain, void> {
    const lives = entries.map(([, life]) => life);
    const ref = lives[0];
    const config = this.seasonalConfig;
    const seasonalKey = this.physicalSeasonKey(lives, config);
    const blocked = new PolygonIndex();
    const hasSeating = lives.some((life) =>
      life.geo.areas?.some((area) => area.kind === 'blocked' && !area.water && area.seating),
    );
    const terrain: GroundTerrain = {
      key: this.terrainKey(
        entries.map(([key]) => key),
        seasonalKey,
      ),
      seasonalKey,
      ref,
      blocked,
      hardBlocked: hasSeating ? new PolygonIndex() : blocked,
      vehicleBlocked: new PolygonIndex(),
      seasonal: new PolygonIndex(),
      water: new PolygonIndex(),
      trees: new PolygonIndex(),
      roadAccess: new RoadAccess([], []),
      origins: new Map(),
    };
    const origin = (life: TileLife) => {
      const found = terrain.origins.get(life);
      if (found) return found;
      const at = metricFrame(life, ref!);
      terrain.origins.set(life, at);
      return at;
    };
    const terrainStart = profile ? this.profiler?.time() : undefined;
    const contributions = [];
    for (const life of lives) {
      const o = origin(life);
      const key = `${o.x},${o.y},${o.scale}`;
      let cached = this.metricTerrain.get(life);
      if (!cached || cached.origin !== key) {
        cached = {
          origin: key,
          laneBounds: [Infinity, Infinity, -Infinity, -Infinity],
          blocked: [],
          hardBlocked: [],
          vehicleBlocked: [],
          water: [],
          trees: [],
        };
        const metric = (polygon: Polygon) =>
          polygon.map((ring) =>
            ring.map((p) => ({
              x: o.x + (p.x / life.perMeter) * o.scale,
              y: o.y + (p.y / life.perMeter) * o.scale,
            })),
          );
        for (const a of life.geo.areas ?? []) {
          if (
            a.kind !== 'parking-exclusion' &&
            a.kind !== 'blocked' &&
            a.kind !== 'vehicle-blocked'
          )
            continue;
          const polygon = metric(a.rings);
          if (a.kind === 'parking-exclusion') cached.trees.push(polygon);
          if (a.kind === 'blocked') {
            (a.water ? cached.water : cached.blocked).push(polygon);
            if (!a.water && !a.seating) cached.hardBlocked.push(polygon);
          }
          if (a.kind === 'vehicle-blocked') cached.vehicleBlocked.push(polygon);
        }
        const bounds = [Infinity, Infinity, -Infinity, -Infinity];
        for (const polygons of [cached.blocked, cached.vehicleBlocked])
          for (const polygon of polygons)
            for (const ring of polygon)
              for (const p of ring) {
                bounds[0] = Math.min(bounds[0]!, p.x);
                bounds[1] = Math.min(bounds[1]!, p.y);
                bounds[2] = Math.max(bounds[2]!, p.x);
                bounds[3] = Math.max(bounds[3]!, p.y);
              }
        cached.laneBounds = [bounds[0]!, bounds[1]!, bounds[2]!, bounds[3]!];
        this.metricTerrain.set(life, cached);
      }
      yield;
      contributions.push({ owner: life, terrain: life.roadTerrain, ...o });
      for (const polygon of cached.trees) yield* terrain.trees.addSteps(polygon);
    }
    if (ref && config?.installations?.length) {
      const found = new Set<string>();
      for (const life of lives)
        for (const record of physicalSeasonalRecords(life.geo)) {
          if (
            found.has(record.id) ||
            (record.kind !== 'christmas-tree' &&
              (record.kind !== 'carnival' || record.style === 'midway')) ||
            !admitsInstallation(record, config)
          )
            continue;
          found.add(record.id);
          const at = lngLatToTile(ref.tile, ...record.at);
          const radius = record.kind === 'carnival' ? 0 : record.radius_m / Math.cos(Math.PI / 16);
          const ring =
            record.kind === 'carnival'
              ? carnivalRing(record).map((p) => {
                  const q = lngLatToTile(ref.tile, ...p);
                  return { x: q.x / ref.perMeter, y: q.y / ref.perMeter };
                })
              : Array.from({ length: 17 }, (_, i) => ({
                  x: at.x / ref.perMeter + Math.cos((i * Math.PI) / 8) * radius,
                  y: at.y / ref.perMeter + Math.sin((i * Math.PI) / 8) * radius,
                }));
          yield* terrain.blocked.addSteps([ring]);
          if (terrain.hardBlocked !== terrain.blocked) yield* terrain.hardBlocked.addSteps([ring]);
          yield* terrain.seasonal.addSteps([ring]);
          yield* terrain.trees.addSteps([ring]);
        }
    }
    const roadsStart = profile ? this.profiler?.time() : undefined;
    terrain.roadAccess = yield* this.roadCache.buildSteps(contributions);
    if (roadsStart !== undefined)
      this.profiler!.add('terrainRoads', this.profiler!.time() - roadsStart);
    for (const life of lives) {
      const cached = this.metricTerrain.get(life)!;
      for (const polygon of cached.blocked) yield* terrain.blocked.addSteps(polygon);
      if (terrain.hardBlocked !== terrain.blocked)
        for (const polygon of cached.hardBlocked) yield* terrain.hardBlocked.addSteps(polygon);
      for (const polygon of cached.vehicleBlocked) yield* terrain.vehicleBlocked.addSteps(polygon);
      for (const polygon of cached.water) yield* terrain.water.addSteps(polygon);
    }
    if (terrainStart !== undefined)
      this.profiler!.add('terrainRebuild', this.profiler!.time() - terrainStart);
    return terrain;
  }

  discardPreparation(life: TileLife) {
    this.preparedTerrain.delete(life);
    if (this.history.has(life) || !this.preparationTouched.has(life)) return false;
    this.preparedSettled.delete(life);
    this.preparationTouched.delete(life);
    return true;
  }

  *prepareActivation(
    entries: readonly LifeTile[],
    ready: ReadonlyMap<string, TileLife>,
  ): Generator<void, void, void> {
    const keep = new Set(entries.map((entry) => entry.key));
    const next = new Map([...this.tiles].filter(([key]) => keep.has(key)));
    for (const entry of entries)
      if (!next.has(entry.key)) {
        const life = ready.get(entry.key) ?? this.resident(entry.key);
        if (!life) return;
        next.set(entry.key, life);
      }
    const terrain = yield* this.prepareGroundTerrain([...next]);
    for (const life of ready.values()) this.preparedTerrain.set(life, terrain);
    const fresh = new Set(
      [...ready.values()].filter(
        (life) => !this.history.has(life) && !this.preparedSettled.has(life),
      ),
    );
    if (fresh.size) {
      for (const life of fresh) this.preparationTouched.add(life);
      // The sandbox reads current neighbors, but only the private ready tile is modified.
      // Its terrain and reservations are detached from the live world's frame.
      const sandbox = new LifeWorld();
      for (const [key, life] of next) sandbox.tiles.set(key, life);
      sandbox.groundTerrain = terrain;
      sandbox.seasonalConfig = this.seasonalConfig;
      sandbox.seasonalTerrainKey = terrain.seasonalKey;
      sandbox.lastLevels = this.lastLevels;
      sandbox.lastCrowd = this.lastCrowd;
      sandbox.mixedZoom = [...next.values()].some(
        (life) => life.tile.z !== next.values().next().value!.tile.z,
      );
      for (const life of next.values()) {
        const finer = [...next.values()].filter(
          (other) => other.tile.z > life.tile.z && overlaps(life.tile, other.tile),
        );
        if (finer.length)
          sandbox.covers.set(
            life,
            finer.map((other) => other.tile),
          );
      }
      for (const life of fresh)
        life.setIdleGuard((owner, minimum) => sandbox.canIdle(life, owner, minimum));
      for (const life of fresh) sandbox.reconcileSeasonalTerrain(life);
      const guard = yield* sandbox.groundGuardSteps(0, fresh);
      for (const life of fresh)
        yield* life.settleGroundSteps((owner, before) => guard(life, owner, before));
      for (const life of fresh)
        yield* life.settleAnimalsSteps((owner, before) => guard(life, owner, before));
      const commerceGuard = yield* sandbox.groundGuardSteps();
      for (const life of fresh)
        yield* life.admitCommerceSteps((owner, before) => commerceGuard(life, owner, before));
      for (const life of fresh) this.preparedSettled.add(life);
    }
    // Serialization buffers are prepared privately too; the worker transfers them once.
    yield* terrain.blocked.toFlatSteps();
    if (terrain.hardBlocked !== terrain.blocked) yield* terrain.hardBlocked.toFlatSteps();
    yield* terrain.roadAccess.roads.toFlatSteps();
    yield* terrain.roadAccess.forbidden.toFlatSteps();
    yield* terrain.trees.toFlatSteps();
  }

  private revalidateTerrain() {
    const terrain = this.groundTerrain!;
    const origin = (life: TileLife) => terrain.origins.get(life)!;
    const toRef = (o: { x: number; y: number; scale: number }, b: Body): Body => {
      b.x = o.x + b.x * o.scale;
      b.y = o.y + b.y * o.scale;
      b.length *= o.scale;
      b.width *= o.scale;
      return b;
    };
    for (const life of this.tiles.values())
      life.setIdleGuard((owner, minimum) => this.canIdle(life, owner, minimum));
    // A neighboring buffered crown can invalidate an already admitted parking placement.
    const revalidateStart = this.profiler?.time();
    for (const life of this.tiles.values()) {
      const o = origin(life);
      this.reconcileSeasonalTerrain(life);
      for (let i = life.gatherers.length - 1; i >= 0; i--)
        if (life.gatherers[i]!.behavior === 'sit' && !life.canIdle(life.gatherers[i]!))
          life.gatherers.splice(i, 1);
      for (let i = life.parked.length - 1; i >= 0; i--) {
        const p = life.parked[i]!,
          spec = VEHICLES[p.vehicle];
        const body = toRef(o, {
          ...p,
          x: p.x / life.perMeter,
          y: p.y / life.perMeter,
          length: spec.length,
          width: spec.width,
        });
        if (this.groundTerrain!.trees.hits([body])) life.parked.splice(i, 1);
      }
      // Revalidate physical vendor footprints on terrain changes, independent of zoom.
      for (let i = life.stalls.length - 1; i >= 0; i--) {
        const stall = life.stalls[i]!;
        const sample = life.groundBodies(stall, 0, this.groundSample);
        for (const body of sample) toRef(o, body);
        if (
          !this.groundTerrain!.roadAccess.allows(sample, false) ||
          this.groundTerrain!.seasonal.hits(sample) ||
          this.vendorGroundIndex(this.groundTerrain!).hits(sample)
        ) {
          life.scenes.removeStall(stall);
          life.stalls.splice(i, 1);
        }
      }
    }
    if (revalidateStart !== undefined)
      this.profiler!.add('terrainRevalidate', this.profiler!.time() - revalidateStart);
  }

  private reconcileSeasonalTerrain(life: TileLife) {
    const terrain = this.groundTerrain!;
    const o = terrain.origins.get(life);
    if (!o) return;
    const closure = this.trafficClosure();
    const saved = this.reconciledActors.get(life);
    if (
      saved?.terrain === terrain &&
      saved.closure === closure &&
      saved.movers === life.movers.length &&
      saved.parked === life.parked.length &&
      saved.stalls === life.stalls.length &&
      saved.gatherers === life.gatherers.length
    )
      return;
    if (saved?.terrain !== terrain || saved.closure !== closure)
      life.setLaneTerrain(this.laneTerrain(life));
    const transform = (body: Body) => {
      body.x = o.x + body.x * o.scale;
      body.y = o.y + body.y * o.scale;
      body.length *= o.scale;
      body.width *= o.scale;
      return body;
    };
    life.setForageGuard((from, to) => {
      // Read the current shared index so retired tiles do not retain old terrain copies.
      const current = this.groundTerrain;
      const at = current?.origins.get(life);
      if (!current || !at) return false;
      const body = segmentBody(
        { x: from.x / life.perMeter, y: from.y / life.perMeter },
        { x: to.x / life.perMeter, y: to.y / life.perMeter },
        0.01,
      );
      body.x = at.x + body.x * at.scale;
      body.y = at.y + body.y * at.scale;
      body.length *= at.scale;
      body.width *= at.scale;
      return !current.blocked.hits([body]);
    });
    // Posing a body is the costly part, and nearly every actor stands far from either.
    const reach = ACTOR_REACH_M * o.scale;
    const near = (index: PolygonIndex | undefined, at: Point) => {
      if (!index?.polygons.length) return false;
      const x = o.x + (at.x / life.perMeter) * o.scale,
        y = o.y + (at.y / life.perMeter) * o.scale;
      return index.near(x - reach, y - reach, x + reach, y + reach);
    };
    life.reconcileSeasonalActors(
      (owner) => {
        const vehicle = 'kind' in owner && owner.kind === 'vehicle';
        if (!near(terrain.seasonal, owner) && (!vehicle || !near(closure, owner))) return false;
        const bodies = life.groundBodies(owner, 0, this.groundSample);
        for (const body of bodies) transform(body);
        return terrain.seasonal.hits(bodies) || (!!closure && vehicle && closure.hits(bodies));
      },
      (p) => {
        if (!near(terrain.seasonal, p) && !near(closure, p)) return false;
        const spec = VEHICLES[p.vehicle];
        const bodies = [
          transform({
            ...p,
            x: p.x / life.perMeter,
            y: p.y / life.perMeter,
            length: spec.length,
            width: spec.width,
          }),
        ];
        return terrain.seasonal.hits(bodies) || !!closure?.hits(bodies);
      },
      terrain.seasonal.polygons.length > 0 || !!closure,
    );
    // Also check later admissions and carts restored when seasonal closures end.
    for (let i = life.stalls.length - 1; i >= 0; i--) {
      const stall = life.stalls[i]!;
      const bodies = life.groundBodies(stall, 0, this.groundSample);
      for (const body of bodies) transform(body);
      if (this.vendorGroundIndex(terrain).hits(bodies)) {
        life.scenes.removeStall(stall);
        life.stalls.splice(i, 1);
      }
    }
    this.reconciledActors.set(life, {
      terrain,
      closure,
      movers: life.movers.length,
      parked: life.parked.length,
      stalls: life.stalls.length,
      gatherers: life.gatherers.length,
    });
  }

  /** Ordinary traffic yields the full carriageway for the active street event. */
  private trafficClosure() {
    const id =
      this.played?.id ??
      (this.live && this.live.progress >= 0 && this.live.progress < 1 ? this.live.id : undefined);
    const scene = id && this.scenes.get(id);
    const terrain = this.groundTerrain;
    if (!scene || !terrain?.ref) {
      this.trafficClosureCache = undefined;
      return undefined;
    }
    // Checked for every agent: rings are built once per scene and terrain, none included.
    if (this.trafficClosureCache?.scene === scene && this.trafficClosureCache.terrain === terrain)
      return this.trafficClosureCache.index;
    const rings = trafficRings(scene.route),
      ref = terrain.ref;
    const index = rings.length ? new PolygonIndex() : undefined;
    const metric = ([lng, lat]: [number, number]) => {
      const q = lngLatToTile(ref.tile, lng, lat);
      return { x: q.x / ref.perMeter, y: q.y / ref.perMeter };
    };
    for (const ring of rings) index!.add([ring.map(metric)]);
    this.trafficClosureCache = { scene, terrain, index };
    return index;
  }

  /** Whether an event closes streets of a tile just now, so that nobody can tell what fits there. */
  closes(life: TileLife): boolean {
    const o = this.groundTerrain?.origins.get(life),
      side = o && (EXTENT / life.perMeter) * o.scale;
    return !!side && !!this.trafficClosure()?.near(o.x, o.y, o.x + side, o.y + side);
  }

  private reconcileEventTraffic() {
    if (this.groundTerrain)
      for (const life of this.tiles.values()) this.reconcileSeasonalTerrain(life);
  }

  private groundGuard(
    minimum = 0,
    fresh?: ReadonlySet<TileLife>,
    bounds?: LngLatBounds,
    allBodies = false,
    region?: ReadonlySet<TileLife>,
    admitEvents = false,
    eventBounds?: LngLatBounds,
    shows?: (kind: Mover['kind']) => boolean,
  ) {
    return complete(
      this.groundGuardSteps(
        minimum,
        fresh,
        bounds,
        allBodies,
        region,
        false,
        admitEvents,
        eventBounds,
        shows,
      ),
    );
  }

  /** The guard's fixed vehicle obstacles, seen from one tile in its metres (lane bends). */
  private laneTerrain(life: TileLife): LaneTerrain | undefined {
    const { seasonal, origins, ref } = this.groundTerrain!;
    const o = origins.get(life);
    if (!o) return;
    const [x0, y0, x1, y1] = life.laneQueryBounds();
    if (!Number.isFinite(x0)) return;
    const bounds: [number, number, number, number] = [
      o.x + x0 * o.scale,
      o.y + y0 * o.scale,
      o.x + x1 * o.scale,
      o.y + y1 * o.scale,
    ];
    const touches = ([a0, b0, a1, b1]: readonly number[]) =>
      a0! <= bounds[2] + 0.01 &&
      a1! >= bounds[0] - 0.01 &&
      b0! <= bounds[3] + 0.01 &&
      b1! >= bounds[1] - 0.01;
    const sources = [...this.tiles.values()].filter((other) => {
      const cached = this.metricTerrain.get(other),
        at = origins.get(other);
      // Missing/mismatched preparation metadata is conservatively retained as a dependency.
      return (
        !cached ||
        !at ||
        cached.origin !== `${at.x},${at.y},${at.scale}` ||
        touches(cached.laneBounds)
      );
    });
    const seasonalKey = JSON.stringify(
      seasonal.polygons.filter((polygon) => touches(boundsOf(polygon[0]!))),
    );
    const originKey = `${o.x}/${o.y}/${o.scale}`;
    const parkingBodies: Body[] = [];
    for (const source of this.tiles.values()) {
      const at = origins.get(source);
      if (!at) continue;
      for (const parked of source.parked) {
        // Those come and go, and their bays keep clear of every street.
        if (parked.lot || !this.owns(source, parked)) continue;
        const spec = VEHICLES[parked.vehicle];
        const body = {
          x: at.x + (parked.x / source.perMeter) * at.scale,
          y: at.y + (parked.y / source.perMeter) * at.scale,
          hx: parked.hx,
          hy: parked.hy,
          length: spec.length * at.scale,
          width: spec.width * at.scale,
        };
        if (touches(boundsOf(bodyCorners(body)))) parkingBodies.push(body);
      }
    }
    const parkingKey = JSON.stringify(parkingBodies);
    const closure = this.trafficClosure();
    const previous = this.laneReaders.get(life);
    if (
      previous &&
      previous.ref === ref &&
      previous.origin === originKey &&
      previous.seasonal === seasonalKey &&
      previous.parking === parkingKey &&
      previous.closure === closure &&
      previous.sources.length === sources.length &&
      previous.sources.every((source, i) => source === sources[i])
    )
      return previous.reader;
    // Parking is a fixed physical obstacle just like a mapped curb. Plan the
    // bend before reaching it; every actual move still uses the swept guard.
    const parking = new PolygonIndex();
    const kept = 2 * LANE_BEND.parked * o.scale;
    for (const body of parkingBodies) {
      const { length, width } = body;
      parking.add([bodyCorners({ ...body, length: length + kept, width: width + kept })]);
    }
    const sample: Body[] = [{ x: 0, y: 0, hx: 0, hy: 0, length: 0, width: 0 }];
    const reader: LaneTerrain = {
      near: (x0, y0, x1, y1) => {
        const ax = o.x + x0 * o.scale,
          ay = o.y + y0 * o.scale,
          bx = o.x + x1 * o.scale,
          by = o.y + y1 * o.scale;
        const current = this.groundTerrain!;
        return (
          current.blocked.near(ax, ay, bx, by) ||
          current.vehicleBlocked.near(ax, ay, bx, by) ||
          parking.near(ax, ay, bx, by) ||
          !!this.trafficClosure()?.near(ax, ay, bx, by)
        );
      },
      hits: (body) => {
        const b = sample[0]!;
        b.x = o.x + body.x * o.scale;
        b.y = o.y + body.y * o.scale;
        b.hx = body.hx;
        b.hy = body.hy;
        b.length = body.length * o.scale;
        b.width = body.width * o.scale;
        const current = this.groundTerrain!;
        return (
          current.blocked.hits(sample) ||
          current.vehicleBlocked.hits(sample) ||
          parking.hits(sample) ||
          !!this.trafficClosure()?.hits(sample)
        );
      },
    };
    this.laneReaders.set(life, {
      ref,
      origin: originKey,
      sources,
      seasonal: seasonalKey,
      parking: parkingKey,
      closure,
      reader,
    });
    return reader;
  }

  private *groundGuardSteps(
    minimum = 0,
    fresh?: ReadonlySet<TileLife>,
    bounds?: LngLatBounds,
    allBodies = false,
    region?: ReadonlySet<TileLife>,
    cooperative = true,
    admitEvents = false,
    eventBounds?: LngLatBounds,
    shows?: (kind: Mover['kind']) => boolean,
  ): Generator<void, WorldGroundGuard, void> {
    const buildStart = this.profiler?.time();
    const ref = this.tiles.values().next().value;
    const occupied = new Occupancy();
    const admission = eventBounds ? new Occupancy() : occupied;
    const reservations = new Map<GroundAgent, readonly Body[]>();
    const physicalReservations = new Map<GroundAgent, readonly Body[]>();
    const eventDenials = new WeakSet<object>();
    // Ordinary attendants are visible query bodies, but are not collision reservations.
    let queryOnly: Occupancy | undefined;
    const key = this.terrainKey([...this.tiles.keys()]);
    const rebuild = this.groundTerrain?.key !== key;
    if (rebuild) this.groundTerrain = yield* this.prepareGroundTerrain([...this.tiles], true);
    if (this.eventReservations && this.eventReservations.terrain !== this.groundTerrain)
      this.releaseEventActors(false, true);
    const { blocked, vehicleBlocked, water } = this.groundTerrain!;
    const origin = (life: TileLife) => {
      const found = this.groundTerrain!.origins.get(life);
      if (found) return found;
      const scale = 2 ** (ref!.tile.z - life.tile.z);
      const at = {
        x: ((life.tile.x * scale - ref!.tile.x) * EXTENT) / ref!.perMeter,
        y: ((life.tile.y * scale - ref!.tile.y) * EXTENT) / ref!.perMeter,
        scale: (scale * life.perMeter) / ref!.perMeter,
      };
      this.groundTerrain!.origins.set(life, at);
      return at;
    };
    const buffer = (owner: object) => {
      let pair = this.groundBuffers.get(owner);
      if (!pair) this.groundBuffers.set(owner, (pair = { live: [], trial: [] }));
      return pair;
    };
    const toRef = (o: ReturnType<typeof origin>, b: Body): Body => {
      b.x = o.x + b.x * o.scale;
      b.y = o.y + b.y * o.scale;
      b.length *= o.scale;
      b.width *= o.scale;
      return b;
    };
    const owners = new WeakMap<object, TileLife>();
    const physicalShapes = new WeakMap<object, Body[]>();
    const physicalShape = (owner: object, b: Body, i: number): Body => {
      const life = owners.get(owner);
      if (!life) return b; // Parked bodies already use physical dimensions.
      let shapes = physicalShapes.get(owner);
      if (!shapes) {
        shapes = life.groundBodies(owner as GroundAgent).map((p) => toRef(origin(life), p));
        physicalShapes.set(owner, shapes);
      }
      const p = shapes[i] ?? physicalReservations.get(owner as GroundAgent)?.[i - shapes.length];
      if (!p) return b;
      p.x = b.x;
      p.y = b.y;
      p.hx = b.hx;
      p.hy = b.hy;
      return p;
    };
    const bodies = (life: TileLife, owner: GroundAgent, out: Body[], identity = owner) => {
      // A detached preview can be in a destination frame while its actor still
      // belongs to the source. Physical dimensions and yielding use that owner.
      if (!owners.has(identity)) owners.set(identity, life);
      const o = origin(life);
      life.groundBodies(owner, minimum, out, identity);
      for (const b of out) toRef(o, b);
      return out;
    };
    if (rebuild) {
      this.revalidateTerrain();
      for (const life of this.tiles.values()) life.setLaneTerrain(this.laneTerrain(life));
    }
    const closure = this.trafficClosure();
    if (!rebuild)
      for (const life of this.tiles.values())
        if (closure || life.hasSuppressedActors) this.reconcileSeasonalTerrain(life);
    const roadAccess = this.groundTerrain!.roadAccess;
    const levels = this.outLevels;
    const diagnostics = this.profiler?.lifeDiagnostics;
    const diagnoseOccupancy =
      diagnostics &&
      ((owner: GroundAgent, next: readonly Body[], ignore?: object, physicalOnly = false) => {
        const blocker = occupied.firstConflict(
          owner,
          next,
          ignore,
          physicalOnly ? physicalShape : undefined,
        );
        const tags: string[] = [];
        if (blocker && 'kind' in blocker) {
          const m = blocker as Mover;
          if (bandVisibility(LIFE_ZOOM[m.kind], diagnostics.zoom) < 1) tags.push('hiddenAtZoom');
          if (this.lastLevels && m.rank >= moverShare(m, this.lastLevels) * diagnostics.crowd)
            tags.push('hiddenByCrowd');
          if (
            'kind' in owner &&
            owner.kind === 'vehicle' &&
            m.kind === 'vehicle' &&
            owner.hx * m.hx + owner.hy * m.hy < 0
          )
            tags.push('opposingVehicle');
        } else if (blocker && this.lastLevels) {
          const ground = blocker as Gatherer | Stall;
          if (bandVisibility(LIFE_ZOOM.person, diagnostics.zoom) < 1) tags.push('hiddenAtZoom');
          const level =
            'place' in ground
              ? this.lastLevels.places[ground.place]
              : 'shirt' in ground
                ? peopleShare(ground, this.lastLevels)
                : undefined;
          if (level !== undefined && ground.rank >= level * diagnostics.crowd)
            tags.push('hiddenByCrowd');
        }
        diagnostics.reject(owner, 'occupancy', blocker, tags);
      });
    let visited = 0;
    for (const life of this.tiles.values()) {
      if (region && !region.has(life)) continue;
      const o = origin(life);
      const near = bounds && this.activityNear(life, bounds, 100 * life.perMeter);
      const inView = (p: { x: number; y: number }) => !near || near(p.x, p.y);
      const admissionNear = eventBounds && viewIn(life.tile, eventBounds, 100 * life.perMeter);
      const inAdmission = (p: { x: number; y: number }) =>
        !!eventBounds && (!admissionNear || admissionNear(p.x, p.y));
      const standing = (p: Parked | Stall, vehicle: CraftType) => {
        if ((!inView(p) && !inAdmission(p)) || !this.owns(life, p)) return;
        const { length, width } = VEHICLES[vehicle];
        const { perMeter } = life;
        const out = buffer(p).live;
        const b = out[0] ?? (out[0] = { x: 0, y: 0, hx: 0, hy: 0, length: 0, width: 0 });
        b.x = p.x / perMeter;
        b.y = p.y / perMeter;
        b.hx = p.hx;
        b.hy = p.hy;
        b.length = length;
        b.width = width;
        b.kind = vehicle === 'cart' ? BODY_KIND.fixed : BODY_KIND.vehicle;
        out.length = 1;
        toRef(o, b);
        if (inView(p)) occupied.set(p, out);
        if (inAdmission(p)) admission.set(p, out);
      };
      for (const p of life.parked) {
        standing(p, p.vehicle);
        if (cooperative && ++visited % 32 === 0) yield;
      }
      // Closed carts and those above the vendor level aren't drawn (`visible`), so aren't there.
      for (const s of life.seasonalStalls.length ? life.allStalls() : life.stalls) {
        if (cooperative && ++visited % 32 === 0) yield;
        const moving =
          inView(s) &&
          (allBodies ||
            ((!shows || shows('person')) &&
              s.open !== false &&
              (!levels || s.rank < peopleShare(s, levels))));
        const admitting = inAdmission(s);
        if ((!moving && !admitting) || !this.owns(life, s)) continue;
        const out = bodies(life, s, buffer(s).live);
        if (admitting) admission.set(s, out);
        if (moving) {
          if (allBodies || life.seasonalStalls.includes(s)) occupied.set(s, out);
          else {
            // Admission retains the complete inflated cart/attendant pair. Ordinary
            // movement reserves the physical cart without mutating that shared pair.
            occupied.set(s, [
              {
                ...out[0]!,
                length: VEHICLES.cart.length * o.scale,
                width: VEHICLES.cart.width * o.scale,
              },
            ]);
            (queryOnly ??= new Occupancy()).set(s, [out[1]!]);
          }
        }
      }
      if (fresh?.has(life)) continue;
      for (const m of life.movers) {
        if (cooperative && ++visited % 32 === 0) yield;
        if (
          this.owns(life, m) &&
          !life.scenes.hidden(m) &&
          (m.kind === 'vehicle' || isWalker(m.kind)) &&
          ((inView(m) &&
            (allBodies || !shows || shows(m.kind)) &&
            (allBodies || !levels || m.rank < moverShare(m, levels))) ||
            inAdmission(m))
        ) {
          const out = bodies(life, m, buffer(m).live);
          if (
            inView(m) &&
            (allBodies || !shows || shows(m.kind)) &&
            (allBodies || !levels || m.rank < moverShare(m, levels))
          )
            occupied.set(m, out);
          if (inAdmission(m)) admission.set(m, out);
        }
      }
      for (const g of life.gatherers) {
        if (cooperative && ++visited % 32 === 0) yield;
        if (
          this.owns(life, g) &&
          ((inView(g) &&
            (allBodies || !shows || shows('person')) &&
            (allBodies || g.rank < gathererShare(g, levels))) ||
            inAdmission(g))
        ) {
          const out = bodies(life, g, buffer(g).live);
          if (
            inView(g) &&
            (allBodies || !shows || shows('person')) &&
            (allBodies || g.rank < gathererShare(g, levels))
          )
            occupied.set(g, out);
          if (inAdmission(g)) admission.set(g, out);
        }
      }
    }
    const run = this.procession();
    const scene = run && this.scenes.get(run.id);
    if (admitEvents) {
      for (const life of this.tiles.values()) life.eventPopulation = 0;
      this.eventAgents = [];
    }
    if (ref && run && scene instanceof GroundProcessionScene) {
      const scope = this.eventScope(run);
      if (admitEvents) {
        const cached = (this.eventReservations = {
          terrain: this.groundTerrain!,
          scope,
          scene,
          actors: [] as { token: object; body: Body; owner: TileLife }[],
          spans: [] as { token: object; body: Body }[],
        });
        const candidates = scene.agents(run.progress, this.clock, {
          scope,
          inspection: this.inspection,
          owner: (id) => {
            let owner = this.eventOwners.get(id);
            if (!owner) this.eventOwners.set(id, (owner = {}));
            return owner;
          },
        });
        const arrivals = scene.route.kind === 'mass' ? new Occupancy() : undefined;
        const terrain = this.groundTerrain!;
        if (this.eventTileDescriptors?.terrain !== terrain)
          this.eventTileDescriptors = {
            terrain,
            tiles: [...this.tiles.values()]
              .sort((a, b) => b.tile.z - a.tile.z)
              .map((life) => {
                const o = origin(life),
                  units = life.perMeter / o.scale;
                return {
                  life,
                  x: o.x,
                  y: o.y,
                  endX: o.x + EXTENT / units,
                  endY: o.y + EXTENT / units,
                  units,
                };
              }),
          };
        const tiles = this.eventTileDescriptors.tiles;
        const at = { x: 0, y: 0 },
          ahead = { x: 0, y: 0 },
          local = { x: 0, y: 0 };
        const toMetric = (q: [number, number], out: { x: number; y: number }) => {
          const at = lngLatToTile(ref.tile, q[0], q[1]);
          out.x = at.x / ref.perMeter;
          out.y = at.y / ref.perMeter;
          return out;
        };
        const bridgeAllows = (body: Body) => {
          const points = bodyCorners(body).map((point) =>
            tileToLngLat(ref.tile, {
              x: point.x * ref.perMeter,
              y: point.y * ref.perMeter,
            }),
          );
          return eventBridgeAllows(scene.ground, points);
        };
        for (const agent of candidates) {
          const projected = lngLatToTile(ref.tile, agent.lng, agent.lat);
          at.x = projected.x / ref.perMeter;
          at.y = projected.y / ref.perMeter;
          let owner: TileLife | undefined;
          for (const descriptor of tiles) {
            if (
              at.x < descriptor.x ||
              at.x >= descriptor.endX ||
              at.y < descriptor.y ||
              at.y >= descriptor.endY
            )
              continue;
            local.x = (at.x - descriptor.x) * descriptor.units;
            local.y = (at.y - descriptor.y) * descriptor.units;
            if (this.owns(descriptor.life, local)) {
              owner = descriptor.life;
              break;
            }
          }
          if (!owner || owner.population >= MAX_TILE_AGENTS) continue;
          toMetric(agent.ahead!, ahead);
          const dx = ahead.x - at.x,
            dy = ahead.y - at.y,
            d = Math.hypot(dx, dy) || 1;
          let token = this.eventOwners.get(eventActor(agent)!);
          if (!token) this.eventOwners.set(eventActor(agent)!, (token = {}));
          const dimensions = eventBodySize(agent);
          const out = buffer(token).live;
          const body = out[0] ?? (out[0] = { x: 0, y: 0, hx: 0, hy: 0, length: 0, width: 0 });
          body.x = at.x;
          body.y = at.y;
          body.hx = dx / d;
          body.hy = dy / d;
          body.length = dimensions.length;
          body.width = dimensions.width;
          body.kind = agent.vehicle ? BODY_KIND.vehicle : BODY_KIND.human;
          out.length = 1;
          if (
            (!agent.eventScenery &&
              (admission.conflicts(token, out) > 0 || arrivals?.conflicts(token, out))) ||
            (agent.eventRole ? this.groundTerrain!.hardBlocked : blocked).hits(out) ||
            (water.hits(out) && !bridgeAllows(body))
          )
            continue;
          if (!agent.eventScenery) cached.actors.push({ token, body, owner });
          if (!agent.eventScenery) arrivals?.set(token, out);
          owner.eventPopulation++;
          this.eventAgents.push(agent);
        }
        for (const span of scene.spans(run.progress)) {
          const a = toMetric(span.a, at),
            b = toMetric(span.b, ahead),
            dx = b.x - a.x,
            dy = b.y - a.y,
            length = Math.hypot(dx, dy);
          if (length)
            cached.spans.push({
              token: span,
              body: {
                ...segmentBody(a, b),
                width: span.width,
                kind: BODY_KIND.human,
              },
            });
        }
      }
      const cached = this.eventReservations;
      if (cached?.scene === scene && cached.scope === scope) {
        // Formations compare against ordinary bodies before reserving their authored spacing.
        // Auxiliary guards replay these metric bodies without admission or owner projection.
        for (const { token, body } of cached.actors) occupied.set(token, [body]);
        for (const { token, body } of cached.spans) occupied.set(token, [body]);
      }
    }
    const boat = this.rescue.body();
    if (boat && (!region || region.has(boat.life)))
      occupied.set(boat.owner, [toRef(origin(boat.life), boat.body)]);
    if (buildStart !== undefined)
      this.profiler!.add('clearanceBuild', this.profiler!.time() - buildStart);
    const physicalSample = (
      life: TileLife,
      owner: GroundAgent,
      sample: readonly Body[],
      cached?: Body[],
    ): Body[] => {
      const physical = cached ?? life.groundBodies(owner).map((b) => toRef(origin(life), b));
      for (let i = 0; i < physical.length; i++) {
        const p = physical[i]!,
          s = sample[i]!;
        p.x = s.x;
        p.y = s.y;
        p.hx = s.hx;
        p.hy = s.hy;
      }
      return physical;
    };
    // This helper is allocated once per guard, and invoked only on rejection.
    // Terrain escape and conflict escape retain their distinct acceptance checks.
    const previousPhysical = (
      life: TileLife,
      owner: GroundAgent,
      previous: readonly Body[],
      identity: GroundAgent,
      ignore?: object,
      cached?: Body[],
      shape = physicalShape,
    ) => {
      const physical = physicalSample(life, owner, previous, cached);
      const score = occupied.conflicts(identity, physical, ignore, shape);
      return { physical, score, before: physical.map((b) => ({ ...b })) };
    };
    /** Vehicles that stand, as they count for whoever squeezes past them. */
    const lean = (owner: object, b: Body): Body => (stands(owner) ? squeezed([b])[0]! : b);
    const leanShape = (owner: object, b: Body): Body => lean(owner, b);
    const leanPhysical = (owner: object, b: Body, i: number): Body =>
      lean(owner, physicalShape(owner, b, i));
    const check = (
      life: TileLife,
      owner: GroundAgent,
      before?: GroundAgent,
      ignore?: object,
      reserve = true,
      identity: GroundAgent = owner,
      reject?: (reason: ContinuityRejection) => void,
      previousLife: TileLife = life,
    ) => {
      eventDenials.delete(identity);
      if (!this.owns(life, owner)) return true;
      const crossingTrial = life.crossingWaits.prepare(owner, before, minimum);
      if (!life.crossingWaits.permits(owner, before, this.clock, minimum, crossingTrial))
        return false;
      const onFoot = !('kind' in owner) || isWalker(owner.kind);
      const squeezes = !onFoot && (life.squeezes.has(identity) || this.seamSqueezes.has(identity));
      const shape = squeezes ? leanShape : undefined,
        physicalOf = squeezes ? leanPhysical : physicalShape;
      const pair = buffer(owner);
      const next = bodies(life, owner, pair.trial);
      // All cart admission paths, including shopfront commerce, share campus exclusion.
      if (
        !('kind' in owner) &&
        !('walker' in owner) &&
        this.vendorGroundIndex(this.groundTerrain!).hits(next)
      )
        return false;
      const previous = before ? bodies(previousLife, before, this.groundPrevious, identity) : next;
      let physical: Body[] | undefined;
      const endScore = occupied.conflicts(identity, next, ignore, shape);
      // A clear destination needs no inherited-overlap score. Intermediate
      // poses still compare against the complete previous bodies below.
      const oldScore =
        before && endScore > 0 ? occupied.conflicts(identity, previous, ignore, shape) : 0;
      let physicalOnly = false;
      let oldPhysicalScore = 0;
      let physicalBefore: Body[] | undefined;
      // Existing overlaps at a density change may escape, but never deepen or tunnel through.
      if (endScore > 0 && (oldScore === 0 || endScore >= oldScore - 1e-6)) {
        if (before && minimum > 0) {
          ({
            physical,
            score: oldPhysicalScore,
            before: physicalBefore,
          } = previousPhysical(life, owner, previous, identity, ignore, physical, physicalOf));
          const score = occupied.conflicts(
            identity,
            (physical = physicalSample(life, owner, next, physical)),
            ignore,
            physicalOf,
          );
          physicalOnly = score === 0 || (oldPhysicalScore > 0 && score < oldPhysicalScore - 1e-6);
        }
        if (!physicalOnly) {
          diagnoseOccupancy?.(identity, next, ignore);
          reject?.('occupancy');
          return false;
        }
      }
      let distance = 0,
        turns = 1;
      let x0 = Infinity,
        y0 = Infinity,
        x1 = -Infinity,
        y1 = -Infinity,
        radius = 0;
      for (let i = 0; i < next.length; i++) {
        const b = next[i]!,
          a = previous[i]!;
        distance = Math.max(distance, Math.hypot(b.x - a.x, b.y - a.y));
        turns = Math.max(turns, Math.ceil(Math.hypot(b.hx - a.hx, b.hy - a.hy) * 8));
        x0 = Math.min(x0, a.x, b.x);
        y0 = Math.min(y0, a.y, b.y);
        x1 = Math.max(x1, a.x, b.x);
        y1 = Math.max(y1, a.y, b.y);
        radius = Math.max(
          radius,
          Math.hypot(a.length, a.width) / 2,
          Math.hypot(b.length, b.width) / 2,
        );
      }
      // The half-diagonal encloses every intermediate heading along the whole move.
      x0 -= radius;
      y0 -= radius;
      x1 += radius;
      y1 += radius;
      const crossing = 'kind' in owner || 'walker' in owner;
      const blockedNear = blocked.near(x0, y0, x1, y1);
      const closureNear = !onFoot && !!closure?.near(x0, y0, x1, y1);
      const curbNear =
        !onFoot && vehicleBlocked.polygons.length > 0 && vehicleBlocked.near(x0, y0, x1, y1);
      const narrow = onFoot ? undefined : this.narrowIndex();
      // Whoever is in one after all may drive out of it.
      const narrowNear = !!narrow?.near(x0, y0, x1, y1) && !(before && narrow.hits(previous));
      const waterNear = onFoot && water.near(x0, y0, x1, y1);
      const roadNear = onFoot && roadAccess.near(x0, y0, x1, y1, crossing);
      const steps = Math.max(1, Math.ceil(distance / 0.3), turns);
      // Raster spacing is a preference, while physical terrain and swept collision
      // clearance are mandatory. Resolve inflation-only denials on the reject path.
      let escape: ((sample: readonly Body[]) => boolean) | undefined;
      for (let step = 1; step <= steps; step++) {
        const t = step / steps;
        const sample = this.groundSample;
        sample.length = next.length;
        for (let i = 0; i < next.length; i++) {
          const b = next[i]!;
          const a = previous[i]!;
          const hx = a.hx + (b.hx - a.hx) * t,
            hy = a.hy + (b.hy - a.hy) * t;
          const norm = Math.hypot(hx, hy) || 1;
          const s = sample[i] ?? (sample[i] = { x: 0, y: 0, hx: 0, hy: 0, length: 0, width: 0 });
          s.x = a.x + (b.x - a.x) * t;
          s.y = a.y + (b.y - a.y) * t;
          s.hx = hx / norm;
          s.hy = hy / norm;
          if (a.hx * b.hx + a.hy * b.hy < -0.95) {
            const start = Math.atan2(a.hy, a.hx);
            const delta = Math.atan2(a.hx * b.hy - a.hy * b.hx, a.hx * b.hx + a.hy * b.hy);
            s.hx = Math.cos(start + delta * t);
            s.hy = Math.sin(start + delta * t);
          }
          s.length = b.length;
          s.width = b.width;
        }
        if (
          (blockedNear && blocked.hits(squeezes ? squeezed(sample) : sample)) ||
          (closureNear && closure!.hits(sample)) ||
          (curbNear && vehicleBlocked.hits(squeezes ? squeezed(sample) : sample)) ||
          (narrowNear && narrow!.hits(sample)) ||
          (waterNear && water.hits(sample)) ||
          (roadNear && !roadAccess.allows(sample, crossing))
        ) {
          if (before && minimum > 0 && !escape) {
            const terrainPhysical = (physical = physicalSample(life, owner, next, physical));
            if (
              terrainPhysical.some((b, i) => b.length < next[i]!.length || b.width < next[i]!.width)
            ) {
              const physicalLegal = (sample: readonly Body[]) => {
                for (let i = 0; i < sample.length; i++) {
                  const p = terrainPhysical[i]!,
                    s = sample[i]!;
                  p.x = s.x;
                  p.y = s.y;
                  p.hx = s.hx;
                  p.hy = s.hy;
                }
                return (
                  (!blockedNear || !blocked.hits(terrainPhysical)) &&
                  (!closureNear || !closure!.hits(terrainPhysical)) &&
                  (!curbNear || !vehicleBlocked.hits(terrainPhysical)) &&
                  (!narrowNear || !narrow!.hits(terrainPhysical)) &&
                  (!waterNear || !water.hits(terrainPhysical)) &&
                  (!roadNear || roadAccess.allows(terrainPhysical, crossing))
                );
              };
              const legalBefore = physicalLegal(previous);
              escape = (sample) => legalBefore && physicalLegal(sample);
            } else escape = () => false;
          }
          const mayEscape = escape?.(sample);
          if (!mayEscape) {
            if (
              closureNear &&
              closure!.hits((physical = physicalSample(life, owner, sample, physical)))
            )
              eventDenials.add(identity);
            if (diagnostics) {
              const reason =
                blockedNear && blocked.hits(sample)
                  ? 'building'
                  : waterNear && water.hits(sample)
                    ? 'water'
                    : 'road';
              diagnostics.reject(identity, reason);
            }
            reject?.('terrain');
            return false;
          }
          if (!physicalOnly) {
            physicalOnly = true;
            ({
              physical,
              score: oldPhysicalScore,
              before: physicalBefore,
            } = previousPhysical(life, owner, previous, identity, ignore, physical, physicalOf));
          }
        }
        // The endpoint's complete inflated bodies were checked above. A clear
        // endpoint also encloses its physical sample; only intermediate poses
        // and endpoints retaining a conflict need another pairwise check.
        let increased =
          step === steps && endScore === 0
            ? 0
            : occupied.conflicts(
                identity,
                physicalOnly ? (physical = physicalSample(life, owner, sample, physical)) : sample,
                ignore,
                physicalOnly ? physicalOf : shape,
                physicalOnly ? physicalBefore : previous,
              );
        if (increased > 0 && !physicalOnly && before && minimum > 0) {
          ({
            physical,
            score: oldPhysicalScore,
            before: physicalBefore,
          } = previousPhysical(life, owner, previous, identity, ignore, physical, physicalOf));
          const end = occupied.conflicts(
            identity,
            (physical = physicalSample(life, owner, next, physical)),
            ignore,
            physicalOf,
          );
          if (end === 0 || (oldPhysicalScore > 0 && end < oldPhysicalScore - 1e-6)) {
            physicalOnly = true;
            increased = occupied.conflicts(
              identity,
              (physical = physicalSample(life, owner, sample, physical)),
              ignore,
              physicalOf,
              physicalBefore,
            );
          }
        }
        if (increased > 0) {
          diagnoseOccupancy?.(identity, sample, ignore);
          reject?.('occupancy');
          return false;
        }
      }
      if (reserve) {
        life.crossingWaits.accept(
          owner,
          before,
          this.clock,
          minimum,
          () => life.movers.indexOf(identity as Mover),
          crossingTrial,
        );
        queryOnly?.delete(identity);
        const reserved = reservations.get(identity);
        occupied.set(identity, reserved ? [...next, ...reserved] : next);
        pair.trial = pair.live;
        pair.live = next;
      }
      return true;
    };
    const remove = (owner: object) => {
      occupied.delete(owner);
      queryOnly?.delete(owner);
      reservations.delete(owner as GroundAgent);
      physicalReservations.delete(owner as GroundAgent);
      owners.delete(owner);
      physicalShapes.delete(owner);
    };
    const reserveSeam = (life: TileLife, preview: Mover, identity: Mover) => {
      const reserved = bodies(life, preview, []).map((b) => ({ ...b }));
      reservations.set(identity, reserved);
      physicalReservations.set(
        identity,
        life.groundBodies(preview).map((b) => toRef(origin(life), b)),
      );
      occupied.set(identity, [...occupied.bodies(identity), ...reserved]);
    };
    const views = new Map<TileLife, PedestrianView>();
    const pedestrians = (life: TileLife) => {
      let view = views.get(life);
      if (!view)
        views.set(life, (view = pedestrianView(occupied, minimum, origin(life), queryOnly)));
      return view;
    };
    const clearSeam = (
      life: TileLife,
      preview: Mover,
      identity: Mover,
      reject?: (reason: ContinuityRejection) => void,
    ) => {
      const physical = life.groundBodies(preview).map((b) => toRef(origin(life), b));
      // The predicted boundary is future space, so it cannot inherit conflicts
      // from another predicted pose through the ordinary escape exception.
      if (blocked.hits(this.seamSqueezes.has(identity) ? squeezed(physical) : physical)) {
        diagnostics?.reject(identity, 'building');
        reject?.('terrain');
        return false;
      }
      if (occupied.firstConflict(identity, physical, undefined, physicalShape)) {
        diagnoseOccupancy?.(identity, physical, undefined, true);
        reject?.('occupancy');
        return false;
      }
      return true;
    };
    const roadQueue = (life: TileLife, preview: Mover, identity: Mover) => {
      if (identity.kind !== 'vehicle') return false;
      const road = life.geo.lineIds?.[preview.line];
      if (
        road === undefined ||
        !usableLines.vehicle.includes(life.geo.kinds[preview.line]! as LifeLine)
      )
        return false;
      const physical = life.groundBodies(preview).map((b) => toRef(origin(life), b));
      const blocker = occupied.firstConflict(identity, physical, undefined, physicalShape);
      if (!blocker || !('kind' in blocker) || !('speed' in blocker)) return false;
      const other = blocker as Mover,
        otherLife = owners.get(other),
        source = owners.get(identity);
      if (
        !source ||
        !otherLife ||
        other.kind !== 'vehicle' ||
        !other.vehicle ||
        otherLife.geo.lineIds?.[other.line] !== road
      )
        return false;
      const heading = life.pose(preview),
        ahead = otherLife.pose(other);
      if (heading.hx * ahead.hx + heading.hy * ahead.hy < 0.95) return false;
      const at = source.pose(identity),
        frame = frameBetween(source.tile, otherLife.tile);
      return (
        (ahead.x - frame.x - at.x * frame.scale) * heading.hx +
          (ahead.y - frame.y - at.y * frame.scale) * heading.hy >
        0
      );
    };
    const parkedAhead = (life: TileLife, trial: Mover, standing = false) => {
      const physical = life.groundBodies(trial).map((b) => toRef(origin(life), b));
      const blocker = occupied.firstConflict(trial, physical);
      return !!blocker && (standing ? stands(blocker) : isParked(blocker));
    };
    /** The vehicle that stands in the way of that pose, if any. */
    const standsAt = (life: TileLife, trial: Mover, identity = trial) => {
      const physical = life.groundBodies(trial).map((b) => toRef(origin(life), b));
      const m = occupied.firstConflict(identity, physical) as Mover | undefined,
        other = m && owners.get(m);
      return other && m.kind === 'vehicle' && stands(m) ? { m, life: other } : undefined;
    };
    const makeRoomBehind = (life: TileLife, trial: Mover) => {
      const at = standsAt(life, trial);
      if (!at || at.life === life) return;
      if (trial.hx * at.m.hx + trial.hy * at.m.hy > MEET.across) at.life.askBack(at.m);
    };
    const makeWayOut = (life: TileLife, trial: Mover, m: Mover, source: TileLife) => {
      const at = standsAt(life, trial, m);
      if (!at || !this.junctions.waitsFor(at.m, m)) return;
      const tried = at.life.time - (at.life.cornered.get(at.m) ?? -Infinity) < MEET.retry;
      if (tried) source.askBack(m);
      else at.life.askBack(at.m);
    };
    const contact = (life: TileLife, m: Mover, trial = m) => {
      if (this.inspection?.owner === m || m.speed <= 0) return;
      if (this.clock - (this.failedYield.get(m) ?? -Infinity) < RECOVERY.contactRetrySeconds)
        return;
      const physical = life.groundBodies(trial, 0, [], m).map((b) => toRef(origin(life), b));
      const blocker = occupied.firstConflict(m, physical, undefined, physicalShape);
      if (!blocker || !('kind' in blocker) || !('speed' in blocker)) return;
      const other = blocker as Mover,
        otherLife = owners.get(other);
      if (this.clock - (this.failedYield.get(other) ?? -Infinity) < RECOVERY.contactRetrySeconds)
        return;
      if (!otherLife || this.inspection?.owner === other || other.speed <= 0 || other.pause > 0)
        return;
      const visiting = otherLife.scenes.visits.get(other);
      if (visiting && visiting.state !== 'approach' && visiting.state !== 'return') return;
      const ownVisit = life.scenes.visits.get(m);
      if (ownVisit && ownVisit.state !== 'approach' && ownVisit.state !== 'return') return;
      if (otherLife.scenes.held(other) || life.scenes.held(m)) return;
      // At its scene an ambulance stays where it is, and whoever can't get past it goes elsewhere.
      if (emergencyParked(other) || emergencyParked(m)) return;
      // Nobody gets into a junction before whoever is in it has left. One that waits for that
      // junction in the way of that would wait for good, so it backs up. So does one that waits for
      // the one beside it to go round a bend first, whose tail swings into it.
      if (
        m.kind === 'vehicle' &&
        other.kind === 'vehicle' &&
        ((m.guardWait ?? 0) >= LANE.yieldAfter || (m.waiting ?? 0) >= 2 * LANE.yieldAfter) &&
        Math.abs(other.v ?? other.speed) < LANE.rolling * otherLife.perMeter &&
        (this.junctions.waitsFor(other, m) || otherLife.waitsBehind(other, m))
      ) {
        // Where that one can't, whoever is in the junction backs out of it again.
        const tried = otherLife.time - (otherLife.cornered.get(other) ?? -Infinity) < MEET.retry;
        if (tried && (m.guardWait ?? 0) >= MEET.impasse) life.askBack(m);
        else otherLife.askBack(other);
      }
      this.reciprocalBlockers.set(m, { other, at: this.clock });
      const reciprocal = this.reciprocalBlockers.get(other);
      const age = (owner: Mover, tile: TileLife) =>
        Math.max(owner.waiting ?? 0, tile.scenes.visits.get(owner)?.blocked ?? 0);
      const key = (owner: Mover, tile: TileLife) =>
        `${tile.tile.z}/${tile.tile.x}/${tile.tile.y}/${String(tile.movers.indexOf(owner)).padStart(5, '0')}`;
      const order = () =>
        Number(this.junctions.granted(m)) - Number(this.junctions.granted(other)) ||
        age(m, life) - age(other, otherLife) ||
        -key(m, life).localeCompare(key(other, otherLife));
      if (m.kind === 'vehicle' && other.kind === 'vehicle') {
        // Two that are in each other's way for good, as at a corner: one backs up, or the other.
        const mutual =
          reciprocal?.other === m && this.clock - reciprocal.at <= RECOVERY.reciprocalSeconds;
        const waited = mutual
          ? Math.min(m.guardWait ?? 0, other.guardWait ?? 0)
          : // One that stands across the way may not even try to go on.
            Math.abs(other.v ?? other.speed) < MEET.standing * otherLife.perMeter &&
              m.hx * other.hx + m.hy * other.hy < MEET.across
            ? (m.guardWait ?? 0) / 2
            : 0;
        if (waited < MEET.impasse) return;
        const [yielder, back, priority, ahead] =
          !mutual || order() >= 0 ? [other, otherLife, m, life] : [m, life, other, otherLife];
        const cornered = back.time - (back.cornered.get(yielder) ?? -Infinity) < MEET.retry;
        if (cornered) ahead.askBack(priority);
        else back.askBack(yielder);
        return;
      }
      if (
        reciprocal?.other !== m ||
        this.clock - reciprocal.at > RECOVERY.reciprocalSeconds ||
        this.yieldingActors.has(m) ||
        this.yieldingActors.has(other)
      )
        return;
      const first = order();
      const priority = first >= 0 ? m : other,
        yielder = first >= 0 ? other : m;
      // A road vehicle retains its committed route; a walker searches a holding
      // corridor. Two vehicles retain their existing checked recovery controller.
      if (!isWalker(yielder.kind)) return;
      const priorityLife = first >= 0 ? life : otherLife;
      const radius = (actor: Mover, tile: TileLife) => {
        const pose = tile.pose(actor);
        return Math.max(
          ...tile
            .groundBodies(actor)
            .map(
              (body) =>
                Math.hypot(body.x - pose.x / tile.perMeter, body.y - pose.y / tile.perMeter) +
                Math.hypot(body.length, body.width) / 2,
            ),
        );
      };
      const point = priorityLife.pose(priority);
      const at = origin(priorityLife);
      const anchor = occupied
        .bodies(yielder)
        .slice(0, (first >= 0 ? otherLife : life).groundBodies(yielder).length)
        .map((body, i) => {
          const physical = physicalShape(yielder, body, i);
          return {
            ...physical,
            x: (physical.x - at.x) / at.scale,
            y: (physical.y - at.y) / at.scale,
            length: physical.length / at.scale,
            width: physical.width / at.scale,
          };
        });
      this.yieldingActors.set(yielder, {
        priority,
        tile: priorityLife.tile,
        x: point.x,
        y: point.y,
        clearance: 2 * (radius(m, life) + radius(other, otherLife)) + 0.5,
        anchor,
        travelled: 0,
      });
      this.passingActors.set(priority, yielder);
    };
    const yielding = (m: Mover) => {
      const decision = this.yieldingActors.get(m);
      if (!decision) return;
      const life = owners.get(decision.priority);
      if (!life) {
        this.yieldingActors.delete(m);
        return;
      }
      const point = life.pose(decision.priority),
        frame = frameBetween(life.tile, decision.tile);
      const pm = 1 / metersPerUnit(decision.tile);
      const distance =
        Math.hypot(
          frame.x + point.x * frame.scale - decision.x,
          frame.y + point.y * frame.scale - decision.y,
        ) / pm;
      decision.travelled = Math.max(decision.travelled, distance);
      let cleared = distance > decision.clearance;
      if (!cleared && decision.travelled >= 0.5 && decision.anchor.length) {
        // On a short route, the complete rear can pass the original holding
        // anchor before travelling twice both bounding radii. A checked turn
        // away can also clear it. Return movement still uses the swept guard.
        const direction = life.scenes.travelHeading(decision.priority, true),
          scale = (life.perMeter * frame.scale) / pm;
        const extent = (body: Body) =>
          (Math.abs(body.hx * direction.hx + body.hy * direction.hy) * body.length +
            Math.abs(-body.hy * direction.hx + body.hx * direction.hy) * body.width) /
          2;
        const front = Math.max(
          ...decision.anchor.map(
            (body) => body.x * direction.hx + body.y * direction.hy + extent(body),
          ),
        );
        const rear = Math.min(
          ...life.groundBodies(decision.priority).map((body) => {
            const physical = {
              ...body,
              x: frame.x / pm + body.x * scale,
              y: frame.y / pm + body.y * scale,
              length: body.length * scale,
              width: body.width * scale,
            };
            return physical.x * direction.hx + physical.y * direction.hy - extent(physical);
          }),
        );
        cleared = rear > front + 0.15;
      }
      if (cleared) {
        this.yieldingActors.delete(m);
        return;
      }
      return decision.priority;
    };
    const holding = (life: TileLife, m: Mover, changedOnly = false) => {
      const decision = this.yieldingActors.get(m);
      const priorityLife = decision && owners.get(decision.priority);
      if (!decision || !priorityLife) return true;
      const route = priorityLife.scenes.visits.get(decision.priority)?.path;
      if (changedOnly && decision.route === route) return true;
      const waiting = life.groundBodies(m).map((body) => toRef(origin(life), body));
      const moving = priorityLife
        .groundBodies(decision.priority)
        .map((body) => toRef(origin(priorityLife), body));
      const priority = decision.priority,
        o = origin(priorityLife);
      const start = {
        x: o.x + (priority.x / priorityLife.perMeter) * o.scale,
        y: o.y + (priority.y / priorityLife.perMeter) * o.scale,
      };
      const path = priorityLife.scenes.travelPath(priority, true);
      const direction = priorityLife.scenes.travelHeading(priority, true);
      const points = path?.length
        ? path.map((point) => ({
            x: o.x + (point.x / priorityLife.perMeter) * o.scale,
            y: o.y + (point.y / priorityLife.perMeter) * o.scale,
          }))
        : [
            {
              x: start.x + direction.hx * decision.clearance,
              y: start.y + direction.hy * decision.clearance,
            },
          ];
      // Prove the whole retained visit path, including any later return through
      // the holding area. Linear sweeps avoid sampling long routes at each metre.
      let previous = start,
        heading = { hx: moving[0]!.hx, hy: moving[0]!.hy };
      const clear = (point: { x: number; y: number }, hx: number, hy: number) =>
        moving.every((body) => {
          const sample = {
            ...body,
            x: body.x + point.x - start.x,
            y: body.y + point.y - start.y,
            hx,
            hy,
          };
          return waiting.every((other) => !bodiesOverlap(sample, other));
        });
      for (const point of points) {
        const length = Math.hypot(point.x - previous.x, point.y - previous.y);
        if (length < 1e-8) continue;
        const hx = (point.x - previous.x) / length,
          hy = (point.y - previous.y) / length;
        const angle = Math.atan2(
            heading.hx * hy - heading.hy * hx,
            heading.hx * hx + heading.hy * hy,
          ),
          initial = Math.atan2(heading.hy, heading.hx);
        for (let turn = 0; turn <= 8; turn++) {
          const bearing = initial + (angle * turn) / 8;
          if (!clear(previous, Math.cos(bearing), Math.sin(bearing))) return false;
        }
        for (const body of moving) {
          const sample = {
            ...body,
            x: body.x + previous.x - start.x,
            y: body.y + previous.y - start.y,
            hx,
            hy,
          };
          const target = {
            x: body.x + point.x - start.x,
            y: body.y + point.y - start.y,
          };
          if (waiting.some((other) => sweptBodyOverlap(sample, target, other))) return false;
        }
        previous = point;
        heading = { hx, hy };
      }
      decision.route = route;
      return true;
    };
    const holdingCorridor = (life: TileLife, m: Mover, before: Mover) => {
      const previous = life.groundBodies(before, 0, [], m).map((body) => toRef(origin(life), body));
      return life.groundBodies(m).every((body, i) => {
        const next = toRef(origin(life), body),
          old = previous[i]!;
        return (
          Math.hypot(next.hx - old.hx, next.hy - old.hy) < 1e-8 &&
          !blocked.sweptHits(old, next) &&
          !water.sweptHits(old, next) &&
          !roadAccess.forbidden.sweptHits(old, next)
        );
      });
    };
    const passing = (m: Mover) => {
      const other = this.passingActors.get(m);
      return !!other && yielding(other) === m;
    };
    const cancelYield = (m: Mover) => {
      const decision = this.yieldingActors.get(m);
      this.yieldingActors.delete(m);
      this.failedYield.set(m, this.clock);
      if (decision) this.failedYield.set(decision.priority, this.clock);
    };
    const methods = {
      pointerPeople: (at: readonly [number, number], radiusM: number) => {
        const found = new Set<object>();
        if (!ref || radiusM <= 0) return found;
        const p = lngLatToTile(ref.tile, ...at),
          x = p.x / ref.perMeter,
          y = p.y / ref.perMeter;
        const polygon = [
          [
            { x: x - radiusM, y: y - radiusM },
            { x: x + radiusM, y: y - radiusM },
            { x: x + radiusM, y: y + radiusM },
            { x: x - radiusM, y: y + radiusM },
          ],
        ];
        const visit = (owner: object) => {
          const life = owners.get(owner);
          if (!life || !this.owns(life, owner as GroundAgent)) return;
          // Posed group members may lie in another bin or on a neighboring tile.
          if (
            occupied
              .bodies(owner)
              .some(
                (b) =>
                  !!((b.kind ?? 0) & BODY_KIND.human) &&
                  (b.x - x) ** 2 + (b.y - y) ** 2 <= radiusM ** 2,
              ) ||
            queryOnly?.bodies(owner).some((b) => (b.x - x) ** 2 + (b.y - y) ** 2 <= radiusM ** 2)
          )
            found.add(owner);
        };
        occupied.visitInArea(polygon, BODY_KIND.human, visit);
        queryOnly?.visitInArea(polygon, BODY_KIND.human, visit);
        return found;
      },
      eventDenied: (owner: object) => eventDenials.has(owner),
      parkedAhead,
      remove,
      reserveSeam,
      clearSeam,
      roadQueue,
      contact,
      makeRoomBehind,
      makeWayOut,
      yielding,
      holding,
      holdingCorridor,
      passing,
      cancelYield,
      pedestrians,
    };
    if (!this.profiler) return Object.assign(check, methods);
    return Object.assign((...args: Parameters<typeof check>) => {
      const start = this.profiler!.time();
      this.profiler!.check();
      try {
        return check(...args);
      } finally {
        this.profiler!.add('clearanceChecks', this.profiler!.time() - start);
      }
    }, methods);
  }

  /**
   * The terrain the main-thread cell packer needs, versioned by identity. Callers must not mutate
   * the returned indexes.
   */
  cellTerrain() {
    const ref = this.groundTerrain?.ref;
    const terrain = this.groundTerrain;
    if (!ref || !terrain) return undefined;
    return {
      version: terrain,
      events: this.eventGrounds,
      blocked: terrain.blocked,
      hardBlocked: terrain.hardBlocked,
      ref: { tile: ref.tile, perMeter: ref.perMeter },
      forbidden: terrain.roadAccess.forbidden,
      roads: terrain.roadAccess.roads,
      trees: terrain.trees,
    };
  }

  /** Whole ASCII cells must obey the same ground rules, even when wider than a figure. */
  groundCellGuard(toCell: (lng: number, lat: number) => [number, number], terrainOnly = false) {
    const ref = this.groundTerrain?.ref;
    const terrain = this.groundTerrain;
    if (!ref || !terrain) return undefined;
    return makeCellGuard(
      ref,
      terrain.roadAccess,
      terrain.trees,
      toCell,
      this.eventGrounds,
      terrain.blocked,
      terrain.hardBlocked,
      terrainOnly,
    );
  }

  /**
   * Move every tile's agents on by `dt` seconds. `gustAt(lng, lat)` is how hard the wind blows
   * in a tree's crown there (life/wind.ts strength × life/gusts.ts `gustAt`); a strong gust
   * flushes birds out of the tree. With `zoom`, only the kinds that show at it move (config.ts
   * `LIFE_ZOOM`): the others wait, unseen, until they show. With `bounds` (the view's), only
   * those near it move (`STEP_MARGIN_M`), trains aside. With `wind` (in world axes, x east and
   * y south), circling flocks drift with it; they also shelter from the rain, and take off
   * from whoever comes near, as last drawn (`visible`).
   */
  step(
    dt: number,
    gustAt?: (lng: number, lat: number) => number,
    zoom?: number,
    bounds?: LngLatBounds,
    wind?: LifeEnv['wind'],
    weather?: Pick<
      LifeEnv,
      | 'rain'
      | 'fog'
      | 'falls'
      | 'wetStreets'
      | 'rainfall'
      | 'river'
      | 'minutes'
      | 'season'
      | 'date'
      | 'folkloreDate'
      | 'today'
      | 'ahead'
      | 'sunAltitude'
      | 'cover'
      | 'windPreset'
      | 'chill'
      | 'sprouts'
      | 'storms'
      | 'flood'
      | 'slopes'
      | 'mountainRain'
      | 'thunder'
      | 'bolt'
    >,
    cellMeters = 0,
    cellAspect = DEFAULT_CELLS.aspect,
    effectCellMeters = cellMeters,
    pointer?: readonly [number, number],
    pointerRest?: number,
    gust?: CursorGust,
    taps?: readonly LifeTap[],
    tapPointer?: TapPointer,
    acts?: VisitorActs,
  ) {
    this.tapReceipts = undefined;
    this.kites.blow({ gustAt, wind, showers: acts?.showers });
    this.river = weather?.river ?? 0;
    this.syncSeason(weather?.season);
    if (this.seasonalConfig) for (const tile of this.tiles.values()) this.trimSeasonalStalls(tile);
    const clamped = Math.min(MAX_STEP_S, Math.max(0, dt));
    // Profiling splits the step into its sections (profile.ts `step*` stages).
    const profiler = this.profiler;
    let sectionStart = profiler?.time() ?? 0;
    const section = (stage: ProfileStage) => {
      if (!profiler) return;
      const at = profiler.time();
      profiler.add(stage, at - sectionStart);
      sectionStart = at;
    };
    // Timed playback follows accepted viewer time, while physical movement keeps its safe step.
    // Otherwise a slow drawing frame stretches the scheduled event and its displayed clock.
    if (this.played?.timing) this.played.elapsed += Math.max(0, dt);
    this.effectCellMeters = effectCellMeters;
    this.crossingCellMeters = cellMeters;
    if (clamped === 0) {
      this.resolveTaps(taps, weather?.minutes, zoom, weather?.rain ?? this.lastRain);
      this.resolveHold(acts?.hold);
      this.stepEventTaps(0, zoom);
      this.sampleFolklore(weather, 0, pointer, cellMeters);
      return;
    }
    if (bounds && this.viewContext) this.viewContext = { ...this.viewContext, bounds };
    this.clock += clamped;
    this.emojiClock += Math.max(0, dt);
    this.resolveTaps(taps, weather?.minutes, zoom, weather?.rain ?? this.lastRain);
    const resting = !!this.signalRest && inHours(weather?.minutes, this.signalRest);
    if (acts?.unlit || resting || this.signalTaps?.busy) {
      const [taps, streets] = [(this.signalTaps ??= new SignalTaps()), this.signalStreets()];
      taps.rest(resting, streets);
      taps.unlight(acts?.unlit ?? [], streets);
      taps.step(streets);
    }
    if (weather?.fog || (weather?.rainfall ?? 0) > DRIVE.downpour.from)
      this.fogMoods.step(weather?.fog, this.streetsIn(bounds));
    if (gust?.roll !== undefined) this.blow(gust, gust.roll);
    else if (this.blown?.over(this.clock)) this.blown = undefined;
    this.resolveHold(acts?.hold);
    if (this.still.size || this.petting.fond.size) this.rouse();
    this.stepEventTaps(Math.max(0, dt), zoom);
    this.shower(acts?.showers, zoom, cellMeters);
    this.shine(acts?.light, weather?.minutes);
    this.repair.answer(acts?.repair);
    this.fire.answer(acts?.fire);
    this.notice(acts?.heard, weather?.sunAltitude, bounds);
    this.pruneRetired();
    if (!this.tiles.size) {
      this.folklore.clear(true);
      this.arrivals.clear();
      if (!this.retired.size) {
        this.buyers.clear();
        this.outings.clear();
      }
      return;
    }
    if (this.emergencyDispatch) {
      this.emergencyRegions = [
        ...this.emergencyOwners()
          .filter((o) => [...this.tiles.values()].includes(o.life))
          .map((o) => tileToLngLat(o.life.tile, o.mover)),
        ...this.emergencyRouter!.network.targets.filter(
          (t) => t.kind === 'fire' || t.kind === 'police',
        )
          .filter((t) =>
            [...this.tiles.values()].some((life) => {
              const p = lngLatToTile(life.tile, ...t.at);
              return inTile(p) && this.owns(life, p);
            }),
          )
          .map((t) => t.at),
      ];
    }
    const shows =
      zoom === undefined
        ? undefined
        : (kind: AgentKind) => bandVisibility(LIFE_ZOOM[kind], zoom) >= 1;
    if (this.thunder.comes(weather?.thunder) && bounds) {
      if (!shows || shows('dog')) this.barkAtThunder(bounds);
      if (weather?.bolt && (!shows || shows('person'))) {
        const [west, south, east, north] = bounds;
        const at = [(west + east) / 2, (south + north) / 2] as const;
        this.tapPeople({ at }, THUNDER.reach, THUNDER.people, 'scared');
      }
    }
    const env: LifeEnv = {
      inspecting: this.inspection?.owner,
      clock: this.clock,
      emojiTime: { clock: this.emojiClock, dt: Math.max(0, dt) },
      levels: this.outLevels,
      rain: this.lastRain,
      wind,
      effectCellMeters,
      nextSourceId: this.nextSourceId,
      ...weather,
      diagnostics: this.profiler?.lifeDiagnostics,
      cityLife: this.cityLife,
      emojiSeasons: this.seasons,
      emojiView: this.emojiView,
      ...(pointer ? { pointer: { lngLat: pointer, cellMeters } } : {}),
      ...(tapPointer ? { tapPointer } : {}),
      ...(pointer && pointerRest !== undefined ? { pointerRest } : {}),
      ...(gust ? { gust } : {}),
    };
    this.sampleFolklore(weather, Math.max(0, dt), pointer, cellMeters);
    const folklore = this.folklore.manananggal;
    if (folklore && folklore.alpha > 0.001) env.folkloreDisturber = folklore;
    const staring = this.dazzle?.staring;
    if (staring?.size) env.still = { has: (m) => this.still.has(m) || staring.has(m) };
    else if (this.still.size) env.still = this.still;
    if (this.petting.fond.size) env.fond = this.petting.fond;
    if (this.stalled.paces.size) env.stalled = this.stalled.paces;
    const event = this.procession();
    const eventScene = event && this.scenes.get(event.id);
    const groundEvent = eventScene instanceof GroundProcessionScene;
    // Global event admission needs every body rank; ordinary movement retains its normal
    // activity, view and query-only attendant rules while replaying those reservations. Whoever
    // isn't out at this hour is in nobody's way: nobody sees what a car would stop for.
    const guard = this.groundGuard(
      cellMeters,
      undefined,
      bounds,
      false,
      undefined,
      true,
      groundEvent ? eventGroundBounds(eventScene.ground) : undefined,
      shows,
    );
    const owners = [...this.tiles.values()].sort((a, b) => b.tile.z - a.tile.z);
    if (pointer) env.pointerPeople = guard.pointerPeople(pointer, POINTER.person * cellMeters);
    const called = this.comingAlong();
    if (pointer && (!shows || shows('dog'))) {
      const candidates: { mover: Mover; tile: string; index: number; distance: number }[] = [];
      for (const [key, life] of this.tiles) {
        const p = lngLatToTile(life.tile, ...pointer),
          radius = POINTER.dog * cellMeters * life.perMeter;
        for (let index = 0; index < life.movers.length; index++) {
          const m = life.movers[index]!;
          if (
            m.kind !== 'dog' ||
            called.includes(m) ||
            this.still.has(m) ||
            !this.owns(life, m) ||
            !life.visibleMover(m, this.lastLevels, this.lastCrowd) ||
            life.scenes.visits.has(m)
          )
            continue;
          const pose = life.pose(m),
            distance = (pose.x - p.x) ** 2 + (pose.y - p.y) ** 2;
          if (distance < radius ** 2)
            candidates.push({
              mover: m,
              tile: key,
              index,
              distance: distance / life.perMeter ** 2,
            });
        }
      }
      candidates.sort(
        (a, b) =>
          a.distance - b.distance ||
          a.mover.rank - b.mover.rank ||
          a.tile.localeCompare(b.tile) ||
          a.index - b.index,
      );
      const others = candidates.slice(0, Math.max(0, 2 - called.length));
      env.pointerDogs = new Set([...called, ...others.map((c) => c.mover)]);
    }
    const ownerAt = (source: TileLife, p: { x: number; y: number }) =>
      owners.find((life) => {
        const f = frameBetween(source.tile, life.tile);
        const q = { x: f.x + p.x * f.scale, y: f.y + p.y * f.scale };
        return inTile(q) && this.owns(life, q);
      });
    const seamQueue = (source: TileLife, m: Mover) => {
      if (m.kind !== 'vehicle') return false;
      const seam = seamAhead(source, m, this.covers.get(source) ?? [], 12 * source.perMeter);
      const target = seam && ownerAt(source, seam.preview);
      if (!seam || !target || target === source) return false;
      const preview = target.projectFrom(seam.preview, source, { insideTile: true });
      return !!preview && guard.roadQueue(target, preview, m);
    };
    this.junctions.begin(new Set(this.tiles.values()));
    const eligibility = new Map<TileLife, (m: Mover) => boolean>();
    const recoveries = new Map<TileLife, Set<number>>();
    const recoveryAttempts = new Set<Mover>();
    let recoveredNow: Set<Mover> | undefined;
    const heldForRecovery = (life: TileLife, m: Mover) => {
      if (
        !life.scenes.transferable(m) ||
        (m.kind === 'vehicle' &&
          (life.signals.vehicleLimit(m, clamped, this.clock, { target: m.speed, cap: Infinity }) ||
            life.narrows?.holds(m) ||
            life.oncoming.holds(m) ||
            life.courtesyHeld(m, guard.pedestrians(life), clamped)))
      )
        return true;
      if (!seamQueue(life, m)) return false;
      // A mapped leader owns this queue. Its ordinary recovery remains eligible.
      this.clearSeamRecovery(m);
      return true;
    };
    if (env.flood)
      for (const tile of this.tiles.values())
        for (const m of tile.comesUnder(env.flood)) {
          guard.remove(m);
          this.takeAway(tile, m);
        }
    if (this.narrows.size)
      this.narrows.step(
        this.narrowWorld(
          !shows || shows('vehicle'),
          (life, m) => {
            guard.remove(m);
            this.dropVehicle(life, m);
          },
          bounds,
        ),
      );
    section('stepSetup');
    for (const tile of this.tiles.values()) {
      const near = this.activityNear(tile, bounds, STEP_MARGIN_M * tile.perMeter);
      const active = (m: Mover) =>
        this.owns(tile, m) &&
        (!shows || shows(m.kind)) &&
        near(m.x, m.y) &&
        (!env.levels || m.rank < moverShare(m, env.levels)) &&
        !tile.scenes.hidden(m);
      eligibility.set(tile, active);
      tile.prepareRecovery(active, env.inspecting);
    }
    for (const [m, tile] of this.queuedSeams) {
      const active = eligibility.get(tile);
      if (!active || !tile.movers.includes(m) || !this.rejectedSeams.get(m)?.queued) {
        this.clearSeamRecovery(m);
        continue;
      }
      if (env.inspecting === m || !active(m) || heldForRecovery(tile, m)) continue;
      let lines = recoveries.get(tile);
      if (!lines) recoveries.set(tile, (lines = new Set()));
      recoveryAttempts.add(m);
      if (
        tile.recoverVehicle(
          m,
          (owner, before, reserve) =>
            this.owns(tile, owner) && guard(tile, owner, before, undefined, reserve),
          this.junctions,
          lines,
          (p) => this.owns(tile, p),
          clamped,
        )
      ) {
        (recoveredNow ??= new Set()).add(m);
        this.clearSeamRecovery(m);
        this.seamWait.delete(m);
        env.diagnostics?.recovery(m, 'seam');
      }
    }
    section('stepEligibility');
    for (const tile of this.tiles.values()) tile.prepareTraffic(eligibility.get(tile)!, env.flood);
    this.junctionTraffic.begin(this.tiles.values().next().value!);
    /** Who may drive out of the part of the map that moves in this step. */
    const rim: { life: TileLife; m: Mover; near: boolean }[] = [];
    for (const tile of this.tiles.values()) {
      const band = RIM.band * tile.perMeter,
        margin = STEP_MARGIN_M * tile.perMeter,
        within = this.activityNear(tile, bounds, margin - band, band),
        near = viewIn(tile.tile, bounds, margin);
      for (const m of tile.movers)
        if (eligibility.get(tile)!(m)) {
          this.junctionTraffic.add(tile, m);
          if (bounds && m.kind === 'vehicle' && !within(m.x, m.y))
            rim.push({ life: tile, m, near: near(m.x, m.y) });
        }
    }
    const crossingGeometryChanged = this.preparedCrossingVersion !== this.crossingGeometryVersion;
    if (crossingGeometryChanged || this.dirtyCrossingConsumers.size) {
      const sources = [...this.tiles.values()];
      for (const tile of sources) {
        if (!crossingGeometryChanged && !this.dirtyCrossingConsumers.has(tile)) continue;
        const bounds = tile.junctionCrossings.bounds(this.junctions);
        tile.junctionCrossings.prepare(
          sources.filter((source) => tile.junctionCrossings.relevant(source, bounds)),
          crossingGeometryChanged ? this.crossingGeometryVersion : undefined,
          bounds,
        );
      }
      this.dirtyCrossingConsumers.clear();
      this.preparedCrossingVersion = this.crossingGeometryVersion;
    }

    for (const [key, tile] of this.tiles)
      tile.requestJunctions(
        this.junctions,
        eligibility.get(tile)!,
        this.clock,
        key,
        this.junctionTraffic,
        guard.pedestrians(tile),
      );
    this.junctions.resolve(this.clock);
    const trains = trainLimits(
      [...this.tiles.values()],
      clamped,
      this.mixedZoom ? (life, m) => this.owns(life, m) : undefined,
      env.inspecting,
    );
    crossingStates(
      [...this.tiles.values()],
      this.mixedZoom ? (life, m) => this.owns(life, m) : undefined,
      env.inspecting,
    );
    for (const life of this.tiles.values()) life.railCrossings.sweep(clamped);
    const seamLimits = new Map<Mover, SeamLimit>();
    const intents: {
      source: TileLife;
      target: TileLife;
      m: Mover;
      before: Mover;
      boundary: Mover;
    }[] = [];
    const inbound = new Map<TileLife, number>();
    const rejected = (life: TileLife, m: Mover, key: string, final = false) => {
      if (heldForRecovery(life, m)) return;
      let history = this.rejectedSeams.get(m);
      if (history?.key !== key) {
        history = { key, seconds: 0, at: -1, queued: false, final };
        this.rejectedSeams.set(m, history);
      } else if (final) history.final = true;
      if (history.at !== this.clock) {
        history.seconds += clamped;
        history.at = this.clock;
      }
      history.queued = history.seconds >= SEAMS.rejectedSeconds;
      if (history.queued) this.queuedSeams.set(m, life);
    };
    section('stepTraffic');
    const crossing: {
      source: TileLife;
      m: Mover;
      seam: NonNullable<ReturnType<typeof seamAhead>>;
    }[] = [];
    for (const source of this.tiles.values())
      for (const m of source.movers) {
        if (
          env.inspecting === m ||
          (m.kind !== 'vehicle' && m.kind !== 'boat') ||
          !eligibility.get(source)!(m) ||
          !source.scenes.transferable(m)
        )
          continue;
        const history = this.rejectedSeams.get(m);
        const pm = source.perMeter,
          k = kinematicsOf(m.vehicle);
        const length = m.vehicle ? VEHICLES[m.vehicle].length : 0;
        const reach = Math.max(
          12 * pm,
          (m.v ?? m.speed) ** 2 / (2 * k.brake * pm) + (length + 2) * pm,
        );
        // Cheap uniform-tile rejection keeps the additional work off ordinary inner-tile traffic.
        if (!this.covers.has(source) && Math.min(m.x, m.y, EXTENT - m.x, EXTENT - m.y) > reach) {
          if (history) this.clearSeamRecovery(m);
          continue;
        }
        const seam = seamAhead(source, m, this.covers.get(source) ?? [], reach);
        if (!seam) {
          this.seamWait.delete(m);
          this.seamSqueezes.delete(m);
          if (history) this.clearSeamRecovery(m);
          continue;
        }
        // Whoever has to wait for a junction before it doesn't get there yet, and doesn't keep the
        // place beyond from somebody who is on the way out of that junction.
        if (m.kind === 'vehicle' && this.waitsBefore(m, seam.distance)) {
          if (history) this.clearSeamRecovery(m);
          continue;
        }
        crossing.push({ source, m, seam });
      }
    // The first in line goes first, whatever its place in the tile's list.
    crossing.sort(
      (a, b) => a.seam.distance / a.source.perMeter - b.seam.distance / b.source.perMeter,
    );
    for (const { source, m, seam } of crossing) {
      const history = this.rejectedSeams.get(m);
      const pm = source.perMeter;
      const length = m.vehicle ? VEHICLES[m.vehicle].length : 0;
      const stops = Math.max(0, seam.distance - (length / 2 + FOLLOW.minGap) * pm);
      if (source.lots?.waits(m, seam.distance)) {
        seamLimits.set(m, { room: stops, crossing: false });
        continue;
      }
      this.profiler?.countContinuity('attempts');
      const target = ownerAt(source, seam.preview);
      let rejectionKey: string | undefined;
      if (history) {
        rejectionKey = this.seamRejectionKey(source, m, target);
        if (history.key !== rejectionKey) this.clearSeamRecovery(m);
      }
      if (!target || target === source) {
        const key = `${source.tile.z}/${source.tile.x}/${source.tile.y}/${seam.preview.line}/${seam.preview.dir}`;
        let wait = this.seamWait.get(m);
        if (wait?.key !== key) {
          wait = { key, at: source.elapsed };
          this.seamWait.set(m, wait);
        }
        if (source.elapsed - wait.at >= SEAMS.missingSeconds) continue;
      } else this.seamWait.delete(m);
      let terrain = false;
      const reject = (reason: ContinuityRejection) => {
        terrain ||= reason === 'terrain';
        this.profiler?.countContinuity(reason);
        this.profiler?.lifeDiagnostics?.tag(m, 'rejectedSeam');
        this.profiler?.lifeDiagnostics?.tag(m, `seam:${reason}`);
      };
      let preview: Mover | undefined;
      if (!target || target === source) reject('ownership');
      else if (target.population + (inbound.get(target) ?? 0) >= MAX_TILE_AGENTS)
        reject('capQuota');
      else preview = target.projectFrom(seam.preview, source, { reject, insideTile: true });
      const safe =
        preview &&
        target &&
        (m.kind === 'boat'
          ? this.boatTransfer(target, preview, m, source, seam.preview, intents)
          : guard.clearSeam(target, preview, m, reject) &&
            guard(target, preview, seam.preview, undefined, false, m, reject, source));
      if (safe && target && preview) {
        // A successful preflight ends preflight refusals. Final handover
        // refusals end only when adoption succeeds, not at its next preview.
        if (history && !history.final) this.clearSeamRecovery(m);
        guard.reserveSeam(target, preview, m);
        inbound.set(target, (inbound.get(target) ?? 0) + 1);
        intents.push({ source, target, m, before: { ...m }, boundary: seam.preview });
        seamLimits.set(m, { room: Infinity, crossing: true, boundary: seam.preview });
      } else {
        if (target && target !== source)
          rejected(source, m, rejectionKey ?? this.seamRejectionKey(source, m, target));
        // A corner on the border is as tight as any other: it squeezes past that one as well.
        const refused = this.rejectedSeams.get(m)?.seconds ?? 0;
        if (terrain && refused >= SQUEEZE.after) this.seamSqueezes.add(m);
        if (preview && target && m.kind === 'vehicle' && refused >= LANE.yieldAfter)
          guard.makeWayOut(target, preview, m, source);
        seamLimits.set(m, { room: stops, crossing: false });
      }
    }
    section('stepSeams');
    for (const tile of this.tiles.values()) {
      const inTile = gustAt
        ? (x: number, y: number) => gustAt(...tileToLngLat(tile.tile, { x, y }))
        : undefined;
      const near = bounds && this.activityNear(tile, bounds, STEP_MARGIN_M * tile.perMeter);
      tile.step(
        clamped,
        inTile,
        shows,
        near,
        env,
        Object.assign(
          (
            owner: GroundAgent,
            before?: GroundAgent,
            reserve?: boolean,
            reject?: (reason: ContinuityRejection) => void,
          ) => guard(tile, owner, before, undefined, reserve, owner, reject),
          {
            eventDenied: (owner: object) => guard.eventDenied(owner),
            parkedAhead: (trial: Mover, standing?: boolean) =>
              guard.parkedAhead(tile, trial, standing),
            pedestrians: guard.pedestrians(tile),
            makeRoomBehind: (trial: Mover) => guard.makeRoomBehind(tile, trial),
            contact: (mover: Mover, trial?: Mover) => guard.contact(tile, mover, trial),
            holding: (mover: Mover, changedOnly?: boolean) =>
              guard.holding(tile, mover, changedOnly),
            holdingCorridor: (mover: Mover, before: Mover) =>
              guard.holdingCorridor(tile, mover, before),
            passing: (mover: Mover) => guard.passing(mover),
            cancelYield: (mover: Mover) => guard.cancelYield(mover),
            yielding: (mover: Mover) => guard.yielding(mover),
          },
        ),
        {
          crossingGuard: true,
          boatGuard: (m, before) => this.boatSweep(tile, m, before),
          pedestrians: guard.pedestrians(tile),
          junctions: this.junctions,
          trains,
          momentView: { zoom: zoom ?? MOMENTS.zoom, cellWidth: cellMeters, cellAspect },
          seams: seamLimits,
          owns: this.covers.has(tile) ? (p) => this.owns(tile, p) : undefined,
          recoveredLines: recoveries.get(tile),
          recoveryAttempts,
          recoveredNow,
          recovered: (m) => this.clearSeamRecovery(m),
        },
      );
    }
    section('stepTiles');
    // All original owners have stepped once. New owners start stepping on the next frame.
    const effectOwners = intents.length ? new Map<Mover, TileLife>() : undefined;
    for (const { source, target, m, before, boundary } of intents) {
      // The preview is already 1 mm beyond the boundary. Do not attempt early
      // adoption while the matching nudge still leaves the cursor source-owned.
      const clipped =
        Math.hypot(m.x - boundary.x, m.y - boundary.y) <= (0.001 + 1e-8) * source.perMeter;
      if (ownerAt(source, m) !== target && !clipped) continue;
      const held = this.junctions.movement(m);
      const reject =
        this.profiler?.lifeDiagnostics &&
        ((reason: ContinuityRejection) => this.profiler!.lifeDiagnostics!.tag(m, `seam:${reason}`));
      if (
        target.adoptFrom(
          m,
          source,
          {
            nudgeM: clipped ? 0.001 : 0,
            reject,
            insideTile: true,
            crossingClock: this.clock,
            crossingMinimum: cellMeters,
          },

          (preview) =>
            inTile(preview) &&
            this.owns(target, preview) &&
            (m.kind === 'boat'
              ? this.boatTransfer(target, preview, m, source)
              : guard(target, preview, m, undefined, false, m, reject, source)),
        )
      ) {
        this.profiler?.countContinuity('transfers');
        this.clearSeamRecovery(m);
        if (this.seamSqueezes.delete(m)) target.squeezes.add(m);
        effectOwners!.set(m, target);
        if (held) {
          this.junctions.rebind(
            m,
            target,
            [...this.tiles].find(([, life]) => life === target)![0],
            source,
          );
          this.dirtyCrossingConsumers.add(target);
        }
        guard.remove(m);
        if (m.kind === 'vehicle') guard(target, m, m);
      } else {
        // A final pose/clearance check can fail after a bend or another actor's accepted step.
        this.profiler?.lifeDiagnostics?.tag(m, 'rejectedSeam');
        rejected(source, m, this.seamRejectionKey(source, before, target), true);
        // Keep the original owner at its last safe pose instead of hiding it beyond the seam.
        restoreMover(m, before);
        m.v = 0;
        guard.remove(m);
        if (m.kind === 'vehicle') guard(source, m);
      }
    }
    // Whoever comes along goes on into the next tile, so the visitor can lead them around the city.
    for (const dog of called) {
      const source = owners.find((life) => life.movers.includes(dog));
      const target = source && ownerAt(source, dog);
      if (!target || target === source) continue;
      const moved = target.adoptFrom(
        dog,
        source,
        { insideTile: true, crossingClock: this.clock, crossingMinimum: cellMeters },
        (preview) =>
          this.owns(target, preview) &&
          guard(target, preview, dog, undefined, false, dog, undefined, source),
      );
      if (moved) guard.remove(dog);
    }
    for (const tile of this.tiles.values())
      tile.finishEffects(this.clock, clamped, wind, effectOwners, gust);
    // Trains run on from tile to tile; one leaving the tiles on screen is gone.
    let leaving: { from: TileLife; m: Mover }[] | undefined;
    for (const tile of this.tiles.values()) {
      for (const m of tile.takeLeavers(
        this.mixedZoom ? (m) => trains.has(m) && !this.owns(tile, m) : undefined,
      ))
        (leaving ??= []).push({ from: tile, m });
    }
    for (const { from, m } of leaving ?? []) {
      const dx = m.x < 0 ? -1 : m.x >= EXTENT ? 1 : 0;
      const dy = m.y < 0 ? -1 : m.y >= EXTENT ? 1 : 0;
      const destinations = this.mixedZoom
        ? [...this.tiles.values()].sort((a, b) => b.tile.z - a.tile.z)
        : this.tiles.values();
      for (const next of destinations) {
        const { tile } = next;
        if (this.mixedZoom) {
          if (next === from) continue;
          const f = frameBetween(from.tile, tile);
          const p = { x: f.x + m.x * f.scale, y: f.y + m.y * f.scale };
          if (!inTile(p) || !this.owns(next, p)) continue;
          if (tile.z === from.tile.z) next.adopt(m, dx, dy);
          else {
            // takeLeavers releases array ownership; restore it for transactional zoom admission.
            from.movers.push(m);
            if (!next.adoptFrom(m, from, { snapM: TRAIN.handover })) from.release(m);
          }
          break;
        }
        if (tile.z === from.tile.z && tile.x === from.tile.x + dx && tile.y === from.tile.y + dy) {
          next.adopt(m, dx, dy);
          break;
        }
      }
    }
    section('stepTransfers');
    if (!shows || shows('train')) this.stepArrivals(clamped);
    this.retireStalled();
    for (const { life, m, near } of rim)
      if (!eligibility.get(life)!(m)) this.leaveRim(life, m, near);
    if (bounds && (!shows || shows('vehicle')))
      this.newcomers.step(clamped, () => this.newcomerWorld(bounds, guard, eligibility));
    if (this.lifted.size) this.setDown(guard);
    this.admitBirths(clamped);
    if (this.emergencyDispatch && (!shows || shows('vehicle')) && this.viewContext) {
      const owners = this.emergencyOwners();
      this.emergencyDispatch.step(
        clamped,
        owners,
        ({ life, mover }) =>
          [...this.tiles.values()].includes(life) &&
          life.movers.includes(mover) &&
          this.owns(life, mover) &&
          !!eligibility.get(life)?.(mover) &&
          !this.inspection?.held(mover) &&
          !life.scenes.hidden(mover),
        ({ life, mover }) => outsideView(life, life.groundBodies(mover), this.viewContext!, 0),
        ({ life, mover }) => {
          const stop = life.emergencyArrival(mover);
          return (
            !!stop &&
            stop.remaining <= EMERGENCY.arrivalM &&
            (mover.v ?? 0) <= 0.1 * life.perMeter &&
            Math.abs(life.offsetOf(mover) - stop.curb) <= EMERGENCY.curbToleranceM
          );
        },
        (request) => this.spawnEmergency(request),
        (owner) => this.releaseEmergency(owner),
      );
    }
    if (!this.service.idle && (!shows || shows('vehicle'))) this.service.step(clamped);
    this.retainCrossingClaims();
    this.crossingReservations.resolve();
    if (this.seasonalConfig) for (const tile of this.tiles.values()) this.trimSeasonalStalls(tile);
    this.lots.step(clamped, guard, zoom, bounds, weather?.minutes);
    section('stepTail');
    this.stepPeddlers(clamped, zoom, env);
    const near = zoom === undefined || zoom >= LIFE_ZOOM.person.min;
    if (!this.buyers.idle && near) this.buyers.step(clamped, guard);
    if (!this.outings.idle) this.outings.step(clamped, guard, near);
    this.works?.step(clamped, env, zoom, this.viewContext);
    this.greeting?.step(clamped, env, zoom);
    if (zoom === undefined || zoom >= MOMENTS.zoom)
      this.roadTalk.step(this.tiles.values(), {
        ...(env.today !== undefined && { day: env.today + (env.ahead ?? 0) }),
        ...{ crews: this.crewAsphalt, clock: this.emojiClock },
      });
    this.repair.step();
    this.fire.step(clamped);
    this.branches.step(clamped, env, zoom, gustAt);
    this.rescue.step(clamped, env, zoom);
    this.stalled.step(clamped, env, zoom, bounds);
    this.enforcers.step(clamped, env, bounds);
    this.crash?.step(clamped, env, zoom);
    this.waders.step(env, zoom, bounds);
    this.worksEnv = env;
    section('stepPeddlers');
    if (this.profiler)
      for (const [key, life] of this.tiles)
        for (const m of life.movers) {
          const diagnostics = this.profiler.lifeDiagnostics;
          if (!this.profiler.tracing(m) && !diagnostics?.tracks(m)) continue;
          const [lng, lat] = tileToLngLat(life.tile, life.pose(m));
          if (diagnostics?.position(m, lng, lat, key)) {
            if (this.seamWait.has(m)) diagnostics.tag(m, 'rejectedSeam');
            if (life.junctionFootprint(m)) diagnostics.tag(m, 'junctionFootprint');
          }
          this.profiler.traceTraveler(m, { at: this.clock, tile: key, event: 'step', lng, lat });
        }
  }

  private boatTransfer(
    target: TileLife,
    preview: Mover,
    identity: Mover,
    source: TileLife,
    before = identity,
    reserved: readonly { source: TileLife; target: TileLife; m: Mover }[] = [],
  ) {
    if (preview.boatShift === undefined) return this.boatRoom(target, preview, identity, reserved);
    const frame = frameBetween(source.tile, target.tile),
      pose = source.pose(before);
    const start = {
      ...preview,
      x: frame.x + pose.x * frame.scale,
      y: frame.y + pose.y * frame.scale,
      hx: pose.hx,
      hy: pose.hy,
      boatShift: undefined,
    };
    return this.boatSweep(target, preview, start, identity, reserved);
  }

  /** Cursor detours require proven complete water coverage at every swept pose. */
  private boatSweep(
    life: TileLife,
    mover: Mover,
    before = mover,
    identity = mover,
    reserved: readonly { source: TileLife; target: TileLife; m: Mover }[] = [],
  ) {
    const terrain = this.groundTerrain;
    if (!terrain || !terrain.water.polygons.length) return false;
    const o = terrain.origins.get(life)!;
    const a = life.pose(before),
      b = life.pose(mover);
    const steps = Math.max(
      1,
      Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / life.perMeter / 0.3),
      Math.ceil(Math.hypot(b.hx - a.hx, b.hy - a.hy) * 12),
    );
    for (let i = 0; i <= steps; i++) {
      const t = i / steps,
        hx = a.hx + (b.hx - a.hx) * t,
        hy = a.hy + (b.hy - a.hy) * t;
      const norm = Math.hypot(hx, hy) || 1;
      const sample = {
        ...mover,
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        hx: hx / norm,
        hy: hy / norm,
      };
      delete sample.boatShift; // The sample coordinates already contain the accepted offset.
      const bodies = life.groundBodies(sample).map((body) => ({
        ...body,
        x: o.x + body.x * o.scale,
        y: o.y + body.y * o.scale,
        length: body.length * o.scale,
        width: body.width * o.scale,
      }));
      if (
        terrain.blocked.hits(bodies) ||
        !terrain.water.contains(bodies) ||
        !this.boatRoom(life, sample, identity, reserved)
      )
        return false;
    }
    return true;
  }

  private boatRoom(
    target: TileLife,
    preview: Mover,
    identity: Mover,
    reserved: readonly { source: TileLife; target: TileLife; m: Mover }[],
  ) {
    const bodies = target.groundBodies(preview);
    for (const life of this.tiles.values()) {
      const f = frameBetween(life.tile, target.tile);
      const scale = (f.scale * life.perMeter) / target.perMeter;
      for (const m of life.movers) {
        if (m === identity || m.kind !== 'boat' || !this.owns(life, m)) continue;
        const other = life.groundBodies(m).map((b) => ({
          ...b,
          x: f.x / target.perMeter + b.x * scale,
          y: f.y / target.perMeter + b.y * scale,
          length: b.length * scale + FOLLOW.minGap * 2,
          width: b.width * scale,
        }));
        if (bodies.some((a) => other.some((b) => bodiesOverlap(a, b)))) return false;
      }
    }
    for (const intent of reserved) {
      if (intent.m.kind !== 'boat' || intent.target !== target) continue;
      const projected = target.projectFrom(intent.m, intent.source);
      if (
        projected &&
        bodies.some((a) => target.groundBodies(projected).some((b) => bodiesOverlap(a, b)))
      )
        return false;
    }
    return true;
  }
  /**
   * A vehicle that fixed obstacles have held for `STALL.terrainSeconds` (a mapped road narrower
   * than its traffic, say), or that the guard has refused every move for `STALL.anySeconds` (two
   * bodies locked together), would hold up everyone behind it for good. It leaves once nobody
   * can see it go. Waiting at a signal or in a queue isn't refused movement and doesn't count.
   */
  private retireStalled() {
    const view = this.viewContext;
    if (!view) return;
    for (const life of this.tiles.values())
      for (let i = life.movers.length - 1; i >= 0; i--) {
        const m = life.movers[i]!;
        if (
          m.kind === 'vehicle' &&
          ((m.terrainWait ?? 0) >= STALL.terrainSeconds ||
            (m.guardWait ?? 0) >= STALL.anySeconds) &&
          this.owns(life, m) &&
          outsideView(life, life.groundBodies(m), view, 0)
        ) {
          if (m.emergency) this.releaseEmergency({ life, mover: m });
          else {
            life.release(m);
            if (!m.service) this.newcomers.owe(m.rank);
          }
        }
      }
  }

  /** Who drives into the part of the map that moves, for those who drove out of it. */
  readonly newcomers = new Newcomers<TileLife>();
  /**
   * Past the rim (`STEP_MARGIN_M`) nothing moves. A vehicle that gets there would stand until the
   * view comes nearer, and the next one on top of it: it leaves instead, as nobody can see it go,
   * and somebody else drives in, but for one that only drove away from somebody who helps.
   */
  private leaveRim(life: TileLife, m: Mover, near: boolean) {
    if (onDuty(m) || m.train || this.inspection?.held(m) || this.inspection?.follows(m)) return;
    if (!this.owns(life, m) || !life.movers.includes(m)) return;
    this.dropVehicle(life, m);
    if (near) this.newcomers.owe(m.rank);
  }
  private newcomerWorld(
    bounds: LngLatBounds,
    guard: WorldGroundGuard,
    moves: ReadonlyMap<TileLife, (m: Mover) => boolean>,
  ): NewcomerWorld<TileLife> {
    const tiles = [...this.tiles.values()],
      margin = STEP_MARGIN_M - RIM.band - RIM.gap;
    return {
      part: `${bounds.join()}/${[...this.tiles.keys()].join()}`,
      pace: () => {
        let v = 0,
          wanted = 0;
        for (const life of tiles)
          for (const m of life.movers)
            if (m.kind === 'vehicle' && moves.get(life)?.(m)) {
              v += (m.v ?? m.speed) / life.perMeter;
              wanted += m.speed / life.perMeter;
            }
        return wanted ? v / wanted : 1;
      },
      ways: () =>
        tiles.flatMap((life) => {
          const rect = viewRect(life, { bounds, spawnMarginM: 0 }, margin),
            pm = life.perMeter,
            { geo } = life;
          const box = { x0: rect.x0 * pm, y0: rect.y0 * pm, x1: rect.x1 * pm, y1: rect.y1 * pm };
          return [...geo.kinds].flatMap((kind, line) =>
            kind > LifeLine.roadMinor || geo.navigationOnly?.[line]
              ? []
              : crossings(
                  {
                    points: geo.coords,
                    first: geo.starts[line]!,
                    last: geo.starts[line + 1]! - 1,
                    oneway: geo.oneway?.[line] ?? 0,
                    kind: kind as LifeLine,
                  },
                  box,
                ).map((way) => ({ ...way, life, line })),
          );
        }),
      enter: ({ life, line, distance, dir }, rank, rng) => {
        if (life.movers.length >= MAX_TILE_AGENTS) return false;
        const m = life.newcomer(line, distance, dir, rank, rng),
          room = NEWCOMERS.room * life.perMeter;
        if (
          !m ||
          !inTile(m) ||
          !this.owns(life, m) ||
          life.trapped(m) ||
          !life.junctionIndex.canSpawnVehicle(m) ||
          life.narrows?.inside(m) ||
          !outsideView(life, life.groundBodies(m), { bounds, spawnMarginM: 0 }, RIM.near) ||
          life.movers.some(
            (o) => o.kind === 'vehicle' && Math.abs(o.x - m.x) < room && Math.abs(o.y - m.y) < room,
          ) ||
          !guard(life, m)
        )
          return false;
        life.movers.push(m);
        return true;
      },
    };
  }

  private admitBirths(dt: number) {
    const context = {
      view: this.viewContext,
      lives: [...this.tiles.values()],
      credit: this.birthCredit,
      cursor: this.birthCursor,
      owns: (life: TileLife, point: { x: number; y: number }) => this.owns(life, point),
      guard: (life: TileLife) => {
        // Ground actors stay within their buffered owner and adjacent tiles. Include every
        // overlapping coarse/fine owner in a full one-tile halo; trains/boats check globally.
        const region = new Set(
          [...this.tiles.values()].filter((other) => {
            const f = frameBetween(other.tile, life.tile);
            return (
              f.x < 2 * EXTENT &&
              f.y < 2 * EXTENT &&
              f.x + EXTENT * f.scale > -EXTENT &&
              f.y + EXTENT * f.scale > -EXTENT
            );
          }),
        );
        return this.groundGuard(0, undefined, undefined, true, region);
      },
      boatRoom: (life: TileLife, mover: Mover) => this.boatRoom(life, mover, mover, []),
      count: this.profiler && ((event: ContinuityCounter) => this.profiler!.countContinuity(event)),
    };
    admitBirths(context, dt);
    this.birthCredit = context.credit;
    this.birthCursor = context.cursor;
  }

  /** Admit complete bodies against freshly accepted ordinary births and prior dispatches. */
  private spawnEmergency(request: EmergencyRequest): EmergencyOwner | undefined {
    const view = this.viewContext,
      router = this.emergencyRouter;
    if (!view || !router) return;
    const { kind, run, attempt, station } = request,
      craft = emergencyCraft(kind),
      spec = VEHICLES[craft];
    const seed = hashString(`${kind}/${run}/${attempt}`),
      candidates: (EmergencyOwner & { stationEntry: boolean })[] = [];
    const path =
      kind === 'fire' && station && request.target
        ? router.path(router.targets.get(station)!.at, request.target)
        : undefined;
    for (const life of [...this.tiles.values()].sort(
      (a, b) => a.tile.z - b.tile.z || a.tile.x - b.tile.x || a.tile.y - b.tile.y,
    )) {
      if (life.population >= MAX_TILE_AGENTS) continue;
      for (let line = 0; line < life.geo.kinds.length; line++) {
        const rule = spawnRules[life.geo.kinds[line]! as LifeLine].find(
          (r) => r.kind === 'vehicle',
        );
        if (!rule) continue;
        for (const dir of [1, -1] as const) {
          if (life.geo.oneway?.[line] && life.geo.oneway[line] !== dir) continue;
          const baseSpeedMps =
            (rule.speed[0] + ((rule.speed[1] - rule.speed[0]) * seed) / 0x1_0000_0000) * spec.speed;
          const m: Mover = {
            kind: 'vehicle',
            vehicle: craft,
            line,
            dir,
            from: life.geo.starts[line]!,
            d: 0,
            speed: baseSpeedMps * life.perMeter,
            v: 0,
            paint: kind === 'ambulance' ? 11 : kind === 'police' ? 5 : 3,
            lane: 0,
            pause: 0,
            rank: 0,
            x: 0,
            y: 0,
            hx: 1,
            hy: 0,
            routing: { seed, turns: 0 },
            emergency: {
              id: `${kind}/${run}`,
              kind,
              phase: kind === 'police' ? 'patrol' : 'responding',
              lights: kind !== 'police',
              baseSpeedMps,
              remaining: 0,
              offscreen: 0,
              run,
              ...(station && { station }),
              ...(request.target && { target: request.target }),
            },
          };
          const distances = entryDistances(
            life,
            m,
            view,
            Math.max(BIRTHS.margin, view.spawnMarginM) + spec.length / 2 + 1,
          );
          if (station) {
            const target = router.targets.get(station)!;
            if (life.geo.lineIds?.[line] === hashString(target.road)) {
              const p = lngLatToTile(life.tile, ...target.at),
                c = life.geo.coords;
              let along = 0;
              for (let v = life.geo.starts[line]!; v < life.geo.starts[line + 1]! - 1; v++) {
                const ax = c[v * 2]!,
                  ay = c[v * 2 + 1]!,
                  dx = c[v * 2 + 2]! - ax,
                  dy = c[v * 2 + 3]! - ay,
                  length = Math.hypot(dx, dy);
                const t = length
                  ? Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / length ** 2))
                  : 0;
                if (Math.hypot(p.x - ax - t * dx, p.y - ay - t * dy) <= 3 * life.perMeter)
                  distances.unshift({ line, distance: along + t * length });
                along += length;
              }
            }
          }
          for (const entrance of distances) {
            const candidate = life.placeSeed({ ...m, line: entrance.line }, entrance.distance);
            if (
              !candidate ||
              !inTile(candidate) ||
              !this.owns(life, candidate) ||
              !outsideView(
                life,
                life.birthBodies(candidate),
                view,
                Math.max(BIRTHS.margin, view.spawnMarginM),
              )
            )
              continue;
            const point = tileToLngLat(life.tile, candidate),
              heading = [candidate.hx, candidate.hy] as const;
            if (kind === 'ambulance') {
              const route = router.routeAt(point, 'hospital', heading);
              if (!route || route.cost < EMERGENCY.approachM) continue;
              candidate.emergency = { ...candidate.emergency!, target: route.target.id };
            } else if (
              kind === 'fire' &&
              (!path?.length ||
                !router
                  .positions(point, heading)
                  .some((p) =>
                    path.some(
                      (leg) =>
                        leg.edge === p.edge &&
                        leg.dir === p.dir &&
                        (p.t - leg.fromT) * p.dir >= -0.03 &&
                        (leg.toT - p.t) * p.dir >= -0.03,
                    ),
                  ))
            )
              continue;
            if (
              kind === 'fire' &&
              (router.routeAt(point, request.target!, heading)?.cost ?? 0) < EMERGENCY.approachM
            )
              continue;
            candidates.push({
              life,
              mover: candidate,
              stationEntry:
                !!station &&
                Math.hypot(
                  ...(() => {
                    const p = lngLatToTile(life.tile, ...router.targets.get(station)!.at);
                    return [candidate.x - p.x, candidate.y - p.y] as [number, number];
                  })(),
                ) <=
                  3 * life.perMeter,
            });
          }
        }
      }
    }
    if (!candidates.length) return;
    const preferred = candidates.filter((c) => c.stationEntry),
      choices = preferred.length
        ? [...preferred, ...candidates.filter((c) => !c.stationEntry)]
        : candidates;
    const comeIn = this.comingIn();
    for (let i = 0; i < Math.min(32, choices.length); i++) {
      const owner = choices[(preferred.length ? i : seed + i) % choices.length]!;
      if (comeIn(owner.life, owner.mover)) return owner;
    }
  }
  /** Puts a vehicle that comes in unseen into the traffic, if there is room for it where it is. */
  private comingIn() {
    let guard: ReturnType<LifeWorld['groundGuard']> | undefined;
    const context = {
      lives: [...this.tiles.values()],
      credit: 0,
      cursor: 0,
      owns: (life: TileLife, point: { x: number; y: number }) => this.owns(life, point),
      guard: () => (guard ??= this.groundGuard(0, undefined, undefined, true)),
      boatRoom: () => false,
    };
    // With `as`, it is somebody we know, who goes on from there.
    return (life: TileLife, mover: Mover, as = mover) => {
      if (!birthFits(context, life, mover, context.guard())) return false;
      life.movers.push(as === mover ? mover : Object.assign(as, mover));
      guard!(life, as);
      return true;
    };
  }

  /** Connected running routes share an arrival clock, including duplicated buffered lines. */
  private arrivalRoutes() {
    const tileKey = [...this.tiles.keys()].join('|');
    if (this.railTopology?.key === tileKey) return this.railTopology.routes;
    const lines: { life: TileLife; line: number; id: number; ends: string[] }[] = [];
    const ends = new Map<string, number>();
    const ids = new Map<number, number>();
    const parents: number[] = [];
    const root = (i: number): number => {
      while (parents[i] !== i) {
        parents[i] = parents[parents[i]!]!;
        i = parents[i]!;
      }
      return i;
    };
    for (const life of this.tiles.values())
      for (let line = 0; line < life.geo.kinds.length; line++) {
        if (life.geo.kinds[line] !== LifeLine.rail) continue;
        const id =
          life.geo.lineIds?.[line] ??
          hashString(`${life.tile.z}/${life.tile.x}/${life.tile.y}/${line}`);
        const endpoint = (v: number) => {
          // Quantize world Mercator coordinates at roughly one meter, independent of tile zoom.
          const scale = MERCATOR_METERS / (EXTENT * 2 ** life.tile.z);
          return `${Math.round((life.tile.x * EXTENT + life.geo.coords[v * 2]!) * scale)}/${Math.round((life.tile.y * EXTENT + life.geo.coords[v * 2 + 1]!) * scale)}`;
        };
        const entry = {
          life,
          line,
          id,
          ends: [endpoint(life.geo.starts[line]!), endpoint(life.geo.starts[line + 1]! - 1)],
        };
        const index = lines.length;
        parents.push(index);
        lines.push(entry);
        const same = ids.get(id);
        if (same !== undefined) parents[root(index)] = root(same);
        else ids.set(id, index);
        for (const key of entry.ends) {
          const other = ends.get(key);
          if (other !== undefined) parents[root(index)] = root(other);
          else ends.set(key, index);
        }
      }
    const routes = new Map<number, typeof lines>();
    lines.forEach((line, i) => {
      const key = root(i),
        route = routes.get(key);
      if (route) route.push(line);
      else routes.set(key, [line]);
    });
    this.railTopology = { key: tileKey, routes: [...routes.values()] };
    return this.railTopology.routes;
  }

  /** Trains that have been looked at once (`stepArrivals`). */
  private readonly metTrains = new WeakSet<Mover>();
  private stepArrivals(dt: number) {
    const keep = new Set<string>();
    const lives = [...this.tiles.values()],
      view = this.viewContext,
      owns = this.trainOwner();
    if (view)
      for (const { life, m } of runningTrains(lives, owns)) {
        if (this.metTrains.has(m)) continue;
        this.metTrains.add(m);
        // One that starts out of sight and doesn't come by would only keep the next one waiting.
        if (
          outsideView(life, life.birthBodies(m), view, view.spawnMarginM) &&
          secondsToView(lives, life, m, view, owns) === Infinity
        )
          life.release(m);
      }
    const known = [...this.arrivals];
    for (const route of this.arrivalRoutes()) {
      const ids = new Set(route.map((r) => r.id));
      const key = [...ids].sort((a, b) => a - b).join('/');
      keep.add(key);
      let clock = this.arrivals.get(key);
      if (!clock) {
        const rng = random(hashString(key) ^ 0x47bd5c31);
        // A step to the side only adds some track to a route, or takes some off.
        const same = known.find(([other]) => other.split('/').some((id) => ids.has(+id)))?.[1];
        const left = between(rng, view ? TRAIN.first : TRAIN.arrivals);
        this.arrivals.set(key, (clock = same ? { ...same } : { rng, left, occupied: false }));
      }
      const occupied = route.some((r) =>
        r.life.movers.some((m) => m.train && m.line === r.line && this.owns(r.life, m)),
      );
      if (occupied) {
        clock.occupied = true;
        continue;
      }
      if (clock.occupied) {
        clock.left = between(clock.rng, TRAIN.arrivals);
        clock.occupied = false;
      }
      clock.left -= dt * (this.lastLevels?.train ?? 1);
      if (clock.left > 0) continue;
      // Try the longest track fragments first; short isolated tracks cannot hold a train.
      const meters = (r: (typeof route)[number]) => r.life.lineLength(r.line) / r.life.perMeter;
      const ordered = [...route].sort((a, b) => meters(b) - meters(a) || a.id - b.id);
      const { rng } = clock;
      const arrives = (suits?: (life: TileLife, m: Mover) => boolean) =>
        ordered.some(({ life, line }) =>
          life.arrive(
            line,
            rng,
            this.covers.has(life) ? (m) => this.owns(life, m) : undefined,
            suits && ((m) => suits(life, m)),
          ),
        );
      const [soonest, latest] = TRAIN.approach;
      let comes = false;
      // It comes from out of sight and through the view, wherever the track runs through that.
      const arrived = view
        ? arrives((life, m) => {
            const seconds = secondsToView(lives, life, m, view, owns);
            comes ||= seconds < Infinity;
            return seconds >= soonest && seconds <= latest;
          }) ||
          // Or whichever comes through it at all: nobody needs one that doesn't.
          (comes && arrives((life, m) => secondsToView(lives, life, m, view, owns) < Infinity))
        : arrives();
      clock.left = arrived ? between(clock.rng, TRAIN.arrivals) : 10;
      clock.occupied = arrived;
    }
    for (const key of this.arrivals.keys()) if (!keep.has(key)) this.arrivals.delete(key);
  }

  /** Host commands use the current route to retain only compatible ordinary drawables. */
  processionRoute(id: string | undefined) {
    return id ? this.scenes.get(id)?.route : undefined;
  }
  /** The city's processions (its `<slug>.processions.json`). */
  setProcessions(routes: readonly ProcessionRoute[]) {
    this.played = undefined;
    this.live = undefined;
    this.suspendedLiveOwners = undefined;
    this.releaseEventActors();
    this.eventGrounds = groundsForRoutes(routes);
    this.eventRoutes = routes;
    this.scenes.clear();
    for (const route of routes)
      this.scenes.set(
        route.id,
        route.kind === 'fluvial' ? new ProcessionScene(route) : new GroundProcessionScene(route),
      );
    this.reconcileEventTraffic();
  }

  /** Play a procession from its start, as a time-lapse (`ProcessionScene.playDuration`). */
  play(id: string, timing?: EventTiming): boolean {
    if (!this.scenes.has(id)) return false;
    this.eventTaps?.clear();
    this.eventTaps = undefined;
    if (!this.played && this.live) {
      const scene = this.scenes.get(this.live.id);
      this.suspendedLiveOwners = {
        ...this.live,
        owners: new Map(this.eventOwners),
        ...(scene instanceof GroundProcessionScene &&
          scene.route.kind === 'mass' && {
            adoption: { scene, state: scene.saveAdoption() },
          }),
      };
    }
    const adopted = this.handover(id);
    this.played = { id, start: this.clock, elapsed: 0, timing };
    this.releaseEventActors(false, adopted);
    this.reconcileEventTraffic();
    return true;
  }

  stop() {
    if (this.played) this.finishPlayback();
  }

  private finishPlayback() {
    const scene = this.played && this.scenes.get(this.played.id);
    if (this.played?.id !== this.live?.id && scene instanceof GroundProcessionScene) scene.reset();
    this.played = undefined;
    this.releaseEventActors(false);
    const saved = this.suspendedLiveOwners;
    if (
      saved &&
      this.live &&
      saved.id === this.live.id &&
      saved.occurrence === this.live.occurrence
    ) {
      if (saved.adoption) saved.adoption.scene.restoreAdoption(saved.adoption.state);
      for (const [id, owner] of saved.owners) this.eventOwners.set(id, owner);
    }
    this.suspendedLiveOwners = undefined;
    this.reconcileEventTraffic();
  }

  private eventScope(run: ProcessionRun) {
    return run.live ? `live/${this.live?.occurrence ?? run.id}` : `play/${this.played?.start}`;
  }

  private handover(id: string) {
    const previous = this.procession();
    const next = this.scenes.get(id);
    if (
      next instanceof GroundProcessionScene &&
      next.route.kind === 'mass' &&
      previous &&
      next.route.follows === previous.id
    ) {
      const old = this.scenes.get(previous.id);
      const scope = this.eventScope(previous);
      next.adopt(
        old instanceof ProcessionScene
          ? old.arrivalCrowd(previous.progress, this.clock, scope, this.inspection)
          : this.eventAgents,
      );
      if (old instanceof ProcessionScene)
        for (const [id, owner] of old.arrivalOwners(scope)) this.eventOwners.set(id, owner);
      return true;
    } else if (next instanceof GroundProcessionScene) next.reset();
    return false;
  }

  private trimSeasonalStalls(life: TileLife) {
    const before = life.seasonalStalls.length;
    life.clearSeasonalStalls(Math.max(0, MAX_TILE_AGENTS - life.population));
    if (life.eventPopulation && life.seasonalStalls.length < before)
      this.eventTrimmedStalls.add(life);
  }

  private releaseEventActors(reset = true, retainOwners = false) {
    this.eventAgents = [];
    this.eventReservations = undefined;
    if (!retainOwners) this.eventOwners.clear();
    for (const life of this.tiles.values()) life.eventPopulation = 0;
    // Re-admit trimmed sites once capacity returns, even when season and quota agree
    // with the inputs saved before the event. Keep the shared budget during playback.
    for (const life of this.eventTrimmedStalls) this.stallInputs.delete(life);
    if (this.eventTrimmedStalls.size) this.seasonsDirty = true;
    this.eventTrimmedStalls.clear();
    if (reset)
      for (const scene of this.scenes.values())
        if (scene instanceof GroundProcessionScene) scene.reset();
  }

  /** The procession under way by its schedule, and how far through it is; or none. */
  setLive(id: string | undefined, progress = 0, occurrence?: string) {
    if (!(progress >= 0 && progress < 1)) id = undefined;
    if (id !== this.live?.id || occurrence !== this.live?.occurrence) {
      const adopted = !this.played && id ? this.handover(id) : false;
      if (!this.played) this.releaseEventActors(false, adopted);
      else {
        const old = this.live && this.scenes.get(this.live.id);
        if (this.live?.id !== this.played.id && old instanceof GroundProcessionScene) old.reset();
      }
      this.suspendedLiveOwners = undefined;
    }
    this.live = id && this.scenes.has(id) ? { id, progress, occurrence } : undefined;
    this.syncEventTaps();
    this.reconcileEventTraffic();
  }

  /** The procession to show: one being played, else a live one. */
  procession(): ProcessionRun | undefined {
    if (this.played) {
      const duration = this.scenes.get(this.played.id)!.playDuration;
      const progress =
        (this.played.timing ? this.played.elapsed : this.clock - this.played.start) / duration;
      if (progress < 1) {
        if (this.played.timing && this.played.time?.progress !== progress)
          this.played.time = { progress, value: eventTime(this.played.timing, progress) };
        return {
          id: this.played.id,
          progress,
          live: false,
          ...(this.played.time && { time: this.played.time.value }),
        };
      }
      this.finishPlayback();
    }
    return this.live && { id: this.live.id, progress: this.live.progress, live: true };
  }

  get size() {
    return this.tiles.size;
  }

  /** The same frozen/running clock used by traffic stopping and fixture colors. */
  get signalClock() {
    return this.clock;
  }

  /** Fill a walker's ordinary look with its realised canopy, preserving seated figures. */
  private umbrellaLook(
    look: PersonLook,
    walker: Walker,
    share: number,
    zoom: number,
    clock: number,
  ): PersonLook {
    if (walker.figure !== 'adult') return look;
    const want = underUmbrella(walker, share);
    const open =
      zoom >= UMBRELLA_MOTION.zoom ? this.umbrellas.look(walker, want, clock) : Number(want);
    if (open > 0) {
      if (open < 1) look.canopy = { open, figure: look.figure, paint: look.paint };
      look.figure = 'umbrella';
      look.paint = walker.canopy;
    }
    return look;
  }

  /**
   * The agents to draw at `zoom` and time of day: those whose kind shows at the zoom and who
   * are out (config.ts `activityLevels`), movers only inside their own tile (tiles overlap in their
   * buffers), at most `MAX_VISIBLE_AGENTS`, nearest `center` first. The `weather` opens
   * umbrellas (config.ts `umbrellaShare`). With `bounds` (the view's), those well outside them
   * are left out before any are placed.
   */
  visible(
    zoom: number,
    levelsOrDaylight: Activity | number,
    center: [number, number],
    weather: LifeWeather = { rain: 0, sunAltitude: 0 },
    bounds?: LngLatBounds,
    crowd = 1,
    maxAgents = MAX_VISIBLE_AGENTS,
  ): VisibleAgent[] {
    const umbrellaMotionVisible = zoom >= UMBRELLA_MOTION.zoom;
    if (umbrellaMotionVisible && !this.umbrellaMotionVisible) this.umbrellas.reset();
    this.umbrellaMotionVisible = umbrellaMotionVisible;
    // A bare number is the daylight, with no clock (config.ts `activityLevels`).
    const levels =
      typeof levelsOrDaylight === 'number' ? activityLevels(levelsOrDaylight) : levelsOrDaylight;
    this.lastLevels = levels;
    this.lastCrowd = crowd;
    this.comeOut(zoom);
    this.lastRain = weather.rain;
    this.lots.fill(levels);
    const soaked = (weather.wet ?? weather.rain) > SPRAY.wet;
    const shows = (kind: AgentKind) => bandVisibility(LIFE_ZOOM[kind], zoom) >= 1;
    const out: VisibleAgent[] = [];
    const tapOwners = this.tapSources;
    tapOwners?.begin();
    const diagnostics = this.profiler?.lifeDiagnostics;
    diagnostics?.beginVisible();
    this.actorSources.clear();
    let collectPuffs = false;
    if (shows('vehicle') && levels.vehicle > 0)
      for (const life of this.tiles.values())
        if (life.puffs.size) {
          collectPuffs = true;
          break;
        }
    const inspection = this.inspection;
    inspection?.begin(this.clock);
    const share = (owner: object) => inspection?.crowd(owner, crowd) ?? crowd;
    // Choose the plain fallback once, outside the per-actor loop.
    const normalPush: (owner: object, agent: VisibleAgent) => number = inspection
      ? (owner, agent) => {
          tapOwners?.present(owner, agent);
          return out.push(inspection.present(owner, agent));
        }
      : (owner, agent) => {
          tapOwners?.present(owner, agent);
          return out.push(agent);
        };
    const present = diagnostics
      ? (owner: object, agent: VisibleAgent) => {
          const n = normalPush(owner, agent);
          diagnostics.view(owner, out[n - 1]!);
          return n;
        }
      : normalPush;
    const push = (owner: object, agent: VisibleAgent) => {
      const cue = this.emojiMemory.cue(owner);
      if (cue?.poke) delete agent.speech;
      if (
        cue &&
        !agent.speech &&
        !agent.aboard &&
        !agent.prop &&
        (!agent.consist ||
          (agent.vehicle === 'locomotive' && cue.subject === 'driver' && cue.mood === 'honk')) &&
        (cue.poke ||
          (!agent.parked && agent.vehicle !== 'carabao' && agent.vehicle !== 'hand-tractor'))
      )
        agent.emoji = cue;
      const { people } = agent;
      if (people?.length === 1 && 'rank' in owner && !agent.aboard && !agent.vehicle) {
        const trait = traitOf(owner.rank as number);
        if (trait) agent.trait = trait;
      }
      return present(owner, agent);
    };
    let birdCues: Map<VisibleAgent, Flock> | undefined;
    const owners = zoom >= MOMENTS.zoom ? new Map<object, VisibleAgent>() : undefined;
    const balls: { agent: VisibleAgent; a: object; b: object }[] = [];
    const umbrellas = umbrellaShare(weather.rain, weather.sunAltitude);
    const umbrellasUnder = (life: TileLife, m: Mover) =>
      life.scenes.underCloud(m)
        ? umbrellaShare(
            Math.max(weather.rain, showerOver(life.scenes.clouds, m)),
            weather.sunAltitude,
          )
        : umbrellas;
    // A procession closes the river to other boats, and always shows.
    const run = this.procession();
    const scene = run && this.scenes.get(run.id)!;
    const eventTaps = this.syncEventTaps();
    const staged =
      scene instanceof GroundProcessionScene
        ? this.eventAgents
            .filter(
              (a) =>
                shows(a.kind) &&
                (!bounds ||
                  (a.lng >= bounds[0] &&
                    a.lng <= bounds[2] &&
                    a.lat >= bounds[1] &&
                    a.lat <= bounds[3])),
            )
            .slice(0, maxAgents)
            .map((raw) => {
              const a = eventTaps ? identifyEventActor({ ...raw }, eventActor(raw)!) : raw;
              const owner = this.eventOwners.get(eventActor(a)!)!;
              const agent = inspection
                ? identifyEventActor(inspection.present(owner, a), eventActor(a)!)
                : a;
              tapOwners?.present(owner, agent);
              return agent;
            })
        : scene
          ? scene.agents(run.progress, this.clock, {
              boats: shows('boat'),
              crowds: zoom >= PROCESSION.crowdZoom,
              crews: zoom >= PROCESSION.crewZoom,
              bounds,
              inspection,
              scope: this.eventScope(run),
              ...(tapOwners && {
                observe: (owner: object, agent: VisibleAgent) => {
                  tapOwners.present(owner, agent);
                },
              }),
            })
          : [];
    for (const agent of staged) agent.event = true;
    // A few of the event's people pray, wave or call out its cheers, in turns.
    if (scene && staged.length) {
      this.cheers ??= eventCheers(
        this.momentOptions?.enabled === false ? undefined : this.momentOptions?.dialogue,
      );
      assignEventCues(staged, scene.route.kind, this.clock, {
        cheers: this.cheers[scene.route.kind],
        emoji: this.emojiObserver,
      });
    }
    // Explicit reactions take precedence over the running event's background cues.
    if (eventTaps && tapOwners)
      for (const agent of staged) {
        const owner = tapOwners.owner(agent);
        if (owner) eventTaps.attach(owner, agent);
      }
    for (const life of this.tiles.values()) {
      const { tile, perMeter } = life;
      if (life.tapFeed && this.emojiClock >= life.tapFeed.until) life.tapFeed = undefined;
      if (life.tapFeed && shows('bird')) {
        const feed = life.tapFeed;
        for (const offset of feedCrumbs(feed.seed)) {
          const [lng, lat] = tileToLngLat(tile, {
            x: feed.x + offset.x * perMeter,
            y: feed.y + offset.y * perMeter,
          });
          if (
            !bounds ||
            (lng >= bounds[0] && lng <= bounds[2] && lat >= bounds[1] && lat <= bounds[3])
          )
            out.push({ kind: 'person', prop: 'event', glyph: '.', lng, lat, flap: 0 });
        }
      }
      const inView = viewIn(tile, bounds, VIEW_MARGIN_M * perMeter);
      for (const m of life.movers) {
        if (!this.owns(life, m)) continue;
        if (!shows(m.kind) || !life.visibleMover(m, levels, share(m))) continue;
        if (scene instanceof ProcessionScene && m.kind === 'boat') continue;
        if (m.x < 0 || m.x >= EXTENT || m.y < 0 || m.y >= EXTENT) continue;
        if (m.train) {
          if (this.viewContext && !outsideView(life, life.birthBodies(m), this.viewContext, 0))
            this.previouslyVisible.add(m);
          // A train is long, and there are few: all its cars, wherever its head is.
          for (const car of trainCars(life, m))
            push(m, {
              ...car,
              consist: m.train,
              ...(car.vehicle === 'locomotive' && {
                speed: inspection?.owner === m ? 0 : (m.v ?? m.speed) / perMeter,
              }),
            });
          continue;
        }
        if (!inView(m.x, m.y)) continue;
        if (this.viewContext) this.previouslyVisible.add(m);
        this.profiler?.observeVisible(m, m.kind === 'vehicle' || m.kind === 'boat');
        // Keep right, in a lane that fits the road: offset to the right of the heading (tile y
        // points down).
        const pose = life.pose(m);
        const { x, y, hx, hy } = m.swing ? swingPose(m.swing, pose) : pose;
        const [lng, lat] = tileToLngLat(tile, { x, y });
        let ahead = tileToLngLat(tile, { x: x + hx * perMeter, y: y + hy * perMeter });
        const creature = this.folklore.manananggal;
        if (m.kind === 'dog' && creature && creature.alpha > 0.001) {
          const at = lngLatToTile(tile, creature.lng, creature.lat),
            dx = at.x - x,
            dy = at.y - y,
            distance = Math.hypot(dx, dy);
          if (distance > 1e-9 && distance <= FOLKLORE.dogRadius * perMeter)
            ahead = tileToLngLat(tile, {
              x: x + (dx / distance) * perMeter,
              y: y + (dy / distance) * perMeter,
            });
        }
        if (m.vehicle) {
          const side = tileToLngLat(tile, { x: x - hy * perMeter, y: y + hx * perMeter });
          const motor =
            m.kind === 'vehicle' &&
            hasTurnSignals(m.vehicle) &&
            VEHICLES[m.vehicle].length >= STAMP_MIN_CELLS * this.effectCellMeters;
          const effects = motor ? vehicleEffects(m) : undefined;
          const stalled = this.stalled.lookOf(m);
          const lamps = motor
            ? visibleLamps(
                m.vehicle,
                effects?.brake,
                life.scenes.held(m) || emergencyParked(m) || !!stalled?.hazards,
                m.routing,
                inspection?.clock(m, this.clock) ?? this.clock,
              )
            : undefined;
          const agent: VisibleAgent = {
            kind: m.kind,
            lng,
            lat,
            ahead,
            side,
            vehicle: m.vehicle,
            paint: m.paint,
            turnSignal:
              m.kind === 'vehicle' && lamps?.kind !== 'hazard'
                ? visibleTurnSignal(
                    m.routing,
                    inspection?.clock(m, this.clock) ?? this.clock,
                    m.laneSignal ?? life.zipper.signals.get(m),
                  )
                : undefined,
            flap: 0,
          };
          if (m.kind === 'boat') {
            const wake = boatWake(zoom, (m.v ?? m.speed) / perMeter, m.pause > 0);
            if (wake !== undefined) agent.wake = wake;
          }
          if (lamps) agent.lamps = lamps;
          if (stalled?.engine) agent.engine = stalled.engine;
          if (stalled?.label) agent.fieldLabel = stalled.label;
          if (stalled?.dim) agent.dim = true;
          if (stalled?.empty) agent.empty = true;
          // From where a car has a shape, whatever is smaller.
          const blinks =
            m.kind === 'vehicle' &&
            VEHICLES.car.length >= STAMP_MIN_CELLS * this.effectCellMeters &&
            inspection?.owner !== m;
          const flash = blinks ? flashOf(m, this.clock) : undefined;
          if (flash !== undefined && !stalled) agent.flash = flash;
          if (m.roadBackoff && (m.vehicle === 'bus' || m.vehicle === 'truck')) agent.backing = true;
          const speed = (m.v ?? m.speed) / perMeter;
          if (
            m.kind === 'vehicle' &&
            hasTurnSignals(m.vehicle) &&
            speed > SPRAY.from &&
            inspection?.owner !== m &&
            (soaked || showerOver(life.scenes.clouds, m, 'wet') > SPRAY.wet)
          )
            agent.speed = speed;
          else if (m.kind === 'vehicle') {
            const wading = life.wading?.pace(m, inspection?.owner === m);
            if (wading !== undefined) agent.speed = wading;
          }
          const bump = life.humps?.under(m);
          if (bump) agent.bump = bump;
          if (m.emergency) {
            if (emergencyParked(m)) agent.parked = true;
            const beacon = emergencyBeacon(
              m.emergency,
              m.routing?.seed ?? 0,
              inspection?.clock(m, this.clock) ?? this.clock,
            );
            if (beacon) agent.beacon = beacon;
          } else if (m.siren) {
            if (emergencyParked(m)) agent.parked = true;
            agent.beacon = sirenBeacon(
              m.vehicle,
              m.routing?.seed ?? 0,
              inspection?.clock(m, this.clock) ?? this.clock,
            )!;
          }
          if (m.service && this.service.get(m.service.id)?.loading) agent.loading = true;
          if (collectPuffs && effects?.sourceId !== undefined)
            this.actorSources.set(agent, effects.sourceId);
          if (this.still.has(m)) agent.dizzy = true;
          this.lots.dress(m, agent);
          this.crash?.dress(m, agent, inspection?.clock(m, this.clock) ?? this.clock);
          push(m, agent);
          // Those who wait behind an accident have something to say as well.
          if (this.crash?.scene) owners?.set(m, agent);
        } else if (m.group) {
          const clock = inspection?.clock(m, this.clock) ?? this.clock;
          const wading = life.wading?.pace(m, inspection?.owner === m || this.still.has(m));
          // Steering and turning change the drawn facing, while every member
          // retains the centre accepted in the physical formation's frame.
          const place = (w: { lateral: number; back: number }, member: number) => {
            const wait = m.crossingWait?.waiting?.poses[member];
            if (wait) {
              const dx = (m.x - x) / perMeter + wait.x,
                dy = (m.y - y) / perMeter + wait.y;
              return {
                lateral: -hy * dx + hx * dy,
                back: -(hx * dx + hy * dy),
              };
            }
            const formation = walkerFacing(m);
            if (formation.hx === hx && formation.hy === hy)
              return { lateral: w.lateral, back: w.back };
            const wx = -formation.hy * w.lateral - formation.hx * w.back,
              wy = formation.hx * w.lateral - formation.hy * w.back;
            return { lateral: -hy * wx + hx * wy, back: -(hx * wx + hy * wy) };
          };
          const kind = lookKind(m, life.minutes);
          const people = m.group.map((w, member) =>
            this.umbrellaLook(
              {
                figure: w.figure,
                paint: w.shirt,
                ...place(w, member),
                // Standing still, feet together.
                flap:
                  (m.pause > 0 && !m.v) ||
                  (m.crossingWait?.waiting && !m.crossingWait.waiting.releasing)
                    ? 0
                    : walkFlap(m.walked ?? 0, PEOPLE.stride, w.step),
                pose: life.momentHost.pose(m, member),
                ...(kind && { kind }),
              },
              w,
              umbrellasUnder(life, m),
              zoom,
              clock,
            ),
          );
          const speech = life.momentHost.moments.speech(m) ?? life.momentHost.scenes.speech(m);
          const agent: VisibleAgent = {
            kind: m.kind,
            lng,
            lat,
            ahead,
            flap: 0,
            people,
            ...(speech && {
              speech: { ...speech, id: `${tile.z}/${tile.x}/${tile.y}:${speech.id}` },
            }),
            mappedPersonMover:
              m.kind === 'person' &&
              people.every((look) => look.figure !== 'seated' && look.figure !== 'rower')
                ? true
                : undefined,
            ...this.blown?.look(m, this.clock),
            ...(this.dazzle?.shades(m, this.clock) && { brace: true }),
            ...this.holed.soaked.look(m, this.clock),
            ...(wading !== undefined && { speed: wading }),
          };
          if (this.still.has(m)) agent.dizzy = true;
          push(m, agent);
          owners?.set(m, agent);
        } else if (m.kind === 'dog' || m.kind === 'cat') {
          // Standing, sniffing, or lying down, it keeps still.
          const purrs = this.still.has(m);
          const gaze = this.dazzle?.look(m, this.clock);
          const still = purrs || !!gaze || m.pause > 0 || life.scenes.still(m);
          const cat = m.kind === 'cat';
          // Cats sit (2) or groom (3); lying dogs use their resting silhouette (2).
          const stillFlap = cat ? (m.grooming ? 3 : 2) : m.lying ? 2 : 0;
          const stride = cat ? CAT.stride : DOG.stride;
          const flap = still ? stillFlap : Math.floor((m.walked ?? 0) / stride) & 1;
          const wading = life.wading?.pace(m, still);
          push(m, {
            kind: m.kind,
            lng,
            lat,
            ahead,
            paint: m.paint,
            flap,
            ...(still && { rest: purrs ? 'purr' : (gaze ?? petRest(m, life.scenes.still(m))) }),
            ...((m.lying || m.pause > 0) && !m.pointerDog && { resting: true }),
            ...(this.drenched?.shakes(m, this.clock) && { shakes: true }),
            ...this.holed.soaked.look(m, this.clock),
            ...(wading !== undefined && { speed: wading }),
          });
        } else {
          push(m, {
            kind: m.kind,
            lng,
            lat,
            ahead,
            flap: 0,
            mappedPersonMover: m.kind === 'person' ? true : undefined,
          });
        }
      }
      if (shows('person')) {
        for (const s of life.seasonalStalls.length ? life.allStalls() : life.stalls) {
          if (!this.owns(life, s)) continue;
          if (!vendorAttendance(s, levels, share(s)) || !inTile(s)) continue;
          if (!inView(s.x, s.y)) continue;
          const [lng, lat] = tileToLngLat(tile, s);
          const speech = life.momentHost.scenes.speech(s);
          const agent: VisibleAgent = {
            kind: 'person',
            lng,
            lat,
            ahead: tileToLngLat(tile, { x: s.x + s.hx * perMeter, y: s.y + s.hy * perMeter }),
            side: tileToLngLat(tile, { x: s.x - s.hy * perMeter, y: s.y + s.hx * perMeter }),
            vehicle: 'cart',
            covered: s.covered,
            ...(s.tarp?.open && {
              tarp: { open: s.tarp.open, ...(!s.tarp.out && { folds: true }) },
            }),
            paint: s.paint,
            flap: 0,
            ...(life.seasonalStalls.includes(s) && { season: 'stalls' }),
            people: [
              {
                figure: 'adult',
                paint: s.shirt,
                lateral: s.side,
                back: 0,
                flap: 0,
                pose: life.momentHost.pose(s),
              },
            ],
            ...this.holed.soaked.look(s, this.clock),
            ...(speech && {
              speech: { ...speech, id: `${tile.z}/${tile.x}/${tile.y}:${speech.id}` },
            }),
          };
          push(s, agent);
        }
      }
      if (shows('person')) {
        for (const g of life.gatherers) {
          if (!this.owns(life, g)) continue;
          if (g.rank >= gathererShare(g, levels) * share(g) || !inView(g.x, g.y)) continue;
          const w = g.walker;
          const figure = g.behavior === 'sit' ? 'seated' : w.figure;
          const still = g.pause > 0 || g.behavior === 'sit';
          const look = this.umbrellaLook(
            {
              figure,
              paint: w.shirt,
              lateral: 0,
              back: 0,
              // Standing still (or sitting), feet together.
              flap: still ? 0 : walkFlap(g.walked, PEOPLE.stride, w.step),
              pose: life.momentHost.pose(g) ?? (still && g.momentFacing ? 'attentive' : undefined),
            },
            w,
            // Under a little cloud all of those who stand about have one.
            life.scenes.underCloud(g) ? 1 : umbrellas,
            zoom,
            inspection?.clock(g, this.clock) ?? this.clock,
          );
          const at = (x: number, y: number) => tileToLngLat(tile, { x, y });
          if (g.carabao !== undefined) {
            // The carabao or hand tractor a pace ahead, its farmer walking beside it.
            const x = g.x + g.hx * 1.8 * perMeter;
            const y = g.y + g.hy * 1.8 * perMeter;
            const [lng, lat] = at(x, y);
            push(g, {
              kind: 'person',
              lng,
              lat,
              ahead: at(x + g.hx * perMeter, y + g.hy * perMeter),
              side: at(x - g.hy * perMeter, y + g.hx * perMeter),
              ...workAnimal(g.rank, g.carabao, levels.harvest?.tractors ?? 0),
              flap: 0,
              people: [{ ...look, lateral: 1 }],
            });
          } else {
            const wait = g.crossingWait?.waiting?.poses[0];
            const gx = g.x + (wait?.x ?? 0) * perMeter,
              gy = g.y + (wait?.y ?? 0) * perMeter;
            const [lng, lat] = at(gx, gy);
            const { hx, hy } = wait ?? g.momentFacing ?? g;
            const ahead = at(gx + hx * perMeter, gy + hy * perMeter);
            const wading = life.wading?.pace(g, still);
            const agent: VisibleAgent = {
              kind: 'person',
              lng,
              lat,
              ahead,
              flap: 0,
              ...(g.seasonal && { season: g.seasonal }),
              ...(wading !== undefined && { speed: wading }),
              people: [look],
              ...(g.buys?.holds && { holds: g.buys.holds }),
              ...(g.buys?.dropped && { dropped: at(g.buys.dropped.x, g.buys.dropped.y) }),
              ...(g.sent && outForAWhile(g, look)),
              ...(!liftable(g) && { stays: true }),
              ...this.blown?.look(g, this.clock),
              ...this.holed.soaked.look(g, this.clock),
            };
            const speech = life.momentHost.moments.speech(g) ?? life.momentHost.scenes.speech(g);
            if (speech)
              agent.speech = { ...speech, id: `${tile.z}/${tile.x}/${tile.y}:${speech.id}` };
            push(g, agent);
            owners?.set(g, agent);
          }
        }
      }
      if (zoom >= MOMENTS.zoom)
        for (const ball of life.momentHost.moments.balls()) {
          const [lng, lat] = tileToLngLat(tile, ball);
          balls.push({
            a: ball.a,
            b: ball.b,
            agent: { kind: 'person', prop: 'ball', glyph: '•', lng, lat, flap: 0 },
          });
        }
      if (bandVisibility(PARKED.zoom, zoom) >= 1) {
        for (const p of life.parked) {
          if (levels.parking && p.slot && p.share! >= levels.parking[p.slot]) continue;
          if (!this.owns(life, p)) continue;
          if (p.x < 0 || p.x >= EXTENT || p.y < 0 || p.y >= EXTENT || !inView(p.x, p.y)) continue;
          const [lng, lat] = tileToLngLat(tile, p);
          const alarm = this.alarms?.get(p);
          const rings = alarm && this.emojiClock < alarm.until;
          const agent: VisibleAgent = {
            kind: 'vehicle',
            lng,
            lat,
            ahead: tileToLngLat(tile, { x: p.x + p.hx * perMeter, y: p.y + p.hy * perMeter }),
            side: tileToLngLat(tile, { x: p.x - p.hy * perMeter, y: p.y + p.hx * perMeter }),
            vehicle: p.vehicle,
            paint: p.paint,
            parked: true,
            ...(rings && { lamps: hazard(this.emojiClock - alarm.from) }),
            flap: 0,
          };
          if (p.lot && !rings) this.lots.dress(p, agent);
          push(p, agent);
        }
      }
      // Standby trains: the tile that owns a siding draws its whole train, lamps off.
      if (shows('train')) {
        for (const p of life.standby) {
          if (!this.owns(life, p)) continue;
          const [lng, lat] = tileToLngLat(tile, p);
          push(p, {
            kind: 'train',
            lng,
            lat,
            ahead: tileToLngLat(tile, { x: p.x + p.hx * perMeter, y: p.y + p.hy * perMeter }),
            side: tileToLngLat(tile, { x: p.x - p.hy * perMeter, y: p.y + p.hx * perMeter }),
            vehicle: p.vehicle,
            paint: p.paint,
            parked: true,
            flap: 0,
          });
        }
      }
      if (!shows('bird')) continue;
      for (const flock of life.flocks) {
        if (!this.owns(life, flock)) continue;
        const spec = BIRD_SPECIES[flock.species];
        const flockCue = this.emojiMemory.cue(flock);
        const out_ = spec.nocturnal ? levels.night : levels.bird;
        if (
          flock.rank >= out_ * crowd ||
          (!inView(flock.x, flock.y) && !flyingBirdNear(flock, inView))
        )
          continue;
        const wobble = life.elapsed * 0.8;
        const sitting = flock.perched || flock.landed;
        const heading = Math.atan2(flock.hy, flock.hx);
        // Tree perching and scattered flight keep their original spread; ground has its own layout.
        const spread = birdSpread(flock);
        const peeks = peeking(flock, life.elapsed);
        const wet = (weather.wet ?? weather.rain) > BIRD_BATH.wet && weather.rain === 0;
        for (const bird of flock.birds) {
          const turn = birdTurn(flock, bird, wobble);
          const ground = isForager(bird) && flock.landed && !bird.flight;
          const peeker = peeks?.bird === bird;
          birdOffset(flock, bird, turn, peeker ? perchSpread(flock) : spread, this.birdOffset);
          const x = this.birdOffset.x + flock.x;
          const y = this.birdOffset.y + flock.y;
          if (!peeker && isCovered(flock, x, y)) continue;
          const [lng, lat] = tileToLngLat(tile, { x, y });
          const birdTime = life.elapsed;
          const waiting = bird.takeoff !== undefined && takeoffProgress(flock, bird) === 0;
          const resting = (sitting && !bird.flight) || waiting;
          const flap = resting ? 0 : Math.floor(birdTime * spec.flap + bird.phase * 2) & 1;
          const flees = !resting && !!(bird.flight ?? bird.takeoff);
          // It bursts out of the leaves, or shakes the drops off as it looks out; and it bathes.
          const { every, lasts } = BIRD_BATH;
          const bath = wet && ground && flock.bathes === 'now' && resting;
          const flutters =
            (flees && flock.cover?.stage === 'out') ||
            (peeker && Math.abs(peeks.at - 0.5) < 0.25) ||
            (bath && (birdTime + bird.phase * 7 * every) % every < lasts);
          const pose = flutters
            ? BirdPose.raised
            : resting
              ? BirdPose.perched
              : flap === 1
                ? BirdPose.raised
                : BirdPose.spread;
          // Flying, each faces a little off the flock's way; sitting, each its own way.
          const peck =
            ground && flock.feeding && bird.wait > 0 && weather.rain < BIRD_WEATHER.shelter
              ? Math.floor(birdTime * 3 + bird.phase * 7) & 1
                ? 0.25
                : -0.25
              : 0;
          const face = bird.flight
            ? Math.atan2(bird.flight.hy, bird.flight.hx)
            : bird.takeoff && flock.takeoff
              ? takeoffProgress(flock, bird) === 0
                ? bird.takeoff.face
                : Math.atan2(y - bird.takeoff.y, x - bird.takeoff.x)
              : ground
                ? bird.face + peck
                : sitting
                  ? bird.phase * 2 * Math.PI
                  : heading + (bird.phase - 0.5) * 0.6;
          const ahead = tileToLngLat(tile, {
            x: x + Math.cos(face) * perMeter,
            y: y + Math.sin(face) * perMeter,
          });
          const n = push(bird, {
            kind: 'bird',
            lng,
            lat,
            ahead,
            flap,
            bird: {
              species: flock.species,
              pose,
              ...(flees && { flees }),
              ...(flutters && { flutters }),
            },
          });
          if (flockCue) (birdCues ??= new Map()).set(out[n - 1]!, flock);
        }
      }
    }
    const withBirdCues = (admitted: VisibleAgent[]) => {
      if (!birdCues) return admitted;
      const anchors = new Map<Flock, VisibleAgent>();
      const inside = (a: VisibleAgent) =>
        !bounds ||
        (a.lng >= bounds[0] && a.lng <= bounds[2] && a.lat >= bounds[1] && a.lat <= bounds[3]);
      for (const agent of admitted) {
        const flock = birdCues.get(agent);
        if (!flock) continue;
        const prior = anchors.get(flock);
        if (!prior || (!inside(prior) && inside(agent))) anchors.set(flock, agent);
      }
      for (const [flock, agent] of anchors) agent.emoji = this.emojiMemory.cue(flock);
      return admitted;
    };
    const withBalls = (admitted: VisibleAgent[]) => {
      if (!balls.length) return admitted;
      const kept = new Set(admitted);
      // The cap counts ordinary records. Procession prefix and trains are protected.
      let count = 0;
      for (
        let i = scene instanceof GroundProcessionScene ? 0 : staged.length;
        i < admitted.length;
        i++
      )
        if (admitted[i]!.kind !== 'train') count++;
      let spare = Math.max(0, maxAgents - count);
      for (const ball of balls) {
        if (spare <= 0) break;
        const a = owners?.get(ball.a),
          b = owners?.get(ball.b);
        if (a && b && kept.has(a) && kept.has(b)) {
          admitted.push(ball.agent);
          spare--;
        }
      }
      return admitted;
    };
    const eventCount = scene instanceof GroundProcessionScene ? staged.length : 0;
    const withPeddlers = (admitted: VisibleAgent[]) => {
      if (!shows('person') || !this.peddlerWeather) return admitted;
      let speeches = admitted.filter((a) => a.speech).length,
        emojis = admitted.filter((a) => a.emoji).length;
      const extraPuffs: number[] = [];
      for (const life of this.tiles.values()) {
        const population = this.peddlers.get(life);
        if (!population) continue;
        for (const owner of population.owners) {
          if (
            admitted.length >= maxAgents ||
            !this.owns(life, { x: owner.x * life.perMeter, y: owner.y * life.perMeter })
          ) {
            population.hide(owner);
            continue;
          }
          const agent = population.visible(owner, {
            ...this.peddlerWeather,
            zoom,
            wet: life.scenes.raining,
          });
          if (
            bounds &&
            (agent.lng < bounds[0] ||
              agent.lng > bounds[2] ||
              agent.lat < bounds[1] ||
              agent.lat > bounds[3])
          ) {
            population.hide(owner);
            continue;
          }
          if (this.puffPacket.length + extraPuffs.length < PUFF.visible * PUFF_STRIDE)
            extraPuffs.push(...population.visiblePuff(owner, admitted.length));
          if (agent.speech) {
            if (speeches >= MOMENTS.scene.capacity) agent.speech = undefined;
            else speeches++;
          }
          if (agent.emoji) {
            if (emojis >= EMOJI.capacity && !agent.emoji.poke) agent.emoji = undefined;
            else emojis++;
          }
          tapOwners?.present(owner, agent);
          admitted.push(inspection ? inspection.present(owner, agent) : agent);
        }
      }
      if (extraPuffs.length) {
        const packet = new Float64Array(this.puffPacket.length + extraPuffs.length);
        packet.set(this.puffPacket);
        packet.set(extraPuffs, this.puffPacket.length);
        this.puffPacket = packet;
      }
      return admitted;
    };
    if (out.length + eventCount <= maxAgents) {
      const result = this.withBarriers(
        withPeddlers(this.withPuffs(withBirdCues(withBalls([...staged, ...out])), center, bounds)),
        zoom,
        bounds,
        maxAgents,
      );
      this.withDismissal(result, zoom, weather, center, bounds, crowd, maxAgents);
      this.withFlyways(result, zoom, weather, center, bounds, crowd, maxAgents);
      this.withKites(result, zoom, weather, bounds, maxAgents);
      this.withLots(result, zoom, weather, bounds, maxAgents);
      this.withWorks(result, zoom, bounds, owners);
      this.repair.show(result, zoom, bounds, maxAgents);
      this.branches.show(result, zoom, bounds, maxAgents);
      this.rescue.show(result, zoom, bounds, maxAgents, tapOwners);
      const admitted = inspection?.finish(result) ?? result;
      diagnostics?.admitted(admitted);
      tapOwners?.finish(admitted);
      return admitted;
    }
    const [cx, cy] = center;
    // Each one's distance worked out once, not in every comparison.
    const groups = new Map<object, { agents: VisibleAgent[]; d: number; index: number }>();
    for (let index = 0; index < out.length; index++) {
      const agent = out[index]!;
      const key = agent.consist ?? agent;
      const d = (agent.lng - cx) ** 2 + (agent.lat - cy) ** 2;
      const group = groups.get(key);
      if (group) {
        group.agents.push(agent);
        group.d = Math.min(group.d, d);
      } else groups.set(key, { agents: [agent], d, index });
    }
    const nearest = [...groups.values()].sort((a, b) => a.d - b.d);
    const kept = staged.slice();
    const selected: (typeof nearest)[number][] = [];
    let count = eventCount;
    for (const group of nearest) {
      if (group.agents[0]!.kind === 'train') {
        selected.push(group);
        continue;
      }
      if (count + group.agents.length > maxAgents) continue;
      selected.push(group);
      count += group.agents.length;
    }
    for (const group of selected.sort((a, b) => a.index - b.index)) kept.push(...group.agents);
    const result = this.withBarriers(
      withPeddlers(this.withPuffs(withBirdCues(withBalls(kept)), center, bounds)),
      zoom,
      bounds,
      maxAgents,
    );
    this.withDismissal(result, zoom, weather, center, bounds, crowd, maxAgents);
    this.withFlyways(result, zoom, weather, center, bounds, crowd, maxAgents);
    this.withKites(result, zoom, weather, bounds, maxAgents);
    this.withLots(result, zoom, weather, bounds, maxAgents);
    this.withWorks(result, zoom, bounds, owners);
    this.repair.show(result, zoom, bounds, maxAgents);
    this.branches.show(result, zoom, bounds, maxAgents);
    this.rescue.show(result, zoom, bounds, maxAgents, tapOwners);
    const admitted = inspection?.finish(result, true) ?? result;
    diagnostics?.admitted(admitted);
    tapOwners?.finish(admitted);
    return admitted;
  }

  /** Students walking home and the tricycles waiting for them, while school lets out. */
  private withDismissal(
    admitted: VisibleAgent[],
    zoom: number,
    weather: LifeWeather,
    center: [number, number],
    bounds: LngLatBounds | undefined,
    crowd: number,
    maxAgents: number,
  ) {
    const field = weather.field;
    if (field?.dismissal === undefined || bandVisibility(LIFE_ZOOM.person, zoom) < 1)
      return admitted;
    const frame = dismissalLife({
      tiles: [...this.tiles.values()].map((life) => ({ tile: life.tile, geo: life.geo })),
      after: field.dismissal,
      time: field.time,
      center,
      bounds,
      crowd,
      ...(this.mixedZoom && {
        owns: ({ geo }, p) => {
          for (const life of this.tiles.values()) if (life.geo === geo) return this.owns(life, p);
          return false;
        },
      }),
    });
    for (const agent of frame) {
      if (admitted.length >= maxAgents) break;
      admitted.push(agent);
    }
    return admitted;
  }

  /** Birds commuting to and from their roosts, seen from the same zoom as other birds. */
  private withFlyways(
    admitted: VisibleAgent[],
    zoom: number,
    weather: LifeWeather,
    center: [number, number],
    bounds: LngLatBounds | undefined,
    crowd: number,
    maxAgents: number,
  ) {
    const field = weather.field;
    if (
      !this.flyways.length ||
      field?.minutes === undefined ||
      weather.rain >= BIRD_WEATHER.shelter ||
      bandVisibility(LIFE_ZOOM.bird, zoom) < 1
    )
      return admitted;
    for (const bird of flywayBirds({
      flyways: this.flyways,
      minutes: field.minutes,
      time: field.time,
      center,
      bounds,
      crowd,
    })) {
      if (admitted.length >= maxAgents) break;
      admitted.push(bird);
    }
    return admitted;
  }

  /** Children who fly kites over the fields while the wind and the weather are fair for it. */
  private withKites(
    admitted: VisibleAgent[],
    zoom: number,
    weather: LifeWeather,
    bounds: LngLatBounds | undefined,
    maxAgents: number,
  ) {
    const { kites: day, minutes, time, wind } = weather.field ?? {};
    if (!day || minutes === undefined || time === undefined || !wind) return;
    const fair = day.windy && weather.rain === 0 && weather.sunAltitude > KITES.sun;
    this.kites.watch(time, minutes, fair, day.gusty);
    if (bandVisibility(LIFE_ZOOM.person, zoom) < 1) return;
    const shown = this.kites.show({
      tiles: [...this.tiles.values()],
      time,
      wind,
      day,
      bounds,
      room: maxAgents - admitted.length,
      ...(this.mixedZoom && {
        owns: ({ geo }, p) => {
          for (const life of this.tiles.values()) if (life.geo === geo) return this.owns(life, p);
          return false;
        },
      }),
      ...(this.works && {
        fenced: ({ geo }, from, to, room) => {
          for (const life of this.tiles.values())
            if (life.geo === geo) return this.works!.crossed(life, from, to, room);
          return false;
        },
      }),
    });
    for (const { owner, agent } of shown) {
      this.tapSources?.present(owner, agent);
      admitted.push(agent);
    }
  }

  /** Who walks between their car and the door at a parking lot, and who waves the cars in. */
  private withLots(
    admitted: VisibleAgent[],
    zoom: number,
    weather: LifeWeather,
    bounds: LngLatBounds | undefined,
    maxAgents: number,
  ) {
    if (bandVisibility(LIFE_ZOOM.person, zoom) < 1) return;
    for (const { owner, agent } of this.lots.show(weather, bounds, maxAgents - admitted.length)) {
      this.tapSources?.present(owner, agent);
      admitted.push(this.inspection?.present(owner, agent) ?? agent);
    }
  }

  /** The barriers at closed crossings: after the movers they hold, within the cap. */
  private withBarriers(
    admitted: VisibleAgent[],
    zoom: number,
    bounds: LngLatBounds | undefined,
    maxAgents: number,
  ) {
    if (bandVisibility(RAIL_CROSSING.barrierZoom, zoom) < 1) return admitted;
    for (const life of this.tiles.values()) {
      if (!life.railCrossings.crossings.length) continue;
      const inView = viewIn(life.tile, bounds, 0);
      crossingBarriers(
        life.railCrossings.crossings,
        life.tile,
        life.perMeter,
        this.clock,
        (p) => inView(p.x, p.y) && this.owns(life, p),
        admitted,
        maxAgents,
      );
    }
    return admitted;
  }

  private withPuffs(
    agents: VisibleAgent[],
    center: [number, number],
    bounds: LngLatBounds | undefined,
  ) {
    const sources = this.puffSources;
    sources.clear();
    if (!this.actorSources.size) {
      this.puffPacket = EMPTY_PUFFS;
      return agents;
    }
    for (let i = 0; i < agents.length; i++) {
      const source = this.actorSources.get(agents[i]!);
      if (source !== undefined) sources.set(source, i);
    }
    this.actorSources.clear();
    this.puffPacket = this.puffSelector.select(
      this.tiles.values(),
      sources,
      center,
      this.clock,
      (tile) => viewIn(tile, bounds, 0),
    );
    return agents;
  }
}

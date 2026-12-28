/** Who lives in a tile, what they are made of, and the small rules about one of them. */
import {
  type CityLifeConfig,
  type CloudsHere,
  type Livery,
  type MountainRain,
  type ParkingSlot,
  type PlaceKind,
  type RainKind,
  VEHICLE_TYPES,
} from '@atlas/shared';
import { lngLatToTile } from '../../raster/tile-space';
import type { TileId } from '../../tiles';
import type { Buying } from '../buyers';
import { type Activity, type AgentKind, DRIVE, type PlaceBehavior, TRAIN } from '../config';
import type { CrossingWaitState } from '../crossing-wait';
import type { Pose } from '../curves';
import type { ContinuityRejection, LifeDiagnostics } from '../diagnostics';
import type { EmergencyState, Siren } from '../emergency';
import type { EmojiObserverOptions } from '../emoji';
import type { TapPointer } from '../feed';
import type { Flood } from '../flood';
import type { FolkloreCalendar } from '../folklore';
import type { GatherCircle } from '../gatherer-motion';
import type { YieldHooks } from '../interactions';
import type { JunctionTable } from '../junctions';
import { type Belonging, moverShare, peopleShare } from '../mover-share';
import type { StallCover } from '../market-street';
import type { Point } from '../occupancy';
import type { Sent } from '../outings';
import type { PedestrianHold, PedestrianView } from '../pedestrians';
import type { PetHome } from '../pet-habits';
import type { CursorGust } from '../pointer';
import type { LngLatBounds } from '../procession';
import type { RouteCalls } from '../route-calls';
import type { SimulationSeason } from '../seasonal-simulation';
import type { Load } from '../depot/haul';
import type { ServiceState } from '../service-vehicles';
import type { FogLies } from '../street-fog';
import type { Swing } from '../swing';
import type { Tarp } from '../tarps';
import type { TrainLimit } from '../train-motion';
import type { VehicleRouting } from '../turn-signals';
import { type CraftType, type RailCraft, VEHICLES } from '../vehicles';

export const NO_MOVERS: readonly Mover[] = [];

export const EMOJI_MOVER_KINDS: ReadonlySet<AgentKind> = new Set([
  'person',
  'vehicle',
  'dog',
  'cat',
]);

export const moverAttendance = (m: Mover, levels: Activity | undefined, crowd: number) =>
  !!m.train || !levels || m.rank < moverShare(m, levels) * crowd;

export const isOut = (m: Mover, levels: Activity) => m.rank < moverShare(m, levels);

export const vendorAttendance = (s: Stall, levels: Activity | undefined, crowd: number) =>
  s.open !== false && (!levels || s.rank < peopleShare(s, levels) * crowd);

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

export type SeamLimit = {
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

/** Agents this far outside the view's bounds are still placed, m: a vehicle half in view shows. */
export const VIEW_MARGIN_M = 30;

/**
 * Whether a point in `tile`'s units is inside `bounds` (none: everywhere), `margin` tile units
 * around them. The bounds' corners are enough: mercator keeps lines of longitude and latitude
 * straight.
 */
export function viewIn(tile: TileId, bounds: LngLatBounds | undefined, margin: number) {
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

export const between = (rng: () => number, [lo, hi]: readonly [number, number]) =>
  lo + (hi - lo) * rng();

export const RUSH_KINDS: ReadonlySet<string> = new Set(DRIVE.rush.kinds);

/** Craft kinds in a stable order, for lane bend keys. */
export const VEHICLE_KINDS = Object.keys(VEHICLES) as CraftType[];
/** The place of each among them. */
export const KIND_INDEX = Object.fromEntries(VEHICLE_KINDS.map((kind, i) => [kind, i])) as Record<CraftType, number>; // prettier-ignore

/** The longest road vehicle, m: how far any lane bend can reach past its road. */
export const LONGEST_ROAD_VEHICLE_M = Math.max(
  ...VEHICLE_TYPES.map((type) => VEHICLES[type as CraftType].length),
);

/**
 * How far any body of a non-train actor lies from the point that stands for it, m, generously:
 * its own length plus lane offsets and a corner curve.
 */
export const ACTOR_REACH_M = LONGEST_ROAD_VEHICLE_M + 20;

/** The segment a mover is on, by its end vertices; negated the other way along it. */
export const legOf = (m: Mover) => m.dir * (2 * m.from + m.dir);

/** Riders, who fit past a queue. */
export const twoWheels = ({ vehicle }: Mover) => vehicle === 'motorcycle' || vehicle === 'bicycle';

/** Sent out by the city, so it is never left behind for want of room among the ordinary traffic. */
export const onDuty = (m: Mover) => !!(m.emergency || m.service);

/** The red lights that one on a call crosses slowly: kept with its call, or by itself with a siren. */
export const creepOf = (m: Mover) => (m.emergency ? m.emergency.creep : m.creep);

export function setCreep(m: Mover, creep?: EmergencyState['creep']) {
  if (!m.emergency) m.creep = creep;
  else if (creep) m.emergency = { ...m.emergency, creep };
  else {
    const { creep: _creep, ...state } = m.emergency;
    m.emergency = state;
  }
}

/** How much more room whoever comes behind it leaves a garbage truck, for its crew, m. */
export const crewRoom = ({ vehicle }: Mover) => (vehicle === 'garbagetruck' ? 3 : 0);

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

/** A round piece of whatever is in the way of the traffic, tile units. */
export type Block = { x: number; y: number; reach: number };

/** Something that moves along lines: a vehicle, a person, a dog, or a boat. */
export type Mover = {
  emergency?: EmergencyState;
  /** Only a vehicle the city has sent to work has it (life/service-vehicles.ts). */
  service?: ServiceState;
  /** What a truck has on its bed (life/depot/, life/docks/). */
  hauls?: Load;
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
  /** The colors of its area (rides.ts): null where it is of none that has any. */
  livery?: Livery | null | undefined;
  /** Which of the pack's areas a pedicab belongs to. */
  pedals?: number;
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
  /** Seconds that somebody on foot has kept this driver standing (in-the-way.ts). */
  behindSomeone?: number | undefined;
  /** Whoever waits for a ride there, and has been honked at by this driver already. */
  honked?: object | undefined;
  /** For how many seconds it still goes by closer than that. */
  squeezes?: number | undefined;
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
  /** Came out of a line of tricycles: nobody drives in for it once it leaves (life/crowds/). */
  extra?: true;
  /** Sent for by a terminal: for so many turns it takes the way there (`drawExit`). */
  sought?: number | undefined;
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
export const NOWHERE: readonly number[] = [];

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
  /** A dry day under a gray sky, or a night whose moon is so bright that things have a shadow, or fog that the first sun turns to gold. */
  sky?: 'gray' | 'moonlit' | 'goldfog' | undefined;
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
  bolt?: boolean | readonly [lng: number, lat: number];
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
  /** The same of one that stops, or stands, in its lane by itself: it still brakes for people. */
  slowed?: ReadonlyMap<Mover, number>;
  wind?: { dir: readonly [number, number]; strength: number };
};

export type FlockPointer = Point & { cellMeters: number; radius?: number };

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
export const GROUP_SLOTS: readonly (readonly [number, number])[] = [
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
  /** What is up over it all day, where its street is a market. */
  cover?: StallCover;
  /** And how much nearer to its street it may be, tile units (`closeIn`). */
  room?: number;
  /** Its vendor is beside it, back along the street, as there is a wall right behind it. */
  tucked?: boolean;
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
export type TileEmojiOptions = Omit<EmojiObserverOptions, 'bound'> & {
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
export const consist = (coaches: number): RailCraft[] => [
  'locomotive',
  ...Array<RailCraft>(coaches).fill('coach'),
];

/** A train of `cars` that hasn't moved yet. */
export const newTrain = (cars: RailCraft[]): Train => ({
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

/** A parked vehicle: its position and heading (a unit vector) in tile units, kind, and paint. */
export type Parked = {
  x: number;
  y: number;
  hx: number;
  hy: number;
  vehicle: CraftType;
  paint: number;
  livery?: Livery | null | undefined;
  /** Whose hours it keeps, and its stable place in that slot's share (`classifyParked`). */
  slot?: ParkingSlot;
  share?: number;
  /** It stands in a bay that lots/ keeps, by hours of its own. */
  lot?: true;
};

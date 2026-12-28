import type { EmojiMood, EmojiSubject, StallRow } from '@atlas/shared';
import { EXTENT, lngLatToTile, metersPerUnit, tileToLngLat } from '../../raster/tile-space';
import type { TileId } from '../../tiles';
import type { BirdFlightStep } from '../bird-flight';
import { BIRD_SPECIES, type BirdSpecies, Habitat } from '../birds';
import type { PendingSeed } from '../births';
import {
  type Activity,
  type AgentKind,
  BIRD_POINTER,
  BIRDS,
  DEFAULT_ROAD_WIDTH_M,
  DRIVE,
  FILLET_RUN_ON_M,
  FILTER,
  FOLLOW,
  HAILING,
  isWalker,
  JUNCTION,
  PEDESTRIAN,
  kinematicsOf,
  LANE,
  laneLayout,
  laneOffset,
  MAX_TILE_AGENTS,
  MINGLE,
  PARKED,
  PERCH,
  RECOVERY,
  ROAD_AVOID,
  ROAD_MARGIN_M,
  STRANDED_WALK_M,
  TERMINAL,
  TRAIN,
  TURN_AROUND,
} from '../config';
import { type AdoptionOptions, projectMover, SegmentGrid } from '../continuity';
import { complete } from '../cooperate';
import type { CrossingCursor, CrossingWaits } from '../crossing-wait';
import type { Corner, Pose } from '../curves';
import { DeadEnds } from '../dead-ends';
import type { Detours } from '../detours';
import type { ContinuityRejection, LifeDiagnostics } from '../diagnostics';
import { EMERGENCY } from '../emergency';
import type { EmergencyRouter } from '../emergency-network';
import { EMOJI, type EmojiObservation, EmojiObserver, type PointerEvent } from '../emoji';
import { exhaustKind, PUFF, PuffStore, spawnPuff } from '../exhaust';
import type { FeedPoint } from '../feed';
import { type Flood, WADE } from '../flood';
import { FOLKLORE } from '../folklore-config';
import {
  forageable,
  type ForageContext,
  type ForageMode,
  forageMovement,
  type ForageTerrain,
  prepareForageTerrainSteps,
} from '../forage';
import { joinCircle, leaveCircle } from '../gatherer-motion';
import { gathererShare } from '../gatherer-share';
import { inTile, type LifeGeometry, LifeLine, vertexKey } from '../geometry';
import { Humps } from '../humps';
import type { LocalScenes } from '../interactions';
import { JunctionCrossings } from '../junction-crossings';
import { JunctionTraffic } from '../junction-traffic';
import {
  type JunctionIndex,
  type JunctionRequest,
  JunctionTable,
  type Movement,
} from '../junctions';
import { bendAt, type LaneTerrain } from '../lane-clearance';
import { clearLength, steerLimits } from '../lane-steer';
import type { LotTraffic } from '../lots/types';
import { MakeWay } from '../make-way';
import type { MarketRow } from '../market-street';
import { MomentHost, type MomentOptions } from '../moments-host';
import { stopBefore } from '../motion';
import { turningFacing } from '../mover-pose';
import { moverShare, peopleShare } from '../mover-share';
import type { TileNarrows } from '../narrows';
import { type Body, Occupancy, type Point, reach } from '../occupancy';
import { Oncoming } from '../oncoming';
import { Overtaking } from '../overtaking';
import { OvertakingMoods } from '../overtaking-moods';
import { Passing } from '../passing';
import {
  EMPTY_PEDESTRIANS,
  type PedestrianCrossings,
  type PedestrianSegment,
  pedestrianView,
  type PedestrianView,
} from '../pedestrians';
import { markTurn, PetCompany, turnedHome } from '../pet-habits';
import { plainHabit } from '../pet-motion';
import { PETTING } from '../petting';
import { type CursorGust, gustStrength, metricGust } from '../pointer';
import { POKED } from '../pokes';
import type { HoleLanes } from '../pothole-lanes';
import type { RailCrossings } from '../rail-crossings';
import { Pedicabs, type Rides } from '../rides';
import { hashString, random } from '../random';
import { edgeShift } from '../river-level';
import { type SeasonAnchor, seasonMarkets, seasonProximity } from '../seasonal';
import { seasonalCrowds } from '../seasonal-crowds';
import type { SimulationSeason } from '../seasonal-simulation';
import { SecondThoughts } from '../second-thoughts';
import { DriverSight } from '../sight';
import type { SignalControl } from '../signals';
import { type Bolt, burst, STARTLE } from '../startle';
import { StepAside } from '../step-aside';
import { type LifeTap, TapReactions } from '../tap';
import type { PreparedRoadTerrain } from '../terrain';
import { vehicleEffects, VehicleEffectTracker } from '../vehicle-effects';
import { type CraftType, type ResolvedTraffic, resolveTraffic, VEHICLES } from '../vehicles';
import { Wading } from '../wade';
import { walkerFacing, wrapTurn } from '../walking';
import { sweepOf, type TurnSweep } from '../wide-turns';
import {
  type Block,
  type Arrival,
  between,
  type FlockPointer,
  type Gatherer,
  type GroundAgent,
  type GroundGuard,
  type LifeEnv,
  LONGEST_ROAD_VEHICLE_M,
  type Mover,
  moverAttendance,
  NO_MOVERS,
  type Parked,
  type RoadManeuver,
  RUSH_KINDS,
  type Stall,
  type StepPass,
  type TileEmojiOptions,
} from './actors';
import { laneMiddle, laneOf, mergeLane, terminalReach } from './carriageway';
import { cornerAt, cornerOf, curbLane, jointTurn, pose, wideTurn } from './corners';
import { clearBirdEmojiOwners, emojiObservations } from './emoji-input';
import {
  advance,
  committedExit,
  directedVertex,
  endpointRoom,
  oneWayEndRoom,
  prepareSignalRoute,
  prepareTurn,
  turn,
  writeEndHeading,
  writeExitOptions,
} from './exits';
import { roadGapSafe, updateFilter } from './filtering';
import { birdFormationOffset, birdOffset, birdSpread, birdTurn, type Flock } from './flock-shape';
import {
  beginBirdFlights,
  beginDeparture,
  beginPointerTakeoff,
  pickRoost,
  prepareFeedLanding,
  prepareLanding,
  recordStartle,
  stepFlocks,
  toNearestRoost,
} from './flocks';
import { followLimits } from './following';
import { nextSpot, targetBody } from './gatherers';
import { admitCommerceSteps, groundBodies, settleGroundSteps } from './ground';
import {
  junctionAllowed,
  junctionControlled,
  prepareTraffic,
  requestJunctions,
} from './junction-queue';
import { type RoadTurn, slight } from './lane-curves';
import { LaneMemos } from './lane-memo';
import { fixedBend, forgetLanes, laneBeside, laneSpec, offsetVaries } from './lanes';
import { crossingLine, laneBounds, lastVertex, segment, shiftedOffset } from './lines';
import { cruiseOf, ownCurveTarget, sharpTarget } from './pace';
import { pedestrianControl, pedestrianPath, pedestrianSegments } from './pedestrian-way';
import {
  adoptFrom,
  gathererRng,
  prepare,
  prepareSeasonalCandidates,
  reconcileActors,
  setForageGuard,
  suppressedActors,
  type SuppressedActors,
} from './population';
import { recoverVehicle, turnAnimal } from './recovery';
import { seedOfPlace } from './spawn';
import { motionFits, pedestrianLimiter, stepFrame } from './step';
import { alongTrail, projectRail, trackAhead } from './trains';
import { Zipper } from '../zipper';

/** The agents of one tile. */
export class TileLife {
  tapRequests?: TapReactions;
  tapDash?: WeakMap<Mover, number>;
  tapWake?: WeakMap<Mover, number>;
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
  readonly bolts = new Map<Mover, Bolt>();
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
  shy(cat: Mover, env: LifeEnv | undefined) {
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
  keepsIn(siren: Mover, m: Mover): boolean {
    const { perMeter: pm } = this;
    if (siren.line === m.line || (siren.v ?? siren.speed) > 0.3 * pm) return false;
    const along = this.alongLine(m),
      from = (m.dir === 1 ? along : this.lineLength(m.line) - along) / pm;
    return from < VEHICLES[m.vehicle!].length / 2 + EMERGENCY.outOfCornerM;
  }
  aside?: StepAside;
  /** Someone standing about at a place steps aside for a while, or for good, `around` what stands there. */
  shoo(g: Gatherer, returns = true, around?: Body) {
    (this.aside ??= new StepAside()).ask(g, this.time, returns, around);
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
  eligible = new Uint8Array(0);

  finishEffects(
    clock: number,
    dt: number,
    wind: LifeEnv['wind'],
    owners?: ReadonlyMap<Mover, TileLife>,
    gust?: CursorGust,
  ) {
    this.effects.finish(clock, dt, wind, owners, gust);
  }

  readonly sharedRoadVertices = new Set<number>();
  inspected?: object;
  readonly momentHost: MomentHost;
  readonly overtaking: Overtaking;
  readonly emoji: EmojiObserver;
  /** Observer events and ownership never enter physical flock state. */
  readonly startled: Flock[] = [];
  readonly birdEmojiOwners = new Set<Flock>();
  pointerInside?: WeakSet<Flock>;
  tilePointer?: FlockPointer;
  catPointer?: WeakMap<Mover, { left: number }>;
  readonly pointerEvents: PointerEvent[] = [];
  /** The city minute of the last step: who is in a hurry goes by it. */
  minutes?: number;
  readonly followedDogs = new Set<Mover>();
  readonly emojiInputs: EmojiObservation[] = [];
  readonly emojiInputPool: Partial<EmojiObservation>[] = [];
  readonly walkerRng: () => number;
  seamLimits?: StepPass['seams'];
  adoptionGrid?: SegmentGrid;
  ownership?: (p: { x: number; y: number }) => boolean;
  readonly commerceStallsRng: () => number;
  readonly vendorRestrictedLineIds: ReadonlySet<number>;
  readonly serviceStreetIds: ReadonlySet<number>;
  readonly commercePeopleRng: () => number;
  commerceAdmitted = false;
  junctionIndex!: JunctionIndex;
  readonly localJunctions = new JunctionTable();
  readonly localJunctionTraffic = new JunctionTraffic();
  readonly clearingJunctions = new Set<string>();
  readonly clearingCrossings = new Set<string>();
  readonly junctionCrossings = new JunctionCrossings(this);
  readonly junctionRequests: JunctionRequest[] = [];
  junctionMover!: Mover;
  junctionTable!: JunctionTable;
  junctionTraffic!: JunctionTraffic;
  junctionFar = false;
  /** Whether it was the exit that had no room, the last time that somebody asked (`junctionAllowed`). */
  junctionShut = false;
  junctionPedestrians: PedestrianView = EMPTY_PEDESTRIANS;
  junctionClock = 0;
  junctionTileKey = '';
  junctionIndexInTile = 0;
  junctionRoom = Infinity;
  readonly junctionNext = (line: number, dir: 1 | -1) =>
    this.seamExit(this.junctionMover, line, dir);
  readonly carriedReady = (movement: Movement) =>
    junctionAllowed(this, movement, this.junctionRoom);
  /** Vehicles that move now by line and direction (`line * 2`, 1 more the way it runs), last first. */
  readonly trafficGroups = new Map<number, number[]>();
  roadRearReachM = 0;
  urgentCount = 0;
  /** What stands or turns on its streets without being among the traffic, by whose it is: the traffic stops before that (life/gate.ts `blocks`). */
  readonly blocks = new Map<object, readonly Block[]>();
  readonly emergencyYielders = new Map<
    Mover,
    { source: Mover; behind: number; feasible: boolean }
  >();
  readonly emergencyOffsets = new Map<Mover, number>();
  readonly trafficGroupBuffers = new Map<number, number[]>();
  /** Aggregate controller counters for deterministic regression/performance fixtures. */
  readonly motionStats = { steps: 0, hardCaps: 0, waiting: 0 };
  readonly recoveryProgress = new WeakMap<Mover, number>();
  /** Those who had to back off, until they are back in their own lane (`goesStraight`). */
  readonly backedOff = new WeakSet<Mover>();
  readonly blockedRestoration = new WeakMap<
    Mover,
    { line: number; dir: 1 | -1; x: number; y: number; hx: number; hy: number }
  >();
  readonly recoveryLeaders = new Map<number, Mover>();
  readonly blockedProgress = new WeakMap<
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
  readonly walkerRecoveryProgress = new WeakMap<Mover, { travelled: number; blocked: number }>();
  readonly recoverySearchRetry = new WeakMap<Mover, number>();
  readonly recoveryApproaches = new WeakMap<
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
  crossingClock = 0;
  crossingMinimum = 0;
  readonly crossingCursor = { x: 0, y: 0, hx: 0, hy: 0 };
  readonly crossingTarget = { x: 0, y: 0 };
  scenes!: LocalScenes;
  readonly catRng: () => number;
  readonly runRng: () => number;
  private readonly rushRng: () => number;
  readonly movers: Mover[] = [];
  /** Inert seeds: never stepped, drawn, colliding, visiting sites or donating. */
  readonly pending: PendingSeed[] = [];
  birthCredit = 0;
  readonly flocks: Flock[] = [];
  readonly flockPointer: FlockPointer = { x: 0, y: 0, cellMeters: 0 };
  readonly flockDetour: Point = { x: 0, y: 0 };
  readonly birdOffset: Point = { x: 0, y: 0 };
  readonly birdFlightStep: BirdFlightStep = { dt: 0, targetX: 0, targetY: 0, speed: 0 };
  readonly birdFlightPointer = { x: 0, y: 0, reach: 0 };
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
  suppressedGround?: {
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
    for (const stall of (this.seasonalCandidates ??= prepareSeasonalCandidates(this))) {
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
  adoptFrom(
    m: Mover,
    source: TileLife,
    options: AdoptionOptions = {},
    admit?: (preview: Mover) => boolean,
  ): boolean {
    return adoptFrom(this, m, source, options, admit);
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
  readonly rng: () => number;
  readonly routingSeed: number;
  readonly routeRng: () => number;
  /** Scratch for `followSpeeds`, by mover: its speed, progress along its line, and offset. */
  speeds = new Float64Array(0);
  caps = new Float64Array(0);
  progress = new Float64Array(0);
  offsets = new Float64Array(0);
  followLeaders = new Int32Array(0);
  followTargets = new Float64Array(0);
  /** What a coasting mover loses in this step, tile units per second (`DRIVER.coast`). */
  coasting = 0;
  /** How long this step is, s. */
  stepSeconds = 0;
  readonly driver = { brake: 1, reaction: 0 };
  /** How people look and where vendors stand: its own stream, so no one else moves for it. */
  readonly looks: () => number;
  /** People at places: their own stream, so no one else moves for them. */
  readonly placeRng: () => number;
  readonly visitorsRng: () => number;
  readonly congregationsRng: () => number;
  /** Birds' species, landings, and bats: their own stream, so no one else moves for them. */
  readonly birdRng: () => number;
  /** Ground choices cannot change flight, traffic, or walking random streams. */
  readonly forageRng: () => number;
  forageTerrain?: ForageTerrain;
  /** How high the rivers stand, for the birds at their edge. */
  river = 0;
  forageGuard?: (from: Point, to: Point) => boolean;
  readonly forageContext: ForageContext & {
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
  forageCheckCount = 0;
  /** Includes centre/layout candidates and complete ground movement validations. */
  get forageChecks() {
    return this.forageCheckCount;
  }
  /** Seasonal footprints change independently of immutable tile terrain. */
  setForageGuard(guard: ((from: Point, to: Point) => boolean) | undefined) {
    return setForageGuard(this, guard);
  }

  /** Dogs: their own stream, so no one else moves for them. */
  readonly dogRng: () => number;
  readonly petCompany: PetCompany;
  readonly habit = plainHabit();
  /** Road lines with vehicles parked along their curbs; traffic drives on what is left. */
  readonly parkingLines = new Set<number>();
  readonly roadVertices = new Map<number, { code: number; vertex: number }[]>();
  /** Per vertex, the distance along its line from the line's first vertex, in tile units. */
  readonly along: Float64Array;
  /** From the vertex before to each, tile units (`segment`). */
  readonly segments: Float64Array;
  /** Line ends by packed position, holding line * 2 + (0 start, 1 end). */
  readonly ends = new Map<number, number[]>();
  readonly exitHeading = new Float64Array(4);
  private readonly seamExitOptions: number[] = [];
  readonly curvable: Uint8Array;
  /** Fixed obstacles lanes bend around (`setLaneTerrain`); none without a world guard. */
  laneTerrain?: LaneTerrain;
  /** Per road vertex, how far its bend runs either way, tile units (`bendReaches`); by line. */
  readonly reaches: (Float64Array | undefined)[] = [];
  /** Where the road turns: at a line's own vertices, and from one line into another. */
  readonly turns = new Map<number, RoadTurn>();
  readonly enteredTurns = new WeakMap<object, RoadTurn>();
  turnCount = 0;
  /** How fast the lane last asked for moves sideways there, m per metre travelled. */
  laneRun = 0;
  /** Lane bends by line, direction, vehicle and lane; null when the ordinary lane is clear. */
  readonly laneBends = new Map<number, Float32Array | null>();
  /** The same before it makes room for those who come the other way. */
  readonly plainBends = new Map<number, Float32Array | null>();
  readonly memos = new LaneMemos();
  readonly bendIntervals = new WeakMap<Float32Array, readonly [number, number]>();
  /** Per line: 0 not yet looked at, 1 no fixed obstacle anywhere near it, 2 some near it. */
  laneNear: Uint8Array = new Uint8Array(0);
  /** The same per vertex, for corner curves (`clearCorner`). */
  cornerNear: Uint8Array = new Uint8Array(0);
  /** Corner curves already checked against fixed obstacles (`clearCorner`). */
  readonly clearCorners = new Map<string, Corner>();
  /** Whether each vehicle gets round each turn (`getsRound`). */
  readonly rounds = new Map<string, boolean>();
  /** How many more turns may be tried in this step for those who are not there yet. */
  roundsLeft = 0;
  /** Which way the traffic of the hour drifts, and how strongly (`drawExit`), and how far each end of
   * a street is from a main one. */
  drift = 0;
  /** Which of its lines are a market street (market-street.ts), by the row of stalls along them. */
  readonly marketLines = new Map<number, MarketRow>();
  toMain?: Map<number, number>;
  /** Where it draws nobody, as they stand there already (`packedStreets`). */
  packed?: ReadonlySet<number> | undefined;
  /** Turns that lead to a short line of tricycles or pedicabs, and how strongly it calls (crowds/stands.ts). */
  called?: Partial<Record<CraftType, Map<number, number>>> | undefined;
  /** Turns into the drive of a terminal: whoever only drives by leaves them alone (crowds/yards.ts). */
  kept?: Set<number> | undefined;
  /** The pedicabs of its side streets, where the pack has any. */
  readonly pedicabs?: Pedicabs;
  /** Streets that some vehicles don't get out of (dead-ends.ts). */
  readonly deadEnds = new DeadEnds(this);
  /** Who has given up on a street that stays full (second-thoughts.ts). */
  readonly secondThoughts = new SecondThoughts(this);
  /** The last few a vehicle came up with on the move: its way ahead can hold several corners. */
  transientCorners = new WeakMap<Mover, { key: string; curve: Corner }[]>();
  private laneQueryRegion?: readonly [number, number, number, number];
  /** Decisions made after line entry are shared by this mover's clearance retries. */
  readonly enteredExits = new Map<number, number>();
  time = 0;
  junctions: { x: number; y: number; radius: number }[] = [];

  pedestrianCrossings!: PedestrianCrossings;
  readonly pathScratch: { cursor: Mover; at: Pose; next: Pose }[] = [];
  readonly pedestrianPose: Pose = { x: 0, y: 0, hx: 1, hy: 0 };
  readonly followingPose: Pose = { x: 0, y: 0, hx: 1, hy: 0 };
  readonly leaderPose: Pose = { x: 0, y: 0, hx: 1, hy: 0 };
  private readonly envelopePose: Pose = { x: 0, y: 0, hx: 1, hy: 0 };
  readonly followingEnvelopes: { length: number; width: number }[] = [];
  readonly followingEnvelopeEpochs: number[] = [];
  followingEnvelopeEpoch = 0;
  readonly followingManeuverOffsets: number[] = [];
  readonly followingManeuverEpochs: number[] = [];
  readonly followingVaries: boolean[] = [];
  readonly followingVariesEpochs: number[] = [];
  readonly followingEnds: number[] = [];
  readonly followingEndEpochs: number[] = [];
  /** Borrowed only by the synchronous physical query; generator/cache results remain detached. */
  readonly straightSegments: PedestrianSegment[] = [
    { x: 0, y: 0, hx: 1, hy: 0, length: 0, ahead: 0, line: 0 },
  ];
  stoppedPaths?: WeakMap<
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
    readonly traffic: ResolvedTraffic = resolveTraffic(),
    deferred = false,
    momentOptions?: MomentOptions,
    readonly forageMode: ForageMode = 'standalone',
    emojiOptions?: TileEmojiOptions,
    /** Streets that are lined with stalls (the pack's `life.stalls`). */
    readonly stallRows: readonly StallRow[] = [],
    /** The colors of tricycles, and pedicabs, by area. */
    rides?: Rides,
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
    this.serviceStreetIds = new Set(geo.serviceStreetIds);
    this.commercePeopleRng = random(seed ^ 0x9fb21c65);
    const lines = geo.kinds.length;
    this.along = new Float64Array(geo.coords.length / 2);
    this.segments = new Float64Array(geo.coords.length / 2).fill(NaN, 0, 1);
    for (let v = 1, c = geo.coords; v < this.segments.length; v++)
      this.segments[v] = Math.hypot(c[v * 2]! - c[v * 2 - 2]!, c[v * 2 + 1]! - c[v * 2 - 1]!);
    this.curvable = new Uint8Array(lines);
    this.momentHost = new MomentHost(this, seed, momentOptions);
    this.overtaking = new Overtaking(this.perMeter);
    if (rides?.config.pedicabs) this.pedicabs = new Pedicabs(this, rides.config.pedicabs);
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
    return yield* prepare(this);
  }

  first(line: number) {
    return this.geo.starts[line]!;
  }

  endKey(vertex: number) {
    return vertexKey(this.geo.coords[vertex * 2]!, this.geo.coords[vertex * 2 + 1]!);
  }

  /** Connected road ends are off-screen entrances, never in-view replacement spawn points. */
  continuesRoad(line: number, atStart: boolean): boolean {
    const vertex = atStart ? this.first(line) : lastVertex(this, line);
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

  /** A line's length in tile units. */
  lineLength(line: number) {
    return this.along[lastVertex(this, line)]!;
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
      !crossingLine(this, range.first)
    )
      return false;
    const joined = (atStart: boolean) => {
      const v = atStart ? this.first(range.first) : lastVertex(this, range.end - 1);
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
  crossingReach?: Map<number, Point[]>;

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
  readonly laneLayouts: Readonly<ReturnType<typeof laneLayout>>[] = [];
  /** Whether each line has more lanes than a street it leads on into, by its code (`lanesEnd`). */
  readonly laneEnds = new Map<number, boolean>();
  /** The same driving width used by poses, including retained parking strip decisions. */
  directionalLanes(line: number) {
    return (this.laneLayouts[line] ??= laneLayout(
      this.roadWidth(line),
      this.geo.oneway?.[line] ?? 0,
    ));
  }

  roadShiftBounds(m: Mover, line = m.line): readonly [number, number] {
    return laneBounds(this, VEHICLES[m.vehicle!].width, line);
  }

  /** Lane bends follow the movement guard's fixed obstacles; set by the world with its terrain. */
  setLaneTerrain(terrain: LaneTerrain | undefined) {
    if (terrain === this.laneTerrain) return;
    const since = terrain?.since;
    if (terrain) terrain.since = undefined;
    forgetLanes(this, since?.terrain === this.laneTerrain ? since?.boxes : undefined);
    this.laneTerrain = terrain;
    this.memos.changed();
    this.carries.clear();
    this.oncoming.reground();
    this.narrows?.reground();
    this.holes?.reground();
    this.clearCorners.clear();
    this.rounds.clear();
    this.deadEnds.reground();
    this.transientCorners = new WeakMap();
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
      if (plans) prepareTurn(this, ghost);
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
      for (let v = this.first(line); v <= lastVertex(this, line); v++) {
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
  laneBendOf(m: Mover, line: number, dir: 1 | -1): Float32Array | undefined {
    if (!this.laneTerrain || m.kind !== 'vehicle' || !m.vehicle) return;
    if (this.geo.kinds[line]! > LifeLine.roadMinor) return;
    const preference = laneOf(this, m, line),
      bend = fixedBend(this, m.vehicle, line, dir, preference);
    const under = this.narrows ? this.narrows.bend(m.vehicle, line, dir, preference, bend) : bend;
    return this.holes ? this.holes.bend(m, m.vehicle, line, dir, preference, under) : under;
  }

  /** Its potholes, where the pack has them and it is known where they are (potholes.ts). */
  holes?: HoleLanes | undefined;
  /** Who runs into whom, as they brake too late (life/crash-pair.ts). */
  rams?: ReadonlyMap<Mover, Mover> | undefined;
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
      lane: laneSpec(this, vehicle, line, dir, preference),
      bend: this.laneTerrain && fixedBend(this, vehicle, line, dir, preference),
      terrain: this.laneTerrain,
    };
  }
  /** Only where that lane runs, for those who look at many: its middle, m, and how it bends. */
  laneCourse(vehicle: CraftType, line: number, dir: 1 | -1, preference: number) {
    return {
      base: laneMiddle(this, vehicle, line, preference),
      bend: this.laneTerrain && fixedBend(this, vehicle, line, dir, preference),
    };
  }

  /** How far along its line a mover is, whichever way it goes, tile units. */
  alongLine(m: Mover): number {
    return this.along[m.from]! + m.dir * m.d;
  }

  /** Where no lane gets past what stands by the road, by `laneKey`: metres along, from and to. */
  readonly tights = new Map<number, readonly number[]>();

  /** By line and direction, how far over the middle the others come (`laneSweep`), if they do. */
  readonly sweeps = new Map<number, Float32Array | null>();

  /** How far a line's own bend moves a vehicle's lane there, m. */
  bendOn(m: Mover, line: number, dir: 1 | -1, travelled: number): number {
    const bend = this.laneBendOf(m, line, dir);
    return bend ? bendAt(bend, travelled) : 0;
  }

  /**
   * Whether the road runs on roughly straight from one line into the next, so a bend around an
   * obstacle carries across their shared vertex. At a turn the corner's own curve decides.
   */
  straightOn(inLine: number, inDir: 1 | -1, outLine: number, outDir: 1 | -1): boolean {
    const [ix, iy] = this.endHeading(inLine * 2 + (inDir === 1 ? 1 : 0));
    const [ox, oy] = this.endHeading(outLine * 2 + (outDir === 1 ? 0 : 1));
    return -ix * ox - iy * oy > Math.cos(Math.PI / 4);
  }

  /** What a neighbouring line does to a lane near their shared vertex (`joinLanes`). */
  readonly joined = { delta: 0, half: 0, carry: 0, run: 0, length: 0, hold: 0 };

  /** How far bends are carried on by line, craft and lane, then by the turn they come from, m. */
  readonly carries = new Map<number, Map<number, number>>();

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
    return offsetVaries(this, m, ahead, behind);
  }

  /** How far right of its line's center a mover keeps, m: a vehicle's lane, else 0. */
  offsetOf(m: Mover, identity = m): number {
    this.laneRun = 0;
    if (isWalker(m.kind)) return this.scenes.walkingOffset(m, identity);
    if (m.kind === 'boat') return m.boatShift ?? 0;
    if (m.kind !== 'vehicle' || !m.vehicle) return 0;
    const normal = laneBeside(this, m);
    if (!this.scenes.hasCurbScenes) return shiftedOffset(this, m, normal) + (m.lat ?? 0);
    const curb = curbLane(this, m);
    const offset =
      identity === m
        ? this.scenes.offset(m, normal, curb)
        : this.scenes.offsetAt(identity, m, normal, curb);
    return shiftedOffset(this, m, offset) + (m.lat ?? 0);
  }

  vehicleLane(m: Mover, line: number) {
    const spec = VEHICLES[m.vehicle!],
      road = this.roadWidth(line);
    const normal = laneOffset(
      road,
      spec.width,
      laneOf(this, m, line),
      spec.curb,
      this.geo.oneway?.[line] ?? 0,
    );
    return shiftedOffset(this, m, normal, line) + (m.lat ?? 0);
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
    const vertex = came & 1 ? lastVertex(this, inLine) : this.first(inLine),
      start = directedVertex(this, next, vertex),
      c = this.geo.coords;
    if (c[start * 2] !== c[vertex * 2] || c[start * 2 + 1] !== c[vertex * 2 + 1]) return;
    const turn = jointTurn(this, came, next, vertex);
    if (!turn?.kerb || turn.straight || turn.back) return;
    const corner = cornerOf(this, turn, m, vertex);
    if (!corner) return;
    let sweep = this.sweepsOf.get(corner);
    if (!sweep) {
      const { length, width } = VEHICLES[m.vehicle];
      sweep = sweepOf(turn, corner, wideTurn(this, turn, m), length, width, this.perMeter);
      this.sweepsOf.set(corner, sweep);
    }
    return sweep;
  }

  /** The curve a mover takes at a vertex of its line. */
  corner(m: Mover, vertex: number, identity = m): Corner | undefined {
    return cornerAt(this, m, vertex, identity);
  }
  cornerAt = 0;
  /**
   * Pure render/clearance pose; the route cursor stays on the centreline. A vehicle keeps to its
   * lane beside the middle of the road, which rounds the corners the cursor cuts sharp.
   */
  pose(m: Mover, out: Pose = { x: 0, y: 0, hx: 0, hy: 0 }, identity = m): Pose {
    return pose(this, m, out, identity);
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

  /** How little each driver sees in fog and in a downpour. */
  readonly sight = new DriverSight();
  /** Whether a driver sees too little to pass anyone who drives, or to hurry. */
  blind(m: Mover): boolean {
    return this.sight.of(m) >= DRIVE.fog.blind;
  }

  curveTarget(m: Mover, pace = cruiseOf(this, m)): number {
    return sharpTarget(this, m, ownCurveTarget(this, m, pace));
  }

  /** Whether a vehicle will turn at the far end of its next line, for as long as that is `code`. */
  readonly sharpEnds = new WeakMap<Mover, { code: number; sharp: boolean }>();
  /** Pure lookahead over known exits, using the same fillet poses as clearance. */
  *pedestrianPath(m: Mover, range: number, physicalRange = range): Generator<PedestrianSegment> {
    yield* pedestrianPath(this, m, range, physicalRange);
  }

  /** The way a vehicle takes from here, for so many m or as far as it is settled yet. */
  wayAhead(m: Mover, range: number): Iterable<PedestrianSegment> {
    return this.pedestrianPath(m, range);
  }
  /** Only route geometry is cached; pedestrian positions and crossing timers stay live. */
  pedestrianSegments(m: Mover, range: number, physicalRange: number) {
    return pedestrianSegments(this, m, range, physicalRange);
  }

  /** `exits.ts` `oneWayEndRoom`, where the diagnostics find it in every revision. */
  oneWayEndRoom(m: Mover) {
    return oneWayEndRoom(this, m);
  }

  /** Target-only limits from the live post-walker index, leaving safety caps to the guard. */
  private pedestrianTarget(m: Mover, target: number, pedestrians: PedestrianView, dt: number) {
    return pedestrianControl(this, m, target, pedestrians, dt).target;
  }

  courtesyHeld(m: Mover, pedestrians: PedestrianView, dt: number): boolean {
    return (
      m.kind === 'vehicle' &&
      !!m.vehicle &&
      pedestrianControl(this, m, m.speed, pedestrians, dt, false).held
    );
  }
  /** The same meters and group slots used by the life drawing pass. */
  groundBodies(
    a: GroundAgent,
    minimum = 0,
    out: Body[] = [],
    identity: GroundAgent = a,
    cursor: CrossingCursor = a,
  ): Body[] {
    return groundBodies(this, a, minimum, out, identity, cursor);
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
    complete(settleGroundSteps(this, guard));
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
    return yield* admitCommerceSteps(this, guard);
  }

  /** The point `distance` tile units along `line`, and the line's heading there. */
  pointAt(line: number, distance: number) {
    const { coords } = this.geo;
    let v = this.first(line);
    while (v < lastVertex(this, line) - 1 && this.along[v + 1]! <= distance) v++;
    const length = segment(this, v, v + 1) || 1;
    const hx = (coords[(v + 1) * 2]! - coords[v * 2]!) / length;
    const hy = (coords[(v + 1) * 2 + 1]! - coords[v * 2 + 1]!) / length;
    const t = distance - this.along[v]!;
    return { x: coords[v * 2]! + hx * t, y: coords[v * 2 + 1]! + hy * t, hx, hy };
  }
  /** Pure candidate placement on the seed's original route; complete trains need a real trail. */
  placeSeed(m: Mover, distance: number): Mover | undefined {
    return seedOfPlace(this, m, distance);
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
        g.momentFacing = undefined;
        owners.splice(i, 1);
      }
    };
    clear(this.gatherers);
    if (this.suppressedGround) clear(this.suppressedGround.gatherers.hidden);
  }

  readonly circleFits = (g: Gatherer) => this.canIdle(targetBody(this, g));

  /** Someone moving on joins people standing nearby, or goes somewhere of their own. */
  nextTarget(g: Gatherer) {
    leaveCircle(g, this.gatherers);
    if (
      g.behavior === 'gather' &&
      !g.seasonal &&
      gathererRng(this, g)() < MINGLE.join &&
      joinCircle(g, this.gatherers, this.perMeter, this.circleFits)
    )
      return;
    nextSpot(this, g);
  }

  /** Read the committed next exit, or the only legal exit, without advancing a random stream. */
  seamExit(m: Mover, line: number, dir: 1 | -1, consumed?: number): number | undefined {
    const end = dir === 1 ? lastVertex(this, line) : this.first(line);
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
    writeExitOptions(this, m.kind, line, dir, end, options);
    return (
      committedExit(this, options, reserved, planned, remembered) ??
      (options.length === 1 ? options[0] : undefined)
    );
  }
  /** Move along legal lines; one-way dead ends hold instead of reversing. */
  advance(m: Mover, distance: number, junctions = true, enteredExits?: Map<number, number>) {
    return advance(this, m, distance, junctions, enteredExits);
  }

  exitOptions(m: Pick<Mover, 'kind' | 'line' | 'dir'>, vertex: number): number[] {
    const options: number[] = [];
    writeExitOptions(this, m.kind, m.line, m.dir, vertex, options);
    return options;
  }

  /** Resolve the same directed reference for planning, curves, following and entry. */
  directedExit(code: number, shared?: number) {
    const line = code >> 1,
      dir: 1 | -1 = code & 1 ? -1 : 1,
      entry = directedVertex(this, code, shared);
    return { line, dir, vertex: entry, along: this.along[entry]! };
  }

  /** Heading from a line end into that line, skipping repeated endpoint coordinates. */
  endHeading(code: number, shared?: number): readonly [number, number] {
    const result: [number, number] = [0, 0];
    writeEndHeading(this, code, result, 0, shared);
    return result;
  }
  prepareSignalRoute(m: Mover) {
    return prepareSignalRoute(this, m);
  }

  /** At a line's end: consume a remembered exit, else keep the existing non-motor routing. */
  turn(m: Mover) {
    return turn(this, m);
  }

  /** What a vehicle that leaves `line` at its end for `exit` will know of it, for its corner there. */
  arrival(m: Mover, line: number, dir: 1 | -1, exit: number): Arrival {
    const end = dir === 1 ? lastVertex(this, line) : this.first(line),
      { coords } = this.geo;
    const { line: out, vertex } = this.directedExit(exit, end);
    const within =
      m.kind === 'vehicle' && vertex !== this.first(out) && vertex !== lastVertex(this, out);
    const lane = laneOf(this, m, line);
    return {
      came: line * 2 + (dir === 1 ? 1 : 0),
      chosenLane: m.kind === 'vehicle' ? laneOf(this, m, out) : m.chosenLane,
      laneBefore: m.kind === 'vehicle' ? lane : undefined,
      entered: within
        ? {
            vertex,
            x: coords[(end - dir) * 2]!,
            y: coords[(end - dir) * 2 + 1]!,
            offset: mergeLane(this, m, line),
          }
        : undefined,
    };
  }
  /** Pure rail projection using the same nearest-track tolerance as adoption. */
  projectRail(m: Mover): Mover | undefined {
    return projectRail(this, m);
  }

  /** Walk a copied rail cursor without RNG, breadcrumbs, stops, or simulation mutation. */
  trackAhead(
    m: Mover,
    reach: number,
    visit: (p: Pose & { distance: number }) => void,
    owns?: (p: { x: number; y: number }) => boolean,
  ) {
    return trackAhead(this, m, reach, visit, owns);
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
    return prepareTraffic(this, active, flood);
  }

  requestJunctions(
    table: JunctionTable,
    active: (m: Mover) => boolean,
    clock: number,
    tileKey = '',
    traffic?: JunctionTraffic,
    pedestrians: PedestrianView = EMPTY_PEDESTRIANS,
  ) {
    return requestJunctions(this, table, active, clock, tileKey, traffic, pedestrians);
  }

  /** `m`: who waits to go that way. */
  junctionClear(movement: Movement, pedestrians: PedestrianView, m?: Mover): boolean {
    const tired = !!m && this.junctionTable.waited(m, movement.key) >= PEDESTRIAN.patience;
    return this.junctionCrossings.clear(
      movement,
      pedestrians,
      junctionControlled(this, movement),
      tired,
    );
  }

  terminalTarget(m: Mover, target: number, remaining: number): number {
    if (m.kind !== 'vehicle' || !m.vehicle || this.geo.oneway?.[m.line]) return target;
    const pm = this.perMeter;
    const k = kinematicsOf(m.vehicle);
    if (remaining >= terminalReach((m.v ?? m.speed) / pm, VEHICLES[m.vehicle].length, k.brake) * pm)
      return target;
    const room = endpointRoom(this, m, remaining);
    return room === undefined
      ? target
      : Math.min(target, stopBefore(room, TERMINAL.creep * pm, k.brake * pm));
  }

  readonly runs = new Map<number, boolean>();

  /** Prospective routed pose, without changing the accepted actor or its seeded lane. */
  maneuverOffset(m: Mover): number {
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
      laneMiddle(this, m.vehicle!, m.line, state.target)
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

  /** A body following a turn's arc takes its heading from the arc, so its steering waits. */
  onCornerArc(m: Mover, identity: Mover): boolean {
    if (!this.curvable[m.line]) return false;
    const behind = this.cornerWithin(m, m.from, m.d, identity);
    if (behind && m.d <= behind.after) return true;
    const remaining = segment(this, m.from, m.from + m.dir) - m.d;
    const ahead = this.cornerWithin(m, m.from + m.dir, remaining, identity);
    return !!ahead && remaining <= ahead.before;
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

  /** Those who squeeze past something that kept them for too long (`SQUEEZE`). */
  readonly squeezes = new WeakSet<object>();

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
  roadEnvelope(m: Mover, out = { length: 0, width: 0 }, future?: number) {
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
    cleared?: Mover,
    turned = false,
  ): boolean {
    return roadGapSafe(this, m, target, continuing, cleared, turned);
  }

  /** The lane a vehicle is taken to be in instead of its own, while `laneTargetOffset` asks. */
  supposedLane: number | undefined;
  /** Where a vehicle would drive just now in the lane of that `preference`, m right of centre. */
  laneTargetOffset(m: Mover, preference: number): number {
    this.supposedLane = preference;
    const normal = laneBeside(this, m);
    this.supposedLane = undefined;
    const offset = this.scenes.hasCurbScenes
      ? this.scenes.offset(m, normal, curbLane(this, m))
      : normal;
    return shiftedOffset(this, m, offset);
  }
  updateFilter(index: number, table: JunctionTable, clock: number) {
    return updateFilter(this, index, table, clock);
  }

  /** Nearest overlapping leader, including the chosen exit when this line is clear. */
  followLimits(dt: number, table: JunctionTable, diagnostics?: LifeDiagnostics): Float64Array {
    return followLimits(this, dt, table, diagnostics);
  }

  prepareLocalTraffic(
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
    const pedestrians = pedestrianLimiter(this, dt, pass?.pedestrians, shows, near, env);
    stepFrame(this, dt, gustAt, shows, near, env, guard, pass, pedestrians);
  }

  clearEmojiInput(input: Partial<EmojiObservation>) {
    input.peddler = undefined;
    input.owner = undefined;
    input.mover = undefined;
    input.gatherer = undefined;
    input.wading = undefined;
    input.visit = undefined;
    input.passenger = undefined;
    input.cursorShaded = false;
  }
  emojiObservations(
    env: LifeEnv,
    near?: (x: number, y: number) => boolean,
    owns?: (p: { x: number; y: number }) => boolean,
  ): EmojiObservation[] {
    return emojiObservations(this, env, near, owns);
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
  disposeEmoji() {
    this.startled.length = 0;
    this.pointerEvents.length = 0;
    this.pointerInside = undefined;
    clearBirdEmojiOwners(this);
    this.emoji.dispose();
  }
  visibleMover(m: Mover, levels: Activity | undefined, crowd: number) {
    return moverAttendance(m, levels, crowd) && !this.scenes.hidden(m);
  }
  motionFits(
    m: Mover,
    before: Mover,
    distance: number,
    dt: number,
    guarded: boolean,
    fitsGround: GroundGuard,
    rejected: (reason: ContinuityRejection) => void,
    trial: { origin?: Pose; varies?: boolean },
  ) {
    return motionFits(this, m, before, distance, dt, guarded, fitsGround, rejected, trial);
  }

  /** Whether the current trial has already steered its road shift. */
  shiftSteered = false;
  readonly standaloneGround: GroundGuard = (owner, before) =>
    !('kind' in owner) ||
    (owner.kind !== 'cat' && owner.kind !== 'dog') ||
    (this.scenes.walkable(before ?? owner, owner) &&
      this.roadTerrain.access.allows(this.groundBodies(owner)));

  standalonePedestrians(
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

  /** Where fixed ground last stopped a vehicle, m along its line, and since when. */
  readonly fixedStops = new WeakMap<
    Mover,
    { line: number; dir: 1 | -1; at: number; since: number }
  >();

  /** Whoever backs up to where there is room to turn round. */
  readonly turnsAfter = new WeakSet<Mover>();
  /** And when it last set out to, by this tile's own time. */
  readonly retreated = new WeakMap<Mover, number>();
  /** A recovery reverses a two-way road vehicle only through checked, source-owned space. */
  recoverVehicle(
    m: Mover,
    guard: GroundGuard,
    table: JunctionTable,
    lines: Set<number>,
    owns: ((p: { x: number; y: number }) => boolean) | undefined,
    dt: number,
  ): boolean {
    return recoverVehicle(this, m, guard, table, lines, owns, dt);
  }

  /** Someone on foot starts turning round where they stand, from the way they face now. */
  beginTurn(m: Mover) {
    // A dog after the cursor doesn't stop for it: it comes round as it goes (`Mover.bend`).
    if (!isWalker(m.kind) || m.pointerDog) return;
    const { hx, hy } = m.turning ? turningFacing(m.turning, m) : walkerFacing(m);
    m.turning = { hx, hy, left: TURN_AROUND.seconds };
  }

  /** Turn a walker back where it stands: now heading for the vertex it was walking away from. */
  turnBack(m: Mover) {
    const to = m.from + m.dir;
    m.d = segment(this, m.from, to) - m.d;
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

  /** Own random stream: admissions never perturb population, appearance or routing seeds. */
  rushTick(m: Mover, dt: number, room: boolean) {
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

  /** One with no room to turn for home walks on, and tries again a little further. */
  turnForHome(m: Mover, guard: GroundGuard) {
    if (turnAnimal(this, m, guard)) turnedHome(m);
    else markTurn(m);
  }

  /**
   * Where a flock goes next: a tree to land in (with its species' chance, life/birds.ts
   * `BirdSpec.perch`, or always if the tile has no roost), else a roost to circle, more likely
   * one of a habitat its species favors.
   */
  pickDestination(flock: Flock, { prepare = true }: { prepare?: boolean } = {}) {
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
      if (roosts > 1) flock.roost = pickRoost(this, flock.species, this.birdRng);
      if (roosts > 0 && spec.ground > 0 && this.birdRng() < spec.ground && prepare)
        this.prepareLanding(flock);
    }
  }

  /** Stage a complete safe layout before changing the flock or any of its bird identities. */
  flushFlock(flock: Flock, zoom = 19) {
    beginPointerTakeoff(this, flock);
    beginDeparture(this, flock);
    recordStartle(this, flock, this.emoji.observes(zoom));
    flock.perched = flock.landed = flock.landing = flock.feeding = false;
    flock.perch = flock.home = -1;
    flock.landingAttempted = false;
    flock.landingBlend = 0;
    flock.scatter = PERCH.scatter;
    delete flock.tapLanding;
    delete flock.cover;
    delete flock.bathes;
    flock.stay = 20 + (flock.birds[0]?.phase ?? 0) * 10;
    toNearestRoost(this, flock);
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
    recordStartle(this, flock, observing);
    if (!sitting) return;
    beginBirdFlights(this, flock, flock.fright, observing);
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
    return prepareFeedLanding(this, flock, at);
  }

  prepareLanding(flock: Flock, preferred?: Point): boolean {
    return prepareLanding(this, flock, preferred);
  }

  /**
   * Whether someone out (below their kind's `levels`, if given) comes within a sitting flock's
   * `wary` distance (life/birds.ts): walking or driving by, a dog twice as far. People standing
   * still, sitting, and dogs lying down leave it be.
   */
  disturbed(flock: Flock, levels?: Activity, folklore?: { x: number; y: number }): boolean {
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
  /**
   * Move the flocks on. A sitting flock (in a tree, or on the ground) stays its while, unless a
   * gust through the crown or someone coming near flushes it; from the rain (`env`) flocks that
   * perch hide in the trees (`stepCover`), and those that only land sit it out on a safe ground
   * patch. The wind pushes circling flocks downwind, and faster round the downwind side. Bats flit.
   */
  stepFlocks(
    dt: number,
    gustAt?: (x: number, y: number) => number,
    near?: (x: number, y: number) => boolean,
    env?: LifeEnv,
    observing = false,
  ) {
    return stepFlocks(this, dt, gustAt, near, env, observing);
  }

  /** Rendered offsets are evaluated only near the mouse or its target. */
  flockExtent(flock: Flock, formation = false) {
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

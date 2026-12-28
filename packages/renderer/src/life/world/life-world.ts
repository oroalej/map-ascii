import {
  type CityLifeConfig,
  type EmergencyConfig,
  type EmergencyData,
  eventTime,
  type EventTime,
  type EventTiming,
  type FlywayConfig,
  type PeddlerConfig,
  type ProcessionRoute,
  type RuntimeAccidents,
  type RuntimeCrowds,
  type RuntimeRides,
  type RuntimeTerminal,
  type RuntimeRoutes,
  type WorkedGrounds,
  type RebuiltStreet,
  type RuntimeStreetWorks,
  type RuntimeWaving,
  type ShopSchedule,
  type SignalRestConfig,
  type StallRow,
  type TrafficMix,
} from '@atlas/shared';
import { DEFAULT_CELLS } from '../../density';
import { BareLand } from '../../fields/bare';
import type { FrameProfiler } from '../../profile';
import { EXTENT, lngLatToTile, tileToLngLat } from '../../raster/tile-space';
import type { TileId } from '../../tiles';
import { EMPTY_PUFFS } from '../agent-frame';
import { RoadLights, type LitRoad } from '../road-lights';
import { admitBirths, type LifeViewContext } from '../births';
import { Blown, BLOWN, hatOn, outInWind } from '../blown';
import { groundFor } from '../branch-spots';
import { Branches } from '../branches';
import { Buyers } from '../buyers';
import type { Bystanders } from '../bystander';
import { makeCellGuard } from '../cell-guard';
import { Rides } from '../rides';
import { type Cloudburst, showersIn } from '../cloudburst';
import { type Activity, activityLevels, MAX_VISIBLE_AGENTS, RETIRE } from '../config';
import { complete } from '../cooperate';
import { Crashes } from '../crashes';
import type { Orders } from '../orders';
import type { CrewAsphalt } from '../../pavement';
import { CrossingReservations } from '../crossing-wait';
import { Crowds } from '../crowds';
import type { Pose } from '../curves';
import type { Dazzle } from '../dazzle';
import type { ContinuityCounter } from '../diagnostics';
import { DialogueMemory } from '../dialogue';
import { Drenched } from '../drenched';
import type { EmergencyDispatch } from '../emergency-dispatch';
import type { EmergencyRouter } from '../emergency-network';
import { EmojiMemory } from '../emoji';
import { Enforcers } from '../enforcers';
import type { eventCheers } from '../event-cues';
import type { EventTaps } from '../event-taps';
import { PuffSelector } from '../exhaust';
import type { TapPointer } from '../feed';
import { FireCrew } from '../fire-crew';
import { FogMoods } from '../fog-moods';
import { FolkloreObserver } from '../folklore';
import type { RuntimeFolklore } from '../folklore-config';
import { frameBetween, masked } from '../frames';
import type { MetricFrame } from '../frames';
import { gathererShare } from '../gatherer-share';
import { inTile } from '../geometry';
import { groundsForRoutes, trafficRings } from '../ground-events';
import type { HoldReceipt, VisitorActs } from '../hold';
import { LifeInspection } from '../inspection';
import { JunctionTraffic } from '../junction-traffic';
import { JunctionTable } from '../junctions';
import { Kites } from '../kites';
import type { LaneTerrain } from '../lane-clearance';
import { liftable, type Lifted, LIFTING, passerBy, pickUp, type Place } from '../lifting';
import { LineRepair } from '../line-repair';
import { ParkingLots } from '../lots';
import type { LotConfig } from '../lots/types';
import type { MomentOptions } from '../moments-host';
import { Narrows } from '../narrows';
import { Newcomers } from '../newcomers';
import { type Body, type Point, type Polygon, PolygonIndex } from '../occupancy';
import type { FootWorld } from '../on-foot';
import { Outings } from '../outings';
import {
  type BodyBox,
  peddlerBodies,
  type PeddlerPopulation,
  type PeddlerSignals,
} from '../peddlers';
import { Petting } from '../petting';
import { type CursorGust, gustStrength, metricGust } from '../pointer';
import { Patience } from '../pokes';
import type { HitWorld } from '../pothole-hits';
import type { LngLatBounds } from '../procession';
import { ProcessionScene } from '../procession-scene';
import { GroundProcessionScene } from '../procession-street';
import { hashString } from '../random';
import { RescueBoat } from '../rescue-boat';
import { SLABS } from '../concreting';
import { REPAIRS } from '../road-repair';
import { BuildingWork } from '../building-ground';
import { DepotWork } from '../depot';
import { DocksWork } from '../docks';
import { LandfillWork } from '../landfill';
import { Rebuilding } from '../rebuilding';
import type { Closures } from '../rebuilding/closures';
import { RoadTalk } from '../road-talk';
import { RouteCalls } from '../route-calls';
import { Voices } from '../say';
import type { SeasonAnchor } from '../seasonal';
import type { SimulationSeason } from '../seasonal-simulation';
import { ServiceVehicles } from '../service-vehicles';
import type { SignalTaps } from '../signal-taps';
import type { SignalOffsets } from '../signals';
import { Soaked } from '../soaked';
import { StalledCars } from '../stalled';
import { CalledDogs } from '../startle';
import { StreetWorks } from '../street-works';
import { type LifeTap, type TapReceipt, TapSources } from '../tap';
import { WorldRoadCache } from '../terrain';
import { Thunder } from '../thunder';
import {
  type Gatherer,
  isOut,
  type LifeEnv,
  type Mover,
  type Parked,
  type TileEmojiOptions,
  vendorAttendance,
} from '../tile/actors';
import { TileLife } from '../tile/tile-life';
import { TrainGreeting } from '../train-greeting';
import { TrainHorns } from '../train-horns';
import { Barking } from '../barking';
import { CarAlarms } from '../car-alarms';
import { type RunningTrain, runningTrains, trackAheadOf } from '../train-motion';
import { hasTurnSignals } from '../turn-signals';
import { UmbrellaMotion } from '../umbrellas';
import { type ResolvedTraffic, resolveTraffic, VEHICLES } from '../vehicles';
import type { VisibleAgent } from '../visible-agent';
import { Waders } from '../waders';
import type { WorksCues } from '../works-cues';
import { comingIn, type CalledTrain } from './arrivals';
import { boatRoom } from './boats';
import { setEmergency, takeAway } from './emergencies';
import { finishPlayback, handover, releaseEventActors } from './events';
import { sampleFolklore } from './folklore';
import { laneTerrain, reconcileEventTraffic } from './ground';
import { groundGuardSteps } from './ground-guard';
import { inWater } from './holds';
import { ordinaryPeddlerBodies, stepPeddlers } from './peddlers';
import type {
  GroundTerrain,
  LaneReader,
  LifeDonor,
  LifeHistory,
  LifeTile,
  LifeWeather,
  ProcessionRun,
  WorldGroundGuard,
} from './shapes';
import { step } from './step';
import { barkingWorld, type Flushing } from './noise';
import {
  clearsAway,
  hurryAhead,
  nearby,
  signalStreets,
  standsFree,
  syncEventTaps,
  tapPeople,
  tapPerson,
} from './taps';
import { carry, clearSeamRecovery, clearTiles, closeLanes, prepareActivation, sync } from './tiles'; // prettier-ignore
import { visible } from './visible';
import { clearWorksCues, crashWorld, depotWorld, dismiss, openGround, trainOwner } from './works';

/** How long a live event goes on by itself, s: it is told how far it is about once a second. */
const LIVE_AHEAD = 1.5;

export class LifeWorld {
  /** The traffic lights visitors have clicked (life/signal-taps.ts). */
  signalTaps?: SignalTaps;
  get signalOffsets(): SignalOffsets | undefined {
    return this.signalTaps?.offsets;
  }
  /** The trains that blow for a crossing, for the sound. */
  readonly horns = new TrainHorns();
  /** The dogs that bark at night and howl at sirens; and until when one sits there and does. */
  readonly barking = new Barking();
  readonly yards = barkingWorld(this);
  readonly howling = new WeakMap<Mover, number>();
  /** Parked cars that thunder has set off, and birds that a bang sends up in a moment (./noise.ts). */
  readonly carAlarms = new CarAlarms();
  flushing: Flushing[] = [];
  fogMoods = new FogMoods();
  roadLights?: RoadLights | undefined;
  barkUntil?: WeakMap<Mover, number>;
  tapSources?: TapSources;
  tapReceipts?: readonly TapReceipt[];
  /** How the hold sent with the last step stands (life/hold.ts). */
  holdReceipt?: HoldReceipt;
  enableTaps() {
    this.tapSources ??= new TapSources();
  }
  eventTaps?: EventTaps;
  /** Clicked dogs, which come along with the pointer (life/startle.ts). */
  readonly called = new CalledDogs();
  readonly thunder = new Thunder();
  /** Who keeps still, and until when on `emojiClock`: petted animals, and whoever was set down. */
  readonly still = new Map<Mover, number>();
  readonly keepsStill = (owner: object) => this.still.has(owner as Mover);
  readonly petting = new Petting();
  readonly lifted = new Set<Lifted>();
  /** Takes someone off the map, into the visitor's hand (life/lifting.ts). */
  lift(id: number, owner: object) {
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
    tapPeople(this, from, reach, most, 'gossip', { eligible: (target) => target.owner !== owner });
    return true;
  }
  takeOff(life: TileLife, mover: Mover) {
    this.junctions.release(mover);
    clearSeamRecovery(this, mover);
    this.seamWait.delete(mover);
    this.yieldingActors.delete(mover);
    this.passingActors.delete(mover);
    life.release(mover);
    // Whoever comes back to the street starts in a lane.
    if (mover.offRoad) mover.offRoad = undefined;
  }
  landing(drop: NonNullable<Lifted['drop']>, place?: Place): HoldReceipt['landed'] {
    if (!place) return 'gone';
    if (drop.back) return 'back';
    if (!place.on && !place.open && inWater(this, drop.at)) return 'water';
    return place.open || place.way <= LIFTING.there ? 'there' : 'near';
  }
  readonly patience = new Patience();
  /** Parked cars whose alarm is going: since when and until when, on `emojiClock`. */
  /** `wails`: it does so out loud (life/car-alarms.ts). */
  alarms?: WeakMap<Parked, { from: number; until: number; wails?: true }>;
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
    terminals: () => this.terminals,
    talk: () => ({
      emoji: this.emojiObserver,
      dialogue: this.momentOptions?.enabled === false ? undefined : this.momentOptions?.dialogue,
      periods: this.momentOptions?.periods,
    }),
  });
  /**
   * People up to 25 m before a horn hurry on, and whoever stands about right in its way steps aside.
   * Where it is and which way it faces are in `life`'s tile units; `side`: how far off its line, m.
   */
  hurryAhead(
    life: TileLife,
    at: { x: number; y: number },
    way: { hx: number; hy: number },
    side = 3,
  ) {
    return hurryAhead(this, life, at, way, side);
  }

  bystanders?: Bystanders;
  /** Whom the visitor's gusts have caught, while it shows. */
  blown?: Blown;
  blow(gust: CursorGust, roll: number) {
    const ref = this.tiles.values().next().value;
    if (!ref) return;
    const front = metricGust(gust, ref.tile, ref.perMeter);
    const blown = (this.blown ??= new Blown());
    for (const target of this.tapSources?.latest() ?? []) {
      if (!target || !outInWind(target.agent)) continue;
      const { owner, agent } = target;
      const { x, y } = lngLatToTile(ref.tile, agent.lng, agent.lat);
      if (gustStrength(front, x, y) < BLOWN.from || !blown.meets(owner, roll, this.clock)) continue;
      const found = tapPerson(this, owner);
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
  drenched?: Drenched;
  /** The visitor's little clouds rain on whoever is under them, until the ground is dry again. */
  shower(bursts: readonly Cloudburst[] = [], zoom = 19, cellMeters: number) {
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
        free: (owner) => standsFree(this, life, owner),
      });
    }
  }
  dazzle?: Dazzle;
  peddlerConfig: readonly PeddlerConfig[] = [];
  readonly peddlers = new Map<TileLife, PeddlerPopulation>();
  peddlerWeather?: Omit<PeddlerSignals, 'wet'>;
  peddlerGeneration = 0;
  readonly vendorGrounds = new WeakMap<GroundTerrain, PolygonIndex>();
  /** Per step: each actor's bodies in the reference tile's metres, worked out on first use. */
  peddlerOrdinarySnapshot?: {
    ref: MetricFrame;
    bodies: Map<object, Body[]>;
  };
  /**
   * Ordinary bodies a peddler of `life` could touch, in its metres. With `near`, only actors
   * that can reach that box are posed: posing every mover of every tile each step cost more
   * than the rest of the peddlers together.
   */
  ordinaryPeddlerBodies(life: TileLife, near?: BodyBox): Body[] {
    return ordinaryPeddlerBodies(this, life, near);
  }

  kites = new Kites();
  /** Which crops the city's farms grow, and the city's bounds: where kites have room (fields/). */
  setFarmland(farmland: ConstructorParameters<typeof BareLand> | undefined) {
    this.kites = new Kites(farmland && new BareLand(...farmland));
  }
  flyways: readonly FlywayConfig[] = [];
  setFlyways(config: readonly FlywayConfig[] | undefined) {
    this.flyways = config ?? [];
  }
  /** Whose yards are no lots for others: known before there are crowds. */
  private terminals: readonly RuntimeTerminal[] = [];
  /** The hours of the lots are in the levels of `visible()`; without them no car comes or goes. */
  setParking(config: LotConfig | undefined, terminals: LifeWorld['terminals'] = []) {
    this.terminals = terminals;
    this.lots.configure(config);
  }
  /** Whatever is in the way over part of a street. */
  readonly narrows = new Narrows();
  narrowRings?: { terrain: GroundTerrain; version: number; index: PolygonIndex };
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
    comingIn: () => comingIn(this),
    takeAway: (life, m) => takeAway(this, life, m),
  });
  /** The garbage round, road repairs and construction sites, where the pack has them. */
  works?: StreetWorks;
  /** The crew that mends a line after a storm. */
  readonly repair = new LineRepair(this);
  setWorks(config: RuntimeStreetWorks | undefined) {
    this.works?.clear();
    this.works = config && new StreetWorks(config, this);
    clearWorksCues(this);
  }
  /** Two cars that bump now and then, and whoever clears them away, where the pack has them. */
  crash?: Crashes | undefined;
  setAccidents(config: RuntimeAccidents | undefined) {
    this.crash?.clear();
    this.crash = config && new Crashes(config, crashWorld(this));
    clearWorksCues(this);
  }
  /** Where the city brings its garbage, once somebody comes near (life/landfill/). */
  landfills?: readonly LandfillWork[] | undefined;
  /** The trucks of the roads department and of the power company, where the pack has their yards (life/depot/). */
  depots: readonly DepotWork[] = [];
  /** Where somebody builds on ground of its own (life/building-ground/). */
  buildings?: readonly BuildingWork[] | undefined;
  /** Where trucks are unloaded, once somebody comes near (life/docks/). */
  docks?: readonly DocksWork[] | undefined;
  setGrounds({ landfills, depots, docks, sites }: WorkedGrounds) {
    for (const one of [
      ...(this.landfills ?? []),
      ...(this.docks ?? []),
      ...(this.buildings ?? []),
      ...this.depots,
    ])
      one.clear();
    const world = { ...crashWorld(this), service: this.service };
    this.landfills = landfills?.map((landfill) => new LandfillWork(landfill, world));
    this.docks = docks?.map((yard) => new DocksWork(yard, world));
    this.buildings = sites?.map((site) => new BuildingWork(site, world));
    this.depots = (depots ?? []).map((depot) => new DepotWork(depot, depotWorld(this, depot)));
  }
  /** Streets that are rebuilt, and where their outer lanes are closed for it (life/rebuilding/). */
  rebuilding?: Rebuilding | undefined;
  closures?: Closures | undefined;
  setStreets(streets: readonly RebuiltStreet[], day?: number, lit: readonly LitRoad[] = []) {
    this.roadLights = lit.length ? new RoadLights(lit) : undefined;
    this.rebuilding = streets.length
      ? new Rebuilding(streets, (closed) => closeLanes(this, closed))
      : undefined;
    if (this.closures) closeLanes(this, []);
    this.rebuilding?.step(day, this.clock);
  }
  /** A button in the page: one comes about as soon as there is a street for it in view. */
  crashSoon() {
    this.crash?.soon();
  }
  /** The asphalt where the repair crews work, the same object while it is as it was. */
  get crewAsphalt() {
    const own = this.works?.asphalt,
      called = this.orders?.patches;
    if (!called?.length) return own;
    if (this.laid?.own !== own || this.laid?.called !== called) {
      const { streets = [], patches = [] } = own ?? {};
      const all = { streets, patches: Float64Array.from([...patches, ...called]) };
      this.laid = { own, called, all };
    }
    return this.laid.all;
  }
  private laid?: {
    own: CrewAsphalt | undefined;
    called: readonly number[];
    all: CrewAsphalt;
  };
  /** What a visitor has set off in the streets with a click. */
  orders?: Orders | undefined;
  /** What drivers say of the asphalt. */
  readonly roadTalk = new RoadTalk();
  /** What everyone at the works says, and whoever waves at a train. */
  worksCues?: WorksCues | undefined;
  worksEnv?: LifeEnv;
  /** When the traffic lights only blink, late at night, min of the day. */
  signalRest?: readonly [number, number] | undefined;
  setSignalRest(hours: SignalRestConfig['hours'] | undefined) {
    this.signalRest = hours && [hours.from * 60, hours.to * 60];
  }
  /** Those who come out to wave at trains, where the pack has them. */
  greeting?: TrainGreeting;
  setWaving(config: RuntimeWaving | undefined) {
    this.greeting?.clear();
    this.greeting = config && new TrainGreeting(config, this);
  }
  /** The colors of tricycles, and pedicabs, by area, where the pack has them. */
  rides?: Rides;
  setRides(config: RuntimeRides | undefined) {
    this.rides = config && new Rides(config);
  }
  /** Those who go somewhere together, where the pack has them. */
  crowds?: Crowds;
  setCrowds(config: RuntimeCrowds | undefined) {
    this.crowds?.clear();
    this.crowds =
      config &&
      new Crowds(config, this, {
        ...crashWorld(this),
        held: (m) => this.inspection?.held(m) ?? false,
        gone: (m) => this.newcomers.owe(m.rank),
      });
  }
  /** The trains that run, and what they run through, for whoever comes to see one. */
  readonly tracks = {
    trains: () => runningTrains([...this.tiles.values()], trainOwner(this)),
    ahead: (train: RunningTrain) => trackAheadOf(train, [...this.tiles.values()], trainOwner(this)),
    view: () => this.viewContext,
  };
  /** What a wheel that goes through a pothole does to others (pothole-hits.ts). */
  readonly holed: HitWorld = {
    clock: () => this.clock,
    emojiClock: () => this.emojiClock,
    tiles: () => this.tiles.values(),
    free: (life, owner) =>
      standsFree(this, life, owner) &&
      ('kind' in owner ||
        ('walker' in owner
          ? owner.rank < gathererShare(owner, this.lastLevels) * this.lastCrowd
          : vendorAttendance(owner, this.lastLevels, this.lastCrowd))),
    startle: (person, seconds, leaves) => this.outings.startle(person, seconds, leaves),
    soaked: new Soaked(),
  };
  setPeddlers(config: readonly PeddlerConfig[] | undefined) {
    this.peddlerOrdinarySnapshot = undefined;
    this.peddlerGeneration++;
    for (const population of this.peddlers.values()) population.clear();
    this.peddlers.clear();
    this.peddlerConfig = config ?? [];
  }
  readonly peddlerRouteWork = { left: 0 };
  stepPeddlers(dt: number, zoom: number | undefined, env: LifeEnv) {
    return stepPeddlers(this, dt, zoom, env);
  }

  /** What people who walk over open ground ask of it. */
  readonly onFoot: FootWorld = {
    open: (life, at, side, street) => openGround(this, life, at, side, street),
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
    dismiss: (m) => dismiss(this, m),
  };
  /** People who come out to do something and go back. */
  readonly outings = new Outings(this.onFoot);
  /** What they say and show meanwhile. */
  private readonly voices = new Voices(this.outings, () => this.emojiClock);
  /** The branches a storm brings down. */
  readonly branches: Branches = new Branches({
    tiles: () => this.tiles.values(),
    owns: (life, at) => inTile(at) && this.owns(life, at),
    ground: (life) => groundFor(life, this.groundTerrain, this.onFoot.fixed(life)),
    empty: (life, at, reach) =>
      life.movers.every(
        (m) =>
          Math.hypot(m.x / life.perMeter - at.x, m.y / life.perMeter - at.y) > reach ||
          !life.visibleMover(m, this.lastLevels, this.lastCrowd),
      ) && !this.rescue.near(life, at, reach),
    free: (life, at, reach) => !nearby(this, life, at, reach),
    clears: (life, at, reach) => clearsAway(this, life, at, reach),
    narrows: this.narrows,
    outings: this.outings,
    voices: this.voices,
    startle: (life, { x, y }, reach, most) => {
      const at = tileToLngLat(life.tile, { x: x * life.perMeter, y: y * life.perMeter });
      tapPeople(this, { at }, reach, most, 'scared');
    },
  });
  /** The boat that goes up and down a flooded street. */
  readonly rescue: RescueBoat = new RescueBoat({
    ...this.onFoot,
    tiles: () => this.tiles.values(),
    fallen: (life) => [
      ...this.branches.lying(life),
      ...[REPAIRS, SLABS].flatMap((crews) => [...this.narrows.closed(life, crews)]),
    ],
    out: (life, m) => life.visibleMover(m, this.lastLevels, this.lastCrowd),
    outings: this.outings,
    voices: this.voices,
  });
  /** The cars that die in the water of a flooded street. */
  readonly stalled = new StalledCars({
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
  readonly enforcers = new Enforcers({
    clock: () => this.clock,
    tiles: () => this.tiles.values(),
    owns: (life, at) => inTile(at) && this.owns(life, at),
    shown: (life, m) => this.owns(life, m) && life.visibleMover(m, this.lastLevels, this.lastCrowd),
    dark: () => this.signalTaps?.dark() ?? [],
    direct: (light, directed) => this.signalTaps?.direct(light, directed, signalStreets(this)),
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
      tapPeople(this, { at }, reach, most, moods, {
        eligible: ({ owner }) => !('sent' in owner && owner.sent),
      }),
  });
  /** What people say to the water they wade through. */
  readonly waders = new Waders({
    tiles: () => this.tiles.values(),
    free: (life, m) => standsFree(this, life, m) && !life.scenes.hidden(m) && !life.engaged(m),
    clock: () => this.emojiClock,
  });
  /** Whoever comes to a vendor the visitor asked to call. */
  readonly buyers = new Buyers({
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
  readonly folklore: FolkloreObserver;
  setFolklore(config: RuntimeFolklore | undefined) {
    this.folklore.setConfig(config);
  }
  visibleFolklore(zoom: number, center: readonly [number, number]) {
    return this.folklore.packet(zoom, center);
  }
  sampleFolklore(
    weather: Pick<LifeEnv, 'minutes' | 'folkloreDate'> | undefined,
    dt: number,
    pointer?: readonly [number, number],
    cellMeters = 0,
  ) {
    return sampleFolklore(this, weather, dt, pointer, cellMeters);
  }

  emergencyConfig?: EmergencyConfig;
  emergencyRouter?: EmergencyRouter;
  emergencyDispatch?: EmergencyDispatch;
  emergencyRegions?: readonly (readonly [number, number])[];

  configureEmergency(config?: EmergencyConfig, data?: EmergencyData) {
    if (!config && !data && !this.emergencyConfig && !this.emergencyRouter) return;
    this.emergencyConfig = config;
    this.setEmergency(data);
  }
  /** Optional geography changes preserve ordinary populations and static terrain. */
  setEmergency(data?: EmergencyData) {
    return setEmergency(this, data);
  }

  readonly crossingReservations = new CrossingReservations();
  crossingCellMeters = 0;
  private sourceSerial = 0;
  readonly nextSourceId = () => ++this.sourceSerial;
  puffPacket = EMPTY_PUFFS;
  effectCellMeters = 0;
  readonly puffSources = new Map<number, number>();
  readonly actorSources = new Map<VisibleAgent, number>();
  readonly birdOffset: Point = { x: 0, y: 0 };
  readonly puffSelector = new PuffSelector();
  /** Reply-owned storage: transferring a frame cannot detach simulation state. */
  get visiblePuffs() {
    return this.puffPacket;
  }
  readonly umbrellas = new UmbrellaMotion();
  umbrellaMotionVisible = false;
  cityLife: Pick<CityLifeConfig, 'schedules'> | undefined;
  setShopSchedule(shops: ShopSchedule | undefined) {
    this.cityLife = shops ? { schedules: { shops } } : undefined;
  }
  seasons: readonly SimulationSeason[] = [];
  seasonalConfig: SimulationSeason | undefined;
  seasonalTerrainKey = '';
  setSeasons(seasons: readonly SimulationSeason[]) {
    if (seasons === this.seasons) return;
    this.seasons = seasons;
    this.seasonsDirty = true;
  }
  seasonsDirty = false;
  readonly eventTrimmedStalls = new Set<TileLife>();
  /** Retired tiles retain their carts and reconcile the season when they return. */
  readonly appliedSeasons = new WeakMap<TileLife, SimulationSeason | null>();
  readonly stallAnchors = new WeakMap<TileLife, readonly SeasonAnchor[]>();
  readonly stallBounds = new WeakMap<TileLife, readonly number[]>();
  readonly stallInputs = new WeakMap<
    TileLife,
    {
      config: SimulationSeason;
      anchors: readonly SeasonAnchor[];
      neighbors: readonly TileLife[];
      quota: number;
    }
  >();

  readonly appliedCrowds = new WeakMap<TileLife, string>();
  readonly inspection?: LifeInspection;
  preparationEpoch = 0;
  /** Goes up as other lanes are closed: what was prepared until then is for streets of other widths. */
  laneEpoch = 0;
  hasBootstrapped() {
    return this.bootstrapped;
  }
  updateView(view: LifeViewContext) {
    this.viewContext = view;
  }
  *prepareTile(entry: LifeTile): Generator<void, TileLife, void> {
    this.closures?.fit(entry.tile, entry.life);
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
      this.rides,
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
  viewContext?: LifeViewContext;
  bootstrapped = false;
  previouslyVisible = new WeakSet<Mover>();
  birthCursor = 0;
  birthCredit = 0;
  readonly junctions = new JunctionTable();
  readonly reciprocalBlockers = new WeakMap<Mover, { other: Mover; at: number }>();
  readonly passingActors = new WeakMap<Mover, Mover>();
  readonly failedYield = new WeakMap<Mover, number>();
  readonly yieldingActors = new WeakMap<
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
  readonly junctionTraffic = new JunctionTraffic();
  crossingGeometryVersion = 0;
  preparedCrossingVersion = -1;
  readonly dirtyCrossingConsumers = new Set<TileLife>();

  roadCache = new WorldRoadCache();
  metricTerrain = new WeakMap<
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
  /** What the terrain of all tiles is measured in (world/ground.ts `sharedFrame`). */
  sharedFrame?: MetricFrame;
  /** What each tile's lanes were planned round. A private world shares its owner's. */
  laneReaders = new WeakMap<TileLife, LaneReader>();
  /** Weak ownership releases evicted agents. A stored body never aliases the next trial. */
  groundBuffers = new WeakMap<object, { live: Body[]; trial: Body[] }>();
  readonly groundPrevious: Body[] = [];
  readonly groundSample: Body[] = [];
  railTopology?: {
    key: string;
    routes: { life: TileLife; line: number; id: number; ends: string[] }[][];
  };
  groundTerrain?: GroundTerrain;
  eventTileDescriptors?: {
    terrain: GroundTerrain;
    tiles: { life: TileLife; x: number; y: number; endX: number; endY: number; units: number }[];
  };
  preparedTerrain = new WeakMap<TileLife, GroundTerrain>();
  preparedSettled = new WeakSet<TileLife>();
  preparationTouched = new WeakSet<TileLife>();
  seamWait = new WeakMap<Mover, { key: string; at: number }>();
  rejectedSeams = new WeakMap<
    Mover,
    { key: string; seconds: number; at: number; queued: boolean; final?: boolean }
  >();
  readonly queuedSeams = new Map<Mover, TileLife>();
  /** Those whom something kept from crossing into the next tile for too long (`SQUEEZE`). */
  readonly seamSqueezes = new WeakSet<object>();
  preparedRegistered?: WeakSet<TileLife>;
  readonly idleSample: Body[] = [];
  arrivals = new Map<string, { rng: () => number; left: number; occupied: boolean }>();
  /** Those that somebody asked for with a click, until they come (arrivals.ts `callTrain`). */
  calledTrains: CalledTrain[] = [];
  readonly tiles = new Map<string, TileLife>();
  readonly retired = new Map<string, { life: TileLife; at: number }>();
  readonly history = new WeakMap<TileLife, LifeHistory>();
  covers = new Map<TileLife, readonly TileId[]>();
  mixedZoom = false;
  traffic: ResolvedTraffic;
  readonly scenes = new Map<string, ProcessionScene | GroundProcessionScene>();
  /** Seconds simulated, for played processions. */
  clock = 0;
  emojiClock = 0;
  played:
    | {
        id: string;
        start: number;
        elapsed: number;
        timing?: EventTiming;
        time?: { progress: number; value: EventTime };
      }
    | undefined;
  suspendedLiveOwners?: {
    id: string;
    occurrence?: string;
    owners: Map<string, object>;
    adoption?: {
      scene: GroundProcessionScene;
      state: ReturnType<GroundProcessionScene['saveAdoption']>;
    };
  };
  eventAgents: VisibleAgent[] = [];
  eventReservations?: {
    terrain: GroundTerrain;
    scope: string;
    scene: GroundProcessionScene;
    actors: { token: object; body: Body; owner: TileLife }[];
    spans: { token: object; body: Body }[];
  };
  eventOwners = new Map<string, object>();
  private eventGrounds = groundsForRoutes([]);
  /** The city's events, whose streets its own crews leave alone. */
  eventRoutes: readonly ProcessionRoute[] = [];
  /** Event cheer exchange ids by event kind, from the dialogue catalog. */
  cheers?: ReturnType<typeof eventCheers>;
  private trafficClosureCache?: {
    scene: GroundProcessionScene | ProcessionScene;
    terrain: GroundTerrain;
    index: PolygonIndex | undefined;
  };
  readonly reconciledActors = new WeakMap<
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
  /** `since`: how long ago, s, it was told how far through it is. */
  live: { id: string; progress: number; occurrence?: string; since: number } | undefined;
  /** Who is out and how hard it rains, as last drawn (`visible`): the flocks react to them. */
  lastLevels: Activity | undefined;
  lastCrowd = 1;
  private thinned?: { of: Activity; crowd: number; levels: Activity };
  /**
   * Who is out for whoever moves: at a lower quality only those who are drawn, or a car would stop
   * for someone nobody sees.
   */
  get outLevels(): Activity | undefined {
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
  wasOut = new WeakMap<TileLife, { levels: Activity; shown: number }>();
  lastRain = 0;
  river = 0;
  readonly emojiMemory = new EmojiMemory();
  private routeCalls?: RouteCalls;
  /** Where the city's jeepneys and buses go, for their drivers to call out. */
  setRoutes(routes: RuntimeRoutes | undefined) {
    this.routeCalls = routes && new RouteCalls(routes);
  }
  stallRows: readonly StallRow[] = [];
  /** Which streets are lined with stalls; before the tiles come, which get theirs as they are made. */
  setStallRows(rows: readonly StallRow[] = []) {
    this.stallRows = rows;
  }
  get emojiOptions(): TileEmojiOptions {
    return {
      memory: this.emojiMemory,
      enabled: this.emojiObserver,
      routes: () => this.routeCalls,
    };
  }
  emojiView?: LifeEnv['emojiView'];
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
    readonly profiler?: FrameProfiler,
    readonly momentOptions?: MomentOptions,
    itemInspection = false,
    readonly emojiObserver = true,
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
    return clearTiles(this);
  }

  /** Whether a tile's agents are drawn there, where a finer one covers part of it. */
  owns(life: TileLife, p: { x: number; y: number }) {
    // Uniform-zoom steady state has no covered footprints.
    return !this.mixedZoom || !masked(life.tile, p, this.covers.get(life));
  }
  /** Revive frozen tiles, then reconcile only regions whose zoom ownership changed. */
  sync(
    tiles: readonly LifeTile[],
    focus?: readonly [number, number],
    view?: LifeViewContext,
    prepared?: ReadonlyMap<string, TileLife>,
    bootstrap = false,
  ) {
    return sync(this, tiles, focus, view, prepared, bootstrap);
  }

  carry(
    target: TileLife,
    donors: readonly LifeDonor[],
    gained: (p: { x: number; y: number }) => boolean,
    transferred: Set<Mover>,
    guard: ReturnType<LifeWorld['groundGuard']>,
    focus?: readonly [number, number],
  ) {
    return carry(this, target, donors, gained, transferred, guard, focus);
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
    return yield* prepareActivation(this, entries, ready);
  }

  /** Ordinary traffic yields the full carriageway for the active street event. */
  trafficClosure() {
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

  groundGuard(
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
  laneTerrain(life: TileLife): LaneTerrain | undefined {
    return laneTerrain(this, life);
  }

  *groundGuardSteps(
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
    return yield* groundGuardSteps(
      this,
      minimum,
      fresh,
      bounds,
      allBodies,
      region,
      cooperative,
      admitEvents,
      eventBounds,
      shows,
    );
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
      | 'sky'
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
    return step(
      this,
      dt,
      gustAt,
      zoom,
      bounds,
      wind,
      weather,
      cellMeters,
      cellAspect,
      effectCellMeters,
      pointer,
      pointerRest,
      gust,
      taps,
      tapPointer,
      acts,
    );
  }

  /** Who drives into the part of the map that moves, for those who drove out of it. */
  readonly newcomers = new Newcomers<TileLife>();

  admitBirths(dt: number) {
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
      boatRoom: (life: TileLife, mover: Mover) => boatRoom(this, life, mover, mover, []),
      count: this.profiler && ((event: ContinuityCounter) => this.profiler!.countContinuity(event)),
    };
    admitBirths(context, dt);
    this.birthCredit = context.credit;
    this.birthCursor = context.cursor;
  }

  /** Trains that have been looked at once (`stepArrivals`). */
  readonly metTrains = new WeakSet<Mover>();

  /** Host commands use the current route to retain only compatible ordinary drawables. */
  processionRoute(id: string | undefined) {
    return id ? this.scenes.get(id)?.route : undefined;
  }
  /** The city's processions (its `<slug>.processions.json`). */
  setProcessions(routes: readonly ProcessionRoute[]) {
    this.played = undefined;
    this.live = undefined;
    this.suspendedLiveOwners = undefined;
    releaseEventActors(this);
    this.eventGrounds = groundsForRoutes(routes);
    this.eventRoutes = routes;
    this.scenes.clear();
    for (const route of routes)
      this.scenes.set(
        route.id,
        route.kind === 'fluvial' ? new ProcessionScene(route) : new GroundProcessionScene(route),
      );
    reconcileEventTraffic(this);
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
    const adopted = handover(this, id);
    this.played = { id, start: this.clock, elapsed: 0, timing };
    releaseEventActors(this, false, adopted);
    reconcileEventTraffic(this);
    return true;
  }

  stop() {
    if (this.played) finishPlayback(this);
  }

  /** The procession under way by its schedule, and how far through it is; or none. */
  setLive(id: string | undefined, progress = 0, occurrence?: string) {
    if (!(progress >= 0 && progress < 1)) id = undefined;
    if (id !== this.live?.id || occurrence !== this.live?.occurrence) {
      const adopted = !this.played && id ? handover(this, id) : false;
      if (!this.played) releaseEventActors(this, false, adopted);
      else {
        const old = this.live && this.scenes.get(this.live.id);
        if (this.live?.id !== this.played.id && old instanceof GroundProcessionScene) old.reset();
      }
      this.suspendedLiveOwners = undefined;
    }
    if (this.live && id === this.live.id && occurrence === this.live.occurrence) {
      // The clock that says so and the one that steps differ a little: nobody walks back for that.
      const shown = this.liveProgress();
      if (shown > progress && shown - progress < this.liveShare(LIVE_AHEAD)) progress = shown;
    }
    this.live = id && this.scenes.has(id) ? { id, progress, occurrence, since: 0 } : undefined;
    syncEventTaps(this);
    reconcileEventTraffic(this);
  }

  /** What `seconds` are of the live procession, 0–1. */
  private liveShare(seconds: number) {
    return seconds / (this.scenes.get(this.live!.id)!.route.schedule.duration_min * 60);
  }

  /** How far through the live procession is now: it goes on between the times it is told. */
  private liveProgress() {
    if (!this.live) return 0;
    const { progress, since } = this.live;
    return Math.min(1 - 1e-9, progress + this.liveShare(Math.min(LIVE_AHEAD, since)));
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
      finishPlayback(this);
    }
    return this.live && { id: this.live.id, progress: this.liveProgress(), live: true };
  }

  get size() {
    return this.tiles.size;
  }

  /** The same frozen/running clock used by traffic stopping and fixture colors. */
  get signalClock() {
    return this.clock;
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
    return visible(this, zoom, levelsOrDaylight, center, weather, bounds, crowd, maxAgents);
  }
}

import {
  LIFE_SITE_KINDS,
  shopHours,
  shopOpen,
  type CityLifeConfig,
  type LifeSiteKind,
} from '@atlas/shared';
import { dist } from '../math';
import { inTile, SITE_STRIDE, type LifeGeometry, type LifeLine } from './geometry';
import { WalkingGraph, type WalkPoint } from './navigation';
import { vendorAt } from './market-street';
import { moverShare, peopleShare } from './mover-share';
import { between, random, hashString, sample } from './random';
import { setsOff, stepTarp, TARP, waveAt } from './tarps';
import { VEHICLES } from './vehicles';
import {
  isWalker,
  RUN,
  RECOVERY,
  usableLines,
  kinematicsOf,
  SHELTER_DEPARTURE,
  HAILING,
  HEAT,
  POINTER,
  ERRANDS,
  hotAt,
  inHours,
  TURN_AROUND,
  underUmbrella,
  umbrellaShare,
  WALK_TURN,
  type Activity,
} from './config';
import { exposed, runPace } from './running';
import { showerOver, type TileShower } from './cloudburst';
import { animalSize, memberSize } from './occupancy';
import { withinGround } from './pet-habits';
import { leadPace } from './petting';
import type { Mover, Stall } from './simulate';
import { faceGroup, headFor, restoreMover, snapshotMover, turnsSharply } from './mover-pose';
import { facingNow, headingTurn, walkerFacing } from './walking';
import { walkerKind } from './walker-kinds';
import { stopBefore, stoppingReach, type MotionLimit } from './motion';
import { complete } from './cooperate';
import type { LifeDiagnostics } from './diagnostics';
import { Errands, findDoorways, type Doorway } from './errands';
import {
  HAILABLE,
  hailBits,
  Hailing,
  Landings,
  type CurbSpot,
  type Landing,
  type RoadAhead,
} from './hailing';

export const INTERACTIONS = {
  stopQueue: 6,
  vendorQueue: 4,
  terminalQueue: 3,
  /** Begin service only after the vehicle has completed its approach, m/s. */
  arrivalSpeed: 0.1,
  /**
   * Blend a transit vehicle from its ordinary lane toward the curb over at least this distance, m;
   * `curbRun` is the road it takes per metre of that move, m, and `curbTightest` the shortest
   * it may take, so a smoothstep's steepest slope stays below a vehicle's 15° heading limit.
   */
  curbBlend: 20,
  curbRun: 6,
  curbTightest: 5.6,
  /** Extra distance for selecting an approaching service stop, m. */
  stopPad: 4,
  /** Seconds a vehicle serves a stop, and a customer spends at a stall. */
  dwell: [8, 15],
  purchase: [3, 6],
  rainOn: 0.5,
  rainOff: 0.2,
  /** So much farther than the farthest cover a visitor's little cloud keeps people in there, m. */
  cloudBy: 10,
  /** Default site search radius, m; caught walkers use `RUN.shelter.reach`. */
  reach: 35,
  /** Per-scan admission chances for covered sites in rain and visits in dry weather. */
  shelterChance: 0.7,
  visitChance: 0.12,
} as const;
export type Site = WalkPoint & {
  /**
   * `curb` is a passing stop of its own: where someone waves down a ride, or gets off. At `work` a
   * crew's vehicle stands (life/service-vehicles.ts), for as long as whoever sent it has it stay.
   */
  kind: LifeSiteKind | 'vendor' | 'rest' | 'shade' | 'door' | 'curb' | 'work';
  modes: number;
  covered: boolean;
  queue: Mover[];
  capacity: number;
  hx: number;
  hy: number;
  road: number;
  roadWidth: number;
  direction: number;
  stall?: Stall;
  door?: Doorway;
  clearingShower?: number;
  /** How far the stop stands off its road's centre line, m, measured from its nearest segment. */
  roadGap?: number;
  /** Which way people wait here, if not the way the traffic goes. */
  facing?: { hx: number; hy: number };
  /** Seconds left of waving at a ride that is coming along. */
  wave?: number;
  /** Where to walk on from a curb. */
  footing?: Landing['footing'];
  /** The ride that is on its way to a curb. */
  ride?: Mover;
};
export type Visit = {
  site: Site;
  state:
    | 'approach'
    | 'wait'
    | 'purchase'
    | 'board'
    | 'aboard'
    | 'inside'
    | 'shelter'
    | 'rest'
    | 'shade'
    | 'return';
  path: WalkPoint[];
  trail: WalkPoint[];
  next: number;
  time: number;
  seat: number;
  sheltering: boolean;
  shading?: boolean;
  shadeWindow?: number;
  leave?: number;
  leaveShower?: number;
  blocked: number;
  /** A completed mapped return still owns its blockage until the final pose is accepted. */
  handoffBlocked?: boolean;
  retryAt?: number;
  progress?: {
    x: number;
    y: number;
    hx: number;
    hy: number;
    target?: WalkPoint;
    intent?: { hx: number; hy: number };
  };
  /** Preferred side for checked detours; independent of the ordinary route's avoidance. */
  sidestep?: 1 | -1;
  /** Keep an accepted bypass waypoint until reached, instead of aiming back at the blocker. */
  bypass?: {
    target: WalkPoint;
    side: WalkPoint;
    retreat?: WalkPoint;
    start: WalkPoint;
    hx: number;
    hy: number;
    progress: number;
  };
  /** Where on their own line someone at a curb walks on from. */
  home?: WalkPoint;
  /** Cancellation waits for the full footprint to leave the crossing before reversing. */
  returnPending?: boolean;
};
type Service = {
  site: Site;
  time: number;
  boarded: number;
  arriving: boolean;
  passenger?: Mover;
  /** At a curb: seconds left to wait for, and who gets off once `time` is down to `out`. */
  patience?: number;
  rider?: Mover;
  out?: number;
  /** Metres from the stop when the service began: the curb move has only this much road. */
  from?: number;
};
export type YieldHooks<Prefix extends unknown[] = []> = {
  contact?: (...args: [...Prefix, mover: Mover, trial?: Mover]) => void;
  yielding?: (mover: Mover) => Mover | undefined;
  holding?: (...args: [...Prefix, mover: Mover, changedOnly?: boolean]) => boolean;
  holdingCorridor?: (...args: [...Prefix, mover: Mover, before: Mover]) => boolean;
  passing?: (mover: Mover) => boolean;
  cancelYield?: (mover: Mover) => void;
};
type MoveGuard = ((mover: Mover, before: Mover, reserve?: boolean) => boolean) & YieldHooks;
/** The length of a way, tile units. */
const wayLeft = (path: readonly WalkPoint[]) =>
  path.reduce((length, p, i) => length + (i ? dist(path[i - 1]!, p) : 0), 0);
/** `fromStop` as road, for a stop `gap` m off its centre line. */
const roadOf = (from: number, gap: number) => Math.sqrt(from * (from + 2 * gap));
/** How far `p` lies ahead of a mover along its heading (negative: behind it). */
const ahead = (p: WalkPoint, m: Mover) => (p.x - m.x) * m.hx + (p.y - m.y) * m.hy;

/** Independent samples retain fractional ranks and never advance the scene stream. */
export const personSample = (m: Pick<Mover, 'rank'>, epoch: number, purpose: string) =>
  random(hashString(`${purpose}/${m.rank}/${epoch}`))();

export function departureDelay(m: Mover, shower: number): number {
  const u = personSample(m, shower, 'departure');
  return m.group?.some((w) => underUmbrella(w, umbrellaShare(1, 0)))
    ? between(() => u, SHELTER_DEPARTURE.umbrella)
    : SHELTER_DEPARTURE.first + (SHELTER_DEPARTURE.last - SHELTER_DEPARTURE.first) * u * u;
}

/**
 * How far off a road's edge a party stands or steps down. A diagonal adult reaches farther than
 * half its width: this leaves the full rotating footprint and collision gap outside a vehicle.
 */
const curbClearance = (person: Mover): number =>
  Math.max(
    0.75,
    ...(person.group ?? []).map((w) => {
      const size = memberSize(w.figure);
      return Math.hypot(w.lateral, w.back) + Math.hypot(size.length, size.width) / 2 + 0.17;
    }),
  );

/** Where somebody waits for a ride. */
const RIDES: ReadonlySet<Site['kind']> = new Set(['curb', 'stop', 'terminal']);

const curbSite = (spot: CurbSpot, capacity: number, facing?: Site['facing']): Site => ({
  ...spot,
  kind: 'curb',
  modes: HAILABLE,
  covered: false,
  queue: [],
  capacity,
  facing,
});

/** A stop of a crew's vehicle, from where it begins to come over to the curb, m. */
const workAt = (spot: CurbSpot, from: number): Service => ({
  site: { ...curbSite(spot, 0), kind: 'work', modes: 0 },
  arriving: true,
  boarded: 0,
  from,
  time: Infinity,
});

/** Reservations and small local scenes, using the tile's existing inhabitants. */
export class LocalScenes {
  private returningToRoute?: Mover;
  private readonly returnSteps = new Set<Mover>();

  /** A completed return that already spent this frame's walking budget. */
  usedReturnStep(m: Mover): boolean {
    return this.returnSteps.has(m);
  }
  get hasReturnSteps(): boolean {
    return this.returnSteps.size > 0;
  }

  /** Effective walking offset during a scene or its checked route handoff. */
  walkingOffset(m: Mover, identity = m): number {
    return this.visits.has(identity) && this.returningToRoute !== identity ? 0 : (m.avoid ?? 0);
  }

  /** Normal purchase outcomes, bounded and replaced on every accepted step. */
  readonly purchaseCompletions: { mover: Mover; stall: Stall; key: object }[] = [];
  /** Whose tarps have just begun to go out, or back. */
  readonly tarpsMoved: Stall[] = [];
  /** Bounded, frame-local entry notifications; observers cannot mutate service ownership. */
  readonly speechEvents: {
    kind: 'purchase' | 'wait' | 'shelter' | 'arrival' | 'shade' | 'clearing';
    mover: Mover;
    visit: Visit;
    key: object;
    shower?: number;
  }[] = [];
  private speechEvent(
    kind: 'purchase' | 'wait' | 'shelter' | 'arrival' | 'shade' | 'clearing',
    mover: Mover,
    visit: Visit,
    shower?: number,
  ) {
    if (this.speechEvents.length < 8)
      this.speechEvents.push({ kind, mover, visit, key: {}, shower });
  }
  readonly visits = new Map<Mover, Visit>();
  readonly sites: Site[] = [];
  readonly services = new Map<Mover, Service>();
  /** Kept apart from `sites`: only a walker's own line leads to them (`Errands.pick`). */
  readonly errands: Errands;
  /** Residents who start out indoors, unseen until the first step places them. */
  private settling?: Set<Mover>;
  private readonly graph: WalkingGraph;
  private readonly rng: () => number;
  private readonly cooldown = new Map<Mover, number>();
  private readonly shadeCooldown = new WeakSet<Mover>();
  private returnAfterInspection?: WeakSet<Mover>;
  private readonly yielding = new WeakMap<
    Mover,
    {
      anchor: Mover;
      path: WalkPoint[];
      next: number;
      returning: boolean;
      seconds: number;
      returnBlocked: number;
      returnDistance?: number;
      returnRetry?: number;
    }
  >();
  private readonly yieldHeld = new WeakSet<Mover>();
  /** The stop each vehicle last left, which it doesn't serve again while it is near. */
  private readonly stopCooldown = new Map<Mover, Site>();
  /** Those still steering back to their lane from one: only they need its curb worked out. */
  private readonly pullingOut = new Map<Mover, Pick<Service, 'site' | 'from'>>();
  /** Metres a vehicle must move sideways to a road's curb, or its own; set by the tile. */
  curbShift: (m: Mover, line?: number) => number = () => 0;
  /**
   * Whether a vehicle may pull over at a curb, clear of anything it would hold up; set by the tile
   * that owns it. Without one, nobody waves down a ride.
   */
  curbside: (spot: CurbSpot) => boolean = () => false;
  /** The roads a vehicle will take over so many metres, its own first; set by the tile. */
  roadsAhead: (m: Mover, metres: number) => readonly RoadAhead[] = () => [];
  /** Have a vehicle turn that way next; set by the tile. */
  takeRoad: (m: Mover, road: RoadAhead) => void = () => {};
  /** The ground a cell covers, m, which is the least anyone takes up; set by the tile. */
  cell: () => number = () => 0;
  /** Forget what a walker was held up by, now that they are somewhere else; set by the tile. */
  relocated: (m: Mover) => void = () => {};
  /** How fast someone gets on at most where they are, tile units per second. */
  stride: (m: Mover) => number = () => Infinity;
  private readonly hailing: Hailing;
  private readonly landings: Landings;
  /** Whether vehicles wait in line at this curb, so that nobody else stops there (crowds/lines.ts). */
  lined?: ((spot: WalkPoint) => boolean) | undefined;
  /** The `curb` sites people wait at, which are in `sites` too. */
  private readonly hails: Site[] = [];
  private wet = false;
  /** What falls here from the visitor's little clouds, besides (cloudburst.ts). */
  clouds: readonly TileShower[] = [];
  /** It rains, or a cloud does somewhere here. */
  private pours = false;
  private showers = 0;
  private rain = 0;
  private pointerPeople?: ReadonlySet<object>;
  private pointerShade = false;
  private cursorCatFlee?: (m: Mover) => boolean;
  private readonly cursorHolds = new Map<Mover, number>();
  readonly cursorAdmissions: Mover[] = [];
  private scan = 0;
  private cursor = 0;
  private minutes = -1;
  private hoursDirty = false;
  private cityLife: Pick<CityLifeConfig, 'schedules'> | undefined;

  constructor(
    private readonly geo: LifeGeometry,
    readonly perMeter: number,
    seed: number,
    stalls: readonly Stall[],
    private readonly idleGuard?: (mover: Mover) => boolean,
    private readonly busy?: (mover: Mover) => boolean,
    deferred = false,
    /** The tile's place in the world, tile units: a shop keeps the hours its light does. */
    private readonly origin?: WalkPoint,
  ) {
    this.graph = new WalkingGraph(geo, perMeter, true);
    this.rng = random(seed ^ 0xb5297a4d);
    this.errands = new Errands(seed, perMeter, geo.coords);
    this.hailing = new Hailing(seed);
    this.landings = new Landings(geo, perMeter);
    if (!deferred) complete(this.prepare(geo, stalls));
  }
  *prepare(geo: LifeGeometry, stalls: readonly Stall[]): Generator<void, void, void> {
    yield* this.graph.prepare(geo);
    for (let i = 0; i < geo.sites.length; i += SITE_STRIDE) {
      yield;
      const kind = LIFE_SITE_KINDS[geo.sites[i + 2]!];
      if (!kind) continue;
      const site: Site = {
        x: geo.sites[i]!,
        y: geo.sites[i + 1]!,
        kind,
        modes: geo.sites[i + 3]!,
        covered: geo.sites[i + 4] === 1,
        queue: [],
        capacity: kind === 'shelter' ? 12 : INTERACTIONS.stopQueue,
        hx: 1,
        hy: 0,
        road: -1,
        roadWidth: 6,
        direction: 1,
      };
      const entrance = this.graph.entrance(site);
      if (!entrance || !inTile(entrance)) continue;
      site.x = entrance.x;
      site.y = entrance.y;
      yield* this.attachRoad(site, geo);
      this.sites.push(site);
    }
    for (const stall of stalls) {
      this.addStall(stall);
      yield;
    }
    for (let i = 0; i < geo.perches.length; i += 2) {
      yield;
      const entrance = this.graph.entrance({ x: geo.perches[i]!, y: geo.perches[i + 1]! });
      if (!entrance || !inTile(entrance)) continue;
      const site: Site = {
        ...entrance,
        kind: 'shade',
        modes: 0,
        covered: false,
        queue: [],
        capacity: HEAT.treeSeats,
        hx: 1,
        hy: 0,
        road: -1,
        roadWidth: 6,
        direction: 1,
      };
      yield* this.attachRoad(site, geo);
      this.sites.push(site);
    }
    for (const door of yield* findDoorways(geo, this.perMeter, this.graph, this.origin))
      this.errands.add(door);
    yield* this.landings.prepare(
      (a, b) => this.graph.clear(a, b),
      (spot) => this.curbside(spot),
    );
  }

  addStall(stall: Stall) {
    const { perMeter } = this;
    if (!inTile(stall)) return;
    const [along, across] = vendorAt(stall);
    const site: Site = {
      x: stall.x + (stall.hx * along - stall.hy * across) * perMeter,
      y: stall.y + (stall.hy * along + stall.hx * across) * perMeter,
      kind: 'vendor',
      modes: 0,
      covered: false,
      queue: [],
      capacity: INTERACTIONS.vendorQueue,
      hx: stall.hx,
      hy: stall.hy,
      road: -1,
      roadWidth: 6,
      direction: 1,
      stall,
    };
    this.sites.push(site);
    this.sites.push({
      ...site,
      kind: 'rest',
      queue: [],
      capacity: 1,
      x: site.x - site.hx * 2 * perMeter,
      y: site.y - site.hy * 2 * perMeter,
    });
  }

  /** `dt` seconds of a stall's tarp, where it rains on it (`wet`) or not. */
  private tarp(stall: Stall, wet: boolean, dt: number) {
    // Folded away, on a dry day.
    if (!wet && stall.tarp && !stall.tarp.out && !stall.tarp.open) return;
    const { origin = { x: 0, y: 0 }, perMeter } = this;
    const turn = waveAt((origin.x + stall.x) / perMeter, (origin.y + stall.y) / perMeter);
    const now = stepTarp(stall.tarp, wet, dt, turn, sample(Math.floor(stall.rank * 0xffff), 0, 72));
    if (setsOff(stall.tarp, now)) this.tarpsMoved.push(stall);
    stall.tarp = now;
    stall.covered = now.open >= TARP.covers;
  }

  /** Removed placements must not leave reservable vendor/rest sites behind. */
  removeStall(stall: Stall) {
    for (const [mover, visit] of this.visits)
      if (visit.site.stall === stall && visit.state !== 'return') this.requestReturn(mover, visit);
    for (let i = this.sites.length - 1; i >= 0; i--)
      if (this.sites[i]!.stall === stall) {
        this.sites[i]!.queue.length = 0;
        this.sites.splice(i, 1);
      }
  }

  /**
   * Service/passenger relationships cannot be separated by a tile transfer. A crew's vehicle takes
   * its stop along (`takeOver`).
   */
  transferable(m: Mover): boolean {
    const service = this.services.get(m);
    if (
      this.busy?.(m) ||
      (service && service.site.kind !== 'work') ||
      this.visits.has(m) ||
      this.yielding.has(m)
    )
      return false;
    for (const service of this.services.values()) if (service.passenger === m) return false;
    return true;
  }

  /** Release all references, including private cooldowns, without advancing any random stream. */
  release(m: Mover): void {
    this.cursorHolds.delete(m);
    const service = this.services.get(m);
    if (service?.passenger) {
      const visit = this.visits.get(service.passenger);
      if (visit?.state === 'board') this.returning(service.passenger, visit);
    }
    for (const s of this.services.values()) {
      if (s.passenger === m) s.passenger = undefined;
      if (s.rider === m) s.rider = undefined;
    }
    this.hailing.release(m);
    for (const site of this.hails) if (site.ride === m) site.ride = undefined;
    for (const site of this.sites) site.queue = site.queue.filter((p) => p !== m);
    const door = this.visits.get(m)?.site;
    if (door?.door) door.queue = door.queue.filter((p) => p !== m);
    this.settling?.delete(m);
    this.services.delete(m);
    this.visits.delete(m);
    this.cooldown.delete(m);
    this.shadeCooldown.delete(m);
    this.stopCooldown.delete(m);
    this.pullingOut.delete(m);
    this.yielding.delete(m);
    this.yieldHeld.delete(m);
  }

  private *attachRoad(site: Site, geo: LifeGeometry): Generator<void, void, void> {
    let best = 25 * this.perMeter;
    for (let line = 0; line < geo.kinds.length; line++) {
      if (!usableLines.vehicle.includes(geo.kinds[line]! as LifeLine)) continue;
      for (let v = geo.starts[line]!; v < geo.starts[line + 1]! - 1; v++) {
        if ((v & 63) === 0) yield;
        const ax = geo.coords[v * 2]!;
        const ay = geo.coords[v * 2 + 1]!;
        const dx = geo.coords[v * 2 + 2]! - ax;
        const dy = geo.coords[v * 2 + 3]! - ay;
        const length = Math.hypot(dx, dy);
        if (length === 0) continue;
        const t = Math.max(0, Math.min(1, ((site.x - ax) * dx + (site.y - ay) * dy) / length ** 2));
        const x = ax + dx * t;
        const y = ay + dy * t;
        const d = Math.hypot(site.x - x, site.y - y);
        if (d < best) {
          best = d;
          site.road = line;
          site.roadGap = d / this.perMeter;
          site.roadWidth = geo.widths[line] || 6;
          site.direction = dx * (site.y - y) - dy * (site.x - x) >= 0 ? 1 : -1;
          site.hx = (dx / length) * site.direction;
          site.hy = (dy / length) * site.direction;
        }
      }
    }
  }

  private queuePoint(site: Site, seat: number): WalkPoint {
    return {
      x: site.x - site.hx * seat * 1.5 * this.perMeter,
      y: site.y - site.hy * seat * 1.5 * this.perMeter,
    };
  }

  /** Explicit entry point also used by deterministic scene tests. */
  purchaseEligible(m: Mover) {
    return (
      m.kind === 'person' &&
      !this.cooldown.has(m) &&
      !this.visits.has(m) &&
      !this.yielding.has(m) &&
      !this.busy?.(m)
    );
  }
  /** A failed route/capacity check yields to the next bounded, nearest-first passerby. */
  purchase(stall: Stall, people: readonly Mover[]) {
    if (stall.open === false || this.wets(stall)) return false;
    const index = this.sites.findIndex((site) => site.kind === 'vendor' && site.stall === stall);
    if (index < 0) return false;
    const candidates = people
      .map((m, order) => ({ m, order, distance: dist(m, stall) }))
      .filter(
        ({ m, distance }) =>
          this.purchaseEligible(m) && distance <= INTERACTIONS.reach * this.perMeter,
      )
      .sort((a, b) => a.distance - b.distance || a.m.rank - b.m.rank || a.order - b.order)
      .slice(0, 32);
    for (const { m } of candidates) if (this.reserve(m, index)) return true;
    return false;
  }
  reserve(m: Mover, index: number, shading = false): boolean {
    const site = this.sites[index];
    if (
      !site ||
      this.visits.has(m) ||
      this.yielding.has(m) ||
      this.busy?.(m) ||
      (isWalker(m.kind) && !this.canIdle(m))
    )
      return false;
    const seat = this.freeSeat(m, site);
    if (seat === undefined) return false;
    const point = this.queuePoint(site, seat);
    if (!inTile(point)) return false;
    if (isWalker(m.kind) && !this.canIdle({ ...m, ...point, hx: site.hx, hy: site.hy, avoid: 0 }))
      return false;
    // A visit walks the body itself: it sets out from where the walker stands on the line's width.
    const lane = isWalker(m.kind) ? (m.avoid ?? 0) * this.perMeter : 0;
    const start = { x: m.x - m.hy * lane, y: m.y + m.hx * lane };
    if (lane && (!inTile(start) || !this.onSegment(m))) return false;
    const path = this.route(start, point);
    if (!path || !path.every(inTile)) return false;
    if (shading && wayLeft(path) > HEAT.reach * this.perMeter) return false;
    this.begin(m, site, seat, path, shading);
    return true;
  }

  /** The first run of free places for the whole company, or undefined when they don't all fit. */
  private freeSeat(m: Mover, site: Site): number | undefined {
    const size = m.group?.length ?? 1;
    const occupied = new Set(
      site.queue.flatMap((p) => {
        const seat = this.visits.get(p)!.seat;
        return Array.from({ length: p.group?.length ?? 1 }, (_, i) => seat + i);
      }),
    );
    for (let seat = 0; seat + size <= site.capacity; seat++)
      if (!Array.from({ length: size }, (_, i) => seat + i).some((s) => occupied.has(s)))
        return seat;
    return undefined;
  }

  /** Start walking a checked `path`, which sets out from where the walker's body stands. */
  private begin(m: Mover, site: Site, seat: number, path: WalkPoint[], shading = false) {
    site.queue.push(m);
    if (isWalker(m.kind) && m.avoid) {
      m.x = path[0]!.x;
      m.y = path[0]!.y;
      m.avoid = 0;
    }
    if (m.bend) {
      m.momentFacing ??= walkerFacing(m);
      m.bend = undefined;
    }
    // Nothing eases this during a visit, so it may not be left half done.
    m.roadYaw = undefined;
    this.visits.set(m, {
      site,
      state: 'approach',
      path,
      // Its first point is where the visit began, where the visitor returns to.
      trail: [{ x: m.x, y: m.y }],
      next: 1,
      seat,
      time: 0,
      sheltering: site.covered && this.wets(m),
      ...(shading && { shading: true, shadeWindow: Math.floor(this.minutes / HEAT.window) }),
      blocked: 0,
    });
    m.pause = 0;
  }

  /** Whether a walker is simply walking on, with nothing else in hand to finish first. */
  private free(m: Mover): boolean {
    return !(
      m.pause > 0 ||
      m.turning ||
      this.yielding.has(m) ||
      this.busy?.(m) ||
      m.crossingWait?.waiting ||
      m.crossingWait?.commitments.length
    );
  }

  /** Turn off the walk to a door just ahead, when the whole company can walk up to it. */
  private errand(m: Mover, guard?: MoveGuard, owns?: (p: WalkPoint) => boolean): void {
    if (!this.free(m)) return;
    const site = this.errands.pick(m, this.caught(m), owns);
    if (!site?.door || !this.onSegment(m) || !this.canIdle(m)) return;
    // One at a time through a doorway.
    if (site.queue.some((p) => this.visits.get(p)!.state === 'approach')) return;
    const seat = this.freeSeat(m, site);
    if (seat === undefined) return;
    const lane = (m.avoid ?? 0) * this.perMeter;
    const start = { x: m.x - m.hy * lane, y: m.y + m.hx * lane },
      door = this.errands.standing(m, site.door);
    // Straight across to the door, or else along the walk until it is beside them.
    for (const path of [
      [start, door],
      [start, { ...site.door.walk }, door],
    ])
      if (this.fits(m, path, guard, owns)) {
        this.begin(m, site, seat, path);
        this.errands.inside++;
        return;
      }
  }

  /** Whether the whole company, as it stands, can walk every leg of `path` and stop at its end. */
  private fits(
    m: Mover,
    path: readonly WalkPoint[],
    guard?: MoveGuard,
    owns?: (p: WalkPoint) => boolean,
  ): boolean {
    const original = snapshotMover(m);
    try {
      m.avoid = 0;
      Object.assign(m, path[0]);
      for (let i = 1; i < path.length; i++) {
        const from = path[i - 1]!,
          to = path[i]!,
          d = dist(from, to);
        if (d <= 1e-8 * this.perMeter) continue;
        if (!this.graph.clear(from, to)) return false;
        const before = snapshotMover(m);
        faceGroup(m, (to.x - from.x) / d, (to.y - from.y) / d);
        m.x = to.x;
        m.y = to.y;
        const bodies = this.walkingBodies(m, m);
        if (
          !inTile(m) ||
          !bodies.every((body) => inTile(body) && (!owns || owns(body))) ||
          !this.graph.allowsBodies(bodies, true) ||
          (guard && !guard(m, before, false))
        )
          return false;
      }
      return this.canIdle(m);
    } finally {
      restoreMover(m, original);
    }
  }

  /** Whether nothing fixed is in a company's way, all as wide as it is. */
  private wideEnough(m: Mover, path: readonly WalkPoint[]): boolean {
    const reach =
      this.perMeter *
      Math.max(
        0,
        ...(m.group ?? []).map((w) => Math.abs(w.lateral) + memberSize(w.figure).width / 2),
      );
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]!,
        b = path[i]!,
        d = dist(a, b);
      if (d <= 1e-8 * this.perMeter) continue;
      for (const side of [-reach / d, reach / d]) {
        const x = (a.y - b.y) * side,
          y = (b.x - a.x) * side;
        if (!this.graph.clear({ x: a.x + x, y: a.y + y }, { x: b.x + x, y: b.y + y })) return false;
      }
    }
    return true;
  }

  /** Whether a company could stand at a point facing that way, as things are. */
  private standsAt(
    m: Mover,
    at: WalkPoint,
    { hx, hy }: { hx: number; hy: number },
    guard?: MoveGuard,
  ): boolean {
    const original = snapshotMover(m);
    m.avoid = 0;
    m.x = at.x;
    m.y = at.y;
    faceGroup(m, hx, hy);
    const stands = this.canIdle(m) && (!guard || guard(m, snapshotMover(m), false));
    restoreMover(m, original);
    return stands;
  }

  /** Through the door: out of sight until their errand is done. */
  private goIn(
    m: Mover,
    visit: Visit,
    door: Doorway,
    guard?: MoveGuard,
    owns?: (p: WalkPoint) => boolean,
  ): boolean {
    const at = { x: m.x, y: m.y };
    // They come out onto their walk going on, not back to where they turned off, if there is a way.
    const on = this.errands
      .rejoins(m, door)
      .find((p) => this.fits(m, [at, { x: p.x, y: p.y }], guard, owns));
    if (on) {
      this.errands.moveUp(m, door, on.d);
      visit.trail = [{ x: on.x, y: on.y }, at];
    }
    visit.state = 'inside';
    visit.time = this.errands.stay(door);
    visit.blocked = 0;
    visit.returnPending = false;
    delete visit.progress;
    delete visit.retryAt;
    delete visit.bypass;
    m.pause = 1;
    return !!on;
  }

  /**
   * Time indoors, and then out by the same door as soon as the doorway has room for everyone. Those
   * whose hour is over stay in, and so do people with no umbrella while it rains.
   */
  private indoors(
    m: Mover,
    visit: Visit,
    dt: number,
    out: boolean,
    guard?: MoveGuard,
    owns?: (p: WalkPoint) => boolean,
  ) {
    if (!out) return;
    this.errands.inside++;
    visit.time -= dt;
    if (visit.time > 0) return;
    visit.time = ERRANDS.look;
    if (
      this.caught(m) ||
      visit.site.queue.some(
        (p) =>
          this.visits.get(p)!.state === 'approach' && dist(p, m) < ERRANDS.sight * this.perMeter,
      )
    )
      return;
    const to = visit.trail.at(-2)!;
    if (!this.fits(m, [{ x: m.x, y: m.y }, to], guard, owns)) return;
    const before = snapshotMover(m),
      d = dist(m, to);
    if (d > 0) faceGroup(m, (to.x - m.x) / d, (to.y - m.y) / d);
    if (this.canIdle(m) && (!guard || guard(m, snapshotMover(m)))) this.returning(m, visit);
    else restoreMover(m, before);
  }

  /**
   * Some of a tile's people are indoors when it first comes to life, so doors let people out from
   * the start. Called before anyone is drawn; the first step, which knows the hour, places them.
   */
  settleIndoors(movers: readonly Mover[]) {
    if (!this.errands.doors.length) return;
    const people = movers.filter((m) => m.kind === 'person');
    const near = people.filter((m) => this.errands.on(m.line));
    const share = Math.min(0.5, (ERRANDS.share * people.length) / Math.max(1, near.length));
    this.settling = new Set(near.filter((m) => personSample(m, 0, 'indoors') < share));
  }

  private settle(guard?: MoveGuard, owns?: (p: WalkPoint) => boolean) {
    for (const m of this.settling!) {
      if (this.visits.has(m) || this.busy?.(m)) continue;
      const sites = this.errands
        .on(m.line)!
        .filter((site) => site.door.open && (!owns || owns(site)));
      const site = sites[Math.floor(personSample(m, 1, 'indoors') * sites.length)];
      const seat = site && this.freeSeat(m, site);
      if (seat === undefined) continue;
      const before = snapshotMover(m);
      m.bend = m.turning = undefined;
      m.avoid = 0;
      Object.assign(m, this.errands.standing(m, site!.door));
      if (!this.canIdle(m) || (guard && !guard(m, snapshotMover(m), false))) {
        restoreMover(m, before);
        continue;
      }
      this.begin(m, site!, seat, [{ x: m.x, y: m.y }]);
      const visit = this.visits.get(m)!;
      if (this.goIn(m, visit, site!.door, guard, owns)) visit.time *= this.errands.rng();
      else {
        this.release(m);
        restoreMover(m, before);
      }
    }
    this.settling = undefined;
  }

  /** Whether a walker's cursor lies on its segment: just round a corner it can still be short of it. */
  private onSegment(m: Mover): boolean {
    const c = this.geo.coords,
      to = m.from + m.dir;
    return (
      m.d >= 0 &&
      m.d <= Math.hypot(c[to * 2]! - c[m.from * 2]!, c[to * 2 + 1]! - c[m.from * 2 + 1]!)
    );
  }

  private returning(m: Mover, visit: Visit) {
    visit.site.queue = visit.site.queue.filter((p) => p !== m);
    if (visit.home && this.graph.clear(m, visit.home)) visit.trail = [visit.home];
    // Retrace the actual approach, including partial approaches, without unsafe shortcuts.
    visit.path = [{ x: m.x, y: m.y }, ...visit.trail.slice().reverse()];
    visit.next = 1;
    visit.state = 'return';
    if (visit.blocked > 0) {
      const target = visit.path[1]!,
        d = dist(m, target);
      if (d > 1e-8 * this.perMeter)
        visit.progress = {
          x: m.x,
          y: m.y,
          hx: (target.x - m.x) / d,
          hy: (target.y - m.y) / d,
          target,
        };
    }
    visit.returnPending = false;
    delete visit.bypass;
    m.pause = 0;
    m.lying = false;
  }

  private route(
    from: WalkPoint,
    to: WalkPoint,
    permits?: (from: WalkPoint, to: WalkPoint) => boolean,
  ) {
    const start = { x: from.x, y: from.y };
    const path = this.graph.route(start, { x: to.x, y: to.y }, permits);
    // A tiny perpendicular attachment after a sidestep can force another in-place
    // turn into the same blocker. Skip it only through an equally clear graph edge;
    // the actual movement still passes the full swept footprint guard.
    while (
      path &&
      path.length > 2 &&
      dist(start, path[1]!) <= 1.5 * this.perMeter &&
      this.graph.clear(start, path[2]!) &&
      (!permits || permits(start, path[2]!))
    )
      path.splice(1, 1);
    return path;
  }

  /** A retry must fit the same complete formation that actual scene movement guards. */
  private returnRoute(
    m: Mover,
    to: WalkPoint,
    guard?: MoveGuard,
    owns?: (p: WalkPoint) => boolean,
  ) {
    if (!guard || !isWalker(m.kind)) return this.route(m, to);
    const original = snapshotMover(m);
    const permits = (from: WalkPoint, target: WalkPoint) => {
      const before = snapshotMover(original);
      before.x = from.x;
      before.y = from.y;
      before.avoid = 0;
      restoreMover(m, before);
      const d = dist(from, target);
      if (d > 1e-8 * this.perMeter) faceGroup(m, (target.x - from.x) / d, (target.y - from.y) / d);
      const fits = () => {
        m.x = target.x;
        m.y = target.y;
        const bodies = this.walkingBodies(m, m);
        return (
          inTile(m) &&
          (!owns || owns(m)) &&
          bodies.every((body) => inTile(body) && (!owns || owns(body))) &&
          this.graph.allowsBodies(bodies, true) &&
          guard(m, before, false)
        );
      };
      if (fits()) return true;
      // Movement can keep the complete formation facing sideways or backwards
      // when a corridor has no room for a turn. Prove that same full swept edge.
      restoreMover(m, before);
      return fits();
    };
    try {
      return this.route(original, to, permits);
    } finally {
      restoreMover(m, original);
    }
  }

  private canIdle(m: Mover): boolean {
    if (this.idleGuard) return this.idleGuard(m);
    const lane = this.visits.has(m) ? 0 : (m.avoid ?? 0);
    return this.graph.allowsBodies(this.walkingBodies(m, m, lane), false);
  }

  private walkingBodies(m: Mover, point: WalkPoint, lane = 0, turning = false) {
    const heading = walkerFacing(m);
    const x = point.x - m.hy * lane * this.perMeter,
      y = point.y + m.hx * lane * this.perMeter;
    return (m.group ?? [{ lateral: 0, back: 0, figure: 'adult' }]).map((w) => {
      const size = m.kind === 'dog' || m.kind === 'cat' ? animalSize(m.kind) : memberSize(w.figure);
      return {
        x: x - heading.hy * w.lateral * this.perMeter - heading.hx * w.back * this.perMeter,
        y: y + heading.hx * w.lateral * this.perMeter - heading.hy * w.back * this.perMeter,
        hx: heading.hx,
        hy: heading.hy,
        length: (turning ? Math.hypot(size.length, size.width) : size.length) * this.perMeter,
        width: (turning ? Math.hypot(size.length, size.width) : size.width) * this.perMeter,
      };
    });
  }

  private requestReturn(m: Mover, visit: Visit) {
    visit.site.queue = visit.site.queue.filter((p) => p !== m);
    if (isWalker(m.kind) && !this.canIdle(m)) visit.returnPending = true;
    else this.returning(m, visit);
  }
  wake(m: Mover) {
    const visit = this.visits.get(m);
    if (visit && visit.state !== 'return') this.requestReturn(m, visit);
  }

  /** Whether it is raining hard enough to shelter (hysteresis: `INTERACTIONS.rainOn`/`rainOff`). */
  get raining(): boolean {
    return this.wet;
  }

  /** Whether one of the visitor's little clouds rains as hard on a place. */
  underCloud(p: WalkPoint): boolean {
    return this.clouds.length > 0 && showerOver(this.clouds, p) >= INTERACTIONS.rainOn;
  }
  /**
   * It rains, or a cloud does within reach of whoever is there: they stay under cover, or run on to it.
   * Cover lies outside the round, and a cloud may stay for as long as the visitor likes, elsewhere.
   */
  private poursBy({ x, y }: WalkPoint): boolean {
    if (this.wet || !this.pours) return this.wet;
    const far = (RUN.shelter.reach + INTERACTIONS.cloudBy) * this.perMeter;
    return this.clouds.some(
      (cloud) =>
        cloud.rain > INTERACTIONS.rainOff &&
        Math.hypot(cloud.x - x, cloud.y - y) < cloud.reach + far,
    );
  }
  private wets(p: WalkPoint): boolean {
    return this.wet || this.underCloud(p);
  }

  /** Whether this person is caught in sheltering weather with no umbrella over the group. */
  caught(m: Mover): boolean {
    return (
      this.wets(m) &&
      m.kind === 'person' &&
      !this.cursorSheltered(m) &&
      exposed(m.group, Math.max(this.rain, showerOver(this.clouds, m)))
    );
  }

  cursorSheltered(m: Mover): boolean {
    return this.wet && m.kind === 'person' && !!this.pointerPeople?.has(m);
  }
  cursorShaded(owner: object): boolean {
    return this.pointerShade && !!this.pointerPeople?.has(owner);
  }
  cursorHolding(m: Mover): boolean {
    return (this.cursorHolds.get(m) ?? 0) > 0;
  }

  /** Someone who has to go no longer lingers in the cursor's shade. */
  letGo(m: Mover) {
    if (this.cursorHolds.has(m)) this.cursorHolds.set(m, 0);
  }

  /** A caught person's dash pace, or undefined when the group stays dry. */
  dashPace(m: Mover): number | undefined {
    return this.caught(m) ? this.dash(m) : undefined;
  }
  private dash(m: Mover): number {
    return runPace(m, walkerKind(m) === 'elder' ? RUN.elderDash : RUN.dash, this.perMeter);
  }

  /** Exposed people run on scene approaches and returns while it rains; everyone else walks. */
  private pace(m: Mover, visit: Visit): number {
    return Math.min(this.dryPace(m, visit), this.stride(m));
  }
  private dryPace(m: Mover, visit: Visit): number {
    if (m.kind === 'cat' && this.cursorCatFlee?.(m))
      return Math.max(m.speed, POINTER.fleePace * this.perMeter);
    if (m.pointerDog) return Math.max(m.speed, leadPace(m.kind) * this.perMeter);
    // Those out from under a cloud run on, all the way to cover.
    const flees = visit.state === 'approach' && visit.sheltering && !this.wet && this.poursBy(m);
    if (flees && exposed(m.group, 1)) return this.dash(m);
    return visit.state === 'approach' || visit.state === 'return'
      ? (this.dashPace(m) ?? m.speed)
      : m.speed;
  }

  private move(
    m: Mover,
    visit: Visit,
    dt: number,
    guard?: MoveGuard,
    walkLimit?: (m: Mover, target: { x: number; y: number }, distance: number) => number,
    owns?: (p: WalkPoint) => boolean,
  ) {
    if (guard?.passing?.(m)) this.clearBypass(m);
    if (this.yieldStep(m, dt, guard, walkLimit, owns)) return false;
    if (turnsSharply(m)) return false;
    const before = guard && isWalker(m.kind) ? snapshotMover(m) : undefined;
    const next = visit.next;
    const bypassBefore = visit.bypass;
    let progressCorner: WalkPoint | undefined;
    const trailLength = visit.trail.length;
    let left = this.pace(m, visit) * dt;
    let held = false;
    while (left > 0 && visit.next < visit.path.length) {
      const target = visit.path[visit.next]!;
      const d = dist(m, target);
      // Duplicate route attachments and round-off at the return anchor need no
      // footprint movement or heading change. Substantive moves remain guarded.
      if (d <= 1e-8 * this.perMeter) {
        if (visit.progress?.target === target) progressCorner = target;
        if (visit.bypass?.target === target) delete visit.bypass;
        visit.next++;
        continue;
      }
      const dx = (target.x - m.x) / d;
      const dy = (target.y - m.y) / d;
      let step = Math.min(d, left);
      if (isWalker(m.kind) && walkLimit) step = walkLimit(m, target, step);
      if (step <= 0 && d > 0.001) {
        held = true;
        break;
      }
      if (d > 0.001 && visit.bypass?.side !== target && visit.bypass?.retreat !== target) {
        if (isWalker(m.kind)) headFor(m, dx, dy, step / this.perMeter);
        else faceGroup(m, dx, dy);
      }
      m.x += dx * step;
      m.y += dy * step;
      m.walked = (m.walked ?? 0) + step / this.perMeter;
      left -= step;
      if (step >= d) {
        if (visit.progress?.target === target) progressCorner = target;
        m.x = target.x;
        m.y = target.y;
        if (visit.state !== 'return') visit.trail.push({ ...target });
        if (visit.bypass?.target === target) delete visit.bypass;
        visit.next++;
      } else break;
    }
    const changed =
      before && (m.x !== before.x || m.y !== before.y || m.hx !== before.hx || m.hy !== before.hy);
    if (changed && guard && !guard(m, before)) {
      if (!visit.progress) {
        const target = visit.path[next]!,
          length = dist(before, target);
        if (length > 1e-8 * this.perMeter)
          visit.progress = {
            x: before.x,
            y: before.y,
            hx: (target.x - before.x) / length,
            hy: (target.y - before.y) / length,
            target,
          };
      }
      const trial = snapshotMover(m);
      const trialNext = visit.next;
      const trialBypass = visit.bypass;
      const addedTrail = visit.trail.slice(trailLength);
      restoreMover(m, before);
      visit.next = next;
      visit.trail.length = trailLength;
      visit.bypass = bypassBefore;
      if (dist(before, trial) > 1e-8 * this.perMeter) guard.contact?.(m, trial);
      // A pedestrian can take a checked backward/sideways step when a heading
      // change has too little room. Keep the member frame and the exact route
      // progress; this is bounded by the same speed and swept physical guard.
      const facing = facingNow(before),
        trialFacing = walkerFacing(trial);
      if (
        Math.hypot(trial.x - before.x, trial.y - before.y) > 1e-8 * this.perMeter &&
        Math.hypot(trialFacing.hx - facing.hx, trialFacing.hy - facing.hy) > 1e-8
      ) {
        restoreMover(m, trial);
        faceGroup(m, facing.hx, facing.hy);
        m.turning = undefined;
        if (guard(m, before)) {
          visit.next = trialNext;
          visit.trail.push(...addedTrail);
          visit.bypass = trialBypass;
          this.acceptedProgress(m, visit, before, progressCorner);
          this.blockedProgress(m, visit, dt, guard, owns);
          return visit.next >= visit.path.length;
        }
        restoreMover(m, before);
      }
      // Scene paths need the same opportunity to pass an oncoming walker as ordinary
      // routes. A signal-held zero step never detours. Every trial keeps the route
      // cursor and is checked through the production swept footprint guard.
      const dx = trial.x - before.x,
        dy = trial.y - before.y;
      if (Math.hypot(dx, dy) > 1e-8 && !visit.bypass && !guard.passing?.(m)) {
        const a = visit.path[Math.max(0, next - 1)]!,
          b = visit.path[next]!;
        const vx = b.x - a.x,
          vy = b.y - a.y;
        const length = vx * vx + vy * vy;
        const preferred = visit.sidestep ?? 1;
        for (const [side, share] of [
          [preferred, 0.5],
          [preferred, 0],
          [preferred, -1],
          [-preferred, 0.5],
          [-preferred, 0],
          [-preferred, -1],
        ] as const) {
          const forward = Math.hypot(dx, dy) * share;
          const lateral =
            (share < 0 ? 0 : side) *
            Math.min(
              1.5 * dt * this.perMeter,
              Math.sqrt(Math.max(0, (m.speed * dt) ** 2 - forward ** 2)),
            );
          restoreMover(m, before);
          m.x += dx * share - trial.hy * lateral;
          m.y += dy * share + trial.hx * lateral;
          if (share >= 0) headFor(m, trial.hx, trial.hy);
          const t = length
            ? Math.max(0, Math.min(1, ((m.x - a.x) * vx + (m.y - a.y) * vy) / length))
            : 0;
          if (
            Math.hypot(m.x - a.x - t * vx, m.y - a.y - t * vy) >
            RECOVERY.bypassReachM * this.perMeter
          )
            continue;
          m.walked = (before.walked ?? 0) + dist(before, m) / this.perMeter;
          if (this.graph.clear(before, m) && guard(m, before)) {
            visit.sidestep = side as 1 | -1;
            const span = Math.min(dist(before, b), RECOVERY.bypassSpanM * this.perMeter);
            const retreatDistance = Math.min(
              RECOVERY.bypassRetreatMaxM,
              Math.max(
                RECOVERY.bypassRetreatMinM,
                ...(m.group ?? []).map(
                  (w) => Math.abs(w.back) + memberSize(w.figure).length / 2 + 0.15,
                ),
              ),
            );
            const retreat =
              share < 0
                ? {
                    x: before.x - trial.hx * retreatDistance * this.perMeter,
                    y: before.y - trial.hy * retreatDistance * this.perMeter,
                  }
                : undefined;
            for (const offset of RECOVERY.bypassOffsets) {
              const base = retreat ?? { x: before.x + dx * share, y: before.y + dy * share };
              const sidePoint = {
                x: base.x - trial.hy * side * offset * this.perMeter,
                y: base.y + trial.hx * side * offset * this.perMeter,
              };
              const target = {
                x: sidePoint.x + trial.hx * span,
                y: sidePoint.y + trial.hy * span,
              };
              if (
                !inTile(target) ||
                (retreat && !this.graph.clear(m, retreat)) ||
                !this.graph.clear(retreat ?? m, sidePoint) ||
                !this.graph.clear(sidePoint, target) ||
                !this.graph.allowsBodies(this.walkingBodies(m, sidePoint, 0, true), true) ||
                !this.graph.allowsBodies(this.walkingBodies(m, target, 0, true), true)
              )
                continue;
              const accepted = snapshotMover(m);
              let previous = accepted,
                safe = true;
              for (const point of [...(retreat ? [retreat] : []), sidePoint, target]) {
                m.x = point.x;
                m.y = point.y;
                if (point === target) faceGroup(m, trial.hx, trial.hy);
                const bodies = this.walkingBodies(m, m, 0, true);
                if (
                  !inTile(m) ||
                  (owns && !owns(m)) ||
                  !bodies.every((body) => inTile(body) && (!owns || owns(body))) ||
                  !guard(m, previous, false)
                ) {
                  safe = false;
                  break;
                }
                previous = snapshotMover(m);
              }
              restoreMover(m, accepted);
              if (!safe) continue;
              visit.path.splice(next, 0, ...(retreat ? [retreat] : []), sidePoint, target);
              visit.bypass = {
                target,
                side: sidePoint,
                retreat,
                start: { x: before.x, y: before.y },
                hx: trial.hx,
                hy: trial.hy,
                progress: 0,
              };
              break;
            }
            this.blockedProgress(m, visit, dt, guard, owns);
            if (visit.state !== 'return') this.retrace(visit, m);
            return false;
          }
        }
        restoreMover(m, before);
      }
      visit.blocked += dt;
      this.blockedTimeout(m, visit, guard, owns);
      return false;
    }
    if (held && !changed) return false;
    if (before) this.acceptedProgress(m, visit, before, progressCorner);
    const bypass = visit.bypass;
    if (bypass) {
      const progress = (m.x - bypass.start.x) * bypass.hx + (m.y - bypass.start.y) * bypass.hy;
      if (progress > bypass.progress + 1e-8 * this.perMeter) {
        bypass.progress = progress;
        this.blockedProgress(m, visit, dt, guard, owns);
      } else {
        visit.blocked += dt;
        this.blockedTimeout(m, visit, guard, owns);
      }
    } else if (visit.progress) this.blockedProgress(m, visit, dt, guard, owns);
    else if (!visit.handoffBlocked) visit.blocked = 0;
    if (visit.returnPending && this.canIdle(m)) {
      this.returning(m, visit);
      return false;
    }
    return visit.next >= visit.path.length && !turnsSharply(m);
  }

  /** Add to the way back; stepping to and fro in front of something isn't worth walking again. */
  private retrace(visit: Visit, { x, y }: WalkPoint) {
    const { trail } = visit;
    for (let i = trail.length - 1; i >= Math.max(0, trail.length - 8); i--)
      if (dist(trail[i]!, { x, y }) <= 0.02 * this.perMeter) {
        trail.length = i + 1;
        return;
      }
    trail.push({ x, y });
  }

  private blockedProgress(
    m: Mover,
    visit: Visit,
    dt: number,
    guard?: MoveGuard,
    owns?: (p: WalkPoint) => boolean,
  ) {
    const p = visit.progress;
    if (!p) {
      visit.blocked = 0;
      return;
    }
    if (p && (m.x - p.x) * p.hx + (m.y - p.y) * p.hy >= 0.5 * this.perMeter) {
      visit.blocked = 0;
      delete visit.progress;
      delete visit.retryAt;
    } else {
      visit.blocked += dt;
      this.blockedTimeout(m, visit, guard, owns);
    }
  }

  /** Rebase only after accepted mapped travel, preserving the episode and retry cadence. */
  private acceptedProgress(m: Mover, visit: Visit, before: Mover, corner?: WalkPoint) {
    const p = visit.progress;
    if (!p || visit.bypass || dist(m, before) <= 1e-8 * this.perMeter) return;
    const target = visit.path[visit.next];
    if (corner && target) {
      const d = dist(corner, target);
      if (d > 1e-8 * this.perMeter) {
        p.x = corner.x;
        p.y = corner.y;
        p.hx = (target.x - corner.x) / d;
        p.hy = (target.y - corner.y) / d;
        p.target = target;
        delete p.intent;
      }
    } else if (p.intent && (m.x - before.x) * p.intent.hx + (m.y - before.y) * p.intent.hy > 0) {
      p.x = before.x;
      p.y = before.y;
      p.hx = p.intent.hx;
      p.hy = p.intent.hy;
      delete p.intent;
    }
  }

  private blockedTimeout(
    m: Mover,
    visit: Visit,
    guard?: MoveGuard,
    owns?: (p: WalkPoint) => boolean,
  ) {
    if (visit.blocked >= RECOVERY.visitReturnSeconds && visit.state !== 'return') {
      if (!visit.returnPending) this.requestReturn(m, visit);
      // On a crossing it waits until they are over it. Up against a vehicle that stands there for
      // them they never would be: then they turn round where they are.
      else if (visit.blocked >= 2 * RECOVERY.visitReturnSeconds) this.returning(m, visit);
    } else if (
      visit.blocked >= (visit.retryAt ?? RECOVERY.returnReplanSeconds) &&
      visit.state === 'return'
    ) {
      const path = this.returnRoute(m, visit.trail[0]!, guard, owns);
      if (path?.every(inTile)) {
        const target = path[1],
          oldTarget = visit.path[visit.next],
          p = visit.progress;
        if (target && p) {
          const d = dist(m, target);
          if (
            d > 1e-8 * this.perMeter &&
            (!oldTarget || dist(target, oldTarget) > 1e-8 * this.perMeter)
          )
            p.intent = { hx: (target.x - m.x) / d, hy: (target.y - m.y) / d };
          p.target = target;
        }
        visit.path = path;
        visit.next = 1;
        delete visit.bypass;
      }
      visit.retryAt = visit.blocked + RECOVERY.returnReplanSeconds;
    }
  }

  /** A negotiated passing actor resumes its retained route, without a pose jump. */
  clearBypass(m: Mover) {
    const visit = this.visits.get(m),
      bypass = visit?.bypass;
    if (!visit || !bypass) return;
    const rest = visit.path
      .slice(visit.next)
      .filter(
        (point) => point !== bypass.target && point !== bypass.side && point !== bypass.retreat,
      );
    visit.path.splice(visit.next, visit.path.length - visit.next, ...rest);
    delete visit.bypass;
  }

  travelHeading(m: Mover, retained = false) {
    const visit = this.visits.get(m),
      bypass = visit?.bypass;
    if (visit)
      for (let i = visit.next; i < visit.path.length; i++) {
        const point = visit.path[i]!;
        if (
          retained &&
          bypass &&
          (point === bypass.side || point === bypass.retreat || point === bypass.target)
        )
          continue;
        const d = dist(m, point);
        if (d > 1e-8 * this.perMeter) return { hx: (point.x - m.x) / d, hy: (point.y - m.y) / d };
      }
    return { hx: m.hx, hy: m.hy };
  }

  /** Remaining mapped visit path, optionally excluding temporary bypass points. */
  travelPath(m: Mover, retained = false) {
    const visit = this.visits.get(m),
      bypass = visit?.bypass;
    return visit?.path
      .slice(visit.next)
      .filter(
        (point) =>
          !retained ||
          !bypass ||
          (point !== bypass.side && point !== bypass.retreat && point !== bypass.target),
      );
  }

  /** Checked temporary holding paths retain navigation, visit anchors and reservations. */
  yieldStep(
    m: Mover,
    dt: number,
    guard?: MoveGuard,
    walkLimit?: (m: Mover, target: WalkPoint, distance: number) => number,
    owns?: (p: WalkPoint) => boolean,
  ): boolean {
    if (!guard || !isWalker(m.kind)) return false;
    if (dt <= 0) return this.yielding.has(m);
    this.yieldHeld.delete(m);
    let priority = guard.yielding?.(m);
    let state = this.yielding.get(m);
    if (!state && !priority) return false;
    if (
      state &&
      priority &&
      !state.returning &&
      state.next >= state.path.length &&
      guard.holding &&
      !guard.holding(m, true)
    ) {
      // A retained visitor can replan while its counterpart is already holding.
      // Withdraw the old decision through the checked return path before retrying.
      guard.cancelYield?.(m);
      priority = undefined;
    }
    const physicalPoint = (pose: Mover) => {
      const lane = this.visits.has(m) ? 0 : (pose.avoid ?? 0);
      return {
        x: pose.x - pose.hy * lane * this.perMeter,
        y: pose.y + pose.hx * lane * this.perMeter,
      };
    };
    if (!state) {
      const anchor = snapshotMover(m);
      const heading = this.travelHeading(m, true);
      const lane = this.visits.has(m) ? 0 : (m.avoid ?? 0);
      const offsets =
        (m.group?.length ?? 1) > 1 || (priority!.group?.length ?? 1) > 1
          ? [...RECOVERY.holdingOffsets, ...RECOVERY.holdingFormationOffsets]
          : RECOVERY.holdingOffsets;
      const admissible = (previous: Mover, target: WalkPoint) => {
        m.x = target.x;
        m.y = target.y;
        // Holding translations preserve physical facing. The swept guard proves
        // every actual footprint; an all-heading square would reject narrow curbs.
        const bodies = this.walkingBodies(m, m, lane);
        return (
          inTile(m) &&
          (!owns || owns(m)) &&
          bodies.every((body) => inTile(body) && (!owns || owns(body))) &&
          this.graph.allowsBodies(bodies, true) &&
          this.graph.clear(physicalPoint(previous), physicalPoint(m)) &&
          (!guard.holdingCorridor || guard.holdingCorridor(m, previous)) &&
          guard(m, previous, false)
        );
      };
      for (const direct of [false, true]) {
        for (const retreat of RECOVERY.retreats) {
          // Zero retreat has the same checked corridor in both passes.
          if (direct && retreat === 0) continue;
          restoreMover(m, anchor);
          const back = {
            x: anchor.x - heading.hx * retreat * this.perMeter,
            y: anchor.y - heading.hy * retreat * this.perMeter,
          };
          if (!direct && retreat !== 0 && !admissible(anchor, back)) continue;
          const previous = snapshotMover(m);
          for (const side of [1, -1]) {
            for (const offset of offsets) {
              restoreMover(m, previous);
              const holding = {
                x: back.x - heading.hy * side * offset * this.perMeter,
                y: back.y + heading.hx * side * offset * this.perMeter,
              };
              if (
                !admissible(previous, holding) ||
                (guard.holding && !guard.holding(m)) ||
                !this.graph.route(physicalPoint(anchor), physicalPoint(m))
              )
                continue;
              state = {
                anchor,
                path: direct ? [holding] : [back, holding],
                next: 0,
                returning: false,
                seconds: 0,
                returnBlocked: 0,
              };
              break;
            }
            if (state) break;
          }
          if (state) break;
        }
        if (state) break;
      }
      restoreMover(m, anchor);
      if (!state) {
        guard.cancelYield?.(m);
        return false;
      }
      this.yielding.set(m, state);
    }
    if (priority && !state.returning) {
      state.seconds += dt;
      if (state.seconds >= RECOVERY.yieldSeconds - 1e-9) {
        guard.cancelYield?.(m);
        priority = undefined;
      }
    }
    if (!priority && !state.returning) {
      state.path = [
        ...state.path.slice(0, state.next).reverse(),
        { x: state.anchor.x, y: state.anchor.y },
      ];
      state.next = 0;
      state.returning = true;
      state.returnDistance = dist(m, state.anchor);
    }
    if (state.next >= state.path.length) {
      if (state.returning) {
        const walked = m.walked;
        restoreMover(m, state.anchor);
        m.walked = walked;
        this.yielding.delete(m);
      }
      return true;
    }
    const target = state.path[state.next]!,
      d = dist(m, target);
    if (d <= 1e-8 * this.perMeter) {
      state.next++;
      return true;
    }
    const previous = snapshotMover(m);
    const requested = Math.min(d, m.speed * dt);
    const step = walkLimit ? walkLimit(m, target, requested) : requested;
    if (requested > 0 && step <= 0) this.yieldHeld.add(m);
    if (d > 1e-8 * this.perMeter && step > 0) {
      m.x += ((target.x - m.x) * step) / d;
      m.y += ((target.y - m.y) * step) / d;
      m.walked = (m.walked ?? 0) + step / this.perMeter;
    }
    const bodies = this.walkingBodies(m, m, this.visits.has(m) ? 0 : (m.avoid ?? 0));
    if (
      !inTile(m) ||
      (owns && !owns(m)) ||
      !bodies.every((body) => inTile(body) && (!owns || owns(body))) ||
      !this.graph.clear(physicalPoint(previous), physicalPoint(m)) ||
      (guard.holdingCorridor && !guard.holdingCorridor(m, previous)) ||
      !guard(m, previous)
    ) {
      restoreMover(m, previous);
      if (state.returning && !this.yieldHeld.has(m)) {
        state.returnBlocked += dt;
        if (state.returnBlocked >= (state.returnRetry ?? RECOVERY.returnReplanSeconds)) {
          state.returnRetry = state.returnBlocked + RECOVERY.returnReplanSeconds;
          if (this.resumeYield(m, state.anchor, guard, owns)) {
            this.yielding.delete(m);
            guard.cancelYield?.(m);
            return false;
          }
        }
      }
      return true;
    }
    if (
      state.returning &&
      (state.returnDistance ?? Infinity) - dist(m, state.anchor) >= 0.5 * this.perMeter
    ) {
      state.returnBlocked = 0;
      state.returnDistance = dist(m, state.anchor);
      delete state.returnRetry;
    }
    if (step >= d) state.next++;
    return true;
  }

  /** Hand movement back from a blocked temporary return without changing its physical pose. */
  private resumeYield(m: Mover, anchor: Mover, guard: MoveGuard, owns?: (p: WalkPoint) => boolean) {
    const visit = this.visits.get(m);
    if (visit) {
      const destination = visit.path.at(-1);
      const path = destination && this.route(m, destination);
      if (!path || !path.every((p) => inTile(p) && (!owns || owns(p)))) return false;
      // The original trail and site reservation remain owned by the existing visit.
      visit.path = path;
      visit.next = 1;
      delete visit.bypass;
      if (visit.progress) {
        const target = path[1],
          d = target && dist(m, target);
        if (target && d && d > 1e-8 * this.perMeter) {
          visit.progress.target = target;
          visit.progress.intent = { hx: (target.x - m.x) / d, hy: (target.y - m.y) / d };
        }
      }
      return true;
    }
    const before = snapshotMover(m),
      heading = facingNow(m);
    const point = {
      x: m.x - m.hy * (m.avoid ?? 0) * this.perMeter,
      y: m.y + m.hx * (m.avoid ?? 0) * this.perMeter,
    };
    let best:
      | { from: number; d: number; x: number; y: number; hx: number; hy: number; offset: number }
      | undefined;
    let nearest = Infinity;
    for (let v = this.geo.starts[anchor.line]!; v < this.geo.starts[anchor.line + 1]! - 1; v++) {
      const from = anchor.dir === 1 ? v : v + 1,
        to = from + anchor.dir,
        ax = this.geo.coords[from * 2]!,
        ay = this.geo.coords[from * 2 + 1]!,
        dx = this.geo.coords[to * 2]! - ax,
        dy = this.geo.coords[to * 2 + 1]! - ay,
        length = Math.hypot(dx, dy);
      if (!length) continue;
      const d = ((point.x - ax) * dx + (point.y - ay) * dy) / length;
      if (d < 0 || d > length) continue;
      const hx = dx / length,
        hy = dy / length,
        x = ax + hx * d,
        y = ay + hy * d,
        offset = -(point.x - x) * hy + (point.y - y) * hx;
      if (Math.abs(offset) >= nearest) continue;
      nearest = Math.abs(offset);
      best = { from, d, x, y, hx, hy, offset };
    }
    if (!best) return false;
    for (const retainFacing of [false, true]) {
      restoreMover(m, before);
      m.line = anchor.line;
      m.dir = anchor.dir;
      m.from = best.from;
      m.d = best.d;
      m.x = best.x;
      m.y = best.y;
      m.avoid = best.offset / this.perMeter;
      if (retainFacing) {
        m.hx = best.hx;
        m.hy = best.hy;
        m.momentFacing = { hx: heading.hx, hy: heading.hy };
      } else headFor(m, best.hx, best.hy);
      if (
        (!owns || owns(m)) &&
        this.graph.allowsBodies(this.walkingBodies(m, m, m.avoid), true) &&
        guard(m, before, false)
      )
        return true;
    }
    restoreMover(m, before);
    return false;
  }

  /** Release the scene at its mapped anchor, checking the ordinary walking pose. */
  private finishReturn(
    m: Mover,
    anchor: WalkPoint,
    guard?: MoveGuard,
    owns?: (p: WalkPoint) => boolean,
    departure = 0,
    walkLimit?: (m: Mover, target: WalkPoint, distance: number) => number,
  ) {
    const previous = snapshotMover(m),
      physical = snapshotMover(m),
      heading = facingNow(m),
      end = m.from + m.dir,
      ax = this.geo.coords[m.from * 2]!,
      ay = this.geo.coords[m.from * 2 + 1]!,
      dx = this.geo.coords[end * 2]! - ax,
      dy = this.geo.coords[end * 2 + 1]! - ay,
      length = Math.hypot(dx, dy);
    if (!length) return false;
    const hx = dx / length,
      hy = dy / length,
      projection = (anchor.x - ax) * hx + (anchor.y - ay) * hy,
      epsilon = 1e-6 * this.perMeter;
    if (projection < -epsilon || projection > length + epsilon) return false;
    const d = Math.max(0, Math.min(length, projection));
    // Scene movement ignores the retained ordinary lane offset. The guard must
    // compare against that same physical pose while evaluating ordinary walking.
    physical.avoid = 0;
    this.returningToRoute = m;
    try {
      const trials: [number, boolean][] = [
        [0, false],
        [0, true],
      ];
      if (departure > 0 && length > d) trials.push([Math.min(departure, length - d), true]);
      if (departure > 0 && d > 0) trials.push([-Math.min(departure, d), true]);
      for (const [distance, retainFacing] of trials) {
        restoreMover(m, previous);
        m.d = d;
        m.x = ax + hx * d;
        m.y = ay + hy * d;
        m.avoid =
          (-(previous.x - m.x) * hy) / this.perMeter + ((previous.y - m.y) * hx) / this.perMeter;
        if (retainFacing) {
          m.hx = hx;
          m.hy = hy;
          m.momentFacing = { hx: heading.hx, hy: heading.hy };
        } else headFor(m, hx, hy);
        if (distance !== 0) {
          const target = { x: m.x + hx * distance, y: m.y + hy * distance };
          const requested = Math.abs(distance);
          const step = walkLimit ? walkLimit(m, target, requested) : requested;
          if (step <= 0) continue;
          m.d += Math.sign(distance) * step;
          m.x += hx * Math.sign(distance) * step;
          m.y += hy * Math.sign(distance) * step;
          m.walked = (previous.walked ?? 0) + step / this.perMeter;
        }
        const unchanged =
          distance === 0 &&
          Math.hypot(previous.x - m.x, previous.y - m.y) <= 1e-8 * this.perMeter &&
          Math.hypot(heading.hx - hx, heading.hy - hy) <= 1e-8;
        if (unchanged) return true;
        const bodies = this.walkingBodies(m, m, m.avoid);
        if (distance !== 0) {
          const previousBodies = this.walkingBodies(previous, previous, 0);
          if (
            bodies.some((body, i) => {
              const old = previousBodies[i]!;
              return Math.hypot(body.x - old.x, body.y - old.y) > departure + 1e-8 * this.perMeter;
            })
          )
            continue;
        }
        if (
          inTile(m) &&
          (!owns || owns(m)) &&
          bodies.every((body) => inTile(body) && (!owns || owns(body))) &&
          this.graph.allowsBodies(bodies, true) &&
          (!guard || guard(m, physical))
        )
          return true;
      }
    } finally {
      this.returningToRoute = undefined;
    }
    restoreMover(m, previous);
    return false;
  }

  step(
    dt: number,
    movers: readonly Mover[],
    env: {
      rain?: number;
      levels?: Activity;
      minutes?: number;
      sunAltitude?: number;
      cityLife?: Pick<CityLifeConfig, 'schedules'>;
      pointerPeople?: ReadonlySet<object>;
      pointerRest?: number;
      cursorCatFlee?: (m: Mover) => boolean;
      still?: { has(m: Mover): boolean };
    },
    near?: (x: number, y: number) => boolean,
    shows?: (kind: Mover['kind']) => boolean,
    guard?: MoveGuard,
    vehicleOffset?: (mover: Mover) => number,
    walkLimit?: (m: Mover, target: { x: number; y: number }, distance: number) => number,
    owns?: (p: { x: number; y: number }) => boolean,
    inspecting?: object,
    diagnostics?: LifeDiagnostics,
  ) {
    this.returnSteps.clear();
    const rain = env.rain ?? 0;
    this.rain = rain;
    this.levels = env.levels;
    this.pointerPeople = env.pointerPeople;
    this.cursorCatFlee = env.cursorCatFlee;
    this.pointerShade = (env.pointerRest ?? 0) >= 1 && hotAt(env.minutes, rain, env.sunAltitude);
    this.cursorAdmissions.length = 0;
    for (const m of this.cursorHolds.keys())
      if (!this.cursorShaded(m) || (owns && !owns(m))) this.cursorHolds.delete(m);
    // The indexed neighborhood bounds this work; inactivity and inspection freeze only its timer.
    if (this.pointerShade)
      for (const owner of this.pointerPeople ?? []) {
        if (!('kind' in owner) || owner.kind !== 'person') continue;
        const m = owner as Mover;
        if (
          (owns && !owns(m)) ||
          (near && !near(m.x, m.y)) ||
          (shows && !shows('person')) ||
          (env.levels && m.rank >= peopleShare(m, env.levels))
        )
          continue;
        const left = this.cursorHolds.get(m);
        if (left !== undefined) {
          if (
            this.busy?.(m) ||
            this.visits.has(m) ||
            this.services.has(m) ||
            m.crossingWait?.waiting ||
            m.crossingWait?.commitments.length ||
            !this.canIdle(m)
          ) {
            this.cursorHolds.set(m, 0);
            continue;
          }
          if (inspecting !== m && left > 0) this.cursorHolds.set(m, Math.max(0, left - dt));
          continue;
        }
        if (
          !this.canIdle(m) ||
          m.crossingWait?.waiting ||
          m.crossingWait?.commitments.length ||
          m.turning ||
          this.visits.has(m) ||
          this.services.has(m) ||
          this.busy?.(m)
        )
          continue;
        this.cursorHolds.set(m, 5 + 10 * personSample(m, 0, 'cursor-shade'));
        this.cursorAdmissions.push(m);
      }
    this.speechEvents.length = 0;
    this.purchaseCompletions.length = 0;
    this.tarpsMoved.length = 0;
    const poured = this.pours;
    this.wet = this.wet ? rain > INTERACTIONS.rainOff : rain >= INTERACTIONS.rainOn;
    this.pours = this.wet || this.clouds.some((cloud) => cloud.rain > INTERACTIONS.rainOff);
    if (poured && !this.pours) this.showers++;
    const minutes = env.minutes === undefined ? -1 : Math.floor(env.minutes);
    const hoursChanged =
      minutes !== this.minutes || env.cityLife !== this.cityLife || this.hoursDirty;
    this.hoursDirty = false;
    this.minutes = minutes;
    this.cityLife = env.cityLife;
    for (const site of this.sites)
      if (site.stall && site.kind === 'vendor') {
        if (owns && !owns(site)) {
          this.hoursDirty = true;
          continue;
        }
        this.tarp(site.stall, this.wets(site), dt);
        if (hoursChanged || site.stall.open === undefined)
          site.stall.open =
            env.minutes === undefined ||
            shopOpen(
              shopHours(Math.floor(site.stall.rank * 0xffffffff), env.cityLife),
              env.minutes,
            );
        if (site.stall.hours && env.minutes !== undefined)
          site.stall.open = inHours(env.minutes, site.stall.hours);
      }
    if (hoursChanged) this.errands.schedule(env.minutes, env.cityLife);
    this.errands.tick(dt);
    if (this.settling) this.settle(guard, owns);
    for (const [m, seconds] of this.cooldown) {
      if (inspecting === m) continue;
      if (owns && !owns(m)) continue;
      if (seconds <= dt || (this.wet && this.shadeCooldown.has(m))) {
        this.cooldown.delete(m);
        this.shadeCooldown.delete(m);
      } else this.cooldown.set(m, seconds - dt);
    }
    this.settleHails(dt, near, guard, owns);
    for (const m of this.pullingOut.keys()) if (!this.merging(m)) this.pullingOut.delete(m);
    for (const [m, visit] of this.visits) {
      if (inspecting === m || env.still?.has(m)) continue;
      if (this.returnAfterInspection?.delete(m)) this.requestReturn(m, visit);
      if (owns && !owns(m)) continue;
      if ((shows && !shows(m.kind)) || (near && !near(m.x, m.y))) continue;
      if (m.kind === 'cat' && visit.state === 'rest' && this.cursorCatFlee?.(m)) {
        m.grooming = false;
        this.requestReturn(m, visit);
      }
      // Whoever has just turned sharply comes round before they go on, as on their own walk.
      if (m.turning && (m.turning.left -= dt) <= 0) m.turning = undefined;
      diagnostics?.eligible(m, m.kind);
      if (visit.state !== 'approach' && visit.state !== 'return') diagnostics?.hold(m, 'visit');
      if (visit.state === 'return' && visit.blocked > 0) diagnostics?.tag(m, 'blockedReturn');
      const { kind, door } = visit.site;
      if (visit.state === 'inside') {
        // Customers are out soon after a shop closes.
        if (hoursChanged && !door!.open)
          visit.time = Math.min(visit.time, ERRANDS.closing * personSample(m, minutes, 'closing'));
        this.indoors(m, visit, dt, !env.levels || m.rank < peopleShare(m, env.levels), guard, owns);
        continue;
      }
      if (door && visit.state === 'approach') this.errands.inside++;
      if (
        visit.state !== 'return' &&
        ((env.levels && m.rank >= moverShare(m, env.levels)) ||
          ((kind === 'vendor' || kind === 'rest') && this.wets(m)) ||
          (kind === 'vendor' && visit.site.stall?.open === false) ||
          door?.open === false ||
          (visit.sheltering &&
            (m.kind !== 'person' || visit.state !== 'shelter') &&
            !this.poursBy(m)))
      )
        this.requestReturn(m, visit);
      if (visit.shading && visit.state !== 'return' && this.wets(m)) {
        if (visit.site.covered) {
          visit.sheltering = true;
          if (visit.state === 'shade') {
            visit.state = 'shelter';
            this.speechEvent('shelter', m, visit);
          }
        } else this.requestReturn(m, visit);
      }
      if (visit.state !== 'return' && visit.sheltering) {
        if (this.poursBy(m)) {
          delete visit.leave;
          delete visit.leaveShower;
        } else if (m.kind === 'person' && visit.state === 'shelter' && !visit.returnPending) {
          if (visit.leave === undefined || visit.leaveShower !== this.showers) {
            visit.leave = departureDelay(m, this.showers);
            visit.leaveShower = this.showers;
            if (
              visit.site.clearingShower !== this.showers &&
              visit.site.queue.some(
                (other) =>
                  other !== m &&
                  other.kind === 'person' &&
                  this.visits.get(other)?.state === 'shelter',
              )
            ) {
              visit.site.clearingShower = this.showers;
              this.speechEvent('clearing', m, visit, this.showers);
            }
          }
          visit.leave -= dt;
          if (visit.leave <= 0) this.requestReturn(m, visit);
        }
      }
      if (visit.returnPending && this.canIdle(m)) this.returning(m, visit);
      if (visit.state === 'approach' || visit.state === 'return' || visit.state === 'board') {
        const walked = m.walked ?? 0;
        if (!this.move(m, visit, dt, guard, walkLimit, owns)) continue;
        if (visit.state === 'return') {
          // A no-op handoff can be refused by inherited physical clearance.
          // Try one ordinary, speed-bounded departure through the same guard.
          const departure =
            guard && visit.handoffBlocked && (m.walked ?? 0) === walked
              ? this.pace(m, visit) * dt
              : 0;
          if (!this.finishReturn(m, visit.trail[0]!, guard, owns, departure, walkLimit)) {
            visit.handoffBlocked = true;
            visit.blocked += dt;
            diagnostics?.tag(m, 'blockedReturn');
            this.blockedTimeout(m, visit, guard, owns);
            continue;
          }
          if ((m.walked ?? 0) > walked) this.returnSteps.add(m);
          m.pause = 0;
          m.lying = false;
          this.visits.delete(m);
          if (door) this.errands.rest(m);
          const cooldown =
            visit.site.kind === 'curb'
              ? between(this.hailing.rng, HAILING.cooldown)
              : 20 + (door ? this.errands.rng : this.rng)() * 20;
          this.shadeCooldown.delete(m);
          if (visit.shading) {
            if (!this.wet) {
              this.cooldown.set(
                m,
                between(() => personSample(m, visit.shadeWindow!, 'shade-cooldown'), HEAT.cooldown),
              );
              this.shadeCooldown.add(m);
            }
          } else this.cooldown.set(m, cooldown);
        } else if (visit.state === 'board') {
          visit.state = 'aboard';
          visit.time = 3;
          if (visit.site.kind === 'curb') {
            // They leave with the vehicle, until one lets them off.
            visit.time = Infinity;
            this.hailing.board(m, this.carrierOf(m));
          }
          m.pause = 1;
        } else if (door) this.goIn(m, visit, door, guard, owns);
        else {
          const before = snapshotMover(m);
          visit.state = visit.sheltering
            ? 'shelter'
            : visit.shading
              ? 'shade'
              : visit.site.kind === 'rest'
                ? 'rest'
                : 'wait';
          const curb = visit.site.kind === 'curb';
          const arrival = curb ? 0 : this.rng();
          visit.time = curb
            ? between(this.hailing.rng, HAILING.patience)
            : visit.state === 'shade'
              ? between(() => personSample(m, visit.shadeWindow!, 'shade-dwell'), HEAT.dwell)
              : visit.state === 'rest'
                ? 30 + arrival * 60
                : 60 + arrival * 30;
          const { hx, hy } = visit.site.facing ?? visit.site;
          faceGroup(m, hx, hy);
          m.pause = 1;
          m.lying = m.kind === 'dog';
          if (isWalker(m.kind) && (!this.canIdle(m) || (guard && !guard(m, before)))) {
            restoreMover(m, before);
            this.returning(m, visit);
          } else if (m.kind === 'person' && m.group?.length === 1)
            // They come round to it from the way they came (`lookAbout` in tile/pets.ts).
            m.momentFacing = facingNow(before);
          else if (isWalker(m.kind)) {
            // A company or an animal turns to it at once, where it stands.
            const from = facingNow(before);
            if (Math.abs(headingTurn(from.hx, from.hy, m.hx, m.hy)) > WALK_TURN.done)
              m.turning = { ...from, left: TURN_AROUND.seconds };
          }
          if (visit.state === 'wait' || visit.state === 'shelter' || visit.state === 'shade')
            this.speechEvent(visit.state, m, visit);
        }
        continue;
      }
      visit.time -= dt;
      if (
        visit.state === 'wait' &&
        visit.site.kind === 'vendor' &&
        (owns ? visit.site.queue.find(owns) : visit.site.queue[0]) === m
      ) {
        visit.state = 'purchase';
        visit.time = between(this.rng, INTERACTIONS.purchase);
        this.speechEvent('purchase', m, visit);
      } else if (
        visit.time <= 0 &&
        visit.state !== 'shelter' &&
        // Nobody walks off from a ride that is pulling over for them.
        !(visit.site.kind === 'curb' && this.bound(visit.site))
      ) {
        if (
          visit.state === 'purchase' &&
          !visit.returnPending &&
          visit.site.stall &&
          this.purchaseCompletions.length < 8
        )
          this.purchaseCompletions.push({ mover: m, stall: visit.site.stall, key: {} });
        // Shelter lasts until the rain stops; everything else has its time.
        this.returning(m, visit);
      }
    }
    for (const [m, service] of this.services) {
      if (inspecting === m) continue;
      if (owns && !owns(m)) continue;
      if ((shows && !shows('vehicle')) || (near && !near(m.x, m.y))) continue;
      if (service.arriving) {
        if (
          service.patience !== undefined &&
          ((service.patience -= dt) <= 0 ||
            !(service.rider
              ? this.hailing.riders.has(service.rider)
              : service.site.queue.length > 0))
        ) {
          this.leaveStop(m, service);
          continue;
        }
        // A stop left behind (past a bend, or on another line) can no longer be reached.
        if (m.line !== service.site.road || ahead(service.site, m) < -0.8 * this.perMeter) {
          this.leaveStop(m, service);
          continue;
        }
        if (
          [...this.services].some(
            ([owner, s]) =>
              s !== service && s.site === service.site && !s.arriving && (!owns || owns(owner)),
          )
        )
          continue;
        if (Math.abs(ahead(service.site, m)) > 0.8 * this.perMeter) continue;
        if ((m.v ?? 0) > INTERACTIONS.arrivalSpeed * this.perMeter) continue;
        service.arriving = false;
        for (const person of service.site.queue) {
          const visit = this.visits.get(person);
          if (visit?.state === 'wait') this.speechEvent('arrival', person, visit);
        }
        if (service.site.kind !== 'work') m.pause = service.time;
      }
      // Drivers wait for whoever is on the last steps to them, but not forever.
      if (
        service.site.kind === 'curb' &&
        service.patience! > 0 &&
        (service.passenger ||
          service.site.queue.some((p) => this.visits.get(p)?.state === 'approach'))
      )
        service.patience! -= dt;
      else service.time -= dt;
      if (service.passenger && this.visits.get(service.passenger)?.state !== 'board')
        service.passenger = undefined;
      const person =
        !service.passenger &&
        service.site.queue.find(
          (p) => inspecting !== p && (!owns || owns(p)) && this.visits.get(p)?.state === 'wait',
        );
      if (person && service.time < 12 - service.boarded * 2) {
        const visit = this.visits.get(person)!;
        const door = this.door(m, service.site, person, vehicleOffset);
        const path =
          service.site.kind === 'curb' && this.graph.clear(person, door)
            ? [{ x: person.x, y: person.y }, door]
            : this.route(person, door);
        if (path) {
          visit.state = 'board';
          visit.path = path;
          visit.next = 1;
          person.pause = 0;
          service.site.queue = service.site.queue.filter((p) => p !== person);
          service.boarded++;
          service.passenger = person;
        }
      }
      if (service.rider && service.time <= service.out!)
        this.letOut(m, service, guard, vehicleOffset, owns);
      if (service.time <= 0) {
        const passenger = service.passenger && this.visits.get(service.passenger);
        if (passenger?.state === 'board') {
          if (inspecting === service.passenger)
            (this.returnAfterInspection ??= new WeakSet()).add(service.passenger!);
          else this.returning(service.passenger!, passenger);
        }
        this.pullAway(m, service);
      }
    }
    this.lookOut(dt, movers, near, owns, inspecting);
    // Spread site searches over frames rather than scanning the whole tile on one beat.
    this.scan += dt * movers.length;
    const batch = Math.min(12, Math.floor(this.scan));
    this.scan = Math.min(12, this.scan - batch);
    for (let i = 0; i < batch && movers.length; i++) {
      const m = movers[this.cursor++ % movers.length]!;
      const out =
        inspecting !== m &&
        !env.still?.has(m) &&
        !this.cursorHolding(m) &&
        (!owns || owns(m)) &&
        (!shows || shows(m.kind)) &&
        (!near || near(m.x, m.y)) &&
        (!env.levels || m.rank < moverShare(m, env.levels));
      this.errands.count(out && m.kind === 'person', movers.length);
      if (!out) continue;
      if (m.kind === 'vehicle' && m.vehicle) {
        const modes = hailBits(m.vehicle);
        if (!modes || this.services.has(m)) continue;
        const previous = this.stopCooldown.get(m);
        if (previous && this.fromStop(m, previous) > Math.max(40, this.curbReach(m)))
          this.stopCooldown.delete(m);
        // One curb move at a time: the next would start from where this one is still coming back.
        if (this.merging(m)) continue;
        for (const site of this.sites)
          if (site !== previous && this.serve(m, site, movers, dt, owns)) break;
        if (modes & HAILABLE && !this.services.has(m)) {
          this.headFor(m, dt, near, owns);
          this.letOff(m, movers, dt, owns);
          this.callOver(m, movers, dt, guard, near, owns);
        }
      } else if (
        (m.kind === 'person' || m.kind === 'dog' || m.kind === 'cat') &&
        !m.pointerDog &&
        !this.visits.has(m) &&
        !this.cooldown.has(m)
      ) {
        // Those caught with no umbrella look further for cover, and are surer to go.
        const caught = this.caught(m),
          wets = this.wets(m);
        const reach = caught ? RUN.shelter.reach : INTERACTIONS.reach;
        const nearbySites = this.sites.map((site, index) => ({ site, index, d: dist(m, site) }));
        const candidates = nearbySites
          .filter(
            ({ site, d }) =>
              (!owns || owns(site)) &&
              d < reach * this.perMeter &&
              (wets
                ? site.covered
                : m.kind === 'person'
                  ? ['vendor', 'stop', 'terminal'].includes(site.kind)
                  : site.kind === 'rest' && withinGround(m, site, this.perMeter)) &&
              (!site.stall ||
                (site.stall.open !== false &&
                  (!env.levels || site.stall.rank < peopleShare(site.stall, env.levels)))),
          )
          .sort((a, b) => a.d - b.d)
          .slice(0, 3);
        if (
          this.rng() <
          (caught
            ? RUN.shelter.chance
            : wets
              ? INTERACTIONS.shelterChance
              : INTERACTIONS.visitChance)
        ) {
          const reserved = candidates.some(({ index }) => this.reserve(m, index));
          if (caught && candidates.length > 0 && !reserved) {
            this.shadeCooldown.delete(m);
            this.cooldown.set(m, RUN.shelter.retry);
          }
        } else if (
          !wets &&
          m.kind === 'person' &&
          hotAt(env.minutes, rain, env.sunAltitude) &&
          !this.cursorShaded(m) &&
          !m.group?.some((w) => underUmbrella(w, umbrellaShare(0, env.sunAltitude!))) &&
          personSample(m, Math.floor(minutes / HEAT.window), 'shade-pick') < HEAT.share
        ) {
          nearbySites
            .filter(
              ({ site, d }) =>
                (!owns || owns(site)) &&
                (site.covered || site.kind === 'shade') &&
                d <= HEAT.reach * this.perMeter,
            )
            .sort((a, b) => a.d - b.d)
            .slice(0, 3)
            .some(({ index }) => this.reserve(m, index, true));
        }
        if (m.kind === 'person' && !this.visits.has(m) && !this.cooldown.has(m)) {
          this.errand(m, guard, owns);
          if (!this.visits.has(m) && this.free(m))
            this.landings.offer(m, this.hailing.clock, (a, b) => this.graph.clear(a, b));
        }
      }
    }
  }

  /** The road a vehicle needs to stop, tile units. */
  private brakingRoom(m: Mover, dt: number, velocity = m.v ?? 0): number {
    return stoppingReach(velocity, kinematicsOf(m.vehicle).brake * this.perMeter, 0, velocity * dt);
  }

  /** Have a vehicle pull over at a stop just ahead on its road, if it is one of its own. */
  private serve(
    m: Mover,
    site: Site,
    movers: readonly Mover[],
    dt: number,
    owns?: (p: WalkPoint) => boolean,
  ): boolean {
    if (
      (owns && !owns(site)) ||
      !(site.modes & hailBits(m.vehicle!)) ||
      // Mapped stops are not theirs.
      (m.vehicle === 'pedicab' && site.kind !== 'curb') ||
      site.road !== m.line ||
      site.direction !== m.dir
    )
      return false;
    const brakingRoom = this.brakingRoom(m, dt);
    if (ahead(site, m) < brakingRoom) return false;
    const from = this.fromStop(m, site);
    // They can't tell who is full, or in a hurry, until it has gone by.
    if (site.kind === 'curb' && from < HAILING.wave.reach) site.wave = HAILING.wave.seconds;
    if (
      // Searches come round about once a second, so a vehicle can arrive a second's
      // travel inside the move's start.
      from * this.perMeter >
        Math.max(
          this.curbReach(m) * this.perMeter,
          brakingRoom + INTERACTIONS.stopPad * this.perMeter,
        ) +
          (m.v ?? 0) ||
      // Too close to steer across to the curb: drive on to the next stop.
      from < INTERACTIONS.curbTightest * this.curbShift(m) ||
      (site.kind === 'curb' && !this.answers(m, site, movers))
    )
      return false;
    const services = [...this.services].filter(
      ([owner, s]) => s.site === site && (!owns || owns(owner)),
    );
    if (services.length >= (site.kind === 'terminal' ? INTERACTIONS.terminalQueue : 1))
      return false;
    this.services.set(m, {
      site,
      arriving: true,
      boarded: 0,
      from,
      ...(site.kind === 'curb'
        ? { time: between(this.hailing.rng, HAILING.dwell), patience: HAILING.arrival }
        : { time: between(this.rng, INTERACTIONS.dwell) }),
    });
    return true;
  }

  /** Rides on their way to a curb, or with someone to let off, look out for it all the time. */
  private lookOut(
    dt: number,
    movers: readonly Mover[],
    near?: (x: number, y: number) => boolean,
    owns?: (p: WalkPoint) => boolean,
    inspecting?: object,
  ) {
    const driving = (m: Mover) =>
      inspecting !== m &&
      !this.services.has(m) &&
      !this.merging(m) &&
      (!owns || owns(m)) &&
      (!near || near(m.x, m.y));
    for (const site of this.hails)
      if (site.ride && driving(site.ride)) this.serve(site.ride, site, movers, dt, owns);
    for (const { carrier, left } of this.hailing.riders.values())
      if (carrier && left <= 0 && driving(carrier)) this.letOff(carrier, movers, dt, owns);
  }

  /** The curb door, outside the vehicle body, approached on the walking graph. */
  private door(
    m: Mover,
    site: Site,
    person: Mover,
    vehicleOffset?: (mover: Mover) => number,
  ): WalkPoint {
    const width = VEHICLES[m.vehicle!].width;
    const right =
      Math.max(
        (vehicleOffset?.(m) ?? Math.max(0, site.roadWidth / 2 - width / 2 - 0.2)) + width / 2,
        site.roadWidth / 2,
      ) + curbClearance(person);
    return {
      x: m.x - m.hy * right * this.perMeter,
      y: m.y + m.hx * right * this.perMeter,
    };
  }

  /** The vehicle someone is stepping into. */
  private carrierOf(person: Mover): Mover | undefined {
    for (const [m, service] of this.services) if (service.passenger === person) return m;
  }
  /** Whether a vehicle is on its way to a site, or standing at it. */
  private bound(site: Site): boolean {
    for (const service of this.services.values()) if (service.site === site) return true;
    return false;
  }

  /** A driver told to move on leaves the stop there and then, unless someone is just getting in. */
  cutShort(m: Mover) {
    const service = this.services.get(m);
    if (service && !service.passenger && service.site.kind !== 'work') this.pullAway(m, service);
  }

  /**
   * Has a crew's vehicle come over to a curb ahead on its road, once it is near enough for that, and
   * stand there until `driveOn`. `missed`: it can no longer stop for it.
   */
  pullOver(m: Mover, spot: CurbSpot, dt: number): 'ahead' | 'pulling' | 'missed' {
    const least = Math.max(
        this.brakingRoom(m, dt) / this.perMeter + INTERACTIONS.stopPad,
        INTERACTIONS.curbTightest * this.curbShift(m),
      ),
      from = this.fromStop(m, spot);
    if (ahead(spot, m) <= 0 || from < least) return 'missed';
    // One curb move at a time, as for the others.
    if (from > Math.max(this.curbReach(m), least + INTERACTIONS.stopPad) || this.merging(m))
      return 'ahead';
    this.services.set(m, workAt(spot, from));
    return 'pulling';
  }
  /** What `see` makes of one that comes over to that curb within `from` m, or goes back from it. */
  asPulledOver<T>(m: Mover, spot: CurbSpot, from: number, see: () => T): T {
    this.services.set(m, workAt(spot, from));
    try {
      return see();
    } finally {
      this.services.delete(m);
    }
  }
  /** The work is done, or called off: back into the lane and on. */
  driveOn(m: Mover) {
    const service = this.services.get(m);
    if (service) this.pullAway(m, service);
  }
  /**
   * Has the stop a crew's vehicle is at, or its way back from one, here too before it moves to this
   * tile from another, so that it keeps its place by the curb. `release` undoes it.
   */
  takeOver(m: Mover, from: LocalScenes, place: (p: WalkPoint) => WalkPoint) {
    const service = from.services.get(m),
      leaving = from.pullingOut.get(m);
    const here = (site: Site): Site => ({ ...site, ...place(site) });
    if (service) this.services.set(m, { ...service, site: here(service.site) });
    else if (leaving) this.pullingOut.set(m, { ...leaving, site: here(leaving.site) });
  }
  /** It is in this tile now: its stop is by the road it is on. */
  settleStop(m: Mover) {
    const site = this.services.get(m)?.site;
    if (site) Object.assign(site, { road: m.line, direction: m.dir });
  }

  private pullAway(m: Mover, service: Service) {
    this.leaveStop(m, service);
    if (service.site.kind === 'curb') this.hailing.stopped(m);
    m.pause = 0;
  }

  /** A stop is over, or given up. */
  private leaveStop(m: Mover, service: Service) {
    this.services.delete(m);
    this.stopCooldown.set(m, service.site);
    this.pullingOut.set(m, {
      site: service.site,
      // Halfway through the move another reach would shift it. From a curb, which can be close to a
      // corner, the way back is as short as it can be.
      from: service.arriving
        ? service.from
        : service.site.kind === 'curb' || service.site.kind === 'work'
          ? this.curbBack(m)
          : undefined,
    });
  }
  /** And the way back into its lane from one, at the least. */
  curbBack(m: Mover): number {
    return Math.max(HAILING.turned, INTERACTIONS.curbTightest * this.curbShift(m));
  }

  /** Riders whose own corner is out of sight are back at it, and curbs nobody uses are gone. */
  private settleHails(
    dt: number,
    near?: (x: number, y: number) => boolean,
    guard?: MoveGuard,
    owns?: (p: WalkPoint) => boolean,
  ) {
    this.hailing.tick(dt);
    for (const m of this.hailing.riders.keys()) {
      const visit = this.visits.get(m);
      if (visit?.state === 'aboard') {
        if ((!near || near(m.x, m.y)) && (!owns || owns(m))) continue;
        // Someone else may stand there now.
        if (!this.canIdle(m) || (guard && !guard(m, snapshotMover(m)))) continue;
        this.returning(m, visit);
        this.relocated(m);
      }
      this.hailing.riders.delete(m);
    }
    for (let i = this.hails.length - 1; i >= 0; i--) {
      const site = this.hails[i]!;
      if (site.wave !== undefined && (site.wave -= dt) <= 0) site.wave = undefined;
      if (site.queue.length || this.bound(site)) continue;
      this.hails.splice(i, 1);
      const at = this.sites.indexOf(site);
      if (at >= 0) this.sites.splice(at, 1);
    }
  }

  /** Whether traffic can spare a stop at this curb: on the map, legal, and away from the others. */
  private freeCurb(spot: CurbSpot, owns?: (p: WalkPoint) => boolean): boolean {
    const apart = HAILING.spacing * this.perMeter;
    if (!inTile(spot) || (owns && !owns(spot)) || !this.curbside(spot) || this.lined?.(spot))
      return false;
    for (const site of this.sites) if (site.modes && dist(site, spot) < apart) return false;
    for (const { site } of this.services.values())
      if (site.kind === 'curb' && dist(site, spot) < apart) return false;
    return true;
  }

  /**
   * The curbs a vehicle can pull over at within so many s, going at an easy pace; the road to each;
   * and how many s it has at the least until it must start to.
   */
  private *curbsAhead(
    m: Mover,
    seconds: number,
    dt: number,
  ): Generator<[Landing, RoadAhead, left: number]> {
    const speed = Math.max(m.v ?? 0, m.speed) / this.perMeter,
      pace = Math.max(m.v ?? 0, m.speed * HAILING.pace) / this.perMeter;
    for (const road of this.roadsAhead(m, pace * seconds)) {
      const landings = this.landings.along(road.code);
      if (!landings) continue;
      const way = road.code & 1 ? -1 : 1;
      // What it needs to come over to the curb and stop there, and to go back, `fromStop`.
      const back = INTERACTIONS.curbTightest * this.curbShift(m, road.code >> 1);
      const from = Math.max(
        this.brakingRoom(m, dt, m.speed) / this.perMeter + INTERACTIONS.stopPad,
        back,
      );
      for (const landing of landings) {
        const on = ((landing.along - road.along) * way) / this.perMeter;
        if (road.at + on > pace * seconds) break;
        const gap = landing.roadGap + (landing.near ? this.standOff(landing.near) : 0),
          run = roadOf(from, gap);
        if (
          on >= run + (road.at > 0 ? HAILING.turned : 0) &&
          landing.before >= run &&
          landing.after >= roadOf(back, gap)
        )
          yield [landing, road, (road.at + on - run) / speed];
      }
    }
  }

  /**
   * A ride with room comes along: someone near a curb it can get to, who can be there about when it
   * is, goes over to wave it down.
   */
  private callOver(
    m: Mover,
    movers: readonly Mover[],
    dt: number,
    guard?: MoveGuard,
    near?: (x: number, y: number) => boolean,
    owns?: (p: WalkPoint) => boolean,
  ) {
    const { hailing } = this;
    if (
      !hailing.due ||
      hailing.clock - this.landings.offered > HAILING.fresh ||
      this.hails.some((site) => site.ride === m) ||
      this.hails.length >= HAILING.waiting ||
      hailing.riders.size >= HAILING.riders ||
      !hailing.rested(m) ||
      !hailing.room(m)
    )
      return;
    // As far as someone gets in that time, and the driver still stops for them (`answers`).
    const within = (person: Mover, left: number) =>
      (person.speed / this.perMeter) * left + HAILING.last;
    const waiting = [...this.curbsAhead(m, HAILING.coming, dt)].filter(
      ([landing, , left]) =>
        landing.near &&
        hailing.clock - landing.seen <= HAILING.fresh &&
        landing.walk <= within(landing.near, left) &&
        // Out of view nothing moves.
        (!near || near(landing.x, landing.y)) &&
        movers.includes(landing.near),
    );
    // Whoever has the shortest way over.
    waiting.sort(([a], [b]) => a.walk - b.walk);
    for (const [landing, road, left] of waiting.slice(0, HAILING.tries)) {
      const person = landing.near;
      // Two ways lead to the same curb, and nobody could be called over to it by the first.
      if (!person) continue;
      const site = this.hail(person, landing, within(person, left), guard, owns);
      if (site) {
        site.ride = m;
        this.takeRoad(m, road);
        return;
      }
      landing.near = undefined;
    }
  }

  private hail(
    m: Mover,
    landing: Landing,
    most: number,
    guard?: MoveGuard,
    owns?: (p: WalkPoint) => boolean,
  ): Site | undefined {
    if (
      this.visits.has(m) ||
      this.cooldown.has(m) ||
      (m.group?.length ?? 1) > HAILING.party ||
      this.caught(m) ||
      !this.free(m) ||
      (m.waiting ?? 0) > 0 ||
      !this.canIdle(m) ||
      !this.onSegment(m) ||
      !this.freeCurb(landing, owns)
    )
      return;
    const back = this.standOff(m);
    const spot = {
      ...landing,
      x: landing.x - landing.hy * back * this.perMeter,
      y: landing.y + landing.hx * back * this.perMeter,
      roadGap: landing.roadGap + back,
    };
    const lane = (m.avoid ?? 0) * this.perMeter;
    const start = { x: m.x - m.hy * lane, y: m.y + m.hx * lane },
      end = { x: spot.x, y: spot.y };
    const { x, y } = landing.footing;
    const home = this.landings.abeam(m, spot);
    // Half towards the traffic, half towards the road.
    const facing = {
      hx: (-spot.hx + spot.hy) * Math.SQRT1_2,
      hy: (-spot.hy - spot.hx) * Math.SQRT1_2,
    };
    // Straight across to the curb, or else along the walk until it is beside them, and back again.
    // Only fixed things and the place itself count: whoever is on the way now won't be by then.
    const path = [
      [start, end],
      [start, { x, y }, end],
    ].find((way) => {
      const there = home ? [...way, home] : way;
      return (
        wayLeft(way) <= most * this.perMeter &&
        this.wideEnough(m, there) &&
        this.fits(m, there, undefined, owns) &&
        this.standsAt(m, end, facing, guard)
      );
    });
    if (!path) return;
    const site = curbSite(spot, HAILING.party, facing);
    this.sites.push(site);
    this.hails.push(site);
    this.begin(m, site, 0, path);
    this.visits.get(m)!.home = home;
    this.hailing.set();
    return site;
  }

  /** Who is out in this step. */
  private levels?: Activity;
  /** Whether this vehicle can pull over at a curb here without jamming the road behind it. */
  private pullsOver(m: Mover, movers: readonly Mover[]): boolean {
    const { behind } = HAILING;
    if (
      (m.v ?? m.speed) < HAILING.rolling * this.perMeter ||
      m.maneuver ||
      m.roadShift !== undefined ||
      this.landings.turning(m) ||
      !this.hailing.rested(m)
    )
      return false;
    let standing = 0,
      following = 0;
    for (const service of this.services.values()) if (service.site.kind === 'curb') standing++;
    if (standing >= HAILING.stops) return false;
    for (const other of movers) {
      if (other.line !== m.line || other.dir !== m.dir || other === m || !other.vehicle) continue;
      if (this.levels && other.rank >= moverShare(other, this.levels)) continue;
      const back = -ahead(other, m) / this.perMeter;
      if (back <= 0 || back > behind.reach) continue;
      if (
        ++following > behind.most ||
        (other.v ?? other.speed) < Math.min(behind.slow * this.perMeter, other.speed / 2)
      )
        return false;
    }
    return true;
  }

  /** Whether a driver stops for whoever waits at a curb, or is just coming up to it. */
  private answers(m: Mover, site: Site, movers: readonly Mover[]): boolean {
    const person = site.queue[0]!,
      visit = this.visits.get(person);
    return (
      (visit?.state === 'wait' ||
        (visit?.state === 'approach' &&
          wayLeft([person, ...visit.path.slice(visit.next)]) < HAILING.last * this.perMeter)) &&
      this.hailing.room(m) &&
      m.hx * site.hx + m.hy * site.hy >= HAILING.straight &&
      this.pullsOver(m, movers)
    );
  }

  /** With someone to let off, a driver takes the way to the nearest curb for it. */
  private headFor(
    m: Mover,
    dt: number,
    near?: (x: number, y: number) => boolean,
    owns?: (p: WalkPoint) => boolean,
  ) {
    const { hailing } = this,
      rider = hailing.leaving(m),
      ride = rider && hailing.riders.get(rider);
    if (!ride || hailing.clock < (ride.look ?? 0)) return;
    ride.look = hailing.clock + HAILING.look;
    for (const [landing, road] of this.curbsAhead(m, HAILING.search, dt))
      if ((!near || near(landing.x, landing.y)) && this.freeCurb(landing, owns))
        return this.takeRoad(m, road);
  }

  /** Someone aboard may call out to get off at the next good curb. */
  private letOff(m: Mover, movers: readonly Mover[], dt: number, owns?: (p: WalkPoint) => boolean) {
    const { hailing } = this;
    const rider = hailing.leaving(m);
    if (!rider || this.alighting(rider)) return;
    const [road] = this.roadsAhead(m, 0),
      back = INTERACTIONS.curbTightest * this.curbShift(m);
    const least = Math.max(this.brakingRoom(m, dt) / this.perMeter + INTERACTIONS.stopPad, back);
    const most = Math.max(this.curbReach(m), least) + (m.v ?? 0) / this.perMeter;
    for (const landing of (road && this.landings.along(road.code)) ?? []) {
      const from = this.fromStop(m, landing);
      if (ahead(landing, m) <= 0 || from < least) continue;
      if (from > most) return;
      if (
        m.hx * landing.hx + m.hy * landing.hy < HAILING.straight ||
        landing.after < roadOf(back, landing.roadGap) ||
        !this.freeCurb(landing, owns) ||
        !this.wideEnough(rider, [landing, landing.footing])
      )
        continue;
      if (!this.pullsOver(m, movers)) return;
      const time = between(hailing.rng, HAILING.dwell);
      this.services.set(m, {
        site: { ...curbSite(landing, 0), footing: landing.footing },
        arriving: true,
        boarded: 0,
        from,
        time,
        patience: HAILING.arrival,
        rider,
        out: time - HAILING.out,
      });
      return;
    }
  }
  /** Whether a vehicle is already pulling over to let this rider off. */
  private alighting(rider: Mover): boolean {
    for (const service of this.services.values()) if (service.rider === rider) return true;
    return false;
  }

  /** Step a rider down at the curb door, from where they walk on along the nearest path. */
  private letOut(
    m: Mover,
    service: Service,
    guard?: MoveGuard,
    vehicleOffset?: (mover: Mover) => number,
    owns?: (p: WalkPoint) => boolean,
  ) {
    const rider = service.rider!,
      visit = this.visits.get(rider);
    if (visit?.state !== 'aboard') {
      service.rider = undefined;
      return;
    }
    const door = this.door(m, service.site, rider, vehicleOffset),
      footing = service.site.footing!;
    const d = dist(door, footing);
    // Someone in the way at the door usually walks on within a moment.
    service.out! -= HAILING.out / 2;
    if (!d || !inTile(door) || (owns && !owns(door)) || !this.graph.clear(door, footing)) return;
    const aboard = snapshotMover(rider);
    const dir = personSample(rider, service.time, 'alight') < 0.5 ? 1 : -1;
    Object.assign(rider, {
      ...door,
      line: footing.line,
      from: dir === 1 ? footing.v : footing.v + 1,
      dir,
      d: dir === 1 ? footing.d : footing.length - footing.d,
      avoid: 0,
      v: 0,
    });
    rider.next = rider.came = undefined;
    // Nobody saw them turn while they rode, so their company keeps its places beside them.
    rider.momentFacing = rider.bend = rider.turning = rider.roadYaw = undefined;
    rider.hx = (footing.x - door.x) / d;
    rider.hy = (footing.y - door.y) / d;
    if (!this.canIdle(rider) || (guard && !guard(rider, snapshotMover(rider)))) {
      restoreMover(rider, aboard);
      return;
    }
    const home = { x: footing.x, y: footing.y };
    Object.assign(visit, { site: service.site, home, trail: [home], blocked: 0 });
    delete visit.progress;
    delete visit.retryAt;
    this.hailing.riders.delete(rider);
    this.hailing.stopped(m);
    service.rider = undefined;
    this.returning(rider, visit);
    this.relocated(rider);
  }

  /** Whether someone, and whoever is with them, can walk straight there. */
  canCross(m: Mover, to: WalkPoint): boolean {
    return this.graph.clear(m, to) && this.wideEnough(m, [m, to]);
  }

  /** Someone set down off the walks goes back to one from there, like a passenger let out. */
  setDown(m: Mover, { x, y }: WalkPoint) {
    const home = { x, y };
    // No road runs along this curb: it only stands for where they are coming from.
    const road = { road: 0, direction: 1, roadWidth: 0, roadGap: 0, along: 0 } as const;
    this.visits.set(m, {
      site: curbSite({ ...home, hx: 1, hy: 0, ...road }, 0),
      state: 'return',
      path: [{ x: m.x, y: m.y }, home],
      trail: [home],
      next: 1,
      seat: 0,
      time: 0,
      sheltering: false,
      blocked: 0,
      home,
    });
  }

  speed(m: Mover, dt: number): number {
    const service = this.services.get(m);
    if (!service) return m.speed;
    if (!service.arriving) return 0;
    return Math.min(m.speed, Math.max(0, ahead(service.site, m)) / Math.max(dt, 0.001));
  }

  held(m: Mover): boolean {
    return this.services.has(m) && !this.services.get(m)!.arriving;
  }
  limit(m: Mover, dt: number, brake: number, out: MotionLimit): void {
    const service = this.services.get(m);
    if (!service) return;
    const distance = service.arriving ? Math.max(0, ahead(service.site, m)) : 0;
    out.target = Math.min(out.target, stopBefore(distance, 0, brake, 0, brake * dt * dt));
    out.cap = Math.min(out.cap, distance / Math.max(dt, 0.001));
  }
  walkable(from: WalkPoint, to: WalkPoint): boolean {
    return this.graph.clear(from, to);
  }
  offset(m: Mover, normal: number, curb: number, pose = m): number {
    return this.offsetAt(m, pose, normal, curb);
  }
  private curbMove(m: Mover): Pick<Service, 'site' | 'from'> | undefined {
    return this.services.get(m) ?? this.pullingOut.get(m);
  }
  curbSite(m: Mover): WalkPoint | undefined {
    return this.curbMove(m)?.site;
  }
  /** Evaluate a future pose without substituting a copy for the service owner. */
  offsetAt(m: Mover, at: WalkPoint, normal: number, curb: number): number {
    const stop = this.curbMove(m);
    if (!stop) return normal;
    const reach = Math.min(this.curbReach(m), stop.from ?? Infinity);
    const u = Math.max(0, 1 - this.fromStop(at, stop.site) / reach);
    // A smoothstep, so the nose is straight both at the stop and where the move begins.
    return normal + (curb - normal) * u * u * (3 - 2 * u);
  }
  /** Road a curb move takes for this vehicle, m. */
  curbReach(m: Mover): number {
    return Math.max(INTERACTIONS.curbBlend, INTERACTIONS.curbRun * this.curbShift(m));
  }
  /**
   * How much farther off the road than a curb a party waits, m. A company needs more room than one
   * person, and in coarse cells so does anyone: drivers brake for people whose cells reach into
   * their way.
   */
  private standOff(m: Mover): number {
    const reach = Math.max(0, ...(m.group ?? []).map((w) => Math.hypot(w.lateral, w.back)));
    return (
      Math.max(curbClearance(m), reach + this.cell() * Math.SQRT1_2 + HAILING.berth) - HAILING.curb
    );
  }
  /** Metres to a stop, not counting how far it stands off the road. */
  private fromStop(at: WalkPoint, site: WalkPoint & Pick<Site, 'roadGap'>): number {
    return Math.max(0, dist(at, site) / this.perMeter - (site.roadGap ?? 0));
  }
  get hasCurbScenes(): boolean {
    return this.services.size > 0 || this.pullingOut.size > 0;
  }
  merging(m: Mover): boolean {
    const stop = this.curbMove(m);
    return (
      !!stop && this.fromStop(m, stop.site) <= Math.min(this.curbReach(m), stop.from ?? Infinity)
    );
  }
  /** Those who stand at the curb for a ride, unless one is pulling over for them. */
  *atCurb(): Generator<Mover> {
    for (const [m, { state, site }] of this.visits)
      if (state === 'wait' && RIDES.has(site.kind) && !this.bound(site)) yield m;
  }
  hidden(m: Mover): boolean {
    const state = this.visits.get(m)?.state;
    return state === 'aboard' || state === 'inside' || !!this.settling?.has(m);
  }
  /** Whether someone at the curb has an arm out for a ride coming along. */
  waving(m: Mover): boolean {
    const visit = this.visits.get(m);
    return visit?.state === 'wait' && visit.site.wave !== undefined;
  }
  still(m: Mover): boolean {
    const state = this.visits.get(m)?.state;
    return !!state && state !== 'approach' && state !== 'return' && state !== 'board';
  }
}

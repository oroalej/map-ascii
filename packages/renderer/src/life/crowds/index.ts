/**
 * The crowds of a city (SPEC.md §4 "Crowds"), where its pack has them: who goes where together, by
 * the hour, the bells and the trains. Each of them has a file of its own beside this one.
 */
import { tideAt, type RuntimeCrowds, type StallRow } from '@atlas/shared';
import type { LifeViewContext } from '../births';
import type { VisibleAgent } from '../visible-agent';
import type { LngLatBounds } from '../procession';
import { BODY_KIND, type Body, type Point, type PolygonIndex } from '../occupancy';
import type { LifeEnv, Mover } from '../tile/actors';
import { DRIFT, packedStreets } from '../tile/drift';
import type { TileLife } from '../tile/tile-life';
import { VEHICLES } from '../vehicles';
import type { GroundTerrain, WorldGroundGuard } from '../world/shapes';
import { afterMass, Mass } from './mass';
import { fillMarkets, Market } from './market';
import { CrowdNets, View, type CrowdNet } from './net';
import { Tide } from './tide';
import { TrainCrowds } from './trains';
import {
  CrowdWalkers,
  soaks,
  stands,
  WALKERS,
  type CrowdWalker,
  type Driven,
  type Lets,
  type Traffic,
} from './walkers';
import type { CrowdCues, Doing, Shown } from './cues';
import { Turns } from './turns';
import { Waves } from './waves';
import { YARD_LABELS, Yards } from './yards';
import { figureOf, type Figure } from './afoot';
import type { CabTraffic } from './cabs';
import { coversBy, type Aside } from './covers';
import { LetOut, type LetOutKind, type LettingOut } from './let-out';
import { Lines, WAITS } from './lines';
import type { Trail } from './trails';
import { seedOf, type Rides } from '../rides';
import { clamp } from '../../math';
import type { Activity } from '../config';
import type { SignalOffsets } from '../signals';
import type { RunningTrain } from '../train-motion';
import type { Plan } from './streets';
import { EXTENT, lngLatToTile } from '../../raster/tile-space';

export const CROWDS = {
  /** At most so many of them are drawn at once, groups counted as one. */
  most: 420,
  /** Farther than this outside the view, m, they are let go of. */
  forgets: 260,
  /** Whoever wants to cross looks out for what is no farther than this, m. */
  traffic: 45,
  /** The hour jumped by more than so many min: it is another moment, not the next one. */
  jump: 3,
  /** For so many ways a step the trees along them are looked for, as soon as it rains. */
  drier: 2,
  /**
   * After that they fill the streets at once, for so long, s, as it takes some steps to find ways
   * for them; and again for streets that are loaded no later than so.
   */
  settles: 1.2,
  loads: 6,
} as const;

export type CrowdWorld = {
  /** The colors of tricycles, and pedicabs, by area. */
  readonly rides?: Rides | undefined;
  readonly tiles: ReadonlyMap<string, TileLife>;
  readonly groundTerrain?: GroundTerrain | undefined;
  readonly viewContext?: LifeViewContext | undefined;
  /** Tiles of two zooms lie over each other for a moment. */
  readonly mixedZoom: boolean;
  readonly clock: number;
  readonly signalOffsets: SignalOffsets | undefined;
  readonly lastLevels?: Activity | undefined;
  /** The share of the crowd that is drawn at this quality. */
  readonly lastCrowd: number;
  /** The streets that are lined with stalls. */
  readonly stallRows: readonly StallRow[];
  /** The streets that an event has for itself, in the frame of `groundTerrain`. */
  trafficClosure(): PolygonIndex | undefined;
  readonly tracks: { trains(): readonly RunningTrain[] };
};

export class Crowds {
  private readonly nets = new CrowdNets();
  private readonly walkers = new CrowdWalkers();
  private readonly tide = new Tide(this.walkers);
  private readonly mass = new Mass(this.walkers);
  private readonly out = new LetOut(this.walkers);
  private readonly lines: Lines;
  private readonly yards: Yards;
  private readonly trains: TrainCrowds;
  private readonly waves: Waves;
  private readonly turns: Turns;
  private readonly market: Market;
  private net?: CrowdNet | undefined;
  /** The sheds and trees by each way that somebody took in the rain. */
  private dry = new WeakMap<Trail, Aside[]>();
  private minutes?: number | undefined;
  private rain = 0;
  /** Seconds since it was last looked where the traffic stands. */
  private looked = 0;
  /** What keeps bodies apart in this step. */
  private guard?: WorldGroundGuard | undefined;
  /** What they say, from where bubbles are. */
  cues?: CrowdCues | undefined;
  /** Where the view was when they were last put all over it, and how long ago that is, s. */
  private from?: Point | undefined;
  private age = 0;
  private fresh = 0;

  constructor(
    private readonly config: RuntimeCrowds,
    private readonly world: CrowdWorld,
    traffic: CabTraffic,
  ) {
    const tiles = () => world.tiles.values();
    const guarded: CabTraffic = {
      ...traffic,
      handBack: (life, m, line, dir, at, v) =>
        traffic.handBack(life, m, line, dir, at, v, this.guard),
    };
    this.yards = new Yards(config.terminals ?? [], tiles, guarded, this.walkers);
    this.lines = new Lines(config.lines, tiles, guarded, world.rides?.config.pedicabs?.areas, {
      all: config.stands ?? [],
      walkers: this.walkers,
      yards: this.yards,
    });
    this.trains = new TrainCrowds(this.walkers, this.lines, tiles, () => world.tracks.trains());
    this.waves = new Waves(tiles);
    this.turns = new Turns(tiles);
    this.market = new Market(tiles, () => world.stallRows);
  }

  private empty() {
    const { walkers, tide, mass, out, lines, yards, trains, waves, market } = this;
    for (const part of [walkers, tide, mass, out, lines, yards, trains, waves, market])
      part.clear();
  }
  clear() {
    this.empty();
    this.cues?.clear();
    this.net = undefined;
    this.minutes = undefined;
    this.from = undefined;
  }

  /** Has everyone come out of a school or a church; `undefined` where nobody would be seen doing so. */
  letOut(kind: LetOutKind, at: readonly [number, number]): (() => LettingOut) | undefined {
    return this.net && this.out.call(kind, onPlan(this.net.plan, at));
  }
  /** The schools that have just been let out, the first of them first, by their gates, [lng, lat], and how long ago, s. */
  get freed(): { id: number; at: [number, number]; age: number }[] {
    const { net, out } = this;
    if (!net) return [];
    return out.on.flatMap(({ id, kind, gate, age }) =>
      kind === 'school' && gate ? [{ id, at: net.plan.lngLat(gate), age }] : [],
    );
  }
  /** Where that is, [lng, lat]. */
  placeOf(at: Point): [number, number] | undefined {
    return this.net?.plan.lngLat(at);
  }

  /** `near`: people are to be seen at this zoom. */
  step(
    dt: number,
    env: Pick<LifeEnv, 'today' | 'minutes' | 'date' | 'rain'>,
    guard: WorldGroundGuard,
    near: boolean,
  ) {
    const { today, minutes, date, rain } = env;
    const { viewContext, tiles } = this.world;
    // Only in today's city: nobody knows how full the streets were in another year.
    const now =
      today === undefined || minutes === undefined || !date
        ? undefined
        : { minutes, weekday: date.weekday };
    const level = now ? tideAt(this.config.tide, now) : 0;
    // In steps, as whatever goes by it is found again each time.
    const drift = Math.round(level / DRIFT.step) * DRIFT.step;
    this.looked += dt;
    const looks = this.looked >= DRIFT.looks;
    if (looks) this.looked = 0;
    for (const life of tiles.values()) {
      life.drift = drift;
      if (!drift && !life.marketLines.size) life.packed = undefined;
      else if (looks) life.packed = packedStreets(life, life.packed);
    }
    const busy = clamp(this.world.lastLevels?.person ?? 1);
    fillMarkets(tiles.values(), { ...(now ?? { minutes: 0 }), rain }, !!now);
    if (!near || !viewContext || !now) {
      if (this.net) this.clear();
      return;
    }
    const net = this.world.mixedZoom ? this.net : this.nets.now(tiles, this.world.groundTerrain);
    if (!net) return;
    const view = new View(net.plan, viewContext.bounds, this.closed(net));
    const leapt = !this.from || !view.near(this.from, CROWDS.forgets);
    const jumped = leapt || apart(now.minutes, this.minutes ?? 0) > CROWDS.jump;
    this.age = jumped ? 0 : this.age + dt;
    // Nobody has seen these streets yet, or some of them have only just been loaded.
    const { settles, loads } = CROWDS;
    if (jumped) this.fresh = settles;
    else if (this.net !== net && this.age < loads) this.fresh = Math.max(this.fresh, settles / 2);
    else this.fresh -= dt;
    const fresh = this.fresh > 0;
    if (jumped || view.near(this.from!)) this.from = view.middle;
    Object.assign(this, { net, minutes, rain, guard });
    if (jumped) this.empty();
    const traffic = this.traffic(net),
      { classes } = this.config;
    const school = classes !== undefined && now.minutes < classes;
    this.tide.step(dt, { level, school, busy }, net, view, fresh);
    this.mass.step(dt, afterMass(this.config.mass, now), net, view, fresh);
    this.out.step(dt, net, view);
    this.yards.step(dt, { minutes: now.minutes, rush: Math.abs(level), rain }, net, view, traffic);
    this.lines.step(dt, { minutes: now.minutes, rush: Math.abs(level), rain }, net, view, traffic);
    this.trains.step(dt, busy, net, view, fresh);
    const { clock, signalOffsets: offsets } = this.world;
    const lights = { clock, offsets };
    this.waves.step(dt, busy, lights, net, view, traffic, fresh);
    this.market.step(dt, { ...now, rain }, net, view, traffic);
    let more: number = CROWDS.drier;
    const dryBy = (trail: Trail) => {
      let dry = this.dry.get(trail);
      if (!dry && more-- > 0) this.dry.set(trail, (dry = coversBy(trail, net.covers, net.ground)));
      return dry;
    };
    const lets: Lets = (crossing, middle) => this.turns.lets(crossing, middle, net.plan, lights);
    this.walkers.step(dt, rain, traffic, lets, dryBy);
    this.walkers.keep((one) => view.near(one, CROWDS.forgets));
  }

  /** Whether a place is in a street that an event has for itself just now. */
  private closed({ plan }: CrowdNet): ((at: Point) => boolean) | undefined {
    const closure = this.world.trafficClosure(),
      ref = this.world.groundTerrain?.ref;
    if (!closure || !ref) return;
    return (at) => {
      const { x, y } = plan.into(ref.tile, at);
      const body = { x: x / ref.perMeter, y: y / ref.perMeter, hx: 1, hy: 0, length: 1, width: 1 };
      return closure.hits([body]);
    };
  }

  /** What is seen to drive near a place, each looked up once a step at most. */
  private traffic({ plan }: CrowdNet): Traffic {
    const seen = new Map<Mover, Driven>(),
      { lastLevels, lastCrowd } = this.world;
    return (at) => {
      const near: Driven[] = [];
      for (const life of this.world.tiles.values()) {
        const p = plan.into(life.tile, at),
          reach = CROWDS.traffic * life.perMeter;
        if (p.x < -reach || p.y < -reach || p.x > EXTENT + reach || p.y > EXTENT + reach) continue;
        for (const m of life.movers) {
          if (!m.vehicle || Math.abs(m.x - p.x) > reach || Math.abs(m.y - p.y) > reach) continue;
          if (!life.visibleMover(m, lastLevels, lastCrowd)) continue;
          let one = seen.get(m);
          if (!one) seen.set(m, (one = driven(plan, life, m)));
          near.push(one);
        }
      }
      return near;
    };
  }

  /** Those that are seen out in the street, for the drivers: in meters of a tile. */
  *inStreet(ref: Pick<TileLife, 'tile' | 'perMeter'>): Generator<[object, Body]> {
    const { net } = this,
      { lastCrowd } = this.world;
    if (!net) return;
    const body = (one: Point & { hx: number; hy: number }, length: number, width: number): Body => {
      const { x, y } = net.plan.into(ref.tile, one);
      return {
        ...{ x: x / ref.perMeter, y: y / ref.perMeter, hx: one.hx, hy: one.hy },
        ...{ length, width, kind: BODY_KIND.human },
      };
    };
    for (const one of this.walkers.all)
      if (one.crossing && one.phase === 'way' && one.rank < lastCrowd)
        yield [one, body(one, 0.6, 0.6)];
    for (const [one] of this.waves.people())
      if (one.inStreet && one.rank < lastCrowd) yield [one, body(one, 0.6, 0.6)];
    // Whoever turns out of the line or into it is given way like somebody on foot.
    for (const { cab, craft, moves } of this.lines.vehicles())
      if (moves) yield [cab, body(cab, VEHICLES[craft].length, VEHICLES[craft].width)];
    for (const { ride, moves } of this.yards.vehicles()) {
      const { length, width } = VEHICLES[ride.craft];
      if (moves) yield [ride, body(ride, length, width)];
    }
  }

  /** Everyone on foot, whether they stand, and what they are at. */
  private *people(): Generator<readonly [Figure, boolean, Doing?]> {
    for (const part of [this.trains, this.lines, this.yards, this.waves])
      for (const [one, doing] of part.people()) yield [one, !one.path.length, doing];
    yield* this.market.people();
    const wet = this.rain >= WALKERS.rain;
    for (const one of this.walkers.all) yield [one, stands(one), doingOf(one, wet)];
  }

  /** The vehicles in line that are in view. */
  cabs(bounds: LngLatBounds | undefined): Shown[] {
    const { net } = this;
    if (!net) return [];
    const { plan } = net,
      view = bounds && new View(plan, bounds);
    const shown: Shown[] = [];
    const seen = ({ x, y, hx, hy, mover }: Cabbed, moves: boolean, fieldLabel: string) => {
      const [lng, lat] = plan.lngLat({ x, y });
      const agent: VisibleAgent = {
        ...{ kind: 'vehicle', vehicle: mover.vehicle!, paint: mover.paint, flap: 0, lng, lat },
        ahead: plan.lngLat({ x: x + hx, y: y + hy }),
        side: plan.lngLat({ x: x - hy, y: y + hx }),
        ...(!moves && { parked: true }),
        fieldLabel,
      };
      return agent;
    };
    for (const { ride, moves, calls } of this.yards.vehicles()) {
      if (view && !view.near(ride, 5)) continue;
      const agent = seen(ride, moves, YARD_LABELS[ride.craft]);
      shown.push({
        ...{ owner: ride.mover, agent, doing: calls ? 'cab' : undefined, bound: ride.bound },
      });
    }
    for (const { cab, craft, moves, calls, bound } of this.lines.vehicles()) {
      if (view && !view.near(cab, 5)) continue;
      const { mover } = cab,
        agent = seen(cab, moves, WAITS[craft]);
      this.world.rides?.dress(mover, agent, seedOf(mover));
      if (craft === 'pedicab') agent.fieldLabel = `${agent.craftName} ${WAITS[craft]}`;
      shown.push({ owner: mover, agent, doing: calls ? 'cab' : undefined, bound });
    }
    return shown;
  }
  /**
   * Whoever is in view on foot, as many of them as are shown at this quality. With no `room` for all
   * of them the same ones stay away for as long as that lasts.
   */
  onFoot(bounds: LngLatBounds | undefined, crowd: number, room = Infinity): Shown[] {
    const { net, rain } = this;
    if (!net || room <= 0) return [];
    const { plan } = net,
      view = bounds && new View(plan, bounds);
    let seen = [...this.people()].filter(
      ([one]) => one.rank < crowd && (!view || view.near(one, 2)),
    );
    const most = Math.min(room, CROWDS.most);
    if (seen.length > most) seen = seen.sort(([a], [b]) => a.rank - b.rank).slice(0, most);
    return seen.map(([one, still, doing]) => ({
      ...{ owner: one, agent: figureOf(one, still, plan, rain), doing },
    }));
  }
}

const WORLD = { z: 0, x: 0, y: 0 };
const onPlan = (plan: Plan, [lng, lat]: readonly [number, number]) =>
  plan.from(WORLD, lngLatToTile(WORLD, lng, lat));
type Cabbed = Point & { hx: number; hy: number; mover: Mover };

/** How far two hours are apart, min, round the clock. */
function apart(a: number, b: number) {
  const far = Math.abs(a - b);
  return Math.min(far, 24 * 60 - far);
}

/** What somebody on their way is at. */
function doingOf(one: CrowdWalker, wet: boolean): Doing | undefined {
  if (one.phase === 'stands') return 'cover';
  if (wet && soaks(one)) return 'soaked';
  const { scene } = one;
  // On the way to a line nobody is in it yet.
  return scene === 'train'
    ? 'arrives'
    : scene === 'crossing' || scene === 'line'
      ? undefined
      : scene;
}

function driven(plan: Plan, life: TileLife, m: Mover): Driven {
  const { x, y, hx, hy } = life.pose(m),
    { length, width } = VEHICLES[m.vehicle!];
  return {
    ...plan.from(life.tile, { x, y }),
    ...{ hx, hy, length, width, v: Math.abs(m.v ?? m.speed) / life.perMeter },
  };
}

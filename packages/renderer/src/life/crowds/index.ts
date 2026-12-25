/**
 * The crowds of a city (SPEC.md §4 "Crowds"), where its pack has them: who goes where together, by
 * the hour, the bells and the trains. Each of them has a file of its own beside this one.
 */
import { tideAt, type RuntimeCrowds } from '@atlas/shared';
import type { LifeViewContext } from '../births';
import type { VisibleAgent } from '../visible-agent';
import type { LngLatBounds } from '../procession';
import { BODY_KIND, type Body, type Point } from '../occupancy';
import type { LifeEnv, Mover } from '../tile/actors';
import { DRIFT } from '../tile/drift';
import type { TileLife } from '../tile/tile-life';
import { VEHICLES } from '../vehicles';
import type { GroundTerrain, WorldGroundGuard } from '../world/shapes';
import { afterMass, Mass } from './mass';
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
  type Traffic,
} from './walkers';
import type { CrowdCues, Doing, Shown } from './cues';
import { Waves } from './waves';
import { figureOf, type Figure } from './afoot';
import type { CabTraffic } from './cabs';
import { coversBy, type Aside } from './covers';
import { Lines, WAITS } from './lines';
import type { Trail } from './trails';
import { clamp } from '../../math';
import type { Activity } from '../config';
import type { SignalOffsets } from '../signals';
import type { RunningTrain } from '../train-motion';
import type { Plan } from './streets';
import { EXTENT } from '../../raster/tile-space';

export const CROWDS = {
  /** At most so many of them are drawn at once, groups counted as one. */
  most: 420,
  /** Farther than this outside the view, m, they are let go of. */
  forgets: 260,
  /** Whoever wants to cross looks out for what is no farther than this, m. */
  traffic: 45,
  /** The hour jumped by more than so many min: it is another moment, not the next one. */
  jump: 3,
  /**
   * After that they fill the streets at once, for so long, s, as it takes some steps to find ways
   * for them; and again for streets that are loaded no later than so.
   */
  settles: 1.2,
  loads: 6,
} as const;

export type CrowdWorld = {
  readonly tiles: ReadonlyMap<string, TileLife>;
  readonly groundTerrain?: GroundTerrain | undefined;
  readonly viewContext?: LifeViewContext | undefined;
  /** Tiles of two zooms lie over each other for a moment. */
  readonly mixedZoom: boolean;
  readonly clock: number;
  readonly signalOffsets: SignalOffsets | undefined;
  readonly lastLevels?: Activity | undefined;
  readonly tracks: { trains(): readonly RunningTrain[] };
};

export class Crowds {
  private readonly nets = new CrowdNets();
  private readonly walkers = new CrowdWalkers();
  private readonly tide = new Tide(this.walkers);
  private readonly mass = new Mass(this.walkers);
  private readonly lines: Lines;
  private readonly trains: TrainCrowds;
  private readonly waves: Waves;
  private net?: CrowdNet | undefined;
  /** The sheds and trees by each way that somebody took in the rain. */
  private dry = new WeakMap<Trail, Aside[]>();
  private minutes?: number | undefined;
  private rain = 0;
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
    this.lines = new Lines(config.lines, tiles, {
      ...traffic,
      handBack: (life, m, line, dir, at, v) =>
        traffic.handBack(life, m, line, dir, at, v, this.guard),
    });
    this.trains = new TrainCrowds(this.walkers, this.lines, tiles, () => world.tracks.trains());
    this.waves = new Waves(tiles);
  }

  private empty() {
    for (const part of [this.walkers, this.tide, this.mass, this.lines, this.trains, this.waves])
      part.clear();
  }
  clear() {
    this.empty();
    this.cues?.clear();
    this.net = undefined;
    this.minutes = undefined;
    this.from = undefined;
  }

  /** `near`: people are to be seen at this zoom. */
  step(
    dt: number,
    env: Pick<LifeEnv, 'minutes' | 'date' | 'rain'>,
    guard: WorldGroundGuard,
    near: boolean,
  ) {
    const { minutes, date, rain } = env;
    const { viewContext, tiles } = this.world;
    const now = minutes === undefined || !date ? undefined : { minutes, weekday: date.weekday };
    const level = now ? tideAt(this.config.tide, now) : 0;
    // In steps, as whatever goes by it is found again each time.
    const drift = Math.round(level / DRIFT.step) * DRIFT.step;
    for (const life of tiles.values()) life.drift = drift;
    if (!near || !viewContext || !now) {
      if (this.net) this.clear();
      return;
    }
    const net = this.world.mixedZoom ? this.net : this.nets.now(tiles, this.world.groundTerrain);
    if (!net) return;
    const view = new View(net.plan, viewContext.bounds);
    const leapt = !this.from || !view.near(this.from, CROWDS.forgets);
    const jumped = leapt || Math.abs(now.minutes - (this.minutes ?? 0)) > CROWDS.jump;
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
      busy = clamp(this.world.lastLevels?.person ?? 1),
      { classes } = this.config;
    const school = classes !== undefined && now.minutes < classes;
    this.tide.step(dt, { level, school, busy }, net, view, fresh);
    this.mass.step(dt, afterMass(this.config.mass, now), net, view, fresh);
    this.lines.step(dt, { minutes: now.minutes, rush: Math.abs(level), rain }, net, view, traffic);
    this.trains.step(dt, busy, net, view, fresh);
    const { clock, signalOffsets: offsets } = this.world;
    this.waves.step(dt, busy, { clock, offsets }, net, view, traffic, fresh);
    this.walkers.step(dt, rain, traffic, (trail) => {
      let dry = this.dry.get(trail);
      if (!dry) this.dry.set(trail, (dry = coversBy(trail, net.covers, net.ground)));
      return dry;
    });
    this.walkers.keep((one) => view.near(one, CROWDS.forgets));
  }

  /** What drives near a place, each looked up once a step at most. */
  private traffic({ plan }: CrowdNet): Traffic {
    const seen = new Map<Mover, Driven>();
    return (at) => {
      const near: Driven[] = [];
      for (const life of this.world.tiles.values()) {
        const p = plan.into(life.tile, at),
          reach = CROWDS.traffic * life.perMeter;
        if (p.x < -reach || p.y < -reach || p.x > EXTENT + reach || p.y > EXTENT + reach) continue;
        for (const m of life.movers) {
          if (!m.vehicle || Math.abs(m.x - p.x) > reach || Math.abs(m.y - p.y) > reach) continue;
          let one = seen.get(m);
          if (!one) seen.set(m, (one = driven(plan, life, m)));
          near.push(one);
        }
      }
      return near;
    };
  }

  /** Those out in the street, for the drivers: in meters of a tile. */
  *inStreet(ref: Pick<TileLife, 'tile' | 'perMeter'>): Generator<[object, Body]> {
    const { net } = this;
    if (!net) return;
    const body = (one: Point & { hx: number; hy: number }, length: number, width: number): Body => {
      const { x, y } = net.plan.into(ref.tile, one);
      return {
        ...{ x: x / ref.perMeter, y: y / ref.perMeter, hx: one.hx, hy: one.hy },
        ...{ length, width, kind: BODY_KIND.human },
      };
    };
    for (const one of this.walkers.all)
      if (one.crossing && one.phase === 'way') yield [one, body(one, 0.6, 0.6)];
    for (const [one] of this.waves.people()) if (one.inStreet) yield [one, body(one, 0.6, 0.6)];
    // Whoever turns out of the line or into it is given way like somebody on foot.
    for (const { cab, craft, moves } of this.lines.vehicles())
      if (moves) yield [cab, body(cab, VEHICLES[craft].length, VEHICLES[craft].width)];
  }

  /** Everyone on foot, whether they stand, and what they are at. */
  private *people(): Generator<readonly [Figure, boolean, Doing?]> {
    for (const part of [this.trains, this.lines, this.waves])
      for (const [one, doing] of part.people()) yield [one, !one.path.length, doing];
    const wet = this.rain >= WALKERS.rain;
    for (const one of this.walkers.all) yield [one, stands(one), doingOf(one, wet)];
  }

  /** Whoever is in view, as many of them as are shown at this quality. */
  show(bounds: LngLatBounds | undefined, crowd: number): Shown[] {
    const { net, rain } = this;
    if (!net) return [];
    const { plan } = net,
      view = bounds && new View(plan, bounds);
    const shown: Shown[] = [];
    for (const { cab, craft, moves, calls } of this.lines.vehicles()) {
      if (view && !view.near(cab, 5)) continue;
      const { x, y, hx, hy, mover } = cab,
        [lng, lat] = plan.lngLat(cab);
      const agent: VisibleAgent = {
        ...{ kind: 'vehicle', vehicle: craft, paint: mover.paint, flap: 0, lng, lat },
        ahead: plan.lngLat({ x: x + hx, y: y + hy }),
        side: plan.lngLat({ x: x - hy, y: y + hx }),
        ...(!moves && { parked: true }),
        fieldLabel: WAITS[craft],
      };
      shown.push({ owner: mover, agent, doing: calls ? 'cab' : undefined });
    }
    for (const [one, still, doing] of this.people()) {
      if (shown.length >= CROWDS.most) break;
      if (one.rank >= crowd || (view && !view.near(one, 2))) continue;
      shown.push({ owner: one, agent: figureOf(one, still, plan, rain), doing });
    }
    return shown;
  }
}

/** What somebody on their way is at. */
function doingOf(one: CrowdWalker, wet: boolean): Doing | undefined {
  if (one.phase === 'stands') return 'cover';
  if (wet && soaks(one)) return 'soaked';
  const { scene } = one;
  return scene === 'train' ? 'arrives' : scene === 'crossing' ? undefined : scene;
}

function driven(plan: Plan, life: TileLife, m: Mover): Driven {
  const { x, y, hx, hy } = life.pose(m),
    { length, width } = VEHICLES[m.vehicle!];
  return {
    ...plan.from(life.tile, { x, y }),
    ...{ hx, hy, length, width, v: Math.abs(m.v ?? m.speed) / life.perMeter },
  };
}

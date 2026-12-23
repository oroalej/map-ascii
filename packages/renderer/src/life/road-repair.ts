/**
 * Road repairs (SPEC.md §4 "Street works"): a small crew digs up one lane of a street for a day,
 * fills it, presses it down and moves on, while a flagger at each end lets the two ways take turns.
 * Where they are is decided in road-repair-sites.ts, and how far they are by the hour alone; how
 * traffic gets round them is up to life/narrows.ts. Nobody here is a mover: they are only drawn, and
 * always inside what is fenced off, so no driver brakes for them.
 */
import {
  MERCATOR_METERS,
  TILE_EXTENT,
  tileToLngLat,
  type ProcessionRoute,
  type RuntimeStreetWorks,
} from '@atlas/shared';
import { viewRect, type LifeViewContext } from './births';
import { complete } from './cooperate';
import { NARROWS, type Narrow, type Narrows, type NarrowState } from './narrows';
import { walkFlap, type PersonLook } from './people';
import type { LngLatBounds } from './procession';
import { drawSeedOf, sample } from './random';
import {
  digsOn,
  lookAround,
  narrowOf,
  REPAIR_SITES,
  repairSite,
  type KeptClear,
  type RepairSite,
} from './road-repair-sites';
import type { LifeEnv, TileLife, VisibleAgent } from './simulate';
import type { StreetWork, WorksThing } from './street-works';
import { Paint, VEHICLES } from './vehicles';

export const REPAIR = {
  /**
   * What they do through their working hours, by when each part begins, 0-1. They cut the street
   * open, dig, fill it with gravel, roll it flat (with the new surface on from `surface` on), and
   * let the traffic through again.
   */
  stages: { cut: 0, dig: 0.16, fill: 0.56, roll: 0.76, open: 0.96 },
  /** When the gravel comes, and when the new surface is on. */
  gravel: 0.5,
  surface: 0.84,
  /** How long a new patch can be told from the rest of the street, h: two more days. */
  patch: 56,
  /** From where on it rains too hard to dig, 0-1. */
  rain: 0.5,
  /** Below this zoom only what is dug up shows. */
  near: 17.5,
  /** And below this nothing does, as with everything as small as a person. */
  shown: 16.5,
  /** Who is in view though the middle of it isn't, m. */
  margin: 15,
  /** How long two of them keep at what they do before they swap, and how often one leans, s. */
  shift: 22,
  leans: 0.5,
  /** In so many tiles a step the crew is there at once, if nobody has seen their streets yet. */
  fresh: 2,
  /** How long the jackhammer stays at one place, and the flaggers in one, s. */
  drills: 5,
  stands: 9,
  /** m/s, and how close is there, m. */
  walk: 1.1,
  there: 0.05,
  stride: 0.7,
  /** The roller, m/s: at full speed, and how it slows down for each turn. */
  rolls: 0.7,
  creeps: 0.12,
} as const;

/** What stands or lies where, m from either end of what is fenced off, and from its sides. */
const PLACE = {
  /** The cones: the slant at both ends, how far apart they are beside it, and how big. */
  slant: 1.2,
  cones: 3.6,
  cone: 0.4,
  flagger: 1.75,
  soil: 3.9,
  soilLength: 1.8,
  pit: 5,
  /** From the far end of the pit: the gravel, and the roller while it isn't needed. */
  gravel: 0.8,
  gravelLength: 1.2,
  roller: 1.5 + VEHICLES.roller.length / 2,
  /** Between the cones and the pit, and between the pit and the curb. */
  beside: 0.45,
  curb: 0.1,
} as const;

export const REPAIR_LABELS = {
  worker: 'Road worker (simulated)',
  flagger: 'Flagger (simulated)',
  pit: 'Road repair (simulated)',
  soil: 'Dug-up soil (simulated)',
  gravel: 'Gravel (simulated)',
  cone: 'Traffic cone (simulated)',
  patch: 'Repaired road (simulated)',
} as const;

export type RepairStage = keyof typeof REPAIR.stages;
/** How far they are at an hour (0-24), if they are at work: in which part, and what there is of it. */
export function repairAt(hour: number, { from, to }: { from: number; to: number }) {
  const done = (hour - from) / (to - from);
  if (done < 0 || done >= 1) return;
  const { dig, fill, roll, open } = REPAIR.stages;
  const stage: RepairStage =
    done < dig ? 'cut' : done < fill ? 'dig' : done < roll ? 'fill' : done < open ? 'roll' : 'open';
  const from0 = (start: number, end: number) =>
    Math.min(1, Math.max(0, (done - start) / (end - start)));
  const filled = from0(fill, roll);
  return {
    stage,
    /** 0-1 each: how deep the pit is, and how much is left of the two heaps. */
    pit: (0.25 * from0(0, dig) + 0.75 * from0(dig, fill)) * (1 - 0.9 * filled),
    soil: (0.2 * from0(0, dig) + 0.8 * from0(dig, fill)) * (1 - filled),
    gravel: from0(REPAIR.gravel, fill) * (1 - filled),
    /** The new surface is on. */
    surfaced: done >= REPAIR.surface,
  };
}
type Progress = NonNullable<ReturnType<typeof repairAt>>;
/** All done, and only waiting for the last cars to be round them. */
const DONE: Progress = { stage: 'open', pit: 0, soil: 0, gravel: 0, surfaced: true };

/** A place inside what is fenced off: m along the street from its middle, and right of the center line. */
type Spot = readonly [along: number, across: number];
const AHEAD: Spot = [1, 0];
const BACK: Spot = [-1, 0];
/** What someone does, where, and what they face there: along the street and across it. */
type Task = { at: Spot; faces: Spot; work?: StreetWork };
type Hand = { at: Spot; walked: number; task: Task; way?: Spot };

/** Who does which of three jobs: from each to the next two of them swap. */
const TURNS = [
  [0, 1, 2],
  [1, 0, 2],
  [1, 2, 0],
  [2, 1, 0],
  [2, 0, 1],
  [0, 2, 1],
] as const;

/** The crew at one site, and where everything there is. */
class Crew {
  private readonly end: number;
  private readonly curb: number;
  private readonly pit: { from: number; to: number; middle: number; lane: number; width: number };
  private readonly hands: Hand[] = [];
  private readonly roller: { at: number; lane: number; passes: number; runs: boolean };

  constructor(
    readonly site: RepairSite,
    readonly life: TileLife,
  ) {
    this.end = site.length / 2;
    this.curb = site.width / 2;
    const from = -this.end + PLACE.pit,
      to = from + site.dig;
    const inner = REPAIR_SITES.inner + PLACE.beside,
      outer = this.curb - PLACE.curb;
    this.pit = {
      from,
      to,
      middle: (from + to) / 2,
      lane: (inner + outer) / 2,
      width: outer - inner,
    };
    this.roller = { at: to + PLACE.roller, lane: this.pit.lane, passes: 0, runs: false };
  }

  /** Three jobs at each stage: whoever has each of them changes, what there is to do doesn't. */
  private tasks({ stage }: Progress, time: number, rains: boolean): readonly Task[] {
    const { pit, end, site } = this;
    const turn = Math.floor(time / REPAIR.shift);
    if (rains)
      return [-1.4, 0, 1.4].map((by) => ({
        at: [pit.middle + by, this.curb],
        faces: [0, -1],
      }));
    if (stage === 'roll' || stage === 'open') {
      // Out of the roller's way, where the soil was.
      const at = -end + PLACE.pit - 1.2;
      return [
        { at: [at, pit.lane - 0.7], faces: AHEAD, work: 'rake' },
        { at: [at, pit.lane + 0.7], faces: AHEAD, work: 'lean' },
        { at: [at - 1, pit.lane], faces: AHEAD },
      ];
    }
    const leans = sample(site.seed, turn, 11) < REPAIR.leans;
    const digs: Task[] = [-0.3, 0.05].map((by, i) => ({
      at: [pit.middle + by * site.dig, pit.lane + (i ? 0.3 : -0.3)],
      faces: BACK,
      work: i && (leans || stage === 'cut') ? 'lean' : 'dig',
    }));
    if (stage !== 'cut')
      return [
        ...digs,
        { at: [pit.to - 0.5, pit.lane], faces: stage === 'fill' ? BACK : AHEAD, work: 'rake' },
      ];
    // Along one edge and back along the other.
    const share = (Math.floor(time / REPAIR.drills) % 8) / 8,
      out = share < 0.5;
    const along = pit.from + 0.4 + (site.dig - 0.8) * (out ? 2 * share : 2 - 2 * share);
    const across = pit.lane + ((out ? -1 : 1) * pit.width) / 2;
    return [...digs, { at: [along, across], faces: out ? AHEAD : BACK, work: 'drill' }];
  }

  /** Whether it takes the place of another, or a part of it. */
  over({ site }: Crew) {
    const { x, y } = this.site;
    return Math.hypot(x - site.x, y - site.y) < this.site.length * this.life.perMeter;
  }

  step(dt: number, progress: Progress, time: number, rains: boolean) {
    const tasks = this.tasks(progress, time, rains);
    const jobs = TURNS[Math.floor(time / REPAIR.shift) % TURNS.length]!;
    jobs.forEach((job, i) => {
      const task = tasks[job]!,
        { at } = task,
        hand = (this.hands[i] ??= { at, walked: 0, task });
      hand.task = task;
      const [x, y] = [at[0] - hand.at[0], at[1] - hand.at[1]];
      const far = Math.hypot(x, y);
      if (far <= REPAIR.there) return void delete hand.way;
      const by = Math.min(far, REPAIR.walk * dt);
      hand.way = [x / far, y / far];
      hand.at = [hand.at[0] + hand.way[0] * by, hand.at[1] + hand.way[1] * by];
      hand.walked += by;
    });
    this.roll(dt, progress.stage === 'roll' && !rains);
  }

  /** To and fro over the pit, a little to one side each time; else back to where it stands. */
  private roll(dt: number, rolls: boolean) {
    const { roller, pit } = this;
    const reach = VEHICLES.roller.length / 2 - 0.3;
    const ends = [pit.from + reach, pit.to + reach] as const;
    const goal = rolls ? ends[roller.passes % 2]! : pit.to + PLACE.roller;
    const left = goal - roller.at;
    roller.runs = rolls || Math.abs(left) >= REPAIR.there;
    if (Math.abs(left) < REPAIR.there) {
      if (rolls) roller.passes++;
      return;
    }
    const pace = Math.min(REPAIR.rolls, REPAIR.creeps + Math.abs(left) * 0.7);
    const by = Math.min(Math.abs(left), pace * dt);
    const slack = (pit.width - VEHICLES.roller.width) / 2;
    const lane = pit.lane + (rolls ? slack * Math.sin(roller.passes * 1.3) : 0);
    roller.lane += (lane - roller.lane) * (by / Math.abs(left));
    roller.at += Math.sign(left) * by;
  }

  /** What there is to see of it, from the ground up: people last, if there isn't room for all. */
  *agents(progress: Progress, turn: NarrowState['turn'], time: number, zoom: number) {
    const { site, pit, end, curb, roller } = this;
    if (progress.surfaced) yield this.patch(1);
    else yield this.thing('pit', pit.middle, [site.dig, pit.width], progress.pit);
    if (zoom < REPAIR.near) return;
    const inner = REPAIR_SITES.inner + PLACE.cone / 2,
      outer = curb - PLACE.cone / 2,
      first = end - PLACE.cone / 2;
    const { soil, gravel } = progress;
    if (soil > 0.03) yield this.heap('soil', PLACE.soil - end, PLACE.soilLength, soil);
    if (gravel > 0.03) yield this.heap('gravel', pit.to + PLACE.gravel, PLACE.gravelLength, gravel);
    // A slant at both ends, from the curb out, then a row along the open lane.
    for (const by of [-1, 1])
      for (const share of [0, 0.5, 1])
        yield this.cone([by * (first - PLACE.slant * share), outer + (inner - outer) * share]);
    const side = 2 * (first - PLACE.slant),
      apart = Math.ceil(side / PLACE.cones);
    for (let i = 1; i < apart; i++) yield this.cone([side * (i / apart - 0.5), inner]);
    const driver: VisibleAgent = {
      ...this.at([roller.at, roller.lane], BACK, 1),
      ...{ kind: 'vehicle', vehicle: 'roller', paint: Paint.yellow, flap: 0 },
      // Its engine is off while it only stands there.
      ...(!roller.runs && { parked: true }),
    };
    yield driver;
    for (const by of [-1, 1]) {
      const shuffles = (tag: number) =>
        0.5 * (sample(site.seed, Math.floor(time / REPAIR.stands + by / 4), tag) - 0.5);
      yield this.person(by < 0 ? 2 : 3, REPAIR_LABELS.flagger, Paint.yellow, {
        at: [by * (end - PLACE.flagger) + shuffles(21), pit.lane + shuffles(22)],
        faces: [by, 0],
        // Whoever goes along the street waits at its start, and the others at its end.
        work: turn === -by ? 'go' : 'stop',
      });
    }
    for (const [i, { at, way, walked, task }] of this.hands.entries())
      yield way
        ? this.person(4 + i, REPAIR_LABELS.worker, Paint.orange, { at, faces: way }, walked)
        : this.person(4 + i, REPAIR_LABELS.worker, Paint.orange, { ...task, at });
  }

  patch(amount: number) {
    const { pit, site } = this;
    return this.thing('patch', pit.middle, [site.dig, pit.width], amount);
  }
  /** It grows in all ways with how much there is. */
  private heap(kind: 'soil' | 'gravel', along: number, length: number, amount: number) {
    const size = Math.sqrt(amount);
    return this.thing(kind, along, [length * size, this.pit.width * size], amount);
  }
  /** Where a spot is on the map, with a point 1 m ahead of it and one to its right. */
  private at([along, across]: Spot, [ahead, right]: Spot, ordinal: number) {
    const { site, life } = this;
    const place = (a: number, r: number): [number, number] => {
      const { perMeter: pm } = life;
      return tileToLngLat(life.tile, {
        x: site.x + (a * site.hx - r * site.hy) * pm,
        y: site.y + (a * site.hy + r * site.hx) * pm,
      });
    };
    const [lng, lat] = place(along, across);
    return {
      lng,
      lat,
      ahead: place(along + ahead, across + right),
      side: place(along - right, across + ahead),
      drawSeed: drawSeedOf(site.seed, ordinal),
    };
  }
  private thing(
    kind: Exclude<WorksThing['kind'], 'cone' | 'sack'>,
    along: number,
    [length, width]: Spot,
    amount: number,
  ): VisibleAgent {
    return {
      ...this.at([along, this.pit.lane], AHEAD, { pit: 10, soil: 11, gravel: 12, patch: 13 }[kind]),
      kind: 'person',
      flap: 0,
      prop: 'works',
      works: { kind, length, width, amount },
      fieldLabel: REPAIR_LABELS[kind],
    };
  }
  private cone(at: Spot): VisibleAgent {
    return {
      ...this.at(at, AHEAD, 20 + Math.round((at[0] + this.end) * 10)),
      kind: 'person',
      flap: 0,
      prop: 'works',
      works: { kind: 'cone', length: PLACE.cone, width: PLACE.cone },
      fieldLabel: REPAIR_LABELS.cone,
    };
  }
  private person(
    ordinal: number,
    fieldLabel: string,
    paint: number,
    { at, faces, work }: Task,
    walked?: number,
  ): VisibleAgent {
    const flap = walked === undefined ? 0 : walkFlap(walked, REPAIR.stride);
    const look: PersonLook = { figure: 'adult', paint, lateral: 0, back: 0, flap, kind: 'crew' };
    const { side: _side, ...place } = this.at(at, faces, ordinal);
    return {
      ...{ ...place, kind: 'person', flap, people: [look], fieldLabel, stays: true },
      ...(work && { work }),
    };
  }
}

/** What the crews need of the world (life/simulate.ts `LifeWorld`). */
export type RepairWorld = {
  readonly tiles: ReadonlyMap<string, TileLife>;
  readonly narrows: Pick<Narrows, 'set' | 'get'>;
  readonly eventRoutes: readonly ProcessionRoute[];
  readonly emergencyRouter?: { targets: KeptClear['targets'] } | undefined;
  /** Whether a tile's agents are drawn there, where a finer one covers part of it. */
  owns(life: TileLife, p: { x: number; y: number }): boolean;
};
const keyOf = ({ tile: { x, y } }: TileLife) => `${x}/${y}`;
/** Whether any of a tile is in view. */
function inSight(life: TileLife, view: LifeViewContext | undefined) {
  if (!view) return true;
  const { x0, y0, x1, y1 } = viewRect(life, view, 0),
    size = TILE_EXTENT / life.perMeter;
  return x1 > 0 && y1 > 0 && x0 < size && y0 < size;
}
type Plan = KeptClear & {
  life: TileLife;
  day: number;
  /** Where its crew is today, and where new patches are from the days before, by how long ago, d. */
  crew?: Crew | undefined;
  patches: { crew: Crew; ago: number }[];
};

const OWNER = 'repairs';
export class RoadRepair {
  /** By tile, each of those that decide. */
  private readonly plans = new Map<string, Plan>();
  /** The tile it looks round now. */
  private looking?: { life: TileLife; steps: ReturnType<typeof lookAround> } | undefined;
  /** Whose place is fenced off, or not open again yet, by their site. */
  private readonly crews = new Map<string, Crew>();
  private fenced = '';
  private time = 0;
  private today = 0;
  private hour = 0;
  private progress?: Progress | undefined;

  constructor(
    private readonly config: NonNullable<RuntimeStreetWorks['repairs']>,
    private readonly world: RepairWorld,
  ) {}

  step(
    dt: number,
    { today, minutes, rain }: Pick<LifeEnv, 'today' | 'minutes' | 'rain'>,
    view?: LifeViewContext,
  ) {
    if (today === undefined || minutes === undefined) return this.clear();
    const { world, plans, crews } = this;
    this.time += dt;
    this.today = today;
    this.hour = minutes / 60;
    this.progress = repairAt(this.hour, this.config.hours);
    this.plan(today, view);
    const closed: Narrow[] = [];
    if (this.progress && this.progress.stage !== 'open')
      for (const { crew, life } of plans.values()) {
        if (!crew || !world.owns(life, crew.site)) continue;
        crews.set(crew.site.id, crew);
        closed.push(narrowOf(life, crew.site));
      }
    this.fence(closed);
    const fenced = new Set(closed.map(({ id }) => id));
    for (const [id, crew] of crews)
      // Until the last cars are round it, a place stays as it is.
      if (!fenced.has(id) && !world.narrows.get(id)?.placed) crews.delete(id);
      else crew.step(dt, this.progress ?? DONE, this.time, rain >= REPAIR.rain);
  }

  /**
   * Where the crews are. It looks round a tile at a time, a little each step; but at once in one that
   * comes in where the visitor looks, so that the crew is there before the street is.
   */
  private plan(day: number, view: LifeViewContext | undefined) {
    const { plans, world } = this;
    const { eventRoutes: routes, emergencyRouter } = world;
    const kept = { routes, targets: emergencyRouter?.targets };
    const loaded = new Set<string>();
    const still = (at: KeptClear) => at.routes === routes && at.targets === kept.targets;
    const unplanned: TileLife[] = [];
    for (const life of world.tiles.values()) {
      if (life.tile.z !== REPAIR_SITES.tileZoom) continue;
      const key = keyOf(life),
        plan = plans.get(key);
      loaded.add(key);
      if (plan?.life !== life || plan.day !== day || !still(plan)) unplanned.push(life);
    }
    for (const key of plans.keys()) if (!loaded.has(key)) plans.delete(key);
    // Today's crews before the patches of the days before.
    const digs = (ago: number) => (life: TileLife) =>
      digsOn(life.tile, day - ago, this.config.share);
    const unseen = unplanned.filter((l) => l.elapsed < NARROWS.unseen && inSight(l, view));
    const fresh = [...new Set([0, 1, 2].flatMap((ago) => unseen.filter(digs(ago))))];
    for (const life of fresh.slice(0, REPAIR.fresh)) {
      complete(lookAround(life));
      this.settle(life, day, kept);
    }
    const left = fresh.length ? [] : unplanned;
    if (!this.looking || !left.includes(this.looking.life))
      this.looking = left[0] && { life: left[0], steps: lookAround(left[0]) };
    const { looking } = this;
    if (!looking?.steps.next().done) return;
    this.looking = undefined;
    this.settle(looking.life, day, kept);
  }

  private settle(life: TileLife, day: number, kept: KeptClear) {
    const { plans } = this;
    const key = keyOf(life),
      old = plans.get(key);
    const [crew, ...before] = [0, 1, 2].map((ago) => {
      const site = repairSite(life, day - ago, this.config.share, kept);
      return site && new Crew(site, life);
    });
    const stays = old?.life === life && old.crew?.site.id === crew?.site.id;
    plans.set(key, {
      ...{ ...kept, life, day },
      // Still there: what they are at goes on.
      crew: stays ? old.crew : crew,
      patches: before.flatMap((earlier, i) =>
        // Dug up again so soon, it isn't a patch any more.
        earlier && !(crew && crew.over(earlier)) ? [{ crew: earlier, ago: i + 1 }] : [],
      ),
    });
  }

  private fence(narrows: readonly Narrow[]) {
    const fenced = narrows.map(({ id }) => id).join();
    if (fenced === this.fenced) return;
    this.fenced = fenced;
    this.world.narrows.set(OWNER, narrows);
  }

  show(
    admitted: VisibleAgent[],
    zoom: number,
    bounds: LngLatBounds | undefined,
    maxAgents: number,
  ) {
    const { world, plans, crews, hour, progress } = this;
    if (zoom < REPAIR.shown || (!plans.size && !crews.size)) return;
    const loaded = new Set(world.tiles.values());
    const inView = ({ life, site }: Crew) => {
      if (!loaded.has(life) || !world.owns(life, site)) return false;
      const [lng, lat] = tileToLngLat(life.tile, site),
        [west, south, east, north] = bounds ?? [-180, -90, 180, 90];
      const margin = (REPAIR.margin * 360) / MERCATOR_METERS;
      return (
        lng > west - margin && lng < east + margin && lat > south - margin && lat < north + margin
      );
    };
    const add = (agent: VisibleAgent) => {
      if (admitted.length < maxAgents) admitted.push(agent);
    };
    const patch = (crew: Crew, ago: number) => {
      const left = 1 - Math.max(0, hour + 24 * ago - this.config.hours.to) / REPAIR.patch;
      if (left > 0 && inView(crew)) add(crew.patch(left));
    };
    for (const { crew, patches, day } of plans.values()) {
      // Yesterday's plan still tells where all of them are.
      const since = this.today - day;
      for (const { crew: earlier, ago } of patches) patch(earlier, ago + since);
      const finished = progress ? progress.stage === 'open' : hour >= this.config.hours.to;
      if (crew && (finished || since > 0) && !crews.has(crew.site.id)) patch(crew, since);
    }
    for (const [id, crew] of crews) {
      const state = world.narrows.get(id);
      if (!state?.placed || !inView(crew)) continue;
      for (const agent of crew.agents(progress ?? DONE, state.turn, this.time, zoom)) add(agent);
    }
  }

  clear() {
    this.looking = undefined;
    this.plans.clear();
    this.crews.clear();
    this.fence([]);
  }
}

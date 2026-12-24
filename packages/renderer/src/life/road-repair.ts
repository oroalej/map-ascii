/**
 * Road repairs (SPEC.md §4 "Street works"): a small crew digs up one lane of a street for a day,
 * fills it, presses it down and moves on, while a flagger at each end lets the two ways take turns.
 * Where they are is decided in road-repair-sites.ts, and how far they are by the hour alone; how
 * traffic gets round them is up to life/narrows.ts. Nobody here is a mover: they are only drawn, and
 * always inside what is fenced off, so no driver brakes for them. For a month that is picked they
 * are shown on a day ahead, with new asphalt wherever they have been until then.
 */
import {
  MERCATOR_METERS,
  TILE_EXTENT,
  tileToLngLat,
  type ProcessionRoute,
  type RuntimeStreetWorks,
} from '@atlas/shared';
import { tileInView, type LifeViewContext } from './births';
import { complete } from './cooperate';
import { NARROWS, type Narrow, type Narrows, type NarrowState } from './narrows';
import { walkFlap, type PersonLook } from './people';
import type { LngLatBounds } from './procession';
import { drawSeedOf, sample } from './random';
import {
  digsOn,
  lookAround,
  lookedAround,
  narrowOf,
  REPAIR_SITES,
  repaired,
  repairSite,
  type KeptClear,
  type RepairSite,
  type Section,
} from './road-repair-sites';
import type { TileLife, VisibleAgent } from './simulate';
import type { RepairThing, StreetWork, WorksEnv } from './street-works';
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
  /** How long a new patch can be told from the rest of the street, h: `days` more. */
  patch: 56,
  days: 2,
  /**
   * On a day ahead all that has been repaired since today stays: as dark as new for so many days, a
   * month, so that the last one can be told from those before it, whose patches are this dark, 0-1.
   */
  fresh: REPAIR_SITES.round,
  older: 0.7,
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
  /**
   * In so many tiles a step the crew is there at once, if nobody has seen their streets yet; and how
   * far it looks round the others in a step (`lookAround`), breaths.
   */
  atOnce: 2,
  breaths: 8,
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
/** The middle of the pit, m along the street from the middle of all that is fenced off. */
export const PIT = PLACE.pit - REPAIR_SITES.around / 2;

export const REPAIR_LABELS = {
  worker: 'Road worker (simulated)',
  flagger: 'Flagger (simulated)',
  pit: 'Road repair (simulated)',
  soil: 'Dug-up soil (simulated)',
  gravel: 'Gravel (simulated)',
  cone: 'Traffic cone (simulated)',
  patch: 'Repaired road (simulated)',
  pothole: 'Pothole (simulated)',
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
export type Spot = readonly [along: number, across: number];
const AHEAD: Spot = [1, 0];
const BACK: Spot = [-1, 0];
/** A place in a street that spots are counted from: tile units, and its way. */
type Place = Pick<Section, 'x' | 'y' | 'hx' | 'hy'>;
export const spotIn = ({ x, y, hx, hy }: Place, { perMeter }: TileLife, [along, across]: Spot) => ({
  x: x + (along * hx - across * hy) * perMeter,
  y: y + (along * hy + across * hx) * perMeter,
});
/** Where a spot is on the map, with a point 1 m ahead of it and one to its right. */
export function onMap(life: TileLife, place: Place, [along, across]: Spot, [ahead, right]: Spot) {
  const at = (...spot: Spot): [number, number] =>
    tileToLngLat(life.tile, spotIn(place, life, spot));
  const [lng, lat] = at(along, across);
  return {
    ...{ lng, lat },
    ahead: at(along + ahead, across + right),
    side: at(along - right, across + ahead),
  };
}
/** Which part of its lane is dug up, and covered with new asphalt: the middle, right of the center line, and how wide, m. */
export function laneOf(width: number) {
  const [inner, outer] = [REPAIR_SITES.inner + PLACE.beside, width / 2 - PLACE.curb];
  return { lane: (inner + outer) / 2, width: outer - inner };
}
const thing = (kind: RepairThing, [length, width]: Spot, amount?: number) => ({
  ...{ kind: 'person' as const, flap: 0, prop: 'works' as const },
  fieldLabel: REPAIR_LABELS[kind],
  works: { kind, length, width, ...(amount !== undefined && { amount }) },
});

/** New asphalt over one section, or over all from one to another in a row; and where its middle is. */
function asphaltOver(life: TileLife, first: Section, last = first) {
  const [from, to] = [
    spotIn(first, life, [PIT - first.dig / 2, 0]),
    spotIn(last, life, [PIT + last.dig / 2, 0]),
  ];
  const long = Math.hypot(to.x - from.x, to.y - from.y);
  const at = {
    ...{ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 },
    ...{ hx: (to.x - from.x) / long, hy: (to.y - from.y) / long },
  };
  const { lane, width } = laneOf(first.width);
  const agent = {
    ...{ ...onMap(life, at, [0, lane], AHEAD), drawSeed: drawSeedOf(first.seed, 13) },
    ...thing('patch', [long / life.perMeter, width], 1),
  };
  return { at, agent };
}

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
    const [from, to] = [PIT - site.dig / 2, PIT + site.dig / 2];
    this.pit = { from, to, middle: PIT, ...laneOf(site.width) };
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
    const { site, life, pit, end, curb, roller } = this;
    if (progress.surfaced) yield asphaltOver(life, site.section).agent;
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

  /** It grows in all ways with how much there is. */
  private heap(kind: 'soil' | 'gravel', along: number, length: number, amount: number) {
    const size = Math.sqrt(amount);
    return this.thing(kind, along, [length * size, this.pit.width * size], amount);
  }
  private at(spot: Spot, faces: Spot, ordinal: number) {
    const { site, life } = this;
    return { ...onMap(life, site, spot, faces), drawSeed: drawSeedOf(site.seed, ordinal) };
  }
  private thing(
    kind: 'pit' | 'soil' | 'gravel',
    along: number,
    size: Spot,
    amount: number,
  ): VisibleAgent {
    const ordinal = { pit: 10, soil: 11, gravel: 12 }[kind];
    return { ...this.at([along, this.pit.lane], AHEAD, ordinal), ...thing(kind, size, amount) };
  }
  private cone(at: Spot): VisibleAgent {
    const ordinal = 20 + Math.round((at[0] + this.end) * 10);
    return { ...this.at(at, AHEAD, ordinal), ...thing('cone', [PLACE.cone, PLACE.cone]) };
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
  readonly narrows: Pick<Narrows, 'set' | 'get' | 'drop'>;
  readonly eventRoutes: readonly ProcessionRoute[];
  readonly emergencyRouter?: { targets: KeptClear['targets'] } | undefined;
  /** Whether a tile's agents are drawn there, where a finer one covers part of it. */
  owns(life: TileLife, p: { x: number; y: number }): boolean;
  /** Whether an event closes streets there now. */
  closes(life: TileLife): boolean;
};
const keyOf = ({ tile: { x, y } }: TileLife) => `${x}/${y}`;
/** When a patch was laid: one that fades on which day, and on a day ahead whether in the last month. */
type Laid = number | 'new' | 'old';
type Plan = {
  life: TileLife;
  day: number;
  kept: KeptClear;
  /** Where its crew is on that day. */
  crew?: Crew | undefined;
  /** Its new asphalt, and what that was worked out for. */
  asphalt: { key?: string; patches: ({ laid: Laid } & ReturnType<typeof asphaltOver>)[] };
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
  /** The day that shows, and the city's own: what was done between them stays. */
  private day = 0;
  private since = 0;
  private hour = 0;
  private progress?: Progress | undefined;

  constructor(
    private readonly config: NonNullable<RuntimeStreetWorks['repairs']>,
    private readonly world: RepairWorld,
  ) {}

  step(
    dt: number,
    { today, minutes, rain, since = today, flying = false }: WorksEnv,
    view?: LifeViewContext,
  ) {
    if (today === undefined || since === undefined || minutes === undefined) return this.clear();
    const { world, plans, crews } = this;
    this.time += dt;
    this.day = today;
    this.since = since;
    this.hour = minutes / 60;
    this.progress = repairAt(this.hour, this.config.hours);
    this.plan(view);
    const closed: Narrow[] = [];
    // While the days fly by nobody stays anywhere: only the new asphalt gets longer.
    if (flying) crews.clear();
    else if (this.progress && this.progress.stage !== 'open')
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
   * comes in where the visitor looks, so that the crew is there before the street is. From
   * then on any day is settled in no time, however fast they fly by.
   */
  private plan(view: LifeViewContext | undefined) {
    const { plans, world, day } = this;
    const { eventRoutes: routes, emergencyRouter } = world;
    const kept = { routes, targets: emergencyRouter?.targets };
    const loaded = new Set<string>();
    const unknown: TileLife[] = [];
    for (const life of world.tiles.values()) {
      if (life.tile.z !== REPAIR_SITES.tileZoom) continue;
      const key = keyOf(life);
      loaded.add(key);
      if (lookedAround(life)) this.settle(key, life, kept);
      // What there is room for shows once the streets are open again, the same for everyone.
      else if (world.closes(life)) plans.delete(key);
      else unknown.push(life);
    }
    for (const [key, plan] of plans)
      // One that comes in anew keeps its crew until it is looked round.
      if (!loaded.has(key) || plan.day !== day) plans.delete(key);
    if (!unknown.length) return void delete this.looking;
    // Today's crews before the patches of the days before.
    const digs = (ago: number) => (life: TileLife) =>
      !!this.config.potholes || day > this.since || digsOn(life.tile, day - ago, this.config.share);
    const unseen = unknown.filter((l) => l.present < NARROWS.unseen && tileInView(l, view));
    const fresh = [...new Set([0, 1, 2].flatMap((ago) => unseen.filter(digs(ago))))];
    for (const life of fresh.slice(0, REPAIR.atOnce)) {
      complete(lookAround(life));
      this.settle(keyOf(life), life, kept);
    }
    if (fresh.length) return;
    if (!this.looking || !unknown.includes(this.looking.life)) {
      const life = unknown.find((l) => tileInView(l, view)) ?? unknown[0]!;
      this.looking = { life, steps: lookAround(life) };
    }
    const { life, steps } = this.looking;
    for (let i = 0; i < REPAIR.breaths; i++) {
      if (!steps.next().done) continue;
      delete this.looking;
      return this.settle(keyOf(life), life, kept);
    }
  }

  private settle(key: string, life: TileLife, kept: KeptClear) {
    const { plans, day } = this;
    const old = plans.get(key),
      same = old?.life === life;
    if (same && old.day === day && old.kept.routes === kept.routes && old.kept.targets === kept.targets) return; // prettier-ignore
    const site = repairSite(life, day, this.config.share, kept);
    plans.set(key, {
      ...{ life, day, kept, asphalt: { patches: [] } },
      // Still there: what they are at goes on.
      crew: same && old.crew?.site.id === site?.id ? old.crew : site && new Crew(site, life),
    });
  }

  /** The new asphalt in a tile: of the last two days, and on a day ahead all since today. */
  private patchesIn({ life, day, kept, crew, asphalt }: Plan) {
    const { since, config, finished } = this;
    // Where they are digging it is gone now; beside that, inside their cones, it lies as it did.
    const digs = crew && this.digging(life);
    const key = `${since}/${finished}/${!!digs}`;
    if (asphalt.key === key) return asphalt.patches;
    const of = (done: number, section: Section): Laid | undefined => {
      if (digs === section) return;
      if (day > since && done >= since) return day - done <= REPAIR.fresh ? 'new' : 'old';
      return day - done <= REPAIR.days ? done : undefined;
    };
    const days = [since - REPAIR.days, finished ? day : day - 1] as const;
    const runs = repaired(life, days, { share: config.share, kept }, of);
    asphalt.key = key;
    return (asphalt.patches = runs.map(({ first, last, as }) => ({
      ...{ laid: as, ...asphaltOver(life, first, last) },
    })));
  }

  /** Whether the day's crews are done, and what they came for is under new asphalt. */
  get finished(): boolean {
    const { progress, hour, config } = this;
    return progress ? progress.stage === 'open' : hour >= config.hours.to;
  }
  /** What a tile's crew digs up now, from when it is fenced off until all are round it. */
  digging(life: TileLife): Section | undefined {
    const crew = this.plans.get(keyOf(life))?.crew;
    if (!crew || !this.crews.has(crew.site.id)) return;
    return this.world.narrows.get(crew.site.id)?.placed ? crew.site.section : undefined;
  }

  private fence(narrows: readonly Narrow[]) {
    const fenced = narrows.map(({ id }) => id).join();
    if (fenced === this.fenced) return;
    this.fenced = fenced;
    this.world.narrows.set(OWNER, narrows);
  }

  show(admitted: VisibleAgent[], zoom: number, bounds: LngLatBounds | undefined) {
    const { world, plans, crews, hour, progress } = this;
    if (zoom < REPAIR.shown || (!plans.size && !crews.size)) return;
    const loaded = new Set(world.tiles.values());
    const [west, south, east, north] = bounds ?? [-180, -90, 180, 90];
    /** Whether something that long is in view, m. */
    const inView = ([lng, lat]: readonly [number, number], length = 0) => {
      const margin = ((REPAIR.margin + length / 2) * 360) / MERCATOR_METERS;
      return (
        lng > west - margin && lng < east + margin && lat > south - margin && lat < north + margin
      );
    };
    const fades = (days: number) =>
      1 - Math.max(0, hour + 24 * days - this.config.hours.to) / REPAIR.patch;
    const middle = { x: TILE_EXTENT / 2, y: TILE_EXTENT / 2 };
    for (const plan of plans.values()) {
      const { life, day } = plan;
      const size = TILE_EXTENT / life.perMeter;
      if (!loaded.has(life) || !inView(tileToLngLat(life.tile, middle), size)) continue;
      for (const { laid, at, agent } of this.patchesIn(plan)) {
        const amount = laid === 'new' ? 1 : laid === 'old' ? REPAIR.older : fades(day - laid);
        if (
          amount > 0 &&
          inView([agent.lng, agent.lat], agent.works.length) &&
          world.owns(life, at)
        )
          admitted.push({ ...agent, works: { ...agent.works, amount } });
      }
    }
    for (const [id, crew] of crews) {
      const state = world.narrows.get(id);
      const { life, site } = crew;
      if (!state?.placed || !loaded.has(life) || !world.owns(life, site)) continue;
      if (!inView(tileToLngLat(life.tile, site))) continue;
      admitted.push(...crew.agents(progress ?? DONE, state.turn, this.time, zoom));
    }
  }

  clear() {
    this.looking = undefined;
    this.plans.clear();
    this.crews.clear();
    // Whoever looks at another year doesn't see the last ones go round it.
    this.fenced = '';
    this.world.narrows.drop(OWNER);
  }
}

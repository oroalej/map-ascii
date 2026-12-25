/**
 * Police checkpoints at night (SPEC.md §4 "Street works"): a patrol car stands in one lane of a street
 * behind cones and a floodlight, the two ways take turns on the other, and an officer on either side
 * has a look at every driver before they go in, so a slow line of headlights builds up. Where one is
 * goes by the evening and the tile alone, as with the repair crews, in whose places they stand
 * (road-repair-sites.ts); how traffic gets past is up to narrows.ts. The officers are only drawn: they
 * keep behind the curb or to what is fenced off, so no driver has to mind them.
 */
import { MERCATOR_METERS, tileToLngLat, type RuntimeStreetWorks } from '@atlas/shared';
import { beaconOf } from './crash-actors';
import { give, handAt, stepHand, type Hand, type Spot, type Task } from './crew-hands';
import { CONES, coneSpots, handAgent, onMap, worksAgent } from './crew-look';
import { WADE } from './flood';
import { LifeLine } from './geometry';
import type { Narrow, NarrowState } from './narrows';
import type { LngLatBounds } from './procession';
import { drawSeedOf, sample } from './random';
import { REPAIR, type RepairWorld } from './road-repair';
import {
  digsOn,
  inTheWay,
  keyOf,
  LONGEST,
  lookedAround,
  narrowOf,
  REPAIR_SITES,
  sectionsIn,
  seedOf,
  type KeptClear,
  type Section,
} from './road-repair-sites';
import type { Mover, TileLife, VisibleAgent } from './simulate';
import type { StreetWork, WorksEnv, WorksThing } from './street-works';
import { Paint } from './vehicles';

export const CHECKPOINT = {
  /** How long one way has its turn, s: long enough for some to be looked at. */
  turns: { least: 14, most: 40 },
  /** For how long, s, they look at each, and with how many in line they wave them all through. */
  checks: { seconds: [5, 9], queue: 6 },
  /** They get out of the car when it begins, and stand there already for whoever comes later, h. */
  begun: 0.05,
  /** They draw lots apart from the repair crews of the same day. */
  lots: 11,
} as const;

/** What stands where, m along the street from the middle and right of its center line. */
const PLACE = {
  car: 1.2,
  /** The floodlight on its stand, and a striped barrier behind the cones at either end. */
  flood: -3.6,
  barrier: LONGEST / 2 - 1.9,
  /** An officer beside whoever stops, so far behind their nose, and so far behind the curb. */
  beside: 1.3,
  curb: 0.35,
  /** The one by the car, who writes things down. */
  notes: -1.9,
} as const;

export const CHECKPOINT_LABELS = {
  officer: 'Police officer (simulated)',
  car: 'Police checkpoint (simulated)',
  cone: 'Traffic cone (simulated)',
  barrier: 'Police barrier (simulated)',
  floodlight: 'Floodlight (simulated)',
} as const;

const AHEAD: Spot = [1, 0];
/** Which of the officers stands on the other side of the street than the car. */
const ACROSS = 1;
/** From where on the `drawSeed`s of the officers are counted, and those of the things. */
const ORDINALS = { hands: 2, car: 9, things: 10 } as const;

/** Which evening it is the night of, if they are out at that hour (0-24). */
export function nightOf(
  day: number,
  hour: number,
  { from, until }: { from: number; until: number },
) {
  return hour >= from ? day : hour < until ? day - 1 : undefined;
}

/** Where a tile has one on a night: on its main streets, if a crew has room on any. */
export function checkpointAt(
  life: TileLife,
  night: number,
  { share, kept }: { share: number; kept: KeptClear },
): Section | undefined {
  const { tile, geo } = life;
  if (!digsOn(tile, night + CHECKPOINT.lots, share)) return;
  const all = sectionsIn(life),
    main = all.filter(({ line }) => geo.kinds[line]! < LifeLine.roadMinor),
    some = main.length ? main : all,
    off = inTheWay(life, kept);
  if (!some.length) return;
  const first = Math.floor(
    sample(seedOf(`check/${night}/${tile.x}/${tile.y}`), 0, 1) * some.length,
  );
  for (let i = 0; i < some.length; i++) {
    const section = some[(first + i) % some.length]!;
    if (!off(section)) return section;
  }
}

/** One checkpoint: its officers, and all that stands there. */
class Post {
  private hands: Hand[] = [];
  private works: (StreetWork | undefined)[] = [];
  private looks: boolean[] = [];
  readonly at: readonly [number, number];
  private readonly lane: number;
  private readonly cones: readonly Spot[];
  constructor(
    readonly section: Section,
    readonly narrow: Narrow,
    readonly life: TileLife,
  ) {
    const curb = section.width / 2;
    this.lane = (REPAIR_SITES.inner + curb) / 2 + 0.2;
    this.cones = coneSpots(LONGEST, section.width);
    this.at = tileToLngLat(life.tile, section);
  }

  step(dt: number, begins: boolean, state: NarrowState) {
    const { section, lane } = this,
      curb = section.width / 2 + PLACE.curb;
    const tasks = ([0, 1] as const).map((way): Task => {
      const by = way ? 1 : -1,
        looks = !!state.checking[way],
        goes = state.turn === -by;
      this.looks[way] = looks;
      // Nobody waves at an empty street.
      this.works[way] =
        looks || !(state.waiting[way] + state.inside[way]) ? undefined : goes ? 'beckon' : 'halt';
      return {
        at: [by * (state.stops[way] + PLACE.beside), -by * curb],
        // To whoever is looked at, or else to those who come.
        faces: looks ? [0, by] : [by, 0.25 * by],
      };
    });
    tasks.push({ at: [PLACE.notes, lane - 0.3], faces: [-1, 0.3], work: 'note' });
    const door: Spot = [PLACE.car + 0.4, lane - 1.2];
    if (!this.hands.length)
      this.hands = tasks.map((task, i) => {
        const hand = handAt(drawSeedOf(section.seed, ORDINALS.hands + i), task);
        // The one across the street would walk through the traffic, and is there before it is closed.
        return begins && i !== ACROSS ? { ...hand, at: door, from: door } : hand;
      });
    this.hands.forEach((hand, i) => {
      give(hand, tasks[i]!);
      stepHand(hand, dt);
    });
  }

  *agents(zoom: number, clock: number): Generator<VisibleAgent, void, void> {
    const { section, life, lane } = this;
    const car: VisibleAgent = {
      ...onMap(life, section, [PLACE.car, lane], AHEAD),
      ...{ kind: 'vehicle', vehicle: 'police', paint: Paint.white, flap: 0, parked: true },
      ...{ fieldLabel: CHECKPOINT_LABELS.car, beacon: beaconOf('police', section.seed, clock) },
      drawSeed: drawSeedOf(section.seed, ORDINALS.car),
    };
    const curb = section.width / 2 - 0.35;
    yield this.thing({ kind: 'floodlight', length: 0.5, width: 0.5, lamp: true }, [PLACE.flood, curb], 0); // prettier-ignore
    yield car;
    if (zoom < REPAIR.near) return;
    for (const [i, by] of ([-1, 1] as const).entries())
      yield this.thing(
        { kind: 'barrier', length: 0.3, width: curb - 0.4 },
        [by * PLACE.barrier, lane],
        1 + i,
      );
    for (const [i, at] of this.cones.entries())
      yield this.thing({ kind: 'cone', length: CONES.size, width: CONES.size, lamp: true }, at, 3 + i); // prettier-ignore
    for (const [i, hand] of this.hands.entries()) {
      const agent = handAgent(life, section, hand, {
        ...{ kind: 'officer', paint: Paint.blue, label: CHECKPOINT_LABELS.officer },
        drawSeed: drawSeedOf(section.seed, ORDINALS.hands + i),
      });
      const work = this.works[i];
      if (i < 2) agent.wand = true;
      if (work && !hand.walks) agent.work = work;
      if (this.looks[i]) agent.torch = true;
      yield agent;
    }
  }
  private thing(works: WorksThing, at: Spot, ordinal: number): VisibleAgent {
    const { life, section } = this;
    return {
      ...onMap(life, section, at, AHEAD),
      drawSeed: drawSeedOf(section.seed, ORDINALS.things + ordinal),
      ...worksAgent(works, CHECKPOINT_LABELS[works.kind as 'cone' | 'barrier' | 'floodlight']),
    };
  }
}

type Plan = { life: TileLife; night: number; kept: KeptClear; post?: Post | undefined };
/** Whose narrows theirs are (narrows.ts). */
export const CHECKPOINTS = 'checkpoints';

export class Checkpoints {
  /** By tile, each of those that have been looked round. */
  private readonly plans = new Map<string, Plan>();
  /** Those there are now, or that the traffic isn't clear of yet. */
  private readonly posts = new Map<string, Post>();
  /** Who is being looked at. */
  private readonly checked = new Set<Mover>();
  private fenced = '';
  private clock = 0;

  constructor(
    private readonly config: NonNullable<RuntimeStreetWorks['checkpoints']>,
    private readonly world: RepairWorld,
  ) {}

  step(dt: number, { today, minutes }: WorksEnv) {
    if (today === undefined || minutes === undefined) return this.clear();
    const { world, plans, posts, config, checked } = this,
      hour = minutes / 60,
      night = nightOf(today, hour, config.hours);
    checked.clear();
    if (night === undefined && !posts.size) return void plans.clear();
    this.clock += dt;
    const there = new Set<string>();
    if (night !== undefined) {
      this.plan(night);
      for (const { life, post } of plans.values()) {
        if (!post || !world.owns(life, post.section)) continue;
        // In high water they are needed elsewhere.
        if ((life.wading?.depth(post.section.x, post.section.y) ?? 0) > WADE.wet) continue;
        there.add(post.narrow.id);
        posts.set(post.narrow.id, post);
      }
    }
    this.fence([...there]);
    const begins = hour >= config.hours.from && hour < config.hours.from + CHECKPOINT.begun;
    for (const [id, post] of posts) {
      const state = world.narrows.get(id);
      if (!there.has(id) && !state?.placed) posts.delete(id);
      else if (state?.placed) {
        post.step(dt, begins, state);
        for (const m of state.checking) if (m) checked.add(m);
      }
    }
  }

  private plan(night: number) {
    const { plans, world, config } = this,
      { eventRoutes: routes, emergencyRouter } = world,
      targets = emergencyRouter?.targets;
    const loaded = new Set<string>();
    for (const life of world.tiles.values()) {
      // The repair crews look round the tiles.
      if (life.tile.z !== REPAIR_SITES.tileZoom || !lookedAround(life)) continue;
      const key = keyOf(life),
        old = plans.get(key),
        same = old?.life === life && old.night === night;
      loaded.add(key);
      if (same && old.kept.routes === routes && old.kept.targets === targets) continue;
      const kept = { routes, targets };
      const section = checkpointAt(life, night, { share: config.share, kept });
      const id =
        section && `check/${night}/${key}/${Math.round(section.x)}/${Math.round(section.y)}`;
      plans.set(key, {
        ...{ life, night, kept },
        post:
          section && id
            ? same && old.post?.narrow.id === id
              ? old.post
              : new Post(section, narrowFor(life, section, id), life)
            : undefined,
      });
    }
    for (const key of plans.keys()) if (!loaded.has(key)) plans.delete(key);
  }

  private fence(ids: readonly string[]) {
    const fenced = ids.join();
    if (fenced === this.fenced) return;
    this.fenced = fenced;
    this.world.narrows.set(
      CHECKPOINTS,
      ids.map((id) => this.posts.get(id)!.narrow),
    );
  }

  /** Whoever is looked at has dimmed the headlights. */
  dress(m: Mover, agent: VisibleAgent) {
    if (this.checked.size && this.checked.has(m)) agent.dim = true;
  }

  show(admitted: VisibleAgent[], zoom: number, bounds: LngLatBounds | undefined) {
    const { world, posts } = this;
    if (zoom < REPAIR.shown || !posts.size) return;
    const loaded = new Set(world.tiles.values());
    const [west, south, east, north] = bounds ?? [-180, -90, 180, 90],
      // The officers stand at the stops, before what is fenced off.
      margin = (30 * 360) / MERCATOR_METERS;
    for (const [id, post] of posts) {
      const { life, at, section } = post;
      if (!loaded.has(life) || !world.owns(life, section) || !world.narrows.get(id)?.placed) continue; // prettier-ignore
      if (at[0] < west - margin || at[0] > east + margin) continue;
      if (at[1] < south - margin || at[1] > north + margin) continue;
      admitted.push(...post.agents(zoom, this.clock));
    }
  }

  clear() {
    this.plans.clear();
    this.posts.clear();
    this.checked.clear();
    this.fenced = '';
    this.world.narrows.drop(CHECKPOINTS);
  }
}

const narrowFor = (life: TileLife, section: Section, id: string): Narrow => ({
  ...narrowOf(life, { ...section, id, length: LONGEST }),
  ...{ turns: CHECKPOINT.turns, checks: CHECKPOINT.checks },
});

/**
 * Construction sites (SPEC.md §4 "Street works"): beside a street here and there a new building rises
 * floor by floor, inside its fence and under its crane. Where they are is decided in
 * construction-sites.ts, and how far each is by the city's day and hour alone. As with road repairs
 * nobody here is a mover: they are only drawn, on land where nobody else has any business.
 */
import {
  MERCATOR_METERS,
  TILE_EXTENT,
  tileToLngLat,
  type ProcessionRoute,
  type RuntimeStreetWorks,
} from '@atlas/shared';
import { JIB } from '../characters';
import { complete } from './cooperate';
import {
  buildsOn,
  groundKnown,
  lookForLand,
  SITES,
  sitesOn,
  type BuildingSite,
} from './construction-sites';
import { tileInView, type LifeViewContext } from './births';
import { FLOOD, WADE } from './flood';
import { bodiesOverlap, segmentBody, type Point } from './occupancy';
import { Paint } from './vehicles';
import { walkFlap, type PersonLook } from './people';
import type { LngLatBounds } from './procession';
import { drawSeedOf, hashString, sample } from './random';
import type { ServiceRun, ServiceVehicles } from './service-vehicles';
import type { TileLife, VisibleAgent } from './simulate';
import type {
  BuildingStage,
  BuildingThing,
  StreetWork,
  WorksEnv,
  WorksThing,
} from './street-works';

export const BUILDING = {
  /** What share of its days each part takes; then it stands there, finished, until they are over. */
  parts: { clear: 0.06, pit: 0.11, storeys: 0.57, roof: 0.12 },
  /** The same for each storey, and for the roof. */
  storey: { columns: 0.3, deck: 0.25, steel: 0.2, slab: 0.25 },
  roof: { rafters: 0.45, sheets: 0.55 },
  /** How high a storey is, and a roof counts, m. */
  high: { storey: 3.2, roof: 1 },
  /** It is drawn anew this many times in each of those steps: more than once a day in half a year. */
  steps: 20,
  /** From where on it rains too hard to work, 0-1. */
  rain: 0.5,
  /** Below these zooms nothing of it shows, and only the building, its fence and its crane. */
  shown: 16.5,
  near: 17.5,
  /** How far out of view its middle may be, m: its jib and that one's shadow reach as far (`FALL`). */
  margin: 50,
  /** How many work on the building, and round it. */
  crew: { top: [2, 4], yard: [2, 3] },
  /** How long someone keeps at it in one place, s, and how fast they walk to the next, m/s. */
  keeps: [7, 24],
  walk: 0.9,
  there: 0.05,
  stride: 0.7,
  /**
   * The crane: how fast it swings, rad/s, and what hangs from it travels, m/s, how fast each gets
   * going, a second, and how long it holds still at each end, s.
   */
  crane: { swings: 0.2, travels: 0.9, eases: 0.6, holds: [3, 7] },
  /**
   * A truck with sand, steel or blocks comes now and then to a site that is watched from this zoom
   * on, after so many s. It stands by the gate for so long, s, or so far from it at most, m.
   */
  truck: { zoom: 18, again: [90, 300], stays: [40, 75], within: 10 },
} as const;

/** What stands where, m from the middle of what is fenced off: along the street, and away from it. */
const PLACE = {
  /** Behind the building, and from its front to the crane's mast. */
  back: 2.7,
  mast: [1.4, 2.4],
  gate: 9,
  hut: { at: [-10.6, -9.4], size: [5, 2.6], door: [-8.6, -7.6] },
  sand: { at: [-4.8, -8.9], size: [4, 3.2] },
  gravel: { at: [4, -9.3], size: [3, 2.4] },
  mixer: { at: [-1.4, -9.6], size: [1.4, 1.2] },
  blocks: { at: [11.8, -7.2], size: [1.8, 2.6] },
  bars: { at: [-12.8, 1.5], size: [0.8, 9] },
} as const;

const NAMES: Record<BuildingThing, string> = {
  lot: 'Construction site',
  building: 'Building under construction',
  sand: 'Sand',
  gravel: 'Gravel',
  blocks: 'Hollow blocks',
  bars: 'Steel bars',
  hut: 'Site hut',
  mixer: 'Concrete mixer',
  crane: 'Tower crane',
};

type Spot = readonly [along: number, away: number];
export type BuildingProgress = {
  stage: BuildingStage;
  /** How far through that they are, 0-1, and how high it stands by now, m. */
  amount: number;
  high: number;
};

/** How far a building of so many storeys is, `at` 0-1 of the way through its days. */
export function buildingAt(at: number, storeys: number): BuildingProgress {
  const { parts, storey, roof, high, steps } = BUILDING;
  const top = storeys * high.storey + high.roof;
  // Every step of the work in its order: how long each takes, and how high it stands meanwhile.
  // Columns that don't stand yet are as low as the floor below them.
  const all: (readonly [BuildingStage, share: number, high: number])[] = [
    ['clear', parts.clear, 0],
    ['pit', parts.pit, 0],
  ];
  for (let floor = 0; floor < storeys; floor++)
    for (const [stage, share] of Object.entries(storey) as [keyof typeof storey, number][]) {
      const up = stage === 'columns' ? floor : floor + 1;
      all.push([stage, (share * parts.storeys) / storeys, up * high.storey]);
    }
  for (const [stage, share] of Object.entries(roof) as [keyof typeof roof, number][])
    all.push([stage, share * parts.roof, top]);
  let left = at;
  for (const [stage, share, high] of all) {
    if (left < share) {
      const amount = Math.ceil((left / share) * steps + 0.01) / steps;
      return { stage, amount: Math.min(1, amount), high };
    }
    left -= share;
  }
  return { stage: 'done', amount: 1, high: top };
}

/** What those on the building do at each stage, by turns. */
const JOBS: Record<BuildingStage, readonly StreetWork[]> = {
  clear: ['lean', 'dig'],
  pit: ['dig', 'dig', 'lean'],
  columns: ['hammer', 'lean'],
  deck: ['hammer', 'hammer', 'lean'],
  steel: ['lean', 'hammer'],
  slab: ['rake', 'rake', 'dig'],
  rafters: ['hammer', 'lean'],
  sheets: ['hammer', 'lean'],
  done: [],
};
/** Beside the building, m along the street: from its front there it is round the corner. */
const BESIDE = -11.6;
/** And round it: where, and what they face there. */
const YARD: readonly (readonly [at: Spot, faces: Spot, work?: StreetWork])[] = [
  [[-2.6, -8.4], [-1, -0.2], 'dig'],
  [[-0.4, -8.6], [-1, -1], 'lean'],
  [[5.9, -8.4], [-1, -0.6], 'dig'],
  [[BESIDE, 0], [-1, 0], 'lean'],
  [
    [BESIDE, 3.5],
    [-1, 0],
  ],
  [
    [10.2, -6.6],
    [1, 0],
  ],
  [
    [7.4, -9.8],
    [0, -1],
  ],
];

type Hand = {
  top: boolean;
  at: Spot;
  goal: Spot;
  faces: Spot;
  work?: StreetWork | undefined;
  /** How long they keep at it, s, how many places they have been to, and how far they walked, m. */
  left: number;
  been: number;
  walked: number;
  way?: Spot | undefined;
  /** On the building's side of the corner. */
  beside: boolean;
  /** Out of the rain, or gone home. */
  inside: boolean;
};
type Swing = { turn: number; out: number; speed: number; pace: number };

/** One building, with whoever and whatever is at work there. */
class Site {
  private readonly deep: number;
  /** The middle of the building, away from the street, and its front, m. */
  private readonly middle: number;
  private readonly front: number;
  private readonly mast: Spot;
  private hands?: Hand[];
  private readonly crane: Swing;
  private lifts = 0;
  private holds = 0;
  /** What was being done, and the day that its heaps are of. */
  private stage?: BuildingStage;
  private stocked: number;

  constructor(
    readonly life: TileLife,
    readonly site: BuildingSite,
    public age: number,
  ) {
    this.stocked = age;
    this.deep = SITES.lot[1] / 2;
    this.middle = this.deep - PLACE.back - site.deep / 2;
    this.front = this.middle - site.deep / 2;
    this.mast = [PLACE.mast[0], this.front - PLACE.mast[1]];
    this.crane = { ...this.lift(false), speed: 0, pace: 0 };
  }

  /** On the curb, just before the gate, [lng, lat]. */
  get curb(): [number, number] {
    const { lng, lat } = this.at([PLACE.gate - 5, -this.deep - SITES.curb], [1, 0], 0);
    return [lng, lat];
  }
  /** Whether a place in its tile, m, is inside the fence or right at it. */
  covers({ x, y }: Point, room = 0.6) {
    const { site, life } = this;
    const [dx, dy] = [x - site.x / life.perMeter, y - site.y / life.perMeter];
    return (
      Math.abs(dx * site.hx + dy * site.hy) < SITES.lot[0] / 2 + room &&
      Math.abs(dy * site.hx - dx * site.hy) < this.deep + room
    );
  }

  /** Whether a way in its tile, in the tile's units, comes nearer to the fence than `room`, m. */
  crossed(from: Point, to: Point, room: number) {
    const { x, y, hx, hy } = this.site,
      [length, width] = SITES.lot.map((m) => m * this.life.perMeter) as [number, number];
    const wide = 2 * room * this.life.perMeter;
    const way = { ...segmentBody(from, to, wide), width: wide };
    return bodiesOverlap({ x, y, hx, hy, length, width }, way, 0);
  }

  private own(ordinal: number, tag: number) {
    return sample(this.site.seed, ordinal, tag);
  }
  private between([least, most]: readonly [number, number], ordinal: number, tag: number) {
    return least + (most - least) * this.own(ordinal, tag);
  }
  /** Somewhere on the building; `at` a place along it, 0-1, only near that. */
  private onTop(ordinal: number, tag: number, at?: number): Spot {
    const { site } = this;
    const dice = this.own(ordinal, tag);
    const along = at === undefined ? dice : Math.min(1, Math.max(0, at + (dice - 0.5) * 0.25));
    return [
      (along - 0.5) * (site.long - 1.6),
      this.middle + (this.own(ordinal, tag + 1) - 0.5) * (site.deep - 1.6),
    ];
  }

  /** Where the crane reaches to next: by turns into the yard, and to where things are needed. */
  private lift(works: boolean) {
    const { lifts, mast } = this;
    const yard = [PLACE.bars.at, PLACE.blocks.at, PLACE.sand.at, PLACE.gravel.at];
    const [x, y] = !works
      ? [mast[0] + 9, mast[1] + 6]
      : lifts & 1
        ? yard[Math.floor(this.own(lifts, 31) * yard.length)]!
        : this.onTop(lifts, 32);
    const [dx, dy] = [x - mast[0], y - mast[1]];
    return { turn: Math.atan2(dy, dx), out: Math.min(Math.hypot(dx, dy), JIB.out) };
  }
  private swing(dt: number, works: boolean) {
    const { crane } = this,
      { swings, travels, eases, holds } = BUILDING.crane;
    const goal = this.lift(works);
    let turn = goal.turn - crane.turn;
    turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI;
    const out = goal.out - crane.out;
    // As fast as it may go and still come to rest there.
    const toward = (now: number, left: number, most: number) => {
      const wanted = Math.sign(left) * Math.min(most, Math.abs(left) * eases);
      const by = most * eases * dt;
      return now + Math.min(by, Math.max(-by, wanted - now));
    };
    crane.speed = toward(crane.speed, turn, swings);
    crane.pace = toward(crane.pace, out, travels);
    crane.turn += crane.speed * dt;
    crane.out += crane.pace * dt;
    if (!works || Math.abs(turn) > 0.03 || Math.abs(out) > 0.3) return;
    if ((this.holds -= dt) > 0) return;
    this.lifts++;
    this.holds = this.between(holds, this.lifts, 33);
  }

  /** What one of the hands does next, and where. */
  private send(hands: readonly Hand[], i: number, { stage, amount }: BuildingProgress) {
    const hand = hands[i]!,
      ordinal = hand.been++ * 16 + i;
    hand.left = this.between(BUILDING.keeps, ordinal, 41);
    delete hand.work;
    if (hand.top) {
      const jobs = JOBS[stage];
      hand.work = jobs[Math.floor(this.own(ordinal, 42) * jobs.length)];
      // They are where the work has got to.
      const front = ['deck', 'steel', 'slab', 'rafters', 'sheets'].includes(stage);
      hand.goal = this.onTop(ordinal, 43, front ? amount : undefined);
      const turn = this.own(ordinal, 45) * 2 * Math.PI;
      hand.faces = [Math.cos(turn), Math.sin(turn)];
      return;
    }
    // Never two of them in one place: there are more places than hands.
    const has = ([at]: (typeof YARD)[number]) =>
      hands.some((other) => other !== hand && other.goal === at);
    let next = hand.been * 3 + i * 2;
    while (has(YARD[next % YARD.length]!)) next++;
    const [at, faces, work] = YARD[next % YARD.length]!;
    Object.assign(hand, { goal: at, faces, work });
  }
  private comeIn(progress: BuildingProgress, works: boolean): Hand[] {
    const { top, yard } = BUILDING.crew;
    const many = [top, yard].map(([least, most], i) => Math.round(this.between([least, most], i, 51))); // prettier-ignore
    const hands = Array.from({ length: many[0]! + many[1]! }, (_, i): Hand => ({
      ...{ top: i < many[0]!, at: [0, 0], goal: [0, 0], faces: [1, 0] },
      ...{ left: 0, been: 0, walked: 0, beside: false, inside: !works },
    }));
    for (const [i, hand] of hands.entries()) {
      this.send(hands, i, progress);
      hand.at = works ? hand.goal : this.door(hand);
      hand.beside = hand.at[0] === BESIDE;
    }
    return hands;
  }
  /** The stairs down, or the door of the hut. */
  private door({ top }: Hand): Spot {
    return top ? [2.8, this.middle + this.site.deep / 2 - 2.6] : PLACE.hut.door;
  }

  /** Whether water stands on the ground there, a curb higher than the street. */
  get wet(): boolean {
    const { life, site } = this;
    return (life.wading?.depth(site.x, site.y) ?? 0) - FLOOD.kerb > WADE.wet;
  }
  step(dt: number, progress: BuildingProgress, works: boolean, flying: boolean) {
    // Coming and going with every day that flies by they would only flicker.
    if (!flying) this.stocked = this.age;
    // The next part of the work is another for whoever is on the building.
    if (progress.stage !== this.stage)
      for (const hand of this.hands ?? []) if (hand.top && !hand.inside) hand.left = 0;
    this.stage = progress.stage;
    if (progress.stage === 'done') {
      delete this.hands;
      return;
    }
    this.swing(dt, works);
    this.hands ??= this.comeIn(progress, works);
    for (const [i, hand] of this.hands.entries()) {
      if (hand.inside && !works) continue;
      if (hand.inside && (hand.left -= dt) > 0) continue;
      const goal = works ? hand.goal : this.door(hand);
      hand.inside = false;
      // Nobody walks through the building.
      const turns = hand.beside !== (goal[0] === BESIDE),
        to: Spot = turns ? [BESIDE, this.front - 1] : goal;
      const [x, y] = [to[0] - hand.at[0], to[1] - hand.at[1]];
      const far = Math.hypot(x, y);
      if (far <= BUILDING.there) {
        if (turns) {
          hand.beside = !hand.beside;
          continue;
        }
        delete hand.way;
        if (!works) {
          hand.inside = true;
          // They don't all come back out at once.
          hand.left = this.between([1, 12], i, 46);
        } else if ((hand.left -= dt) <= 0) this.send(this.hands, i, progress);
        continue;
      }
      const by = Math.min(far, BUILDING.walk * dt);
      hand.way = [x / far, y / far];
      hand.at = [hand.at[0] + hand.way[0] * by, hand.at[1] + hand.way[1] * by];
      hand.walked += by;
    }
  }

  /** What there is to see of it, from the ground up; `fenced` until its days are over. */
  *agents(progress: BuildingProgress, zoom: number, fenced: boolean): Generator<VisibleAgent> {
    const { site } = this,
      { stage, amount, high } = progress;
    if (fenced) yield this.thing('lot', [0, 0], SITES.lot, 1, { gate: PLACE.gate });
    yield this.thing('building', [0, this.middle], [site.long, site.deep], 2, {
      ...{ stage, amount, high, look: Math.floor(this.own(0, 61) * 60) },
    });
    if (stage === 'done') return;
    const crane = stage !== 'clear' && stage !== 'pit';
    if (zoom >= BUILDING.near) {
      const { hut, sand, gravel, blocks, bars, mixer } = PLACE;
      yield this.thing('hut', hut.at, hut.size, 3);
      if (stage !== 'clear') {
        // More comes every few days, and less is left each day until then.
        const left = (tag: number, every: number) =>
          1 - (0.75 * ((this.stocked + Math.floor(this.own(0, tag) * every)) % every)) / every;
        const heap = ({ at, size }: typeof sand | typeof gravel, left: number) =>
          [at, [size[0] * Math.sqrt(left), size[1] * Math.sqrt(left)]] as const;
        if (stage !== 'rafters' && stage !== 'sheets') {
          yield this.thing('sand', ...heap(sand, left(62, 4)), 4, { amount: left(62, 4) });
          yield this.thing('gravel', ...heap(gravel, left(63, 5)), 5, { amount: left(63, 5) });
          yield this.thing('bars', bars.at, bars.size, 6);
          yield this.thing('mixer', mixer.at, mixer.size, 8);
        }
        yield this.thing('blocks', blocks.at, blocks.size, 7);
      }
    }
    if (crane) {
      const { turn, out } = this.crane;
      const faces: Spot = [Math.cos(turn), Math.sin(turn)];
      yield this.thing(
        'crane',
        this.mast,
        [JIB.back + JIB.out, 1.5],
        9,
        { amount: out / JIB.out },
        faces,
      );
    }
    if (zoom >= BUILDING.near)
      for (const [i, hand] of (this.hands ?? []).entries())
        if (!hand.inside) yield this.person(hand, 16 + i);
  }

  /** Where a spot is on the map, with a point 1 m ahead of it and one to its right. */
  private at([along, away]: Spot, [ahead, right]: Spot, ordinal: number) {
    const { site, life } = this;
    const place = (a: number, r: number): [number, number] =>
      tileToLngLat(life.tile, {
        x: site.x + (a * site.hx - r * site.hy) * life.perMeter,
        y: site.y + (a * site.hy + r * site.hx) * life.perMeter,
      });
    const [lng, lat] = place(along, away);
    return {
      ...{ lng, lat, ahead: place(along + ahead, away + right) },
      side: place(along - right, away + ahead),
      drawSeed: drawSeedOf(site.seed, ordinal),
    };
  }
  private thing(
    kind: BuildingThing,
    at: Spot,
    [length, width]: Spot,
    ordinal: number,
    more: Partial<WorksThing> = {},
    faces: Spot = [1, 0],
  ): VisibleAgent {
    const name = more.stage === 'done' ? 'New building' : NAMES[kind];
    return {
      ...this.at(at, faces, ordinal),
      ...{ kind: 'person', flap: 0, prop: 'works', works: { kind, length, width, ...more } },
      ...{ builds: true, fieldLabel: `${name} (simulated)` },
    };
  }
  private person({ at, faces, way, work, walked }: Hand, ordinal: number): VisibleAgent {
    const flap = way ? walkFlap(walked, BUILDING.stride) : 0;
    const look: PersonLook = {
      ...{ figure: 'adult', paint: Paint.orange, lateral: 0, back: 0, flap, kind: 'crew' },
    };
    const { side: _side, ...place } = this.at(at, way ?? faces, ordinal);
    return {
      ...{ ...place, kind: 'person', flap, people: [look], stays: true },
      ...{ builds: true, fieldLabel: 'Construction worker (simulated)' },
      ...(!way && work && { work }),
    };
  }
}

/** What the sites need of the world (life/simulate.ts `LifeWorld`). */
export type ConstructionWorld = {
  readonly service: Pick<ServiceVehicles, 'send' | 'cancel' | 'remove'>;
  readonly tiles: ReadonlyMap<string, TileLife>;
  readonly eventRoutes: readonly ProcessionRoute[];
  /** Whether a tile's agents are drawn there, where a finer one covers part of it. */
  owns(life: TileLife, p: { x: number; y: number }): boolean;
};
type Plan = {
  day: number;
  since: number;
  routes: readonly ProcessionRoute[];
  sites: readonly Site[];
};
const samePlace = (a: BuildingSite, b: BuildingSite) => a.id === b.id && a.x === b.x && a.y === b.y;

export class Construction {
  /** By tile, each of those that decide. */
  private readonly plans = new Map<TileLife, Plan>();
  /** The tile it looks round now. */
  private looking?: { life: TileLife; steps: ReturnType<typeof lookForLand> };
  /** The middle of the view, [lng, lat]. */
  private middle: readonly [number, number] = [0, 0];
  /** The share of today's work that is done. */
  private worked = 0;
  /** The site in view, the truck on its way to one, how many there were, and until the next, s. */
  private watched?: Site | undefined;
  private truck?: { run: ServiceRun; to?: Site | undefined } | undefined;
  private sent = 0;
  private wait?: number;
  private readonly days: number;

  constructor(
    private readonly config: NonNullable<RuntimeStreetWorks['construction']>,
    private readonly world: ConstructionWorld,
  ) {
    this.days = config.days ?? SITES.days;
  }

  private progress({ age, site }: Site) {
    return buildingAt((age + this.worked) / this.days, site.storeys);
  }

  step(dt: number, env: WorksEnv, view?: LifeViewContext) {
    const { today, minutes, rain, flying = false } = env;
    if (today === undefined || minutes === undefined) return this.clear();
    const { from, to } = this.config.hours;
    const worked = (minutes / 60 - from) / (to - from);
    this.worked = Math.min(1, Math.max(0, worked));
    this.plan(today, env.since ?? today, view);
    const works = worked >= 0 && worked < 1 && rain < BUILDING.rain;
    for (const { sites } of this.plans.values())
      for (const site of sites) site.step(dt, this.progress(site), works && !site.wet, flying);
    if (flying) this.callOff();
    else this.deliver(dt, today, works);
  }

  /** Whether there is anything to bring to a site. */
  private needs(site: Site) {
    return !['clear', 'rafters', 'sheets', 'done'].includes(this.progress(site).stage);
  }
  /** Sends a truck to the site in view, when it is time for one. */
  private deliver(dt: number, today: number, works: boolean) {
    const { watched } = this,
      { again, stays, within } = BUILDING.truck;
    const between = ([least, most]: readonly [number, number], tag: number) =>
      least + (most - least) * sample(hashString(`delivery/${today}`), this.sent, tag);
    if (this.truck?.run.over) this.truck = this.wait = undefined;
    if (this.truck) return;
    this.wait = (this.wait ?? between(again, 1)) - dt;
    if (this.wait > 0 || !works || !watched || !this.needs(watched)) return;
    const id = `delivery/${today}/${++this.sent}`;
    const run = this.world.service.send({
      ...{ id, craft: 'truck', paint: Paint.orange, seed: hashString(id) >>> 0 },
      next: ({ made }) =>
        made ? 'done' : { at: watched.curb, within, seconds: between(stays, 2) },
    });
    this.truck = { run, to: watched };
  }
  /** The truck drives on if the site it comes to is gone in the month to be seen now, or finished. */
  private callOff() {
    const { truck, plans } = this,
      to = truck?.to;
    if (!to || (plans.get(to.life)?.sites.includes(to) && this.needs(to))) return;
    this.world.service.cancel(truck.run.id);
    delete truck.to;
  }

  /**
   * Where the sites are. It looks round a tile at a time, the nearest to the middle first: at once in
   * one that comes in where the visitor looks, and a bit each step elsewhere. Where it has been, the
   * sites of any other day are known at once, so all of them go along when the days fly by.
   */
  private plan(day: number, since: number, view: LifeViewContext | undefined) {
    const { plans, world, config } = this;
    const routes = world.eventRoutes;
    const loaded = new Set<TileLife>();
    let next: TileLife | undefined,
      nearest = Infinity;
    for (const life of world.tiles.values()) {
      if (life.tile.z !== SITES.tileZoom) continue;
      loaded.add(life);
      const plan = plans.get(life);
      if (plan?.day === day && plan.since === since && plan.routes === routes) continue;
      if (
        groundKnown(life, routes) ||
        !buildsOn(life.tile, day, config.share, config.days, since).length
      )
        this.settle(life, { day, since, routes });
      else {
        const [lng, lat] = tileToLngLat(life.tile, { x: TILE_EXTENT / 2, y: TILE_EXTENT / 2 });
        // Once it has begun with one it goes on with that, wherever the view moves.
        const begun = this.looking?.life === life;
        const far = begun ? -1 : Math.hypot(lng - this.middle[0], lat - this.middle[1]);
        if (far < nearest) [next, nearest] = [life, far];
      }
    }
    for (const life of plans.keys()) if (!loaded.has(life)) plans.delete(life);
    if (!next) return void delete this.looking;
    if (this.looking?.life !== next) this.looking = { life: next, steps: lookForLand(next) };
    const { steps } = this.looking;
    if (view && tileInView(next, view)) complete(steps);
    else if (!steps.next().done) return;
    delete this.looking;
    this.settle(next, { day, since, routes });
  }
  /** The sites of a tile whose land is known, or that has none. */
  private settle(life: TileLife, { day, since, routes }: Omit<Plan, 'sites'>) {
    const old = this.plans.get(life)?.sites ?? [];
    const sites = sitesOn(life, day, this.config, routes, since).map(({ site, age }) => {
      // Still there: whoever is at work goes on.
      const there = old.find((at) => samePlace(at.site, site)) ?? new Site(life, site, age);
      there.age = age;
      return there;
    });
    this.plans.set(life, { day, since, routes, sites });
  }

  /** Whether a place in a tile, m, is inside a site's fence. */
  covers(life: TileLife, at: Point): boolean {
    return !!this.plans.get(life)?.sites.some((site) => site.covers(at));
  }
  /** Whether a way in a tile, in its units, comes nearer to a site's fence than `room`, m. */
  crossed(life: TileLife, from: Point, to: Point, room: number): boolean {
    return !!this.plans.get(life)?.sites.some((site) => site.crossed(from, to, room));
  }

  show(admitted: VisibleAgent[], zoom: number, bounds: LngLatBounds | undefined) {
    this.watched = undefined;
    if (zoom < BUILDING.shown) return;
    const [west, south, east, north] = bounds ?? [-180, -90, 180, 90];
    this.middle = [(west + east) / 2, (south + north) / 2];
    const margin = (BUILDING.margin * 360) / MERCATOR_METERS;
    for (const [life, { sites }] of this.plans)
      for (const at of sites) {
        if (!this.world.owns(life, at.site)) continue;
        const [lng, lat] = tileToLngLat(life.tile, at.site);
        if (lng < west - margin || lng > east + margin) continue;
        if (lat < south - margin || lat > north + margin) continue;
        const fenced = at.age < this.days;
        if (fenced && zoom >= BUILDING.truck.zoom) this.watched ??= at;
        admitted.push(...at.agents(this.progress(at), zoom, fenced));
      }
  }

  clear() {
    delete this.looking;
    this.plans.clear();
    if (this.truck) this.world.service.remove(this.truck.run.id);
    this.truck = this.watched = undefined;
  }
}

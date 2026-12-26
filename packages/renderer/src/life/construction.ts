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
import { columnsOf, JIB } from '../characters';
import { turnFrom } from '../math';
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
import type { ServiceBody, ServiceRun, ServiceVehicles } from './service-vehicles';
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
  /** How many times as many are on one longer than so many m, and how far its crane is above it, m. */
  large: { long: 26, crew: 1.6, over: 12 },
  /** How long someone keeps at it in one place, s, or at most when all are to do something else. */
  keeps: [8, 26],
  /** The same where there is nothing for them to do but take something, or have a look. */
  looks: [3, 7],
  /** Those round the building keep at what there is to do so many times as long. */
  longer: 2.5,
  stops: 7,
  /** On their way to the next: how fast they walk, m/s, gain speed, and turn, a second. */
  walk: [0.95, 1.25],
  gains: 2,
  turns: 5,
  /** How near is there, m, and how near to a corner they are round it. */
  there: 0.01,
  corner: 0.5,
  /** Whoever is so near in front of them they walk round, m; to work they need more room. */
  apart: 1.4,
  stride: 0.7,
  /**
   * The crane: how fast it swings, rad/s, and what hangs from it travels, m/s, how fast each gets
   * going, a second, how long it stops at each end, s, and lets its hook down and up again.
   */
  crane: { swings: 0.13, travels: 0.9, eases: 0.6, holds: [9, 15], lowers: 3.5 },
  /**
   * A truck with sacks comes now and then to a site that is watched from this zoom
   * on, after so many s. It stands by the gate for so long, s, or so far from it at most, m. So
   * many of them unload it, and take so long with each sack, s.
   */
  truck: { zoom: 18, again: [90, 300], stays: [55, 85], within: 10, hands: 2, takes: [1.2, 3] },
} as const;

/** What stands where, m from the middle of what is fenced off: along the street, and away from it. */
const PLACE = {
  /** Behind the building, and from its front to the crane's mast. */
  back: 2.7,
  mast: [1.4, 2.4],
  gate: 9,
  hut: { at: [-10.6, -9.4], size: [5, 2.6], door: [-8.6, -7.8] },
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

/** How far a building of so many storeys is, `at` 0-1 of the way through its days; a `flat` roof is its last floor. */
export function buildingAt(at: number, storeys: number, flat = false): BuildingProgress {
  const { parts, storey, roof, high, steps } = BUILDING;
  const top = storeys * high.storey + (flat ? 0 : high.roof),
    rising = parts.storeys + (flat ? parts.roof : 0);
  // Every step of the work in its order: how long each takes, and how high it stands meanwhile.
  // Columns that don't stand yet are as low as the floor below them.
  const all: (readonly [BuildingStage, share: number, high: number])[] = [
    ['clear', parts.clear, 0],
    ['pit', parts.pit, 0],
  ];
  for (let floor = 0; floor < storeys; floor++)
    for (const [stage, share] of Object.entries(storey) as [keyof typeof storey, number][]) {
      const up = stage === 'columns' ? floor : floor + 1;
      all.push([stage, (share * rising) / storeys, up * high.storey]);
    }
  if (!flat)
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

/** What those on the building do at each stage, by turns; who leans on something looks on. */
const JOBS: Record<BuildingStage, readonly StreetWork[]> = {
  clear: ['hammer', 'dig', 'lean'],
  pit: ['dig', 'dig', 'lean'],
  columns: ['hammer', 'hammer', 'lean'],
  deck: ['hammer', 'hammer', 'lean'],
  steel: ['hammer', 'hammer', 'lean'],
  slab: ['rake', 'rake', 'dig'],
  rafters: ['hammer', 'hammer', 'lean'],
  sheets: ['hammer', 'hammer', 'lean'],
  done: [],
};
/**
 * Until they build, and once there is only the roof left, no heaps lie about but the blocks, and what
 * steel there is for the roof.
 */
const BARE: readonly BuildingStage[] = ['clear', 'rafters', 'sheets', 'done'];
const lies = (kind: BuildingThing, stage: BuildingStage) =>
  kind === 'blocks' || kind === 'bars'
    ? stage !== 'clear' && stage !== 'done'
    : !BARE.includes(stage);

/** Whether the crane stands yet. */
const craned = (stage: BuildingStage) => stage !== 'clear' && stage !== 'pit';

/** Beside the building, m along the street: from its front there it is round the corner. */
const BESIDE = -11.6;
/** Round it: where, what they face there and do, and what for; without that it is open ground. */
type Place = readonly [at: Spot, faces: Spot, work?: StreetWork, by?: BuildingThing];
const MIXER: Place = [[-0.4, -8.6], [-1, -1], 'lean', 'mixer'];
const BLOCKS: readonly Place[] = [-6.5, -8].map((at) => [[10.1, at], [1, 0], undefined, 'blocks']);
const YARD: readonly Place[] = [
  [[-2.6, -8.4], [-1, -0.2], 'dig', 'sand'],
  MIXER,
  [[5.9, -8.4], [-1, -0.6], 'dig', 'gravel'],
  [[BESIDE, 0], [-1, 0], 'lean', 'bars'],
  [[BESIDE, 3.5], [-1, 0], 'hammer', 'bars'],
  ...BLOCKS,
  [
    [7.4, -9.8],
    [0, -1],
  ],
];
/** The same where nothing lies. */
const OPEN: readonly Place[] = [
  [[-4.6, -8.4], [0.2, 1], 'rake'],
  [
    [-1.4, -9.6],
    [0.4, 1],
  ],
  [[4.4, -8.8], [-0.4, 1], 'dig'],
  [[BESIDE, 1], [1, 0.3], 'lean'],
];

/** Where all that is on a site, which is farther apart on a larger one. */
function layoutOf({ long, lot = SITES.lot }: BuildingSite) {
  const down = (SITES.lot[1] - lot[1]) / 2,
    aside = Math.max(0, (long - SITES.long[1]) / 2);
  if (!down && !aside) return { place: PLACE, mixer: MIXER, blocks: BLOCKS, yard: YARD, open: OPEN, beside: BESIDE }; // prettier-ignore
  // What is beside the building stays beside it, and the rest keeps to the front.
  const moved = ([along, away]: Spot): Spot => [along <= BESIDE ? along - aside : along, away + down]; // prettier-ignore
  const places = new Map([...YARD, ...OPEN].map((from) => [from, [moved(from[0]), ...from.slice(1)] as unknown as Place])); // prettier-ignore
  const all = (some: readonly Place[]) => some.map((place) => places.get(place)!);
  const { hut } = PLACE;
  const things = (['sand', 'gravel', 'mixer', 'blocks', 'bars'] as const).map(
    (kind) => [kind, { at: moved(PLACE[kind].at), size: PLACE[kind].size }] as const,
  );
  type Things = Record<(typeof things)[number][0], { at: Spot; size: Spot }>;
  return {
    place: { ...PLACE, ...(Object.fromEntries(things) as Things), hut: { ...hut, at: moved(hut.at), door: moved(hut.door) } }, // prettier-ignore
    ...{ mixer: places.get(MIXER)!, blocks: all(BLOCKS), yard: all(YARD), open: all(OPEN) },
    beside: BESIDE - aside,
  };
}

/** A corner on somebody's way; `under` the floors nobody sees them until they are there. */
type Stop = readonly [along: number, away: number, under?: true];
type Hand = {
  top: boolean;
  at: Spot;
  /** Where they go, corner by corner, and what they do there; for whoever works round it, it is one
   * of the places above, or the truck. */
  way: Stop[];
  goal: Spot;
  work?: StreetWork | undefined;
  /** Which way they face there and are turned by now, rad, and how fast they walk, m/s. */
  faces: number;
  turn: number;
  pace: number;
  /** How long they keep at it, s, how many places they have been to, and how far they walked, m. */
  left: number;
  been: number;
  walked: number;
  /** They carry a sack. */
  bag: boolean;
  /** Out of the rain, or gone home. */
  inside: boolean;
};
/** Where a truck is unloaded: beside it, near its end; and what the crane takes from it. */
type Unloads = { at: readonly Spot[]; bed: Spot };
type Swing = { turn: number; out: number; speed: number; pace: number };
/** One step from a value toward another, `most` at a time. */
const toward = (now: number, wanted: number, most: number) =>
  now + Math.min(most, Math.max(-most, wanted - now));
const apart = ([x, y]: Spot | Stop, [toX, toY]: Spot | Stop) => Math.hypot(toX - x, toY - y);

/** What it goes by of the ground it is on. */
type SiteGround = Pick<TileLife, 'tile' | 'perMeter' | 'wading'>;
/** One building, with whoever and whatever is at work there. */
export class Site<Life extends SiteGround = TileLife> {
  private readonly lot: readonly [number, number];
  private readonly deep: number;
  /** The middle of the building, away from the street, and its front, m. */
  private readonly middle: number;
  private readonly front: number;
  private readonly mast: Spot;
  private hands?: Hand[];
  private readonly crane: Swing;
  private lifts = 1;
  private holds = 0;
  /** Where it reaches to now, and what hangs from it. */
  private aim: ReturnType<Site['lift']>;
  private load?: BuildingThing | undefined;
  /** What was being done, whether they were at work, and the day that its heaps are of. */
  private stage?: BuildingStage;
  private high = 0;
  private works = false;
  private stocked: number;
  private truck?: Unloads | undefined;
  private readonly plan: ReturnType<typeof layoutOf>;

  constructor(
    readonly life: Life,
    readonly site: BuildingSite,
    public age: number,
  ) {
    this.stocked = age;
    this.plan = layoutOf(site);
    this.lot = site.lot ?? SITES.lot;
    this.deep = this.lot[1] / 2;
    this.middle = this.deep - PLACE.back - site.deep / 2;
    this.front = this.middle - site.deep / 2;
    this.mast = [PLACE.mast[0], this.front - PLACE.mast[1]];
    this.aim = this.lift();
    const { turn, out } = this.aim;
    this.crane = { turn, out, speed: 0, pace: 0 };
  }

  /** On the curb, so that a truck's end is by the gate, [lng, lat]. */
  get curb(): [number, number] {
    const { lng, lat } = this.at([PLACE.gate + 4, -this.deep - SITES.curb], [1, 0], 0);
    return [lng, lat];
  }
  /** Whether a place in its tile, m, is inside the fence or right at it. */
  covers({ x, y }: Point, room = 0.6) {
    const { site, life } = this;
    const [dx, dy] = [x - site.x / life.perMeter, y - site.y / life.perMeter];
    return (
      Math.abs(dx * site.hx + dy * site.hy) < this.lot[0] / 2 + room &&
      Math.abs(dy * site.hx - dx * site.hy) < this.deep + room
    );
  }

  /** Where a truck is unloaded that stands there, in its own tile. */
  unloads({ x, y, length, width }: ServiceBody, { tile }: TileLife): Unloads {
    const { site, life } = this;
    const [dx, dy] = [
      x + ((tile.x - life.tile.x) * TILE_EXTENT - site.x) / life.perMeter,
      y + ((tile.y - life.tile.y) * TILE_EXTENT - site.y) / life.perMeter,
    ];
    const [along, away] = [dx * site.hx + dy * site.hy, dy * site.hx - dx * site.hy];
    const beside = away + width / 2 + 0.6,
      end = along - length / 2;
    return { at: [[end + 0.6, beside], [end + 2.1, beside]], bed: [along - 1.5, away] }; // prettier-ignore
  }

  /** Whether a way in its tile, in the tile's units, comes nearer to the fence than `room`, m. */
  crossed(from: Point, to: Point, room: number) {
    const { x, y, hx, hy } = this.site,
      [length, width] = this.lot.map((m) => m * this.life.perMeter) as [number, number];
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
  /** Where the crane reaches to next: by turns to what is needed, and to the building with it. */
  private lift(stage?: BuildingStage) {
    const { lifts, mast, truck, site } = this,
      { place } = this.plan;
    const heaps = (['bars', 'blocks', 'sand', 'gravel'] as const).filter(
        (kind) => stage && lies(kind, stage) && (kind === 'bars' || !BARE.includes(stage)),
      ),
      kind = heaps[Math.floor(this.own(lifts, 31) * heaps.length)]!;
    const [x, y] = !stage
      ? [mast[0] + 9, mast[1] + 6]
      : lifts & 1
        ? (truck?.bed ?? place[kind].at)
        : [
            (this.own(lifts, 32) - 0.5) * (site.long - 3),
            this.middle + (this.own(lifts, 33) - 0.5) * (site.deep - 3),
          ];
    const [dx, dy] = [x - mast[0], y - mast[1]];
    return {
      turn: Math.atan2(dy, dx),
      out: Math.min(Math.hypot(dx, dy), JIB.out),
      load: truck ? 'sand' : kind,
      ...{ rests: !stage, truck: !!stage && !!(lifts & 1) && !!truck },
    };
  }
  private swing(dt: number, stage: BuildingStage, works: boolean) {
    const { crane } = this,
      { swings, travels, eases, holds } = BUILDING.crane;
    // What hangs from it is not left there.
    const rests = !works && !this.load && !this.holds;
    if (rests !== this.aim.rests || (this.aim.truck && !this.truck && !this.holds))
      this.aim = this.lift(rests ? undefined : stage);
    const { aim } = this;
    const [turn, out] = [turnFrom(crane.turn, aim.turn), aim.out - crane.out];
    // As fast as it may go and still come to rest there.
    const gets = (now: number, left: number, most: number) =>
      toward(now, Math.sign(left) * Math.min(most, Math.abs(left) * eases), most * eases * dt);
    crane.speed = gets(crane.speed, turn, swings);
    crane.pace = gets(crane.pace, out, travels);
    crane.turn += crane.speed * dt;
    crane.out += crane.pace * dt;
    if (rests || (!this.holds && (Math.abs(turn) > 0.02 || Math.abs(out) > 0.2))) return;
    // There it lets its hook down, and up again.
    const long = this.between(holds, this.lifts, 34);
    this.holds += dt;
    if (this.holds > long / 2) this.load = this.lifts & 1 && (this.load || !aim.truck || this.truck) ? aim.load : undefined; // prettier-ignore
    if (this.holds < long) return;
    this.lifts++;
    this.holds = 0;
    this.aim = this.lift(stage);
  }
  /** How high its jib is, which goes up with a tower, and its hook, m. */
  private top({ high }: BuildingProgress) {
    return this.site.flat ? Math.max(JIB.up, high + BUILDING.large.over) : JIB.up;
  }
  private hook(top: number) {
    const { holds, lowers } = BUILDING.crane;
    const long = this.between(holds, this.lifts, 34);
    const down = Math.min(1, Math.max(0, Math.min(this.holds, long - this.holds) / lowers));
    return top * (1 - 0.9 * down * down * (3 - 2 * down));
  }

  /** What someone on the building does next, and where: they are where the work has got to. */
  private job(
    ordinal: number,
    i: number,
    many: number,
    { stage, amount, high }: BuildingProgress,
    tries: number,
  ) {
    const { long, deep } = this.site,
      dice = (tag: number) => this.own(ordinal, tag);
    const jobs = JOBS[stage],
      work = jobs[Math.floor(dice(42) * jobs.length)]!;
    // Whoever looks on stands back a bit.
    const off = work === 'lean' ? 2.6 : 1;
    let [u, v, faces] = [0, 0, 0];
    /** Whether the stairs are there, which nobody stands on. */
    const stairs = (u: number) => high > 0 && u > 0.5 && u < 5.1;
    if (['clear', 'pit', 'columns'].includes(stage)) {
      // At the next column, or where one will stand.
      const [[nu, apartU], [nv, apartV]] = [columnsOf(long), columnsOf(deep)];
      const all = (nu + 1) * (nv + 1),
        next = Math.floor(amount * all + (3 + tries) * dice(43)) % all;
      [u, v] = [
        Math.floor(next / (nv + 1)) * apartU + 0.4 - long / 2,
        (next % (nv + 1)) * apartV + 0.4 - deep / 2,
      ];
      const from = Math.atan2(-v, -u) + (dice(44) - 0.5) * 2;
      [u, v] = [u + Math.cos(from) * off, v + Math.sin(from) * off];
      faces = from + Math.PI;
    } else {
      // Along the edge of what is done; on the boards, as there is nothing yet to stand on beyond.
      const edge = (amount - 0.5) * long;
      u = edge + (stage === 'deck' ? -off : off);
      u = Math.min(long / 2 - 0.8, Math.max(0.8 - long / 2, u));
      // Side by side, each with a part of it.
      v = ((i + 0.15 + 0.7 * dice(43)) / many) * (stairs(u) ? deep - 4.5 : deep) - deep / 2;
      // Towards where they go on, or back over it where there is nothing beyond.
      faces = (u < edge && edge < long / 2 - 1.5 ? 0 : Math.PI) + (dice(44) - 0.5) * 0.7;
    }
    v = Math.min(deep / 2 - 0.8, Math.max(0.8 - deep / 2, v));
    if (stairs(u) && v > deep / 2 - 4.5) v = deep / 2 - 5;
    return { at: [u, this.middle + v] as Spot, faces, work };
  }

  /** What one of the hands does next, and where. */
  private send(hands: readonly Hand[], i: number, progress: BuildingProgress) {
    const hand = hands[i]!,
      { truck } = this,
      { hands: many, takes } = BUILDING.truck;
    const others = hands.filter((other) => other !== hand);
    const [ordinal, from] = [hand.been * 16 + i, hand.goal];
    hand.left = this.between(BUILDING.keeps, ordinal, 41);
    hand.bag = false;
    let goal: Pick<Hand, 'faces' | 'work'> & { at: Spot };
    if (hand.top) {
      // Not right beside another, nor do two look on at once; but there may be no room for it.
      let tries = 0;
      const many = hands.filter(({ top }) => top).length;
      do goal = this.job(ordinal + 1024 * tries, i, many, progress, tries);
      while (
        ++tries < 16 &&
        others.some(
          ({ goal: at, top, work }) =>
            apart(at, goal.at) < BUILDING.apart * 1.6 ||
            (top && work === 'lean' && work === goal.work),
        )
      );
    } else {
      const { yard, open, blocks, mixer, beside } = this.plan;
      const all = [...yard.filter(([, , , by]) => !by || lies(by, progress.stage)), ...(BARE.includes(progress.stage) ? open : [])]; // prettier-ignore
      // There are more places than hands, but beside the building there is room for one, and none
      // where a wall of two floors shows (drawings/construction.ts `walls`).
      const wall = progress.high > 4 && this.site.hx + this.site.hy < 0;
      const free = ([at]: Place) =>
        !(wall && at[0] === beside) &&
        !others.some(
          (other) =>
            other.goal === at ||
            (at[0] === beside && (other.goal[0] === beside || other.at[0] < beside + 0.5)),
        );
      let next = hand.been * 3 + i * 2;
      while (!free(all[next % all.length]!)) next++;
      let place = all[next % all.length]!;
      // Sacks go from the truck to the blocks, and from there into the mixer.
      const [has, puts] = [truck?.at.includes(from), blocks.some(([at]) => at === from)];
      const more = truck && others.filter(({ goal, bag }) => bag || truck.at.includes(goal)).length < many; // prettier-ignore
      if (has) place = blocks.find(free) ?? blocks[0]!;
      else if (more) place = truck.at.map((at): Place => [at, [0, -1]]).find(free)!;
      else if (puts && lies('mixer', progress.stage) && free(mixer)) place = mixer;
      hand.bag = has || (puts && place === mixer);
      const [at, [x, y], work] = place;
      goal = { at, faces: Math.atan2(y, x), work };
      if (!work) hand.left = this.between(has || more ? takes : BUILDING.looks, ordinal, 41);
      else if (work !== 'lean') hand.left *= BUILDING.longer;
    }
    hand.been++;
    this.go(hand, goal.at, progress);
    Object.assign(hand, { faces: goal.faces, work: goal.work });
  }

  /**
   * Has somebody go somewhere. Nobody walks through the building nor what lies about: between it and
   * the heaps there is a lane, and everything is reached from there. Those on its floors take the
   * stairs, and come out at its front.
   */
  private go(hand: Hand, goal: Spot, { high }: BuildingProgress) {
    const { front, site, deep, middle } = this,
      { at } = hand;
    const door = 4.2,
      stairs = middle + site.deep / 2 - 2.6;
    const zone = ([x, y]: Spot) =>
      y < -deep ? 'street' : y < front ? 'yard' : Math.abs(x) < site.long / 2 ? 'top' : 'beside';
    /** Where on the lane they come from a place, or go there, and what lies between, both ways. */
    const by = (p: Spot): [along: number, out: Stop[], back: Stop[]] => {
      const where = zone(p),
        kerb: Stop[] = [[PLACE.gate, -deep - 1.2]];
      if (where === 'street') return [PLACE.gate, kerb, kerb];
      // To the blocks by the gate, not along them past whoever stands there.
      if (where !== 'top' || !high) return [Math.min(p[0], PLACE.gate), [], []];
      const [up, front] = [
        [2.8, stairs],
        [door, this.front + 0.2],
      ] as const;
      return [door, [up, [...front, true]], [front, [...up, true]]];
    };
    Object.assign(hand, { goal, work: undefined });
    if (zone(at) === zone(goal) && zone(at) !== 'yard') {
      hand.way = [goal];
      return;
    }
    const [[x, out], [to, , back]] = [by(at), by(goal)];
    // They keep to the right. By the gate nothing is in the way.
    const lane = front - 0.9 + Math.sign(to - x) * 0.3;
    const along: Stop[] = x > 6 && to > 6 ? [] : [[x, lane], [to, lane]]; // prettier-ignore
    hand.way = [...out, ...along, ...back, goal];
  }

  /** How long after the start somebody comes out of the hut, s: one after another. */
  private after(i: number) {
    return i * 3 + this.between([1, 3], i, 46);
  }
  private comeIn(progress: BuildingProgress, works: boolean): Hand[] {
    const { top, yard } = BUILDING.crew,
      { door } = this.plan.place.hut,
      { large } = BUILDING;
    const times = this.site.long > large.long ? large.crew : 1;
    const many = [top, yard].map(([least, most], i) => Math.round(this.between([least, most], i, 51) * (i ? 1 : times))); // prettier-ignore
    const hands = Array.from({ length: many[0]! + many[1]! }, (_, i): Hand => ({
      ...{ top: i < many[0]!, at: door, way: [], goal: door, faces: 0, turn: 0, pace: 0 },
      ...{ left: 0, been: 0, walked: 0, bag: false, inside: !works },
    }));
    for (const [i, hand] of hands.entries()) {
      if (works) {
        this.send(hands, i, progress);
        Object.assign(hand, { at: hand.goal, way: [], turn: hand.faces, bag: false });
      } else hand.left = this.after(i);
    }
    return hands;
  }

  /** Has somebody walk on, or turn to what they do. */
  private move(hand: Hand, i: number, dt: number, hands: readonly Hand[]) {
    const { walk, gains, turns, there, corner, apart: room } = BUILDING;
    const { at, way } = hand;
    // Out from under the floors nobody comes while another who is on the way is right before them.
    const taken = () =>
      way[0]![2] &&
      hands.some(
        (o) => o !== hand && !o.inside && o.way[0] && !o.way[0][2] && apart(at, o.at) < room,
      );
    while (way.length > 1 && apart(at, way[0]!) < corner) {
      if (taken()) return;
      way.shift();
    }
    const [next] = way,
      last = way.length === 1;
    let [goes, far] = [hand.faces, 0];
    if (next) {
      far = apart(at, next);
      if (far <= there) {
        Object.assign(hand, { at: hand.goal, way: [], bag: false });
        return;
      }
      goes = Math.atan2(next[1] - at[1], next[0] - at[0]);
      // Round whoever is in front of them, on the right if they come straight at each other.
      if (!next[2] && !(last && far < corner))
        for (const other of hands) {
          const near = apart(at, other.at);
          if (other === hand || other.inside || other.way[0]?.[2] || near > room) continue;
          const side = turnFrom(goes, Math.atan2(other.at[1] - at[1], other.at[0] - at[0]));
          if (Math.abs(side) < 1.4) goes -= (side > 0.1 ? 1 : -1) * 1.1 * (1 - near / room);
        }
    }
    const off = turnFrom(hand.turn, goes);
    hand.turn += toward(0, off * Math.min(1, 8 * dt), turns * dt);
    let wanted = next ? this.between(walk, i, 47) * Math.max(0, Math.cos(off)) : 0;
    if (last) wanted = Math.min(wanted, 0.1 + far * 1.6);
    hand.pace = toward(hand.pace, wanted, gains * dt);
    const by = Math.min(far, hand.pace * dt);
    const [x, y] = [at[0] + Math.cos(goes) * by, at[1] + Math.sin(goes) * by];
    // Those in the yard step aside for others, but not into the building.
    const edge = this.front - 0.2;
    const passes = !hand.top && at[1] <= edge && Math.abs(x) < this.site.long / 2;
    hand.at = [x, passes ? Math.min(y, edge) : y];
    hand.walked += by;
  }

  /** Whether water stands on the ground there, a curb higher than the street. */
  get wet(): boolean {
    const { life, site } = this;
    return (life.wading?.depth(site.x, site.y) ?? 0) - FLOOD.kerb > WADE.wet;
  }
  step(dt: number, progress: BuildingProgress, works: boolean, flying: boolean, truck?: Unloads) {
    // Coming and going with every day that flies by they would only flicker.
    if (!flying) this.stocked = this.age;
    const { stage, high } = progress;
    if (stage === 'done') {
      delete this.hands;
      return;
    }
    if (craned(stage)) this.swing(dt, stage, works);
    this.hands ??=
      ((this.works = works),
      (this.stage = stage),
      (this.high = high),
      this.comeIn(progress, works));
    const hands = this.hands;
    // The next part of the work is another for them, a truck has those in the yard come, and all go
    // when their hours are over; but nobody drops what they do at once.
    const calls = (all: boolean, some: (hand: Hand) => boolean, tag: number) => {
      if (!all) return;
      for (const [i, hand] of hands.entries())
        if (some(hand)) hand.left = Math.min(hand.left, BUILDING.stops * this.own(hand.been * 16 + i, tag)); // prettier-ignore
    };
    if (!flying) {
      calls(stage !== this.stage || high !== this.high, ({ inside }) => !inside, 52);
      [this.stage, this.high] = [stage, high];
    }
    calls(!!truck && !this.truck, ({ top }) => !top, 53);
    calls(works !== this.works, ({ inside }) => !inside, 54);
    // Whoever is only on the way to something turns back at once.
    const { door } = this.plan.place.hut;
    if (this.works && !works)
      for (const hand of hands) {
        const { way, at, bag } = hand;
        const yard = at[1] < this.front - 0.6 && !way[0]?.[2];
        if (way.length && !bag && (yard || !way.some(([, , under]) => under)))
          this.go(hand, door, progress);
      }
    this.works = works;
    const gone = !truck && this.truck?.at;
    this.truck = truck && (this.truck ?? truck);
    for (const [i, hand] of hands.entries()) {
      // It drove off before they were there.
      if (gone && gone.includes(hand.goal)) this.send(hands, i, progress);
      this.move(hand, i, dt, hands);
      if (hand.way.length || (!works && hand.inside) || (hand.left -= dt) > 0) continue;
      if (works) {
        hand.inside = false;
        this.send(hands, i, progress);
      } else if (hand.goal !== door) this.go(hand, door, progress);
      else {
        hand.inside = true;
        hand.left = this.after(i);
      }
    }
  }

  /** What there is to see of it, from the ground up; `fenced` until its days are over. */
  *agents(progress: BuildingProgress, zoom: number, fenced: boolean): Generator<VisibleAgent> {
    const { site } = this,
      { stage, amount, high } = progress;
    if (fenced) yield this.thing('lot', [0, 0], this.lot, 1, { gate: PLACE.gate });
    const { hut, sand, gravel, blocks, bars, mixer } = this.plan.place,
      near = zoom >= BUILDING.near;
    if (near && lies('bars', stage)) yield this.thing('bars', bars.at, bars.size, 6);
    yield this.thing('building', [0, this.middle], [site.long, site.deep], 2, {
      ...{ stage, amount, high, look: Math.floor(this.own(0, 61) * 60) },
      ...(site.flat && { flat: true }),
    });
    if (stage === 'done') return;
    if (near) {
      yield this.thing('hut', hut.at, hut.size, 3);
      if (lies('blocks', stage)) {
        // More comes every few days, and less is left each day until then.
        const left = (tag: number, every: number) =>
          1 - (0.75 * ((this.stocked + Math.floor(this.own(0, tag) * every)) % every)) / every;
        const heap = ({ at, size }: { at: Spot; size: Spot }, left: number) =>
          [at, [size[0] * Math.sqrt(left), size[1] * Math.sqrt(left)]] as const;
        if (lies('sand', stage)) {
          yield this.thing('sand', ...heap(sand, left(62, 4)), 4, { amount: left(62, 4) });
          yield this.thing('gravel', ...heap(gravel, left(63, 5)), 5, { amount: left(63, 5) });
          yield this.thing('mixer', mixer.at, mixer.size, 8);
        }
        yield this.thing('blocks', blocks.at, blocks.size, 7);
      }
    }
    if (craned(stage)) {
      const { turn, out } = this.crane,
        top = this.top(progress);
      const faces: Spot = [Math.cos(turn), Math.sin(turn)];
      yield this.thing(
        'crane',
        this.mast,
        [JIB.back + JIB.out, 1.5],
        9,
        { amount: out / JIB.out, high: this.hook(top), ...(top > JIB.up && { top }), ...(this.load && { load: this.load }) }, // prettier-ignore
        faces,
      );
    }
    if (near)
      for (const [i, hand] of (this.hands ?? []).entries())
        if (!hand.inside && !hand.way[0]?.[2]) yield this.person(hand, 16 + i, high);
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
  private person(
    { at, faces, turn, way, work, walked, bag, top }: Hand,
    ordinal: number,
    high: number,
  ): VisibleAgent {
    const flap = way.length ? walkFlap(walked, BUILDING.stride) : 0;
    // Nobody begins before they have turned to it.
    const begins = !way.length && Math.abs(turnFrom(turn, faces)) < 0.4;
    const look: PersonLook = {
      ...{ figure: 'adult', paint: Paint.orange, lateral: 0, back: 0, flap, kind: 'crew' },
    };
    // Up on the floor that is being built, unless they are at its foot already.
    const up = top && at[1] > this.front ? high : 0;
    const { side: _side, ...place } = this.at(at, [Math.cos(turn), Math.sin(turn)], ordinal);
    return {
      ...{ ...place, kind: 'person', flap, people: [look], stays: true },
      ...{ builds: true, fieldLabel: 'Construction worker (simulated)' },
      ...{ ...(begins && work && { work }), ...(bag && { bag }), ...(up && { up }) },
    };
  }
}

/** What the sites need of the world (life/simulate.ts `LifeWorld`). */
export type ConstructionWorld = {
  readonly service: Pick<ServiceVehicles, 'send' | 'cancel' | 'remove' | 'bodyOf'>;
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
      for (const site of sites)
        site.step(dt, this.progress(site), works && !site.wet, flying, this.unloads(site));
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
    run.loading = true;
    this.truck = { run, to: watched };
  }
  /** Where the truck that stands at a site is unloaded. */
  private unloads(site: Site): Unloads | undefined {
    const { run, to } = this.truck ?? {};
    if (!run?.life || to !== site || run.standing === undefined) return;
    const body = this.world.service.bodyOf(run);
    return body && site.unloads(body, run.life);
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

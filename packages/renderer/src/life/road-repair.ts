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
import {
  apart,
  give,
  handAt,
  HANDS,
  idles,
  stepHand,
  type Hand,
  type Spot,
  type Task,
} from './crew-hands';
import { homely } from './errands';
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
import type { RepairThing, WorksEnv } from './street-works';
import { Paint, VEHICLES } from './vehicles';

export const REPAIR = {
  /**
   * What they do through their working hours, by when each part begins, 0-1. They cut the street
   * open, dig, fill it with gravel, roll it flat, and let the traffic through again.
   */
  stages: { cut: 0, dig: 0.16, fill: 0.56, roll: 0.76, open: 0.96 },
  /** By when it is open all along, when the gravel comes, and from when to when the new surface does. */
  opened: 0.05,
  gravel: 0.5,
  surface: [0.8, 0.84],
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
  /** How long they keep at what they do before one may lean on the shovel for a while, or the two
   * with shovels swap, s; how often either comes about. */
  shift: 9,
  leans: 0.3,
  swaps: 4,
  /** How near someone else's place nobody goes, m, and how long they wait for it, s. */
  room: 0.9,
  patience: 20,
  /**
   * In so many tiles a step the crew is there at once, if nobody has seen their streets yet; and how
   * far it looks round the others in a step (`lookAround`), breaths.
   */
  atOnce: 2,
  breaths: 8,
  /** How long the jackhammer stays at one place, s, and how much further on the next is, m. */
  drills: [3, 8],
  drilled: 0.55,
  /** How long the flaggers stand in one place, s, and how much further off the next is, m. */
  stands: 11,
  shuffles: 0.35,
  stride: 0.7,
  /**
   * They come out of the nearest house on their side of the street, no further than so many m from
   * it, or else along the curb from so far off: so long before they begin, h, and so long one after
   * the other, s. Whoever looks later finds them at work, once so much of the pit is open, 0-1. The
   * roller turns into the street in an arc of so many m.
   */
  begun: 0.05,
  early: 1.5 / 60,
  house: 25,
  afar: 35,
  follows: 2.5,
  arc: 1.5,
  /** It turns out of the street behind the next wall there, if that is so near, m. */
  wall: 18,
  /** The roller: m/s at full speed, m/s² as it gets there and slows down, and s before it goes back. */
  rolls: 0.7,
  gathers: 0.45,
  turns: [0.7, 1.6],
} as const;

/** What stands or lies where, m from either end of what is fenced off, and from its sides. */
const PLACE = {
  /** The cones: the slant at both ends, how far apart they are beside it, and how big. */
  slant: 1.2,
  cones: 3.6,
  cone: 0.4,
  flagger: 1.75,
  /** The one at the end where the roller passes while it comes and goes. */
  passes: 0.95,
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
    /** How much of its length is open by now, and has its new surface. */
    opened: from0(0, REPAIR.opened),
    surfaced: from0(...REPAIR.surface),
  };
}
type Progress = NonNullable<ReturnType<typeof repairAt>>;
/** All done, and only waiting for the last cars to be round them. */
const DONE: Progress = { stage: 'open', pit: 0, soil: 0, gravel: 0, opened: 1, surfaced: 1 };
/** And before they begin. */
const EARLY: Progress = { ...DONE, stage: 'cut', opened: 0, surfaced: 0 };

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

/** From where on their `drawSeed`s are counted. */
const HANDS_FROM = 2;
/** The two with a shovel and the one with the jackhammer or a rake come first, then the flaggers. */
const WHO = { flaggers: [3, 4] } as const;

/**
 * Their day: they come out of a house and wait on the curb, close the lane with cones, work, and take
 * the cones away again; and once the traffic is free to go where they were, they go home.
 */
type Part = 'comes' | 'closes' | 'works' | 'opens' | 'goes';

/** Whether the lane is closed by now, and whose turn it is. */
type Flags = Pick<NarrowState, 'placed' | 'turn'>;

/** The crew at one site, and where everything there is. */
class Crew {
  private readonly end: number;
  private readonly curb: number;
  private readonly pit: { from: number; to: number; middle: number; lane: number; width: number };
  /** What part of their day it is, and since when, s. */
  private part: Part = 'comes';
  private age = 0;
  /** Where they come from. */
  private door: Spot = [0, 0];
  /** How far across the next wall is where the roller turns out of the street, m. */
  private behind = Infinity;
  private hands: Hand[] = [];
  /** How far whoever sets out the cones is on their `round`, and from where to where there are any. */
  private leg = 0;
  private coned: Spot = [0, 0];
  /** `at` and `lane` are where it is, along its way past where it stands; it `waits` s before it goes on. */
  private readonly roller: {
    at: number;
    lane: number;
    pace: number;
    passes: number;
    waits: number;
  };
  /** Whether the two with shovels have changed places. */
  private swapped = false;
  /** What whoever has no shovel has in their hands. */
  private tool: 'drill' | 'rake' = 'rake';
  /** Who is on the roller. */
  private driver?: Hand | undefined;
  /** Where the jackhammer is on its way round the pit, how often it has moved on, and s until it does. */
  private readonly drill = { at: 0, moves: 0, left: 0 };
  private time = 0;

  constructor(
    readonly site: RepairSite,
    readonly life: TileLife,
  ) {
    this.end = site.length / 2;
    this.curb = site.width / 2;
    const [from, to] = [PIT - site.dig / 2, PIT + site.dig / 2];
    this.pit = { from, to, middle: PIT, ...laneOf(site.width) };
    this.roller = { at: this.stand, lane: this.pit.lane, pace: 0, passes: 0, waits: 0 };
  }
  /** Where the roller stands while it isn't needed. */
  private get stand() {
    return this.pit.to + PLACE.roller;
  }
  /** How far along its way it is out of sight, beside the house. */
  private get yard() {
    const { arc, wall } = REPAIR;
    const { behind, door, pit } = this;
    const far = behind < wall ? behind + VEHICLES.roller.length / 2 + 0.3 : door[1];
    return this.stand + (arc * Math.PI) / 2 + Math.max(1, far - pit.lane - arc);
  }
  /** The way along the cones, and back onto the curb, a little further along if they take them away. */
  private get round(): readonly Spot[] {
    const row = REPAIR_SITES.inner + PLACE.cone + 0.3;
    const last = this.onCurb(this.part === 'opens' ? 2 : 0).at;
    return [[0.3 - this.end, row], [this.end - 0.3, row], last];
  }
  /** Whether the lane is closed, or is to be as soon as may be. */
  closes(works: boolean): boolean {
    return this.part === 'comes' ? works : this.part !== 'goes';
  }
  /** Whether they have all gone home. */
  get gone(): boolean {
    return this.part === 'goes' && this.hands.every((hand) => this.home(hand));
  }
  private home(hand: Hand) {
    return hand === this.driver || apart(hand.at, this.door) < 0.05;
  }
  /**
   * Where the nearest house on their side comes nearest to them; or if there is none, or something
   * else before it, a place along the curb.
   */
  private house(): Spot {
    const { site, life, curb } = this;
    const middle: Spot = [PIT, curb];
    const out = this.stand + REPAIR.arc;
    this.behind = Infinity;
    const afar: Spot = [PIT - REPAIR.afar, curb + 0.8];
    let door = afar,
      nearest: number = REPAIR.house;
    for (const { kind, water, seating, rings } of life.geo.areas ?? []) {
      const [walls] = rings;
      if (kind !== 'blocked' || water || !walls) continue;
      const home = !seating && homely(walls, life.perMeter, Infinity);
      const ring = walls.map((p): Spot => {
        const [x, y] = [(p.x - site.x) / life.perMeter, (p.y - site.y) / life.perMeter];
        return [x * site.hx + y * site.hy, y * site.hx - x * site.hy];
      });
      ring.forEach(([ax, ay], i) => {
        const [bx, by] = ring[(i + 1) % ring.length]!;
        const wall = ay + ((out - ax) * (by - ay)) / (bx - ax);
        if (ax < out !== bx < out && wall > curb) this.behind = Math.min(this.behind, wall);
        const [x, y] = [bx - ax, by - ay];
        const along = ((middle[0] - ax) * x + (middle[1] - ay) * y) / (x * x + y * y || 1);
        const share = Math.min(1, Math.max(0, along));
        const at: Spot = [ax + x * share, ay + y * share];
        const far = apart(at, middle);
        // Some stand right at the curb.
        if (at[1] > curb - 0.5 && far < nearest) [nearest, door] = [far, home ? at : afar];
      });
    }
    return door;
  }

  /**
   * What the three with tools do at each stage. There is always one to throw the soil on the heap,
   * who gets it from the next, and in the end they throw it all back in from both its ends.
   */
  private tasks({ stage, opened }: Progress, rains: boolean): readonly Task[] {
    const { pit, site, curb, part } = this;
    const { from, to, lane } = pit;
    const own = (tag: number) => sample(site.seed, Math.floor(this.time / REPAIR.shift), tag);
    const waits = [0, 1, 2].map((i) => this.onCurb(i));
    if (part === 'comes' || part === 'goes') return waits;
    const cones: Task = {
      at: this.round[Math.min(2, this.leg)]!,
      ...{ faces: this.leg > 1 ? [0, -1] : AHEAD, straight: this.leg === 1, carries: 'dig' },
    };
    // The flaggers go first.
    const alone =
      !this.leg &&
      this.hands.some((hand, i) => i >= WHO.flaggers[0] && (hand.walks || !hand.task.work));
    if (part === 'closes') return [alone ? waits[0]! : cones, waits[1]!, waits[2]!];
    const aside: Spot = [from - 1.7, curb + 0.4];
    if (rains && part === 'works')
      return [-1.6, 1.6, 0].map((by, i) => ({
        // Whoever only looks on is out of the way there already.
        ...{ at: !i && stage === 'roll' ? aside : [pit.middle + by, curb], faces: [0, -1] },
        carries: i < 2 ? 'dig' : this.tool,
      }));
    if (stage === 'roll' || stage === 'open') {
      // Out of the roller's way, and so is the rake while it comes near.
      const reach = this.roller.at - from > 2.6;
      return [
        part === 'opens' ? cones : { at: aside, faces: [1, -0.6], work: 'lean' },
        { at: this.beside, faces: [0, -1], carries: 'dig' },
        // Whoever takes the cones away comes by here.
        part === 'opens'
          ? { ...waits[2]!, at: [from + 0.6, waits[2]!.at[1]] }
          : { at: [from - 1.75, lane - 0.4], faces: [1, 0.3], work: reach ? 'rake' : 'lean' },
      ];
    }
    const looks = (_: number, task: Task): Task => ({ ...task, work: 'lean' });
    // Never both at once.
    const rests = [11, 12].find((tag) => own(tag) < REPAIR.leans);
    const digs = (tag: number, task: Task): Task =>
      tag === rests ? looks(tag, task) : { ...task, work: 'dig' };
    if (stage === 'fill')
      return [
        digs(11, {
          at: [from + 0.9, lane - 0.25],
          faces: [-1, 0.45],
          throws: { to: [from + 2.6, lane], what: 'soil' },
        }),
        digs(12, {
          at: [to - 0.9, lane + 0.25],
          faces: [1, -0.45],
          throws: { to: [to - 2.6, lane], what: 'gravel' },
        }),
        // It gets spread from both sides in turn.
        { at: [pit.middle, lane], faces: own(13) < 0.5 ? BACK : AHEAD, work: 'rake' },
      ];
    // They look on until there is something to dig up.
    const digger = (opened < 0.3 ? looks : digs)(11, {
      at: [from + 1, lane - 0.25],
      faces: [1, 0.8],
      throws: { to: [PLACE.soil - this.end, lane], what: 'soil' },
    });
    if (stage === 'cut') {
      const { at } = this.drill;
      // Along one edge of the far half and back along the other.
      const [start, long] = [from + 0.45 * site.dig, 0.42 * site.dig];
      const out = at < long;
      return [
        digger,
        { at: [to + 0.7, lane + 0.4], faces: BACK, work: 'lean' },
        {
          at: [start + (out ? at : 2 * long - at), lane + ((out ? -1 : 1) * (pit.width - 0.2)) / 2],
          faces: out ? AHEAD : BACK,
          work: 'drill',
        },
      ];
    }
    const next = digs(12, {
      at: [from + 0.55 * site.dig, lane + 0.3],
      faces: [1, -0.8],
      throws: { to: [from + 2.2, lane + 0.1], what: 'soil' },
    });
    return [
      ...(this.swapped ? [next, digger] : [digger, next]),
      { at: [to + 0.3, lane], faces: BACK, work: 'rake' },
    ];
  }

  /** Beside the roller where it stands, from where one gets on. */
  private get beside(): Spot {
    return [this.stand, this.pit.lane + 1.1];
  }
  /** Where each of them waits beside the street, in the order they stand in there later. */
  private onCurb(i: number): Task {
    const slot = [-1, 0, 1, -2, 2][i]!;
    const carries = i >= WHO.flaggers[0] ? 'stop' : i < 2 ? 'dig' : this.tool;
    const off = Math.min(0.6, Math.max(0.2, this.door[1] - this.curb - 0.4));
    return { at: [PIT + 1.6 * slot, this.curb + off], faces: [0, -1], carries };
  }
  /** What everyone does, those with tools first. */
  private all(progress: Progress, rains: boolean, { placed, turn }: Flags): Task[] {
    const { site, time, part, age, pit, end } = this;
    const tasks = [...this.tasks(progress, rains)];
    WHO.flaggers.forEach((who, i) => {
      const by = i ? 1 : -1;
      const now = Math.floor(time / REPAIR.stands + by / 4);
      const off = (tag: number) => REPAIR.shuffles * (sample(site.seed, now, tag + i) - 0.5);
      if (part === 'comes' || (part === 'goes' && !placed)) tasks.push(this.onCurb(who));
      else
        tasks.push({
          at: [by * (end - (i && part !== 'works' ? PLACE.passes : PLACE.flagger)) + off(21), pit.lane + 0.3 + off(23)], // prettier-ignore
          faces: [by, 0],
          // Whoever goes along the street waits at its start, and the others at its end.
          work: turn === -by ? 'go' : 'stop',
        });
    });
    return tasks.map((task, i) => {
      // Whoever waits furthest along the street comes first, and the flaggers go last.
      const inside =
        part === 'goes'
          ? // Whoever has no shovel went when the roller did.
            i === 2 || (age > i * REPAIR.follows && !(placed && i >= WHO.flaggers[0]))
          : part === 'opens'
            ? i === 2 && this.roller.at >= this.yard
            : part !== 'works' && age <= [2, 2, 1, 3, 0][i]! * REPAIR.follows;
      return inside
        ? { ...task, work: undefined, carries: this.onCurb(i).carries, at: this.door }
        : task;
    });
  }

  /** Where they are if they have just begun, or as if they had been at it for long. */
  private begin(progress: Progress, rolls: boolean) {
    this.door = this.house();
    const comes = progress.opened < REPAIR.begun;
    this.part = comes ? 'comes' : progress.stage === 'open' ? 'goes' : 'works';
    this.age = this.leg = 0;
    this.coned = [-Infinity, comes ? -Infinity : Infinity];
    this.tool = progress.stage === 'cut' ? 'drill' : 'rake';
    // One of them brings the roller.
    const at = comes ? this.yard : rolls ? this.pit.middle : this.stand;
    Object.assign(this.roller, { at, lane: this.pit.lane, pace: 0, waits: 0 });
    return comes || rolls;
  }
  /** On to the next part of their day, once this one is done. */
  private goOn(opens: boolean, placed: boolean) {
    const { round, roller } = this;
    const [first] = this.hands;
    const sets = this.part === 'closes';
    const next = (part: Part) => {
      this.part = part;
      this.leg = 0;
      if (part !== 'closes') this.age = 0;
    };
    if (this.part === 'comes' && placed) next('closes');
    else if (this.part === 'works' && opens) next('opens');
    else if (sets || this.part === 'opens') {
      // The last cones stay until the roller is out.
      const stays = !sets && this.leg === 1 && roller.at < this.yard;
      const at = round[this.leg];
      if (at && !stays && !first!.walks && apart(first!.at, at) < 0.03) this.leg++;
      const along = this.leg > 1 ? Infinity : this.leg ? first!.at[0] + 0.3 : -Infinity;
      this.coned = sets ? [-Infinity, along] : [along, Infinity];
      if (this.leg > 2 && !(sets && this.driver)) next(sets ? 'works' : 'goes');
    }
  }

  step(dt: number, progress: Progress, time: number, rains: boolean, flags: Flags) {
    this.time = time;
    this.age += dt;
    const { site, pit, roller } = this;
    const opens = progress.stage === 'open';
    // Whoever turns the clock to another hour finds them at what they do then.
    if (
      this.part === 'comes' || this.part === 'closes'
        ? progress.opened > 0.2
        : this.part !== 'works' && !opens
    )
      this.hands = [];
    const rolls = progress.stage === 'roll' && !rains;
    const own = (i: number) => drawSeedOf(site.seed, HANDS_FROM + i);
    if (!this.hands.length) {
      const drives = this.begin(progress, rolls);
      this.hands = this.all(progress, rains, flags).map((task, i) => handAt(own(i), task));
      this.driver = drives ? this.hands[1] : undefined;
    }
    const { hands, part } = this;
    // Neither goes before the other has put down what is on their shovel, and the third is out of the way.
    const swaps = !!(Math.floor(time / REPAIR.shift / REPAIR.swaps) & 1) !== this.swapped;
    const both = hands.slice(0, 2);
    let swapping = false;
    if (swaps && part === 'works' && progress.stage === 'dig' && !rains && this.tool === 'rake') {
      if ((swapping = both.every(idles) && !hands[2]!.walks)) this.swapped = !this.swapped;
      else for (const hand of both) if (idles(hand)) hand.rests = 2 * dt;
    }
    const tasks = this.all(progress, rains, flags);
    const tool = progress.stage === 'cut' ? 'drill' : 'rake';
    if (this.tool !== tool) {
      // The other one is by the roller.
      const at: Spot = [pit.to + 0.7, pit.lane - 0.3];
      if (idles(hands[2]!) && hands[2]!.at[0] === at[0]) this.tool = tool;
      else tasks[2] = { at, faces: AHEAD, carries: this.tool };
    }
    const crew = hands.slice(0, 3);
    hands.forEach((hand, i) => {
      if (hand === this.driver) return;
      // They go one after the other, and not where someone still stands, or they would get in each
      // other's way; but for the two who swap. Nobody waits for ever.
      const others = hands.filter((other) => other !== hand && other !== this.driver);
      const { at } = tasks[i]!;
      const waits =
        i < 3 &&
        !(swapping && i < 2) &&
        part === 'works' &&
        apart(at, hand.at) > HANDS.shuffle.within &&
        others.some(
          (other) => crew.includes(other) && (other.walks || apart(at, other.at) < REPAIR.room),
        );
      if (!waits || (hand.waits += dt) > REPAIR.patience) {
        const machine = [-1, 0, 1].map((by): Spot => [roller.at + by, roller.lane]);
        // Two who swap both keep to their right.
        const around = swapping ? [] : others.flatMap((other) => [other.at, other.task.at]);
        give(hand, tasks[i]!, [...around, ...machine]);
        hand.waits = 0;
      }
      stepHand(hand, dt);
    });
    const [, second, third] = hands;
    if (
      part === 'works' &&
      progress.stage === 'cut' &&
      !rains &&
      !third!.walks &&
      (this.drill.left -= dt) < 0
    ) {
      const { drill } = this;
      drill.moves++;
      const [least, most] = REPAIR.drills;
      drill.left = least + (most - least) * sample(site.seed, drill.moves, 15);
      drill.at = (drill.at + REPAIR.drilled) % (0.84 * site.dig);
    }
    // One of them gets on beside it, and down again once it is back; in the end they take it home.
    const rides = part === 'opens' || (part === 'works' && rolls);
    if (rides && !this.driver && idles(second!) && apart(second!.at, this.beside) < 0.03)
      this.driver = second;
    this.roll(dt, part === 'works' && rolls);
    if (!rides && this.driver && roller.at === this.stand) {
      this.driver = undefined;
      hands[1] = handAt(own(1), { at: this.beside, faces: [0, -1], carries: 'dig' });
    }
    this.goOn(opens, flags.placed);
  }
  /** To and fro over the pit, a little to one side each time; else to where it stands, or home. */
  private roll(dt: number, rolls: boolean) {
    const { roller, pit, driver, site, part } = this;
    // It comes in once there are cones.
    if (!driver || (roller.at === this.yard && !(part === 'closes' && this.leg > 2))) return;
    if ((roller.waits -= dt) > 0) return;
    const reach = VEHICLES.roller.length / 2 - 0.3;
    const ends = [pit.from + reach, pit.to + reach] as const;
    const goal = rolls ? ends[roller.passes % 2]! : part === 'opens' ? this.yard : this.stand;
    const left = goal - roller.at;
    const most = Math.min(REPAIR.rolls, Math.sqrt(2 * REPAIR.gathers * Math.abs(left)) + 0.01);
    // One that is called back halfway comes to a stop first.
    const goes = Math.sign(left) * most - roller.pace;
    roller.pace += Math.sign(goes) * Math.min(Math.abs(goes), REPAIR.gathers * dt);
    const by = roller.pace * dt;
    if (Math.abs(left) <= Math.max(0.004, by * Math.sign(left))) {
      Object.assign(roller, { at: goal, pace: 0 });
      const [least, longest] = REPAIR.turns;
      roller.waits = least + (longest - least) * sample(site.seed, ++roller.passes, 16);
      return;
    }
    const slack = (pit.width - VEHICLES.roller.width) / 2;
    const lane = pit.lane + (rolls ? slack * Math.sin(roller.passes * 1.3) : 0);
    roller.lane += (lane - roller.lane) * Math.min(1, Math.abs(by / left));
    roller.at += by;
  }

  /** What there is to see of it, from the ground up: people last, if there isn't room for all. */
  *agents(progress: Progress, zoom: number, placed: boolean) {
    if (placed) yield* this.ground(progress, zoom);
    else if (this.part !== 'comes' && this.part !== 'goes') return;
    if (zoom < REPAIR.near) return;
    for (const [i, hand] of this.hands.entries()) if (!this.home(hand)) yield this.person(i, hand);
  }

  private *ground(progress: Progress, zoom: number): Generator<VisibleAgent, void, void> {
    const { site, life, pit, end, curb, roller, coned } = this;
    // It opens and gets its new surface from one end on.
    const [open, done] = [site.dig * progress.opened, site.dig * progress.surfaced];
    const over = (kind: 'pit' | 'patch', from: number, to: number, amount: number) =>
      this.thing(kind, pit.from + (from + to) / 2, [to - from, pit.width], amount);
    if (progress.surfaced === 1) yield asphaltOver(life, site.section).agent;
    else {
      if (open - done > 0.5) yield over('pit', done, open, progress.pit);
      if (done > 0.5) yield over('patch', 0, done, 1);
    }
    if (zoom < REPAIR.near) return;
    const inner = REPAIR_SITES.inner + PLACE.cone / 2,
      outer = curb - PLACE.cone / 2,
      first = end - PLACE.cone / 2;
    const { soil, gravel } = progress;
    if (soil > 0.03) yield this.heap('soil', PLACE.soil - end, PLACE.soilLength, soil);
    if (gravel > 0.03) yield this.heap('gravel', pit.to + PLACE.gravel, PLACE.gravelLength, gravel);
    // A slant at both ends, from the curb out, then a row along the open lane.
    const cones: Spot[] = [-1, 1].flatMap((by) =>
      [0, 0.5, 1].map((share): Spot => [
        by * (first - PLACE.slant * share),
        outer + (inner - outer) * share,
      ]),
    );
    const side = 2 * (first - PLACE.slant),
      apart = Math.ceil(side / PLACE.cones);
    for (let i = 1; i < apart; i++) cones.push([side * (i / apart - 0.5), inner]);
    for (const at of cones) if (at[0] >= coned[0] && at[0] <= coned[1]) yield this.cone(at);
    if (roller.at >= this.yard) return;
    // It turns out of the street in an arc, and leaves backwards.
    const { arc } = REPAIR;
    const past = Math.max(0, roller.at - this.stand);
    const turned = Math.min(past / arc, Math.PI / 2);
    const spot: Spot = [
      Math.min(roller.at, this.stand) + arc * Math.sin(turned),
      roller.lane + arc * (1 - Math.cos(turned)) + Math.max(0, past - (arc * Math.PI) / 2),
    ];
    const driver: VisibleAgent = {
      ...this.at(spot, [-Math.cos(turned), -Math.sin(turned)], 1),
      ...{ kind: 'vehicle', vehicle: 'roller', paint: Paint.yellow, flap: 0 },
      // Nobody is on it while it only stands there.
      ...(!this.driver && { parked: true }),
    };
    yield driver;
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
    kind: 'pit' | 'soil' | 'gravel' | 'patch',
    along: number,
    size: Spot,
    amount: number,
  ): VisibleAgent {
    const ordinal = { pit: 10, soil: 11, gravel: 12, patch: 13 }[kind];
    return { ...this.at([along, this.pit.lane], AHEAD, ordinal), ...thing(kind, size, amount) };
  }
  private cone(at: Spot): VisibleAgent {
    const ordinal = 20 + Math.round((at[0] + this.end) * 10);
    return { ...this.at(at, AHEAD, ordinal), ...thing('cone', [PLACE.cone, PLACE.cone]) };
  }
  private person(i: number, { at, way, walks, busy, walked, worked, task }: Hand): VisibleAgent {
    const { work, carries, throws } = task;
    const flags = i >= WHO.flaggers[0];
    const flap = walks ? walkFlap(walked, REPAIR.stride) : 0;
    const paint = flags ? Paint.yellow : Paint.orange;
    const look: PersonLook = { figure: 'adult', paint, lateral: 0, back: 0, flap, kind: 'crew' };
    const { side: _side, ...place } = this.at(at, [Math.cos(way), Math.sin(way)], HANDS_FROM + i);
    return {
      ...{ ...place, kind: 'person', flap, people: [look], stays: true },
      fieldLabel: flags ? REPAIR_LABELS.flagger : REPAIR_LABELS.worker,
      ...(work && busy ? { work, worked } : { carries: work ?? carries }),
      ...(throws && {
        throws: {
          ...throws,
          to: tileToLngLat(this.life.tile, spotIn(this.site, this.life, throws.to)),
        },
      }),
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
  /** How far those who are there are: `progress`, or what comes before and after it. */
  private now = DONE;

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
    const early =
      this.hour < this.config.hours.from && this.hour >= this.config.hours.from - REPAIR.early;
    this.now = this.progress ?? (early ? EARLY : DONE);
    const works = this.now.stage !== 'open' && !early;
    const closed: Narrow[] = [];
    const there = new Set<string>();
    // While the days fly by nobody stays anywhere: only the new asphalt gets longer.
    if (flying) crews.clear();
    else
      for (const { crew, life } of plans.values()) {
        if (!crew || !world.owns(life, crew.site)) continue;
        const { id } = crew.site;
        // Whoever has begun sees their day through.
        if (!works && !early && (!crews.has(id) || crew.gone)) continue;
        crews.set(id, crew);
        there.add(id);
        if (crew.closes(works)) closed.push(narrowOf(life, crew.site));
      }
    this.fence(closed);
    for (const [id, crew] of crews) {
      const flags = world.narrows.get(id);
      // Until the last cars are round it, a place stays as it is.
      if (!there.has(id) && !flags?.placed) crews.delete(id);
      else
        crew.step(
          dt,
          this.now,
          this.time,
          rain >= REPAIR.rain,
          flags ?? { placed: false, turn: 0 },
        );
    }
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
    const { world, plans, crews, hour } = this;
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
      if (!loaded.has(life) || !world.owns(life, site)) continue;
      if (!inView(tileToLngLat(life.tile, site))) continue;
      admitted.push(...crew.agents(this.now, zoom, !!state?.placed));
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

/**
 * Water let into one paddy after another, and the carabao that plows them (SPEC.md §4 "Rice plots").
 *
 * Where they all are is a sum over the farm and its clock, as the ground's own is (fronts.ts): the
 * plow goes along one line that takes in the whole round of a farm, lanes, turns and the way from
 * plot to plot, with the animal ahead of it on the same line and the farmer behind. Whoever lets the
 * water in keeps to a list of what they do when. Only what the visitor clicks is remembered.
 */
import { SIZES } from '../../characters';
import { drawSeedOf, sample } from '../../life/exhaust';
import { walkFlap, type PersonLook } from '../../life/people';
import type { VisibleAgent } from '../../life/simulate';
import { Paint, VEHICLES } from '../../life/vehicles';
import type { Drawn, Figure } from '../../drawings/stamps';
import { between, easeOut, faded } from '../../touch/ink';
import type { LiveTouch, Pen } from '../../touch/touches';
import { drawRing, RING } from '../../wildlife/frog-look';
import type { LngLat, WildCue } from '../../wildlife/scene';
import { cornerOf, shiftOf, WORK, type Farm } from '../farms';
import { FIGURES } from '../figures/till';
import { lanesOf } from '../fronts';
import { onTrip, type Trip } from '../commute';
import { fromLand, inFarm, LAND, ofFarm, type Plot, type Spot } from '../land';
import { farmsWith, stand, type Crew, type FieldScene, type Harvest } from '../scene';
import { lookAt, underOf } from '../under';

const sizeOf = (wide: number) => SIZES.filter((from) => wide >= from).length;
/** Up to how much ground to a character, m, each is there. */
const FAR = { people: 5, gate: 1.5, rush: 1.2, traces: 0.55, clods: 0.7, breath: 0.9, mire: 0.7, ring: 1.3 } as const; // prettier-ignore
/** So far out of the view, m, they are left out. */
const OUTSIDE = 6;
/** With fewer people than this share of a crowd some farms do without, 0-1. */
const FEW = 0.6;

export const TEAM = {
  /** How far ahead of the plow the animal goes, and behind it the farmer, m. */
  ahead: 2.3,
  behind: 1.3,
  /**
   * They are drawn larger than they are from afar: so many characters apart at least, across the
   * screen and down it, for each size; and never further than so many m.
   */
  clear: { ahead: [[9.6, 6.2], [6, 3.5], [4, 2.6], [2.6, 1.7], [2, 1]], behind: [[4.5, 3.5], [3.6, 2.6], [2.6, 2], [2, 1.6], [1, 1]], most: 4.2 }, // prettier-ignore
  /** How they go from plot to plot, m/s, and how long before the work there starts they are in place, s. */
  walk: 1.15,
  early: 2,
  /** Round the corners of the dikes, m. */
  round: 0.9,
  /** By a way longer than this, m, they cut across the plots. */
  long: 66,
  /** From the middle of the animal to either end, m: it turns as whatever is so long does on a bend. */
  body: 0.9,
  /** On their way home they go past the plow, which stays there, so far to its side, m. */
  passes: 1.2,
} as const;
/**
 * While the farm rests: the animal is let go after so many s, ambles off to where it wallows, so far
 * into the plot from its corner, m, and is back so many s before they go on. The farmer sits on the
 * dike meanwhile, so far from the corner. How each of them goes there: m/s, how far it is from their
 * middle to either end, and how wide a bend they take to turn, m.
 */
const REST = {
  unhitch: 4,
  amble: [0.55, 0.9, 1.1],
  wallow: [7, 3.4],
  back: 14,
  sits: { at: 3.6, after: 2, walk: [0.9, 0.3, 0.4], back: 7 },
} as const;
/**
 * A click on the animal: it balks for so long, s, falls so far behind, m, and has made up for it so
 * many s after. It turns its head so far, radians. The plow can't wait for it, or the furrow would.
 */
const BALK = {
  slows: 1.4,
  stands: 2,
  over: 6.5,
  lag: 0.7,
  turn: 0.85,
  looks: [0.25, 1.9],
} as const;
/** How long the farmer waves back, s. */
const WAVE = 2.8;
/** How close to somebody a click has to be, m and characters. */
const REACH = { animal: [2, 3], person: [1.1, 2.5] } as const;
/** Now and then on their way: once in so many s with this chance. */
const NOISES = { squelch: [6, 0.5], snort: [43, 0.7] } as const;
/** Cues of the whole crew keep so far apart, s; and a longer gap between frames than this tells of nothing. */
const HUSH = 0.9,
  GAP = 1.5;

export const GATE = {
  /** How far from the corner of its plot, m, at least, and how wide. */
  inset: 2.4,
  wide: 0.9,
  /** Two of them on both sides of the dike keep so far apart, m, or their boards would lie on each other. */
  apart: 4.4,
  /** How long the farmer bends over it, s: so long before it opens, and after. */
  bends: [3.5, 1.4],
  /** How far beside it they stand, m. */
  beside: 1.15,
  walk: 1.15,
  /** They stay with a plot at least this long after its gate opened, s. */
  stays: 6,
  /** While the farm rests: how long before they go round, and how long it takes to shut one, s. */
  sits: 7,
  shuts: 2.6,
  /** How long they take to turn round, s. */
  turns: 0.9,
  /** How often their feet find a new hold as they lift it, s. */
  heaves: 0.55,
} as const;

const COLORS = {
  steel: 0x9db4c2,
  wood: 0xd49f54,
  dark: 0xa87c48,
  rope: 0xc8ab74,
  mud: [0xa87848, 0x85593a, 0xb08a60],
  water: [0xeefaff, 0xa6dcf4, 0x5f9fc6],
  mire: [0xb4c8d2, 0x8199a6, 0x64798a],
  breath: 0xc4c9cc,
  straw: 0xf0c040,
} as const;
const SHIRTS = [Paint.red, Paint.sky, Paint.white, Paint.teal, Paint.orange, Paint.cream, Paint.blue]; // prettier-ignore
/** What the dice are for. */
const Dice = { shirt: 301, paint: 302, few: 303, noise: 304, when: 305, clod: 306, rush: 307, mire: 308 } as const; // prettier-ignore

const clamp = (at: number, least = 0, most = 1) => Math.min(most, Math.max(least, at));
const smooth = (at: number) => clamp(at) ** 2 * (3 - 2 * clamp(at));
const mod = (at: number, by: number) => ((at % by) + by) % by;
const less = ([a, b]: Spot, [c, d]: Spot): Spot => [a - c, b - d];
const plus = ([a, b]: Spot, [c, d]: Spot, times = 1): Spot => [a + c * times, b + d * times];
const apart = (a: Spot, b: Spot) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const unit = ([x, y]: Spot): Spot => {
  const far = Math.hypot(x, y) || 1;
  return [x / far, y / far];
};
/** `way` turned by so much, radians. */
const turned = ([x, y]: Spot, by: number): Spot => {
  const [cos, sin] = [Math.cos(by), Math.sin(by)];
  return [x * cos - y * sin, x * sin + y * cos];
};
/** Part of the way from facing one way to facing another, the shorter way round. */
function turning(from: Spot, to: Spot, share: number): Spot {
  const angle = Math.atan2(from[0] * to[1] - from[1] * to[0], from[0] * to[0] + from[1] * to[1]);
  return turned(from, angle * share);
}
/**
 * How far somebody has come `since` s after they set off for a place `far` m away, that they reach
 * after `takes` s: they get going, and slow down as they arrive.
 */
export function strides(far: number, takes: number, since: number): number {
  const soft = Math.min(1, takes / 3);
  const speed = far / (takes - soft);
  const t = clamp(since, 0, takes);
  if (t < soft) return (speed * t * t) / (2 * soft);
  if (t > takes - soft) return far - (speed * (takes - t) ** 2) / (2 * soft);
  return speed * (t - soft / 2);
}

/** Where somebody is in a farm's own coordinates, and which way they face. */
type Pose = { at: Spot; way: Spot };

/** A line that somebody goes along: its points, and how far along it each is, m. */
class Way {
  readonly far: number[] = [0];
  constructor(readonly spots: readonly Spot[]) {
    for (let i = 1; i < spots.length; i++)
      this.far.push(this.far[i - 1]! + apart(spots[i - 1]!, spots[i]!));
  }
  get length() {
    return this.far.at(-1)!;
  }
  /** So far along it, or straight on from its ends. */
  spot(along: number): Spot {
    const { far, spots } = this;
    let [low, high] = [0, far.length - 1];
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (far[middle]! <= along) low = middle;
      else high = middle;
    }
    const [from, to] = [spots[low]!, spots[high]!];
    return plus(from, unit(less(to, from)), along - far[low]!);
  }
}
/** Whoever is `body` m long either way lies along the line they go. */
const poseOn = (spot: (along: number) => Spot, along: number, body: number): Pose => ({
  at: spot(along),
  way: unit(less(spot(along + body), spot(along - body))),
});
/**
 * The shortest way from one pose to another for whoever takes a bend of `round` m to turn: round on
 * one side or the other, straight on, and round again until they face as they are to.
 */
function bend(from: Pose, to: Pose, round: number): Way {
  const angle = ([x, y]: Spot) => Math.atan2(y, x);
  let least = Infinity;
  let spots: Spot[] = [from.at, to.at];
  for (const first of [1, -1])
    for (const last of [1, -1]) {
      const [a, b] = [
        plus(from.at, turned(from.way, (first * Math.PI) / 2), round),
        plus(to.at, turned(to.way, (last * Math.PI) / 2), round),
      ];
      const across = first === last ? 0 : (2 * round) / Math.max(1e-6, apart(a, b));
      if (across > 1) continue;
      const on = angle(less(b, a)) + first * Math.asin(across);
      const turns = [
        mod(first * (on - angle(from.way)), 2 * Math.PI),
        mod(last * (angle(to.way) - on), 2 * Math.PI),
      ] as const;
      const straight = Math.sqrt(Math.max(0, apart(a, b) ** 2 - (across * apart(a, b)) ** 2));
      const length = round * (turns[0] + turns[1]) + straight;
      if (length >= least) continue;
      least = length;
      const arc = (middle: Spot, start: Spot, turn: number) => {
        const steps = Math.ceil(Math.abs(turn) / 0.2);
        const out = less(start, middle);
        return Array.from({ length: steps + 1 }, (_, i) =>
          plus(middle, turned(out, steps && (turn * i) / steps)),
        );
      };
      const heading: Spot = [Math.cos(on), Math.sin(on)];
      const lands = plus(b, turned(heading, (last * Math.PI) / 2), -round);
      spots = [...arc(a, from.at, first * turns[0]), ...arc(b, lands, last * turns[1])];
    }
  return new Way(spots);
}

/** A corner of the line the plow goes along, how round it is, m, if at all, and what of the work is there. */
type Corner = { at: Spot; round: number; starts?: number; ends?: number };
/** The plow's whole round of a farm, and how far along it each plot's lanes start and end, m. */
export type Round = { way: Way; starts: number[]; ends: number[] };

/** How many samples a corner takes. */
const ARC = 7;
/** Lanes, turns and ways between the plots, one closed line. */
export function roundOf({ order }: Pick<Farm, 'order'>): Round {
  const { lane } = WORK.plow;
  // Where the lanes of each plot start and end.
  const lines = order.map((plot) => {
    const { at, size } = plot;
    const [far, side] = cornerOf('plow', plot);
    const { count, wide } = lanesOf(size, lane);
    const y = (k: number) => at[1] + (side ? size[1] - (k + 0.5) * wide : (k + 0.5) * wide);
    // It turns so short of the edge that round the bend is as far as to the edge and back.
    const short = (Math.PI / 2 - 1) * (wide / 2);
    const end = (k: number, inset = 0) => {
      const right = !!(k & 1) === far;
      return at[0] + (right ? size[0] - inset : inset);
    };
    const corners: Corner[] = [];
    for (let k = 0; k + 1 < count; k++)
      for (const line of [k, k + 1])
        corners.push({ at: [end(k, short), y(line)], round: wide / 2 });
    // In along the first lane, and out along the last.
    const from: Pose = { at: [at[0] + (far ? size[0] : 0), y(0)], way: [far ? -1 : 1, 0] };
    const last = end(count - 1);
    const to: Pose = { at: [last, y(count - 1)], way: [last > at[0] ? 1 : -1, 0] };
    return { plot, corners, from, to };
  });
  const corners: Corner[] = [];
  lines.forEach(({ plot, corners: turns, from, to: out }, i) => {
    const to = out.at;
    corners.push({ at: from.at, round: TEAM.round, starts: i }, ...turns, {
      at: to,
      round: TEAM.round,
      ends: i,
    });
    const next = lines[(i + 1) % lines.length]!;
    const [x, start] = next.from.at;
    if (Math.abs(x - to[0]) < 0.1) return;
    // Along the dike that is the shortest way round.
    const border = plot.row ? plot.at[1] : plot.at[1] + plot.size[1];
    const detour = (y: number) => Math.abs(y - to[1]) + Math.abs(y - start);
    const outer = plot.row ? LAND.deep : 0;
    const y = plot.row === next.plot.row && detour(outer) < detour(border) ? outer : border;
    if (detour(y) + Math.abs(x - to[0]) > TEAM.long) {
      // The next one may lie right behind them: round in a bend, and not about on the spot.
      corners.push(...bend(out, next.from, TEAM.round).spots.map((at) => ({ at, round: 0 })));
      return;
    }
    corners.push({ at: [to[0], y], round: TEAM.round }, { at: [x, y], round: TEAM.round });
  });
  // Where one plot's last lane runs right on into the next one's first there is no corner.
  for (let i = corners.length - 1; i >= 0 && corners.length > 2; i--) {
    const before = corners[mod(i - 1, corners.length)]!;
    if (apart(before.at, corners[i]!.at) > 0.1) continue;
    before.starts ??= corners[i]!.starts;
    before.ends ??= corners[i]!.ends;
    corners.splice(i, 1);
  }
  const spots: Spot[] = [];
  /** Which of the points a corner's bend starts at, and how far before the corner itself that is. */
  const bends: { from: number; short: number; corner: Corner }[] = [];
  corners.forEach((corner, i) => {
    const { at, round } = corner;
    const back = less(corners[mod(i - 1, corners.length)]!.at, at),
      on = less(corners[(i + 1) % corners.length]!.at, at);
    const [u, v] = [unit(back), unit(on)];
    const turn = Math.PI - Math.acos(clamp(u[0] * v[0] + u[1] * v[1], -1, 1));
    const short = Math.min(
      round * Math.min(1, Math.tan(turn / 2)),
      Math.hypot(...back) / 2,
      Math.hypot(...on) / 2,
    );
    bends.push({ from: spots.length, short, corner });
    if (turn < 0.02 || !round) {
      spots.push(at);
      return;
    }
    const radius = short / Math.tan(turn / 2);
    const middle = plus(at, unit(plus(u, v)), Math.hypot(short, radius));
    const first = less(plus(at, u, short), middle),
      last = less(plus(at, v, short), middle);
    for (let k = 0; k < ARC; k++) spots.push(plus(middle, turning(first, last, k / (ARC - 1))));
  });
  spots.push(spots[0]!);
  const way = new Way(spots);
  const [starts, ends]: [number[], number[]] = [[], []];
  for (const { from, short, corner } of bends) {
    if (corner.starts !== undefined)
      starts[corner.starts] = way.far[from + (short > 0.02 ? ARC - 1 : 0)]! - short;
    if (corner.ends !== undefined) ends[corner.ends] = way.far[from]! + short;
  }
  // Where the line closes the first lane may start on its last point.
  if (starts[0]! > ends[0]!) starts[0]! -= way.length;
  return { way, starts, ends };
}

/** Where the whole team is, and what it is at. */
export type Team = {
  plow: Pose;
  animal: Pose;
  farmer: Pose;
  /** How far each has walked, m, for their steps. */
  walked: { animal: number; farmer: number };
  /** They are at the furrow; the farmer has the plow in hand, or sits; and how settled in the mud the animal is, 0-1. */
  works: boolean;
  holds: boolean;
  sits: boolean;
  wallows: number;
};
/** How far ahead and behind they are at some zoom, m. */
export type Gaps = { ahead: number; behind: number };
export function gapsAt({ turned: down }: Pick<Farm, 'turned'>, wide: number, tall: number): Gaps {
  const size = sizeOf(wide),
    { clear } = TEAM;
  const gap = (least: number, room: readonly (readonly number[])[]) =>
    Math.max(least, Math.min(clear.most, room[size]![+down]! * (down ? tall : wide)));
  return { ahead: gap(TEAM.ahead, clear.ahead), behind: gap(TEAM.behind, clear.behind) };
}

/**
 * The way to the plot at `to` from the one before it: where on the line it starts, how long it is, m,
 * and how long it takes, s. To the first one it may take as long as it likes: they leave so many s
 * before the farm's rest is over.
 */
function wayTo({ way, starts, ends }: Round, to: number) {
  const from = ends.at(to - 1)!;
  const round = mod(starts[to]! - from, way.length);
  // Straight on into the next plot is no way at all, and not once round the farm.
  const far = round > way.length - 1 ? 0 : round;
  const { walk, seconds, rest } = WORK.plow;
  const [room, takes] = [walk - TEAM.early, far / TEAM.walk + 1];
  return to
    ? { from, far, takes: Math.min(room, takes), lead: 0 }
    : { from, far, takes, lead: clamp(takes - room, 0, (seconds * rest) / 2) };
}

/** Where the plow and its team are at a moment of the farm's clock; `lag` is how far the animal hangs back, m. */
export function teamAt(farm: Farm, round: Round, time: number, gaps: Gaps, lag = 0): Team {
  const { way, starts, ends } = round;
  const { turn, since, done, rests } = shiftOf(farm, 'plow', time);
  const { walk, rest, seconds } = WORK.plow;
  const on = (along: number) => way.spot(mod(along, way.length));
  const works = rests === undefined && since >= walk;
  const leg = wayTo(round, rests === undefined ? turn : 0);
  /** Until the farm's rest is over, s. */
  const left = rests === undefined ? 0 : (1 - rests) * rest * seconds;
  const along = works
    ? starts[turn]! + done * (ends[turn]! - starts[turn]!)
    : leg.from + strides(leg.far, leg.takes, leg.lead + (left ? -left : since));
  const here = on(along);
  const behind = on(along - gaps.behind);
  const team: Team = {
    // The beam points at the animal that pulls it, and the farmer has it straight ahead.
    plow: { at: here, way: unit(less(on(along + gaps.ahead * 0.8), here)) },
    animal: poseOn(on, along + gaps.ahead - lag, TEAM.body),
    farmer: { at: behind, way: unit(less(here, behind)) },
    walked: { animal: along - lag, farmer: along },
    works,
    holds: true,
    sits: false,
    wallows: 0,
  };
  if (left) takeRest(farm, team, rest * seconds - left, rest * seconds - leg.lead);
  return team;
}
/** The animal goes off to wallow in the corner, and the farmer to sit on the dike, until they are to leave. */
function takeRest({ order }: Farm, team: Team, time: number, leave: number) {
  const { at, size } = order.at(-1)!;
  const { at: here } = team.plow;
  // Into the plot from the corner that they ended in.
  const inward: Spot = [
    here[0] > at[0] + size[0] / 2 ? -1 : 1,
    here[1] > at[1] + size[1] / 2 ? -1 : 1,
  ];
  const corner: Spot = [
    at[0] + (inward[0] < 0 ? size[0] : 0),
    at[1] + (inward[1] < 0 ? size[1] : 0),
  ];
  const off = (along: number, across: number): Spot => [
    corner[0] + inward[0] * along,
    corner[1] + inward[1] * across,
  ];

  /** There and back again: `out` s after the rest began, and back by `back`. */
  const trip = (
    from: Pose,
    to: Pose,
    [speed, body, round]: readonly [number, number, number],
    out: number,
    back: number,
  ) => {
    const [there, home] = [bend(from, to, round), bend(to, from, round)];
    const [going, coming] = [there, home].map(({ length }) => length / speed + 1) as [
      number,
      number,
    ];
    const away = time < back - coming;
    const [way, along] = away
      ? [there, strides(there.length, going, time - out)]
      : [home, strides(home.length, coming, time - back + coming)];
    return {
      // At either end it faces just the way it is to.
      pose: poseOn(
        (far) => way.spot(far),
        along,
        clamp(Math.min(along, way.length - along), 0.02, body),
      ),
      walked: along,
      /** How long they have been there, s, and until they leave. */
      stays: Math.min(time - out - going, back - coming - time),
    };
  };
  const { unhitch, amble, wallow, back, sits } = REST;
  const lies: Pose = { at: off(wallow[0], wallow[1]), way: unit([inward[0], inward[1] * 0.35]) };
  const beast = trip(team.animal, lies, amble, unhitch, leave - back);
  team.animal = beast.pose;
  team.walked.animal += beast.walked;
  team.wallows = clamp(beast.stays / 12);
  const seat: Pose = { at: off(sits.at, 0), way: [0, inward[1]] };
  const farmer = trip(team.farmer, seat, sits.walk, sits.after, leave - sits.back);
  team.farmer = farmer.pose;
  team.walked.farmer += farmer.walked;
  team.sits = farmer.stays > 0;
  team.holds = time <= sits.after || time >= leave - sits.back;
}

/** How they go home and come back: they leave the plow where it is, and pass beside it. */
function onWay({ plow, animal, farmer, walked }: Team, trip: Trip): Team {
  const [u, v] = plow.way;
  const by = TEAM.passes * trip.turned;
  const goes = ({ at: [x, y], way }: Pose) => onTrip(trip, [x - v * by, y + u * by], way);
  return {
    plow,
    animal: goes(animal),
    farmer: goes(farmer),
    walked: { animal: walked.animal + trip.walked, farmer: walked.farmer + trip.walked },
    works: false,
    holds: false,
    sits: false,
    wallows: 0,
  };
}

/** What whoever lets the water in does for a while, and where on the dike between the rows, m along it. */
type Errand = {
  does: 'walks' | 'lifts' | 'watches' | 'sits';
  until: number;
  from: number;
  to: number;
  way: Spot;
};
export type Gate = {
  plot: Plot;
  at: Spot;
  /** Into its plot. */
  into: 1 | -1;
  /** Which way along the dike whoever opens it looks at it. */
  way: 1 | -1;
  /** When it opens and shuts, s into the farm's round. */
  opens: number;
  shuts: number;
};
export type Watch = { gates: Gate[]; errands: Errand[]; round: number };

/** All that they do in a round of the farm. */
export function watchOf(farm: Pick<Farm, 'order' | 'border'>): Watch {
  const { seconds, walk, rest } = WORK.fill;
  const { order, border } = farm;
  const round = (order.length + rest) * seconds;
  const gates: Gate[] = [];
  order.forEach((plot, i) => {
    const [far] = cornerOf('fill', plot);
    const place = (inset: number) => plot.at[0] + (far ? plot.size[0] - inset : inset);
    let inset: number = GATE.inset;
    while (gates.some(({ at }) => Math.abs(at[0] - place(inset)) < GATE.apart)) inset += 0.5;
    gates.push({
      plot,
      at: [place(inset), border],
      into: plot.row ? 1 : -1,
      way: 1,
      opens: i * seconds + walk,
      shuts: round,
    });
  });
  gates.forEach((gate, i) => {
    if (i) gate.way = gate.at[0] < gates[i - 1]!.at[0] ? -1 : 1;
  });
  const [first, last] = [gates[0]!, gates.at(-1)!];
  // While the farm rests they go to the end further from where they start again, then to the other,
  // and shut each gate as they come by.
  const places = gates.map(({ at }) => at[0]);
  const ends = [Math.min(...places), Math.max(...places)].sort(
    (a, b) => Math.abs(b - first.at[0]) - Math.abs(a - first.at[0]),
  );
  const tour: Gate[] = [last];
  let here = last.at[0];
  for (const end of ends) {
    const way = Math.sign(end - here);
    const met = gates.filter(
      (gate) =>
        !tour.includes(gate) && (gate.at[0] - here) * way >= 0 && (end - gate.at[0]) * way >= 0,
    );
    tour.push(...met.sort((a, b) => (a.at[0] - b.at[0]) * way));
    here = end;
  }
  // They come back to the first of them the way they went last.
  first.way = (Math.sign(first.at[0] - tour.at(-1)!.at[0]) ||
    Math.sign(tour.at(-1)!.at[0] - (tour.at(-2) ?? last).at[0]) ||
    1) as 1 | -1;

  const beside = (gate: Gate, way: number = gate.way) => gate.at[0] - way * GATE.beside;
  const errands: Errand[] = [];
  const spend = (
    does: Errand['does'],
    until: number,
    way: Spot,
    to = errands.at(-1)?.to ?? beside(first),
  ) => {
    const from = errands.at(-1)?.to ?? to;
    errands.push({ does, until, from, to, way });
  };
  const [before, after] = GATE.bends;
  gates.forEach((gate, i) => {
    const face: Spot = [gate.way, 0],
      field: Spot = [0, gate.into];
    if (!i) spend('sits', gate.opens - before - 2, field);
    spend('watches', gate.opens - before, i ? face : field);
    spend('lifts', gate.opens + after, face);
    const next = gates[i + 1];
    if (!next) {
      spend('watches', (i + 1) * seconds, field);
      return;
    }
    const far = Math.abs(beside(next) - beside(gate));
    const due = next.opens - before - 0.5;
    const leaves = Math.max(gate.opens + GATE.stays, due - far / GATE.walk - 1);
    spend('watches', leaves, field);
    spend('walks', due, [next.way, 0], beside(next));
  });
  let clock = order.length * seconds + GATE.sits;
  spend('sits', clock, [0, last.into]);
  let [stood, way] = [beside(last), last.way as number];
  const stops = tour.map((gate, i) => {
    if (i) way = Math.sign(gate.at[0] - tour[i - 1]!.at[0]) || way;
    const to = i ? beside(gate, way) : stood;
    const far = Math.abs(to - stood);
    stood = to;
    return { gate, to, way, far };
  });
  const all = stops.reduce((sum, { far }) => sum + far, Math.abs(beside(first) - stood));
  // In time for the next round, however far it is.
  const left = round - clock - 20 - stops.length * (GATE.shuts + 1);
  const speed = Math.max(GATE.walk, all / left);
  for (const { gate, to, way, far } of stops) {
    if (far > 0.01) spend('walks', (clock += far / speed + 1), [way, 0], to);
    spend('lifts', (clock += GATE.shuts), [way, 0]);
    gate.shuts = clock - GATE.shuts / 2;
  }
  const home = Math.abs(beside(first) - stood);
  if (home > 0.01) {
    const back = Math.sign(beside(first) - stood) as 1 | -1;
    spend('walks', (clock += home / speed + 1), [back, 0], beside(first));
  }
  spend('sits', round, [0, first.into]);
  return { gates, errands, round };
}
/** How far into its round the farm is, s. */
export function roundAt(farm: Farm, job: 'fill' | 'plow', time: number): number {
  const { turn, since, rests } = shiftOf(farm, job, time);
  const { seconds, rest } = WORK[job];
  return rests === undefined
    ? turn * seconds + since
    : (farm.order.length + rests * rest) * seconds;
}
/** Where whoever lets the water in is, `at` s into the farm's round. */
export function watcherAt(
  { errands, round }: Watch,
  border: number,
  at: number,
): Pose & Pick<Errand, 'does'> & { walked: number } {
  const i = Math.max(
    0,
    errands.findIndex(({ until }) => at < until),
  );
  const errand = errands[i]!,
    before = errands[mod(i - 1, errands.length)]!;
  const starts = i ? before.until : 0;
  const { from, to, does, way, until } = errand;
  const walked = strides(Math.abs(to - from), until - starts, at - starts);
  const along = does === 'walks' ? from + Math.sign(to - from) * walked : to;
  // The round starts as it ended.
  const old = i || round ? before.way : way;
  return {
    does,
    at: [along, border],
    way: turning(old, way, smooth((at - starts) / GATE.turns)),
    walked: does === 'walks' ? walked : 0,
  };
}
/** How far open a gate is, 0-1, `at` s into the farm's round. */
export const openness = ({ opens, shuts }: Gate, at: number) =>
  Math.min(smooth((at - opens) / 1.1 + 0.5), 1 - smooth((at - shuts) / 1.1 + 0.5));

/** One meter along the farm and one across it as the ground has them there, m east and south. */
type Axes = { at: LngLat; along: Spot; across: Spot };
function axesOf({ ground }: FieldScene, farm: Farm, at: Spot): Axes {
  const on = (spot: Spot) => fromLand(inFarm(farm, spot));
  const here = on(at);
  return {
    at: ground.mapIn(farm, at),
    along: less(on([at[0] + 1, at[1]]), here),
    across: less(on([at[0], at[1] + 1]), here),
  };
}
/** Puts a mark so far along and across from the pen's place, m. */
const marker =
  ({ mark, wide, tall }: Pen, { along, across }: Axes) =>
  (glyph: string, [a, b]: Spot, color: number) =>
    mark(
      glyph,
      (a * along[0] + b * across[0]) / wide,
      (a * along[1] + b * across[1]) / tall,
      color,
    );

/** A plank in the dike between two posts, or beside the gap where it was, and the water in there. */
function drawGate(pen: Pen, axes: Axes, farm: Farm, { way }: Gate, open: number) {
  const put = marker(pen, axes);
  const down = farm.turned;
  const step = down ? pen.tall : pen.wide;
  const at = (chars: number): Spot => [chars * step, 0];
  const small = pen.wide >= SIZES[2];
  const inner = small ? 1 : Math.max(1, Math.round(GATE.wide / step));
  const slid = Math.round(open * (inner + 1)) * way;
  for (let i = 0; i < inner; i++)
    put(
      small || down ? '~' : i & 1 ? '-' : '~',
      at(i - (inner - 1) / 2),
      COLORS.water[open > 0.5 ? 0 : 2],
    );
  // Lifted out, it lies along the dike, on the far side of whoever did it.
  if (!small || !open)
    for (let i = 0; i < inner; i++)
      put(down ? 'H' : '=', at(i - (inner - 1) / 2 + slid), open > 0.5 ? COLORS.dark : COLORS.wood);
  if (small) return;
  for (const side of [-1, 1]) put('+', at((side * (inner + 1)) / 2), COLORS.wood);
}
/** Water through the gate: it gushes at first, `since` s ago, and later only trickles. */
function drawRush(
  pen: Pen,
  axes: Axes,
  farm: Farm,
  { into }: Gate,
  seed: number,
  since: number,
  strength: number,
  time: number,
) {
  const put = marker(pen, axes);
  const far = Math.min(0.8 + 1.3 * since, 0.9 + 3.4 * strength);
  const count = Math.round((pen.wide < SIZES[1] ? 16 : pen.wide < SIZES[2] ? 9 : 4) * strength + 1);
  for (let i = 0; i < count; i++) {
    const beat = time * (0.55 + 0.5 * strength) + sample(seed, i, Dice.rush);
    const age = mod(beat, 1);
    const dice = sample(seed, i + 64 * mod(Math.floor(beat), 1024), Dice.rush) - 0.5;
    const out = 0.35 + far * easeOut(age, 1.6);
    const spot: Spot = [dice * (GATE.wide * 0.8 + 0.95 * out), into * out];
    const glyph = age < 0.22 ? (farm.turned ? '=' : ':') : age < 0.6 ? '~' : age < 0.85 ? '-' : "'";
    put(glyph, spot, COLORS.water[age < 0.3 ? 0 : age < 0.7 ? 1 : 2]);
  }
  // It wells up where it comes in.
  if (strength > 0.4) put(mod(time * 2.3, 1) < 0.5 ? 'o' : '*', [0, into * 0.35], COLORS.water[0]);
}

/** What the visitor did, and when (`FieldScene.time`). */
type Click = { at: LngLat; since: number };
type Frame = {
  scene: FieldScene;
  added: VisibleAgent[];
  touches: LiveTouch[];
  cues: WildCue[];
  poked: LngLat | undefined;
};

/** Whoever is on their way to the field or home from it. */
const LABELS = {
  farmer: 'Farmer on the way (simulated)',
  carabao: 'Carabao on the way (simulated)',
} as const;

const steadily = (seed: number, tag: number, among: readonly number[]) =>
  among[Math.floor(sample(seed, 0, tag) * among.length)]!;

export class Till implements Crew {
  readonly commutes = true;
  private rounds = new WeakMap<Farm, Round>();
  private watches = new WeakMap<Farm, Watch>();
  /** What each farm's clock said in the last frame, s, by its key: what happened since is heard once. */
  private clocks = new Map<number, number>();
  /** When the crew was last heard, shared s. */
  private heard = -Infinity;
  private poked: LngLat | undefined;
  /** By the farm's key: who was clicked last. */
  private balks = new Map<number, Click>();
  private waves = new Map<number, Click>();
  private ripples: Click[] = [];

  update(scene: FieldScene): Harvest {
    const { clocks, poked } = this;
    this.poked = undefined;
    const frame: Frame = { scene, added: [], touches: [], cues: [], poked };
    this.clocks = new Map();
    for (const clicks of [this.balks, this.waves])
      for (const [key, { since }] of clicks)
        if (scene.time - since > BALK.over || scene.time < since) clicks.delete(key);
    if (scene.wide > FAR.people) return {};
    for (const farm of farmsWith(scene, 'fill', 'plow')) {
      const time = scene.worked(farm);
      const last = clocks.get(farm.key);
      const past = last !== undefined && time >= last && time - last < GAP ? time - last : 0;
      this.clocks.set(farm.key, time);
      if (farm.job === 'fill') this.water(frame, farm, time, past);
      else this.plow(frame, farm, time, past);
    }
    this.ripple(frame);
    const { added, touches, cues } = frame;
    return { added, touches, cues };
  }

  /** Water let into the plots of a farm, one after another. */
  private water(frame: Frame, farm: Farm, time: number, past: number) {
    const { scene, touches } = frame;
    const { wide } = scene;
    let watch = this.watches.get(farm);
    if (!watch) this.watches.set(farm, (watch = watchOf(farm)));
    const at = roundAt(farm, 'fill', time);
    const out = scene.out(farm);
    if (wide < FAR.gate)
      watch.gates.forEach((gate, i) => {
        const axes = axesOf(scene, farm, gate.at);
        if (!this.near(scene, axes.at)) return;
        const open = openness(gate, at);
        const since = at - gate.opens;
        const id = drawSeedOf(farm.seed, 16 + i);
        touches.push({
          ...STILL,
          id,
          at: axes.at,
          draw: (pen) => drawGate(pen, axes, farm, gate, open),
        });
        if (open < 0.4 || !out || wide > FAR.rush) return;
        const { seconds, walk } = WORK.fill;
        const strength =
          Math.max(0.12, 1 - smooth((since / (seconds - walk) - 0.35) / 0.65)) * open;
        const seed = drawSeedOf(farm.seed, 32 + i);
        touches.push({
          ...STILL,
          id: seed,
          at: axes.at,
          draw: (pen) =>
            drawRush(pen, axes, farm, gate, seed, Math.max(0, since), strength, scene.time),
        });
      });
    if (!out || this.missing(scene, farm)) return;
    const opened = watch.gates.find(({ opens }) => at >= opens && at - past < opens);
    if (opened && !scene.trip(farm))
      this.hear(frame, 'gate', drawSeedOf(farm.seed, 0), axesOf(scene, farm, opened.at).at);

    const trip = scene.trip(farm);
    const stands = watcherAt(watch, farm.border, at);
    const farmer = { ...stands, ...onTrip(trip, stands.at, stands.way) };
    const spot = scene.ground.mapIn(farm, farmer.at);
    if (!this.near(scene, spot)) return;
    const wave = this.clicked(frame, this.waves, farm, farmer.at, REACH.person, WAVE);
    let { way } = farmer;
    const does = trip ? 'walks' : farmer.does;
    if (wave)
      // They look up at whoever it was.
      way = turning(
        way,
        unit(less(this.inFarm(scene, farm, wave.at), farmer.at)),
        this.bump(scene.time - wave.since, WAVE),
      );
    const wears: Figure[] = wave
      ? []
      : does === 'lifts'
        ? [FIGURES.lifts]
        : does === 'watches'
          ? [FIGURES.leans]
          : does === 'walks'
            ? [FIGURES.shovel]
            : [];
    const walks = does === 'walks' && !wave;
    frame.added.push(
      this.person(
        scene,
        farm,
        { at: farmer.at, way },
        {
          figure: does === 'sits' && !wave ? 'seated' : 'adult',
          // Whoever stands still for a while turns to look round, but not with a gate in hand.
          flap: walks
            ? walkFlap(farmer.walked + (trip?.walked ?? 0), 0.7)
            : does === 'lifts'
              ? 2 * (Math.floor(at / GATE.heaves) & 1)
              : 0,
          wears,
          ...(wave && { pose: 'hail' }),
        },
        trip
          ? LABELS.farmer
          : does === 'sits'
            ? 'Farmer resting on the dike (simulated)'
            : 'Farmer letting water into the paddies (simulated)',
      ),
    );
  }

  /** A carabao before a plow, and the farmer behind it. */
  private plow(frame: Frame, farm: Farm, time: number, past: number) {
    const { scene, added, touches } = frame;
    const { wide, tall, ground } = scene;
    if (this.missing(scene, farm)) return;
    let round = this.rounds.get(farm);
    if (!round) this.rounds.set(farm, (round = roundOf(farm)));
    const gaps = gapsAt(farm, wide, tall);
    const known = this.balks.get(farm.key);
    const trip = scene.trip(farm);
    const teamWith = (lag?: number) => {
      const team = teamAt(farm, round, time, gaps, lag);
      return trip ? onWay(team, trip) : team;
    };
    let team = teamWith(known && lagAt(scene.time - known.since));
    const { seed } = farm;
    const lies = (): VisibleAgent => ({
      kind: 'person',
      ...stand(ground, farm, team.plow.at, team.plow.way),
      flap: 0,
      drawSeed: drawSeedOf(seed, 2),
      stays: true,
      drawn: this.tackle(scene, farm, team),
      fieldLabel: 'Plow (simulated)',
    });
    const small = sizeOf(wide) === SIZES.length;
    // It stays in its furrow while they are at home.
    if (!scene.out(farm)) {
      team = { ...team, holds: false };
      if (!small && this.near(scene, ground.mapIn(farm, team.plow.at))) added.push(lies());
      return;
    }
    if (!trip && !this.near(scene, ground.mapIn(farm, team.plow.at), 14)) return;
    const id = drawSeedOf(seed, 1);
    const balk = this.clicked(frame, this.balks, farm, team.animal.at, REACH.animal, BALK.over);
    const snorts = !!balk && balk.since === scene.time;
    if (balk && !known) team = teamWith(lagAt(scene.time - balk.since));
    const { animal, farmer } = team;
    let { way } = animal;
    if (balk) {
      const age = scene.time - balk.since;
      const [from, to] = BALK.looks;
      const click = this.inFarm(scene, farm, balk.at);
      const [dx, dy] = less(click, animal.at);
      const side = way[0] * dy - way[1] * dx < 0 ? -1 : 1;
      way = turned(way, side * BALK.turn * this.bump(age - from, to - from));
    }
    const at = ground.mapIn(farm, animal.at);
    added.push({
      kind: 'person',
      vehicle: 'carabao',
      paint: steadily(seed, Dice.paint, VEHICLES.carabao.paints),
      ...stand(ground, farm, animal.at, way),
      side: ground.mapIn(farm, plus(animal.at, [-way[1], way[0]])),
      // Its steps tell that it walks, however slow it is (drawings/movers/known.ts `restOf`).
      flap: Math.floor(team.walked.animal / 0.25) & 1,
      drawSeed: id,
      stays: true,
      fieldLabel: trip
        ? LABELS.carabao
        : team.holds
          ? 'Carabao plowing (simulated)'
          : 'Carabao wallowing (simulated)',
    });
    // The farmer waves too, whoever of them was clicked.
    const wave =
      this.clicked(frame, this.waves, farm, farmer.at, REACH.person, WAVE) ??
      (balk && scene.time - balk.since < WAVE ? balk : undefined);
    if (!small)
      added.push(
        this.person(
          scene,
          farm,
          farmer,
          {
            figure: team.sits && !wave ? 'seated' : 'adult',
            flap: team.sits ? 0 : walkFlap(team.walked.farmer, 0.7),
            wears: team.holds && !wave ? [FIGURES.holds] : [],
            ...(wave && { pose: 'hail' }),
          },
          trip
            ? LABELS.farmer
            : team.sits
              ? 'Farmer resting on the dike (simulated)'
              : 'Farmer plowing (simulated)',
        ),
      );
    else
      // The margin round either would wipe the other out.
      added.push({
        kind: 'person',
        ...stand(ground, farm, farmer.at, farmer.way),
        flap: 0,
        drawSeed: drawSeedOf(seed, 0),
        stays: true,
        drawn: [{ figure: FIGURES.speck, colors: [COLORS.straw], bare: true }],
        fieldLabel: trip ? LABELS.farmer : 'Farmer plowing (simulated)',
      });
    if (!small) added.push(lies());

    if (team.works && wide < FAR.clods) this.clods(touches, scene, farm, round, time, gaps);
    if (team.wallows && wide < FAR.mire) {
      const axes = axesOf(scene, farm, animal.at);
      const { wallows } = team;
      touches.push({
        ...STILL,
        id: drawSeedOf(seed, 3),
        at: axes.at,
        draw: (pen) => drawMire(pen, seed, wallows, scene.time),
      });
    }

    // Its breath, now and then and when somebody bothers it.
    const [every, chance] = NOISES.snort;
    const slot = Math.floor(time / every);
    const snort = (slot + 0.15 + 0.7 * sample(seed, slot, Dice.when)) * every;
    const breathes = sample(seed, slot, Dice.noise) < chance;
    if (snorts || (breathes && time >= snort && time - past < snort))
      this.hear(frame, 'snort', id, at, snorts);
    const ages = [balk && scene.time - balk.since, breathes ? time - snort : undefined];
    for (const age of ages)
      if (age !== undefined && age >= 0 && age < BREATH.seconds && wide < FAR.breath) {
        const axes = axesOf(scene, farm, animal.at);
        touches.push({
          ...STILL,
          layer: 'over',
          id: drawSeedOf(seed, 4),
          at: axes.at,
          draw: (pen) => drawBreath(pen, axes, way, age),
        });
      }
    if (!team.works) return;
    const [soon, odds] = NOISES.squelch;
    const step = Math.floor(time / soon);
    const squelch = (step + 0.1 + 0.8 * sample(seed, step, Dice.when + 10)) * soon;
    if (sample(seed, step, Dice.noise + 10) < odds && time >= squelch && time - past < squelch)
      this.hear(frame, 'squelch', id, at);
  }

  /** The plow, and up close what it is pulled by: two ropes to the animal, and the handle to the farmer. */
  private tackle(
    { wide, tall }: FieldScene,
    farm: Farm,
    { plow, animal, farmer, holds }: Team,
  ): Drawn[] {
    const share: Drawn = {
      figure: FIGURES.plow,
      colors: [COLORS.steel, COLORS.wood],
      bare: true,
      tall: 0.8,
    };
    if (wide >= FAR.traces) return [share];
    const size = sizeOf(wide);
    // Which way it lies on the screen, and how far apart its characters are along it, m.
    const [x, y] = farm.turned ? [plow.way[1], plow.way[0]] : plow.way;
    const step = 1 / Math.max(Math.abs(x) / wide, Math.abs(y) / tall);
    const parts: Drawn[] = [];
    const rope = (from: number, to: number, right: number, color: number) => {
      for (let far = from; far < to; far += step)
        parts.push({ figure: FIGURES.rope, colors: [color], at: [far, right], bare: true });
    };
    if (holds) {
      const flat = Math.abs(x) > Math.abs(y);
      // From the front of the beam to the animal's rump, as large as each is drawn.
      const [beam, rump, hands, sole] = size
        ? [2.6, flat ? 4 : 2, 2.4, 2.4]
        : flat
          ? [3.6, 5.4, 3, 4]
          : [2.6, 3.4, 3, 2.6];
      const slack = apart(animal.at, plow.at);
      const aside = size ? 0 : Math.abs(x) * tall + Math.abs(y) * 2 * wide;
      for (const side of aside ? [-1, 1] : [0])
        rope(beam * step, slack - rump * step, side * aside, COLORS.rope);
      rope(-(apart(farmer.at, plow.at) - hands * step), -sole * step + step / 2, 0, COLORS.dark);
    }
    return [...parts, share];
  }

  /** What the share throws up to both sides, and what falls back. */
  private clods(
    touches: LiveTouch[],
    scene: FieldScene,
    farm: Farm,
    round: Round,
    time: number,
    gaps: Gaps,
  ) {
    const beat = Math.floor(time / CLODS.every);
    for (let i = 0; i < Math.ceil(CLODS.seconds / CLODS.every); i++) {
      const born = (beat - i) * CLODS.every;
      const age = time - born;
      const dice = (tag: number) => sample(farm.seed, mod(beat - i, 65536), Dice.clod + 10 * tag);
      if (age >= CLODS.seconds || dice(0) > CLODS.share) continue;
      const { plow, works } = teamAt(farm, round, born, gaps);
      if (!works) continue;
      const side = dice(1) < 0.5 ? -1 : 1;
      const flown = easeOut(age / CLODS.lands);
      const out = side * between([0.3, between(CLODS.far, dice(2))], flown);
      const on = between([-0.3, 0.35], dice(3)) + 0.25 * flown;
      const [u, v] = plow.way;
      const axes = axesOf(scene, farm, [
        plow.at[0] + u * on - v * out,
        plow.at[1] + v * on + u * out,
      ]);
      const glyph = flown < 0.5 ? (dice(4) < 0.4 ? '*' : 'o') : flown < 1 ? ';' : '.';
      const color = COLORS.mud[Math.floor(dice(5) * COLORS.mud.length)]!;
      const step = age > CLODS.seconds * 0.7 ? 1 : 0;
      touches.push({
        ...STILL,
        id: drawSeedOf(farm.seed, 64 + i),
        at: axes.at,
        draw: (pen) => pen.mark(glyph, 0, 0, faded(color, step)),
      });
    }
  }

  /** Rings open where the visitor clicks the water. */
  private ripple({ scene, poked, touches }: Frame) {
    const { time, wide, ground, farms } = scene;
    if (poked && wide < FAR.ring) {
      const at = ground.land(poked);
      const wet = farms.some((farm) => {
        const look = lookAt(farm, ofFarm(farm, at), scene.worked(farm));
        return look !== undefined && underOf(look) === 'water';
      });
      if (wet) this.ripples.push({ at: poked, since: time });
    }
    this.ripples = this.ripples
      .filter(({ since }) => time >= since && time - since < RING.seconds + RIPPLE.next)
      .slice(-4);
    for (const { at, since } of this.ripples)
      touches.push({
        ...STILL,
        id: Math.floor(since * 10) % 1e6,
        at,
        draw(pen) {
          drawRing(pen, [0, 0], time - since, RIPPLE.reach);
          drawRing(pen, [0, 0], time - since - RIPPLE.next, RIPPLE.reach * 0.6);
        },
      });
  }

  /** The last click on somebody, if it was within `lasts` s, or the one of this frame. */
  private clicked(
    { scene, poked }: Frame,
    clicks: Map<number, Click>,
    farm: Farm,
    at: Spot,
    [meters, characters]: readonly [number, number],
    lasts: number,
  ): Click | undefined {
    if (
      poked &&
      apart(this.inFarm(scene, farm, poked), at) < Math.max(meters, characters * scene.wide)
    ) {
      // One more while it still minds the last changes nothing, or it would never catch up.
      const known = clicks.get(farm.key);
      if (!known || scene.time - known.since >= lasts)
        clicks.set(farm.key, { at: poked, since: scene.time });
    }
    const click = clicks.get(farm.key);
    return click && scene.time - click.since < lasts ? click : undefined;
  }
  private inFarm = ({ ground }: FieldScene, farm: Farm, at: LngLat) =>
    ofFarm(farm, ground.land(at));
  /** 0-1-0 over `lasts` s. */
  private bump = (age: number, lasts: number) =>
    smooth(age / 0.35) * (1 - smooth((age - lasts + 0.45) / 0.45));

  /** Says what was heard, unless the crew has only just been; `now` in any case. */
  private hear(
    { scene, cues }: Frame,
    kind: WildCue['kind'],
    id: number,
    [lng, lat]: LngLat,
    now = false,
  ) {
    const gone = scene.time - this.heard;
    if (!now && gone >= 0 && gone < HUSH) return;
    this.heard = scene.time;
    cues.push({ kind, id, lng, lat });
  }
  /** Whether nobody is at this farm for want of people (`WildScene.crowd`). */
  private missing = ({ crowd }: FieldScene, { seed }: Farm) =>
    sample(seed, 0, Dice.few) * FEW > crowd;
  /** Whether a place is in the view, or up to so many m beside it. */
  private near(
    { bounds: [west, south, east, north] }: FieldScene,
    [lng, lat]: LngLat,
    by: number = OUTSIDE,
  ) {
    const [x, y] = [by / (111_320 * Math.cos((lat * Math.PI) / 180)), by / 111_320];
    return lng > west - x && lng < east + x && lat > south - y && lat < north + y;
  }
  private person(
    { ground }: FieldScene,
    farm: Farm,
    { at, way }: Pose,
    look: Pick<PersonLook, 'figure' | 'flap' | 'wears' | 'pose'>,
    fieldLabel: string,
  ): VisibleAgent {
    const paint = steadily(farm.seed, Dice.shirt, SHIRTS);
    return {
      kind: 'person',
      ...stand(ground, farm, at, way),
      flap: look.flap,
      people: [{ paint, lateral: 0, back: 0, kind: 'farmer', ...look }],
      drawSeed: drawSeedOf(farm.seed, 0),
      stays: true,
      fieldLabel,
    };
  }

  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    this.poked = undefined;
    this.clocks.clear();
    this.balks.clear();
    this.waves.clear();
    this.ripples = [];
    this.heard = -Infinity;
  }
}

/** What lies on the ground, under whoever walks there, for as long as the frame says so. */
const STILL = { seconds: Infinity, age: 0, layer: 'ground', under: true } as const;
/** Clods: one in so many s with this chance, how far to either side, m, when it lands and is gone, s. */
const CLODS = { every: 0.2, share: 0.75, far: [0.6, 1.15], lands: 0.45, seconds: 1.5 } as const;
/** How far the rings of a click open, characters, and how long after the first the second does, s. */
const RIPPLE = { reach: 6, next: 0.35 } as const;
/** A snort: how long its breath is seen, s, and how far ahead of the animal's middle it starts, m. */
const BREATH = { seconds: 0.9, nose: 1.7 } as const;

/** How far the animal hangs back, m, so long after it was clicked. */
function lagAt(age: number): number {
  const { slows, stands, over, lag } = BALK;
  return lag * smooth(age / slows) * (1 - smooth((age - stands) / (over - stands)));
}
function drawBreath(pen: Pen, axes: Axes, [u, v]: Spot, age: number) {
  const put = marker(pen, axes);
  const t = age / BREATH.seconds;
  const nose = Math.max(BREATH.nose, 6 * pen.wide) + 0.9 * easeOut(t);
  for (const side of [-1, 0, 1]) {
    if (!side && t < 0.3) continue;
    const out = side * (0.18 + 0.5 * t);
    put(
      t < 0.35 ? '~' : t < 0.7 ? "'" : '.',
      [u * nose - v * out, v * nose + u * out],
      faded(COLORS.breath, Math.floor(t * 3)),
    );
  }
}
/** The wet hollow a carabao lies in, `deep` 0-1 of the way there: it glints as the animal shifts. */
function drawMire({ mark, wide, tall }: Pen, seed: number, deep: number, time: number) {
  const [across, down] = [Math.min(9, 2.5 / wide), Math.min(5, 1.75 / tall)].map(
    (at) => at * (0.15 + 0.85 * deep),
  ) as [number, number];
  const beat = time / 4 + sample(seed, 1, Dice.mire);
  const ring = mod(beat, 1) * 1.6;
  for (let y = -Math.ceil(down); y <= down; y++)
    for (let x = -Math.ceil(across); x <= across; x++) {
      const far = Math.hypot(x / across, y / down);
      const dice = sample(seed, (x + 40) * 97 + y, Dice.mire);
      if (far > 0.88 + 0.24 * dice) continue;
      // What it pushed aside lies around it.
      if (far > 0.78) {
        mark(dice < 0.35 ? 'o' : dice < 0.75 ? ':' : '.', x, y, COLORS.mud[dice < 0.5 ? 0 : 1]);
        continue;
      }
      // One soft ring after another goes out from under it.
      const glints = Math.abs(far - ring) < 0.13;
      mark(
        glints || dice < 0.3 ? '~' : dice < 0.55 ? '-' : ' ',
        x,
        y,
        COLORS.mire[glints ? 0 : dice < 0.15 ? 1 : 2],
      );
    }
}

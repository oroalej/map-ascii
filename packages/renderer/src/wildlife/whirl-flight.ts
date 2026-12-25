/**
 * How a whirl of dry leaves goes (leaf-whirls.ts), seen from above: the first few lift off the curb
 * and begin to go round, more are drawn in until they are a loose ring, the inner ones faster; it
 * strays along the street with the wind, slackens and picks up again, and falls apart leaf by leaf,
 * each off along the way it was going. All of it follows from the time and its own dice, laid down as
 * it begins: only a vehicle that drives through it changes anything (`tear`).
 */
import { between } from '../touch/ink';
import type { Litter, Meters } from './drift-curbs';
import type { Street } from './street-corners';

export const WHIRL = {
  /** How long it lives, s; and of that how long it gathers, and how long it takes to fall apart. */
  seconds: [9, 17],
  gathers: [2, 3.2],
  falls: [2.6, 4],
  /** How many leaves are in it at its height. */
  leaves: [8, 18],
  /**
   * How far from its middle its ring is, m; and as drawn at least so many characters, for as long as
   * that is no more than so many m, or nobody could tell the leaves apart.
   */
  ring: [0.85, 1.25],
  least: 3.3,
  most: 2.6,
  /** How far round the leaves of its ring go in a second, radians. */
  round: [2.3, 3.2],
  /** How oval it is, 0-1, and how fast its long side turns, radians a second. */
  oval: [0.05, 0.17],
  turns: 0.4,
  /** How fast it goes along the street, m/s; how far to either side it strays, m; and its small loops. */
  pace: [0.5, 1.1],
  strays: 1,
  loops: [0.15, 0.32],
  /** How hard it blows as it begins and as it ends, of what it does at its height. */
  weak: 0.3,
  /** How often it all but dies, and how much of it is left then; and how much it slackens otherwise. */
  faints: 0.4,
  faint: [0.24, 0.36],
  slack: [0.6, 0.8],
  /** How many leaves it loses on its way, 0-1, and as it all but dies; and how soon new ones come then, s. */
  lost: [0.16, 0.42],
  back: 0.9,
  /** How long a leaf takes from where it lay into the ring, and from there down to the ground, s. */
  joins: [1.2, 2],
  /** And no faster than so many m/s from far off, on the whole of that way. */
  drawn: 1.9,
  lands: [1.1, 1.9],
  /** How far from its middle it still picks one up, m. */
  picks: 3.4,
  /** No leaf goes further than this once it is out of it, m. */
  thrown: 2.4,
  /** How often a leaf shows another face in a second. */
  faces: [3.2, 5.2],
} as const;

/** Leaves that lie at a place on a curb: `out` is the way off the street. */
export type Heap = { at: Meters; out: Meters; litter: Litter };
/** Its own dice, 0-1, one for each tag, or a leaf's. */
type Dice = (tag: number, leaf?: number) => number;

const TAGS = { long: 1, gathers: 2, falls: 3, count: 4, ring: 5, round: 6, way: 7, oval: 8, axis: 9, pace: 10, loop: 11, loops: 12, first: 13, second: 14, third: 15, stray: 16, faints: 17, faint: 18, when: 19, waver: 20, lifts: 30, quits: 31, band: 32, within: 33, from: 34, joins: 35, lands: 36, breathes: 37, breath: 38, heap: 39, along: 40, off: 41, faces: 42, curls: 43, early: 44, late: 45, holds: 46, flung: 47 } as const; // prettier-ignore

/** How near to a heap's own place its leaves lie, m along the curb, and off it into the street. */
const HEAP = { along: [-0.9, 0.9], off: [0.1, 0.95] } as const;
/**
 * Most of its leaves are in its ring, some within that, and the rest trail round it: up to which dice,
 * how far from its middle, and how fast they go round, both of what its ring does. Those within are
 * the fastest.
 */
const RINGS = [
  [0.64, [0.9, 1.08], [1.05, 0.96]],
  [0.8, [0.28, 0.5], [2.1, 1.6]],
  [1, [1.22, 1.6], [0.72, 0.5]],
] as const;
/** So far round from one leaf to the next, radians, however many there are they never crowd on one side. */
const NEXT = Math.PI * (3 - Math.sqrt(5));

const TAU = 2 * Math.PI;
/** So often it is laid down where its middle is, and how hard it blows, s. */
const STEP = 0.1;
/** What is laid down at each: its middle, m east and south; how hard it blows, and that added up. */
const KEPT = 4;

/** From 0 to 1 and still at both ends, 0-1. */
const smooth = (t: number) => {
  const u = Math.min(1, Math.max(0, t));
  return u * u * u * (u * (6 * u - 15) + 10);
};

/** A leaf of it. Times are s since the whirl began. */
export type Whirling = {
  /** Which it is, for the dice of its looks. */
  id: number;
  /** Where it lay, m from the crossing. */
  from: Meters;
  litter: Litter;
  lifts: number;
  joins: number;
  /** When it leaves the ring, and how long it takes to come down. */
  quits: number;
  lands: number;
  /**
   * Its own ring, of that of the whirl; how fast it goes round there, radians a second; where on it it
   * begins; and how that swells and shrinks.
   */
  ring: number;
  round: number;
  begins: number;
  breathes: number;
  breath: number;
  /** How fast it shows another face, a second, and how far its way bends as it comes down, m. */
  faces: number;
  curls: number;
  /** Where a vehicle has flung it, m. */
  flung?: Meters;
};

export class Whirl {
  readonly seconds: number;
  readonly gathers: number;
  /** When it all but dies, or only slackens, s. */
  readonly faints: number;
  /** How large its ring is, m. */
  readonly ring: number;
  readonly leaves: Whirling[] = [];
  private readonly round: number;
  private readonly oval: number;
  private readonly axis: number;
  private readonly pulse: number;
  private readonly kept: Float32Array;

  /**
   * It begins at `from` and goes along a street, both m east and south of the crossing where they are.
   * `size`: how many leaves it may have, 0-1, from the `heaps` that lie about there, and `most` at all.
   */
  constructor(
    private readonly dice: Dice,
    from: Meters,
    street: Street,
    size: number,
    heaps: readonly Heap[],
    most: number = WHIRL.leaves[1],
  ) {
    const { seconds, gathers, falls, ring, round, oval } = WHIRL;
    this.seconds = between(seconds, dice(TAGS.long));
    this.gathers = between(gathers, dice(TAGS.gathers));
    this.ring = between(ring, 0.6 * dice(TAGS.ring) + 0.4 * size);
    this.round = between(round, dice(TAGS.round)) * (dice(TAGS.way) < 0.5 ? 1 : -1);
    this.oval = between(oval, dice(TAGS.oval));
    this.axis = TAU * dice(TAGS.axis);
    this.pulse = TAU * dice(TAGS.waver);
    const falling = between(falls, dice(TAGS.falls));
    this.faints = between([0.46, 0.6], dice(TAGS.when)) * this.seconds;
    const dies = dice(TAGS.faints) < WHIRL.faints && this.seconds > 10.5;
    const left = between(dies ? WHIRL.faint : WHIRL.slack, dice(TAGS.faint));
    this.kept = this.laid(from, street, falling, left);
    this.fill(size, dies, falling, heaps, most);
    for (const leaf of this.leaves) this.settle(leaf, street);
  }

  /** Where its middle goes, and how hard it blows meanwhile. */
  private laid(from: Meters, street: Street, falling: number, left: number): Float32Array {
    const { dice, seconds, gathers } = this;
    const count = Math.ceil((seconds + 4) / STEP) + 3;
    const kept = new Float32Array(count * KEPT);
    const { points, half } = street;
    const far = points.slice(1).reduce((far, [x, y], i) => far + Math.sqrt((x - points[i]![0]) ** 2 + (y - points[i]![1]) ** 2), 0); // prettier-ignore
    const [first, second, third] = [TAGS.first, TAGS.second, TAGS.third].map((t) => TAU * dice(t));
    // Where along the street it begins, and how far to the right of its middle.
    const way = headingOf(points, 0);
    const start = from[0] * way[0] + from[1] * way[1],
      right = from[1] * way[0] - from[0] * way[1];
    const pace = Math.min(
      between(WHIRL.pace, dice(TAGS.pace)),
      Math.max(0.15, (far - Math.max(0, start) - 1) / (0.8 * seconds)),
    );
    const wide = Math.max(0.25, Math.min(WHIRL.strays, half - 0.6 * this.ring));
    const slow = between([7.5, 11], dice(TAGS.stray)),
      loop = between(WHIRL.loops, dice(TAGS.loops)),
      often = between([2.8, 4.2], dice(TAGS.loop));
    let along = start,
      blown = 0;
    for (let i = 0; i < count; i++) {
      const t = i * STEP;
      const dies = smooth((t - seconds + falling) / falling);
      const faint = Math.abs(t - this.faints) < 1.9 ? Math.cos(((t - this.faints) / 1.9) * (Math.PI / 2)) ** 2 : 0; // prettier-ignore
      const blows =
        (WHIRL.weak + (1 - WHIRL.weak) * smooth(t / gathers)) *
        (1 - (1 - WHIRL.weak) * dies) *
        (1 - (1 - left) * faint) *
        (1 +
          0.08 * Math.sin((TAU * t) / 2.9 + first!) +
          0.06 * Math.sin((TAU * t) / 1.7 + second!));
      // It hurries and dawdles, and has nowhere to go any more once it dies.
      const hurry = 1 + 0.32 * Math.sin((TAU * t) / 5.3 + second!) + 0.2 * Math.sin((TAU * t) / 3.1 + third!); // prettier-ignore
      along += pace * hurry * smooth((t - 0.5) / 2.2) * (1 - 0.75 * dies) * STEP;
      blown += blows * STEP;
      const strays = wide * (0.72 * Math.sin((TAU * t) / slow + first!) + 0.28 * Math.sin((TAU * t) / (0.41 * slow) + third!)); // prettier-ignore
      const off = right + (strays - right) * smooth(t / 5.5);
      const turn = (TAU * t) / often + third!,
        loops = loop * smooth(t / 3);
      const [x, y] = middleAt(points, along),
        [ex, ey] = headingOf(points, along);
      kept.set([x - ey * off + loops * Math.cos(turn), y + ex * off + loops * Math.sin(turn), blows, blown], i * KEPT); // prettier-ignore
    }
    return kept;
  }

  /** What is laid down at a time, without a corner in it: `what` of `KEPT`. */
  private at(what: number, t: number): number {
    const { kept } = this;
    const last = kept.length / KEPT - 2;
    const on = Math.min(last - 1e-3, Math.max(0, t / STEP));
    const i = Math.floor(on),
      u = on - i;
    const [b, c] = [kept[i * KEPT + what]!, kept[(i + 1) * KEPT + what]!];
    const a = i ? kept[(i - 1) * KEPT + what]! : 2 * b - c,
      d = kept[(i + 2) * KEPT + what]!;
    return b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)));
  }
  /** Where its middle is, m from the crossing, `t` s after it began. */
  middle(t: number): Meters {
    return [this.at(0, t), this.at(1, t)];
  }
  /** How hard it blows, about 0-1. */
  blows(t: number): number {
    return this.at(2, t);
  }
  /** How large its ring is drawn where a character covers so many meters, m. */
  drawn(wide = 0): number {
    return Math.max(this.ring, Math.min(WHIRL.least * wide, WHIRL.most));
  }

  /** The leaves it will have, each from a heap that it comes by. */
  private fill(size: number, dies: boolean, falling: number, heaps: readonly Heap[], most: number) {
    const { dice, leaves, seconds, gathers, faints } = this;
    const { lost, back } = WHIRL;
    const wants = Math.round(between(WHIRL.leaves, 0.45 * dice(TAGS.count) + 0.55 * size));
    const count = Math.min(most, wants);
    // Few at first, then ever more of them.
    for (let i = 0; i < count; i++)
      this.add(gathers * ((i + 0.6 * dice(TAGS.lifts, i)) / count) ** 0.75, heaps);
    // As it all but dies it loses many, and draws in others once it picks up; else one now and then.
    const share = dies ? lost[1] : lost[0];
    for (const [i, leaf] of [...leaves].entries()) {
      const early = dice(TAGS.early, i) / share;
      if (early >= 1) continue;
      const at = dies ? faints - 1 + 1.3 * early : between([gathers + 1, seconds - falling - 1], early); // prettier-ignore
      if (at < leaf.lifts + leaf.joins) continue;
      leaf.quits = at;
      const again = (dies ? faints + back : at + 0.4) + 1.4 * dice(TAGS.late, i);
      if (again < seconds - falling - 1.5) this.add(again, heaps);
    }
    // At last they are lost one by one, the outer ones first.
    const left = leaves
      .filter(({ quits }) => quits === Infinity)
      .map((leaf) => ({ leaf, holds: 0.7 * dice(TAGS.holds, leaf.id) - leaf.ring }))
      .sort((a, b) => a.holds - b.holds);
    for (const [i, { leaf }] of left.entries()) {
      const at = seconds - falling * (1 - ((i + 0.7 * dice(TAGS.quits, i)) / left.length) ** 0.8);
      leaf.quits = Math.max(leaf.lifts + leaf.joins, at);
    }
  }
  private add(lifts: number, heaps: readonly Heap[]) {
    const id = this.leaves.length;
    const own = (tag: number) => this.dice(tag, id);
    const middle = this.middle(lifts);
    const picked = pick(heaps, middle, own(TAGS.heap));
    if (!picked) return;
    const { at, out, litter } = picked;
    const along = between(HEAP.along, own(TAGS.along)),
      off = between(HEAP.off, own(TAGS.off));
    const [, ring, round] = RINGS.find(([share]) => own(TAGS.band) < share)!;
    const within = own(TAGS.within);
    const [x, y] = [at[0] - out[1] * along - out[0] * off, at[1] + out[0] * along - out[1] * off];
    const far = Math.sqrt((x - middle[0]) ** 2 + (y - middle[1]) ** 2);
    this.leaves.push({
      ...{ id, from: [x, y], litter, lifts, quits: Infinity },
      joins: Math.max(between(WHIRL.joins, own(TAGS.joins)), far / WHIRL.drawn),
      lands: between(WHIRL.lands, own(TAGS.lands)),
      ring: between(ring, within),
      round: this.round * between(round, within),
      begins: this.axis + NEXT * id + 0.7 * (own(TAGS.from) - 0.5),
      breathes: between([2.3, 4.1], own(TAGS.breathes)),
      breath: TAU * own(TAGS.breath),
      faces: between(WHIRL.faces, own(TAGS.faces)),
      curls: own(TAGS.curls),
    });
  }

  /** It leaves the ring when that takes it along the street, rather than over a curb or back. */
  private settle(leaf: Whirling, { points, half }: Street) {
    let best = -Infinity,
      at = leaf.quits;
    for (let i = -3; i <= 3; i++) {
      const t = Math.max(leaf.lifts + leaf.joins, leaf.quits + 0.14 * i);
      const [mx, my] = this.middle(t);
      const [x, y] = this.place({ ...leaf, quits: t }, t + leaf.lands);
      const [nx, ny, off] = nearestOn(points, x, y);
      const goes = (x - mx) * nx + (y - my) * ny;
      const good = 0.35 * goes - 2 * Math.max(0, Math.abs(off) - half) - 0.1 * Math.abs(i);
      if (good > best) [best, at] = [good, t];
    }
    leaf.quits = at;
  }

  /** Where a leaf goes round, m from the crossing. */
  private rounds(leaf: Whirling, t: number, size: number): Meters {
    const { ring, round, begins, breathes, breath } = leaf;
    const loose = 1 - Math.min(1, this.at(2, t));
    const far =
      size *
      ring *
      (1 + 0.42 * loose * loose) *
      (1 + 0.07 * Math.sin((TAU * t) / 2.6 + this.pulse)) *
      (1 + 0.08 * Math.sin((TAU * t) / breathes + breath));
    const turn = begins + round * this.at(3, t),
      axis = this.axis + WHIRL.turns * t;
    const [x, y] = [
      far * (1 + this.oval) * Math.cos(turn - axis),
      far * (1 - this.oval) * Math.sin(turn - axis),
    ];
    const [cos, sin] = [Math.cos(axis), Math.sin(axis)];
    return [this.at(0, t) + x * cos - y * sin, this.at(1, t) + x * sin + y * cos];
  }
  /** The same with its way in from where it lay. */
  private swept(leaf: Whirling, t: number, size: number): Meters {
    const rounds = this.rounds(leaf, t, size);
    const u = (t - leaf.lifts) / leaf.joins;
    if (u >= 1) return rounds;
    const in_ = smooth(u);
    return [
      leaf.from[0] + (rounds[0] - leaf.from[0]) * in_,
      leaf.from[1] + (rounds[1] - leaf.from[1]) * in_,
    ];
  }
  /** Where a leaf is, m from the crossing, `t` s after the whirl began; `size`: how large it is drawn, m. */
  place(leaf: Whirling, t: number, size = this.ring): Meters {
    if (t <= leaf.lifts) return leaf.from;
    if (t <= leaf.quits) return this.swept(leaf, t, size);
    const at = this.swept(leaf, leaf.quits, size),
      just = this.swept(leaf, leaf.quits - 0.02, size);
    let [vx, vy] = [(at[0] - just[0]) / 0.02, (at[1] - just[1]) / 0.02];
    // It keeps its way and loses its speed, down to none as it lies.
    const u = Math.min(1, (t - leaf.quits) / leaf.lands);
    const pace = Math.sqrt(vx * vx + vy * vy);
    const slows = leaf.flung ? 5 : Math.max(3, (pace * leaf.lands) / WHIRL.thrown);
    const gone = (leaf.lands / slows) * (1 - (1 - u) ** slows);
    [vx, vy] = [vx * gone, vy * gone];
    // The air still turns there: its way bends a little.
    const bends = (u * u * (3 - 2 * u) * Math.sign(this.round) * (0.15 + 0.5 * leaf.curls)) / (pace || 1); // prettier-ignore
    let [x, y] = [at[0] + vx, at[1] + vy];
    if (!leaf.flung) {
      const [ex, ey] = [(at[0] - just[0]) / 0.02, (at[1] - just[1]) / 0.02];
      x -= ey * bends;
      y += ex * bends;
      return [x, y];
    }
    const flies = (1 - (1 + u / 0.16) * Math.exp(-u / 0.16)) / (1 - (1 + 1 / 0.16) * Math.exp(-1 / 0.16)); // prettier-ignore
    return [x + leaf.flung[0] * flies, y + leaf.flung[1] * flies];
  }

  /** How many are up at a time. */
  up(t: number): number {
    return this.leaves.reduce(
      (up, { lifts, quits, lands }) => up + +(t >= lifts && t < quits + lands),
      0,
    );
  }
  /** When the last of them lies, s. */
  get ends(): number {
    return this.leaves.reduce((end, { quits, lands }) => Math.max(end, quits + lands), 0);
  }

  /**
   * It is over at `t`: whatever goes round comes down, one leaf after the other within so many s. What
   * has flung them, if anything has, says how far to which side.
   */
  tear(t: number, within: number, flings?: (at: Meters, dice: (n: number) => number) => Meters) {
    for (const leaf of this.leaves) {
      // Those that still lie stay where they are.
      if (leaf.lifts >= t) [leaf.lifts, leaf.quits] = [Infinity, -Infinity];
      if (leaf.quits <= t) continue;
      const own = (tag: number) => this.dice(tag, leaf.id);
      leaf.quits = Math.min(leaf.quits, t + within * own(TAGS.late));
      if (flings) leaf.flung = flings(this.place(leaf, t), (n) => own(TAGS.flung + n));
    }
  }
}

/** One of the heaps near a place, more often one that is near and deep; none if they are few and far. */
function pick(heaps: readonly Heap[], [x, y]: Meters, dice: number): Heap | undefined {
  const weights = heaps.map(({ at, litter }) => {
    const far = (at[0] - x) ** 2 + (at[1] - y) ** 2;
    return far > WHIRL.picks ** 2 * 2 ? 0 : litter.lies * Math.exp(-far / (WHIRL.picks ** 2 / 2));
  });
  let left = dice * weights.reduce((all, one) => all + one, 0);
  if (!left) return undefined;
  return heaps.find((_, i) => (left -= weights[i]!) <= 0);
}

/** So far along a line of points, m, and straight on beyond both its ends. */
export function pointAt(points: readonly Meters[], along: number): Meters {
  let left = along;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1]!, points[i]!];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const long = Math.sqrt(dx * dx + dy * dy) || 1e-6;
    if (left <= long || i === points.length - 1)
      return [a[0] + (dx * left) / long, a[1] + (dy * left) / long];
    left -= long;
  }
  return points[0]!;
}
/** The same, round its bends instead of into them. */
const ROUND = [-2, -1, 0, 1, 2] as const;
function middleAt(points: readonly Meters[], along: number): Meters {
  let [x, y] = [0, 0];
  for (const by of ROUND) {
    const at = pointAt(points, along + by);
    x += at[0] / ROUND.length;
    y += at[1] / ROUND.length;
  }
  return [x, y];
}
export function headingOf(points: readonly Meters[], along: number): Meters {
  const [a, b] = [middleAt(points, along - 1), middleAt(points, along + 1)];
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const long = Math.sqrt(dx * dx + dy * dy) || 1;
  return [dx / long, dy / long];
}
/** Which way a line runs where it is nearest to a place, and how far that is to its right, m. */
function nearestOn(points: readonly Meters[], x: number, y: number): [number, number, number] {
  let near = Infinity,
    best: [number, number, number] = [1, 0, 0];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1]!, points[i]!];
    const long = Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2);
    if (!long) continue;
    const way: Meters = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
    const [dx, dy] = [x - a[0], y - a[1]];
    const along = dx * way[0] + dy * way[1],
      off = dy * way[0] - dx * way[1];
    const beyond = Math.max(-along, 0, along - long);
    const far = Math.sqrt(beyond * beyond + off * off);
    if (far < near) [near, best] = [far, [...way, off]];
  }
  return best;
}

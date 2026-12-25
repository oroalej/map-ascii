/**
 * The leaf showers of the season's first strong winds (SPEC.md §4 "Leaf showers"): a hard gust goes over
 * a few trees that stand near each other and takes their old leaves all at once. They cross the street
 * in one tumbling cloud, thin out, and lie where they come down for a moment. The leaves that any gust
 * loosens are the trees' own (shaders/drawings/trees.ts `leafVertex`).
 */
import { localMetricProjection, TREE_LOOKS } from '@atlas/shared';
import { sample } from '../life/random';
import { SPRAY } from '../life/vehicle-effects';
import { BAMBOO, treeNow } from '../species';
import { between, easeOut, faded } from '../touch/ink';
import type { LiveTouch, Pen } from '../touch/touches';
import { crownsIn, type Crown } from './crowns';
import { Onlookers } from './onlookers';
import { inside, placed } from './plane';
import type { LngLat, Troop, Wild, WildCue, WildScene } from './scene';

export const SHOWERS = {
  /** From how much of the season on there are any (`YearNow.sheds`), and from how hard a wind: the swells
   * of a steady breeze, or more. */
  season: 0.1,
  wind: 0.82,
  /** Until the next, s, at the height of the season; later in it more. The first comes sooner. */
  every: [32, 62],
  first: [3, 9],
  /** From so many m to a character on nobody could tell the leaves apart. */
  far: 2.2,
  /** How many leaves one has at most, and a tree for each m of its crown's radius. */
  leaves: 320,
  each: 17,
  /** Which trees take part: how far from the first, m, how many, how wide they are at least, m. */
  round: 34,
  trees: 7,
  least: 2.4,
  /** How much of its leaves a tree still has to have on it, 0-1. */
  leafy: 0.3,
  /** How fast the gust goes from tree to tree, m/s, and how long a crown goes on letting go, s. */
  front: 11,
  pours: [0.4, 3.2],
  /** How long one is in the air, s, and how far the wind takes it, m, in a wind of 1. */
  falls: [4.2, 8.5],
  goes: [20, 46],
  /** How it slows down as it sinks; how far it swings aside, m, and how often a second it does. */
  sinks: 1.55,
  swings: [0.3, 1.5],
  turns: [0.22, 0.7],
  /** How soon the wind has a leaf that came off at its own pace, s. */
  takes: 0.45,
  /** The eddies that all of them ride in: how far those carry one, m, and how wide they are, m, and
   * how long they last, s. */
  eddies: { far: 2.3, wide: 13, lasts: 4.6 },
  /** How often a second one turns over, and from which share of its way down on it looks small. */
  tumbles: [2.2, 5.6],
  small: [0.45, 0.8],
  /** How many of those that lie there are blown on once more, 0-1, how far, m, and how long that takes, s. */
  scuds: { share: 0.4, far: [0.8, 3.4], takes: 1.1 },
  /** How long it lies there, s, and is dim before it is gone. */
  lies: [3, 9],
  dims: 1.5,
  /** How near a passer-by notices, m, and how many of them show it, 0-1. */
  notice: { reach: 16, chance: 0.8 },
  /** After so long without a frame it is over, s. */
  gap: 2,
  fastest: 13,
} as const;
/** Yellow first of all, then brown, orange and a few that are still green. */
const COLORS = [0xffd84a, 0xffd84a, 0xf2b437, 0xe39a35, 0xd8662c, 0xc9e058];
/**
 * What one looks like as it turns over: its face, its edge, its other face and its edge again. From
 * straight above the high ones are the nearest: they look big, and smaller as they sink.
 */
const TUMBLES = [
  ['&~%-', '%/&~', '@-&\\', '%~@/'],
  ['*~o-', '%~*\\', 'o-*/', '*-%~'],
  ["*~'-", "+'~,", "~*,'", "'-+`"],
] as const;
const LIES = [',', '.', "'", '`', '~'] as const;
const TAGS = { wait: 621, tree: 622, leaf: 623 } as const;

/** A leaf that the wind takes off a tree, or off a roof (roof-sweeps.ts). */
export type Leaf = {
  /** When it comes off and when it is down, s after the shower began; and when it is gone. */
  off: number;
  down: number;
  ends: number;
  /** Where it was in its crown, and how far it goes, m east and south. */
  from: readonly [number, number];
  way: readonly [number, number];
  /** How far that is, m, and for how long of it the wind has the leaf, s. */
  far: number;
  held: number;
  /** How far it swings to its side, m, how fast, radians a second, and where in that it begins. */
  swing: number;
  turn: number;
  phase: number;
  color: number;
  look: number;
  /** How often a second it turns over; and how far it is blown on as it lies there, m, and when, s. */
  tumbles: number;
  scuds: number;
  again: number;
  /** From when on it lies still, s, and where. */
  still: number;
  rests?: [number, number];
};
type Blown = Pick<Leaf, 'off' | 'from'> & {
  dir: readonly [number, number];
  goes: number;
  falls?: readonly [number, number];
  color?: number;
};
export type Shower = {
  /** What its leaves are counted from: its first tree. */
  at: LngLat;
  born: number;
  ends: number;
  id: number;
  leaves: Leaf[];
  /** From when on all of them lie still, s; and how far from its first tree any comes, m. */
  still: number;
  reach: number;
  asked?: true;
};

const PALM = TREE_LOOKS.indexOf('palm');
const isLeafy = (look: number) => look < PALM || look > BAMBOO;
const NOTHING: Wild = {};

/** How fast an eddy turns and how close they are, radians a second and to a m. */
const EDDY = {
  fast: (2 * Math.PI) / SHOWERS.eddies.lasts,
  fine: (2 * Math.PI) / SHOWERS.eddies.wide,
} as const;

/** Where a leaf is so many s after the shower began, m east and south of its first tree. */
export function leafAt(leaf: Leaf, t: number): [number, number] {
  const age = Math.min(t, leaf.down) - leaf.off;
  const gone = 1 - (1 - caught(age) / leaf.held) ** SHOWERS.sinks;
  const [east, south] = leaf.way;
  const { far } = leaf;
  // It leaves its twig where that is, and only then begins to swing; near the ground the air is calmer.
  const loose = Math.min(1, age / 1.4) * Math.min(1, 0.25 + (leaf.down - leaf.off - age) / 2);
  const scud = SHOWERS.scuds;
  const on = leaf.scuds * easeOut((t - leaf.again) / scud.takes);
  const aside = (leaf.swing * loose * Math.sin(leaf.phase + leaf.turn * age)) / far;
  const x = leaf.from[0] + east * (gone + on / far) - south * aside,
    y = leaf.from[1] + south * (gone + on / far) + east * aside;
  // Those that are near each other are carried round by the same eddy.
  const when = EDDY.fast * (leaf.off + age);
  const carried = SHOWERS.eddies.far * loose;
  const [u, v] = [EDDY.fine * leaf.from[0], EDDY.fine * leaf.from[1]];
  return [
    x + carried * Math.sin(v + 0.6 * u + when),
    y + carried * Math.cos(u - 0.4 * v + 0.8 * when),
  ];
}
/** For how long the wind has had a leaf that is off for so long, s: it takes a moment to catch it. */
const caught = (age: number) => age - SHOWERS.takes * (1 - Math.exp(-age / SHOWERS.takes));

export class LeafShowers implements Troop {
  readonly today = true;
  private shower: Shower | undefined;
  private clock = -Infinity;
  private due: number | undefined;
  private serial = 0;
  private readonly others = new Onlookers('leafy');

  update(scene: WildScene): Wild {
    const { clock, year, wind, trees, species, wide, bounds } = scene;
    const gone = clock - this.clock;
    this.clock = clock;
    if (gone < 0 || gone > SHOWERS.gap) this.clear();
    if (this.shower && clock > this.shower.ends) this.shower = undefined;
    const cues: WildCue[] = [];
    if (!this.shower) {
      if (!this.may(scene) || !trees?.length || !species || !year || !wind) {
        this.due = undefined;
        this.others.clear();
        return NOTHING;
      }
      const dice = sample(this.serial + 1, 0, TAGS.wait);
      this.due ??= clock + between(SHOWERS.first, dice);
      // It waits for the next swell of the wind.
      if (clock < this.due || wind.strength < SHOWERS.wind) {
        const changed = this.others.show(scene);
        return changed ? { changed } : NOTHING;
      }
      this.due = clock + between(SHOWERS.every, dice) / Math.max(0.25, year.sheds ?? 0);
      if (!(this.shower = this.begin(scene))) return NOTHING;
      const [lng, lat] = this.shower.at;
      cues.push({ kind: 'shower', id: this.shower.id, lng, lat });
    }
    const { shower } = this;
    const t = clock - shower.born;
    if (!shower.asked && t > 1.6) {
      shower.asked = true;
      // Whoever is under the cloud by now, and not under the trees.
      const middle = shower.leaves.map((leaf) => leafAt(leaf, t)).filter((_, i) => t > shower.leaves[i]!.off); // prettier-ignore
      const mean = (axis: 0 | 1) => middle.reduce((sum, at) => sum + at[axis], 0) / (middle.length || 1); // prettier-ignore
      this.others.ask(scene, placed(shower.at, [mean(0), mean(1)]), SHOWERS.notice);
    }
    const changed = this.others.show(scene);
    const shows = wide <= SHOWERS.far && inside(bounds, shower.at, shower.reach);
    return {
      ...(shows && { touches: touchesOf(shower, t) }),
      ...(shows && t < shower.still && { fastest: SHOWERS.fastest }),
      ...(cues.length && { cues }),
      ...(changed && { changed }),
    };
  }

  clear() {
    this.shower = this.due = undefined;
    this.others.clear();
  }

  /** Whether the season, the street and the view are right for one. */
  private may({ year, wet, rain, wide }: WildScene): boolean {
    return (year?.sheds ?? 0) >= SHOWERS.season && wet <= SPRAY.wet && !rain && wide <= SHOWERS.far;
  }

  private begin(scene: WildScene): Shower | undefined {
    const { clock, bounds, trees, species, year, wind, crowd } = scene;
    const { dir, strength } = wind!;
    const id = ++this.serial;
    const fit = ({ look, radius }: Crown, now: { leaves: number }) =>
      isLeafy(look) && radius >= SHOWERS.least && now.leaves >= SHOWERS.leafy;
    const all = crownsIn(trees!, bounds, species!, year!, SHOWERS.round, fit);
    // The cloud goes with the wind, so its trees are rather on the side of the view it comes from.
    const middle: LngLat = [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2];
    const { to } = localMetricProjection([...middle]);
    let first: Crown | undefined,
      best = -Infinity;
    for (const [i, crown] of all.entries()) {
      if (!inside(bounds, crown.at)) continue;
      const [east, north] = to([...crown.at]);
      const lee = (east * dir[0] - north * dir[1]) / 60;
      const score = 1.6 * sample(id, i, TAGS.tree) - 0.6 * Math.max(-1, Math.min(1, lee)) + 0.04 * crown.radius; // prettier-ignore
      if (score > best) [first, best] = [crown, score];
    }
    if (!first) return;
    const near = localMetricProjection([...first.at]);
    const group = all
      .map((crown) => {
        const [east, north] = near.to([...crown.at]);
        return { crown, east, south: -north, off: Math.hypot(east, north) };
      })
      .filter(({ off }) => off <= SHOWERS.round)
      .sort((a, b) => a.off - b.off)
      .slice(0, SHOWERS.trees);
    const upwind = Math.min(...group.map(({ east, south }) => east * dir[0] + south * dir[1]));
    const leaves: Leaf[] = [];
    const most = Math.round(SHOWERS.leaves * Math.min(1, 0.4 + 0.6 * crowd));
    const wanted = group.map(({ crown }) => crown.radius * SHOWERS.each);
    const share = Math.min(1, most / wanted.reduce((sum, own) => sum + own, 0));
    group.forEach(({ crown, east, south }, which) => {
      const reached = (east * dir[0] + south * dir[1] - upwind) / SHOWERS.front;
      const now = treeNow(year!, crown.kind, crown.seed);
      const turning = species!.kinds[crown.kind]?.turning;
      const count = Math.round(wanted[which]! * share);
      for (let i = 0; i < count; i++) {
        const dice = (tag: number) => sample(id * 64 + which, i, TAGS.leaf + tag);
        const [round, far] = [2 * Math.PI * dice(0), crown.radius * Math.sqrt(dice(1))];
        const off = reached + SHOWERS.pours[1] * dice(2) ** 1.7 + SHOWERS.pours[0] * dice(3);
        const from = [east + Math.cos(round) * far, south + Math.sin(round) * far] as const;
        const goes = between(SHOWERS.goes, dice(5)) * Math.min(1.5, strength);
        const dyed = turning !== undefined && dice(11) < 0.35 + now.turning;
        leaves.push(blownLeaf(dice, { off, from, dir, goes, ...(dyed && { color: turning }) }));
      }
    });
    return showerOf({ at: first.at, id, leaves }, clock);
  }
}

/** One that comes off at `off`, s, from so many m east and south of where all of them begin, and is
 * blown so far that way, m. `falls` is how long that takes, s. */
export function blownLeaf(
  dice: (tag: number) => number,
  { off, from, dir, goes, falls = SHOWERS.falls, color }: Blown,
): Leaf {
  const down = off + between(falls, dice(4));
  const ends = down + between(SHOWERS.lies, dice(7));
  const { scuds } = SHOWERS;
  // They spread out as they go.
  const veer = 0.5 * (dice(6) - 0.5);
  const [cos, sin] = [Math.cos(veer) * goes, Math.sin(veer) * goes];
  const on = dice(15) < scuds.share ? between(scuds.far, dice(16)) : 0;
  const again = between([down, Math.max(down, ends - scuds.takes)], dice(17));
  return {
    ...{ off, down, ends, from, far: goes, held: caught(down - off) },
    way: [dir[0] * cos - dir[1] * sin, dir[1] * cos + dir[0] * sin],
    swing: between(SHOWERS.swings, dice(8)),
    turn: 2 * Math.PI * between(SHOWERS.turns, dice(9)),
    phase: 2 * Math.PI * dice(10),
    color: color ?? COLORS[Math.floor(dice(12) * COLORS.length)]!,
    look: Math.floor(dice(13) * 1000),
    tumbles: between(SHOWERS.tumbles, dice(14)),
    ...{ scuds: on, again, still: on ? again + scuds.takes : down },
  };
}

/** All of them as one shower that begins now. */
export function showerOf(
  { at, id, leaves }: Pick<Shower, 'at' | 'id' | 'leaves'>,
  clock: number,
): Shower {
  // prettier-ignore
  let [ends, still, reach] = [0, 0, 0];
  for (const leaf of leaves) {
    ends = Math.max(ends, leaf.ends);
    still = Math.max(still, leaf.still);
    reach = Math.max(reach, Math.hypot(...leaf.from) + leaf.far + leaf.scuds);
  }
  reach += SHOWERS.eddies.far + SHOWERS.swings[1];
  return { ...{ at, born: clock, ends: clock + ends, id, leaves }, still, reach };
}

/** Those in the air, over everything, and those that have come down, under whoever walks there. */
export function touchesOf({ at, id, leaves }: Shower, t: number): LiveTouch[] {
  const all = { at, seconds: Infinity, age: t, glides: 'apart' } as const;
  const each = (lie: boolean) => (pen: Pen) => {
    for (const leaf of leaves) {
      if (t < leaf.off || t >= leaf.ends || t >= leaf.down !== lie) continue;
      const [east, south] =
        t < leaf.still ? leafAt(leaf, t) : (leaf.rests ??= leafAt(leaf, leaf.still));
      const left = leaf.ends - t;
      const sunk = (t - leaf.off) / (leaf.down - leaf.off) + (leaf.look % 7) / 40;
      const big = pen.wide > 1 ? 1 : 0;
      const size = Math.max(big, sunk < SHOWERS.small[0] ? 0 : sunk < SHOWERS.small[1] ? 1 : 2);
      const turn = Math.floor((t - leaf.off) * leaf.tumbles + leaf.look) & 3;
      const glyph = lie
        ? LIES[leaf.look % LIES.length]!
        : TUMBLES[size]![leaf.look % TUMBLES[size]!.length]![turn]!;
      // Its face shines, and its edge does not.
      const dim = lie ? (left < SHOWERS.dims ? 2 : 1) : turn & 1;
      pen.mark(glyph, east / pen.wide, south / pen.tall, faded(leaf.color, dim));
    }
  };
  return [
    { ...all, id: 2 * id, layer: 'flood', under: true, draw: each(true) },
    { ...all, id: 2 * id + 1, layer: 'over', draw: each(false) },
  ];
}

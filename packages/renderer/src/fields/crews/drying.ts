/**
 * Whoever dries palay along the roads (SPEC.md §4 "Rice plots"): one of them walks up and down a
 * strip and pulls a broad rake after them. When rain is on its way two or three more come running,
 * they push the grain together from both ends and pull a tarp over the heap; once the ground has
 * dried they spread it out again. Between that they are in the nearest house or under a tree. Most
 * strips have neither, only fields around them: there all of them sit beside it, and mind the heap
 * at night too, so nobody ever comes or goes in plain view.
 *
 * All of it goes by how the strip itself lies (life/gather.ts), a sum over the clock, so the grain
 * always ends where their brooms are. Only a click, birds that the visitor scares and a change of
 * the weather by hand are remembered.
 */
import { lngLatToTile, metersPerUnit, tileToLngLat } from '@atlas/shared';
import { areasOf } from '../../life/areas';
import { BirdPose } from '../../life/birds';
import { drawSeedOf, sample } from '../../life/exhaust';
import type { PalayFixture } from '../../life/fixtures';
import {
  onStrip,
  rakeAt,
  rakedAt,
  shareAt,
  stripAt,
  whenAt,
  type Gathered,
} from '../../life/gather';
import { edgeOf, HEAP, heapOf, ownOf, pulledFrom, RAKE, SWEPT, tarpOf } from '../../life/sweep';
import { PALAY_STRIP } from '../../life/palay';
import { walkFlap } from '../../life/people';
import type { LifeTile, VisibleAgent } from '../../life/simulate';
import { Paint } from '../../life/vehicles';
import type { LngLat, WildCue } from '../../wildlife/scene';
import { FIGURES } from '../figures/drying';
import type { Spot } from '../land';
import { HAIL, hailReach, type Crew, type FieldScene, type Harvest } from '../scene';

/** Up to how much ground to a character, m, each is there. */
const FAR = { people: 5, helpers: 2, birds: 0.7 } as const;
/** So far out of the view, m, they are left out. */
const OUTSIDE = 4;
/** A strip so long, m, takes one more of them to gather. */
const LONG = 30;
/**
 * m/s on average: they run before the rain, walk briskly to spread it all out again and stroll at the
 * end of the day. Setting off and stopping take this share of the way each.
 */
const GO = { run: 2.6, brisk: 1.8, stroll: 1.1, eases: 0.12, fastest: 3 } as const;
/** How far they stand from the edge of the grain, m, how far a stroke goes, and strokes in a second. */
const STROKE = { off: 0.95, reach: 0.28, beside: 0.75, rate: 0.75, slow: 0.4 } as const;
/** Whoever pulls the tarp: how far ahead of its hem, and beside the middle of the heap, m. */
const PULL = { ahead: 0.75, beside: HEAP.wide + HEAP.tarp - 0.15 } as const;
/** Whoever does not pull it is so far round the heap from its end, and goes on, radians and a second. */
const RIM = { from: 0.95, round: 0.1 } as const;
/** By which share of it the tarp lies, and they are off one after another, s. */
const DONE = { share: 0.95, apart: 0.6 } as const;
/** Where they come from: a house or a tree so near, m. */
const REFUGE = { within: 20, tree: 5 } as const;
/**
 * Where they sit if there is none, m: beside the grain and the heap, on the side of the field. The
 * first of them is so far from the middle, clear of the sacks, and the next so far from them.
 */
const SEAT = { beside: 2.35, from: 1.5, apart: 1.15 } as const;
/** A click: whoever rakes waves for so long, s, and makes up for it at so many times their pace. */
const WAVE = { seconds: HAIL.seconds, faster: 0.4 } as const;
/** Sweeping is heard once in so many s; after a longer gap between frames than this, s, nothing is. */
const HEARD = { every: 1.9, gap: 1 } as const;
/** Where they are never jumps: what a sum over the clock can't foresee is made up for, m/s. */
const CATCH = { up: 2.4, least: 0.25, speed: 5 } as const;
/**
 * Birds that steal the grain: at how many of the strips, how many, and how far from its end, m. They
 * let whoever rakes come so close, m, and fly over to where they have just left, m/s, in a bow
 * so wide. The visitor's cursor, m and characters, sends them off for so many s: that takes them
 * `off` s, over so many m of field, where they wait. They are back so long after the grain is, s.
 */
const THIEVES = {
  share: 0.6,
  most: 3,
  from: [2.4, 5.4],
  shy: 4.5,
  speed: 7,
  bow: 5,
  hop: 1.6,
  cursor: [2.2, 2],
  away: 14,
  off: 3,
  far: 26,
  settle: 9,
} as const;
/**
 * When the grain is brought in they fly away over the field, m/s, so many s after they set off at
 * full speed. After so many s they are out of any view that shows them, and it takes longer than
 * that until the grain is out again and they are back.
 */
const FLIGHT = { speed: 9, starts: 0.8, most: 55 } as const;

/** None as blue as the tarp, and no two at a strip alike. */
const SHIRTS = [Paint.red, Paint.teal, Paint.white, Paint.pink, Paint.green, Paint.purple]; // prettier-ignore
const LABELS = {
  rake: 'Person raking palay (simulated)',
  sweep: 'Person sweeping up palay before the rain (simulated)',
  bring: 'Person gathering palay for the night (simulated)',
  cover: 'Person covering palay with a tarp (simulated)',
  spread: 'Person spreading palay to dry (simulated)',
  mind: 'Person minding palay (simulated)',
  maya: 'Maya bird stealing palay (simulated)',
} as const;
/** What the dice are for. */
const Dice = { shirt: 401, thieves: 402, hop: 403, seat: 404 } as const;

const clamp = (at: number, least = 0, most = 1) => Math.min(most, Math.max(least, at));
const smooth = (at: number) => clamp(at) ** 2 * (3 - 2 * clamp(at));
const mix = ([a, b]: Spot, [c, d]: Spot, share: number): Spot => [
  a + (c - a) * share,
  b + (d - b) * share,
];
const apart = (a: Spot, b: Spot) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** Part of the way, 0-1, of whoever sets off, goes at one speed and stops. */
function going(at: number): number {
  const { eases } = GO;
  const t = clamp(at),
    top = 1 / (1 - eases);
  if (t < eases) return (top * t * t) / (2 * eases);
  if (t > 1 - eases) return 1 - (top * (1 - t) ** 2) / (2 * eases);
  return top * (t - eases / 2);
}

type Tool = keyof typeof FIGURES | undefined;
/** Somebody at a strip: m along it and beside its middle, which way they face, and what they do. */
export type Pose = {
  at: Spot;
  way: Spot;
  tool: Tool;
  label: string;
  /** How far they have walked since they began with it, m, for their steps. */
  walked: number;
  sits?: boolean;
  /** They are on their way, and how fast that is, m/s. */
  runs: number;
};
/** One thing after another: from when, how fast they go there, and where that is then. */
type Stage = {
  from: number;
  speed: number;
  at: (time: number) => Omit<Pose, 'runs'>;
  /** They are gone once they are there. */
  leaves?: boolean;
};

/** What a strip has to know to have people at it. */
export type Work = Pick<PalayFixture, 'hash' | 'length'> & {
  /** Where they come from and go to. Without one they never leave, and sit beside the strip. */
  refuge: Spot | undefined;
};
/** How many are at it, whoever rakes among them. */
export const crewOf = ({ length }: Pick<Work, 'length'>): number => (length > LONG ? 4 : 3);

/** Which end the `who`th of them works at: whoever rakes takes the nearest, and the others share. */
const endOf = (who: number, first: 1 | -1): 1 | -1 => (who === 0 || who === 2 ? first : first === 1 ? -1 : 1); // prettier-ignore

/**
 * Where the `who`th of a strip's people is, or undefined while they are not about. `lag` is how many
 * seconds whoever rakes is behind, since somebody waved at them.
 */
export function poseOf(
  work: Work,
  now: Gathered,
  time: number,
  who: number,
  lag = 0,
): Pose | undefined {
  const { hash, length, refuge } = work;
  const { since, pace, inward, before } = now;
  const own = ownOf(work);
  const seed = Math.floor(hash * 0x100000000);
  const many = crewOf(work);
  if (who >= many) return undefined;
  const half = length / 2,
    ends = heapOf(length) + HEAP.tarp,
    from = pulledFrom(own);
  const rain = pace === 'rain';
  const share = (at: number) => shareAt(now, at);
  const T = (at: number) => whenAt(now, at);
  const phase = sample(seed, who, Dice.hop);
  /** Two at an end keep to a side of it each, and one alone goes from side to side. */
  const alone = many === 3 && who === 1;

  /** With the edge of the grain, outside of it as it is drawn together or on it as it is spread. */
  const atEdge = (end: 1 | -1, out: boolean, tool: Tool, label: string) => (at: number) => {
    const rate = rain ? STROKE.rate : STROKE.slow;
    const beat = Math.sin(2 * Math.PI * (at * rate + phase));
    const side = who > 1 ? 1 : -1;
    const y = alone
      ? Math.sin(2 * Math.PI * (at * rate * 0.17 + phase))
      : side * STROKE.beside + 0.25 * Math.sin(2 * Math.PI * (at * rate * 0.31 + phase));
    const edge = edgeOf(length, share(at));
    const x = half + end * (edge + (out ? 1 : -1) * STROKE.off + STROKE.reach * beat);
    const way: Spot = [out ? -end : end, 0.25 * Math.sin(2 * Math.PI * (at * rate * 0.5 + phase))];
    return { at: [x, y] as Spot, way, tool, label, walked: at * rate * 1.1 };
  };
  /** Two pull the tarp, and those who are at the right end do it first: one at each corner of it. */
  const pulls = (first: 1 | -1) =>
    Array.from({ length: many }, (_, i) => i)
      .sort((a, b) => +(endOf(b, first) === from) - +(endOf(a, first) === from) || a - b)
      .indexOf(who);
  let corner = 0;
  const atTarp = (over: boolean, first: 1 | -1) => {
    const at = pulls(first);
    corner = at ? 1 : -1;
    return at < 2 ? atHem(over) : atRim(endOf(who, first));
  };
  /** With its hem: over the heap, or back. */
  const atHem = (over: boolean) => (at: number) => {
    const tarp = tarpOf(share(at));
    const hem = ends * (1 - 2 * tarp);
    const x = half + from * (hem - PULL.ahead);
    const moves = tarp > 0 && tarp < 1;
    const way: Spot = over ? [-from, 0] : [from, 0];
    const tool: Tool = moves && over ? 'hem' : undefined;
    return { at: [x, corner * PULL.beside] as Spot, way, tool, label: LABELS.cover, walked: hem };
  };
  /** Round their own end of the heap, for what is left there, and to weigh the tarp down. */
  const atRim = (end: 1 | -1) => (at: number) => {
    const corner = (who > 1 ? 1 : -1) * RIM.from + RIM.round * (at - T(SWEPT));
    const turn = end > 0 ? corner : Math.PI - corner;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const spot: Spot = [half + cos * (ends + 0.6), sin * (HEAP.wide + HEAP.tarp + 0.7)];
    return { at: spot, way: [-cos, -sin] as Spot, tool: 'broom' as const, label: LABELS.sweep, walked: at * 0.6 }; // prettier-ignore
  };
  const atRest = (label: string) => (): Omit<Pose, 'runs'> => {
    const none = { tool: undefined, walked: 0 };
    if (refuge) {
      const by = (who % 2 ? 1 : -1) * 0.6 * who;
      return { at: [refuge[0] + by, refuge[1]], way: [0, 1], label, ...none };
    }
    const at: Spot = [half + SEAT.from + SEAT.apart * who, SEAT.beside + 0.3 * (phase - 0.5)];
    // They look at the grain, and a little at each other.
    return { at, way: [0.25 * (1.5 - who), -1], label: LABELS.mind, sits: true, ...none };
  };
  const raking = (at: number) => {
    const { x, y, way, over, side } =
      since === -Infinity
        ? rakeAt(length, at - lag + hash * 1e4)
        : rakeAt(length, Math.max(0, at - lag - T(0)));
    // They turn round on the spot, towards the lane they step over to.
    const turn = Math.PI * smooth(over);
    const facing: Spot = [way * Math.cos(turn), side * Math.sin(turn)];
    return { at: [x, y] as Spot, way: facing, tool: 'rake' as const, label: LABELS.rake, walked: x + 0.4 * over }; // prettier-ignore
  };

  if (since === -Infinity) {
    if (!inward && !who) return { ...raking(time), runs: 0 };
    return refuge ? undefined : { ...atRest(LABELS.mind)(), runs: 0 };
  }
  const speed = rain ? (inward ? GO.run : GO.brisk) : GO.stroll;
  const stages: Stage[] = [];
  let end: 1 | -1;
  let begins = before && poseOf(work, before, since, who);
  if (inward) {
    const label = rain ? LABELS.sweep : LABELS.bring;
    // Whoever only hurries from now on stays at their end.
    const began = before?.inward ? before : now;
    const lead = who || began !== now ? began.before && poseOf(work, began.before, began.since, 0) : begins; // prettier-ignore
    const first = (lead?.at[0] ?? 0) < half ? -1 : 1;
    end = endOf(who, first);
    stages.push({ from: since, speed, at: atEdge(end, true, who % 2 ? 'broom' : 'push', label) });
    stages.push({ from: T(SWEPT), speed, at: atTarp(true, first) });
    const from = T(DONE.share) + who * DONE.apart * (rain ? 1 : 3);
    stages.push({ from, speed, at: atRest(LABELS.cover), leaves: !!refuge });
  } else {
    end = endOf(who, -1);
    stages.push({ from: since, speed, at: atTarp(false, -1) });
    const spread = atEdge(end, false, who % 2 ? 'broom' : 'push', LABELS.spread);
    stages.push({ from: T(SWEPT + 0.03), speed, at: spread });
    const from = T(0) + who * DONE.apart;
    if (who) stages.push({ from, speed: GO.stroll, at: atRest(LABELS.spread), leaves: !!refuge });
    else stages.push({ from, speed, at: raking });
  }
  begins ??= { ...atRest(inward ? LABELS.sweep : LABELS.spread)(), runs: 0 };

  let pose: Pose = { ...begins, runs: 0 };
  for (const [i, { from: begun, speed: fast, at, leaves }] of stages.entries()) {
    if (begun > time) break;
    const next = stages[i + 1]?.from ?? Infinity;
    const then = Math.min(time, Math.max(begun, next));
    const away = apart(pose.at, at(begun).at);
    const takes = Math.max(0.5, away / fast);
    const gone = clamp((then - begun) / takes);
    const to = at(then);
    if (gone >= 1) {
      if (leaves) return undefined;
      pose = { ...to, runs: 0 };
      continue;
    }
    const step = going(gone);
    const [dx, dy] = [to.at[0] - pose.at[0], to.at[1] - pose.at[1]];
    const far = away > 0.8 && gone < 0.9;
    pose = {
      at: mix(pose.at, to.at, step),
      way: far ? [dx, dy] : to.way,
      // Nobody runs with a broom ahead of them.
      tool: far ? undefined : to.tool,
      label: to.label,
      walked: step * away,
      runs: far ? fast : 0,
    };
  }
  return pose;
}

type Point = { x: number; y: number };
/** The place on an outline that is nearest to `p`. */
function nearestOn(ring: readonly Point[], p: Point): Point & { away: number } {
  let best = { x: 0, y: 0, away: Infinity };
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = [ring[j]!, ring[i]!];
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1));
    const at = { x: a.x + dx * t, y: a.y + dy * t };
    const away = Math.hypot(at.x - p.x, at.y - p.y);
    if (away < best.away) best = { ...at, away };
  }
  return best;
}
/** Where a strip's people come from: a house near by, or a tree. */
function refugeOf(strip: PalayFixture, tiles: readonly LifeTile[]): Spot | undefined {
  const middle = stripAt(strip, [strip.length / 2, 0]);
  let best = { away: REFUGE.within as number, at: undefined as Spot | undefined };
  for (const { tile, life } of tiles) {
    const p = lngLatToTile(tile, ...middle);
    const meters = metersPerUnit(tile);
    const near = REFUGE.within / meters;
    const offer = ({ x, y }: Point, extra: number) => {
      const away = Math.hypot(x - p.x, y - p.y) * meters + extra;
      if (away < best.away) best = { away, at: onStrip(strip, tileToLngLat(tile, { x, y })) };
    };
    for (const { kind, water, rings } of areasOf(life) ?? []) {
      const ring = rings[0];
      if (kind !== 'blocked' || water || !ring || ring.length < 3) continue;
      if (Math.abs(ring[0]!.x - p.x) > 4 * near || Math.abs(ring[0]!.y - p.y) > 4 * near) continue;
      offer(nearestOn(ring, p), 0);
    }
    for (let i = 0; i + 1 < (life.perches?.length ?? 0); i += 2)
      offer({ x: life.perches[i]!, y: life.perches[i + 1]! }, REFUGE.tree);
  }
  const { at } = best;
  // Not on the grain, whatever stands there.
  const clear = PALAY_STRIP.width / 2 + 0.5;
  return at && (Math.abs(at[1]) > clear || at[0] < -1 || at[0] > strip.length + 1) ? at : undefined;
}

/** Where a bird on the grain is, and how: it feeds ahead of the rake, and flies over behind it. */
export function thiefAt(
  { length }: Pick<PalayFixture, 'length'>,
  seed: number,
  which: number,
  at: number,
): { at: Spot; way: Spot; flies: boolean } {
  const run = length - 2 * RAKE.inset;
  const leg = run / RAKE.speed + RAKE.turn;
  const legs = Math.floor(at / leg),
    since = at - legs * leg;
  const [near, far] = THIEVES.from;
  const seat = (of: number): Spot => {
    const dice = (tag: number) => sample(seed, 8 * which + 2 * of + tag, Dice.seat);
    const inset = near + (far - near) * dice(0);
    return [of ? length - inset : inset, (dice(1) - 0.5) * 2.2];
  };
  // Towards the far end first, and then back.
  const [here, there] = legs % 2 ? [seat(0), seat(1)] : [seat(1), seat(0)];
  const gap = (legs % 2 ? length - RAKE.inset - here[0] : here[0] - RAKE.inset) - THIEVES.shy;
  const off = gap / RAKE.speed + 0.35 * which;
  const takes = Math.max(1.2, apart(here, there) / THIEVES.speed);
  const flown = (since - off) / takes;
  if (flown > 0 && flown < 1) {
    const go = going(flown);
    const [x, y] = mix(here, there, go);
    const bow = THIEVES.bow * (1 + 0.3 * which);
    const way: Spot = [there[0] - here[0], bow * Math.PI * Math.cos(Math.PI * go)];
    return { at: [x, y + bow * Math.sin(Math.PI * go)], way, flies: true };
  }
  // It hops about for the best of them, from where it lands and back to where it flies up.
  const still = smooth(flown >= 1 ? since - off - takes : off - since);
  const [x, y] = flown >= 1 ? there : here;
  const time = at / THIEVES.hop + sample(seed, which, Dice.hop);
  const beat = Math.floor(time);
  const spot = (n: number): Spot => [
    x + 1.1 * still * (sample(seed, 97 * which + n, Dice.hop) - 0.5),
    y + 0.8 * still * (sample(seed, 97 * which + n, Dice.hop + 1) - 0.5),
  ];
  const [was, is] = [spot(beat - 1), spot(beat)];
  return { at: mix(was, is, smooth((time - beat) * 5)), way: [is[0] - was[0], is[1] - was[1]], flies: false }; // prettier-ignore
}

type Thief = ReturnType<typeof thiefAt>;
/** Where one is that somebody scared: over the field to a place where it waits, and then back. */
function scaredAt(
  strip: Pick<PalayFixture, 'length'>,
  seed: number,
  which: number,
  home: Thief,
  scare: Scare,
  time: number,
  [fan]: Spot,
): Thief {
  const since = time - scare.since;
  const { off, away, far } = THIEVES;
  const [x, y] = thiefAt(strip, seed, which, scare.at).at;
  const waits: Spot = [x + fan * far, y + far];
  const comes = since > away - off;
  const at = comes
    ? mix(waits, home.at, going((since - away + off) / off))
    : mix([x, y], waits, going(since / off));
  const way: Spot = comes ? [home.at[0] - waits[0], home.at[1] - waits[1]] : [fan, 1];
  return { at, way, flies: comes || since < off };
}

/** Where the birds of a strip are off to, and the clock of the raking they go by when on it. */
type Flight = {
  /** For so many s of flying, or as far as that is from being back. */
  off: number;
  back: boolean;
  at: number;
};
/** The same whoever looks: they go when the grain does, and set off again in time to find it out. */
function flightAt(
  strip: Pick<PalayFixture, 'hash' | 'length'>,
  now: Gathered,
  time: number,
): Flight {
  const { inward, since, before } = now;
  if (since === -Infinity)
    return { off: inward ? Infinity : 0, back: false, at: rakedAt(strip, now, time)?.at ?? 0 };
  if (inward) {
    // They may have been on their way back.
    const { off, at } = before ? flightAt(strip, before, since) : { off: Infinity, at: 0 };
    return { off: off + time - since, back: false, at };
  }
  const left = time - (before?.since ?? -Infinity),
    lies = time - whenAt(now, 0);
  const until = Math.max(0, THIEVES.settle - lies);
  return { off: Math.min(left, until), back: until < left, at: Math.max(0, lies) };
}
/** How far they have flown in so many s, m. */
const flown = (seconds: number) =>
  seconds < FLIGHT.starts
    ? (FLIGHT.speed * seconds ** 2) / (2 * FLIGHT.starts)
    : FLIGHT.speed * (seconds - FLIGHT.starts / 2);

type Known = { pure: Spot; off: Spot; seen: number };
/** When somebody scared the birds of a strip, and what the clock of the raking said. */
type Scare = { since: number; at: number };

export class Drying implements Crew {
  /** By the strips' hashes, which are the same at every zoom, so nobody's changes with the tiles. */
  private refuges = new Map<number, Spot | undefined>();
  /** Where everybody was last, by their `drawSeed`. */
  private known = new Map<number, Known>();
  /** When a strip was clicked, and when its birds were scared off, by its hash. */
  private waved = new Map<number, number>();
  private scared = new Map<number, Scare>();
  private strips: readonly PalayFixture[] = [];
  private time = -Infinity;
  private wide = 1;

  update(scene: FieldScene): Harvest {
    const { time, wide, bounds, crowd, tiles } = scene;
    const last = this.time;
    const dt = time - last;
    if (dt < 0 || dt > HEARD.gap) this.known.clear();
    Object.assign(this, { time, wide });
    const strips: PalayFixture[] = [];
    for (const fixture of scene.fixtures)
      if (fixture.kind === 'palay' && fixture.now) strips.push(fixture);
    this.strips = strips;
    if (wide > FAR.people || !strips.length) return {};

    const added: VisibleAgent[] = [];
    const cues: WildCue[] = [];
    let fastest = 0;
    const [west, south, east, north] = bounds;
    const degrees = OUTSIDE / 111_320;
    const inView = ([lng, lat]: LngLat) =>
      lng > west - 1.03 * degrees && lng < east + 1.03 * degrees && lat > south - degrees && lat < north + degrees; // prettier-ignore

    for (const strip of strips) {
      const now = strip.now!;
      const { hash, length } = strip;
      const seed = Math.floor(hash * 0x100000000);
      const steals = wide <= FAR.birds && sample(seed, 0, Dice.thieves) < THIEVES.share;
      const flight = steals ? flightAt(strip, now, time) : undefined;
      const birds = flight && flight.off < FLIGHT.most ? flight : undefined;
      // Birds that were on it may still be in the view when the strip is not.
      const reach = length / 2 + Math.max(REFUGE.within, flown(birds?.off ?? 0));
      const [mid, end] = [stripAt(strip, [length / 2, 0]), stripAt(strip, [length / 2 + reach, 0])];
      const span = Math.hypot(end[0] - mid[0], end[1] - mid[1]) + degrees;
      if (mid[0] + span < west || mid[0] - span > east || mid[1] + span < south || mid[1] - span > north) continue; // prettier-ignore

      if (!this.refuges.has(hash)) this.refuges.set(hash, refugeOf(strip, tiles));
      const work: Work = { hash, length, refuge: this.refuges.get(hash) };
      const lag = this.lagOf(hash, time);
      const shirt = Math.floor(sample(seed, 0, Dice.shirt) * SHIRTS.length);
      // The rake waits with whoever holds it, and so do its rows.
      if (lag && strip.raked) strip.raked = rakedAt(strip, now, time - lag);
      const many = wide > FAR.helpers ? 1 : crewOf(work);
      for (let who = 0; who < many; who++) {
        // Whoever rakes stays, and of the others a small crowd has fewer.
        if (who && (who + 1) / 4 > crowd + 0.25) continue;
        const pose = poseOf(work, now, time, who, lag);
        if (!pose) continue;
        const drawSeed = drawSeedOf(seed, who);
        const at = this.steady(drawSeed, pose, time, dt);
        const place = stripAt(strip, at);
        if (!inView(place)) continue;
        const [dx, dy] = pose.way;
        const ahead = 1 / (Math.hypot(dx, dy) || 1);
        // Not with their hands full.
        const waves =
          (pose.sits || pose.tool === 'rake') &&
          time - (this.waved.get(hash) ?? -Infinity) < WAVE.seconds;
        added.push({
          kind: 'person',
          lng: place[0],
          lat: place[1],
          ahead: stripAt(strip, [at[0] + dx * ahead, at[1] + dy * ahead]),
          flap: 0,
          fieldLabel: pose.label,
          stays: true,
          drawSeed,
          people: [
            {
              figure: pose.sits && !waves ? 'seated' : 'adult',
              paint: SHIRTS[(shirt + who) % SHIRTS.length]!,
              lateral: 0,
              back: 0,
              flap: walkFlap(Math.abs(pose.walked) + 100, pose.runs > 2 ? 0.95 : 0.6, who & 1),
              kind: 'farmer',
              ...(waves && { pose: 'hail' as const }),
              ...(pose.tool && { wears: [FIGURES[pose.tool]] }),
            },
          ],
        });
        if (pose.runs) fastest = Math.max(fastest, pose.runs > 2 ? GO.fastest : pose.runs);
      }
      // One of the strips is heard at a time: a stroke, and then the next.
      const busy = now.share > 0.14 && now.share < SWEPT + 0.02;
      const beat = (at: number) => Math.floor(at / HEARD.every);
      if (busy && !cues.length && dt > 0 && dt < HEARD.gap && beat(time) !== beat(last)) {
        const [lng, lat] = stripAt(strip, [length / 2, 0]);
        if (inView([lng, lat])) cues.push({ kind: 'sweep', id: drawSeedOf(seed, 9), lng, lat });
      }

      if (birds) fastest = Math.max(fastest, this.steal(strip, birds, scene, inView, added));
    }
    for (const [who, { seen }] of this.known) if (seen < time) this.known.delete(who);
    return { added, cues, fastest };
  }

  /** The birds of a strip: how fast any of them is, m/s. */
  private steal(
    strip: PalayFixture,
    { off, back, at: clock }: Flight,
    { time, cursor, wide, tall }: FieldScene,
    inView: (at: LngLat) => boolean,
    added: VisibleAgent[],
  ): number {
    const { hash } = strip;
    const seed = Math.floor(hash * 0x100000000);
    // Whoever rakes may have waved, and the birds keep away from where they are now.
    const rakes = strip.raked?.at ?? clock;
    const shy = Math.max(THIEVES.cursor[0], THIEVES.cursor[1] * Math.max(wide, tall));
    const near = cursor && !off && onStrip(strip, cursor);
    const birds = 1 + Math.floor(sample(seed, 1, Dice.thieves) * THIEVES.most);
    let fastest = 0;
    for (let which = 0; which < birds; which++) {
      let bird = thiefAt(strip, seed, which, rakes);
      if (near && apart(near, bird.at) < shy && !this.scared.has(hash))
        this.scared.set(hash, { since: time, at: rakes });
      const fan: Spot = [0.5 * (which - 1), 1];
      const scare = this.scareOf(hash, time);
      if (scare) bird = scaredAt(strip, seed, which, bird, scare, time, fan);
      const step = 1 / Math.hypot(...fan),
        far = flown(off) * step;
      const { at, flies } = bird;
      const way: Spot = !off ? bird.way : back ? [-fan[0], -1] : fan;
      const ahead = 1 / (Math.hypot(...way) || 1);
      const [x, y] = [at[0] + fan[0] * far, at[1] + fan[1] * far];
      const place = stripAt(strip, [x, y]);
      if (!inView(place)) continue;
      const wings = flies || off > 0;
      const beat = wings ? Math.floor(time * 9 + which) & 1 : 0;
      const flees = off ? !back : !!scare && time - scare.since < THIEVES.off;
      added.push({
        kind: 'bird',
        lng: place[0],
        lat: place[1],
        ahead: stripAt(strip, [x + way[0] * ahead, y + way[1] * ahead]),
        flap: beat,
        bird: {
          species: 'maya',
          pose: !wings ? BirdPose.perched : beat ? BirdPose.raised : BirdPose.spread,
          ...(wings ? flees && { flees: true as const } : { afoot: true as const }),
        },
        fieldLabel: LABELS.maya,
        drawSeed: drawSeedOf(seed, 20 + which),
      });
      if (wings) fastest = FLIGHT.speed;
    }
    return fastest;
  }

  /** How many seconds whoever rakes is behind since they waved. */
  private lagOf(hash: number, time: number): number {
    const at = this.waved.get(hash);
    if (at === undefined) return 0;
    const since = time - at;
    const { seconds, faster } = WAVE;
    const lag = since < seconds ? since : seconds - (since - seconds) * faster;
    if (since >= 0 && lag > 0) return lag;
    this.waved.delete(hash);
    return 0;
  }
  /** When somebody last scared the birds of a strip, until they are back. */
  private scareOf(hash: number, time: number): Scare | undefined {
    const scare = this.scared.get(hash);
    if (!scare || (time >= scare.since && time - scare.since < THIEVES.away)) return scare;
    this.scared.delete(hash);
    return undefined;
  }
  /**
   * Where they are drawn: where they should be, or on their way there if that has just changed. Who
   * sits does not slide: at another hour from the menu they are there at once, as its light is.
   */
  private steady(who: number, { at: pure, sits }: Pose, time: number, dt: number): Spot {
    const was = this.known.get(who);
    let off: Spot = [0, 0];
    if (was && !sits) {
      off = was.off;
      const moved = apart(pure, was.pure);
      if (moved > CATCH.speed * dt + CATCH.least)
        off = [off[0] + was.pure[0] - pure[0], off[1] + was.pure[1] - pure[1]];
      const far = Math.hypot(...off);
      const left = far ? Math.max(0, far - CATCH.up * dt) / far : 0;
      off = [off[0] * left, off[1] * left];
    }
    this.known.set(who, { pure, off, seen: time });
    return [pure[0] + off[0], pure[1] + off[1]];
  }

  /** The grain itself, wherever it lies. */
  minds(at: LngLat) {
    return this.strips.some((strip) => {
      const [x, y] = onStrip(strip, at);
      return x >= 0 && x <= strip.length && Math.abs(y) <= PALAY_STRIP.width / 2 + this.wide;
    });
  }
  /** Whoever rakes or sits there looks up and waves, and the birds are off. */
  poke(at: LngLat) {
    const reach = hailReach(this.wide);
    for (const strip of this.strips) {
      const [x, y] = onStrip(strip, at);
      if (Math.abs(y) > PALAY_STRIP.width / 2 + reach || x < -reach || x > strip.length + reach) continue; // prettier-ignore
      const { hash, raked } = strip;
      if (!this.waved.has(hash)) this.waved.set(hash, this.time);
      if (raked && !this.scared.has(hash))
        this.scared.set(hash, { since: this.time, at: raked.at });
    }
  }
  clear() {
    this.refuges.clear();
    this.known.clear();
    this.waved.clear();
    this.scared.clear();
    this.strips = [];
    this.time = -Infinity;
  }
}

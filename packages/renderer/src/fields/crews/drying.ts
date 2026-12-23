/**
 * Whoever dries palay along the roads (SPEC.md §4 "Rice plots"): one of them walks up and down a
 * strip and pulls a broad rake after them. When rain is on its way two or three more come running
 * from the nearest house or tree, they push the grain together from both ends, pull a tarp over the
 * heap and run for shelter; once the ground has dried they are back and spread it out again.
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
  edgeOf,
  HEAP,
  heapOf,
  onStrip,
  ownOf,
  pulledFrom,
  RAKE,
  rakeAt,
  rakedAt,
  shareAt,
  stripAt,
  SWEPT,
  tarpOf,
  whenAt,
  type Gathered,
} from '../../life/gather';
import { PALAY_STRIP } from '../../life/palay';
import { walkFlap } from '../../life/people';
import type { LifeTile, VisibleAgent } from '../../life/simulate';
import { Paint } from '../../life/vehicles';
import type { LngLat, WildCue } from '../../wildlife/scene';
import { FIGURES } from '../figures/drying';
import type { Spot } from '../land';
import type { Crew, FieldScene, Harvest } from '../scene';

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
/** Where they come from: a house or a tree so near, m, or else from down the road, m past their end. */
const REFUGE = { within: 20, tree: 5, past: 9 } as const;
/** A click: whoever rakes waves for so long, s, and makes up for it at so many times their pace. */
const WAVE = { seconds: 2.6, faster: 0.4, reach: 1.2 } as const;
/** Sweeping is heard once in so many s; after a longer gap between frames than this, s, nothing is. */
const HEARD = { every: 1.9, gap: 1 } as const;
/** Where they are never jumps: what a sum over the clock can't foresee is made up for, m/s. */
const CATCH = { up: 2.4, least: 0.25, speed: 5 } as const;
/**
 * Birds that steal the grain: at how many of the strips, how many, and how far from its end, m. They
 * let whoever rakes come so close, m, and fly over to where they have just left, m/s, in a bow
 * so wide. The visitor's cursor, m and characters, sends them off for so many s: that takes them
 * `off` s, over so many m of field. They are back so long after the grain is, s.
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
  off: 2.2,
  far: 26,
  settle: 9,
} as const;

/** None as blue as the tarp, and no two at a strip alike. */
const SHIRTS = [Paint.red, Paint.teal, Paint.white, Paint.pink, Paint.green, Paint.purple]; // prettier-ignore
const LABELS = {
  rake: 'Person raking palay (simulated)',
  sweep: 'Person sweeping up palay before the rain (simulated)',
  bring: 'Person gathering palay for the night (simulated)',
  cover: 'Person covering palay with a tarp (simulated)',
  spread: 'Person spreading palay to dry (simulated)',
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
  /** They are on their way, and how fast that is, m/s. */
  runs: number;
};
/** One thing after another: from when, how fast they go there, and where that is then. */
type Stage = {
  from: number;
  speed: number;
  at: (time: number) => Omit<Pose, 'runs'>;
  /** They are gone once they are there. */
  leaves?: true;
};

/** What a strip has to know to have people at it. */
export type Work = Pick<PalayFixture, 'hash' | 'length'> & {
  /** Where they come from and go to, or none: each from down the road then. */
  refuge: Spot | undefined;
};
/** How many are at it, whoever rakes among them. */
export const crewOf = ({ length }: Pick<Work, 'length'>, { pace, since }: Gathered): number =>
  since === -Infinity ? 1 : pace === 'day' ? 2 : length > LONG ? 4 : 3;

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
  const many = crewOf(work, now);
  if (who >= many) return undefined;
  const half = length / 2,
    ends = heapOf(length) + HEAP.tarp,
    from = pulledFrom(own);
  const rain = pace === 'rain';
  const share = (at: number) => shareAt(now, at);
  const T = (at: number) => whenAt(now, at);
  const phase = sample(seed, who, Dice.hop);
  /** Two at an end keep to a side of it each, and one alone goes from side to side. */
  const alone = many === 2 || (many === 3 && who === 1);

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
  const atRefuge = (end: 1 | -1, label: string) => () => {
    const [x, y] = refuge ?? [half + end * (half + REFUGE.past), 0.5];
    const by = (who % 2 ? 1 : -1) * 0.6 * who;
    return { at: [x + by, y] as Spot, way: [0, 1] as Spot, tool: undefined, label, walked: 0 };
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

  if (since === -Infinity) return inward ? undefined : { ...raking(time), runs: 0 };
  const speed = rain ? (inward ? GO.run : GO.brisk) : GO.stroll;
  const stages: Stage[] = [];
  let end: 1 | -1;
  let begins = before && poseOf(work, before, since, who);
  if (inward) {
    const label = rain ? LABELS.sweep : LABELS.bring;
    const lead = who ? before && poseOf(work, before, since, 0) : begins;
    const first = (lead?.at[0] ?? 0) < half ? -1 : 1;
    end = endOf(who, first);
    stages.push({ from: since, speed, at: atEdge(end, true, who % 2 ? 'broom' : 'push', label) });
    stages.push({ from: T(SWEPT), speed, at: atTarp(true, first) });
    const from = T(DONE.share) + who * DONE.apart * (rain ? 1 : 3);
    stages.push({ from, speed, at: atRefuge(end, LABELS.cover), leaves: true });
  } else {
    end = endOf(who, -1);
    stages.push({ from: since, speed, at: atTarp(false, -1) });
    const spread = atEdge(end, false, who % 2 ? 'broom' : 'push', LABELS.spread);
    stages.push({ from: T(SWEPT + 0.03), speed, at: spread });
    const from = T(0) + who * DONE.apart;
    if (who)
      stages.push({ from, speed: GO.stroll, at: atRefuge(end, LABELS.spread), leaves: true });
    else stages.push({ from, speed, at: raking });
  }
  begins ??= { ...atRefuge(end, inward ? LABELS.sweep : LABELS.spread)(), runs: 0 };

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
export function refugeOf(strip: PalayFixture, tiles: readonly LifeTile[]): Spot | undefined {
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

type Known = { pure: Spot; off: Spot; seen: number };

export class Drying implements Crew {
  private refuges = new WeakMap<PalayFixture, { at: Spot | undefined }>();
  /** Where everybody was last, by their `drawSeed`. */
  private known = new Map<number, Known>();
  /** When a strip was clicked, and when its birds were scared off, by its hash. */
  private waved = new Map<number, number>();
  private scared = new Map<number, number>();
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
      let refuge = this.refuges.get(strip);
      if (!refuge) this.refuges.set(strip, (refuge = { at: refugeOf(strip, tiles) }));
      const work: Work = { hash, length, refuge: refuge.at };
      const reach = length / 2 + REFUGE.within;
      const [mid, end] = [stripAt(strip, [length / 2, 0]), stripAt(strip, [length / 2 + reach, 0])];
      const span = Math.hypot(end[0] - mid[0], end[1] - mid[1]) + degrees;
      if (mid[0] + span < west || mid[0] - span > east || mid[1] + span < south || mid[1] - span > north) continue; // prettier-ignore

      const lag = this.lagOf(hash, time);
      const shirt = Math.floor(sample(seed, 0, Dice.shirt) * SHIRTS.length);
      // The rake waits with whoever holds it, and so do its rows.
      if (lag && strip.raked) strip.raked = rakedAt(strip, now, time - lag);
      const many = wide > FAR.helpers ? 1 : crewOf(work, now);
      for (let who = 0; who < many; who++) {
        // Whoever rakes stays, and of the others a small crowd has fewer.
        if (who && (who + 1) / 4 > crowd + 0.25) continue;
        const pose = poseOf(work, now, time, who, lag);
        if (!pose) continue;
        const drawSeed = drawSeedOf(seed, who);
        const at = this.steady(drawSeed, pose.at, time, dt);
        const place = stripAt(strip, at);
        if (!inView(place)) continue;
        const [dx, dy] = pose.way;
        const ahead = 1 / (Math.hypot(dx, dy) || 1);
        const waves = lag > 0 && time - (this.waved.get(hash) ?? -Infinity) < WAVE.seconds;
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
              figure: 'adult',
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

      if (wide > FAR.birds || sample(seed, 0, Dice.thieves) >= THIEVES.share) continue;
      fastest = Math.max(fastest, this.steal(strip, scene, added));
    }
    for (const [who, { seen }] of this.known) if (seen < time) this.known.delete(who);
    return { added, cues, fastest };
  }

  /** The birds on a strip that lies out: how fast any of them is, m/s. */
  private steal(
    strip: PalayFixture,
    { time, cursor, wide, tall }: FieldScene,
    added: VisibleAgent[],
  ): number {
    const { hash } = strip;
    const now = strip.now!;
    const seed = Math.floor(hash * 0x100000000);
    // They are off as soon as the sweeping starts, and back a while after it lies out again.
    const lay = now.inward ? now.before && rakedAt(strip, now.before, now.since) : strip.raked;
    if (!lay) return 0;
    const { off, settle, away, far } = THIEVES;
    const since =
      now.since === -Infinity ? Infinity : time - (now.inward ? now.since : whenAt(now, 0));
    const chased = clamp(now.inward ? since / off : 1 - (since - settle) / off);
    if (chased === 1) return 0;

    const shy = Math.max(THIEVES.cursor[0], THIEVES.cursor[1] * Math.max(wide, tall));
    const near = cursor && onStrip(strip, cursor);
    const birds = 1 + Math.floor(sample(seed, 1, Dice.thieves) * THIEVES.most);
    let fastest = 0;
    for (let which = 0; which < birds; which++) {
      const { at, way, flies } = thiefAt(strip, seed, which, lay.at);
      if (near && apart(near, at) < shy && !this.scared.has(hash)) this.scared.set(hash, time);
      const scared = this.awayOf(hash, time);
      const gone = Math.max(chased, scared);
      if (gone === 1) continue;
      // Off over the field, and back from there.
      const fan = 0.5 * (which - 1);
      const place = (ahead: Spot) =>
        stripAt(strip, [at[0] + far * gone * fan + ahead[0], at[1] + far * gone + ahead[1]]);
      const back = scared ? time - this.scared.get(hash)! > away / 2 : chased > 0 && !now.inward;
      const heads: Spot = gone ? (back ? [-fan, -1] : [fan, 1]) : way;
      const step = 1 / (Math.hypot(...heads) || 1);
      const wings = flies || gone > 0;
      const beat = wings ? Math.floor(time * 9 + which) & 1 : 0;
      const [lng, lat] = place([0, 0]);
      added.push({
        kind: 'bird',
        lng,
        lat,
        ahead: place([heads[0] * step, heads[1] * step]),
        flap: beat,
        bird: {
          species: 'maya',
          pose: !wings ? BirdPose.perched : beat ? BirdPose.raised : BirdPose.spread,
          ...(wings ? gone > 0 && !back && { flees: true as const } : { afoot: true as const }),
        },
        fieldLabel: LABELS.maya,
        drawSeed: drawSeedOf(seed, 20 + which),
      });
      if (wings) fastest = THIEVES.speed;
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
  /** How far off the birds of a strip are since somebody scared them, 0-1. */
  private awayOf(hash: number, time: number): number {
    const at = this.scared.get(hash);
    if (at === undefined) return 0;
    const since = time - at;
    if (since < 0 || since >= THIEVES.away) {
      this.scared.delete(hash);
      return 0;
    }
    return clamp(Math.min(since, THIEVES.away - since) / THIEVES.off);
  }
  /** Where they are drawn: where they should be, or on their way there if that has just changed. */
  private steady(who: number, pure: Spot, time: number, dt: number): Spot {
    const was = this.known.get(who);
    let off: Spot = [0, 0];
    if (was) {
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
  /** Whoever rakes there looks up and waves, and the birds are off. */
  poke(at: LngLat) {
    const reach = Math.max(WAVE.reach, 1.5 * this.wide);
    for (const strip of this.strips) {
      const [x, y] = onStrip(strip, at);
      if (Math.abs(y) > PALAY_STRIP.width / 2 + reach || x < -reach || x > strip.length + reach) continue; // prettier-ignore
      if (!strip.raked) continue;
      if (!this.waved.has(strip.hash)) this.waved.set(strip.hash, this.time);
      if (!this.scared.has(strip.hash)) this.scared.set(strip.hash, this.time);
    }
  }
  clear() {
    this.known.clear();
    this.waved.clear();
    this.scared.clear();
    this.strips = [];
    this.time = -Infinity;
  }
}

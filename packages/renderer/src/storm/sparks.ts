/**
 * What a line that a storm brought down (storm/cuts.ts) gives off until the crew is at it, seen from
 * above: arcs that leap in short jagged branches at its pole and at the loose end of its wire, burst
 * after burst, sparks that fly out to the sides, bounce and go out, and a thin wisp of smoke. From
 * farther off all of that is one small star that flashes. In single characters, like whatever answers
 * a click (touch/touches.ts). Its light on the ground and the walls is for power.ts.
 *
 * Flashing light harms some people, so no place gets brighter more than twice in any second (WCAG
 * 2.3.1), all of it together: a burst lights up a place twice at most, and the next one waits.
 */
import { localMetricProjection } from '@atlas/shared';
import { sample } from '../life/exhaust';
import type { Burst, Outage } from '../power/outage';
import { between, easeOut } from '../touch/ink';
import type { LiveTouch, Pen, Touch } from '../touch/touches';
import type { Sight, SightScene } from './sights';
import { inView, type Meters } from './street';
import { BLUE, curveOf, strokes, WIRE } from './wire';

type LngLat = readonly [number, number];
type Fault = NonNullable<Outage['fault']>;

export const ARCS = {
  /** From this zoom on the place shows, as a star; and from this one on with all there is to it. */
  zoom: 15.5,
  near: WIRE.zoom,
  /** How far the branches go, m, but so many characters at least; how many leap at once, and with how many kinks. */
  reach: 2.6,
  least: 5.4,
  branches: 6,
  kinks: 4,
  /** They leap twice each time the light goes on, for so long, ms, and die away for as long. */
  leap: 110,
  /** So many bursts are a spark that runs down the wire and off its end, or a shower of sparks from the pole; and the rest strikes. */
  shares: { run: 0.24, shower: 0.2 },
  /** Of those so many are at the pole alone, and so many more at the wire's end too; the others are only there. So many strike twice. */
  strikes: { pole: 0.4, both: 0.75, twice: 0.7 },
  /** And so many of those at the wire's end jerk it to its other side. */
  jerks: 0.45,
  /** When the light goes on and off, ms: of two strikes, of one, and of what comes with sparks. */
  lit: { two: [0, 220, 380, 640], one: [0, 260], sparks: [0, 320] },
  /** After the last place it lights up it is still for so long, ms: at least the second that nothing may light up in again. */
  rests: [1010, 1800],
  /** The first one comes so long after the bang, ms. */
  first: [2300, 3000],
  /** So many sparks in a shower and off the wire's end, which go so far, m, but so many characters at least, for so long, ms. */
  sparks: 18,
  flung: 11,
  far: 4.6,
  farthest: 8.5,
  flies: 1050,
  /** Its smoke: how long it takes to where it is gone, s, how fast it goes by itself and in a wind of strength 1, m/s, and how far it sways, as a share of its length. */
  smoke: { lasts: 5, pace: 0.7, drift: 1.2, sways: 0.25 },
} as const;

/** That much, in degrees, is more than any of it is off its pole. */
const BESIDE = 3e-4;
/** From white hot to a dull red, and what draws each. */
const HEAT = [
  ['*', 0xffffff],
  ['+', 0xfff0a0],
  ["'", 0xffc24a],
  ['.', 0xd8702a],
] as const;
/** And its smoke, from thick to thin: no brighter than the last of a spark, which would make it flash. */
const SMOKE = [
  ['%', '&', 0xa49f97],
  ['o', '%', 0x8e8a84],
  [':', "'", 0x74716c],
] as const;

/** The moment it comes down, with the light of it on the ground (`FLARE` in power.ts): how many sparks for how long, s, and how far, m and characters. */
const BANG = {
  sparks: 18,
  seconds: 1.3,
  reach: 6,
  least: 4.5,
  lit: [0, 0.12, 0.21, 0.56],
} as const;
/** The light itself, a character at a time from its middle. */
const RAYS = [
  ['-', -2, 0],
  ['-', -1, 0],
  ['-', 1, 0],
  ['-', 2, 0],
  ['|', 0, -1],
  ['|', 0, 1],
  ['\\', -1, -1],
  ['/', 1, -1],
  ['/', -1, 1],
  ['\\', 1, 1],
] as const;
/** What is left of that where a strike follows, and from farther off. */
const CROSS = [
  ['x', -2, 0],
  ['-', -1, 0],
  ['-', 1, 0],
  ['x', 2, 0],
  ['|', 0, -1],
  ['|', 0, 1],
] as const;
const star = (mark: Pen['mark'], rays: typeof RAYS | typeof CROSS, color: number) => {
  for (const [glyph, across, down] of rays) mark(glyph, across, down, color, true);
};

/** The line comes down. */
export const bang = (at: LngLat, seed: number): Touch => ({
  at,
  seconds: BANG.seconds,
  layer: 'over',
  key: 'line',
  draw({ age, wide, tall, mark }) {
    const { sparks, seconds, reach, least, lit } = BANG;
    const far = Math.max(reach, least * wide);
    for (let i = 0; i < sparks; i++) {
      // Each its own way and as far as it has the force for; some go out sooner.
      const way = ((i + sample(seed, i, 1)) / sparks) * 2 * Math.PI;
      const flown = age / (seconds * (0.55 + 0.45 * sample(seed, i, 2)));
      if (flown >= 1) continue;
      const off = far * (0.35 + 0.65 * sample(seed, i, 3)) * easeOut(flown);
      const [glyph, color] = HEAT[Math.floor(flown * HEAT.length)]!;
      mark(glyph, (Math.cos(way) * off) / wide, (Math.sin(way) * off) / tall, color, true);
    }
    if (lit.filter((at) => age >= at).length % 2 === 0) return;
    star(mark, RAYS, HEAT[1][1]);
    mark('*', 0, 0, HEAT[0][1], true);
  },
});

/**
 * The next burst of a line, and until when there is none after it, ms. Each is another one, so that it
 * never looks like a loop. `loud`, 0-1: how much there is to hear of it.
 */
export function burstOf(
  { at: pole, wire, burst: last }: Fault,
  id: number,
  now: number,
): { burst: Burst; next: number; loud: number } {
  const count = (last?.count ?? 0) + 1;
  const dice = (tag: number) => sample(id, count, tag);
  const { shares, strikes, jerks, lit, leap, rests, flies } = ARCS;
  const what = dice(61);
  const kind = what < shares.shower ? 'shower' : wire && what > 1 - shares.run ? 'run' : 'strike';
  const [striking, where] = [kind === 'strike', dice(62)];
  const loose = !!wire && (striking ? where >= strikes.pole : kind === 'run');
  // Where the wire is struck it may jerk to its other side.
  const from = last?.sway ?? 0;
  const jerk = striking && loose && dice(63) < jerks;
  const sway = jerk ? WIRE.jerk * (from > 0 ? -1 : 1) * (0.5 + 0.5 * dice(64)) : from;
  const at: LngLat[] = !loose || (striking && where < strikes.both) ? [pole] : [];
  if (loose) {
    const [east, south] = curveOf(wire, id, 1, sway).at(-1)!;
    at.push(localMetricProjection(pole).from([east, -south]));
  }
  const twice = striking && dice(65) < strikes.twice;
  // Not before the spark is there.
  const late = kind === 'run' ? (1000 * wire!.length) / WIRE.runs : 0;
  const turns = lit[striking ? (twice ? 'two' : 'one') : 'sparks'].map((ms) => ms + late);
  /** When it may light up a place for the last time. */
  const ends = striking ? turns.at(-2)! + leap : late + flies;
  return {
    burst: { count, since: now, kind, at, lit: turns, sway },
    next: now + ends + between(rests, dice(66)),
    loud: (twice ? 0.65 : striking ? 0.15 : 0.3) + (twice ? 0.35 : 0.45) * dice(67),
  };
}

/** The branches of the `leap`th leap of a burst, each a jagged way out from its place, m east and south. */
export function branches(seed: number, leap: number, far: number): Meters[][] {
  const { branches: many, kinks } = ARCS;
  return Array.from({ length: many }, (_, i) => {
    const dice = (tag: number) => sample(seed, leap * many + i, tag);
    const way = ((i + dice(71)) / many) * 2 * Math.PI;
    const long = (far * (i % 2 ? 0.6 + 0.4 * dice(72) : 1.1)) / kinks;
    let [x, y] = [0, 0];
    const points: Meters[] = [[0, 0]];
    for (let k = 0; k < kinks; k++) {
      const heading = way + (k % 2 ? 1 : -1) * (0.2 + 0.6 * dice(73 + k));
      for (let part = 0; part < 5; part++) {
        x += (Math.cos(heading) * long) / 5;
        y += (Math.sin(heading) * long) / 5;
        points.push([x, y]);
      }
    }
    return points;
  });
}

/** The arcs of a burst, `ms` after it began: every leap has other branches, and the last one dies away from its tips. */
function arcs({ lit }: Burst, seed: number, ms: number, { wide, tall, mark }: Pen) {
  const { leap, reach, least } = ARCS;
  const strikes = lit.filter((at, i) => i % 2 === 0 && ms >= at);
  if (!strikes.length) return;
  const since = Math.floor((ms - strikes.at(-1)!) / leap);
  if (since > 2) return;
  const dying = since === 2;
  const far = Math.max(reach, least * wide);
  if (!dying) star(mark, RAYS, BLUE[0]);
  for (const branch of branches(seed, strikes.length * 2 + Math.min(1, since), far)) {
    const line = strokes(branch, wide, tall).slice(1);
    line.forEach(({ glyph, col, row }, i) => {
      const share = (i + 1) / line.length;
      if (dying) return share <= 0.6 && mark(glyph, col, row, BLUE[2], true);
      // White at its root, blue farther out, and hot yellow where it breaks off.
      if (i === line.length - 1) mark(since ? 'x' : '+', col, row, HEAT[1][1], true);
      else mark(glyph, col, row, BLUE[share < 0.45 ? 0 : 1], true);
    });
  }
  mark('*', 0, 0, BLUE[dying ? 1 : 0], true);
}

/**
 * What crackles there between two bursts too: a few characters that change shape and never go out, nor
 * get any brighter by it.
 */
const crackle = (seed: number, now: number, mark: Pen['mark']) =>
  ROUND.forEach(([across, down, glyphs], i) => {
    const glyph = glyphs[Math.floor(sample(seed + i, Math.floor(now / ARCS.leap), 95) * 4)]!;
    mark(glyph, across, down, BLUE[across && down ? 3 : 2], true);
  });
const ROUND = [
  [-1, 0, 'x-+*'],
  [1, 0, '-x*+'],
  [0, -1, '|/\\+'],
  [0, 1, '\\|/+'],
  [-2, 0, '-~=-'],
  [2, 0, '-=~-'],
] as const;

/**
 * Sparks that fly off a place, `flown` of their time: all round, or in a `fan` about one way, radians.
 * Each comes down, bounces twice and lies there until it is out. Only one of them shows at any place
 * they go by, and none where something lies that they would light up and leave again.
 */
function shower(
  seed: number,
  count: number,
  [ahead, fan]: Meters,
  flown: number,
  [ox, oy]: Meters,
  lies: readonly Cell[],
  { wide, tall, mark }: Pen,
) {
  const { far: most, farthest } = ARCS;
  const reach = Math.max(most, farthest * wide);
  const taken = new Map(lies.map(({ col, row }) => [`${col},${row}`, -1]));
  for (let i = 0; i < count; i++) {
    const way = ahead + ((i + 0.2 + 0.6 * sample(seed, i, 81)) / count - 0.5) * fan;
    const far = reach * (0.5 + 0.5 * sample(seed, i, 82));
    const place = (step: number) => {
      const off = 0.2 * reach + (far - 0.2 * reach) * bounced(step / PATH);
      return [
        Math.round((ox + Math.cos(way) * off) / wide),
        Math.round((oy + Math.sin(way) * off) / tall),
      ] as const;
    };
    const own = (flown - 0.22 * sample(seed, i, 84)) / (0.45 + 0.33 * sample(seed, i, 83));
    for (let step = 0; step <= PATH; step++) {
      const at = place(step).join();
      if (!taken.has(at)) taken.set(at, i);
    }
    if (own < 0 || own >= 1) continue;
    const [col, row] = place(Math.floor(own * PATH));
    const [glyph, color] = HEAT[Math.floor(own * HEAT.length)]!;
    if (taken.get(`${col},${row}`) === i) mark(glyph, col, row, color, true);
  }
}
const PATH = 24;
/** How far a spark has come by so much of its time, 0-1: less with every bounce. */
const bounced = (t: number) =>
  t < 0.45
    ? 0.68 * easeOut(t / 0.45, 1.5)
    : t < 0.75
      ? 0.68 + 0.22 * easeOut((t - 0.45) / 0.3)
      : 0.9 + 0.1 * easeOut((t - 0.75) / 0.15);

type Cell = { col: number; row: number };
/**
 * Where its smoke goes: a thread from the pole downwind, `blown` so many m/s east and south, and how
 * far along it each place is, 0-1. A strike shoves it aside, for the `bends`th time; if it swayed all
 * the time, its places would flash as well.
 */
function thread(seed: number, bends: number, [east, south]: Meters, { wide, tall }: Pen) {
  const { reach, least, smoke } = ARCS;
  const long = Math.hypot(east, south) * smoke.lasts;
  const from = Math.max(reach, least * wide) / long;
  const many = Math.ceil((3 * long) / wide);
  const cells = new Map<string, Cell & { s: number }>();
  for (let i = 1; i <= many; i++) {
    const s = i / many;
    const off = smoke.sways * Math.max(0, s - from) * Math.sin(5 * s + 2.2 * bends + seed);
    const [col, row] = [
      Math.round((smoke.lasts * (east * s - south * off)) / wide),
      Math.round((smoke.lasts * (south * s + east * off)) / tall),
    ];
    const at = `${col},${row}`;
    if ((col || row) && !cells.has(at)) cells.set(at, { col, row, s });
  }
  return [...cells.values()];
}
/** The smoke itself, which drifts along there and thins out, all the way by the first burst. `gone`, 0-1: so much of it, from the pole on, has drifted off since it was put out. */
const wisp = (cells: ReturnType<typeof thread>, seconds: number, gone: number, mark: Pen['mark']) =>
  cells.forEach(({ col, row, s }, i) => {
    if (s < gone || s * ARCS.first[0] > 1000 * seconds) return;
    const [thick, thin, color] = SMOKE[Math.min(2, Math.floor(s * 3))]!;
    // It has no light of its own.
    mark(
      sample(9999 + Math.floor(i / 2 - 3 * seconds), 0, 91) < 0.5 ? thick : thin,
      col,
      row,
      color,
    );
  });

export class Sparks implements Sight {
  /** The line that is down, while it shows, and what of it is to be pointed at, m east and south of its pole. */
  private shown: { at: LngLat; places: readonly Meters[] } | undefined;
  /** How the smoke of which line lies: as the last strike shoved it, by its number, in the wind of that moment, m/s. */
  private smokes: { id: number; bends: number; blown: Meters } | undefined;
  /** Since when the crew has been at which line, or the light been back, ms: it smokes no more. */
  private out: { id: number; since: number } | undefined;

  step({ now, camera, bounds, wind, outage }: SightScene): readonly LiveTouch[] {
    const fault = outage?.fault;
    this.shown = undefined;
    if (!fault) return (this.clear(), []);
    const { at, since, burst, tended } = fault;
    if (camera.zoom < ARCS.zoom || !inView(at, bounds, BESIDE)) return [];
    const { id } = outage;
    const over = !!tended || outage.back !== undefined;
    if (!over) this.out = undefined;
    else if (this.out?.id !== id) this.out = { id, since: now };
    const it = { at, age: (now - since) / 1000, seconds: Infinity, layer: 'over' } as const;
    const near = camera.zoom >= ARCS.near;
    const wire: Meters[] = near && !over && fault.wire ? curveOf(fault.wire, id, 1, burst?.sway ?? 0) : [[0, 0]]; // prettier-ignore
    if (outage.back === undefined) this.shown = { at, places: wire };
    const all: LiveTouch[] = [];
    const add = (draw: (pen: Pen) => void, place: LngLat = at) =>
      all.push({ ...it, id: all.length, at: place, draw });
    const { pace, drift } = ARCS.smoke;
    const gone = this.out ? (now - this.out.since) / 2500 : 0;
    const bends = burst?.kind === 'strike' ? burst.count : (this.smokes?.bends ?? 0);
    if (this.smokes?.id !== id || this.smokes.bends !== bends) {
      const { dir = [0.8, -0.6], strength = 0 } = wind ?? {};
      const fast = pace + drift * strength;
      this.smokes = { id, bends, blown: [dir[0] * fast, dir[1] * fast] };
    }
    const { blown } = this.smokes;
    const smoke = (pen: Pen) => thread(id, bends, blown, pen);
    if (near && gone < 1) add((pen) => wisp(smoke(pen), it.age, gone, pen.mark));
    if (over) return all;
    const ms = burst ? now - burst.since : Infinity;
    const seed = id * 64 + (burst?.count ?? 0);
    if (!near) {
      const turns = burst?.lit.filter((turn) => ms >= turn).length ?? 0;
      add(({ mark }) => {
        // It never quite goes out, and no single drop of rain hides it.
        for (const side of [-1, 1]) mark('-', side, 0, BLUE[2], true);
        if (turns % 2) star(mark, turns === 1 ? RAYS : CROSS, BLUE[0]);
        mark('*', 0, 0, BLUE[turns % 2 ? 0 : 1], true);
      });
      return all;
    }
    // It never quite goes out.
    add(({ mark }) => {
      crackle(id, now, mark);
      mark('*', 0, 0, BLUE[2], true);
    });
    if (!burst) return all;
    burst.at.forEach((place, i) => add((pen) => arcs(burst, seed + 7919 * i, ms, pen), place));
    const flown = (ms - burst.lit[0]!) / ARCS.flies;
    if (burst.kind === 'strike' || flown < 0 || flown >= 1) return all;
    // All round the pole, or on from the end of the wire.
    const runs = burst.kind === 'run';
    const [a, b] = wire.slice(-2) as [Meters, Meters];
    const way: Meters = runs ? [Math.atan2(b[1] - a[1], b[0] - a[0]), 2.6] : [0, 2 * Math.PI];
    add((pen) => {
      const lies = [...smoke(pen), ...strokes(wire, pen.wide, pen.tall)];
      shower(seed, ARCS[runs ? 'flung' : 'sparks'], way, flown, runs ? b : [0, 0], lies, pen);
    });
    return all;
  }
  labelAt(at: LngLat, wide: number) {
    if (!this.shown) return undefined;
    const [east, north] = localMetricProjection(this.shown.at).to(at);
    const reach = Math.max(1, 1.5 * wide);
    return this.shown.places.some(([x, south]) => Math.hypot(x - east, south + north) < reach)
      ? 'Broken power line (simulated)'
      : undefined;
  }
  clear() {
    this.out = this.shown = this.smokes = undefined;
  }
}

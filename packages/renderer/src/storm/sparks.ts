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
import { turnsIn, type Burst, type FallenWire, type Outage } from '../power/outage';
import { between, easeOut } from '../touch/ink';
import type { LiveTouch, Pen, Touch } from '../touch/touches';
import type { Sight, SightScene } from './sights';
import { inView, type Meters } from './street';
import { BLUE, curveOf, strokes, swayAt, sweeps, WIRE } from './wire';

type LngLat = readonly [number, number];
type Fault = NonNullable<Outage['fault']>;

export const ARCS = {
  /** From this zoom on the place shows, as a star; and from this one on with all there is to it. */
  zoom: 15.5,
  near: WIRE.zoom,
  /** How far the branches go, m, but so many characters at least; how many leap at once, and with how many kinks. */
  reach: 2.6,
  least: 5.4,
  branches: [2, 5],
  kinks: 4,
  /** While the light is on they leap anew every so many ms, about, and then die away in so many. */
  leap: 55,
  dies: 110,
  /** No two bursts are as large; at two places at once one of them starts later, by such a share of the time that the light is on. */
  sizes: [0.75, 1.15],
  late: [0.15, 0.5],
  /** So many bursts are a spark that runs down the wire and off its end, or a shower of sparks from the pole; and the rest strikes. */
  shares: { run: 0.24, shower: 0.2 },
  /** Of those so many are at the pole alone, and so many more at the wire's end too; the others are only there. So many strike twice. */
  strikes: { pole: 0.4, both: 0.75, twice: 0.7 },
  /** And so many of those at the wire's end throw it to its other side, and strike once. */
  jerks: 0.45,
  /** How long the light is on, off and on again, ms, of two strikes, and how long it is on of any other. */
  lit: {
    two: [
      [90, 220],
      [70, 220],
      [150, 320],
    ],
    one: [170, 330],
  },
  /** After the last place it lights up it is still for so long, ms, seldom the longest: at least the second that nothing may light up in again. */
  rests: [1010, 2400],
  /** The first one comes so long after the bang, ms. */
  first: [2300, 3000],
  /** So many sparks in a shower and off the wire's end, which go so far, m, but so many characters at least, for so long, ms. */
  sparks: 18,
  flung: 11,
  far: 4.6,
  farthest: 8.5,
  flies: 1050,
  /**
   * Its smoke: how long it takes to where it is gone, s, how fast it goes by itself and in a wind of
   * strength 1, m/s, how far it sways and how wide it gets, as shares of its length, and how long it
   * takes to follow a gust, s.
   */
  smoke: { lasts: 5, pace: 0.7, drift: 1.2, sways: 0.11, widens: 0.08, follows: 2.5 },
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
/** And its smoke, from thick to thin, by day so dark that it may come and go: that flashes nowhere. */
const SMOKE = [
  ['%', '&', 0x5b5751, 0xa49f97],
  ['o', '%', 0x56534e, 0x8e8a84],
  [':', "'", 0x504d49, 0x74716c],
] as const;

/** The moment it comes down: how many sparks for how long, s, for how long arcs leap, ms, how large they are, and for how long the ground is lit by it, s (`FLARE` in power.ts). */
const BANG = { sparks: 26, seconds: 1.3, lit: [0, 420], size: 1.3, light: 0.56 } as const;
/** Its star from farther off, a character at a time from its middle. */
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
/** What is left of that where a strike follows. */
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

/** The line comes down, and its `wire` with it: that has the places it goes over to itself, or they would flash. */
export function bang(at: LngLat, seed: number, wire?: FallenWire): Touch {
  let swept: { wide: number; places: Set<string> } | undefined;
  return {
    at,
    seconds: BANG.seconds,
    layer: 'over',
    key: 'line',
    draw(pen) {
      const { sparks, seconds } = BANG;
      const { wide, tall } = pen;
      if (swept?.wide !== wide)
        swept = { wide, places: wire ? sweeps(wire, seed, wide, tall) : new Set() };
      const { places } = swept;
      const shapes = shapesOf(BANG, seed, 0, 0, [0, 0], pen);
      for (const place of places) shapes.cells.delete(place);
      leap(shapes, 1000 * pen.age, pen.mark);
      shower(seed, sparks, [0, 2 * Math.PI], pen.age / seconds, [0, 0], [...shapes.cells.keys(), ...places], pen); // prettier-ignore
    },
  };
}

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
  const { shares, strikes, jerks, sizes, rests, flies } = ARCS;
  const what = dice(61);
  const kind = what < shares.shower ? 'shower' : wire && what > 1 - shares.run ? 'run' : 'strike';
  const [striking, where] = [kind === 'strike', dice(62)];
  const loose = !!wire && (striking ? where >= strikes.pole : kind === 'run');
  // Where the wire is struck it may jerk to its other side.
  const was = last?.sway ?? 0;
  const jerk = striking && loose && dice(63) < jerks;
  const sway = jerk ? WIRE.jerk * (was > 0 ? -1 : 1) * (0.5 + 0.5 * dice(64)) : was;
  const at: LngLat[] = !loose || (striking && where < strikes.both) ? [pole] : [];
  if (loose) {
    const [east, south] = curveOf(wire, id, 1, () => was).at(-1)!;
    at.push(localMetricProjection(pole).from([east, -south]));
  }
  // As it is thrown it goes over places that the light has lit up, so that is once.
  const twice = striking && !jerk && dice(65) < strikes.twice;
  // Not before the spark is there.
  const late = kind === 'run' ? (1000 * wire!.length) / WIRE.runs : 0;
  const lasts = twice ? ARCS.lit.two : [ARCS.lit.one];
  const lit = [late];
  lasts.forEach((range, i) => lit.push(lit.at(-1)! + between(range, dice(68 + i))));
  const size = between(sizes, dice(67));
  /** When it may light up a place for the last time. */
  const ends = striking ? (jerk ? 1000 * (WIRE.thrown.after + WIRE.thrown.seconds) : lit.at(-1)!) : late + flies; // prettier-ignore
  return {
    burst: { count, since: now, kind, at, lit, size, was, sway },
    next: now + ends + between(rests, dice(66) ** 2),
    // The larger, the louder.
    loud: (twice ? 0.65 : striking ? 0.15 : 0.3) + (twice ? 0.35 : 0.45) * dice(67),
  };
}

/** The branches of the `leap`th leap of a burst, each a jagged way out from its place, m east and south: the first the longest. */
export function branches(seed: number, leap: number, far: number): Meters[][] {
  const { branches: many, kinks } = ARCS;
  const own = (tag: number) => sample(seed, leap * 8 + 7, tag);
  const count = Math.round(between(many, own(70)));
  const turn = 2 * Math.PI * own(71);
  return Array.from({ length: count }, (_, i) => {
    const dice = (tag: number) => sample(seed, leap * 8 + i, tag);
    const way = turn + ((i + 0.7 * dice(71)) / count) * 2 * Math.PI;
    const long = (far * (i ? 0.4 + 0.6 * dice(72) : 1.25)) / kinks;
    let [x, y] = [0, 0];
    const points: Meters[] = [[0, 0]];
    for (let k = 0; k < kinks; k++) {
      const heading = way + (k % 2 ? 1 : -1) * (0.2 + 0.7 * dice(73 + k));
      for (let part = 0; part < 5; part++) {
        x += (Math.cos(heading) * long) / 5;
        y += (Math.sin(heading) * long) / 5;
        points.push([x, y]);
      }
    }
    return points;
  });
}

/** A character of arcs: from which leap on it is there and until which, how it looks from each of them on, how far out it is, 0-1, and whether it is white or blue. */
type Arc = { from: number; until: number; glyphs: [leap: number, glyph: string][]; share: number; color: 0 | 1 }; // prettier-ignore
type Shapes = { on: number; off: number; leapAt: (ms: number) => number; cells: Map<string, Cell & Arc> }; // prettier-ignore
/**
 * All the shapes the arcs of a burst have at one of its places, one after another, while its light is
 * on for the `strike`th time. A character that an earlier and a later one of them have stays in
 * between, or it would flash. They start `late` by such a share of that time.
 */
function shapesOf(
  { lit, size }: Pick<Burst, 'lit' | 'size'>,
  seed: number,
  strike: number,
  late: number,
  [ox, oy]: Meters,
  { wide, tall }: Pen,
): Shapes {
  const { leap, reach, least } = ARCS;
  const off = lit[2 * strike + 1]!;
  const on = between([lit[2 * strike]!, off], late);
  const far = size * Math.max(reach, least * wide);
  // None lasts as long as another.
  const leapAt = (ms: number) => {
    let i = 0;
    while (i + 1 + 0.7 * (sample(seed, i, 78) - 0.5) <= (Math.min(ms, off) - on) / leap) i++;
    return i;
  };
  const cells: Shapes['cells'] = new Map();
  for (let i = 0, last = leapAt(off); i <= last; i++) {
    const own = strike * 16 + i;
    const long = far * (i ? 0.5 + 0.5 * sample(seed, own, 79) : 1);
    for (const branch of branches(seed, own, long)) {
      const line = strokes(branch.map(([x, y]) => [ox + x, oy + y]), wide, tall).slice(1); // prettier-ignore
      line.forEach(({ glyph, col, row }, k) => {
        const at = `${col},${row}`;
        let cell = cells.get(at);
        if (!cell) {
          // White round its root, and blue farther out.
          const color = Math.hypot(col * wide - ox, row * tall - oy) < 0.45 * far ? 0 : 1;
          cells.set(at, (cell = { col, row, from: i, until: i, glyphs: [], share: 0, color }));
        }
        cell.until = i;
        cell.share = (k + 1) / line.length;
        cell.glyphs.push([i, glyph]);
      });
    }
  }
  // Its middle is there all the time.
  const [col, row] = [Math.round(ox / wide), Math.round(oy / tall)];
  cells.set(`${col},${row}`, { col, row, from: 0, until: Infinity, glyphs: [[0, '*']], share: 0, color: 0 }); // prettier-ignore
  return { on, off, leapAt, cells };
}
/** Those arcs, `ms` after the burst began, and then for a moment what is left of the last ones, less and less from their tips on. */
function leap({ on, off, leapAt, cells }: Shapes, ms: number, mark: Pen['mark']) {
  const dying = (ms - off) / ARCS.dies;
  if (ms < on || dying >= 1) return;
  const now = leapAt(ms);
  for (const { col, row, from, until, glyphs, share, color } of cells.values()) {
    if (from > now || until < now || (dying > 0 && share > 0.75 * (1 - dying))) continue;
    const [, glyph] = glyphs.filter(([since]) => since <= now).at(-1)!;
    // What is at its middle anyway shines nearly as bright.
    mark(glyph, col, row, BLUE[dying <= 0 ? color : until === Infinity ? 1 : 2], true);
  }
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
  lies: readonly string[],
  { wide, tall, mark }: Pen,
) {
  const { far: most, farthest } = ARCS;
  const reach = Math.max(most, farthest * wide);
  const taken = new Map(lies.map((place) => [place, -1]));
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
 * Where its smoke is: it goes downwind from the pole, `blown` so many m/s east and south, in a line
 * that winds and widens, and how far along that each place is, 0-1. Its bends go along with it, so
 * slowly that no place flashes.
 */
function smokeAt(seed: number, seconds: number, [east, south]: Meters, { wide, tall }: Pen) {
  const { lasts, sways, widens } = ARCS.smoke;
  const long = Math.hypot(east, south) * lasts;
  const many = Math.ceil((2 * long) / wide);
  const cells = new Map<string, Cell & { s: number }>();
  for (let i = 1; i <= many; i++) {
    const s = i / many;
    const back = s - seconds / lasts;
    const bend = Math.sin(4.5 * back + seed) + 0.4 * Math.sin(10 * back + 2 * seed);
    for (const side of [0, -1, 1]) {
      const off = s * (sways * bend + side * widens);
      const [col, row] = [
        Math.round((lasts * (east * s - south * off)) / wide),
        Math.round((lasts * (south * s + east * off)) / tall),
      ];
      const at = `${col},${row}`;
      if ((col || row) && !cells.has(at)) cells.set(at, { col, row, s });
    }
  }
  return cells;
}
/** It drifts along there and thins out. `gone`, 0-1: so much of it, from the pole on, has drifted off since it was put out. */
const wisp = (
  cells: ReturnType<typeof smokeAt>,
  seconds: number,
  gone: number,
  { night, mark }: Pen,
) =>
  cells.forEach(({ col, row, s }) => {
    if (s < gone || s * ARCS.smoke.lasts > seconds) return;
    const part = Math.min(2, Math.floor(s * 3));
    const [thick, thin, day, dark] = SMOKE[part]!;
    // What it is made of drifts along with it, each row by itself; there are gaps where it is dark enough.
    const own = sample(
      9999 + Math.floor(14 * (s - seconds / ARCS.smoke.lasts) + 0.4 * row),
      row,
      91,
    );
    if (part === 2 && own > 1.9 - 1.5 * s) return;
    // It has no light of its own.
    mark(own < 0.35 ? thick : thin, col, row, night < 0.5 ? day : dark);
  });

export class Sparks implements Sight {
  /** The line that is down, while it shows, and what of it is to be pointed at, m east and south of its pole. */
  private shown: { at: LngLat; places: readonly Meters[] } | undefined;
  /** Which line smokes, for how long by now, s, how that is blown, m/s, and when it was last asked, ms. */
  private smokes: { id: number; seconds: number; blown: Meters; at: number } | undefined;
  /** Since when the crew has been at which line, or the light been back, ms: it smokes no more. */
  private out: { id: number; since: number } | undefined;

  step(scene: SightScene): readonly LiveTouch[] {
    const { now, camera, bounds, outage } = scene;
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
    const wire: Meters[] = near && !over && fault.wire ? curveOf(fault.wire, id, 1, swayAt(burst, now)) : [[0, 0]]; // prettier-ignore
    if (outage.back === undefined) this.shown = { at, places: wire };
    const all: LiveTouch[] = [];
    const add = (draw: (pen: Pen) => void, place: LngLat = at) =>
      all.push({ ...it, id: all.length, at: place, draw });
    const gone = this.out ? (now - this.out.since) / 2500 : 0;
    const { seconds, blown } = this.smoke(id, scene, burst, it.age);
    if (near && gone < 1)
      add((pen) => {
        const cells = smokeAt(id, seconds, blown, pen);
        // It goes under the wire, all of which stays to be seen.
        for (const { col, row } of strokes(wire, pen.wide, pen.tall)) cells.delete(`${col},${row}`);
        wisp(cells, seconds, gone, pen);
      });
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
    const strike = burst.lit.filter((turn, i) => i % 2 === 0 && ms >= turn).length - 1;
    if (strike >= 0)
      add((pen) => {
        const places = burst.at.map((place): Meters => {
          const [east, north] = localMetricProjection(at).to(place);
          return [east, -north];
        });
        // At two places at once one of them is late, and where they meet it is only one of them.
        const dice = 2 * sample(seed, 0, 77);
        const taken = new Set<string>();
        places.forEach((place, i) => {
          const late = places[1] && i === Math.floor(dice) ? between(ARCS.late, dice % 1) : 0;
          const shapes = shapesOf(burst, seed + 7919 * i, strike, late, place, pen);
          for (const cell of taken) shapes.cells.delete(cell);
          for (const cell of shapes.cells.keys()) taken.add(cell);
          leap(shapes, ms, pen.mark);
        });
      });
    const flown = (ms - burst.lit[0]!) / ARCS.flies;
    if (burst.kind === 'strike' || flown < 0 || flown >= 1) return all;
    // All round the pole, or on from the end of the wire.
    const runs = burst.kind === 'run';
    const [a, b] = wire.slice(-2) as [Meters, Meters];
    const way: Meters = runs ? [Math.atan2(b[1] - a[1], b[0] - a[0]), 2.6] : [0, 2 * Math.PI];
    add((pen) => {
      const lies = strokes(wire, pen.wide, pen.tall).map(({ col, row }) => `${col},${row}`);
      shower(seed, ARCS[runs ? 'flung' : 'sparks'], way, flown, runs ? b : [0, 0], lies, pen);
    });
    return all;
  }
  /** The smoke of a line, a moment on: it takes a while to follow the wind, and none of it moves in the light of a burst, or the places it leaves would flash. */
  private smoke(id: number, { now, wind }: SightScene, burst: Burst | undefined, fell: number) {
    const { pace, drift, follows } = ARCS.smoke;
    const { dir = [0.8, -0.6], strength = 0 } = wind ?? {};
    const fast = pace + drift * strength;
    const [east, south] = [dir[0] * fast, dir[1] * fast];
    const last = this.smokes?.id === id ? this.smokes : { seconds: fell, blown: [east, south] as const, at: now }; // prettier-ignore
    const lit = fell < BANG.light || (burst && turnsIn(burst, now) % 2);
    const dt = lit ? 0 : Math.max(0, now - last.at) / 1000;
    const share = Math.min(1, dt / follows);
    const blown = [between([last.blown[0], east], share), between([last.blown[1], south], share)] as const; // prettier-ignore
    return (this.smokes = { id, seconds: last.seconds + dt, blown, at: now });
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

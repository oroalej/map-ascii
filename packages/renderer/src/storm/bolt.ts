/**
 * Lightning that is seen to strike (SPEC.md §4 "Lightning"): on a map that leans, a bolt comes down out
 * of the sky, in from beyond the edge of the screen, on a tall roof or tree. It is jagged, with short
 * branches off it, and where it hits, sparks fly and something glows on for a moment. From straight
 * above there is no bolt: it would come at the eye. One that a visitor calls down (atlas/strikes.ts) is
 * seen from there too, as it runs out on all sides over what it hit. In single characters, like whatever
 * answers a click (touch/touches.ts).
 *
 * Flashing light harms some people, so no place gets brighter more than twice in any second (WCAG
 * 2.3.1), the flash over the map with it (life/lightning.ts). All that shines does so from the first
 * moment on, lights up again only as the flash flickers, and otherwise only goes out.
 */
import { utilitySeed } from '@atlas/shared';
import { sample } from '../life/exhaust';
import { heardFrom, LIGHTNING, pulseAt, type Strike } from '../life/lightning';
import { hashed } from '../life/sky';
import { clamp } from '../math';
import { raisedOf } from '../tilt';
import { between } from '../touch/ink';
import type { LiveTouch, Pen } from '../touch/touches';
import type { Sight, SightScene } from './sights';
import type { Meters } from './street';
import { BLUE, strokes } from './wire';

type LngLat = readonly [number, number];
type Point = readonly [number, number];

export const BOLT = {
  /** So many of the strikes in a storm come down in view, if something tall stands there, and all of those right here. */
  seen: 0.6,
  /** It hits what counts as so high at least, as a house of 6 m does; the higher, the sooner, give or take such a share by chance. */
  least: raisedOf(6),
  chance: 0.5,
  /** And only so far out, from the middle (0) to the edge of the screen (1), or there is no room for it. */
  out: [0.16, 0.55],
  /** The screen is looked over in steps of so many CSS px. */
  steps: 36,
  /** So many kinks, and as many more with every so many characters; and how far off its way each goes, as a share of its length. */
  kinks: [5, 9],
  strays: 0.06,
  /** Its branches: how many, how long, as a share of it, and how far they turn from its way, radians. */
  branches: [4, 7],
  long: [0.1, 0.28],
  turns: [0.4, 1.15],
  /** It dies away by e every so many s, a little more slowly than the map around it. */
  decay: 0.2,
  /** How bright it is while it still shows in each of its colors, from white on. */
  colors: [0.6, 0.27, 0.12, 0.05],
  /** So many sparks fly so far, m, but so many characters at least, for so long, s. */
  sparks: 14,
  far: 4.6,
  farthest: 9.5,
  flies: 0.95,
  /** Where it hit it glows on for so long, s. */
  glows: 2.6,
  /**
   * From straight above so many arms run out from where it hit, so far, m, but so many characters at
   * least, the shortest such a share of that, in so many kinks that each turn so far, radians. One in
   * two forks, from there on along it, and that fork is so long, as shares.
   */
  arms: {
    ...{ count: 7, reach: 8, least: 12, short: 0.55, kinks: 6, bends: 0.75 },
    ...{ forks: 0.65, long: 0.45 },
    from: [0.3, 0.6],
  },
} as const;

const SEEN = utilitySeed('lightning:seen');
/** From white hot to a dull red, and what draws each, of a spark, which is a stroke at first, and of what glows on. */
const HEAT = [
  [undefined, 0xffffff],
  [undefined, 0xfff0a0],
  ['+', 0xffc24a],
  ['.', 0xd8702a],
] as const;
const EMBERS = [
  ['#', 0xffffff],
  ['*', 0xffe08a],
  ['o', 0xff9a3c],
  ['+', 0xc8501e],
  ['.', 0x7c2c14],
] as const;

/** What a strike needs to know of the map to come down on it; CSS px. */
export type Aim = {
  size: Point;
  /** What is seen at a point of the screen (tilt-read.ts), and where on the ground a point is. */
  seen: (
    point: Point,
  ) => { built: boolean; leaves: boolean; foot: Point; high: number } | undefined;
  ground: (point: Point) => LngLat;
  metersPerPx: number;
};
/** Where it struck, at the foot of what it hit; what that counts as high (tilt.ts), and the way out of the screen from its top, m. */
type Hit = {
  id: number;
  heard: Pick<Strike, 'far' | 'side' | 'thunder'> & { at: LngLat };
  high: number;
  /** None from straight above. */
  way?: Meters | undefined;
};

/** The way out of the screen from a place on it; none right in its middle, where the bolt would come at the eye. */
function wayOut([x, y]: Point, [width, height]: Point, metersPerPx: number): Meters | undefined {
  const [east, south] = [x - width / 2, y - height / 2];
  const from = Math.max(Math.abs(east) / (width / 2), Math.abs(south) / (height / 2));
  if (from < BOLT.out[0]) return undefined;
  // On to a little beyond the edge that it comes in over.
  const edge = 1.15 / from - 1;
  return edge > 0 ? [east * edge * metersPerPx, south * edge * metersPerPx] : undefined;
}

/** The roof or tree that a strike comes down on, if there is one that has room for it. */
export function targetOf(id: number, { size, seen, ground, metersPerPx }: Aim): Hit | undefined {
  const middle = size.map((side) => side / 2) as [number, number];
  const { steps, out, least, chance } = BOLT;
  let best: { score: number; top: Point; foot: Point; high: number } | undefined;
  for (let y = steps / 2, i = 0; y < size[1]; y += steps)
    for (let x = steps / 2; x < size[0]; x += steps, i++) {
      const from = Math.max(Math.abs(x / middle[0] - 1), Math.abs(y / middle[1] - 1));
      if (from < out[0] || from > out[1]) continue;
      const there = seen([x, y]);
      if (!there || !(there.built || there.leaves) || there.high < least) continue;
      // The nearer to the middle, the longer it is.
      const score = there.high * (1.4 - from) * (1 + chance * sample(id, i, 31));
      if (score > (best?.score ?? 0)) best = { score, top: [x, y], ...there };
    }
  if (!best) return undefined;
  const { top, foot, high } = best;
  const [east, south] = [foot[0] - middle[0], foot[1] - middle[1]];
  return {
    id,
    heard: {
      ...heardFrom(Math.hypot(east, south) * metersPerPx),
      ...{ at: ground(foot), side: clamp(top[0] / middle[0] - 1, -1, 1) },
    },
    high,
    way: wayOut(top, size, metersPerPx),
  };
}

/** The bolt from what it hit (0, 0) out along its `way`, and its branches, which come down beside it. */
export function shapeOf(seed: number, [east, south]: Meters, characters: number): Meters[][] {
  const { kinks, strays, branches, long, turns } = BOLT;
  const dice = (i: number, tag: number) => sample(seed, i, tag);
  const many = Math.round(kinks[0] + characters / kinks[1]);
  // It strays the more the nearer it is to the eye, which is out at the edge.
  const corners = Array.from({ length: many + 1 }, (_, i): Meters => {
    const s = (i + (i && i < many ? 0.7 * (dice(i, 32) - 0.5) : 0)) / many;
    const off = i ? (i % 2 ? 1 : -1) * strays * (0.35 + s) * (0.25 + 1.2 * dice(i, 33)) : 0;
    return [east * s - south * off, south * s + east * off];
  });
  const all = [corners];
  const count = Math.round(between(branches, dice(0, 34)));
  for (let b = 0; b < count; b++) {
    const own = 100 * (b + 1);
    const at = Math.min(many - 1, 1 + Math.floor((many - 1) * ((b + dice(own, 35)) / count)));
    const reach = between(long, dice(own, 36)) * (0.5 + at / many);
    const turn = (b % 2 ? 1 : -1) * between(turns, dice(own, 37));
    let [x, y] = corners[at]!;
    const branch: Meters[] = [[x, y]];
    for (let k = 0; k < 4; k++) {
      // Down, as the bolt itself goes: in toward the middle.
      const heading = turn + (k % 2 ? 1 : -1) * 0.55 * dice(own + k, 38);
      const [cos, sin] = [Math.cos(heading), Math.sin(heading)];
      x -= ((east * cos - south * sin) * reach) / 4;
      y -= ((south * cos + east * sin) * reach) / 4;
      branch.push([x, y]);
    }
    all.push(branch);
  }
  return all;
}

/** Its arms as they run out from where it hit (0, 0), seen from straight above, each with what forks off it. */
export function armsOf(seed: number, reach: number): Meters[][] {
  const { count, short, kinks, bends, forks, from, long } = BOLT.arms;
  const run = (start: Meters, heading: number, length: number, many: number, of: number) => {
    const line: Meters[] = [start];
    let [x, y] = start;
    for (let k = 0; k < many; k++) {
      const turned = heading + (k % 2 ? 1 : -1) * bends * sample(seed, of + k, 46);
      x += (Math.cos(turned) * length) / many;
      y += (Math.sin(turned) * length) / many;
      line.push([x, y]);
    }
    return line;
  };
  const turn = 2 * Math.PI * sample(seed, 0, 47);
  return Array.from({ length: count }, (_, i) => i).flatMap((i) => {
    const own = 100 * (i + 1);
    const heading = turn + ((i + 0.6 * sample(seed, own, 48)) / count) * 2 * Math.PI;
    const length = reach * between([short, 1], sample(seed, own, 49));
    const arm = run([0, 0], heading, length, kinks, own);
    if (sample(seed, own, 50) >= forks) return [arm];
    const at = arm[Math.max(1, Math.round(kinks * between(from, sample(seed, own, 51))))]!;
    const side = sample(seed, own, 52) < 0.5 ? -1 : 1;
    return [arm, run(at, heading + 0.8 * side, length * long, 3, own + 50)];
  });
}

/** Straight lines from corner to corner, in steps no longer than so much. */
const filled = (corners: readonly Meters[], step: number): Meters[] =>
  corners.flatMap((to, i) => {
    const from = corners[i - 1];
    if (!from) return [to];
    const many = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / step));
    return Array.from({ length: many }, (_, k): Meters => {
      const s = (k + 1) / many;
      return [between([from[0], to[0]], s), between([from[1], to[1]], s)];
    });
  });

type Cell = { glyph: string; col: number; row: number };
/** All its characters at a zoom: the bolt, `dim` ones of its branches, and sparks with how far along their way each is. */
type Shape = {
  wide: number;
  /** What is kept clear round the bolt, so that it stands apart from what is drawn with strokes too. */
  clear: { col: number; row: number }[];
  bolt: (Cell & { dim: number })[];
  sparks: (Cell & { share: number; lasts: number })[];
  embers: { col: number; row: number; lasts: number }[];
};

function drawnAs(id: number, way: Meters | undefined, wide: number, tall: number): Shape {
  const taken = new Set<string>();
  const free = (col: number, row: number) => {
    const at = `${col},${row}`;
    return !taken.has(at) && !!taken.add(at);
  };
  const embers = [];
  for (let i = 0; i < 9; i++) {
    const [col, row] = [(i % 3) - 1, Math.floor(i / 3) - 1];
    if (i === 4 || sample(id, i, 41) < 0.6)
      if (free(col, row)) embers.push({ col, row, lasts: i === 4 ? 1 : 0.35 + 0.5 * sample(id, i, 42) }); // prettier-ignore
  }
  const sparks: Shape['sparks'] = [];
  const reach = Math.max(BOLT.far, BOLT.farthest * wide);
  for (let i = 0; i < BOLT.sparks; i++) {
    const turn = ((i + 0.8 * sample(id, i, 43)) / BOLT.sparks) * 2 * Math.PI;
    const far = reach * (0.45 + 0.55 * sample(id, i, 44));
    const lasts = 0.55 + 0.45 * sample(id, i, 45);
    const ray = filled([[0, 0], [far * Math.cos(turn), far * Math.sin(turn)]], 0.3 * Math.min(wide, tall)); // prettier-ignore
    const line = strokes(ray, wide, tall);
    line.forEach((cell, k) => {
      if (free(cell.col, cell.row)) sparks.push({ ...cell, share: k / line.length, lasts });
    });
  }
  const step = 0.3 * Math.min(wide, tall);
  const bolt: Shape['bolt'] = [];
  const { arms } = BOLT;
  for (const arm of way ? [] : armsOf(id, Math.max(arms.reach, arms.least * wide))) {
    const line = strokes(filled(arm, step), wide, tall);
    // The farther out, the thinner and the sooner gone.
    line.forEach(({ glyph, col, row }, i) => {
      const dim = Math.hypot(col, (row * tall) / wide) / arms.least;
      const thick = i < 0.3 * line.length;
      if (free(col, row)) bolt.push({ glyph: thick ? '#' : glyph, col, row, dim: 1.8 * dim });
    });
  }
  const characters = way ? Math.hypot(way[0] / wide, way[1] / tall) : 0;
  (way ? shapeOf(id, way, characters) : []).forEach((corners, branch) => {
    const line = strokes(filled(corners, step), wide, tall);
    line.forEach((cell, i) => {
      const { glyph, col, row } = cell;
      if (branch) {
        if (free(col, row)) bolt.push({ ...cell, dim: 1 + i / line.length });
        return;
      }
      // It is solid in its middle, with a stroke along it on each side.
      if (free(col, row)) bolt.push({ glyph: '#', col, row, dim: 0 });
      const [right, down] = glyph === '-' ? [0, 1] : [1, 0];
      for (const side of i > 0.35 * line.length ? [1, -1] : [1])
        if (free(col + side * right, row + side * down))
          bolt.push({ glyph, col: col + side * right, row: row + side * down, dim: 0.5 });
    });
  });
  const clear: Shape['clear'] = [];
  for (const { col, row, dim } of [...bolt, ...sparks.map((cell) => ({ ...cell, dim: 1 }))])
    for (let down = -1; down <= 1; down++)
      for (let right = dim < 1 ? -2 : -1; right <= (dim < 1 ? 2 : 1); right++)
        if (free(col + right, row + down)) clear.push({ col: col + right, row: row + down });
  return { wide, bolt, clear, sparks, embers };
}

/** How bright the bolt is so long after it struck, 0-1. */
export const shineOf = ({ since, twice }: Pick<Strike, 'since' | 'twice'>) =>
  Math.max(
    pulseAt(since, BOLT.decay),
    twice ? LIGHTNING.flicker.light * pulseAt(since - LIGHTNING.flicker.at, BOLT.decay) : 0,
  );

function draw(
  { bolt, clear, sparks, embers }: Shape,
  strike: Pick<Strike, 'since' | 'twice'>,
  mark: Pen['mark'],
) {
  const { since } = strike;
  const shine = shineOf(strike);
  for (const { glyph, col, row, dim } of bolt) {
    const color = BOLT.colors.findIndex((least) => shine * (1 - 0.35 * dim) >= least);
    if (color >= 0) mark(glyph, col, row, BLUE[color as 0 | 1 | 2 | 3], true);
  }
  if (shine >= BOLT.colors[2]) for (const { col, row } of clear) mark(' ', col, row, 0, true);
  const flown = since / BOLT.flies;
  for (const { glyph: stroke, col, row, share, lasts } of sparks) {
    // Each has gone by there, ever slower, and leaves nothing behind it.
    if (flown > lasts * (0.12 + 0.88 * share ** 1.6)) continue;
    const [glyph = stroke, color] = HEAT[Math.min(HEAT.length - 1, Math.floor((flown / lasts) * HEAT.length))]!; // prettier-ignore
    mark(glyph, col, row, color, true);
  }
  for (const { col, row, lasts } of embers) {
    const cooled = since / (BOLT.glows * lasts);
    if (cooled >= 1) continue;
    const [glyph, color] = EMBERS[Math.floor(cooled * EMBERS.length)]!;
    mark(glyph, col, row, color, true);
  }
}

export class Bolts implements Sight {
  /** The last that came down in view, and when, ms. */
  hit: Hit | undefined;
  private twice = false;
  private struck = 0;
  private shape: Shape | undefined;

  /** A strike that has just begun, `now`: it may come down on something in view. */
  begin({ id, since, twice, thunder }: Strike, seed: number, aim: Aim, now: number) {
    this.clear();
    if (hashed(id, SEEN ^ seed) >= BOLT.seen && thunder >= LIGHTNING.here) return;
    this.hit = targetOf(id, aim);
    this.twice = twice;
    this.struck = now - 1000 * since;
  }

  /** One that a visitor called down on a place, `now`; where that is on a map that leans (`wayOut`). */
  land(hit: Omit<Hit, 'way'>, seen: Readonly<Parameters<typeof wayOut>> | undefined, now: number) {
    this.clear();
    this.hit = { ...hit, way: seen && wayOut(...seen) };
    this.twice = false;
    this.struck = now;
  }

  step({ now }: SightScene): readonly LiveTouch[] {
    const { hit, twice } = this;
    const since = (now - this.struck) / 1000;
    if (!hit || since >= BOLT.glows) return [];
    const { id, heard, high, way } = hit;
    return [
      {
        ...{ id, at: heard.at, high, age: since, seconds: BOLT.glows, layer: 'over' },
        fore: true,
        draw: ({ wide, tall, mark }) => {
          if (this.shape?.wide !== wide) this.shape = drawnAs(id, way, wide, tall);
          draw(this.shape, { since, twice }, mark);
        },
      },
    ];
  }
  clear() {
    this.hit = this.shape = undefined;
  }
}

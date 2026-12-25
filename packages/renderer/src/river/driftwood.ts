/**
 * What a wild river carries (SPEC.md §4 "Storms"): branches that the storm broke off, some of them half a
 * tree, rush down with the current and turn as they go; and in the whirlpools behind the bridges' posts
 * (river/current.ts `WHIRLPOOLS`) leaves and sticks go round until they are drawn under. Nobody simulates
 * them: where each is follows from how far the water has run.
 */
import { METERS_PER_DEGREE } from '@atlas/shared';
import { branchArt, branchColors } from '../drawings/branch';
import { sample } from '../life/exhaust';
import type { LngLatBounds } from '../life/procession';
import { ramp } from '../life/sky';
import { WHIRL_LEAVES } from '../storm/whirls';
import { between } from '../touch/ink';
import type { LiveTouch, Pen } from '../touch/touches';
import { inside } from '../wildlife/plane';
import type { LngLat } from '../wildlife/scene';
import { WHIRLPOOLS } from './current';
import type { Post, Step, Way } from './ways';

export const DRIFT = {
  /** One branch every so many m down a river at its wildest, and how far it strays from there, of that. */
  apart: 34,
  strays: 0.8,
  /** No more than so many in view. */
  most: 9,
  /** How long and how wide they are, m. */
  long: [3.6, 8.5],
  broad: [0.32, 0.44],
  /** How far to its bank one may be, as a share, and how far it weaves about that, m, in how many m. */
  aside: 0.62,
  weaves: [1.1, 46],
  /** It turns round once in so many m, one way or the other, and in how many steps. */
  turns: [55, 140],
  steps: 40,
  /** How much wilder the river gets while one comes up out of the water, 0-1. */
  rises: 0.12,
  /** From how much ground a character covers, m, there are none to be told. */
  far: 1.7,
  /** What goes round in a whirlpool at a time, and how far it goes until it is drawn under, m of water. */
  round: 5,
  sinks: 38,
} as const;

type Wild = { ways: readonly Way[]; posts: readonly Post[]; wild: number };
/** Where in the view, and how much ground a character covers there, m. */
type Seen = { bounds: LngLatBounds; wide: number; time: number };

/** Between two steps of a way, `off` m to the right of its middle. */
function placeAt(a: Step, b: Step, along: number, off: number): LngLat {
  const t = (along - a.along) / (b.along - a.along || 1);
  const mix = (from: number, to: number) => from + (to - from) * t;
  const [lng, lat] = [mix(a.at[0], b.at[0]), mix(a.at[1], b.at[1])];
  const north = 1 / METERS_PER_DEGREE,
    east = north / Math.cos((lat * Math.PI) / 180);
  return [lng - mix(a.south, b.south) * off * east, lat - mix(a.east, b.east) * off * north];
}

/** `went`: how far the water in the middle of the rivers has run, m. */
export function driftwood({ ways, posts, wild }: Wild, went: number, seen: Seen): LiveTouch[] {
  const { bounds, wide, time } = seen;
  if (!wild || wide > DRIFT.far) return [];
  const touches: LiveTouch[] = [];
  const { apart, strays, most, aside, weaves, rises, long } = DRIFT;
  const one = { age: time, seconds: Infinity, layer: 'water', glides: true, under: true } as const;
  for (const { seed, start, steps } of ways)
    for (let i = 0; i + 1 < steps.length; i++) {
      const [a, b] = [steps[i]!, steps[i + 1]!];
      if (!inside(bounds, a.at, 24)) continue;
      // Every branch has a place of its own in the water, which goes by.
      const from = (start + a.along - went) / apart,
        to = (start + b.along - went) / apart;
      for (let k = Math.floor(from - strays); k <= to; k++) {
        const at = k + strays * sample(seed, k, 581);
        if (at < from || at >= to) continue;
        const shown = ramp(wild - (1 - rises) * sample(seed, k, 582), 0, rises);
        if (!shown || touches.length >= most) continue;
        const along = at * apart + went - start;
        const lane = 2 * sample(seed, k, 583) - 1;
        const [swing, every] = weaves;
        const off =
          lane * aside * (lane < 0 ? a.left : a.right) +
          swing * Math.sin((2 * Math.PI * went) / every + 6 * sample(seed, k, 584));
        const id = 0x6000_0000 + ((Math.imul(seed, 7919) + k) & 0xfffffff);
        const size = between(long, sample(seed, k, 585) ** 2);
        const way = 2 * Math.PI * sample(seed, k, 586) + turned(seed, k, went);
        touches.push({
          ...{ ...one, id, at: placeAt(a, b, along, off) },
          draw: (pen) => drawDrift(pen, (seed * 31 + k) & 7, size, way, shown),
        });
      }
    }
  const grown = ramp(wild, ...WHIRLPOOLS.opens);
  for (const post of grown ? posts : []) {
    if (!inside(bounds, post.at, 30)) continue;
    const at = poolOf(post);
    for (let i = 0; i < DRIFT.round; i++)
      touches.push({
        ...{ ...one, id: 0x6f00_0000 + ((post.seed * 64 + i) & 0xffffff), at },
        draw: (pen) => drawRound(pen, post, i, grown),
      });
  }
  return touches;
}

const turned = (seed: number, k: number, went: number) =>
  ((2 * Math.PI * went) / between(DRIFT.turns, sample(seed, k, 587))) *
  (sample(seed, k, 588) < 0.5 ? -1 : 1);

/** The middle of the whirlpool behind a post, as `wakeFragment` has it. */
export function poolOf({ at, east, south, deck, seed }: Post): LngLat {
  const far = deck + WHIRLPOOLS.behind + (seed % 2 ? WHIRLPOOLS.next : 0);
  const lat = at[1] - (south * far) / METERS_PER_DEGREE;
  const lng = at[0] + (east * far) / (METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180));
  return [lng, lat];
}

/** A branch in the water, turned by `way`, as much of it as has come up. */
function drawDrift({ wide, tall, art }: Pen, shape: number, size: number, way: number, up: number) {
  const { steps, broad } = DRIFT;
  const turn = ((Math.round((way / (2 * Math.PI)) * steps) % steps) + steps) % steps;
  // By whole characters, so that few drawings do for every zoom.
  const cols = Math.max(2, Math.round((size * (0.3 + 0.7 * up)) / wide));
  const length = cols * wide;
  const width = length * between(broad, shape / 7);
  art(
    {
      key: `drift/${shape}/${cols}/${turn}`,
      art: () =>
        branchArt({ seed: shape + 1, length, width }, (turn / steps) * 2 * Math.PI, [wide, tall]),
    },
    0,
    0,
    branchColors(shape < 3 ? 0.5 : 0.1),
  );
}

/** Number `i` of what goes round in a whirlpool: in from its rim, and the faster the nearer to its hole. */
function drawRound(
  { wide, tall, mark }: Pen,
  { east, south, seed, went }: Post,
  i: number,
  grown: number,
) {
  // prettier-ignore
  const { round, sinks } = DRIFT;
  const { long, wide: broad, turns, hole } = WHIRLPOOLS;
  const at = went / sinks + (i + sample(seed, i, 591)) / round;
  const [one, gone] = [Math.floor(at) * round + i, at % 1];
  const far = (0.92 * (1 - gone) + hole * gone) * grown;
  const [glyph, color] = WHIRL_LEAVES[Math.floor(sample(seed, one, 592) * WHIRL_LEAVES.length)]!;
  const hand = seed % 2 ? 1 : -1;
  const turn = 2 * Math.PI * (sample(seed, one, 593) + hand * (turns * went + 1.6 * gone ** 3));
  // Down the river and across it, then over the map.
  const [x, y] = [Math.cos(turn) * far * long, Math.sin(turn) * far * broad];
  mark(gone > 0.95 ? '.' : glyph, (east * x - south * y) / wide, (south * x + east * y) / tall, color); // prettier-ignore
}

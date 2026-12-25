/** What closes yards, lots and building sites off, as flat pieces that stand (drawings/upright.ts). */
import type { Spot, Uprights } from '../drawings/upright';
import { VINES } from '../life/vines';
import { cellHash } from '../glyphs/select';
import { Raised, type RaisedKind } from '../raster/raised-records';
import { LOT_LOOK } from '../shaders/drawings/lots';
import type { Barrier, LngLat } from './layout';
import type { StandPicture } from './pictures';

type Look = {
  front: StandPicture;
  /** The same with vines over it, once they are out. */
  vines?: StandPicture;
  high: number;
  /** From one of its posts to the next, m. */
  every: number;
  /** What color its top has, for what is closed enough to have one. */
  cap?: number;
  inks: readonly number[];
};
/**
 * Walls of hollow blocks are about 2 m high, with a column every 3 m; round an empty lot they are
 * lower. Limewash, bare blocks, and what is left of a coat of paint.
 */
const LOOKS: Partial<Record<RaisedKind, Look>> = {
  [Raised.wall]: { front: 'blocks', vines: 'blocks~', high: 2, every: 3, cap: 0xe4dfd2, inks: [0xd6cfbc, 0xb4b9c2, 0xd9b48c, 0xa9c0b0] }, // prettier-ignore
  [Raised.lot]: { front: 'blocks', vines: 'blocks~', high: 1.7, every: LOT_LOOK.posts, cap: 0xb4b8bc, inks: [0xa4a8ae] }, // prettier-ignore
  [Raised.fence]: {
    front: 'bars',
    high: 1.8,
    every: 2.4,
    cap: 0x9fb4b0,
    inks: [0x8fb0a0, 0xb0b8c4],
  },
  [Raised.wire]: { front: 'wire', vines: 'wire~', high: 1.5, every: LOT_LOOK.posts, inks: [0x98a2ac] }, // prettier-ignore
  [Raised.hedge]: { front: 'hedge', high: 1.3, every: 2.2, inks: [0x6cc95c] },
  [Raised.gate]: { front: 'gate', high: 2.1, every: 0, inks: [0x7fb8d8, 0x74c08a, 0xc8ccd4, 0xd08a6a] }, // prettier-ignore
};
/** How thick a hedge is, and how much higher the posts of a gate are than what hangs between them, m. */
const HEDGE = 0.9,
  POSTS = 0.4;
/** From how grown over the city is on, 0-1, vines show; and of so many pieces in 1 they have some. */
const GROWN = { from: 0.35, share: 0.6 } as const;
/** What is longer has a piece for every so many m, so that no two of them need be alike. */
const PIECE = 12;

/** Whether vines are on a piece of it: each is by its own dice, as they are on a flat map. */
export const vinesOn = (own: number, piece: number, overgrown: number | undefined) =>
  overgrown !== undefined &&
  overgrown > GROWN.from &&
  (cellHash(own, piece) & 255) / 256 < GROWN.share * (1 - VINES.loses * (1 - overgrown));

export function raiseBarrier(
  list: Uprights<StandPicture>,
  { kind, own, aside, points }: Barrier,
  overgrown: number | undefined,
) {
  const look = LOOKS[kind];
  if (!look) return;
  const ink = look.inks[own % look.inks.length]!;
  let piece = 0;
  const stands = (from: Spot, to: Spot, picture = look.front) => {
    const over: Spot = [from[0], from[1], look.high];
    list.sheet(from, to, over, { front: picture, ink, every: look.every || 99 });
    // Its top, so that it goes on where one looks along it.
    if (look.cap) list.line(over, [to[0], to[1], look.high], { ink: look.cap });
  };
  const along = (a: Spot, b: Spot) => {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]],
      long = Math.hypot(dx, dy) / list.meter;
    if (long < 0.3) return;
    const many = look.vines ? Math.ceil(long / PIECE) : 1;
    const at = (t: number): Spot => [a[0] + dx * t, a[1] + dy * t, 0];
    for (let i = 0; i < many; i++) {
      const vines = look.vines && vinesOn(own, piece++, overgrown) ? look.vines : undefined;
      stands(at(i / many), at((i + 1) / many), vines);
    }
    if (kind !== Raised.hedge) return;
    // One is as wide as it is high: its top shows as well.
    const half = (0.5 * HEDGE * list.meter) / (long * list.meter);
    const [ox, oy] = [-dy * half, dx * half];
    list.sheet([a[0] - ox, a[1] - oy, look.high], [b[0] - ox, b[1] - oy, look.high], [a[0] + ox, a[1] + oy, look.high], { front: 'hedge', ink, every: look.every }); // prettier-ignore
  };
  const spots = points.map((at) => list.at(at));
  if (kind === Raised.gate) {
    const [a, b] = [spots[0]!, spots.at(-1)!];
    stands(a, b);
    for (const [x, y] of [a, b])
      list.line([x, y, 0], [x, y, look.high + POSTS], { ink: 0xc8c4b8, thick: true });
    return;
  }
  if ((kind === Raised.lot || kind === Raised.wire) && spots.length === 4) {
    const [side, left, right, other] = spots as [Spot, Spot, Spot, Spot];
    const long = Math.hypot(right[0] - left[0], right[1] - left[1]) / list.meter;
    const on = (m: number): Spot => {
      const t = Math.max(0, Math.min(1, m / long));
      return [left[0] + (right[0] - left[0]) * t, left[1] + (right[1] - left[1]) * t, 0];
    };
    along(side, left);
    // The way in stays open.
    along(left, on(long / 2 + aside - LOT_LOOK.gate));
    along(on(long / 2 + aside + LOT_LOOK.gate), right);
    along(right, other);
    return;
  }
  for (let i = 1; i < spots.length; i++) along(spots[i - 1]!, spots[i]!);
}

/** The iron sheets round a building site, with its way in. */
export function raiseHoarding(
  list: Uprights<StandPicture>,
  corners: readonly [LngLat, LngLat, LngLat, LngLat],
  gate: readonly [LngLat, LngLat],
) {
  const [a, b, c, d] = corners.map((at) => list.at(at)) as [Spot, Spot, Spot, Spot];
  const [from, to] = gate.map((at) => list.at(at)) as [Spot, Spot];
  for (const [one, next] of [
    [a, from],
    [to, b],
    [b, c],
    [c, d],
    [d, a],
  ] as const)
    // prettier-ignore
    list.sheet(one, next, [one[0], one[1], 2.1], { front: 'sheets', ink: 0x86a4bc, every: 2.4 });
  for (const [x, y] of [from, to]) list.line([x, y, 0], [x, y, 2.6], { ink: 0xffb040, thick: true }); // prettier-ignore
}

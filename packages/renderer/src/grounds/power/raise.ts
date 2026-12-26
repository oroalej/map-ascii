/**
 * A power station and the lines that run out of it (`<city>.grounds.json`), beam by beam and wire by
 * wire, each as high as it is. From right above a post is only its head and a pylon an X with its arms
 * across, and on a map that leans the same list stands up (drawings/upright.ts).
 */
import type { PowerLine, PowerStation } from '@atlas/shared';
import type { Uprights } from '../../drawings/upright';
import { letter } from '../../shaders/drawings';
import type { Ground, Spot } from '../../fields/land';
import { less, plus, unit } from '../../fields/way';
import { apart } from '../../math';
import type { SteelPicture } from './pictures';

type List = Uprights<SteelPicture>;

export const STEEL = {
  /** How deep the beam of a frame is, how far below it a wire hangs, and how far apart its three wires are, m. */
  beam: 1.6,
  hangs: 2.4,
  phases: 3.2,
  /** How far a wire of the yard, and one between two pylons, hangs through in its middle: a share of its length. */
  sag: { yard: 0.02, line: 0.03 },
  /** A transformer: its length, width and height, and its bushings over that, m. */
  unit: { long: 8, wide: 4.4, high: 5, bushing: 2.2 },
  /** The racks of a filter: how far apart, how thick and high, and how far from its fence, m. */
  racks: { apart: 5.4, thick: 2, high: 6.5, inset: 2.6 },
  /**
   * A pylon: half of its foot, and of its waist, as a share of its height, and how high that is. One
   * lower than `poles` m is a single post.
   */
  pylon: { foot: 0.11, waist: 0.022, at: 0.66 },
  poles: 25,
  /** How high its arms are, and how far each reaches, as shares of its height. */
  arms: { two: [[0.93, 0.17]], six: [[0.94, 0.12], [0.82, 0.17], [0.7, 0.13]] }, // prettier-ignore
} as const;
/** Seen from above, the crossed bars of a steel beam. */
const LATTICE = letter('X');
const INK = {
  post: 0xb4bcc8,
  beam: 0xd3dcec,
  bus: 0x9a6a44,
  string: 0xa8603c,
  unit: 0xa9bdb0,
  racks: 0xc3c9d2,
  pylon: 0xe4ecf8,
  brace: 0x99a2b2,
  wire: 0xc79a6c,
} as const;

/** Meters east and south, as the ground has them, on a list. */
const putter = (list: List, ground: Ground) => (at: Spot, high: number) =>
  list.at(ground.lngLat(at), high);
type Put = ReturnType<typeof putter>;
/** To the right of a way. */
const across = ([x, y]: Spot): Spot => [-y, x];

/**
 * How much of it there is: from afar a wire for a whole circuit and a mark for a pylon, closer by a wire
 * for each side of it and its legs, and up close every wire, and what it hangs on.
 */
export type Detail = 'far' | 'plain' | 'fine';

export function raiseStation(list: List, station: PowerStation, ground: Ground, detail: Detail) {
  const fine = detail === 'fine';
  const put = putter(list, ground);
  const { high, frames, buses, banks, units } = station;
  const posts = new Map<string, Spot>();
  for (const frame of frames) {
    const spots = frame.map((at) => ground.meters(at));
    frame.forEach((at, i) => posts.set(at.join(), spots[i]!));
    for (let i = 1; i < spots.length; i++) {
      const [a, b] = [spots[i - 1]!, spots[i]!];
      list.line(put(a, high), put(b, high), { ink: INK.beam, glyph: LATTICE });
      if (fine)
        list.line(put(a, high - STEEL.beam), put(b, high - STEEL.beam), {
          ink: INK.brace,
          glyph: LATTICE,
        });
    }
  }
  for (const at of posts.values()) {
    list.line(put(at, 0), put(at, high), { ink: INK.post, thick: true });
    if (detail !== 'far') list.stamp(put(at, high + 0.1), 'head', { on: -1 });
  }
  const wires = fine ? [-1, 0, 1] : [0];
  for (const bus of buses) {
    const spots = bus.map((at) => ground.meters(at));
    for (let i = 1; i < spots.length; i++) {
      const [a, b] = [spots[i - 1]!, spots[i]!];
      const aside = across(unit(less(b, a)));
      for (const n of wires) {
        const [from, to] = [a, b].map((at) => plus(at, aside, n * STEEL.phases)) as [Spot, Spot];
        const hangs = high - STEEL.hangs;
        list.line(put(from, hangs), put(to, hangs), { ink: INK.bus, sag: STEEL.sag.yard * apart(a, b) }); // prettier-ignore
        if (fine) list.stamp(put(from, hangs + 0.8), 'string', { ink: INK.string, on: -1 });
      }
    }
  }
  for (const [lng, lat, way] of units) raiseUnit(list, put, ground.meters([lng, lat]), way);
  for (const ring of banks) raiseBank(list, put, ring.map((at) => ground.meters(at))); // prettier-ignore
}

/** A box whose `long` side lies along `way`: its four walls and its lid. */
function box(
  list: List,
  put: Put,
  { at, way, long, wide, high, ink, side, lid }: { at: Spot; way: Spot; long: number; wide: number; high: number; ink: number; side: SteelPicture; lid: SteelPicture }, // prettier-ignore
  every?: number,
) {
  const over = across(way);
  const [a, b, c, d] = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => plus(plus(at, way, (u! * long) / 2), over, (v! * wide) / 2)) as [Spot, Spot, Spot, Spot]; // prettier-ignore
  const look = { ink, ...(every && { every }) };
  for (const [from, to] of [
    [a, b],
    [b, c],
    [c, d],
    [d, a],
  ] as const)
    // prettier-ignore
    list.sheet(put(from, 0), put(to, 0), put(from, high), { front: side, ...look });
  list.sheet(put(a, high), put(b, high), put(d, high), { front: lid, ...look });
}

function raiseUnit(list: List, put: Put, at: Spot, angle: number) {
  const { long, wide, high, bushing } = STEEL.unit;
  const way: Spot = [Math.cos(angle), Math.sin(angle)];
  box(list, put, { at, way, long, wide, high, ink: INK.unit, side: 'fins', lid: 'lid' });
  for (const n of [-1, 0, 1]) {
    const foot = plus(at, way, n * long * 0.28);
    list.line(put(foot, high), put(foot, high + bushing), { ink: INK.string, thick: true });
  }
}

/** Rows of racks along the longer side of the four corners of its ground. */
function raiseBank(list: List, put: Put, [a, b, , d]: readonly Spot[]) {
  if (!a || !b || !d) return;
  const { apart: each, thick, high, inset } = STEEL.racks;
  const [first, second] = [less(b, a), less(d, a)];
  const [along, over] = apart(a, b) > apart(a, d) ? [first, second] : [second, first];
  const [long, deep] = [Math.hypot(...along), Math.hypot(...over)];
  const [way, aside] = [unit(along), unit(over)];
  const rows = Math.max(1, Math.floor((deep - 2 * inset) / each) + 1);
  for (let i = 0; i < rows; i++) {
    const at = plus(plus(a, way, long / 2), aside, deep / 2 + (i - (rows - 1) / 2) * each);
    box(list, put, { at, way, long: long - 2 * inset, wide: thick, high, ink: INK.racks, side: 'racks', lid: 'cans' }, 3); // prettier-ignore
  }
}

/** The pylons of a line and the wires from each to the next. */
export function raiseLine(list: List, line: PowerLine, ground: Ground, detail: Detail, beam = 15) {
  const far = detail === 'far';
  const put = putter(list, ground);
  const { towers, high, wires, tied = [] } = line;
  const spots = towers.map((at) => ground.meters(at));
  const last = spots.length - 1;
  const arms = wires > 2 ? STEEL.arms.six : STEEL.arms.two;
  /** Where its wires hang, both sides of every arm. */
  const hung = spots.map((at, i) => {
    const [before, after] = [spots[Math.max(0, i - 1)]!, spots[Math.min(last, i + 1)]!];
    const aside = across(unit(plus(unit(less(at, before)), unit(less(after, at)))));
    const ends = tied.includes('start') && i === 0 ? true : tied.includes('end') && i === last;
    if (!ends) raisePylon(list, put, { at, aside, high, arms, far });
    return (detail === 'fine' ? arms : arms.slice(-1)).flatMap(([up, reach], n) =>
      [-1, 1].map((side) => {
        // On a station's frame they are side by side.
        const off = ends ? side * (1 + 1.6 * n) : side * reach * high;
        return [plus(at, aside, off), ends ? beam - STEEL.hangs : up * high - 1] as const;
      }),
    );
  });
  for (let i = 1; i <= last; i++) {
    const long = apart(spots[i - 1]!, spots[i]!);
    if (far)
      list.line(put(spots[i - 1]!, high * 0.8), put(spots[i]!, high * 0.8), { ink: INK.wire }); // prettier-ignore
    else
      for (const [n, [from, up]] of hung[i - 1]!.entries()) {
        const [to, top] = hung[i]![n]!;
        list.line(put(from, up), put(to, top), { ink: INK.wire, sag: STEEL.sag.line * long });
      }
  }
}

function raisePylon(
  list: List,
  put: Put,
  { at, aside, high, arms, far }: { at: Spot; aside: Spot; high: number; arms: readonly (readonly [number, number])[]; far: boolean }, // prettier-ignore
) {
  const along: Spot = [aside[1], -aside[0]];
  const { foot, waist, at: share } = STEEL.pylon;
  const corner = (half: number, i: number) =>
    plus(plus(at, aside, i === 1 || i === 2 ? half : -half), along, i > 1 ? half : -half);
  if (far || high < STEEL.poles)
    list.line(put(at, 0), put(at, high), { ink: INK.pylon, thick: true });
  else
    for (let i = 0; i < 4; i++) {
      const [low, mid] = [corner(foot * high, i), corner(waist * high, i)];
      list.line(put(low, 0), put(mid, share * high), { ink: INK.pylon, thick: true });
      list.line(put(mid, share * high), put(at, high), { ink: INK.pylon });
      // Its braces, from leg to leg.
      const half = (foot + waist) / 2;
      list.line(put(corner(half * high, i), (share / 2) * high), put(corner(half * high, (i + 1) % 4), (share / 2) * high), { ink: INK.brace }); // prettier-ignore
    }
  for (const [up, reach] of far ? arms.slice(-1) : arms) {
    const ends = [-1, 1].map((side) => put(plus(at, aside, side * reach * high), up * high));
    list.line(ends[0]!, ends[1]!, { ink: INK.pylon, glyph: LATTICE });
  }
  list.stamp(put(at, high + 0.1), 'pylon', { ink: INK.pylon, on: -1 });
}

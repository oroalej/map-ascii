/**
 * How the farmland is divided (SPEC.md §4 "Rice plots"). OpenStreetMap maps a whole plain of paddies
 * as one area, so the plots, their dikes and the farms they belong to are made up: rows of blocks laid
 * along the roads and creeks (lay.ts), two farms to a block, six plots to a farm, no two cut alike. A
 * plot is then the same on every visit and for everyone, wherever the map comes from.
 *
 * Two sets of coordinates, both in meters: the ground's (east and south of the sky's anchor,
 * life/sky.ts), and a farm's own, along its longer side and across it. Where the land bends a farm
 * bends with it, and outside of it its own go on straight, so whoever leaves it walks in a line.
 */
import { utilitySeed, type Lay, type StripsConfig } from '@atlas/shared';
import { project, unproject } from '../camera';
import { sample } from '../life/exhaust';
import { type skyAnchor } from '../life/sky';
import { between } from '../math';
import { BLOCK, FieldLay, OPEN, type Block } from './lay';

export const LAND = {
  /** A block's side, m, and of a farm, half a block, how deep it is. */
  block: BLOCK,
  deep: BLOCK / 2,
  /** Where a farm's two rows of plots part, m, and where each is cut in three. */
  border: [22, 29],
  cuts: [
    [26, 41],
    [61, 76],
  ],
} as const;
/**
 * Where the farms are long strips (lay.ts `LONG`), two to a farm side by side, m: where they part, and
 * for how many of the farms both are one field.
 */
export const STRIPS = { border: [18, 33.5], whole: 0.35 } as const;

/** A place in one of the sets of coordinates, m. */
export type Spot = readonly [number, number];

/** One paddy: which of its farm's it is, and where it lies in the farm's own coordinates. */
export type Plot = {
  row: 0 | 1;
  col: 0 | 1 | 2;
  /** From where it starts along the farm and across it, and how long and deep it is, m. */
  at: Spot;
  size: Spot;
  /** Something of its own that never changes, 0-1. */
  own: number;
};
export type FarmShape = {
  /** What it lies by, its block there, and which half of that. */
  lay: FieldLay;
  block: Block;
  half: 0 | 1;
  /** How long it is, m. */
  long: number;
  /** Its two rows are strips, long and narrow, each a field of its own, or both of them one. */
  strips: 'two' | 'one' | undefined;
  /** Its longer side runs away from the line it goes by, and not along with that. */
  turned: boolean;
  /** Its longer side runs rather down the map than across it. */
  down: boolean;
  seed: number;
  /** Row by row. */
  plots: readonly Plot[];
  /** What the plots' texture says of how each row is cut (plots.ts), m. */
  border: number;
  cuts: readonly (readonly [number, number])[];
  /** The plot that somebody lives on, on some farms: a hut with a garden round it. */
  home: Plot | undefined;
  /** Its middle on the ground, and the box that all of it is in, m. */
  middle: Spot;
  box: Box;
};
/** How many farms have a hut. */
const HOMES = 0.2;
/** A farm hut from above, m: how long and deep its roof is. */
export const HUT = { long: 5.2, deep: 4 } as const;
/** Where in its garden the hut stands, in the farm's own coordinates: somewhere about its middle, by the plot's `own` as the texture has it (plots.ts). */
export function hutIn({ at, size, own }: Plot): Spot {
  const byte = Math.round(own * 255) / 255;
  const aside = [byte, (byte * 7.3) % 1] as const;
  return [0, 1].map((axis) => at[axis]! + size[axis]! * (0.5 + 0.4 * (aside[axis]! - 0.5))) as [number, number]; // prettier-ignore
}
/**
 * A way over a farm by its corners, unless the hut is in it: then along the dike between the two
 * rows of plots, from its start to its end.
 */
export function wayRound({ home }: Pick<FarmShape, 'home'>, ...way: Spot[]): Spot[] {
  if (!home) return way;
  const [x, y] = hutIn(home);
  const steps = Math.ceil(lengthOf(way));
  for (let step = 0; step <= steps; step++) {
    const [u, v] = along(way, step).at;
    if (Math.abs(u - x) > HUT.long / 2 + 1.5 || Math.abs(v - y) > HUT.deep / 2 + 1.5) continue;
    const dike = home.row ? home.at[1] : home.at[1] + home.size[1];
    const [from, to] = [way[0]!, way.at(-1)!];
    return [from, [from[0], dike], [to[0], dike], to];
  }
  return way;
}
/** Where somebody is so many m along such a way, and which way they go. */
export function along(way: readonly Spot[], gone: number): { at: Spot; way: Spot } {
  let left = gone;
  for (let i = 1; ; i++) {
    const [[x, y], [u, v]] = [way[i - 1]!, way[i]!];
    const long = Math.hypot(u - x, v - y);
    if (left > long && i < way.length - 1) {
      left -= long;
      continue;
    }
    const share = long ? Math.min(1, left / long) : 1;
    return { at: [x + (u - x) * share, y + (v - y) * share], way: long ? [(u - x) / long, (v - y) / long] : [0, 0] }; // prettier-ignore
  }
}
export const lengthOf = (way: readonly Spot[]) =>
  way.reduce((sum, [x, y], i) => sum + (i ? Math.hypot(x - way[i - 1]![0], y - way[i - 1]![1]) : 0), 0); // prettier-ignore

/**
 * Dice for a farm that never fall the same for its neighbors, 0-1: a few farms together have some of
 * everything, where chance alone would leave a whole plain with one thing. Two sets of them.
 */
const APART = [
  [0.7548776662, 0.569840291, 0.5, 0.6180339887],
  [0.8191725134, 0.6710436067, 0.5497004779, 0.3819660113],
] as const;
export const apart = (
  { block: [strip, i, j], half: of }: Pick<FarmShape, 'block' | 'half'>,
  set: 0 | 1,
): number => {
  const [a, b, c, d] = APART[set];
  const at = i * a + j * b + of * c + (strip - OPEN) * d;
  return at - Math.floor(at);
};

/** To the half meter, as the texture has them. */
const half = (meters: number) => Math.round(meters * 2) / 2;

/** One of the two farms of a block. */
export function farmShape(lay: FieldLay, block: Block, of: 0 | 1): FarmShape {
  const [strip, i, j] = block;
  const area = lay.areaOf(strip);
  // An area goes by its own number, or its crops would change with how many lines there are.
  const whose = area ? `strips${lay.areas.indexOf(area)}:` : strip === OPEN ? '' : `${strip}:`;
  const name = `paddies:${whose}${i}/${j}`;
  const [whole, seed] = [utilitySeed(name), utilitySeed(`${name}/${of}`)];
  const long = lay.longOf(strip);
  const strips: FarmShape['strips'] = !area ? undefined : sample(seed, 0, 18) < STRIPS.whole ? 'one' : 'two'; // prettier-ignore
  const border = half(between(strips ? STRIPS.border : LAND.border, sample(seed, 0, 1)));
  const cuts = ([0, 1] as const).map(
    (row) =>
      LAND.cuts.map((cut, i) => {
        const at = between(cut, sample(seed, 2 * row + i, 2));
        // The texture has them in half meters, or in whole ones where a farm is longer than that goes.
        return strips ? Math.round((at * long) / LAND.block) : half(at);
      }) as [number, number],
  );
  // A strip is the same from end to end. By steps of the golden ratio it never looks like the next one.
  const shades = ([0, 1] as const).map(
    (row) => (0.618 * (4 * j + 2 * of + row) + sample(utilitySeed(`${whose}${i}`), 0, 3)) % 1,
  ) as [number, number];
  const plots = ([0, 1] as const).flatMap((row) =>
    ([0, 1, 2] as const).map((col): Plot => {
      const ends = [0, ...cuts[row]!, long];
      const [top, bottom] = row ? [border, LAND.deep] : [0, border];
      return {
        row,
        col,
        at: [ends[col]!, top],
        size: [ends[col + 1]! - ends[col]!, bottom - top],
        own: strips ? shades[strips === 'one' ? 0 : row] : sample(seed, 3 * row + col, 3),
      };
    }),
  );
  const turned = !strips && sample(whole, 0, 4) < 0.5;
  // At one of its four corners, where the paths are.
  const corner = Math.floor(sample(seed, 0, 13) * 4);
  const home = !strips && sample(seed, 0, 12) < HOMES ? plots[[0, 2, 3, 5][corner]!] : undefined;
  const shape = { lay, block, half: of, long, strips, turned, seed, plots, border, cuts, home };
  const { at, ways } = bearings(shape, middleOf(shape));
  const [x, y] = ways[0];
  const [x0, y0, x1, y1] = around(OUTLINE.map(([u, v]) => inFarm(shape, [u * long, v])));
  return {
    ...shape,
    down: Math.abs(y) > Math.abs(x),
    middle: [at.x, at.y],
    box: [x0 - BULGE, y0 - BULGE, x1 + BULGE, y1 + BULGE],
  };
}
/** Round a farm: its corners and halfway between them, along it as a share. So far it may bulge out past those, m. */
const OUTLINE = [0, 0.5, 1].flatMap((u) => [0, 0.5, 1].map((v): Spot => [u, LAND.deep * v]));
const BULGE = 5;

type Laid = Pick<FarmShape, 'lay' | 'block' | 'half' | 'long' | 'turned'>;
const middleOf = ({ long }: Pick<FarmShape, 'long'>): [number, number] => [long / 2, LAND.deep / 2];
const within = (v: number, most: number) => Math.min(most, Math.max(0, v));
/** A place in a farm on the ground, and which way the farm's two axes go there, a meter of each. */
function bearings({ lay, block: [strip, i, j], half, long, turned }: Laid, [along, across]: Spot) {
  const [a, b] = [within(along, long), within(across, LAND.deep)];
  const deep = b + half * LAND.deep;
  const [p, q] = turned ? [deep, a] : [a, deep];
  const at = lay.place(strip, lay.startOf(strip, i) + p, j * LAND.block + q);
  const [cos, sin] = [Math.cos(at.heading), Math.sin(at.heading)];
  const ways: [Spot, Spot] = [
    [cos, sin],
    [-sin * at.side, cos * at.side],
  ];
  return { at, a, b, ways: turned ? ([ways[1], ways[0]] as const) : ways };
}
/** A place in a farm's own coordinates, on the ground. */
export function inFarm(farm: Laid, spot: Spot): Spot {
  const { at, a, b, ways } = bearings(farm, spot);
  const [[ax, ay], [bx, by]] = ways;
  const [over, past] = [spot[0] - a, spot[1] - b];
  return [at.x + ax * over + bx * past, at.y + ay * over + by * past];
}
/** A place on the ground, in a farm's own coordinates: a few steps find it, for its bend is slight. */
export function ofFarm(farm: Laid, [x, y]: Spot): Spot {
  let spot = middleOf(farm);
  for (let step = 0; step < 12; step++) {
    const { at, a, b, ways } = bearings(farm, spot);
    const [[ax, ay], [bx, by]] = ways;
    const [over, past] = [spot[0] - a, spot[1] - b];
    const [dx, dy] = [x - at.x - ax * over - bx * past, y - at.y - ay * over - by * past];
    let [along, across] = [dx * ax + dy * ay, dx * bx + dy * by];
    // Inside of it a meter along the line is more or less than one on the ground.
    if (!over && !farm.turned) along /= at.stretch;
    if (!past && farm.turned) across /= at.stretch;
    spot = [spot[0] + along, spot[1] + across];
    if (Math.abs(dx) + Math.abs(dy) < 1e-4) break;
  }
  return spot;
}
/** Which way a farm's longer side goes on the ground, in its middle. */
export const alongFarm = (farm: Laid): Spot => bearings(farm, middleOf(farm)).ways[0];
/** A way on the ground as a farm has it, seen from its middle, and back. */
export function crossed(farm: Laid, [x, y]: Spot): Spot {
  const [[ax, ay], [bx, by]] = bearings(farm, middleOf(farm)).ways;
  return [x * ax + y * ay, x * bx + y * by];
}
export function uncrossed(farm: Laid, [u, v]: Spot): Spot {
  const [[ax, ay], [bx, by]] = bearings(farm, middleOf(farm)).ways;
  return [u * ax + v * bx, u * ay + v * by];
}

/** From its least to its greatest corner. */
export type Box = readonly [number, number, number, number];
export const cornersOf = ([x0, y0, x1, y1]: Box): Spot[] => [
  [x0, y0],
  [x1, y0],
  [x0, y1],
  [x1, y1],
];
/** The box that all of these are in. */
export const around = (spots: readonly Spot[]): Box => {
  const [xs, ys] = [spots.map(([x]) => x), spots.map(([, y]) => y)];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
export const meet = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/** The way between the map's own coordinates and the ground's meters, and how its fields lie. */
export class Ground {
  readonly lay: FieldLay;
  constructor(
    private anchor: Pick<ReturnType<typeof skyAnchor>, 'point' | 'meters'>,
    lay?: Lay,
    strips?: Pick<StripsConfig, 'areas'>,
  ) {
    this.lay = new FieldLay(lay, (at) => this.meters(at), strips);
  }
  /** East and south of the anchor, m. */
  meters([lng, lat]: Spot): [number, number] {
    const [x, y] = project(lng, lat, 0);
    const { point, meters } = this.anchor;
    return [(x - point[0]) * meters, (y - point[1]) * meters];
  }
  lngLat([x, y]: Spot): [number, number] {
    const { point, meters } = this.anchor;
    return unproject(x / meters + point[0], y / meters + point[1], 0);
  }
  /** A farm's own place on the map. */
  mapIn(farm: FarmShape, at: Spot) {
    return this.lngLat(inFarm(farm, at));
  }
  /** The block that a place on the map is in, if its field is known to be one. */
  blockAt(at: Spot): Block | undefined {
    const found = this.lay.find(...this.meters(at));
    return found && this.lay.blockOf(found);
  }
  /** What is within some bounds of the map, m. */
  boxOf(bounds: Box): Box {
    return around(cornersOf(bounds).map((at) => this.meters(at)));
  }
}

/**
 * How the farmland is divided (SPEC.md §4 "Rice plots"). OpenStreetMap maps a whole plain of paddies
 * as one area, so the plots, their dikes and the farms they belong to are made up: a grid of blocks
 * laid over the ground, two farms to a block, six plots to a farm, no two cut alike. A plot is then
 * the same on every visit and for everyone, wherever the map comes from.
 *
 * Three sets of coordinates, all in meters: the ground's (east and south of the sky's anchor,
 * life/sky.ts), the land's, which is the ground with a slow sway in it so that no dike runs dead
 * straight, and a farm's own, along its longer side and across it.
 */
import { utilitySeed } from '@atlas/shared';
import { project, unproject } from '../camera';
import { sample } from '../life/exhaust';
import { SKY, type skyAnchor } from '../life/sky';

export const LAND = {
  /** A block's side, m, and how many go round the sky's wrap: the plots' texture has room for all. */
  block: SKY.wrap / 80,
  around: 80,
  /** Of a farm, half a block: how deep it is, m. */
  deep: SKY.wrap / 160,
  /** How far the dikes sway, m, and over how many: that divides the wrap as well. */
  sway: 5,
  swell: 512,
  phase: [0.4, 2.1],
  /** Where a farm's two rows of plots part, m, and where each is cut in three. */
  border: [22, 29],
  cuts: [
    [26, 41],
    [61, 76],
  ],
} as const;
const TURN = (2 * Math.PI) / LAND.swell;

/** A place in one of the three sets of coordinates, m. */
export type Spot = readonly [number, number];

/** The ground there, on the land and back. The sway is slight enough that three steps find it. */
export const toLand = ([x, y]: Spot): [number, number] => [
  x + LAND.sway * Math.sin(y * TURN + LAND.phase[0]),
  y + LAND.sway * Math.sin(x * TURN + LAND.phase[1]),
];
export function fromLand([u, v]: Spot): [number, number] {
  let [x, y] = [u, v];
  for (let i = 0; i < 4; i++)
    [x, y] = [
      u - LAND.sway * Math.sin(y * TURN + LAND.phase[0]),
      v - LAND.sway * Math.sin(x * TURN + LAND.phase[1]),
    ];
  return [x, y];
}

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
  /** Its block, and which half of it. */
  block: readonly [number, number];
  half: 0 | 1;
  /** Its longer side runs down the map and not across it. */
  turned: boolean;
  seed: number;
  /** Row by row. */
  plots: readonly Plot[];
  /** What the plots' texture says of how each row is cut (plots.ts), m. */
  border: number;
  cuts: readonly (readonly [number, number])[];
};

/**
 * Dice for a farm that never fall the same for its neighbors, 0-1: a few farms together have some of
 * everything, where chance alone would leave a whole plain with one thing. Two sets of them.
 */
const APART = [
  [0.7548776662, 0.569840291, 0.5],
  [0.8191725134, 0.6710436067, 0.5497004779],
] as const;
export const apart = ({ block: [i, j], half: of }: FarmShape, set: 0 | 1): number => {
  const at = i * APART[set][0] + j * APART[set][1] + of * APART[set][2];
  return at - Math.floor(at);
};

const among = ([from, to]: readonly [number, number], at: number) => from + (to - from) * at;
/** To the half meter, as the texture has them. */
const half = (meters: number) => Math.round(meters * 2) / 2;

/** One of the two farms of a block. */
export function farmShape(block: readonly [number, number], of: 0 | 1): FarmShape {
  const whole = utilitySeed(`paddies:${block[0]}/${block[1]}`);
  const seed = utilitySeed(`paddies:${block[0]}/${block[1]}/${of}`);
  const border = half(among(LAND.border, sample(seed, 0, 1)));
  const cuts = ([0, 1] as const).map(
    (row) =>
      LAND.cuts.map((cut, i) => half(among(cut, sample(seed, 2 * row + i, 2)))) as [number, number],
  );
  const plots = ([0, 1] as const).flatMap((row) =>
    ([0, 1, 2] as const).map((col): Plot => {
      const ends = [0, ...cuts[row]!, LAND.block];
      const [top, bottom] = row ? [border, LAND.deep] : [0, border];
      return {
        row,
        col,
        at: [ends[col]!, top],
        size: [ends[col + 1]! - ends[col]!, bottom - top],
        own: sample(seed, 3 * row + col, 3),
      };
    }),
  );
  return { block, half: of, turned: sample(whole, 0, 4) < 0.5, seed, plots, border, cuts };
}

/** A place in a farm's own coordinates, on the land. */
export const inFarm = ({ block, half, turned }: FarmShape, [along, across]: Spot): Spot => {
  const deep = across + half * LAND.deep;
  return [
    block[0] * LAND.block + (turned ? deep : along),
    block[1] * LAND.block + (turned ? along : deep),
  ];
};
/** A place on the land, in a farm's own coordinates. */
export const ofFarm = ({ block, half, turned }: FarmShape, [u, v]: Spot): Spot => {
  const [x, y] = [u - block[0] * LAND.block, v - block[1] * LAND.block];
  return turned ? [y, x - half * LAND.deep] : [x, y - half * LAND.deep];
};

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

/** The way between the map's own coordinates and the ground's meters. */
export class Ground {
  constructor(private anchor: Pick<ReturnType<typeof skyAnchor>, 'point' | 'meters'>) {}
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
  /** A place on the land, and a farm's own there. */
  land(at: Spot) {
    return toLand(this.meters(at));
  }
  map(at: Spot) {
    return this.lngLat(fromLand(at));
  }
  mapIn(farm: FarmShape, at: Spot) {
    return this.map(inFarm(farm, at));
  }
  /** What is within some bounds of the map, on the land. */
  landOf(bounds: Box): Box {
    return around(cornersOf(bounds).map((at) => this.land(at)));
  }
}

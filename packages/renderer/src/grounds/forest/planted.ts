/**
 * The trees of a forest that was planted in rows (`YoungForest`), as they stand in a year: the tile
 * worker puts them among the tiles' own (raster/grounds.ts), and whoever waters them goes along the
 * same rows (tenders.ts). Which of them took and how fast each grows is made up, the same for everybody.
 */
import { localMetricProjection, type YoungForest } from '@atlas/shared';
import { hashString, sample } from '../../life/random';

type Spot = readonly [x: number, y: number];
/** One of them: in which row, and which in that, the same in every year. */
export type Planted = {
  row: number;
  place: number;
  at: [lng: number, lat: number];
  high: number;
  crown: number;
};

export const PLANTED = {
  /** How far off its row and its place in it one stands at most, and how far from the forest's edge, m. */
  off: 0.4,
  edge: 2,
  /** One that has just been planted, and how much it grows a year, m; and how wide its crown is for that. */
  high: 0.9,
  grows: 0.85,
  most: 14,
  crown: [0.55, 0.42],
  /** On the ground that was planted last they grow so much slower; at its edge, so near, m, they do not. */
  poor: 0.5,
  verge: 9,
  /** One whose crown is no wider than this is a sapling still, and no tree among the tiles' own, m. */
  sapling: 1.9,
  /** How many didn't take: on good ground, and on poor. */
  lost: [0.08, 0.2],
} as const;
const Dice = { along: 1, off: 2, grows: 3, lost: 4 } as const;

const insideOf = ([x, y]: Spot, ring: readonly Spot[]) => {
  let within = false,
    near = Infinity;
  // Asked for every tree that a forest has room for, thousands of them.
  for (let i = 0; i < ring.length; i++) {
    const a = ring[(i || ring.length) - 1]!,
      b = ring[i]!;
    const ax = a[0],
      ay = a[1],
      dx = b[0] - ax,
      dy = b[1] - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    near = Math.min(near, Math.hypot(x - ax - t * dx, y - ay - t * dy));
    if (ay > y !== b[1] > y && x < ax + ((y - ay) / dy) * dx) within = !within;
  }
  return within ? near : -near;
};

/** How far a place is along the rows, and to the right of the first of them, m; and back. */
export function rowsOf({ ring, way }: Pick<YoungForest, 'ring' | 'way'>) {
  const { to, from } = localMetricProjection(ring[0]!);
  const [cos, sin] = [Math.cos(way), Math.sin(way)];
  const on = (at: readonly [number, number]): Spot => {
    const [x, north] = to(at);
    return [x * cos - north * sin, -north * cos - x * sin];
  };
  const back = ([u, v]: Spot) => from([u * cos - v * sin, -(u * sin + v * cos)]);
  const spots = ring.map(on);
  const [us, vs] = [spots.map(([u]) => u), spots.map(([, v]) => v)];
  return { on, back, ring: spots, box: [Math.min(...us), Math.min(...vs), Math.max(...us), Math.max(...vs)] as const }; // prettier-ignore
}

/** By when the ground `share` of the way from the first row to the last was planted; undefined if it never was. */
export const plantedBy = ({ planted }: Pick<YoungForest, 'planted'>, share: number) =>
  planted.find(([, most]) => share <= most)?.[0];

/** All that stand there in a year. */
export function plantedTrees(forest: YoungForest, year: number): Planted[] {
  const { back, ring, box } = rowsOf(forest);
  const [rows, trees] = forest.apart;
  const seed = hashString(forest.id);
  const found: Planted[] = [];
  const last = forest.planted.length - 1;
  const deep = box[3] - box[1];
  // The first row is on the right.
  for (let row = 0; row * rows < deep; row++)
    for (let i = 0; i * trees < box[2] - box[0]; i++) {
      const dice = (tag: number) => sample(seed + row, i, tag);
      const v = box[3] - (row + 0.5) * rows + (2 * dice(Dice.off) - 1) * PLANTED.off;
      const u = box[0] + (i + (row % 2 ? 0.75 : 0.25)) * trees + (2 * dice(Dice.along) - 1) * PLANTED.off; // prettier-ignore
      const by = plantedBy(forest, (box[3] - v) / deep);
      if (by === undefined || year < by) continue;
      const edge = insideOf([u, v], ring);
      if (edge < PLANTED.edge) continue;
      const poor = last > 0 && by === forest.planted[last]![0] && edge > PLANTED.verge;
      if (dice(Dice.lost) < PLANTED.lost[poor ? 1 : 0]) continue;
      const grows = PLANTED.grows * (0.6 + 0.8 * dice(Dice.grows)) * (poor ? PLANTED.poor : 1);
      const high = Math.min(PLANTED.most, PLANTED.high + grows * (year - by));
      const crown = PLANTED.crown[0] + PLANTED.crown[1] * high;
      const [lng, lat] = back([u, v]);
      found.push({ row, place: i, at: [lng, lat], high: Number(high.toFixed(1)), crown: Number(crown.toFixed(1)) }); // prettier-ignore
    }
  return found;
}

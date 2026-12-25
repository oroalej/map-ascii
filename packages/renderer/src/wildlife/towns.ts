/**
 * Where the swallows spend the night (town-swallows.ts): the middle of each town, where the large
 * buildings stand wall to wall (packages/shared/src/quarters.ts), and there the wires along some of the
 * streets, whole streets of them.
 */
import { localMetricProjection, type Quarters } from '@atlas/shared';
import type { StreetFixture } from '../life/fixtures';
import { hashString, sample } from '../life/random';
import type { LngLat } from './scene';

export const TOWNS = {
  /** A town is counted over so many m to each side of its middle, and has so many cells of a center. */
  around: 200,
  least: 0.35,
  /** The next one is so far off, m, and has at least this share of what the first one has. */
  apart: 1200,
  also: 0.6,
  most: 3,
  /** How far from its middle they sit, m, and on the wires of how many of the streets, 0-1. */
  reach: 520,
  streets: 0.55,
  /** One seat to so many m of wire. */
  seat: 0.6,
} as const;
const TAG = 1201;

export type Town = {
  seed: number;
  at: LngLat;
  /** How many degrees a meter to the east and to the south is there. */
  east: number;
  south: number;
};
/** A place on a wire, m east and south of the middle of the town. */
export type Seat = {
  x: number;
  y: number;
  /** Which way the one there faces, one long: across the wire. */
  east: number;
  south: number;
  seed: number;
  /** Its number along the wire: from afar only every so many of them are shown. */
  along: number;
  /** When it is taken: of all seats, after this share, 0-1. */
  rank: number;
};

const townAt = (at: LngLat, seed: number): Town => {
  const [lng, lat] = localMetricProjection([...at]).from([1, -1]);
  return { seed, at, east: lng - at[0], south: lat - at[1] };
};
export const metersIn = ({ at, east, south }: Town, [lng, lat]: LngLat): [number, number] => [
  (lng - at[0]) / east,
  (lat - at[1]) / south,
];

const known = new WeakMap<Quarters, readonly Town[]>();
/** The towns of a city, the largest first. */
export function townsOf(quarters: Quarters): readonly Town[] {
  let towns = known.get(quarters);
  if (!towns) known.set(quarters, (towns = findTowns(quarters)));
  return towns;
}

function findTowns({ bounds: [west, south, east, north], rows }: Quarters): Town[] {
  const [down, across] = [rows.length, rows[0]!.length];
  const middle = [(west + east) / 2, (south + north) / 2] as const;
  const [wide, tall] = localMetricProjection([...middle])
    .to([middle[0] + (east - west) / across, middle[1] + (north - south) / down])
    .map(Math.abs) as [number, number];
  const [columns, lines] = [Math.round(TOWNS.around / wide), Math.round(TOWNS.around / tall)];
  // How many there are up to each cell: a square's are the difference of its corners.
  const sums = new Int32Array((across + 1) * (down + 1));
  const sum = (x: number, y: number) =>
    sums[Math.min(down, Math.max(0, y)) * (across + 1) + Math.min(across, Math.max(0, x))]!;
  for (let y = 0; y < down; y++)
    for (let x = 0; x < across; x++)
      sums[(y + 1) * (across + 1) + x + 1] = +(rows[y]![x] === 'c') + sum(x, y + 1) + sum(x + 1, y) - sum(x, y); // prettier-ignore
  const cells: { x: number; y: number; many: number }[] = [];
  const all = (2 * columns + 1) * (2 * lines + 1);
  for (let y = 0; y < down; y++)
    for (let x = 0; x < across; x++) {
      if (rows[y]![x] !== 'c') continue;
      const [x0, x1, y0, y1] = [x - columns, x + columns + 1, y - lines, y + lines + 1];
      const many = sum(x1, y1) - sum(x0, y1) - sum(x1, y0) + sum(x0, y0);
      if (many >= TOWNS.least * all) cells.push({ x, y, many });
    }
  cells.sort((a, b) => b.many - a.many || a.y - b.y || a.x - b.x);
  const taken: typeof cells = [];
  for (const cell of cells) {
    if (taken.length === TOWNS.most || cell.many < TOWNS.also * cells[0]!.many) break;
    const free = ({ x, y }: (typeof cells)[number]) =>
      Math.hypot((x - cell.x) * wide, (y - cell.y) * tall) > TOWNS.apart;
    if (taken.every(free)) taken.push(cell);
  }
  return taken.map(({ x, y }) =>
    townAt(
      [west + ((x + 0.5) * (east - west)) / across, north - ((y + 0.5) * (north - south)) / down],
      Math.floor(1e6 * sample(x, y, TAG)),
    ),
  );
}

/** The seats on the wires round a town's middle, in the order they are taken in. */
export function seatsOn(fixtures: readonly StreetFixture[], town: Town): Seat[] {
  const seats: Seat[] = [];
  for (const fixture of fixtures) {
    if (fixture.kind !== 'utility-span') continue;
    const { from, to, seed } = fixture.span;
    const street = hashString(from.road);
    if (sample(street, 0, TAG) >= TOWNS.streets) continue;
    const [x0, y0] = metersIn(town, from.at),
      [x1, y1] = metersIn(town, to.at);
    if (Math.hypot(x0 + x1, y0 + y1) / 2 > TOWNS.reach) continue;
    const long = Math.hypot(x1 - x0, y1 - y0);
    // They leave the poles free.
    const count = Math.floor(long / TOWNS.seat) - 2;
    if (count < 6) continue;
    const [dx, dy] = [(x1 - x0) / long, (y1 - y0) / long];
    const side = sample(street, 1, TAG) < 0.5 ? 1 : -1;
    // A row begins at one end of the wire, or in its middle, and grows from there.
    const start = sample(seed, 2, TAG);
    const later = sample(seed, 3, TAG);
    for (let i = 0; i < count; i++) {
      const at = (i + 1.5) * TOWNS.seat;
      const faces = sample(seed, i, TAG + 1) < 0.07 ? -side : side;
      const off = Math.abs((i + 0.5) / count - start);
      seats.push({
        ...{ x: x0 + dx * at, y: y0 + dy * at },
        ...{ east: -dy * faces, south: dx * faces, along: i },
        seed: (Math.imul(seed | 0, 31) + i) >>> 0,
        rank: Math.min(1, 0.34 * later + 0.5 * off + 0.36 * sample(seed, i, TAG + 2)),
      });
    }
  }
  return seats.sort((a, b) => a.rank - b.rank || a.seed - b.seed);
}

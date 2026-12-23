/**
 * Where chickens are kept: open ground a few meters from a home (SPEC.md §4). Pure, and worked out
 * once per tile in the tile worker, so every visitor finds the same ones in the same yards. Only on
 * the archive's closest tiles, which are the ones shown where a chicken can be made out.
 */
import {
  DEFAULT_ROAD_WIDTH_M,
  metersPerUnit,
  TILE_EXTENT,
  utilitySeed,
  type TileAddress,
} from '@atlas/shared';
import type { TilePoint } from '../raster/geometry';
import { homely } from './errands';
import { LifeLine, PLACE_STRIDE, type LifeGeometry } from './geometry';
import { boundsOf } from './occupancy';
import { insideRings } from './palay';
// Not through anything that imports the tiles: a worker that starts itself never gets built.
import { sample } from './random';

/** x, y (tile units), 24-bit seed, and the x, y of the home's wall next to it. */
export const YARD_STRIDE = 5;

export const YARDS = {
  /** Lattice cells across the world's width: z15 tiles / 12, about 100 m a side in the tropics. */
  lattice: 2 ** 15 * 12,
  /** The share of them that keep chickens, if a home there has the room. */
  share: 0.4,
  /** Two groups are at least so far apart, m; so each keeps half of that from the edge of its tile. */
  apart: 65,
  /** How far from the wall their middle is, m. */
  wall: [3, 6],
  /** Open ground they need round it, m: they wander over most of it. */
  room: 2.8,
  /** So many shops within so many meters are a shopping street, or the center. */
  shops: { reach: 100, most: 2 },
  /** From the edge of a church, a school or another place people gather at, m. */
  places: 12,
  /** How many homes of a cell are looked at, and how many spots at each. */
  homes: 16,
  spots: 6,
} as const;

type Box = readonly [number, number, number, number];
type Shape = { rings: readonly (readonly TilePoint[])[]; box: Box };
type Segment = { a: TilePoint; b: TilePoint; reach: number };
type Cell = { seed: number; homes: Shape[]; shapes: Shape[]; segments: Segment[] };

/** How far a point is from a segment. */
const apartFrom = (p: TilePoint, a: TilePoint, b: TilePoint) => {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const length = dx * dx + dy * dy;
  const t = length && Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length));
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
};

const clearOf = ({ rings, box }: Shape, p: TilePoint, room: number) =>
  p.x < box[0] - room ||
  p.x > box[2] + room ||
  p.y < box[1] - room ||
  p.y > box[3] + room ||
  (!insideRings(rings, p) &&
    rings.every((ring) =>
      ring.every((a, i) => apartFrom(p, a, ring[(i + 1) % ring.length]!) >= room),
    ));

/** Finds a decoded tile's yards with chickens, while its areas are not packed yet. */
export function placeChickens(tile: TileAddress, geo: LifeGeometry): void {
  const perMeter = 1 / metersPerUnit(tile);
  const across = Math.round(YARDS.lattice / 2 ** tile.z),
    size = TILE_EXTENT / across;
  const origin = { x: tile.x * across, y: tile.y * across };
  const cells = new Map<number, Cell>();
  for (let i = 0; i < across * across; i++) {
    const [col, row] = [i % across, Math.floor(i / across)];
    const seed = utilitySeed(`chickens:${origin.x + col}/${origin.y + row}`);
    if (sample(seed, 0, 1) < YARDS.share)
      cells.set(i, { seed, homes: [], shapes: [], segments: [] });
  }
  const margin = (YARDS.wall[1] + YARDS.room + 20) * perMeter;
  /** The cells something in this box may matter to. */
  const around = function* (box: Box) {
    const [left, top, right, bottom] = box.map((at, i) =>
      Math.floor((at + (i < 2 ? -margin : margin)) / size),
    ) as [number, number, number, number];
    for (let row = Math.max(0, top); row <= Math.min(across - 1, bottom); row++)
      for (let col = Math.max(0, left); col <= Math.min(across - 1, right); col++) {
        const cell = cells.get(row * across + col);
        if (cell) yield cell;
      }
  };
  let homes = false;
  for (const { kind, rings, water, seating } of geo.areas ?? []) {
    const ring = rings[0];
    if (!ring?.length) continue;
    const shape = { rings, box: boundsOf(ring) };
    for (const cell of around(shape.box)) cell.shapes.push(shape);
    if (kind !== 'blocked' || water || seating || !homely(ring, perMeter)) continue;
    const [x, y] = [(shape.box[0] + shape.box[2]) / 2, (shape.box[1] + shape.box[3]) / 2];
    if (x < 0 || y < 0 || x >= TILE_EXTENT || y >= TILE_EXTENT) continue;
    const own = cells.get(Math.floor(y / size) * across + Math.floor(x / size));
    if (!own) continue;
    own.homes.push(shape);
    homes = true;
  }
  if (!homes) return;
  const keepOff = (coords: Float32Array, from: number, to: number, meters: number) => {
    for (let v = from; v < to - 1; v++) {
      const a = { x: coords[v * 2]!, y: coords[v * 2 + 1]! },
        b = { x: coords[v * 2 + 2]!, y: coords[v * 2 + 3]! };
      for (const cell of around(boundsOf([a, b])))
        cell.segments.push({ a, b, reach: meters * perMeter });
    }
  };
  const { coords, starts, kinds, widths, obstacles, obstacleStarts, places } = geo;
  kinds.forEach((kind, line) => {
    const width = widths[line] || (kind === LifeLine.path ? 3 : DEFAULT_ROAD_WIDTH_M);
    // A park's outline is no way of its own.
    if (kind !== LifeLine.plaza) keepOff(coords, starts[line]!, starts[line + 1]!, width / 2);
  });
  // Fences, walls and streams.
  for (let n = 0; n < obstacleStarts.length - 1; n++)
    keepOff(obstacles, obstacleStarts[n]!, obstacleStarts[n + 1]!, 0.3);

  const commerce = geo.commerce ?? [];
  const quiet = (p: TilePoint) => {
    for (let i = 0; i < places.length; i += PLACE_STRIDE) {
      const reach = places[i + 3]! + YARDS.places * perMeter;
      if (Math.hypot(places[i]! - p.x, places[i + 1]! - p.y) < reach) return false;
    }
    let shops = 0;
    for (let i = 0; i < commerce.length; i += 2)
      if (Math.hypot(commerce[i]! - p.x, commerce[i + 1]! - p.y) < YARDS.shops.reach * perMeter)
        shops++;
    return shops <= YARDS.shops.most;
  };
  const room = YARDS.room * perMeter,
    apart = YARDS.apart * perMeter,
    edge = apart / 2;
  const out: number[] = [];
  const free = (p: TilePoint, { shapes, segments }: Cell) => {
    if (Math.min(p.x, p.y) < edge || Math.max(p.x, p.y) > TILE_EXTENT - edge) return false;
    for (let i = 0; i < out.length; i += YARD_STRIDE)
      if (Math.hypot(out[i]! - p.x, out[i + 1]! - p.y) < apart) return false;
    return (
      shapes.every((shape) => clearOf(shape, p, room)) &&
      segments.every(({ a, b, reach }) => apartFrom(p, a, b) >= reach + room) &&
      quiet(p)
    );
  };
  /** A few meters out from one of its walls. */
  const yardAt = (home: Shape, seed: number, cell: Cell) => {
    const ring = home.rings[0]!;
    for (let n = 0; n < YARDS.spots; n++) {
      const i = Math.floor(sample(seed, n, 2) * ring.length);
      const a = ring[i]!,
        b = ring[(i + 1) % ring.length]!;
      const long = Math.hypot(b.x - a.x, b.y - a.y);
      if (long < perMeter) continue;
      const along = 0.2 + 0.6 * sample(seed, n, 3);
      const [near, far] = YARDS.wall;
      const off = ((near + (far - near) * sample(seed, n, 4)) * perMeter) / long;
      for (const side of [1, -1]) {
        const wall = { x: a.x + (b.x - a.x) * along, y: a.y + (b.y - a.y) * along };
        const p = { x: wall.x + (b.y - a.y) * off * side, y: wall.y - (b.x - a.x) * off * side };
        if (free(p, cell)) return { p, wall };
      }
    }
  };
  // Whoever comes first keeps the others at a distance: always in the same order.
  for (const cell of [...cells.values()].sort((a, b) => a.seed - b.seed)) {
    const some = cell.homes
      .map((home) => ({
        home,
        seed: utilitySeed(home.box.map(Math.round).join('/'), cell.seed),
      }))
      .sort((a, b) => a.seed - b.seed)
      .slice(0, YARDS.homes);
    for (const { home, seed } of some) {
      const yard = yardAt(home, seed, cell);
      if (!yard) continue;
      const { p, wall } = yard;
      out.push(p.x, p.y, seed & 0xffffff, wall.x, wall.y);
      break;
    }
  }
  if (out.length) geo.yards = Float32Array.from(out);
}

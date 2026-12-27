/**
 * Which trees grow in which part of a city (`climate.trees.places`): large ones along its highways,
 * others in its subdivisions and old yards. The dice of a mapped tree take the kinds of the place it
 * stands in; and because maps have hardly any of these trees, the tile worker plants some more of them
 * where there is room, in the finest tiles only (raster/geometry.ts), clear of the mapped ones. Where
 * those stand follows from the place alone. It is an impression, not a survey.
 */
import type { TreePlace } from '@atlas/shared';
import { cellHash } from '../glyphs/select';
import type { TileId } from '../tiles';
import { stretchAt, toLine } from './bank-trees';
import { toHouse } from './old-trees';
import type { NearBuildings } from './road-lines';
import {
  boxHolds,
  boxOf,
  EXTENT,
  lngLatToTile,
  insidePolygon,
  mercatorAt,
  mercatorUnit,
  metersPerUnit,
  type TilePoint,
} from './tile-space';

/** What grows in a place: up to which share of its trees each kind goes, and that kind's dice (species.ts `treePlaces`). */
export type PlaceTrees = {
  kinds: readonly { to: number; from: number; until: number; palm: boolean }[];
  /** How many of the sites there have one of these planted, 0-1. */
  planted: number;
};
export type TreePlaces = Partial<Record<TreePlace, PlaceTrees>>;

/** The low bits of a seed are its dice for a look and a kind (raster/groves.ts). */
const DICE = 1024;

/** A seed whose dice are of the place's kinds; what they leave over stays any tree, unless it was `planted`. */
export function placedSeed(seed: number, { kinds }: PlaceTrees, planted: boolean): number {
  const all = kinds.at(-1)?.to ?? 0;
  if (!all) return seed;
  const own = (seed & (DICE - 1)) / DICE;
  const die = planted ? own * all : own;
  let dice = (die - all) / (1 - all || 1);
  let below = 0;
  for (const { to, from, until } of kinds) {
    if (die < to) {
      dice = from + ((die - below) / (to - below)) * (until - from);
      break;
    }
    below = to;
  }
  // Clear of both its ends, which the shaders' own rounding would take for the next kind's.
  return ((seed & ~(DICE - 1)) | Math.min(DICE - 1, Math.floor(dice * DICE + 0.5))) >>> 0;
}

/** Whether a planted tree with this seed is a palm. */
const isPalm = (seed: number, { kinds }: PlaceTrees) => {
  const dice = ((seed & (DICE - 1)) + 0.5) / DICE;
  return kinds.some(({ from, until, palm }) => palm && dice >= from && dice < until);
};

/** Meters. */
export const STREET_TREES = {
  /** How far from a highway's kerb a tree still is one of its. */
  verge: 9,
  /** A crown's radius: the least, and how much more; and a palm's anywhere. */
  crowns: { highway: [5.6, 3], estate: [2.6, 1], yard: [3.2, 2.2] },
  palm: [2.8, 1.1],
  /** The share of its radius that must fit: with less room than that, there is none. */
  least: 0.72,
  /** How far it reaches over the houses beside it, and how far its trunk is from them at least. */
  over: { highway: 2, estate: 0.8, yard: 1.2 },
  trunk: 1.6,
  /** From the kerb to its trunk, and how much more by chance. */
  kerb: { highway: [2.6, 1.6], estate: [1.3, 0.6] },
  /** From one site to the next along a street; and how long a stretch with or without them is. */
  apart: { highway: 15, estate: 10 },
  stretch: 90,
  /** Its height for so wide a crown. */
  high: { highway: 1.6, estate: 2, yard: 1.7, palm: 2.8 },
  /** So far before a billboard or a screen no crown hangs, nor right behind it, m: whoever put it up wants it seen. */
  view: [-1.5, 14],
} as const;

/** A billboard or a screen that a tree nobody mapped must not hide: where, which way it faces, and how wide it is, m. */
export type Hoarding = { at: readonly [number, number]; facing: number; width: number };

type Street = { line: readonly TilePoint[]; half: number };
export type PlantedTree = TilePoint & { radius: number; high: number; seed: number };

/** Whether a crown at a place in a tile, so wide in tile units, would hang before one of them. */
export function hidesOf(
  hoardings: readonly Hoarding[],
  tile: TileId,
): (p: TilePoint, radius: number) => boolean {
  const m = 1 / metersPerUnit(tile);
  const [back, front] = STREET_TREES.view;
  const near = hoardings.flatMap(({ at, facing, width }) => {
    const { x, y } = lngLatToTile(tile, ...at);
    if (x < -EXTENT || y < -EXTENT || x > 2 * EXTENT || y > 2 * EXTENT) return [];
    const turn = (facing * Math.PI) / 180;
    return [{ x, y, east: Math.sin(turn), south: -Math.cos(turn), half: (width / 2) * m }];
  });
  return (p, radius) =>
    near.some(({ x, y, east, south, half }) => {
      const before = (p.x - x) * east + (p.y - y) * south;
      const aside = Math.max(0, Math.abs((p.x - x) * south - (p.y - y) * east) - half);
      return Math.hypot(aside, Math.max(back * m - before, 0, before - front * m)) < radius;
    });
}

/** What a planted tree keeps clear of, tile units. */
export type PlantingGround = {
  /** Streets and rails: half their width, m. */
  ways: readonly Street[];
  creeks: readonly (readonly TilePoint[])[];
  /** Ground that nobody plants, or that has trees. */
  taken: readonly (readonly (readonly TilePoint[])[])[];
  houses: readonly (readonly (readonly TilePoint[])[])[];
  near: NearBuildings;
  trees: readonly (TilePoint & { radius: number })[];
  hoardings?: readonly Hoarding[] | undefined;
};

/** Whether a place is on the verge of a highway. */
export function vergeOf(
  highways: readonly Street[],
  unitMeters: number,
): (p: TilePoint) => boolean {
  const boxes = highways.map(({ line, half }) => {
    const far = half + STREET_TREES.verge / unitMeters;
    return { line, far, box: boxOf([line], far) };
  });
  return (p) => boxes.some(({ line, far, box }) => boxHolds(box, p) && toLine(p, line, far) < far);
}

/** A tile's planted trees. `highways` and `streets` are among the ground's `ways`. */
export function streetTrees(
  { highways, streets }: Record<'highways' | 'streets', readonly Street[]>,
  ground: PlantingGround,
  places: TreePlaces,
  placeAt: (p: TilePoint) => TreePlace | undefined,
  seedAt: (hash: number, p: TilePoint) => number,
  tile: TileId,
): PlantedTree[] {
  const unitMeters = metersPerUnit(tile);
  const m = 1 / unitMeters;
  const { crowns, palm, least, over, trunk, kerb, apart, stretch, high } = STREET_TREES;
  const reach = (crowns.highway[0] + crowns.highway[1]) * m;
  const ways = ground.ways.map((way) => ({ ...way, box: boxOf([way.line], way.half + m) }));
  const creeks = ground.creeks.map((line) => ({ line, box: boxOf([line], 1.5 * m) }));
  const hides = hidesOf(ground.hoardings ?? [], tile);
  const taken = ground.taken.map((area) => ({ area, box: boxOf(area, 0) }));
  // What stands already, by squares as wide as two of the largest crowns.
  const side = 2 * reach;
  const squares = new Map<number, (TilePoint & { radius: number })[]>();
  const squareOf = (x: number, y: number) => Math.floor(y / side) * 4096 + Math.floor(x / side);
  const stand = (tree: TilePoint & { radius: number }) => {
    const at = squareOf(tree.x, tree.y);
    const there = squares.get(at);
    if (there) there.push(tree);
    else squares.set(at, [tree]);
  };
  ground.trees.forEach(stand);
  const crowded = ({ x, y }: TilePoint, radius: number) => {
    for (const dy of [-side, 0, side])
      for (const dx of [-side, 0, side])
        for (const tree of squares.get(squareOf(x + dx, y + dy)) ?? [])
          if (Math.hypot(tree.x - x, tree.y - y) < 0.85 * (radius + tree.radius)) return true;
    return false;
  };

  const planted: PlantedTree[] = [];
  const plant = (p: TilePoint, place: TreePlace, hash: number): boolean => {
    // As far out as one may touch the crown of one in this tile, so that both tiles know of both.
    if (p.x < -side || p.y < -side || p.x >= EXTENT + side || p.y >= EXTENT + side) return false;
    if (placeAt(p) !== place) return false;
    const own = places[place]!;
    const seed = placedSeed(seedAt(hash, p), own, true);
    const palms = isPalm(seed, own);
    const [from, more] = palms ? palm : crowns[place];
    const wanted = (from + (more * ((hash >>> 24) & 255)) / 255) * m;
    let radius = wanted;
    for (const house of ground.near([p], wanted + m)) {
      const off = toHouse(p, house, wanted + m);
      if (off < trunk * m) return false;
      radius = Math.min(radius, off + over[place] * m);
    }
    if (radius < least * wanted || crowded(p, radius) || hides(p, radius)) return false;
    if (ways.some(({ line, half, box }) => boxHolds(box, p) && toLine(p, line, half + m) < half + m)) return false; // prettier-ignore
    if (creeks.some(({ line, box }) => boxHolds(box, p) && toLine(p, line, 1.5 * m) < 1.5 * m)) return false; // prettier-ignore
    if (taken.some(({ area, box }) => boxHolds(box, p) && insidePolygon(area, p))) return false;
    const tree = { ...p, radius, high: radius * unitMeters * (palms ? high.palm : high[place]), seed }; // prettier-ignore
    planted.push(tree);
    stand(tree);
    return true;
  };

  /** Rows along both sides of streets, whose sites are the same in every tile that has the street. */
  const world = mercatorUnit(tile.z);
  const rows = (lines: readonly Street[], place: 'highway' | 'estate') => {
    const share = places[place]?.planted ?? 0;
    if (!share) return;
    const gap = (0.85 * apart[place]) / world;
    for (const { line, half } of lines)
      for (let i = 1; i < line.length; i++) {
        const [a, b] = [line[i - 1]!, line[i]!];
        const long = Math.hypot(b.x - a.x, b.y - a.y);
        if (!long) continue;
        const [dx, dy] = [(b.x - a.x) / long, (b.y - a.y) / long];
        // Along whichever way it runs the farther: the steps over the world's own lines across that.
        const flat = Math.abs(dx) > Math.abs(dy);
        const [start, run, whole] = flat ? [a.x, dx, tile.x * EXTENT] : [a.y, dy, tile.y * EXTENT];
        const ends = [whole + start, whole + start + run * long].sort((p, q) => p - q);
        for (let k = Math.ceil(ends[0]! / gap); k * gap < ends[1]!; k++) {
          const along = (k * gap - whole - start) / run;
          const foot = { x: a.x + dx * along, y: a.y + dy * along };
          for (const bank of [1, -1]) {
            const [wx, wy] = mercatorAt(tile, foot);
            const across = Math.floor((wx + wy) / 40); // prettier-ignore
            const hash = cellHash(k * 2 + (bank + 1) / 2, across ^ (flat ? 0x2f1 : 0x5b7));
            const off = (hash & 255) / 255;
            // Half of it by the stretch of the street, half by chance.
            const thick = stretchAt((wx + bank * 1e5) / stretch, wy / stretch);
            if (0.6 * thick + (0.4 * ((hash >>> 8) & 255)) / 255 > 0.15 + 0.7 * share) continue;
            const [near, chance] = kerb[place];
            const out = half + (near + chance * off) * m;
            plant({ x: foot.x - dy * bank * out, y: foot.y + dx * bank * out }, place, hash);
          }
        }
      }
  };
  rows(highways, 'highway');
  rows(streets, 'estate');

  const yards = places.yard?.planted ?? 0;
  if (yards)
    for (const [outer] of ground.houses) {
      const { west, north, east, south } = boxOf([outer!], 0);
      const middle = { x: (west + east) / 2, y: (north + south) / 2 };
      const hash = cellHash(
        Math.round(tile.x * EXTENT + middle.x),
        Math.round(tile.y * EXTENT + middle.y),
      );
      if ((hash & 255) / 255 >= yards || placeAt(middle) !== 'yard') continue;
      const far = 0.5 * Math.hypot(east - west, south - north) + 2.4 * m;
      for (let k = 0; k < 6; k++) {
        const turn = ((k + ((hash >>> 8) & 255) / 255) * Math.PI) / 3;
        if (plant({ x: middle.x + far * Math.cos(turn), y: middle.y + far * Math.sin(turn) }, 'yard', hash)) break; // prettier-ignore
      }
    }
  return planted.filter(({ x, y }) => x >= 0 && y >= 0 && x < EXTENT && y < EXTENT);
}

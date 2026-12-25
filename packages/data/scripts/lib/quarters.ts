import { ESTATES, QUARTERS, type BBox, type LngLat, type Quarters } from '@atlas/shared';
import type { Position } from 'geojson';
import { localFrame } from './geo';

/** A building as the quarters are worked out from: its outline, and whether it is a shop's. */
export type QuarterHouse = { ring: readonly Position[]; shop: boolean };

/** About how wide a cell is, m. */
const CELL = 40;
/** How far round a house its neighbors are, m, and round a cell the houses it goes by. */
const NEAR = 50;
const REACH = 70;
/** Fewer houses round a cell than this is open country. */
const SETTLED = 5;
/**
 * An estate: so many neighbors, the sides of so many of them lined up (1 is all), and their
 * footprints within so many times each other (as the spread of the logarithm).
 */
const ESTATE = { count: 12, aligned: 0.82, spread: 0.6, largest: 170, houses: 40 };
/** The center: so much of the ground built on, by buildings so large, m², with so many shops. */
const CENTER = { built: 0.23, mean: 105, shops: 1, houses: 60 };
/** The waterside: so near to the water, m, so many neighbors, and none much larger than this, m². */
const WATERSIDE = { far: 130, count: 15, median: 75, houses: 25 };

type House = { x: number; y: number; area: number; turn: number; shop: boolean };

/** A house's middle, its size, and which way its longest side runs. */
function houseOf({ ring, shop }: QuarterHouse, toMeters: (at: Position) => LngLat): House {
  const points = ring.slice(0, -1).map(toMeters);
  let area = 0,
    longest = 0,
    turn = 0;
  points.forEach(([ax, ay], i) => {
    const [bx, by] = points[(i + 1) % points.length]!;
    area += ax * by - bx * ay;
    const long = Math.hypot(bx - ax, by - ay);
    if (long > longest) [longest, turn] = [long, Math.atan2(by - ay, bx - ax)];
  });
  const mean = (axis: 0 | 1) => points.reduce((sum, p) => sum + p[axis], 0) / points.length;
  return { x: mean(0), y: mean(1), area: Math.max(1, Math.abs(area) / 2), turn, shop };
}

/** What is within `reach` m of a place, from squares of that size. */
function nearby<T extends { x: number; y: number }>(all: readonly T[], reach: number) {
  const squares = new Map<string, T[]>();
  const square = (at: number) => Math.floor(at / reach);
  for (const one of all) {
    const key = `${square(one.x)},${square(one.y)}`;
    const held = squares.get(key);
    if (held) held.push(one);
    else squares.set(key, [one]);
  }
  return (x: number, y: number): T[] => {
    const found: T[] = [];
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const one of squares.get(`${square(x) + i},${square(y) + j}`) ?? [])
          if ((one.x - x) ** 2 + (one.y - y) ** 2 <= reach * reach) found.push(one);
    return found;
  };
}

/** How a house's neighbors stand: enough to tell what kind of quarter they make. */
function standing(near: readonly House[]) {
  const count = near.length;
  const total = near.reduce((sum, { area }) => sum + area, 0);
  // Walls at right angles line up too.
  const [c, s] = near.reduce(
    ([c, s], { turn }) => [c + Math.cos(4 * turn), s + Math.sin(4 * turn)],
    [0, 0],
  );
  const logs = near.map(({ area }) => Math.log(area));
  const middle = logs.reduce((sum, log) => sum + log, 0) / count;
  return {
    count,
    built: total / (Math.PI * NEAR * NEAR),
    mean: total / count,
    median: near.map(({ area }) => area).sort((a, b) => a - b)[count >> 1]!,
    aligned: Math.hypot(c, s) / count,
    spread: Math.sqrt(logs.reduce((sum, log) => sum + (log - middle) ** 2, 0) / count),
    shops: near.filter(({ shop }) => shop).length,
  };
}

/**
 * A place that the map names as an estate: its middle, and how far round it, m, houses count as its
 * own once they stand in anything like rows (`NAMED`).
 */
export type NamedEstate = { at: LngLat; reach: number };
const NAMED = { aligned: 0.55, largest: 260 };

type Kind = 'town' | 'center' | 'waterside' | 'estate';
function kindOf(near: readonly House[], byWater: boolean, named: boolean): Kind {
  const of = standing(near);
  if (of.built >= CENTER.built && of.mean >= CENTER.mean && of.shops >= CENTER.shops)
    return 'center';
  if (
    of.count >= ESTATE.count &&
    of.aligned >= ESTATE.aligned &&
    of.spread <= ESTATE.spread &&
    of.mean <= ESTATE.largest
  )
    return 'estate';
  if (named && of.aligned >= NAMED.aligned && of.mean <= NAMED.largest) return 'estate';
  if (byWater && of.count >= WATERSIDE.count && of.median <= WATERSIDE.median) return 'waterside';
  return 'town';
}

/** Cells of one kind that touch, by their numbers. */
function patches(cells: readonly (Kind | undefined)[], cols: number): number[][] {
  const seen = new Set<number>();
  const found: number[][] = [];
  cells.forEach((kind, start) => {
    if (!kind || seen.has(start)) return;
    const patch = [start];
    seen.add(start);
    for (const at of patch)
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        // prettier-ignore
        const col = (at % cols) + dx;
        const to = at + dx + dy * cols;
        if (col < 0 || col >= cols || seen.has(to) || cells[to] !== kind) continue;
        seen.add(to);
        patch.push(to);
      }
    found.push(patch);
  });
  return found;
}

/**
 * What kind of place each part of a city is, by how its buildings stand: nothing on the map says so.
 * `water` is its rivers' banks or middle lines.
 */
export function quartersOf(
  houses: readonly QuarterHouse[],
  water: readonly (readonly Position[])[],
  bounds: BBox,
  estates: readonly NamedEstate[] = [],
): Quarters {
  const [west, south, east, north] = bounds;
  const { toMeters } = localFrame([west, north], (south + north) / 2);
  const [width, down] = toMeters([east, south]);
  const [cols, rows] = [Math.round(width / CELL), Math.round(-down / CELL)];
  const all = houses.map((house) => houseOf(house, toMeters));
  const round = nearby(all, NEAR);
  const banks = water.flatMap((line) =>
    line.slice(1).flatMap((to, i) => {
      const [[ax, ay], [bx, by]] = [toMeters(line[i]!), toMeters(to)];
      const steps = Math.ceil(Math.hypot(bx - ax, by - ay) / 20) || 1;
      return Array.from({ length: steps }, (_, k) => ({
        x: ax + ((bx - ax) * k) / steps,
        y: ay + ((by - ay) * k) / steps,
      }));
    }),
  );
  const ashore = nearby(banks, WATERSIDE.far);
  const named = estates.map(({ at, reach }) => ({ at: toMeters(at), reach }));
  const told = all.map((house) => {
    const { x, y } = house;
    const own = named.some(({ at, reach }) => Math.hypot(at[0] - x, at[1] - y) <= reach);
    return { ...house, kind: kindOf(round(x, y), ashore(x, y).length > 0, own) };
  });

  // A cell is what most houses round it are, the nearer the more.
  const about = nearby(told, REACH);
  const cells = Array.from({ length: cols * rows }, (_, i): Kind | undefined => {
    const [x, y] = [
      ((i % cols) + 0.5) * (width / cols),
      (Math.floor(i / cols) + 0.5) * (down / rows),
    ];
    const near = about(x, y);
    if (near.length < SETTLED) return undefined;
    const votes = new Map<Kind, number>();
    for (const { kind, x: hx, y: hy } of near)
      votes.set(kind, (votes.get(kind) ?? 0) + 1 / (1 + ((hx - x) ** 2 + (hy - y) ** 2) / 900));
    return [...votes].sort((a, b) => b[1] - a[1])[0]![0];
  });
  // A handful of houses is no quarter of its own.
  const cellOf = (x: number, y: number) =>
    Math.floor((y / down) * rows) * cols + Math.floor((x / width) * cols);
  const housed = new Map<number, number>();
  for (const { x, y } of all) housed.set(cellOf(x, y), (housed.get(cellOf(x, y)) ?? 0) + 1);
  const least = { town: 0, center: CENTER.houses, waterside: WATERSIDE.houses, estate: ESTATE.houses }; // prettier-ignore
  for (const patch of patches(cells, cols)) {
    const kind = cells[patch[0]!]!;
    if (patch.reduce((sum, at) => sum + (housed.get(at) ?? 0), 0) < least[kind])
      for (const at of patch) cells[at] = 'town';
  }
  const letters = cells.map((kind): string => QUARTERS[kind ?? 'country']);
  // One estate after another has roofs of its own; by where it is, so that a rebuild keeps them.
  for (const patch of patches(cells, cols).filter(([at]) => cells[at!] === 'estate')) {
    const [col, row] = [patch[0]! % cols, Math.floor(patch[0]! / cols)];
    for (const at of patch) letters[at] = String((col * 5 + row * 3) % ESTATES);
  }
  return {
    bounds,
    rows: Array.from({ length: rows }, (_, row) =>
      letters.slice(row * cols, (row + 1) * cols).join(''),
    ),
  };
}

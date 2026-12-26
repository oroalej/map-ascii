/**
 * The trees and woods that the map lacks, from a canopy height map (canopy-fetch.ts). Closed canopy
 * becomes a `trees` area; the rest becomes single trees, one for each crown that stands out. All of
 * it is worked out in the height map's own cells, which are about a meter wide on the ground.
 */
import {
  featureZoomBand,
  tileZoomRange,
  type AtlasClass,
  type City,
  type LngLat,
  type SubdivisionArea,
} from '@atlas/shared';
import simplify from '@turf/simplify';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import { contours } from 'd3-contour';
import type { Geometry, MultiPolygon, Polygon, Position } from 'geojson';
import { TILE_ZOOMS, type AtlasFeature, type AtlasProperties } from '../03-normalize';
import { cellMeters, fromCells, MOST_CELLS, toCells, type CanopyGrid } from './canopy-fetch';
import { layerFor } from './classify';
import { clearanceWidth } from './geo';
import { bboxPolygon, type Territory } from './territory';

type Config = NonNullable<City['canopy']>;
type Ring = readonly Position[];
/** What a feature has to say to be kept off. */
type Mapped = Pick<AtlasFeature, 'geometry'> & {
  properties: AtlasFeature['properties'] & { traced?: boolean };
};

/** What is on the ground in a cell. A later one goes over an earlier one. */
const Ground = {
  open: 0,
  /** A field: only a tree that clearly stands out is one there. */
  field: 1,
  wood: 2,
  /** Grounds that the city pack has laid out by hand. */
  site: 3,
  /** Courts, paving, parking, beds: open ground without trees. */
  laid: 4,
  water: 5,
  way: 6,
  building: 7,
  /** Under a cloud in the height map's pictures. */
  unseen: 8,
  outside: 9,
} as const;
type Ground = (typeof Ground)[keyof typeof Ground];
const GROUND = 0x0f;
/** Under a new tree's crown, so near its trunk that a second top belongs to it. */
const CROWN = 0x10;
/** Under the crown of a tree that the map has already. */
const MAPPED = 0x40;
/** Near enough to a trunk that canopy without a top of its own is that tree's. */
const NEAR = 0x20;

/** How far a trunk keeps off, m; a tenth of a meter of each is for the rounding of its place. */
const CLEAR = { way: 0.6, wall: 0.5, area: 0.1, edge: 0.6, rail: 2.1 } as const;
/** The width of a river or stream that is only a line on the map, m: it is drawn a character wide. */
const LINE_WATER = 4;

const TREE = {
  /** The widest and narrowest crown, m across. */
  crown: [4, 16],
  /** A crown ends where the canopy is this much lower than its top, or rises again by `rise` m. */
  rim: 0.5,
  rise: 0.75,
  /** A long thin crown is a row of trees: how far it may reach beyond its narrow side. */
  oval: 1.5,
  /** From a top to the next one, and to canopy that has no top, in crown radii. */
  apart: 0.9,
  fill: 1.6,
  /** The slope of a crown is no tree: this many cells off, nothing is so much higher. */
  slope: [3, 1.1],
  /** Lower trees must rise by `stand` m from what is `around` m off: a flat low patch is crops. */
  tall: 7,
  stand: 2,
  around: 7,
  /** In a field, from this height on. */
  field: 6,
  /** How far a trunk may stand from its top, m, and how high the canopy still is there. */
  lean: 3.5,
  under: 0.6,
} as const;

const WOOD = {
  /** Cells to a side of the coarse grid that woods are found on, about 4.6 m. */
  coarse: 4,
  /** The share of the ground under canopy, over a square of 2 × `reach` + 1 coarse cells. */
  cover: 0.62,
  reach: 2,
  least: 2000,
  clearing: 1500,
  /** How far an outline may stray from the wood's edge, m. */
  stray: 3,
} as const;

/** In squares of `side` cells: how many of one height to either side make a cloud, and its rim. */
const CLOUD = { side: 4, block: 2, rim: 6 } as const;

/** Every crown has 16 radii. */
const RAYS = Array.from({ length: 16 }, (_, i): LngLat => {
  const angle = (i * Math.PI) / 8;
  return [Math.cos(angle), Math.sin(angle)];
});

const ringsOf = (geometry: Geometry): Position[][][] =>
  geometry.type === 'Polygon'
    ? [geometry.coordinates]
    : geometry.type === 'MultiPolygon'
      ? geometry.coordinates
      : [];
const linesOf = (geometry: Geometry): Position[][] =>
  geometry.type === 'LineString'
    ? [geometry.coordinates]
    : geometry.type === 'MultiLineString'
      ? geometry.coordinates
      : [];

/** The cells of the height map, each with what is on the ground there. */
class GroundPlan {
  readonly cells: Uint8Array;
  readonly toGrid: (p: Position) => LngLat;

  constructor(private readonly grid: CanopyGrid) {
    this.cells = new Uint8Array(grid.width * grid.height);
    this.toGrid = (p) => {
      const [x, y] = toCells(p);
      return [x - grid.left, y - grid.top];
    };
  }

  /** The runs of cells whose middles lie inside rings in grid cells, by the even-odd rule. */
  private *runs(rings: readonly Ring[]): Generator<[number, number]> {
    const { width, height } = this.grid;
    let [top, bottom] = [Infinity, -Infinity];
    for (const ring of rings)
      for (const [, y] of ring) [top, bottom] = [Math.min(top, y!), Math.max(bottom, y!)];
    const first = Math.max(0, Math.ceil(top - 0.5));
    const rows = Array.from(
      { length: Math.max(0, Math.min(height - 1, Math.floor(bottom - 0.5)) - first + 1) },
      (): number[] => [],
    );
    for (const ring of rings)
      for (let i = 1; i < ring.length; i++) {
        const [a, b] = ring[i - 1]![1]! < ring[i]![1]! ? [ring[i - 1]!, ring[i]!] : [ring[i]!, ring[i - 1]!]; // prettier-ignore
        const slope = (b[0]! - a[0]!) / (b[1]! - a[1]!);
        // From the first middle at or below `a` to the last above `b`.
        for (let row = Math.max(0, Math.ceil(a[1]! - 0.5) - first); row < rows.length; row++) {
          const y = first + row + 0.5;
          if (y >= b[1]!) break;
          rows[row]!.push(a[0]! + (y - a[1]!) * slope);
        }
      }
    const column = (x: number) => Math.min(width, Math.max(0, Math.ceil(x - 0.5)));
    for (const [row, xs] of rows.entries()) {
      xs.sort((a, b) => a - b);
      const start = (first + row) * width;
      for (let i = 1; i < xs.length; i += 2) {
        const [from, to] = [start + column(xs[i - 1]!), start + column(xs[i]!)];
        if (from < to) yield [from, to];
      }
    }
  }

  area(rings: readonly Ring[], ground: Ground) {
    for (const [from, to] of this.runs(rings)) this.cells.fill(ground, from, to);
  }

  /** A new wood takes the open ground that it covers, so no single tree stands there. */
  wood(rings: readonly Ring[]) {
    for (const [from, to] of this.runs(rings))
      for (let i = from; i < to; i++)
        if (this.cells[i]! <= Ground.field) this.cells[i] = Ground.wood;
  }

  /** Everything that is in none of these areas. */
  except(rings: readonly Ring[], ground: Ground) {
    let done = 0;
    for (const [from, to] of [...this.runs(rings)].sort((a, b) => a[0] - b[0])) {
      if (from > done) this.cells.fill(ground, done, from);
      done = Math.max(done, to);
    }
    this.cells.fill(ground, done);
  }

  /** Every cell within `reach` cells of a line. */
  line(line: Ring, reach: number, ground: Ground) {
    const { width, height } = this.grid;
    for (let i = 1; i < line.length; i++) {
      const [ax, ay] = line[i - 1]! as LngLat;
      const [bx, by] = line[i]! as LngLat;
      const [dx, dy] = [bx - ax, by - ay];
      const length2 = dx * dx + dy * dy || 1;
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - reach));
      const x1 = Math.min(width - 1, Math.ceil(Math.max(ax, bx) + reach));
      const y1 = Math.min(height - 1, Math.ceil(Math.max(ay, by) + reach));
      for (let y = Math.max(0, Math.floor(Math.min(ay, by) - reach)); y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const [px, py] = [x + 0.5 - ax, y + 0.5 - ay];
          const t = Math.min(1, Math.max(0, (px * dx + py * dy) / length2));
          if (Math.hypot(px - t * dx, py - t * dy) <= reach) this.cells[y * width + x] = ground;
        }
    }
  }

  /** Mark the cells round a trunk, whatever is on the ground there. */
  mark(x: number, y: number, reach: number, mark: number) {
    const { width, height } = this.grid;
    for (
      let row = Math.max(0, Math.ceil(y - reach));
      row <= Math.min(height - 1, y + reach);
      row++
    ) {
      const half = Math.sqrt(reach * reach - (row - y) ** 2);
      const end = Math.min(width - 1, Math.floor(x + half));
      for (let i = Math.max(0, Math.ceil(x - half)); i <= end; i++)
        this.cells[row * width + i]! |= mark;
    }
  }
}

const curated = /^(?:cover|detail|plan|cemetery):([^/]+)\//;
/** Classes that a mapped stretch of open ground may have. */
const openGrounds = new Set<AtlasClass>(['park', 'grass', 'parking', 'planting']);
const laid = new Set<AtlasClass>(['pitch', 'parking', 'paving', 'planting', 'seating', 'shrubs']);
const isBuilding = ({ class: cls }: AtlasProperties) => cls.startsWith('building');

/** The smallest convex ring round points. */
function hull(points: readonly Position[]): Position[] {
  const sorted = [...points].sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!);
  const half = (from: readonly Position[]) => {
    const out: Position[] = [];
    for (const p of from) {
      for (; out.length > 1; out.pop()) {
        const [a, b] = [out.at(-2)!, out.at(-1)!];
        if ((b[0]! - a[0]!) * (p[1]! - a[1]!) > (b[1]! - a[1]!) * (p[0]! - a[0]!)) break;
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  const ring = [...half(sorted), ...half(sorted.reverse())];
  return ring.length ? [...ring, ring[0]!] : [];
}

/** So many curated things make a mapped lawn or car park one that the pack has laid out. */
const LAID_OUT = 3;

/**
 * The grounds that the city pack has laid out, trees and all: the mapped grounds that hold something
 * curated, or what spans a site's curated features where no ground is mapped.
 */
function curatedSites(features: readonly Mapped[]): Position[][][] {
  const grounds = features.flatMap(({ geometry, properties }) => {
    const { id, class: cls, height, kind } = properties;
    const plot =
      cls === 'paving' ||
      kind === 'landuse=cemetery' ||
      kind === 'amenity=grave_yard' ||
      (isBuilding(properties) && !height);
    if (curated.test(id) || !(plot || openGrounds.has(cls))) return [];
    return ringsOf(geometry).map((rings) => ({
      rings,
      holds: around(rings[0]!),
      least: plot ? 1 : LAID_OUT,
      held: 0,
    }));
  });
  type Mapped = (typeof grounds)[number];
  const things: { site: string; points: Position[]; on: Mapped[] }[] = [];
  for (const { geometry, properties } of features) {
    const site = curated.exec(properties.id)?.[1];
    if (!site || properties.class === 'farmland') continue;
    const points =
      geometry.type === 'Point'
        ? [geometry.coordinates]
        : [...ringsOf(geometry).map((rings) => rings[0]!), ...linesOf(geometry)].flat();
    const [p] = points;
    if (!p) continue;
    const on = grounds.filter(
      ({ rings, holds }) =>
        holds(p) && booleanPointInPolygon(p, { type: 'Polygon', coordinates: rings }),
    );
    for (const ground of on) ground.held++;
    things.push({ site, points, on });
  }
  const laidOut = ({ held, least }: Mapped) => held >= least;
  const loose = new Map<string, Position[]>();
  for (const { site, points, on } of things)
    if (!on.some(laidOut)) loose.set(site, [...(loose.get(site) ?? []), ...points]);
  return [
    ...grounds.filter(laidOut).map(({ rings }) => rings),
    ...[...loose.values()].map((points) => [hull(points)]),
  ];
}

/** Whether a point is in the box round a ring. */
function around(ring: Ring) {
  const [xs, ys] = [ring.map(([x]) => x!), ring.map(([, y]) => y!)];
  const [west, east] = [Math.min(...xs), Math.max(...xs)];
  const [south, north] = [Math.min(...ys), Math.max(...ys)];
  return ([x, y]: Position) => x! >= west && x! <= east && y! >= south && y! <= north;
}

/** Draw everything that a trunk keeps off, the most binding last. */
function planGround(
  features: readonly Mapped[],
  grid: CanopyGrid,
  meters: number,
  territory: Territory,
  reserved: readonly LngLat[][],
): GroundPlan {
  const plan = new GroundPlan(grid);
  const areas: { ground: Ground; rings: Position[][]; margin: number }[] = [];
  const lines: { ground: Ground; line: Position[]; half: number }[] = [];
  for (const { geometry, properties } of features) {
    const cls = properties.class;
    const area = (ground: Ground, margin = 0) => {
      for (const rings of ringsOf(geometry)) areas.push({ ground, rings, margin });
    };
    const line = (ground: Ground, half: number) => {
      for (const line of linesOf(geometry)) lines.push({ ground, line, half });
    };
    if (cls === 'trees') area(Ground.wood);
    // Where somebody has seen grass, the canopy's trees are a mistake.
    else if (cls === 'farmland' || properties.traced) area(Ground.field);
    else if (laid.has(cls)) area(Ground.laid, CLEAR.area);
    else if (cls.startsWith('water_')) {
      area(Ground.water, CLEAR.area);
      line(Ground.water, (properties.width ?? LINE_WATER) / 2 + CLEAR.area);
    } else if (cls.startsWith('road_') || cls === 'path')
      line(Ground.way, clearanceWidth(properties) / 2 + CLEAR.way);
    else if (cls === 'rail') line(Ground.way, CLEAR.rail);
    // What hangs overhead is no wall, but no tree grows through it either.
    else if (isBuilding(properties) && properties.height) area(Ground.building, CLEAR.wall);
  }
  for (const rings of curatedSites(features)) areas.push({ ground: Ground.site, rings, margin: 0 });
  // No crown may reach over what a season sets up there either.
  const clear = TREE.crown[1] / 2 + 1;
  for (const ring of reserved) areas.push({ ground: Ground.site, rings: [ring], margin: clear });
  const inGrid = (ring: Ring) => ring.map(plan.toGrid);
  for (const ground of Object.values(Ground)) {
    for (const { rings, margin } of areas.filter((a) => a.ground === ground)) {
      const own = rings.map(inGrid);
      plan.area(own, ground);
      if (margin) for (const ring of own) plan.line(ring, margin / meters, ground);
    }
    for (const { line, half } of lines.filter((l) => l.ground === ground))
      plan.line(inGrid(line), half / meters, ground);
  }
  markClouds(grid, plan);
  const held = (territory.territory?.coordinates ?? [bboxPolygon(territory.regionBounds).coordinates]).flat(); // prettier-ignore
  const edges = held.map(inGrid);
  plan.except(edges, Ground.outside);
  for (const edge of edges) plan.line(edge, CLEAR.edge / meters, Ground.outside);
  return plan;
}

/** Canopy heights evened out over 5 × 5 cells, in 256ths of a meter. */
class Heights {
  constructor(readonly grid: CanopyGrid) {}

  /** Of whole rows, `from` up to `to`, all inside the grid by two. */
  rows(from: number, to: number): Uint16Array {
    const { width, values } = this.grid;
    const across = new Uint16Array((to - from + 4) * width);
    for (let i = 0, row = from - 2; row < to + 2; row++, i += width) {
      const start = row * width;
      for (let x = 2; x < width - 2; x++) {
        const at = start + x;
        across[i + x] =
          values[at - 2]! +
          values[at + 2]! +
          4 * (values[at - 1]! + values[at + 1]!) +
          6 * values[at]!;
      }
    }
    const out = new Uint16Array((to - from) * width);
    for (let i = 0; i < out.length; i++) {
      const at = i + 2 * width;
      out[i] =
        across[i]! +
        across[i + 4 * width]! +
        4 * (across[i + width]! + across[i + 3 * width]!) +
        6 * across[at]!;
    }
    return out;
  }

  /** The same in one cell, in meters. */
  at(x: number, y: number): number {
    const { width, height, values } = this.grid;
    if (x < 2 || y < 2 || x >= width - 2 || y >= height - 2) return 0;
    let sum = 0;
    for (let row = -2; row <= 2; row++) {
      const at = (y + row) * width + x;
      sum +=
        KERNEL[row + 2]! *
        (values[at - 2]! + values[at + 2]! + 4 * (values[at - 1]! + values[at + 1]!) + 6 * values[at]!); // prettier-ignore
    }
    return sum / 256;
  }
}
const KERNEL = [1, 4, 6, 4, 1] as const;

/** Cells by how high they are, in 16ths of a meter; those of a height from north to south. */
type ByHeight = (number[] | undefined)[];

/** Every canopy cell that is higher than its neighbors, and all the others where a trunk can stand. */
function sortCanopy(heights: Heights, plan: GroundPlan, least: number) {
  const { width, height } = heights.grid;
  const tops: ByHeight = [];
  const rest: ByHeight = [];
  const floor = least * 256;
  const CHUNK = 256;
  for (let from = 3; from < height - 3; from += CHUNK) {
    const to = Math.min(height - 3, from + CHUNK);
    const rows = heights.rows(from - 1, to + 1);
    for (let y = from; y < to; y++)
      for (let x = 3, i = (y - from + 1) * width + 3; x < width - 3; x++, i++) {
        const v = rows[i]!;
        if (v < floor) continue;
        const cell = y * width + x;
        const ground = plan.cells[cell]! & GROUND;
        if (ground >= Ground.unseen || ground === Ground.wood) continue;
        const top =
          v > rows[i - width - 1]! &&
          v > rows[i - width]! &&
          v > rows[i - width + 1]! &&
          v > rows[i - 1]! &&
          v >= rows[i + 1]! &&
          v >= rows[i + width - 1]! &&
          v >= rows[i + width]! &&
          v >= rows[i + width + 1]!;
        if (!top && ground !== Ground.open && ground !== Ground.field) continue;
        ((top ? tops : rest)[v >> 4] ??= []).push(cell);
      }
  }
  return { tops, rest };
}

function* fromHighest(cells: ByHeight): Generator<number> {
  for (let i = cells.length - 1; i >= 0; i--) yield* cells[i] ?? [];
}

type Dropped = CanopyStats['dropped'];
type Tree = { cell: number; height: number; crown: number };

export type CanopyStats = {
  trees: number;
  woods: number;
  woodsHa: number;
  /**
   * Tops of the canopy that became no tree, by why: they don't stand out (`low`, or in a `field`),
   * are part of a crown that is there already (`mapped`, or a new one: `crowded`), or stand on
   * ground that has no room for a trunk near by.
   */
  dropped: Record<
    | 'low'
    | 'crowded'
    | 'mapped'
    | Exclude<keyof typeof Ground, 'open' | 'wood' | 'unseen' | 'outside'>,
    number
  >;
};

/** The single trees, highest first: the tops of the canopy, then trees along what they leave. */
function findTrees(
  heights: Heights,
  plan: GroundPlan,
  least: number,
  meters: number,
  dropped: Dropped,
): Tree[] {
  const { width, values } = heights.grid;
  const { cells } = plan;
  const trees: Tree[] = [];
  const far = Math.round(TREE.crown[1] / 2 / meters);
  /** The radius of the narrowest crown. */
  const narrow = TREE.crown[0] / 2 / meters;
  const lean = TREE.lean / meters;
  /** Cells round a top, the nearest first. */
  const beside = Array.from({ length: (2 * Math.ceil(lean) + 1) ** 2 }, (_, i): LngLat => {
    const side = 2 * Math.ceil(lean) + 1;
    return [(i % side) - Math.ceil(lean), Math.floor(i / side) - Math.ceil(lean)];
  })
    .filter(([x, y]) => Math.hypot(x, y) <= lean)
    .sort((a, b) => Math.hypot(...a) - Math.hypot(...b));

  /** The heights so many cells off, all the way round. */
  const round = (x: number, y: number, off: number) =>
    RAYS.map(([dx, dy]) => heights.at(Math.round(x + dx * off), Math.round(y + dy * off)));

  /** How far a crown reaches from its top, in cells. */
  const reach = (x: number, y: number, top: number) => {
    const rays = RAYS.map(([dx, dy]) => {
      let [lowest, at] = [top, 0];
      for (let step = 1; step <= far; step++) {
        const v = heights.at(Math.round(x + dx * step), Math.round(y + dy * step));
        if (v < top * TREE.rim) return step - 0.5;
        if (v > lowest + TREE.rise) return at;
        if (v < lowest) [lowest, at] = [v, step];
      }
      return far;
    }).sort((a, b) => a - b);
    const most = rays[4]! * TREE.oval;
    return Math.sqrt(rays.reduce((sum, r) => sum + Math.min(r, most) ** 2, 0) / rays.length);
  };

  /** Whether a top is a tree and not the crest of a low patch. */
  const stands = (x: number, y: number, top: number, field: boolean) => {
    if (field ? top >= TREE.field + TREE.stand : top >= TREE.tall) return true;
    if (field && top < TREE.field) return false;
    const ring = round(x, y, TREE.around / meters);
    return top - ring.reduce((sum, v) => sum + v, 0) / ring.length >= TREE.stand;
  };

  const plant = (cell: number, x: number, y: number, top: number) => {
    const radius = reach(x, y, top);
    let height = 0;
    for (let row = -1; row <= 1; row++)
      for (let column = -1; column <= 1; column++)
        height = Math.max(height, values[(y + row) * width + x + column]!);
    trees.push({
      cell,
      height,
      crown: Math.min(TREE.crown[1], Math.max(TREE.crown[0], Math.round(2 * radius * meters))),
    });
    plan.mark(x, y, Math.max(narrow, radius * TREE.apart), CROWN);
    plan.mark(x, y, Math.max(narrow, radius) * TREE.fill, NEAR);
  };

  const grounds = Object.keys(Ground) as (keyof Dropped)[];
  const { tops, rest } = sortCanopy(heights, plan, least);
  for (const cell of fromHighest(tops)) {
    const [x, y] = [cell % width, Math.floor(cell / width)];
    const ground = grounds[cells[cell]! & GROUND]!;
    if (cells[cell]! & (CROWN | MAPPED)) {
      dropped[cells[cell]! & MAPPED ? 'mapped' : 'crowded']++;
      continue;
    }
    const top = heights.at(x, y);
    // Beside a street or a house the trunk is a step away from under the top of its crown.
    const trunk =
      ground !== 'site' &&
      beside.find(([dx, dy]) => {
        const at = cells[cell + dy * width + dx]!;
        if (at & (CROWN | MAPPED) || (at & GROUND) > Ground.field) return false;
        return (!dx && !dy) || heights.at(x + dx, y + dy) >= Math.max(least, top * TREE.under);
      });
    if (!trunk) {
      dropped[ground]++;
      continue;
    }
    const at = cell + trunk[1] * width + trunk[0];
    const field = (cells[at]! & GROUND) === Ground.field;
    if (!stands(x, y, top, field)) {
      dropped[field ? 'field' : 'low']++;
      continue;
    }
    plant(at, x, y, top);
    if (at !== cell) plan.mark(at % width, Math.floor(at / width), narrow, CROWN);
  }
  for (const cell of fromHighest(rest)) {
    if (cells[cell]! & (CROWN | MAPPED | NEAR)) continue;
    const [x, y] = [cell % width, Math.floor(cell / width)];
    const top = heights.at(x, y);
    const [off, higher] = TREE.slope;
    if (round(x, y, off).some((v) => v > top * higher)) continue;
    if (stands(x, y, top, (cells[cell]! & GROUND) === Ground.field)) plant(cell, x, y, top);
  }
  return trees;
}

/** The sum over squares of 2 × `reach` + 1 cells. */
function boxSum(values: ArrayLike<number>, width: number, height: number, reach: number) {
  const pass = (from: ArrayLike<number>, count: number, length: number, along: number, across: number) => {
    const out = new Int32Array(from.length);
    for (let line = 0; line < count; line++) {
      const start = line * across;
      let sum = 0;
      for (let i = -reach; i < length; i++) {
        if (i + reach < length) sum += from[start + (i + reach) * along]!;
        if (i - reach > 0) sum -= from[start + (i - reach - 1) * along]!;
        if (i >= 0) out[start + i * along] = sum;
      }
    }
    return out;
  }; // prettier-ignore
  return pass(pass(values, height, width, 1, width), width, height, width, 1);
}

/** The patches of cells side by side that `is` holds for. */
function patches(width: number, height: number, is: (cell: number) => boolean): number[][] {
  const seen = new Uint8Array(width * height);
  const out: number[][] = [];
  for (let first = 0; first < seen.length; first++) {
    if (seen[first] || !is(first)) continue;
    const patch = [first];
    seen[first] = 1;
    for (let i = 0; i < patch.length; i++) {
      const cell = patch[i]!;
      const x = cell % width;
      const visit = (next: number) => {
        if (seen[next] || !is(next)) return;
        seen[next] = 1;
        patch.push(next);
      };
      if (x > 0) visit(cell - 1);
      if (x < width - 1) visit(cell + 1);
      if (cell >= width) visit(cell - width);
      if (cell < seen.length - width) visit(cell + width);
    }
    out.push(patch);
  }
  return out;
}

/** Whether any two sides of these rings cross, other than those that follow each other. */
function crosses(rings: readonly Ring[]): boolean {
  const sides = rings.flatMap((ring, r) =>
    ring.slice(1).map((b, i) => ({ a: ring[i]!, b, r, i, last: ring.length - 2 })),
  );
  // From west to east, so that a side only meets those that begin before it ends.
  const west = (s: (typeof sides)[number]) => Math.min(s.a[0]!, s.b[0]!);
  sides.sort((s, t) => west(s) - west(t));
  const turn = (a: Position, b: Position, c: Position) =>
    Math.sign((b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!));
  for (const [n, s] of sides.entries())
    for (let m = n + 1; m < sides.length; m++) {
      const t = sides[m]!;
      if (west(t) > Math.max(s.a[0]!, s.b[0]!)) break;
      const steps = Math.abs(s.i - t.i);
      if (s.r === t.r && (steps === 1 || steps === s.last)) continue;
      if (
        turn(s.a, s.b, t.a) * turn(s.a, s.b, t.b) <= 0 &&
        turn(t.a, t.b, s.a) * turn(t.a, t.b, s.b) <= 0
      )
        return true;
    }
  return false;
}

/** In square cells. */
const ringArea = (ring: Ring) =>
  Math.abs(
    ring.slice(1).reduce((sum, [x, y], i) => sum + ring[i]![0]! * y! - x! * ring[i]![1]!, 0) / 2,
  );

const polygonArea = ([outer, ...holes]: readonly Ring[]) =>
  ringArea(outer!) - holes.reduce((sum, hole) => sum + ringArea(hole), 0);

/** Where clouds hid the ground, the height map holds large blocks of one height with soft rims. */
function markClouds({ width, height, values }: CanopyGrid, { cells }: GroundPlan) {
  const { side, block, rim } = CLOUD;
  const [across, down] = [Math.floor(width / side), Math.floor(height / side)];
  const even = new Uint8Array(across * down);
  for (let i = 0; i < even.length; i++) {
    const first = Math.floor(i / across) * side * width + (i % across) * side;
    const v = values[first]!;
    let same = v > 0;
    for (let row = 0; same && row < side; row++)
      for (let x = first + row * width, end = x + side; same && x < end; x++)
        same = values[x] === v;
    even[i] = Number(same);
  }
  const whole = Uint8Array.from(boxSum(even, across, down, block), (n) =>
    Number(n === (2 * block + 1) ** 2),
  );
  const hidden = boxSum(whole, across, down, block + rim);
  for (let i = 0; i < hidden.length; i++) {
    if (!hidden[i]) continue;
    const first = Math.floor(i / across) * side * width + (i % across) * side;
    for (let row = 0; row < side; row++)
      cells.fill(Ground.unseen, first + row * width, first + row * width + side);
  }
}

/** The areas under closed canopy, their rings in grid cells. */
function findWoods(
  { width, height, values }: CanopyGrid,
  { cells }: GroundPlan,
  least: number,
  meters: number,
): Position[][][] {
  const side = WOOD.coarse;
  const [across, down] = [Math.floor(width / side), Math.floor(height / side)];
  const covered = new Uint8Array(across * down);
  for (let y = 0; y < down * side; y++)
    for (let x = 0, i = y * width; x < across * side; x++, i++) {
      if (values[i]! < least) continue;
      const ground = cells[i]! & GROUND;
      if (ground === Ground.open || ground === Ground.way)
        covered[Math.floor(y / side) * across + Math.floor(x / side)]!++;
    }

  const { reach } = WOOD;
  const enough = WOOD.cover * side ** 2 * (2 * reach + 1) ** 2;
  const share = boxSum(covered, across, down, reach);
  // Taken in by a cell and grown again, it loses the necks and strands thinner than that.
  const core = Uint8Array.from(share, (n) => Number(n >= enough));
  const inner = Uint8Array.from(boxSum(core, across, down, 1), (n) => Number(n === 9));
  const wood = Uint8Array.from(boxSum(inner, across, down, 1), (n) => Number(n > 0));

  const cellArea = (side * meters) ** 2;
  const out: Position[][][] = [];
  for (const patch of patches(across, down, (cell) => wood[cell] === 1)) {
    if (patch.length * cellArea < WOOD.least) continue;
    out.push(...outline(patch, across, meters));
  }
  return out;
}

/** A patch of coarse cells as polygons in grid cells, without its small clearings. */
function outline(patch: readonly number[], across: number, meters: number): Position[][][] {
  const side = WOOD.coarse;
  const cellArea = (side * meters) ** 2;
  let [x0, y0, x1, y1] = [Infinity, Infinity, 0, 0];
  for (const cell of patch) {
    const [x, y] = [cell % across, Math.floor(cell / across)];
    [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  }
  const PAD = 2;
  const [w, h] = [x1 - x0 + 1 + 2 * PAD, y1 - y0 + 1 + 2 * PAD];
  const mask = new Uint8Array(w * h);
  for (const cell of patch)
    mask[(Math.floor(cell / across) - y0 + PAD) * w + (cell % across) - x0 + PAD] = 1;
  for (const gap of patches(w, h, (cell) => mask[cell] === 0))
    // The first gap is all that is outside.
    if (gap[0] !== 0 && gap.length * cellArea < WOOD.clearing)
      for (const cell of gap) mask[cell] = 1;
  const soft = Array.from(boxSum(mask, w, h, 1));
  const [band] = contours().size([w, h]).thresholds([4.5])(soft);
  const toGrid = ([x, y]: Position): Position => [(x! + x0 - PAD) * side, (y! + y0 - PAD) * side];
  return band!.coordinates.flatMap((rings) => {
    const [outer, ...holes] = rings.map((ring) => ring.map(toGrid));
    if (ringArea(outer!) * meters ** 2 < WOOD.least / 2) return [];
    const exact = [
      outer!,
      ...holes.filter((ring) => ringArea(ring) * meters ** 2 >= WOOD.clearing / 2),
    ];
    // An outline that would cross itself is kept closer to the exact one.
    for (let stray = WOOD.stray / meters; stray > 0.5; stray /= 2) {
      const polygon: Polygon = { type: 'Polygon', coordinates: exact };
      const { coordinates } = simplify(polygon, { tolerance: stray, highQuality: true });
      if (!crosses(coordinates)) return [coordinates];
    }
    return [exact];
  });
}

/** To a tenth of a meter. */
const rounded = (value: number) => Number(value.toFixed(6));

/**
 * An id from a place in the world's cells, so that a rebuild gives the same tree the same one. To be
 * short it starts over every `MOST_CELLS` cells, which no city has.
 */
const placeId = (x: number, y: number) =>
  ((x % MOST_CELLS) * MOST_CELLS + (y % MOST_CELLS)).toString(36);

const feature = (
  id: string,
  cls: 'tree' | 'trees',
  geometry: Geometry,
  size: Pick<AtlasProperties, 'height' | 'crown' | 'subdivision' | 'subdivision_approx'> = {},
): AtlasFeature => ({
  type: 'Feature',
  geometry,
  properties: { id: `canopy:${id}`, class: cls, ...size },
  tippecanoe: {
    layer: layerFor(cls, cls === 'tree' ? 'point' : 'area'),
    ...tileZoomRange(featureZoomBand(cls), TILE_ZOOMS),
  },
});

/** Mark the crowns of the trees that the map has, a row's all along its line. */
function markMapped(features: readonly AtlasFeature[], plan: GroundPlan, meters: number) {
  for (const { geometry, properties } of features) {
    if (properties.class !== 'tree') continue;
    const radius = Math.max(TREE.crown[0], (properties.crown ?? 0) / 2) / meters;
    const spots =
      geometry.type === 'Point'
        ? [plan.toGrid(geometry.coordinates)]
        : linesOf(geometry).flatMap((line) => spread(line.map(plan.toGrid), radius));
    for (const [x, y] of spots) {
      plan.mark(x - 0.5, y - 0.5, radius, MAPPED);
      plan.mark(x - 0.5, y - 0.5, radius * TREE.fill, NEAR);
    }
  }
}

/** Points along a line, at most `step` apart. */
const spread = (line: readonly LngLat[], step: number): LngLat[] =>
  line.slice(1).flatMap(([x, y], i) => {
    const [ax, ay] = line[i]!;
    const count = Math.ceil(Math.hypot(x - ax, y - ay) / step);
    return Array.from({ length: count + 1 }, (_, n): LngLat => {
      const t = n / (count || 1);
      return [ax + (x - ax) * t, ay + (y - ay) * t];
    });
  });

/**
 * The trees and woods in a canopy height map that the map doesn't have, with ids `canopy:<place>`
 * and `canopy:wood/<place>`. What is mapped or curated always wins: no trunk stands in a building,
 * on a street, in water or on laid ground, under a crown that is there already, on grounds that the
 * pack laid out by hand, or on `reserved` ground, and no wood where the pack has `traced` what grows
 * (greens.ts). Kinds and planting dates are unknown.
 */
export function canopyFeatures(
  features: readonly AtlasFeature[],
  grid: CanopyGrid,
  config: Config,
  territory: Territory,
  subdivisions: readonly SubdivisionArea[],
  reserved: readonly LngLat[][] = [],
  traced: readonly Mapped[] = [],
): { features: AtlasFeature[]; stats: CanopyStats } {
  const [, south, , north] = territory.regionBounds;
  const meters = cellMeters((south + north) / 2);
  const least = config.min_height_m;
  const plan = planGround([...features, ...traced], grid, meters, territory, reserved);
  const toLngLat = ([x, y]: Position): LngLat =>
    fromCells([x! + grid.left, y! + grid.top]).map(rounded) as LngLat;
  const idAt = (x: number, y: number) => placeId(x + grid.left, y + grid.top);

  const woods = findWoods(grid, plan, least, meters);
  for (const rings of woods) plan.wood(rings);
  markMapped(features, plan, meters);
  const dropped: Dropped = {
    low: 0,
    crowded: 0,
    mapped: 0,
    field: 0,
    site: 0,
    laid: 0,
    water: 0,
    way: 0,
    building: 0,
  };
  const trees = findTrees(new Heights(grid), plan, least, meters, dropped);
  trees.sort((a, b) => a.cell - b.cell);

  return {
    features: [
      ...woods.map((rings) => {
        const [x, y] = rings[0]![0]!.map(Math.floor) as LngLat;
        const coordinates = rings.map((ring) => ring.map(toLngLat));
        return feature(`wood/${idAt(x, y)}`, 'trees', { type: 'Polygon', coordinates });
      }),
      ...trees.map(({ cell, height, crown }) => {
        const [x, y] = [cell % grid.width, Math.floor(cell / grid.width)];
        const coordinates = toLngLat([x + 0.5, y + 0.5]);
        const area = subdivisions.find(({ geometry }) =>
          booleanPointInPolygon(coordinates, geometry as Polygon | MultiPolygon),
        );
        return feature(
          idAt(x, y),
          'tree',
          { type: 'Point', coordinates },
          {
            height,
            crown,
            ...(area && { subdivision: area.name }),
            ...(area?.approximate && { subdivision_approx: true }),
          },
        );
      }),
    ],
    stats: {
      trees: trees.length,
      woods: woods.length,
      woodsHa: Math.round(
        woods.reduce((sum, rings) => sum + polygonArea(rings), 0) * (meters ** 2 / 10_000),
      ),
      dropped,
    },
  };
}

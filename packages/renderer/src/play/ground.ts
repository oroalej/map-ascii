/**
 * What stops the visitor on foot or in a car, from the shapes of the tiles that the map has loaded
 * anyway: buildings and other solid things, the curbs of islands for a car, and water where no
 * street or path crosses it. Fences and streams are lines that the tiles keep mixed together, with
 * nothing that says which is which, so neither stops anyone; nor does a tree.
 *
 * A dense tile has thousands of buildings, and one that stands in for tiles still loading has tens
 * of thousands. So a tile is only sorted into squares, once, when someone first stands on it, and
 * the shapes in a square are unpacked when someone comes near.
 */
import { areasOf } from '../life/areas';
import {
  DEFAULT_ROAD_WIDTH_M,
  laneLayout,
  laneOffset,
  LIFE_TILE_MIN_ZOOM,
  PARKED,
} from '../life/config';
import { flattenPolygons, type FlatPolygons } from '../life/flat-polygons';
import { LifeLine, type LifeArea, type LifeGeometry } from '../life/geometry';
import {
  BODY_KIND,
  pointInside,
  PolygonIndex,
  type Body,
  type Point,
  type Polygon,
} from '../life/occupancy';
import { VEHICLES } from '../life/vehicles';
import { EXTENT, tileToLngLat } from '../raster/tile-space';
import type { TileId } from '../tiles';
import type { PlayFrame } from './frame';
import type { PlayGround } from './types';

export type PlayTile = { tile: TileId; life: LifeGeometry };

/** A place, and a unit vector from it. */
type Spot = { x: number; y: number; hx: number; hy: number };
type Box = { x0: number; y0: number; x1: number; y1: number };

/** Squares along each side of a tile. */
const SQUARES = 32;
/** A path across water is at least this wide, m, for someone to fit on it. */
const FOOTBRIDGE_M = 3;
/**
 * A way is judged this far at a time, m. A tile knows what is around it to 80 units past its edges
 * (12 m at zoom 16), so no part of a car gets past what the tile it starts from knows.
 */
const PIECE_M = 4;
/** On a way over water, how far apart the places are that a street or path must carry, m. */
const DECK_STEP_M = 0.5;
/** How far apart the places in a lane are that are tried when the nearest is taken, m. */
const LANE_STEP_M = 3;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

/** Things by where they are in a tile. Those past its edges are in the squares along them. */
class Squares<T> {
  private readonly items = new Array<T[] | undefined>(SQUARES * SQUARES);

  constructor(private readonly tile: Box) {}

  private column(x: number): number {
    const { x0, x1 } = this.tile;
    return clamp(Math.floor(((x - x0) / (x1 - x0)) * SQUARES), 0, SQUARES - 1);
  }
  private row(y: number): number {
    const { y0, y1 } = this.tile;
    return clamp(Math.floor(((y - y0) / (y1 - y0)) * SQUARES), 0, SQUARES - 1);
  }

  put(item: T, { x0, y0, x1, y1 }: Box) {
    const right = this.column(x1),
      bottom = this.row(y1);
    for (let row = this.row(y0); row <= bottom; row++)
      for (let column = this.column(x0); column <= right; column++)
        (this.items[row * SQUARES + column] ??= []).push(item);
  }

  at({ x, y }: Point): readonly T[] | undefined {
    return this.items[this.row(y) * SQUARES + this.column(x)];
  }

  /** Empty the squares that a box meets. */
  take({ x0, y0, x1, y1 }: Box, each: (item: T) => void) {
    const right = this.column(x1),
      bottom = this.row(y1);
    for (let row = this.row(y0); row <= bottom; row++)
      for (let column = this.column(x0); column <= right; column++) {
        const found = this.items[row * SQUARES + column];
        if (!found) continue;
        this.items[row * SQUARES + column] = undefined;
        for (const item of found) each(item);
      }
  }
}

/** A straight stretch of a street or path. */
type Strip = Spot & { length: number; width: number; street: boolean; oneway: number };

/**
 * How far a place is from a strip's edge, m; at most 0 on it. Its ends are round, so that a bridge
 * has no gap where it bends.
 */
function fromStrip({ x, y, hx, hy, length, width }: Strip, at: Point): number {
  const along = clamp((at.x - x) * hx + (at.y - y) * hy, 0, length);
  return Math.hypot(at.x - x - hx * along, at.y - y - hy * along) - width / 2;
}

/** A tile's areas without their shapes, and those still packed: `areasOf` would unpack them all. */
function outlinesOf(life: LifeGeometry): { areas: readonly LifeArea[]; shapes: FlatPolygons } {
  const { areas = [], packedAreas: packed } = life;
  if (life.areas || !packed) return { areas, shapes: flattenPolygons(areas.map((a) => a.rings)) };
  const shapes = packed.rings;
  const shapeless = { ...shapes, polys: new Uint32Array(shapes.polys.length) };
  const outlines = areasOf({ ...life, packedAreas: { ...packed, rings: shapeless } });
  return { areas: outlines ?? [], shapes };
}

/** What stands on a tile, in play meters. */
class TileGround {
  readonly streets: Strip[] = [];
  private readonly strips: Squares<Strip>;
  private readonly water: Squares<Polygon>;
  private readonly solid = new PolygonIndex();
  private readonly curbs = new PolygonIndex();
  /** The ids of the areas for `solid` and `curbs` that no one has come near yet. */
  private readonly packed: Squares<number>;
  private readonly unpacked: Uint8Array;
  private readonly areas: readonly LifeArea[];
  private readonly shapes: FlatPolygons;
  /** Meters per tile unit. */
  private readonly scale: number;
  // Scratch, for the queries of every frame.
  private readonly around: Box = { x0: 0, y0: 0, x1: 0, y1: 0 };
  private readonly moved: Body = { x: 0, y: 0, hx: 1, hy: 0, length: 0, width: 0 };
  private readonly point: Point = { x: 0, y: 0 };
  private readonly one: Body[] = [];

  constructor(
    life: LifeGeometry,
    private readonly tile: Box,
  ) {
    this.scale = (tile.x1 - tile.x0) / EXTENT;
    this.strips = new Squares(tile);
    this.water = new Squares(tile);
    this.packed = new Squares(tile);
    const { areas, shapes } = outlinesOf(life);
    this.areas = areas;
    this.shapes = shapes;
    this.unpacked = new Uint8Array(areas.length);
    for (let id = 0; id < areas.length; id++) this.sortArea(id);
    this.sortLines(life);
  }

  blocked(body: Body): boolean {
    this.unpackNear(body, body);
    this.one[0] = body;
    return (
      this.solid.hits(this.one) ||
      (body.kind === BODY_KIND.vehicle && this.curbs.hits(this.one)) ||
      this.sinks(body)
    );
  }

  /** `to` is at most `PIECE_M` away. */
  sweeps(body: Body, to: Point): boolean {
    this.unpackNear(body, to);
    return (
      this.solid.sweptHits(body, to) ||
      (body.kind === BODY_KIND.vehicle && this.curbs.sweptHits(body, to)) ||
      this.sinksOnTheWay(body, to)
    );
  }

  /** Whether a place is on a street, or with `paths` on a path. */
  carries(at: Point, paths: boolean): boolean {
    const strips = this.strips.at(at);
    if (strips)
      for (const strip of strips)
        if ((strip.street || paths) && fromStrip(strip, at) <= 0) return true;
    return false;
  }

  /** Whether any part of a body is over water with no street or path under it. */
  private sinks({ x, y, hx, hy, length, width }: Body): boolean {
    const { point } = this;
    for (let i = -0.5; i <= 0.5; i += 0.5)
      for (let j = -0.5; j <= 0.5; j += 0.5) {
        point.x = x + hx * i * length - hy * j * width;
        point.y = y + hy * i * length + hx * j * width;
        const water = this.water.at(point);
        if (!water) continue;
        for (const polygon of water)
          if (pointInside(point, polygon) && !this.carries(point, true)) return true;
      }
    return false;
  }

  private sinksOnTheWay(body: Body, to: Point): boolean {
    const steps = Math.max(1, Math.ceil(distance(body, to) / DECK_STEP_M));
    const moved = Object.assign(this.moved, body);
    for (let i = 0; i <= steps; i++) {
      moved.x = body.x + ((to.x - body.x) * i) / steps;
      moved.y = body.y + ((to.y - body.y) * i) / steps;
      if (this.sinks(moved)) return true;
    }
    return false;
  }

  private place(coords: ArrayLike<number>, i: number): Point {
    return {
      x: this.tile.x0 + coords[i * 2]! * this.scale,
      y: this.tile.y0 + coords[i * 2 + 1]! * this.scale,
    };
  }

  private polygon(id: number): Polygon {
    const { coords, rings, polys } = this.shapes;
    const polygon: Point[][] = [];
    for (let r = polys[id]!; r < polys[id + 1]!; r++) {
      const ring: Point[] = [];
      for (let i = rings[r]!; i < rings[r + 1]!; i++) ring.push(this.place(coords, i));
      polygon.push(ring);
    }
    return polygon;
  }

  /** The bounds of an area; without points, of nothing. */
  private boundsOf(id: number): Box {
    const { coords, rings, polys } = this.shapes;
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (let i = rings[polys[id]!]!; i < rings[polys[id + 1]!]!; i++) {
      const x = coords[i * 2]!,
        y = coords[i * 2 + 1]!;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    const { tile, scale } = this;
    return {
      x0: tile.x0 + x0 * scale,
      y0: tile.y0 + y0 * scale,
      x1: tile.x0 + x1 * scale,
      y1: tile.y0 + y1 * scale,
    };
  }

  private sortArea(id: number) {
    const { kind, water } = this.areas[id]!;
    if (kind !== 'blocked' && kind !== 'vehicle-blocked') return;
    if (water) this.water.put(this.polygon(id), this.boundsOf(id));
    else this.packed.put(id, this.boundsOf(id));
  }

  private unpackNear(body: Body, to: Point) {
    const { around } = this;
    const reach = (body.length + body.width) / 2;
    around.x0 = Math.min(body.x, to.x) - reach;
    around.y0 = Math.min(body.y, to.y) - reach;
    around.x1 = Math.max(body.x, to.x) + reach;
    around.y1 = Math.max(body.y, to.y) + reach;
    this.packed.take(around, this.unpack);
  }

  private readonly unpack = (id: number) => {
    if (this.unpacked[id]) return;
    this.unpacked[id] = 1;
    (this.areas[id]!.kind === 'blocked' ? this.solid : this.curbs).add(this.polygon(id));
  };

  private sortLines({ coords, starts, kinds, widths, oneway }: LifeGeometry) {
    for (let line = 0; line < kinds.length; line++) {
      const street = kinds[line]! <= LifeLine.roadMinor;
      if (!street && kinds[line] !== LifeLine.path) continue;
      const width = street
        ? widths[line] || DEFAULT_ROAD_WIDTH_M
        : Math.max(widths[line]!, FOOTBRIDGE_M);
      for (let v = starts[line]!; v < starts[line + 1]! - 1; v++) {
        const a = this.place(coords, v),
          b = this.place(coords, v + 1);
        const length = distance(a, b);
        if (!length) continue;
        const hx = (b.x - a.x) / length,
          hy = (b.y - a.y) / length;
        const strip = { ...a, hx, hy, length, width, street, oneway: oneway?.[line] ?? 0 };
        if (street) this.streets.push(strip);
        this.strips.put(strip, {
          x0: Math.min(a.x, b.x) - width / 2,
          y0: Math.min(a.y, b.y) - width / 2,
          x1: Math.max(a.x, b.x) + width / 2,
          y1: Math.max(a.y, b.y) + width / 2,
        });
      }
    }
  }
}

/** A loaded tile. What stands on it is only sorted once someone asks. */
class GroundTile implements Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly z: number;
  private readonly life: LifeGeometry;
  private sorted: TileGround | undefined;

  constructor(frame: PlayFrame, { tile, life }: PlayTile) {
    const from = frame.toMeters(...tileToLngLat(tile, { x: 0, y: 0 }));
    const to = frame.toMeters(...tileToLngLat(tile, { x: EXTENT, y: EXTENT }));
    this.x0 = from.x;
    this.y0 = from.y;
    this.x1 = to.x;
    this.y1 = to.y;
    this.z = tile.z;
    this.life = life;
  }

  get ground(): TileGround {
    return (this.sorted ??= new TileGround(this.life, this));
  }

  /** Whether any of it is within `reach` m of a place. */
  covers({ x, y }: Point, reach = 0): boolean {
    const { x0, y0, x1, y1 } = this;
    return x >= x0 - reach && x <= x1 + reach && y >= y0 - reach && y <= y1 + reach;
  }
}

/**
 * The lanes of a street, each as where it begins and which way it goes, as the simulation lays them
 * out (life/config.ts): traffic keeps right, and a one-way street has them all one way. Where cars
 * may park along the curbs, the lanes leave them room.
 */
function lanesOf({ x, y, hx, hy, length, width, oneway }: Strip): Spot[] {
  const road = width < PARKED.minWidth ? width : width - 2 * PARKED.strip;
  const { count } = laneLayout(road, oneway);
  const lanes: Spot[] = [];
  for (const way of [1, -1]) {
    if (oneway && oneway !== way) continue;
    const from = way === 1 ? 0 : length;
    for (let lane = 0; lane < count; lane++) {
      const right = laneOffset(road, VEHICLES.car.width, (lane + 0.5) / count, false, oneway) * way;
      lanes.push({
        x: x + hx * from - hy * right,
        y: y + hy * from + hx * right,
        hx: hx * way,
        hy: hy * way,
      });
    }
  }
  return lanes;
}

export function createPlayGround(
  frame: PlayFrame,
  tiles: () => readonly PlayTile[],
): PlayGround & {
  /** Call once per frame, before the queries. */
  refresh(): void;
} {
  /** By their geometry, which a reload or another year replaces. */
  const known = new WeakMap<LifeGeometry, GroundTile>();
  let inputs: readonly LifeGeometry[] = [];
  /** The deepest first, since a tile may stand in for others that are still loading. */
  let loaded: readonly GroundTile[] = [];

  const tileAt = (at: Point): GroundTile | undefined => {
    for (const tile of loaded) if (tile.covers(at)) return tile;
    return undefined;
  };
  const blocked = (body: Body) => tileAt(body)?.ground.blocked(body) ?? false;
  const fits = ({ x, y, hx, hy }: Spot) => {
    const { length, width } = VEHICLES.car;
    return !blocked({ x, y, hx, hy, length, width, kind: BODY_KIND.vehicle });
  };

  /** The free place in a lane that is nearest to `at`, if it is less than `within` m away. */
  function placeInLane(lane: Spot, length: number, at: Point, within: number, tile: GroundTile) {
    const { x, y, hx, hy } = lane;
    const nearest = clamp((at.x - x) * hx + (at.y - y) * hy, 0, length);
    let best: Spot | undefined;
    for (const step of [LANE_STEP_M, -LANE_STEP_M])
      for (let along = nearest; along >= 0 && along <= length; along += step) {
        const spot = { x: x + hx * along, y: y + hy * along, hx, hy };
        if (distance(spot, at) >= (best ? distance(best, at) : within)) break;
        // Past the tile's edge, its neighbor has the same street.
        if (tileAt(spot) !== tile || !fits(spot)) continue;
        best = spot;
        break;
      }
    return best;
  }

  return {
    refresh() {
      const now = tiles();
      if (now.length === inputs.length && now.every(({ life }, i) => life === inputs[i])) return;
      inputs = now.map(({ life }) => life);
      loaded = now
        // Shallower ones leave out buildings and streets.
        .filter(({ tile }) => tile.z >= LIFE_TILE_MIN_ZOOM)
        .map((input) => {
          let tile = known.get(input.life);
          if (!tile) known.set(input.life, (tile = new GroundTile(frame, input)));
          return tile;
        })
        .sort((a, b) => b.z - a.z);
    },
    ready: (at) => tileAt(at) !== undefined,
    blocked,
    sweeps(body, to) {
      const pieces = Math.max(1, Math.ceil(distance(body, to) / PIECE_M));
      if (pieces === 1) return tileAt(body)?.ground.sweeps(body, to) ?? false;
      const stop = (i: number) => ({
        x: body.x + ((to.x - body.x) * i) / pieces,
        y: body.y + ((to.y - body.y) * i) / pieces,
      });
      for (let i = 0; i < pieces; i++) {
        const from = { ...body, ...stop(i) };
        if (tileAt(from)?.ground.sweeps(from, stop(i + 1))) return true;
      }
      return false;
    },
    onStreet: (at) => tileAt(at)?.ground.carries(at, false) ?? false,
    nearestLane(at, within) {
      const streets = loaded
        .filter((tile) => tile.covers(at, within))
        .flatMap((tile) =>
          tile.ground.streets.map((street) => ({ tile, street, away: fromStrip(street, at) })),
        )
        .filter(({ away }) => away < within)
        .sort((a, b) => a.away - b.away);
      let best: Spot | undefined;
      let nearest = within;
      for (const { tile, street, away } of streets) {
        // No lane is past its street's edge.
        if (away >= nearest) break;
        for (const lane of lanesOf(street)) {
          const found = placeInLane(lane, street.length, at, nearest, tile);
          if (found) [best, nearest] = [found, distance(found, at)];
        }
      }
      return best;
    },
  };
}

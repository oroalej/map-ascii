/**
 * What the tiles in view say of roofs on columns, walls and gates (raster/raised-records.ts), put
 * together: a roof that tiles cut up is one again, and has a box to lay out what is under it by.
 */
import { EXTENT, metersPerUnit, tileToLngLat, type TilePoint } from '../raster/tile-space';
import { Raised, raisedIn, type RaisedKind, type RaisedRecord } from '../raster/raised-records';
import type { TileId } from '../tiles';

export type LngLat = [number, number];
/** Meters east and south of the middle of whatever they are of. */
export type East = readonly [number, number];

/** A place with its own two ways: so many m along it and across, from its middle. */
export class Plot {
  private readonly perLng: number;
  constructor(
    readonly middle: LngLat,
    /** Along it: east and south, 1 m long. */
    readonly way: East,
  ) {
    this.perLng = METERS * Math.cos((middle[1] * Math.PI) / 180);
  }
  /** Where that is on the map. */
  at(along: number, across: number): LngLat {
    const [x, y] = this.way;
    const [east, south] = [along * x - across * y, along * y + across * x];
    return [this.middle[0] + east / this.perLng, this.middle[1] - south / METERS];
  }
  /** So many m along it and across a place on the map is. */
  of([lng, lat]: readonly [number, number]): [along: number, across: number] {
    const [east, south] = [(lng - this.middle[0]) * this.perLng, (this.middle[1] - lat) * METERS];
    const [x, y] = this.way;
    return [east * x + south * y, south * x - east * y];
  }
}
/** Meters to a degree of latitude. */
const METERS = 111_320;

export type Roof = {
  kind: RaisedKind;
  own: number;
  /** How high it is, m. */
  high: number;
  plot: Plot;
  /** Half as long and as wide as it is, m; and its corners, m along and across. */
  half: East;
  corners: readonly East[];
};
export type Barrier = {
  kind: RaisedKind;
  own: number;
  /** Of an empty lot, how far off the middle of its front the way in is, m. */
  aside: number;
  points: readonly LngLat[];
};
export type Layout = { roofs: readonly Roof[]; barriers: readonly Barrier[] };

type Piece = RaisedRecord & { tile: TileId };
type Read = { roofs: readonly Piece[]; barriers: readonly Barrier[] };
const read = new WeakMap<Float32Array, Read>();

/** What a tile has, looked at once. */
function pieces(tile: TileId, packed: Float32Array): Read {
  let one = read.get(packed);
  if (!one) {
    const roofs: Piece[] = [],
      barriers: Barrier[] = [];
    for (const record of raisedIn(packed))
      if (record.kind < Raised.wall) roofs.push({ ...record, tile });
      else barriers.push(...barrierOf(tile, record));
    read.set(packed, (one = { roofs, barriers }));
  }
  return one;
}

/** Of a line that goes on in the next tile, what is in this one. */
function barrierOf(tile: TileId, { kind, own, size, points }: RaisedRecord): Barrier[] {
  const out: Barrier[] = [];
  const add = (line: readonly TilePoint[]) =>
    line.length > 1 && out.push({ kind, own, aside: size, points: line.map((p) => tileToLngLat(tile, p)) }); // prettier-ignore
  // An empty lot belongs to one tile, however far it reaches.
  if (kind === Raised.lot || kind === Raised.wire || kind === Raised.gate) add(points);
  else
    for (let i = 1; i < points.length; i++) {
      const cut = clipped(points[i - 1]!, points[i]!);
      if (cut) add(cut);
    }
  return out;
}

/** The part of a line that is in its tile. */
export function clipped(a: TilePoint, b: TilePoint): [TilePoint, TilePoint] | undefined {
  let [from, to] = [0, 1];
  for (const axis of ['x', 'y'] as const) {
    const way = b[axis] - a[axis];
    if (!way) {
      if (a[axis] < 0 || a[axis] >= EXTENT) return undefined;
      continue;
    }
    const ends = [-a[axis] / way, (EXTENT - a[axis]) / way];
    from = Math.max(from, Math.min(...ends));
    to = Math.min(to, Math.max(...ends));
  }
  if (to - from < 1e-6) return undefined;
  const on = (t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  return [on(from), on(to)];
}

/** Whether an edge is only where a tile was cut off: along its margin. */
const isCut = (a: TilePoint, b: TilePoint) =>
  (['x', 'y'] as const).some(
    (axis) => Math.abs(a[axis] - b[axis]) < 1 && (a[axis] < 0 || a[axis] > EXTENT),
  );

/** One roof of its pieces: its own outline where a tile has all of it, or the box round them all. */
export function roofOf(all: readonly Piece[]): Roof | undefined {
  const edges = all.flatMap(({ tile, points }) => {
    const scale = metersPerUnit(tile);
    return points.map((a, i) => {
      const b = points[(i + 1) % points.length]!;
      const [x, y] = [(b.x - a.x) * scale, (b.y - a.y) * scale];
      return { x, y, long: isCut(a, b) ? 0 : Math.hypot(x, y) };
    });
  });
  const longest = edges.reduce((most, edge) => (edge.long > most.long ? edge : most), edges[0]!);
  if (!longest || longest.long < 1) return undefined;
  const { kind, own, size: high } = all[0]!;
  let way: East = [longest.x / longest.long, longest.y / longest.long];
  const whole = all.find(({ points }) =>
    points.every((a, i) => !isCut(a, points[(i + 1) % points.length]!)),
  );
  const places = (whole ? [whole] : all).flatMap(({ tile, points }) =>
    points.map((p) => tileToLngLat(tile, p)),
  );
  const box = (plot: Plot) => {
    const spots = places.map((place) => plot.of(place));
    const [along, across] = [0, 1].map((i) => spots.map((spot) => spot[i]!)) as [number[], number[]]; // prettier-ignore
    return [Math.min(...along), Math.max(...along), Math.min(...across), Math.max(...across)] as const; // prettier-ignore
  };
  let [left, right, top, bottom] = box(new Plot(places[0]!, way));
  // Its long side is along it.
  if (bottom - top > right - left) {
    way = [-way[1], way[0]];
    [left, right, top, bottom] = box(new Plot(places[0]!, way));
  }
  const plot = new Plot(new Plot(places[0]!, way).at((left + right) / 2, (top + bottom) / 2), way);
  const half: East = [(right - left) / 2, (bottom - top) / 2];
  const corners: East[] = whole
    ? places.map((place) => plot.of(place))
    : [[-half[0], -half[1]], [half[0], -half[1]], [half[0], half[1]], [-half[0], half[1]]]; // prettier-ignore
  return { kind, own, high, plot, half, corners };
}

/** All there is in the tiles that have something. */
export function layoutOf(tiles: readonly { tile: TileId; raised: Float32Array }[]): Layout {
  const roofs = new Map<number, Piece[]>();
  const barriers: Barrier[] = [];
  for (const { tile, raised } of tiles) {
    const one = pieces(tile, raised);
    barriers.push(...one.barriers);
    for (const piece of one.roofs) roofs.set(piece.own, [...(roofs.get(piece.own) ?? []), piece]);
  }
  return {
    roofs: [...roofs.values()].flatMap((all) => roofOf(all) ?? []),
    barriers,
  };
}

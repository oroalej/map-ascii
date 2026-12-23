/**
 * Where the water of the tiles on screen ends, and what crosses it (wildlife/fishing-spots.ts): by the
 * mapped shapes themselves, which reach further than the screen does and are the same at every zoom.
 */
import { localMetricProjection, METERS_PER_DEGREE } from '@atlas/shared';
import { waterOf } from '../life/areas';
import { LifeLine, type LifeGeometry } from '../life/geometry';
import type { LifeTile } from '../life/simulate';
import { EXTENT, tileToLngLat } from '../raster/tile-space';
import type { LngLat } from './scene';

/** West, south, east, north. */
type Box = readonly [number, number, number, number];
/** A shape of water: its rings, each lng, lat, lng, lat and so on. */
type Water = { box: Box; rings: readonly Float64Array[] };
/** A tile's own square, its water, and each piece of a road, a path or a track that is over it. */
type Basin = {
  box: Box;
  waters: readonly Water[];
  bridges: readonly (readonly [LngLat, LngLat])[];
};

/** What crosses water on a bridge. */
const CROSSES: ReadonlySet<number> = new Set([
  LifeLine.roadMajor,
  LifeLine.roadMid,
  LifeLine.roadMinor,
  LifeLine.path,
  LifeLine.rail,
  LifeLine.siding,
]);
/** How close together the places are at which a line is looked at for water under it, m. */
const PIER = 6;
/** Two shapes of water that come this close to each other are one, m: a tile's edge runs between them. */
const SEAM = 0.6;

const boxOf = (points: readonly LngLat[]): Box => [
  Math.min(...points.map(([lng]) => lng)),
  Math.min(...points.map(([, lat]) => lat)),
  Math.max(...points.map(([lng]) => lng)),
  Math.max(...points.map(([, lat]) => lat)),
];
const holds = ([west, south, east, north]: Box, [lng, lat]: LngLat) =>
  lng >= west && lng <= east && lat >= south && lat <= north;

/** Whether a place is in the shape, and not on an island of it. */
function within({ box, rings }: Water, at: LngLat): boolean {
  if (!holds(box, at)) return false;
  const [x, y] = at;
  let inside = false;
  for (const ring of rings)
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const [ax, ay, bx, by] = [ring[i]!, ring[i + 1]!, ring[j]!, ring[j + 1]!];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    }
  return inside;
}

function basinFrom({ tile, life }: LifeTile): Basin {
  const at = (x: number, y: number): LngLat => tileToLngLat(tile, { x, y });
  const waters = waterOf(life).map((rings): Water => {
    const points = rings.map((ring) => ring.map(({ x, y }) => at(x, y)));
    return { box: boxOf(points.flat()), rings: points.map((r) => Float64Array.from(r.flat())) };
  });
  const bridges: (readonly [LngLat, LngLat])[] = [];
  const { coords, starts, kinds } = life;
  for (let line = 0; waters.length && line < kinds.length; line++) {
    if (!CROSSES.has(kinds[line]!)) continue;
    for (let i = starts[line]!; i + 1 < starts[line + 1]!; i++) {
      const [from, to] = [i, i + 1].map((k) => at(coords[k * 2]!, coords[k * 2 + 1]!)) as [
        LngLat,
        LngLat,
      ];
      const [west, south, east, north] = boxOf([from, to]);
      const near = waters.filter(
        ({ box }) => box[0] <= east && box[2] >= west && box[1] <= north && box[3] >= south,
      );
      if (!near.length) continue;
      const steps = Math.ceil(Math.hypot(...localMetricProjection([...from]).to(to)) / PIER);
      for (let k = 0; k <= steps; k++) {
        const share = k / Math.max(1, steps);
        const over: LngLat = [
          from[0] + (to[0] - from[0]) * share,
          from[1] + (to[1] - from[1]) * share,
        ];
        if (!near.some((water) => within(water, over))) continue;
        bridges.push([from, to]);
        break;
      }
    }
  }
  return { box: boxOf([at(0, 0), at(EXTENT, EXTENT)]), waters, bridges };
}
const basins = new WeakMap<LifeGeometry, Basin>();
function basinOf(tile: LifeTile): Basin {
  let basin = basins.get(tile.life);
  if (!basin) basins.set(tile.life, (basin = basinFrom(tile)));
  return basin;
}

export class Shore {
  private tiles: readonly LifeTile[] = [];
  private basins: readonly Basin[] = [];

  /** Whether they are others than the last ones. */
  update(tiles: readonly LifeTile[]): boolean {
    const old = this.tiles;
    this.tiles = tiles;
    if (tiles.length === old.length && tiles.every(({ life }, i) => life === old[i]!.life))
      return false;
    this.basins = tiles.map(basinOf);
    return true;
  }
  /** Whether a place is in one of the tiles: beyond them there may be water nobody knows of. */
  knows(at: LngLat): boolean {
    return this.basins.some(({ box }) => holds(box, at));
  }
  wet(at: LngLat): boolean {
    return this.basins.some(({ waters }) => waters.some((water) => within(water, at)));
  }
  /**
   * How far the water reaches on a line through a place, m, behind it (less than 0) and ahead, but no
   * more than `far` m: undefined on land. `way` is a step of one meter east and north.
   */
  reach(
    [lng, lat]: LngLat,
    [x, y]: readonly [number, number],
    far: number,
  ): [number, number] | undefined {
    const [perLng, perLat] = [
      METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180),
      METERS_PER_DEGREE,
    ];
    const spans: [number, number][] = [];
    for (const { waters } of this.basins)
      for (const { box, rings } of waters) {
        const [west, south, east, north] = box;
        if ((west - lng) * perLng > far || (lng - east) * perLng > far) continue;
        if ((south - lat) * perLat > far || (lat - north) * perLat > far) continue;
        const cuts: number[] = [];
        for (const ring of rings) {
          let [u0, v0] = [0, 0];
          // From its last point round to the last one again.
          for (let i = -2; i < ring.length; i += 2) {
            const k = i < 0 ? ring.length - 2 : i;
            const [dx, dy] = [(ring[k]! - lng) * perLng, (ring[k + 1]! - lat) * perLat];
            const [u, v] = [dx * x + dy * y, dy * x - dx * y];
            if (i >= 0 && v > 0 !== v0 > 0) cuts.push(u0 + ((u - u0) * v0) / (v0 - v));
            [u0, v0] = [u, v];
          }
        }
        cuts.sort((a, b) => a - b);
        for (let i = 0; i + 1 < cuts.length; i += 2) spans.push([cuts[i]!, cuts[i + 1]!]);
      }
    spans.sort((a, b) => a[0] - b[0]);
    let whole: [number, number] | undefined;
    for (const [from, to] of spans) {
      if (whole && from <= whole[1] + SEAM) whole[1] = Math.max(whole[1], to);
      else if (from > 0) break;
      else whole = [from, to];
    }
    return whole && whole[1] >= 0 ? [Math.max(-far, whole[0]), Math.min(far, whole[1])] : undefined;
  }
  /** Whether something goes over the water within so many m of a place. */
  bridged(at: LngLat, far: number): boolean {
    const { to } = localMetricProjection([...at]);
    const near = far / METERS_PER_DEGREE;
    return this.basins.some(({ bridges }) =>
      bridges.some(([from, end]) => {
        if (Math.min(from[1], end[1]) > at[1] + near || Math.max(from[1], end[1]) < at[1] - near)
          return false;
        const [ax, ay] = to([...from]),
          [bx, by] = to([...end]);
        const [dx, dy] = [bx - ax, by - ay];
        const long = dx * dx + dy * dy;
        const along = long && Math.min(1, Math.max(0, -(ax * dx + ay * dy) / long));
        return Math.hypot(ax + dx * along, ay + dy * along) < far;
      }),
    );
  }
}

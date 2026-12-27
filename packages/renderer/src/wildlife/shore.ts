/**
 * Where the water of the tiles on screen ends, and what crosses it (wildlife/fishing-spots.ts): by the
 * mapped shapes themselves, which reach further than the screen does and are the same at every zoom,
 * less the bed that a low river leaves dry (life/river-level.ts). What a high one covers beside it
 * doesn't count: nobody lies down on a lawn, or throws a net on it.
 */
import { localMetricProjection, METERS_PER_DEGREE } from '@atlas/shared';
import { flatAreasOf } from '../life/areas';
import { LifeLine, type LifeGeometry } from '../life/geometry';
import { isBed, isFlooded, bankKind } from '../life/river-level';
import type { LifeTile } from '../life/simulate';
import { EXTENT, lngLatToTile, tileToLngLat } from '../raster/tile-space';
import type { LngLat } from './scene';

/** West, south, east, north. */
type Box = readonly [number, number, number, number];
/** A shape of water: its rings, each lng, lat, lng, lat and so on. */
type Water = { box: Box; rings: readonly Float64Array[] };
/** A piece of a road, a path or a track that is over water. */
type Bridge = readonly [LngLat, LngLat];
/** A tile's own square and its water; what crosses that is only looked for when somebody asks. */
type Basin = {
  box: Box;
  waters: readonly Water[];
  /** What is round each of those, and round each river's line: some have nothing but that. */
  round: readonly Box[];
  bridges: readonly Bridge[] | undefined;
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
/** The lines that a river has, too. */
const LINES: ReadonlySet<number> = new Set([LifeLine.river, LifeLine.canal]);
/** How far over its mapped banks a high river may stand, degrees: some 30 m. */
const SPILLS = 0.0003;
/** Two shapes of water that come this close to each other are one, m: a tile's edge runs between them. */
const SEAM = 0.6;
/** How closely a low river's edge is looked for, m, and how often what is left of that is halved. */
const FEELS = { step: 1, halves: 4 } as const;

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
      const ay = ring[i + 1]!,
        by = ring[j + 1]!;
      if (ay > y === by > y) continue;
      const ax = ring[i]!;
      if (x < ((ring[j]! - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    }
  return inside;
}

function basinFrom({ tile, life }: LifeTile): Basin {
  const { wet, rings } = flatAreasOf(life);
  const { coords, rings: starts, polys } = rings;
  const pointsOf = (ring: number) =>
    Array.from({ length: starts[ring + 1]! - starts[ring]! }, (_, i) => {
      const at = 2 * (starts[ring]! + i);
      return tileToLngLat(tile, { x: coords[at]!, y: coords[at + 1]! });
    });
  const waters = wet.flatMap((isWater, area): Water[] => {
    if (!isWater) return [];
    const points = Array.from({ length: polys[area + 1]! - polys[area]! }, (_, i) =>
      pointsOf(polys[area]! + i),
    );
    return [{ box: boxOf(points.flat()), rings: points.map((r) => Float64Array.from(r.flat())) }];
  });
  const corners = [0, EXTENT].map((at) => tileToLngLat(tile, { x: at, y: at }));
  const round = waters.map((water) => water.box);
  const { coords: points, starts: ends, kinds } = life;
  kinds.forEach((kind, line) => {
    if (!LINES.has(kind)) return;
    const [from, to] = [ends[line]!, ends[line + 1]!];
    round.push(
      boxOf(
        Array.from({ length: to - from }, (_, i) =>
          tileToLngLat(tile, { x: points[2 * (from + i)]!, y: points[2 * (from + i) + 1]! }),
        ),
      ),
    );
  });
  return { box: boxOf(corners), waters, round, bridges: undefined };
}

/** Whether a piece of a line is over the water, all or some of it. */
function over(water: Water, from: LngLat, to: LngLat): boolean {
  const [x, y] = from;
  const [west, south, east, north] = water.box;
  if ((x < west && to[0] < west) || (x > east && to[0] > east)) return false;
  if ((y < south && to[1] < south) || (y > north && to[1] > north)) return false;
  if (within(water, from)) return true;
  // Or it crosses a bank further on.
  const dx = to[0] - x,
    dy = to[1] - y;
  for (const ring of water.rings) {
    let ax = ring[ring.length - 2]! - x,
      ay = ring[ring.length - 1]! - y;
    for (let i = 0; i < ring.length; i += 2) {
      const bx = ring[i]! - x,
        by = ring[i + 1]! - y;
      // The bank's ends are on either side of the piece, and the piece's on either side of the bank.
      if (ax * dy - ay * dx > 0 !== bx * dy - by * dx > 0) {
        const ex = bx - ax,
          ey = by - ay;
        if (ay * ex - ax * ey > 0 !== (ay - dy) * ex - (ax - dx) * ey > 0) return true;
      }
      ax = bx;
      ay = by;
    }
  }
  return false;
}

/** Every piece of a road, a path or a track that is over the water of its tile. */
function bridgesOf({ tile, life }: LifeTile, waters: readonly Water[]): Bridge[] {
  const bridges: Bridge[] = [];
  if (!waters.length) return bridges;
  const { coords, starts, kinds } = life;
  for (let line = 0; line < kinds.length; line++) {
    if (!CROSSES.has(kinds[line]!)) continue;
    let from: LngLat | undefined;
    for (let i = starts[line]!; i < starts[line + 1]!; i++) {
      const to = tileToLngLat(tile, { x: coords[i * 2]!, y: coords[i * 2 + 1]! });
      for (const water of waters)
        if (from && over(water, from, to)) {
          bridges.push([from, to]);
          break;
        }
      from = to;
    }
  }
  return bridges;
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
  private river = 0;

  /** Whether they are others than the last ones, or how high the rivers stand (`WildScene.river`). */
  update(tiles: readonly LifeTile[], river = 0): boolean {
    const [old, last] = [this.tiles, this.river];
    this.tiles = tiles;
    this.river = river;
    if (
      river === last &&
      tiles.length === old.length &&
      tiles.every(({ life }, i) => life === old[i]!.life)
    )
      return false;
    this.basins = tiles.map(basinOf);
    return true;
  }
  /** The box round all the water that may be in these bounds, if there is any. */
  around([west, south, east, north]: Box): Box | undefined {
    let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const { round } of this.basins)
      for (const [x0, y0, x1, y1] of round) {
        if (x0 - SPILLS > east || x1 + SPILLS < west || y0 - SPILLS > north || y1 + SPILLS < south)
          continue;
        w = Math.min(w, x0);
        s = Math.min(s, y0);
        e = Math.max(e, x1);
        n = Math.max(n, y1);
      }
    if (w > e) return undefined;
    return [
      Math.max(west, w - SPILLS),
      Math.max(south, s - SPILLS),
      Math.min(east, e + SPILLS),
      Math.min(north, n + SPILLS),
    ];
  }
  /** Whether a place is in one of the tiles: beyond them there may be water nobody knows of. */
  knows(at: LngLat): boolean {
    return this.basins.some(({ box }) => holds(box, at));
  }
  wet(at: LngLat): boolean {
    return (
      this.basins.some(({ waters }) => waters.some((water) => within(water, at))) && !this.bare(at)
    );
  }
  /** Whether a place in the river's bed is dry, for it is low. */
  bare(at: LngLat): boolean {
    return this.river < 0 && this.banks(at, isBed);
  }
  /** Whether a place beside the river is under water, for it is high. */
  floods(at: LngLat): boolean {
    return this.river > 0 && this.banks(at, isFlooded);
  }
  /** What the bank by a place is made of, by the tile that the place is in alone. */
  bankAt([lng, lat]: LngLat): number | undefined {
    for (const { tile, life } of this.tiles) {
      const { x, y } = lngLatToTile(tile, lng, lat);
      if (x >= 0 && x < EXTENT && y >= 0 && y < EXTENT) return bankKind(life.banks, x, y);
    }
    return undefined;
  }
  /** What a tile's banks do may reach into the next one. */
  private banks([lng, lat]: LngLat, are: typeof isBed): boolean {
    return this.tiles.some(({ tile, life: { banks } }) => {
      if (!banks) return false;
      const { x, y } = lngLatToTile(tile, lng, lat);
      return are(banks, x, y, this.river);
    });
  }
  /**
   * How far the water reaches on a line through a place, m, behind it (less than 0) and ahead, but no
   * more than `far` m: undefined on land. `way` is a step of one meter east and north.
   */
  reach(at: LngLat, way: readonly [number, number], far: number): [number, number] | undefined {
    const whole = this.mapped(at, way, far);
    if (!whole || this.river >= 0) return whole;
    if (this.bare(at)) return undefined;
    const { from } = localMetricProjection([...at]);
    const bare = (off: number) => this.bare(from([way[0] * off, way[1] * off]));
    return whole.map((end) => {
      const [most, sense] = [Math.abs(end), Math.sign(end)];
      let [wet, next] = [0, 0];
      do {
        wet = next;
        if (wet >= most) return end;
        next = Math.min(most, wet + FEELS.step);
      } while (!bare(sense * next));
      for (let i = 0; i < FEELS.halves; i++) {
        const middle = (wet + next) / 2;
        if (bare(sense * middle)) next = middle;
        else wet = middle;
      }
      return sense * wet;
    }) as [number, number];
  }
  /** The same of a river that is up to its banks. */
  private mapped(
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
          // No pair and no array for a point here: a zoom looks at some hundred thousand of them.
          let u0 = 0,
            v0 = 0;
          // From its last point round to the last one again.
          for (let i = -2; i < ring.length; i += 2) {
            const k = i < 0 ? ring.length - 2 : i;
            const dx = (ring[k]! - lng) * perLng,
              dy = (ring[k + 1]! - lat) * perLat;
            const u = dx * x + dy * y,
              v = dy * x - dx * y;
            if (i >= 0 && v > 0 !== v0 > 0) cuts.push(u0 + ((u - u0) * v0) / (v0 - v));
            u0 = u;
            v0 = v;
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
    return this.basins.some((basin, i) =>
      (basin.bridges ??= bridgesOf(this.tiles[i]!, basin.waters)).some(([from, end]) => {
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

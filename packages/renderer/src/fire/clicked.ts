/**
 * What a click sets on fire (atlas/tools.ts): the building there, of any size. Of a large one only the
 * part round the click burns, by its nearest wall, as nobody puts out the middle of a warehouse.
 */
import { localMetricProjection } from '@atlas/shared';
import type { Meters } from '../life/sky';
import type { LifeTile } from '../life/simulate';
import type { FeatureInfo } from '../raster/geometry';
import {
  EXTENT,
  insidePolygon,
  lngLatToTile,
  metersPerUnit,
  tileToLngLat,
  type TilePoint,
} from '../raster/tile-space';
import type { House, LngLat } from './blaze';

export const CLICKED = {
  /** The largest that burns as a whole, m²; of the others a part so far to each side, m, whose middle is so near to a wall. */
  whole: 420,
  half: 9,
  deep: 6,
  /** Nothing smaller has a roof to burn, m². */
  least: 6,
  /** Its walls are at least so high, m: some have a height that nobody has measured. */
  high: 2.5,
} as const;
/** No joke is to be had where people pray, learn or are ill, nor with what is left of the old city. */
const SPARED: ReadonlySet<string> = new Set([
  'building_religious',
  'building_school',
  'building_hospital',
]);
const SPARED_KINDS =
  /hospital|clinic|school|kindergarten|college|university|church|chapel|cathedral|mosque|temple|worship|cemetery|grave|tomb|mausoleum/;

export const burnable = ({ class: className, kind, heritage }: FeatureInfo) =>
  !SPARED.has(className) && !heritage && !(kind && SPARED_KINDS.test(kind));

type Tiles = readonly { tile: LifeTile['tile']; life: Pick<LifeTile['life'], 'roofs'> }[];
type Edge = { from: TilePoint; to: TilePoint };

/** How far a place is from a wall, and where on it that is. */
function toEdge({ from, to }: Edge, { x, y }: TilePoint) {
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const along = ((x - from.x) * dx + (y - from.y) * dy) / (dx * dx + dy * dy || 1);
  const share = Math.min(1, Math.max(0, along));
  const at = { x: from.x + dx * share, y: from.y + dy * share };
  return { at, far: Math.hypot(at.x - x, at.y - y) };
}
const edgesOf = (ring: readonly TilePoint[]): Edge[] =>
  ring.map((from, i) => ({ from, to: ring[(i + 1) % ring.length]! }));
/** The wall that is nearest to a place, but for those a tile's edge has cut. */
function nearestWall(ring: readonly TilePoint[], at: TilePoint) {
  let best: ReturnType<typeof toEdge> | undefined;
  for (const edge of edgesOf(ring)) {
    if (atEdge(edge)) continue;
    const near = toEdge(edge, at);
    if (near.far < (best?.far ?? Infinity)) best = near;
  }
  return best;
}
/** Whether that is where a tile ends, and no wall. */
const atEdge = ({ from, to }: Edge) =>
  (['x', 'y'] as const).some(
    (axis) => (from[axis] <= 0 && to[axis] <= 0) || (from[axis] >= EXTENT && to[axis] >= EXTENT),
  );

/** What of an outline lies within `half` of a place, to each side. */
function clipped(ring: readonly TilePoint[], middle: TilePoint, half: number): TilePoint[] {
  let left = [...ring];
  for (const axis of ['x', 'y'] as const)
    for (const side of [-1, 1]) {
      const edge = middle[axis] + side * half;
      const inside = (p: TilePoint) => (edge - p[axis]) * side >= 0;
      left = edgesOf(left).flatMap(({ from, to }) => {
        const kept = inside(from) ? [from] : [];
        if (inside(from) === inside(to)) return kept;
        const share = (edge - from[axis]) / (to[axis] - from[axis]);
        const cut = { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
        return [...kept, { ...cut, [axis]: edge }];
      });
    }
  return left;
}

/** The building at a place, or if none is there the nearest within `reach` m; undefined where there is none that may burn. */
export function clickedHouse(
  tiles: Tiles,
  at: LngLat,
  reach: number,
  featureById: (id: string) => FeatureInfo | null | undefined,
): { house: House; seat: Meters } | undefined {
  let best: { id: string; high: number; ring: TilePoint[]; tile: LifeTile['tile']; far: number } | undefined; // prettier-ignore
  for (const { tile, life } of tiles) {
    const place = lngLatToTile(tile, ...at);
    const far = reach / metersPerUnit(tile);
    const beside = (v: number) => v < -far || v > EXTENT + far;
    const { roofs } = life;
    if (!roofs || beside(place.x) || beside(place.y)) continue;
    roofs.items.forEach(({ id, height = 0 }, i) => {
      const rings: TilePoint[][] = [];
      let [west, north, east, south] = [Infinity, Infinity, -Infinity, -Infinity];
      for (let r = roofs.polygonStarts[i]!; r < roofs.polygonStarts[i + 1]!; r++) {
        const ring: TilePoint[] = [];
        for (let p = roofs.ringStarts[r]!; p < roofs.ringStarts[r + 1]!; p++) {
          const [x, y] = [roofs.coords[2 * p]!, roofs.coords[2 * p + 1]!];
          [west, east] = [Math.min(west, x), Math.max(east, x)];
          [north, south] = [Math.min(north, y), Math.max(south, y)];
          ring.push({ x, y });
        }
        rings.push(ring);
        // Most are nowhere near.
        if (place.x < west - far || place.x > east + far || place.y < north - far || place.y > south + far) return; // prettier-ignore
      }
      const outer = rings[0];
      if (!outer || outer.length < 3) return;
      const off = insidePolygon(rings, place)
        ? 0
        : Math.min(
            ...rings.flatMap((ring) => edgesOf(ring).map((edge) => toEdge(edge, place).far)),
          );
      const meters = off * metersPerUnit(tile);
      if (meters > reach || meters >= (best?.far ?? Infinity)) return;
      best = { id, high: height, ring: outer, tile, far: meters };
    });
  }
  const known = best && featureById(best.id);
  if (!best || (known && !burnable(known))) return undefined;
  return sectionOf(best, at);
}

function sectionOf(
  { id, high, ring, tile }: { id: string; high: number; ring: TilePoint[]; tile: LifeTile['tile'] },
  at: LngLat,
): { house: House; seat: Meters } | undefined {
  const unit = metersPerUnit(tile);
  const place = lngLatToTile(tile, ...at);
  const areaOf = (of: readonly TilePoint[]) =>
    Math.abs(edgesOf(of).reduce((sum, { from, to }) => sum + from.x * to.y - to.x * from.y, 0) / 2) * unit ** 2; // prettier-ignore
  let part: readonly TilePoint[] = ring;
  let middle = place;
  const large = areaOf(ring) > CLICKED.whole;
  if (large) {
    const wall = nearestWall(ring, place);
    const deep = CLICKED.deep / unit;
    if (wall && wall.far > deep) {
      const share = 1 - deep / wall.far;
      middle = {
        x: place.x + (wall.at.x - place.x) * share,
        y: place.y + (wall.at.y - place.y) * share,
      };
    }
    part = clipped(ring, middle, CLICKED.half / unit);
  }
  // Two corners in one place are one.
  part = part.filter((p, i) => {
    const next = part[(i + 1) % part.length]!;
    return Math.hypot(next.x - p.x, next.y - p.y) * unit > 0.05;
  });
  const area = areaOf(part);
  if (part.length < 3 || area < CLICKED.least) return undefined;
  const bounds = (axis: 'x' | 'y') => {
    const all = part.map((p) => p[axis]);
    return (Math.min(...all) + Math.max(...all)) / 2;
  };
  const heart = { x: bounds('x'), y: bounds('y') };
  const half = CLICKED.half / unit - 1e-3;
  const onBox = ({ from, to }: Edge) =>
    large &&
    (['x', 'y'] as const).some((axis) =>
      [-1, 1].some((side) => [from, to].every((p) => (p[axis] - middle[axis]) * side >= half)),
    );
  const inner = new Set(
    edgesOf(part).flatMap((edge, i) => (onBox(edge) || atEdge(edge) ? [i] : [])),
  );
  const off = ({ x, y }: TilePoint): Meters => [(x - heart.x) * unit, (y - heart.y) * unit];
  return {
    house: {
      // Another part of the same one may burn as well.
      id: large ? `${id}@${Math.round(middle.x)},${Math.round(middle.y)}` : id,
      at: tileToLngLat(tile, heart),
      ring: part.map(off),
      area,
      high: Math.max(CLICKED.high, high),
      ...(inner.size && { inner }),
    },
    seat: off(large ? middle : insidePolygon([ring], place) ? place : heart),
  };
}

/** Whether a place is on a house, or as near to it as that. */
export function onHouse({ at, ring }: House, place: LngLat, reach = 0): boolean {
  const [east, north] = localMetricProjection(at).to(place);
  const [spot, outline] = [{ x: east, y: -north }, ring.map(([x, y]) => ({ x, y }))];
  return insidePolygon([outline], spot) || edgesOf(outline).some((edge) => toEdge(edge, spot).far <= reach); // prettier-ignore
}

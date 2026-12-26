/**
 * What a tile knows of the land by the water where carabaos bathe (wildlife/wallow-sites.ts): what is
 * built or paved there, and what is farmland. Unlike the ground on screen it reaches beyond the view,
 * so nobody comes or goes as the map is moved.
 */
import { flatAreasOf } from '../life/areas';
import type { FlatPolygons } from '../life/flat-polygons';
import { LifeLine, PLACE_CODES, PLACE_STRIDE } from '../life/geometry';
import type { LifeTile } from '../life/simulate';
import { EXTENT, lngLatToTile, metersPerUnit, tileToLngLat } from '../raster/tile-space';
import type { LngLat } from './scene';

/** What nobody lies down beside. */
const BUILT: ReadonlySet<string> = new Set([
  'blocked',
  'parking',
  'vehicle-blocked',
  'carriageway',
  'crossing',
  'peddler-exclusion',
]);
/** Trees, one by one or in woods. */
const TREES = 'parking-exclusion';
/** Lines that are no carriageway, with nothing around them: a footpath and the rails. */
const LINES: ReadonlySet<number> = new Set([LifeLine.path, LifeLine.rail, LifeLine.siding]);
const FARM = PLACE_CODES.indexOf('farm');
/** Two middles so close to each other are of the same field, tile units. */
const SAME = 2;

/** How far a place has to be from what is built or paved, from a field, and from the trees, m. */
export type Room = { built: number; field: number; trees: number };
type Box = readonly [west: number, north: number, east: number, south: number];
type Shape = { id: number; box: Box };
/** What a tile's land is, in its own units: shapes with their boxes, and what each is. */
type Land = {
  meters: number;
  rings: FlatPolygons;
  shapes: readonly (Shape & { is: keyof Room })[];
  waters: readonly Shape[];
  /** The middle of each field, and how large a round is as large as it is. */
  farms: readonly (readonly [x: number, y: number, radius: number])[];
};

/** The middle of a ring, by its area (raster/geometry.ts puts a field's place there). */
function middleOf({ coords, rings }: FlatPolygons, ring: number): readonly [number, number] {
  let [area, x, y] = [0, 0, 0];
  const [from, end] = [rings[ring]!, rings[ring + 1]!];
  for (let i = from, j = end - 1; i < end; j = i++) {
    const [ax, ay, bx, by] = [
      coords[j * 2]!,
      coords[j * 2 + 1]!,
      coords[i * 2]!,
      coords[i * 2 + 1]!,
    ];
    const cross = ax * by - bx * ay;
    area += cross;
    x += (ax + bx) * cross;
    y += (ay + by) * cross;
  }
  return area ? [x / (3 * area), y / (3 * area)] : [coords[from * 2]!, coords[from * 2 + 1]!];
}

function landFrom({ tile, life }: LifeTile): Land {
  const { kinds, wet, rings } = flatAreasOf(life);
  const { coords, rings: starts, polys } = rings;
  const { places, fields } = life;
  const farms: [number, number, number][] = [];
  for (let i = 0; i < places.length; i += PLACE_STRIDE)
    if (places[i + 2] === FARM) farms.push([places[i]!, places[i + 1]!, places[i + 3]!]);
  // A field in several pieces has one place, but each of its pieces starts where that of the area does.
  const corners = new Set<string>();
  fields?.items.forEach(({ kind }, i) => {
    const at = fields.ringStarts[fields.polygonStarts[i]!]! * 2;
    if (kind === 'farmland') corners.add(`${fields.coords[at]}/${fields.coords[at + 1]}`);
  });
  const shapes: (Shape & { is: keyof Room })[] = [];
  const waters: Shape[] = [];
  kinds.forEach((kind, id) => {
    const trees = kind === TREES || kind === 'grove';
    if (!wet[id] && !trees && kind !== 'field' && !BUILT.has(kind)) return;
    const ring = polys[id]!;
    let [west, north, east, south] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = starts[ring]! * 2, end = starts[ring + 1]! * 2; i < end; i += 2) {
      const x = coords[i]!;
      const y = coords[i + 1]!;
      if (x < west) west = x;
      if (y < north) north = y;
      if (x > east) east = x;
      if (y > south) south = y;
    }
    const box: Box = [west, north, east, south];
    let farm = kind === 'field';
    if (!wet[id] && kind === 'peddler-exclusion') {
      const at = starts[ring]! * 2;
      farm = corners.has(`${coords[at]}/${coords[at + 1]}`);
      if (!farm && farms.length) {
        const [x, y] = middleOf(rings, ring);
        farm = farms.some(([u, v]) => Math.hypot(u - x, v - y) < SAME);
      }
    }
    if (wet[id]) waters.push({ id, box });
    else shapes.push({ id, box, is: farm ? 'field' : trees ? 'trees' : 'built' });
  });
  return { meters: metersPerUnit(tile), rings, shapes, waters, farms };
}

/** How far along the line between two others the closest place to one is, 0-1; and how far off. */
function nearest(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const [dx, dy] = [bx - ax, by - ay];
  const long = dx * dx + dy * dy;
  return long && Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / long));
}
function off(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const along = nearest(x, y, ax, ay, bx, by);
  return Math.hypot(ax + (bx - ax) * along - x, ay + (by - ay) * along - y);
}
const reached = ([west, north, east, south]: Box, x: number, y: number, far: number) =>
  x >= west - far && y >= north - far && x <= east + far && y <= south + far;
/** Whether a shape comes within `far` of a place, or lies under it. */
function reaches(
  { coords, rings, polys }: FlatPolygons,
  id: number,
  x: number,
  y: number,
  far: number,
): boolean {
  let inside = false;
  for (let ring = polys[id]!; ring < polys[id + 1]!; ring++) {
    const end = rings[ring + 1]!;
    for (let i = rings[ring]!, j = end - 1; i < end; j = i++) {
      const [ax, ay, bx, by] = [
        coords[i * 2]!,
        coords[i * 2 + 1]!,
        coords[j * 2]!,
        coords[j * 2 + 1]!,
      ];
      if (off(x, y, ax, ay, bx, by) < far) return true;
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    }
  }
  return inside;
}

export class BankLand {
  private readonly land: Land;
  /** It takes some ms where there are thousands of houses. */
  constructor(private readonly tile: LifeTile) {
    this.land = landFrom(tile);
  }
  /** Whether a place has that much room. With none asked for, a field or a tree may be right there. */
  open(at: LngLat, room: Room): boolean {
    const { shapes, rings, meters } = this.land;
    const { x, y } = lngLatToTile(this.tile.tile, ...at);
    return !shapes.some(({ id, box, is }) => {
      const far = room[is] / meters;
      return far > 0 && reached(box, x, y, far) && reaches(rings, id, x, y, far);
    });
  }
  /**
   * The closest place within so many m where water ends, if there is any. The cut that every shape has
   * just beyond the edge of the tile is no such place.
   */
  bank(at: LngLat, far: number): LngLat | undefined {
    const { meters, waters, rings } = this.land;
    const { coords, rings: starts, polys } = rings;
    const { x, y } = lngLatToTile(this.tile.tile, ...at);
    let near = far;
    let place: { x: number; y: number } | undefined;
    for (const { id, box } of waters) {
      if (!reached(box, x, y, near / meters)) continue;
      for (let ring = polys[id]!; ring < polys[id + 1]!; ring++) {
        const end = starts[ring + 1]!;
        for (let i = starts[ring]!, j = end - 1; i < end; j = i++) {
          const [ax, ay] = [coords[i * 2]!, coords[i * 2 + 1]!];
          const [bx, by] = [coords[j * 2]!, coords[j * 2 + 1]!];
          const along = nearest(x, y, ax, ay, bx, by);
          const [u, v] = [ax + (bx - ax) * along, ay + (by - ay) * along];
          const away = Math.hypot(u - x, v - y) * meters;
          if (away >= near || u < 0 || v < 0 || u > EXTENT || v > EXTENT) continue;
          near = away;
          place = { x: u, y: v };
        }
      }
    }
    return place && tileToLngLat(this.tile.tile, place);
  }
  /** Whether a footpath or the rails go by within so many m of a place. */
  passed(at: LngLat, far: number): boolean {
    const { coords, starts, kinds } = this.tile.life;
    const { x, y } = lngLatToTile(this.tile.tile, ...at);
    const near = far / this.land.meters;
    for (let line = 0; line < kinds.length; line++) {
      if (!LINES.has(kinds[line]!)) continue;
      for (let i = starts[line]!; i + 1 < starts[line + 1]!; i++)
        if (
          off(x, y, coords[i * 2]!, coords[i * 2 + 1]!, coords[i * 2 + 2]!, coords[i * 2 + 3]!) <
          near
        )
          return true;
    }
    return false;
  }
  /** Whether there is a field within about so many m of a place. */
  farmed(at: LngLat, far: number): boolean {
    const { farms, meters } = this.land;
    const { x, y } = lngLatToTile(this.tile.tile, ...at);
    return farms.some(([u, v, radius]) => (Math.hypot(u - x, v - y) - radius) * meters < far);
  }
}

const lands = new WeakMap<LifeTile['life'], BankLand>();
/** What a tile's land is, worked out once for all who ask. Whoever may wait asks whether it is `known`. */
export function landOf(tile: LifeTile): BankLand {
  let land = lands.get(tile.life);
  if (!land) lands.set(tile.life, (land = new BankLand(tile)));
  return land;
}
export const landKnown = ({ life }: LifeTile) => lands.has(life);

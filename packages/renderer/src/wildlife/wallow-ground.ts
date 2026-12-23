/**
 * What the tiles know of the land by the water where carabaos bathe (wildlife/wallow-sites.ts): what
 * is built or paved there, and what is farmland. Unlike the ground on screen it reaches beyond the
 * view, so nobody comes or goes as the map is moved.
 */
import { flatAreasOf } from '../life/areas';
import type { FlatPolygons } from '../life/flat-polygons';
import { LifeLine, PLACE_CODES, PLACE_STRIDE, type LifeGeometry } from '../life/geometry';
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
    if (!wet[id] && kind !== TREES && !BUILT.has(kind)) return;
    const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
    const ring = polys[id]!;
    for (let i = starts[ring]!; i < starts[ring + 1]!; i++) {
      const [x, y] = [coords[i * 2]!, coords[i * 2 + 1]!];
      if (x < box[0]) box[0] = x;
      if (y < box[1]) box[1] = y;
      if (x > box[2]) box[2] = x;
      if (y > box[3]) box[3] = y;
    }
    let farm = false;
    if (!wet[id] && kind === 'peddler-exclusion') {
      const at = starts[ring]! * 2;
      farm = corners.has(`${coords[at]}/${coords[at + 1]}`);
      if (!farm && farms.length) {
        const [x, y] = middleOf(rings, ring);
        farm = farms.some(([u, v]) => Math.hypot(u - x, v - y) < SAME);
      }
    }
    if (wet[id]) waters.push({ id, box });
    else shapes.push({ id, box, is: farm ? 'field' : kind === TREES ? 'trees' : 'built' });
  });
  return { meters: metersPerUnit(tile), rings, shapes, waters, farms };
}
const lands = new WeakMap<LifeGeometry, Land>();
function landOf(tile: LifeTile): Land {
  let land = lands.get(tile.life);
  if (!land) lands.set(tile.life, (land = landFrom(tile)));
  return land;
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
  private tiles: readonly LifeTile[] = [];

  update(tiles: readonly LifeTile[]) {
    this.tiles = tiles;
  }
  /** The tile a place is in, and where in it that is. */
  private find(at: LngLat) {
    for (const tile of this.tiles) {
      const { x, y } = lngLatToTile(tile.tile, ...at);
      if (x >= 0 && y >= 0 && x < EXTENT && y < EXTENT) return { tile, x, y, land: landOf(tile) };
    }
    return undefined;
  }
  /** Whether a place has that much room. With none asked for, a field or a tree may be right there. */
  open(at: LngLat, room: Room): boolean {
    const found = this.find(at);
    if (!found) return false;
    const { x, y, land } = found;
    return !land.shapes.some(({ id, box, is }) => {
      const far = room[is] / land.meters;
      return far > 0 && reached(box, x, y, far) && reaches(land.rings, id, x, y, far);
    });
  }
  /**
   * The closest place within so many m where water ends, if there is any. The cut that every shape has
   * just beyond the edge of its tile is no such place, nor is one between two waters.
   */
  bank(at: LngLat, far: number): LngLat | undefined {
    let near = far;
    let place: LngLat | undefined;
    for (const tile of this.tiles) {
      const { x, y } = lngLatToTile(tile.tile, ...at);
      const reach = far / metersPerUnit(tile.tile);
      if (!reached([0, 0, EXTENT, EXTENT], x, y, reach)) continue;
      const { meters, waters, rings } = landOf(tile);
      const { coords, rings: starts, polys } = rings;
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
            place = tileToLngLat(tile.tile, { x: u, y: v });
          }
        }
      }
    }
    return place;
  }
  /** Whether a footpath or the rails go by within so many m of a place. */
  passed(at: LngLat, far: number): boolean {
    const found = this.find(at);
    if (!found) return false;
    const { x, y, land, tile } = found;
    const { coords, starts, kinds } = tile.life;
    const near = far / land.meters;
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
    const found = this.find(at);
    if (!found) return false;
    const { x, y, land } = found;
    return land.farms.some(
      ([u, v, radius]) => (Math.hypot(u - x, v - y) - radius) * land.meters < far,
    );
  }
}

/** What stands on the ground about a tile's parking lots, and where the doors are. */
import { EXTENT, signedArea } from '../../raster/tile-space';
import { LifeLine, type LifeGeometry } from '../geometry';
import {
  bodiesOverlap,
  boundsOf,
  PolygonIndex,
  segmentBody,
  type Body,
  type Point,
  type Polygon,
} from '../occupancy';
import { stripRing, transformPolygon } from '../terrain';
import { overlaps, type Box } from './plan-lanes';

/** Doors of what a lot belongs to: m, and m² of its ground. */
const DOOR = {
  reach: 60,
  /** A shed is nobody's reason to park, */
  least: 60,
  /** nor is a kiosk before a mall. */
  mall: 600,
  /** A place to stand: off the wall, and every so far along it. */
  off: 0.6,
  every: 0.75,
  /** A large building draws from this much farther than a hut beside the lot, at most. */
  draw: 25,
} as const;
/** Half the width of the walks and the walls that a bay keeps clear of, m. */
const STRIP = { walk: 0.5, wall: 0.15 } as const;

type Building = { polygon: Polygon; bounds: Box; area: number };
/** In m of the tile. */
export type Ground = {
  /** How long the tile's sides are. */
  size: number;
  /** What no car may stand on. */
  shut: PolygonIndex;
  /** The buildings and the waters among it. */
  solid: PolygonIndex;
  buildings: Building[];
};

/** The ground within `reach` m of the lots, given by their bounds in tile units. */
export function groundAbout(
  geo: LifeGeometry,
  perMeter: number,
  lots: readonly Box[],
  reach: number,
): Ground {
  const shut = new PolygonIndex(),
    solid = new PolygonIndex();
  const buildings: Building[] = [];
  const about = (box: Box, m: number) => lots.some((lot) => overlaps(lot, box, m * perMeter));
  for (const { kind, rings, water, seating } of geo.areas ?? []) {
    if (
      kind === 'parking' ||
      kind === 'carriageway' ||
      kind === 'peddler-exclusion' ||
      kind === 'field'
    )
      continue;
    const outer = rings[0];
    if (!outer || outer.length < 3) continue;
    if (!about(boundsOf(outer), kind === 'blocked' ? DOOR.reach : reach)) continue;
    const polygon = transformPolygon(rings, 0, 0, 1 / perMeter);
    shut.add(polygon);
    if (kind !== 'blocked') continue;
    solid.add(polygon);
    const area = Math.abs(signedArea(polygon[0]!)) / 2;
    if (!water && !seating && area >= DOOR.least)
      buildings.push({ polygon, bounds: boundsOf(polygon[0]!), area });
  }
  for (const rings of geo.beds ?? [])
    if (rings[0] && about(boundsOf(rings[0]), reach))
      shut.add(transformPolygon(rings, 0, 0, 1 / perMeter));
  const strips = (coords: ArrayLike<number>, first: number, end: number, half: number) => {
    for (let v = first + 1; v < end; v++) {
      const x0 = coords[v * 2 - 2]!,
        y0 = coords[v * 2 - 1]!,
        x1 = coords[v * 2]!,
        y1 = coords[v * 2 + 1]!;
      const box: Box = [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
      if (!about(box, reach)) continue;
      const from = { x: x0 / perMeter, y: y0 / perMeter },
        to = { x: x1 / perMeter, y: y1 / perMeter };
      const ring = stripRing(from, to, half);
      if (ring.length) shut.add([ring]);
    }
  };
  for (let line = 0; line < geo.kinds.length; line++)
    if (geo.kinds[line] === LifeLine.path || geo.kinds[line] === LifeLine.plaza)
      strips(geo.coords, geo.starts[line]!, geo.starts[line + 1]!, STRIP.walk);
  // Fences and brooks. What closes up is the outline of something that is shut already.
  for (let o = 0; o < geo.obstacleClosed.length; o++)
    if (!geo.obstacleClosed[o])
      strips(geo.obstacles, geo.obstacleStarts[o]!, geo.obstacleStarts[o + 1]!, STRIP.wall);
  return { size: EXTENT / perMeter, shut, solid, buildings };
}

/**
 * Where those who park go in: right outside the wall nearest to a bay in the middle of the lot, of a
 * large building rather than a small one, with nothing built between and no car right before it.
 */
export function doorFor(
  from: Point,
  cars: readonly Body[],
  mall: boolean,
  ground: Ground,
): Point | undefined {
  const { size, solid, buildings } = ground;
  const places: { at: Point; way: number }[] = [];
  for (const { polygon, bounds, area } of buildings) {
    if (mall && area < DOOR.mall) continue;
    if (!overlaps(bounds, [from.x, from.y, from.x, from.y], DOOR.reach)) continue;
    const draw = Math.min(DOOR.draw, Math.sqrt(area) / 2);
    const ring = polygon[0]!;
    const out = Math.sign(signedArea(ring)) * DOOR.off;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[j]!,
        b = ring[i]!;
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length < 2 * DOOR.off) continue;
      const nx = ((b.y - a.y) / length) * out,
        ny = (-(b.x - a.x) / length) * out;
      const steps = Math.max(1, Math.round(length / DOOR.every));
      for (let s = 0; s < steps; s++) {
        const t = (s + 0.5) / steps;
        const at = { x: a.x + (b.x - a.x) * t + nx, y: a.y + (b.y - a.y) * t + ny };
        // Not in the next tile: nothing is known here of who drives and stands there.
        if (Math.min(at.x, at.y) < 0 || Math.max(at.x, at.y) >= size) continue;
        const way = Math.hypot(at.x - from.x, at.y - from.y);
        if (way <= DOOR.reach) places.push({ at, way: way - draw });
      }
    }
  }
  const person: Body = { x: 0, y: 0, hx: 1, hy: 0, length: 0.4, width: 0.4 };
  return places
    .sort((a, b) => a.way - b.way)
    .find(({ at }) => {
      const here = { ...person, ...at };
      return (
        !solid.hits([here, segmentBody(from, at)]) &&
        !cars.some((car) => bodiesOverlap(here, car, 0))
      );
    })?.at;
}

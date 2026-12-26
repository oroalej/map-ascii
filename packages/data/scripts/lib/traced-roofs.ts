/**
 * The true roofs of large buildings, traced by eye from a picture (`roofs/` in a city pack), in
 * place of whatever footprints the map has there. A hall under several gables side by side is cut
 * into its spans, and each gets the ridge that it has. They ship in `<city>.houses.pmtiles`
 * (18-houses.ts), so that a city's own tiles need no publishing.
 */
import {
  featureZoomBand,
  foldRoofAngle,
  roofFrame,
  tileZoomRange,
  type RoofPlan,
  type RoofPoint,
  type SubdivisionArea,
} from '@atlas/shared';
import { RoofPlanSchema, type TracedRoofs } from '@atlas/shared/schemas';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import type { MultiPolygon, Polygon, Position } from 'geojson';
import { intersection } from 'polyclip-ts';
import { TILE_ZOOMS, type AtlasFeature } from '../03-normalize';
import { buildingHeight, kindOf } from './classify';
import { isStandingBuilding } from './obstacles';
import { OPEN_ID_PREFIX } from './open-buildings';
import type { OpenBuilding } from './open-buildings-fetch';

type Ring = RoofPoint[];

/** A footprint with more of it than this under traced roofs is one of them, drawn wrong. */
const MAPPED = 0.5;
/** A machine-mapped one gives way sooner: `openBuildingFeatures` drops it for a wall it stands on. */
const OPEN = 0.1;

const area = (ring: readonly (readonly number[])[]) => {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
    sum += ring[j]![0]! * ring[i]![1]! - ring[i]![0]! * ring[j]![1]!;
  return Math.abs(sum) / 2;
};
const polygonArea = ([outer, ...holes]: readonly Ring[]) =>
  area(outer!) - holes.reduce((sum, hole) => sum + area(hole), 0);
/** Without a minus on what comes out as nothing. */
const round = (value: number, places: number) => Number(value.toFixed(places)) + 0;

/** The box of a ring along `turn`: from where to where it reaches along that and across it. */
function reach(ring: Ring, turn: number) {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const along = ring.map(([x, y]) => x * c + y * s);
  const across = ring.map(([x, y]) => y * c - x * s);
  return {
    along: [Math.min(...along), Math.max(...along)] as const,
    across: [Math.min(...across), Math.max(...across)] as const,
  };
}

/** A hall as its `spans` equal strips along its first side. */
export function hallSpans(ring: Ring, spans = 1): Ring[] {
  if (spans < 2) return [ring];
  const [[ax, ay], [bx, by]] = ring as [RoofPoint, RoofPoint];
  const turn = Math.atan2(by - ay, bx - ax);
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const { along, across } = reach(ring, turn);
  const [from, to] = [along[0] - 1, along[1] + 1];
  const wide = (across[1] - across[0]) / spans;
  const at = (u: number, v: number): RoofPoint => [u * c - v * s, u * s + v * c];
  return Array.from({ length: spans }, (_, i) => {
    // The outermost go on past the ring, or rounding would leave slivers of it out.
    const low = across[0] + i * wide - (i === 0 ? 1 : 0);
    const high = across[0] + (i + 1) * wide + (i === spans - 1 ? 1 : 0);
    const strip = [at(from, low), at(to, low), at(to, high), at(from, high), at(from, low)];
    return intersection([ring], [strip]).map(([outer]) => outer as Ring);
  }).flat();
}

/** How a roof's one ridge lies, for all of its tiles alike: from end to end of its longest side's box. */
export function ridgePlan(ring: readonly Position[]): RoofPlan {
  const [xs, ys] = [ring.map(([x]) => x!), ring.map(([, y]) => y!)];
  const origin: RoofPoint = [
    round((Math.min(...xs) + Math.max(...xs)) / 2, 7),
    round((Math.min(...ys) + Math.max(...ys)) / 2, 7),
  ];
  const local = ring.map(roofFrame(origin).toLocal);
  let [longest, turn] = [0, 0];
  local.forEach(([x, y], i) => {
    const [px, py] = local[(i || local.length) - 1]!;
    const length = Math.hypot(x - px, y - py);
    if (length > longest) [longest, turn] = [length, Math.atan2(y - py, x - px)];
  });
  let { along, across } = reach(local, turn);
  if (across[1] - across[0] > along[1] - along[0]) {
    turn += Math.PI / 2;
    ({ along, across } = reach(local, turn));
  }
  const [u, v] = [(along[0] + along[1]) / 2, (across[0] + across[1]) / 2];
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  return RoofPlanSchema.parse({
    version: 1,
    origin,
    nodes: [
      {
        type: 'roof',
        center: [round(u * c - v * s, 1), round(u * s + v * c, 1)],
        angleDeg: round((foldRoofAngle(turn) * 180) / Math.PI, 2) % 180,
        halfLengthM: round((along[1] - along[0]) / 2, 1),
        halfWidthM: round((across[1] - across[0]) / 2, 1),
      },
    ],
  });
}

export const isTraced = ({ properties }: AtlasFeature): boolean =>
  properties.roof_color !== undefined;

/**
 * The map's features with the traced roofs, and without the footprints that they take the place of.
 * Each says which those are (`replaces`), for the published tiles still have them; `open` are the
 * machine-mapped ones, which join the map after this.
 */
export function mergeTracedRoofs(
  features: readonly AtlasFeature[],
  traced: readonly TracedRoofs[],
  open: readonly OpenBuilding[],
  subdivisions: readonly SubdivisionArea[],
  /** How far each source of `open` lies off the map, m (`open_buildings.offsets_m`). */
  offsets: Readonly<Record<string, readonly [number, number]>> = {},
): { features: AtlasFeature[]; stats: { traced: number; replaced: number } } {
  const gone = new Set<string>();
  const added: AtlasFeature[] = [];
  const mapped = features.filter(isStandingBuilding);
  const byId = new Map(mapped.map((feature) => [feature.properties.id, feature]));
  let replaced = 0;
  for (const { id: place, buildings } of traced) {
    const frame = roofFrame(buildings[0]!.halls[0]!.ring[0]!);
    const halls = buildings.map((building) =>
      building.halls.flatMap(({ ring, spans }) => hallSpans(ring.map(frame.toLocal), spans)),
    );
    const roofs = halls.flat().map((ring) => ({ ring, ...boundsOf(ring) }));
    /** How much of a footprint they cover, from 0 to 1. */
    const covered = (polygons: readonly Position[][][]) => {
      let [all, under] = [0, 0];
      for (const polygon of polygons) {
        const local = polygon.map((ring) => ring.map(frame.toLocal));
        const box = boundsOf(local[0]!);
        all += polygonArea(local);
        for (const roof of roofs)
          if (box.x0 < roof.x1 && box.x1 > roof.x0 && box.y0 < roof.y1 && box.y1 > roof.y0)
            for (const part of intersection(local, [roof.ring])) under += polygonArea(part);
      }
      return under / all;
    };
    const here = new Set<string>();
    for (const { geometry, properties } of mapped)
      // What belongs to a landmark was drawn by hand and stays.
      if (
        properties.class !== 'building_part' &&
        !properties.landmark &&
        covered(polygonsOf(geometry as Polygon | MultiPolygon)) > MAPPED
      )
        here.add(properties.id);
    for (const { id, ring, source } of open) {
      const [dx, dy] = offsets[source] ?? [0, 0];
      const moved = ring.map((p): Position => {
        const [x, y] = frame.toLocal(p);
        return frame.toLngLat([x + dx, y + dy]);
      });
      if (covered([[moved]]) > OPEN)
        here.add(`${OPEN_ID_PREFIX}${id.replaceAll('-', '').slice(0, 12)}`);
    }
    for (const { id } of buildings) here.delete(id);
    const replaces = [...here].sort().join(' ');
    replaced += here.size;
    for (const id of here) gone.add(id);
    buildings.forEach(({ id, class: cls, color }, i) => {
      const before = byId.get(id);
      if (!before && id.startsWith('osm:'))
        throw new Error(`${place}: ${id} is no building on the map`);
      if (before) gone.add(id);
      const name = cls ?? before?.properties.class ?? 'building';
      const ring = halls[i]![0]!;
      const middle = frame.toLngLat([
        ring.reduce((sum, [x]) => sum + x, 0) / ring.length,
        ring.reduce((sum, [, y]) => sum + y, 0) / ring.length,
      ]);
      const subdivision = subdivisions.find((a) =>
        booleanPointInPolygon(middle, a.geometry as Polygon | MultiPolygon),
      );
      added.push({
        type: 'Feature',
        geometry: {
          type: 'MultiPolygon',
          coordinates: halls[i]!.map((hall) => [
            hall.map((p): Position => frame.toLngLat(p).map((v) => round(v, 7))),
          ]),
        },
        properties: {
          id,
          kind: kindOf({ building: 'yes' })!,
          ...(subdivision && { subdivision: subdivision.name }),
          ...(subdivision?.approximate && { subdivision_approx: true }),
          ...before?.properties,
          class: name,
          height: before?.properties.height ?? buildingHeight({ building: 'yes' }, name)!,
          roof_color: color,
          whole: true,
          ...(replaces && { replaces }),
        },
        tippecanoe: before?.tippecanoe ?? {
          layer: 'buildings',
          ...tileZoomRange(featureZoomBand('building'), TILE_ZOOMS),
        },
      });
    });
  }
  return {
    features: [...features.filter(({ properties }) => !gone.has(properties.id)), ...added],
    stats: { traced: added.length, replaced },
  };
}

function boundsOf(ring: Ring) {
  const [xs, ys] = [ring.map(([x]) => x), ring.map(([, y]) => y)];
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

const polygonsOf = (geometry: Polygon | MultiPolygon) =>
  geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;

/**
 * A traced building for its tiles: a mall's roof is one slab in several pieces, but of any other
 * each gable goes by itself, for each has its own ridge and a feature has room for only four.
 */
export function gablesOf(feature: AtlasFeature): AtlasFeature[] {
  const { geometry, properties } = feature;
  if (!isTraced(feature) || properties.class !== 'building' || geometry.type !== 'MultiPolygon')
    return [feature];
  return geometry.coordinates.map((coordinates) => ({
    ...feature,
    geometry: { type: 'Polygon', coordinates },
    properties: { ...properties, roof_plan: JSON.stringify(ridgePlan(coordinates[0]!)) },
  }));
}

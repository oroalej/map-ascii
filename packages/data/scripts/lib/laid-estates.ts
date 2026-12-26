/**
 * What has been built since every list of footprints was made, as a city's pack has traced it on newer
 * pictures from above (`grounds/`, `estate`), and streets that were laid for houses that never came
 * (`overgrown`). Such a picture shows a row of houses as one strip, so the houses of a row are made up:
 * equal roofs, side by side along it.
 */
import { createHash } from 'node:crypto';
import { featureZoomBand, tileZoomRange, type LngLat, type RoofColor, type SubdivisionArea } from '@atlas/shared'; // prettier-ignore
import type { LaidGrounds } from '@atlas/shared/schemas';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import type { Feature, MultiPolygon, Polygon, Position } from 'geojson';
import { TILE_ZOOMS, type AtlasFeature, type AtlasProperties } from '../03-normalize';
import { layerFor } from './classify';
import { localFrame } from './geo';
import { openBuildingFeatures, type OpenBuildingStats } from './open-buildings';
import type { OpenBuilding } from './open-buildings-fetch';
import type { Territory } from './territory';

/** Feature ids of what was traced start with this. */
export const LAID_ID_PREFIX = 'laid:';
/** The layer of what the map does with the ground there (packages/renderer raster/sites.ts). */
const SITES = 'sites';
/** A street's end joins a street this near, and that one's own corner if it is this near to it, m. */
const JOIN = { street: 8, corner: 2.5 } as const;
/** What is left between two roofs of a row, m: touching outlines trip the polygon clipper. */
const SEAM_M = 0.1;

type Estate = NonNullable<LaidGrounds['estate']>;
type Spot = LngLat;

const hash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 12);
const dice = (text: string) => parseInt(hash(text).slice(0, 8), 16) / 2 ** 32;
const slugOf = (id: string) => id.replace('grounds/', '');

/** The footprints of a row's houses. */
export function rowHouses(
  { line, deep_m, backs, house_m, share = 1 }: Estate['rows'][number],
  name: string,
): { id: string; ring: LngLat[] }[] {
  const frame = localFrame(line[0]);
  const [bx, by] = frame.toMeters(line[1]);
  const long = Math.hypot(bx, by);
  const [ux, uy] = [bx / long, by / long];
  const count = Math.max(1, Math.round(long / house_m));
  const [each, deep] = [long / count, deep_m / backs];
  const place = (along: number, off: number): LngLat =>
    frame.toLngLat([ux * along - uy * off, uy * along + ux * off]);
  return Array.from({ length: count * backs }, (_, i) => {
    const [from, side] = [(i % count) * each, Math.floor(i / count) * deep - deep_m / 2];
    const [w, e, s, n] = [from, from + each - SEAM_M, side, side + deep - SEAM_M];
    const ring = [place(w, s), place(e, s), place(e, n), place(w, n), place(w, s)];
    return { id: hash(`${name}/${i}`), ring };
  }).filter(({ id }) => share === 1 || dice(id) < share);
}

/** Where a street's end goes: onto the street that it comes so near to, or nowhere else. */
function joined(end: LngLat, streets: readonly (readonly Position[])[]): LngLat {
  const frame = localFrame(end);
  let best: { off: number; at: Spot } | undefined;
  for (const line of streets) {
    const points = line.map(frame.toMeters);
    points.slice(1).forEach(([bx, by], i) => {
      const [ax, ay] = points[i]!;
      const [dx, dy] = [bx - ax, by - ay];
      const long = Math.hypot(dx, dy);
      if (!long) return;
      const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / long ** 2));
      const off = Math.hypot(ax + dx * t, ay + dy * t);
      if (off > (best?.off ?? JOIN.street)) return;
      const near = t * long < JOIN.corner ? 0 : (1 - t) * long < JOIN.corner ? 1 : t;
      best = { off, at: [ax + dx * near, ay + dy * near] };
    });
  }
  return best ? frame.toLngLat(best.at) : end;
}

const round = ([lng, lat]: Position): LngLat => [Number(lng!.toFixed(7)), Number(lat!.toFixed(7))];
const isStreet = ({ class: cls }: AtlasProperties) => cls.startsWith('road_');

export type LaidStats = { streets: number; yards: number; houses?: OpenBuildingStats };

/**
 * The streets, yards and buildings of the estates in `packs`, for a map that has `features`: what is
 * mapped wins, and a house that stands in the way of a street is cut or left out.
 */
export function laidFeatures(
  features: readonly AtlasFeature[],
  packs: readonly LaidGrounds[],
  territory: Territory,
  subdivisions: readonly SubdivisionArea[],
  reserved: readonly LngLat[][] = [],
): { features: AtlasFeature[]; stats: LaidStats } {
  const estates = packs.flatMap(({ id, estate }) => (estate ? [{ slug: slugOf(id), estate }] : []));
  const stats: LaidStats = { streets: 0, yards: 0 };
  if (!estates.length) return { features: [], stats };
  const within = ([lng, lat]: LngLat): Partial<AtlasProperties> => {
    const area = subdivisions.find(({ geometry }) => booleanPointInPolygon([lng, lat], geometry as Polygon | MultiPolygon)); // prettier-ignore
    return area ? { subdivision: area.name, ...(area.approximate && { subdivision_approx: true }) } : {}; // prettier-ignore
  };
  const feature = (
    geometry: AtlasFeature['geometry'],
    properties: AtlasProperties,
    at: LngLat,
  ): AtlasFeature => ({
    type: 'Feature',
    geometry,
    properties: { ...properties, ...within(at) },
    tippecanoe: {
      layer: layerFor(properties.class, geometry.type === 'LineString' ? 'line' : 'area'),
      ...tileZoomRange(featureZoomBand(properties.class), TILE_ZOOMS),
    },
  });

  const lines = features.flatMap(({ geometry, properties }) =>
    isStreet(properties) && geometry.type === 'LineString' ? [geometry.coordinates] : [],
  );
  // Those of the pack too, whichever comes first.
  const laid = estates.flatMap(({ estate }) => estate.streets.map(({ line }) => line));
  const streets: AtlasFeature[] = [],
    yards: AtlasFeature[] = [],
    buildings: OpenBuilding[] = [];
  const looks = new Map<string, Pick<AtlasProperties, 'height' | 'roof' | 'start_year'>>();
  const build = (
    id: string,
    ring: LngLat[],
    height: number,
    roof: RoofColor,
    start_year: number,
  ) => {
    buildings.push({ id, ring, source: 'traced' });
    looks.set(LAID_ID_PREFIX + id, { height, roof, start_year });
  };
  for (const { slug, estate } of estates) {
    const { from: start_year } = estate;
    estate.streets.forEach(({ line, width_m: width, made }, i) => {
      const coordinates = line.map((at, k) => round(k && k < line.length - 1 ? at : joined(at, [...lines, ...laid.filter((one) => one !== line)]))); // prettier-ignore
      const id = `${LAID_ID_PREFIX}${slug}/street-${i + 1}`;
      const properties = { id, class: 'road_minor', kind: 'highway=residential', width, start_year, ...(made && { made }) } as const; // prettier-ignore
      streets.push(feature({ type: 'LineString', coordinates }, properties, coordinates[0]!));
    });
    estate.yards.forEach(({ ring }, i) => {
      const id = `${LAID_ID_PREFIX}${slug}/yard-${i + 1}`;
      // `closed`: nobody strolls there as on a plaza.
      const properties = { id, class: 'paving', kind: 'landuse=industrial', variant: 'concrete', start_year, closed: true } as const; // prettier-ignore
      yards.push(feature({ type: 'Polygon', coordinates: [ring] }, properties, ring[0]!));
    });
    estate.halls.forEach(({ ring, height_m, roof }, i) =>
      build(hash(`${slug}/hall-${i}`), ring, height_m, roof, start_year),
    );
    estate.rows.forEach((row, i) => {
      for (const { id, ring } of rowHouses(row, `${slug}/row-${i}`))
        build(id, ring, row.height_m, row.roof, start_year);
    });
  }
  const houses = openBuildingFeatures([...features, ...streets], buildings, { min_confidence: 0 }, territory, subdivisions, reserved, { idPrefix: LAID_ID_PREFIX }); // prettier-ignore
  for (const { properties } of houses.features) Object.assign(properties, looks.get(properties.id));
  return {
    features: [...streets, ...yards, ...houses.features],
    stats: { streets: streets.length, yards: yards.length, houses: houses.stats },
  };
}

type SiteFeature = Feature & {
  tippecanoe: { layer: typeof SITES; minzoom: number; maxzoom: number };
};

/** Something in the archive that the map doesn't draw, but goes by. */
export const site = (
  geometry: Feature['geometry'],
  properties: Record<string, unknown>,
  [minzoom, maxzoom]: readonly [number, number],
): SiteFeature => ({
  type: 'Feature',
  geometry,
  properties,
  tippecanoe: { layer: SITES, minzoom, maxzoom },
});

/** What the map does with the ground there: the sites and the overgrown streets, and where trucks stand. */
export function siteFeatures(
  packs: readonly LaidGrounds[],
  zooms: readonly [number, number],
): SiteFeature[] {
  const area = (ring: LngLat[]): Polygon => ({ type: 'Polygon', coordinates: [ring] });
  return packs.flatMap(({ id, estate, overgrown }) => {
    const slug = slugOf(id),
      found: SiteFeature[] = [];
    if (estate) {
      const start_year = estate.from;
      for (const ring of estate.sites)
        found.push(site(area(ring), { class: 'site', start_year }, zooms));
      for (const { trucks } of estate.yards)
        for (const { at, bearing_deg: bearing } of trucks)
          found.push(site({ type: 'Point', coordinates: at }, { class: 'truck', bearing, start_year }, zooms)); // prettier-ignore
    }
    if (overgrown) {
      const { ring, clear } = overgrown;
      found.push(site(area(ring), { id: `${LAID_ID_PREFIX}${slug}`, class: 'overgrown', clear: clear.join(' ') }, zooms)); // prettier-ignore
    }
    return found;
  });
}

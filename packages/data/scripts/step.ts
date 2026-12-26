import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ContentBundle } from '@atlas/content';
import type { City } from '@atlas/shared';
import type { FetchOptions } from './lib/overpass';

/** Absolute paths shared by pipeline steps. */
export const paths = {
  raw: fileURLToPath(new URL('../raw/', import.meta.url)),
  build: fileURLToPath(new URL('../build/', import.meta.url)),
  webTiles: fileURLToPath(new URL('../../../apps/web/public/tiles/', import.meta.url)),
};

/** Everything a step needs to process one city. */
export type StepContext = {
  city: City;
  content: ContentBundle;
  /** Raw downloads for this city (`raw/<slug>/`). */
  rawDir: string;
  /** Intermediates for this city (`build/<slug>/`). */
  buildDir: string;
  /** Where final outputs go (`apps/web/public/tiles/`). */
  outDir: string;
  /** Use saved downloads only. */
  offline: boolean;
  /** Download OSM data again, replacing the saved copies. */
  refresh: boolean;
};

export type Step = {
  name: string;
  run: (ctx: StepContext) => Promise<void>;
};

export const cityContext = (
  city: City,
  content: ContentBundle,
  { offline, refresh }: FetchOptions,
): StepContext => ({
  city,
  content,
  rawDir: join(paths.raw, city.slug),
  buildDir: join(paths.build, city.slug),
  outDir: paths.webTiles,
  offline,
  refresh: refresh ?? false,
});

/** Intermediate files passed between steps, relative to `buildDir` (or `rawDir` for downloads). */
export const files = {
  rawBoundary: 'boundary.osm.json',
  rawDetail: 'detail.osm.json',
  /** Railways in the detail bbox, fetched on their own (01-fetch.ts `railQuery`). */
  rawDetailRail: 'detail-rail.osm.json',
  rawDetailLife: 'detail-life.osm.json',
  rawDetailTraffic: 'detail-traffic.osm.json',
  rawDetailNeighborhood: 'detail-neighborhood.osm.json',
  rawDetailGrounds: 'detail-grounds.osm.json',
  rawDetailPools: 'detail-pools.osm.json',
  rawDetailWaterfalls: 'detail-waterfalls.osm.json',
  /** Overture's buildings that OSM lacks (lib/open-buildings-fetch.ts). */
  rawOpenBuildings: 'open-buildings.json',
  /** Google's yearly pictures of building presence and height (lib/first-seen-rasters.ts). */
  rawTemporal: 'open-buildings-temporal',
  /** Meta and WRI's canopy heights (lib/canopy-fetch.ts). */
  rawCanopy: 'canopy',
  /** How green the ground is through the year (lib/greens-fetch.ts). */
  rawGreens: 'greens',
  /** A clear satellite picture, for the roofs' colors (lib/roof-picture.ts). */
  rawRoofPicture: 'roof-picture',
  /** The region relation lookup (tags and bounds only). */
  rawRegionRelation: 'region-relation.osm.json',
  /** Region-wide low-detail layers: coastline, major roads, rivers, lakes, places. */
  rawRegion: 'region.osm.json',
  /** Copernicus DEM tiles for the region. */
  rawDem: 'dem',
  /** Finer ones of the detail area, for a city whose rainwater runs off (10-runoff.ts). */
  rawStreetDem: 'dem-30',
  boundary: 'boundary.geojson',
  osm: 'osm.geojson',
  regionOsm: 'region-osm.geojson',
  /** Features built from other data, already classified: sea, terrain, province labels. */
  derived: 'derived.geojson',
  geography: 'geography.json',
  /** Internal JSON metadata with geometry fields, not a GeoJSON feature or collection. */
  territory: 'territory.geojson',
  normalized: 'normalized.geojsonl',
  subdivisions: 'subdivisions.json',
  merged: 'merged.geojsonl',
  /** The woods, grass and fields that the map lacks (13-greens.ts). */
  greens: 'greens.geojsonl',
  /** The houses and tombs that no list of footprints has (18-houses.ts). */
  houses: 'houses.geojsonl',
  rowRoofs: 'row-roofs.json',
  /** The open buildings past the city's line: apart, so that all that is worked out of the city's own stays as it is. */
  pastHouses: 'past-houses.geojsonl',
  /** What lies past the city's line, and the tiles made of it on the way (19-beyond.ts). */
  beyond: 'beyond',
  detailLayouts: 'detail-layouts.json',
};

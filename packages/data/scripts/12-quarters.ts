import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import {
  isRoofBuilding,
  packQuarters,
  reliefAt,
  type City,
  type LngLat,
  type Relief,
  type Soils,
} from '@atlas/shared';
import { CityMeta, CityQuarters, CityRelief } from '@atlas/shared/schemas';
import type { Feature } from 'geojson';
import { readFeatures, readJson, writeJson } from './lib/io';
import { quartersOf, type QuarterHouse } from './lib/quarters';
import { files, type Step } from './step';

/** What the quarters go by, of a city's merged features. */
export async function quartersFrom(
  features: AsyncIterable<Feature> | Iterable<Feature>,
  { estates }: NonNullable<City['quarters']>,
  bounds: CityMeta['regionBounds'],
) {
  const houses: QuarterHouse[] = [];
  const water: Extract<Feature['geometry'], { type: 'LineString' }>['coordinates'][] = [];
  const places = new Map<unknown, LngLat>();
  for await (const { geometry, properties } of features) {
    const {
      id,
      class: name = '',
      height,
      frontage,
    } = (properties ?? {}) as { id?: unknown; class?: string; height?: number; frontage?: unknown };
    if (geometry.type === 'Point' && name === 'place_label')
      places.set(id, geometry.coordinates as LngLat);
    else if (name === 'water_river' && geometry.type === 'LineString')
      water.push(geometry.coordinates);
    else if (name === 'water_river' && geometry.type === 'MultiLineString')
      water.push(...geometry.coordinates); // prettier-ignore
    else if (isRoofBuilding(name) && (height ?? 0) > 0) {
      const ring = geometry.type === 'Polygon' ? geometry.coordinates[0] : geometry.type === 'MultiPolygon' ? geometry.coordinates[0]?.[0] : undefined; // prettier-ignore
      if (ring) houses.push({ ring, shop: !!frontage || name === 'building_market' });
    }
  }
  const named = estates.map(({ id, reach_m: reach }) => {
    const at = places.get(id);
    if (!at) throw new Error(`quarters: no place ${id} on the map`);
    return { at, reach };
  });
  return quartersOf(houses, water, bounds, named);
}

/** Where the uplands' soil begins, on the grid that the heights are known on. */
export function soilsFrom(
  relief: Relief,
  { plain, upland, from_m: [low, high] }: NonNullable<NonNullable<City['quarters']>['soils']>,
): Soils {
  const { bounds, cols, rows } = relief;
  const [west, south, east, north] = bounds;
  return {
    plain,
    upland,
    shares: Array.from({ length: rows }, (_, row) =>
      Array.from({ length: cols }, (_, col) => {
        const at = reliefAt(relief, west + ((col + 0.5) / cols) * (east - west), north - ((row + 0.5) / rows) * (north - south)); // prettier-ignore
        return Math.round(9 * Math.max(0, Math.min(1, (at - low) / (high - low))));
      }).join(''),
    ),
  };
}

// Build <city>.quarters.json: what kind of place each part of the city is, worked out from how its
// buildings stand. It changes no other output, so `--from 12` runs over the published tiles' meta.
export const step: Step = {
  name: '12-quarters',
  async run({ city, buildDir, outDir }) {
    if (!city.quarters) {
      console.log('  no quarters');
      return;
    }
    const { regionBounds } = CityMeta.parse(await readJson(join(outDir, `${city.slug}.meta.json`)));
    const merged = readFeatures(join(buildDir, files.merged));
    const quarters = await quartersFrom(merged, city.quarters, regionBounds);
    const { soils } = city.quarters;
    if (soils) {
      const relief = CityRelief.parse(await readJson(join(outDir, `${city.slug}.relief.json`)));
      if (relief.bounds.join() !== quarters.bounds.join()) throw new Error('quarters: the heights are of other ground'); // prettier-ignore
      quarters.soils = soilsFrom(relief, soils);
    }
    const file = CityQuarters.parse(packQuarters(quarters));
    await writeJson(join(outDir, `${city.slug}.quarters.json`), file);
    const count = (letters: RegExp) => quarters.rows.join('').replace(letters, '').length;
    console.log(
      `  ${quarters.rows[0]!.length} × ${quarters.rows.length} cells: ${count(/[^c]/g)} center, ` +
        `${count(/[^\d]/g)} estate, ${count(/[^w]/g)} waterside, ${count(/[^t]/g)} town; ` +
        `${gzipSync(JSON.stringify(file)).length} bytes gzip`,
    );
  },
};

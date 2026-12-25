import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { isRoofBuilding, type City, type LngLat } from '@atlas/shared';
import { CityMeta, CityQuarters } from '@atlas/shared/schemas';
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
  return CityQuarters.parse(quartersOf(houses, water, bounds, named));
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
    await writeJson(join(outDir, `${city.slug}.quarters.json`), quarters);
    const count = (letters: RegExp) => quarters.rows.join('').replace(letters, '').length;
    console.log(
      `  ${quarters.rows[0]!.length} × ${quarters.rows.length} cells: ${count(/[^c]/g)} center, ` +
        `${count(/[^\d]/g)} estate, ${count(/[^w]/g)} waterside, ${count(/[^t]/g)} town; ` +
        `${gzipSync(JSON.stringify(quarters)).length} bytes gzip`,
    );
  },
};

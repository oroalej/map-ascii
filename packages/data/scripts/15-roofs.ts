import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { isRoofBuilding, packRoofColors } from '@atlas/shared';
import { CityMeta, CityRoofs } from '@atlas/shared/schemas';
import type { Feature } from 'geojson';
import type { AtlasProperties } from './03-normalize';
import { detailBounds } from './lib/geo';
import { readFeatures, readJson, writeJson } from './lib/io';
import { LAID_ID_PREFIX } from './lib/laid-estates';
import { roofColorsFrom, seeRoofs, type RoofHouse } from './lib/roof-colors';
import { fetchRoofPicture } from './lib/roof-picture';
import { files, type Step } from './step';

/** The buildings that have a roof, of a city's merged features. */
export async function roofedHouses(features: AsyncIterable<Feature> | Iterable<Feature>) {
  const houses: RoofHouse[] = [];
  for await (const { geometry, properties } of features) {
    const { id, class: name = '', height = 0, roof_color: traced } = (properties ?? {}) as Partial<AtlasProperties>; // prettier-ignore
    // Traced with the color that the pictures show.
    if (!id || traced || id.startsWith(LAID_ID_PREFIX) || !isRoofBuilding(name) || !(height > 0)) continue; // prettier-ignore
    if (geometry.type === 'Polygon') houses.push({ id, polygons: [geometry.coordinates] });
    else if (geometry.type === 'MultiPolygon') houses.push({ id, polygons: geometry.coordinates });
  }
  return houses;
}

// Build <city>.roofs.json: what color its roofs are, measured in satellite pictures. It changes no
// other output, so `--from 15` runs over the published tiles' meta.
export const step: Step = {
  name: '15-roofs',
  async run({ city, buildDir, rawDir, outDir }) {
    if (!city.roof_colors) {
      console.log('  no roof colors');
      return;
    }
    const { scenes, shift_m: shift } = city.roof_colors;
    const { bounds, regionBounds } = CityMeta.parse(await readJson(join(outDir, `${city.slug}.meta.json`))); // prettier-ignore
    const picture = await fetchRoofPicture(
      detailBounds(city, bounds, regionBounds),
      scenes,
      join(rawDir, files.rawRoofPicture),
      { offline: true },
    );
    const seen = seeRoofs(await roofedHouses(readFeatures(join(buildDir, files.merged))), picture, shift); // prettier-ignore
    const roofs = roofColorsFrom(seen, picture.zone, regionBounds);
    const file = CityRoofs.parse(packRoofColors(roofs));
    await writeJson(join(outDir, `${city.slug}.roofs.json`), file);
    const large = Object.entries(roofs.own).map(([color, ids]) => `${ids.split(' ').length} ${color}`); // prettier-ignore
    console.log(
      `  ${seen.length} roofs seen; large ones: ${large.join(', ')}; ${roofs.mixes.length - 1} mixes over ` +
        `${roofs.rows[0]!.length} × ${roofs.rows.length} blocks; ${gzipSync(JSON.stringify(file)).length} bytes gzip`,
    );
  },
};

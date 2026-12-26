import { copyFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { BBox } from '@atlas/shared';
import { CityMeta } from '@atlas/shared/schemas';
import type { Feature } from 'geojson';
import { fetchCanopy } from './lib/canopy-fetch';
import {
  canopyShare,
  greensOf,
  strippedBy,
  takenBy,
  tracedFeatures,
  tracedIn,
  tracedOf,
} from './lib/greens';
import { fetchGreens } from './lib/greens-fetch';
import { groundFeatures } from './lib/grounds';
import { readFeatures, readJson, writeFeatures } from './lib/io';
import { tippecanoe } from './lib/tippecanoe';
import { files, type Step } from './step';

/**
 * From where woods, grass and fields start to show, to the finest its tiles are of: finer map tiles cut
 * theirs out of these (renderer raster/greens.ts), as 10 m on the ground is no finer in them.
 */
const ZOOMS = [12, 14] as const;

// Build <city>.greens.pmtiles: the woods, grass and fields where the map has nothing, for a city
// whose pack names the satellite pictures to tell them from. It needs step 04's features, and changes
// no other output, so `--from 13` runs beside the published tiles.
export const step: Step = {
  name: '13-greens',
  async run({ city, content, rawDir, buildDir, outDir, offline, refresh }) {
    if (!city.greens) {
      console.log('  no greens');
      return;
    }
    const { regionBounds } = CityMeta.parse(await readJson(join(outDir, `${city.slug}.meta.json`)));
    const [west, south, east, north] = regionBounds;
    // Whole ten-thousandths of a degree, so the pictures are not read again when the edge moves a little.
    const bounds: BBox = [Math.floor(west * 1e4), Math.floor(south * 1e4), Math.ceil(east * 1e4), Math.ceil(north * 1e4)].map((v) => v / 1e4) as BBox; // prettier-ignore
    const grid = await fetchGreens(bounds, city.greens.scenes, join(rawDir, files.rawGreens), { offline, refresh }); // prettier-ignore
    const canopy = city.canopy && (await fetchCanopy(regionBounds, join(rawDir, files.rawCanopy), { offline })); // prettier-ignore
    const mapped: Feature[] = [];
    for (const file of [files.merged, files.pastHouses])
      for await (const feature of readFeatures(join(buildDir, file))) mapped.push(feature);
    // A golf course is mown, and a pond is water, whatever a field looks like from up there.
    mapped.push(...groundFeatures(content.grounds));
    const traced = tracedOf(city, content.grounds);
    const rings = [traced.areas, traced.open ?? []].flat().map(({ ring }) => ring);
    const greens = greensOf(grid, canopyShare(grid, canopy), takenBy(grid, mapped), strippedBy(grid, city.climate?.crops?.strips?.areas), tracedIn(grid, [...rings, ...traced.bare])); // prettier-ignore
    await writeFeatures(join(buildDir, files.greens), [...greens, ...tracedFeatures(traced)]);

    const built = join(buildDir, `${city.slug}.greens.pmtiles`);
    tippecanoe(join(buildDir, files.greens), built, [
      '--output={out}',
      '--layer=greens',
      '--force',
      '--quiet',
      `--minimum-zoom=${ZOOMS[0]}`,
      `--maximum-zoom=${ZOOMS[1]}`,
      // From afar the outlines may be coarser: 10 m and 5 m.
      '--low-detail=10',
      '--buffer=8',
      '--simplification=4',
      '--no-tiny-polygon-reduction',
      '--no-tile-size-limit',
      '--no-feature-limit',
      '--attribution=',
      `--name=${city.name.en} greens`,
      '{in}',
    ]);
    await mkdir(outDir, { recursive: true });
    await copyFile(built, join(outDir, `${city.slug}.greens.pmtiles`));
    const count = (name: string) => greens.filter((one) => one.properties.class === name).length;
    console.log(
      `  ${count('trees')} woods and groves, ${count('grass')} patches of grass, ${count('farmland')} fields`,
    );
  },
};

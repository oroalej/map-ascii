import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { CityMeta, CityRelief } from '@atlas/shared/schemas';
import { copiesElsewhere } from './lib/checkouts';
import { downloadDem } from './lib/dem';
import { readJson, writeJson } from './lib/io';
import { reliefOf } from './lib/relief';
import { readDemGrid } from './lib/terrain';
import { files, paths, type Step } from './step';

/** The elevation model's own pixel, degrees. */
const DEM_PIXEL = 1 / 1200;

// Build <city>.relief.json: how high the ground lies, for a city with a mountain that clouds gather
// on. It needs only the published map's bounds and the elevation model, so it runs without the
// intermediates of the other steps.
export const step: Step = {
  name: '09-relief',
  async run({ city, rawDir, outDir, offline }) {
    if (!city.climate?.mountain) {
      console.log('  no mountain');
      return;
    }
    const { regionBounds } = CityMeta.parse(await readJson(join(outDir, `${city.slug}.meta.json`)));
    const dem = await downloadDem(regionBounds, join(rawDir, files.rawDem), {
      offline,
      copies: copiesElsewhere(paths.raw),
    });
    const relief = CityRelief.parse(
      reliefOf(await readDemGrid(dem, regionBounds, DEM_PIXEL), regionBounds),
    );
    await writeJson(join(outDir, `${city.slug}.relief.json`), relief);
    console.log(
      `  ${relief.cols} × ${relief.rows} cells, up to ${Math.max(...relief.heights) * relief.unit} m; ${gzipSync(JSON.stringify(relief)).length} bytes gzip`,
    );
  },
};

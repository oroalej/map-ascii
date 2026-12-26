import { copyFile, mkdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { coverOf } from '@atlas/shared';
import { CityOverlayCover } from '@atlas/shared/schemas';
import type { Geography } from './02-convert';
import { EVENT_ACCESS_TAGS, TILE_ZOOMS, type AtlasFeature } from './03-normalize';
import { BEYOND_ZOOM, beyondFeatures } from './lib/beyond';
import { readFeatures, readJson, writeFeatures, writeJson } from './lib/io';
import { openOverlayArchive, overlayArchiveTiles } from './lib/overlay-tiles';
import { roofTileRecords } from './lib/roof-tiles';
import { beyondTerritory, Territory } from './lib/territory';
import { tippecanoe } from './lib/tippecanoe';
import { utilityCoverageBounds } from './lib/utilities';
import { buildUtilityTiles } from './lib/utility-tiles';
import { files, type Step } from './step';

/** The zoom that the web app is told by where there is anything: some 1.2 km a tile. */
const COVER_ZOOM = 15;

// Build <city>.beyond.pmtiles: the roads, houses, water and names past the city's line, as far as the
// camera goes. The city's own tiles end at the line (05-tiles). It needs step 04's features, and
// changes no other output, so `--from 19` runs beside the published tiles.
export const step: Step = {
  name: '19-beyond',
  async run({ city, buildDir, outDir }) {
    const territory = Territory.parse(await readJson(join(buildDir, files.territory)));
    const past = beyondTerritory(territory);
    const outputs = {
      tiles: join(outDir, `${city.slug}.beyond.pmtiles`),
      cover: join(outDir, `${city.slug}.beyond.json`),
    };
    // Those of a build when something was still left out would be laid over the city's own.
    const nothing = async () => {
      for (const path of Object.values(outputs)) await rm(path, { force: true });
      console.log('  nothing is left out');
    };
    if (!past) return nothing();
    const all: AtlasFeature[] = [];
    for (const file of [files.merged, files.pastHouses])
      for await (const feature of readFeatures(join(buildDir, file)))
        all.push(feature as AtlasFeature);
    const features = beyondFeatures(all, territory);
    if (!features.length) return nothing();

    const folder = join(buildDir, files.beyond);
    const input = join(folder, 'beyond.geojsonl'),
      base = join(folder, 'base.pmtiles'),
      built = join(folder, 'beyond.pmtiles');
    await writeFeatures(input, features.flatMap(roofTileRecords));
    tippecanoe(input, base, [
      '-o',
      '{out}',
      '--force',
      '--quiet',
      '--read-parallel',
      `--minimum-zoom=${BEYOND_ZOOM}`,
      `--maximum-zoom=${TILE_ZOOMS.max}`,
      '--drop-densest-as-needed',
      ...EVENT_ACCESS_TAGS.map((tag) => `--exclude=${tag}`),
      '--exclude=event_path_width',
      `--name=${city.name.en} beyond`,
      '--attribution=',
      '{in}',
    ]);
    const derive = city.streets?.utilities?.derive;
    if (derive) {
      const { bounds, regionBounds } = await readJson<Geography>(join(buildDir, files.geography));
      const reach = utilityCoverageBounds(bounds, regionBounds);
      // Poles keep off the houses past the line too, which are in a file of their own.
      const whole = join(folder, 'all.geojsonl');
      await writeFeatures(whole, all);
      await buildUtilityTiles(base, built, whole, reach, folder, past, 'beyond/');
    }
    const done = derive ? built : base;

    const { archive, close } = await openOverlayArchive(done);
    const covered: { x: number; y: number }[] = [];
    try {
      for await (const { tile } of overlayArchiveTiles(archive, true))
        if (tile.z === COVER_ZOOM) covered.push(tile);
    } finally {
      await close();
    }
    await mkdir(outDir, { recursive: true });
    await copyFile(done, outputs.tiles);
    await writeJson(
      outputs.cover,
      CityOverlayCover.parse(coverOf(COVER_ZOOM, covered, BEYOND_ZOOM)),
    );
    const across = features.filter(({ properties }) => properties.whole).length;
    console.log(
      `  ${features.length} features past the line, ${across} of them across it; ` +
        `${Math.round((await stat(done)).size / 1024)} KiB`,
    );
  },
};

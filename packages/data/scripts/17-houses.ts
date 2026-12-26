import { copyFile, mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { coverOf } from '@atlas/shared';
import { CityOverlayCover } from '@atlas/shared/schemas';
import { TILE_ZOOMS, type AtlasFeature } from './03-normalize';
import { tileRecords } from './05-tiles';
import { readFeatures, readJson, writeFeatures, writeJson } from './lib/io';
import { openOverlayArchive, overlayArchiveTiles } from './lib/overlay-tiles';
import { inHousesArchive } from './lib/seen-houses';
import { Territory } from './lib/territory';
import { tippecanoe } from './lib/tippecanoe';
import { files, type Step } from './step';

/** The zoom that the web app is told by where there is any: some 1.2 km a tile. */
const COVER_ZOOM = 15;

// Build <city>.houses.pmtiles: the houses and tombs that no footprint of the published map has, for a
// city whose pack asks for them (`seen_houses`). They are found in step 04, so that heights, trees and
// quarters know of them; here they only get a file of their own, which needs no publishing.
export const step: Step = {
  name: '17-houses',
  async run({ city, buildDir, outDir }) {
    if (!city.seen_houses) {
      console.log('  no seen houses');
      return;
    }
    const territory = Territory.parse(await readJson(join(buildDir, files.territory)));
    const houses: AtlasFeature[] = [];
    for await (const feature of readFeatures(join(buildDir, files.merged)))
      if (inHousesArchive(feature as AtlasFeature)) houses.push(feature as AtlasFeature);
    await writeFeatures(join(buildDir, files.houses), tileRecords(houses, territory));

    const name = `${city.slug}.houses.pmtiles`;
    const built = join(buildDir, name);
    tippecanoe(join(buildDir, files.houses), built, [
      '--output={out}',
      '--force',
      '--quiet',
      `--minimum-zoom=${Math.min(...houses.map((house) => house.tippecanoe.minzoom))}`,
      `--maximum-zoom=${TILE_ZOOMS.max}`,
      '--no-tiny-polygon-reduction',
      '--no-tile-size-limit',
      '--no-feature-limit',
      '--attribution=',
      `--name=${city.name.en} houses`,
      '{in}',
    ]);
    const { archive, close } = await openOverlayArchive(built);
    const covered: { x: number; y: number }[] = [];
    try {
      for await (const { tile } of overlayArchiveTiles(archive, true))
        if (tile.z === COVER_ZOOM) covered.push(tile);
    } finally {
      await close();
    }
    await mkdir(outDir, { recursive: true });
    await copyFile(built, join(outDir, name));
    await writeJson(
      join(outDir, `${city.slug}.houses.json`),
      CityOverlayCover.parse(coverOf(COVER_ZOOM, covered)),
    );
    const kb = Math.round((await stat(built)).size / 1024);
    console.log(`  ${houses.length} houses and tombs, ${kb} KiB`);
  },
};

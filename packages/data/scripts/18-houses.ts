import { copyFile, mkdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { coverOf } from '@atlas/shared';
import { CityOverlayCover } from '@atlas/shared/schemas';
import { TILE_ZOOMS, type AtlasFeature } from './03-normalize';
import { tileRecords } from './05-tiles';
import { readFeatures, readJson, writeFeatures, writeJson } from './lib/io';
import { openOverlayArchive, overlayArchiveTiles } from './lib/overlay-tiles';
import { site, siteFeatures } from './lib/laid-estates';
import { rowOf, rowProperties } from './lib/row-houses';
import { inHousesArchive } from './lib/seen-houses';
import { Territory } from './lib/territory';
import { gablesOf } from './lib/traced-roofs';
import { tippecanoe } from './lib/tippecanoe';
import { files, type Step } from './step';

/**
 * The furthest out that the map shows (camera.ts), and so the first zoom that it asks houses of. The
 * web app is told by its tiles, of some 1.2 km, where there are any.
 */
const FIRST_ZOOM = 15;

/** The colors that step 15 saw, if it did. */
const readRowRoofs = (file: string) =>
  readJson(file).catch(() => ({})) as Promise<Record<string, string | undefined>>;

// Build <city>.houses.pmtiles: the houses and tombs that no footprint of the published map has, the
// estates that are newer than those, for a city whose pack asks for them (`seen_houses`), and the roofs
// that it traces (`roofs/`). They are found in step 04, so that heights, trees and quarters know of
// them; here they only get a file of their own, which needs no publishing.
export const step: Step = {
  name: '18-houses',
  async run({ city, content, buildDir, outDir }) {
    const archiveFile = join(outDir, `${city.slug}.houses.pmtiles`);
    const coverFile = join(outDir, `${city.slug}.houses.json`);
    // The page takes in whatever is there, so nothing may stay behind.
    const clear = () => Promise.all([archiveFile, coverFile].map((file) => rm(file, { force: true }))); // prettier-ignore
    if (!city.seen_houses && !content.roofs.length) {
      await clear();
      console.log('  no seen houses, no traced roofs');
      return;
    }
    const territory = Territory.parse(await readJson(join(buildDir, files.territory)));
    const houses: AtlasFeature[] = [];
    const sites = siteFeatures(content.grounds, [FIRST_ZOOM, TILE_ZOOMS.max]);
    let rows = 0;
    const roofs = city.row_houses ? await readRowRoofs(join(buildDir, files.rowRoofs)) : {};
    for await (const each of readFeatures(join(buildDir, files.merged))) {
      const feature = each as AtlasFeature;
      if (inHousesArchive(feature)) houses.push(feature);
      const row = rowOf(feature, city.row_houses);
      if (!row) continue;
      rows++;
      // In each tile that has a piece of it.
      sites.push(
        site(feature.geometry, rowProperties(row, roofs[row.id]), [FIRST_ZOOM, TILE_ZOOMS.max]),
      );
    }
    if (!houses.length && !sites.length) {
      await clear();
      console.log('  every house has a footprint already');
      return;
    }
    await writeFeatures(join(buildDir, files.houses), [
      ...tileRecords(houses.flatMap(gablesOf), territory),
      ...sites,
    ]);

    const built = join(buildDir, `${city.slug}.houses.pmtiles`);
    tippecanoe(join(buildDir, files.houses), built, [
      '--output={out}',
      '--force',
      '--quiet',
      `--minimum-zoom=${FIRST_ZOOM}`,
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
        if (tile.z === FIRST_ZOOM) covered.push(tile);
    } finally {
      await close();
    }
    await mkdir(outDir, { recursive: true });
    await copyFile(built, archiveFile);
    await writeJson(coverFile, CityOverlayCover.parse(coverOf(FIRST_ZOOM, covered, FIRST_ZOOM)));
    const kb = Math.round((await stat(built)).size / 1024);
    console.log(`  ${houses.length} houses, tombs and streets, ${rows} rows to part, ${kb} KiB`);
  },
};

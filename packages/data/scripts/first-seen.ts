/**
 * `pnpm data:first-seen [-- --city <slug>] [--offline]`: for each building on a city's published
 * map, find the first yearly satellite picture (2016–2023) that shows it, and write the city
 * pack's `history/first-seen.json` for the year timeline. Commit the result. Run it again when new
 * tiles are published, since the lists name the buildings by their ids. See README.md.
 */
import { access, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { contentRoot, loadCityPacks } from '@atlas/content';
import { FirstSeen } from '@atlas/shared/schemas';
import {
  cellsBbox,
  firstSeenFile,
  formatFirstSeen,
  inZone,
  meanPresence,
  measureShifts,
  sighting,
} from './lib/first-seen';
import { readFootprints } from './lib/first-seen-footprints';
import { temporalGrids, utmEpsg, utmZone, YEARS } from './lib/first-seen-rasters';
import { LAID_ID_PREFIX } from './lib/laid-estates';
import { onTheMap } from './lib/seen-houses';
import { paths } from './step';

const { values } = parseArgs({
  args: process.argv.slice(2).filter((a) => a !== '--'),
  options: {
    city: { type: 'string' },
    offline: { type: 'boolean', default: false },
  },
});

async function firstSeen(slug: string): Promise<FirstSeen> {
  const tiles = join(paths.webTiles, `${slug}.pmtiles`);
  await access(tiles).catch(() => {
    throw new Error(`no tiles at ${tiles}; run pnpm data:fetch first`);
  });
  const footprints = await readFootprints(tiles);
  // The houses that ship beside it (18-houses.ts).
  const houses = join(paths.webTiles, `${slug}.houses.pmtiles`);
  const more = await access(houses).then(
    () => true,
    () => false,
  );
  // Those that were built since say themselves from when they are there.
  if (more)
    footprints.push(...(await readFootprints(houses)).filter(({ id }) => !id.startsWith(LAID_ID_PREFIX))); // prettier-ignore
  const [lng, lat] = footprints[0]!.polygons[0]![0]![0]!;
  const [zone, south] = [utmZone(lng), lat < 0];
  const buildings = inZone(footprints, zone, south);
  const mapped = onTheMap(buildings);
  console.log(`  ${buildings.length} buildings`);

  const series = buildings.map((): number[] => []);
  const dir = join(paths.raw, slug, 'open-buildings-temporal');
  const grids = temporalGrids('presence', cellsBbox(buildings), utmEpsg(zone, south), YEARS, dir, {
    offline: values.offline,
  });
  for await (const grid of grids) {
    const shiftOf = measureShifts(mapped, grid);
    let moved = 0;
    buildings.forEach((building, i) => {
      const shift = shiftOf(building);
      moved += Math.hypot(...shift);
      series[i]!.push(meanPresence(grid, building.cells, shift));
    });
    console.log(`  ${grid.year}: shifted ${(moved / buildings.length).toFixed(1)} m on average`);
  }
  return FirstSeen.parse(
    firstSeenFile(new Map(buildings.map(({ id }, i) => [id, sighting(series[i]!, YEARS)])), YEARS),
  );
}

const { packs, errors } = await loadCityPacks(undefined, { only: values.city });
if (errors.length > 0) {
  for (const { file, message } of errors) console.error(`✗ ${file}: ${message}`);
  process.exit(1);
}

for (const { city } of packs) {
  console.log(`▶ ${city.slug}`);
  const result = await firstSeen(city.slug);
  const file = join(contentRoot, 'cities', city.slug, 'history/first-seen.json');
  const text = formatFirstSeen(result);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, text);
  const { first_year, later, unseen } = result.buildings;
  const byYear = Object.entries(result.first_seen).map(([year, ids]) => `${year}: ${ids.length}`);
  console.log(`  already there in ${result.years[0]}: ${first_year}; not clear: ${unseen}`);
  console.log(`  first seen later: ${later} (${byYear.join(', ')})`);
  console.log(`✓ ${file} (${(gzipSync(text).length / 1024).toFixed(1)} KiB gzipped)`);
}

/**
 * `pnpm data:built-up [-- --city <slug>] [--offline]`: find the ground that satellites measured as
 * built-up by 1990 and by 2000 on a city's published map, and write the city pack's
 * `history/built-up.json` for the year timeline. Commit the result. See README.md.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { contentRoot, loadCityPacks } from '@atlas/content';
import { BuiltUp, CityMeta } from '@atlas/shared/schemas';
import { builtUpFile, formatBuiltUp, YEARS } from './lib/built-up';
import { roofGrids } from './lib/built-up-raster';
import { readDownload } from './lib/remote-raster';
import { paths } from './step';

const { values } = parseArgs({
  args: process.argv.slice(2).filter((a) => a !== '--'),
  options: {
    city: { type: 'string' },
    offline: { type: 'boolean', default: false },
  },
});

async function builtUp(slug: string): Promise<BuiltUp> {
  const path = join(paths.webTiles, `${slug}.meta.json`);
  const meta = await readDownload(path);
  if (!meta) throw new Error(`no map metadata at ${path}; run pnpm data:fetch first`);
  const { regionBounds } = CityMeta.parse(JSON.parse(meta.toString()));
  const dir = join(paths.raw, slug, 'ghs-built-s');
  return BuiltUp.parse(
    builtUpFile(await roofGrids(regionBounds, YEARS, dir, { offline: values.offline })),
  );
}

const { packs, errors } = await loadCityPacks(undefined, { only: values.city });
if (errors.length > 0) {
  for (const { file, message } of errors) console.error(`✗ ${file}: ${message}`);
  process.exit(1);
}

for (const { city } of packs) {
  console.log(`▶ ${city.slug}`);
  const result = await builtUp(city.slug);
  const file = join(contentRoot, 'cities', city.slug, 'history/built-up.json');
  const text = formatBuiltUp(result);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, text);
  const cells = result.rows.join('');
  let total = 0;
  for (const [i, year] of result.years.entries()) {
    total += cells.split(String(i)).length - 1;
    console.log(`  built-up by ${year}: ${total} cells`);
  }
  console.log(`  grid: ${result.rows[0]!.length} × ${result.rows.length} cells`);
  console.log(`✓ ${file} (${(gzipSync(text).length / 1024).toFixed(1)} KiB gzipped)`);
}

/**
 * `pnpm check:budgets`: check the static export against the size budgets in ARCHITECTURE.md §8,
 * after `pnpm build`. Initial JS is the gzipped scripts each city page loads (the tile worker
 * loads later, and `nomodule` polyfills load only in old browsers, so neither is counted). The
 * asynchronous map renderer's normal worker startup graph has its own gzipped budget;
 * nested import factories (the inline-Life fallback) load only when invoked. Each `<slug>.pmtiles`
 * must stay under its cap, and each `<slug>.greens.pmtiles` under 800 KiB,
 * each `<slug>.houses.pmtiles` under 800 KiB, each `<slug>.beyond.pmtiles` under 2 MiB. Each `<slug>.processions.json` and `<slug>.runoff.json` has a 60 KiB gzip
 * cap, each `<slug>.relief.json`, `<slug>.hills.json` and `<slug>.lay.json` one of 8 KiB, each
 * `<slug>.silt.json` and `<slug>.grounds.json` one of 16 KiB and each `<slug>.quarters.json` one of
 * 10 KiB, `<slug>.roofs.json` and `<slug>.gatherings.json` one of 8 KiB each.
 * City HTML has a raw-size cap. Startup JSON counts automatic tile sidecars fetched before
 * the first tile frame: currently the quarters and the roofs' colors (meta is inline; subdivisions, landmarks, processions,
 * emergency, relief, hills, runoff, silt, lay, grounds and gatherings wait for readiness). Interaction-triggered requests are outside that
 * set, and so are the first view's pieces of the archives.
 */
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exportSizes, human } from './export-sizes';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = join(root, 'out');
const citiesDir = join(root, '..', '..', 'packages', 'content', 'cities');

if (!existsSync(out)) {
  console.error('✗ no static export in apps/web/out; run pnpm build first');
  process.exit(1);
}

const slugs = readdirSync(citiesDir).filter((slug) =>
  existsSync(join(citiesDir, slug, 'city.json')),
);
const { rows, notes } = exportSizes(out, slugs, join(root, 'public', 'tiles'));

let over = false;
for (const { what, size, budget } of rows) {
  const ok = size < budget;
  over ||= !ok;
  console.log(`${ok ? '✓' : '✗'} ${what}: ${human(size)} of ${human(budget)}`);
}
for (const note of notes) console.log(`· ${note}`);
if (over) process.exit(1);

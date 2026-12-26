import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { canvasChunks, canvasEntries, gzippedChunks } from './chunk-budgets';
import { STARTUP_JSON_BUDGET, startupJsonSize } from './startup-json-budget';
import { assertZodFreeChunks } from './browser-chunks';

const KB = 1024;
const MB = 1024 * KB;
const BUDGETS = {
  initialJs: 250 * KB,
  renderer: 120 * KB,
  canvasAsync: 200 * KB,
  cityHtml: 48 * KB,
  startupJson: STARTUP_JSON_BUDGET,
  pmtiles: 40 * MB,
  processions: 60 * KB,
  emergency: 32 * KB,
  relief: 8 * KB,
  hills: 8 * KB,
  runoff: 60 * KB,
  silt: 16 * KB,
  lay: 8 * KB,
  quarters: 10 * KB,
  greens: 800 * KB,
  houses: 800 * KB,
  beyond: 2 * MB,
  roofs: 8 * KB,
  grounds: 16 * KB,
  gatherings: 8 * KB,
};

export type SizeRow = { what: string; size: number; budget: number };
export const human = (n: number) =>
  n >= MB ? `${(n / MB).toFixed(1)} MB` : `${(n / KB).toFixed(0)} KB`;

/**
 * Every size that has a budget in ARCHITECTURE.md §8, in the static export at `out`. Its tiles are
 * the export's own copy, unless `tiles` names another folder.
 */
export function exportSizes(out: string, slugs: readonly string[], tiles = join(out, 'tiles')) {
  const rows: SizeRow[] = [];
  const notes: string[] = [];
  const chunks = join(out, '_next', 'static', 'chunks');
  assertZodFreeChunks(chunks);
  const rendererChunks = readdirSync(chunks)
    .filter((file) => file.endsWith('.js'))
    .map((file) => ({ path: join(chunks, file), source: readFileSync(join(chunks, file)) }))
    .filter(({ source }) => source.includes('webglcontextlost'));
  if (rendererChunks.length !== 1) {
    throw new Error(`expected one renderer chunk; found ${rendererChunks.length}`);
  }
  const renderer = rendererChunks[0]!;
  const rendererSize = gzipSync(renderer.source).length;

  for (const slug of slugs) {
    const html = readFileSync(join(out, `${slug}.html`), 'utf8');
    const scripts = new Set(
      [...html.matchAll(/<script\b[^>]*>/g)]
        .map((m) => m[0])
        .filter((tag) => !/\snomodule\b/i.test(tag))
        .flatMap((tag) => /\ssrc="([^"]+)"/.exec(tag)?.[1] ?? []),
    );
    if ([...scripts].some((src) => join(out, src) === renderer.path)) {
      throw new Error(`/${slug} renderer is part of initial JS; expected a separate async chunk`);
    }
    let js = 0;
    for (const src of scripts) js += gzipSync(readFileSync(join(out, src))).length;
    rows.push({ what: `/${slug} initial JS (gzipped)`, size: js, budget: BUDGETS.initialJs });
    const entries = canvasEntries(
      out,
      scripts,
      `/_next/static/chunks/${renderer.path.split(/[\\/]/).pop()!}`,
    );
    const async = canvasChunks(out, entries, scripts);
    rows.push({
      what: `/${slug} canvas async JS (gzipped)`,
      size: gzippedChunks(out, async),
      budget: BUDGETS.canvasAsync,
    });
    rows.push({
      what: `/${slug} HTML (raw)`,
      size: Buffer.byteLength(html),
      budget: BUDGETS.cityHtml,
    });
    rows.push({
      what: `/${slug} startup JSON (gzipped)`,
      size: startupJsonSize((suffix) => {
        const file = join(tiles, `${slug}.${suffix}.json`);
        return existsSync(file) ? readFileSync(file) : undefined;
      }),
      budget: BUDGETS.startupJson,
    });
    for (const src of scripts) {
      const source = readFileSync(join(out, src), 'utf8');
      if (source.includes('webglcontextlost') || source.includes('#version 300 es'))
        throw new Error(`/${slug} initial chunk contains the renderer: ${src}`);
    }
    notes.push(`/${slug} canvas async chunks: ${[...async].join(', ')}`);
    rows.push({
      what: `/${slug} renderer chunk (gzipped)`,
      size: rendererSize,
      budget: BUDGETS.renderer,
    });
    notes.push(`/${slug} HTML (gzipped): ${human(gzipSync(html).length)}`);

    const pmtiles = join(tiles, `${slug}.pmtiles`);
    const processions = join(tiles, `${slug}.processions.json`);
    const emergency = join(tiles, `${slug}.emergency.json`);
    const relief = join(tiles, `${slug}.relief.json`);
    const hills = join(tiles, `${slug}.hills.json`);
    const runoff = join(tiles, `${slug}.runoff.json`);
    const silt = join(tiles, `${slug}.silt.json`);
    const lay = join(tiles, `${slug}.lay.json`);
    const quarters = join(tiles, `${slug}.quarters.json`);
    const gatherings = join(tiles, `${slug}.gatherings.json`);
    const roofs = join(tiles, `${slug}.roofs.json`);
    if (existsSync(emergency))
      rows.push({
        what: `${slug}.emergency.json (gzipped)`,
        size: gzipSync(readFileSync(emergency)).length,
        budget: BUDGETS.emergency,
      });
    if (existsSync(relief))
      rows.push({
        what: `${slug}.relief.json (gzipped)`,
        size: gzipSync(readFileSync(relief)).length,
        budget: BUDGETS.relief,
      });
    if (existsSync(hills))
      rows.push({
        what: `${slug}.hills.json (gzipped)`,
        size: gzipSync(readFileSync(hills)).length,
        budget: BUDGETS.hills,
      });
    if (existsSync(runoff))
      rows.push({
        what: `${slug}.runoff.json (gzipped)`,
        size: gzipSync(readFileSync(runoff)).length,
        budget: BUDGETS.runoff,
      });
    if (existsSync(silt))
      rows.push({
        what: `${slug}.silt.json (gzipped)`,
        size: gzipSync(readFileSync(silt)).length,
        budget: BUDGETS.silt,
      });
    if (existsSync(quarters))
      rows.push({
        what: `${slug}.quarters.json (gzipped)`,
        size: gzipSync(readFileSync(quarters)).length,
        budget: BUDGETS.quarters,
      });
    const grounds = join(tiles, `${slug}.grounds.json`);
    if (existsSync(grounds))
      rows.push({
        what: `${slug}.grounds.json (gzipped)`,
        size: gzipSync(readFileSync(grounds)).length,
        budget: BUDGETS.grounds,
      });
    const greens = join(tiles, `${slug}.greens.pmtiles`);
    if (existsSync(greens))
      rows.push({
        what: `${slug}.greens.pmtiles`,
        size: statSync(greens).size,
        budget: BUDGETS.greens,
      });
    const houses = join(tiles, `${slug}.houses.pmtiles`);
    if (existsSync(houses))
      rows.push({
        what: `${slug}.houses.pmtiles`,
        size: statSync(houses).size,
        budget: BUDGETS.houses,
      });
    const beyond = join(tiles, `${slug}.beyond.pmtiles`);
    if (existsSync(beyond))
      rows.push({
        what: `${slug}.beyond.pmtiles`,
        size: statSync(beyond).size,
        budget: BUDGETS.beyond,
      });
    if (existsSync(roofs))
      rows.push({
        what: `${slug}.roofs.json (gzipped)`,
        size: gzipSync(readFileSync(roofs)).length,
        budget: BUDGETS.roofs,
      });
    if (existsSync(lay))
      rows.push({
        what: `${slug}.lay.json (gzipped)`,
        size: gzipSync(readFileSync(lay)).length,
        budget: BUDGETS.lay,
      });
    if (existsSync(gatherings))
      rows.push({
        what: `${slug}.gatherings.json (gzipped)`,
        size: gzipSync(readFileSync(gatherings)).length,
        budget: BUDGETS.gatherings,
      });
    if (existsSync(processions))
      rows.push({
        what: `${slug}.processions.json (gzipped)`,
        size: gzipSync(readFileSync(processions)).length,
        budget: BUDGETS.processions,
      });
    if (existsSync(pmtiles)) {
      rows.push({ what: `${slug}.pmtiles`, size: statSync(pmtiles).size, budget: BUDGETS.pmtiles });
    } else {
      notes.push(`${slug}.pmtiles: not present, not checked`);
    }
  }
  return { rows, notes };
}

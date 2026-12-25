/**
 * `pnpm spots`: picture the city pack's fixed spots (`spots.json`) by day, at night and in rain,
 * before and after a change, and put them side by side.
 *
 *   pnpm spots [--base <revision>] [--spots plaza,river] [--looks day,night,rain]
 *     [--city <slug>] [--scale 2] [--output <folder>]
 *
 * More looks for a change to the sky, only by name: gray, moon, january and august.
 *
 * "Before" is `--base`, or else where this branch left origin/main; "after" is this checkout with
 * its uncommitted edits. For each spot it writes `<spot>.png` (a row for each look: before, after,
 * and what changed in white) and the single pictures. The clock is stopped and chance is seeded, so
 * the same code gives nearly the same picture twice. A picture takes about ten seconds without
 * a graphics card, so name the spots that a change touches; those of `--base` are kept for next time.
 */
import { chromium, type Browser } from '@playwright/test';
import { loadCityPacks } from '@atlas/content';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { git } from '../../../scripts/git';
import { withHeavySlot } from '../../../scripts/heavy-slot';
import { e2ePort } from './e2e-port';
import {
  LOOK_NAMES,
  pick,
  pictureKey,
  shootSpot,
  spotQuery,
  USUAL,
  type Look,
  type Spot,
} from './map-spots';
import { currentExport, revisionExport } from './revision-export';
import { serveExport } from './serve-export';

/** Browsers at once. Each has a graphics process of its own, where most of the time goes. */
const AT_ONCE = Math.min(4, availableParallelism());

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const { values } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: {
    base: { type: 'string' },
    spots: { type: 'string' },
    looks: { type: 'string' },
    city: { type: 'string' },
    scale: { type: 'string', default: '1' },
    output: { type: 'string', default: 'test-results/spots' },
  },
});
const scale = Number(values.scale);
if (!(scale >= 1 && scale <= 3)) throw new Error('--scale takes 1 to 3');
const { packs, errors } = await loadCityPacks(undefined, values.city ? { only: values.city } : {});
if (errors.length) throw new Error(errors.map((e) => `${e.file}: ${e.message}`).join('\n'));
const pack = packs.find((one) => one.spots);
if (!pack) throw new Error('No city pack has a spots.json');
const { city } = pack;
const all = pack.spots!.spots;
const looks = pick('look', LOOK_NAMES, values.looks ?? USUAL.join());
const ids = pick(
  'spot',
  all.map((spot) => spot.id),
  values.spots,
);
const spots = all.filter((spot) => ids.includes(spot.id));
const base = values.base ?? git(root, 'merge-base', 'HEAD', 'origin/main');
const output = resolve(process.env.INIT_CWD ?? root, values.output);

const before = await revisionExport(root, base);
const after = currentExport(root);

/** Before, after and the difference in a row for each look, and the share of each that changed. */
async function sheet(browser: Browser, rows: { before: Buffer; after: Buffer }[]) {
  const page = await browser.newPage();
  try {
    const made = await page.evaluate(
      async (rows) => {
        const pictures = await Promise.all(
          rows.map((row) =>
            Promise.all(
              row.map(async (data) => {
                const image = new Image();
                image.src = `data:image/png;base64,${data}`;
                await image.decode();
                return image;
              }),
            ),
          ),
        );
        const { width, height } = pictures[0]![0]!;
        const gap = 8;
        const canvas = document.createElement('canvas');
        canvas.width = 3 * width + 2 * gap;
        canvas.height = rows.length * (height + gap) - gap;
        const context = canvas.getContext('2d', { willReadFrequently: true })!;
        context.fillStyle = '#555';
        context.fillRect(0, 0, canvas.width, canvas.height);
        const changed = pictures.map(([old, now], row) => {
          const top = row * (height + gap);
          context.drawImage(old!, 0, top);
          context.drawImage(now!, width + gap, top);
          const a = context.getImageData(0, top, width, height).data;
          const b = context.getImageData(width + gap, top, width, height);
          let count = 0;
          for (let i = 0; i < a.length; i += 4) {
            const by = Math.max(
              Math.abs(a[i]! - b.data[i]!),
              Math.abs(a[i + 1]! - b.data[i + 1]!),
              Math.abs(a[i + 2]! - b.data[i + 2]!),
            );
            if (by > 24) count++;
            for (let c = i; c < i + 3; c++) b.data[c] = by > 24 ? 255 : b.data[c]! / 4;
          }
          context.putImageData(b, 2 * (width + gap), top);
          return count / (a.length / 4);
        });
        return { png: canvas.toDataURL('image/png').split(',')[1]!, changed };
      },
      rows.map((row) => [row.before.toString('base64'), row.after.toString('base64')]),
    );
    return { png: Buffer.from(made.png, 'base64'), changed: made.changed };
  } finally {
    await page.close();
  }
}

await withHeavySlot(async () => {
  const port = e2ePort();
  const servers: Awaited<ReturnType<typeof serveExport>>[] = [];
  const browsers: Browser[] = [];
  try {
    for (const [i, directory] of [before, after].entries())
      servers.push(await serveExport(root, port + 700 + i, city.slug, directory));
    for (let i = 0; i < AT_ONCE; i++) browsers.push(await chromium.launch());
    await mkdir(output, { recursive: true });
    await mkdir(`${before}-pictures`, { recursive: true });
    type Shot = { spot: Spot; look: Look; arm: 'before' | 'after' };
    const waiting: Shot[] = spots.flatMap((spot) =>
      looks.flatMap((look) => (['before', 'after'] as const).map((arm) => ({ spot, look, arm }))),
    );
    const pictures = new Map<string, Buffer>();
    const name = ({ spot, look, arm }: Shot) => `${spot.id}-${look}-${arm}.png`;
    const work = async (browser: Browser) => {
      for (let shot = waiting.shift(); shot; shot = waiting.shift()) {
        const { origin } = servers[shot.arm === 'before' ? 0 : 1]!;
        // An earlier commit always looks the same: its pictures are kept beside its export.
        const key = pictureKey({ ...shot, city, scale }, browser.version());
        const kept = shot.arm === 'before' && join(`${before}-pictures`, `${key}.png`);
        const known = kept && existsSync(kept);
        const picture = known
          ? await readFile(kept)
          : await shootSpot(browser, { ...shot, origin, city, scale });
        if (kept && !known) {
          // Whole or not at all: a run can be stopped, and another may be reading.
          const partial = `${kept}.${process.pid}`;
          await writeFile(partial, picture);
          await rename(partial, kept);
        }
        pictures.set(name(shot), picture);
        await writeFile(join(output, name(shot)), picture);
      }
    };
    await Promise.all(browsers.map(work));
    console.log(`\nBefore: ${git(root, 'log', '-1', '--format=%h %s', base)}\nChanged pixels:`);
    for (const spot of spots) {
      const { png, changed } = await sheet(
        browsers[0]!,
        looks.map((look) => ({
          before: pictures.get(name({ spot, look, arm: 'before' }))!,
          after: pictures.get(name({ spot, look, arm: 'after' }))!,
        })),
      );
      await writeFile(join(output, `${spot.id}.png`), png);
      const shares = looks.map((look, i) => `${look} ${(changed[i]! * 100).toFixed(1)}%`);
      console.log(
        `  ${spot.id.padEnd(10)} ${shares.join('  ')}  /${city.slug}?${spotQuery(spot.camera)}`,
      );
    }
    console.log(`With no change at all, expect up to 1%, and 4% in rain.\n${output}`);
  } finally {
    for (const browser of browsers) await browser.close();
    for (const server of servers) server.close();
  }
});

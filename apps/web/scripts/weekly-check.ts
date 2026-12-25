/**
 * `pnpm check:weekly`: is the map slower, bigger or worse tested than a week ago? It runs on
 * GitHub once a week (.github/workflows/weekly-check.yml), changes nothing, and fails only when it
 * could not run at all.
 *
 *   pnpm check:weekly [--base <revision>] [--days <count>] [--runs <count>]
 *     [--previous <report.json>] [--output <report.json>]
 *
 * It builds the site of `--days` ago and today's on the same machine and measures them in turns,
 * because times from two machines don't compare. There is no graphics card, so the times are only
 * good for that comparison: they say nothing about the speed on a phone or a PC. The first week of
 * a month looks back four weeks, so that slow growth shows as well.
 */
import { chromium, type Browser } from '@playwright/test';
import { loadCityPacks } from '@atlas/content';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { appendFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { git } from '../../../scripts/git';
import { withHeavySlot } from '../../../scripts/heavy-slot';
import { readCiHealth } from './ci-health';
import { e2ePort } from './e2e-port';
import { exportSizes } from './export-sizes';
import { openSpot } from './map-spots';
import { currentExport, revisionExport } from './revision-export';
import { serveExport } from './serve-export';
import { timeFrames } from './time-frames';
import { daysBack, weeklyReport, type Timing, type WeeklyInput } from './weekly-report';

const DAY_MS = 86_400_000;
/** Seconds the map runs before its frames are counted, and seconds they are counted for. */
const WARM_UP = 5;
const COUNTED = 15;

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const { values } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: {
    base: { type: 'string' },
    days: { type: 'string' },
    runs: { type: 'string', default: '4' },
    /** The report of the week before, for its flaky tests. */
    previous: { type: 'string' },
    output: { type: 'string', default: 'test-results/weekly-check.json' },
  },
});
/** pnpm runs this in the web app's folder, not where it was called. */
const fromCaller = (path: string) => resolve(process.env.INIT_CWD ?? root, path);
const previous = values.previous && fromCaller(values.previous);
const now = new Date();
const days = Number(values.days ?? daysBack(now));
const runs = Number(values.runs);
if (!(days > 0) || !Number.isInteger(runs) || runs < 2 || runs % 2)
  throw new Error('--days takes a positive number, --runs an even one');
const repo = (/github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(
  git(root, 'remote', 'get-url', 'origin'),
) ?? [])[1];
if (!repo) throw new Error('origin is not a GitHub repository');

const { packs, errors } = await loadCityPacks();
if (errors.length) throw new Error(errors.map((e) => `${e.file}: ${e.message}`).join('\n'));
const pack = packs.find((one) => one.spots);
if (!pack) throw new Error('No city pack has a spots.json');
const { city } = pack;

const head = git(root, 'rev-parse', 'HEAD');
const before = new Date(now.getTime() - days * DAY_MS).toISOString();
const base = values.base
  ? git(root, 'rev-parse', '--verify', `${values.base}^{commit}`)
  : git(root, 'rev-list', '-1', '--first-parent', `--before=${before}`, 'HEAD');
if (!base) throw new Error(`No commit from before ${before}: is this a shallow clone?`);

const input: WeeklyInput = { timings: [], missing: [] };

/** Measure a part; what goes wrong in it must not hide the others. */
async function part(what: string, measure: () => void | Promise<void>) {
  try {
    await measure();
  } catch (error) {
    console.error(error);
    input.missing.push(`${what}: ${String(error).split('\n')[0]!}`);
  }
}

await part('flaky tests', async () => {
  const after = await readCiHealth(repo, new Date(now.getTime() - 7 * DAY_MS), now);
  input.tests = { after };
  // The last report has the week before: GitHub allows too few requests to read both.
  if (previous && existsSync(previous)) {
    const last = JSON.parse(await readFile(previous, 'utf8')) as { input?: WeeklyInput };
    if (last.input?.tests) input.tests.before = last.input.tests.after;
  }
});

/** How long the traffic and the people take to move, on real streets. */
async function simulation(): Promise<Timing[]> {
  const temporary = await mkdtemp(join(tmpdir(), 'atlas-weekly-'));
  try {
    const output = join(temporary, 'world.json');
    const result = spawnSync(
      process.execPath,
      [
        ...['--import', import.meta.resolve('tsx')],
        join(root, 'packages/renderer/scripts/perf-world.ts'),
        ...[`--real=${city.slug}`, '--pan', '--any-lock', `--baseline=${base}`],
        ...[`--runs=${runs}`, `--scratch=${temporary}`, `--output=${output}`],
      ],
      { cwd: root, stdio: ['ignore', 'inherit', 'inherit'] },
    );
    if (result.status !== 0) throw new Error('perf:world failed');
    type Run = { stages: Record<'step' | 'syncFrame', { median: number | null }> };
    const report = JSON.parse(await readFile(output, 'utf8')) as {
      oldRuns: Run[];
      currentRuns: Run[];
    };
    const timing = (what: string, stage: keyof Run['stages']): Timing => {
      const medians = (all: Run[]) => all.flatMap((run) => run.stages[stage].median ?? []);
      return { what, before: medians(report.oldRuns), after: medians(report.currentRuns) };
    };
    return [
      timing('Moving the traffic and the people', 'step'),
      timing('Bringing in new streets while the map is dragged', 'syncFrame'),
    ];
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

/** How long each version takes to open and to draw a frame, at the pack's timed spots. */
async function browserTimes(browser: Browser, origins: readonly [string, string]) {
  const opening: Timing = { what: 'Opening the map', before: [], after: [] };
  const timings = [opening];
  for (const spot of pack!.spots!.spots)
    for (const look of spot.timed ?? []) {
      const drawing: Timing = {
        what: `Drawing a frame: ${spot.id}, ${look}`,
        before: [],
        after: [],
      };
      timings.push(drawing);
      for (let run = 0; run < runs; run++)
        for (const arm of run % 2
          ? (['after', 'before'] as const)
          : (['before', 'after'] as const)) {
          const page = await openSpot(browser, {
            origin: origins[arm === 'before' ? 0 : 1],
            city,
            spot,
            look,
          });
          try {
            // The first frame with the map in it.
            const ready = await page.evaluate(
              () => performance.getEntriesByName('atlas:ready')[0]?.startTime,
            );
            if (ready !== undefined) opening[arm].push(ready);
            await page.waitForTimeout(WARM_UP * 1000);
            drawing[arm].push(await page.evaluate(timeFrames, COUNTED * 1000));
          } finally {
            await page.close();
          }
        }
    }
  return timings;
}

if (base !== head)
  await part('sizes and speed', async () => {
    const exports = [await revisionExport(root, base), currentExport(root)] as const;
    await part('sizes', () => {
      const [old, today] = exports.map((out) => exportSizes(out, [city.slug]).rows);
      input.sizes = { before: old!, after: today! };
    });
    await withHeavySlot(
      async () => {
        await part(
          'traffic and people',
          async () => void input.timings.push(...(await simulation())),
        );
        await part('drawing', async () => {
          const servers: Awaited<ReturnType<typeof serveExport>>[] = [];
          const browser = await chromium.launch();
          try {
            for (const [i, out] of exports.entries())
              servers.push(await serveExport(root, e2ePort() + 700 + i, city.slug, out));
            input.timings.push(
              ...(await browserTimes(browser, [servers[0]!.origin, servers[1]!.origin])),
            );
          } finally {
            await browser.close();
            for (const server of servers) server.close();
          }
        });
      },
      { exclusive: true },
    );
  });

const { worse, fine } = weeklyReport(input);
const since = git(root, 'log', '-1', '--date=short', '--format=%cd (%h)', base);
const title = `${worse.length ? `${worse.length} worse` : 'Nothing got worse'} since ${since}`;
const output = fromCaller(values.output);
await mkdir(dirname(output), { recursive: true });
await writeFile(
  output,
  JSON.stringify({ at: now.toISOString(), base, head, days, worse, fine, input }, null, 2),
);
console.log(`\n${title}`);
for (const line of worse) console.log(`✗ ${line}`);
for (const line of fine) console.log(`· ${line}`);
if (process.env.GITHUB_ACTIONS) {
  // Read back through the API: the annotations of this job.
  const say = (level: string, text: string) =>
    console.log(
      `::${level} title=Weekly check::${text.replace(/%/g, '%25').replace(/\n/g, '%0A')}`,
    );
  say(worse.length ? 'warning' : 'notice', [title, ...worse].join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY)
    await appendFile(
      process.env.GITHUB_STEP_SUMMARY,
      [
        `## ${title}`,
        ...worse.map((line) => `- ❌ ${line}`),
        ...fine.map((line) => `- ${line}`),
        '',
      ].join('\n'),
    );
}

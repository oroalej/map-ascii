import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

/** One attempt of one CI job. */
export type CiJob = {
  id: number;
  name: string;
  /** The commit it checked. */
  sha: string;
  conclusion: string | null;
  /** The names of its steps that failed. */
  failedSteps: string[];
};
export type Annotation = { level: string; path: string; title: string; message: string };
export type CiHealth = {
  runs: number;
  /** Tests that failed and then passed on the same commit, and how often. */
  flaky: { test: string; times: number }[];
  /** Browser test jobs that passed their tests but took longer than their limit. */
  slowShards: number;
};

/** The step of ci.yml that fails when a browser shard takes too long. */
const SHARD_STEP = 'Check browser shard duration';

/** The tests under "N failed" or "N flaky" in Playwright's run summary annotation. */
export function summaryTests(message: string, outcome: 'failed' | 'flaky'): string[] {
  const tests: string[] = [];
  let section = '';
  for (const line of message.split('\n')) {
    const heading = /^\s*\d+ ([a-z ]+?)(?: \(.*\))?\s*$/.exec(line);
    if (heading) section = heading[1]!;
    else if (section === outcome && line.includes('›')) tests.push(testName(line));
  }
  return tests;
}

/** A test's name without what changes when its file is edited: the line it is on. */
export const testName = (line: string) =>
  line
    .trim()
    .replace(/^\d+\)\s*/, '')
    .replace(/:\d+:\d+(?= ›)/, '');

const PLAYWRIGHT_SUMMARY = 'Playwright Run Summary';

/** The tests a job says failed. Playwright lists them in its summary, Vitest gives one each. */
export function failedTests(annotations: readonly Annotation[]): string[] {
  const summary = annotations.find((a) => a.title.includes(PLAYWRIGHT_SUMMARY));
  if (summary) return summaryTests(summary.message, 'failed');
  return [
    ...new Set(
      annotations
        .filter((a) => a.level === 'failure' && /\.test\.tsx?$/.test(a.path))
        .map((a) => `${a.path} › ${a.title}`),
    ),
  ];
}

const jobKey = (job: CiJob) => `${job.sha} ${job.name}`;
const passedJobs = (jobs: readonly CiJob[]) =>
  new Set(jobs.filter((job) => job.conclusion === 'success').map(jobKey));

export function ciHealth(
  runs: number,
  jobs: readonly CiJob[],
  annotations: ReadonlyMap<number, readonly Annotation[]>,
): CiHealth {
  const times = new Map<string, number>();
  const count = (test: string) => times.set(test, (times.get(test) ?? 0) + 1);
  const passed = passedJobs(jobs);
  let slowShards = 0;
  for (const job of jobs) {
    const said = annotations.get(job.id) ?? [];
    for (const { title, message } of said)
      if (title.includes(PLAYWRIGHT_SUMMARY)) summaryTests(message, 'flaky').forEach(count);
    if (job.conclusion !== 'failure') continue;
    if (passed.has(jobKey(job))) failedTests(said).forEach(count);
    if (job.failedSteps.length === 1 && job.failedSteps[0] === SHARD_STEP) slowShards++;
  }
  const flaky = [...times]
    .map(([test, times]) => ({ test, times }))
    .sort((a, b) => b.times - a.times || a.test.localeCompare(b.test));
  return { runs, flaky, slowShards };
}

const exec = promisify(execFile);
async function api<T>(path: string): Promise<T> {
  for (let attempt = 1; ; attempt++)
    try {
      const { stdout } = await exec('gh', ['api', path], { maxBuffer: 64 * 1024 * 1024 });
      return JSON.parse(stdout) as T;
    } catch (error) {
      // GitHub hiccups now and then, and slows down whoever asks a lot.
      if (attempt === 4) throw error;
      await new Promise((done) => setTimeout(done, attempt * 10_000));
    }
}

/** Every page of a list; `gh api --paginate` can stop early. */
async function pages<T>(path: string, items: (page: never) => T[]): Promise<T[]> {
  const all: T[] = [];
  for (let page = 1; ; page++) {
    const next = items(
      await api(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`),
    );
    all.push(...next);
    if (next.length < 100) return all;
  }
}

/** Run `work` on every item, a few at a time. */
async function each<T>(items: readonly T[], work: (item: T) => Promise<void>, atOnce = 8) {
  const waiting = [...items];
  await Promise.all(
    Array.from({ length: atOnce }, async () => {
      for (let item = waiting.shift(); item !== undefined; item = waiting.shift()) await work(item);
    }),
  );
}

type Run = { id: number; event: string; conclusion: string | null; run_attempt: number };
type Job = {
  id: number;
  name: string;
  head_sha: string;
  conclusion: string | null;
  steps?: { name: string; conclusion: string | null }[];
};
type RawAnnotation = {
  annotation_level: string;
  path: string;
  title: string | null;
  message: string | null;
};

/** What CI (ci.yml) went through between two times. Needs `gh`, signed in or with GH_TOKEN. */
export async function readCiHealth(repo: string, from: Date, to: Date): Promise<CiHealth> {
  const when = `${from.toISOString().slice(0, 19)}Z..${to.toISOString().slice(0, 19)}Z`;
  const all = await pages(
    `repos/${repo}/actions/workflows/ci.yml/runs?status=completed&created=${when}`,
    (page: { workflow_runs: Run[] }) => page.workflow_runs,
  );
  // GitHub allows 1,000 requests an hour, so skip what can't tell anything: runs that a newer push
  // replaced, and those of main that passed at once, which have no browser tests.
  const runs = all.filter((run) => run.conclusion !== 'cancelled');
  const jobs: CiJob[] = [];
  await each(
    runs.filter(
      (run) => !(run.event === 'push' && run.conclusion === 'success' && run.run_attempt === 1),
    ),
    async (run) => {
      // Every attempt: a re-run that passes hides the failure before it.
      const attempts = await pages(
        `repos/${repo}/actions/runs/${run.id}/jobs?filter=all`,
        (page: { jobs: Job[] }) => page.jobs,
      );
      for (const { id, name, head_sha, conclusion, steps } of attempts)
        jobs.push({
          id,
          name,
          sha: head_sha,
          conclusion,
          failedSteps: (steps ?? [])
            .filter((step) => step.conclusion === 'failure')
            .map((step) => step.name),
        });
    },
  );
  const annotations = new Map<number, Annotation[]>();
  const passed = passedJobs(jobs);
  const telling = jobs.filter((job) =>
    job.conclusion === 'failure'
      ? passed.has(jobKey(job))
      : // A passed browser job can still list a test that needed its second try.
        job.conclusion === 'success' && /^(browser|e2e)/.test(job.name),
  );
  await each(telling, async (job) => {
    const said = await api<RawAnnotation[]>(`repos/${repo}/check-runs/${job.id}/annotations`);
    annotations.set(
      job.id,
      said.map((a) => ({
        level: a.annotation_level,
        path: a.path,
        title: a.title ?? '',
        message: a.message ?? '',
      })),
    );
  });
  return ciHealth(runs.length, jobs, annotations);
}

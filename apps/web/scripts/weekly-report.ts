import { human, type SizeRow } from './export-sizes';
import type { CiHealth } from './ci-health';

/** A measurement of the same thing in both versions, in ms; more is worse. */
export type Timing = { what: string; before: number[]; after: number[] };
export type WeeklyInput = {
  sizes?: { before: SizeRow[]; after: SizeRow[] };
  timings: Timing[];
  /** This week, and the week before if its report is there. */
  tests?: { before?: CiHealth; after: CiHealth };
  /** Parts that could not be measured, and why. */
  missing: string[];
};

/** How much slower counts: above the spread between two runs of the same code. */
export const SLOWER = 0.2;
/** A download that uses this much of its limit is worth a word when it grows. */
export const NEARLY_FULL = 0.95;
/** And so is one that grew by this much, wherever it stands. */
export const GREW = 0.1;
/** Smaller changes are not worth reading about. */
const LEAST_BYTES = 1024;

export const median = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  return sorted.length % 2
    ? sorted[Math.floor(middle)]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2;
};
const percent = (share: number) => `${share >= 0 ? '+' : ''}${(share * 100).toFixed(0)}%`;

function sizeLines({ before, after }: NonNullable<WeeklyInput['sizes']>) {
  return after.map(({ what, size, budget }) => {
    const old = before.find((row) => row.what === what)?.size;
    const grew = old === undefined ? 0 : size - old;
    const worse =
      size >= budget ||
      (grew >= LEAST_BYTES && (size >= NEARLY_FULL * budget || grew >= GREW * old!));
    const was = old === undefined ? 'new' : `was ${human(old)}`;
    return { worse, text: `${what}: ${human(size)} of ${human(budget)}, ${was}` };
  });
}

function timingLines(timings: readonly Timing[]) {
  return timings.map(({ what, before, after }) => {
    const [old, now] = [median(before), median(after)];
    const change = now / old - 1;
    // Slower in the middle, and no single fast run among the new ones to blame it on the machine.
    const worse = change > SLOWER && Math.min(...after) > Math.min(...before) * (1 + SLOWER / 2);
    return {
      worse,
      text: `${what}: ${percent(change)} (${old.toFixed(0)} to ${now.toFixed(0)} ms)`,
    };
  });
}

/** More often than a busier week alone explains. */
const moreOften = (now: number, runs: number, old: number, oldRuns: number) =>
  now > old && now * oldRuns > old * runs;

function testLines({ before, after }: NonNullable<WeeklyInput['tests']>) {
  const line = (what: string, now: number, old: number) => ({
    // Without a week to compare with, nothing got worse.
    worse: !!before?.runs && moreOften(now, after.runs, old, before.runs),
    text: `${what}: ${now} of ${after.runs} CI runs this week, ${
      before?.runs ? `${old} of ${before.runs} the week before` : 'nothing to compare with yet'
    }`,
  });
  const lines = after.flaky.map(({ test, times }) =>
    line(`Flaky test ${test}`, times, before?.flaky.find((one) => one.test === test)?.times ?? 0),
  );
  if (after.slowShards || before?.slowShards)
    lines.push(
      line('Browser test jobs over their time limit', after.slowShards, before?.slowShards ?? 0),
    );
  return lines;
}

/** Every line of the report, and those that got worse. */
export function weeklyReport(input: WeeklyInput) {
  // A measurement that is gone from one of the versions must not pass for a good one.
  const timed = input.timings.filter(({ before, after }) => before.length && after.length);
  const untimed = input.timings.filter((timing) => !timed.includes(timing));
  const lines = [
    ...(input.sizes ? sizeLines(input.sizes) : []),
    ...timingLines(timed),
    ...(input.tests ? testLines(input.tests) : []),
  ];
  return {
    worse: [
      ...lines.filter((line) => line.worse).map((line) => line.text),
      ...[...input.missing, ...untimed.map(({ what }) => what)].map(
        (what) => `Not measured: ${what}`,
      ),
    ],
    fine: lines.filter((line) => !line.worse).map((line) => line.text),
  };
}

/** How far back to compare: a month in the first week of one, so that slow growth shows too. */
export const daysBack = (today: Date) => (today.getUTCDate() <= 7 ? 28 : 7);

/** `2/5` of the check: share 1 (index 0) has everything but the drawing, the others split that. */
export function parseShare(value: string | undefined) {
  if (value === undefined) return undefined;
  const [, index, of] = /^(\d+)\/(\d+)$/.exec(value) ?? [];
  const [at, count] = [Number(index), Number(of)];
  if (!(count >= 2 && at >= 1 && at <= count))
    throw new Error(`--share takes 1/2 or more shares, not ${value}`);
  return { index: at - 1, draws: count - 1 };
}

/** What one machine measured. */
export type MeasuredShare = { share: string; input: WeeklyInput };

/** Put the shares together, and name those that never came. */
export function joinShares(shares: readonly MeasuredShare[]): WeeklyInput {
  const joined: WeeklyInput = { timings: [], missing: [] };
  for (const { input } of shares) {
    if (input.sizes) joined.sizes = input.sizes;
    if (input.tests) joined.tests = input.tests;
    joined.missing.push(...input.missing);
    for (const { what, before, after } of input.timings) {
      // Every share opens the map, each version as often as the other.
      const same = joined.timings.find((timing) => timing.what === what);
      if (same) {
        same.before.push(...before);
        same.after.push(...after);
      } else joined.timings.push({ what, before: [...before], after: [...after] });
    }
  }
  const count = Number(shares[0]!.share.split('/')[1]);
  for (let i = 1; i <= count; i++)
    if (!shares.some(({ share }) => share === `${i}/${count}`))
      joined.missing.push(`share ${i} of ${count}`);
  return joined;
}

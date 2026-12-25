import { human, type SizeRow } from './export-sizes';
import type { CiHealth } from './ci-health';

/** A measurement of the same thing in both versions, in ms; more is worse. */
export type Timing = { what: string; before: number[]; after: number[] };
export type WeeklyInput = {
  sizes?: { before: SizeRow[]; after: SizeRow[] };
  timings: Timing[];
  tests: { before: CiHealth; after: CiHealth };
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

function testLines({ before, after }: WeeklyInput['tests']) {
  const lines = after.flaky.map(({ test, times }) => {
    const old = before.flaky.find((one) => one.test === test)?.times ?? 0;
    return {
      // More often than the busier week alone explains.
      worse: times > old && times * before.runs >= old * after.runs,
      text: `Flaky test: ${test}, ${times} of ${after.runs} CI runs this week, ${old} of ${before.runs} the week before`,
    };
  });
  if (after.slowShards || before.slowShards)
    lines.push({
      worse: after.slowShards > before.slowShards,
      text: `Browser test jobs over their time limit: ${after.slowShards} this week, ${before.slowShards} the week before`,
    });
  return lines;
}

/** Every line of the report, and those that got worse. */
export function weeklyReport(input: WeeklyInput) {
  const lines = [
    ...(input.sizes ? sizeLines(input.sizes) : []),
    ...timingLines(input.timings),
    ...testLines(input.tests),
  ];
  return {
    worse: [
      ...lines.filter((line) => line.worse).map((line) => line.text),
      ...input.missing.map((what) => `Not measured: ${what}`),
    ],
    fine: lines.filter((line) => !line.worse).map((line) => line.text),
  };
}

/** How far back to compare: a month in the first week of one, so that slow growth shows too. */
export const daysBack = (today: Date) => (today.getUTCDate() <= 7 ? 28 : 7);

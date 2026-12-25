// @vitest-environment node
import { expect, it } from 'vitest';
import { ciHealth, failedTests, summaryTests, type Annotation, type CiJob } from './ci-health';

const summary = (message: string): Annotation => ({
  level: 'notice',
  path: '.github',
  title: '🎭 Playwright Run Summary',
  message,
});
const SOUND = '[chromium] › e2e/smoke.spec.ts › Naga City › Sound is off at first';
const LIFE = '[chromium] › e2e/life.spec.ts › Naga City › follows the Life toggle';
const MIXED = `  1 failed
    [chromium] › e2e/life.spec.ts:14:5 › Naga City › follows the Life toggle 
  1 flaky
    [chromium] › e2e/smoke.spec.ts:523:7 › Naga City › Sound is off at first 
  7 passed (2.0m)`;
const job = (id: number, more: Partial<CiJob> = {}): CiJob => ({
  id,
  name: 'e2e (1)',
  sha: 'a',
  conclusion: 'success',
  failedSteps: [],
  ...more,
});

it('reads the tests of each section of the summary, without their line numbers', () => {
  expect(summaryTests(MIXED, 'failed')).toEqual([LIFE]);
  expect(summaryTests(MIXED, 'flaky')).toEqual([SOUND]);
});

it('names a failed unit test once', () => {
  const failure = {
    level: 'failure',
    path: 'packages/renderer/src/a.test.ts',
    title: 'b',
    message: '',
  };
  expect(failedTests([failure, failure, { ...failure, path: '.github' }])).toEqual([
    'packages/renderer/src/a.test.ts › b',
  ]);
});

it('counts a failure as flaky only when the same commit passed too', () => {
  const failed = summary(MIXED.replace(/ {2}1 flaky\n.*\n/, ''));
  const annotations = new Map([
    [1, [failed]],
    [3, [failed]],
  ]);
  const jobs = [
    job(1, { conclusion: 'failure' }),
    job(2),
    // Fixed by a later commit: a real failure.
    job(3, { conclusion: 'failure', sha: 'b' }),
    job(4, { sha: 'c' }),
  ];
  expect(ciHealth(2, jobs, annotations).flaky).toEqual([{ test: LIFE, times: 1 }]);
});

it('counts a test that needed its second try in a job that passed', () => {
  const said = new Map([[1, [summary(MIXED)]]]);
  expect(ciHealth(1, [job(1)], said).flaky).toEqual([{ test: SOUND, times: 1 }]);
});

it('counts the browser jobs that failed on their time limit alone', () => {
  const slow = 'Check browser shard duration';
  const jobs = [
    job(1, { conclusion: 'failure', failedSteps: [slow] }),
    job(2, { conclusion: 'failure', failedSteps: ['Run pnpm test:e2e', slow] }),
  ];
  expect(ciHealth(2, jobs, new Map()).slowShards).toBe(1);
});

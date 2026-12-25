// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { CiHealth } from './ci-health';
import { daysBack, weeklyReport, type WeeklyInput } from './weekly-report';

const quiet: CiHealth = { runs: 100, flaky: [], slowShards: 0 };
const report = (input: Partial<WeeklyInput>) =>
  weeklyReport({ timings: [], tests: { before: quiet, after: quiet }, missing: [], ...input });
const kb = (n: number) => n * 1024;
const size = (before: number, after: number) => ({
  before: [{ what: 'page', size: kb(before), budget: kb(200) }],
  after: [{ what: 'page', size: kb(after), budget: kb(200) }],
});

describe('weeklyReport', () => {
  it('has nothing to say about a week in which nothing changed', () => {
    const { worse, fine } = report({
      sizes: size(100, 100),
      timings: [{ what: 'drawing', before: [50, 55], after: [54, 51] }],
    });
    expect(worse).toEqual([]);
    expect(fine).toHaveLength(2);
  });

  it.each([
    [100, 105, false],
    [100, 111, true],
    [189, 191, true],
    [195, 195, false],
    [195, 195.5, false],
    [201, 200, true],
    [195, 180, false],
  ])('a download from %d to %d of 200 KB is worse: %s', (before, after, worse) => {
    expect(report({ sizes: size(before, after) }).worse).toHaveLength(worse ? 1 : 0);
  });

  it('passes a new download below its limit', () => {
    const sizes = { before: [], after: size(0, 100).after };
    expect(report({ sizes }).worse).toEqual([]);
  });

  it.each([
    ['slower in every run', [50, 52, 51, 54], [66, 70, 65, 68], true],
    ['within the spread of one machine', [50, 52, 51, 54], [57, 60, 55, 58], false],
    ['slow in some runs only', [50, 52, 51, 54], [51, 90, 88, 70], false],
    ['faster', [66, 70], [50, 52], false],
  ])('%s', (_, before, after, worse) => {
    const timings = [{ what: 'drawing', before, after }];
    expect(report({ timings }).worse).toHaveLength(worse ? 1 : 0);
  });

  it('counts a flaky test as worse when it fails more often than the week before', () => {
    const week = (runs: number, times: number): CiHealth => ({
      runs,
      flaky: times ? [{ test: 'sound', times }] : [],
      slowShards: 0,
    });
    const worse = (before: CiHealth, after: CiHealth) => report({ tests: { before, after } }).worse;
    expect(worse(week(100, 0), week(100, 1))).toHaveLength(1);
    expect(worse(week(100, 2), week(100, 2))).toEqual([]);
    expect(worse(week(100, 2), week(300, 3))).toEqual([]);
    expect(worse(week(0, 0), week(300, 3))).toHaveLength(1);
  });

  it('reports more browser jobs over their time limit, and what was not measured', () => {
    const tests = { before: quiet, after: { ...quiet, slowShards: 2 } };
    expect(report({ tests, missing: ['drawing: no browser'] }).worse).toEqual([
      'Browser test jobs over their time limit: 2 this week, 0 the week before',
      'Not measured: drawing: no browser',
    ]);
  });
});

it('looks back four weeks in the first week of a month', () => {
  expect(daysBack(new Date('2027-01-04T00:00:00Z'))).toBe(28);
  expect(daysBack(new Date('2027-01-11T00:00:00Z'))).toBe(7);
});

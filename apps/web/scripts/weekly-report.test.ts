// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { CiHealth } from './ci-health';
import { daysBack, joinShares, parseShare, weeklyReport, type WeeklyInput } from './weekly-report';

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

  it('says so when a measurement is gone from one version', () => {
    const timings = [{ what: 'Opening the map', before: [1050], after: [] }];
    expect(report({ timings })).toEqual({ worse: ['Not measured: Opening the map'], fine: [] });
  });

  it.each([
    ['a new one', [100, 0], [100, 1], true],
    ['as often as before', [100, 2], [100, 2], false],
    ['more only because the week was busier', [40, 1], [340, 8], false],
    ['more than the busier week explains', [100, 1], [200, 5], true],
    ['nothing to compare with', [0, 0], [300, 3], false],
  ])('flaky tests and slow browser jobs: %s', (_, before, after, worse) => {
    const week = ([runs, times]: number[]): CiHealth => ({
      runs: runs!,
      flaky: times ? [{ test: 'sound', times }] : [],
      slowShards: times!,
    });
    const tests = { before: week(before), after: week(after) };
    expect(report({ tests }).worse).toHaveLength(worse ? 2 : 0);
  });

  it('lists the tests of a first week without calling them worse', () => {
    const after = { runs: 9, flaky: [{ test: 'sound', times: 1 }], slowShards: 0 };
    expect(report({ tests: { after } })).toEqual({
      worse: [],
      fine: ['Flaky test sound: 1 of 9 CI runs this week, nothing to compare with yet'],
    });
  });

  it('reports what was not measured', () => {
    expect(report({ missing: ['drawing: no browser'] }).worse).toEqual([
      'Not measured: drawing: no browser',
    ]);
  });
});

it('looks back four weeks in the first week of a month', () => {
  expect(daysBack(new Date('2027-01-04T00:00:00Z'))).toBe(28);
  expect(daysBack(new Date('2027-01-11T00:00:00Z'))).toBe(7);
});

describe('the shares of a check', () => {
  const opening = (before: number, after: number) => ({
    what: 'Opening the map',
    before: [before],
    after: [after],
  });
  const plaza = { what: 'plaza', before: [50], after: [51] };

  it('names a share, and refuses one that is not there', () => {
    expect(parseShare(undefined)).toBeUndefined();
    expect(parseShare('1/5')).toEqual({ index: 0, draws: 4 });
    expect(parseShare('5/5')).toEqual({ index: 4, draws: 4 });
    for (const wrong of ['0/5', '6/5', '1/1', '2', 'a/b'])
      expect(() => parseShare(wrong)).toThrow('--share');
  });

  it('joins what each measured', () => {
    const sizes = size(100, 100);
    const joined = joinShares([
      { share: '1/3', input: { sizes, tests: { after: quiet }, timings: [], missing: ['tests'] } },
      { share: '2/3', input: { timings: [opening(100, 110), plaza], missing: [] } },
      { share: '3/3', input: { timings: [opening(140, 150)], missing: [] } },
    ]);
    expect(joined).toEqual({
      sizes,
      tests: { after: quiet },
      timings: [{ what: 'Opening the map', before: [100, 140], after: [110, 150] }, plaza],
      missing: ['tests'],
    });
  });

  it('says which share never came', () => {
    const { missing } = joinShares([{ share: '2/3', input: { timings: [plaza], missing: [] } }]);
    expect(missing).toEqual(['share 1 of 3', 'share 3 of 3']);
  });
});

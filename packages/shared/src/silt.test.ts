import { expect, it } from 'vitest';
import { isSilt, siltLine, siltSteps, type SiltReach } from './silt';

const line = siltSteps([
  [123.2, 13.6],
  [123.2001, 13.6002],
]);
const reach: SiltReach = {
  line,
  half: [50, 60],
  own: { from: -40, part: 1 },
  joins: { from: 900, part: 0.5, bank: -1, share: 0.3, since: 0 },
  ends: true,
};

it('keeps a line in whole steps, and finds its points again', () => {
  expect(line.slice(2)).toEqual([10, 20]);
  const [a, b] = siltLine({ line });
  expect(a![0]).toBeCloseTo(123.2, 6);
  expect(b![1]).toBeCloseTo(13.6002, 6);
});

it('takes rivers that are muddy, that another joins, and clear ones', () => {
  const { own, joins, ends, ...clear } = reach;
  for (const good of [
    reach,
    clear,
    { ...clear, own },
    { ...clear, joins },
    { ...clear, own, ends },
  ])
    expect(isSilt({ reaches: [good] })).toBe(true);
});

it('refuses what the map could not draw', () => {
  const broken = [
    { line: [0, 0] },
    { line: [0.5, 0, 1, 1] },
    { half: [50] },
    { half: [50, 0] },
    { own: { from: 0, part: 0 } },
    { own: { from: 0.5, part: 1 } },
    { joins: { ...reach.joins, bank: 0 } },
    { joins: { ...reach.joins, share: 1.2 } },
    { joins: { ...reach.joins, since: -1 } },
    { ends: false },
  ];
  for (const part of broken) expect(isSilt({ reaches: [{ ...reach, ...part }] })).toBe(false);
  for (const value of [null, {}, { reaches: {} }, { reaches: [null] }])
    expect(isSilt(value)).toBe(false);
});

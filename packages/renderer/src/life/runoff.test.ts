import { expect, it } from 'vitest';
import { RUNOFF, stepFlow, type Flow } from './runoff';

const DRY: Flow = { small: 0, large: 0 };
const FULL: Flow = { small: 1, large: 1 };
const [FIRST, ALL] = RUNOFF.rain;

/** Every state on the way through `seconds` of rain as hard as `rain`, a tenth of one apart. */
const through = (seconds: number, rain: number, from: Flow, step = 0.1) => {
  const states = [from];
  for (let i = 0; i < Math.round(seconds / step); i++)
    states.push(stepFlow(states.at(-1), rain, step));
  return states;
};
const after = (...args: Parameters<typeof through>) => through(...args).at(-1)!;
/** Seconds of it until `done`. */
const until = (rain: number, from: Flow, done: (flow: Flow) => boolean) =>
  through(600, rain, from).findIndex(done) / 10;

it('opens as it would be by then', () => {
  expect(stepFlow(undefined, 1, 0)).toEqual(FULL);
  expect(stepFlow(undefined, 0, 0)).toEqual(DRY);
  const { small, large } = stepFlow(undefined, (FIRST + ALL) / 2, 0);
  expect([small, large]).toEqual([expect.closeTo(0.5), expect.closeTo(0.5)]);
});

it('takes hard rain: none of it runs in less', () => {
  for (const rain of [0, 0.3, FIRST]) {
    expect(stepFlow(undefined, rain, 0)).toEqual(DRY);
    expect(after(300, rain, DRY)).toEqual(DRY);
  }
  expect(after(5, FIRST + 0.05, DRY).small).toBeGreaterThan(0);
});

it('fills the small ones over the time it says, and the large ones behind them', () => {
  expect(after(RUNOFF.rise / 2, 1, DRY).small).toBeCloseTo(0.5, 2);
  expect(until(1, DRY, ({ small }) => small === 1)).toBeCloseTo(RUNOFF.rise, 0);
  const states = through(RUNOFF.rise + RUNOFF.lag, 1, DRY);
  for (const [i, { small, large }] of states.entries()) {
    if (i) expect(large).toBeLessThan(small);
    if (i) expect(large).toBeGreaterThan(states[i - 1]!.large);
  }
  // By the time it takes them, they are as good as full too.
  expect(states[10 * RUNOFF.rise]!.large).toBeLessThan(0.8);
  expect(states.at(-1)!.large).toBeGreaterThan(0.95);
});

it('runs off after it to nothing at all, the small ones first', () => {
  const small = until(0, FULL, (flow) => flow.small === 0);
  const large = until(0, FULL, (flow) => flow.large === 0);
  expect(small).toBeCloseTo(RUNOFF.fall, 0);
  expect(large).toBeGreaterThan(small);
  expect(large).toBeLessThan(small + 3 * RUNOFF.lag);
  for (const flow of through(small, 0, FULL).slice(1))
    expect(flow.large).toBeGreaterThan(flow.small);
  // Whoever was away for an hour finds none.
  expect(stepFlow(FULL, 0, 3600)).toEqual(DRY);
  expect(stepFlow(DRY, 1, 3600)).toEqual(FULL);
});

it('fills them in part in rain that is only just hard enough, from either side', () => {
  const rain = FIRST + (ALL - FIRST) * 0.3;
  for (const from of [DRY, FULL]) {
    const { small, large } = after(300, rain, from);
    expect(small).toBeCloseTo(0.3);
    expect(large).toBeCloseTo(0.3);
  }
});

it('stays between none and full whatever the rain and the pace of the frames', () => {
  let flow: Flow | undefined;
  const steps = [0, 0.016, 0.1, 3, 40, 500];
  for (let i = 0; i < 2000; i++) {
    // Rain that swings, now and then past what there is.
    flow = stepFlow(flow, 0.6 + 0.6 * Math.sin(i / 17), steps[(i * 7) % steps.length]!);
    for (const full of [flow.small, flow.large]) {
      expect(full).toBeGreaterThanOrEqual(0);
      expect(full).toBeLessThanOrEqual(1);
    }
  }
});

it('runs the same in a few long steps as in many short ones', () => {
  const [short, long] = [after(30, 1, DRY, 0.02), after(30, 1, DRY, 0.5)];
  expect(long.small).toBeCloseTo(short.small);
  expect(long.large).toBeCloseTo(short.large, 1);
});

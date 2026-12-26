import { expect, it } from 'vitest';
import { Balance, FAMILY } from './balance';
import { LOOP_NAMES, RECORDED_LOOPS, type LoopName } from './synth';

const levels = (gains: Partial<Record<LoopName, number>>) =>
  new Map(Object.entries(gains).map(([name, gain]) => [name as LoopName, { gain, pan: 0 }]));
/** What the loops come to, by name. */
const heard = (gains: Partial<Record<LoopName, number>>, balance = new Balance()) =>
  Object.fromEntries([...balance.loops(levels(gains))].map(([name, { gain }]) => [name, gain]));

it('knows the place of every loop', () => {
  for (const name of [...LOOP_NAMES, ...RECORDED_LOOPS]) expect(FAMILY[name], name).toBeDefined();
});

it('leaves one or two sounds as they are', () => {
  expect(heard({ crickets: 0.1 })).toEqual({ crickets: 0.1 });
  const { homes, tricycle } = heard({ homes: 0.12, tricycle: 0.12 });
  expect(homes).toBeCloseTo(0.9 * 0.12);
  expect(tricycle).toBeCloseTo(homes!);
});

it('lets the loudest of a busy street lead, and the rest sink under it', () => {
  const din = { crowd: 0.16, motorcycle: 0.1, cicadas: 0.08, leaves: 0.08, water: 0.06 };
  const out = heard(din);
  expect(out.crowd).toBeGreaterThan(0.95 * din.crowd);
  expect(out.motorcycle).toBeLessThan(0.8 * din.motorcycle);
  for (const name of ['cicadas', 'leaves', 'water'] as const)
    expect(out[name]).toBeLessThan(0.45 * din[name]);
  // None is left out: a tune would begin anew.
  expect(Object.values(out).every((gain) => gain > 0)).toBe(true);
});

it('changes who leads without a step', () => {
  let last: number | undefined;
  for (let gain = 0; gain <= 0.3; gain += 0.005) {
    const { crowd } = heard({ crowd: 0.15, motorcycle: gain, cicadas: 0.1 });
    if (last !== undefined) expect(Math.abs(crowd! - last)).toBeLessThan(0.006);
    last = crowd;
  }
});

it('takes the rain for one sound, whatever it falls on', () => {
  const rain = { rain: 0.2, tinRoof: 0.15, rainLeaves: 0.15, rainStreet: 0.14 };
  expect(heard(rain)).toEqual(rain);
});

it('has the wind make room for what has more to say', () => {
  const { wind, homes } = heard({ wind: 0.14, homes: 0.14 });
  expect(wind).toBeLessThan(0.8 * homes!);
});

it('plays a call softer among others, and not at all where it would be lost', () => {
  const balance = new Balance();
  expect(balance.admit('meow', 0.15, 0, 1)?.gain).toBe(0.15);
  balance.loops(levels({ crowd: 0.16, tricycle: 0.12 }));
  const meow = balance.admit('meow', 0.15, 10, 1)!.gain;
  expect(meow).toBeLessThan(0.13);
  expect(meow).toBeGreaterThan(0.06);
  // One that is much louder is heard as it is.
  expect(balance.admit('rooster', 0.4, 20, 1)?.gain).toBeCloseTo(0.4, 2);
  balance.admit('vendorCall', 0.3, 30, 2);
  balance.admit('greeting', 0.3, 30, 2);
  expect(balance.admit('coo', 0.05, 30.5, 1)).toBeUndefined();
  expect(balance.admit('meow', 0.15, 34, 1)).toBeDefined();
});

it('thins out one sound that comes again and again, and never a beat', () => {
  const howls = new Balance();
  const heardOf = Array.from({ length: 8 }, (_, i) => howls.admit('howl', 0.1, i / 2, 2));
  expect(heardOf[0]?.gain).toBe(0.1);
  expect(heardOf[1]!.gain).toBeLessThan(0.08);
  expect(heardOf.filter(Boolean).length).toBeLessThan(5);
  expect(howls.admit('howl', 0.1, 20, 2)?.gain).toBe(0.1);
  const steps = new Balance();
  for (let i = 0; i < 8; i++)
    expect(steps.admit(i % 2 ? 'stepTile' : 'stepGrass', 0.1, i / 2, 1)?.gain).toBe(0.1);
});

it('hears a call right here over the same ones far off, and over a whole flock', () => {
  const balance = new Balance();
  for (let i = 0; i < 4; i++) balance.admit('bark', 0.01, i / 2, 1);
  expect(balance.admit('bark', 0.3, 2, 1)?.gain).toBeCloseTo(0.3, 2);
  // Five that fly up are one sound, and one of them scolds.
  for (let i = 0; i < 5; i++) balance.admit('wingsSmall', 0.2, 10 + i / 20, 1);
  expect(balance.admit('chirp', 0.12, 10.3, 1)?.gain).toBeGreaterThan(0.07);
});

it('forgets what was ended before it began', () => {
  const balance = new Balance();
  const late = balance.admit('bark', 0.3, 2, 1)!;
  late.to = 1;
  expect(balance.admit('bark', 0.3, 2, 1)?.gain).toBe(0.3);
});

it('keeps a purr as it is, for whoever pets the cat', () => {
  const din = { purr: 0.1, crowd: 0.2, tricycle: 0.2, videoke: 0.2 };
  expect(heard(din).purr).toBe(0.1);
});

it('has all else dip under what leads, and come back after it', () => {
  const balance = new Balance();
  const under = (now: number) => balance.dips(now, now)[0]!.level;
  balance.loops(levels({ crowd: 0.3, tricycle: 0.3, mall: 0.3, crickets: 0.3 }));
  expect(under(0)).toBe(1);
  // A click is answered in full, however busy the place is.
  expect(balance.admit('greeting', 0.2, 1, 1.5, true)?.gain).toBe(0.2);
  // It says so ahead of time.
  const dips = balance.dips(0.8, 3);
  expect(dips.map(({ at }) => at)).toEqual([0.8, 1, 2.5]);
  expect(dips[1]!.level).toBeLessThan(0.7);
  expect([dips[0]!.level, dips[2]!.level]).toEqual([1, 1]);
  // A long roll of thunder leads only at first, and a far bell hardly does.
  balance.admit('thunder', 0.8, 10, 12);
  expect(under(11)).toBeCloseTo(0.55);
  expect(under(16)).toBe(1);
  balance.admit('bell', 0.03, 30, 4);
  expect(under(30)).toBeGreaterThan(0.9);
  // One that is cut short lets go at once.
  const cut = balance.admit('skid', 0.3, 40, 5)!;
  expect(under(40.5)).toBeLessThan(0.6);
  cut.to = 40.6;
  expect(under(40.7)).toBe(1);
});

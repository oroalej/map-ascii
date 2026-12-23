import type { ShowersConfig } from '@atlas/shared';
import { expect, it } from 'vitest';
import { showerAt, showerChance, showersBetween, SHOWERS } from './showers';

const { slot, shortest, longest, drizzle, gather, clear, front } = SHOWERS;
const showers: ShowersConfig = {
  rainyDays: [19, 13, 12, 8, 10, 12, 15, 12, 15, 21, 23, 23],
  source: 'test',
};
const first = Math.ceil(Date.UTC(2026, 11, 1) / 1000 / slot);
/** A slot's weather, second by second. */
const weather = (k: number, chance: number, seed = 5) =>
  Array.from({ length: slot }, (_, s) =>
    showerAt(new Date((k * slot + s) * 1000), seed, () => chance),
  );

it('makes showers as common as the days with rain say, and never certain', () => {
  const chances = showers.rainyDays.map((_, i) => showerChance(showers, i + 1));
  // Fewest in April, most in November, and December far wetter than April.
  expect(chances.indexOf(Math.min(...chances))).toBe(3);
  expect(chances.indexOf(Math.max(...chances))).toBe(10);
  expect(chances[11]! / chances[3]!).toBeGreaterThan(3);
  const every = (days: number) => ({ rainyDays: Array<number>(12).fill(days), source: 'test' });
  expect(showerChance(every(0), 6)).toBeCloseTo(0);
  // Twelve months of 31 days with rain fit no short month.
  for (const month of [1, 2, 4]) expect(showerChance(every(31), month)).toBe(SHOWERS.most);
  expect(showerChance(undefined, 12)).toBe(0);
});

it('shows ten minutes of a wet month a shower more often than not, and a dry month seldom', () => {
  const seen = (month: number) => {
    const chance = showerChance(showers, month);
    let hits = 0;
    const visits = 1500;
    for (let i = 0; i < visits; i++)
      for (let s = 0; s <= 600; s += 60)
        if (showerAt(new Date((first * slot + i * 1777 + s) * 1000), 5, () => chance)?.rain) {
          hits++;
          break;
        }
    return hits / visits;
  };
  expect(seen(12)).toBeGreaterThan(0.5);
  expect(seen(4)).toBeLessThan(0.2);
  expect(seen(4)).toBeGreaterThan(0.05);
});

it('fills the share of slots it is asked to, evenly', () => {
  const wet = Array.from({ length: 2000 }, (_, i) =>
    [0.25, 0.5, 0.75].some((part) =>
      showerAt(new Date((first + i + part) * slot * 1000), 5, () => 0.5),
    ),
  );
  for (const from of [0, 500, 1000, 1500]) {
    const share = wet.slice(from, from + 500).filter(Boolean).length / 500;
    expect(share).toBeGreaterThan(0.35);
    expect(share).toBeLessThan(0.55);
  }
});

it('rains for minutes at one strength, under clouds that come first and leave last', () => {
  const strengths = new Set<number>();
  for (let k = first; k < first + 60; k++) {
    const seconds = weather(k, 1);
    const wet = seconds.flatMap((now, s) => (now?.rain ? [s] : []));
    expect(wet.length).toBeGreaterThanOrEqual(shortest);
    expect(wet.length).toBeLessThanOrEqual(longest + 1);
    expect(wet.at(-1)! - wet[0]!).toBe(wet.length - 1);
    const rain = new Set(wet.map((s) => seconds[s]!.rain));
    expect(rain.size).toBe(1);
    strengths.add([...rain][0]!);
    // Overcast from the first drops to the last, and clear again before the next slot.
    for (const s of wet) expect(seconds[s]!.clouds).toBe(1);
    expect(seconds[wet[0]! - gather / 2]!.clouds).toBeCloseTo(0.5, 1);
    expect(seconds[wet.at(-1)! + clear / 2]!.clouds).toBeCloseTo(0.5, 1);
    expect(seconds[0]?.clouds ?? 0).toBeLessThan(0.05);
    expect(seconds[slot - 1]?.clouds ?? 0).toBeLessThan(0.05);
    expect(seconds[wet[0]!]!.front).toBeGreaterThan(0.95);
    expect(seconds[wet[0]! + front + 1]!.front).toBe(0);
    for (let s = 1; s < slot; s++)
      expect(
        Math.abs((seconds[s]?.clouds ?? 0) - (seconds[s - 1]?.clouds ?? 0)),
      ).toBeLessThanOrEqual(1 / gather + 1e-9);
  }
  expect(Math.min(...strengths)).toBeGreaterThanOrEqual(drizzle);
  expect(Math.max(...strengths)).toBeLessThanOrEqual(1);
  expect(strengths.size).toBeGreaterThan(50);
});

it('is the same for the same moment and city, and another city has its own', () => {
  const showersOf = (seed: number) =>
    Array.from({ length: 40 }, (_, i) =>
      showerAt(new Date((first + i / 4) * slot * 1000), seed, () => 0.6),
    );
  expect(showersOf(5)).toEqual(showersOf(5));
  expect(showersOf(5)).not.toEqual(showersOf(6));
});

it('asks for the chance at the start of the slot, so a new month cuts no shower short', () => {
  const at: number[] = [];
  for (const s of [0, 300, slot - 1])
    showerAt(new Date((first * slot + s) * 1000), 5, (start) => at.push(start.getTime()));
  expect(at).toEqual([first * slot * 1000, first * slot * 1000, first * slot * 1000]);
});

it('tells when each shower falls ahead of time, to the second, and in order', () => {
  const chance = () => 0.5;
  const from = first * slot;
  const falls = showersBetween(from, from + 40 * slot - 1, 5, chance);
  expect(falls.length).toBeGreaterThan(10);
  falls.forEach((fall, i) => {
    expect(fall.from).toBeGreaterThan(i ? falls[i - 1]!.to : from);
    const rainAt = (seconds: number) => showerAt(new Date(seconds * 1000), 5, chance)?.rain ?? 0;
    expect(rainAt(fall.from - 0.5)).toBe(0);
    expect(rainAt(fall.from + 0.5)).toBeGreaterThan(0);
    expect(rainAt(fall.to - 0.5)).toBeGreaterThan(0);
    expect(rainAt(fall.to + 0.5)).toBe(0);
  });
  // And nothing rains that it did not tell of.
  const wet = (seconds: number) => falls.some((fall) => seconds >= fall.from && seconds < fall.to);
  for (let at = from + 0.5; at < from + 40 * slot; at += 37)
    expect(!!showerAt(new Date(at * 1000), 5, chance)?.rain).toBe(wet(at));
});

import { RAIN_KINDS, type RainKind, type ShowersConfig } from '@atlas/shared';
import { expect, it } from 'vitest';
import {
  chosenRain,
  gloomOf,
  rainKindOf,
  RAINS,
  showerAt,
  showerChance,
  showersBetween,
  skyUnder,
  SHOWERS,
} from './showers';

const { slot, shortest, longest, gather, clear, front } = SHOWERS;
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
  const kinds = new Set<RainKind>();
  for (let k = first; k < first + 60; k++) {
    const seconds = weather(k, 1);
    const wet = seconds.flatMap((now, s) => (now?.rain ? [s] : []));
    expect(wet.length).toBeGreaterThanOrEqual(shortest);
    expect(wet.length).toBeLessThanOrEqual(longest + 1);
    expect(wet.at(-1)! - wet[0]!).toBe(wet.length - 1);
    const rain = new Set(wet.map((s) => seconds[s]!.rain));
    expect(rain.size).toBe(1);
    strengths.add([...rain][0]!);
    // One kind from its first cloud to its last, as hard and as long as those are.
    const all = new Set(seconds.flatMap((now) => (now ? [now.kind] : [])));
    expect(all.size).toBe(1);
    const [kind] = [...all] as [RainKind];
    kinds.add(kind);
    const { clouds, lasts, front: gust } = RAINS[kind];
    expect([...rain][0]).toBeGreaterThanOrEqual(RAINS[kind].rain[0]);
    expect([...rain][0]).toBeLessThanOrEqual(RAINS[kind].rain[1]);
    expect(wet.length).toBeGreaterThanOrEqual(lasts[0]);
    expect(wet.length).toBeLessThanOrEqual(lasts[1] + 1);
    // Overcast from the first drops to the last, and clear again before the next slot.
    for (const s of wet) expect(seconds[s]!.clouds).toBe(clouds);
    expect(seconds[wet[0]! - gather / 2]!.clouds / clouds).toBeCloseTo(0.5, 1);
    expect(seconds[wet.at(-1)! + clear / 2]!.clouds / clouds).toBeCloseTo(0.5, 1);
    expect(seconds[0]?.clouds ?? 0).toBeLessThan(0.05);
    expect(seconds[slot - 1]?.clouds ?? 0).toBeLessThan(0.05);
    expect(seconds[wet[0]!]!.front).toBeGreaterThanOrEqual(0.95 * gust);
    expect(seconds[wet[0]! + front + 1]!.front).toBe(0);
    for (let s = 1; s < slot; s++)
      expect(
        Math.abs((seconds[s]?.clouds ?? 0) - (seconds[s - 1]?.clouds ?? 0)),
      ).toBeLessThanOrEqual(1 / gather + 1e-9);
  }
  expect(kinds.size).toBe(RAIN_KINDS.length);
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

it('takes the kinds of a month from the city, and has its own mix for one that says none', () => {
  const only = (kind: RainKind): ShowersConfig => ({
    ...showers,
    kinds: {
      shares: Object.fromEntries(
        RAIN_KINDS.map((one) => [one, Array<number>(12).fill(one === kind ? 1 : 0)]),
      ) as Record<RainKind, number[]>,
      source: 'test',
    },
  });
  for (const kind of RAIN_KINDS)
    for (const roll of [0, 0.3, 0.999]) expect(rainKindOf(only(kind), 7, roll)).toBe(kind);
  const drawn = Array.from({ length: 1000 }, (_, i) => rainKindOf(undefined, 7, i / 1000));
  for (const kind of RAIN_KINDS)
    expect(drawn.filter((one) => one === kind).length / 1000).toBeCloseTo(SHOWERS.mix[kind], 2);
});

it('has no two kinds that rain equally hard, for all who go by that alone', () => {
  const ranges = Object.values(RAINS)
    .map(({ rain }) => rain)
    .sort(([a], [b]) => a - b);
  ranges.slice(1).forEach(([from], i) => expect(from).toBeGreaterThan(ranges[i]![1]));
});

it('rains in sunshine only while the sun is up, and drizzles without it', () => {
  const sunshower = () => 'sunshower' as const;
  const at = (s: number, sunny: boolean) =>
    showerAt(new Date((first * slot + s) * 1000), 5, () => 1, sunshower, sunny);
  let s = 0;
  while (!at(s, true)?.rain) s++;
  expect(at(s, true)).toMatchObject({ kind: 'sunshower', front: 0 });
  const sunny = at(s, true)!;
  expect(sunny.clouds).toBeLessThan(0.5);
  // However cloudy it was, the sun is out over it.
  expect(skyUnder(sunny, 0.9)).toBeCloseTo(sunny.clouds);
  expect(skyUnder(sunny, 0.1)).toBeCloseTo(0.1);
  expect(skyUnder({ ...sunny, clouds: sunny.clouds / 2 }, 0.8)).toBeCloseTo(0.5);
  expect(skyUnder({ ...sunny, kind: 'steady' }, 0.9)).toBe(0.9);
  const dark = at(s, false)!;
  expect(dark).toMatchObject({ kind: 'drizzle', clouds: 1 });
  expect(dark.rain).toBeLessThanOrEqual(RAINS.drizzle.rain[1]);
  // It takes none of the light, and the others the more the harder they come down.
  expect(gloomOf('sunshower', 0.36)).toBe(0);
  const gloom = (['drizzle', 'steady', 'downpour'] as const).map((kind) => gloomOf(kind, 1));
  expect(gloom).toEqual([...gloom].sort());
  expect(gloomOf('downpour', 0)).toBe(0);
  // A storm's rain, of which no shower knows the kind, is as dark as it is hard.
  expect(gloomOf(undefined, 1)).toBe(1);
});

it('keeps the rain a visitor chose at its hardest', () => {
  for (const kind of RAIN_KINDS)
    expect(chosenRain(kind, true)).toMatchObject({ kind, rain: RAINS[kind].rain[1], front: 0 });
  expect(chosenRain('sunshower', false).kind).toBe('drizzle');
});

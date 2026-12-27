import { describe, expect, it, vi } from 'vitest';
import { STAMPS, type StampKind } from '../drawings/furniture';
import type { StreetFixture } from '../life/fixtures';
import { signalIdentity, type SignalOffsets, type SignalShift } from '../life/signals';
import type { Sight } from '../street-heads';
import { pressed, SPARKS, sparks, TrafficLights, type SignalFixture } from './signal';
import { marksAt } from './testing';
import type { Pen } from './touches';

const at = (x: number, y: number) =>
  ({ base: [x, y], tip: [x + 5, y], forward: [x, y + 1], right: [x + 1, y] }) as const;
const head = (x: number, y: number, more: Partial<SignalFixture> = {}) =>
  ({
    ...at(x, y),
    kind: 'signal',
    seed: 1,
    group: 'a',
    midBlock: false,
    ...more,
  }) as unknown as SignalFixture;
/** A degree is a px here, and a character 8 by 14 of them. */
const sight = (meters: number, walk = true): Sight => ({
  seen: ([x, y], high) => [x, y - 10 * high],
  box: [8, 14],
  meters,
  leans: false,
  walk,
});
const NEAR = sight(0.08); // two rows of three characters
const MARK = sight(0.15); // one mark
const FAR = sight(1); // where only what shines is drawn

describe('a click on a traffic light', () => {
  const reach = (from: Sight, finger: boolean, kind: SignalFixture['kind'] = 'signal') => {
    const lights = new TrafficLights();
    const fixtures = [head(100, 100, { kind })];
    const under = (x: number, y: number) =>
      lights.under(fixtures, [x, y], from, finger, () => undefined);
    const last = (dx: number, dy: number) => {
      let px = 0;
      while (under(100 + dx * (px + 1), 100 + dy * (px + 1))) px++;
      return px;
    };
    return { under, sides: [last(-1, 0), last(1, 0), last(0, -1), last(0, 1)] };
  };

  it('is on it as far as it is drawn and a little further, for a finger more so', () => {
    // It stands on the middle of its last row: a character and a half each way, and a row above.
    expect(reach(NEAR, false).sides).toEqual([22, 22, 31, 17]);
    expect(reach(NEAR, true).sides).toEqual([32, 32, 41, 27]);
    // From where it is a mark, and within so many meters.
    expect(reach(MARK, false).sides).toEqual([14, 14, 17, 17]);
    expect(reach(MARK, true).sides).toEqual([24, 24, 27, 27]);
    expect(reach(FAR, true).sides).toEqual([16, 16, 19, 19]);
    expect(reach(NEAR, false, 'pedestrian-signal').sides).toEqual([14, 14, 17, 17]);
  });

  it('is on none that is not drawn from so far out', () => {
    expect(reach(FAR, false, 'pedestrian-signal').under(100, 100)).toBeUndefined();
    expect(reach(FAR, false).under(100, 100)).toBeDefined();
    // Low quality has none for people.
    expect(reach(sight(0.08, false), true, 'pedestrian-signal').under(100, 100)).toBeUndefined();
    expect(reach(sight(0.08, false), true).under(100, 100)).toBeDefined();
  });

  it('is up on its post where the map leans, and not at its foot', () => {
    const lights = new TrafficLights();
    const under = (kind: SignalFixture['kind'], y: number, stands?: boolean) =>
      lights.under([head(100, 100, { kind })], [100, y], { ...NEAR, leans: true, stands }, false, () => undefined); // prettier-ignore
    expect(under('signal', 100 - 46)?.on).toBe(true);
    expect(under('pedestrian-signal', 100 - 26)?.on).toBe(true);
    expect(under('signal', 100)).toBeUndefined();
    expect(under('signal', 100 - 46, false)?.on).toBe(false);
    expect(under('signal', 100 - 46 + 12, true)?.on).toBe(true);
  });

  it('knows whether it is right on it', () => {
    const { under } = reach(NEAR, false);
    expect(under(100, 90)!.on).toBe(true);
    // It keeps to whole characters, so half of one more may still be its drawing.
    expect(under(115, 90)!.on).toBe(true);
    expect(under(117, 90)!.on).toBe(false);
  });

  it('is for the nearest one, unless a streetlight is nearer', () => {
    const lights = new TrafficLights();
    const [one, other] = [head(100, 100), head(130, 100, { seed: 2 })];
    const under = (x: number, lampAt: () => { off: number } | undefined = () => undefined) =>
      lights.under([one, other], [x, 100], NEAR, false, lampAt)?.signal;
    expect([113, 114, 117, 118].map((x) => under(x))).toEqual([one, one, other, other]);
    expect(under(80, () => ({ off: 9 }))).toBe(one);
    expect(under(80, () => ({ off: 7 }))).toBeUndefined();
    // Nobody asks for lamps where there is no traffic light, or right on one.
    const asked = vi.fn(() => undefined);
    under(300, asked);
    under(100, asked);
    expect(asked).not.toHaveBeenCalled();
  });
});

describe('a clicked one', () => {
  const drawn = (kind: SignalFixture['kind'], wide: number) => {
    const marks: Record<string, string> = {};
    const pen: Partial<Pen> = {
      wide,
      mark: (glyph, across, down) => void (marks[`${across}/${down}`] = glyph),
    };
    pressed(head(1, 2, { kind })).draw!(pen as Pen);
    return marks;
  };
  /** What a stamp has there, whose last row stands on its place. */
  const stamp = (kind: StampKind, size: number, key: string) => {
    const [across, down] = key.split('/').map(Number) as [number, number];
    const rows = (STAMPS[kind][size + 2] as string).split('\n');
    const middle = Math.max(...rows.map((row) => row.length)) >> 1;
    return rows[rows.length - 1 + down]?.[middle + across];
  };

  it.each([
    ['signal', 'red', 0.3, 0, 13],
    ['signal', 'red', 0.6, 1, 3],
    ['pedestrian-signal', 'walk', 0.3, 0, 3],
  ] as const)('%s lights up its housing (%s, %s m)', (kind, look, wide, size, count) => {
    const marks = drawn(kind, wide);
    expect(Object.keys(marks)).toHaveLength(count);
    for (const [key, glyph] of Object.entries(marks)) expect(stamp(look, size, key)).toBe(glyph);
    // But not its lenses, which show what the junction does.
    expect(Object.values(marks).join('')).not.toMatch(/[@i]/);
  });
  it('has brackets put beside it where it is only a mark', () => {
    for (const [kind, wide] of [
      ['signal', 1],
      ['pedestrian-signal', 0.6],
    ] as const)
      expect(drawn(kind, wide)).toEqual({ '-1/0': '(', '1/0': ')' });
  });
});

describe('those that are out', () => {
  const fixtures: StreetFixture[] = [
    head(50, 0),
    head(5, 0),
    head(6, 0),
    { ...at(1, 1), kind: 'streetlight', seed: 0 } as unknown as StreetFixture,
    head(7, 0, { seed: 2 }),
    head(8, 0, { seed: 2, midBlock: true }),
  ];
  const [a, b] = [1, 2].map((seed) => signalIdentity(seed, false)) as [string, string];
  const view = [0, 0, 10, 10] as const;
  const offsets: SignalOffsets = {
    [a]: { ahead: 0, broken: 30 },
    [b]: { ahead: 3 },
  };

  it('are told in one place each, where they are in view', () => {
    const lights = new TrafficLights();
    expect(lights.faults(fixtures, offsets, 29, view)).toEqual([{ lng: 5, lat: 0, lit: 0 }]);
    expect(lights.faults(fixtures, offsets, 29.25, view)[0]!.lit).toBeCloseTo(0.25);
    expect(lights.faults(fixtures, offsets, 30, view)).toEqual([]);
    expect(lights.faults(fixtures, offsets, 29, [20, 0, 30, 10])).toEqual([]);
  });
  it('are told once when they work again, if they are in view then', () => {
    const lights = new TrafficLights();
    const mended = (clock: number, bounds: readonly [number, number, number, number] = view) =>
      lights.mended(fixtures, offsets, clock, bounds);
    expect([10, 29.9, 30, 30.1].map((clock) => mended(clock))).toEqual([[], [], [[5, 0]], []]);
    mended(10);
    expect(mended(31, [20, 0, 30, 10])).toEqual([]);
    expect(mended(32)).toEqual([]);
    // Nor once Life was off, and nothing is left of it.
    mended(10);
    lights.clear();
    expect(mended(31)).toEqual([]);
  });
});

describe('those that rest at night', () => {
  const fixtures = [head(5, 0), head(7, 0, { kind: 'pedestrian-signal' })];
  const key = signalIdentity(1, false);
  const view = [0, 0, 10, 10] as const;

  it('blink with nothing wrong: they neither tick nor spark, and nobody mends them', () => {
    const lights = new TrafficLights();
    const offsets: Record<string, SignalShift> = { [key]: { ahead: 0, rests: true } };
    const told = (clock: number) => [
      ...lights.faults(fixtures, offsets, clock, view),
      ...lights.crackles(fixtures, offsets, clock, view),
      ...lights.mended(fixtures, offsets, clock, view),
    ];
    for (let clock = 50; clock < 90; clock += 0.1) expect(told(clock)).toEqual([]);
    // In the morning they go on from all red, as one that was broken does.
    offsets[key] = { ahead: 0, broken: 90 };
    for (let clock = 90; clock < 100; clock += 0.1) expect(told(clock)).toEqual([]);
  });

  it('spark and tick as others where one of them breaks down', () => {
    const offsets = { [key]: { ahead: 0, rests: true, broken: 100 } } as const;
    expect(new TrafficLights().faults(fixtures, offsets, 60, view)).toHaveLength(1);
  });
});

describe('the sparks of a broken one', () => {
  const dice = (tag: number) => (tag * 0.37 + 0.21) % 1;
  it('jump from its lens every way, and die out on the road', () => {
    const burst = sparks([1, 2], dice);
    const seen = (age: number, wide = 0.3) => marksAt([burst], age, { wide, tall: wide * 1.65 });
    const first = seen(0.05);
    expect(first.length).toBeGreaterThan(0);
    for (const { across, down, glows } of first) {
      expect(Math.hypot(across, down + 3)).toBeLessThan(3);
      expect(glows).toBe(true);
    }
    const all = Array.from({ length: 40 }, (_, i) => seen((i / 40) * burst.seconds));
    expect(new Set(all.flat().map(({ glyph }) => glyph))).toEqual(new Set(['*', "'", '.']));
    for (const side of [-1, 1]) {
      expect(all.flat().some(({ across }) => across * side > 3)).toBe(true);
      expect(all.flat().some(({ down }) => down * side > 1)).toBe(true);
    }
    // The last ones are dots.
    expect(all.at(-1)!.every(({ glyph }) => glyph === '.')).toBe(true);
    expect(Math.max(...all.map((marks) => marks.length))).toBeLessThanOrEqual(SPARKS.burst[0]);
    // From far out they still fly a few characters.
    expect(seen(0.8, 1.9).some(({ across }) => Math.abs(across) > 1)).toBe(true);
  });

  it('come now and then while it is out, one place at a time, and only in view', () => {
    const fixtures = [
      head(5, 0),
      head(6, 0),
      head(7, 0, { kind: 'pedestrian-signal' }),
      head(50, 0),
    ];
    const offsets: Record<string, SignalShift> = {
      [signalIdentity(1, false)]: { ahead: 0, broken: 100 },
      [signalIdentity(2, false)]: { ahead: 3 },
    };
    const count = (lights: TrafficLights, from: number, view = [0, 0, 10, 10] as const) => {
      const seen = [];
      for (let clock = from; clock < from + 50; clock += 0.1)
        seen.push(...lights.crackles(fixtures, offsets, clock, view));
      return seen;
    };
    const seen = count(new TrafficLights(), 50);
    expect(seen.length).toBeGreaterThan(5);
    expect(seen.length).toBeLessThan(50 / SPARKS.every);
    expect(new Set(seen.map(({ at }) => at[0]))).toEqual(new Set([5, 6]));
    // The same for whoever looks at that moment.
    expect(count(new TrafficLights(), 50).map(({ at }) => at)).toEqual(seen.map(({ at }) => at));
    expect(count(new TrafficLights(), 101)).toEqual([]);
    expect(new TrafficLights().crackles(fixtures, offsets, 60, [20, 0, 30, 10])).toEqual([]);
    // One without power neither ticks nor sparks.
    offsets[signalIdentity(1, false)] = { ahead: 0, broken: Infinity };
    expect(count(new TrafficLights(), 50)).toEqual([]);
    expect(new TrafficLights().faults(fixtures, offsets, 50, [0, 0, 10, 10])).toEqual([]);
  });
});

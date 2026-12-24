import { expect, it } from 'vitest';
import { LifeBuilder, LifeLine } from './geometry';
import type { Point } from './occupancy';
import { CHANNEL, channelIn, lengthOf, placeOn, type Waters } from './rescue-route';

/** Units of a tile for each meter. */
const PM = 6;
type Street = {
  points: readonly (readonly [number, number])[];
  wide?: number;
  kind?: LifeLine;
  oneway?: 1;
};
function town(streets: readonly Street[]) {
  const b = new LifeBuilder();
  for (const { points, wide = 6, kind = LifeLine.roadMinor, oneway } of streets)
    b.line(
      points.map(([x, y]) => ({ x: x * PM, y: y * PM })),
      kind,
      wide,
      undefined,
      oneway,
    );
  return b.finish();
}
const all: Waters = {
  floats: () => true,
  deep: () => true,
  fits: () => true,
  seen: () => true,
  near: () => true,
};
const wayIn = (streets: readonly Street[], waters: Partial<Waters> = {}) =>
  channelIn(town(streets), PM, { ...all, ...waters });
const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

it('runs down the middle of what is under water, one look after the other', () => {
  const channel = wayIn([{ points: [[0, 50], [200, 50]] }], { floats: ({ x }) => x > 40 && x < 100 })!; // prettier-ignore
  expect(channel[0]!.x).toBeGreaterThan(40);
  expect(channel.at(-1)!.x).toBeLessThan(100);
  expect(lengthOf(channel)).toBeGreaterThan(50);
  channel.slice(1).forEach((at, i) => expect(far(at, channel[i]!)).toBeCloseTo(CHANNEL.step, 1));
  expect(channel.every(({ y, half }) => Math.abs(y - 50) < 0.1 && half === 3)).toBe(true);
});

it('goes on into the next street straight ahead, and round no corner', () => {
  const cross = [
    { points: [[0, 0], [20, 0]] },
    { points: [[20, 0], [40, 6]] },
    { points: [[20, 60], [20, 0]] },
  ] as const; // prettier-ignore
  const channel = wayIn(cross)!;
  expect(lengthOf(channel)).toBeGreaterThan(CHANNEL.least);
  // The street across is longer.
  expect(channel.every(({ x }) => Math.abs(x - 20) < 0.1)).toBe(true);
  const bent = wayIn(cross.slice(0, 2))!;
  expect(lengthOf(bent)).toBeGreaterThan(34);
  expect(Math.max(...bent.map(({ y }) => y))).toBeGreaterThan(4);
  // Its corner is rounded.
  for (let at = 4; at < lengthOf(bent); at += 1) {
    const [a, b] = [placeOn(bent, at - 2), placeOn(bent, at)].map(({ heading }) => heading);
    expect(a!.x * b!.x + a!.y * b!.y).toBeGreaterThan(0.98);
  }
});

it('leaves out big roads, lanes, what is short, and what nobody sees', () => {
  const long = [[0, 0], [200, 0]] as const; // prettier-ignore
  expect(wayIn([{ points: long, kind: LifeLine.roadMajor, wide: 14 }])).toBeUndefined();
  // Nobody would get past it there.
  expect(wayIn([{ points: long, wide: 5 }])).toBeUndefined();
  expect(wayIn([{ points: long, oneway: 1 }])).toBeUndefined();
  expect(wayIn([{ points: [[0, 0], [20, 0]] }])).toBeUndefined(); // prettier-ignore
  expect(wayIn([{ points: long }], { seen: ({ x }) => x < 6 })).toBeUndefined();
  expect(wayIn([{ points: long }], { floats: () => false })).toBeUndefined();
});

it('takes a shorter one that is deep somewhere before a longer one that is not', () => {
  const two = [{ points: [[0, 0], [90, 0]] }, { points: [[0, 50], [60, 50]] }] as const; // prettier-ignore
  expect(wayIn(two)![0]!.y).toBeCloseTo(0, 3);
  expect(wayIn(two, { deep: ({ y }) => y > 40 })![0]!.y).toBeCloseTo(50, 3);
});

it('ends at whatever is in the way, and takes the part that is in view', () => {
  const channel = wayIn([{ points: [[0, 0], [400, 0]] }], {
    fits: ({ x }) => Math.abs(x - 50) > 4,
    seen: ({ x }) => x > 220 && x < 300,
  })!; // prettier-ignore
  expect(lengthOf(channel)).toBeLessThanOrEqual(CHANNEL.most);
  expect(channel.filter(({ x }) => x > 220 && x < 300).length).toBeGreaterThan(38);
  const before = wayIn([{ points: [[0, 0], [100, 0]] }], {
    fits: ({ x }) => Math.abs(x - 50) > 4,
    seen: ({ x }) => x < 40,
  })!; // prettier-ignore
  expect(before.every(({ x }) => x < 47)).toBe(true);
});

it('tells where a boat is so far along it', () => {
  const channel = wayIn([{ points: [[0, 0], [0, 100]] }])!; // prettier-ignore
  const [near, on] = [placeOn(channel, 11), placeOn(channel, 12)];
  expect(far(near, on)).toBeCloseTo(1, 3);
  expect(Math.abs(near.heading.y)).toBeCloseTo(1, 3);
  // Never past its ends.
  expect(placeOn(channel, -5)).toMatchObject({ x: channel[0]!.x, y: channel[0]!.y });
  expect(placeOn(channel, 1e3).y).toBeCloseTo(channel.at(-1)!.y, 3);
});

it('turns all along a bend, so that a boat at the curb goes round it without a jump', () => {
  const channel = wayIn([{ points: [[0, 0], [60, 0], [110, 25]] }])!; // prettier-ignore
  const curb = (at: number) => {
    const { x, y, heading } = placeOn(channel, at);
    return { x: x - 2 * heading.y, y: y + 2 * heading.x };
  };
  for (let at = 0; at + 0.1 < lengthOf(channel); at += 0.1)
    expect(far(curb(at), curb(at + 0.1))).toBeLessThan(0.17);
});

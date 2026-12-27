import { expect, it } from 'vitest';
import { project } from '../camera';
import { candlesGlsl, cutGlsl, markOf, OWN_MARK, ownGlsl } from './mark';
import { OUTAGE, type Outage } from './outage';
import { packOutage } from './pack';
import { FLICKERS, SEQUENCE, type Sequence } from './sequence';

/** Eight cells of 10 m by 10 m, one after another to the east, and a block on the middle four of them. */
const [x, y] = project(123, 13, 0);
const step = 1e-5;
const outage: Outage = {
  id: 1,
  lamp: [123, 13],
  block: { west: x, north: y, step, size: 4, order: new Uint8Array(16), far: 90 },
  since: 0,
  sequence: () => sequence,
};
/** The first two cells are a house, whose light flickers once; the others are open ground, lit a tick after each other. */
const row = (...cells: number[]) => [0, 0, 0, 0, ...cells, ...Array<number>(8).fill(0)];
const sequence: Sequence = {
  first: Uint16Array.from(row(0, 0, 2 * SEQUENCE.tick, 3 * SEQUENCE.tick)),
  flickers: Uint8Array.from(row(1, 1, 0, 0)),
  street: Uint8Array.from(row(2, 2, 2, 3)),
  takes: 3 * SEQUENCE.tick,
};
outage.block.order.set([1, 85, 170, 255], 4);
const grid = { cols: 8, rows: 1, world: [1 / step, 1 / step, x / step - 2, y / step + 1] as const };
const marks = (now: number, candles = 0, texels = new Uint8Array(32)) => {
  packOutage(texels, grid, outage, now, candles);
  return Array.from({ length: 8 }, (_, cell) => texels[cell * 4 + 2]);
};

it('marks the cells without power as the dark goes over the block, and no others', () => {
  const dark = markOf(0);
  expect(marks(OUTAGE.darkMs / 2)).toEqual([0, 0, dark, dark, 0, 0, 0, 0]);
  expect(marks(OUTAGE.darkMs)).toEqual([0, 0, dark, dark, dark, dark, 0, 0]);
  // And as the light comes back: on in the house, off once more, and on for good.
  outage.back = 1000;
  const [off, on] = FLICKERS[0];
  expect(marks(1000 + off - 1)).toEqual([0, 0, 0, 0, dark, dark, 0, 0]);
  expect(marks(1000 + off)).toEqual([0, 0, dark, dark, dark, dark, 0, 0]);
  expect(marks(1000 + on)).toEqual([0, 0, 0, 0, dark, dark, 0, 0]);
  expect(marks(1000 + 2 * SEQUENCE.tick)).toEqual([0, 0, 0, 0, 0, dark, 0, 0]);
  expect(marks(1000 + sequence.takes)).toEqual(Array(8).fill(0));
  delete outage.back;
});

it('leaves a lamp’s head and all of the pools as they are', () => {
  const texels = new Uint8Array(32).fill(255);
  for (let cell = 0; cell < 8; cell += 2) texels[cell * 4 + 2] = 0;
  const before = texels.slice();
  marks(1000, 0, texels);
  before[2 * 4 + 2] = before[4 * 4 + 2] = markOf(0);
  expect(texels).toEqual(before);
});

it('says how many rooms have a candle, in what the shaders can tell from a head and from nothing', () => {
  // The numbers of the shaders' own checks, of a byte as they read it.
  const numbers = (glsl: string) => glsl.match(/\d+\.\d+/g)!.map(Number);
  const [least, most] = numbers(cutGlsl('b'));
  const [full, from, span] = numbers(candlesGlsl('b'));
  for (const candles of [0, 0.25, 0.5, 1]) {
    const b = marks(1000, candles)[2]! / 255;
    expect(b > least! && b < most!).toBe(true);
    expect((b * full! - from!) / span!).toBeCloseTo(candles, 1);
  }
  expect(least! > 0 && most! < 1).toBe(true);
  // The one of a building with a generator is neither of them.
  const [low, high] = numbers(ownGlsl('b'));
  expect(low! > 0 && OWN_MARK / 255 > low! && OWN_MARK / 255 < high! && high! <= least!).toBe(true);
});

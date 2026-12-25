import { expect, it } from 'vitest';
import { GRAY, PAVEMENT, paveKey, paveStreet, pavingOf, wearAfter, wearOn } from './pavement';

const ids = Array.from({ length: 2000 }, (_, i) => Math.imul(i + 1, 0x9e3779b1) >>> 0);

it('is black when it is new, gray for years, and then cracks all over', () => {
  const lasts = 1500,
    wears = Array.from({ length: lasts + 1 }, (_, day) => wearAfter(day, lasts));
  expect(wears[0]).toBe(0);
  expect(wears[PAVEMENT.fades - 1]).toBeLessThan(GRAY);
  expect(wears[PAVEMENT.fades]).toBe(GRAY);
  expect(wears[lasts * PAVEMENT.cracks]).toBe(GRAY);
  expect(wears[lasts]).toBe(1);
  for (const [i, wear] of wears.entries()) expect(wear).toBeGreaterThanOrEqual(wears[i - 1] ?? 0);
});

it('comes round to new asphalt on a day of each street, and is told from the day alone', () => {
  for (const id of ids.slice(0, 50)) {
    const paving = pavingOf(paveKey(id, false));
    const [least, most] = PAVEMENT.lasts.side;
    expect(paving.lasts).toBeGreaterThanOrEqual(least);
    expect(paving.lasts).toBeLessThanOrEqual(most);
    const first = Math.ceil(20_000 / paving.lasts) * paving.lasts + paving.laid;
    expect(wearOn(paving, first)).toBe(0);
    expect(wearOn(paving, first - 1)).toBeGreaterThan(0.95);
    expect(wearOn(paving, first + 40)).toBe(wearOn(paving, first + 40 + paving.lasts));
  }
});

it('has some streets of each age on any day, and most of them gray', () => {
  for (const main of [false, true]) {
    const wears = ids.map((id) => wearOn(pavingOf(paveKey(id, main)), 20_811));
    const share = (of: (wear: number) => boolean) => wears.filter(of).length / wears.length;
    expect(share((wear) => wear < 0.25)).toBeGreaterThan(0.03);
    expect(share((wear) => wear < GRAY)).toBeLessThan(0.25);
    expect(share((wear) => wear === GRAY)).toBeGreaterThan(0.25);
    expect(share((wear) => wear > 0.75)).toBeGreaterThan(0.15);
  }
});

it('is plain gray in a year of which nobody knows', () => {
  expect(wearOn(pavingOf(paveKey(7, true)), undefined)).toBe(GRAY);
});

it('tells a main street from its side street of the same id, and both as one street', () => {
  const [main, side] = [paveKey(4_000_000_001, true), paveKey(4_000_000_001, false)];
  expect(main).not.toBe(side);
  expect([main, side].map(paveStreet)).toEqual([paveStreet(4_000_000_001), paveStreet(4_000_000_001)]); // prettier-ignore
});

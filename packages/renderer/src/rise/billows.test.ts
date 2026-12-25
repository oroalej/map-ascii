import { describe, expect, it } from 'vitest';
import { billow, type Billow, goldenAt, inkOf } from './billows';

const head = (more: Partial<Billow> = {}): Billow => ({ x: 0, y: 0, size: 4, lift: 0, dense: 0.8, age: 0.2, n: 3, ...more }); // prettier-ignore
const grain = { w: 0.5, h: 0.83, fine: 0.5, thin: 0.15, sees: () => true };
type Cell = { x: number; y: number; dense: number; bright: number; i: number };
function put(heads: Billow[], more: Partial<Parameters<typeof billow>[1]> = {}) {
  const all: Cell[] = [];
  billow(heads, { ...grain, ...more }, (_c, _r, x, y, dense, bright, i) => all.push({ x, y, dense, bright, i })); // prettier-ignore
  return all;
}
const mean = (all: Cell[], of: (cell: Cell) => number) =>
  all.reduce((sum, one) => sum + of(one), 0) / all.length;

describe('a body of smoke', () => {
  it('is nothing without heads, and only where they are', () => {
    expect(put([])).toEqual([]);
    const all = put([head()]);
    expect(all.length).toBeGreaterThan(40);
    for (const { x, y } of all) expect(Math.hypot(x, y)).toBeLessThan(6.5);
    expect(put([head()], { sees: (col) => col > 0 }).every(({ x }) => x > 0)).toBe(true);
  });

  it('is thicker where two of them meet, and shows the higher one', () => {
    const [one, two] = [put([head({ dense: 0.3 })]), put([head({ dense: 0.3 }), head({ dense: 0.3, lift: 9 })])]; // prettier-ignore
    expect(mean(two, ({ dense }) => dense)).toBeGreaterThan(1.3 * mean(one, ({ dense }) => dense));
    expect(two.filter(({ i }) => i === 1).length).toBeGreaterThan(0.9 * two.length);
  });

  it('is lit from the side the light comes from', () => {
    const [west, east] = [-1, 1].map((way) => {
      const all = put([head()], { light: [way * 0.7, 0, 0.7] });
      return mean(all.filter(({ x }) => x < 0), ({ bright }) => bright) - mean(all.filter(({ x }) => x > 0), ({ bright }) => bright); // prettier-ignore
    });
    expect(west).toBeGreaterThan(0.1);
    expect(east).toBeLessThan(-0.1);
  });
});

it('has its characters from dense to thin', () => {
  expect(inkOf('@o.', 1, 0.5, 0.2)).toBe('@');
  expect(inkOf('@o.', 0.2, 0.5, 0.2)).toBe('.');
});

it('is golden while the sun is low, and neither at noon nor at night', () => {
  expect([goldenAt(40), goldenAt(14), goldenAt(3), goldenAt(-6)]).toEqual([0, 0, 1, 0]);
  expect(goldenAt(9)).toBeCloseTo(0.5);
});

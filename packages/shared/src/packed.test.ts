import { expect, it } from 'vitest';
import { pack, unpack } from './packed';

const back = (value: unknown) => unpack(JSON.parse(JSON.stringify(pack(value))) as ReturnType<typeof pack>); // prettier-ignore

it('gives every list back to the last digit, whatever its numbers are', () => {
  const places = Array.from({ length: 40 }, (_, i) => [123.19 + i * 0.000113, 13.62 - i * i * 1e-6].map((n) => Number(n.toFixed(6)))); // prettier-ignore
  const value = {
    places,
    // From one digit to the most, far apart, up and down, all the same.
    odd: [[0, -5], [1e6, 0.1234567], [-1e6, 0], [0, 0]],
    same: [[1, 1, 1], [1, 1, 1]],
    many: [1.2, 0, 0, -3.6, 12, 0.8, 0.8, 1.2],
    // These stay as they are.
    few: [123.2, 13.6, 0.5],
    uneven: [[1, 2], [1, 2, 3]],
    mixed: [[56, 'corn'], [87, 'straw']],
    fine: [[1 / 3, 1], [2, 3]],
    rest: { name: 'a', none: null, on: true, empty: [] },
  }; // prettier-ignore
  expect(back(value)).toEqual(value);
  const { rest } = pack(value);
  expect(rest).toMatchObject({ places: '@', odd: '@', same: '@', many: '@', few: value.few, fine: value.fine }); // prettier-ignore
});

it('takes less than a third of the space for an outline', () => {
  const ring = Array.from({ length: 60 }, (_, i) => [123.2 + Math.cos(i / 9) / 1000, 13.6 + Math.sin(i / 9) / 1000].map((n) => Number(n.toFixed(6)))); // prettier-ignore
  expect(JSON.stringify(pack({ ring })).length).toBeLessThan(JSON.stringify({ ring }).length / 3);
});

it('refuses what would be taken for a list', () => {
  expect(() => pack({ name: '@' })).toThrow('stands for a list');
});

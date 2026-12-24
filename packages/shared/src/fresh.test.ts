import { expect, it } from 'vitest';
import { Fresh } from './fresh';

const seeded = (seed: number) => () => {
  seed = (seed * 48271) % 2147483647;
  return seed / 2147483647;
};
const run = (fresh: Fresh, options: readonly string[], times: number) =>
  Array.from({ length: times }, () => fresh.pick(options, (option) => option)!);
const letters = [...'abcdefghij'];

it('uses every option once before any comes round again, and never one twice in a row', () => {
  for (const size of [2, 3, 5, 10])
    for (let seed = 1; seed <= 20; seed++) {
      const options = letters.slice(0, size);
      const picked = run(new Fresh(seeded(seed)), options, 60);
      expect(new Set(picked.slice(0, size)).size).toBe(size);
      const last = new Map<string, number>();
      picked.forEach((option, i) => {
        // Half of them have been used since.
        if (last.has(option)) expect(i - last.get(option)!).toBeGreaterThan(Math.floor(size / 2));
        last.set(option, i);
      });
    }
});
it('has no order to notice and favours none', () => {
  const picked = run(new Fresh(seeded(7)), letters, 4000);
  const pairs = new Set(picked.slice(1).map((option, i) => picked[i]! + option));
  expect(pairs.size).toBe(90);
  for (const letter of letters) {
    const count = picked.filter((option) => option === letter).length;
    expect(count).toBeGreaterThan(340);
    expect(count).toBeLessThan(460);
  }
});
it('remembers by key over different lists', () => {
  const fresh = new Fresh(() => 0);
  expect(run(fresh, ['a', 'b'], 1)).toEqual(['a']);
  expect(run(fresh, ['a', 'c'], 1)).toEqual(['c']);
  expect(run(fresh, ['c', 'a', 'b'], 1)).toEqual(['b']);
  expect(run(fresh, ['c'], 2)).toEqual(['c', 'c']);
  expect(fresh.pick([], String)).toBeUndefined();
});

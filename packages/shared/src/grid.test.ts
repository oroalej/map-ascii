import { expect, it } from 'vitest';
import { RangeReader, RangeWriter } from './coder';
import { readGrid, writeGrid } from './grid';

const LETTERS = '.abc0123';
/** The same dice every time. */
function dice(seed: number) {
  let now = seed;
  return () => (now = (now * 16807) % 2147483647) / 2147483647;
}
const packed = (rows: readonly string[]) => {
  const to = new RangeWriter();
  writeGrid(to, rows, LETTERS, 1);
  return to.text();
};
function through(rows: readonly string[]) {
  const from = new RangeReader(packed(rows));
  const read = readGrid(from, [rows[0]!.length, rows.length], LETTERS, 1);
  from.done();
  return read;
}

it('gives back every grid, of patches, of noise and of the narrowest', () => {
  const roll = dice(7);
  const noise = Array.from({ length: 23 }, () => Array.from({ length: 31 }, () => LETTERS[Math.floor(roll() * LETTERS.length)]!).join('')); // prettier-ignore
  const patches = Array.from({ length: 60 }, (_, y) => Array.from({ length: 90 }, (_, x) => ((x - 40) ** 2 + (y - 30) ** 2 < 300 ? 'a' : x > 70 && y > 40 ? 'b' : '.')).join('')); // prettier-ignore
  for (const rows of [noise, patches, ['.'], ['3'], ['.a.b'], ['.', 'a', 'a'], ['....', '....'], ['aaaa', 'aaa.']])
    expect(through(rows)).toEqual(rows); // prettier-ignore
  expect(packed(patches).length).toBeLessThan(150);
});

it('refuses what is no grid', () => {
  expect(() => packed(['.x'])).toThrow('letters');
  expect(() => packed(['..', '.'])).toThrow('letters');
  for (const size of [[0, 2], [1.5, 2], [2 ** 12, 2 ** 12]] as const) expect(() => readGrid(new RangeReader(packed(['..'])), [...size], LETTERS, 1)).toThrow('size'); // prettier-ignore
});

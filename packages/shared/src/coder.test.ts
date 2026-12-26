import { expect, it } from 'vitest';
import { RangeReader, RangeWriter } from './coder';

/** The same numbers every time: small ones mostly, and a few as large as they come. */
const NUMBERS = Array.from({ length: 4000 }, (_, i) => {
  const roll = ((i * 7919 + 104_729) % 10_007) / 10_007;
  return Math.round(roll ** 9 * 2 ** (i % 29)) * (i % 3 ? 1 : -1) || 0;
});
const write = (numbers: readonly number[]) => {
  const out = new RangeWriter();
  numbers.forEach((n, i) => {
    out.number(n, 1 + (i % 4));
    out.count(Math.abs(n), 9);
    out.bit(n > 5 ? 1 : 0, 10 + (i % 2));
  });
  return out.text();
};

it('gives back every number, and knows that there are no more', () => {
  const from = new RangeReader(write(NUMBERS));
  NUMBERS.forEach((n, i) => {
    expect(from.number(1 + (i % 4))).toBe(n);
    expect(from.count(9)).toBe(Math.abs(n));
    expect(from.bit(10 + (i % 2))).toBe(n > 5 ? 1 : 0);
  });
  from.done();
});

it('takes next to nothing for what is alike', () => {
  const out = new RangeWriter();
  for (let i = 0; i < 10_000; i++) out.bit(+(i % 100 === 0), 1);
  // 807 bits is what they tell, by the odds.
  expect(out.text().length).toBeLessThan(1000 / 6);
});

it('finds out what was cut off or changed, and writes no number it could not read', () => {
  const read = (text: string) => {
    const from = new RangeReader(text);
    for (let i = 0; i < 200; i++) {
      from.number(1 + (i % 4));
      from.count(9);
      from.bit(10 + (i % 2));
    }
    from.done();
  };
  const text = write(NUMBERS.slice(0, 200));
  expect(() => read(text)).not.toThrow();
  const other = text[20] === 'A' ? 'B' : 'A';
  for (const wrong of [
    '',
    '%',
    text.slice(0, -8),
    text.slice(0, 40),
    `${text.slice(0, 20)}${other}${text.slice(21)}`,
  ])
    // prettier-ignore
    expect(() => read(wrong)).toThrow();
  for (const n of [-1, 0.5, 2 ** 31, NaN]) expect(() => new RangeWriter().count(n, 1)).toThrow();
});

it('gives back short texts too, whatever their first byte', () => {
  // Any eleven bits in a row: some of these texts begin with a byte of ones.
  for (let all = 0; all < 2 ** 11; all++) {
    const bits = Array.from({ length: 11 }, (_, i) => (all >> i) & 1);
    const to = new RangeWriter();
    bits.forEach((bit, i) => to.bit(bit, 1 + (i % 3)));
    const from = new RangeReader(to.text());
    if (bits.some((bit, i) => from.bit(1 + (i % 3)) !== bit)) expect.unreachable(bits.join(''));
    from.done();
  }
});

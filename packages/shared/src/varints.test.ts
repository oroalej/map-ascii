import { describe, expect, it } from 'vitest';
import { packVarints, unpackVarints } from './varints';

describe('whole numbers as text', () => {
  it('brings back every number, of either sign and any size it takes', () => {
    const edges = [0, 1, 63, 64, 8191, 8192, 2 ** 31, 2 ** 32 + 5, 2 ** 52 - 1];
    const values = edges.flatMap((n) => [n, -n]).map((n) => n + 0);
    expect(unpackVarints(packVarints(values))).toEqual(values);
    // One, two and three bytes over, so with both kinds of padding and none.
    for (const few of [[], [1], [1, 2], [1, 2, 3]])
      expect(unpackVarints(packVarints(few))).toEqual(few);
  });

  it('is plain base64, a byte to each small number', () => {
    expect(packVarints([])).toBe('');
    expect(packVarints([0, -1, 1])).toBe(btoa('\x00\x01\x02'));
    expect(packVarints([-64, 63])).toBe(btoa('\x7f\x7e'));
    expect(packVarints([64])).toBe(btoa('\x80\x01'));
  });

  it('refuses what is no whole number', () => {
    for (const bad of [0.5, NaN, Infinity, 2 ** 53, undefined as never])
      expect(() => packVarints([bad]), String(bad)).toThrow();
  });

  it.each([
    ['a length that is no base64', 'AAA'],
    ['other characters', 'AA*A'],
    ['padding in the middle', 'AA==AAAA'],
    ['a number that goes on past the end', btoa('\x01\x80')],
    ['a number too large to be exact', btoa('\xff'.repeat(8) + '\x01')],
    ['a number that never ends', btoa('\x80'.repeat(60) + '\x01')],
    ['a text beyond all bounds', 'A'.repeat(2_000_004)],
    ['more numbers than any city has', btoa('\x00'.repeat(1_000_002))],
  ])('refuses %s', (_, text) => {
    expect(() => unpackVarints(text)).toThrow();
  });
});

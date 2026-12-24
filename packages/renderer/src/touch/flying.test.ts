import { expect, it } from 'vitest';
import { carried, type GustScene } from './flying';
import type { Patch } from './ground';
import { reachedAt, ROLL, type Roll } from './gust';
import { marksAt, patchFrom, sceneOf } from './testing';

/** Due east, 40 m of it. */
const roll: Roll = { id: 1, from: [123.19, 13.62], dir: [1, 0], length: 40, radiusM: 8, strength: 1 }; // prettier-ignore
const [WIDE, HIGH] = [100, 40];
const all = (letter: string) => patchFrom(Array.from({ length: HIGH }, () => letter.repeat(WIDE)));
const scene = (over: Partial<GustScene> = {}): GustScene => ({
  ...sceneOf(),
  dry: true,
  kite: false,
  ...over,
});
/** Every character that is ever in the air. */
const glyphs = (patch: Patch | undefined, over: Partial<GustScene> = {}) => {
  const { touches } = carried(roll, patch, scene(over));
  const seen = new Set<string>();
  for (let age = 0; age < 7; age += 0.1)
    for (const { glyph } of marksAt(touches, age)) seen.add(glyph);
  return [...seen].sort().join('');
};

it('takes leaves off trees, blades and straw off lawns and fields, and nothing off a roof', () => {
  expect(glyphs(all('t'))).toBe("'*,~");
  expect(glyphs(all('g'), { kite: true })).toBe(`"',`);
  expect(glyphs(all('f'), { kite: true })).toBe('-/~');
  expect(glyphs(all('w'))).toBe("'.");
  expect(carried(roll, all('#'), scene()).touches).toEqual([]);
  // The ground could not be read.
  expect(carried(roll, undefined, scene())).toEqual({ touches: [], trees: 0, blades: 0 });
});

it('takes straw off a lawn that has dried', () => {
  const at = [0, 0] as const;
  expect(glyphs(all('g'), { kite: true, straw: { share: 1, at } })).toBe('-/~');
  expect(glyphs(all('g'), { kite: true, straw: { share: 0, at } })).toBe(`"',`);
});

it('blows dust off a street, and paper only today', () => {
  expect(glyphs(all('.'))).toContain('=');
  expect(glyphs(all('.'), { past: true })).toBe("'.:");
});

it('says what is heard of it', () => {
  const half = Array.from({ length: HIGH }, () => 't'.repeat(WIDE / 2) + '.'.repeat(WIDE / 2));
  const { trees, blades } = carried(roll, patchFrom(half), scene());
  expect(trees).toBeGreaterThan(0.3);
  expect(trees).toBeLessThan(0.7);
  expect(blades).toBe(0);
  expect(carried(roll, all('g'), scene())).toMatchObject({ trees: 0, blades: 1 });
});

it('picks things up as it gets to them, and carries them its own way', () => {
  const { touches } = carried(roll, all('t'), scene());
  const count = (age: number) => marksAt(touches, age).length;
  expect(count(0)).toBe(0);
  expect(count(0.4)).toBeGreaterThan(0);
  expect(count(0.4)).toBeLessThan(count(1.6));
  // Until then nothing is seen beyond the front: its middle is 20 m from where it set off.
  const age = reachedAt(roll, 15);
  for (const { across } of marksAt(touches, age)) expect(across * 0.7 + 20).toBeLessThan(30);
  const middle = (at: number) => {
    const marks = marksAt(touches, at);
    return marks.reduce((sum, { across }) => sum + across, 0) / marks.length;
  };
  expect(middle(2.6)).toBeGreaterThan(middle(0.4));
  expect(count(ROLL.seconds + 3)).toBe(0);
});

it('has a loose kite off a lawn, one at a time, by day and in the dry, close enough to see', () => {
  const kites = (over: Partial<GustScene> = {}, patch = all('g')) =>
    carried(roll, patch, scene(over)).touches.filter(({ key }) => key === 'kite');
  const often = (k: number) => (tag: number) => (tag ? sceneOf().chance(tag) : k);
  const [kite] = kites({ chance: often(0) });
  const shown = marksAt([kite!], ROLL.seconds - 0.6).map(({ glyph }) => glyph);
  expect(shown.join('')).toContain('<+>');
  expect(kites({ chance: often(0.99) })).toEqual([]);
  for (const over of [{ kite: true }, { dry: false }, { night: 1 }, { zoom: 17.5 }])
    expect(kites({ chance: often(0), ...over })).toEqual([]);
  expect(kites({ chance: often(0) }, all('t'))).toEqual([]);
});

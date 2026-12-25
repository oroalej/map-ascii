import { expect, it } from 'vitest';
import { FOAM } from '../life/flood';
import { slosh } from './flood';
import { groundFrom, marksAt, sceneOf } from './testing';

const STREET = Array.from({ length: 21 }, () => 'w'.repeat(41));
const AGES = Array.from({ length: 50 }, (_, i) => i * 0.05);
const click = () => slosh({ ...groundFrom(STREET), kind: 'flood' }, sceneOf())!;

it('splashes and opens rings in the flood, without a fish', () => {
  const { touches, reply } = click();
  expect(reply).toEqual({ kind: 'flood' });
  expect(touches.map(({ layer }) => layer)).toEqual(['flood']);
  const marks = AGES.flatMap((age) => marksAt(touches, age));
  expect(marks.some(({ glyph }) => '<>0^v'.includes(glyph))).toBe(false);
  // Foam, or on its way back to the water.
  for (const { color } of marks) expect((color >> 16) & 255).toBeGreaterThan(color & 255);
  const wide = (age: number) =>
    Math.max(...marksAt(touches, age).map(({ across }) => Math.abs(across)));
  expect(wide(0.05)).toBeLessThan(wide(1));
});

it('has the drops it throws up fall back round it, each in a small ring of its own', () => {
  const landed = marksAt(click().touches, 0.65).filter(({ color }) => color === FOAM.water);
  expect(landed.length).toBeGreaterThanOrEqual(2);
  for (const { across, down } of landed) expect(Math.hypot(across, down)).toBeGreaterThan(1);
  expect(marksAt(click().touches, 1.5).filter(({ color }) => color === FOAM.water)).toEqual([]);
});

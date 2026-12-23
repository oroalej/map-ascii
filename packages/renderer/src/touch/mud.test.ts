import { expect, it } from 'vitest';
import { squelch } from './mud';
import { groundFrom, marksAt, sceneOf } from './testing';

it('presses the mud in, throws a few specks that stay, and fills with water', () => {
  const { touches, reply } = squelch(groundFrom(['mmmmm']), sceneOf({ zoom: 20 }))!;
  expect(reply).toEqual({ kind: 'bed' });
  expect(touches[0]!.layer).toBe('ground');
  const middle = (age: number) =>
    marksAt(touches, age).find(({ across, down }) => across === 0 && down === 0)!.glyph;
  expect(middle(0.3)).toBe('.');
  expect(middle(1.5)).toBe('~');
  const reach = (age: number) =>
    Math.max(...marksAt(touches, age).map(({ across }) => Math.abs(across)));
  expect(reach(0.05)).toBeLessThan(reach(0.5));
  expect(reach(0.5)).toBe(reach(2));
});

import { expect, it } from 'vitest';
import { river } from './river';
import { drawn, eventOf, frameOf, place } from './stage.test-utils';

const flowing = frameOf({ event: eventOf('fluvial') });
const click = { at: place(50, 50), ground: 'water' } as const;

it('sets a candle on the water while the procession is on, which floats off and burns down', () => {
  const part = river();
  expect(part.tap!(click, frameOf())).toBeUndefined();
  expect(part.tap!({ ...click, ground: 'grass' }, flowing)).toBeUndefined();
  expect(part.seen!(flowing)).toEqual([]);
  expect(part.tap!(click, flowing)).toBe('river-candle');
  expect(part.seen!(flowing)).toEqual(['river-candles']);

  const at = (time: number) => {
    const { lines, stage } = drawn(part, { ...flowing, time });
    const row = lines.findIndex((line) => line.trim());
    return { row, col: row < 0 ? -1 : lines[row]!.search(/\S/), lit: Math.max(...stage.light.filter((_, i) => i % 4 === 0)) }; // prettier-ignore
  };
  const [soon, later] = [at(2), at(40)];
  expect(soon.lit).toBeGreaterThan(60);
  expect(soon.row).toBe(25);
  expect(later.col).toBeGreaterThan(soon.col + 5);
  expect(at(200)).toMatchObject({ row: -1, lit: 0 });
});

it('forgets the candles once it is over', () => {
  const part = river();
  part.tap!(click, flowing);
  part.clear!();
  expect(part.seen!(flowing)).toEqual([]);
  expect(drawn(part, flowing).lines.join('').trim()).toBe('');
});

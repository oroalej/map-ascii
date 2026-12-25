import { expect, it } from 'vitest';
import type { WorksThing } from '../life/street-works';
import { Role, type Stamp } from './stamps';
import { worksStamp } from './works';

const text = ({ cols, rows, cells }: Stamp) =>
  Array.from({ length: rows }, (_, row) =>
    Array.from({ length: cols }, (_, col) => {
      const at = (row * cols + col) * 2;
      return cells[at + 1]! > Role.clear ? String.fromCharCode(cells[at]!) : ' ';
    }).join(''),
  );
const NEAR = [0.34, 0.56] as const;
const thing = (kind: WorksThing['kind'], over: Partial<WorksThing> = {}): WorksThing => ({
  kind,
  length: 4,
  width: 2,
  ...over,
});
/** Its characters, but for the empty margin. */
const count = (stamp: Stamp) => text(stamp).join('').replaceAll(' ', '').length;

it('draws a pit as a broken edge round the dark, emptier the deeper it is', () => {
  const [shallow, deep] = [0.1, 1].map((amount) => worksStamp(thing('pit', { amount }), 0, 0, NEAR)); // prettier-ignore
  expect(count(deep!)).toBeLessThan(count(shallow!));
  const rows = text(deep!).slice(1, -1);
  expect(rows[0]!.trim()).toHaveLength(12);
  expect(rows[1]!.trim()).toMatch(/^\S[ .:]+\S$/);
});

it('keeps the size of what lies there, whichever way the street goes', () => {
  const across = text(worksStamp(thing('pit'), 0, 0, NEAR)),
    down = text(worksStamp(thing('pit'), 0, Math.PI / 2, NEAR));
  expect([across[0]!.length - 2, across.length - 2]).toEqual([12, 4]);
  expect([down[0]!.length - 2, down.length - 2]).toEqual([6, 7]);
});

it('piles soil and gravel up in the middle, and more of it the higher they are', () => {
  for (const kind of ['soil', 'gravel'] as const) {
    const [low, high] = [0.25, 1].map((amount) => worksStamp(thing(kind, { amount }), 0, 0, NEAR));
    const heavy = (stamp: Stamp) => text(stamp).join('').replace(/[ .:]/g, '').length;
    expect(heavy(high!), kind).toBeGreaterThan(heavy(low!));
    const rows = text(high!).slice(1, -1);
    expect(rows[2]!.trim().length, kind).toBeGreaterThan(rows[0]!.trim().length);
  }
});

it('has a new patch fade into the street around it', () => {
  const glyphs = [1, 0.5, 0].map((amount) =>
    text(worksStamp(thing('patch', { amount }), 0, 0, NEAR))[2]!.trim(),
  );
  expect(new Set(glyphs).size).toBe(3);
  for (const row of glyphs) expect(new Set(row).size).toBe(1);
});

it('shows a cone or a bag as one character from further away, and never nothing', () => {
  for (const kind of ['cone', 'sack'] as const) {
    expect(count(worksStamp(thing(kind), 0, 0, NEAR)), kind).toBe(3);
    for (const size of [2, 3, 4])
      expect(count(worksStamp(thing(kind), size, 0, [1, 1.6])), kind).toBe(1);
  }
  expect(count(worksStamp(thing('pit', { length: 0.5, width: 0.5 }), 4, 0, [3, 5]))).toBe(1);
});

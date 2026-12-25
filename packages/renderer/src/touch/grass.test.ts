import { expect, it } from 'vitest';
import { sample } from '../life/exhaust';
import { letter } from '../shaders/drawings';
import { brush } from './grass';
import { groundFrom, marksAt, sceneOf } from './testing';
import type { TouchScene } from './touches';

const LAWN = Array.from({ length: 41 }, () => 'g'.repeat(41));
/** The same with a street a meter to the right. */
const VERGE = LAWN.map((row) => row.slice(0, 21) + '.'.repeat(20));
const FIELD = LAWN.map((row) => row.replaceAll('g', 'f'));
const SEEDS = Array.from({ length: 24 }, (_, i) => i * 7919);
const AGES = Array.from({ length: 45 }, (_, i) => i * 0.1);
const BLADES = ['\\', '/', '_', ',', "'", '"', '|', '.'];

const click = (rows: readonly string[], seed: number, more: Partial<TouchScene> = {}) =>
  brush(groundFrom(rows), sceneOf({ chance: (tag) => sample(seed, tag, 0), ...more }))!.touches;
/** Only the ring: nobody is left in the grass. */
const ring = (rows: readonly string[], age: number) =>
  marksAt(click(rows, 1, { again: 9 }), age).filter(({ glyph }) => BLADES.includes(glyph));

it('parts the blades in a ring that opens, and lets them stand up again', () => {
  const reach = (age: number) => Math.max(...ring(LAWN, age).map(({ across }) => Math.abs(across)));
  expect(reach(0.1)).toBeLessThan(reach(0.3));
  expect(reach(0.3)).toBeLessThan(reach(0.7));
  expect(reach(0.7)).toBe(4);
  const open = ring(LAWN, 0.8);
  expect(open.length).toBeGreaterThan(20);
  // Away from the middle on each side of it.
  for (const { glyph, across, down } of open)
    if (!down && Math.abs(across) > 1) expect(glyph).toBe(across < 0 ? '\\' : '/');
  expect(ring(LAWN, 1.2).some(({ glyph }) => glyph === '|')).toBe(true);
  expect(ring(LAWN, 1.7)).toEqual([]);
});

it('leaves nothing standing between them, and the night to the shader', () => {
  const marks = (night: number) => marksAt(click(LAWN, 1, { again: 9, night }), 0.8);
  const inside = new Set(marks(0).map(({ across, down }) => `${across} ${down}`));
  for (let down = -2; down <= 2; down++)
    for (let across = -3; across <= 3; across++) expect(inside).toContain(`${across} ${down}`);
  expect(marks(0).some(({ glyph }) => glyph === ' ')).toBe(true);
  expect(marks(1)).toEqual(marks(0));
});

it('parts only what is grass', () => {
  const beyond = (rows: readonly string[]) =>
    marksAt(click(rows, 1, { again: 9 }), 0.8).filter(({ across }) => across * 0.7 >= 1).length;
  expect(beyond(LAWN)).toBeGreaterThan(5);
  expect(beyond(VERGE)).toBe(0);
});

it('parts straw where the lawn has dried, and green blades where it has not, or a field is', () => {
  const colors = (share: number, rows = LAWN) => {
    const straw = { share, at: [0, 0] as const };
    const marks = marksAt(click(rows, 1, { again: 9, straw }), 0.8);
    return new Set(marks.filter(({ glyph }) => glyph !== ' ').map(({ color }) => color));
  };
  const [green, dry] = [colors(0), colors(1)];
  expect(colors(1, FIELD)).toEqual(green);
  expect([...green].some((color) => dry.has(color))).toBe(false);
  for (const color of dry) expect(color >> 16).toBeGreaterThan((color >> 8) & 255);
});

it('stirs up the dry leaves in the clearing of a wood, as many as lie there', () => {
  const clearing = LAWN.map((row) => row.replaceAll('g', 'o'));
  const brown = (rows: readonly string[], fallen: number) =>
    marksAt(click(rows, 1, { again: 9, fallen }), 0.8).filter(({ color }) => color === 0xb8743a);
  expect(brown(clearing, 0.9).length).toBeGreaterThan(5);
  expect(brown(clearing, 0)).toEqual([]);
  expect(brown(LAWN, 0.9)).toEqual([]);
  const { reply } = brush(groundFrom(clearing), sceneOf({ fallen: 0.9 }))!;
  expect(reply).toEqual({ kind: 'grass', leaves: 0.9 });
  expect(brush(groundFrom(LAWN), sceneOf({ fallen: 0.9 }))!.reply).toEqual({ kind: 'grass' });
});

it('has two or three grasshoppers by day, and fireflies that shine in the dark', () => {
  for (const seed of SEEDS) {
    const leaping = marksAt(click(LAWN, seed), 0.5).filter(({ color }) => color === 0xdcff5a);
    expect(leaping.length).toBeGreaterThanOrEqual(2);
    expect(leaping.length).toBeLessThanOrEqual(3);
    const night = AGES.map((age) =>
      marksAt(click(LAWN, seed, { night: 1 }), age).filter(({ glows }) => glows),
    );
    // They come and go as those in the trees do (fireflies.ts).
    expect(new Set(night.flat().map(({ glyph }) => glyph))).toEqual(new Set(['.', ':', '*']));
    const lit = Math.max(...night.map((marks) => marks.length));
    expect(lit).toBeGreaterThanOrEqual(2);
    expect(lit).toBeLessThanOrEqual(7);
    // They rise.
    const heights = (from: number, to: number) => night.slice(from, to).flatMap((marks) => marks.map(({ down }) => down)); // prettier-ignore
    expect(Math.min(...heights(25, 40))).toBeLessThan(Math.min(...heights(0, 6), 1));
  }
  expect(AGES.flatMap((age) => marksAt(click(LAWN, 1), age)).some(({ glows }) => glows)).toBe(
    false,
  );
});

it('has fewer of them each time it is stirred, and is over in its time', () => {
  const parts = (night: number, again: number) =>
    SEEDS.reduce(
      (sum, seed) => sum + AGES.flatMap((age) => marksAt(click(LAWN, seed, { night, again }), age).filter(({ glows, color }) => glows || color === 0xdcff5a)).length, // prettier-ignore
      0,
    );
  for (const night of [0, 1]) expect(parts(night, 1)).toBeLessThan(0.75 * parts(night, 0));
  for (const night of [0, 1])
    for (const seed of SEEDS) {
      const [touch] = click(LAWN, seed, { night });
      expect(touch!.layer).toBe('ground');
      const glyphs = AGES.flatMap((age) => marksAt([touch!], age).map(({ glyph }) => glyph));
      for (const glyph of new Set(glyphs)) expect(() => letter(glyph)).not.toThrow();
      expect(marksAt([{ ...touch!, seconds: 99 }], touch!.seconds)).toEqual([]);
    }
});

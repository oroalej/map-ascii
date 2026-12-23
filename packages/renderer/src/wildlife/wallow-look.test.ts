import { expect, it } from 'vitest';
import { ARTS, artStamp, FACINGS, type Art } from '../drawings/stamps';
import { marksAt } from '../touch/testing';
import type { Pen, Touch } from '../touch/touches';
import { depthIn, drawFoam, drawPool, drawRing, poolArt, type Lying } from './wallow-look';

const LIES: Lying = { east: 0, south: 0, way: 0.6 };
const POOL = { long: 3.7, wide: 2.6, turn: 1, shape: 0 };
const touch = (draw: (pen: Pen) => void): Touch[] => [
  { at: [123.2, 13.62], seconds: 9, layer: 'water', draw },
];
/** Its drawings at one of the sizes, for each way it faces. */
const facings = (size: number): Art[][] => {
  const arts = ARTS['carabao-bath'][size]!;
  const steps = arts.length / FACINGS;
  return Array.from({ length: FACINGS }, (_, i) => arts.slice(i * steps, (i + 1) * steps));
};

it('is a broad back in dense characters, with a head and a horn to either side of it, whichever way', () => {
  for (const size of [0, 1, 2, 3])
    for (const arts of facings(size)) {
      const [glyphs, roles] = [0, 1].map((side) => arts[0]!.map((line) => line[side]).join(''));
      const inked = [...glyphs!].filter((glyph) => glyph !== ' ');
      expect(inked.filter((glyph) => '#%@'.includes(glyph)).length).toBeGreaterThanOrEqual(
        inked.length * 0.35,
      );
      expect(glyphs).toContain('@');
      // Down to a few characters there is no room for the horns.
      if (size < 2) expect([...roles!].filter((role) => role === 'c').length).toBeGreaterThan(3);
      // It is wet, not white: nothing on it is as pale as the horns of one that walks.
      expect(roles).not.toMatch(/[hbgFS]/);
    }
});

it('keeps its place while it breathes and turns its head', () => {
  for (const size of [0, 1, 2])
    for (const arts of facings(size)) {
      expect(arts).toHaveLength(6);
      const boxes = arts.map((art) => artStamp(art)).map(({ cols, rows }) => `${cols}x${rows}`);
      expect(new Set(boxes).size).toBe(1);
      const looks = arts.map((art) => art.map(([glyphs]) => glyphs).join('\n'));
      expect(new Set(looks).size).toBe(arts.length);
    }
});

it('opens a ring round it that breaks up as it goes, and stops where the mud does', () => {
  const at = (age: number, holds?: (east: number, south: number) => boolean) =>
    marksAt(
      touch((pen) => drawRing(pen, LIES, { age, seconds: 2, from: 0.6, to: 6, seed: 3 }, holds && { mud: true, holds })), // prettier-ignore
      0,
      { wide: 0.4, tall: 0.66 },
    );
  const farOf = (marks: ReturnType<typeof at>) =>
    Math.max(...marks.map(({ across, down }) => Math.hypot(across * 0.4, down * 0.66)));
  const [soon, late] = [at(0.3), at(1.6)];
  expect(farOf(late)).toBeGreaterThan(farOf(soon) + 1.5);
  expect(at(-0.1)).toHaveLength(0);
  expect(at(2)).toHaveLength(0);
  // There is more of a small ring than of a wide one, by how far round each is.
  expect(soon.length / farOf(soon)).toBeGreaterThan(late.length / farOf(late));
  expect(late.length).toBeGreaterThan(0);
  expect(at(1.6, (east, south) => depthIn(POOL, east, south) < 0.97)).toHaveLength(0);
});

it('leaves its back clear of the foam', () => {
  const foam = marksAt(
    touch((pen) => drawFoam(pen, { ...LIES, way: 0 }, { age: 0.1, seed: 5, size: 0.5 })),
    0,
    { wide: 0.4, tall: 0.66 },
  );
  expect(foam.length).toBeGreaterThan(5);
  expect(foam.filter(({ across, down }) => Math.abs(across) < 3 && !down)).toHaveLength(0);
});

it('lies in a pool of its own shape, in characters of the map at every zoom', () => {
  for (const wide of [0.3, 0.5, 0.8, 1.5])
    for (const shape of [0, 1]) {
      const art = poolArt({ ...POOL, shape }, wide, wide * 1.65);
      for (const [glyphs, roles] of art) {
        expect(roles).toHaveLength(glyphs.length);
        expect([...roles].map((role) => role === ' ')).toEqual(
          [...glyphs].map((glyph) => glyph === ' '),
        );
      }
      // Mud all through, and nothing in the corners.
      const middle = art[art.length >> 1]![0];
      expect(middle.trim()).not.toContain('  ');
      expect(art[0]![0][0]).toBe(' ');
    }
  const drawn = marksAt(
    touch((pen) => drawPool(pen, POOL)),
    0,
  );
  expect(drawn.length).toBeGreaterThan(20);
});

import { expect, it } from 'vitest';
import { flipped, holeArt, lookOf, patchSize, sheetArt, tarpArt, type Size } from './sheet';

/** A character at zoom 18.5, 19.5 and 20.5, m. */
const SIZES: readonly Size[] = [
  [1.35, 2.2],
  [0.72, 1.2],
  [0.38, 0.63],
];
const rows = (art: readonly (readonly [string, string])[]) => art.map(([glyphs]) => glyphs);

it('draws a sheet of iron in three to seven characters, whichever way it is turned', () => {
  const [far, near] = [SIZES[0]!, SIZES[1]!];
  expect(rows(sheetArt(near, lookOf(0, 'face')))).toEqual(['[===]']);
  expect(rows(sheetArt(near, lookOf(0, 'edge')))).toEqual(['-----']);
  expect(rows(sheetArt(near, lookOf(0.25, 'face')))).toEqual(['|H|', '|H|', '|H|']);
  expect(rows(sheetArt(near, lookOf(0.375, 'back')))).toEqual(['  /-/', ' /-/ ', '/-/  ']);
  expect(rows(sheetArt(far, lookOf(0, 'face')))).toEqual(['[=]']);
  for (const size of SIZES)
    for (let turned = 0; turned < 1; turned += 0.1)
      for (let over = 0; over < 1; over += 0.1)
        for (const [glyphs, roles] of sheetArt(size, lookOf(turned, over), 1)) {
          expect(glyphs.length).toBeLessThanOrEqual(7);
          expect(roles.replace(/[pa]/g, '#')).toBe(glyphs.replace(/[^ ]/g, '#'));
        }
});

it('goes through its face, its edge and its rusty underside as it tumbles over', () => {
  const seen = new Set(Array.from({ length: 20 }, (_, i) => lookOf(0, i / 20).tilt));
  expect(seen).toEqual(new Set(['face', 'part', 'edge', 'back']));
});

it('unrolls the tarp column by column over the hole, from the far side, and weighs it down', () => {
  const size = SIZES[1]!;
  expect(patchSize(size)).toEqual({ cols: 7, rows: 3 });
  expect(rows(holeArt(size))).toEqual(['+-+-+', '+-+-+']);
  expect(rows(tarpArt(size, -1, 3, 0)).map((row) => row.replace('%', '#'))).toEqual(
    Array(3).fill('    H##'),
  );
  expect(rows(tarpArt(size, 1, 3, 0)).map((row) => row.replace('%', '#'))).toEqual(
    Array(3).fill('##H    '),
  );
  const done = rows(tarpArt(size, -1, 7, 4));
  expect([done[0]![0], done[0]![6], done[2]![0], done[2]![6]]).toEqual(['o', 'o', 'o', 'o']);
  expect(done.join('').replace(/[#%]/g, '')).toBe('oooo');
});

it('mirrors a drawing', () => {
  expect(flipped([['(@/', 'pcl'], ['a', 'u']])).toEqual([['\\@)', 'lcp'], ['  a', '  u']]); // prettier-ignore
});

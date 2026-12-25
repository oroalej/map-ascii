import { expect, it } from 'vitest';
import { flapArt, flipped, holeArt, lookOf, patchSize, SHEET_PAINTS, sheetArt, tarpArt, type Size } from './sheet'; // prettier-ignore

/** A character at zoom 18.5, 19.5 and 20.5, m. */
const SIZES: readonly Size[] = [
  [1.35, 2.2],
  [0.72, 1.2],
  [0.38, 0.63],
];
const rows = (art: readonly (readonly [string, string])[]) => art.map(([glyphs]) => glyphs);

/** How many characters of it there are. */
const sizeOf = (art: ReturnType<typeof sheetArt>) => rows(art).join('').replace(/ /g, '').length;

it('draws a sheet of iron as large as it is, whichever way it is turned', () => {
  const [far, near] = [SIZES[0]!, SIZES[1]!];
  const flat = (turned: number, over = 0) => sheetArt(near, lookOf(turned, over));
  expect(rows(flat(0))).toEqual(['=====', '=====']);
  expect(rows(flat(0.25))).toEqual(['|||', '|||', '|||']);
  expect(rows(flat(0.375))).toEqual(['   // ', ' //// ', ' //   ']);
  expect(rows(sheetArt(far, lookOf(0, 0)))).toEqual(['===']);
  for (const size of SIZES)
    for (let turn = 0; turn < 16; turn++)
      for (let tilt = 0; tilt < 16; tilt++) {
        const art = sheetArt(size, { turn, tilt }, 2);
        // It is one piece, and every row of it has some.
        for (const [glyphs, roles] of art) {
          expect(glyphs.trim()).toMatch(/^[^ ]+$/);
          expect(roles.replace(/[pa]/g, '#')).toBe(glyphs.replace(/[^ ]/g, '#'));
          expect(glyphs.length).toBeLessThanOrEqual(8);
        }
      }
  // From one step of a turn to the next it is about as large.
  for (let turn = 0; turn < 32; turn++) {
    const [a, b] = [turn, turn + 1].map((at) => sizeOf(sheetArt(near, lookOf(at / 32, 0))));
    expect(Math.abs(a! - b!)).toBeLessThanOrEqual(3);
  }
});

it('is narrower the further it is over, and shows its edge and its rusty underside', () => {
  const over = [0, 0.125, 0.25, 0.5].map((tilt) => lookOf(0.25, tilt));
  const sizes = over.map((look) => sizeOf(sheetArt(SIZES[1]!, look)));
  expect(sizes[0]).toBeGreaterThan(sizes[1]!);
  expect(sizes[1]).toBeGreaterThan(sizes[2]!);
  expect(sizes[3]).toBe(sizes[0]);
  const { face, dull, back } = SHEET_PAINTS;
  expect(over.map(({ paints }) => paints)).toEqual([face, face, dull, back]);
});

it('folds a sheet that flaps over its upper edge', () => {
  const size = SIZES[1]!;
  expect(rows(flapArt(size, 2, false))).toEqual(['[=====]', '[=====]']);
  expect(rows(flapArt(size, 0, true))).toEqual(['-------']);
  expect(rows(flapArt(size, 1, true))).toEqual(['/=====/']);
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

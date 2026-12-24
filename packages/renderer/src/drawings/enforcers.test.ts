import { expect, it } from 'vitest';
import { LETTERS } from '../shaders/ascii';
import { directingFigure, LIT_WAND, type Directing } from './enforcers';
import { artStamp, FACINGS, Role, type Art, type Figure } from './stamps';

const WORKS = ['halt', 'beckon', 'beckon-both'] as const satisfies readonly Directing[];
/** Longer than any of them takes to come round again, by one step at a time. */
const moments = Array.from({ length: 50 }, (_, i) => (i + 0.5) / 5);
const letters = new Set(LETTERS);
/** Where a drawing has such roles, in columns and rows from its middle, which is their head. */
const having = (art: Art, roles: string) =>
  art.flatMap(([, line], row) =>
    [...line].flatMap((role, col) =>
      roles.includes(role) ? [[col - (line.length >> 1), row - (art.length >> 1)] as const] : [],
    ),
  );
const text = (figure: Figure) => JSON.stringify(figure.sizes);

it('draws every pose in full round their head, in the characters of the map', () => {
  const poses = new Map<string, Figure>([['wand', LIT_WAND]]);
  for (const work of WORKS)
    for (const mirrored of [false, true])
      for (const wand of [false, true])
        for (const time of moments) {
          const pose = directingFigure(work, time, mirrored, wand);
          poses.set(pose.key, pose);
        }
  // A drawing is on the sheet once for all who are like that.
  expect(poses.size).toBeLessThan(60);
  for (const [key, { sizes }] of poses) {
    expect(sizes, key).toHaveLength(3);
    for (const [size, arts] of sizes.entries()) {
      expect(arts, key).toHaveLength(FACINGS);
      for (const [facing, art] of arts.entries()) {
        const label = `${key}, ${size}, ${facing}`;
        const wide = art[0]![0].length;
        expect([wide % 2, art.length % 2], label).toEqual([1, 1]);
        for (const [glyphs, roles] of art) {
          expect([glyphs.length, roles.length], label).toEqual([wide, wide]);
          expect([...roles].map((role) => role === ' ')).toEqual([...glyphs].map((g) => g === ' '));
          expect(
            [...glyphs].every((glyph) => letters.has(glyph)),
            label,
          ).toBe(true);
        }
        if (key !== 'wand') {
          expect(art[art.length >> 1]![0][wide >> 1], label).toBe('@');
          expect(having(art, 'c'), label).toContainEqual([0, 0]);
          // One white glove shows at least: a small one's arm that hangs down is not drawn.
          expect(having(art, 'h').length, label).toBeGreaterThan(0);
        }
        for (const turn of [0, 1, 2, 3]) {
          const { cells } = artStamp(art, turn);
          for (let i = 0; i < cells.length; i += 2)
            expect(letters.has(String.fromCharCode(cells[i]!)) || !cells[i + 1], label).toBe(true);
        }
      }
    }
  }
});

it('lights the wand in the hand that signals, and has none by day', () => {
  for (const work of WORKS)
    for (const time of moments) {
      const [day, night] = [false, true].map((wand) => directingFigure(work, time, false, wand));
      for (const [size, arts] of night!.sizes.entries())
        for (const [facing, art] of arts.entries()) {
          expect(having(art, 'A').length, `${work}, ${time}`).toBeGreaterThan(0);
          expect(having(day!.sizes[size]![facing]!, 'A')).toEqual([]);
        }
    }
  // It glows as the lit blinker of a vehicle does.
  const { cells } = artStamp(LIT_WAND.sizes[0]![0]!);
  expect([...cells].filter((role, i) => i & 1 && role === Role.signal)).toHaveLength(2);
});

it('holds the palm toward the street they face, and waves on the one to their right', () => {
  for (const size of [0, 1, 2]) {
    // Facing right, their right is down the screen: the palm is ahead, the other arm out.
    const [halt] = directingFigure('halt', 0, false, false).sizes[size]!;
    const gloves = having(halt!, 'h');
    expect(Math.max(...gloves.map(([col]) => col)), `${size}`).toBeGreaterThan(1);
    expect(Math.min(...gloves.map(([, row]) => row)), `${size}`).toBeLessThan(0);
    expect(Math.max(...gloves.map(([, row]) => row)), `${size}`).toBeLessThan(2);
    for (const work of ['beckon', 'beckon-both'] as const) {
      const [wave] = directingFigure(work, 0, false, false).sizes[size]!;
      expect(Math.max(...having(wave!, 'h').map(([, row]) => row)), `${size}`).toBeGreaterThan(0);
    }
    // One street is waved on with one arm, and two streets with both held out.
    const stills = WORKS.map((work) => directingFigure(work, 0, false, false).sizes[size]);
    expect(new Set(stills.map((arts) => JSON.stringify(arts))).size, `${size}`).toBe(3);
  }
});

it('has the other arm do it in a drawing that is mirrored', () => {
  const [one, other] = [false, true].map((mirrored) =>
    WORKS.map((work) => text(directingFigure(work, 0.5, mirrored, true))),
  );
  for (const i of [0, 1]) expect(one![i]).not.toBe(other![i]);
  // Seen from above in a mirror, their left arm is where the right one was.
  const lowest = (mirrored: boolean) => {
    const [art] = directingFigure('beckon', 0, mirrored, false).sizes[0]!;
    return Math.max(...having(art!, 'h').map(([, row]) => row));
  };
  expect(lowest(false)).toBeGreaterThan(2);
  expect(lowest(true)).toBeLessThan(3);
});

it('waves with a stroke a second, three to a turn, first with the right hand', () => {
  /** When the right and the left arm come in to the chin, s: `[0, 1, 2]` is a stroke each second. */
  const strokes = (work: Directing, side: 'right' | 'left', seconds: number) => {
    const chins: number[] = [];
    for (let step = 0; step < seconds * 5; step++) {
      const { key } = directingFigure(work, (step + 0.5) / 5, false, false);
      const [, right, left] = /:(\d)(\d)/.exec(key)!;
      if ((side === 'right' ? right : left) === '3') chins.push(Math.floor(step / 5));
    }
    return chins;
  };
  expect(strokes('beckon', 'right', 4.6)).toEqual([0, 1, 2]);
  expect(strokes('beckon', 'left', 20)).toEqual([]);
  expect(strokes('beckon-both', 'right', 7.6)).toEqual([0, 1, 2]);
  expect(strokes('beckon-both', 'left', 7.6)).toEqual([4, 5, 6]);
  // It comes round again after a rest, and a street that is held is pushed back now and then.
  const [first, again] = [0.1, 4.7].map((time) => directingFigure('beckon', time, false, false));
  expect(again).toBe(first);
  const holds = moments.map((time) => directingFigure('halt', time, false, false).key);
  expect(new Set(holds).size).toBe(2);
  expect(holds.filter((key) => key === holds[0]).length).toBeGreaterThan(40);
});

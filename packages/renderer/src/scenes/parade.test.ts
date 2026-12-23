import type { HistoryPosition, SceneAct } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { LETTERS } from '../shaders/ascii';
import { play } from './play';
import { Stage, type StageView } from './stage';

const [COLS, ROWS] = [160, 60];
/** Characters of `wide` by twice as many m, and a degree is a meter from the middle. */
const view = (wide: number): StageView => ({
  cols: COLS,
  rows: ROWS,
  wide,
  tall: wide * 2,
  base: [0, 0],
  project: (x, y) => [COLS / 2 + x / wide, ROWS / 2 - y / (wide * 2)],
});
/** What an act has drawn, blanks left out: a blank only keeps the ground clear. */
function played(act: SceneAct, time: number, wide = 1.5) {
  const stage = new Stage();
  play(stage, view(wide), { still: time, acts: [act] }, time, false);
  const cells = [];
  for (let i = 0; i < COLS * ROWS; i++) {
    const glyph = LETTERS[stage.marks[i * 4 + 3]! - 1] ?? ' ';
    if (glyph !== ' ') cells.push({ col: i % COLS, row: Math.floor(i / COLS), glyph });
  }
  return cells;
}
const street: HistoryPosition[] = [
  [-150, 0],
  [150, 0],
];

describe('parade', () => {
  const act: SceneAct = { kind: 'parade', path: street, groups: ['cadets', 'majorettes'] };

  it('keeps coming for as long as one looks on', () => {
    for (const time of [120, 1200, 12000]) {
      const cells = played(act, time);
      expect(cells.filter(({ glyph }) => glyph === 'O').length).toBeGreaterThan(15);
      expect(cells.some(({ glyph }) => glyph === 'A')).toBe(true);
    }
  });

  it('throws all the batons at the same moment', () => {
    const highest = (time: number) => {
      const cells = played({ ...act, groups: ['majorettes'] }, time);
      // The flags are left out: an `o` is the end of a baton.
      return Math.min(...cells.filter(({ glyph }) => glyph === 'o').map(({ row }) => row));
    };
    expect(highest(402) - highest(400.65)).toBeGreaterThanOrEqual(3);
  });
});

describe('onlookers', () => {
  const spots: HistoryPosition[] = [
    [0, 40],
    [0, -40],
  ];
  const act: SceneAct = { kind: 'onlookers', spots, street, start: 0, speed: 1 };

  it('has them look at the street from both of its sides', () => {
    const cells = played(act, 0);
    const heads = (north: boolean) =>
      cells.filter(({ row, glyph }) => row < ROWS / 2 === north && '@o'.includes(glyph));
    const roof = (north: boolean) =>
      Math.min(...cells.filter(({ row, glyph }) => row < ROWS / 2 === north && glyph === '/').map(({ row }) => row)); // prettier-ignore
    // North of it they stand under their roof, south of it on a balcony beyond the roof.
    expect(Math.min(...heads(true).map(({ row }) => row))).toBeGreaterThan(roof(true));
    expect(Math.min(...heads(false).map(({ row }) => row))).toBeLessThanOrEqual(roof(false));
  });

  it('has more of them wave while it goes by', () => {
    const waving = (time: number) =>
      played(act, time).filter(({ glyph }) => '~%'.includes(glyph)).length;
    expect(waving(150)).toBeGreaterThan(waving(0) + 5);
  });
});

describe('drive', () => {
  it('keeps both ways of a street apart where they are drawn larger than they are', () => {
    const rows = (path: HistoryPosition[], keeps?: 'left' | 'right') => {
      const act: SceneAct = { kind: 'drive', craft: 'jeepney', path, count: 1, speed: 10, keeps };
      return new Set(played(act, 15, 3).map(({ row }) => row));
    };
    const lanes = [street.map(([x]) => [x, -1.6]), street.map(([x]) => [-x, 1.6])] as HistoryPosition[][]; // prettier-ignore
    const shared = (keeps?: 'left' | 'right') => {
      const [there, back] = lanes.map((path) => rows(path, keeps));
      return [...there!].filter((row) => back!.has(row)).length;
    };
    expect(shared('right')).toBeLessThan(shared());
  });
});

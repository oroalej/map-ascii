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
      // Heads in ranks, and the batons of those who twirl them.
      expect(cells.filter(({ glyph }) => glyph === 'o').length).toBeGreaterThan(40);
      expect(cells.some(({ glyph }) => '-\\|/'.includes(glyph))).toBe(true);
    }
  });

  it('throws all the batons at the same moment', () => {
    const ways = (time: number) => {
      const cells = played({ ...act, groups: ['majorettes'] }, time);
      return new Set(cells.map(({ glyph }) => glyph).filter((glyph) => '-\\|/'.includes(glyph)));
    };
    // In the air they all turn alike.
    expect(ways(400.65).size).toBe(1);
    expect(ways(402).size).toBeGreaterThan(1);
  });
});

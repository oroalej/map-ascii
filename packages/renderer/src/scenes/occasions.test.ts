import type { HistoryPosition, SceneAct } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { LETTERS } from '../shaders/ascii';
import { play } from './play';
import { On, Stage, type StageView } from './stage';

const [COLS, ROWS] = [120, 60];
/** Characters of 1.5 by 3 m, and a degree is a meter from the middle: the tests think in meters. */
const VIEW: StageView = {
  cols: COLS,
  rows: ROWS,
  wide: 1.5,
  tall: 3,
  base: [0, 0],
  project: (x, y) => [COLS / 2 + x / 1.5, ROWS / 2 - y / 3],
};
/** The characters of an act at a time, and where each of them may lie. */
function played(act: SceneAct, time: number) {
  const stage = new Stage();
  play(stage, VIEW, { still: time, acts: [act] }, time, false);
  return Array.from(stage.rules, (rule, i) => {
    const glyph = LETTERS[stage.marks[i * 4 + 3]! - 1] ?? ' ';
    return { glyph, col: i % COLS, row: Math.floor(i / COLS), rule };
  }).filter(({ glyph }) => glyph !== ' ');
}
const RIVER: HistoryPosition[] = [
  [-90, 0],
  [90, 0],
];
const middleOf = (cells: readonly { col: number }[]) =>
  cells.reduce((sum, { col }) => sum + col, 0) / cells.length;

describe('candlelight', () => {
  const act: SceneAct = { kind: 'candlelight', river: RIVER, width: 60, floats: 20, seconds: 6 }; // prettier-ignore
  const flames = (time: number) =>
    played(act, time).filter(({ glyph }) => glyph === '*' || glyph === '^');

  it('lights one candle from the other, down the river', () => {
    const [few, all] = [flames(2.5), flames(9)];
    expect(few.length).toBeGreaterThan(10);
    expect(all.length).toBeGreaterThan(few.length * 2);
    expect(middleOf(few)).toBeLessThan(middleOf(all) - 10);
  });

  it('has them glimmer on the water, not on the banks', () => {
    const glints = (time: number) => played(act, time).filter(({ glyph }) => glyph === '=');
    expect(glints(0)).toEqual([]);
    const all = glints(9);
    expect(all.length).toBeGreaterThan(3);
    expect(all.every(({ rule }) => rule === (On.water | On.lit))).toBe(true);
  });
});

describe('games', () => {
  it('ends with all the teams in the middle, and only the runners on the track', () => {
    const line: HistoryPosition[] = [
      [0, 43],
      [0, -43],
    ];
    const act: SceneAct = { kind: 'games', line, width: 86, band: 14, teams: 17, seconds: 40 };
    const heads = (time: number) => played(act, time).filter(({ glyph }) => glyph === 'o');
    const inside = (cells: ReturnType<typeof heads>) => cells.filter(({ col }) => Math.abs(col - COLS / 2) * 1.5 < 30); // prettier-ignore
    const apart = (cells: ReturnType<typeof heads>) => cells.reduce((sum, { col }) => sum + Math.abs(col - COLS / 2), 0) / cells.length; // prettier-ignore
    const [march, there] = [heads(8), heads(40.2)];
    expect(inside(there)).toHaveLength(17 * 24);
    expect(there).toHaveLength(17 * 24 + 4);
    // They march in from both sides.
    expect(apart(march)).toBeGreaterThan(apart(there) + 3);
  });
});

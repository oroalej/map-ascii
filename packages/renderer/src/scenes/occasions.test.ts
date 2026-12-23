import type { HistoryPosition, SceneAct } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { LETTERS } from '../shaders/ascii';
import { lowLetters } from './font';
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
/** What an act looks like at a time: lines of characters, and where each of them may lie. */
function played(act: SceneAct, time: number) {
  const stage = new Stage();
  play(stage, VIEW, { still: time, acts: [act] }, time, false);
  const glyphs = Array.from({ length: COLS * ROWS }, (_, i) => {
    const mark = stage.marks[i * 4 + 3]!;
    return mark ? LETTERS[mark - 1]! : ' ';
  });
  const lines = Array.from({ length: ROWS }, (_, row) => glyphs.slice(row * COLS, (row + 1) * COLS).join('')); // prettier-ignore
  const cells = glyphs.flatMap((glyph, i) => glyph === ' ' ? [] : [{ glyph, col: i % COLS, row: Math.floor(i / COLS), rule: stage.rules[i]! }]); // prettier-ignore
  return { lines, cells };
}
const RIVER: HistoryPosition[] = [
  [-90, 0],
  [90, 0],
];
const middleOf = (cells: readonly { col: number }[]) =>
  cells.reduce((sum, { col }) => sum + col, 0) / cells.length;

describe('candlelight', () => {
  const act: SceneAct = { kind: 'candlelight', river: RIVER, width: 60, floats: 20, seconds: 6, tide: 5 }; // prettier-ignore
  const flames = (time: number) =>
    played(act, time).cells.filter(({ glyph }) => glyph === '*' || glyph === '^');

  it('lights one candle from the other, down the river', () => {
    const [few, all] = [flames(2.5), flames(9)];
    expect(few.length).toBeGreaterThan(10);
    expect(all.length).toBeGreaterThan(few.length * 2);
    expect(middleOf(few)).toBeLessThan(middleOf(all) - 10);
  });

  it('has its mud go under as the tide comes in', () => {
    const mud = (time: number) =>
      played(act, time).cells.filter(({ glyph, rule }) => glyph === '%' && rule === On.water);
    expect(mud(0.1).length).toBeGreaterThan(50);
    expect(mud(6)).toEqual([]);
  });
});

describe('pagoda', () => {
  it('lies still until they pull it, with its flowers in the water below it', () => {
    const act: SceneAct = { kind: 'pagoda', path: RIVER, boats: 2, speed: 5, start: 50, holds: 4 };
    const flowers = (time: number) => played(act, time).cells.filter(({ glyph }) => glyph === '&');
    const [before, held, gone] = [2, 4, 12].map(flowers);
    expect(middleOf(held!)).toBeCloseTo(middleOf(before!), 0);
    expect(middleOf(gone!)).toBeGreaterThan(middleOf(held!) + 15);
    const mirrored = held!.filter(({ rule }) => rule & On.water);
    expect(mirrored.length).toBeGreaterThan(5);
    const lowest = Math.max(...held!.filter(({ rule }) => !(rule & On.water)).map(({ row }) => row)); // prettier-ignore
    expect(Math.min(...mirrored.map(({ row }) => row))).toBeGreaterThan(lowest);
  });
});

describe('shelter', () => {
  it('has everyone upstairs before the water is in the house', () => {
    const act: SceneAct = { kind: 'shelter', at: [0, 0], floors: 3, places: 4, seconds: 10 };
    const heads = (time: number) => played(act, time).cells.filter(({ glyph }) => glyph === '@');
    const { lines } = played(act, 20);
    const ground = lines.map((line) => line.includes('=====')).lastIndexOf(true);
    // Its lowest rooms: some are still there on the way in, and nobody later.
    const below = (time: number) => heads(time).filter(({ row }) => row > ground - 6).length;
    expect(below(4)).toBeGreaterThan(1);
    expect(below(20)).toBe(0);
    // Two floors of four, somebody who looks after each, and the one from the door.
    expect(heads(20).length).toBeGreaterThanOrEqual(8);
    expect(lines[ground - 1]).toContain('~');
  });
});

describe('games', () => {
  it('ends with all the teams in the middle, and none of them on the track', () => {
    const line: HistoryPosition[] = [
      [0, 43],
      [0, -43],
    ];
    const act: SceneAct = { kind: 'games', line, width: 86, band: 14, teams: 17, seconds: 12 };
    const heads = (time: number) => played(act, time).cells.filter(({ glyph }) => glyph === '@');
    const inside = (cells: ReturnType<typeof heads>) => cells.filter(({ col }) => Math.abs(col - COLS / 2) * 1.5 < 30); // prettier-ignore
    const [march, there] = [heads(0.5), heads(12.2)];
    expect(there).toHaveLength(170);
    expect(inside(there)).toHaveLength(170);
    expect(inside(march).length).toBeLessThan(march.length / 2);
  });
});

/** Whether a text in low letters can be read somewhere in the lines. */
function says(lines: readonly string[], text: string) {
  const letters = lowLetters(text);
  const rows = [0, 1, 2, 3, 4].map((row) => letters.map((letter) => letter[row]).join('.'));
  const ink = lines.map((line) => line.replace(/[^#]/g, '.'));
  return ink.some((line, top) => {
    for (let at = line.indexOf(rows[0]!); at >= 0; at = line.indexOf(rows[0]!, at + 1))
      if (rows.every((row, i) => ink[top + i]?.startsWith(row, at))) return true;
    return false;
  });
}

describe('clinic', () => {
  it('counts to the number of each day', () => {
    const days = [
      { day: 1, count: 90 },
      { day: 4, count: 450 },
    ];
    const act: SceneAct = { kind: 'clinic', at: [0, 0], days, seconds: 14 };
    expect(says(played(act, 6.5).lines, 'DAY 1 90')).toBe(true);
    expect(says(played(act, 14).lines, 'DAY 4 450')).toBe(true);
    // In between no day is named, since nobody says how many it had.
    expect(says(played(act, 10).lines, 'DAY')).toBe(false);
  });
});

describe('tally', () => {
  it('ends with bars as long as the shares, and the numbers beside them', () => {
    const results = [
      { name: 'YES', count: 3000 },
      { name: 'NO', count: 1000 },
    ];
    const act: SceneAct = { kind: 'tally', at: [0, 0], results, opens: 3, seconds: 8 };
    expect(says(played(act, 2).lines, '3,000')).toBe(false);
    const { lines } = played(act, 9);
    expect(says(lines, '3,000') && says(lines, '1,000')).toBe(true);
    const bars = lines.flatMap((line) => line.match(/#{15,}/g) ?? []).map(({ length }) => length);
    expect(bars).toHaveLength(2);
    expect(bars[0]! / bars[1]!).toBeCloseTo(3, 0);
  });
});

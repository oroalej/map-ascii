import type { HistoryScene, SceneAct } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { LETTERS } from '../shaders/ascii';
import { wordOf } from './font';
import { play } from './play';
import { On, Stage } from './stage';

/** A stage of characters 2 m wide and 4 m high; a place is where it is in meters, by 1/1000. */
function staged(acts: SceneAct[], time: number, { cols = 160, rows = 70 } = {}) {
  const stage = new Stage();
  const project = (lng: number, lat: number) => [lng * 500, lat * 250] as const;
  const scene: HistoryScene = { still: 5, acts };
  play(stage, { cols, rows, wide: 2, tall: 4, base: [0, 0], project }, scene, time, false);
  const glyphs = Array.from({ length: cols * rows }, (_, i) => {
    const mark = stage.marks[i * 4 + 3]!;
    return mark ? LETTERS[mark - 1]! : ' ';
  });
  const lines = Array.from({ length: rows }, (_, row) =>
    glyphs.slice(row * cols, (row + 1) * cols).join(''),
  );
  return { stage, lines, count: (glyph: string) => glyphs.filter((g) => g === glyph).length };
}
const MIDDLE = [0.16, 0.14] as const;

describe('lights', () => {
  const candles: SceneAct = {
    kind: 'lights',
    at: MIDDLE,
    radius: 100,
    of: 'candles',
    count: 15,
    seconds: 10,
    ring: true,
  };
  it('lights every candle, one after the other', () => {
    // The flame of a candle stands on its heart, an `@`.
    const lit = [0, 3, 6, 12].map((time) => staged([candles], time).count('@'));
    expect(lit[0]).toBe(0);
    expect(lit[1]).toBeGreaterThan(0);
    expect(lit[2]).toBeGreaterThan(lit[1]!);
    expect(lit[2]).toBeLessThan(15);
    expect(lit[3]).toBe(15);
    expect(staged([{ ...candles, out: true }], 12).count('@')).toBe(0);
  });
  it('lights windows on roofs only', () => {
    const windows: SceneAct = { ...candles, of: 'windows', ring: false, count: 40 };
    const { stage, count } = staged([windows], 12);
    expect(count('#')).toBeGreaterThan(40);
    stage.rules.forEach((rule, i) => {
      if (stage.marks[i * 4 + 3]) expect(rule).toBe(On.lit | On.roofs);
    });
  });
});

describe('letters', () => {
  const name: SceneAct = {
    kind: 'letters',
    at: MIDDLE,
    text: 'OLDTOWN',
    into: 'NEW',
    of: 'light',
    tall: 60,
    holds: 5,
  };
  it('fit a word into the room there is, down to the smallest letters', () => {
    for (const room of [160, 90, 60]) {
      const word = wordOf('OLDTOWN', 15, room);
      expect(word.cols).toBeLessThanOrEqual(room);
      expect(word.pieces.every(({ col, row }) => col < word.cols && row < word.rows)).toBe(true);
    }
    expect(wordOf('OLD\nTOWN', 15, 160).cols).toBeLessThan(wordOf('OLDTOWN', 15, 160).cols);
  });
  it('turn into the other name, which then stays', () => {
    const [first, later, last] = [4.5, 16, 60].map((time) => staged([name], time).lines);
    /** How many columns of the stage have a character of theirs. */
    const breadth = (lines: string[]) =>
      [...lines[0]!].filter((_, col) => lines.some((line) => /[#@8]/.test(line[col]!))).length;
    expect(breadth(later!)).toBeGreaterThan(10);
    expect(breadth(later!)).toBeLessThan(breadth(first!));
    expect(breadth(last!)).toBe(breadth(later!));
  });
});

it('a scroll is written before it is sealed', () => {
  const scroll: SceneAct = { kind: 'scroll', at: MIDDLE, lines: 4, seal: true };
  /** Characters in the red of wax. */
  const wax = (time: number) => {
    const { stage } = staged([scroll], time);
    let all = 0;
    for (let i = 0; i < stage.marks.length; i += 4)
      if (stage.marks[i + 3] && stage.marks[i]! > 120 && stage.marks[i + 1]! < 90) all++;
    return all;
  };
  const written = (time: number) =>
    staged([scroll], time)
      .lines.join('')
      .match(/[uwnmv]/g)?.length ?? 0;
  expect(written(5)).toBeGreaterThan(written(2));
  expect(wax(3)).toBe(0);
  expect(written(14)).toBeGreaterThan(written(5));
  expect(wax(14)).toBeGreaterThan(20);
});

it('shows the same picture for the same time, whatever came before', () => {
  const acts: SceneAct[] = [
    { kind: 'shower', at: MIDDLE, radius: 80, of: 'petals' },
    { kind: 'bells', at: [0.05, 0.05], every: 6 },
    { kind: 'rays', at: [0.25, 0.2], radius: 60, gate: true },
  ];
  staged(acts, 3);
  const once = staged(acts, 7).lines;
  staged(acts, 21);
  expect(staged(acts, 7).lines).toEqual(once);
  expect(staged(acts, 7.6).lines).not.toEqual(once);
});

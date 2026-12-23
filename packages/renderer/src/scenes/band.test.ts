/** The band, the monument and what people do in a crowd. */
import type { HistoryPosition, SceneAct } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { LETTERS } from '../shaders/ascii';
import { play } from './play';
import { Stage } from './stage';

const COLS = 160,
  ROWS = 80;
/** A flat world: a degree is a meter, and a character covers one by two. */
const view = {
  cols: COLS,
  rows: ROWS,
  wide: 1,
  tall: 2,
  base: [0, 0] as const,
  project: (lng: number, lat: number) => [lng, -lat / 2] as const,
};
const at = (x: number, y: number): HistoryPosition => [x, -y];

type Found = { col: number; row: number; color: number };
/** Where each of these characters is on the screen `time` s into an act, and its color. */
function find(glyphs: string, act: SceneAct, time: number, still = false) {
  const stage = new Stage();
  play(stage, view, { still: 0, acts: [act] }, time, still);
  const found: Found[] = [];
  for (let i = 0; i < COLS * ROWS; i++) {
    const [r, g, b, number] = stage.marks.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number]; // prettier-ignore
    if (number && glyphs.includes(LETTERS[number - 1]!))
      found.push({ col: i % COLS, row: Math.floor(i / COLS), color: (r << 16) | (g << 8) | b });
  }
  return found;
}

describe('band', () => {
  const CAP = 0x7f9cff;
  const band: SceneAct = { kind: 'band', path: [at(0, 80), at(120, 80)], count: 10, speed: 5, start: 60, stops: true }; // prettier-ignore
  const caps = (time: number) => find('O', band, time).filter(({ color }) => color === CAP);

  it('has as many in it as the story says, three abreast behind the leader', () => {
    const all = caps(2);
    expect(all).toHaveLength(10);
    const files = new Map<number, number>();
    for (const { col } of all) files.set(col, (files.get(col) ?? 0) + 1);
    expect([...files.entries()].sort(([a], [b]) => b - a).map(([, count]) => count)).toEqual([1, 3, 3, 3]); // prettier-ignore
  });

  it('halts at the end of its way and plays on', () => {
    const front = (time: number) => Math.max(...caps(time).map(({ col }) => col));
    expect(front(4)).toBeLessThan(front(14));
    expect(front(40)).toBe(front(14));
    // The big drum is struck again and again.
    const struck = [30, 30.5, 31, 31.5].map((time) => find('*', band, time + 0.1).length);
    expect(Math.min(...struck)).toBeGreaterThan(0);
  });
});

describe('monument', () => {
  it('has as many portraits as there were people', () => {
    const portraits = find('0O', { kind: 'monument', at: at(80, 120), tall: 60, portraits: 15 }, 1);
    expect(portraits).toHaveLength(15);
  });
});

describe('crowd', () => {
  const middle = at(80, 80);
  const heads = (act: SceneAct, time: number) => find('O', act, time);

  it('gathers from all sides and is all there in time', () => {
    const gathers: SceneAct = { kind: 'crowd', at: middle, radius: 26, who: 'settler', count: 9, gathers: 6 }; // prettier-ignore
    const spread = (time: number) => {
      const all = heads(gathers, time).map(({ col, row }) => Math.hypot(col - 80, row * 2 - 80));
      return all.reduce((sum, far) => sum + far, 0) / all.length;
    };
    expect(spread(0)).toBeGreaterThan(spread(3));
    expect(spread(3)).toBeGreaterThan(spread(6));
    expect(heads(gathers, 6)).toHaveLength(9);
  });

  it('comes back after it fled, but not all the way', () => {
    const flees: SceneAct = { kind: 'crowd', at: middle, radius: 14, who: 'settler', count: 8, does: 'flees', returns: 5 }; // prettier-ignore
    const mean = (time: number) => {
      const all = heads(flees, time).map(({ col, row }) => Math.hypot(col - 80, row * 2 - 80));
      expect(all).toHaveLength(8);
      return all.reduce((sum, far) => sum + far, 0) / all.length;
    };
    expect(mean(5)).toBeGreaterThan(mean(14) + 4);
    expect(mean(14)).toBeGreaterThan(mean(0.01));
    expect(mean(60)).toBeCloseTo(mean(14));
  });

  it('keeps children at play within their ground', () => {
    const plays: SceneAct = { kind: 'crowd', at: middle, radius: 30, who: 'child', count: 6, does: 'plays' }; // prettier-ignore
    for (const time of [0, 3, 7, 12])
      for (const { col, row } of find('o', plays, time))
        expect(Math.hypot(col - 80, row * 2 - 80)).toBeLessThan(42);
  });

  it('is taught one lesson after another at the blackboard', () => {
    const teaches: SceneAct = { kind: 'crowd', at: middle, radius: 12, who: 'teacher', count: 1, does: 'teaches' }; // prettier-ignore
    const written = (glyph: string, time: number) => find(glyph, teaches, time).length;
    expect(written('B', 0.5)).toBe(0);
    expect(written('B', 8)).toBe(1);
    expect(written('B', 20)).toBe(0);
    expect(written('5', 20)).toBe(1);
  });
});

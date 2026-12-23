/** What people do together: stand as their own number, cut a ribbon, hang up a sheet with words. */
import type { HistoryPosition, SceneAct } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { LETTERS } from '../shaders/ascii';
import { play } from './play';
import { Stage } from './stage';

const ROWS = 60;
/** A flat world: a degree is a meter, and a character covers one by two. */
function shot(act: SceneAct, time: number, cols = 120) {
  const stage = new Stage();
  const view = {
    cols,
    rows: ROWS,
    wide: 1,
    tall: 2,
    base: [0, 0] as const,
    project: (x: number, y: number) => [x, -y / 2] as const,
  };
  play(stage, view, { still: 0, acts: [act] }, time);
  return Array.from({ length: ROWS }, (_, row) =>
    Array.from({ length: cols }, (_, col) => {
      const number = stage.marks[(row * cols + col) * 4 + 3]!;
      return number ? LETTERS[number - 1]! : ' ';
    }).join(''),
  );
}
const count = (lines: readonly string[], of: RegExp) => (lines.join('').match(of) ?? []).length;
const at = (x: number, y: number): HistoryPosition => [x, -y];

describe('people who stand as their own number', () => {
  const act: SceneAct = {
    kind: 'headcount',
    at: at(60, 50),
    count: 958,
    tall: 42,
    comes: [[at(-40, 20), at(20, 50)]],
    goes: [[at(90, 50), at(170, 20)]],
    seconds: 6,
    holds: 5,
  };

  it('are as many as it says, on a broad screen and on a narrow one', () => {
    for (const cols of [120, 57]) {
      const narrow = { ...act, at: at(cols / 2, 40) };
      expect(count(shot(narrow, 9, cols), /[@8&Y]/g)).toBe(958);
    }
  });

  it('come one after another, and go again', () => {
    const [few, all, none] = [2, 7, 21].map((time) => count(shot(act, time), /[@8&Y]/g));
    expect(few).toBeGreaterThan(10);
    expect(few).toBeLessThan(500);
    expect([all, none]).toEqual([958, 0]);
  });
});

describe('a ribbon', () => {
  const act: SceneAct = {
    kind: 'ribbon',
    line: [at(30, 60), at(90, 60)],
    who: ['townsfolk', 'child', 'child', 'townsfolk'],
    holds: 4,
  };
  /** What is left and right of the shears, below those who cut it. */
  const beside = (time: number) => {
    const rows = shot(act, time).slice(30, 38);
    return rows.flatMap((row) => [row.slice(44, 51), row.slice(69, 76)]);
  };

  it('hangs from post to post until it is cut in the middle', () => {
    expect(count(beside(3), /[#%=]/g)).toBeGreaterThan(30);
    expect(count(beside(7), /[#%=]/g)).toBe(0);
  });
});

describe('a banner', () => {
  it('shows its words in letters of strokes, on two lines', () => {
    const lines = shot({ kind: 'banner', at: at(60, 60), text: 'NOT\nI' }, 0);
    const rows = lines.filter((line) => line.includes('##'));
    // Five rows to a letter; the air may lift part of a line by one.
    expect(rows.length).toBeGreaterThanOrEqual(10);
    expect(rows.length).toBeLessThanOrEqual(12);
  });
});

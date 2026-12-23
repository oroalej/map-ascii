/** The people of the timeline's scenes: how they stand, walk, run and carry things. */
import type { HistoryPosition, SceneAct } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { FACINGS } from '../drawings/stamps';
import { LETTERS } from '../shaders/ascii';
import { DRESS } from './dress';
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

/** Where each of these characters is on the screen `time` s into an act. */
function find(glyphs: string, act: SceneAct, time: number, still = false) {
  const stage = new Stage();
  play(stage, view, { still: 0, acts: [act] }, time, still);
  const found: [col: number, row: number][] = [];
  for (let i = 0; i < COLS * ROWS; i++) {
    const number = stage.marks[i * 4 + 3]!;
    if (number && glyphs.includes(LETTERS[number - 1]!))
      found.push([i % COLS, Math.floor(i / COLS)]);
  }
  return found;
}

describe('dress', () => {
  it('has whole drawings that fit over a person', () => {
    for (const [name, sizes] of Object.entries(DRESS))
      for (const steps of sizes) {
        expect(steps.length === 1 || steps.length % FACINGS === 0 || steps.length < 5, name).toBe(true); // prettier-ignore
        for (const drawing of steps)
          for (const [glyphs, roles] of drawing) {
            expect(glyphs.length, name).toBe(drawing[0]![0].length);
            expect(roles.length, name).toBe(glyphs.length);
          }
      }
  });
});

describe('crowd', () => {
  const middle = { at: at(80, 80), radius: 60 };

  it('has as many people as the story says, in rows too', () => {
    const crowd = (does: 'stands' | 'rows'): SceneAct => ({ kind: 'crowd', ...middle, who: 'settler', count: 30, does }); // prettier-ignore
    expect(find('O', crowd('stands'), 1)).toHaveLength(30);
    const rows = find('O', crowd('rows'), 1);
    expect(rows).toHaveLength(30);
    expect(new Set(rows.map(([, row]) => row)).size).toBeLessThan(6);
  });

  it('leaves a way through and keeps inside its outline', () => {
    const lane = { path: [at(0, 80), at(160, 80)], width: 24 };
    const ring = [at(40, 30), at(120, 30), at(120, 130), at(40, 130)];
    const heads = find('@O', { kind: 'crowd', ...middle, who: 'pilgrim', count: 400, ring, lane }, 1); // prettier-ignore
    expect(heads.length).toBeGreaterThan(300);
    for (const [col, row] of heads) {
      // Give or take a character: people stand on whole ones.
      expect(Math.abs(row * 2 + 1 - 80)).toBeGreaterThanOrEqual(12 - 2);
      expect(col >= 40 && col < 120).toBe(true);
    }
  });

  it('runs from the middle for good', () => {
    const flees: SceneAct = { kind: 'crowd', at: at(80, 80), radius: 12, who: 'settler', count: 12, does: 'flees', holds: 2 }; // prettier-ignore
    const mean = (time: number) => {
      const far = find('O', flees, time).map(([col, row]) => Math.hypot(col - 80, row * 2 - 80));
      return far.reduce((sum, each) => sum + each, 0) / far.length;
    };
    expect(mean(6)).toBeGreaterThan(mean(1.9) + 8);
    expect(find('O', flees, 90)).toHaveLength(0);
  });
});

describe('walk', () => {
  const path = [at(0, 80), at(100, 80)];

  it('arrives and stays', () => {
    const walk: SceneAct = { kind: 'walk', path, who: 'settler', count: 4, speed: 10, stops: true };
    const last = (time: number) => Math.max(...find('O', walk, time).map(([col]) => col));
    expect(last(5)).toBeLessThan(60);
    expect(last(20)).toBeGreaterThan(95);
    expect(last(60)).toBe(last(20));
    expect(find('O', walk, 60)).toHaveLength(4);
  });

  it('keeps soldiers in line, and nobody else', () => {
    const files = (who: 'guard' | 'settler') =>
      new Set(find('O', { kind: 'walk', path, who, count: 9, abreast: 3, speed: 3, start: 90 }, 1).map(([col]) => col)).size; // prettier-ignore
    expect(files('guard')).toBe(3);
    expect(files('settler')).toBeGreaterThan(3);
  });

  it('crowns the statue once, and a still picture has it crowned', () => {
    const image: SceneAct = { kind: 'walk', path: [at(79, 90), at(80, 90)], who: 'pilgrim', count: 7, stops: true, start: 1, carries: 'image', crowned: 5 }; // prettier-ignore
    const crown = (time: number, still = false) => find('W', image, time, still)[0]!;
    const [before, after] = [crown(1), crown(9)];
    expect(after[1]).toBeLessThan(before[1]);
    expect(crown(60)).toEqual(after);
    expect(crown(9, true)).toEqual(after);
  });
});

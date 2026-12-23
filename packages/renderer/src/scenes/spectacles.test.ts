/** What a town turns out for: a school in its ranks, a film, boats that pull a statue, torches. */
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

/** What is on the screen `time` s into an act, line by line. */
function lines(act: SceneAct, time: number, still = false) {
  const stage = new Stage();
  play(stage, view, { still: 0, acts: [act] }, time, still);
  return Array.from({ length: ROWS }, (_, row) =>
    Array.from({ length: COLS }, (_, col) => {
      const number = stage.marks[(row * COLS + col) * 4 + 3]!;
      return number ? LETTERS[number - 1]! : ' ';
    }).join(''),
  );
}
const count = (glyphs: string, drawn: readonly string[]) =>
  [...drawn.join('')].filter((glyph) => glyphs.includes(glyph)).length;

describe('muster', () => {
  const school: SceneAct = { kind: 'muster', who: 'student', blocks: [{ at: at(50, 50), count: 200, abreast: 20 }, { at: at(50, 110), count: 40, abreast: 20, small: true }], into: at(140, 80), holds: 2, seconds: 20 }; // prettier-ignore

  it('has everybody in their ranks, and all of them inside in time', () => {
    expect(count('o', lines(school, 1))).toBe(240);
    expect(count('"', lines(school, 1))).toBe(40);
    const half = count('o', lines(school, 16));
    expect(half).toBeGreaterThan(20);
    expect(half).toBeLessThan(220);
    expect(count('o', lines(school, 23))).toBe(0);
  });

  it('comes out again for the next time', () => {
    expect(count('o', lines(school, 2 * 22 + 7 - 0.5))).toBe(240);
  });
});

describe('cinema', () => {
  const cinema: SceneAct = { kind: 'cinema', at: at(80, 80), wide: 60, holds: 4, sign: 'CINE' };
  /** The middle of the screen. */
  const screen = (time: number, still = false) =>
    lines(cinema, time, still).slice(16, 28).map((line) => line.slice(60, 100)).join('\n'); // prettier-ignore

  it('has its curtain closed until the lamps are out, and then a film that moves', () => {
    expect(screen(1)).toBe(screen(3));
    expect(screen(8)).not.toBe(screen(3));
    expect(screen(8)).not.toBe(screen(9));
    expect(lines(cinema, 1).some((line) => line.replace(/[^A-Z]/g, '') === 'CINE')).toBe(true);
  });

  it('shows the film in a still picture', () => {
    expect(screen(0, true)).not.toBe(screen(0));
  });
});

describe('tow', () => {
  it('has as many boats ahead of the great one as the story says', () => {
    const tow = (boats: number): SceneAct => ({ kind: 'tow', path: [at(0, 80), at(160, 80)], boats, speed: 3, start: 10 }); // prettier-ignore
    // Four heads of each boat's seven are the round ones.
    const more = count('8', lines(tow(9), 0)) - count('8', lines(tow(3), 0));
    expect(more).toBe(6 * 4);
  });
});

describe('gunboat', () => {
  it('comes up the river and lies there', () => {
    const boat: SceneAct = { kind: 'gunboat', path: [at(0, 100), at(100, 100)], speed: 10 };
    const bow = (time: number) =>
      Math.max(...lines(boat, time).map((line) => line.lastIndexOf('=#')));
    expect(bow(4)).toBeLessThan(bow(12));
    expect(bow(60)).toBe(bow(30));
  });
});

describe('pillars', () => {
  it('go up one after another until all of them stand', () => {
    const pillars: SceneAct = { kind: 'pillars', at: at(80, 120), count: 4, tall: 40, seconds: 10, who: 'worker' }; // prettier-ignore
    const stones = (time: number) => lines(pillars, time).join('\n').split('|H|').length - 1;
    expect(stones(1)).toBeLessThan(stones(5));
    expect(stones(5)).toBeLessThan(stones(11));
    // Every other stone of the four.
    expect(stones(11)).toBe(4 * 9);
    expect(stones(30)).toBe(stones(11));
  });
});

describe('rockets', () => {
  it('burst one after another', () => {
    const rockets: SceneAct = { kind: 'rockets', at: at(80, 120), radius: 20, every: 3 };
    const sparks = [1.3, 4.3, 7.3].map((time) => count('*', lines(rockets, time)));
    expect(Math.min(...sparks)).toBeGreaterThan(5);
    expect(count("*+'", lines(rockets, 2.9))).toBeLessThan(sparks[0]!);
  });
});

describe('processions', () => {
  const path = [at(0, 80), at(150, 80)];

  it('carries a candle each', () => {
    const walk = (carries?: 'candle'): SceneAct => ({ kind: 'walk', path, who: 'settler', count: 5, start: 120, ...(carries && { carries }) }); // prettier-ignore
    expect(lines(walk('candle'), 1)).not.toEqual(lines(walk(), 1));
  });

  it('has a blackboard between every two of them', () => {
    const boards: SceneAct = { kind: 'walk', path, who: 'student', count: 6, abreast: 2, start: 130, carries: 'board' }; // prettier-ignore
    expect(lines(boards, 1).join('\n').split('A B C').length - 1).toBe(3);
  });

  it('has as many torches in a crowd as the story says, once all are lit', () => {
    const crowd = (torches?: number): SceneAct => ({ kind: 'crowd', at: at(80, 80), radius: 50, who: 'settler', count: 20, ...(torches && { torches }) }); // prettier-ignore
    const flames = (time: number) => count('*^!&{', lines(crowd(8), time)) - count('*^!&{', lines(crowd(), time)); // prettier-ignore
    expect(flames(0.05)).toBeLessThan(flames(30));
    expect(flames(30)).toBeGreaterThanOrEqual(8);
  });
});

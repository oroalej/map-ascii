/** What a town turns out for: boats that pull a statue, a warship, rockets, candles and torches. */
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
function lines(act: SceneAct, time: number) {
  const stage = new Stage();
  play(stage, view, { still: 0, acts: [act] }, time);
  return Array.from({ length: ROWS }, (_, row) =>
    Array.from({ length: COLS }, (_, col) => {
      const number = stage.marks[(row * COLS + col) * 4 + 3]!;
      return number ? LETTERS[number - 1]! : ' ';
    }).join(''),
  );
}
const count = (glyphs: string, drawn: readonly string[]) =>
  [...drawn.join('')].filter((glyph) => glyphs.includes(glyph)).length;

describe('tow', () => {
  it('has as many boats ahead of the great one as the story says', () => {
    const tow = (boats: number): SceneAct => ({ kind: 'tow', path: [at(0, 80), at(160, 80)], boats, speed: 3, start: 10 }); // prettier-ignore
    // Two of the paddlers of each show as an `@` between the oars.
    const more = count('@', lines(tow(9), 0)) - count('@', lines(tow(3), 0));
    expect(more).toBe(6 * 2);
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

  it('has as many torches in a crowd as the story says, once all are lit', () => {
    const crowd = (torches?: number): SceneAct => ({ kind: 'crowd', at: at(80, 80), radius: 50, who: 'settler', count: 20, ...(torches && { torches }) }); // prettier-ignore
    const flames = (time: number) => count('*^!&{', lines(crowd(8), time)) - count('*^!&{', lines(crowd(), time)); // prettier-ignore
    expect(flames(0.05)).toBeLessThan(flames(30));
    expect(flames(30)).toBeGreaterThanOrEqual(8);
  });
});

import type { HistoryScene, SceneAct } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { LETTERS } from '../shaders/ascii';
import { play } from './play';
import { On, Stage } from './stage';

const COLS = 200,
  ROWS = 60;
type Mark = { x: number; y: number; glyph: string; on: number };
/** What an act shows. Characters are 1 m wide and 2 m high; places are meters from the top left. */
function seen(act: SceneAct, time: number): Mark[] {
  const stage = new Stage();
  const project = (x: number, y: number) => [x, y / 2] as const;
  const scene: HistoryScene = { still: 5, acts: [act] };
  play(stage, { cols: COLS, rows: ROWS, wide: 1, tall: 2, base: [0, 0], project }, scene, time, false); // prettier-ignore
  return Array.from({ length: COLS * ROWS }, (_, i) => i)
    .filter((i) => stage.marks[i * 4 + 3])
    .map((i) => ({
      x: i % COLS,
      y: Math.floor(i / COLS) * 2,
      glyph: LETTERS[stage.marks[i * 4 + 3]! - 1]!,
      on: stage.rules[i]!,
    }))
    .filter(({ glyph }) => glyph !== ' ');
}
const middle = (marks: readonly Mark[]) => marks.reduce((sum, { x }) => sum + x, 0) / marks.length;
/** How far the farthest mark is from the middle of the pictures. */
const spread = (marks: readonly Mark[]) =>
  Math.max(...marks.map(({ x, y }) => Math.hypot(x - 100, y - 60)));
const HERE = { at: [100, 60], radius: 30 } as const;
const EAST = [
  [20, 60],
  [180, 60],
] as const;

describe('animals', () => {
  it('keep about their place, and are the same in the same second', () => {
    const goats: SceneAct = { kind: 'animals', of: 'goat', count: 5, ...HERE };
    for (const time of [0, 7, 33, 90]) expect(spread(seen(goats, time))).toBeLessThan(30 * 1.5 + 6);
    expect(seen(goats, 33)).toEqual(seen(goats, 33));
    expect(seen(goats, 33)).not.toEqual(seen(goats, 60));
  });

  it('run off when they are startled, and birds are gone', () => {
    const startled = (of: 'chicken' | 'egret'): SceneAct => ({ kind: 'animals', of, count: 6, ...HERE, does: 'flees', holds: 4 }); // prettier-ignore
    expect(spread(seen(startled('chicken'), 3))).toBeLessThan(45);
    expect(spread(seen(startled('chicken'), 20))).toBeGreaterThan(50);
    expect(seen(startled('egret'), 3)).not.toEqual([]);
    expect(seen(startled('egret'), 40)).toEqual([]);
  });

  it('wallow with rings round them that only the water shows', () => {
    const marks = seen({ kind: 'animals', of: 'carabao', count: 1, ...HERE, does: 'wallows' }, 5);
    const rings = marks.filter(({ on }) => on & On.water);
    expect(rings.length).toBeGreaterThan(10);
    expect(spread(rings)).toBeGreaterThan(spread(marks.filter(({ on }) => !on)));
  });

  it('go along a path with their herder behind them, and halt at its end', () => {
    const herd = (herder: boolean): SceneAct => ({
      kind: 'animals',
      of: 'carabao',
      count: 2,
      path: EAST,
      speed: 8,
      start: 40,
      stops: true,
      ...(herder && { herder: 'villager' }),
    });
    expect(middle(seen(herd(true), 6))).toBeGreaterThan(middle(seen(herd(true), 2)) + 20);
    expect(middle(seen(herd(true), 6))).toBeLessThan(middle(seen(herd(false), 6)));
    const right = (time: number) => Math.max(...seen(herd(true), time).map(({ x }) => x));
    expect(right(60)).toBe(right(80));
    expect(right(60)).toBeLessThan(192);
  });

  it('come by as a flock, leave the sky empty, and come again', () => {
    const flock: SceneAct = { kind: 'animals', of: 'bird', count: 5, path: EAST, speed: 20 };
    const shown = [4, 13, 22].map((time) => seen(flock, time).length > 0);
    expect(shown).toEqual([true, false, true]);
  });
});

describe('smoke', () => {
  it('rises from its roof and bends the way the air goes', () => {
    const top = (toward: number) => {
      const marks = seen({ kind: 'smoke', spots: [[100, 80]], tall: 40, toward }, 9);
      expect(marks.every(({ y }) => y <= 82)).toBe(true);
      return middle(marks.filter(({ y }) => y < 60));
    };
    expect(top(90)).toBeGreaterThan(104);
    expect(top(270)).toBeLessThan(96);
  });
});

describe('a footbridge', () => {
  it('has gaps until they are mended', () => {
    const planks = (time: number) =>
      seen({ kind: 'footbridge', line: EAST, width: 8, gaps: 2, mends: 6 }, time).filter(
        ({ glyph }) => glyph === 'H',
      ).length;
    expect(planks(1)).toBeLessThan(planks(12));
    expect(planks(12)).toBe(planks(30));
  });
});

describe('a horse cart', () => {
  it('has its horse ahead of it, whichever way it goes', () => {
    const cart = (path: readonly (readonly [number, number])[]) => {
      const marks = seen({ kind: 'drive', craft: 'horse-cart', path, count: 1, ahead: 80, speed: 0.5 }, 0); // prettier-ignore
      const xs = marks.map(({ x }) => x);
      const wheels = marks.filter(({ glyph }) => glyph === 'O' || glyph === '0');
      return middle(wheels) - (Math.min(...xs) + Math.max(...xs)) / 2;
    };
    expect(cart(EAST)).toBeLessThan(-3);
    expect(cart([EAST[1], EAST[0]])).toBeGreaterThan(3);
  });
});

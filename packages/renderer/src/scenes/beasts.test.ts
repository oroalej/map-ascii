import { SCENE_THINGS, type HistoryScene, type SceneAct, type SceneThing } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { LETTERS } from '../shaders/ascii';
import { play } from './play';
import { On, Stage } from './stage';

const COLS = 200,
  ROWS = 60;
type Mark = { x: number; y: number; glyph: string; on: number };
/** What an act shows, a character `scale` m wide and twice as high; at 1, places are meters from the top left. */
function seen(act: SceneAct, time: number, scale = 1): Mark[] {
  const stage = new Stage();
  const project = (x: number, y: number) => [x, y / 2] as const;
  const scene: HistoryScene = { still: 5, acts: [act] };
  play(stage, { cols: COLS, rows: ROWS, wide: scale, tall: 2 * scale, base: [0, 0], project }, scene, time, false); // prettier-ignore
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

describe('those on foot', () => {
  it('shrink to a mark as one goes further off, and are gone', () => {
    for (const of of ['carabao', 'horse', 'goat', 'pig', 'dog', 'chicken'] as const) {
      const one = { kind: 'animals', of, count: 1, path: EAST } as const;
      const sizes = [0.3, 0.5, 0.8, 1.2, 4, 6].map((scale) => seen({ ...one, start: 80 * scale }, 0, scale).length); // prettier-ignore
      expect(sizes, of).toEqual([...sizes].sort((a, b) => b - a));
      expect(sizes.slice(3), of).toEqual([1, 1, 0]);
    }
  });

  it('are under the trees, and what flies is over them', () => {
    const over = (of: 'goat' | 'egret') => seen({ kind: 'animals', of, count: 1, path: EAST, start: 80 }, 0).map(({ on }) => on & On.over); // prettier-ignore
    expect(over('goat')).toEqual([0]);
    expect(over('egret')).toEqual([On.over]);
  });
});

describe('a dog that swims', () => {
  const swims: SceneAct = {
    kind: 'animals',
    of: 'dog',
    count: 1,
    path: EAST,
    speed: 2,
    does: 'swims',
  };

  it('leaves a wake behind it, and stays where it climbs out', () => {
    const [early, later] = [10, 40].map((time) => seen(swims, time, 0.5));
    expect(Math.max(...later!.map(({ x }) => x))).toBeGreaterThan(Math.max(...early!.map(({ x }) => x)) + 80); // prettier-ignore
    expect(middle(later!)).toBeLessThan(Math.max(...later!.map(({ x }) => x)) - 2);
    const out = [90, 200].map((time) => seen(swims, time, 1));
    for (const marks of out) expect(Math.abs(middle(marks) - 180)).toBeLessThan(3);
  });
});

describe('things on the ground', () => {
  const thing = (of: SceneThing, lies = 90) =>
    seen({ kind: 'props', of, spots: [[60, 60]], lies }, 3, 0.5);

  it('are each where they are put, and as large as they are', () => {
    for (const of of SCENE_THINGS.filter((one) => one !== 'fence' && one !== 'trail')) {
      const marks = thing(of);
      expect(marks.length, of).toBeGreaterThan(2);
      // Half a meter a character, and nothing is longer than a boat.
      expect(marks.every(({ x, y }) => Math.abs(x - 60) < 14 && Math.abs(y - 60) < 14), of).toBe(true); // prettier-ignore
    }
  });

  it('go from one place to the next where they are a fence or a trail', () => {
    for (const of of ['fence', 'trail'] as const) {
      const marks = seen({ kind: 'props', of, spots: EAST }, 3);
      expect(Math.min(...marks.map(({ x }) => x)), of).toBeLessThan(24);
      expect(Math.max(...marks.map(({ x }) => x)), of).toBeGreaterThan(176);
    }
  });

  it('lie the way they are laid', () => {
    const wide = (lies: number) => {
      const xs = thing('banca', lies).map(({ x }) => x);
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(wide(90)).toBeGreaterThan(wide(0) + 6);
  });
});

describe('smoke', () => {
  it('trails off from its roof the way the air goes, over whatever is there', () => {
    const trail = (toward: number) => {
      const marks = seen({ kind: 'smoke', spots: [[100, 60]], tall: 40, toward }, 9);
      expect(marks.every(({ y, on }) => Math.abs(y - 60) < 12 && on & On.over)).toBe(true);
      return middle(marks);
    };
    expect(trail(90)).toBeGreaterThan(108);
    expect(trail(270)).toBeLessThan(92);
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
    /** How far its horse's nose is from its middle. */
    const nose = (path: readonly (readonly [number, number])[], glyph: string) => {
      const marks = seen({ kind: 'drive', craft: 'horse-cart', path, count: 1, ahead: 40, speed: 0.5 }, 0, 0.5); // prettier-ignore
      const [{ x }] = marks.filter((mark) => mark.glyph === glyph) as [Mark];
      return x - middle(marks);
    };
    expect(nose(EAST, '>')).toBeGreaterThan(4);
    expect(nose([EAST[1], EAST[0]], '<')).toBeLessThan(-4);
  });
});

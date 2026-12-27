/** The people of the timeline's scenes: how they stand, walk, run and carry things. */
import { SCENE_PEOPLE, type HistoryPosition, type SceneAct } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { FACINGS } from '../drawings/stamps';
import { LETTERS } from '../shaders/ascii';
import { DRESS } from './dress';
import { bust, type Shoulders } from './people';
import { play } from './play';
import { On, Stage } from './stage';

const COLS = 160,
  ROWS = 80;
/** A flat world, a character `scale` m wide and twice as high: a degree is as far as one is wide. */
const viewOf = (scale: number) => ({
  cols: COLS,
  rows: ROWS,
  wide: scale,
  tall: 2 * scale,
  base: [0, 0] as const,
  project: (lng: number, lat: number) => [lng, -lat / 2] as const,
});
const at = (x: number, y: number): HistoryPosition => [x, -y];

/** Where each of these characters is on the screen `time` s into an act. */
function find(glyphs: string, act: SceneAct, time: number, scale = 1) {
  const stage = new Stage();
  play(stage, viewOf(scale), { still: 0, acts: [act] }, time);
  const found: [col: number, row: number][] = [];
  for (let i = 0; i < COLS * ROWS; i++) {
    const number = stage.marks[i * 4 + 3]!;
    if (number && glyphs.includes(LETTERS[number - 1]!))
      found.push([i % COLS, Math.floor(i / COLS)]);
  }
  return found;
}

describe('people', () => {
  it('get smaller step by step, down to a mark in the color of their shirt, and are gone', () => {
    const everyone = LETTERS.join('').replace(' ', '');
    for (const who of SCENE_PEOPLE) {
      const walk: SceneAct = { kind: 'walk', path: [at(0, 80), at(160, 80)], who, count: 1, carries: 'cross' }; // prettier-ignore
      const sizes = [0.3, 0.5, 0.8, 1.2, 4, 6].map((scale) => find(everyone, { ...walk, start: 80 * scale }, 0, scale).length); // prettier-ignore
      expect(sizes, who).toEqual([...sizes].sort((a, b) => b - a));
      expect(sizes.slice(3), who).toEqual([1, 1, 0]);
    }
  });

  it('light the ground for as many meters from near and far', () => {
    const torch: SceneAct = { kind: 'walk', path: [at(0, 80), at(160, 80)], who: 'guard', count: 1, start: 24, carries: 'torch' }; // prettier-ignore
    const reach = (scale: number) => {
      const stage = new Stage();
      play(stage, viewOf(scale), { still: 0, acts: [torch] }, 0);
      const lit = Array.from({ length: COLS }, (_, col) => stage.light[(40 * COLS + col) * 4]!);
      return (lit.filter((red) => red > 0).length * scale) / 2;
    };
    for (const scale of [0.3, 0.8, 1.5]) expect(Math.abs(reach(scale) - 6)).toBeLessThan(1.6);
  });
});

describe('dress', () => {
  it('leaves whoever is in a robe both shoulders from near and far', () => {
    for (const steps of DRESS.robe)
      for (const drawing of steps) {
        const glyphs = drawing.map(([row]) => row).join('');
        expect(glyphs.split('8').length - 1, glyphs).toBeGreaterThanOrEqual(2);
      }
  });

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

describe('bust', () => {
  it('has both shoulders whatever the arms do, and those only where they hide nobody', () => {
    const rowsOf = (shoulders: Shoulders, taken = false) => {
      const stage = new Stage();
      stage.open(viewOf(0.3), 0);
      if (taken) stage.set(9, 9, '@', 0xffffff);
      bust(stage, 'townsfolk', 1, 10, 10, shoulders);
      return [9, 10].map((row) => [9, 10, 11].map((col) => LETTERS[stage.marks[(row * COLS + col) * 4 + 3]! - 1] ?? ' ').join('')); // prettier-ignore
    };
    const [none, still] = rowsOf('##');
    expect(none).toBe('   ');
    expect(still).toMatch(/^8.8$/);
    expect(rowsOf('\\/')).toEqual(['\\ /', still]);
    expect(rowsOf('#/')).toEqual(['  /', still]);
    expect(rowsOf('\\/', true)).toEqual(['@ /', still]);
  });
});

describe('crowd', () => {
  const middle = { at: at(80, 80), radius: 60 };

  it('has as many people as the story says, in rows too', () => {
    const crowd = (does: 'stands' | 'rows'): SceneAct => ({ kind: 'crowd', ...middle, who: 'settler', count: 30, does }); // prettier-ignore
    expect(find('o', crowd('stands'), 1)).toHaveLength(30);
    const rows = find('o', crowd('rows'), 1);
    expect(rows).toHaveLength(30);
    expect(new Set(rows.map(([, row]) => row)).size).toBeLessThan(6);
  });

  it('leaves a way through and keeps inside its outline', () => {
    const lane = { path: [at(0, 80), at(160, 80)], width: 24 };
    const ring = [at(40, 30), at(120, 30), at(120, 130), at(40, 130)];
    const heads = find('o', { kind: 'crowd', ...middle, who: 'pilgrim', count: 400, ring, lane }, 1); // prettier-ignore
    expect(heads.length).toBeGreaterThan(300);
    for (const [col, row] of heads) {
      // Give or take a character: people stand on whole ones.
      expect(Math.abs(row * 2 + 1 - 80)).toBeGreaterThanOrEqual(12 - 2);
      expect(col >= 40 && col < 120).toBe(true);
    }
  });

  it('keeps a throng off the roofs from near and far, crammed or not', () => {
    for (const radius of [16, 60])
      for (const scale of [0.4, 0.8, 1.6, 3]) {
        const stage = new Stage();
        const throng: SceneAct = {
          kind: 'crowd',
          at: middle.at,
          radius,
          who: 'mourner',
          count: 90,
        };
        play(stage, viewOf(scale), { still: 0, acts: [throng] }, 1);
        const drawn = Array.from(stage.rules).filter((_, i) => stage.marks[i * 4 + 3]);
        expect(drawn.length).toBeGreaterThan(20);
        expect(drawn.every((rule) => rule & On.land)).toBe(true);
      }
  });

  it('runs from the middle for good', () => {
    const flees: SceneAct = { kind: 'crowd', at: at(80, 80), radius: 12, who: 'settler', count: 12, does: 'flees', holds: 2 }; // prettier-ignore
    const mean = (time: number) => {
      const far = find('o', flees, time).map(([col, row]) => Math.hypot(col - 80, row * 2 - 80));
      return far.reduce((sum, each) => sum + each, 0) / far.length;
    };
    expect(mean(6)).toBeGreaterThan(mean(1.9) + 8);
    expect(find('o', flees, 90)).toHaveLength(0);
  });
});

describe('walk', () => {
  const path = [at(0, 80), at(100, 80)];

  it('arrives and stays', () => {
    const walk: SceneAct = { kind: 'walk', path, who: 'settler', count: 4, speed: 10, stops: true };
    const last = (time: number) => Math.max(...find('o', walk, time).map(([col]) => col));
    expect(last(5)).toBeLessThan(60);
    expect(last(20)).toBeGreaterThan(95);
    expect(last(60)).toBe(last(20));
    expect(find('o', walk, 60)).toHaveLength(4);
  });

  it('keeps soldiers in line, and nobody else', () => {
    const files = (who: 'guard' | 'settler') =>
      new Set(find('o', { kind: 'walk', path, who, count: 9, abreast: 3, speed: 3, start: 90 }, 1).map(([col]) => col)).size; // prettier-ignore
    expect(files('guard')).toBe(3);
    expect(files('settler')).toBeGreaterThan(3);
  });

  it('is all round the statue in a throng, and leaves it room', () => {
    const path = [at(0, 80), at(160, 80)];
    const throng: SceneAct = { kind: 'walk', path, who: 'pilgrim', count: 300, abreast: 8, start: 110, carries: 'image' }; // prettier-ignore
    for (const time of [0, 1, 2, 3]) {
      const [[col, row]] = find('@', throng, time) as [[number, number]];
      const far = find('o', throng, time).map(([c, r]) => Math.hypot(c - col, (r - row) * 2));
      expect(far.filter((off) => off < 8).length).toBeGreaterThan(30);
      expect(far.filter((off) => off < 2)).toEqual([]);
    }
  });

  it('gives each of them a small flag', () => {
    const flags: SceneAct = { kind: 'walk', path, who: 'marcher', count: 12, start: 40, carries: 'flags' }; // prettier-ignore
    expect(find('0', flags, 0, 0.8)).toHaveLength(12);
    expect(find('%', flags, 0, 0.8)).toHaveLength(12);
  });

  it('has those who carry the statue on both sides of it, whichever way it goes', () => {
    for (const [from, to] of [
      [at(20, 80), at(140, 80)],
      [at(80, 20), at(80, 140)],
    ] as const) {
      // prettier-ignore
      const image: SceneAct = { kind: 'walk', path: [from, to], who: 'voyador', count: 8, start: 60, carries: 'image' }; // prettier-ignore
      const [[col, row]] = find('@', image, 0) as [[number, number]];
      const beside = find('o', image, 0).map(([c, r]) => (from[0] === to[0] ? c - col : r - row));
      expect(beside).toHaveLength(8);
      expect(beside.filter((off) => off > 0)).toHaveLength(4);
      expect(beside.filter((off) => off < 0)).toHaveLength(4);
    }
  });
});

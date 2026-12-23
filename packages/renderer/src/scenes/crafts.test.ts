import type { HistoryScene, SceneAct } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { LETTERS } from '../shaders/ascii';
import { play } from './play';
import { Stage } from './stage';

const COLS = 200,
  ROWS = 60;
/** Characters 1 m wide and 2 m high; places are meters from the top left. */
function staged(act: SceneAct, time: number) {
  const stage = new Stage();
  const project = (x: number, y: number) => [x, y / 2] as const;
  const scene: HistoryScene = { still: 5, acts: [act] };
  play(stage, { cols: COLS, rows: ROWS, wide: 1, tall: 2, base: [0, 0], project }, scene, time, false); // prettier-ignore
  return stage;
}
type Mark = { x: number; y: number; glyph: string; ink: readonly [number, number, number] };
const marksOf = (stage: Stage): Mark[] =>
  Array.from({ length: COLS * ROWS }, (_, i) => i)
    .filter((i) => stage.marks[i * 4 + 3])
    .map((i) => ({
      x: i % COLS,
      y: Math.floor(i / COLS) * 2,
      glyph: LETTERS[stage.marks[i * 4 + 3]! - 1]!,
      ink: [stage.marks[i * 4]!, stage.marks[i * 4 + 1]!, stage.marks[i * 4 + 2]!],
    }));
const seen = (act: SceneAct, time: number) => marksOf(staged(act, time));
const front = (marks: readonly Mark[]) => Math.max(...marks.map(({ x }) => x));
/** Rivers and roads of the tests: straight to the right, through the middle. */
const EAST = [
  [0, 60],
  [150, 60],
] as const;

describe('boats', () => {
  const sampans: SceneAct = {
    kind: 'boats',
    path: EAST,
    craft: 'sampan',
    count: 3,
    gap: 40,
    speed: 20,
    stops: true,
  };
  /** The straw hats of the men at the oars: one for each boat. */
  const men = (time: number) =>
    seen(sampans, time)
      .filter(({ glyph }) => glyph === '@')
      .map(({ x }) => x);

  it('come one after another and rest one behind the other', () => {
    expect(men(1)).toHaveLength(1);
    const rest = men(30);
    expect(rest).toHaveLength(3);
    expect(rest[1]! - rest[0]!).toBeCloseTo(40, -0.5);
    expect(rest[2]! - rest[1]!).toBeCloseTo(40, -0.5);
    expect(men(60)).toEqual(rest);
  });

  it('leave a wake only while they move', () => {
    const foam = (time: number) => seen(sampans, time).filter(({ ink }) => ink[2] > 210).length;
    expect(foam(4)).toBeGreaterThan(10);
    expect(foam(30)).toBe(0);
  });
});

describe('trains', () => {
  const express: SceneAct = { kind: 'train', path: EAST, look: 'diesel', cars: 2, speed: 20 };

  it('halt where their way ends, and stay', () => {
    const halted = { ...express, look: 'steam', stops: true } as const;
    const engine = (time: number) =>
      front(seen(halted, time).filter(({ ink: [r, g, b] }) => r > 200 && g < 100 && b < 80));
    expect(engine(3)).toBeLessThan(engine(20));
    expect(engine(20)).toBeLessThanOrEqual(150);
    expect(engine(40)).toBe(engine(20));
  });

  it('stand at a station for as long as they wait, then go, and come back to it', () => {
    const waits = { ...express, ahead: 100, waits: 5 };
    const lamps = (time: number) => front(seen(waits, time).filter(({ glyph }) => glyph === '*'));
    expect(lamps(0.5)).toBe(lamps(4.5));
    expect(lamps(8)).toBeGreaterThan(lamps(4.5) + 10);
    const again = Array.from({ length: 80 }, (_, i) => 8 + i / 2).filter(
      (time) => lamps(time) === lamps(0.5),
    );
    expect(again.length).toBeGreaterThan(6);
  });
});

describe('the size of a craft', () => {
  const crafts: readonly [string, SceneAct, number][] = [
    ['a jeepney', { kind: 'drive', path: EAST, craft: 'jeepney', count: 1, stops: true, speed: 9 }, 7], // prettier-ignore
    ['a bus', { kind: 'drive', path: EAST, craft: 'bus', count: 1, stops: true, speed: 9 }, 11],
    [
      'an outrigger',
      { kind: 'boats', path: EAST, craft: 'banca', count: 1, stops: true, speed: 9 },
      9,
    ],
  ];
  it.each(crafts)('is true for %s, whatever a character covers', (_, act, length) => {
    for (const wide of [0.5, 1, 2]) {
      const stage = new Stage();
      const project = (x: number, y: number) => [x / wide, y / wide / 2] as const;
      const view = { cols: COLS / wide, rows: ROWS / wide, wide, tall: wide * 2, base: [0, 0] as const, project }; // prettier-ignore
      play(stage, view, { still: 5, acts: [act] }, 30);
      const solid = [...stage.rules.keys()].filter((i) => (LETTERS[stage.marks[i * 4 + 3]! - 1] ?? ' ') !== ' '); // prettier-ignore
      const cols = solid.map((i) => i % stage.cols);
      const long = (Math.max(...cols) - Math.min(...cols) + 1) * wide;
      expect(Math.abs(long - length)).toBeLessThanOrEqual(wide);
    }
  });
});

describe('vehicles', () => {
  it('go round again when they have all gone by, or park for good', () => {
    const cars: SceneAct = { kind: 'drive', path: EAST, craft: 'car', count: 1, speed: 30 };
    expect(seen(cars, 2).length).toBeGreaterThan(0);
    expect(seen(cars, 5.1)).toHaveLength(0);
    expect(seen(cars, 7.5).length).toBeGreaterThan(0);
    const parked = { ...cars, stops: true };
    expect(seen(parked, 60)).toEqual(seen(parked, 20));
  });

  it('flash red and blue in turn on their way to a fire', () => {
    const engine: SceneAct = { kind: 'drive', path: EAST, craft: 'firetruck', count: 1, speed: 8 };
    const light = (time: number) => {
      const { light } = staged(engine, time);
      const sum = [0, 0, 0];
      light.forEach((value, i) => i % 4 < 3 && (sum[i % 4]! += value));
      return sum[0]! > sum[2]! ? 'red' : 'blue';
    };
    expect(light(5.1)).not.toBe(light(5.1 + 1 / 3));
  });
});

describe('a channel', () => {
  const works: SceneAct = { kind: 'dig', line: EAST, width: 16, seconds: 20 };
  const blue = ({ ink: [r, , b] }: Mark) => b > r + 40;
  /** How many characters of water there are in a stretch of it. */
  const water = (time: number, from: number, to: number) =>
    seen(works, time).filter((mark) => mark.x >= from && mark.x < to && blue(mark)).length;

  /** How many characters there are between its banks. */
  const inside = (time: number) =>
    seen(works, time).filter(({ y, glyph }) => glyph !== ' ' && Math.abs(y - 60) < 7).length;

  it('is dug first, then the river comes in from both ends', () => {
    expect(water(19, 0, 150)).toBe(0);
    expect(water(22, 0, 12)).toBeGreaterThan(20);
    expect(water(22, 138, 150)).toBeGreaterThan(20);
    expect(water(22, 65, 85)).toBe(0);
    expect(water(30, 65, 85)).toBeGreaterThan(20);
  });

  it('is full of people, who are out of it before the water comes', () => {
    const people = (time: number, from: number, to: number) =>
      seen(works, time).filter(({ x, y, glyph, ink: [r, , b] }) => glyph === 'o' && r > b && x >= from && x < to && Math.abs(y - 60) < 7).length; // prettier-ignore
    expect(people(5, 0, 150)).toBeGreaterThan(80);
    expect(people(21, 0, 12)).toBe(0);
    expect(people(28, 65, 85)).toBe(0);
  });

  it('is left to the map once it is a river', () => {
    expect(inside(30)).toBeGreaterThan(100);
    expect(inside(80)).toBe(0);
  });
});

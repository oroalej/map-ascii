/** Whoever sits in something has shoulders from close by, and is only a head from further off. */
import type { SceneAct } from '@atlas/shared';
import { expect, it } from 'vitest';
import { bumpers, ship, swings, type Going } from '../festive/fiesta/rides';
import { LETTERS } from '../shaders/ascii';
import { play } from './play';
import { Stage, type StageView } from './stage';

const [COLS, ROWS] = [240, 80];
/** Places are meters from the middle of the screen. */
const view = (wide: number): StageView => ({
  cols: COLS,
  rows: ROWS,
  wide,
  tall: wide * 1.65,
  base: [0, 0],
  project: (x, y) => [COLS / 2 + x / wide, ROWS / 2 - y / (wide * 1.65)],
});
const [NEAR, FAR] = [0.36, 0.6];
const text = (stage: Stage) =>
  Array.from({ length: ROWS }, (_, row) =>
    Array.from({ length: COLS }, (_, col) => {
      const number = stage.marks[(row * COLS + col) * 4 + 3]!;
      return number ? LETTERS[number - 1]! : ' ';
    }).join(''),
  ).join('\n');
const people = (drawn: string) => drawn.match(/8@8/g)?.length ?? 0;

const EAST: [number, number][] = [
  [-60, 0],
  [60, 0],
];
const scene = (act: SceneAct, wide: number, time = 6) => {
  const stage = new Stage();
  play(stage, view(wide), { still: time, acts: [act] }, time);
  return text(stage);
};

it('gives those in the boats of a scene shoulders', () => {
  for (const [craft, least] of [
    ['rowboat', 1],
    ['galley', 3],
    ['pagoda', 12],
  ] as const) {
    const act: SceneAct = { kind: 'boats', path: EAST, craft, count: 1, speed: 9 };
    expect(people(scene(act, NEAR)), craft).toBeGreaterThanOrEqual(least);
    expect(people(scene(act, FAR)), craft).toBe(0);
  }
});

it('shows the shoulders of those in the first buses behind their heads', () => {
  const act: SceneAct = { kind: 'drive', craft: 'open-bus', path: EAST, count: 1, speed: 10 };
  expect(scene(act, NEAR).match(/H8[@O]/g)?.length).toBeGreaterThan(4);
  expect(scene(act, FAR)).not.toContain('8');
});

it('gives riders of a carnival shoulders, and leaves its rides empty when it is shut', () => {
  const going: Going = { time: 3, rush: 0, night: 0, empty: false };
  for (const [name, ride, half] of [
    ['swings', swings, [6, 6]],
    ['bumpers', bumpers, [8, 10]],
    ['ship', ship, [7, 2.4]],
  ] as const) {
    const drawn = (wide: number, empty = false) => {
      const stage = new Stage();
      stage.open(view(wide), 3);
      ride(stage, { x: 0, y: 0, cos: 1, sin: 0 }, half, { ...going, empty }, 1);
      return text(stage);
    };
    expect(people(drawn(NEAR)), name).toBeGreaterThan(2);
    expect(people(drawn(FAR)), name).toBe(0);
    expect(drawn(NEAR, true), name).not.toContain('8');
  }
});

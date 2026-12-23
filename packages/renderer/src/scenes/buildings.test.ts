/** What is built, shaken, broken and bombed in the timeline's scenes. */
import type { HistoryPosition, SceneAct } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { LETTERS } from '../shaders/ascii';
import { play, shakeOf } from './play';
import { Stage } from './stage';

const COLS = 100,
  ROWS = 60;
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
const box = (x: number, y: number, wide: number, tall: number) => [
  at(x, y),
  at(x + wide, y),
  at(x + wide, y + tall),
  at(x, y + tall),
  at(x, y),
];

/** The characters of the screen `time` s into a scene, a space where it has none. */
function shot(acts: SceneAct[], time: number) {
  const stage = new Stage();
  play(stage, view, { still: 0, acts }, time);
  return Array.from({ length: ROWS }, (_, row) =>
    Array.from({ length: COLS }, (_, col) => {
      const number = stage.marks[(row * COLS + col) * 4 + 3]!;
      return number ? LETTERS[number - 1]! : ' ';
    }).join(''),
  );
}
type Box = [left: number, top: number, right: number, bottom: number];
/** How many of `glyphs` there are between two columns and two rows. */
const count = (
  rows: string[],
  glyphs: string,
  [left, top, right, bottom]: Box = [0, 0, COLS, ROWS],
) =>
  rows
    .slice(top, bottom)
    .flatMap((row) => [...row.slice(left, right)])
    .filter((glyph) => glyphs.includes(glyph)).length;

describe('building', () => {
  const ring = box(40, 50, 20, 24);
  const church = (does: 'rises' | 'falls' | 'stands'): SceneAct[] => [
    { kind: 'building', ring, look: 'stone', does, seconds: 5 },
  ];
  const middle: Box = [44, 28, 56, 34];

  it('is as good as one that always stood once it is finished', () => {
    const roof = (does: 'rises' | 'stands') => shot(church(does), 40).map((row) => row.slice(42, 58)).slice(27, 35); // prettier-ignore
    expect(roof('rises')).toEqual(roof('stands'));
    expect(shot(church('rises'), 1)).not.toEqual(shot(church('stands'), 1));
  });

  it('comes down once, and stays a heap', () => {
    const stood = count(shot(church('falls'), 0.05), '=-|/\\', middle);
    const [soon, later] = [20, 60].map((time) => shot(church('falls'), time).join(''));
    expect(count(shot(church('falls'), 20), '=-|/\\', middle)).toBeLessThan(stood / 4);
    // Only a little dust still moves over it.
    const moved = [...soon!].filter((glyph, i) => glyph !== later![i]).length;
    expect(moved).toBeLessThan(15);
  });
});

it('a quake shakes the map only as long as it lasts, and what it broke stays broken', () => {
  const ring = box(40, 50, 20, 24);
  const acts: SceneAct[] = [{ kind: 'quake', at: at(50, 62), strength: 1, seconds: 6, ring }];
  const shakes = (from: number) =>
    Array.from({ length: 20 }, (_, i) => shakeOf({ still: 0, acts }, from + i / 20)).some(([x, y]) => x || y); // prettier-ignore
  expect(shakes(1)).toBe(true);
  expect(shakes(6.1)).toBe(false);
  expect(count(shot(acts, 30), '%o,')).toBeGreaterThan(5);
});

describe('bridge', () => {
  const acts: SceneAct[] = [
    { kind: 'bridge', line: [at(20, 60), at(80, 60)], width: 8, people: 60, holds: 6, flows: 180 },
  ];
  const span: Box = [44, 28, 56, 32];

  it('holds the crowd until it gives way', () => {
    const [before, last] = [1, 5.5].map((time) => shot(acts, time));
    expect(count(before!, 'o0', span)).toBeGreaterThan(8);
    expect(count(last!, 'o0', span)).toBeGreaterThan(8);
  });

  it('falls in the middle only, once, and never comes back', () => {
    const whole = count(shot(acts, 1), 'X=', span);
    for (const time of [12, 40, 300]) {
      const after = shot(acts, time);
      expect(count(after, 'o0', span)).toBe(0);
      expect(count(after, 'X=', span)).toBeLessThan(whole / 2);
      // Its ends still hang on to the banks.
      expect(count(after, 'X=', [20, 26, 28, 34])).toBeGreaterThan(4);
      expect(count(after, 'X=', [72, 26, 80, 34])).toBeGreaterThan(4);
    }
  });
});

it('bombs go off after the planes have come over, where they were aimed', () => {
  const target: Box = [44, 26, 56, 34];
  const acts: SceneAct[] = [
    { kind: 'planes', path: [at(-60, 60), at(200, 60)], count: 1, speed: 50, bombs: [at(50, 60)], radius: 8 }, // prettier-ignore
  ];
  expect(count(shot(acts, 0.5), '#@%&8', target)).toBe(0);
  // By then the plane itself has gone.
  expect(count(shot(acts, 5), '#@%&8o', target)).toBeGreaterThan(20);
});

it('shots end with their act, and a scene is the same each time it plays', () => {
  const acts: SceneAct[] = [
    { kind: 'shots', shooters: [at(20, 40), at(20, 60)], targets: [at(70, 50)], rate: 6, back: true, to: 8 }, // prettier-ignore
  ];
  const frames = Array.from({ length: 30 }, (_, i) => shot(acts, 2 + i / 10));
  expect(frames.some((rows) => rows.some((row) => row.trim()))).toBe(true);
  expect(frames[7]).toEqual(shot(acts, 2.7));
  expect(shot(acts, 8.1).join('').trim()).toBe('');
});

it('whoever is shot at runs off once the shooters cease fire', () => {
  const acts: SceneAct[] = [
    { kind: 'shots', shooters: [at(20, 40), at(20, 60)], targets: [at(70, 60)], who: 'guerrilla', foes: 'soldier-japanese', rate: 6, back: true, ends: 4 }, // prettier-ignore
  ];
  const near: Box = [66, 26, 75, 34];
  const PEOPLE = 'o#O@';
  expect(count(shot(acts, 1), PEOPLE, near)).toBeGreaterThan(0);
  expect(count(shot(acts, 9), PEOPLE, near)).toBe(0);
  // The shooters stay where they are.
  expect(count(shot(acts, 9), PEOPLE, [15, 15, 26, 35])).toBeGreaterThan(0);
});

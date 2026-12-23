/** Building sites, ruins, burning roofs and what trains throw about: what happens once, and ends. */
import type { HistoryPosition, SceneAct } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { LETTERS } from '../shaders/ascii';
import { play } from './play';
import { On, Stage } from './stage';

const COLS = 110,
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

function played(acts: SceneAct[], time: number) {
  const stage = new Stage();
  play(stage, view, { still: 0, acts }, time);
  return stage;
}
type Box = [left: number, top: number, right: number, bottom: number];
/** The characters between two columns and two rows of the screen `time` s into a scene. */
function shot(
  acts: SceneAct[],
  time: number,
  [left, top, right, bottom]: Box = [0, 0, COLS, ROWS],
) {
  const { marks } = played(acts, time);
  let text = '';
  for (let row = top; row < bottom; row++)
    for (let col = left; col < right; col++) {
      const number = marks[(row * COLS + col) * 4 + 3]!;
      text += number ? LETTERS[number - 1]! : ' ';
    }
  return text;
}
const count = (text: string, glyphs: string) => [...text].filter((it) => glyphs.includes(it)).length; // prettier-ignore

describe('a building site', () => {
  const ring = box(56, 40, 30, 30);
  const yard = at(30, 80);
  const site: SceneAct[] = [
    { kind: 'building', ring, look: 'stone', does: 'rises', seconds: 10, yard },
  ];
  const heap: Box = [20, 32, 42, 44];

  it('uses up its heap, and takes its scaffold down', () => {
    const left = [1, 5, 9].map((time) => count(shot(site, time, heap), '#8%&'));
    expect(left[0]).toBeGreaterThan(left[1]!);
    expect(left[1]).toBeGreaterThan(left[2]!);
    // Its platforms and ladders go all the way round the walls.
    for (const side of [
      [52, 20, 56, 35],
      [87, 20, 91, 35],
    ] as Box[]) {
      // prettier-ignore
      expect(count(shot(site, 5, side), 'H')).toBeGreaterThan(5);
      expect(count(shot(site, 14, side), 'H')).toBe(0);
    }
    expect(count(shot(site, 14, heap), '#8%&')).toBe(0);
  });

  it('has a derrick only for what is modern, and that is gone in the end', () => {
    const modern: SceneAct[] = [{ ...(site[0] as SceneAct & { kind: 'building' }), look: 'modern' }]; // prettier-ignore
    expect(count(shot(modern, 5), 'X')).toBeGreaterThan(4);
    expect(count(shot(site, 5), 'X')).toBe(0);
    expect(count(shot(modern, 20), 'XH')).toBe(0);
  });
});

it('a ruin has been one from the start, and what is left of a tower is brickwork', () => {
  const ruin = (ring: HistoryPosition[], stair?: HistoryPosition): SceneAct[] => [
    { kind: 'building', ring, look: 'brick', does: 'ruined', ...(stair && { stair }) },
  ];
  const large = box(30, 30, 50, 60);
  expect(shot(ruin(large), 0)).toBe(shot(ruin(large), 9));
  expect(count(shot(ruin(large), 0), '#=%')).toBeGreaterThan(100);
  expect(shot(ruin(large, at(55, 70)), 0)).not.toBe(shot(ruin(large), 0));
  const tower = shot(ruin(box(50, 50, 8, 8)), 0);
  // It is 8 by 8 m, which is 8 by 4 characters.
  expect(count(tower, '#=%')).toBeGreaterThan(15);
  expect(count(tower, '#=%')).toBeLessThan(45);
});

describe('fire', () => {
  const ring = box(35, 40, 40, 30);
  const burns: SceneAct = { kind: 'fire', at: at(55, 55), radius: 26, ring, spread: 1, smoke: 0 };

  it('has people run past it if it says so', () => {
    const near: Box = [0, 37, COLS, ROWS];
    const change = (time: number) =>
      shot([burns], time, near) !== shot([{ ...burns, passers: 6 }], time, near);
    expect([3, 5, 7].some(change)).toBe(true);
  });

  it('is the same for the same second', () => {
    expect(shot([burns], 6)).toBe(shot([burns], 6));
    expect(shot([burns], 6)).not.toBe(shot([burns], 6.3));
  });
});

describe('a train', () => {
  const track = [at(-60, 50), at(100, 50)];
  const runs = (stops: boolean): SceneAct[] => [
    { kind: 'train', path: track, look: 'steam', cars: 2, speed: 12, ahead: 90, ...(stops && { stops }) }, // prettier-ignore
  ];
  /** How much light falls on the track ahead of its engine, which has not come so far yet. */
  const lit = (stage: Stage, from: number) => {
    let sum = 0;
    for (let col = from; col < from + 12; col++) sum += stage.light[(25 * COLS + col) * 4]!;
    return sum;
  };

  it('throws light ahead of it', () => {
    expect(lit(played(runs(false), 1), 48)).toBeGreaterThan(0);
    expect(lit(played(runs(false), 1), 90)).toBe(0);
  });

  it('throws sparks only while it brakes', () => {
    // Nothing else about a train is orange.
    const sparks = (stops: boolean, time: number) => {
      const { marks } = played(runs(stops), time);
      let orange = 0;
      for (let i = 0; i < marks.length; i += 4)
        if (marks[i + 3] && marks[i] === 0xff && marks[i + 1] === 0x9a) orange++;
      return orange;
    };
    expect(sparks(true, 6)).toBeGreaterThan(5);
    expect(sparks(true, 1)).toBe(0);
    expect(sparks(false, 6)).toBe(0);
    expect(sparks(true, 40)).toBe(0);
  });
});

describe('freight cars on a track', () => {
  const track = [at(-20, 60), at(130, 60)];
  const act: SceneAct = { kind: 'wagons', path: track, count: 4, ahead: 100, holds: 4, every: 2 };
  /** Rails that still lie straight: the most of them side by side in a row. */
  const rails = (time: number) => Math.max(...shot([act], time, [0, 26, COLS, 34]).split(/[^=]/).map((it) => it.length)); // prettier-ignore

  it('stand there until they blow up one after another', () => {
    const cars = (time: number) => count(shot([act], time, [44, 28, 82, 33]), 'HX');
    const [all, some, none] = [1, 7, 16].map(cars) as [number, number, number];
    expect(all).toBeGreaterThan(8);
    expect(some).toBeLessThan(all);
    expect(none).toBeLessThan(3);
  });

  it('take the track with them, but not what lies further on', () => {
    expect(rails(1)).toBeGreaterThan(8);
    expect(count(shot([act], 25, [102, 28, COLS, 33]), '=')).toBeGreaterThan(8);
  });
});

describe('fighters', () => {
  const path = [at(-60, 60), at(170, 60)];
  const rounds = (look: 'bomber' | 'fighter') =>
    played([{ kind: 'planes', path, count: 1, look, speed: 60 }], 1.6).rules.filter((it) => it & On.lit).length; // prettier-ignore

  it('fire at what lies ahead of them, and bombers do not', () => {
    expect(rounds('fighter')).toBeGreaterThan(5);
    expect(rounds('bomber')).toBe(0);
  });
});

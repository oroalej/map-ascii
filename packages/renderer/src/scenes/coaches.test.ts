/** The first buses, and how a train comes to a halt. */
import type { HistoryPosition, SceneAct, SceneActOf } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { LETTERS } from '../shaders/ascii';
import { play } from './play';
import { runOf } from './rails';
import { Stage, type StageView } from './stage';

const COLS = 160,
  ROWS = 50;
/** A flat world: a degree is a meter, and a character covers one by two. */
const VIEW: StageView = {
  cols: COLS,
  rows: ROWS,
  wide: 1,
  tall: 2,
  base: [0, 0],
  project: (x, y) => [x, -y / 2],
};
/** Along the middle of the screen, from off its left to off its right. */
const road: HistoryPosition[] = [
  [-60, -50],
  [220, -50],
];

function lines(act: SceneAct, time: number) {
  const stage = new Stage();
  play(stage, VIEW, { still: 0, acts: [act] }, time);
  return Array.from({ length: ROWS }, (_, row) =>
    Array.from({ length: COLS }, (_, col) => {
      const number = stage.marks[(row * COLS + col) * 4 + 3]!;
      return number ? LETTERS[number - 1]! : ' ';
    }).join(''),
  );
}
/** The rows of the road that the bus covers. */
const onRoad = (act: SceneAct, time: number) => lines(act, time).slice(21, 30).join('\n');
const count = (text: string, of: RegExp) => (text.match(of) ?? []).length;

describe('the first bus', () => {
  it('is one of the things that drive', () => {
    const drive: SceneAct = { kind: 'drive', craft: 'open-bus', path: road, count: 1, speed: 10 };
    // Rows of benches, as many characters as it is meters long.
    expect(count(onRoad(drive, 14), /H/g)).toBeGreaterThan(3);
    expect(count(onRoad(drive, 14), /\S/g)).toBeLessThan(12);
  });
});

describe('the run of a train', () => {
  const act: SceneActOf<'train'> = {
    kind: 'train',
    path: road,
    look: 'steam',
    cars: 2,
    speed: 12,
    stops: true,
  };

  it('slows down and halts with its engine at the end of the track', () => {
    const run = runOf(act, 280);
    expect(run(10)).toEqual({ gone: 120, pace: 1 });
    expect(run(24).pace).toBeLessThan(1);
    expect(run(60)).toEqual({ gone: 280, pace: 0 });
  });

  it('stands as long as it waits, and is back there after its round', () => {
    const run = runOf({ ...act, stops: false, ahead: 100, waits: 5 }, 280);
    expect(run(4)).toEqual({ gone: 100, pace: 0 });
    expect(run(9).gone).toBeGreaterThan(100);
    const back = Array.from({ length: 200 }, (_, i) => 10 + i).find((at) => run(at).pace === 0);
    expect(run(back!).gone).toBeCloseTo(100);
  });
});

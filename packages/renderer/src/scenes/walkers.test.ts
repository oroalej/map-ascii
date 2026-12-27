import type { HistoryPosition, SceneAct } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { LETTERS } from '../shaders/ascii';
import { alongside, person } from './people';
import { play } from './play';
import { On, Stage, type StageView } from './stage';
import { WALKERS, Walkers } from './walkers';

const COLS = 80,
  ROWS = 40;
/** A flat world, a character `wide` m wide and twice as high: a degree is a meter. */
const viewOf = (wide = 0.3): StageView => ({
  ...{ cols: COLS, rows: ROWS, wide, tall: 2 * wide, base: [0, 0] },
  project: (lng, lat) => [lng / wide, -lat / (2 * wide)],
  lngLat: (col, row) => [col * wide, -row * 2 * wide],
});
/** One picture after the other of whatever `draws`, and who is on their way in the last. */
function pictures(times: readonly number[], draws: (stage: Stage, time: number) => void) {
  const stage = new Stage();
  stage.walkers = new Walkers();
  for (const time of times) {
    stage.open(viewOf(), time);
    draws(stage, time);
    stage.walkers.close(stage);
  }
  return { stage, walkers: stage.walkers };
}
/** The letters on a stage, without the blanks. */
const lettersOf = ({ marks }: Stage) =>
  Array.from({ length: COLS * ROWS }, (_, i) => marks[i * 4 + 3]!)
    .map((mark) => (mark ? LETTERS[mark - 1]! : ''))
    .join('')
    .replaceAll(' ', '');

describe('whoever is on their way', () => {
  it('goes evenly from one picture to the next, and is no character of the stage', () => {
    const { stage, walkers } = pictures([1, 1.1], (stage, time) =>
      person(stage, 'townsfolk', 1, 10 * time, 6, 0, { walks: 0 }),
    );
    expect(lettersOf(stage)).toBe('');
    const at = (time: number) => walkers.agents(time).map(({ lng }) => lng);
    expect(at(1.1)[0]).toBeCloseTo(10);
    expect(at(1.15)[0]).toBeCloseTo(10.5);
    expect(at(1.2)[0]).toBeCloseTo(11);
    // It waits there for the next picture.
    expect(at(1.5)[0]).toBeCloseTo(11);
  });

  it('is on the stage where the map cannot draw them, or there are too many', () => {
    const stage = new Stage();
    stage.open(viewOf(), 1);
    person(stage, 'townsfolk', 1, 10, 6, 0, { walks: 0 });
    expect(lettersOf(stage)).toContain('@');
    const { stage: full, walkers } = pictures([1], (stage) => {
      for (let i = 0; i <= WALKERS.most; i++) alongside(stage, `${i}`, 1 + (i % 70) * 0.3, 1 + 0.6 * Math.floor(i / 70), 'o', 0xffffff); // prettier-ignore
    });
    expect(walkers.agents(1)).toHaveLength(WALKERS.most);
    expect(lettersOf(full)).toBe('o');
  });

  it('is put where they are when they leap, or were not there before', () => {
    const { walkers } = pictures([1, 1.1], (stage, time) => {
      alongside(stage, 'leaps', time > 1 ? 20 : 2, 6, 'o', 0xffffff);
      if (time > 1) alongside(stage, 'new', 9, 6, 'o', 0xffffff);
    });
    expect(walkers.agents(1.1).map(({ lng }) => Math.round(lng))).toEqual([20, 9]);
  });

  it('is whoever of the same name was nearest before', () => {
    const { walkers } = pictures([1, 1.1], (stage, time) => {
      const places = time > 1 ? [15.1, 5.1] : [5, 15];
      for (const x of places) alongside(stage, 'one', x, 6, 'o', 0xffffff);
    });
    const [first, second] = walkers.agents(1.1);
    expect(first!.lng).toBeCloseTo(15);
    expect(second!.lng).toBeCloseTo(5);
  });

  it('is hidden by what is put over them, and lit by the light there', () => {
    const { walkers } = pictures([1], (stage) => {
      stage.glow(5, 6, 4, 0xff0000, 0.8);
      alongside(stage, 'seen', 5, 6, 'o', 0x808080);
      alongside(stage, 'shines', 6, 6, 'o', 0x808080, On.lit);
      alongside(stage, 'under', 12, 6, 'o', 0x808080);
      stage.mark(12, 6, '#', 0xffffff);
    });
    const colors = walkers.agents(1).map(({ drawn }) => drawn![0]!.colors[0]);
    expect(colors).toHaveLength(2);
    expect(colors[0]! >> 16).toBeGreaterThan(0x80);
    expect(colors[0]! & 0xff).toBe(0x80);
    expect(colors[1]).toBe(0x808080);
  });

  it('comes from a walk of the timeline, with what they carry', () => {
    const at = (x: number): HistoryPosition => [x, -6];
    const walk: SceneAct = { kind: 'walk', path: [at(2), at(22)], who: 'friar', count: 3, start: 0 }; // prettier-ignore
    const stage = new Stage();
    stage.walkers = new Walkers();
    play(stage, viewOf(), { still: 0, acts: [walk] }, 8);
    expect(stage.walkers.agents(8).length).toBeGreaterThanOrEqual(1);
    expect(lettersOf(stage)).toBe('');
  });
});

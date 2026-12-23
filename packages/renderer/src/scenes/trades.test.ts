import type { HistoryPosition, SceneAct } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { play } from './play';
import { LETTERS } from '../shaders/ascii';
import { On, Stage, type StageView } from './stage';

const [COLS, ROWS] = [140, 70];
/** `wide` m each, and a place is so many columns and rows from the top left, whatever they cover. */
const view = (wide = 1.3): StageView => ({
  cols: COLS,
  rows: ROWS,
  wide,
  tall: wide * 1.6,
  base: [0, 0],
  project: (col, row) => [col, row],
});
const played = (act: SceneAct, time: number) => {
  const stage = new Stage();
  play(stage, view(), { still: 0, acts: [act] }, time);
  return stage;
};
/** What stands on the stage, a line for each row. */
const lines = ({ marks }: Stage) =>
  Array.from({ length: ROWS }, (_, row) =>
    Array.from({ length: COLS }, (_, col) => {
      const mark = marks[(row * COLS + col) * 4 + 3]!;
      return mark ? LETTERS[mark - 1]! : ' ';
    }).join(''),
  );
const count = (stage: Stage, what: string) =>
  lines(stage).reduce((all, line) => all + line.split(what).length - 1, 0);

describe('shops', () => {
  const spots: HistoryPosition[] = [0, 1, 2, 3, 4, 5].map((n) => [15 + (n % 3) * 14, 12 + (n > 2 ? 10 : 0)]); // prettier-ignore
  const built = (time: number) =>
    count(played({ kind: 'shops', spots, look: 'bamboo', seconds: 9, sells: ['fish'] }, time), '<><>'); // prettier-ignore

  it('go up one after another until each has its goods out', () => {
    const now = [0, 3, 5, 7, 9.1].map(built);
    expect(now[0]).toBe(0);
    expect(now.at(-1)).toBe(spots.length);
    expect([...now].sort((a, b) => a - b)).toEqual(now);
    expect(new Set(now).size).toBeGreaterThan(3);
  });
});

describe('guards', () => {
  const path: HistoryPosition[] = [
    [-60, 35],
    [110, 35],
  ];
  it('are as many as the story says, round whoever they bring', () => {
    const act = { kind: 'guards', path, who: 'villager', pikes: 10, archers: 4, escorts: ['settler', 'townsfolk'], speed: 8, start: 120, stops: true } as const; // prettier-ignore
    const stage = played(act, 60);
    // Heads of all of them, tips of pikes, and bows.
    expect(count(stage, 'o')).toBe(16);
    expect(count(stage, '*')).toBe(10);
    expect(count(stage, ')')).toBe(4);
  });

  it('hold a torch in turn on watch, whose light lies on the water only', () => {
    const stage = played({ kind: 'guards', path, who: 'villager', pikes: 9, watches: true }, 3);
    const wet = stage.rules.filter((rule) => rule === (On.water | On.lit)).length;
    expect(wet).toBeGreaterThan(5);
  });
});

it('shows the same picture for the same second', () => {
  for (const act of [
    { kind: 'shops', spots: [[70, 35]], look: 'stone', sells: ['cloth'] },
    { kind: 'guards', path: [[20, 35], [110, 35]], who: 'villager', pikes: 6, start: 40 }, // prettier-ignore
  ] satisfies SceneAct[])
    expect(lines(played(act, 5.3))).toEqual(lines(played(act, 5.3)));
});

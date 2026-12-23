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
    count(played({ kind: 'shops', spots, look: 'bamboo', seconds: 9, sells: ['fish'] }, time), '|=======|'); // prettier-ignore

  it('go up one after another until each has its counter', () => {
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
    expect(count(stage, '^')).toBe(10);
    expect(count(stage, '|-)')).toBe(4);
    // The plants he has gathered.
    expect(count(stage, '%*&')).toBe(1);
  });

  it('hold a torch in turn on watch, whose light lies on the water only', () => {
    const stage = played({ kind: 'guards', path, who: 'villager', pikes: 9, watches: true }, 3);
    expect(count(stage, '^')).toBeLessThanOrEqual(9);
    const wet = stage.rules.filter((rule) => rule === (On.water | On.lit)).length;
    expect(wet).toBeGreaterThan(12);
  });
});

describe('ward', () => {
  const at = (time: number) =>
    played({ kind: 'ward', at: [70, 35], who: 'friar', beds: 6, seconds: 12 }, time);
  it('has everybody asleep at first, and a lamp by each bed at last', () => {
    expect(count(at(0), '~@~')).toBe(6);
    const [half, all] = [count(at(6), '(_)'), count(at(12), '(_)')];
    expect(half).toBeGreaterThan(1);
    expect(half).toBeLessThan(6);
    expect(all).toBe(6);
  });
});

describe('carving', () => {
  it('ends as a figure, with none of the log left', () => {
    const act = { kind: 'carving', at: [70, 30], seconds: 6 } as const;
    const bark = (time: number) => count(played(act, time), '8');
    expect(bark(0.1)).toBeGreaterThan(20);
    expect(bark(3)).toBeLessThan(bark(0.1));
    expect(bark(6.5)).toBe(0);
    expect(count(played(act, 6.5), '(@@)')).toBe(1);
  });
});

describe('dog', () => {
  const path: HistoryPosition[] = [
    [50, 30],
    [90, 34],
  ];
  const at = (time: number) => played({ kind: 'dog', path }, time);
  it('comes up out of the water head first, and swims', () => {
    expect(count(at(0.9), '###o#')).toBe(1);
    expect(count(at(0.9), '%##%%=~-')).toBe(0);
    expect(at(4).rules.some((rule) => rule === On.water)).toBe(true);
  });
  it('sits at the end and looks back the way it came', () => {
    const stage = at(30);
    expect(count(stage, '#o###')).toBe(1);
    expect(stage.rules.some((rule) => rule === On.water)).toBe(false);
  });
});

it('shows the same picture for the same second', () => {
  for (const act of [
    { kind: 'dog', path: [[50, 30], [90, 34]] }, // prettier-ignore
    { kind: 'ward', at: [70, 35], who: 'nun', beds: 4, seconds: 8 },
  ] satisfies SceneAct[])
    expect(lines(played(act, 5.3))).toEqual(lines(played(act, 5.3)));
});

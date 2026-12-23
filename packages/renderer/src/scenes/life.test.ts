import type { HistoryLife } from '@atlas/shared';
import { expect, it } from 'vitest';
import { playLife } from './play';
import { On, Stage, type StageView } from './stage';

/** 120 by 50 characters round 0,0: `wide` m each, and a degree is as many m. */
const view = (wide: number, [east, south] = [0, 0]): StageView => ({
  cols: 120,
  rows: 50,
  wide,
  tall: wide * 1.65,
  base: [0, 0],
  project: (lng, lat) => [60 + (lng - east) / wide, 25 - (lat + south) / (wide * 1.65)],
});
const count = ({ marks }: Stage) => {
  let found = 0;
  for (let i = 3; i < marks.length; i += 4) if (marks[i]) found++;
  return found;
};
const drawn = (life: HistoryLife, at: StageView, time = 5) => {
  const stage = new Stage();
  return { shows: playLife(stage, at, life, time), marks: count(stage) };
};
const path = [
  [-90, 0],
  [90, 0],
] as const;
const people: HistoryLife = {
  still: 3,
  acts: [{ kind: 'walk', path, who: 'villager', count: 4, start: 60 }],
};
const river: HistoryLife = {
  still: 3,
  acts: [{ kind: 'boats', path, craft: 'banca', count: 1, ahead: 80 }],
};

it('leaves people out from far up, where boats are a few characters', () => {
  expect(drawn(people, view(1.7)).shows).toBe(true);
  expect(drawn(people, view(12))).toEqual({ shows: false, marks: 0 });
  const [near, far] = [drawn(river, view(1.7)).marks, drawn(river, view(12)).marks];
  expect(far).toBeGreaterThan(2);
  expect(far).toBeLessThan(10);
  expect(near).toBeGreaterThan(far * 3);
});

it('draws nothing that is off the screen, and says so', () => {
  expect(drawn(people, view(1.7, [2000, 0]))).toEqual({ shows: false, marks: 0 });
  expect(drawn(river, view(12, [0, 9000]))).toEqual({ shows: false, marks: 0 });
});

it('brings an act round again', () => {
  const act = { ...people.acts[0]!, from: 10, to: 14, again: 60 };
  const at = (time: number) => drawn({ still: 0, acts: [act] }, view(1.7), time).shows;
  expect([9, 12, 15, 71, 75].map(at)).toEqual([false, true, false, true, false]);
});

it('keeps a boat at its place while one comes closer', () => {
  /** The middle column of what is drawn, in m east of the middle. */
  const place = (wide: number) => {
    const stage = new Stage();
    playLife(stage, view(wide), river, 5);
    const cols = [...stage.rules.keys()].filter((i) => stage.marks[i * 4 + 3]).map((i) => i % 120);
    return ((Math.min(...cols) + Math.max(...cols)) / 2 - 60) * wide;
  };
  expect(Math.abs(place(12) - place(1.7))).toBeLessThan(30);
});

it('lets boats pass under a bridge, but not whoever is on it', () => {
  const stage = new Stage();
  playLife(stage, view(1.7), { still: 3, acts: [...people.acts, ...river.acts] }, 5);
  const rules = [...stage.rules.keys()]
    .filter((i) => stage.marks[i * 4 + 3])
    .map((i) => stage.rules[i]);
  expect(new Set(rules)).toEqual(new Set([0, On.water]));
});

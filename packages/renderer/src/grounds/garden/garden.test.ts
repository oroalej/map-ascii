import { expect, it } from 'vitest';
import { tileAround, Uprights } from '../../drawings/upright';
import type { Spot } from '../../fields/land';
import type { VisibleAgent } from '../../life/simulate';
import { random } from '../../life/random';
import { apart } from '../../math';
import { HERE, placeAt } from '../../wildlife/frog-testing';
import type { WildScene } from '../../wildlife/scene';
import { Rounds, poseAlong, takes } from '../rounds';
import { insideOf } from '../sheet';
import { GARDEN, GROUND, LARGE_GARDEN } from '../testing';
import { gardenPlan, SAND } from './layout';
import { Maze, search } from './maze';
import { GARDEN_PICTURES, type GardenPicture } from './pictures';
import { raiseGarden } from './raise';
import { longestVisit, VISIT, Visitors, visitOf } from './visitors';

const MAZES = [new Maze('one', 13, 11, 4.6), new Maze('two', 9, 7, 3), new Maze('three', 5, 5, 3)];
const PLAN = gardenPlan(GARDEN, GROUND);
const scene = (over: Partial<WildScene> = {}) =>
  ({
    ...{ clock: 10, time: 5000, minutes: 900, midnight: 0, zoom: 19, wide: 1, tall: 1.4 },
    ...{ agents: [], tiles: [], fixtures: [], storm: false, wet: 0, rain: 0 },
    bounds: [...placeAt(-60, 90), ...placeAt(130, -60)],
    ...over,
  }) as unknown as WildScene;

it('has one way from anywhere in the maze to anywhere else, but in its clearing', () => {
  for (const maze of MAZES) {
    const cells = Array.from({ length: maze.columns * maze.rows }, (_, i) => i);
    for (const cell of cells) expect(maze.way(cell, maze.middle).at(-1)).toBe(maze.middle);
    // As many openings as a tree has, and four more round the middle of the clearing.
    const openings = cells.reduce((sum, cell) => sum + maze.opens(cell).size, 0) / 2;
    expect(openings).toBe(cells.length - 1 + 4);
  }
  expect(new Maze('one', 13, 11, 4.6).walls()).toEqual(MAZES[0]!.walls());
  expect(new Maze('other', 13, 11, 4.6).walls()).not.toEqual(MAZES[0]!.walls());
});

it('has hedges between all cells that do not open onto each other, and one gap in the outer ones', () => {
  const [maze] = MAZES as [Maze];
  const { pitch, half, columns, rows } = maze;
  const long = maze.walls().reduce((sum, [a, b]) => sum + apart(a, b), 0) / pitch;
  const openings = columns * rows - 1 + 4;
  const between = (columns - 1) * rows + columns * (rows - 1);
  expect(long).toBeCloseTo(between - openings + 2 * (columns + rows) - 1);
  const [x, y] = [half[0], maze.spot(maze.door)[1]];
  const shut = (v: number) => maze.walls().some(([a, b]) => a[0] === x && b[0] === x && a[1] < v && b[1] > v); // prettier-ignore
  expect([shut(y), shut(y - pitch), shut(y + pitch)]).toEqual([false, true, true]);
});

it('is searched from cell to open cell until its middle is found', () => {
  let wrong = 0;
  for (const maze of MAZES)
    for (let seed = 0; seed < 30; seed++) {
      const { cells, turns } = search(maze, random(seed));
      expect([cells[0], cells.at(-1)]).toEqual([maze.door, maze.middle]);
      cells.forEach((cell, i) => i && expect(maze.opens(cells[i - 1]!).has(cell)).toBe(true));
      // They go back the way they came.
      for (const turn of turns) {
        expect(cells[turn + 1]).toBe(cells[turn - 1]);
        // There is no other way on.
        expect(maze.opens(cells[turn]!).size).toBe(1);
      }
      wrong += turns.length;
    }
  expect(wrong).toBeGreaterThan(20);
});

it('takes no longer than until the next round, in a large one too', () => {
  for (const garden of [GARDEN, LARGE_GARDEN]) {
    const plan = gardenPlan(garden, GROUND);
    let most = 0;
    for (let trip = 0; trip < 400; trip++)
      for (const slot of [0, VISIT.mazes])
        most = Math.max(most, takes(visitOf(plan, slot, 7 + slot, trip), VISIT.pace[0], 4 * VISIT.behind)); // prettier-ignore
    expect(most).toBeLessThan(longestVisit(plan));
    // Nor do they stay away for long.
    expect(most).toBeGreaterThan(0.5 * longestVisit(plan));
  }
});

it('has everybody walk all the way out, and nobody change sides at once where a way ends', () => {
  const plan = gardenPlan(LARGE_GARDEN, GROUND);
  const round = visitOf(plan, 0, 7, 3);
  const rounds = new Rounds({ tag: 1, many: 1, every: longestVisit(plan), pace: [1, 1], behind: 3, round: () => round, sets: () => true }); // prettier-ignore
  let last = 0;
  for (let time = 0; time < 2 * longestVisit(plan); time++)
    for (const { along } of rounds.on(time, 0, true)) last = Math.max(last, along);
  expect(last).toBeGreaterThan(round.way.length + 1.9);
  for (let along = 0.05; along < round.way.length; along += 0.05) {
    const [before, now] = [along - 0.05, along].map((far) => poseAlong(round.way, far, 0.38).at);
    expect(apart(before!, now!)).toBeLessThan(0.12);
  }
});

it('has visitors only while it is open and dry, who go on without a jump', () => {
  const visitors = new Visitors([PLAN], GROUND);
  const there = (over?: Partial<WildScene>) => visitors.update(scene(over)).added ?? [];
  const known = new Map<number, Spot>();
  let most = 0;
  for (let time = 5000; time < 5600; time += 0.5) {
    const all = there({ time, minutes: 900 + (time - 5000) / 60 });
    most = Math.max(most, all.length);
    for (const { drawSeed, lng, lat, people, up } of all) {
      const at = GROUND.meters([lng, lat]);
      const before = known.get(drawSeed!);
      // Those who play are faster: they swing, slide and climb.
      if (before && !up && people![0]!.figure !== 'seated')
        expect(apart(at, before)).toBeLessThan(insideOf(PLAN.corners, ...at) < 0 ? 2 : 1.4);
      known.set(drawSeed!, at);
    }
  }
  expect(most).toBeGreaterThan(10);
  for (const over of [{ minutes: 300 }, { minutes: 1200 }, { rain: 0.5 }, { storm: true }, { wide: 5 }]) {
    visitors.clear();
    expect(there(over)).toEqual([]);
  } // prettier-ignore
});

it('keeps those in the maze between its hedges', () => {
  const visitors = new Visitors([PLAN], GROUND);
  for (let time = 5000; time < 6000; time += 13)
    for (const { lng, lat } of visitors.update(scene({ time })).added ?? []) {
      const at = GROUND.meters([lng, lat]);
      for (const [a, b] of PLAN.walls) {
        const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
        const t = Math.max(0, Math.min(1, ((at[0] - a[0]) * dx + (at[1] - a[1]) * dy) / (dx * dx + dy * dy))); // prettier-ignore
        expect(Math.hypot(at[0] - a[0] - t * dx, at[1] - a[1] - t * dy)).toBeGreaterThan(0.7);
      }
    }
});

it('has them say that they are lost, and cheer in the middle', () => {
  const visitors = new Visitors([PLAN], GROUND);
  const moods = new Set<string>();
  const heard = new Set<string>();
  for (let time = 5000; time < 6700; time += 2) {
    const { added = [], cues = [] } = visitors.update(scene({ time }));
    for (const { emoji } of added) if (emoji) moods.add(emoji.mood);
    for (const { kind } of cues) heard.add(kind);
  }
  expect([...moods]).toEqual(expect.arrayContaining(['lost', 'found', 'playful']));
  expect([...heard].sort()).toEqual(['found', 'giggle', 'swing']);
});

it('waves back, and its hedges rustle where they are touched', () => {
  const visitors = new Visitors([PLAN], GROUND);
  const [one] = visitors.update(scene()).added as VisibleAgent[];
  visitors.poke([one!.lng, one!.lat]);
  visitors.update(scene({ time: 5000.1 }));
  const waves = visitors.update(scene({ time: 5000.2 })).added!.filter(({ emoji }) => emoji?.poke);
  expect(waves).toHaveLength(1);
  const touched = (x: number, y: number) => {
    visitors.clear();
    visitors.poke(placeAt(x, y));
    return visitors.update(scene({ minutes: 1300 }));
  };
  expect(touched(-10, 5).cues).toEqual([expect.objectContaining({ kind: 'rustle' })]);
  expect(touched(-50, 5).cues).toEqual([]);
});

it('has its hedges stand up only where the map leans, and always the playground', () => {
  const raised = (leans: boolean, play = true) => {
    const list = new Uprights<GardenPicture>(GARDEN_PICTURES);
    list.begin(tileAround({ lng: HERE[0], lat: HERE[1] }));
    raiseGarden(list, { ...PLAN, play: play ? PLAN.play : undefined }, GROUND, leans);
    return list.length;
  };
  expect(raised(true)).toBeGreaterThan(5 * raised(false));
  expect(raised(false)).toBeGreaterThan(raised(false, false));
  // Nothing of it stands past its sand.
  expect(apart(PLAN.play!.at, GROUND.meters(placeAt(80, -24)))).toBeLessThan(0.1);
  expect(SAND).toBeGreaterThan(6);
});

import { expect, it } from 'vitest';
import type { VisibleAgent } from '../life/simulate';
import { riverOn } from './fishing-testing';
import { metersTo, placeAt, sceneOn } from './frog-testing';
import { MOORINGS, Moorings, swing } from './moorings';
import type { WildScene } from './scene';

const RIVER = riverOn({ wide: 50 });
const SCENE = sceneOn(RIVER.land, { size: [500, 80], tiles: [RIVER.tile] });
/** Plays so many seconds, the current by the clock, and returns what every frame adds. */
const play = (
  them: Moorings,
  seconds: number,
  current: (clock: number) => number,
  more: Partial<WildScene> = {},
  from = 0,
) =>
  Array.from({ length: seconds * 10 }, (_, i) => {
    const clock = from + (i + 1) / 10;
    const runs = current(clock);
    return them.update({ ...SCENE, clock, time: clock, current: () => runs, ...more });
  });
/** Which way a boat points, a step of one meter east and south. */
const headingOf = ({ lng, lat, ahead }: VisibleAgent) => {
  const [a, b] = [metersTo([lng, lat]), metersTo(ahead!)];
  return [b[0] - a[0], b[1] - a[1]] as const;
};

it('ties boats by the banks, clear of them, with their bows into the current', () => {
  const boats = play(new Moorings(), 3, () => 0.5).at(-1)!.added!;
  expect(boats.length).toBeGreaterThan(1);
  expect(boats.length).toBeLessThanOrEqual(MOORINGS.most);
  for (const boat of boats) {
    expect(boat.kind).toBe('boat');
    expect(headingOf(boat)[0]).toBeLessThan(-0.95);
    const [, south] = metersTo([boat.lng, boat.lat]);
    expect(Math.abs(south)).toBeLessThan(25 - 1.6);
    expect(Math.abs(south)).toBeGreaterThan(12);
  }
  // The same ones, whoever comes.
  const again = play(new Moorings(), 3, () => 0.5).at(-1)!.added!;
  expect(again.map(({ lng }) => lng.toFixed(4))).toEqual(boats.map(({ lng }) => lng.toFixed(4)));
});

it('swings them round over the open water when the tide turns, never through the bank or each other', () => {
  const them = new Moorings();
  play(them, 3, () => 0.5);
  const frames = play(them, 120, (clock) => Math.max(-0.4, 0.5 - clock / 20), {}, 3);
  const last = frames.at(-1)!.added!;
  for (const boat of last) expect(headingOf(boat)[0]).toBeGreaterThan(0.95);
  let least = Infinity;
  for (const { added = [] } of frames)
    for (const [i, boat] of added.entries()) {
      const [east, south] = metersTo([boat.lng, boat.lat]);
      const [, ahead] = headingOf(boat);
      // Neither its bow nor its stern.
      expect(Math.abs(south) + Math.abs(ahead) * 3.5).toBeLessThan(25);
      for (const other of added.slice(i + 1)) {
        const [x, y] = metersTo([other.lng, other.lat]);
        least = Math.min(least, Math.hypot(x - east, y - south));
      }
    }
  expect(least).toBeGreaterThan(3);
  // Each creaks once as it comes round.
  const creaks = frames.flatMap(({ cues = [] }) => cues.filter(({ kind }) => kind === 'creak'));
  expect(new Set(creaks.map(({ id }) => id)).size).toBe(last.length);
  expect(creaks).toHaveLength(last.length);
});

it('finds them turned already, where the river runs back up', () => {
  for (const boat of play(new Moorings(), 3, () => -0.3).at(-1)!.added!)
    expect(headingOf(boat)[0]).toBeGreaterThan(0.95);
});

it('lies still on still water, and turns the faster the more water goes by', () => {
  const round = (runs: number) => {
    const boat = { pace: 1, turn: Math.PI, turning: 0 };
    let seconds = 0;
    for (; boat.turn > 0.5 && seconds < 600; seconds += 0.1) swing(boat, runs, 0.1);
    return seconds;
  };
  expect(round(0)).toBeGreaterThan(599);
  expect(round(0.8)).toBeLessThan(round(0.4));
  expect(round(0.4)).toBeLessThan(90);
});

it('has nobody in it', () => {
  for (const { empty } of play(new Moorings(), 1, () => 0.5).at(-1)!.added!)
    expect(empty).toBe(true);
});

it('is pushed off by a click, creaks, and comes back', () => {
  const them = new Moorings();
  const [boat] = play(them, 3, () => 0.5).at(-1)!.added!;
  them.poke([boat!.lng, boat!.lat]);
  const frames = play(them, 60, () => 0.5, {}, 3);
  expect(frames[0]!.cues).toContainEqual(expect.objectContaining({ kind: 'creak', asked: true }));
  const aside = frames.map(({ added }) => Math.abs(headingOf(added![0]!)[1]));
  expect(Math.max(...aside)).toBeGreaterThan(0.3);
  expect(aside.at(-1)).toBeLessThan(0.25);
});

it('keeps away from an event on the river, and from afar', () => {
  const [lng, lat] = placeAt(0, 0);
  const pagoda = { kind: 'boat', event: 'fluvial', lng, lat } as unknown as VisibleAgent;
  const none = (more: Partial<WildScene>) =>
    play(new Moorings(), 2, () => 0.5, more).every(({ added }) => !added?.length);
  expect(none({ agents: [pagoda] })).toBe(true);
  expect(none({ wide: MOORINGS.far + 0.1 })).toBe(true);
});

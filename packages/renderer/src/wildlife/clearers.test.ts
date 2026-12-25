import { expect, it } from 'vitest';
import type { VisibleAgent } from '../life/simulate';
import { atBridge, JAMS, type Jam } from '../river/jams';
import { Ways } from '../river/ways';
import { Clearers, placeBy } from './clearers';
import { riverOn } from './fishing-testing';
import { sceneOn } from './frog-testing';
import type { Riverway, WildScene } from './scene';
import { Shore } from './shore';

const RIVER = riverOn({ wide: 44, bridges: [30], degrees: 20 });
const shore = new Shore();
shore.update([RIVER.tile]);
const ways = new Ways(() => 0.5);
ways.update([RIVER.tile]);
ways.lay(shore);
const bridge = ways.bridges[0]!;
const SCENE = sceneOn(RIVER.land, { size: [160, 120], tiles: [RIVER.tile], minutes: 600 });
const riversOf = (jams: readonly Jam[]) => ({ ...ways, jams }) as unknown as Riverway;
const play = (
  them: Clearers,
  seconds: number,
  jam: (clock: number) => Omit<Jam, 'bridge'>,
  more: Partial<WildScene> = {},
) =>
  Array.from({ length: seconds * 5 }, (_, i) => {
    const clock = (i + 1) / 5;
    const rivers = riversOf([{ bridge, ...jam(clock) }]);
    return them.update({ ...SCENE, clock, time: clock, rivers, ...more });
  });
const boatsOf = (added: readonly VisibleAgent[] = []) =>
  added.filter(({ kind }) => kind === 'boat').map(({ lng, lat }) => atBridge(bridge, [lng, lat]));

it('finds the place so far up the river and from its left bank', () => {
  const { up, left } = atBridge(
    bridge,
    placeBy({ bridge, up: 1, cleared: 0, crewed: true }, 12, 7),
  );
  expect(up).toBeCloseTo(12, 3);
  expect(left).toBeCloseTo(7, 3);
});

it('waits above the pile, works across the river as it is cleared, and goes back', () => {
  const clears = (clock: number) => ({ crewed: true, up: 1, cleared: Math.max(0, Math.min(0.99, (clock - 10) / JAMS.clears)) }); // prettier-ignore
  const frames = play(new Clearers(), 10 + JAMS.clears, clears);
  const waits = boatsOf(frames[10]!.added);
  expect(waits).toHaveLength(2);
  for (const { up, left } of waits) {
    expect(up).toBeGreaterThan(JAMS.long);
    expect(left).toBeLessThan(6);
  }
  const middle = boatsOf(frames[5 * (10 + JAMS.clears / 2)]!.added);
  for (const { up, left } of middle) {
    expect(up).toBeLessThan(JAMS.long);
    // On the side that is open already.
    expect(left).toBeLessThan(24);
    expect(left).toBeGreaterThan(10);
  }
  for (const { left } of boatsOf(frames.at(-1)!.added)) expect(left).toBeGreaterThan(35);
  const hauls = frames.flatMap(({ cues = [] }) => cues).filter(({ kind }) => kind === 'haul');
  expect(hauls.length).toBeGreaterThan(15);
  // Two in each boat, and what they have hauled in.
  expect(frames.at(-1)!.added!.filter(({ kind }) => kind === 'person')).toHaveLength(4);
  expect(frames.at(-1)!.touches!.length).toBeGreaterThan(1);
});

it('goes back above the bridge once all is cleared, and lies there still', () => {
  const jam = (clock: number) =>
    clock < 4 ? { up: 1, cleared: 0.98, crewed: true } : { up: 0, cleared: 0, crewed: true };
  const frames = play(new Clearers(), 70, jam);
  const lefts = frames.map(({ added }) => boatsOf(added)[0]!.left);
  expect(lefts[10]).toBeGreaterThan(30);
  // In no hurry, and never out of sight.
  for (let i = 1; i < lefts.length; i++) expect(Math.abs(lefts[i]! - lefts[i - 1]!)).toBeLessThan(0.5); // prettier-ignore
  expect(lefts.at(-1)).toBeLessThan(6);
  expect(frames[60]!.fastest).toBeGreaterThan(0.5);
  expect(frames.at(-1)!.fastest).toBeUndefined();
});

it('leaves its boats empty at night, and has none for a low pile or from afar', () => {
  const full = () => ({ up: 1, cleared: 0, crewed: true });
  const night = play(new Clearers(), 2, full, { minutes: 1300 }).at(-1)!.added!;
  expect(night.map(({ kind }) => kind)).toEqual(['boat', 'boat']);
  expect(
    play(new Clearers(), 2, () => ({ up: 0.4, cleared: 0, crewed: false })).at(-1)!.added,
  ).toBeUndefined();
  expect(play(new Clearers(), 2, full, { wide: 2.1 }).at(-1)!.added).toBeUndefined();
});

it('finds its places at a bridge that crosses the river askew, too', () => {
  const askew = { ...bridge, along: [Math.SQRT1_2, Math.SQRT1_2] as const };
  const place = placeBy({ bridge: askew, up: 1, cleared: 0, crewed: true }, 9, 11);
  const { up, left } = atBridge(askew, place);
  expect(up).toBeCloseTo(9, 3);
  expect(left).toBeCloseTo(11, 3);
});

it('lies farther out where the river bends away from its left bank', () => {
  const lies = [-0.3, 0.3].map((turn) => {
    const bent = { ...bridge, east: Math.cos(turn), south: Math.sin(turn) };
    const rivers = riversOf([{ bridge: bent, up: 1, cleared: 0, crewed: true }]);
    const { added = [] } = new Clearers().update({ ...SCENE, clock: 1, time: 1, rivers });
    const boats = added.filter(({ kind }) => kind === 'boat');
    return boats.map(({ lng, lat }) => atBridge(bent, [lng, lat]).left);
  });
  const [near, far] = lies.sort((a, b) => a[0]! - b[0]!);
  expect(near![0]).toBeLessThan(4);
  expect(far![0]).toBeGreaterThan(6);
  expect(far![1]).toBeGreaterThan(far![0]!);
});

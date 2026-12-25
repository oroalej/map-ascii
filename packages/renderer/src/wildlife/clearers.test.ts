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
  const { up, left } = atBridge(bridge, placeBy({ bridge, up: 1, cleared: 0 }, 12, 7));
  expect(up).toBeCloseTo(12, 3);
  expect(left).toBeCloseTo(7, 3);
});

it('waits above the pile, works across the river as it is cleared, and goes back', () => {
  const clears = (clock: number) => ({ up: 1, cleared: Math.max(0, Math.min(0.99, (clock - 10) / JAMS.clears)) }); // prettier-ignore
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

it('leaves its boats empty at night, and has none for a low pile or from afar', () => {
  const full = () => ({ up: 1, cleared: 0 });
  const night = play(new Clearers(), 2, full, { minutes: 1300 }).at(-1)!.added!;
  expect(night.map(({ kind }) => kind)).toEqual(['boat', 'boat']);
  expect(play(new Clearers(), 2, () => ({ up: 0.4, cleared: 0 })).at(-1)!.added).toBeUndefined();
  expect(play(new Clearers(), 2, full, { wide: 2.1 }).at(-1)!.added).toBeUndefined();
});

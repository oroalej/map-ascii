import { expect, it } from 'vitest';
import type { VisibleAgent } from '../life/simulate';
import { riverOn } from './fishing-testing';
import { metersTo, placeAt, sceneOn } from './frog-testing';
import { go, placeOn, RIVER_DUCKS, RiverDucks } from './river-ducks';
import type { WildScene } from './scene';

const RIVER = riverOn({ wide: 44 });
const SCENE = sceneOn(RIVER.land, { size: [700, 80], tiles: [RIVER.tile], sunAltitude: 30 });
const play = (them: RiverDucks, seconds: number, more: Partial<WildScene> = {}, from = 0) =>
  Array.from({ length: seconds * 5 }, (_, i) => {
    const clock = from + (i + 1) / 5;
    return them.update({ ...SCENE, clock, time: clock, current: () => 0.45, ...more });
  });
const where = ({ lng, lat }: VisibleAgent) => metersTo([lng, lat]);
/** The first flock: whoever is near the first duck. */
const flockIn = (added: readonly VisibleAgent[]) => {
  const [x] = where(added[0]!);
  return added.filter((duck) => Math.abs(where(duck)[0] - x) < 30);
};
const meanOf = (all: readonly VisibleAgent[]) => {
  const at = all.map(where);
  return [0, 1].map((k) => at.reduce((sum, one) => sum + one[k]!, 0) / at.length) as [number, number]; // prettier-ignore
};

it('has them go down the middle with the river and back up by the bank, always on the water', () => {
  const frames = play(new RiverDucks(), 420).slice(50);
  const tracked = flockIn(frames[0]!.added!).map(({ drawSeed }) => drawSeed);
  expect(tracked.length).toBeGreaterThanOrEqual(RIVER_DUCKS.size[0]);
  let [down, open, up, calm] = [0, 0, 0, 0];
  let last: [number, number] | undefined;
  for (const { added = [] } of frames) {
    for (const duck of added) expect(Math.abs(where(duck)[1])).toBeLessThan(22);
    const now = meanOf(added.filter(({ drawSeed }) => tracked.includes(drawSeed)));
    if (last) {
      const by = now[0] - last[0];
      const off = 22 - Math.abs(now[1]);
      if (by > 0.03) {
        down++;
        if (off > 9) open++;
      }
      if (by < -0.03) {
        up++;
        if (off < 9) calm++;
      }
    }
    last = now;
  }
  expect(down).toBeGreaterThan(200);
  expect(up).toBeGreaterThan(200);
  // Between the two they are on their way across.
  expect(open).toBeGreaterThan(0.75 * down);
  expect(calm).toBeGreaterThan(0.75 * up);
});

it('leaves room for a boat, and for the cursor, and closes again', () => {
  const them = new RiverDucks();
  const before = play(them, 10).at(-1)!.added!;
  const [east, south] = meanOf(flockIn(before));
  const near = (added: readonly VisibleAgent[], x: number, y: number) =>
    Math.min(...added.map((duck) => Math.hypot(where(duck)[0] - x, where(duck)[1] - y)));
  const still = { current: () => 0 };
  const parted = play(them, 5, { ...still, cursor: placeAt(east, south) }, 10).at(-1)!.added!;
  expect(near(parted, east, south)).toBeGreaterThan(0.9);
  const [x, y] = meanOf(flockIn(play(them, 12, still, 15).at(-1)!.added!));
  const at = placeAt(x, y);
  const boat: VisibleAgent = {
    ...{ kind: 'boat', vehicle: 'banca', lng: at[0], lat: at[1], flap: 0 },
    ahead: placeAt(x + 1, y),
  };
  const round = play(them, 5, { ...still, agents: [boat] }, 27).at(-1)!.added!;
  const beside = round.filter((duck) => Math.abs(where(duck)[0] - x) < 2);
  for (const duck of beside) expect(Math.abs(where(duck)[1] - y)).toBeGreaterThan(0.5);
});

it('flaps away from a click, and quacks', () => {
  const them = new RiverDucks();
  const ducks = play(them, 10).at(-1)!.added!;
  const [x, y] = meanOf(flockIn(ducks));
  them.poke(placeAt(x, y));
  const [first, ...rest] = play(them, 3, {}, 10);
  expect(first!.cues).toEqual([expect.objectContaining({ kind: 'quacks', asked: true })]);
  expect(rest.some(({ fastest = 0 }) => fastest > 1.5)).toBe(true);
});

it('keeps them by the bank at night and while the river is wild', () => {
  for (const more of [{ sunAltitude: -20 }, { current: () => 2 }]) {
    const frames = play(new RiverDucks(), 60, more).slice(20);
    const [first, last] = [frames[0]!.added!, frames.at(-1)!.added!];
    for (const duck of last) expect(22 - Math.abs(where(duck)[1])).toBeLessThan(7);
    const [a, b] = [meanOf(flockIn(first)), meanOf(flockIn(last))];
    expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(1);
  }
});

it('goes round the other way while the tide takes the river up', () => {
  const flock = { at: 10, speed: 0, file: 0, far: [0, 50, 60, 110, 120], drifts: [0, 50] as const };
  go(flock, 0.5, false, 1);
  expect(flock.speed).toBeGreaterThan(0);
  for (let i = 0; i < 20; i++) go(flock, -0.5, false, 1);
  expect(flock.speed).toBeLessThan(0);
  // The end of the round is where it begins.
  const round = [[0, 0], [50, 0], [50, 10], [0, 10], [0, 0]].map(([x, y]) => ({ x: x!, y: y! })); // prettier-ignore
  expect(placeOn(round, flock.far, 125).x).toBeCloseTo(5);
  expect(placeOn(round, flock.far, -5)).toMatchObject({ x: 0, y: 5 });
});

it("has none from afar, nor in a procession's way", () => {
  expect(play(new RiverDucks(), 3, { wide: 2.1 }).at(-1)!.added).toBeUndefined();
  const [lng, lat] = placeAt(0, 0);
  const agents = [{ kind: 'boat', event: true, lng, lat, flap: 0 }] as unknown as VisibleAgent[];
  expect(play(new RiverDucks(), 3, { agents }).at(-1)!.added).toBeUndefined();
});

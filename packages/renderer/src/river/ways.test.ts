import { expect, it } from 'vitest';
import type { LifeTile } from '../life/simulate';
import { EXTENT } from '../raster/tile-space';
import { riverOn } from '../wildlife/fishing-testing';
import { metersTo, placeAt } from '../wildlife/frog-testing';
import { Shore } from '../wildlife/shore';
import { POSTS, Ways, WAYS } from './ways';

const waysOn = (...[options]: Parameters<typeof riverOn>) => {
  const { tile, at } = riverOn(options);
  const shore = new Shore();
  shore.update([tile]);
  const ways = new Ways(() => 0.5);
  ways.update([tile]);
  ways.lay(shore);
  return { ways, shore, tile, at };
};

for (const degrees of [0, 65, 200])
  it(`goes down a river that flows ${degrees}°, in even steps, with its banks beside it`, () => {
    const { ways } = waysOn({ degrees, wide: 44 });
    expect(ways.ways).toHaveLength(1);
    const { steps } = ways.ways[0]!;
    expect(steps.length).toBeGreaterThan(30);
    const turn = (degrees * Math.PI) / 180;
    steps.forEach((step, i) => {
      expect(step.east).toBeCloseTo(Math.cos(turn), 1);
      expect(step.south).toBeCloseTo(-Math.sin(turn), 1);
      expect(step.share).toBe(0.5);
      expect(Math.abs(step.left - 22)).toBeLessThan(1.5);
      expect(Math.abs(step.right - 22)).toBeLessThan(1.5);
      // The tile's edge cuts the first and the last short.
      if (i > 1 && i < steps.length - 1)
        expect(step.along - steps[i - 1]!.along).toBeCloseTo(WAYS.step, 0);
    });
  });

it('has no streaks on a brook', () => {
  expect(waysOn({ wide: 4 }).ways.ways).toEqual([]);
});

it('holds what is on the river, up to its banks', () => {
  const { ways } = waysOn({ wide: 44 });
  expect([0, 21, -21, 30, -30].map((south) => ways.holds(placeAt(3, south)))).toEqual([true, true, true, false, false]); // prettier-ignore
  expect(waysOn({ wide: 4 }).ways.holds(placeAt(0, 0))).toBe(false);
});

it('stands posts under a bridge, evenly and clear of the banks', () => {
  const { ways } = waysOn({ wide: 44, bridges: [20] });
  const posts = ways.posts.map(({ at }) => metersTo(at));
  expect(posts).toHaveLength(Math.round(44 / POSTS.apart) - 1);
  for (const [east, south] of posts) {
    expect(east).toBeCloseTo(20, 0);
    expect(Math.abs(south)).toBeLessThan(22 - 6);
  }
});

it('takes two roads side by side for one bridge, and puts none in narrow water', () => {
  expect(waysOn({ wide: 44, bridges: [20, 27] }).ways.posts).toHaveLength(3);
  expect(waysOn({ wide: 44, bridges: [20, 60] }).ways.posts).toHaveLength(6);
  expect(waysOn({ wide: 8, bridges: [20] }).ways.posts).toEqual([]);
});

it('keeps the curls of a post that was there already as other tiles come', () => {
  const { ways, shore, tile } = waysOn({ wide: 44, bridges: [20] });
  ways.posts[0]!.went = 123;
  // The river falls a little.
  ways.update([tile], -0.01);
  ways.lay(shore);
  expect(ways.posts[0]!.went).toBe(123);
});

it('goes on over the edge of a tile, where both have the river, as one', () => {
  const { tile } = riverOn({ wide: 44, bridges: [20] });
  /** The same shapes, as the tile so many to the east has them. */
  const next = (by: number): LifeTile => {
    const { coords, areas = [] } = tile.life;
    const moved = (x: number) => x - by * EXTENT;
    const life = {
      ...tile.life,
      coords: coords.map((at, i) => (i % 2 ? at : moved(at))),
      areas: areas.map((area) => ({
        ...area,
        rings: area.rings.map((ring) => ring.map(({ x, y }) => ({ x: moved(x), y }))),
      })),
      banks: undefined,
    } as unknown as LifeTile['life'];
    return { key: `${by}`, tile: { ...tile.tile, x: tile.tile.x + by }, life };
  };
  for (const tiles of [
    [tile, next(1), next(-1)],
    [next(1), tile, next(-1)],
  ]) {
    const shore = new Shore();
    const ways = new Ways(() => 0.5);
    // One after the other, as they come.
    tiles.forEach((_, i) => {
      const some = tiles.slice(0, i + 1);
      shore.update(some);
      ways.update(some);
      while (!ways.lay(shore, 0));
    });
    const all = ways.ways
      .map(({ seed, start, steps }) => ({
        seed,
        from: metersTo(steps[0]!.at)[0],
        to: metersTo(steps.at(-1)!.at)[0],
        begins: start + steps[0]!.along,
        ends: start + steps.at(-1)!.along,
      }))
      .sort((a, b) => a.from - b.from);
    expect(all.length).toBeGreaterThan(1);
    // Its very ends are right on the bank.
    expect(all[0]!.from).toBeLessThan(-240);
    expect(all.at(-1)!.to).toBeGreaterThan(240);
    for (let i = 1; i < all.length; i++) {
      expect(all[i]!.from).toBeCloseTo(all[i - 1]!.to, 1);
      expect(all[i]!.begins).toBeCloseTo(all[i - 1]!.ends, 0);
      expect(all[i]!.seed).toBe(all[0]!.seed);
    }
    // Nor does the bridge stand there twice.
    expect(ways.posts).toHaveLength(3);
  }
});

it('knows each bridge from bank to bank, the same one whichever tiles have come', () => {
  const { ways } = waysOn({ wide: 44, bridges: [20] });
  expect(ways.bridges).toHaveLength(1);
  const { at, east, south, from, to, posts, seed } = ways.bridges[0]!;
  expect(metersTo(at)[0]).toBeCloseTo(20, 0);
  expect([east, south]).toEqual([expect.closeTo(1, 1), expect.closeTo(0, 1)]);
  expect(Math.abs(to - from)).toBeGreaterThan(41);
  expect(Math.abs(to - from)).toBeLessThan(47);
  expect(posts).toBe(ways.posts.length);
  expect(
    waysOn({ wide: 44, bridges: [20, 90] }).ways.bridges.map((bridge) => bridge.seed),
  ).toContain(seed);
  // Too narrow for posts, so nothing can pile up.
  expect(waysOn({ wide: 8, bridges: [20] }).ways.bridges).toEqual([]);
});

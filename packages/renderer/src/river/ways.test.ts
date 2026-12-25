import { expect, it } from 'vitest';
import { riverOn } from '../wildlife/fishing-testing';
import { metersTo } from '../wildlife/frog-testing';
import { Shore } from '../wildlife/shore';
import { POSTS, Ways, WAYS } from './ways';

const waysOn = (...[options]: Parameters<typeof riverOn>) => {
  const { tile, at } = riverOn(options);
  const shore = new Shore();
  shore.update([tile]);
  const ways = new Ways(() => 0.5);
  ways.update([tile], shore);
  return { ways, shore, tile, at };
};

for (const degrees of [0, 65, 200])
  it(`goes down a river that flows ${degrees}°, in even steps, with its banks beside it`, () => {
    const { ways } = waysOn({ degrees, wide: 44 });
    expect(ways.ways).toHaveLength(1);
    const { steps } = ways.ways[0]!;
    expect(steps.length).toBeGreaterThan(50);
    const turn = (degrees * Math.PI) / 180;
    steps.forEach((step, i) => {
      expect(step.east).toBeCloseTo(Math.cos(turn), 1);
      expect(step.south).toBeCloseTo(-Math.sin(turn), 1);
      expect(step.share).toBe(0.5);
      expect(Math.abs(step.left - 22)).toBeLessThan(1.5);
      expect(Math.abs(step.right - 22)).toBeLessThan(1.5);
      if (i) expect(step.along - steps[i - 1]!.along).toBeCloseTo(WAYS.step, 0);
    });
  });

it('has no streaks on a brook', () => {
  expect(waysOn({ wide: 4 }).ways.ways).toEqual([]);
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
  ways.update([tile], shore);
  expect(ways.posts[0]!.went).toBe(123);
});

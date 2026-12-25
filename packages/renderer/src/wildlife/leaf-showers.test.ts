import { expect, it } from 'vitest';
import { LeafShowers, SHOWERS } from './leaf-showers';
import { grown, KAPOK, MANGO, played, viewOf, yearOf } from './orchard-testing';

const [PALM, BAMBOO] = [1, 4];
const grove = grown([-20, 0, 4, MANGO], [-12, 6, 4, MANGO], [-14, -9, 5, MANGO]);
const season = { year: yearOf({ sheds: 1 }) };
const blown = viewOf(grove, 0.9, season);

it('takes the old leaves off in one cloud that crosses the street with the wind', () => {
  const { frames, cues } = played(new LeafShowers(), blown, 30);
  const clouds = frames.map((wild) => wild.marks.filter(({ layer }) => layer === 'over'));
  const most = Math.max(...clouds.map(({ length }) => length));
  expect(most).toBeGreaterThan(60);
  expect(most).toBeLessThanOrEqual(SHOWERS.leaves + 5);
  // One gust over the trees is heard once.
  expect(cues.map(({ kind }) => kind)).toEqual(['shower']);
  const middle = (marks: { x: number }[]) => marks.reduce((sum, { x }) => sum + x, 0) / marks.length; // prettier-ignore
  const first = clouds.findIndex(({ length }) => length > 10);
  expect(middle(clouds[first + 120]!) - middle(clouds[first]!)).toBeGreaterThan(12);
  // They have come down, lie there for a while and are gone.
  const lain = frames.map((wild) => wild.marks.filter(({ layer }) => layer !== 'over').length);
  expect(Math.max(...lain)).toBeGreaterThan(20);
});

it('moves no leaf by more than the wind could', () => {
  const { frames } = played(new LeafShowers(), blown, 16);
  const paths = frames.map(({ touches = [] }) => touches);
  const at = paths.findIndex((touches) => touches.length);
  let one: readonly { x: number; y: number }[] | undefined;
  for (const wild of frames.slice(at)) {
    const now = wild.marks;
    // Every one of them has been close to where one of them was a frame ago, or in a crown.
    if (one?.length)
      for (const { x, y } of now) {
        const near = Math.min(...one.map((was) => Math.hypot(x - was.x, y - was.y)));
        const crown = Math.min(Math.hypot(x + 20, y), Math.hypot(x + 12, y - 6), Math.hypot(x + 14, y + 9)); // prettier-ignore
        expect(Math.min(near, crown < 6 ? 0 : 9)).toBeLessThan((2 * SHOWERS.fastest) / 20);
      }
    one = now;
  }
});

it('happens only in its season, in a hard dry wind, and to trees that have leaves to lose', () => {
  const none = (scene: Parameters<typeof played>[1]) =>
    expect(played(new LeafShowers(), scene, 14).frames.every(({ touches }) => !touches)).toBe(true);
  none(viewOf(grove, 0.9));
  none(viewOf(grove, 0.3, season));
  none(viewOf(grove, 0.9, { ...season, rain: 0.5, wet: 0.9 }));
  none(viewOf(grove, 0.9, { ...season, wide: 3 }));
  none(viewOf(grown([-20, 0, 4, PALM], [-12, 6, 4, BAMBOO]), 0.9, season));
  const bare = yearOf({ sheds: 1 }, { leaves: 0, lately: 0, before: 0 });
  none(viewOf(grown([0, 0, 14, KAPOK]), 0.9, { year: bare }));
});

it('waits for the next swell of the wind', () => {
  const them = new LeafShowers();
  const lull = viewOf(grove, 0.7, season);
  expect(played(them, lull, 15).frames.every(({ touches }) => !touches)).toBe(true);
  expect(played(them, blown, 1, 15).last.touches).toBeTruthy();
});

it('ends a shower when nobody has looked for a while', () => {
  const them = new LeafShowers();
  expect(played(them, blown, 14).last.touches).toBeTruthy();
  expect(them.update({ ...blown, clock: 60 }).touches).toBeUndefined();
});

it('asks for faster frames only until the last leaf lies still, and for nothing once out of view', () => {
  const { frames } = played(new LeafShowers(), blown, 60);
  const lying = frames.filter(({ marks, fastest }) => marks.length && !fastest);
  expect(lying.length).toBeGreaterThan(20);
  for (const { marks } of lying) expect(marks.every(({ layer }) => layer !== 'over')).toBe(true);
  const them = new LeafShowers();
  expect(played(them, blown, 12).last.touches).toBeTruthy();
  const gone = played(them, { ...blown, bounds: viewOf(grove, 0.9, { middle: [900, 0] }).bounds }, 1, 12); // prettier-ignore
  expect(gone.last).toMatchObject({ marks: [] });
  expect(gone.last.fastest).toBeUndefined();
});

import { expect, it } from 'vitest';
import { FLUFF, KapokFluff } from './fluff';
import { ACACIA, grown, KAPOK, played, viewOf, yearOf } from './orchard-testing';

const open = { year: yearOf({}, { flowers: 1, leaves: 0, lately: 0, before: 0 }) };
const kapok = grown([-30, 0, 14, KAPOK]);

it('sails off an old kapok whose pods are open, downwind over the blocks beside it', () => {
  const { last } = played(new KapokFluff(), viewOf(kapok, 0.6, open), 5);
  const tufts = last.marks;
  expect(tufts.length).toBeGreaterThan(20);
  expect(tufts.length).toBeLessThanOrEqual(FLUFF.most);
  expect(tufts.filter(({ x }) => x > -14).length).toBeGreaterThan(tufts.length / 2);
  expect(tufts.filter(({ x }) => x < -50)).toEqual([]);
  expect(last.seen).toEqual(['fluff']);
});

it('moves every tuft on by a little from frame to frame', () => {
  const { frames } = played(new KapokFluff(), viewOf(kapok, 1, open), 6);
  for (const [i, wild] of frames.entries()) {
    const was = i ? frames[i - 1]!.marks : [];
    if (!was.length) continue;
    for (const { x, y } of wild.marks) {
      if (Math.hypot(x + 30, y) < 15) continue;
      const step = Math.min(...was.map((one) => Math.hypot(one.x - x, one.y - y)));
      expect(step).toBeLessThan((1.5 * FLUFF.fastest) / 20);
    }
  }
});

it('lets none go in other months, from other trees, in the rain or seen from afar', () => {
  const none = (scene: Parameters<typeof played>[1]) =>
    expect(played(new KapokFluff(), scene, 5).frames.every(({ touches }) => !touches)).toBe(true);
  none(viewOf(kapok, 0.6));
  none(viewOf(grown([-30, 0, 14, ACACIA]), 0.6, open));
  none(viewOf(kapok, 0.6, { ...open, rain: 0.6, wet: 1 }));
  none(viewOf(kapok, 0.6, { ...open, wide: 4 }));
  expect(new KapokFluff().update(viewOf(kapok, 0.6, { ...open, trees: undefined }))).toEqual({});
});

it('is beaten down soon after rain begins', () => {
  const them = new KapokFluff();
  const scene = viewOf(kapok, 0.6, open);
  expect(played(them, scene, 3).last.marks.length).toBeGreaterThan(20);
  expect(played(them, { ...scene, rain: 0.5 }, 4, 3).last.touches).toBeUndefined();
});

it('lets no kapok whose fluff never comes into the view take the place of one that stands in it', () => {
  // The wind blows to the east, so the first one's sails away from here.
  const lee = [175, 0, 14, KAPOK] as const;
  const alone = played(new KapokFluff(), viewOf(grown(lee), 0.6, open), 5).last;
  expect(alone.touches).toBeUndefined();
  expect(alone.fastest).toBeUndefined();
  const both = played(new KapokFluff(), viewOf(grown(lee, [-30, 0, 14, KAPOK]), 0.6, open), 5);
  const inView = both.last.marks.filter(({ x }) => Math.abs(x) < 60);
  expect(inView.length).toBeGreaterThan(20);
});

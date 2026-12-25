import { expect, it } from 'vitest';
import type { VisibleAgent } from '../life/simulate';
import { placeAt } from './frog-testing';
import { ACACIA, grown, KAPOK, MANGO, played, viewOf, yearOf } from './orchard-testing';
import { TREE_TALK, TreeTalk } from './tree-talk';

const someone = (x: number, y: number): VisibleAgent => {
  const [lng, lat] = placeAt(x, y);
  return { kind: 'person', lng, lat, drawSeed: 1, inspectionId: 1 } as VisibleAgent;
};
const flowers = { flowers: 1, leaves: 1, turning: 0, lately: 1, before: 1 };
const noon = { sunAltitude: 60, wide: 0.5 };
const moodsOf = (scene: Parameters<typeof played>[1]) => {
  const { frames, cues } = played(new TreeTalk(), scene, 40);
  const moods = frames.flatMap(({ changed }) => [...(changed?.values() ?? [])].map(({ emoji }) => emoji!.mood)); // prettier-ignore
  return { moods: [...new Set(moods)], cues };
};

it('has whoever passes a tree in flower say so, and bees in it up close', () => {
  const year = yearOf({ kinds: [flowers, flowers, flowers] });
  const agents = [someone(6, 0)];
  const mango = grown([0, 0, 4, MANGO]);
  const near = moodsOf(viewOf(mango, 0.2, { ...noon, year, agents }));
  expect(near.moods).toEqual(['blossom']);
  expect(near.cues.length).toBeGreaterThan(3);
  expect(near.cues.every(({ kind }) => kind === 'bees')).toBe(true);
  // From farther up they are not heard, and at night there are none.
  expect(moodsOf(viewOf(mango, 0.2, { ...noon, wide: 1.2, year, agents })).cues).toEqual([]);
  expect(moodsOf(viewOf(mango, 0.2, { ...noon, sunAltitude: -20, year, agents })).cues).toEqual([]);
  // Fluff is no flower.
  expect(moodsOf(viewOf(grown([0, 0, 14, KAPOK]), 0.2, { ...noon, year, agents })).cues).toEqual(
    [],
  );
});

it('has whoever is in the shade of an old giant enjoy it while the sun is high', () => {
  const giant = grown([0, 0, 14, ACACIA]);
  const agents = [someone(6, 0)];
  expect(moodsOf(viewOf(giant, 0.2, { ...noon, agents })).moods).toEqual(['shady']);
  expect(moodsOf(viewOf(giant, 0.2, { ...noon, sunAltitude: 10, agents })).moods).toEqual([]);
  expect(moodsOf(viewOf(giant, 0.2, { ...noon, agents: [someone(17, 0)] })).moods).toEqual([]);
  expect(moodsOf(viewOf(giant, 0.2, { ...noon, wide: TREE_TALK.far + 0.1, agents })).moods).toEqual([]); // prettier-ignore
  // Any other tree as wide will do, but not a common one.
  const [wide, common] = [grown([0, 0, 8, 0]), grown([0, 0, 4, 0])];
  expect(moodsOf(viewOf(wide, 0.2, { ...noon, agents: [someone(3, 0)] })).moods).toEqual(['shady']);
  expect(moodsOf(viewOf(common, 0.2, { ...noon, agents: [someone(3, 0)] })).moods).toEqual([]);
});

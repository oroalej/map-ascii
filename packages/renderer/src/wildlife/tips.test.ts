import { expect, it } from 'vitest';
import { marksAt } from '../touch/testing';
import { metersTo } from './frog-testing';
import { sceneOf, STRAIGHT } from './hyacinth-testing';
import { grown, orchard, yearOf } from './orchard-testing';
import type { WildScene } from './scene';
import { Tips, TIPS } from './tips';

const trees = grown(
  ...Array.from({ length: 8 }, (_, i) => [-35 + 10 * i, -17, 5, 0] as const),
  [0, -40, 5, 0],
);
const scene = (runs: number, more: Partial<WildScene> = {}): WildScene => ({
  ...sceneOf(STRAIGHT, { size: [100, 80], trees: [trees], species: orchard, year: yearOf() }),
  ...{ current: () => runs, wide: 0.4, tall: 0.66, ...more },
});
/** The characters of all tips, m east and south, around each. */
const marksOf = (them: Tips, at: WildScene) => {
  const { touches = [] } = them.update(at);
  return touches.map((touch) => {
    const marks: { glyph: string; x: number; y: number }[] = [];
    marksAt([touch], 0, {
      ...{ wide: 0.4, tall: 0.66, bird: () => {} },
      mark: (glyph, x, y) => marks.push({ glyph, x, y }),
    });
    return { at: metersTo(touch.at), marks };
  });
};

it('hangs tips in the river from the trees whose crowns reach over it, and from no others', () => {
  const tips = marksOf(new Tips(), scene(0.5));
  expect(tips.length).toBeGreaterThan(3);
  for (const { at } of tips) {
    expect(Math.abs(at[1])).toBeLessThan(15);
    expect(at[1]).toBeLessThan(-9);
  }
  expect(new Tips().update(scene(0.5, { wide: TIPS.far + 0.1 })).touches).toBeUndefined();
});

it('opens a V down the river, up it when the tide has turned, and none on still water', () => {
  const reach = (runs: number) => {
    const all = marksOf(new Tips(), scene(runs)).flatMap(({ marks }) => marks.map(({ x }) => x));
    return [Math.min(...all), Math.max(...all)] as const;
  };
  const [back, ahead] = reach(0.5);
  expect(ahead).toBeGreaterThan(3 * -back);
  const [up, down] = reach(-0.5);
  expect(-up).toBeGreaterThan(3 * down);
  expect(reach(0.02)[1]).toBeLessThan(ahead / 2);
});

it('goes on beating at its own pace after a long while, however the current changes', () => {
  const them = new Tips();
  const at = (clock: number, runs: number) => ({ ...scene(runs), clock, time: clock });
  const drawn = (now: WildScene) => marksOf(them, now).map(({ marks }) => marks);
  for (let i = 0; i < 200; i++) them.update(at(i * 4, 0.5));
  const rounded = (marks: { glyph: string; x: number; y: number }[]) =>
    marks.map(({ glyph, x, y }) => `${glyph}${Math.round(x)},${Math.round(y)}`).join(' ');
  let changed = 0;
  // Slowly stronger: from one frame to the next most of it stays as it is.
  let last = drawn(at(800, 0.5));
  for (let i = 1; i <= 40; i++) {
    const now = drawn(at(800 + i / 20, 0.5 + i / 800));
    const same = now.filter((marks, k) => rounded(marks) === rounded(last[k]!));
    if (same.length < now.length / 2) changed++;
    last = now;
  }
  expect(changed).toBeLessThan(20);
});

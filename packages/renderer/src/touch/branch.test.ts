import { expect, it } from 'vitest';
import type { VisibleAgent } from '../life/simulate';
import { Breaking } from './branch';
import { marksAt } from './testing';

const M = 1 / 111_320;
const wind = { from: 270, dir: [1, 0], strength: 1.6 } as const;
/** A branch that comes down east of its tree. */
const branch = (fallen: number, seed = 7): VisibleAgent => ({
  ...{ kind: 'vehicle', prop: 'branch', lng: 8 * M, lat: 0, flap: 0 },
  branch: { length: 4, width: 2, seed, fallen, withered: 0, tree: [0, 0], crown: 4 },
});
const scene = { zoom: 20, wind };

it('shakes the tree once as its branch breaks off, and lets leaves fly on that side', () => {
  const breaking = new Breaking();
  const touches = breaking.touches([branch(0.05)], scene);
  expect(touches.map(({ at }) => at)).toEqual([
    [0, 0],
    [0, 0],
  ]);
  expect(Math.abs(touches[0]!.shake!(0))).toBe(1);
  const flying = marksAt(touches, 0.6);
  expect(flying.length).toBeGreaterThan(5);
  expect(flying.reduce((sum, { across }) => sum + across, 0) / flying.length).toBeGreaterThan(1);
  // It has done so; another one's tree has its own turn.
  expect(breaking.touches([branch(0.4)], scene)).toEqual([]);
  breaking.touches([branch(0.4)], scene);
  expect(breaking.touches([branch(0.4), branch(0.1, 8)], scene)).toHaveLength(2);
  // Once those are down, the first may lose another.
  breaking.touches([branch(1), branch(1, 8)], scene);
  expect(breaking.touches([branch(0.1)], scene)).toHaveLength(2);
});

it('has leaves fly up once as the branch hits the street', () => {
  const breaking = new Breaking();
  breaking.touches([branch(0.9)], scene);
  const [burst, ...more] = breaking.touches([branch(1)], scene);
  expect(more).toEqual([]);
  expect(burst!.at).toEqual([8 * M, 0]);
  expect(marksAt([burst!], 0.6).length).toBeGreaterThan(3);
  expect(breaking.touches([branch(1)], scene)).toEqual([]);
});

it('leaves a tree alone whose branch is down already', () => {
  const person: VisibleAgent = { kind: 'person', lng: 0, lat: 0, flap: 0 };
  expect(new Breaking().touches([branch(1), person], scene)).toEqual([]);
});

it('has birds fly off one that the visitor shook loose', () => {
  const birds = (shaken?: true) => {
    const agent = branch(0.05);
    const touches = new Breaking().touches(
      [{ ...agent, branch: { ...agent.branch!, ...(shaken && { shaken }) } }],
      scene,
    );
    return marksAt(touches, 0.8).filter(({ glyph }) => glyph === 'v').length;
  };
  expect(birds()).toBe(0);
  expect(birds(true)).toBeGreaterThan(1);
});

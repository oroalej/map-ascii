import { expect, it } from 'vitest';
import { LifeLine } from '../life/geometry';
import { placeAt, tileOn } from './frog-testing';
import { Rivers } from './river';

/** A river that comes from the east and turns south, and a canal. */
const tile = tileOn({
  lines: [
    { kind: LifeLine.roadMid, points: [[0, 5], [90, 5]] }, // prettier-ignore
    { kind: LifeLine.river, points: [[100, 0], [0, 0], [0, 100]] }, // prettier-ignore
    { kind: LifeLine.canal, points: [[-60, -50], [-60, 50]] }, // prettier-ignore
  ],
});
const rivers = new Rivers();
rivers.update([tile]);

it('flows the way its line runs, whichever side of it one is on', () => {
  for (const [south, aside] of [
    [-20, 20],
    [20, -20],
  ] as const) {
    // prettier-ignore
    const flow = rivers.flowAt(placeAt(60, south), 50)!;
    expect(flow.east).toBeCloseTo(-1, 2);
    expect(flow.south).toBeCloseTo(0, 2);
    // Going west, north is on the right.
    expect(flow.aside).toBeCloseTo(aside, 0);
  }
  const bend = rivers.flowAt(placeAt(-15, 60), 50)!;
  expect([bend.east, bend.south].map(Math.round)).toEqual([0, 1]);
  expect(bend.aside).toBeCloseTo(15, 0);
});

it('has no flow away from a river, in a canal, or where no tile is loaded', () => {
  expect(rivers.flowAt(placeAt(60, 70), 50)).toBeUndefined();
  expect(rivers.flowAt(placeAt(-60, 0), 40)).toBeUndefined();
  const other = new Rivers();
  expect(other.flowAt(placeAt(60, 0), 50)).toBeUndefined();
});

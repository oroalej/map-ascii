import type { RebuiltStreet } from '@atlas/shared';
import { expect, it, vi } from 'vitest';
import { lngLatToTile } from '../../raster/tile-space';
import { HERE, placeAt } from '../../wildlife/frog-testing';
import type { LifeGeometry } from '../geometry';
import { hashString } from '../random';
import { Closures } from './closures';
import { Rebuilding, worksDay } from './index';
import { blocksOf, lengthOf, REBUILD, worksOn } from './plan';

const STREET: RebuiltStreet = {
  ...{ id: 'osm:way/1', name: 'Long Avenue', wide: 12, days: [100, 200], every: 24 },
  line: [placeAt(0, 0), placeAt(400, 0)],
  mouths: [[20, 1, 3], [100, -1, 3], [130, 1, 3], [250, 1, 3], [390, -1, 3]],
  room: [Array<number>(17).fill(3.6), Array<number>(17).fill(3.6)],
}; // prettier-ignore
const blocks = blocksOf(STREET, lengthOf(STREET));

it('goes from junction to junction, and leaves out blocks too short to work on', () => {
  expect(blocks.map(({ from, to }) => [from, Math.round(to)])).toEqual([[0, 100], [100, 250], [250, 400]]); // prettier-ignore
});

it('moves on day by day, one block after the other, until all is done', () => {
  expect(worksOn(STREET, blocks, 99)).toBeUndefined();
  let before = { done: 0, front: 0, from: 0 };
  for (let day = 100; day < 200; day++) {
    const { done, front, block } = worksOn(STREET, blocks, day)!;
    expect(block!.from).toBeGreaterThanOrEqual(before.from);
    expect(done).toBeGreaterThanOrEqual(before.done);
    if (block!.from === before.from) expect(front).toBeGreaterThan(before.front);
    // Nothing is finished past the block that they are at, and all before it is.
    expect(done).toBeGreaterThanOrEqual(block!.from);
    expect(front - done).toBeLessThanOrEqual(REBUILD.window);
    before = { done, front, from: block!.from };
  }
  expect(worksOn(STREET, blocks, 200)!.done).toBeCloseTo(400, 0);
  expect(worksOn(STREET, blocks, 200)!.block).toBeUndefined();
});

it('closes the outer lanes of one block at a time, and says so only as that changes', () => {
  const close = vi.fn();
  const works = new Rebuilding([STREET], close);
  works.step(undefined, 0);
  works.step(90, 1);
  expect(close).not.toHaveBeenCalled();
  for (const [day, clock] of [[100, 2], [100, 3], [101, 4], [101, 5]] as const) works.step(day, clock); // prettier-ignore
  expect(close).toHaveBeenCalledTimes(1);
  expect(close.mock.lastCall![0]).toMatchObject([{ id: 'osm:way/1', from: 0, to: 100, wide: 6 }]);
  // The days fly by, some for more than one frame.
  for (const [day, clock] of [[120, 6], [140, 6.02], [140, 6.04], [150, 6.06], [150, 6.4]] as const) works.step(day, clock); // prettier-ignore
  expect(close).toHaveBeenCalledTimes(1);
  works.step(150, 6.6);
  expect(close.mock.lastCall![0]).toMatchObject([{ from: 100, to: 250 }]);
  works.step(300, 7);
  works.step(300, 8);
  expect(close.mock.lastCall![0]).toEqual([]);
  expect(worksDay({ today: 100, ahead: 30 })).toBe(130);
  expect(worksDay({})).toBeUndefined();
});

it('makes only the pieces of that block narrower, and as wide as before once they move on', () => {
  const world = lngLatToTile({ z: 0, x: 0, y: 0 }, 180, 0).x;
  const { x, y } = lngLatToTile({ z: 0, x: 0, y: 0 }, HERE[0], HERE[1]);
  const tile = { z: 14, x: Math.floor((x / world) * 2 ** 14), y: Math.floor((y / world) * 2 ** 14) }; // prettier-ignore
  const put = (along: number) => {
    const at = lngLatToTile(tile, ...placeAt(along, 0));
    return [at.x, at.y];
  };
  const own = hashString(STREET.id);
  const geo = {
    lineIds: [own, own, hashString('osm:way/2')],
    starts: [0, 2, 4, 6],
    coords: [0, 100, 100, 250, 0, 100].flatMap(put),
    widths: [12, 12, 8],
  } as unknown as LifeGeometry;
  const { id, line } = STREET;
  const [first, second] = blocks.map((block) => new Closures([{ id, line, ...block, wide: 6 }]));
  expect(first!.fit(tile, geo)).toBe(true);
  expect(first!.fit(tile, geo)).toBe(false);
  expect(geo.widths).toEqual([6, 12, 8]);
  expect(second!.fit(tile, geo)).toBe(true);
  expect(geo.widths).toEqual([12, 6, 8]);
  // One that nobody asked about it, as its tile was out of view, still knows how wide it was.
  expect(new Closures([]).fit(tile, geo)).toBe(true);
  expect(geo.widths).toEqual([12, 12, 8]);
});

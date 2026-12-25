import { expect, it, vi } from 'vitest';
import { LifeBuilder } from '../life/geometry';
import { lngLatToTile } from '../raster/tile-space';
import { metersTo, placeAt } from './frog-testing';
import { grown, KAPOK, MANGO, played, viewOf, yearOf } from './orchard-testing';
import { RoofSweeps, SWEEPS } from './roof-sweeps';

/** A house of 8 by 8 m under its tree: the wind goes out over its wall at x = 0. */
const tree = grown([-4, 0, 4, MANGO]);
const { tile } = tree;
const boxOf = (west: number, north: number, size: number) =>
  [[west, north], [west + size, north], [west + size, north + size], [west, north + size]].map(([x, y]) => lngLatToTile(tile, ...placeAt(x!, y!))); // prettier-ignore
const town = (...boxes: ReturnType<typeof boxOf>[]) => {
  const builder = new LifeBuilder();
  for (const ring of boxes) builder.area('blocked', [ring]);
  return [{ key: 'here', tile, life: builder.finish() }];
};
const house = boxOf(-8, -4, 8);
const home = lngLatToTile(tile, ...placeAt(-4, 0));
/** Anew each time: what stands in a tile is worked out once. */
const trees = () => [{ ...tree, mesh: { ...tree.mesh, homes: Float32Array.from([1, home.x, home.y, 5]) } }]; // prettier-ignore
/** The dry months, with half of its leaves gone. */
const shed = yearOf({ dry: 1 });
const year = { ...shed, kinds: [{ ...shed.kinds[0]!, leaves: 0.4 }, ...shed.kinds.slice(1)] };
const blown = (more: Parameters<typeof viewOf>[2] = {}, strength = 0.9) => ({
  ...viewOf(tree, strength, { year, ...more }),
  ...{ trees: trees(), tiles: town(house), lay: [1, 0] as const, ...more },
});

it('takes leaves off a roof over the edge that the wind goes out over, and lifts what lies there', () => {
  const lift = vi.fn<(at: readonly [number, number], reach: number) => void>();
  const { frames, cues } = played(new RoofSweeps(lift), blown(), 12);
  expect(cues[0]).toMatchObject({ kind: 'rustle' });
  const [at] = lift.mock.calls[0]!;
  const [x, y] = metersTo(at);
  expect(x).toBeCloseTo(0, 0);
  expect(Math.abs(y)).toBeLessThan(4);
  const flying = frames.filter(({ marks }) => marks.length);
  const most = Math.max(...flying.map(({ marks }) => marks.length));
  expect(most).toBeGreaterThan(8);
  expect(most).toBeLessThanOrEqual(SWEEPS.leaves[1] + 1);
  const mean = (marks: readonly { x: number }[]) =>
    marks.reduce((sum, { x }) => sum + x, 0) / marks.length;
  // They come down in the yard before it.
  expect(mean(flying.at(-1)!.marks)).toBeGreaterThan(mean(flying[8]!.marks) + 1);
});

it('is only in a hard dry wind, in the season, where a home has a tree over it and room beside it', () => {
  const none = (scene: ReturnType<typeof blown>) =>
    expect(played(new RoofSweeps(), scene, 10).frames.every(({ touches }) => !touches)).toBe(true);
  none(blown({}, 0.3));
  none(blown({ rain: 0.4, wet: 0.8 }));
  none(blown({ year: yearOf() }));
  none(blown({ wide: 3 }));
  // Where the drawings show no fallen leaves, none lie on roofs.
  none(blown({ lay: undefined }));
  none(blown({ tiles: town(house, boxOf(0.5, -4, 8)) }));
  none(blown({ tiles: town() }));
  none({ ...blown(), trees: [{ ...trees()[0]!, mesh: { ...trees()[0]!.mesh, trees: grown([60, 0, 4, KAPOK]).mesh.trees! } }] }); // prettier-ignore
});

it('comes at once with the visitor’s own gust, once a gust', () => {
  const them = new RoofSweeps();
  const front = { lngLat: placeAt(-1, 0), radiusM: 40, dir: [1, 0], roll: 3 } as unknown as NonNullable<ReturnType<typeof blown>['front']>; // prettier-ignore
  const { cues } = played(them, { ...blown({}, 0.1), front }, 20);
  expect(cues).toHaveLength(1);
});

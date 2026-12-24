/** A made-up river for the tests of those who fish on it: straight, through the middle of `HERE`. */
import { LifeLine } from '../life/geometry';
import type { LifeTile } from '../life/simulate';
import { lngLatToTile } from '../raster/tile-space';
import { placeAt, tileOn, type Land } from './frog-testing';

type Ground = readonly [east: number, south: number];
/** Where so many meters down the river and to the right of its middle are, if it flows that way. */
const along =
  (degrees: number) =>
  (down: number, right: number): Ground => {
    const turn = (degrees * Math.PI) / 180;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    return [down * cos + right * sin, -down * sin + right * cos];
  };

/**
 * A river that flows `degrees` from the east round to the north, so wide, m, with roads that go over
 * it so far down from the middle; as a tile, and as what is on screen of it.
 */
export function riverOn({
  degrees = 0,
  wide = 44,
  bridges = [],
}: { degrees?: number; wide?: number; bridges?: readonly number[] } = {}): {
  tile: LifeTile;
  land: Land;
  at: (down: number, right: number) => Ground;
} {
  const at = along(degrees);
  const [half, long] = [wide / 2, 260];
  const tile = tileOn({
    lines: [
      { kind: LifeLine.river, points: [at(-long, 0), at(long, 0)] },
      ...bridges.map((down) => ({
        kind: LifeLine.roadMinor,
        points: [at(down, -60), at(down, 60)],
      })),
    ],
  });
  const ring = [at(-long, -half), at(long, -half), at(long, half), at(-long, half)].map((spot) => {
    const { x, y } = lngLatToTile(tile.tile, ...placeAt(...spot));
    return { x, y };
  });
  tile.life.areas = [{ kind: 'blocked', water: true, rings: [ring] }];
  const [across, down] = at(0, 1);
  const land: Land = (east, south) =>
    Math.abs(east * across + south * down) < half ? 'water_river' : 'grass';
  return { tile, land, at };
}

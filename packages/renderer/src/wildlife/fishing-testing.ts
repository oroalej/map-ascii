/** A made-up river for the tests of those who fish on it: straight, through the middle of `HERE`. */
import { LifeLine } from '../life/geometry';
import { isBed, isFlooded } from '../life/river-level';
import type { LifeTile } from '../life/simulate';
import { packBanks, riverBanks } from '../raster/banks';
import { lngLatToTile, metersPerUnit } from '../raster/tile-space';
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
 * it so far down from the middle; as a tile, and as what is on screen of it, at its banks or `landAt` a
 * level of `WildScene.river`.
 */
export function riverOn({
  degrees = 0,
  wide = 44,
  bridges = [],
}: { degrees?: number; wide?: number; bridges?: readonly number[] } = {}): {
  tile: LifeTile;
  land: Land;
  landAt: (river: number) => Land;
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
  const unitsAt = (...spot: Ground) => {
    const { x, y } = lngLatToTile(tile.tile, ...placeAt(...spot));
    return { x, y };
  };
  const ring = [at(-long, -half), at(long, -half), at(long, half), at(-long, half)].map((spot) =>
    unitsAt(...spot),
  );
  tile.life.areas = [{ kind: 'blocked', water: true, rings: [ring] }];
  const line = [at(-long, 0), at(long, 0)].map((spot) => unitsAt(...spot));
  const banks = packBanks(
    riverBanks([{ id: 1, polygon: [ring] }], [line], tile.tile, metersPerUnit(tile.tile)),
  )!;
  tile.life.banks = banks;
  const [across, down] = at(0, 1);
  const land: Land = (east, south) =>
    Math.abs(east * across + south * down) < half ? 'water_river' : 'grass';
  const landAt =
    (river: number): Land =>
    (east, south) => {
      const { x, y } = unitsAt(east, south);
      if (isBed(banks, x, y, river)) return 'river_bed';
      return isFlooded(banks, x, y, river) ? 'water_area' : land(east, south);
    };
  return { tile, land, landAt, at };
}

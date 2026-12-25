/**
 * Houses whose owners have run bulbs all round the edge of their roof: from above, a frame of dots of
 * light. They are the map's own roofs, and the same ones each year.
 */
import { sample } from '../../life/exhaust';
import type { LifeGeometry } from '../../life/geometry';
import type { LifeTile } from '../../life/simulate';
import { EXTENT, metersPerUnit, tileToLngLat } from '../../raster/tile-space';
import { clamp, type Stage } from '../../scenes/stage';
import type { FestiveFrame, LngLat } from '../types';
import { ontoStage } from './places';
import { failed, round } from './strings';
import type { Shows } from './streets';

/** How far round a house is, m: not a shed, and not a mall either. */
const SMALLEST = 18,
  LARGEST = 130;
/** How many of them have any, of all, at so many m a character: fewer from afar, or they would cover the city. */
const SHARES = [
  [0.75, 0.24],
  [1, 0.17],
  [2, 0.15],
  [2.8, 0.05],
  [3.4, 0],
] as const;
const MOST = SHARES[0][1];
function shareAt(wide: number) {
  for (let i = 1; i < SHARES.length; i++) {
    const [from, more] = SHARES[i - 1]!,
      [to, less] = SHARES[i]!;
    if (wide < to) return more + (less - more) * clamp((wide - from) / (to - from));
  }
  return 0;
}

/** A tile's houses with lights, `EACH` numbers each: its middle, how far round, its dice and own number. */
type Houses = {
  count: number;
  of: Float32Array;
  places: LngLat[];
  /** How high each is, m. */
  heights: Float32Array;
  /** Where the corners of each begin, and those: tile units. */
  starts: Uint32Array;
  coords: Float32Array;
};
const EACH = 5;

const found = new WeakMap<LifeGeometry, Houses>();
export function housesOf({ tile, life }: LifeTile): Houses {
  let houses = found.get(life);
  if (houses) return houses;
  const per = metersPerUnit(tile);
  const world = 2 ** (16 - tile.z);
  const of: number[] = [],
    starts: number[] = [0],
    coords: number[] = [],
    places: LngLat[] = [],
    heights: number[] = [];
  const roofs = life.roofs;
  for (let i = 0; i < (roofs?.items.length ?? 0); i++) {
    const { anchor, height = 0 } = roofs!.items[i]!;
    // One at the edge is in the next tile too.
    if (anchor.x < 0 || anchor.y < 0 || anchor.x >= EXTENT || anchor.y >= EXTENT) continue;
    const dice = sample(Math.round((tile.x * EXTENT + anchor.x) * world) & 0xffff, Math.round((tile.y * EXTENT + anchor.y) * world) & 0xffff, 11); // prettier-ignore
    if (dice > MOST) continue;
    const ring = roofs!.polygonStarts[i]!;
    const [from, to] = [roofs!.ringStarts[ring]!, roofs!.ringStarts[ring + 1]!];
    let long = 0;
    for (let v = from; v < to; v++) {
      const w = v + 1 < to ? v + 1 : from;
      long += Math.hypot(roofs!.coords[w * 2]! - roofs!.coords[v * 2]!, roofs!.coords[w * 2 + 1]! - roofs!.coords[v * 2 + 1]!); // prettier-ignore
    }
    if (long * per < SMALLEST || long * per > LARGEST) continue;
    for (let v = from; v < to; v++) coords.push(roofs!.coords[v * 2]!, roofs!.coords[v * 2 + 1]!);
    of.push(anchor.x, anchor.y, (long * per) / 2, dice, Math.floor(dice * 0xffff));
    places.push(tileToLngLat(tile, anchor));
    heights.push(height);
    starts.push(coords.length / 2);
  }
  houses = {
    count: of.length / EACH,
    of: Float32Array.from(of),
    places,
    heights: Float32Array.from(heights),
    starts: Uint32Array.from(starts),
    coords: Float32Array.from(coords),
  };
  found.set(life, houses);
  return houses;
}

export function houses(
  stage: Stage,
  { night, tiles, dark, weather: { gale } }: FestiveFrame,
  shows: Shows,
) {
  if (night <= 0.3) return;
  const share = shareAt(stage.wide);
  const path: number[] = [];
  for (const tile of tiles) {
    const { count, of, places, heights, starts, coords } = housesOf(tile);
    const onto = ontoStage(stage, tile);
    for (let i = 0; i < count; i++) {
      const at = i * EACH;
      if (of[at + 3]! > share) continue;
      const x = onto.x + of[at]! * onto.by,
        y = onto.y + of[at + 1]! * onto.down;
      if (!stage.sees(x, y, of[at + 2])) continue;
      if (failed(of[at + 4]!, gale, 0.5) || dark(places[i]!)) continue;
      path.length = 0;
      for (let v = starts[i]!; v < starts[i + 1]!; v++)
        path.push(...stage.roofAt(onto.x + coords[v * 2]! * onto.by, onto.y + coords[v * 2 + 1]! * onto.down, heights[i])); // prettier-ignore
      round(stage, path, of[at + 4]!, shows(x, y), night);
    }
  }
}

/** A small town of blocks for rides hailed along the road: streets and sidewalks, no stops. */
import type { TrafficMix } from '@atlas/shared';
import { metersPerUnit, tileToLngLat } from '../../raster/geometry';
import { activityLevels } from '../config';
import { LifeBuilder, LifeLine } from '../geometry';
import { LifeWorld, type LifeTile } from '../simulate';
import { worldTiles } from './scenarios';

const tile = { z: 16, x: 55192, y: 30266 };
export const townPm = 1 / metersPerUnit(tile);
/** Between two streets, and from the tile's edge to the first, m. */
const BLOCK = 160;
const INSET = 60;
/** From a street's middle to its sidewalks', and from a corner to where they end, m. */
const SIDEWALK = 6.5;
const CORNER = 9;

function townTiles(seed: number, blocks: number): LifeTile[] {
  const b = new LifeBuilder();
  const streets = Array.from({ length: blocks + 1 }, (_, i) => INSET + BLOCK * i);
  for (const street of streets)
    for (const flip of [false, true]) {
      const point = (along: number, off = 0) => ({
        x: (flip ? street + off : along) * townPm,
        y: (flip ? along : street + off) * townPm,
      });
      b.line(
        streets.map((along) => point(along)),
        LifeLine.roadMid,
        9,
      );
      for (const [i, from] of streets.slice(0, -1).entries())
        for (const off of [-SIDEWALK, SIDEWALK])
          b.line(
            [point(from + CORNER, off), point(streets[i + 1]! - CORNER, off)],
            LifeLine.path,
            2.5,
          );
    }
  return [{ key: `town/${seed}`, tile, life: b.finish() }];
}

export function makeTown(
  seed = 1,
  /** Blocks each way. */
  blocks = 3,
  /** Only so many people and vehicles, where a whole town out at once would only cost time. */
  most: { person?: number; vehicle?: number } = {},
  traffic: TrafficMix = { road_mid: { jeepney: 2, tricycle: 2, car: 3, bus: 1 } },
) {
  const world = new LifeWorld(traffic);
  world.sync(townTiles(seed, blocks));
  world.visible(18, activityLevels(1), tileToLngLat(tile, { x: 2048, y: 2048 }));
  const life = [...worldTiles(world).values()][0]!;
  for (const [kind, count] of Object.entries(most)) {
    const all = life.movers.filter((m) => m.kind === kind);
    // Evenly out of the whole town, which spawns street by street.
    const kept = new Set(all.filter((_, i) => (i * count) % all.length < count));
    for (let i = life.movers.length - 1; i >= 0; i--)
      if (life.movers[i]!.kind === kind && !kept.has(life.movers[i]!)) life.movers.splice(i, 1);
  }
  return {
    world,
    life,
    step: (dt = 0.1) =>
      world.step(dt, undefined, 18, undefined, undefined, { rain: 0, minutes: 600 }, 0.9),
  };
}

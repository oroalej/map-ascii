import { expect, it } from 'vitest';
import { tileToLngLat } from '../raster/geometry';
import { LifeLine } from './geometry';
import { LifeWorld } from './simulate';
import { continuityMover, continuityTile, left } from './testing/continuity';
import { worldTiles } from './testing/scenarios';

it('shows vehicles from afar only where their street is drawn, but a siren anywhere', () => {
  const seen = (kind: LifeLine, meters: number, service = false, siren = false) => {
    const tile = continuityTile(left, kind);
    if (service) tile.life.serviceStreetIds = [77];
    const world = new LifeWorld();
    world.sync([tile]);
    const [life] = [...worldTiles(world).values()];
    life!.movers.length = life!.parked.length = 0;
    const m = continuityMover(life!, 1000);
    if (siren) m.siren = {} as typeof m.siren;
    life!.movers.push(m);
    Object.assign(world, { effectCellMeters: meters });
    return world.visible(15, 1, tileToLngLat(left, m)).some((a) => a.kind === 'vehicle');
  };
  const { roadMajor, roadMid, roadMinor } = LifeLine;
  // Near enough for the smallest, then without the drives, then without any small street.
  expect([roadMajor, roadMid, roadMinor].map((kind) => seen(kind, 6))).toEqual([true, true, true]);
  expect(seen(roadMinor, 6, true)).toBe(true);
  expect(seen(roadMinor, 13)).toBe(true);
  expect(seen(roadMinor, 13, true)).toBe(false);
  expect([roadMajor, roadMid, roadMinor].map((kind) => seen(kind, 26))).toEqual([
    true,
    true,
    false,
  ]);
  expect(seen(roadMinor, 26, false, true)).toBe(true);
});

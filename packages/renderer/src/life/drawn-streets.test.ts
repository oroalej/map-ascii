import { expect, it } from 'vitest';
import { tileToLngLat } from '../raster/geometry';
import { LifeLine } from './geometry';
import { LifeWorld } from './simulate';
import { continuityMover, continuityTile, left } from './testing/continuity';
import { worldTiles } from './testing/scenarios';

it('shows vehicles from afar only where their street is drawn, but a siren anywhere', () => {
  const seen = (kind: LifeLine, zoom: number, service = false, siren = false) => {
    const tile = continuityTile(left, kind);
    if (service) tile.life.serviceStreetIds = [77];
    const world = new LifeWorld();
    world.sync([tile]);
    const [life] = [...worldTiles(world).values()];
    life!.movers.length = life!.parked.length = 0;
    const m = continuityMover(life!, 1000);
    if (siren) m.siren = {} as typeof m.siren;
    life!.movers.push(m);
    return world.visible(zoom, 1, tileToLngLat(left, m)).some((a) => a.kind === 'vehicle');
  };
  const { roadMajor, roadMid, roadMinor } = LifeLine;
  // The drives are the first to go, where a character covers 10 m: from zoom 15.38 out, here.
  for (const zoom of [15, 15.36, 15.4, 16])
    expect([roadMajor, roadMid, roadMinor].map((kind) => seen(kind, zoom))).toEqual([true, true, true]); // prettier-ignore
  expect([15, 15.36, 15.4, 16].map((zoom) => seen(roadMinor, zoom, true))).toEqual([
    false,
    false,
    true,
    true,
  ]);
  expect(seen(roadMinor, 15, true, true)).toBe(true);
});

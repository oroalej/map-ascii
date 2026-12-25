import { expect, it, vi } from 'vitest';
import { complete } from '../cooperate';
import { LifeWorld, TileLife } from '../simulate';
import { planLots } from './plan';
import type { TileLots } from './tile-lots';
import { driveAt, lotTown } from './town.test-utils';

vi.mock('./plan', { spy: true });

it('lays the lots out while their tile is being prepared, and not again when it joins', () => {
  const { life } = lotTown();
  const entry = { key: 'prepared', tile: life.tile, life: life.geo };
  const join = (parking: boolean) => {
    const world = new LifeWorld();
    if (parking) world.setParking({});
    vi.mocked(planLots).mockClear();
    const prepared = complete(world.prepareTile(entry));
    const before = vi.mocked(planLots).mock.calls.length;
    world.sync([entry], undefined, undefined, new Map([[entry.key, prepared]]));
    return { before, after: vi.mocked(planLots).mock.calls.length, plan: prepared.lots?.plan };
  };
  const { before, after, plan } = join(true);
  expect([before, after]).toEqual([1, 1]);
  expect(plan).toEqual(life.lots!.plan);
  expect(plan!.lots).toHaveLength(1);
  // A world without hours for its lots has no use for them.
  expect(join(false)).toEqual({ before: 0, after: 0, plan: undefined });
});

it('asks nobody who has just left a lot, not even one of the next tile', () => {
  const { world, life, lots } = lotTown();
  const next = new TileLife(life.tile, life.geo, 7);
  next.movers.length = 0;
  world.lots.adopt(next);
  const there = next.lots as TileLots;
  const m = driveAt({ lots: there }, { line: 3, dir: 1, along: 50 }, 3);
  const asked = () => [...there.drivers.about(there.lots[0]!, () => false)];
  expect(asked()).toEqual([m]);
  lots.drivers.leaves(m);
  expect(asked()).toEqual([]);
});

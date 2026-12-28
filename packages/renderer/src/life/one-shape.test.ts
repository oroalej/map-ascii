import { expect, it } from 'vitest';
import { simulated } from './areas';
import { type LifeViewContext, outsideView, standsOutside } from './births';
import { LifeBuilder } from './geometry';
import { random } from './random';
import { TileLife, type Mover } from './simulate';
import { continuityMover, continuityTile, left } from './testing/continuity';
import { makeTown } from './testing/town';
import { movementOrder } from './tile/following';
import { newMover } from './tile/new-mover';
import { tileToLngLat } from '../raster/geometry';

const mover = (more: Partial<Mover>) => ({ kind: 'vehicle', line: 0, dir: 1, ...more }) as Mover;

it('makes every mover with the same keys in the same order', () => {
  const plain = newMover(mover({})),
    late = newMover({ came: undefined, waiting: 3, ...mover({ siren: 'on' }) });
  expect(Object.keys(late)).toEqual(Object.keys(plain));
  expect(late).toMatchObject({ kind: 'vehicle', waiting: 3, siren: 'on' });
  expect(newMover(late)).toEqual(late);
});

it('leaves a town’s movers with those keys as they walk, talk, turn and drive on', () => {
  const { life, step } = makeTown(3, 2, { person: 40, vehicle: 14 });
  const keys = Object.keys(newMover(mover({}))).join();
  for (let i = 0; i < 300; i++) step();
  expect(life.movers.length).toBeGreaterThan(20);
  for (const m of life.movers) expect(Object.keys(m).join()).toBe(keys);
});

it('makes every tile of the simulation with the same keys, whatever parts it came with', () => {
  const bare = new LifeBuilder().finish(),
    street = continuityTile(left).life;
  expect(Object.keys(simulated(bare))).toEqual(Object.keys(simulated(street)));
  expect(simulated(street)).toEqual(street);
});

it('lets walkers move first, and of each those who have waited longest', () => {
  const rng = random(5);
  const movers = Array.from({ length: 300 }, () =>
    mover({
      kind: rng() < 0.5 ? 'person' : 'vehicle',
      waiting: rng() < 0.6 ? undefined : Math.floor(rng() * 4),
    }),
  );
  const walks = (i: number) => Number(movers[i]!.kind === 'person'),
    waits = (i: number) => movers[i]!.waiting ?? 0;
  expect(movementOrder({ movers } as unknown as TileLife)).toEqual(
    [...movers.keys()].sort((a, b) => walks(b) - walks(a) || waits(b) - waits(a) || a - b),
  );
});

it('finds a place out of view just as the bodies there would', () => {
  const life = new TileLife(left, continuityTile(left).life, 4);
  const nw = tileToLngLat(left, { x: 1500, y: 1500 }),
    se = tileToLngLat(left, { x: 2500, y: 2500 });
  const view: LifeViewContext = { bounds: [nw[0], se[1], se[0], nw[1]], spawnMarginM: 12 };
  const seen = new Set<boolean>();
  for (let x = 820; x < 3200; x += 7) {
    const m = { ...continuityMover(life, x), vehicle: 'firetruck' } as Mover;
    const outside = outsideView(life, life.birthBodies(m), view, 12);
    expect(standsOutside(life, m, view, 12), `at ${x}`).toBe(outside);
    seen.add(outside);
  }
  expect(seen.size).toBe(2);
});

import { hashString } from '../../raster/geometry';
import { tileToLngLat } from '../../raster/tile-space';
import type { VisitorActs } from '../hold';
import { LifeWorld, type Mover } from '../simulate';
import type { SignalWent } from '../signals';
import type { LifeTap } from '../tap';
import { worldTiles } from './scenarios';
import { signalizedCrossroads } from './signalized-crossroads';

export const junctionTile = { z: 16, x: 55192, y: 30266 };
const CENTER = { x: 2048, y: 2048 };
const ARMS = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
] as const;
const KINDS = ['car', 'jeepney', 'motorcycle', 'tricycle', 'car', 'bus'] as const;
export const crossroads = (key = 'junction') => ({
  key,
  tile: junctionTile,
  life: signalizedCrossroads(junctionTile),
});

/**
 * The crossroads with a light in the middle, `away` m from which a vehicle comes on each arm, and
 * with the `crowd` nearest to it of the people who live there.
 */
export function signalJunction(away: readonly number[], crowd = 0) {
  const world = new LifeWorld();
  world.enableTaps();
  world.sync([crossroads()]);
  const life = worldTiles(world).get('junction')!,
    pm = life.perMeter;
  const far = ({ x, y }: { x: number; y: number }) => Math.hypot(x - CENTER.x, y - CENTER.y) / pm;
  life.scenes.sites.length = life.gatherers.length = life.parked.length = life.stalls.length = 0;
  const people = life.movers
    .filter(({ kind }) => kind === 'person')
    .sort((a, b) => far(a) - far(b))
    .slice(0, crowd);
  const cars = ARMS.flatMap(([hx, hy], arm) =>
    away.map((meters, i): Mover => {
      const line = life.geo.lineIds!.indexOf(hashString(`signalized-road:${arm}`));
      return {
        kind: 'vehicle',
        vehicle: KINDS[(i + arm) % KINDS.length],
        line,
        from: life.geo.starts[line + 1]! - 1,
        dir: -1,
        d: 1800 - meters * pm,
        x: CENTER.x + hx * meters * pm,
        y: CENTER.y + hy * meters * pm,
        hx: -hx,
        hy: -hy,
        speed: (7 + (i % 3)) * pm,
        v: 6 * pm,
        paint: 0,
        lane: i % 2 ? 0.75 : 0.1,
        pause: 0,
        rank: 0.01 * (i + away.length * arm),
      };
    }),
  );
  life.movers.splice(0, life.movers.length, ...people, ...cars);
  const at = tileToLngLat(junctionTile, CENTER);
  const light = { seed: life.signals.signals[0]!.seed, midBlock: false };
  world.setEmojiView([19, 1, at]);
  world.visible(19, 1, at);
  /** `minutes`: the time of the day, if it matters. */
  const step = (dt: number, taps?: LifeTap[], acts?: VisitorActs, minutes?: number) =>
    world.step(
      dt,
      undefined,
      19,
      undefined,
      undefined,
      { rain: 0, ...(minutes !== undefined && { minutes }) },
      1,
      1.8,
      1,
      undefined,
      undefined,
      undefined,
      taps,
      undefined,
      acts,
    );
  let id = 0;
  /** A click on its light, answered in a step that takes no time. */
  const click = (): SignalWent | undefined => {
    world.visible(19, 1, at);
    const frame = world.tapSources!.frame;
    step(0, [
      { id: ++id, generation: 1, frame, at, pointer: 'mouse', cellMeters: 1, signal: light },
    ]);
    return world.tapReceipts?.find((receipt) => receipt.id === id)?.went;
  };
  return { world, life, people, cars, light, far, step, click };
}

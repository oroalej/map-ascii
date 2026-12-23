import { describe, expect, it } from 'vitest';
import { lngLatToTile, metersPerUnit, tileToLngLat } from '../raster/geometry';
import { SWING } from './config';
import type { Pose } from './curves';
import { LifeBuilder, LifeLine } from './geometry';
import { LifeWorld, type Mover } from './simulate';
import { swingFrom, swingPose } from './swing';
import { worldTiles } from './testing/scenarios';
import { VEHICLES } from './vehicles';

const heading = (p: Pose) => Math.atan2(p.hy, p.hx);
const between = (a: Pose, b: Pose) =>
  Math.abs(Math.atan2(a.hx * b.hy - a.hy * b.hx, a.hx * b.hx + a.hy * b.hy));

/** Every pose drawn on the way, start and end included. */
function drawn(from: Pose, to: Pose, steps = 60): Pose[] {
  const swing = swingFrom(from, to, 2, 1)!;
  return Array.from({ length: steps + 1 }, (_, i) =>
    swingPose({ ...swing, left: swing.seconds * (1 - i / steps) }, to),
  );
}

describe('swinging round', () => {
  it('leaves ordinary steps, and bodies that were moved, alone', () => {
    const from = { x: 0, y: 0, hx: 1, hy: 0 };
    expect(swingFrom(from, { x: 0.2, y: 0, hx: 0.9, hy: Math.sqrt(0.19) }, 2, 1)).toBeUndefined();
    expect(swingFrom(from, { x: 0, y: 40, hx: -1, hy: 0 }, 2, 1)).toBeUndefined();
  });

  it.each([
    ['the left', -3],
    ['the right', 3],
    ['the spot', 0],
  ])('goes from one lane to the other by %s', (_, y) => {
    const from = { x: 5, y: 0, hx: 1, hy: 0 },
      to = { x: 5, y, hx: -1, hy: 0 };
    const poses = drawn(from, to);
    expect(poses[0]).toMatchObject({ x: 5, y: 0, hx: 1 });
    expect(poses.at(-1)!.x).toBeCloseTo(5);
    expect(poses.at(-1)!.y).toBeCloseTo(y);
    expect(poses.at(-1)!.hx).toBeCloseTo(-1);
    // It noses out ahead by half the width it crosses, and turns the way it goes.
    expect(Math.max(...poses.map((p) => p.x))).toBeCloseTo(5 + Math.abs(y) / 2, 1);
    expect(Math.sign(heading(poses[20]!))).toBe(y > 0 ? 1 : -1);
    for (let i = 1; i < poses.length; i++)
      expect(between(poses[i - 1]!, poses[i]!)).toBeLessThan((2 * Math.PI) / 60);
  });

  it('takes longer the longer the body', () => {
    const from = { x: 0, y: 0, hx: 1, hy: 0 },
      to = { x: 0, y: -3, hx: -1, hy: 0 };
    expect(swingFrom(from, to, 7, 1)!.seconds).toBeGreaterThan(swingFrom(from, to, 2, 1)!.seconds);
    expect(swingFrom(from, to, 0, 1)!.seconds).toBeCloseTo(SWING.seconds);
  });
});

const tile = { z: 16, x: 55192, y: 30266 };
const pm = 1 / metersPerUnit(tile);

describe('where the road ends', () => {
  it.each(['motorcycle', 'tricycle', 'jeepney'] as const)(
    'a %s comes about without a jump',
    (vehicle) => {
      const b = new LifeBuilder();
      b.line(
        [
          { x: 1000, y: 2048 },
          { x: 1000 + 60 * pm, y: 2048 },
        ],
        LifeLine.roadMajor,
        8,
      );
      const world = new LifeWorld(undefined, undefined, { enabled: false });
      world.sync([{ key: 'end', tile, life: b.finish() }]);
      const life = worldTiles(world).get('end')!;
      life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
      life.scenes.sites.length = 0;
      const m: Mover = {
        kind: 'vehicle',
        line: 0,
        from: 0,
        dir: 1,
        d: 40 * pm,
        x: 1000 + 40 * pm,
        y: 2048,
        hx: 1,
        hy: 0,
        speed: 5 * pm,
        vehicle,
        v: 5 * pm,
        paint: 1,
        lane: 0,
        pause: 0,
        rank: 0,
      };
      life.movers.push(m);
      const at = tileToLngLat(tile, { x: 2048, y: 2048 });
      const poses: Pose[] = [];
      for (let frame = 0; frame < 60 * 20; frame++) {
        world.step(1 / 60, undefined, 17, undefined, undefined, undefined, 2.9);
        const seen = world.visible(19, 1, at).find((a) => a.kind === 'vehicle')!;
        const here = lngLatToTile(tile, seen.lng, seen.lat),
          ahead = lngLatToTile(tile, ...seen.ahead!);
        const hx = (ahead.x - here.x) / pm,
          hy = (ahead.y - here.y) / pm;
        poses.push({ x: here.x / pm, y: here.y / pm, hx, hy });
      }
      expect(poses.some((p) => p.hx < -0.99)).toBe(true);
      let step = 0,
        turn = 0;
      for (let i = 1; i < poses.length; i++) {
        const a = poses[i - 1]!,
          c = poses[i]!;
        step = Math.max(step, Math.hypot(c.x - a.x, c.y - a.y));
        turn = Math.max(turn, between(a, c));
      }
      const seconds = SWING.seconds + SWING.perMeter * VEHICLES[vehicle].length;
      expect(turn).toBeLessThan((1.6 * Math.PI) / seconds / 60);
      // It catches up with where it has pulled away to: brisk, but never the 3 m of a flip.
      expect(step).toBeLessThan(0.2);
    },
  );
});

import { describe, expect, it } from 'vitest';
import { lngLatToTile } from '../raster/geometry';
import { BirdPose } from './birds';
import type { Cloudburst } from './cloudburst';
import { activityLevels, BIRD_COVER } from './config';
import type { LifeEnv } from './simulate';
import { birdFixture, birdLngLat, birdPerMeter, birdPoint, birdTile } from './testing/bird-fixture';

const DT = 0.1;
const RAIN = { rain: 1, rainfall: 1, wetStreets: 1 };
const AFTER = { rain: 0, rainfall: 0, wetStreets: 1 };

/** Six birds 20 m from the middle of a park, in the air or `landed` there, with a tree at 50 m. */
function flockOf(species: Parameters<typeof birdFixture>[0] = 'maya', landed = false) {
  const f = birdFixture(species);
  const first = f.flock.birds[0]!;
  f.flock.birds = Array.from({ length: 6 }, (_, i) => ({
    ...first,
    ox: 3 * birdPerMeter * Math.cos(i),
    oy: 3 * birdPerMeter * Math.sin(i),
    phase: i / 6,
    ...(landed && { gx: i * birdPerMeter, gy: 0, tx: i * birdPerMeter, ty: 0, face: i, wait: 9 }),
  }));
  f.flock.landed = landed;
  /** Where each that shows is, m from the trunk. */
  const seen = () =>
    f.visible().map(({ lng, lat, bird }) => {
      const at = lngLatToTile(birdTile, lng, lat);
      const trunk = birdPoint(50, 0);
      return { far: Math.hypot(at.x - trunk.x, at.y - trunk.y) / birdPerMeter, ...bird! };
    });
  const run = (
    weather: Partial<LifeEnv>,
    seconds: number,
    each?: (at: number) => boolean | void,
  ) => {
    for (let t = DT; t <= seconds; t += DT) {
      f.step(undefined, DT, 19, weather);
      if (each?.(t)) return t;
    }
    return Infinity;
  };
  const hides = () => f.flock.perched && f.flock.cover?.stage === 'in';
  return { ...f, seen, run, hides };
}

describe('birds in the rain', () => {
  it.each([false, true])(
    'fly into the leaves of the nearest tree (from the ground: %s)',
    (landed) => {
      const f = flockOf('maya', landed);
      let last = f.seen().map(({ far }) => far);
      let least = Infinity;
      const took = f.run(RAIN, 20, () => {
        if (f.hides()) return true;
        const seen = f.seen();
        for (const { far } of seen) least = Math.min(least, far);
        // None is gone before it is over the leaves, and none jumps there.
        if (seen.length === 6)
          for (const [i, { far }] of seen.entries())
            expect(last[i]! - far).toBeLessThan(3 * 7 * 1.4 * DT + 0.6);
        last = seen.map(({ far }) => far);
      });
      expect(took).toBeLessThan(BIRD_COVER.starts + 8);
      expect(least).toBeLessThan(BIRD_COVER.leaves + 1.5);
      expect(least).toBeGreaterThanOrEqual(BIRD_COVER.leaves - 1e-6);
      // But for one that looks out.
      f.run(RAIN, 1);
      expect(f.seen().length).toBeLessThan(2);
    },
  );

  it('look out one at a time, and seldom', () => {
    const f = flockOf();
    f.run(RAIN, 20, f.hides);
    let [looks, of] = [0, 0];
    const shook = new Set<number>();
    f.run(RAIN, 120, () => {
      const seen = f.seen();
      expect(seen.length).toBeLessThanOrEqual(1);
      of++;
      looks += seen.length;
      for (const { pose } of seen) shook.add(pose);
    });
    expect(looks / of).toBeGreaterThan(0.03);
    expect(looks / of).toBeLessThan(0.12);
    expect([...shook].sort()).toEqual([BirdPose.raised, BirdPose.perched]);
  });

  it('stay out in a drizzle, and in until the last drops', () => {
    const f = flockOf();
    const drizzle = { rain: 0, rainfall: 0.22, wetStreets: 0.5 };
    f.run(drizzle, 20);
    expect(f.flock.cover).toBeUndefined();
    f.run(RAIN, 20, f.hides);
    f.run(drizzle, 30);
    expect(f.hides()).toBe(true);
  });

  it('burst out one after another once it is over, go round and come down to bathe', () => {
    const f = flockOf();
    f.run(RAIN, 20, f.hides);
    const shown: number[] = [];
    const first = f.run(AFTER, 12, () => f.flock.cover?.stage === 'out');
    expect(first).toBeGreaterThanOrEqual(BIRD_COVER.leaving[0] - DT);
    expect(first).toBeLessThanOrEqual(BIRD_COVER.leaving[1] + DT);
    f.run(AFTER, 3, () => {
      const seen = f.seen();
      shown.push(seen.length);
      if (f.flock.cover) for (const bird of seen) expect(bird).toMatchObject({ flees: true, flutters: true }); // prettier-ignore
      return seen.length === 6;
    });
    expect(shown.some((n) => n > 0 && n < 6)).toBe(true);
    expect(shown.at(-1)).toBe(6);
    const down = f.run(AFTER, 60, () => f.flock.landed);
    expect(down).toBeGreaterThan(BIRD_COVER.round[0] / 2);
    expect(down).toBeLessThan(BIRD_COVER.round[1] + 15);
    const wet = { ...AFTER, wet: 1, sunAltitude: 40 };
    const bathing = new Set<number>();
    for (let t = 0; t < 8; t += DT) {
      f.step(undefined, DT, 19, AFTER);
      for (const [i, { bird }] of f.world.visible(19, 1, f.center, wet).entries())
        if (bird?.flutters) bathing.add(i);
    }
    expect(bathing.size).toBeGreaterThan(2);
  });

  it('are in for the night, and out with the light', () => {
    const f = flockOf();
    f.run(RAIN, 20, f.hides);
    f.run({ ...AFTER, levels: activityLevels(0) }, 30);
    expect(f.hides()).toBe(true);
    expect(
      f.run({ ...AFTER, wetStreets: 0, levels: activityLevels(1) }, 12, () => !f.hides()),
    ).toBeLessThan(12);
  });

  it('let nobody who comes near and no gust drive them out', () => {
    const f = flockOf();
    f.run(RAIN, 20, f.hides);
    for (let i = 0; i < 20; i++) f.step(birdLngLat(50, 0), DT, 19, RAIN, () => 2);
    expect(f.hides()).toBe(true);
    // But a visitor who shakes the tree does.
    f.life.frighten(f.flock, birdPoint(50, 0), 0.2, 19);
    f.step(undefined, DT, 19, RAIN);
    expect(f.seen().length).toBeGreaterThan(3);
    expect(f.run(RAIN, 25, f.hides)).toBeLessThan(25);
  });

  it('leave the egrets out, and sit it out where there is no tree', () => {
    const egrets = flockOf('egret', true);
    egrets.run(RAIN, 20);
    expect(egrets.flock.cover).toBeUndefined();
    expect(egrets.seen()).toHaveLength(6);
    const bare = birdFixture('maya', { perch: false });
    for (let i = 0; i < 100; i++) bare.step(undefined, DT, 19, RAIN);
    expect(bare.flock.cover).toBeUndefined();
    expect(bare.visible()).toHaveLength(1);
  });

  it('hide from a visitor’s little cloud too', () => {
    const f = flockOf('maya', true);
    const cloud = (rain: number): Cloudburst => ({ id: 1, at: birdLngLat(24, 0), radiusM: 12, rain, wet: 1 }); // prettier-ignore
    const run = (rain: number, seconds: number, until: () => boolean) => {
      for (let t = 0; t < seconds; t += DT) {
        f.world.step(
          ...([DT, undefined, 19, undefined, undefined, { rain: 0 }, 1, 1.8, 1] as const),
          ...([undefined, undefined, undefined, undefined, undefined] as const),
          { showers: [cloud(rain)] },
        );
        if (until()) return t;
      }
      return Infinity;
    };
    expect(run(1, 25, f.hides)).toBeLessThan(25);
    expect(run(0, 12, () => f.flock.cover?.stage === 'out')).toBeLessThan(12);
  });

  it('shows one that sings, and nothing of it changes where they are', () => {
    const states = [true, false].map((observer) => {
      const f = birdFixture('maya', { observer });
      // A flock that is one of those that sing.
      f.flock.rank = 0.02;
      const moods = new Set<string>();
      for (let t = 0; t < 45; t += DT) {
        f.step(undefined, DT, 19, { ...(t < 20 ? RAIN : AFTER), minutes: 600 });
        for (const { emoji } of f.visible()) if (emoji) moods.add(`${emoji.subject} ${emoji.mood}`);
      }
      return { flock: structuredClone(f.flock), moods: [...moods] };
    });
    expect(states[0]!.moods).toEqual(['bird music']);
    expect(states[1]!.moods).toEqual([]);
    expect(states[0]!.flock).toEqual(states[1]!.flock);
  });
});

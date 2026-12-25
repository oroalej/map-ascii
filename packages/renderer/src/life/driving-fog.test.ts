import { tileToLngLat } from '@atlas/shared';
import { expect, it, vi } from 'vitest';
import { DRIVE, FOLLOW, kinematicsOf } from './config';
import { cruise } from './driving';
import { FOG_MOODS, FogMoods } from './fog-moods';
import { LifeLine } from './geometry';
import { skyAnchor } from './sky';
import type { Mover, TileLife } from './simulate';
import { blindIn, type FogLies } from './street-fog';
import { continuityMover } from './testing/continuity';
import {
  driveMover,
  driveRoad,
  driveStep,
  driveStreams,
  driveTile,
  expectCruising,
  quickest,
} from './testing/driving';
import { makeScenario, worldTiles } from './testing/scenarios';
import { VEHICLES } from './vehicles';

const [west, north] = tileToLngLat(driveTile, { x: 0, y: 0 }),
  [east, south] = tileToLngLat(driveTile, { x: 4096, y: 4096 });
const lies = (amount: number): FogLies => ({
  ...skyAnchor([west, south, east, north]),
  amount,
  offset: [0, 0],
});
/** Nobody sees anything on this half of the road, and half a morning's fog leaves gaps on the other. */
const THICK = lies(1),
  BANKS = lies(0.5);
const blindOn = (fog: FogLies, x: number) => blindIn(fog, tileToLngLat(driveTile, { x, y: 2000 }));
const quiet = (life: TileLife) => {
  driveStreams(life).rushRng = () => 1;
  return life;
};
/** In the lane it drives in while nobody holds it up. */
const KEEPS = { lane: 0.99 };
const speed = (life: TileLife, m: Mover) => m.v! / life.perMeter;

it('lies thick on the test road, or in banks', () => {
  for (let x = 1400; x <= 3000; x += 100) expect(blindOn(THICK, x)).toBeGreaterThan(0.9);
  for (let x = 1700; x <= 2300; x += 100) expect(blindOn(BANKS, x)).toBeGreaterThan(0.9);
  for (let x = 750; x <= 1150; x += 50) expect(blindOn(BANKS, x)).toBe(0);
});

it('has drivers slow down gently when the fog comes, and speed up again when it lifts', () => {
  const life = quiet(driveRoad()),
    m = Object.assign(driveMover(life, 1400, 11), KEEPS);
  let slowest = Infinity;
  for (const fog of [THICK, undefined])
    for (let frame = 0; frame < 100; frame++) {
      const before = speed(life, m);
      driveStep(life, 0, { fog });
      const gained = (speed(life, m) - before) / 0.1;
      // Under what lights the brake lamps.
      expect(gained).toBeGreaterThan(-0.8);
      expect(gained).toBeLessThan(quickest('car', kinematicsOf('car').accel) + 1e-8);
      slowest = Math.min(slowest, speed(life, m));
    }
  expect(slowest / 11).toBeLessThan(DRIVE.fog.pace[1]);
  expect(slowest / 11).toBeGreaterThan(DRIVE.fog.pace[0] - 0.05);
  expect(life.sight.of(m)).toBe(0);
  expectCruising(m.v!, m.speed);
  expect(life.motionStats.hardCaps).toBe(0);
});

it('slows only those the fog lies over', () => {
  const [outside, inside] = [800, 1750].map((x) => {
    const life = quiet(driveRoad()),
      m = driveMover(life, x);
    for (let frame = 0; frame < 50; frame++) driveStep(life, 0, { fog: BANKS });
    return { blind: life.sight.of(m), share: m.v! / m.speed };
  });
  expect(outside!.blind).toBe(0);
  expect(outside!.share).toBeGreaterThan(0.92);
  expect(inside!.blind).toBeGreaterThan(0.6);
  expect(inside!.share).toBeLessThan(0.78);
});

it('knows whoever is there from the start as slowed down already', () => {
  const life = quiet(driveRoad()),
    m = driveMover(life, 1500);
  delete m.v;
  driveStep(life, 0, { fog: THICK });
  expect(life.sight.of(m)).toBeGreaterThan(0.9);
});

it('keeps further behind, though everybody is slower, and eases off to it', () => {
  const gaps = [undefined, THICK].map((fog) => {
    const life = quiet(driveRoad());
    // Too narrow to pass.
    life.geo.widths[0] = 4;
    const follower = driveMover(life, 1400, 10),
      leader = driveMover(life, 1500, 7);
    const gap = () => (leader.x - follower.x) / life.perMeter - VEHICLES.car.length;
    for (let frame = 0; frame < 220; frame++) {
      const before = speed(life, follower);
      driveStep(life, 0, { fog });
      if (frame > 30)
        expect((before - speed(life, follower)) / 0.1).toBeLessThan(kinematicsOf('car').brake);
    }
    expect(life.motionStats.hardCaps).toBe(0);
    return gap();
  });
  expect(gaps[0]).toBeGreaterThan(FOLLOW.minGap);
  expect(gaps[1]).toBeGreaterThan(gaps[0]! * 1.35);
});

it('goes no slower in rain and fog than in the slower of the two', () => {
  const m = driveMover(driveRoad());
  expect(cruise(m, true, 1)).toBe(cruise(m, false, 1));
  expect(cruise(m, true, 0.1)).toBe(cruise(m, true));
  const plain = cruise(m, false, 1);
  m.rush = 5;
  expect(cruise(m, false, 1)).toBe(plain);
  expect(cruise(m, false, 0)).toBeGreaterThan(m.speed);
  m.vehicle = 'bicycle';
  expect(cruise(m, false, 1)).toBeGreaterThan(plain * 1.3);
});

it('leaves emergency runs, boats and trains alone', () => {
  const after = (kind: 'urgent' | 'boat' | 'train', fog?: FogLies) => {
    const lines = { urgent: LifeLine.roadMajor, boat: LifeLine.river, train: LifeLine.rail };
    const life = quiet(driveRoad(1, 0, lines[kind]));
    if (kind === 'train') life.movers.push(continuityMover(life, 1500, 'train'));
    else {
      const m = driveMover(life, 1500);
      if (kind === 'boat') Object.assign(m, { kind: 'boat', vehicle: 'motorboat' });
      else Object.assign(m, { vehicle: 'ambulance', emergency: { lights: true } });
    }
    for (let frame = 0; frame < 30; frame++) driveStep(life, 0, { fog });
    return life.movers;
  };
  for (const kind of ['urgent', 'boat', 'train'] as const)
    expect(after(kind, THICK)).toEqual(after(kind));
});

it('passes nobody who drives, but still goes round who stands', () => {
  const starts = (lead: number, fog?: FogLies) => {
    const life = quiet(driveRoad()),
      follower = Object.assign(driveMover(life, 1450, 9), KEEPS),
      leader = Object.assign(driveMover(life, 1700, lead), KEEPS);
    // It has been there for a while.
    life.sight.step(life, { fog }, 60);
    for (let frame = 0; frame < 120; frame++) {
      if (!lead) leader.v = 0;
      driveStep(life, 0, { fog });
      if (follower.maneuver) return true;
    }
    return false;
  };
  expect(starts(4)).toBe(true);
  expect(starts(4, THICK)).toBe(false);
  expect(starts(0, THICK)).toBe(true);
});

it('hurries nobody', () => {
  const life = driveRoad(),
    m = driveMover(life, 1500);
  for (let frame = 0; frame < 30; frame++) driveStep(quiet(life), 0, { fog: THICK });
  const rng = vi.fn(() => 0);
  driveStreams(life).rushRng = rng;
  driveStep(life, 0, { fog: THICK });
  expect(m.rush ?? 0).toBe(0);
  expect(rng).not.toHaveBeenCalled();
});

it('is exactly what it was without any', () => {
  const run = (env: { fog?: FogLies | undefined }) => {
    const life = driveRoad(23);
    for (let i = 0; i < 12; i++) driveMover(life, 100 + i * 200, 4 + (i % 5), i / 12);
    for (let frame = 0; frame < 100; frame++) driveStep(life, 0, env);
    return life.movers;
  };
  expect(run({ fog: undefined })).toEqual(run({}));
  expect(run({ fog: lies(0) })).toEqual(run({}));
});

/** The crossroads without lights: one driver just before the crossing, one far off, one standing. */
function crossing() {
  const { world, bounds } = makeScenario('crossroads', 1);
  const life = [...worldTiles(world).values()][0]!,
    pm = life.perMeter;
  life.movers.length = life.gatherers.length = life.parked.length = life.stalls.length = 0;
  const cars = [16, 60, 90].map((metres) => {
    const m = driveMover(life, 0, metres === 90 ? 0 : 6);
    // Its lines lead away from the middle.
    return Object.assign(m, { from: 1, dir: -1, d: 2048 - metres * pm, hx: 1, x: 2048 - metres * pm }); // prettier-ignore
  });
  return { world, life, cars, bounds };
}

it('sounds a horn before a crossing now and then, one at a time, and says what it is like', () => {
  const { life, cars } = crossing();
  life.sight.step(life, { fog: THICK }, 10);
  const asked = vi.spyOn(life, 'requestEmoji').mockImplementation(() => {});
  const moods = new FogMoods();
  const minutes = 20;
  for (let clock = 0; clock < minutes * 60; clock += 0.1)
    moods.step(THICK, { emojiClock: clock, tiles: () => [life], shown: () => true });
  const of = (mood: string) => asked.mock.calls.filter((call) => call[2] === mood);
  const horns = of('honk').map((call) => call[3]),
    words = of('foggy');
  expect(horns.length / minutes).toBeGreaterThan(60 / FOG_MOODS.horns[1]);
  expect(horns.length / minutes).toBeLessThan(60 / FOG_MOODS.horns[0]);
  for (let i = 1; i < horns.length; i++)
    expect(horns[i]! - horns[i - 1]!).toBeGreaterThanOrEqual(FOG_MOODS.horns[0]);
  // Only whoever is about to go in, but anyone may find it foggy.
  expect(new Set(of('honk').map(([owner]) => owner))).toEqual(new Set([cars[0]]));
  expect(new Set(words.map(([owner]) => owner)).size).toBe(3);
  expect(words.length / minutes).toBeLessThan(60 / FOG_MOODS.feels[0]);
});

it('shows that horn to the visitor, and none in clear air', () => {
  const heard = (fog?: FogLies) => {
    const { world, cars, bounds } = crossing();
    for (const m of cars) delete m.v;
    const step = (dt: number) =>
      world.step(dt, undefined, 18, bounds, undefined, { rain: 0, minutes: 390, fog });
    step(0.1);
    // They move a moment, while so much time goes by for whoever looks on.
    step(FOG_MOODS.horns[1]);
    step(0.1);
    return cars.map((m) => world.emojiMemory.cue(m)?.mood);
  };
  expect(heard(THICK)).toContain('honk');
  expect(heard()).not.toContain('honk');
});

it('has a driver mind a downpour, and sound no horn for it', () => {
  const { life } = crossing();
  const asked = vi.spyOn(life, 'requestEmoji').mockImplementation(() => {});
  const moods = (downpour: number) => {
    asked.mockClear();
    life.sight.step(life, { rainfall: downpour }, 10);
    const rainy = new FogMoods();
    for (let clock = 0; clock < 300; clock += 0.1)
      rainy.step(undefined, { emojiClock: clock, tiles: () => [life], shown: () => true });
    return asked.mock.calls.map(([, subject, mood]) => `${subject} ${mood}`);
  };
  expect(new Set(moods(1))).toEqual(new Set(['driver rained']));
  expect(moods(1).length).toBeLessThan(300 / FOG_MOODS.feels[0] + 1);
  expect(moods(0.65)).toEqual([]);
});

it('drives in a downpour as if half blind, and in plain rain as it always did', () => {
  const run = (downpour?: number) => {
    const life = quiet(driveRoad());
    // Too narrow to pass.
    life.geo.widths[0] = 4;
    const follower = driveMover(life, 1400, 10),
      leader = driveMover(life, 1500, 7);
    for (let frame = 0; frame < 200; frame++)
      driveStep(life, 1, downpour ? { rainfall: downpour } : {});
    expect(life.motionStats.hardCaps).toBe(0);
    return {
      pace: leader.v! / leader.speed,
      gap: (leader.x - follower.x) / life.perMeter - VEHICLES.car.length,
      blind: life.blind(leader),
    };
  };
  const [rain, light, heavy] = [run(), run(0.55), run(1)] as const;
  expect(light).toEqual(rain);
  expect(rain.blind).toBe(false);
  expect(heavy.pace).toBeLessThan(rain.pace * 0.92);
  expect(heavy.gap).toBeGreaterThan(rain.gap * 1.2);
  expect(heavy.blind).toBe(true);
});

/** Who in the simulated city is startled by a bang, and the dogs that bark at night (life/barking.ts). */
import { METERS_PER_DEGREE } from '@atlas/shared';
import { lngLatToTile, tileToLngLat } from '../../raster/tile-space';
import { BARKING, type BarkingWorld } from '../barking';
import { CAR_ALARMS, type AlarmWorld } from '../car-alarms';
import { isUrgent, emergencyParked } from '../emergency';
import { heardIn, loudAt, type Noise } from '../noise';
import type { LngLatBounds } from '../procession';
import { sample } from '../random';
import { type LifeEnv, type Mover, type Parked, viewIn } from '../tile/actors';
import type { Flock } from '../tile/flock-shape';
import type { TileLife } from '../tile/tile-life';
import type { LifeWorld } from './life-world';
import { standsFree, tapPeople } from './taps';

/** How likely birds that sit near are to go up, and how long they take to make up their minds, s. */
const FLUSHED = { chance: 1.5, after: 0.5 } as const;
const TAG = 877;
/** What has an alarm when it is parked. */
const ALARMED = new Set<Parked['vehicle']>(['car', 'motorcycle']);

/** Birds that have heard it and are off in a moment; on `emojiClock`. */
export type Flushing = { life: TileLife; flock: Flock; due: number };

const metersFrom = (
  life: TileLife,
  { lng, lat }: { lng: number; lat: number },
  x: number,
  y: number,
) => {
  const at = lngLatToTile(life.tile, lng, lat);
  return Math.hypot(at.x - x, at.y - y) / life.perMeter;
};

/** What was heard since the last step reaches everybody, and what goes on because of it. */
export function hearNoises(
  world: LifeWorld,
  noises: readonly Noise[] = [],
  bounds: LngLatBounds | undefined,
  cellMeters: number,
  zoom = 19,
) {
  const clock = world.emojiClock;
  const alarms = alarmWorld(world, bounds);
  for (const noise of noises) {
    world.carAlarms.hear(alarms, noise, clock);
    for (const life of world.tiles.values())
      for (const flock of life.flocks) {
        if (!(flock.perched || flock.landed) || !world.owns(life, flock)) continue;
        const meters = metersFrom(life, noise, flock.x, flock.y);
        const own = sample(Math.round(flock.rank * 1e6), Math.round(clock * 10), TAG);
        if (own >= FLUSHED.chance * loudAt(noise, meters)) continue;
        if (world.flushing.some((one) => one.flock === flock)) continue;
        world.flushing.push({ life, flock, due: clock + heardIn(noise, meters) + FLUSHED.after * own }); // prettier-ignore
      }
  }
  world.carAlarms.step(alarms, clock);
  if (!world.flushing.length) return;
  world.flushing = world.flushing.filter(({ life, flock, due }) => {
    if (clock < due) return true;
    if (
      (flock.perched || flock.landed) &&
      life.flocks.includes(flock) &&
      standsFree(world, life, flock)
    )
      life.frighten(flock, flock, cellMeters, zoom);
    return false;
  });
}

const alarmWorld = (world: LifeWorld, bounds: LngLatBounds | undefined): AlarmWorld => ({
  cars(noise) {
    const found = [];
    for (const life of world.tiles.values()) {
      const inView = viewIn(life.tile, bounds, 0);
      for (const car of life.parked) {
        if (!ALARMED.has(car.vehicle) || !inView(car.x, car.y) || !world.owns(life, car)) continue;
        // One that is not there at this hour.
        if (car.slot && car.share! >= (world.lastLevels?.parking?.[car.slot] ?? Infinity)) continue;
        const meters = metersFrom(life, noise, car.x, car.y);
        if (meters < CAR_ALARMS.reach) found.push({ life, car, meters });
      }
    }
    return found;
  },
  ring: (car, from, until) => void (world.alarms ??= new WeakMap()).set(car, { from, until }),
  hush: (car) => void world.alarms?.delete(car),
  says: (life, car) => life.requestEmoji(car, 'driver', 'alarm', world.emojiClock),
  bothers(life, car, reach) {
    tapPeople(world, { at: tileToLngLat(life.tile, car) }, reach, 2, 'noisy');
  },
});

/** The visitor's click on a car whose alarm goes turns it off. */
export const hushAlarm = (world: LifeWorld, car: object) =>
  world.carAlarms.hush(alarmWorld(world, undefined), car, world.emojiClock);

/** The barking that goes round at night, and the howling at sirens. */
export function barkOn(
  world: LifeWorld,
  env: Pick<LifeEnv, 'sunAltitude' | 'rain'> | undefined,
  bounds: LngLatBounds | undefined,
  shown: boolean,
) {
  const middle = bounds &&
    shown && { lng: (bounds[0] + bounds[2]) / 2, lat: (bounds[1] + bounds[3]) / 2 };
  world.barking.step(barkingWorld(world), world.emojiClock, {
    middle: middle || undefined,
    dark: (env?.sunAltitude ?? 90) < BARKING.dark,
    rain: env?.rain ?? world.lastRain,
  });
}

const barkingWorld = (world: LifeWorld): BarkingWorld => ({
  dogNear(at, reach, not) {
    let best: { life: TileLife; dog: Mover } | undefined;
    for (const life of world.tiles.values()) {
      const from = lngLatToTile(life.tile, at.lng, at.lat);
      for (const dog of life.movers) {
        if (dog.kind !== 'dog' || not.has(dog)) continue;
        const far = Math.hypot(dog.x - from.x, dog.y - from.y) / life.perMeter;
        if (far >= reach || !standsFree(world, life, dog)) continue;
        [best, reach] = [{ life, dog }, far];
      }
    }
    return best;
  },
  houseNear(at, reach) {
    for (const life of world.tiles.values()) {
      const from = lngLatToTile(life.tile, at.lng, at.lat);
      if (!world.owns(life, from)) continue;
      const { obstacles, obstacleStarts, obstacleClosed } = life.geo;
      let nearest = reach * life.perMeter,
        found: { x: number; y: number } | undefined;
      obstacleStarts.forEach((start, i) => {
        if (!obstacleClosed[i]) return;
        const [x, y] = [obstacles[2 * start]!, obstacles[2 * start + 1]!];
        const far = Math.hypot(x - from.x, y - from.y);
        if (far < nearest) [nearest, found] = [far, { x, y }];
      });
      if (!found) return;
      const [lng, lat] = tileToLngLat(life.tile, found);
      return { lng, lat };
    }
    return;
  },
  off: ({ lng, lat }, east, north) => ({
    lng: lng + east / (METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180)),
    lat: lat + north / METERS_PER_DEGREE,
  }),
  sirens() {
    const found = [];
    for (const life of world.tiles.values())
      for (const mover of life.movers) {
        if (mover.kind !== 'vehicle' || !isUrgent(mover) || emergencyParked(mover)) continue;
        if (!world.owns(life, mover)) continue;
        const [lng, lat] = tileToLngLat(life.tile, mover);
        found.push({ mover, at: { lng, lat }, hx: mover.hx, hy: mover.hy });
      }
    return found;
  },
  dogsWithin(at, reach) {
    const found = [];
    for (const life of world.tiles.values()) {
      const from = lngLatToTile(life.tile, at.lng, at.lat);
      for (const dog of life.movers)
        if (
          dog.kind === 'dog' &&
          Math.hypot(dog.x - from.x, dog.y - from.y) < reach * life.perMeter &&
          standsFree(world, life, dog)
        )
          found.push({ life, dog });
    }
    return found;
  },
  bark({ life, dog }, seconds) {
    if (!life.engaged(dog)) life.wake(dog, world.clock);
    (world.barkUntil ??= new WeakMap()).set(dog, world.emojiClock + seconds);
    life.requestEmoji(dog, 'dog', 'bark', world.emojiClock, seconds);
  },
  howl({ life, dog }, seconds) {
    if (!life.engaged(dog)) {
      life.wake(dog, world.clock);
      if (life.canIdle(dog)) {
        dog.pause = seconds;
        world.howling.set(dog, world.emojiClock + seconds);
      }
    }
    life.requestEmoji(dog, 'dog', 'howl', world.emojiClock, seconds);
  },
});

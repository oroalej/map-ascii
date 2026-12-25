import { expect, it } from 'vitest';
import { activityLevels } from './config';
import { LifeLine, type LifeBuilder } from './geometry';
import type { Mover, TileLife } from './simulate';
import {
  driver,
  placeOf,
  spot,
  stepStreet,
  streetGeometry,
  streetPm,
  streetTile,
  streetWorld,
} from './testing/narrow-street';
import { worldTiles } from './testing/scenarios';

/** What someone who overtakes has in mind (passing.ts), where things change on the way. */
const isOut = (m: Mover) => m.maneuver?.shift !== undefined;
const paceOf = (m: Mover) => (m.v ?? 0) / streetPm;

it.each(['taken away', 'hidden', 'held'] as const)(
  'whoever is overtaken goes on as before once the other one is %s',
  (how) => {
    const { world, life, center } = streetWorld();
    const jeepney = driver(life, 'jeepney', -60, 1, 7, { rank: 0.1, v: 0 }),
      car = driver(life, 'car', -100, 1, 8, { rank: 0.6 });
    life.movers.push(jeepney, car);
    const site = {
      ...spot(-60, 4),
      kind: 'stop' as const,
      modes: 7,
      covered: true,
      queue: [],
      capacity: 6,
      hx: 1,
      hy: 0,
      road: 0,
      roadWidth: 6,
      direction: 1,
    };
    life.scenes.services.set(jeepney, { site, time: 1e3, boarded: 0, arriving: false });
    let gone = false;
    for (let i = 0; i < 20 * 14; i++) {
      stepStreet(world);
      if (gone || !isOut(car) || placeOf(life, car).y > 0) continue;
      gone = true;
      life.scenes.services.delete(jeepney);
      if (how === 'taken away') life.release(car);
      if (how === 'held') Object.assign(world, { inspection: { owner: car } });
      if (how === 'hidden') world.visible(18, { ...activityLevels(1), vehicle: 0.5 }, center);
    }
    expect(gone).toBe(true);
    if (how !== 'taken away') expect(placeOf(life, car).x).toBeLessThan(-50);
    expect(placeOf(life, jeepney).x).toBeGreaterThan(-40);
  },
);

it('gives up beside someone where whoever is ahead of them slows down', () => {
  const more = (b: LifeBuilder) =>
    b.line([spot(100, -100), spot(100), spot(100, 100)], LifeLine.roadMinor, 6);
  const { world, life } = streetWorld(streetGeometry({ ends: [-160, 100], more }));
  const ahead = driver(life, 'jeepney', -108, 1, 6, { rank: 0.1 }),
    passed = driver(life, 'car', -120, 1, 5, { rank: 0.1 }),
    m = driver(life, 'car', -140, 1, 8, { rank: 0.3 });
  life.movers.push(ahead, passed, m);
  let slowed = false,
    abreast = 0;
  for (let i = 0; i < 20 * 25; i++) {
    stepStreet(world);
    if (!isOut(m)) continue;
    if (!slowed && placeOf(life, m).y < 0) {
      slowed = true;
      ahead.speed = 2.5 * streetPm;
    }
    if (Math.abs(life.travelled(passed) - life.travelled(m)) < 3) abreast += 0.05;
  }
  expect(slowed).toBe(true);
  expect(abreast).toBeLessThan(6);
});

it('leaves a queue that pulls away alone, and never holds whom it does overtake at a crawl', () => {
  const run = (faster: number) => {
    const { world, life } = streetWorld();
    const queue = [-120, -129, -135.5, -142].map((at, i) =>
      driver(life, 'car', at, 1, i < 2 ? 7 : 7 + faster, { v: 0, rank: 0.23 }),
    );
    life.movers.push(...queue);
    let out = false;
    for (let i = 0; i < 20 * 16; i++) {
      stepStreet(world);
      out ||= queue.some(isOut);
    }
    return { out, x: placeOf(life, queue[1]!).x };
  };
  expect(run(0).out).toBe(false);
  const { out, x } = run(3);
  expect(out).toBe(true);
  expect(x).toBeGreaterThan(-75);
});

it('goes through with it over a change of zoom', () => {
  const run = (swap: boolean) => {
    const street = streetWorld(),
      { world } = street;
    let life: TileLife = street.life,
      since = 0,
      wrong = 0,
      stood = 0;
    const all = [
      driver(life, 'jeepney', -110, 1, 5.2),
      driver(life, 'car', -126, 1, 6.2),
      driver(life, 'car', 70, -1, 8),
    ];
    const [passed, m] = all as [Mover, Mover];
    life.movers.push(...all);
    for (let i = 0; i < 20 * 14; i++) {
      stepStreet(world);
      if (!since && m.maneuver?.kind === 'pass' && life.travelled(m) > life.travelled(passed) - 2) {
        since = i;
        if (swap) {
          const tile = { z: 15, x: streetTile.x >> 1, y: streetTile.y >> 1 };
          world.sync([{ key: 'parent', tile, life: streetGeometry({ tile }) }]);
          life = worldTiles(world).get('parent')!;
          expect(all.filter((one) => life.movers.includes(one))).toEqual(all);
          life.movers.splice(0, life.movers.length, ...all);
        }
      }
      if (!since) continue;
      if (life.offsetOf(m) < 0) wrong += 0.05;
      if ((m.v ?? 0) / life.perMeter < 0.3) stood += 0.05;
    }
    expect(since).toBeGreaterThan(0);
    return { wrong, stood };
  };
  const { wrong, stood } = run(true);
  expect(stood).toBe(0);
  expect(wrong).toBeCloseTo(run(false).wrong, 0);
});

it('is slower in the rain, as everyone is', () => {
  const [dry, wet] = [0, 1].map((rain) => {
    const { world, life } = streetWorld();
    const m = driver(life, 'car', -130, 1, 8, { rank: 0.3 });
    life.movers.push(driver(life, 'tricycle', -105, 1, 4, { rank: 0.1 }), m);
    let top = 0;
    for (let i = 0; i < 20 * 16; i++) {
      world.step(0.05, undefined, 18, undefined, undefined, { minutes: 720, rain });
      if (isOut(m)) top = Math.max(top, paceOf(m));
    }
    return top;
  });
  expect(wet).toBeGreaterThan(5);
  expect(wet! / dry!).toBeLessThan(0.9);
});

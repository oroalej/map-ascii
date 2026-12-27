import { describe, expect, it, vi } from 'vitest';
import { tileToLngLat } from '../raster/geometry';
import type { Cloudburst, TileShower } from './cloudburst';
import { RUN, SHELTER_DEPARTURE } from './config';
import { DRENCHED } from './drenched';
import { LifeBuilder, LifeLine } from './geometry';
import type { LifeHold } from './hold';
import { LocalScenes } from './interactions';
import { PETTING } from './petting';
import type { LifeWorld, Mover, Stall, Walker } from './simulate';
import { TARP } from './tarps';
import { birdFixture, birdLngLat } from './testing/bird-fixture';
import { continuityMover } from './testing/continuity';
import { petPointer } from './testing/pet-pointer';

const walker: Walker = {
  figure: 'adult',
  shirt: 0,
  umbrella: 1,
  canopy: 0,
  lateral: 0,
  back: 0,
  step: 0,
};

describe('where a cloud rains', () => {
  /** A path along y = 30 with a covered stop at x = 60, in meters; a cloud over x = 30. */
  const cloud: TileShower = { id: 1, x: 30, y: 30, reach: 12, rain: 1, wet: 1 };
  const setup = (stalls: Stall[] = []) => {
    const b = new LifeBuilder();
    const ends = [0, 200].map((x) => ({ x, y: 30 }));
    b.line(ends, LifeLine.path);
    b.site({ x: 60, y: 30 }, 2, 7, true);
    const scene = new LocalScenes(b.finish(), 1, 8, stalls);
    scene.clouds = [cloud];
    return scene;
  };
  const person = (x: number, umbrella = 1): Mover => ({
    ...{ kind: 'person', line: 0, from: 0, dir: 1, d: x, speed: 1, paint: 0, lane: 0, pause: 0 },
    ...{ rank: 0, x, y: 30, hx: 1, hy: 0, group: [{ ...walker, umbrella }] },
  });
  const run = (scene: LocalScenes, movers: Mover[], seconds: number) => {
    for (let t = 0; t < seconds; t += 0.1) scene.step(0.1, movers, { rain: 0 });
  };

  it('has only those with no umbrella inside run for cover', () => {
    const scene = setup();
    const [caught, dry, outside] = [person(30), person(30, 0.1), person(44)];
    expect([caught, dry, outside].map((m) => scene.caught(m))).toEqual([true, false, false]);
    expect(scene.dashPace(caught)).toBeGreaterThanOrEqual(RUN.dash[0]);
    expect(scene.dashPace(outside)).toBeUndefined();
  });

  it('keeps whoever reached cover outside it there while it rains, and then lets them go', () => {
    const scene = setup();
    const p = person(30);
    expect(scene.reserve(p, 0)).toBe(true);
    // They run all the way, also where it is dry.
    run(scene, [p], 7);
    expect(p.x).toBeGreaterThan(30 + 0.9 * 7 * RUN.dash[0]);
    run(scene, [p], 30);
    expect(scene.caught(p)).toBe(false);
    expect(scene.visits.get(p)?.state).toBe('shelter');

    scene.clouds = [{ ...cloud, rain: 0 }];
    run(scene, [p], 1);
    expect(scene.visits.get(p)?.state).toBe('shelter');
    run(scene, [p], SHELTER_DEPARTURE.last);
    expect(scene.visits.get(p)?.state).not.toBe('shelter');
  });

  it('lets them go once it is far off, however long it rains there', () => {
    const scene = setup();
    const p = person(30);
    scene.reserve(p, 0);
    run(scene, [p], 30);
    expect(scene.visits.get(p)?.state).toBe('shelter');
    scene.clouds = [{ ...cloud, x: 60 + RUN.shelter.reach + 40 }];
    run(scene, [p], 1 + SHELTER_DEPARTURE.last);
    expect(scene.visits.get(p)?.state).not.toBe('shelter');
  });

  it('finds them cover by themselves, soon', () => {
    const scene = setup();
    const [p, outside] = [person(30), person(75)];
    run(scene, [p, outside], 3);
    expect(scene.visits.get(p)).toMatchObject({ sheltering: true });
    expect(scene.visits.get(outside)?.sheltering).not.toBe(true);
  });

  it('covers the stalls under it, which sell nothing then', () => {
    const stall = { hx: 1, hy: 0, paint: 0, shirt: 0, side: 1 as const, rank: 0, y: 30 };
    const [under, beside] = [
      { ...stall, x: 30 },
      { ...stall, x: 100 },
    ];
    const scene = setup([under, beside]);
    run(scene, [], 0.1);
    expect([under, beside]).toMatchObject([{ covered: true }, { covered: false }]);
    expect(scene.purchase(under, [person(32)])).toBe(false);
    expect(scene.purchase(beside, [person(98)])).toBe(true);
    scene.clouds = [];
    // Its vendor waits for the last drops, and then folds the tarp away.
    run(scene, [], 0.1);
    expect(under).toMatchObject({ covered: true, tarp: { out: false } });
    run(scene, [], TARP.trust + TARP.late + TARP.wave.back + TARP.fold);
    expect([under, beside]).toMatchObject([{ covered: false }, { covered: false }]);
  });
});

describe('whoever a cloud catches', () => {
  const burst = (at: readonly [number, number], rain = 1): Cloudburst[] => [
    { id: 1, at, radiusM: 8, rain, wet: 1 },
  ];
  const step = (world: LifeWorld, showers: Cloudburst[], seconds = 0.1, hold?: LifeHold) => {
    for (let t = 0; t < seconds; t += 0.1)
      world.step(
        ...([0.1, undefined, 19, undefined, undefined, { rain: 0, minutes: 720 }, 1] as const),
        ...([
          1.8,
          1,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          { showers, hold },
        ] as const),
      );
  };
  const drawn = (f: ReturnType<typeof petPointer>, weather = { rain: 0, sunAltitude: 0 }) =>
    f.world.visible(19, 1, f.at(), weather);
  /** Alone on the path, `off` m from the dog that isn't there. */
  const alone = (f: ReturnType<typeof petPointer>, ...offs: number[]) => {
    const { life } = f;
    life.movers.length = 0;
    for (const off of offs) {
      const m = continuityMover(life, f.pet.x + off * life.perMeter, 'person');
      Object.assign(m, { speed: life.perMeter, v: life.perMeter });
      life.movers.push(Object.assign(m, { group: [{ ...walker }] }));
    }
    return life.movers as (Mover & { group: Walker[] })[];
  };

  it('has people hurry out of it, and a few of them complain, once', () => {
    const f = petPointer('dog');
    const people = alone(f, -4, -2, 0, 2, 4, 40);
    const [hurry, ask] = [vi.spyOn(f.life, 'hurry'), vi.spyOn(f.life, 'requestEmoji')];
    const from = people.map(({ x }) => x);
    step(f.world, burst(f.at()), 1.5);
    const went = people.map(({ x }, i) => (x - from[i]!) / f.life.perMeter);
    for (const far of went.slice(0, 5)) expect(far).toBeGreaterThan(1.5 * went[5]!);
    expect(hurry).toHaveBeenCalledTimes(5);
    expect(ask).toHaveBeenCalledTimes(DRENCHED.complain);
    expect(ask.mock.calls[0]!.slice(1, 3)).toEqual(['person', 'rained']);
  });

  it('opens umbrellas under it only, and closes them when it is over', () => {
    const f = petPointer('dog');
    const people = alone(f, 0, 30);
    // Someone who has one with them in the rain, but not for the sun.
    for (const m of people) m.group[0]!.umbrella = 0.5;
    const open = () => drawn(f).map(({ people }) => people![0]!.figure === 'umbrella');
    expect(open()).toEqual([false, false]);
    const over = burst(f.at());
    for (let i = 0; i < 30; i++) {
      step(f.world, over);
      open();
    }
    expect(open()).toEqual([true, false]);
    for (let i = 0; i < 30; i++) {
      step(f.world, []);
      open();
    }
    expect(open()).toEqual([false, false]);
  });

  it('sends a cat running, once', () => {
    const f = petPointer('cat');
    f.stream.catRng = () => 0.9;
    const bolt = vi.spyOn(f.life, 'bolt');
    const [from, over] = [f.pet.x, burst(f.at(1))];
    step(f.world, over, 5);
    expect(bolt).toHaveBeenCalledTimes(1);
    expect(from - f.pet.x).toBeGreaterThan(8 * f.life.perMeter);
  });

  it('has a dog stop and shake itself when it is caught, and again when it is over', () => {
    const f = petPointer('dog');
    f.stream.dogRng = () => 0.9;
    const shakes = () => drawn(f).map(({ shakes }) => !!shakes)[0];
    const at = f.at();
    step(f.world, burst(at));
    expect([shakes(), f.pet.pause > 0]).toEqual([true, true]);
    step(f.world, burst(at), DRENCHED.shake);
    expect(shakes()).toBe(false);
    step(f.world, burst(at, 0));
    expect(shakes()).toBe(true);
    step(f.world, burst(at, 0), DRENCHED.shake);
    expect(shakes()).toBe(false);
    // One that is far enough away never does.
    const other = petPointer('dog');
    step(other.world, burst(other.at(30)));
    expect(drawn(other)[0]!.shakes).toBeUndefined();
  });

  it('has wheels throw up water where the ground is wet, also after the rain', () => {
    const f = petPointer('dog');
    f.life.movers.length = 0;
    for (const off of [0, 40])
      f.life.movers.push(continuityMover(f.life, f.pet.x + off * f.life.perMeter));
    const at = f.at();
    step(f.world, burst(at, 0));
    expect(drawn(f).map(({ speed }) => speed !== undefined)).toEqual([true, false]);
    step(f.world, []);
    expect(drawn(f).map(({ speed }) => speed !== undefined)).toEqual([false, false]);
  });

  it('leaves those alone that somebody has a hand on', () => {
    const f = petPointer('dog');
    drawn(f);
    f.world.inspection!.held = (owner) => owner === f.pet;
    step(f.world, burst(f.at()));
    expect(drawn(f)[0]!.shakes).toBeUndefined();
  });

  it('lets a cat lie that is petted, also once let go, until it gets up', () => {
    const f = petPointer('cat');
    const [at, who] = [f.at(), drawn(f)[0]!.inspectionId!];
    const hold = { id: 1, act: 'pet', who, at, pointer: 'mouse' } as const;
    const [bolt, from] = [vi.spyOn(f.life, 'bolt'), f.pet.x];
    step(f.world, burst(at), 2, hold);
    step(f.world, burst(at), PETTING.after - 0.3, { ...hold, done: 'down' });
    expect([f.pet.x, f.pet.lying]).toEqual([from, true]);
    expect(bolt).not.toHaveBeenCalled();
    step(f.world, burst(at), 1);
    expect(bolt).toHaveBeenCalledOnce();
  });

  it('puts up the birds that sit there, and no others', () => {
    for (const [off, up] of [
      [0, true],
      [30, false],
    ] as const) {
      const f = birdFixture('pigeon');
      f.flock.landed = true;
      const frighten = vi.spyOn(f.life, 'frighten');
      step(f.world, burst(birdLngLat(20 + off, 0)), 0.3);
      expect(frighten).toHaveBeenCalledTimes(up ? 1 : 0);
      expect(f.flock.landed).toBe(!up);
    }
  });

  it('forgets the cloud with its last drop, in every tile', () => {
    const f = petPointer('dog');
    step(f.world, burst(tileToLngLat(f.life.tile, f.pet)));
    expect(f.life.scenes.clouds).toHaveLength(1);
    step(f.world, []);
    expect(f.life.scenes.clouds).toEqual([]);
  });
});

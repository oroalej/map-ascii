import { describe, expect, it } from 'vitest';
import { DOG, HEAT, PET_COMPANY, PET_HOME } from './config';
import { bodiesOverlap } from './occupancy';
import { chooseHome, homeReach, homeward, petHabit, withinGround } from './pet-habits';
import { plainHabit } from './pet-motion';
import type { Mover } from './simulate';
import { addPet, petPointer } from './testing/pet-pointer';

const dt = 0.1;
const steps = (minutes: number) => (minutes * 60) / dt;
const animal = (kind: 'dog' | 'cat', x: number, more: Partial<Mover> = {}) =>
  ({
    kind,
    rank: 0.4,
    x,
    y: 0,
    hx: 1,
    hy: 0,
    pause: 0,
    walked: 0,
    line: 0,
    dir: 1,
    ...more,
  }) as Mover;
const home = { x: 0, y: 0, outings: 0 };

/** One animal on a long path for `minutes`, and how it kept to its home. */
function roam(kind: 'dog' | 'cat', minutes: number, rank: number) {
  const f = petPointer(kind);
  const { perMeter } = f.life;
  f.pet.rank = rank;
  const from = f.pet.x;
  let furthest = 0,
    total = 0,
    rests = 0,
    restsNear = 0,
    quickest = 0,
    flips = 0;
  let was = f.life.pose(f.pet);
  let { hx } = f.pet;
  for (let i = 0; i < steps(minutes); i++) {
    f.step(undefined, undefined, dt);
    const pose = f.life.pose(f.pet);
    const away = Math.abs(f.pet.x - from) / perMeter;
    furthest = Math.max(furthest, away);
    total += away;
    if (f.pet.pause > 0) {
      rests++;
      if (away <= 1.5 * PET_HOME[kind].near) restsNear++;
    }
    quickest = Math.max(quickest, Math.hypot(pose.x - was.x, pose.y - was.y));
    if (f.pet.hx !== hx && (!f.pet.turning || pose.hx * was.hx < 0.5)) flips++;
    ({ hx } = f.pet);
    was = pose;
  }
  // Never faster than a trot, and round on the spot rather than flipped about.
  expect(quickest).toBeLessThanOrEqual(DOG.trot.speed * perMeter * dt + 1e-6);
  expect(flips).toBe(0);
  const { outings } = f.pet.home!;
  return { furthest, mean: total / steps(minutes), restsNear: restsNear / rests, outings };
}

describe('a home spot', () => {
  it.each([0.1, 0.8])('keeps a dog of rank %s to its own ground', (rank) => {
    const dog = roam('dog', 12, rank);
    // It overshoots by no more than the stop it turns round in.
    expect(dog.furthest).toBeLessThan(PET_HOME.dog.range[1] + 5);
    expect(dog.furthest).toBeGreaterThan(PET_HOME.dog.range[0] * 0.8);
    expect(dog.outings).toBeGreaterThan(1);
  });

  it('keeps a cat closer, resting about its own spot', () => {
    const cat = roam('cat', 25, 0.3);
    expect(cat.furthest).toBeLessThan(PET_HOME.cat.range[1] + 5);
    expect(cat.mean).toBeLessThan(PET_HOME.cat.range[0]);
    expect(cat.restsNear).toBeGreaterThan(0.35);
    expect(cat.outings).toBeGreaterThan(0);
  });

  it('is where it was placed, or by a cart or tree close by on its own line', () => {
    const coords = [0, 0, 1000, 0];
    const at = (kind: string, x: number, y: number) =>
      chooseHome(animal('cat', 100), coords, 0, 1, [{ kind, x, y }], 1);
    expect(at('rest', 108, 3)).toMatchObject({ x: 108, y: 0 });
    expect(at('shade', 88, 4)).toMatchObject({ x: 88, y: 0 });
    // Another kind of place, one off its line, and one too far along it.
    for (const other of [at('stop', 108, 3), at('rest', 108, 9), at('shade', 130, 0)])
      expect(other).toMatchObject({ x: 100, y: 0 });
  });

  it('draws it home at junctions when far out, and nowhere in particular when near', () => {
    const out = (x: number, back?: number) => animal('dog', x, { home: { ...home, back } });
    expect(homeward(out(8), -1, 0, 1)).toBe(1);
    expect(homeward(animal('dog', 500), -1, 0, 1)).toBe(1);
    const reach = homeReach(out(0), home);
    expect(homeward(out(reach), -1, 0, 1)).toBeGreaterThan(20);
    expect(homeward(out(reach), 1, 0, 1)).toBeLessThan(0.05);
    expect(homeward(out(reach), 0, 1, 1)).toBeCloseTo(1);
    expect(homeward(out(12, 0), -1, 0, 1)).toBeGreaterThan(20);
    expect(withinGround(out(0), { x: 50, y: 0 }, 1)).toBe(true);
    expect(withinGround(out(0), { x: 90, y: 0 }, 1)).toBe(false);
  });

  it('turns it for home, but not again within a few steps, and settles for close enough', () => {
    const m = animal('dog', 70, { home });
    const habit = () => petHabit(m, 1, undefined, false, plainHabit());
    expect(habit()).toMatchObject({ turn: true, stray: 0 });
    expect(m.home!.back).toBe(0);
    // Just turned back from a dead end: it walks further each time before it tries again.
    m.turnedAt = 0;
    for (const back of [0, 1, 2, 3, 9]) {
      m.home = { ...home, back };
      const walk = PET_HOME.turnWalkM * 2 ** Math.min(back, 3);
      m.walked = walk - 1;
      expect(habit().turn).toBe(false);
      m.walked = walk;
      expect(habit().turn).toBe(true);
    }
    m.x = 1.4 * PET_HOME.dog.near;
    m.home = { ...home, back: 1 };
    expect(habit().arrived).toBe(false);
    m.home = { ...home, back: 2 };
    expect(habit().arrived).toBe(true);
    expect(m.home).toEqual({ x: 0, y: 0, outings: 1 });
  });

  it('brings a dog back after the cursor led it off', () => {
    const f = petPointer('dog');
    const { perMeter } = f.life;
    const from = f.pet.x;
    for (let i = 0; i < 400; i++) f.step(f.at(9), 0, dt);
    const led = (f.pet.x - from) / perMeter;
    expect(led).toBeGreaterThan(PET_HOME.dog.range[1]);
    let closest = led;
    for (let i = 0; i < steps(6); i++) {
      f.step(undefined, undefined, dt);
      closest = Math.min(closest, Math.abs(f.pet.x - from) / perMeter);
    }
    expect(f.pet.home).toMatchObject({ x: from });
    expect(closest).toBeLessThan(PET_HOME.dog.near);
  });

  it('replays the same way', () => {
    const [a, b] = [petPointer('dog'), petPointer('dog')];
    for (let i = 0; i < steps(3); i++) {
      a.step(undefined, undefined, dt);
      b.step(undefined, undefined, dt);
    }
    expect(a.pet).toEqual(b.pet);
  });
});

describe('the hours', () => {
  it('has dogs lie about in the heat and trot when it is cool, and cats up at night', () => {
    const at = (kind: 'dog' | 'cat', minutes: number | undefined, hot = false) => {
      const m = animal(kind, 0, { home });
      return petHabit(m, 1, minutes, hot, plainHabit());
    };
    const plain = at('dog', undefined);
    const noon = at('dog', HEAT.hours[0], true),
      evening = at('dog', 1080);
    expect(noon.rest).toBeGreaterThan(1.5 * plain.rest);
    expect(noon.trot).toBeLessThan(1);
    expect(evening.rest).toBeLessThan(plain.rest);
    expect(evening.trot).toBeGreaterThan(1);
    // Midday without the sun is an ordinary hour.
    expect(at('dog', HEAT.hours[0]).rest).toBe(plain.rest);
    for (const minutes of [300, 1080, 1430, 60])
      expect(at('cat', minutes).rest).toBeLessThan(at('cat', 720).rest);
  });
});

describe('company', () => {
  it('stops two dogs that meet for a sniff, then lets them pass', () => {
    const f = petPointer('dog');
    const { life, pet } = f;
    const { perMeter } = life;
    const other = addPet(life, pet, 12, 0);
    Object.assign(other, { dir: -1, from: 1, d: life.geo.coords[2]! - other.x, hx: -1 });
    f.stream.dogRng = () => 0.5;
    let together = 0,
      overlaps = 0,
      gap = Infinity;
    for (let i = 0; i < 400; i++) {
      f.step(undefined, undefined, dt);
      const [a, b] = [life.groundBodies(pet)[0]!, life.groundBodies(other)[0]!];
      if (bodiesOverlap(a, b, 0)) overlaps++;
      if (pet.pause <= 0 || other.pause <= 0 || pet.x > other.x) continue;
      together += dt;
      gap = Math.min(gap, (other.x - pet.x) / perMeter);
    }
    expect(overlaps).toBe(0);
    expect(together).toBeGreaterThan(1);
    expect(gap).toBeLessThan(PET_COMPANY.meetM);
    expect(pet.x).toBeGreaterThan(other.x);
    expect([pet.metAt, other.metAt].every((at) => at !== undefined)).toBe(true);
  });

  it('has a dog trot after someone passing its home, keep behind, then lose interest', () => {
    const f = petPointer('dog');
    const { life, pet } = f;
    const { perMeter } = life;
    const { group, ...body } = addPet(life, pet, 4, 0);
    life.movers.pop();
    const person: Mover = { ...body, kind: 'person', speed: 1.3 * perMeter, v: 1.3 * perMeter };
    person.group = group ?? [
      { figure: 'adult', shirt: 0, umbrella: 1, canopy: 0, lateral: 0, back: 0, step: 0 },
    ];
    life.movers.push(person);
    f.stream.dogRng = () => 0.5;
    const company = life as unknown as { petCompany: { rng: () => number } };
    company.petCompany.rng = () => 0;
    (life as unknown as { walkerRng: () => number }).walkerRng = () => 1;
    let quickest = 0,
      closest = Infinity;
    for (let i = 0; i < 300 && pet.metAt === undefined; i++) {
      f.step(undefined, undefined, dt);
      quickest = Math.max(quickest, pet.v ?? 0);
      closest = Math.min(closest, (person.x - pet.x) / perMeter);
    }
    // Its own walk is slower than theirs.
    expect(pet.speed).toBeLessThan(person.speed);
    expect(quickest).toBeGreaterThan(person.speed);
    expect(closest).toBeGreaterThan(PET_COMPANY.follow.closeM);
    expect(pet.metAt).toBeGreaterThan(PET_COMPANY.follow.metres[0] * 0.9);
    for (let i = 0; i < 200; i++) f.step(undefined, undefined, dt);
    expect((person.x - pet.x) / perMeter).toBeGreaterThan(8);
  });
});

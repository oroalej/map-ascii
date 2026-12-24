import { describe, expect, it } from 'vitest';
import { DAZZLE, type LifeLight } from './dazzle';
import type { LifeHold } from './hold';
import type { Mover, Walker } from './simulate';
import { continuityMover } from './testing/continuity';
import { addPet, petPointer } from './testing/pet-pointer';

type Rig = ReturnType<typeof petPointer>;
const light = (f: Rig, off = 3, quick?: true): LifeLight => ({
  at: f.at(off, 4),
  radiusM: 16,
  ...(quick && { quick }),
});
const run = (f: Rig, seconds: number, shone?: LifeLight, hold?: LifeHold) => {
  for (let i = 0; i < Math.round(seconds * 10); i++)
    f.step(undefined, undefined, 0.1, undefined, 0, hold, shone);
};
const shown = ({ world, at }: Rig) => world.visible(19, 1, at());
const pose = (f: Rig) => shown(f).find(({ kind }) => kind === 'cat')?.rest;
const mood = (f: Rig, m: Mover = f.pet) => f.world.emojiMemory.cue(m)?.mood;
const strolling = (kind: 'cat' | 'dog' = 'cat') => {
  const f = petPointer(kind);
  f.stream.catRng = f.stream.dogRng = () => 0.9;
  run(f, 0.5);
  return f;
};

describe('a cat in the flashlight', () => {
  it('starts, stares at most so long, and goes on with what it did', () => {
    const f = strolling();
    const on = light(f);
    f.step(undefined, undefined, 0.1, undefined, 0, undefined, on);
    expect([pose(f), mood(f)]).toEqual(['hop', 'scared']);
    const x = f.pet.x;
    run(f, 0.4, on);
    expect(pose(f)).toBe('stare');
    run(f, DAZZLE.cat.stares - 1, on);
    expect([pose(f), f.pet.x]).toEqual(['stare', x]);
    run(f, 1.5, on);
    // It walks on, in the light as it is, and minds none for a while.
    expect(pose(f)).toBeUndefined();
    expect(f.pet.x).not.toBe(x);
    run(f, DAZZLE.cat.calm - 3, light(f));
    expect(pose(f)).toBeUndefined();
    run(f, 4);
    f.step(undefined, undefined, 0.1, undefined, 0, undefined, light(f));
    expect(pose(f)).toBe('hop');
  });

  it('keeps grooming or resting afterwards, for as long as it had left', () => {
    const f = strolling();
    Object.assign(f.pet, { pause: 9, grooming: true });
    run(f, 2, light(f));
    expect(pose(f)).toBe('stare');
    // The light goes, and it stares after it for a moment.
    run(f, DAZZLE.cat.after + 0.2);
    expect(pose(f)).toBe('groom');
    expect(f.pet.pause).toBeGreaterThan(8);
  });

  it('bolts from a light that goes fast near it, once it has had its fright', () => {
    const f = strolling();
    const x = f.pet.x;
    run(f, DAZZLE.cat.stands - 0.2, light(f, 3, true));
    expect(f.pet.x).toBe(x);
    run(f, 1.5, light(f, 3, true));
    expect(Math.abs(f.pet.x - x)).toBeGreaterThan(3 * f.life.perMeter);
    // One that goes fast somewhere else is nothing to it.
    const g = strolling();
    run(g, 1, light(g));
    const { x: stays } = g.pet;
    run(g, 0.5, { ...light(g, 60, true) });
    expect([g.pet.x, pose(g)]).toEqual([stays, 'stare']);
  });

  it('is petted all the same, and minds no light from a friend', () => {
    const f = strolling();
    const on = light(f);
    run(f, 1, on);
    const who = shown(f).find(({ kind }) => kind === 'cat')!.inspectionId!;
    const hold: LifeHold = { id: 1, act: 'pet', who, at: f.at(), pointer: 'mouse' };
    run(f, 2, on, hold);
    expect(f.world.holdReceipt).toEqual({ id: 1, state: 'held' });
    expect([pose(f), mood(f)]).toEqual(['purr', 'love']);
    run(f, 0.1, on, { ...hold, done: 'down' });
    run(f, DAZZLE.cat.calm + 6, on);
    expect(['hop', 'stare']).not.toContain(pose(f));
  });

  it('runs when it is clicked while it stares', () => {
    const f = strolling();
    run(f, 1, light(f));
    const x = f.pet.x;
    const tap = f.tap();
    f.step(undefined, undefined, 0.1, [tap], 0, undefined, light(f));
    run(f, 1, light(f));
    expect(Math.abs(f.pet.x - x)).toBeGreaterThan(2 * f.life.perMeter);
  });

  it('is only the one it falls on', () => {
    const f = strolling();
    const other = addPet(f.life, f.pet, 40, 0.2);
    run(f, 1, light(f));
    const cats = shown(f).filter(({ kind }) => kind === 'cat');
    expect(cats.map(({ rest }) => rest)).toEqual(['stare', undefined]);
    expect(mood(f, other)).toBeUndefined();
  });
});

describe('people in the flashlight', () => {
  const walker: Walker = {
    ...({ figure: 'adult', shirt: 0, umbrella: 1, canopy: 0 } as const),
    ...{ lateral: 0, back: 0, step: 0 },
  };
  /** People on the path `offs` m from the middle of the light, who hardly get on. */
  const crowd = (...offs: number[]) => {
    const f = petPointer('cat');
    f.life.movers.length = 0;
    const people = offs.map((off) => {
      const m = continuityMover(f.life, f.pet.x + off * f.life.perMeter, 'person');
      return Object.assign(m, { speed: 0.01 * f.life.perMeter, group: [{ ...walker }] });
    });
    f.life.movers.push(...people);
    return { f, people };
  };
  const minds = ({ f, people }: ReturnType<typeof crowd>) => people.map((m) => mood(f, m));

  it('minds after a while, and shades their eyes, one of them at a time', () => {
    const rig = crowd(-4, 0, 4);
    const { f } = rig;
    const on = light(f, 0);
    run(f, DAZZLE.person.after - 0.3, on);
    expect(minds(rig)).toEqual([undefined, undefined, undefined]);
    run(f, 0.8, on);
    expect(minds(rig).filter(Boolean)).toEqual(['sideeye']);
    expect(shown(f).filter(({ brace }) => brace)).toHaveLength(1);
    const first = minds(rig).findIndex(Boolean);
    run(f, DAZZLE.person.apart - 1.5, on);
    expect(shown(f).filter(({ brace }) => brace)).toHaveLength(0);
    run(f, 2, on);
    expect(shown(f).filter(({ brace }) => brace)).toHaveLength(1);
    // The next one, who has had it on them for longer.
    expect(shown(f).findIndex(({ brace }) => brace)).not.toBe(first);
  });

  it('leaves alone whoever it only passes over, and whoever is at something', () => {
    const passed = crowd(0);
    for (let i = 0; i < 4; i++) {
      run(passed.f, 1.5, light(passed.f, 0));
      run(passed.f, 0.2);
    }
    expect(minds(passed)).toEqual([undefined]);
    const busy = crowd(0);
    const { x, y } = busy.people[0]!;
    busy.f.life.scenes.visits.set(busy.people[0]!, {
      ...{ site: { kind: 'rest', x, y, hx: 0, hy: 1, queue: [busy.people[0]!] }, state: 'rest' },
      ...{ path: [], trail: [{ x, y }], next: 0, time: 60, seat: 0, sheltering: false, blocked: 0 },
    } as unknown as Parameters<typeof busy.f.life.scenes.visits.set>[1]);
    run(busy.f, 4, light(busy.f, 0));
    expect(minds(busy)).toEqual([undefined]);
  });
});

it('changes nothing where it does not fall, and is forgotten when it is over', () => {
  const far = (shone: boolean) => {
    const f = strolling();
    const other = addPet(f.life, f.pet, -9, 0.2);
    run(f, 6, shone ? { ...light(f), at: f.at(300) } : undefined);
    return JSON.stringify([f.pet, other]);
  };
  expect(far(true)).toBe(far(false));
  // A dog has eyes for it, but goes on.
  const dog = (shone: boolean) => {
    const f = strolling('dog');
    run(f, 6, shone ? light(f) : undefined);
    return JSON.stringify(f.pet);
  };
  expect(dog(true)).toBe(dog(false));
  const f = strolling();
  run(f, 1, light(f));
  const { world } = f as unknown as { world: { dazzle?: object } };
  expect(world.dazzle).toBeDefined();
  run(f, DAZZLE.cat.calm + 3);
  expect(world.dazzle).toBeUndefined();
});

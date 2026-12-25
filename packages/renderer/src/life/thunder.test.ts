import { expect, it, vi } from 'vitest';
import type { Mover } from './simulate';
import { continuityMover } from './testing/continuity';
import { addPet, petPointer } from './testing/pet-pointer';
import { Thunder, THUNDER } from './thunder';

/** A dog in the middle of the view and others so many meters along, all lying down. */
function yard(...along: number[]) {
  const f = petPointer('dog');
  const { world, life, pet, at } = f;
  const dogs = [pet, ...along.map((meters) => addPet(life, pet, meters, 0))];
  for (const dog of dogs) Object.assign(dog, { lying: true, pause: 60 });
  const [lng, lat] = at();
  const [west, south, east, north] = [lng - 0.001, lat - 0.001, lng + 0.001, lat + 0.001];
  const step = (thunder?: number, zoom = 19, bolt = false) => {
    world.setEmojiView([zoom, 1, [lng, lat]]);
    const weather = { rain: 0, minutes: 720, thunder, bolt };
    world.step(0.05, undefined, zoom, [west, south, east, north], undefined, weather, 1);
  };
  const asked = vi.spyOn(life, 'requestEmoji');
  /** Who has barked so far, and how long after the thunder. */
  const barks = () =>
    asked.mock.calls
      .filter(([, , mood]) => mood === 'bark')
      .map(([dog, , , , , delay]) => ({ dog: dogs.indexOf(dog as Mover), delay: delay! }));
  // The first look at the map.
  step();
  return { ...f, dogs, step, barks };
}

it('tells a new thunder from the last one, and from the one that rolls when the map opens', () => {
  const heard = (...strikes: (number | undefined)[]) => {
    const thunder = new Thunder();
    return strikes.map((strike) => thunder.comes(strike));
  };
  expect(heard(undefined, 4, 4, undefined, 4, 5)).toEqual([false, true, false, false, false, true]);
  expect(heard(4, 4, undefined, 5)).toEqual([false, false, false, true]);
});

it('gets a sleeping dog up to bark, once a strike', () => {
  const { world, life, pet, step, barks } = yard();
  const wake = vi.spyOn(life, 'wake');
  step();
  expect([pet.lying, barks()]).toEqual([true, []]);
  step(1);
  expect(pet).toMatchObject({ lying: false, pause: 0 });
  expect(barks()).toEqual([{ dog: 0, delay: THUNDER.after }]);
  for (let i = 0; i < 20; i++) step(1);
  expect(world.emojiMemory.cue(pet)?.mood).toBe('bark');
  expect(barks()).toHaveLength(1);
  step(2);
  expect(barks()).toHaveLength(2);
  expect(wake).toHaveBeenCalledTimes(2);
});

it('lets the nearest to the middle of the view bark in turn, and no more than a few', () => {
  const { step, barks } = yard(40, -4, 12, 20, -30, 60, 8);
  step(1);
  expect(barks().map(({ dog }) => dog)).toEqual([0, 2, 7, 3, 4, 5]);
  const delays = barks().map(({ delay }) => delay);
  expect(delays).toEqual([...delays].sort((a, b) => a - b));
  expect(delays.at(-1)).toBeLessThan(2);
});

it('leaves a dog alone that somebody has a hand on, and one where it rests or shelters', () => {
  const { world, life, dogs, restAtStall, step, barks } = yard(5);
  world.inspection!.held = (owner) => owner === dogs[1];
  restAtStall();
  step(1);
  expect(barks().map(({ dog }) => dog)).toEqual([0]);
  expect(life.scenes.visits.get(dogs[0]!)?.state).toBe('rest');
  expect(dogs[1]!.lying).toBe(true);
});

it('stirs no dog that is too far down to be drawn', () => {
  const { pet, step, barks } = yard();
  step(1, 16);
  expect([pet.lying, barks()]).toEqual([true, []]);
});

it('startles the people nearest to a bolt that strikes right here, and nobody by a far one', () => {
  const { world, life, pet, at, step } = yard();
  world.enableTaps();
  const people = [30, 4, 12, 20, 70].map((meters) => {
    const person = addPet(life, pet, meters, 0);
    return Object.assign(person, { kind: 'person', group: continuityMover(life, 0).group });
  });
  const asked = vi.spyOn(life, 'requestEmoji');
  const startled = () =>
    asked.mock.calls
      .filter(([, , mood]) => mood === 'scared')
      .map(([who]) => people.indexOf(who as (typeof people)[number]));
  const look = () => world.visible(19, 1, at());
  look();
  step(1);
  expect(startled()).toEqual([]);
  look();
  step(2, 19, true);
  expect(startled()).toEqual([1, 2, 3]);
  look();
  step(2, 19, true);
  expect(startled()).toHaveLength(THUNDER.people);
});

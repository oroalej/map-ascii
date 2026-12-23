import { expect, it } from 'vitest';
import { petPointer } from './testing/pet-pointer';
import { POINTER } from './config';
import { PETTING } from './petting';
import type { CursorGust } from './pointer';

type Pet = ReturnType<typeof petPointer>;
/** The mouse gets there in a hurry, which is what a resting cat runs from. */
const dart = (f: Pet, pointer?: readonly [number, number]) =>
  f.step(pointer, undefined, 0.1, undefined, 1);

it.each([false, true])(
  'bolts from rest/groom=%s, reverses safely and delivers first fear',
  (grooming) => {
    const f = petPointer('cat');
    f.pet.pause = 20;
    f.pet.grooming = grooming;
    const pointer = f.at(1);
    dart(f, pointer);
    expect(f.pet.pause).toBe(0);
    expect(f.pet.grooming).toBe(false);
    expect(f.pet.hx).toBe(-1);
    const start = f.pet.x;
    f.stream.catRng = () => 0; // Ambient idle must not interrupt the flee episode.
    dart(f, pointer);
    expect(f.pet.x).toBeLessThan(start);
    for (let i = 0; i < 4; i++) dart(f, pointer);
    expect(f.life.emoji.cue(f.pet)?.mood).toBe('scared');
    expect(f.life.roadTerrain.access.allows(f.life.groundBodies(f.pet))).toBe(true);
    for (let i = 0; i < POINTER.fleeSeconds * 10; i++) dart(f, pointer);
    expect(f.pet.pause).toBeGreaterThan(0);
    f.step(undefined);
    expect(f.pet.pause).toBeGreaterThan(0);
  },
);

it('rearms only after leaving reach and clears the physical episode on pointer leave', () => {
  const f = petPointer('cat');
  f.pet.pause = 20;
  dart(f, f.at(1));
  f.step();
  f.stream.catRng = () => 0;
  f.step();
  expect(f.pet.pause).toBeGreaterThan(0);
  const before = f.pet.x;
  dart(f, f.at(1));
  expect(f.pet.pause).toBe(0);
  expect(f.pet.x).not.toBe(before);
});

it('preserves pointer-free state and keeps observer admission independent of physics', () => {
  const a = petPointer('cat'),
    b = petPointer('cat', false);
  a.pet.pause = b.pet.pause = 20;
  for (let i = 0; i < 40; i++) {
    const pointer = i < 20 ? a.at(1) : undefined;
    dart(a, pointer);
    dart(b, pointer);
    expect(b.pet).toEqual(a.pet);
  }
});

it.each(['on its walk', 'at a stall'])('lets a mouse that comes softly near %s', (where) => {
  const f = petPointer('cat');
  f.pet.pause = 20;
  if (where === 'at a stall') f.restAtStall();
  f.step(f.at(1), undefined, 0.1, undefined, PETTING.startles);
  expect(f.pet.pause).toBeGreaterThan(0);
  dart(f, f.at(1));
  expect(f.pet.pause).toBe(0);
});

it.each([
  ['over it', 0, true],
  ['far away', 300, false],
])('minds a gust that rolls %s: %s m off', (_where, off, bolts) => {
  const f = petPointer('cat');
  Object.assign(f.pet, { pause: 20, grooming: true });
  const gust: CursorGust = { lngLat: f.at(off), dir: [1, 0], strength: 1.2, radiusM: 10, roll: 1 };
  for (let i = 0; i < 5; i++) f.step(f.at(0.5), undefined, 0.1, undefined, gust);
  expect(f.pet.pause === 0).toBe(bolts);
  expect(f.life.emoji.cue(f.pet)?.mood === 'scared').toBe(bolts);
});

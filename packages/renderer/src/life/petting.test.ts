import { expect, it } from 'vitest';
import type { LifeHold } from './hold';
import { PETTING } from './petting';
import { STARTLE } from './startle';
import { continuityTile, right } from './testing/continuity';
import { petPointer } from './testing/pet-pointer';
import { LifeLine } from './geometry';

type Pet = ReturnType<typeof petPointer>;
type At = readonly [number, number];
const drawn = ({ world, at }: Pet) =>
  world.visible(19, 1, at()).find(({ kind }) => kind === 'cat' || kind === 'dog')!;
const mood = (f: Pet) => f.world.emojiMemory.cue(f.pet)?.mood;
/** Runs so many seconds with a hold on, or without. */
const run = (f: Pet, seconds: number, hold?: LifeHold, pointer?: At, strength = 0) => {
  for (let i = 0; i < seconds * 10; i++) f.step(pointer, undefined, 0.1, undefined, strength, hold);
  return f.world.holdReceipt;
};
const hand = (f: Pet, pointer = 'mouse', id = 1): LifeHold => ({
  id,
  act: 'pet',
  who: drawn(f).inspectionId!,
  at: f.at(),
  pointer,
});
const click = (f: Pet) => {
  const tap = f.tap();
  f.step(undefined, undefined, 0.1, [tap]);
  return f.world.tapReceipts![0]!.reply;
};
const strolling = (kind: 'cat' | 'dog') => {
  const f = petPointer(kind);
  f.stream.catRng = f.stream.dogRng = () => 0.9;
  f.step();
  return f;
};
/** Nothing is left behind once it is all over. */
const forgotten = ({ world }: Pet) => {
  const { still, petting, called } = world as unknown as {
    still: Map<unknown, number>;
    petting: { fond: Map<unknown, number>; pet?: unknown };
    called: { calls: Map<unknown, unknown> };
  };
  return !still.size && !petting.fond.size && !petting.pet && !called.calls.size;
};

it.each([
  ['cat', 'walking'],
  ['cat', 'grooming'],
  ['cat', 'running'],
  ['cat', 'at a stall'],
  ['dog', 'walking'],
  ['dog', 'following'],
  ['dog', 'at a stall'],
] as const)('a %s that was %s lies still under a hand, and gets up after it', (kind, doing) => {
  const f = strolling(kind);
  if (doing === 'grooming') Object.assign(f.pet, { pause: 40, grooming: true });
  if (doing === 'running') click(f);
  if (doing === 'following') run(f, 1, undefined, f.at(6));
  if (doing === 'at a stall') f.restAtStall();
  const hold = hand(f),
    x = f.pet.x;
  // A dog that would rather go after another mouse stays too.
  expect(run(f, 5, hold, f.at(6), 1)).toEqual({ id: 1, state: 'held' });
  expect(f.pet.x).toBe(x);
  expect(f.pet.lying).toBe(true);
  expect(drawn(f)).toMatchObject({ rest: 'purr', flap: 2, inspectionId: hold.who });
  expect(run(f, 0.1, { ...hold, done: 'down' })).toEqual({ id: 1, state: 'over' });
  run(f, PETTING.after - 0.3);
  expect(f.pet.x).toBe(x);
  expect(drawn(f).rest).toBe('purr');
  run(f, 3);
  expect(f.pet.lying).toBe(false);
  expect(drawn(f).rest).not.toBe('purr');
  if (doing !== 'at a stall') expect(f.pet.x).not.toBe(x);
});

it('shows a heart soon, and another every few seconds', () => {
  const f = strolling('cat');
  const hold = hand(f);
  run(f, PETTING.heart - 0.2, hold);
  expect(mood(f)).toBeUndefined();
  run(f, 0.5, hold);
  expect(mood(f)).toBe('love');
  const since = f.world.emojiMemory.cue(f.pet)!.id;
  run(f, PETTING.again, hold);
  expect(mood(f)).toBe('love');
  expect(f.world.emojiMemory.cue(f.pet)!.id).not.toBe(since);
});

it('takes a hold that just stops coming as let go, and forgets it all in time', () => {
  const f = strolling('cat');
  run(f, 2, hand(f));
  f.step();
  expect(f.world.holdReceipt).toBeUndefined();
  run(f, PETTING.after + 0.5);
  expect(f.pet.lying).toBe(false);
  expect(forgotten(f)).toBe(false);
  run(f, PETTING.fond);
  expect(forgotten(f)).toBe(true);
});

it('goes over to the next one it is told of', () => {
  const f = strolling('dog');
  const hold = hand(f);
  run(f, 1, hold);
  expect(run(f, 0.1, { ...hold, id: 2, who: 99999 })).toEqual({ id: 2, state: 'refused' });
  expect(run(f, PETTING.after + 0.5, { ...hold, id: 2, who: 99999 })?.state).toBe('refused');
  expect(f.pet.lying).toBe(false);
});

it('can begin in a step with no time in it, and ends with the tiles', () => {
  const f = strolling('dog');
  const hold = hand(f);
  f.step(undefined, undefined, 0, undefined, 0, hold);
  expect(f.world.holdReceipt).toEqual({ id: 1, state: 'held' });
  expect(f.pet.lying).toBe(true);
  f.world.clearTiles();
  expect(forgotten(f)).toBe(true);
  expect(run(f, 0.1, hold)).toEqual({ id: 1, state: 'refused' });
});

it('says it is over when its tile is gone', () => {
  const f = strolling('dog');
  const hold = hand(f);
  run(f, 1, hold);
  f.world.sync([continuityTile(right, LifeLine.path)]);
  expect(run(f, 0.1, hold)).toEqual({ id: 1, state: 'over' });
  run(f, STARTLE.dog.seconds + PETTING.after + 0.5);
  expect(forgotten(f)).toBe(true);
});

it('a cat that was petted minds neither the mouse nor the next click', () => {
  const f = strolling('cat');
  const hold = hand(f, 'touch');
  run(f, 1, hold);
  run(f, 0.1, { ...hold, done: 'down' });
  run(f, PETTING.after + 3);
  Object.assign(f.pet, { pause: 40, grooming: true });
  run(f, 1, undefined, f.at(1), 1);
  expect(f.pet.pause).toBeGreaterThan(30);
  expect(click(f)).toEqual({ mood: 'happy', temper: 0 });
  const x = f.pet.x;
  run(f, 1, undefined, f.at(1), 1);
  expect(f.pet.x).toBe(x);
  expect(click(f)).toEqual({ mood: 'scared', temper: 1 });
  run(f, 1);
  expect(Math.abs(f.pet.x - x)).toBeGreaterThan(2 * f.life.perMeter);
});

it.each([
  ['cat', PETTING.follow.seconds],
  ['dog', STARTLE.dog.seconds],
] as const)('a %s comes along with the mouse for a while', (kind, seconds) => {
  const f = strolling(kind);
  const hold = hand(f);
  run(f, 1, hold);
  run(f, 0.1, { ...hold, done: 'down' }, f.at());
  run(f, PETTING.after + 0.3, undefined, f.at());
  const x = f.pet.x;
  // Behind it, and too far off for a dog to come by itself.
  const goal = f.at(-80);
  run(f, 3, undefined, goal, 1);
  expect((x - f.pet.x) / f.life.perMeter).toBeGreaterThan(2.5);
  expect(f.pet.pointerDog).toBe('follow');
  run(f, seconds - 2.5, undefined, goal);
  expect(f.pet.pointerDog).toBeUndefined();
});

it('a cat goes no faster on its way from a stall than along with the mouse', () => {
  const f = strolling('cat');
  f.restAtStall(12);
  const hold = hand(f);
  run(f, 1, hold);
  run(f, PETTING.after, { ...hold, done: 'down' }, f.at(-30));
  const goal = f.at(-30);
  let far = 0;
  for (let i = 0; i < 40; i++) {
    const { x, y } = f.pet;
    f.step(goal);
    far = Math.max(far, Math.hypot(f.pet.x - x, f.pet.y - y) / f.life.perMeter);
  }
  expect(f.life.scenes.visits.get(f.pet)?.state).toBe('return');
  expect(far * 10).toBeCloseTo(PETTING.follow.pace, 1);
});

it('leaves nothing to follow after a finger', () => {
  const f = strolling('dog');
  const hold = hand(f, 'touch');
  run(f, 1, hold);
  run(f, 0.1, { ...hold, done: 'down' });
  run(f, PETTING.after + 1, undefined, f.at(-30));
  expect(f.pet.pointerDog).toBeUndefined();
});

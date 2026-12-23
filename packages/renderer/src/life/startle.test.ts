import { expect, it } from 'vitest';
import { POINTER } from './config';
import { LifeBuilder, LifeLine } from './geometry';
import { LifeWorld } from './simulate';
import { STARTLE } from './startle';
import type { LifeTap } from './tap';
import { birdFixture, birdLngLat, birdPerMeter, birdPoint, birdTile } from './testing/bird-fixture';
import { continuityTile, left, right } from './testing/continuity';
import { petPointer } from './testing/pet-pointer';
import { lngLatToTile, tileToLngLat } from '../raster/geometry';

type Pet = ReturnType<typeof petPointer>;
type At = readonly [number, number];
const click = (f: Pet, pointer?: At, tap = f.tap()) => {
  f.step(pointer, undefined, 0.1, [tap]);
  return f.world.tapReceipts![0];
};
const run = (f: Pet, seconds: number, pointer?: At) => {
  for (let i = 0; i < seconds * 10; i++) f.step(pointer);
};
const mood = (f: Pet) => f.world.emojiMemory.cue(f.pet)?.mood;
/** Out of the reach within which a dog goes after the mouse by itself. */
const FAR = 2 * POINTER.dog;

it.each([
  ['resting', 'touch', 0.3],
  ['grooming', 'mouse', -0.3],
  ['walking', 'touch', 0.3],
] as const)('a %s cat runs off, away from the click, and then sits a while', (doing, by, off) => {
  const f = petPointer('cat');
  f.stream.catRng = () => 0.9;
  if (doing !== 'walking') f.pet.pause = 40;
  f.pet.grooming = doing === 'grooming';
  // Asleep, it had a bubble already.
  f.life.requestEmoji(f.pet, 'cat', 'sleeping', 0);
  f.step();
  const from = f.pet.x;
  expect(click(f, by === 'mouse' ? f.at(off) : undefined, f.tap(by, off))).toMatchObject({
    action: 'agent',
    reply: { mood: 'scared', temper: 1 },
  });
  run(f, 0.2);
  expect(mood(f)).toBe('scared');
  run(f, STARTLE.cat.seconds + 0.5);
  const went = (f.pet.x - from) / f.life.perMeter;
  expect(went * -Math.sign(off)).toBeGreaterThan(8);
  expect(f.pet.pause).toBeGreaterThan(5);
  expect(f.life.roadTerrain.access.allows(f.life.groundBodies(f.pet))).toBe(true);
});

it('a cat with no room to turn runs on past the click, and is over it afterwards', () => {
  const f = petPointer('cat');
  f.stream.catRng = () => 0.9;
  const { life, pet } = f;
  const { perMeter } = life;
  const at = { x: pet.x, y: pet.y + 0.8 * perMeter };
  life.gatherers.push({
    ...at,
    place: 'monument',
    behavior: 'sit',
    cx: at.x,
    cy: at.y + 20 * perMeter,
    inner: 2 * perMeter,
    outer: 25 * perMeter,
    hx: 1,
    hy: 0,
    tx: at.x,
    ty: at.y,
    speed: 0,
    pause: 1000,
    walked: 0,
    rank: 0,
    rx: 0,
    ry: 0,
    sign: 1,
    walker: { figure: 'adult', shirt: 0, umbrella: 0, canopy: 0, lateral: 0, back: 0, step: 0 },
  });
  const from = pet.x;
  click(f, undefined, f.tap('touch', 0.3));
  run(f, STARTLE.cat.seconds + 0.5);
  expect((pet.x - from) / perMeter).toBeGreaterThan(5);
  expect(pet.pause).toBeGreaterThan(5);
  expect(life['bolts'].size).toBe(0);
});

it('keeps a cat running the same way when it is clicked again', () => {
  const f = petPointer('cat');
  click(f, undefined, f.tap('touch', -0.3));
  run(f, 2);
  const x = f.pet.x;
  click(f, undefined, f.tap('touch', 0.5));
  run(f, STARTLE.cat.seconds - 0.5);
  expect((f.pet.x - x) / f.life.perMeter).toBeGreaterThan(8);
});

it.each([false, true])(
  'a clicked dog barks and comes along with a far pointer until its time is up (followed=%s)',
  (followed) => {
    const f = petPointer('dog');
    f.stream.dogRng = () => 0.9;
    const pointer = f.at(-FAR);
    run(f, 1, pointer);
    expect(f.pet.pointerDog).toBeUndefined();
    if (followed) {
      const dog = f.world.visible(19, 1, f.at()).find(({ kind }) => kind === 'dog')!;
      f.world.inspection!.select({ id: null, revision: 1, time: 0, followed: dog.inspectionId }, 0);
    }
    const from = f.pet.x;
    expect(click(f, pointer)).toMatchObject({ reply: { mood: 'bark', temper: 0 } });
    run(f, 0.2, pointer);
    expect(mood(f)).toBe('bark');
    run(f, 5, pointer);
    expect(f.pet.pointerDog).toBe('follow');
    expect((from - f.pet.x) / f.life.perMeter).toBeGreaterThan(10);
    // The pointer leads it back and forth, and always far ahead of it.
    for (let i = 0; i < STARTLE.dog.seconds * 10; i++) f.step(f.at(FAR));
    expect(f.pet.pointerDog).toBeUndefined();
  },
);

it('sits down at the pointer, happy once, and comes along for longer when clicked again', () => {
  const f = petPointer('dog');
  const pointer = f.at(20);
  click(f, pointer);
  run(f, STARTLE.dog.seconds - 2, pointer);
  expect(f.pet.pointerDog).toBe('sit');
  const [sitting] = f.world.visible(19, 1, f.at()).filter(({ kind }) => kind === 'dog');
  expect(sitting).toMatchObject({ rest: 'sit' });
  expect(sitting!.resting).toBeUndefined();
  // Still up after a click: it barks at once, and is happy when that bubble is gone.
  expect(click(f, pointer)!.reply).toEqual({ mood: 'bark', temper: 0 });
  const moods = new Set<string | undefined>();
  for (let i = 0; i < 50; i++) {
    f.step(pointer);
    moods.add(mood(f));
  }
  expect([...moods].filter(Boolean)).toEqual(['bark', 'happy']);
  const away = f.at(FAR);
  run(f, 5, away);
  expect(f.pet.pointerDog).toBe('follow');
});

it('gets angry when it is clicked over and over, and follows all the same', () => {
  const f = petPointer('dog');
  const pointer = f.at(FAR);
  const replies = [0, 1, 2, 3].map(() => {
    const { reply } = click(f, pointer)!;
    run(f, 0.4, pointer);
    return reply;
  });
  expect(replies.map((reply) => [reply!.mood, reply!.temper])).toEqual([
    ['bark', 0],
    ['bark', 2],
    ['furious', 3],
    ['furious', 3],
  ]);
  expect(mood(f)).toBe('furious');
  expect(f.pet.pointerDog).toBe('follow');
});

it('a resting dog yawns first; without a mouse it is happy where it is and goes on', () => {
  const f = petPointer('dog');
  Object.assign(f.pet, { pause: 60, lying: true });
  expect(click(f, undefined, f.tap('touch'))!.reply).toEqual({ mood: 'yawn', temper: 0 });
  run(f, 0.2);
  expect(mood(f)).toBe('yawn');
  run(f, STARTLE.bubble);
  expect(mood(f)).toBe('happy');
  expect(f.pet.pointerDog).toBeUndefined();
  expect(f.pet.lying).toBe(false);
  // With one it comes along at once.
  Object.assign(f.pet, { pause: 60, lying: true });
  click(f, f.at(FAR));
  expect(f.pet.pointerDog).toBe('follow');
});

it.each(['cat', 'dog'] as const)(
  'a %s that settled down beside a cart gets up for a click',
  (kind) => {
    const f = petPointer(kind);
    const { perMeter, scenes } = f.life;
    const [x, y] = [f.pet.x + 6 * perMeter, f.pet.y];
    const cart = { x, y, hx: 1, hy: 0, paint: 0, shirt: 0, side: 1 as const, rank: 0, open: true };
    f.life.stalls.push(cart);
    scenes.addStall(cart);
    expect(
      scenes.reserve(
        f.pet,
        scenes.sites.findIndex((site) => site.kind === 'rest'),
      ),
    ).toBe(true);
    for (let i = 0; i < 200 && scenes.visits.get(f.pet)?.state !== 'rest'; i++) f.step();
    expect(scenes.visits.get(f.pet)?.state).toBe('rest');
    const from = f.pet.x;
    const pointer = f.at(-FAR);
    expect(click(f, pointer)!.reply!.mood).toBe(kind === 'cat' ? 'scared' : 'yawn');
    run(f, 7, pointer);
    expect(scenes.visits.has(f.pet)).toBe(false);
    expect(Math.abs(f.pet.x - from) / perMeter).toBeGreaterThan(7);
    if (kind === 'dog') expect(f.pet.pointerDog).toBe('follow');
  },
);

it('leads a clicked dog across the edge of a tile', () => {
  const f = petPointer('dog');
  const next = continuityTile(right, LifeLine.path);
  f.world.sync([f.entry, next]);
  const other = f.world.resident(next.key)!;
  other.movers.length = other.gatherers.length = other.flocks.length = 0;
  const start = 4096 - 3 * f.life.perMeter;
  Object.assign(f.pet, { x: start, d: start + 100 });
  const pointer = tileToLngLat(right, { x: 20 * other.perMeter, y: f.pet.y });
  const tap = f.tap();
  f.step(pointer, undefined, 0.1, [tap]);
  const seen = () => f.world.visible(19, 1, pointer).filter(({ kind }) => kind === 'dog');
  const id = seen()[0]!.inspectionId;
  for (let i = 0; i < 120; i++) {
    f.step(pointer);
    expect(seen().map((dog) => dog.inspectionId)).toEqual([id]);
  }
  expect(other.movers).toEqual([f.pet]);
  expect(f.life.movers).toEqual([]);
  expect(f.pet.pointerDog).toBe('sit');
  // Home is still where it came from, on the other side, until it is left here.
  expect(f.pet.home!.x).toBeLessThan(0);
  run(f, STARTLE.dog.seconds);
  expect(f.pet.pointerDog).toBeUndefined();
  expect(f.pet.home!.x).toBeGreaterThanOrEqual(0);
});

type Birds = ReturnType<typeof birdFixture>;
const BIRD = 0.7;
const step = (f: Pick<Birds, 'world'>, taps?: LifeTap[]) => {
  f.world.step(0.1, undefined, 19, undefined, undefined, { rain: 0 }, BIRD, 1.8, BIRD, undefined, undefined, undefined, taps); // prettier-ignore
  return f.world.tapReceipts?.[0];
};
const places = (f: Birds) =>
  f.visible().map(({ lng, lat }) => {
    const { x, y } = lngLatToTile(birdTile, lng, lat);
    return { x: (x - f.flock.x) / birdPerMeter, y: (y - f.flock.y) / birdPerMeter };
  });

it.each(['perched', 'landed', 'flying'] as const)('scatters a whole %s flock', (how) => {
  const f = birdFixture('pigeon', { fullFlock: true });
  f.world.enableTaps();
  const sitting = { perched: how === 'perched', landed: how === 'landed' };
  Object.assign(f.flock, birdPoint(50, 0), { ...sitting, perch: how === 'perched' ? 0 : -1 });
  const shown = f.world.visible(19, 1, f.center);
  const agent = shown.findIndex(({ kind }) => kind === 'bird');
  const middle = { x: f.flock.x, y: f.flock.y };
  const at = [shown[agent]!.lng, shown[agent]!.lat] as const;
  const { frame } = f.world.tapSources!;
  const tap = { id: 1, generation: 1, frame, at, pointer: 'touch', cellMeters: BIRD, agent };
  expect(step(f, [tap])).toEqual({
    id: 1,
    action: 'agent',
    reply: { mood: 'scared', temper: 1 },
  });
  expect(f.life.birdEmojiOwners.has(f.flock) || f.world.emojiMemory.cue(f.flock)).toBeTruthy();
  for (let i = 0; i < 12; i++) step(f);
  expect(f.flock.perched || f.flock.landed).toBe(false);
  const off = places(f).map(({ x, y }) => ({
    x: x + (f.flock.x - middle.x) / birdPerMeter,
    y: y + (f.flock.y - middle.y) / birdPerMeter,
  }));
  expect(off).toHaveLength(8);
  for (const { x, y } of off) expect(Math.hypot(x, y)).toBeGreaterThan(10);
  // On all sides of where they were.
  expect(new Set(off.map(({ x, y }) => `${x > 0}/${y > 0}`)).size).toBe(4);
  for (let i = 0; i < 100 && f.flock.flightBounds; i++) step(f);
  expect(f.flock.fright).toBeUndefined();
  expect(f.flock.flightBounds).toBeUndefined();
});

it('empties the clicked tree, all across its crown, and no other', () => {
  const builder = new LifeBuilder();
  for (const x of [0, 10, 40]) builder.perch(birdPoint(x, 0));
  const f = birdFixture();
  f.world.enableTaps();
  Object.assign(f.life.geo, { perches: builder.finish().perches });
  const sit = (perch: number, x: number) => ({
    ...f.flock,
    ...birdPoint(x, 0),
    birds: f.flock.birds.map((bird) => ({ ...bird })),
    perch,
    perched: true,
  });
  const flocks = [sit(0, 0), sit(0, 0), sit(1, 10)];
  const clicked = (x: number, ground?: LifeTap['ground']) => {
    f.life.flocks.splice(0, f.life.flocks.length, ...flocks.map((flock) => ({ ...flock })));
    f.world.visible(19, 1, f.center);
    const { frame } = f.world.tapSources!;
    const tap = { id: 1, generation: 1, frame, pointer: 'touch', cellMeters: BIRD, ground };
    const action = step(f, [{ ...tap, at: birdLngLat(x, 0) }])!.action;
    return [action, ...f.life.flocks.map(({ perched }) => perched)];
  };
  // Four meters off the trunk is past the reach of a click on the birds themselves.
  expect(clicked(4, 'crown')).toEqual(['tree', false, false, true]);
  expect(clicked(0.5)).toEqual(['tree', false, false, true]);
  // Nobody sits in the next one.
  expect(clicked(38, 'crown')).toEqual([undefined, true, true, true]);
  expect(clicked(4)[0]).toBe('rice');
});

it('does not impress a carabao, which stops or takes a step', () => {
  const builder = new LifeBuilder();
  for (let i = 0; i < 8; i++) builder.place({ x: 400 + 400 * i, y: 2000 }, 'farm', 100);
  const world = new LifeWorld(undefined, undefined, undefined, true);
  world.enableTaps();
  world.sync([{ key: 'farms', tile: left, life: builder.finish() }]);
  const { gatherers } = world.resident('farms')!;
  gatherers.splice(
    0,
    gatherers.length,
    gatherers.find((g) => g.carabao !== undefined)!,
  );
  const [grazer] = gatherers;
  for (const [pause, then] of [
    [5, 0],
    [0, STARTLE.carabao],
  ]) {
    grazer!.pause = pause!;
    const at = tileToLngLat(left, grazer!);
    const agent = world.visible(19, 1, at).findIndex(({ vehicle }) => vehicle === 'carabao');
    const { frame } = world.tapSources!;
    const { x, y } = grazer!;
    const tap = { id: 1, generation: 1, frame, at, pointer: 'touch', cellMeters: BIRD, agent };
    expect(step({ world }, [tap])!.reply).toEqual({ mood: 'sideeye', temper: 0 });
    expect(grazer!.pause > 0).toBe(then! > 0);
    expect(Math.hypot(grazer!.x - x, grazer!.y - y) > 0).toBe(!then);
  }
});

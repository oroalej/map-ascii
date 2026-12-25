import { expect, it } from 'vitest';
import { SIGNAL } from './config';
import { FAULT, signalIdentity, signalLight, signalState } from './signals';
import { JUNCTION_MOODS } from './signal-taps';
import { crossroads, signalJunction } from './testing/signal-junction';
import { worldTiles } from './testing/scenarios';

type Junction = ReturnType<typeof signalJunction>;
const moodOf = ({ world }: Junction, owner: object) => world.emojiMemory.cue(owner)?.mood;
const phase = ({ world, light }: Junction) =>
  signalState(light.seed, world.signalClock, false, world.signalOffsets);
/** On in tenths of a second, until `done` or for `seconds`. */
function run(f: Junction, seconds: number, each?: (at: number) => boolean | void) {
  for (let i = 1; i <= Math.round(seconds * 10); i++) {
    f.step(0.1);
    if (each?.(i / 10)) return;
  }
}
const key = ({ light }: Junction) => signalIdentity(light.seed, light.midBlock);

it('has whoever a click catches complain, and worse if it catches them again', () => {
  const f = signalJunction([40]);
  const moods = () => {
    f.step(0.1);
    return f.cars.map((car) => moodOf(f, car));
  };
  expect(phase(f)).toMatchObject({ a: 'green', b: 'red' });
  expect(f.click()).toBe('changed');
  expect(phase(f)).toMatchObject({ a: 'amber', b: 'red' });
  // Only those who lost their green: the others had a red light all along.
  expect(moods()).toEqual(['honk', undefined, 'impatient', undefined]);
  run(f, 3);
  expect(phase(f)).toMatchObject({ a: 'red', b: 'red' });
  expect(f.click()).toBe('busy');
  // The same two are on their way to it when their street has its next green.
  run(f, 60, () => phase(f).a === 'green');
  for (const car of [f.cars[0]!, f.cars[2]!]) {
    car.v = 6 * f.life.perMeter;
    car.d = 1800 - 40 * f.life.perMeter;
  }
  expect(f.click()).toBe('changed');
  const again = moods();
  expect([again[0], again[2]].sort()).toEqual(['angry', 'impatient']);
});

it('pleases whoever is first in line for the green it brings', () => {
  const f = signalJunction([22]);
  run(f, 5);
  expect(phase(f).a).toBe('green');
  f.click();
  const glad = new Map<number, string>();
  run(f, 7, () =>
    f.cars.forEach((car, i) => {
      if (moodOf(f, car) === 'happy' && !glad.has(i)) glad.set(i, phase(f).b);
    }),
  );
  // Those of the other street, once it has its green.
  expect([...glad]).toEqual([1, 3].map((i) => [i, 'green']));
});

it('pleases whoever waits at a curb to walk by then', () => {
  const f = signalJunction([], 12);
  // The crossings over the street that has the green now, whose people walk with the other's.
  const waiting = () =>
    f.people.filter((m) => /:[02]$/.test(m.crossingWait?.waiting?.id ?? '') && !(m.v! > 0.1));
  run(f, 80, () => phase(f).a === 'green' && phase(f).left > 3 && waiting().length > 0);
  const held = waiting();
  expect(held.length).toBeGreaterThan(0);
  expect(f.click()).toBe('changed');
  const seen = new Set<string>();
  run(f, 7, () => {
    for (const owner of held) {
      const mood = moodOf(f, owner);
      if (mood === 'happy' || mood === 'wave') seen.add(phase(f).b);
    }
  });
  expect([...seen]).toEqual(['green']);
});

it('breaks down by five clicks, puzzles people, and pleases them when it works again', () => {
  const f = signalJunction([20, 30], 6);
  const wents = Array.from({ length: FAULT.clicks }, () => f.click());
  expect(wents).toEqual(['changed', 'busy', 'busy', 'busy', 'broke']);
  const until = f.world.signalOffsets![key(f)]!.broken!;
  const moods = () => [...f.cars, ...f.people].flatMap((owner) => moodOf(f, owner) ?? []);
  f.step(0.1);
  expect(moods()).toContain('confused');
  expect(moods().length).toBeLessThanOrEqual(4);
  let honking = 0,
    honks = 0,
    pleased = false;
  run(f, FAULT.seconds + 1, () => {
    const now = moods();
    const broken = f.world.signalClock < until;
    if (broken) {
      expect(f.click()).toBe('dead');
      expect(phase(f)).toMatchObject({ a: 'blink', b: 'blink' });
    }
    const horns = now.filter((mood) => mood === 'honk').length;
    expect(horns).toBeLessThanOrEqual(2);
    if (horns > honking) honks++;
    honking = horns;
    if (now.includes('relaxed')) pleased = true;
    else expect(pleased).toBe(false);
  });
  expect(honks).toBeGreaterThan(3);
  expect(honks).toBeLessThan(FAULT.seconds / JUNCTION_MOODS.honks[0]);
  expect(pleased).toBe(true);
  expect(f.world.signalClock).toBeGreaterThan(until);
  // The clicks in between did not break it again.
  expect(phase(f).a).toBe('amber');
});

it('is broken in tiles that come later too, until the tiles are cleared', () => {
  const f = signalJunction([]);
  for (let i = 0; i < FAULT.clicks; i++) f.click();
  f.world.sync([crossroads('later')]);
  const life = worldTiles(f.world).get('later')!;
  life.movers.length = life.gatherers.length = 0;
  const lines = () => [...life.pedestrianCrossings.uncontrolledAssociations];
  expect(life.signals.broken?.has(key(f))).toBe(true);
  expect(life.crossingWaits.signalOffsets?.[key(f)]?.broken).toBeGreaterThan(0);
  // Its crossings are ones without lights, where whoever drives has to wait for people.
  expect(lines()).toHaveLength(4);
  run(f, FAULT.seconds + 0.5);
  expect(life.signals.broken?.size).toBe(0);
  expect(lines()).toEqual([]);
  f.world.clearTiles();
  expect(f.world.signalOffsets).toBeUndefined();
});

it('is out for as long as it has no power, and comes up like one that was broken', () => {
  const f = signalJunction([20, 30]);
  const unlit = [f.light];
  const head = () => signalLight(phase(f), 'a');
  let turns = 0;
  for (let i = 0; i < 600; i++) {
    f.step(0.1, undefined, { unlit });
    // It does not blink, however often it is clicked.
    expect(head()).toBe('dark');
    if (i % 50 === 0) expect(f.click()).toBe('dead');
    turns += f.cars.filter((car) => f.far(car) < 6 && (car.v ?? 0) > 0).length ? 1 : 0;
  }
  // Those who come take turns meanwhile.
  expect(turns).toBeGreaterThan(20);
  expect(f.life.signals.broken?.has(key(f))).toBe(true);
  f.step(0.1);
  expect(phase(f)).toMatchObject({ a: 'amber', b: 'amber' });
  run(f, SIGNAL.amber + 0.2);
  expect(phase(f)).toMatchObject({ a: 'red', b: 'red' });
  run(f, FAULT.red);
  expect([phase(f).a, phase(f).b]).toContain('green');
  expect(f.life.signals.broken?.size).toBe(0);
});

it('knows nothing of a light that is nowhere around', () => {
  const f = signalJunction([]);
  f.light.midBlock = true;
  expect(f.click()).toBeUndefined();
  expect(f.world.signalOffsets).toBeUndefined();
});

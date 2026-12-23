// @vitest-environment node
import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import { expect, it } from 'vitest';
import { calls, crowds, loopLevels } from './mix';
import { scene } from './scene.test-utils';

const METER = 1 / 111_200;
const kite = (east: number, pull = 0.5): SoundingAgent => ({
  ...{ kind: 'person', lng: east * METER, lat: 0 },
  kite: { pull },
});
/** The line it hangs on, which is somebody of its own. */
const string = (from: number, to: number): SoundingAgent => ({
  ...{ kind: 'bird', lng: from * METER, lat: 0 },
  line: {
    points: [from, to].map((east) => [east * METER, 0]),
    paints: [0],
    layer: { cls: 'life_bird', bit: 8, string: true },
    short: true,
  },
});
const someone = (figure: 'adult' | 'child', east: number): SoundingAgent => ({
  ...{ kind: 'person', lng: east * METER, lat: 0 },
  people: [{ figure, paint: 0, lateral: 0, back: 0, flap: 0 }],
});
const heard = (agents: readonly SoundingAgent[], over: Partial<Surroundings> = {}) =>
  loopLevels(scene({ agents, ...over })).get('kite');
const voices = (agents: readonly SoundingAgent[], over: Partial<Surroundings> = {}) =>
  calls(scene({ agents, ...over })).find(({ name }) => name === 'kids');

it('hears a kite only from close by, louder toward the middle and from its own side', () => {
  const [here, near, far] = [heard([kite(0)])!, heard([kite(20)])!, heard([kite(35)])!];
  expect(here.gain).toBeGreaterThan(2 * near.gain);
  expect(near.gain).toBeGreaterThan(2 * far.gain);
  expect(heard([kite(61)])).toBeUndefined();
  expect(near.pan).toBeGreaterThan(0);
  expect(heard([kite(-20)])!.pan).toBeLessThan(0);
});

it('flutters louder and a little quicker the harder it pulls, and hardly in a lull', () => {
  const [lull, breeze, gust] = [0, 0.5, 1].map((pull) => heard([kite(0, pull)])!);
  expect(lull!.gain).toBeLessThan(0.1 * gust!.gain);
  expect(breeze!.gain).toBeLessThan(0.7 * gust!.gain);
  expect(breeze!.rate).toBeGreaterThan(lull!.rate!);
  expect(gust!.rate).toBeGreaterThan(breeze!.rate!);
  expect(gust!.rate! / lull!.rate!).toBeLessThan(1.5);
  // A lull a little farther off is silence.
  expect(heard([kite(15, 0)])).toBeUndefined();
  expect(heard([kite(0)], { rain: 1 })!.gain).toBeLessThan(0.5 * breeze!.gain);
});

it('is one kite, the nearest, however hard the others pull', () => {
  const alone = heard([kite(10, 0.4)]);
  expect(heard([kite(20, 1), kite(10, 0.4), kite(-25, 1)])).toEqual(alone);
  // And nobody walks or talks up there, nor does its string ring like a crossing's barrier.
  const agents = [string(-30, 0), kite(0)];
  expect([...crowds(scene({ agents })).keys()]).toEqual([]);
  expect([...loopLevels(scene({ agents })).keys()]).toEqual(['kite']);
  // One in the hand is still.
  const held = { ...kite(0), kite: { pull: 0, held: true } as const };
  expect(heard([held])).toBeUndefined();
  expect(heard([held, kite(10, 0.4)])).toEqual(alone);
});

it('hears children under a kite now and then, and not without one', () => {
  const [child, adult] = [someone('child', 10), someone('adult', 10)];
  const flown = voices([kite(25), child])!;
  expect(flown.perMinute).toBeGreaterThan(0.3);
  expect(flown.perMinute).toBeLessThan(2);
  expect(flown.pan).toBeGreaterThan(0);
  expect(flown.gain).toBeGreaterThan(voices([kite(25), someone('child', 50)])!.gain);
  // The longest string there is.
  expect(voices([kite(30), someone('child', -28)])!.perMinute).toBeGreaterThan(0);
  for (const agents of [
    [child],
    [kite(25)],
    [kite(25), adult],
    [kite(-50), child],
    [kite(80), child],
  ])
    expect(voices(agents)?.perMinute ?? 0).toBe(0);
  expect(voices([kite(25), child], { rain: 1 })!.perMinute).toBe(0);
});

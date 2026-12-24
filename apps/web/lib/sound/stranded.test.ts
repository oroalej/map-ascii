// @vitest-environment node
import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import { expect, it } from 'vitest';
import { scene } from './scene.test-utils';
import { Stranded } from './stranded';

type Engine = SoundingAgent['engine'];
const METER = 1 / 111_200;
const LOOK = 0.25;
const car = (engine?: Engine, east = 0): SoundingAgent => ({
  ...{ kind: 'vehicle', vehicle: 'car', inspectionId: 5, lng: east * METER, lat: 0 },
  ...(engine && { engine }),
});
/** What is heard and when, s, looking four times a second. */
function listen(
  agents: (t: number) => SoundingAgent[],
  seconds: number,
  over: Partial<Surroundings> = {},
) {
  const stranded = new Stranded();
  const heard: { name: string; at: number }[] = [];
  for (let t = 0; t < seconds; t += LOOK)
    for (const { name } of stranded.step(scene({ ...over, agents: agents(t) }), t))
      heard.push({ name, at: t });
  return heard;
}
const names = (heard: ReturnType<typeof listen>) => heard.map(({ name }) => name);
/** A car whose engine does one thing after another, each from so many s on. */
const goes =
  (...turns: readonly (readonly [number, Engine])[]) =>
  (t: number) => [car(turns.filter(([from]) => t >= from).at(-1)?.[1])];

it('coughs, is tried once at the wheel and once from the door, and catches in the end', () => {
  const heard = listen(goes([1, 'coughs'], [3, 'dead'], [40, 'starts'], [41, undefined]), 60);
  expect(names(heard)).toEqual(['sputter', 'crank', 'crank', 'restart']);
  const [cough, first, again, starts] = heard.map(({ at }) => at) as [number, number, number, number]; // prettier-ignore
  expect([cough, starts]).toEqual([1, 40]);
  expect(first).toBeGreaterThan(3.3);
  expect(first).toBeLessThan(4.1);
  expect(again - first).toBeGreaterThanOrEqual(8);
  expect(again - first).toBeLessThan(13.3);
});

it('is tried only once where they push it soon, who heave as it moves and then now and then', () => {
  const heard = listen(goes([1, 'coughs'], [3, 'dead'], [9, 'pushed'], [39, 'starts']), 45);
  expect(names(heard).slice(0, 3)).toEqual(['sputter', 'crank', 'hup']);
  expect(names(heard).at(-1)).toBe('restart');
  const heaves = heard.flatMap(({ name, at }) => (name === 'hup' ? [at] : []));
  expect(heaves[0]).toBe(9);
  expect(heaves.length).toBeGreaterThan(2);
  expect(heaves.length).toBeLessThan(7);
  heaves.slice(1).forEach((at, i) => expect(at - heaves[i]!).toBeGreaterThanOrEqual(6));
});

it('starts in the middle of it for whoever comes by later, and from far off tells nothing', () => {
  expect(names(listen(() => [car('dead')], 7))).toEqual([]);
  expect(names(listen(() => [car('dead')], 60))).toEqual(['crank']);
  expect(names(listen(() => [car('pushed')], 5))).toEqual([]);
  expect(names(listen(() => [car('starts')], 5))).toEqual([]);
  const dies = goes([0, 'coughs'], [2, 'dead'], [20, 'starts']);
  expect(listen((t) => dies(t).map((one) => ({ ...one, lng: 100 * METER })), 30)).toEqual([]);
  expect(listen(dies, 30, { zoom: 13 })).toEqual([]);
  expect(listen(() => [car()], 30)).toEqual([]);
});

it('calls the rescue boat once as it comes near, by whoever waves for it', () => {
  const boat = (east: number): SoundingAgent => ({
    ...{ kind: 'boat', vehicle: 'rescueboat', inspectionId: 9, lng: east * METER, lat: 0 },
  });
  const look = { figure: 'adult', paint: 0, lateral: 0, back: 0, flap: 0 } as const;
  const waiting = (waves: boolean, hails = waves): SoundingAgent => ({
    ...{ kind: 'person', inspectionId: 7, lng: 0, lat: 0, ...(hails && { hails }) },
    people: [{ ...look, ...(waves && { pose: 'wave' as const }) }, look],
  });
  const comes = (t: number) => boat(Math.min(0, t - 40));
  const heard = listen((t) => [comes(t), waiting(true)], 60);
  expect(heard).toEqual([{ name: 'shout', at: 20 }]);
  expect(listen((t) => [comes(t), waiting(false)], 60)).toEqual([]);
  // Whoever waves at something else calls nobody, however near the boat is.
  expect(listen((t) => [comes(t), waiting(true, false)], 60)).toEqual([]);
  expect(listen(() => [waiting(true)], 60)).toEqual([]);
  expect(listen(() => [boat(-40), waiting(true)], 60)).toEqual([]);
});

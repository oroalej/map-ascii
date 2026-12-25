// @vitest-environment node
import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import { expect, it } from 'vitest';
import { Accidents } from './accidents';
import { crowds, SHOT_GAIN } from './mix';
import { scene } from './scene.test-utils';

const METER = 1 / 111_200;
const LOOK = 0.25;
const at = (east: number, north = 0) => ({ lng: east * METER, lat: north * METER });
type Wreck = NonNullable<SoundingAgent['wreck']>;
const front = (since?: number): SoundingAgent => ({
  ...{ kind: 'vehicle', vehicle: 'jeepney', inspectionId: 5, ...at(3) },
  ...(since !== undefined && { wreck: { end: 'tail', since } satisfies Wreck }),
});
const rear = (since?: number, over: Partial<SoundingAgent> = {}): SoundingAgent => ({
  ...{ kind: 'vehicle', vehicle: 'car', inspectionId: 6, ...at(-2) },
  ...(since !== undefined && { wreck: { end: 'nose', since } satisfies Wreck }),
  ...over,
});
const truck = (tow: SoundingAgent['tow'], over: Partial<SoundingAgent> = {}): SoundingAgent => ({
  ...{ kind: 'vehicle', vehicle: 'towtruck', inspectionId: 7, parked: true, ...at(6) },
  ...(tow && { tow }),
  ...over,
});
/** One of those who take part, whom nobody can inspect. */
const someone = (drawSeed: number, place = at(3, 1.3), work?: SoundingAgent['work']) =>
  ({
    ...{ kind: 'person', drawSeed, ...place },
    ...(work && { work }),
  }) satisfies SoundingAgent;

/** What is heard and when, s, looking four times a second from so many s on. */
function listen(
  agents: (t: number) => SoundingAgent[],
  seconds: number,
  over: Partial<Surroundings> | ((t: number) => Partial<Surroundings>) = {},
  accidents = new Accidents(),
  from = 0,
) {
  const heard: { name: string; at: number }[] = [];
  for (let t = from; t < from + seconds; t += LOOK) {
    const view = typeof over === 'function' ? over(t) : over;
    for (const { name } of accidents.step(scene({ ...view, agents: agents(t) }), t))
      heard.push({ name, at: t });
  }
  return heard;
}
const crash = (t: number) => {
  const since = t >= 2 ? t - 2 + 0.1 : undefined;
  return [front(since), rear(since, t >= 1.25 && t < 2.3 ? { skids: true } : {})];
};

it('screeches once and bumps once, however many are in it', () => {
  expect(listen(crash, 20)).toEqual([
    { name: 'skid', at: 1.25 },
    { name: 'bump', at: 2 },
  ]);
});

it('does not screech or bump again while the map stands still, or after nobody looked', () => {
  const still = (from: number) => (t: number) => crash(Math.min(t, from));
  expect(listen(still(1.5), 20).map(({ name }) => name)).toEqual(['skid']);
  expect(listen(still(2), 20).map(({ name }) => name)).toEqual(['skid', 'bump']);
  const accidents = new Accidents();
  expect(listen(still(2), 5, {}, accidents)).toHaveLength(2);
  expect(listen(() => crash(2.25), 5, {}, accidents, 60)).toEqual([]);
});

it('tells nothing of a bump to whoever comes by later, nor from far off', () => {
  expect(listen((t) => crash(t + 5), 20)).toEqual([]);
  expect(listen(crash, 20, { zoom: 13 })).toEqual([]);
  const gone = (t: number) => crash(t).map((one) => ({ ...one, ...at(400) }));
  expect(listen(gone, 20)).toEqual([]);
});

it('shuts a door behind each who gets out, and again as they get in', () => {
  const heard = listen(
    (t) => [
      ...[front(30 + t), rear(30 + t)],
      ...(t >= 1 && t < 9 ? [someone(-1, t < 2 ? at(3, 1.3) : at(0.5, 4))] : []),
      ...(t >= 1.75 ? [someone(-2, at(-2, 1.3))] : []),
      // Those who walk by, and what lies there.
      ...(t >= 3 ? [{ kind: 'person', inspectionId: 40, ...at(3, 1.3) } as const] : []),
      ...(t >= 4 ? [{ ...someone(-3, at(1)), prop: 'works' } as const] : []),
    ],
    20,
  );
  // The first of them left from the side of the street: no door is near.
  expect(heard).toEqual([
    { name: 'carDoor', at: 1 },
    { name: 'carDoor', at: 1.75 },
  ]);
  const police = (t: number): SoundingAgent[] => [
    { kind: 'vehicle', vehicle: 'police', inspectionId: 8, parked: true, ...at(-8) },
    ...(t < 5 ? [someone(-4, at(-8, 1.2))] : []),
  ];
  expect(listen(police, 10)).toEqual([{ name: 'carDoor', at: 5 }]);
});

it('shuts a door for each of two who get in at once, one after the other', () => {
  const police: SoundingAgent = {
    ...{ kind: 'vehicle', vehicle: 'police', inspectionId: 8, parked: true, ...at(-8) },
  };
  const officers = [someone(-4, at(-8, 1.2)), someone(-5, at(-8, -1.2))];
  expect(listen((t) => [police, ...(t < 5 ? officers : [])], 10)).toEqual([
    { name: 'carDoor', at: 5 },
    { name: 'carDoor', at: 5.25 },
  ]);
  // All is over at once, the vehicles too: nobody got in.
  expect(listen((t) => (t < 5 ? [police, ...officers] : []), 10)).toEqual([]);
});

it('hears no doors as the view moves, and one after the other comes into it or goes', () => {
  const [first, second] = [someone(-1, at(0.5, 1.3)), someone(-2, at(-2, 1.3))];
  const wrecks = [front(30), rear(30)];
  // All of it is drawn a moment after the view is there.
  expect(listen((t) => (t >= 2 ? [...wrecks, first, second] : []), 10)).toEqual([]);
  // People show from z17 on, on the first look from there or the next.
  for (const late of [0, LOOK]) {
    const on = (t: number) => t >= 2 + late && t < 6;
    const zoom = (t: number) => ({ zoom: t >= 2 && t < 6 ? 17.2 : 16.8 });
    expect(listen((t) => [...wrecks, ...(on(t) ? [first, second] : [])], 10, zoom)).toEqual([]);
  }
  // The view passes by at 8 m/s, and whoever is more than 12 m outside of it isn't there.
  const west = (t: number) => (-60 + 8 * t) * METER;
  const bounds = (t: number): Partial<Surroundings> => ({
    bounds: [west(t), -30 * METER, west(t) + 40 * METER, 30 * METER],
  });
  const near = (t: number) => (one: SoundingAgent) =>
    one.lng > west(t) - 12 * METER && one.lng < west(t) + 52 * METER;
  expect(listen((t) => [...wrecks, first, second].filter(near(t)), 20, bounds)).toEqual([]);
  // But a door that shuts in the middle of it is heard.
  const gone = (t: number) => [...wrecks, ...(t < 6 ? [first] : [])].filter(near(t));
  expect(listen(gone, 20, bounds)).toEqual([{ name: 'carDoor', at: 6 }]);
  // Nor after a while in which nobody looked.
  const accidents = new Accidents();
  expect(listen(() => wrecks, 3, {}, accidents)).toEqual([]);
  expect(listen(() => [...wrecks, first], 3, {}, accidents, 10)).toEqual([]);
});

it('hears the bed of the tow truck come to rest at either end', () => {
  const slides = (t: number) => Math.max(0, Math.min(1, (t < 12 ? t - 2 : 18 - t) / 4.5));
  const heard = listen((t) => [truck({ bed: slides(t) })], 30);
  expect(heard).toEqual([
    { name: 'bedClank', at: 6.5 },
    { name: 'bedClank', at: 18 },
  ]);
  // It drives off, or comes into view, with the bed halfway.
  expect(listen((t) => (t < 4 ? [truck({ bed: 0.5 })] : []), 10)).toEqual([]);
  expect(listen(() => [truck({ bed: 1 })], 10)).toEqual([]);
});

it('sweeps up in short strokes, for as long as somebody does', () => {
  const heard = listen((t) => [someone(-5, at(0), t >= 1 && t < 7 ? 'sweep' : undefined)], 20);
  expect(new Set(heard.map(({ name }) => name))).toEqual(new Set(['sweepUp']));
  expect(heard[0]!.at).toBe(1);
  expect(heard.at(-1)!.at).toBeLessThan(7);
  expect(heard.length).toBeGreaterThanOrEqual(3);
  heard.slice(1).forEach(({ at }, i) => expect(at - heard[i]!.at).toBeGreaterThan(1.3));
});

it('hears the tow truck at work with its engine off: the beeper, the bed and the winch', () => {
  const heard = (agent: SoundingAgent) => [...crowds(scene({ agents: [agent] })).keys()].sort();
  expect(heard(truck(undefined))).toEqual([]);
  expect(heard(truck(undefined, { parked: false, backs: true }))).toEqual(['beeper', 'truck']);
  for (const bed of [0, 1]) expect(heard(truck({ bed }))).toEqual([]);
  expect(heard(truck({ bed: 0.4 }))).toEqual(['hydraulics']);
  expect(heard(truck({ bed: 1, winds: true }))).toEqual(['winch']);
  // Any other car backs in silence.
  expect(heard(rear(20, { backs: true, parked: true }))).toEqual([]);
});

it('is no louder than what is already heard in the streets', () => {
  expect(SHOT_GAIN.bump).toBeLessThan(SHOT_GAIN.limbFall);
  expect(SHOT_GAIN.skid).toBeLessThan(SHOT_GAIN.truckHorn);
});

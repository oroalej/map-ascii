// @vitest-environment node
import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import { expect, it } from 'vitest';
import { calls, crowds, loopLevels } from './mix';

const agent = (vehicle: SoundingAgent['vehicle'], lng = 0, lat = 0): SoundingAgent => ({
  kind: 'vehicle',
  vehicle: vehicle!,
  lng,
  lat,
});
const scene = (over: Partial<Surroundings> = {}): Surroundings => ({
  zoom: 19,
  bounds: [-1, -1, 1, 1],
  watched: true,
  minutes: 12 * 60,
  weekday: 1,
  month: 6,
  bursts: [],
  scene: [],
  places: [],
  sunAltitude: 60,
  rain: 0,
  wind: 0,
  gust: 0,
  storm: false,
  agents: [],
  cover: {},
  side: {},
  shops: 0,
  ...over,
});
const gain = (name: Parameters<ReturnType<typeof loopLevels>['get']>[0], s: Surroundings) =>
  loopLevels(s).get(name)?.gain ?? 0;

it('is silent over an empty, still view', () => {
  expect(loopLevels(scene()).size).toBe(0);
  expect(calls(scene(), { roosters: { hours: { from: 4, to: 7 } } })).toEqual([]);
});

it('hears a vehicle from its side, louder up close and at the center', () => {
  const at = (lng: number, zoom = 19) => scene({ zoom, agents: [agent('tricycle', lng)] });
  expect(gain('tricycle', at(0))).toBeGreaterThan(gain('tricycle', at(0.8)));
  expect(gain('tricycle', at(0))).toBeGreaterThan(gain('tricycle', at(0, 16)));
  expect(loopLevels(at(-0.8)).get('tricycle')!.pan).toBeLessThan(0);
  expect(loopLevels(at(0.8)).get('tricycle')!.pan).toBeGreaterThan(0);
  expect(gain('tricycle', at(3))).toBe(0);
});

it('groups engines, and leaves out what is parked or adrift', () => {
  const agents = [
    agent('jeepney', 0.5),
    agent('jeepney', -0.5),
    agent('bus'),
    { ...agent('car'), parked: true },
    agent('bicycle'),
    { ...agent('motorboat'), kind: 'boat' as const },
  ];
  const heard = crowds(scene({ agents }));
  expect(heard.get('diesel')!.pan).toBeCloseTo(0);
  expect([...heard.keys()].sort()).toEqual([
    'airBrake',
    'bicycle',
    'bikeBell',
    'bus',
    'diesel',
    'jeepHorn',
  ]);
  expect(
    gain('paddle', scene({ agents: [{ ...agent('banca'), kind: 'boat', wake: 0.5 }] })),
  ).toBeGreaterThan(0);
});

it('needs a crowd for a murmur', () => {
  const people = (n: number) =>
    scene({ agents: Array.from({ length: n }, () => ({ kind: 'person', lng: 0, lat: 0 })) });
  expect(gain('crowd', people(2))).toBe(0);
  const balls = people(30).agents.map((a) => ({ ...a, prop: 'ball' as const }));
  expect(gain('crowd', scene({ agents: balls }))).toBe(0);
  expect(gain('crowd', people(30))).toBeGreaterThan(gain('crowd', people(8)));
});

it('follows the weather, the water and the night', () => {
  expect(gain('rain', scene({ rain: 1, zoom: 8 }))).toBeGreaterThan(0);
  expect(gain('wind', scene({ wind: 1.5 }))).toBeGreaterThan(gain('wind', scene({ wind: 0.7 })));
  const river = { water_river: 0.3 } as const;
  expect(gain('water', scene({ cover: river }))).toBeGreaterThan(0);
  expect(gain('water', scene({ cover: river, zoom: 13 }))).toBe(0);
  // A river's banks hold an area of water around its middle line.
  const banks = scene({ cover: { ...river, water_area: 0.2 } });
  expect([...loopLevels(banks).keys()]).toEqual(['water']);
  const pond = scene({ cover: { water_area: 0.2 }, side: { water_area: -0.5 } });
  expect([...loopLevels(pond).keys()]).toEqual(['pond']);
  expect(loopLevels(pond).get('pond')!.pan).toBeLessThan(0);
  const field = { farmland: 0.6 } as const;
  expect(gain('crickets', scene({ cover: field }))).toBe(0);
  const night = scene({ cover: field, sunAltitude: -20 });
  expect(gain('crickets', night)).toBeGreaterThan(gain('crickets', { ...night, rain: 1 }));
  expect(gain('frogs', night)).toBeGreaterThan(0);
});

it('has roosters around houses, most at dawn, only where the pack gives them hours', () => {
  const cover = { building: 0.4 } as const;
  const hours = { from: 22, to: 7 };
  const rate = (over: Partial<Surroundings>, roosters: typeof hours | undefined = hours) =>
    calls(scene({ cover, ...over }), roosters && { roosters: { hours: roosters } }).find(
      (c) => c.name === 'rooster',
    )?.perMinute ?? 0;
  const dawn = { minutes: 5 * 60, sunAltitude: -12 };
  expect(rate(dawn)).toBeGreaterThan(rate({}));
  expect(rate({})).toBeGreaterThan(0);
  expect(rate({ minutes: 20 * 60, sunAltitude: -20 })).toBe(0);
  expect(rate({ ...dawn, rain: 1 })).toBe(0);
  expect(rate({ ...dawn, zoom: 14 })).toBe(0);
  expect(calls(scene({ cover, ...dawn })).some((c) => c.name === 'rooster')).toBe(false);
});

const person = (over: Partial<SoundingAgent> = {}): SoundingAgent => ({
  kind: 'person',
  lng: 0,
  lat: 0,
  ...over,
});

it('hears peddlers by what they carry, and bells only from those the pack gives one', () => {
  const peddler = (prop: 'fry-cart' | 'chest-tray' | 'box-cart') =>
    person({ peddler: { id: prop, label: prop, prop, parasol: 0, lamp: 0 } });
  const s = scene({ agents: [peddler('fry-cart'), peddler('chest-tray'), peddler('box-cart')] });
  expect([...crowds(s).keys()].sort()).toEqual(['crowd', 'sizzle', 'takatak']);
  expect(crowds(s, { bellRingers: new Set(['box-cart']) }).has('vendorBell')).toBe(true);
});

it('sounds sirens only with the lights on', () => {
  const beacon = { half: 0, colors: [0, 1] } as const;
  expect([...crowds(scene({ agents: [agent('police')] })).keys()]).toEqual(['car']);
  const called = scene({
    agents: (['police', 'ambulance', 'firetruck'] as const).map((v) => ({ ...agent(v), beacon })),
  });
  expect(gain('yelp', called)).toBeGreaterThan(0);
  expect(gain('siren', called)).toBeGreaterThan(0);
  expect(gain('fireSiren', called)).toBeGreaterThan(0);
});

it('hears crossings, ball games, a parade and the places that play', () => {
  const line = { points: [], paints: [] };
  const agents = [
    { ...agent(undefined), line: { ...line, short: true } },
    { ...agent(undefined), line },
    person({ prop: 'ball' }),
    person({ event: true }),
  ];
  const places = [{ kind: 'carnival' as const, lng: 0.5, lat: 0 }];
  expect([...crowds(scene({ agents, places })).keys()].sort()).toEqual([
    'bounce',
    'carnival',
    'crossingBell',
    'crowd',
  ]);
  expect(crowds(scene({ agents, event: 'parade' })).has('drums')).toBe(true);
  expect(crowds(scene({ agents, event: 'mass' })).has('drums')).toBe(false);
});

it('takes the agents as the simulation packs them', () => {
  const look = { figure: 'adult', paint: 0, lateral: 0, back: 0, flap: 0 } as const;
  const names = (over: Partial<SoundingAgent>) =>
    [...crowds(scene({ agents: [person(over)] })).keys()].sort();
  expect(names({ vehicle: 'carabao', people: [look] })).toEqual(['crowd', 'moo']);
  expect(names({ vehicle: 'hand-tractor', people: [look] })).toEqual(['crowd', 'motorboat']);
  expect(names({ prop: 'ball', fieldLabel: 'Ember' })).toEqual([]);
  expect(names({ people: [look] })).toEqual(['crowd']);
  expect(names({ people: [look, { ...look, flap: 1 }] })).toEqual(['crowd', 'steps']);
  const train = { kind: 'train', vehicle: 'locomotive' } as const;
  expect(names(train)).toEqual(['train', 'trainHorn']);
  expect(names({ ...train, parked: true })).toEqual([]);
});

it('storms with thunder and rain on roofs, and keeps cicadas and geckos to their hours', () => {
  const cover = { building: 0.4, trees: 0.2 } as const;
  const storm = scene({ cover, rain: 1, storm: true });
  expect(gain('tinRoof', storm)).toBeGreaterThan(0);
  const stormy = calls(storm).map((c) => c.name);
  expect(stormy).toContain('thunder');
  for (const name of ['chirp', 'kids', 'broom'] as const) expect(stormy).not.toContain(name);
  // A passing shower is no storm, and drums as hard as it rains.
  const shower = scene({ cover, rain: 0.6 });
  expect(calls(shower).map((c) => c.name)).not.toContain('thunder');
  for (const name of ['rain', 'tinRoof'] as const) {
    expect(gain(name, shower)).toBeGreaterThan(0);
    expect(gain(name, shower)).toBeLessThan(gain(name, storm));
  }
  const local = {
    cicadas: { hours: { from: 6, to: 18 }, months: [6] },
    geckos: { hours: { from: 18, to: 5 } },
  };
  const day = scene({ cover });
  expect(loopLevels(day, local).has('cicadas')).toBe(true);
  expect(loopLevels({ ...day, month: 1 }, local).has('cicadas')).toBe(false);
  expect(loopLevels({ ...day, minutes: 19 * 60 }, local).has('cicadas')).toBe(false);
  const called = (s: Surroundings) => calls(s, local).some((c) => c.name === 'gecko');
  expect(called(day)).toBe(false);
  expect(called({ ...day, minutes: 60, sunAltitude: -40 })).toBe(true);
});

it('hums like a city from afar by its own rhythm, and hisses over wet streets', () => {
  const far = scene({ zoom: 14, cover: { building: 0.4 }, minutes: 7.5 * 60 });
  expect(gain('cityHum', far)).toBeGreaterThan(1.5 * gain('cityHum', { ...far, minutes: 60 }));
  expect(gain('cityHum', far)).toBeGreaterThan(gain('cityHum', { ...far, zoom: 19 }));
  expect(gain('cityHum', { ...far, cover: { farmland: 1 } })).toBe(0);
  const street = scene({ agents: [agent('car')] });
  expect(gain('wetRoad', street)).toBe(0);
  expect(gain('wetRoad', { ...street, rain: 1 })).toBeGreaterThan(0);
});

it('hears more dogs and fewer horns late at night', () => {
  const agents = [agent('jeepney'), { ...agent(undefined), kind: 'dog' as const }];
  const rate = (name: string, over: Partial<Surroundings>) =>
    calls(scene({ agents, ...over })).find((c) => c.name === name)!.perMinute;
  const night = { minutes: 60, sunAltitude: -50 };
  expect(rate('bark', night)).toBeGreaterThan(rate('bark', {}));
  expect(rate('jeepHorn', night)).toBeLessThan(rate('jeepHorn', {}));
});

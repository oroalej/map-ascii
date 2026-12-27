// @vitest-environment node
import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import { describe, expect, it } from 'vitest';
import { calls, crowds, loopLevels } from './mix';
import { recordingsOf } from './recordings';
import { ground, HALF, scene } from './scene.test-utils';

const agent = (vehicle: SoundingAgent['vehicle'], lng = 0, lat = 0): SoundingAgent => ({
  kind: 'vehicle',
  vehicle: vehicle!,
  lng: lng * HALF,
  lat: lat * HALF,
});
const gain = (name: Parameters<ReturnType<typeof loopLevels>['get']>[0], s: Surroundings) =>
  loopLevels(s).get(name)?.gain ?? 0;
/** The loudness of all that rains. */
const raining = (s: Surroundings) =>
  Math.hypot(...(['rain', 'drizzle', 'downpour'] as const).map((name) => gain(name, s)));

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
    agent('jeepney', -0.3),
    agent('bus'),
    { ...agent('car'), parked: true },
    agent('bicycle'),
    { ...agent('motorboat'), kind: 'boat' as const },
  ];
  const heard = crowds(scene({ agents }));
  expect(heard.get('diesel')!.pan).toBeCloseTo(-0.3);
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

it('runs the city’s own vehicles on engines of their own, and hears none that is parked', () => {
  const heard = (...agents: SoundingAgent[]) => [...crowds(scene({ agents })).keys()].sort();
  expect(heard(agent('garbagetruck'))).toEqual(['airBrake', 'truck']);
  expect(heard({ ...agent('garbagetruck'), loading: true })).toEqual(['airBrake', 'truck']);
  expect(heard(agent('roller'))).toEqual(['roller']);
  expect(heard(agent('towtruck'))).toEqual(['truck']);
  expect(heard({ ...agent('roller'), parked: true })).toEqual([]);
  // Whoever works the same ground all day is no more than a hum.
  for (const vehicle of ['tractor', 'harvester', 'bulldozer', 'excavator'] as const) {
    expect(heard({ ...agent(vehicle), parked: true })).toEqual([]);
    expect(gain('truck', scene({ agents: [agent(vehicle)] }))).toBeLessThan(
      0.7 * gain('truck', scene({ agents: [agent('towtruck')] })),
    );
  }
  expect(heard(agent('container'))).toEqual(['airBrake', 'truck']);
  expect(gain('diesel', scene({ agents: [agent('forklift')] }))).toBeLessThan(
    0.7 * gain('diesel', scene({ agents: [agent('jeepney')] })),
  );
  // The drum of a mixer truck turns, and that is all one hears of it.
  expect(heard(agent('mixertruck'))).toEqual(['mixer']);
  // What lies about the pit makes no sound, and beside a truck a roller adds nothing.
  expect(heard({ kind: 'person', prop: 'works', lng: 0, lat: 0 })).toEqual([]);
  const both = loopLevels(scene({ agents: [agent('garbagetruck'), agent('roller')] }));
  const together = Math.hypot(both.get('truck')!.gain, both.get('roller')!.gain);
  expect(together).toBeLessThan(1.05 * gain('truck', scene({ agents: [agent('garbagetruck')] })));
  expect(gain('roller', scene({ agents: [agent('roller', 0.85)] }))).toBe(0);
});

const HAND = { figure: 'adult', paint: 0, lateral: 0, back: 0, flap: 0, kind: 'crew' } as const;
it('turns the mixer batch by batch while they pour, and only with somebody there', () => {
  const meters = (east: number, north: number) => ({ lng: east / 111_200, lat: north / 111_200 });
  type Work = SoundingAgent['work'];
  const thing = (works: NonNullable<SoundingAgent['works']>, at: ReturnType<typeof meters>) =>
    ({ kind: 'person', prop: 'works', builds: true, works, ...at }) as const;
  const site = (
    stage: 'pit' | 'columns' | 'deck' | 'slab' | 'done',
    work: Work,
    crew = true,
  ): SoundingAgent[] => [
    thing({ kind: 'mixer', length: 1.4, width: 1.2 }, meters(0, 0)),
    thing({ kind: 'building', length: 18, width: 13, stage }, meters(2, 12)),
    ...(crew
      ? [
          {
            kind: 'person',
            builds: true,
            people: [HAND],
            ...meters(8, 14),
            ...(work && { work }),
          } as const,
        ]
      : []),
  ];
  const mixer = (agents: SoundingAgent[], seconds = 0) =>
    loopLevels(scene({ agents }), {}, undefined, seconds).get('mixer')?.gain ?? 0;
  for (const stage of ['columns', 'slab'] as const) expect(mixer(site(stage, 'rake'))).toBeGreaterThan(0.05); // prettier-ignore
  for (const stage of ['pit', 'deck', 'done'] as const) expect(mixer(site(stage, 'rake'))).toBe(0);
  // All of them may be on their way to another place at once: the batch turns on.
  expect(mixer(site('slab', undefined))).toBe(mixer(site('slab', 'rake')));
  // At night and in heavy rain there is nobody.
  expect(mixer(site('slab', 'rake', false))).toBe(0);
  // Whoever mends the road in front of it has nothing to do with it.
  const road: SoundingAgent = { kind: 'person', work: 'drill', people: [HAND], ...meters(2, -4) };
  expect(mixer([...site('slab', undefined, false), road])).toBe(0);
  // It never runs on and on, and stays under an engine that passes.
  const minutes = Array.from({ length: 600 }, (_, t) => mixer(site('slab', 'rake'), t));
  const stands = minutes.filter((gain) => !gain).length / minutes.length;
  expect(stands).toBeGreaterThan(0.25);
  expect(stands).toBeLessThan(0.5);
  expect(Math.max(...minutes)).toBeLessThan(0.7 * gain('truck', scene({ agents: [agent('truck')] }))); // prettier-ignore
  const alone = mixer(site('slab', 'rake'));
  expect(mixer([...site('slab', 'rake'), agent('truck')])).toBeLessThan(alone);
});

it('turns the mixer where a street gets new concrete, while somebody works there', () => {
  const meters = (east: number) => ({ lng: east / 111_200, lat: 0 });
  const lane = (work: SoundingAgent['work'], east = 6): SoundingAgent[] => [
    {
      ...{ kind: 'person', prop: 'works', ...meters(0) },
      works: { kind: 'mixer', length: 1.4, width: 1.2 },
    },
    { kind: 'person', people: [HAND], ...meters(east), ...(work && { work }) },
  ];
  const mixer = (agents: SoundingAgent[]) =>
    loopLevels(scene({ agents }), {}, undefined, 0).get('mixer')?.gain ?? 0;
  for (const work of ['dig', 'rake', 'lean'] as const) expect(mixer(lane(work))).toBeGreaterThan(0);
  // The flaggers are no help, nor is a crew down the street.
  expect(mixer(lane('stop'))).toBe(0);
  expect(mixer(lane(undefined))).toBe(0);
  expect(mixer(lane('dig', 60))).toBe(0);
});

it('hears the vehicle that passes, never a street full of engines', () => {
  const engines = ['tricycle', 'motorcycle', 'car', 'diesel', 'bus', 'truck'] as const;
  const together = (agents: SoundingAgent[]) =>
    Math.hypot(...engines.map((name) => gain(name, scene({ agents }))));
  const one = together([agent('jeepney')]);
  expect(together(Array.from({ length: 20 }, () => agent('jeepney')))).toBeCloseTo(one);
  const vehicles = ['jeepney', 'tricycle', 'motorcycle', 'car', 'bus', 'truck'] as const;
  const jam = vehicles.flatMap((vehicle) => [agent(vehicle), agent(vehicle, 0.1)]);
  const loudest = Math.max(...vehicles.map((vehicle) => together([agent(vehicle)])));
  expect(together(jam)).toBeLessThan(1.05 * loudest);
});

it('hears the nearest vehicle push through the flood, low under its engine', () => {
  const jeep = (speed: number, depth: number, lng = 0) =>
    scene({ agents: [{ ...agent('jeepney', lng), speed }], flooded: () => depth });
  const wash = (...of: Parameters<typeof jeep>) => gain('wade', jeep(...of));
  expect([wash(2, 0), wash(0, 0.3)]).toEqual([0, 0]);
  expect(wash(2, 0.3)).toBeGreaterThan(wash(2, 0.06));
  expect(wash(3, 0.2)).toBeGreaterThan(wash(1, 0.2));
  expect(wash(2, 0.3)).toBeLessThan(0.7 * gain('diesel', jeep(2, 0.3)));
  // Neither louder with it than without, nor by however many there are.
  const together = (s: Surroundings) => Math.hypot(gain('wade', s), gain('diesel', s));
  expect(together(jeep(2, 0.3))).toBeLessThan(1.05 * together(jeep(2, 0)));
  const jam = {
    ...jeep(2, 0.3),
    agents: Array.from({ length: 20 }, () => jeep(2, 0.3).agents[0]!),
  };
  expect(gain('wade', jam)).toBeCloseTo(wash(2, 0.3));
});

it('has no engine running in a car that has died, but the water it is pushed through', () => {
  const car = (engine?: SoundingAgent['engine']) => {
    const agents = [{ ...agent('car'), speed: 0.6, ...(engine && { engine }) }];
    return [...crowds(scene({ agents, flooded: () => 0.2 })).keys()].sort();
  };
  expect(car()).toEqual(['car', 'wade']);
  for (const engine of ['coughs', 'dead', 'pushed', 'starts'] as const)
    expect(car(engine)).toEqual(['wade']);
});

it('gurgles over a storm drain, the stronger it turns, and only from close by', () => {
  const by = (meters: number, force?: number, zoom = 19.5) => {
    const place = { kind: 'whirl' as const, lng: (meters / 111) * HALF, lat: 0 };
    return gain('whirl', scene({ zoom, places: [{ ...place, ...(force && { force }) }] }));
  };
  expect(by(0, 1)).toBeGreaterThan(0.1);
  expect(by(0, 0.4)).toBeLessThan(0.6 * by(0, 1));
  expect(by(0, 0.4)).toBeGreaterThan(0.03);
  expect(by(0)).toBe(by(0, 1));
  expect(by(20, 1)).toBeLessThan(0.3 * by(0, 1));
  expect(by(36, 1)).toBe(0);
  expect(by(0, 1, 17.5)).toBe(0);
});

it('runs down a storm drain in hard rain, softer than a whirlpool, and only from close by', () => {
  const by = (meters: number, force = 1, kind: 'drain' | 'whirl' = 'drain', zoom = 20) =>
    gain(kind, scene({ zoom, places: [{ kind, force, lng: (meters / 111) * HALF, lat: 0 }] }));
  expect(by(0)).toBeGreaterThan(0.08);
  expect(by(0)).toBeLessThan(by(0, 1, 'whirl'));
  expect(by(0, 0.4)).toBeLessThan(0.6 * by(0));
  expect(by(32)).toBe(0);
  expect(by(0, 1, 'drain', 17.5)).toBe(0);
});

it('curls softly behind the posts of a bridge, and louder the faster the river runs', () => {
  const by = (force: number) =>
    gain('whirl', scene({ zoom: 20, places: [{ kind: 'eddy', force, lng: 0, lat: 0 }] }));
  expect(by(0.4)).toBeGreaterThan(0.02);
  expect(by(1)).toBeGreaterThan(1.5 * by(0.4));
});

it('hums low beside a generator, the nearest only, and is gone down the street', () => {
  const beside = (...lngs: number[]) =>
    scene({ places: lngs.map((lng) => ({ kind: 'generator' as const, lng, lat: 0 })) });
  const one = gain('generator', beside(0));
  expect(one).toBeGreaterThan(0.05);
  // Softer than a jeepney that stands with its engine on.
  expect(one).toBeLessThan(gain('diesel', scene({ agents: [agent('jeepney', 0)] })));
  expect(gain('generator', beside(0, 0, 0))).toBeCloseTo(one);
  expect(gain('generator', beside(0.0008))).toBe(0);
});

it('buzzes softly right beside a line that is down, and nowhere else', () => {
  const down = (lng: number, zoom = 19) => scene({ zoom, places: [{ kind: 'wire', lng, lat: 0 }] });
  const one = gain('buzz', down(0));
  expect(one).toBeGreaterThan(0.01);
  const generator = scene({ places: [{ kind: 'generator', lng: 0, lat: 0 }] });
  expect(one).toBeLessThan(0.6 * gain('generator', generator));
  expect([gain('buzz', down(0, 17)), gain('buzz', down(0.0006))]).toEqual([0, 0]);
});

it('laps in the streets where much of the ground around is under water', () => {
  const about = (flooded: Surroundings['flooded'], zoom = 19) => scene({ flooded, zoom });
  const bed = (s: Surroundings) => loopLevels(s).get('flood');
  expect(bed(about(() => 0.3))!.gain).toBeGreaterThan(0.1);
  expect(bed(about(() => 0.03))).toBeUndefined();
  expect(bed(about(() => 0.3, 14))).toBeUndefined();
  // Only one corner of it.
  expect(bed(about((lng, lat) => (lng > 0.0001 && lat > 0.0001 ? 0.3 : 0)))).toBeUndefined();
  const east = bed(about((lng) => (lng > 0 ? 0.3 : 0)))!;
  expect(east.pan).toBeGreaterThan(0.1);
  expect(east.gain).toBeLessThan(bed(about(() => 0.3))!.gain);
});

it('paddles only where a boat makes way, and hears no steps aboard', () => {
  const look = { figure: 'adult', paint: 0, lateral: 0, back: 0, flap: 1 } as const;
  const names = (agents: SoundingAgent[]) => [...crowds(scene({ agents })).keys()].sort();
  const boat = { ...agent('baroto'), kind: 'boat', known: 'net-fishing' } as const;
  expect(names([{ ...boat, wake: 0.4 }])).toEqual(['paddle']);
  for (const still of [boat, { ...boat, wake: 0 }]) expect(names([still])).toEqual([]);
  const fisher = { ...person({ people: [look], aboard: true }), known: 'net-fishing' } as const;
  expect(names([boat, fisher])).toEqual(['crowd']);
});

it('has a carabao that bathes moo now and then, less often than at work, and no more than that', () => {
  const cow = (over: Partial<SoundingAgent>) =>
    scene({ agents: [{ ...agent('carabao'), kind: 'person', ...over }] });
  const moos = (s: Surroundings) => calls(s).find(({ name }) => name === 'moo')?.perMinute ?? 0;
  for (const kind of ['person', 'boat'] as const) {
    const bathes = cow({ kind, known: 'bathers' });
    expect([...crowds(bathes).keys()]).toEqual(['moo']);
    expect(moos(bathes)).toBeGreaterThan(0);
    expect(moos(bathes)).toBeLessThan(0.5 * moos(cow({})));
  }
});

it('leaves the cooing of a plaza to the pigeons that are seen to', () => {
  const bird = (species: 'pigeon' | 'duck', over: Partial<SoundingAgent> = {}) =>
    [
      ...crowds(
        scene({ agents: [person({ kind: 'bird', bird: { species, pose: 2 }, ...over })] }),
      ).keys(),
    ].join();
  expect(bird('pigeon', { inspectionId: 3 })).toBe('coo');
  expect(bird('pigeon', { drawSeed: -3 })).toBe('');
  // The ducks of a harvested field have nobody else to quack for them.
  expect(bird('duck', { drawSeed: -3 })).toBe('quack,gabble');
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
  const river = ground({ water_river: 0.3 });
  expect(gain('water', scene(river))).toBeGreaterThan(0);
  expect(gain('water', scene({ ...river, zoom: 13 }))).toBe(0);
  // A river's banks hold an area of water around its middle line.
  const banks = scene(ground({ water_river: 0.3, water_area: 0.2 }));
  expect([...loopLevels(banks).keys()]).toEqual(['water']);
  const pond = scene(ground({ water_area: 0.2 }, -0.5));
  expect([...loopLevels(pond).keys()]).toEqual(['pond']);
  expect(loopLevels(pond).get('pond')!.pan).toBeLessThan(0);
  const field = ground({ farmland: 0.6 });
  expect(gain('crickets', scene(field))).toBe(0);
  const night = scene({ ...field, sunAltitude: -20 });
  expect(gain('crickets', night)).toBeGreaterThan(gain('crickets', { ...night, rain: 1 }));
  expect(gain('frogs', night)).toBeGreaterThan(0);
});

it('hears rainwater in the streets like a creek: from its side, by how much there is, and up close', () => {
  const at = (loud: number, zoom = 19) => scene({ zoom, rain: 1, runoff: { loud, side: -0.5 } });
  expect(gain('stream', scene({ rain: 1 }))).toBe(0);
  expect(gain('stream', at(0.3))).toBeGreaterThan(0);
  expect(gain('stream', at(0.8))).toBeGreaterThan(gain('stream', at(0.3)));
  expect(gain('stream', at(0.8, 16.5))).toBeLessThan(gain('stream', at(0.8)));
  expect(gain('stream', at(0.8, 15))).toBe(0);
  expect(loopLevels(at(0.5)).get('stream')!.pan).toBeLessThan(0);
  // It never drowns out the rain that made it.
  expect(gain('stream', at(0.3))).toBeLessThan(gain('rain', at(0.3)));
  // Beside a creek the louder one is heard.
  const creek = ground({ water_stream: 0.02 }, 0.5);
  const both = (loud: number) => loopLevels({ ...at(loud), ...creek }).get('stream')!;
  expect(both(0.05).pan).toBeGreaterThan(0);
  expect(both(0.9).pan).toBeLessThan(0);
  expect(both(0.05).gain).toBeCloseTo(gain('stream', scene({ rain: 1, ...creek })));
});

it('has roosters around houses, most at dawn, only where the pack gives them hours', () => {
  const homes = ground({ building: 0.4 });
  const hours = { from: 22, to: 7 };
  const rate = (over: Partial<Surroundings>, roosters: typeof hours | undefined = hours) =>
    calls(scene({ ...homes, ...over }), roosters && { roosters: { hours: roosters } }).find(
      (c) => c.name === 'rooster',
    )?.perMinute ?? 0;
  const dawn = { minutes: 5 * 60, sunAltitude: -12 };
  expect(rate(dawn)).toBeGreaterThan(rate({}));
  expect(rate({})).toBeGreaterThan(0);
  expect(rate({ minutes: 20 * 60, sunAltitude: -20 })).toBe(0);
  expect(rate({ ...dawn, rain: 1 })).toBe(0);
  expect(rate({ ...dawn, zoom: 14 })).toBe(0);
  expect(calls(scene({ ...homes, ...dawn })).some((c) => c.name === 'rooster')).toBe(false);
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
  // At the scene its lights go on, and neither the siren nor its engine does.
  const there = { ...agent('firetruck'), beacon, parked: true };
  expect([...crowds(scene({ agents: [there] })).keys()]).toEqual([]);
});

it('hears crossings, ball games, an event’s crowd and the places that play', () => {
  const line = { points: [], paints: [] };
  const agents = [
    { ...agent(undefined), line: { ...line, short: true } },
    { ...agent(undefined), line },
    person({ prop: 'ball' }),
    person({ event: true }),
  ];
  const places = [{ kind: 'carnival' as const, lng: 0.5 * HALF, lat: 0 }];
  expect([...crowds(scene({ agents, places })).keys()].sort()).toEqual([
    'bounce',
    'carnival',
    'crossingBell',
    'throng',
  ]);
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
  // It blows for the crossings (trains.ts).
  expect(names(train)).toEqual(['train']);
  expect(names({ ...train, parked: true })).toEqual([]);
});

it('hears a little cloud softer than the rain itself, the nearer the louder, and never lowers that', () => {
  const cloud = (lng: number, over: Partial<Surroundings> = {}) =>
    scene({ showers: [{ lng: lng * HALF, lat: 0, rain: 1 }], ...over });
  const here = gain('rain', cloud(0));
  expect(here).toBeGreaterThan(gain('rain', cloud(0.6)));
  expect(here).toBeLessThan(raining(scene({ rain: 1 })));
  expect(loopLevels(cloud(0.6)).get('rain')!.pan).toBeGreaterThan(0);
  expect(gain('rain', cloud(5))).toBe(0);
  // From as far up as one can be made, it is heard at the edge of the view too.
  const above = (lng: number) => gain('rain', cloud(lng, viewFrom(17, 0)));
  expect(above(4.5)).toBeGreaterThan(0.3 * above(0));
  expect(gain('rain', cloud(0, { rain: 0.05 }))).toBe(here);
  expect(gain('rain', cloud(0, { rain: 1 }))).toBe(gain('rain', scene({ rain: 1 })));
});

it('storms with rain on roofs, and keeps cicadas and geckos to their hours', () => {
  const town = ground({ building: 0.4, trees: 0.2 });
  const storm = scene({ ...town, rain: 1 });
  expect(gain('tinRoof', storm)).toBeGreaterThan(0);
  // Thunder comes with its lightning (thunder.ts), and not by chance.
  const stormy = calls(storm).map((c) => c.name);
  for (const name of ['thunder', 'chirp', 'kids', 'broom'] as const)
    expect(stormy).not.toContain(name);
  // A passing shower is no storm, and drums as hard as it rains.
  const shower = scene({ ...town, rain: 0.6 });
  for (const loud of [raining, (s: Surroundings) => gain('tinRoof', s)]) {
    expect(loud(shower)).toBeGreaterThan(0);
    expect(loud(shower)).toBeLessThan(loud(storm));
  }
  const local = {
    cicadas: { hours: { from: 6, to: 18 }, months: [6] },
    geckos: { hours: { from: 18, to: 5 } },
  };
  const day = scene(town);
  expect(loopLevels(day, local).has('cicadas')).toBe(true);
  expect(loopLevels({ ...day, month: 1 }, local).has('cicadas')).toBe(false);
  expect(loopLevels({ ...day, minutes: 19 * 60 }, local).has('cicadas')).toBe(false);
  const called = (s: Surroundings) => calls(s, local).some((c) => c.name === 'gecko');
  expect(called(day)).toBe(false);
  const night = { ...day, minutes: 60, sunAltitude: -40 };
  expect(called(night)).toBe(true);
  // Out of town they keep to trees as well as to houses, but none calls where many people live.
  expect(called({ ...night, ...ground({ trees: 0.6 }) })).toBe(true);
  expect(called({ ...night, ...ground({ water_area: 1 }) })).toBe(false);
  expect(called({ ...night, settled: () => 1 })).toBe(false);
  expect(called({ ...night, settled: () => 0.6 })).toBe(false);
  // A town that the quarters don't know of is told by its houses.
  const houses = (near: number, wide: number) => called({ ...night, houses: () => ({ near, wide }) }); // prettier-ignore
  expect(houses(12, 50)).toBe(true);
  expect(houses(80, 90)).toBe(false);
  expect(houses(12, 400)).toBe(false);
});

it('hums like a city from afar by its own rhythm, and hisses over wet streets', () => {
  const far = scene({ zoom: 14, ...ground({ building: 0.4 }), minutes: 7.5 * 60 });
  expect(gain('cityHum', far)).toBeGreaterThan(1.5 * gain('cityHum', { ...far, minutes: 60 }));
  expect(gain('cityHum', far)).toBeGreaterThan(gain('cityHum', { ...far, zoom: 19 }));
  expect(gain('cityHum', { ...far, ...ground({ farmland: 1, building: 0.02 }) })).toBe(0);
  const street = scene({ agents: [agent('car')] });
  expect(gain('wetRoad', street)).toBe(0);
  expect(gain('wetRoad', { ...street, rain: 1 })).toBeGreaterThan(0);
});

it('hears the traffic farther off in fog, but not what is right here, and horns only now and then', () => {
  const street = { agents: [agent('jeepney'), agent('car')] };
  const down = { agents: [agent('jeepney', 0.3), agent('car', 0.3)] };
  const horns = (fog: number) =>
    calls(scene({ ...street, fog })).find(({ name }) => name === 'jeepHorn')!.perMinute;
  const left = (name: Parameters<typeof gain>[0], s: Partial<Surroundings>) =>
    gain(name, scene({ ...s, fog: 1 })) / gain(name, scene(s));
  expect(left('diesel', street)).toBeCloseTo(1);
  expect(left('diesel', down)).toBeLessThan(0.6);
  expect(left('car', down)).toBeLessThan(left('diesel', down));
  expect(horns(1) / horns(0)).toBeCloseTo(0.3);
});

it('has the nearest tires wash by while the street dries', () => {
  // A vehicle has a speed for as long as it throws up water.
  const passes = (lng = 0, speed = 10) => ({ ...agent('car', lng), speed });
  const wash = (wet: number, ...agents: SoundingAgent[]) => gain('wetRoad', scene({ agents, wet }));
  const levels = [1, 0.7, 0.5, 0.36, 0].map((wet) => wash(wet, passes()));
  expect(levels).toEqual([...levels].sort((a, b) => b - a));
  expect(levels[2]).toBeGreaterThan(0);
  expect(levels.slice(3)).toEqual([0, 0]);
  expect(wash(1, passes(0, 4))).toBeLessThan(wash(1, passes()));
  // Not of those who stand, nor louder than in the rain.
  expect(wash(1, agent('car'))).toBe(0);
  const rain = gain('wetRoad', scene({ agents: [passes()], wet: 1, rain: 1 }));
  expect(wash(1, passes())).toBeLessThan(rain);
  // A busy street is no steady hiss: only the nearest is heard, from where it is.
  const all = [-0.6, -0.4, 0.2, 0.7].map((lng) => passes(lng));
  expect(wash(1, ...all)).toBeCloseTo(wash(1, all[2]!));
  const { pan, near } = loopLevels(scene({ agents: all, wet: 1 })).get('wetRoad')!;
  expect(pan).toBeGreaterThan(0);
  expect(near).toBeGreaterThan(0);
});

it('hears more dogs and fewer horns late at night', () => {
  const agents = [agent('jeepney'), { ...agent(undefined), kind: 'dog' as const }];
  const rate = (name: string, over: Partial<Surroundings>) =>
    calls(scene({ agents, ...over })).find((c) => c.name === name)!.perMinute;
  const night = { minutes: 60, sunAltitude: -50 };
  expect(rate('bark', night)).toBeGreaterThan(rate('bark', {}));
  expect(rate('jeepHorn', night)).toBeLessThan(rate('jeepHorn', {}));
});

/** The view from `zoom`, about 1920 by 1080 pixels large, `meters` north of what is at 0, 0. */
const viewFrom = (zoom: number, meters: number): Partial<Surroundings> => {
  const half = 279 * 2 ** (18 - zoom);
  const lat = meters / 111_200;
  const [w, h] = [half / 111_200, (0.56 * half) / 111_200];
  return { zoom, bounds: [-w, lat - h, w, lat + h] };
};

it('keeps every sound to its reach in meters, whatever the zoom', () => {
  const jeep = { agents: [agent('jeepney')] };
  for (const zoom of [15.5, 16, 17, 18]) {
    expect(gain('diesel', scene({ ...jeep, ...viewFrom(zoom, 0) }))).toBeGreaterThan(0);
    expect(gain('diesel', scene({ ...jeep, ...viewFrom(zoom, 200) }))).toBe(0);
  }
  // What has left the screen is silent, unless it is still close by.
  const siren = { ...agent('ambulance'), beacon: { half: 0, colors: [0, 1] } as const };
  const called = (zoom: number, meters: number) =>
    gain('siren', scene({ agents: [siren], ...viewFrom(zoom, meters) }));
  expect(called(16, 300)).toBeGreaterThan(0);
  expect(called(19, 300)).toBe(0);
  expect(called(19, 110)).toBeGreaterThan(0);
});

it('grows louder and clearer on the way there', () => {
  const at = (meters: number) =>
    loopLevels(scene({ agents: [agent('jeepney')], ...viewFrom(18, meters) })).get('diesel')!;
  expect(at(0).gain).toBeGreaterThan(1.3 * at(40).gain);
  expect(at(0).gain).toBeGreaterThan(2.5 * at(80).gain);
  expect(at(80).gain).toBeGreaterThan(1.5 * at(90).gain);
  expect(at(0).near!).toBeGreaterThan(at(80).near!);
  expect(at(80).near!).toBeGreaterThan(at(90).near!);
  // So do the horns, the animals and whoever walks by.
  const call = (vehicle: SoundingAgent['vehicle'], kind: SoundingAgent['kind'], meters: number) =>
    calls(scene({ agents: [{ ...agent(vehicle), kind }], ...viewFrom(18, meters) }))[0]!;
  for (const [vehicle, kind] of [
    ['jeepney', 'vehicle'],
    [undefined, 'dog'],
  ] as const) {
    const [here, away] = [call(vehicle, kind, 0), call(vehicle, kind, 80)];
    expect(here.gain).toBeGreaterThan(2 * away.gain);
    expect(here.perMinute).toBeGreaterThan(away.perMinute);
  }
});

it('has nothing but nature in the wilderness', () => {
  const wild = scene({
    ...ground({ trees: 0.6, grass: 0.3, water_stream: 0.001 }),
    wind: 0.7,
    gust: 0.5,
  });
  const local = { churches: [{ id: 'a', lng: 0.02, lat: 0 }], schedules: { worship: [] } };
  expect([...loopLevels(wild, local).keys()].sort()).toEqual(['gale', 'grass', 'leaves', 'wind']);
  expect(calls(wild, local).filter((c) => c.perMinute > 0 && c.gain > 0)).toMatchObject([
    { name: 'chirp' },
  ]);
});

it('swells with the gust that crosses the view, in what it bends', () => {
  const lawn = (over: Partial<Surroundings>) => scene({ ...ground({ grass: 0.5 }), ...over });
  const wood = (over: Partial<Surroundings>) => scene({ ...ground({ trees: 0.5 }), ...over });
  const crest = { wind: 1, gust: 1 };
  expect(gain('grass', lawn(crest))).toBeGreaterThan(3 * gain('grass', lawn({ wind: 1 })));
  expect(gain('leaves', wood(crest))).toBeGreaterThan(3 * gain('leaves', wood({ wind: 1 })));
  expect(gain('leaves', lawn(crest))).toBe(0);
  const field = scene({ ...ground({ farmland: 0.5, shrubs: 0.1 }, -0.5), ...crest });
  expect(gain('rice', field)).toBeGreaterThan(gain('hedge', field));
  expect(gain('hedge', field)).toBeGreaterThan(0);
  expect(gain('grass', field)).toBe(0);
  expect(loopLevels(field).get('rice')!.pan).toBeLessThan(0);
  // The top of the sound opens as the leaves bend.
  const near = (over: Partial<Surroundings>) => loopLevels(wood(over)).get('leaves')!.near!;
  expect(near(crest)).toBeGreaterThan(near({ wind: 1 }));
  for (const wind of [0.7, 1])
    expect(gain('leaves', wood({ wind: wind + 0.3, gust: 1 }))).toBeGreaterThan(
      1.25 * gain('leaves', wood({ wind, gust: 1 })),
    );
  expect(gain('gale', lawn(crest))).toBeGreaterThan(gain('gale', lawn({ wind: 0.7, gust: 1 })));
  expect(gain('gale', lawn({ wind: 1 }))).toBe(0);
  const names = (s: Surroundings) => calls(s).flatMap((c) => (c.perMinute > 0 ? [c.name] : []));
  expect(names(wood(crest))).toContain('creak');
  expect(names(wood({ wind: 0.7, gust: 1 }))).not.toContain('creak');
  expect(names(wood({ wind: 1 }))).not.toContain('creak');
  expect(names(scene({ ...ground({ building: 0.4 }), ...crest }))).toContain('rattle');
  // Dry leaves need trees to fall from and somewhere to scuttle.
  const lane = scene({ ...ground({ tree_crown: 0.2, road_minor: 0.3 }), ...crest });
  expect(names(lane)).toContain('skitter');
  expect(names({ ...lane, wet: 1 })).not.toContain('skitter');
  expect(names(wood(crest))).not.toContain('skitter');
});

it('has a wind of their own around the clouds on a mountain, which never adds to the street’s', () => {
  const at = (zoom: number, cloud: number, wind = 0.7) => {
    const s = scene({ zoom, cloud, wind });
    return { heights: gain('heights', s), wind: gain('wind', s) };
  };
  for (const zoom of [14, 15, 16, 17, 18, 19, 20])
    for (const wind of [0.25, 0.7, 1.5]) {
      const [clear, inside] = [at(zoom, 0, wind), at(zoom, 1, wind)];
      expect(clear.heights).toBe(0);
      expect(inside.heights).toBeGreaterThan(0);
      expect(inside.heights).toBeLessThanOrEqual(inside.wind);
      expect(inside.wind).toBeGreaterThan(0.5 * clear.wind);
      expect(Math.hypot(inside.heights, inside.wind)).toBeLessThan(clear.wind);
    }
  // Heard from where the clouds are seen best, a bit more inside them, and softer under them.
  const heights = (zoom: number, cloud = 1) => at(zoom, cloud).heights;
  expect(heights(15)).toBeGreaterThan(0.05);
  expect(heights(17)).toBeGreaterThan(1.1 * heights(15));
  expect(heights(19.5)).toBeLessThan(0.8 * heights(17.5));
  expect(heights(17, 0.5)).toBeLessThan(0.6 * heights(17));
});

it('rains softer on a mountain that is seen from above, until the visitor is down in that rain', () => {
  const over = (zoom: number, slopes: number, rain = 0) =>
    scene({ zoom, rain, mountainRain: { dark: 1, rain: slopes, rise: 0 } });
  const rains = (zoom: number, slopes: number, rain = 0, seconds = 0) =>
    loopLevels(over(zoom, slopes, rain), {}, undefined, seconds).get('rain');
  expect(rains(13, 1)).toBeUndefined();
  for (const zoom of [15, 16, 17, 18]) {
    const above = rains(zoom, 1)!;
    expect(above.gain).toBeGreaterThan(0.1);
    expect(above.gain).toBeLessThan(0.65 * raining(over(zoom, 0, 1)));
    expect(above.near).toBeLessThan(0.9);
    // Whichever is the louder is heard, and not both of them.
    let last = above.gain;
    for (const rain of [0.1, 0.3, 0.5, 0.7, 1]) {
      const both = raining(over(zoom, 1, rain));
      expect([above.gain, raining(over(zoom, 0, rain))]).toContain(both);
      expect(both).toBeGreaterThanOrEqual(0.95 * last);
      last = both;
    }
    expect(rains(zoom, 1, 1)).toEqual(rains(zoom, 0, 1));
  }
  // Only the two takes that sound like rain from there, in turns.
  const takes = [0, 30, 50, 70, 90].map((seconds) => rains(16, 1, 0, seconds)!.take!);
  expect(takes).toEqual([2, 2, 1, 1, 2]);
  expect(recordingsOf('rain')!.length).toBeGreaterThan(Math.max(...takes));
});

it('has a river rush by, louder than ever, once rain on its mountain has raised it', () => {
  const banks = ground({ water_river: 0.02, water_area: 0.2 }, 0.5);
  const at = (rise: number, zoom = 18, over: Partial<Surroundings> = banks) => {
    const levels = loopLevels(scene({ ...over, zoom, mountainRain: { dark: 0, rain: 0, rise } }));
    const [water, torrent] = [levels.get('water'), levels.get('torrent')];
    return { water: water?.gain ?? 0, torrent: torrent?.gain ?? 0, heard: torrent };
  };
  for (const zoom of [16, 17, 18, 19]) {
    const [calm, rising, high] = [at(0, zoom), at(0.5, zoom), at(1, zoom)];
    expect(calm.torrent).toBe(0);
    expect(rising.torrent).toBeLessThan(high.torrent);
    expect(high.torrent).toBeGreaterThan(1.5 * calm.water);
    expect(high.water).toBeLessThan(0.5 * calm.water);
    expect(high.heard!.pan).toBeGreaterThan(0);
    expect(high.heard!.rate).toBeGreaterThan(rising.heard!.rate!);
  }
  // Wherever it is in view, softer and duller; not in a street without one, nor from far up.
  const afar = at(1, 18, { cover: banks.cover });
  expect(afar.water).toBe(0);
  expect(afar.torrent).toBeGreaterThan(0.1);
  expect(afar.torrent).toBeLessThan(0.7 * at(1).torrent);
  expect(afar.heard!.near).toBeLessThan(at(1).heard!.near!);
  expect(at(1, 18, ground({ water_area: 0.3 })).torrent).toBe(0);
  expect(at(1, 14).torrent).toBe(0);
});

it('drips now and then from trees in a cloud, where the birds are hushed', () => {
  const called = (name: string, over: Partial<Surroundings>, trees = 0.6) =>
    calls(scene({ ...ground({ trees }), zoom: 18, ...over })).find((c) => c.name === name);
  const drip = called('drip', { cloud: 1 })!;
  expect(drip.perMinute).toBeGreaterThan(1);
  expect(drip.perMinute).toBeLessThan(6);
  expect(called('drip', { cloud: 1, zoom: 17 })!.gain).toBeLessThan(drip.gain);
  // Not from far up, nor without a cloud or a tree, and in the rain nobody would notice.
  const slopes = { cloud: 1, mountainRain: { dark: 1, rain: 1, rise: 0 } };
  for (const over of [{ cloud: 1, zoom: 16 }, { cloud: 0 }, { cloud: 1, rain: 1 }, slopes])
    expect(called('drip', over)).toBeUndefined();
  expect(called('chirp', slopes)).toBeUndefined();
  expect(called('drip', { cloud: 1 }, 0)).toBeUndefined();
  const birds = (cloud: number) => called('chirp', { cloud })!.perMinute;
  expect(birds(1)).toBeLessThan(0.7 * birds(0));
  expect(birds(1)).toBeGreaterThan(0.4 * birds(0));
});

it('quiets birds and insects in a strong wind, and has dogs bark at it', () => {
  const rate = (name: string, wind: number) =>
    calls(
      scene({
        ...ground({ trees: 0.5 }),
        agents: [{ ...agent(undefined), kind: 'dog' as const }],
        wind,
      }),
    ).find((c) => c.name === name)!.perMinute;
  expect(rate('chirp', 1.5)).toBeLessThan(0.5 * rate('chirp', 0.25));
  expect(rate('bark', 1.5)).toBeGreaterThan(rate('bark', 0.25));
  const night = scene({ ...ground({ grass: 0.5 }), sunAltitude: -20 });
  expect(gain('crickets', { ...night, wind: 1.5 })).toBeLessThan(0.6 * gain('crickets', night));
});

it('never quiets a crowd for another farther off, nor beats two drum lines at once', () => {
  const people = Array.from({ length: 40 }, () => person());
  const alone = gain('crowd', scene({ agents: people }));
  const perya = [{ of: 'perya', lng: 0.0004, lat: 0 }] as Surroundings['festive'];
  const far = gain('crowd', scene({ festive: perya }));
  expect(far).toBeGreaterThan(0);
  expect(far).toBeLessThan(alone);
  expect(gain('crowd', scene({ agents: people, festive: perya }))).toBe(alone);
  const festive = [{ of: 'parade-cadence', lng: 0, lat: 0 }] as Surroundings['festive'];
  const parade = scene({
    event: 'parade',
    festive,
    agents: [person({ event: true, prop: 'event' })],
  });
  const heard = (seconds: number) => [...loopLevels(parade, {}, undefined, seconds).keys()];
  expect(heard(0)).toEqual(expect.arrayContaining(['march', 'paradeCadence']));
  expect(heard(45)).toContain('drums');
  expect(heard(45)).not.toContain('paradeCadence');
});

it('gives each event sounds of its own, in turns, and calls from its crowd', () => {
  const look = { figure: 'adult', paint: 0, lateral: 0, back: 0, flap: 0 } as const;
  const crowd = Array.from({ length: 40 }, () => person({ event: true, people: [look] }));
  const boat = { ...agent('voyador'), kind: 'boat' as const, event: true as const };
  const names = (event: NonNullable<Surroundings['event']>, seconds = 0, agents = crowd) =>
    [...loopLevels(scene({ agents, event }), {}, undefined, seconds).keys()].sort();
  expect(names('procession')).toEqual(['devotees', 'throng']);
  expect(names('procession', 50)).toEqual(['rosary', 'throng']);
  expect(names('fluvial', 0, [...crowd, boat])).toEqual(['paddles', 'rosary', 'throng']);
  // A band's members carry instruments, and the contingents between bands aren't agents.
  const band = crowd.map((a) => ({ ...a, prop: 'event' as const }));
  expect(names('parade', 0, band)).toEqual(['march', 'throng']);
  expect(names('parade', 45, band)).toEqual(['drums', 'throng']);
  const formation = [{ lng: 0, lat: 0, people: 100 }];
  const block = scene({ event: 'parade', formation });
  expect([...loopLevels(block).keys()].sort()).toEqual(['drums', 'marching', 'throng']);
  // A band still far down the street doesn't silence the drums beside it.
  const far = band.map((a) => ({ ...a, lng: 0.0032 }));
  const between = scene({ ...viewFrom(16, 0), event: 'parade', formation, agents: far });
  expect([...loopLevels(between).keys()]).toContain('drums');
  expect([...loopLevels(scene({ event: 'procession', formation })).keys()].sort()).toEqual([
    'devotees',
    'throng',
  ]);
  expect(names('mass')).toEqual(['openMass', 'throng']);
  const called = (event: Surroundings['event'], agents = crowd) =>
    calls(scene({ agents, event })).flatMap((c) => (c.perMinute > 0 ? [c.name] : []));
  expect(called('procession')).toEqual(['viva']);
  expect(called('mass')).toEqual(['amen']);
  expect(called('parade')).toEqual(['cheer', 'applause']);
  expect(called('procession', [])).toEqual([]);
  // Boats that follow a procession stay behind the prayer.
  const launch = { ...agent('motorboat'), kind: 'boat' as const, wake: 0.5 };
  const follower = { ...launch, event: true as const };
  expect(gain('motorboat', scene({ agents: [follower] }))).toBeLessThan(
    0.5 * gain('motorboat', scene({ agents: [launch] })),
  );
  // Behind the walls nobody is heard over it.
  const homes = scene({ ...ground({ building: 0.4 }), agents: crowd, event: 'procession' });
  expect(gain('homes', homes)).toBe(0);
  expect(gain('homes', { ...homes, agents: [] })).toBeGreaterThan(0);
});

it('leaves today’s radios, classes and hum out of a past year', () => {
  const town = scene({ ...ground({ building: 0.3, building_school: 0.2 }), minutes: 9 * 60 });
  expect(loopLevels(town).size).toBeGreaterThan(2);
  expect([...loopLevels({ ...town, past: true }).keys()]).toEqual([]);
  const names = calls({ ...town, past: true, weekday: 0 }).map((c) => c.name);
  expect(names).toEqual(expect.arrayContaining(['kids', 'pots']));
  expect(names).not.toContain('vendorCall');
});

it('hears a cat purr while it is petted, and no dog bark that is', () => {
  const pet = (kind: 'cat' | 'dog', rest?: SoundingAgent['rest']) =>
    [...crowds(scene({ agents: [person({ kind, rest })] })).keys()].join();
  expect([pet('cat', 'purr'), pet('cat', 'lie')]).toEqual(['purr', 'meow']);
  expect([pet('dog', 'purr'), pet('dog', 'lie')]).toEqual(['', 'bark']);
  const cat = (lng: number) => {
    const agents = [person({ kind: 'cat', rest: 'purr', lng: lng * HALF })];
    return loopLevels(scene({ agents })).get('purr');
  };
  // The hand is on it wherever it lies in the view, and it is softer off to the side.
  const [here, aside] = [cat(0)!, cat(0.9)!];
  expect(aside.gain).toBeLessThan(here.gain);
  expect(aside.gain).toBeGreaterThan(0.4 * here.gain);
  expect(aside.pan).toBeGreaterThan(0.5);
  expect(cat(5)).toBeUndefined();
});

it('has the roosters of the neighborhood crow from the side of the one that is drawn', () => {
  const local = { roosters: { hours: { from: 4, to: 7 } } };
  const pan = (...agents: SoundingAgent[]) =>
    calls(scene({ ...ground({ building: 0.4 }), agents }), local).find((c) => c.name === 'rooster')!
      .pan;
  const fowl = (who: 'rooster' | 'hen', x: number): SoundingAgent => ({
    kind: 'bird',
    fowl: { who, does: 'stands' },
    lng: x * HALF,
    lat: 0,
  });
  expect(pan()).toBeNull();
  expect(pan(fowl('hen', 0.5))).toBeNull();
  expect(pan(fowl('rooster', 0.9), fowl('rooster', -0.5))).toBeCloseTo(-0.5);
});

describe('the animals of the fields, which only the main thread knows', () => {
  /** So many ducks close together, `meters` east of the middle. */
  const ducks = (count: number, meters = 0): SoundingAgent[] =>
    Array.from({ length: count }, (_, i) => ({
      ...{ kind: 'bird', drawSeed: -1 - i, fieldLabel: 'Duck' },
      bird: { species: 'duck', pose: 2, afoot: true },
      lng: (meters + (i % 7)) / 111_200,
      lat: Math.floor(i / 7) / 111_200,
    }));
  const quacks = (agents: SoundingAgent[]) =>
    calls(scene({ agents })).find(({ name }) => name === 'quack')?.perMinute ?? 0;

  it('murmur as a flock, out of which a few ducks quack', () => {
    const murmur = (count: number, meters?: number) =>
      gain('gabble', scene({ agents: ducks(count, meters) }));
    expect(murmur(2)).toBe(0);
    expect(murmur(50)).toBeGreaterThan(murmur(12));
    expect(murmur(12)).toBeGreaterThan(0);
    expect(murmur(50)).toBeGreaterThan(1.8 * murmur(50, 45));
    expect(murmur(50, 95)).toBe(0);
    // Fifty are no more of a racket than two.
    expect(quacks(ducks(1))).toBeGreaterThan(2);
    expect(quacks(ducks(50))).toBeLessThan(2 * quacks(ducks(1)));
    // In the evening they settle down.
    const night = scene({ agents: ducks(50), minutes: 23.5 * 60, sunAltitude: -50 });
    expect(gain('gabble', night)).toBeLessThan(0.4 * murmur(50));
  });

  it('low if they are carabaos, with a farmer or without', () => {
    const look = { figure: 'adult', paint: 0, lateral: 0, back: 0, flap: 1 } as const;
    const carabao = { vehicle: 'carabao', drawSeed: -9, fieldLabel: 'Carabao' } as const;
    const names = (over: Partial<SoundingAgent>) =>
      [...crowds(scene({ agents: [person({ ...carabao, ...over })] })).keys()].sort();
    expect(names({ people: [look] })).toEqual(['crowd', 'moo', 'steps']);
    expect(names({})).toEqual(['moo']);
    expect(names({ kind: 'vehicle' })).toEqual(['moo']);
  });
});

it('has a waterfall babble in the dry months and thunder after rain, louder from close by', () => {
  const at = (flow: number, near = 1) => {
    const levels = loopLevels(scene({ zoom: 20, falls: { near, flow } }));
    return [levels.get('stream')?.gain ?? 0, levels.get('torrent')?.gain ?? 0] as const;
  };
  const [trickle, flood] = [at(0.05), at(1)];
  expect(trickle[0]).toBeGreaterThan(0);
  expect(trickle[1]).toBe(0);
  expect(at(0.4)[0]).toBeGreaterThan(trickle[0]);
  expect(flood[0]).toBe(0);
  expect(flood[1]).toBeGreaterThan(at(0.4)[0]);
  expect(at(1, 0.3)[1]).toBeLessThan(flood[1]);
  expect(at(1, 0)).toEqual([0, 0]);
});

it('hears the birds sing the rain out from the trees, by day, for a minute or so', () => {
  const chirps = (over: Partial<Surroundings>, share = 0.4) =>
    calls(scene({ ...ground({ trees: share }), minutes: 600, sunAltitude: 40, zoom: 19, ...over }))
      .filter(({ name }) => name === 'chirp')
      .reduce((sum, { perMinute }) => sum + perMinute, 0);
  const usual = chirps({});
  // In the rain, and in a drizzle that wets the streets no more than they are, there is none of it.
  expect(chirps({ rain: 1, wet: 1 })).toBe(0);
  expect(chirps({ rain: 0.2, wet: 0.7 })).toBeLessThanOrEqual(usual);
  const after = [1, 0.8, 0.6, 0.4, 0.2, 0].map((wet) => chirps({ wet }));
  expect([...after].sort((a, b) => b - a)).toEqual(after);
  expect(after[0]).toBeGreaterThan(5 * usual);
  // The streets take two minutes and a half to dry: this is a minute of it.
  expect(after[2]).toBeLessThan(after[0]! / 2);
  expect(after[5]).toBeCloseTo(usual);
  // A steady rain leaves them less wet than a downpour, and they sing all the same.
  expect(chirps({ wet: 0.75 })).toBeGreaterThan(3 * usual);
  expect(chirps({ wet: 1 }, 0.05)).toBeLessThan(0.5 * after[0]!);
  expect(chirps({ wet: 1, sunAltitude: -12, minutes: 1380 })).toBe(0);
});

it('rushes by a creek or a street in flood, the loudest of them only, and not from afar', () => {
  const by = (meters: number, force = 1, zoom = 19) => {
    const place = { kind: 'torrent' as const, force, lng: (meters / 111) * HALF, lat: 0 };
    return gain('torrent', scene({ zoom, places: [place] }));
  };
  expect(by(0)).toBeGreaterThan(0.1);
  expect(by(0, 0.4)).toBeLessThan(0.6 * by(0));
  expect(by(60)).toBeLessThan(0.5 * by(0));
  expect(by(120)).toBe(0);
  expect(by(0, 1, 16)).toBe(0);
});

it('gives way from the street to the hum of the city and then to the wind, zooming out', () => {
  const at = (zoom: number) =>
    scene({ zoom, ...ground({ building: 0.4 }), agents: [agent('jeepney')], wind: 0.5 });
  const loudest = (zoom: number) =>
    (['diesel', 'cityHum', 'wind'] as const)
      .map((name) => ({ name, level: gain(name, at(zoom)) }))
      .sort((a, b) => b.level - a.level)[0]!.name;
  expect([19, 16.2, 15].map(loudest)).toEqual(['diesel', 'cityHum', 'wind']);
  // Without a sudden step on the way.
  for (const name of ['diesel', 'cityHum', 'wind'] as const)
    for (let zoom = 15; zoom < 19; zoom += 0.1)
      expect(Math.abs(gain(name, at(zoom + 0.1)) - gain(name, at(zoom))), name).toBeLessThan(0.03);
  // On a still day it blows up there all the same, but not with reduced motion.
  expect(gain('wind', { ...at(15), wind: 0.1 })).toBeGreaterThan(
    3 * gain('wind', { ...at(17), wind: 0.1 }),
  );
  expect(gain('wind', { ...at(15), wind: 0 })).toBe(0);
});

it('is quieter behind the houses than on the main road', () => {
  const agents = [agent('jeepney', 0.4)];
  const open = scene({ agents });
  const behind = scene({ agents, wallsTo: () => 20 });
  expect(gain('diesel', behind)).toBeLessThan(0.45 * gain('diesel', open));
  expect(gain('diesel', behind)).toBeGreaterThan(0);
  expect(loopLevels(behind).get('diesel')!.near).toBeLessThan(
    loopLevels(open).get('diesel')!.near!,
  );
  // From higher up it is heard over the roofs.
  const above = { zoom: 16, bounds: [-0.01, -0.01, 0.01, 0.01] } as Partial<Surroundings>;
  expect(gain('diesel', { ...behind, ...above })).toBe(gain('diesel', { ...open, ...above }));
  // The city's hum sinks away in the alley, too.
  const hum = (cls: 'road_major' | 'path') =>
    gain(
      'cityHum',
      scene({ zoom: 18.5, minutes: 7.5 * 60, ...ground({ building: 0.5, [cls]: 0.2 }) }),
    );
  expect(hum('path')).toBeLessThan(0.75 * hum('road_major'));
});

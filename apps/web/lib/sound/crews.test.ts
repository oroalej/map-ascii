// @vitest-environment node
import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Crews } from './crews';
import { scene } from './scene.test-utils';

type BuildingStage = NonNullable<NonNullable<SoundingAgent['works']>['stage']>;

const METER = 1 / 111_200;
const LOOK = 0.25;
const at = (east: number) => ({ lng: east * METER, lat: 0 });
const worker = (work: SoundingAgent['work'], id = 1, east = 0): SoundingAgent => ({
  ...{ kind: 'person', inspectionId: id, ...at(east) },
  ...(work && { work }),
});
const truck = (east: number, over: Partial<SoundingAgent> = {}): SoundingAgent => ({
  ...{ kind: 'vehicle', vehicle: 'garbagetruck', inspectionId: 9, ...at(east) },
  ...over,
});

type Told = ReturnType<Crews['step']>[number] & { time: number };
/** All that is heard over so many seconds, with when. */
function listen(
  agents: (t: number) => SoundingAgent[],
  seconds: number,
  over: Partial<Surroundings> = {},
): Told[] {
  const crews = new Crews();
  const heard: Told[] = [];
  for (let t = 0; t < seconds; t += LOOK)
    for (const cry of crews.step(scene({ ...over, agents: agents(t) }), t))
      heard.push({ ...cry, time: t });
  return heard;
}
const only = (heard: readonly Told[], name: Told['name']) =>
  heard.filter((cry) => cry.name === name);
const gaps = (heard: readonly Told[]) => heard.slice(1).map(({ time }, i) => time - heard[i]!.time);

// The same chances at every run.
let seed: number;
beforeEach(() => {
  seed = 1;
  vi.spyOn(Math, 'random').mockImplementation(
    () => (seed = (seed * 16807) % 2147483647) / 2147483647,
  );
});
afterEach(() => void vi.restoreAllMocks());

it('hammers in bursts with long pauses, and only while somebody does', () => {
  const heard = listen(() => [worker('drill')], 300);
  expect(new Set(heard.map(({ name }) => name))).toEqual(new Set(['jackhammer']));
  expect(heard.length).toBeGreaterThan(300 / 17);
  expect(Math.min(...gaps(heard))).toBeGreaterThanOrEqual(8);
  for (const work of ['lean', 'rake', 'load', 'stop', 'go', undefined] as const)
    expect(listen(() => [worker(work)], 60)).toEqual([]);
  expect(only(listen((t) => [worker(t < 100 ? 'drill' : 'lean')], 200), 'jackhammer').at(-1)!.time).toBeLessThan(100); // prettier-ignore
});

it('has diggers work out of step, however many there are', () => {
  const one = listen(() => [worker('dig')], 240);
  expect(new Set(one.map(({ name }) => name))).toEqual(new Set(['shovel']));
  const many = listen(() => [1, 2, 3, 4].map((id) => worker('dig', id, id)), 240);
  expect(many.length).toBeGreaterThan(one.length);
  expect(Math.min(...gaps(many))).toBeGreaterThanOrEqual(1.75);
  // Not one behind the other at a set distance either.
  expect(new Set(gaps(many)).size).toBeGreaterThan(5);
  const hammers = listen(() => [worker('drill', 1), worker('drill', 2)], 240);
  expect(Math.min(...gaps(hammers))).toBeGreaterThanOrEqual(6);
});

/** A site 15 m to the north, its building at a stage, with whoever is on it. */
const site = (stage: BuildingStage, ...who: SoundingAgent[]): SoundingAgent[] => [
  {
    ...{ kind: 'person', prop: 'works', drawSeed: -1, lng: 0, lat: 15 * METER, builds: true },
    works: { kind: 'building', length: 18, width: 13, stage },
  },
  ...who.map((one): SoundingAgent => ({ ...one, lat: 12 * METER, builds: true })),
];

it('drives nails in short bursts, by turns however many hammer', () => {
  const one = listen(() => site('deck', worker('hammer')), 300);
  expect(new Set(one.map(({ name }) => name))).toEqual(new Set(['hammering']));
  expect(one.length).toBeGreaterThan(300 / 16);
  expect(Math.min(...gaps(one))).toBeGreaterThanOrEqual(7);
  const crew = [1, 2, 3, 4].map((id) => worker('hammer', id, id));
  const many = listen(() => site('deck', ...crew), 300);
  expect(many.length).toBeGreaterThan(one.length);
  expect(many.length).toBeLessThan(300 / 4);
  expect(Math.min(...gaps(many))).toBeGreaterThanOrEqual(4);
  expect(new Set(gaps(many)).size).toBeGreaterThan(5);
  // It ends as they do.
  const until = listen((t) => site('deck', worker(t < 100 ? 'hammer' : undefined)), 200);
  expect(until.at(-1)!.time).toBeLessThan(100);
  expect(listen(() => site('deck'), 60)).toEqual([]);
});

it('clanks now and then instead where steel is set', () => {
  const crew = [1, 2, 3].map((id) => worker('hammer', id, id));
  const heard = listen(() => site('steel', ...crew), 300);
  expect(new Set(heard.map(({ name }) => name))).toEqual(new Set(['clank']));
  expect(heard.length).toBeGreaterThan(10);
  expect(Math.min(...gaps(heard))).toBeGreaterThanOrEqual(7);
  // The steel of another building, out of reach, makes none of theirs.
  const far = crew.map((who) => ({ ...who, lng: 60 * METER }));
  const apart = listen(() => [...site('steel'), ...far], 60);
  expect(new Set(apart.map(({ name }) => name))).toEqual(new Set(['hammering']));
});

it('clanks as well where steel is laid in a street and its joints are cut', () => {
  const lane = (kind: 'mesh' | 'slab' | 'bed', east = 4): SoundingAgent => ({
    ...{ kind: 'person', prop: 'works', works: { kind, length: 9, width: 2.8 }, ...at(east) },
  });
  const names = (...agents: SoundingAgent[]) =>
    new Set(listen(() => [worker('hammer'), ...agents], 90).map(({ name }) => name));
  expect(names(lane('mesh'))).toEqual(new Set(['clank']));
  expect(names(lane('slab'))).toEqual(new Set(['clank']));
  expect(names(lane('mesh', 60))).toEqual(new Set(['hammering']));
});

it('is heard only from close by, a jackhammer duller than it is far', () => {
  const first = (east: number, over: Partial<Surroundings> = {}) =>
    listen(() => [worker('drill', 1, east)], 20, over)[0]?.level;
  const [here, away] = [first(0)!, first(35)!];
  expect(here).toMatchObject({ near: 1, pan: 0 });
  expect(away.gain).toBeLessThan(0.3 * here.gain);
  expect(away.near!).toBeLessThan(0.3);
  expect(away.pan).toBeGreaterThan(0);
  expect(first(70)).toBeUndefined();
  expect(first(0, { zoom: 16 })!.gain).toBeLessThan(0.5 * here.gain);
  expect(first(0, { zoom: 13 })).toBeUndefined();
});

it('rings the bell of a garbage truck that rolls along slowly, now and then', () => {
  const rolling = (speed: number, seconds = 120) =>
    listen((t) => [truck(speed * (t - seconds / 2))], seconds, { zoom: 17 });
  const heard = rolling(1);
  expect(new Set(heard.map(({ name }) => name))).toEqual(new Set(['truckBell']));
  expect(heard.length).toBeGreaterThan(3);
  expect(Math.min(...gaps(heard))).toBeGreaterThanOrEqual(15);
  // It has one bell, on one note.
  expect(new Set(heard.map(({ rate }) => rate)).size).toBe(1);
  expect(new Set(heard.map(({ who }) => who)).size).toBe(1);
  expect(heard[0]!.who).toBeDefined();
  // In a hurry it doesn't, nor while it just stands there.
  expect(rolling(9, 20)).toEqual([]);
  expect(rolling(0, 60)).toEqual([]);
  expect(listen((t) => [truck(t - 10, { vehicle: 'truck' })], 20)).toEqual([]);
  expect(listen((t) => [truck(t - 10, { parked: true })], 20)).toEqual([]);
});

it('beeps evenly for as long as a truck backs up', () => {
  const heard = listen(
    (t) => [truck(0, { vehicle: 'truck', ...(t < 8 && { backing: true }) })],
    20,
  );
  expect(new Set(heard.map(({ name }) => name))).toEqual(new Set(['reverseBeep']));
  expect(heard[0]!.time).toBe(0);
  expect(gaps(heard)).toEqual([2, 2, 2]);
});

it('has a truck on a landfill beep back, drop its load, and call nobody', () => {
  const heard = listen(
    (t) => [truck(0.2 * t, t < 8 ? { tips: false, backs: true } : { tips: true })],
    40,
    { zoom: 18 },
  );
  expect(new Set(heard.map(({ name }) => name))).toEqual(new Set(['reverseBeep', 'bagThud']));
  expect(only(heard, 'reverseBeep').every(({ time }) => time < 8)).toBe(true);
  expect(Math.min(...gaps(only(heard, 'bagThud')))).toBeGreaterThanOrEqual(2);
  const dozer = (parked: boolean) =>
    listen(() => [truck(0, { vehicle: 'bulldozer', ...(parked && { parked }) })], 60);
  expect(new Set(dozer(false).map(({ name }) => name))).toEqual(new Set(['clank']));
  expect(dozer(true)).toEqual([]);
});

it('has the machines of a yard start, scoop, back up and empty their beds', () => {
  const machine = (vehicle: 'dumptruck' | 'excavator' | 'linetruck', more: Partial<SoundingAgent>) => truck(0, { vehicle, ...more }); // prettier-ignore
  const names = (look: (t: number) => SoundingAgent) => listen((t) => [look(t)], 30, { zoom: 18 }).map(({ name }) => name); // prettier-ignore
  // Its engine starts once, however long that takes.
  expect(names((t) => machine('dumptruck', t < 3 ? { starts: true } : {}))).toEqual(['restart']);
  expect(new Set(names((t) => machine('dumptruck', t < 6 ? { backs: true } : {})))).toEqual(new Set(['reverseBeep'])); // prettier-ignore
  const arm = (t: number) => ({ to: [0, 0] as [number, number], high: 0.5, full: t % 5 < 3 });
  expect(names((t) => machine('excavator', { arm: arm(t) }))).toHaveLength(6);
  // A crane's chains, as a reel of wire comes up and as it is set down.
  expect(names((t) => machine('linetruck', { arm: arm(t) }))).toEqual(Array(11).fill('clank'));
  expect(names((t) => machine('linetruck', { hauls: t < 5 ? 'reel' : undefined }))).toEqual([]);
  const bed = (before?: 'gravel' | 'soil', after?: 'soil' | 'branches') => names((t) => machine('dumptruck', { hauls: t < 5 ? before : after })); // prettier-ignore
  expect(bed('gravel')).toEqual(['gravel']);
  expect(bed(undefined, 'soil')).toEqual(['gravel']);
  expect(bed(undefined, 'branches')).toEqual(['limbDrag']);
  expect(bed('soil')).toEqual([]);
  // Where somebody builds its load slides out of it, as earth and stones.
  expect(new Set(names(() => machine('dumptruck', { tips: true })))).toEqual(new Set(['scatter']));
});

it('has the trucks of a loading yard start and back up, and its forklifts clank with each pallet', () => {
  const names = (vehicle: 'container' | 'truck' | 'forklift', look: (t: number) => Partial<SoundingAgent>) => listen((t) => [truck(0, { vehicle, ...look(t) })], 30, { zoom: 18 }).map(({ name }) => name); // prettier-ignore
  for (const vehicle of ['container', 'truck'] as const) {
    expect(names(vehicle, (t) => (t < 3 ? { starts: true } : {}))).toEqual(['restart']);
    expect(new Set(names(vehicle, (t) => (t < 6 ? { backs: true } : {})))).toEqual(new Set(['reverseBeep'])); // prettier-ignore
  }
  expect(names('forklift', (t) => (t > 5 && t < 12 ? { hauls: 'crates' } : {}))).toEqual(['bedClank', 'bedClank']); // prettier-ignore
});

it('rings when it has just stopped, once, unless it has only just rung', () => {
  /** It comes too fast to ring, stops at `s` seconds, and stands. */
  const stops = (s: number) => (t: number) => [truck(t < s ? 8 * (t - s) : 0)];
  const heard = listen(stops(6), 60);
  expect(heard.map(({ name }) => name)).toEqual(['truckBell']);
  expect(heard[0]!.time).toBeGreaterThan(6);
  expect(heard[0]!.time).toBeLessThan(8);
  // From door to door, 5 s each, it isn't rung at every one.
  const hops = listen((t) => [truck(Math.floor(t / 5) * 12 + Math.min(3, t % 5) * 4 - 60)], 50);
  expect(only(hops, 'truckBell').length).toBeLessThan(6);
  expect(Math.min(...gaps(hops))).toBeGreaterThanOrEqual(10);
});

it('presses what it has loaded, but rarely', () => {
  const heard = listen(() => [truck(0, { loading: true })], 300);
  expect(new Set(heard.map(({ name }) => name))).toEqual(new Set(['compactor']));
  expect(heard.length).toBeGreaterThan(5);
  expect(heard.length).toBeLessThan(12);
  expect(heard[0]!.time).toBeGreaterThanOrEqual(8);
  expect(listen(() => [truck(0)], 60)).toEqual([]);
});

it('hears a bag as it lands in the truck, once for each throw', () => {
  /** A collector who throws one at 2 and at 10 s; a neighbor puts theirs down in between. */
  const agents = (t: number): SoundingAgent[] => {
    const worked = t % 8 >= 2 && t % 8 < 4 && t < 16 ? (t % 8) - 2 : undefined;
    const neighbor = {
      ...worker(t >= 5 && t < 6 ? 'lift' : undefined, 3),
      ...(t < 5 && { bag: true as const }),
    };
    return [{ ...worker(worked === undefined ? undefined : 'load'), worked }, neighbor];
  };
  expect(listen(agents, 30).map(({ name, time }) => [name, time])).toEqual([
    ['bagThud', 3.25],
    ['bagThud', 11.25],
  ]);
});

it('is silent without anyone at work, and starts over after a while unheard', () => {
  expect(listen(() => [], 60)).toEqual([]);
  const crews = new Crews();
  const look = (t: number, east: number) => crews.step(scene({ agents: [truck(east)] }), t);
  look(0, 0);
  // Wherever it went meanwhile, it didn't drive there slowly.
  expect(look(10, 20)).toEqual([]);
});

it('has children cheer while they wave at a train, a few at a time', () => {
  const waver = (id: number, figure: 'child' | 'adult', waves = true): SoundingAgent => ({
    ...worker(undefined, id, id),
    people: [{ figure, paint: 0, lateral: 0, back: 0, flap: 0, ...(waves && { pose: 'wave' }) }],
  });
  const heard = listen((t) => [1, 2, 3, 4, 5].map((id) => waver(id, 'child', t < 12)), 40);
  expect(new Set(heard.map(({ name }) => name))).toEqual(new Set(['kids']));
  expect(heard[0]!.time).toBeLessThan(3);
  expect(heard.at(-1)!.time).toBeLessThan(12);
  expect(Math.min(...gaps(heard))).toBeGreaterThanOrEqual(2.5);
  expect(listen(() => [waver(1, 'adult')], 40)).toEqual([]);
});

it('hears each bucket that is thrown at a fire once, as the water flies', () => {
  // They have it in their hands on the way there too, and stand there for a while with it empty.
  const heard = listen((t) => [{ ...worker(t % 8 < 4 ? 'bucket' : undefined, 1), worked: Math.max(0, (t % 8) - 2) }, worker(undefined, 2)], 32); // prettier-ignore
  expect(heard.map(({ name, time }) => [name, time])).toEqual(
    [0, 8, 16, 24].map((time) => ['splash', time + 2.75]),
  );
  // Two who throw at once are two splashes.
  const thrown = { worked: 1 };
  expect(listen(() => [{ ...worker('bucket', 1), ...thrown }, { ...worker('bucket', 2, 5), ...thrown }], 3)).toHaveLength(2); // prettier-ignore
});

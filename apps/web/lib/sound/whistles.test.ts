// @vitest-environment node
import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SHOT_GAIN } from './mix';
import { recordingsOf } from './recordings';
import { scene } from './scene.test-utils';
import { BREATHS, takesOf, WHISTLES } from './takes';
import { Whistles } from './whistles';

const METER = 1 / 111_200;
const LOOK = 0.25;
type Work = SoundingAgent['work'];
const flagger = (work: Work, id = 1, east = 0): SoundingAgent => ({
  ...{ kind: 'person', inspectionId: id, lng: east * METER, lat: 0 },
  ...(work && { work }),
});
const enforcer = (work: Work, id = 1, east = 0): SoundingAgent => ({
  ...flagger(work, id, east),
  people: [{ figure: 'adult', kind: 'enforcer', paint: 0, lateral: 0, back: 0, flap: 0 }],
});

/** All that is heard over so many seconds, with when. */
function listen(
  agents: (t: number) => SoundingAgent[],
  seconds: number,
  over: Partial<Surroundings> = {},
) {
  const whistles = new Whistles();
  const heard: (ReturnType<Whistles['step']>[number] & { time: number })[] = [];
  for (let t = 0; t < seconds; t += LOOK)
    for (const cry of whistles.step(scene({ ...over, agents: agents(t) }), t))
      heard.push({ ...cry, time: t });
  return heard;
}
const told = (heard: ReturnType<typeof listen>) => heard.map(({ name, time }) => [name, time]);
/**
 * They walk up, stop everybody, and from then on wave each street on in turn, so many s from one halt
 * to the next and `clear` s after it. In between they walk to another place with their hands down, and
 * let them sink once nobody comes any more (life/enforcers.ts).
 */
const directs = (every: number, clear: number) => (t: number) => {
  if (t < 5) return undefined;
  const turn = (t - 5) % every;
  if (turn > every - 1 || (turn > clear / 2 && turn < clear)) return undefined;
  return turn < clear ? 'halt' : Math.floor((t - 5) / every) % 2 ? 'beckon' : 'beckon-both';
};

// The same chances at every run.
let seed: number;
beforeEach(() => {
  seed = 1;
  vi.spyOn(Math, 'random').mockImplementation(
    () => (seed = (seed * 16807) % 2147483647) / 2147483647,
  );
});
afterEach(() => void vi.restoreAllMocks());

it('blows as a flagger’s sign turns to stop, whosever it is, and softly', () => {
  // One flagger's stop, and the other's some 15 to 40 s later, as on the street (life/narrows.ts).
  const turns = (every: number) => (t: number) => {
    const first = Math.floor(t / every) % 2 === 0;
    return [flagger(first ? 'go' : 'stop', 1), flagger(first ? 'stop' : 'go', 2, 9)];
  };
  for (const every of [15, 26, 38]) {
    const heard = listen(turns(every), 10 * every);
    expect(told(heard)).toEqual(
      Array.from({ length: 9 }, (_, i) => ['flagWhistle', (i + 1) * every]),
    );
    // By turns to the left and to the right: both are heard.
    expect(new Set(heard.map(({ level }) => level.pan.toFixed(3))).size).toBe(2);
  }
  expect(SHOT_GAIN.flagWhistle).toBeLessThan(0.7 * SHOT_GAIN.whistle);
  // Not for a sign that was red already when it came into view, nor as it turns to go.
  expect(listen(() => [flagger('stop')], 60)).toEqual([]);
  expect(listen((t) => [flagger(t < 5 ? 'stop' : 'go')], 30)).toEqual([]);
  // Nor for whoever works beside it.
  expect(listen((t) => [flagger(t < 5 ? 'lean' : 'stop')], 30)).toEqual([]);
});

it('blows once as an enforcer has a street stop, and for some of those who may go', () => {
  const work = directs(16, 4);
  const heard = listen((t) => [enforcer(work(t))], 5 + 40 * 16);
  const [stops, goes] = (['haltWhistle', 'goWhistle'] as const).map((name) =>
    heard.filter((cry) => cry.name === name),
  );
  expect(stops!.map(({ time }) => time)).toEqual(Array.from({ length: 40 }, (_, i) => 5 + i * 16));
  expect(goes!.length).toBeGreaterThan(12);
  expect(goes!.length).toBeLessThan(32);
  expect(goes!.every(({ time }) => (time - 5) % 16 === 4)).toBe(true);
  // The first is the loudest, and no two after it are quite alike.
  const [first, ...later] = stops!.map(({ level }) => level.gain);
  expect(Math.max(...later)).toBeLessThan(first!);
  expect(new Set(later).size).toBeGreaterThan(30);
  // Waving on one side more is nothing new, nor is what they did before they came into view.
  expect(
    told(listen((t) => [enforcer(t < 5 ? 'halt' : t < 9 ? 'beckon' : 'beckon-both', 3)], 20)),
  ).not.toContainEqual(['goWhistle', 9]);
  expect(listen(() => [enforcer('halt')], 20)).toEqual([]);
});

it('hears one whistle at a time, however many direct, and the nearer of two', () => {
  const work = directs(9, 4);
  const heard = listen(
    (t) => Array.from({ length: 6 }, (_, i) => enforcer(work(t - i * 0.7), i + 1, 12 * i)),
    300,
  );
  const gaps = heard.slice(1).map(({ time }, i) => time - heard[i]!.time);
  expect(Math.min(...gaps)).toBeGreaterThanOrEqual(3);
  const two = listen((t) => [enforcer(work(t), 1, 40), enforcer(work(t), 2, -5)], 7);
  expect(two).toHaveLength(1);
  expect(two[0]!.level.pan).toBeLessThan(0);
});

it('gives each enforcer a whistle of their own, which is ready before they blow it', () => {
  const taken = new Set<number>();
  for (let id = 0; id < WHISTLES; id++) {
    const work = directs(9, 4);
    const takes = new Set(listen((t) => [enforcer(work(t), id)], 200).map(({ who }) => who!));
    // The same one every time, blown now this way and now the other.
    expect(takes.size).toBe(BREATHS);
    expect(new Set([...takes].map((take) => Math.floor(take / BREATHS))).size).toBe(1);
    for (const take of takes) taken.add(take);
    const whistles = new Whistles();
    whistles.step(scene({ agents: [enforcer(undefined, id)] }), 0);
    for (const take of takes) expect(whistles.ready).toContainEqual(['haltWhistle', take]);
    whistles.step(scene(), 0.25);
    expect(whistles.ready).toEqual([]);
  }
  expect(taken.size).toBe(WHISTLES * BREATHS);
  for (const name of ['haltWhistle', 'goWhistle'] as const) {
    expect(recordingsOf(name)).toHaveLength(WHISTLES * BREATHS);
    expect(takesOf(name)).toBe(WHISTLES * BREATHS);
  }
});

it('is heard from the next corner at most, and never as loud as a horn', () => {
  const first = (east: number, over: Partial<Surroundings> = {}) =>
    listen((t) => [enforcer(t < 1 ? undefined : 'halt', 1, east)], 3, over)[0]?.level;
  expect(first(50)!.gain).toBeLessThan(0.3 * first(0)!.gain);
  expect(first(50)!.pan).toBeGreaterThan(0);
  expect(first(90)).toBeUndefined();
  expect(first(0, { zoom: 13 })).toBeUndefined();
  for (const horn of ['carHorn', 'jeepHorn', 'tricycleHorn', 'truckHorn'] as const)
    // Its recordings are 5 to 7 dB louder than those of the horns.
    expect(1.8 * SHOT_GAIN.haltWhistle).toBeLessThan(SHOT_GAIN[horn]);
});

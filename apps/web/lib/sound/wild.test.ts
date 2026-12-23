// @vitest-environment node
import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { calls, loopLevels, SHOT_GAIN } from './mix';
import { ground, scene } from './scene.test-utils';
import { Bats, frogVoice, Frogs, Hush, Swarms, type Cry } from './wild';

const METER = 1 / 111_200;
type Chorus = Surroundings['frogs'];
const cue = (id: number, at: number, east = 0) => ({ id, at, lng: east * METER, lat: 0 });
const chorus = (over: Partial<Chorus>): Pick<Surroundings, 'frogs'> => ({
  frogs: { calls: [], hops: [], hush: 0, count: 9, ...over },
});
const names = (cries: readonly Cry[]) => cries.map(({ name }) => name);

beforeEach(() => void vi.spyOn(Math, 'random').mockReturnValue(0.5));
afterEach(() => void vi.restoreAllMocks());

describe('frogs', () => {
  /** What is heard at each look, a few to a second. */
  const looks = (...seen: Partial<Chorus>[]) => {
    const frogs = new Frogs();
    return seen.map((what, i) => frogs.step(scene(chorus(what)), i * 0.06));
  };

  it('hears each croak once, as it begins, and none that was under way before', () => {
    const first = [cue(1, 10)];
    const then = [cue(1, 10), cue(2, 10.5)];
    // The first of them again.
    const last = [cue(2, 10.5), cue(1, 11.2)];
    const heard = looks({ calls: first }, { calls: then }, { calls: then }, { calls: last });
    expect(heard.map(({ length }) => length)).toEqual([0, 1, 0, 1]);
    // One that began before the last look has only come into view.
    expect(looks({ calls: then }, { calls: [...then, cue(3, 10.2)] })[1]).toEqual([]);
  });

  it('takes nothing for new after nobody looked for a while, nor waits for a clock that restarts', () => {
    const frogs = new Frogs();
    frogs.step(scene(chorus({})), 0);
    expect(frogs.step(scene(chorus({ calls: [cue(1, 90)] })), 5)).toEqual([]);
    expect(frogs.step(scene(chorus({ calls: [cue(1, 3)] })), 5.1)).toEqual([]);
    expect(frogs.step(scene(chorus({ calls: [cue(1, 4)] })), 5.2)).toHaveLength(1);
  });

  it('gives every frog a voice of its own, most of them low ones', () => {
    const voices = Array.from({ length: 400 }, (_, id) => frogVoice(id * 7919 - 90_000));
    const low = voices.filter(({ name }) => name === 'frogCroak').length;
    expect(low).toBeGreaterThan(220);
    expect(low).toBeLessThan(360);
    expect(new Set(voices.map(({ rate }) => rate)).size).toBeGreaterThan(390);
    expect(voices.every(({ who }) => Number.isInteger(who) && who >= 0)).toBe(true);
    const [, one, , again] = looks(
      { calls: [cue(5, 1)] },
      { calls: [cue(4, 2)] },
      {},
      { calls: [cue(4, 3)] },
    );
    expect(again).toEqual(one);
  });

  it('is heard only from nearby, on its side, and no more than a few at a time', () => {
    const croak = (east: number, zoom = 20) => {
      const frogs = new Frogs();
      const seen = (at: number) => scene({ zoom, ...chorus({ calls: [cue(1, at, east)] }) });
      frogs.step(seen(1), 0);
      return frogs.step(seen(2), 0.1)[0]?.level;
    };
    expect(croak(0)!.gain).toBeGreaterThan(2 * croak(25)!.gain);
    expect(croak(0)!.gain).toBeGreaterThan(croak(0, 16)!.gain);
    expect(croak(25)!.pan).toBeGreaterThan(0);
    expect(croak(-25)!.pan).toBeLessThan(0);
    expect(croak(55)).toBeUndefined();
    const all = Array.from({ length: 20 }, (_, i) => cue(i, 2, i));
    expect(looks({ calls: [cue(1, 1)] }, { calls: all })[1]!).toHaveLength(2);
    // A nearer one still joins in, but not without end.
    const outside = Array.from({ length: 20 }, (_, i) => cue(i, 2 + i / 100, 20 - i));
    const joined = looks({ calls: [cue(1, 1)] }, { calls: outside })[1]!;
    expect(joined.length).toBeGreaterThan(2);
    expect(joined.length).toBeLessThanOrEqual(4);
  });

  it('plops into the water, softly, or pats the ground, where the frog lands', () => {
    const at = (what: { wet: boolean }, east = 0, hush = 0) =>
      looks({ calls: [] }, { hops: [{ ...cue(1, 1, east), ...what }], hush })[1]!;
    const [wet] = at({ wet: true });
    expect(wet!.name).toBe('plop');
    expect(wet!.rate).toBeGreaterThan(1);
    expect(names(at({ wet: false }))).toEqual(['frogHop']);
    // The visitor who scares it hears it wherever it is on the screen.
    expect(at({ wet: true }, 72)).toEqual([]);
    expect(names(at({ wet: true }, 72, 1))).toEqual(['plop']);
  });
});

describe('the chorus of a field', () => {
  const field = { ...ground({ farmland: 0.6 }), zoom: 19 };
  const night = { ...field, sunAltitude: -20 };
  const gain = (over: Partial<Surroundings>, hush?: number) =>
    loopLevels(scene(over), {}, undefined, 0, hush).get('frogs')?.gain ?? 0;

  it('is fuller after rain, and by day only a few', () => {
    expect(gain({ ...night, wet: 1 })).toBeGreaterThan(1.3 * gain(night));
    expect(gain(field)).toBe(0);
    expect(gain({ ...field, wet: 1 })).toBeGreaterThan(0);
    expect(gain({ ...field, wet: 1 })).toBeLessThan(0.3 * gain({ ...night, wet: 1 }));
    expect(gain({ wet: 1, sunAltitude: -20 })).toBe(0);
  });

  it('falls silent at once around the cursor, and finds its voice slowly', () => {
    expect(gain({ ...night, wet: 1, ...chorus({ hush: 1 }) })).toBe(0);
    const hush = new Hush();
    expect(hush.step(0, 0)).toBe(0);
    expect(hush.step(1, 0.25)).toBe(1);
    expect(hush.step(0, 2.25)).toBeGreaterThan(0.5);
    expect(hush.step(0, 12)).toBe(0);
    // The field doesn't wait until every one in view is hushed.
    expect(gain(night, 0.12)).toBeLessThan(0.5 * gain(night));
    expect(gain(night, 0.12)).toBeGreaterThan(0);
    expect(gain(night, 0.6)).toBe(0);
  });
});

describe('bats', () => {
  const bat = (id: number, east = 0): SoundingAgent => ({
    ...{ kind: 'bird', drawSeed: id, lng: east * METER, lat: 0 },
    bird: { species: 'bat', pose: 0 },
  });
  /** What is heard of them in so many seconds. */
  const heard = (seconds: number, over: Partial<Surroundings>) => {
    const bats = new Bats();
    const s = scene(over);
    return Array.from({ length: seconds * 4 }, (_, i) => bats.step(s, i / 4)).flat();
  };
  const stream = Array.from({ length: 30 }, (_, i) => bat(i, i - 15));

  it('are a flutter now and then, and rarely a squeak, however many stream by', () => {
    const cries = heard(60, { agents: stream });
    const flits = names(cries).filter((name) => name === 'wingsBat').length;
    expect(flits).toBeGreaterThan(10);
    expect(flits).toBeLessThanOrEqual(46);
    expect(cries.length - flits).toBeGreaterThan(0);
    expect(cries.length - flits).toBeLessThan(8);
    expect(heard(60, { agents: [bat(1)] })).toHaveLength(cries.length);
  });

  it('are heard only close by', () => {
    expect(heard(10, { agents: [bat(1, 45)] })).toEqual([]);
    expect(heard(10, { agents: stream, zoom: 17 })).toEqual([]);
    const other = { ...bat(1), bird: { species: 'maya', pose: 0 } as const };
    expect(heard(10, { agents: [other] })).toEqual([]);
  });
});

describe('the flock at sunset', () => {
  type Swarm = Surroundings['swarms'][number];
  const swarm = (over: Partial<Swarm> = {}, east = 0): Swarm => ({
    ...{ lng: east * METER, lat: 0, birds: 320, turns: 0 },
    ...over,
  });
  const split = (at: number, east = 0) => ({ split: { lng: east * METER, lat: 0, at } });
  const rustle = (one: Swarm, zoom = 19) => loopLevels(scene({ zoom, swarms: [one] })).get('flock');
  /** What is heard at each look, a quarter of a second apart. */
  const looks = (...seen: (readonly Swarm[])[]) => {
    const swarms = new Swarms();
    return seen.map((some, i) => swarms.step(scene({ swarms: some }), i / 4));
  };

  it('is one rustle that swells as it comes near and as it turns', () => {
    const calm = rustle(swarm())!.gain;
    expect(rustle(swarm({ turns: 0.4 }))!.gain).toBeGreaterThan(2 * calm);
    expect(rustle(swarm({}, 60))!.gain).toBeLessThan(0.4 * calm);
    expect(rustle(swarm({}, 140))).toBeUndefined();
    expect(rustle(swarm({}, -60))!.pan).toBeLessThan(0);
    // Softer as they come down for the night, and from up high.
    expect(rustle(swarm({ birds: 80 }))!.gain).toBeCloseTo(calm / 2, 1);
    expect(rustle(swarm(), 16.5)!.gain).toBeLessThan(0.5 * calm);
    expect(loopLevels(scene({ swarms: [swarm(), swarm({}, 400)] })).get('flock')!.gain).toBe(calm);
  });

  it('rushes off to both sides once for each split, wherever on the screen it is', () => {
    const heard = looks([swarm()], [swarm(split(1))], [swarm(split(1))], [], [swarm(split(9))]);
    expect(heard.map(names)).toEqual([[], ['flockRush', 'flockRush'], [], [], ['flockRush', 'flockRush']]); // prettier-ignore
    const [left, right] = heard[1]!;
    expect(left!.level.pan).toBeLessThan(0);
    expect(right!.level.pan).toBeGreaterThan(0);
    // Louder than all else that the flock does.
    expect(left!.level.gain).toBeGreaterThan(rustle(swarm())!.gain);
    const [, aside] = looks([swarm()], [swarm(split(1, 90))]);
    expect(aside![0]!.level.gain).toBeGreaterThan(0.3 * left!.level.gain);
    // It was split before anybody listened.
    expect(looks([swarm(split(1))])).toEqual([[]]);
  });

  it('has one of them twitter now and then, faintly, and not each of them', () => {
    const minute = looks(...Array.from({ length: 240 }, () => [swarm()])).flat();
    expect(minute.length).toBeGreaterThan(3);
    expect(minute.length).toBeLessThan(12);
    expect(new Set(names(minute))).toEqual(new Set(['twitter']));
    for (const { level } of minute) expect(level.gain).toBeLessThan(0.6 * SHOT_GAIN.twitter);
    const bird = { species: 'swallow', pose: 0, mark: { glyph: '>', color: 0 } } as const;
    const agents = Array.from({ length: 50 }, () => ({ kind: 'bird' as const, lng: 0, lat: 0, bird })); // prettier-ignore
    expect(calls(scene({ agents }))).toEqual([]);
  });
});

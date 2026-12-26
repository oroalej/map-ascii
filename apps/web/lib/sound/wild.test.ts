// @vitest-environment node
import type { SoundingAgent, Surroundings, WildCue } from '@atlas/renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { calls, loopLevels, SHOT_GAIN } from './mix';
import { ground, scene } from './scene.test-utils';
import { awaited, Bats, Cues, frogVoice, Frogs, Hush, Swarms, type Cry } from './wild';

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
    // A few birds that come home to a tree farther off never quiet it, and do not twitter as it does.
    const home = swarm({ birds: 40, turns: 0.25, roosts: true }, 60);
    expect(loopLevels(scene({ swarms: [swarm(), home] })).get('flock')!.gain).toBe(calm);
    const minute = looks(...Array.from({ length: 240 }, () => [home])).flat();
    expect(names(minute)).not.toContain('twitter');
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

describe('the river and the plaza', () => {
  const at = (east: number, id = 1, kind: WildCue['kind'] = 'flop') =>
    ({ kind, id, lng: east * METER, lat: 0 }) as const;

  it('are heard as they happen, from close by and on their side', () => {
    const hear = (east: number, zoom = 20) => new Cues().hear(scene({ zoom }), at(east), 0);
    expect(hear(0)!.name).toBe('wallow');
    expect(hear(0)!.level.gain).toBeGreaterThan(2 * hear(60)!.level.gain);
    expect(hear(0)!.level.gain).toBeGreaterThan(hear(0, 16)!.level.gain);
    expect(hear(60)!.level.pan).toBeGreaterThan(0);
    expect(hear(5000)).toBeUndefined();
  });

  it('are no more than a couple at a time', () => {
    const cues = new Cues();
    const heard = (now: number) =>
      Array.from({ length: 9 }, (_, i) => cues.hear(scene({ zoom: 20 }), at(0, i), now));
    expect(heard(0).filter(Boolean)).toHaveLength(2);
    expect(heard(1).filter(Boolean)).toHaveLength(2);
  });

  it('have a sound of their own each, none of them as loud as when it is clicked', () => {
    const heard = (
      [
        'flop',
        'snort',
        'net',
        'haul',
        'fish',
        'grain',
        'coo',
        'lap',
        'creak',
        'shower',
        'roost',
        'startle',
      ] as const
    ).map((kind) => new Cues().hear(scene({ zoom: 20 }), at(0, 1, kind), 0)!);
    expect(names(heard)).toEqual([
      ...[
        'wallow',
        'snort',
        'castNet',
        'haul',
        'plop',
        'grains',
        'coo',
        'lap',
        'bamboo',
        'shake',
        'twitter',
        'wingsFlock',
      ],
    ]);
    for (const { name, rate, level } of heard) {
      expect(level.gain, name).toBeLessThanOrEqual(SHOT_GAIN[name]);
      // Rice is the one sound that is up where a hiss would be.
      if (name === 'grains') expect(rate).toBeLessThan(0.85);
    }
  });

  it('answer a click wherever it is on the screen, and whoever else is heard', () => {
    const cues = new Cues();
    const s = scene({ zoom: 20 });
    const aside = at(105);
    expect(cues.hear(s, aside, 0)).toBeUndefined();
    for (let i = 0; i < 9; i++) cues.hear(s, at(0, i), 0);
    const answer = cues.hear(s, { ...aside, asked: true }, 0)!;
    expect(answer.name).toBe('wallow');
    expect(answer.level.pan).toBeGreaterThan(0.5);
    expect(answer.level.gain).toBeGreaterThan(0.3 * SHOT_GAIN.wallow);
  });

  it('coo only now and then, however many flocks there are', () => {
    const cues = new Cues();
    const s = scene({ zoom: 20 });
    const coos = (now: number) =>
      [1, 2, 3].map((id) => cues.hear(s, at(4 * id, id, 'coo'), now)).filter(Boolean).length;
    expect([0, 1, 2.5, 4, 5.5, 6].map(coos)).toEqual([1, 0, 0, 0, 1, 0]);
    // One too far off to hear keeps nobody from it, and nothing else waits for them.
    const other = new Cues();
    expect(other.hear(s, at(80, 1, 'coo'), 0)).toBeUndefined();
    expect(other.hear(s, at(0, 2, 'coo'), 0)).toBeDefined();
    expect(other.hear(s, at(0, 2, 'grain'), 0.1)).toBeDefined();
  });

  it('lap at the banks one wave at a time, however many boats go by', () => {
    const cues = new Cues();
    const s = scene({ zoom: 20 });
    const laps = (now: number) =>
      [-20, 0, 20].map((east) => cues.hear(s, at(east, east, 'lap'), now)).filter(Boolean).length;
    expect([0, 0.5, 2, 3.5, 4.5, 6, 9].map(laps)).toEqual([1, 0, 0, 0, 1, 0, 1]);
    // From the bank beside them, softer than a net that lands there.
    const from = (east: number, kind: WildCue['kind']) => new Cues().hear(s, at(east, 1, kind), 0);
    expect(from(30, 'lap')!.level.gain).toBeLessThan(from(0, 'lap')!.level.gain);
    for (const east of [0, 25, 50])
      expect(from(east, 'lap')!.level.gain).toBeLessThan(from(east, 'net')!.level.gain);
    expect(from(75, 'lap')).toBeUndefined();
  });

  it('creak one clump of bamboo after the other as a gust goes along the bank', () => {
    const cues = new Cues();
    const s = scene({ zoom: 20 });
    const creaks = [0, 1, 2, 3, 4, 5, 6].filter((now) =>
      cues.hear(s, at(4 * now, now, 'creak'), now),
    );
    expect(creaks).toEqual([0, 3, 6]);
  });
});

it('plays the tune of an LED screen close by, and of one that was clicked wherever it is', () => {
  const s = scene({ zoom: 20 });
  const tune = { kind: 'jingle', id: 3, lng: 0, lat: 0 } as const;
  expect(new Cues().hear(s, tune, 0)?.name).toBe('jingle');
  const far = { ...tune, lng: 65 * METER };
  expect(new Cues().hear(s, far, 0)).toBeUndefined();
  expect(new Cues().hear(s, { ...far, asked: true }, 0)?.name).toBe('jingle');
});

describe('the streetlights at dusk', () => {
  /** What is heard of so many lamps a second along a street, 30 m apart, for so many seconds. */
  const wave = (rate: number, seconds: number, east = 0) => {
    const cues = new Cues();
    return Array.from({ length: rate * seconds }, (_, i) => {
      const lamp = {
        kind: 'lamp',
        id: 97 * i,
        lng: (east + 30 * (i % 3)) * METER,
        lat: 0,
      } as const;
      return { at: i / rate, cry: cues.hear(scene({ zoom: 20 }), lamp, i / rate) };
    }).flatMap(({ at, cry }) => (cry ? [{ at, ...cry }] : []));
  };

  it('are a scatter of soft clicks and hums as a street lights up, and not a volley', () => {
    const heard = wave(10, 20);
    expect(new Set(names(heard))).toEqual(new Set(['ballast', 'lampSwitch']));
    expect(heard.length).toBeGreaterThan(15);
    expect(heard.length).toBeLessThan(36);
    for (const name of ['ballast', 'lampSwitch'] as const) {
      const at = heard.filter((cry) => cry.name === name).map((cry) => cry.at);
      at.slice(1).forEach((time, i) => expect(time - at[i]!).toBeGreaterThanOrEqual(1.2));
    }
    // Softer than one that is clicked (soundscape.ts `TAP_GAIN`).
    for (const { name, level } of heard) expect(level.gain).toBeLessThan(1.3 * SHOT_GAIN[name]);
  });

  it('are heard only right here, and keep nobody else from being heard', () => {
    expect(wave(10, 5, 46)).toEqual([]);
    const cues = new Cues();
    const s = scene({ zoom: 20 });
    for (let id = 0; id < 40; id++) cues.hear(s, { kind: 'lamp', id, lng: 0, lat: 0 }, id / 100);
    const net = { kind: 'net', id: 1, lng: 5 * METER, lat: 0 } as const;
    expect(cues.hear(s, net, 1)?.name).toBe('castNet');
  });

  it('sound the same each time the same one comes on', () => {
    const of = (id: number) =>
      new Cues().hear(scene({ zoom: 20 }), { kind: 'lamp', id, lng: 0, lat: 0 }, 0);
    for (const id of [3, 40, 977]) expect(of(id)).toEqual(of(id));
  });
});

describe('the rice fields', () => {
  const hear = (kind: WildCue['kind'], east = 0, id = -7) =>
    new Cues().hear(scene({ zoom: 20 }), { kind, id, lng: east * METER, lat: 0 }, 0);
  const work = ['gate', 'squelch', 'seedling', 'sickle', 'sweep'] as const;

  it('have a sound for each kind of work, as low or high as whoever does it', () => {
    for (const kind of [...work, 'quacks'] as const) {
      expect(hear(kind)!.name).toBe(kind);
      expect(hear(kind)!.level.gain).toBe(SHOT_GAIN[kind]);
      const rates = Array.from({ length: 30 }, (_, id) => hear(kind, 0, -id)!.rate);
      expect(new Set(rates).size, kind).toBeGreaterThan(25);
      expect(Math.min(...rates), kind).toBeGreaterThan(0.85);
      expect(Math.max(...rates), kind).toBeLessThan(1.2);
    }
  });

  it('are heard from the dike beside them, and the small things only right there', () => {
    const reach = (kind: WildCue['kind']) => {
      let meters = 0;
      while (hear(kind, meters)) meters += 2;
      return meters;
    };
    for (const kind of work) {
      expect(reach(kind), kind).toBeLessThan(70);
      expect(hear(kind, 10)!.level.gain, kind).toBeLessThan(hear(kind)!.level.gain);
    }
    expect(reach('seedling')).toBeLessThan(reach('sweep'));
    expect(reach('sweep')).toBeLessThan(reach('gate'));
    // Whoever scatters a flock of ducks hears it, off to the side too.
    expect(hear('quacks', 85)!.level.gain).toBeGreaterThan(0.3 * hear('quacks')!.level.gain);
    expect(hear('quacks', 85)!.level.gain).toBeLessThan(hear('quacks')!.level.gain);
  });
});

describe('the vegetable beds and the dry fields', () => {
  const hear = (kind: WildCue['kind'], east = 0) =>
    new Cues().hear(scene({ zoom: 20 }), { kind, id: 5, lng: east * METER, lat: 0 }, 0);

  it('have a can of water and a whirl of dust: soft, and only from close by', () => {
    for (const [kind, name] of [
      ['sprinkle', 'pour'],
      ['dustwhirl', 'whoosh'],
    ] as const) {
      // prettier-ignore
      expect(hear(kind)!.name).toBe(name);
      expect(hear(kind)!.level.gain).toBeLessThan(hear('quacks')!.level.gain);
      expect(hear(kind, 200)).toBeUndefined();
    }
    // Slower than when a cloth goes by, as it is so much wider.
    expect(hear('dustwhirl')!.rate).toBeLessThan(0.75);
  });
});

describe('holes, leaves and loose stones in the street', () => {
  const cueAt = (kind: WildCue['kind'], east = 0, id = -7) =>
    ({ kind, id, lng: east * METER, lat: 0 }) as const;
  const hear = (kind: WildCue['kind'], east = 0, zoom = 19.5) =>
    new Cues().hear(scene({ zoom }), cueAt(kind, east), 0);
  const kinds = ['puddle', 'jolt', 'scatter', 'gravel'] as const;

  it('have a sound each, softer than an oar’s slap and only from close by', () => {
    for (const kind of kinds) {
      const { name, rate, level } = hear(kind)!;
      expect(name).toBe(kind);
      expect(rate).toBeGreaterThan(0.85);
      expect(rate).toBeLessThan(1.15);
      expect(level.gain).toBe(SHOT_GAIN[kind]);
      expect(level.gain).toBeLessThan(SHOT_GAIN.splash);
      expect(hear(kind, 20)!.level.gain, kind).toBeLessThan(0.55 * level.gain);
      expect(hear(kind, 20)!.level.pan, kind).toBeGreaterThan(0);
      expect(hear(kind, 60), kind).toBeUndefined();
    }
  });

  it('have leaves that go round in the wind rustle more softly than under wheels', () => {
    const { name, rate, level } = hear('rustle')!;
    expect(name).toBe('scatter');
    expect(rate).toBeLessThan(0.9);
    expect(level.gain).toBeLessThan(0.5 * SHOT_GAIN.scatter);
  });

  it('have tires come off the mud with the squelch of a field, lower', () => {
    const { name, rate, level } = hear('mire')!;
    expect(name).toBe('squelch');
    expect(rate).toBeLessThan(0.82);
    expect(level.gain).toBeLessThan(SHOT_GAIN.squelch);
  });

  it('are heard from where footsteps are, not over the whole city', () => {
    for (const kind of kinds) {
      expect(hear(kind, 0, 17), kind).toBeUndefined();
      expect(hear(kind, 0, 18.4)!.level.gain, kind).toBeLessThan(0.6 * SHOT_GAIN[kind]);
    }
  });

  it('are no drum roll where there is a lot of traffic, and hush nobody else', () => {
    /** How often each is heard in a minute in which wheels do it four times a second. */
    const minute = kinds.map((kind) => {
      const cues = new Cues();
      const times = Array.from({ length: 240 }, (_, i) => i / 4);
      return times.filter((now) => cues.hear(scene({ zoom: 20 }), cueAt(kind, 0, now), now)).length;
    });
    expect(minute).toEqual([30, 15, 20, 15]);
    const cues = new Cues();
    const s = scene({ zoom: 20 });
    const splashes = [0, 1, 2, 3].map((id) => cues.hear(s, cueAt('puddle', 0, id), 0));
    expect(splashes.filter(Boolean)).toHaveLength(1);
    // Those that had to wait took nobody's place among the few that are heard at once.
    expect(cues.hear(s, cueAt('net'), 0.1)?.name).toBe('castNet');
  });

  it('are loaded as soon as there is a hole in sight', () => {
    const lies = (kind: 'pothole' | 'cone') =>
      ({ kind: 'person', lng: 0, lat: 0, works: { kind } }) as SoundingAgent;
    expect(awaited(scene({ agents: [lies('cone')] }))).toEqual([]);
    expect(awaited(scene({ agents: [lies('cone'), lies('pothole')] }))).toEqual(['puddle', 'jolt']);
  });
});

it('has a ball on the floor of a court, and a cheer when it goes in, only near by', () => {
  const heard = (kind: 'dribble' | 'basket', zoom: number) =>
    new Cues().hear(scene({ zoom }), { kind, lng: 0, lat: 0, id: 1 }, 0)?.name;
  expect(heard('dribble', 20)).toBe('bounce');
  expect(heard('basket', 20)).toBe('cheer');
  expect(heard('dribble', 17.8)).toBeUndefined();
});

it('has somebody step into a hot spring softly, and children laugh there only now and then', () => {
  const cues = new Cues();
  const hear = (kind: 'dip' | 'frolic', now: number, id = 1) =>
    cues.hear(scene({ zoom: 20 }), { kind, lng: 0, lat: 0, id, calm: true }, now);
  const dip = hear('dip', 0)!;
  expect(dip.name).toBe('splash');
  expect(dip.level.gain).toBeLessThan(SHOT_GAIN.splash / 2);
  expect(hear('frolic', 1)?.name).toBe('kids');
  expect(hear('frolic', 4, 2)).toBeUndefined();
  expect(hear('frolic', 10, 2)?.name).toBe('kids');
});

it('makes a putt far softer than a drive', () => {
  const loud = (calm?: true) =>
    new Cues().hear(scene({ zoom: 20 }), { kind: 'golfhit', lng: 0, lat: 0, id: 1, ...(calm && { calm }) }, 0)!.level.gain; // prettier-ignore
  expect(loud(true)).toBeLessThan(loud() / 2);
});

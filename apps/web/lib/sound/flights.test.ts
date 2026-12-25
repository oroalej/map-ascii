// @vitest-environment node
import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Flights, type Takeoff } from './flights';
import { SHOT_GAIN } from './mix';
import { scene } from './scene.test-utils';

const METER = 1 / 111_200;
type BirdView = NonNullable<SoundingAgent['bird']>;
const SITS = { pose: 2 } as const;
const FLIES = { pose: 0 } as const;
const FLEES = { pose: 1, flees: true } as const;
type Doing = Omit<BirdView, 'species'>;
const bird = (
  id: number,
  doing: Doing,
  east = 0,
  species: BirdView['species'] = 'maya',
): SoundingAgent => ({
  ...{ kind: 'bird', inspectionId: id, lng: east * METER, lat: 0 },
  bird: { species, ...doing },
});
const flock = (doing: Doing, size = 8, species?: BirdView['species']) =>
  Array.from({ length: size }, (_, id) => bird(id, doing, id, species));

/** What is heard at each look, a quarter of a second apart. */
const looks = (over: Partial<Surroundings>, ...agents: readonly SoundingAgent[][]) => {
  const flights = new Flights();
  return agents.map((seen, i) => flights.step(scene({ ...over, agents: seen }), i / 4));
};

beforeEach(() => void vi.spyOn(Math, 'random').mockReturnValue(0.5));
afterEach(() => void vi.restoreAllMocks());

it('hears a flock leave: the nearest few, one after another, and a scolding', () => {
  const [sitting, leaving, gone] = looks({}, flock(SITS), flock(FLEES), flock(FLEES));
  expect(sitting).toEqual([]);
  const wings = leaving!.filter(({ name }) => name === 'wingsSmall');
  expect(wings).toHaveLength(5);
  wings.slice(1).forEach(({ delay }, i) => expect(delay).toBeGreaterThan(wings[i]!.delay));
  expect(wings[0]!.delay).toBe(0);
  expect(leaving!.at(-1)!.name).toBe('chirp');
  expect(gone).toEqual([]);
});

it('hears those that burst out of the leaves after the rain, and hardly those that bathe', () => {
  const [hidden, out] = looks({}, [], flock({ ...FLEES, flutters: true }));
  expect(hidden).toEqual([]);
  expect(out!.filter(({ name }) => name === 'wingsSmall')).toHaveLength(5);
  // But not those that are in view as it opens.
  expect(looks({}, flock({ ...FLEES, flutters: true }))[0]).toEqual([]);
  const [, bathing] = looks({}, flock(SITS), flock({ pose: 1, flutters: true }));
  expect(bathing).toHaveLength(1);
  expect(bathing![0]!.level.gain).toBeLessThan(0.5 * out![0]!.level.gain);
});

describe('a big flock of little birds', () => {
  /** Mayas in a field, side by side: one after another is off, `seconds` from the first to the last. */
  const wave = (
    size: number,
    seconds: number,
    doing: Doing = FLEES,
    species?: BirdView['species'],
  ) =>
    looks(
      {},
      ...Array.from({ length: Math.ceil(4 * seconds) + 5 }, (_, look) =>
        Array.from({ length: size }, (_seat, i): SoundingAgent => {
          const { inspectionId: _, ...agent } = bird(
            0,
            look / 4 > (seconds * i) / size ? doing : SITS,
            (80 * i) / size - 40,
            species,
          );
          return { ...agent, drawSeed: -1 - i, fieldLabel: 'Maya' };
        }),
      ),
    );
  const whirrs = (heard: readonly Takeoff[]) => heard.filter(({ name }) => name === 'wingsFlock');

  it('is one whirr that goes with the wave, and neither forty sounds nor none', () => {
    const heard = wave(36, 2);
    const all = heard.flat();
    // The first few that go are told apart, and then nobody is.
    const single = all.filter(({ name }) => name === 'wingsSmall').length;
    expect(single).toBeGreaterThan(0);
    expect(single).toBeLessThanOrEqual(5);
    for (const look of heard) expect(whirrs(look).length).toBeLessThanOrEqual(1);
    const rolling = whirrs(all);
    expect(rolling.length).toBeGreaterThanOrEqual(6);
    rolling
      .slice(1)
      .forEach(({ level }, i) => expect(level.pan).toBeGreaterThan(rolling[i]!.level.pan));
    // It never breaks off on the way: something is off at every look until the last of them has gone.
    expect(heard.slice(1, 9).every(({ length }) => length > 0)).toBe(true);
    expect(heard.slice(10).flat()).toEqual([]);
  });

  it('is loudest from the middle, softer if nobody scared them, and grows with how many go', () => {
    const [, at] = wave(30, 0);
    expect(whirrs(at!)).toHaveLength(1);
    expect(at!.map(({ name }) => name)).not.toContain('wingsSmall');
    const gain = (heard: Takeoff[][]) =>
      Math.max(...whirrs(heard.flat()).map(({ level }) => level.gain));
    expect(gain(wave(30, 0, FLIES))).toBeLessThan(gain(wave(30, 0)));
    expect(gain(wave(12, 0))).toBeLessThan(gain(wave(30, 0)));
    expect(gain(wave(30, 0))).toBeLessThanOrEqual(SHOT_GAIN.wingsFlock);
    const far = (east: number, doing: Doing) => {
      const there = (what: Doing) =>
        Array.from({ length: 20 }, (_, i) => bird(i, what, east + i / 9));
      return whirrs(looks({}, there(SITS), there(doing))[1]!)[0]?.level.gain ?? 0;
    };
    expect(far(0, FLIES)).toBeGreaterThan(2 * far(40, FLIES));
    expect(far(95, FLIES)).toBe(0);
    // The visitor hears whom they scare.
    expect(far(80, FLEES)).toBeGreaterThan(0.2 * far(0, FLEES));
  });

  it('is only for little birds: ducks are the nearest few, as ever', () => {
    const [, off] = wave(40, 0, FLEES, 'duck');
    expect(off!.map(({ name }) => name)).toEqual(Array.from({ length: 5 }, () => 'wingsBroad'));
  });

  it('that hops about as it feeds is one light flutter at a time', () => {
    const feeding = Array.from({ length: 40 }, (_, look) =>
      Array.from({ length: 30 }, (_, i): SoundingAgent => ({
        ...bird(i, (look + 4 * i) % 60 < 2 ? FLIES : SITS, i - 15),
        fieldLabel: 'Maya',
      })),
    );
    const heard = looks({}, ...feeding).flat();
    expect(heard.length).toBeGreaterThan(2);
    expect(heard.length).toBeLessThanOrEqual(10);
    for (const { name, level } of heard) {
      expect(name).toBe('wingsSmall');
      expect(level.gain).toBeLessThan(0.4 * SHOT_GAIN.wingsSmall);
    }
  });
});

it('gives each species its own wings', () => {
  const heard = (species: BirdView['species']) =>
    looks({}, flock(SITS, 1, species), flock(FLEES, 1, species))[1]!.map(({ name }) => name);
  expect(heard('pigeon')).toEqual(['wingsPigeon']);
  expect(heard('egret')).toEqual(['wingsBroad']);
  expect(heard('swallow')).toEqual(['wingsSmall', 'twitter']);
});

it('hears birds in the air only as they start to swerve, and not again at once', () => {
  const swerves = looks({}, [bird(1, FLIES)], [bird(1, FLEES)], [bird(1, FLIES)], [bird(1, FLEES)]);
  expect(swerves.map((heard) => heard.length > 0)).toEqual([false, true, false, false]);
  expect(looks({}, [bird(1, FLIES)], [bird(1, FLIES, 1)])).toEqual([[], []]);
  // One that comes into view on the run was never seen to start.
  expect(looks({}, [], [bird(1, FLEES)])).toEqual([[], []]);
});

it('is quieter for birds that go by themselves, and for those far off, unless pointed at', () => {
  const gain = (doing: Doing, east = 0, zoom = 19) =>
    looks({ zoom }, [bird(1, SITS, east)], [bird(1, doing, east)])[1]![0]?.level.gain ?? 0;
  expect(gain(FLIES)).toBeGreaterThan(0);
  expect(gain(FLIES)).toBeLessThan(gain(FLEES));
  expect(gain(FLIES, 30)).toBeLessThan(gain(FLIES));
  expect(gain(FLIES, 75)).toBe(0);
  expect(gain(FLEES, 75)).toBeGreaterThan(0.2 * gain(FLEES));
  expect(gain(FLEES, 0, 16)).toBeLessThan(gain(FLEES));
  const east = looks({}, [bird(1, SITS, 60)], [bird(1, FLEES, 60)])[1]![0]!;
  expect(east.level.pan).toBeGreaterThan(0.2);
});

it('leaves the crying to a bird that has just answered a click', () => {
  const flights = new Flights();
  flights.step(scene({ agents: flock(SITS) }), 0);
  expect(flights.answers(0.1)).toBe(true);
  const heard = flights.step(scene({ agents: flock(FLEES) }), 0.25);
  expect(new Set(heard.map(({ name }) => name))).toEqual(new Set(['wingsSmall']));
});

it('lets no bird answer a click when one of its flock has just cried', () => {
  const flights = new Flights();
  flights.step(scene({ agents: flock(SITS) }), 0);
  expect(flights.step(scene({ agents: flock(FLEES) }), 0.25).at(-1)!.name).toBe('chirp');
  expect(flights.answers(0.4)).toBe(false);
  expect(flights.answers(2)).toBe(true);
});

it('has an egret complain once in a while, and leaves bats that set out by themselves alone', () => {
  const [, off] = looks({}, flock(SITS, 3, 'egret'), flock(FLEES, 3, 'egret'));
  expect(off!.map(({ name }) => name)).not.toContain('egretCroak');
  vi.mocked(Math.random).mockReturnValue(0.2);
  const [, cross] = looks({}, flock(SITS, 3, 'egret'), flock(FLEES, 3, 'egret'));
  expect(cross!.filter(({ name }) => name === 'egretCroak')).toHaveLength(1);
  const [, streaming] = looks({}, flock(SITS, 30, 'bat'), flock(FLIES, 30, 'bat'));
  expect(streaming).toEqual([]);
});

it('hears bats that are shooed flap off, and one of them scold', () => {
  const stream = (doing: Doing) => flock(doing, 4, 'bat');
  const [passing, shooed, swerving] = looks({}, stream(FLIES), stream(FLEES), stream(FLEES));
  expect(passing).toEqual([]);
  expect(shooed!.map(({ name }) => name)).toEqual([
    ...Array.from({ length: 4 }, () => 'batFlurry'),
    'batScold',
  ]);
  expect(swerving).toEqual([]);
  // One that was never seen before is heard all the same, but not after nobody looked for a while.
  expect(looks({}, [], stream(FLEES))[1]).toHaveLength(5);
  expect(looks({}, stream(FLEES))[0]).toEqual([]);
  // It never leaves, so it is heard again and again for as long as someone is after it.
  const chased = looks({}, ...Array.from({ length: 28 }, () => [bird(1, FLEES, 0, 'bat')]));
  expect(chased.flat().filter(({ name }) => name === 'batFlurry')).toHaveLength(3);
  // Off to the side of the view as well: that is where the cursor is.
  const [, aside] = looks({}, [bird(1, FLIES, 60, 'bat')], [bird(1, FLEES, 60, 'bat')]);
  expect(aside).toHaveLength(2);
});

it('leaves the hundreds of a flock at sunset to be heard as one', () => {
  const mark = { glyph: '>', color: 0 };
  const swarm = (doing: Doing) => flock({ ...doing, mark }, 40, 'swallow');
  expect(looks({}, swarm(FLIES), swarm(FLEES), swarm(FLIES)).flat()).toEqual([]);
});

it('hears an egret flutter after its carabao softly, and not every time', () => {
  const egret = (doing: Doing, fieldLabel?: string): SoundingAgent[] => [
    { ...bird(1, doing, 0, 'egret'), ...(fieldLabel && { fieldLabel }) },
  ];
  const [, off] = looks({}, egret(SITS), egret(FLIES));
  const hops = [SITS, FLIES, SITS, FLIES, SITS, FLIES].map((doing) => egret(doing, 'with it'));
  const heard = looks({}, ...hops).flat();
  expect(heard).toHaveLength(1);
  expect(heard[0]!.level.gain).toBeLessThan(off![0]!.level.gain);
  expect(heard[0]!.rate).toBeGreaterThan(off![0]!.rate);
});

it('hears an egret that is scared off a carabao', () => {
  const { bird: _, ...on } = bird(9, SITS, 0, 'egret');
  const carabao: SoundingAgent = { ...on, kind: 'person', rider: { drawSeed: 1, back: 0.3 } };
  const [, off] = looks({}, [carabao], [bird(1, FLEES, 0, 'egret')]);
  expect(off!.map(({ name }) => name)).toEqual(['wingsBroad']);
});

it('makes nothing of what happened while nobody was looking', () => {
  const flights = new Flights();
  flights.step(scene({ agents: flock(SITS) }), 0);
  expect(flights.step(scene({ agents: flock(FLIES) }), 60)).toEqual([]);
});

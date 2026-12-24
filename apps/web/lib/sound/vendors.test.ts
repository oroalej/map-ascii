// @vitest-environment node
import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { scene } from './scene.test-utils';
import { Vendors } from './vendors';

const METER = 1 / 111_200;
type Peddler = NonNullable<SoundingAgent['peddler']>;
const vendor = (over: Partial<Peddler>, east = 0, id = 1): SoundingAgent => ({
  ...{ kind: 'person', inspectionId: id, lng: east * METER, lat: 0 },
  peddler: {
    ...{ id: 'broth', label: 'Broth', prop: 'pole-buckets' },
    parasol: 0,
    lamp: 0,
    ...over,
  },
});
const serving = (served: number, calls = 1) => vendor({ calls, stand: { ready: true, served } });
const local = { shouts: new Map([['broth', 'he-yo']]) };

/** What is heard at each look, a quarter of a second apart. */
const looks = (over: Partial<Surroundings>, ...agents: SoundingAgent[]) => {
  const vendors = new Vendors();
  return agents.map((agent, i) => vendors.step(scene({ ...over, agents: [agent] }), i / 4, local));
};
const names = (heard: ReturnType<Vendors['step']>) => heard.map(({ sound }) => sound.name);

beforeEach(() => void vi.spyOn(Math, 'random').mockReturnValue(0.5));
afterEach(() => void vi.restoreAllMocks());

it('hears vendors who call of their own accord, close by and not all the time', () => {
  const heard = looks({}, vendor({ calls: 4 }), vendor({ calls: 5 }), vendor({ calls: 6 }));
  expect(heard.map(names)).toEqual([[], ['shout'], []]);
  expect(heard[1]![0]!).toMatchObject({ sound: { words: 'he-yo' }, who: 1 });
  const gain = (east: number, zoom = 19) =>
    looks({ zoom }, vendor({ calls: 1 }, east), vendor({ calls: 2 }, east))[1]![0]?.level.gain ?? 0;
  expect(gain(0)).toBeLessThan(1);
  expect(gain(25)).toBeLessThan(0.5 * gain(0));
  expect(gain(25)).toBeGreaterThan(0);
  expect(gain(55)).toBe(0);
  expect(gain(0, 13)).toBe(0);
  // Others are heard after a while, and those without words never.
  const vendors = new Vendors();
  const at = (now: number, calls: number, id = 'broth') =>
    names(vendors.step(scene({ agents: [vendor({ calls, id })] }), now, local));
  expect([at(0, 1), at(0.5, 2), at(1, 2)]).toEqual([[], ['shout'], []]);
  expect([at(30, 2), at(30.5, 3)]).toEqual([[], ['shout']]);
  expect([at(60, 3, 'mute'), at(60.5, 4, 'mute')]).toEqual([[], []]);
});

it('leaves the call to the click that asked for it', () => {
  const vendors = new Vendors();
  const step = (calls: number, now: number, answered?: Set<number>) =>
    names(vendors.step(scene({ agents: [vendor({ calls })] }), now, local, answered));
  step(1, 0);
  expect(step(2, 0.25, new Set([1]))).toEqual([]);
  // Nobody came, so they call again.
  expect(step(3, 1)).toEqual(['shout']);
});

it('hears a bell that was asked for once more, and else leaves it to the street', () => {
  const { stand } = serving(0).peddler!;
  const bell = { bellRingers: new Set(['broth']) };
  const again = (id: number, more: Partial<Peddler>) => {
    const vendors = new Vendors();
    const [, heard] = [1, 2].map((calls) =>
      vendors.step(scene({ agents: [vendor({ calls, ...more }, 0, id)] }), calls / 4, bell),
    );
    return heard!.map(({ sound, who }) => [sound.name, who]);
  };
  expect([again(6, { stand }), again(7, { stand })]).toEqual([
    [['vendorBell', 2]],
    [['vendorBell', 3]],
  ]);
  expect(again(6, {})).toEqual([]);
});

it('hears the first egg crack, and no more', () => {
  const eggs = (served: number) =>
    vendor({ calls: 1, stand: { ready: true, served, serves: 'egg' } });
  expect(looks({}, eggs(0), eggs(1), eggs(2), eggs(3)).map(names)).toEqual([[], ['crack'], [], []]);
});

it('hears the ladle now and then, and the joy of whoever is first', () => {
  const heard = looks({}, serving(0), serving(1), serving(1), serving(2), serving(3));
  expect(heard.map(names)).toEqual([[], ['scoop', 'mm'], [], ['scoop'], ['scoop']]);
  expect(heard[1]![1]!.sound.after).toBeGreaterThan(1);
  vi.mocked(Math.random).mockReturnValue(0.9);
  expect(looks({}, serving(0), serving(1), serving(2)).map(names)).toEqual([
    [],
    ['scoop', 'mm'],
    [],
  ]);
  // The end of it makes no sound, nor whoever comes into view while they are served.
  expect(looks({}, serving(3), vendor({ calls: 1 })).flat()).toEqual([]);
});

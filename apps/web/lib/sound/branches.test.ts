import type { SoundingAgent } from '@atlas/renderer';
import { expect, it } from 'vitest';
import { Branches } from './branches';
import { SHOT_GAIN } from './mix';
import { HALF, scene } from './scene.test-utils';
import { SOUND_RATE, synthesize } from './synth';
import { takesOf } from './takes';

type Fallen = NonNullable<SoundingAgent['branch']>;
const branch = (over: Partial<Fallen> = {}, lng = 0): SoundingAgent => ({
  ...{ kind: 'vehicle', prop: 'branch', lng, lat: 0 },
  branch: {
    ...{ length: 4, width: 2, seed: 7, fallen: 1, withered: 0, tree: [0, 0], crown: 4 },
    ...over,
  },
});
/** The names of what is heard in each look, a quarter of a second apart. */
const hear = (looks: readonly (readonly SoundingAgent[])[], zoom = 19) => {
  const branches = new Branches();
  return looks.map((agents, i) => branches.step(scene({ agents: [...agents], zoom }), i / 4));
};
const names = (looks: ReturnType<typeof hear>) => looks.flat().map(({ name }) => name);

it('cracks and comes down once, where it is seen to fall', () => {
  const looks = hear([
    [branch({ fallen: 0.1 })],
    [branch({ fallen: 0.6 })],
    ...Array.from({ length: 20 }, () => [branch()]),
  ]);
  expect(names(looks)).toEqual(['limbFall']);
  expect(looks[0]).toHaveLength(1);
  // One that has come into view lies there already, and each of two that fall is heard.
  expect(names(hear([[branch()], [branch()]]))).toEqual([]);
  const two = [branch({ fallen: 0.2 }), branch({ fallen: 0.2, seed: 8 })];
  expect(names(hear([two, two]))).toEqual(['limbFall', 'limbFall']);
});

it('is loudest in the middle of the view, and silent far off and from far up', () => {
  const gain = (lng: number, zoom?: number) =>
    hear([[branch({ fallen: 0.1 }, lng)]], zoom)[0]![0]?.level.gain ?? 0;
  expect(gain(0)).toBeCloseTo(SHOT_GAIN.limbFall);
  expect(gain(HALF / 2)).toBeLessThan(gain(0) / 2);
  expect(gain(HALF / 2)).toBeGreaterThan(0);
  expect(gain(1.5 * HALF)).toBe(0);
  expect(gain(0, 16)).toBeLessThan(gain(0));
  expect(gain(0, 13)).toBe(0);
});

it('rustles pull after pull while it is dragged, and no longer', () => {
  const lies = Array.from({ length: 8 }, () => [branch()]);
  const looks = hear([...lies, ...Array.from({ length: 40 }, () => [branch({ hauled: true })]), ...lies]); // prettier-ignore
  const pulls = looks.flatMap((cries, i) => cries.map(({ name }) => [name, i / 4] as const));
  expect(new Set(pulls.map(([name]) => name))).toEqual(new Set(['limbDrag', 'hup']));
  const at = (which: string) => pulls.flatMap(([name, time]) => (name === which ? [time] : []));
  const [drags, heaves] = [at('limbDrag'), at('hup')];
  expect(drags[0]).toBe(2);
  expect(drags.at(-1)).toBeLessThan(12);
  const gaps = drags.slice(1).map((time, i) => time - drags[i]!);
  expect(Math.min(...gaps)).toBeGreaterThan(1);
  expect(Math.max(...gaps)).toBeLessThan(2.3);
  // They heave at the first pull, and at a few of the others.
  expect(heaves[0]).toBe(2);
  expect(heaves).toHaveLength(Math.ceil(drags.length / 5));
  for (const time of heaves) expect(drags).toContain(time);
});

it('cracks first, then lands, and is dragged softly', () => {
  const takes = (name: 'limbFall' | 'limbDrag') =>
    Array.from({ length: takesOf(name) }, (_, take) => synthesize(name, take));
  const rms = (x: Float32Array) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);
  /** How loud each tenth of a second of it is. */
  const tenths = (x: Float32Array) =>
    Array.from({ length: Math.floor((10 * x.length) / SOUND_RATE) }, (_, i) =>
      rms(x.slice((i * SOUND_RATE) / 10, ((i + 1) * SOUND_RATE) / 10)),
    );
  const loudest = (name: 'limbFall' | 'limbDrag') =>
    Math.max(...takes(name).flatMap(tenths)) * SHOT_GAIN[name];
  for (const x of takes('limbFall')) {
    const loud = tenths(x);
    const [crack, rush, landing] = [loud.slice(0, 3), loud.slice(3, 5), loud.slice(5, 9)];
    expect(Math.max(...crack)).toBeGreaterThan(1.5 * Math.max(...rush));
    expect(Math.max(...landing)).toBeGreaterThan(1.5 * Math.max(...rush));
    expect(loud.at(-1)).toBeLessThan(0.1 * Math.max(...landing));
  }
  expect(loudest('limbDrag')).toBeLessThan(0.6 * loudest('limbFall'));
});

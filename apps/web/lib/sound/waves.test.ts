import type { Interaction } from '@atlas/renderer';
import { expect, it } from 'vitest';
import { answer, byItself } from './taps';

const at = { lng: 0, lat: 0 };

it('slaps lower and louder the harder a wave is, and rattles a fence or a gate', () => {
  const slap = (force: number, fence = false): Interaction => ({
    kind: 'slap',
    force,
    fence,
    ...at,
  });
  const [[soft], [hard]] = [answer(slap(0.2)), answer(slap(0.9))];
  expect([soft!.name, hard!.name]).toEqual(['splash', 'splash']);
  expect(hard!.gain).toBeGreaterThan(2 * soft!.gain!);
  expect(hard!.rate).toBeLessThan(soft!.rate!);
  expect(answer(slap(0.9, true)).map(({ name }) => name)).toEqual(['splash', 'gate']);
  // Nobody clicked it: it is heard from where it is.
  expect(byItself(slap(0.5))).toBe('splash');
});

it('has a block with more houses that cheer louder, but never shouting', () => {
  const cheers = (houses: number): Interaction => ({ kind: 'cheers', houses, ...at });
  const gain = (houses: number) => answer(cheers(houses))[0]!.gain!;
  expect(answer(cheers(3))).toMatchObject([{ name: 'cheer' }]);
  expect(gain(6)).toBeGreaterThan(gain(1));
  expect(gain(40)).toBeLessThan(1);
  expect(byItself(cheers(3))).toBe('cheer');
  expect(answer(cheers(3), {}, { past: true })).toEqual([]);
});

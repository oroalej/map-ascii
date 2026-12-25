import { expect, it } from 'vitest';
import { answer, byItself } from './taps';

const heard = (did: 'flaps' | 'tears' | 'lands', past = false) =>
  answer({ kind: 'billboard', did, lng: 0, lat: 0 }, {}, { past });

it('flaps like a tarp, tears louder, and is silent in the past', () => {
  const [flap, tear, land] = [heard('flaps')[0]!, heard('tears')[0]!, heard('lands')[0]!];
  for (const one of [flap, tear, land]) expect(one.name).toMatch(/^tarp/);
  expect(tear.gain ?? 1).toBeGreaterThan(flap.gain ?? 1);
  expect(heard('tears', true)).toEqual([]);
});

it('is heard without a click when a gust tears one', () => {
  expect(byItself({ kind: 'billboard', did: 'tears', lng: 0, lat: 0 })).toMatch(/^tarp/);
});

import { describe, expect, it } from 'vitest';
import type { VisibleAgent } from '../life/simulate';
import { HumpSounds } from './hump-sounds';
import type { WildScene } from './scene';

const car = (bump?: readonly [number, number], inspectionId = 7) =>
  ({ kind: 'vehicle', lng: 1, lat: 2, inspectionId, ...(bump && { bump }) }) as VisibleAgent;
const heard = (sounds: HumpSounds, ...agents: VisibleAgent[]) =>
  (sounds.update({ agents } as unknown as WildScene).cues ?? []).map(({ kind, id }) => [kind, id]);

describe('HumpSounds', () => {
  it('thumps once as the front wheels come down, and once for the rear ones', () => {
    const sounds = new HumpSounds();
    const way: (readonly [number, number] | undefined)[] = [
      undefined,
      [0.3, 0],
      [0.9, 0],
      [1, 0],
      [0.4, 0],
      [0.1, 0],
      [0, 0.5],
      [0, 0.95],
      undefined,
      undefined,
    ];
    expect(way.map((bump) => heard(sounds, car(bump)).length)).toEqual([
      0, 0, 0, 0, 1, 0, 0, 0, 1, 0,
    ]);
  });

  it('tells vehicles apart, and forgets those that are gone', () => {
    const sounds = new HumpSounds();
    expect(heard(sounds, car([1, 0], 1), car([0, 1], 2))).toEqual([]);
    expect(heard(sounds, car([0.2, 0], 1), car(undefined, 2))).toEqual([
      ['hump', 1],
      ['hump', 2],
    ]);
    heard(sounds, car([0, 1], 3));
    expect(heard(sounds)).toEqual([]);
    expect(heard(sounds, car(undefined, 3))).toEqual([]);
  });
});

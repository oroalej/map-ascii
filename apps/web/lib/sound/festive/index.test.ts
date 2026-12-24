// @vitest-environment node
import type { FestiveSound } from '@atlas/renderer';
import { describe, expect, it, vi } from 'vitest';
import { carryOf } from '../carry';
import { SHOT_GAIN } from '../mix';
import { LOOP_NAMES, SHOT_NAMES } from '../synth';
import { answer } from '../taps';
import { scene } from '../scene.test-utils';
import { FestiveShots, festiveLoops } from '.';
import type * as Tables from './tables';

vi.mock('./tables', async (original) => ({
  ...(await original<typeof Tables>()),
  FESTIVE_HEARD: { hymn: { loop: 'rosary', gain: 0.5 }, boom: { shot: 'burst', rate: 1.2 }, toll: { shot: 'bell' }, ride: { shot: 'squeal', or: 'carnivalLaugh' } }, // prettier-ignore
}));

const METER = 1 / 111_200;
const heard = (of: string, east: number, over: object = {}) =>
  ({ of, lng: east * METER, lat: 0, ...over }) as unknown as FestiveSound;

describe('festive sounds', () => {
  it('plays the nearest of many places as one loop', () => {
    const one = festiveLoops(scene({ festive: [heard('hymn', 5)] })).get('rosary')!;
    const many = festiveLoops(scene({ festive: [heard('hymn', 40), heard('hymn', 5), heard('hymn', 60)] })); // prettier-ignore
    expect([...many.keys()]).toEqual(['rosary']);
    expect(many.get('rosary')).toEqual(one);
    expect(one.level).toBeGreaterThan(0.2);
    expect(one.level).toBeLessThanOrEqual(0.5);
    const faint = festiveLoops(scene({ festive: [heard('hymn', 5, { level: 0.1 })] }));
    expect(faint.get('rosary')!.level).toBeCloseTo(one.level * 0.1);
    expect(festiveLoops(scene({ festive: [heard('hymn', 20 * carryOf('rosary'))] })).size).toBe(0);
  });

  it('plays what happens once a single time, never late, and not all of it at once', () => {
    const shots = new FestiveShots();
    const now = scene({ festive: [heard('boom', 5, { id: 1 })] });
    const [first] = shots.step(now, 0);
    expect(first).toMatchObject({ name: 'burst' });
    // The player finds one that was not heard last.
    expect(first).not.toHaveProperty('who');
    expect(first!.level.gain).toBeLessThanOrEqual(SHOT_GAIN.burst);
    expect(shots.step(now, 1)).toEqual([]);
    expect(shots.step(scene({ festive: [heard('boom', 5, { id: 2, age: 3 })] }), 2)).toEqual([]);
    const lots = [3, 4, 5].map((id) => heard('boom', id, { id }));
    expect(shots.step(scene({ festive: lots }), 3)).toHaveLength(1);
  });

  it('rings one and the same bell at one pitch, and has no two bursts alike', () => {
    const strokes = (of: string) => {
      const shots = new FestiveShots();
      const step = (id: number) => shots.step(scene({ festive: [heard(of, 5, { id })] }), id * 9);
      return [1, 2, 3].map((id) => step(id)[0]!);
    };
    for (const stroke of strokes('toll')) expect(stroke).toMatchObject({ rate: 1, who: 0 });
    expect(new Set(strokes('boom').map(({ rate }) => rate)).size).toBe(3);
  });

  it('takes turns between two sounds', () => {
    const shots = new FestiveShots();
    const heardOf = [0, 1, 2, 3].map((id) => shots.step(scene({ festive: [heard('ride', 5, { id })] }), id * 9)[0]!); // prettier-ignore
    expect(heardOf.map(({ name }) => name)).toEqual(['squeal', 'carnivalLaugh', 'squeal', 'carnivalLaugh']); // prettier-ignore
  });

  it('answers a click', () => {
    const tap = { kind: 'festive', of: 'river-candle', lng: 0, lat: 0 } as const;
    expect(answer(tap).map(({ name }) => name)).toEqual(['flame', 'plop']);
  });

  it('has every sound a name of its own', () => {
    expect(new Set(LOOP_NAMES).size).toBe(LOOP_NAMES.length);
    expect(new Set(SHOT_NAMES).size).toBe(SHOT_NAMES.length);
  });
});

import { beforeEach, expect, it, vi } from 'vitest';
import type { RaisedThing } from '../raised';
import { pressRaised, raisedAt } from './raised';
import type { AtlasState } from './state';

const felt = vi.hoisted(() => vi.fn());
vi.mock('./answers', () => ({ feelAt: felt }));
vi.mock('./view', () => ({ groundAt: (_: unknown, point: unknown) => point }));

const wall: RaisedThing = { of: 'gate', at: [1, 2] };
const at = vi.fn((_place: unknown, _slack?: number): RaisedThing | undefined => wall);
const emit = vi.fn();
const atlasWith = (seen: object | undefined, all: object | undefined = { at }) =>
  ({
    raised: { all },
    camera: { lng: 0, lat: 13, zoom: 20.4 },
    modules: { tiltRead: { at: () => seen } },
    emit,
  }) as unknown as AtlasState;
beforeEach(() => vi.clearAllMocks());

it('looks for a wall a little beside where something upright is seen, and elsewhere only for a roof', () => {
  const seen = { thing: true, built: false, leaves: false, foot: [5, 6] };
  expect(raisedAt(atlasWith(seen), [0, 0])).toBe(wall);
  expect(at.mock.lastCall![0]).toEqual([5, 6]);
  expect(at.mock.lastCall![1]).toBeGreaterThan(0.8);
  raisedAt(atlasWith({ ...seen, thing: false }), [0, 0]);
  expect(at.mock.lastCall![1]).toBeUndefined();
});

it('finds none behind leaves, before the map leans, or before it is known what is seen', () => {
  expect(raisedAt(atlasWith({ leaves: true, foot: [5, 6] }), [0, 0])).toBeUndefined();
  expect(raisedAt(atlasWith(undefined), [0, 0])).toBeUndefined();
  expect(raisedAt({ ...atlasWith({}), raised: {} } as AtlasState, [0, 0])).toBeUndefined();
  expect(at).not.toHaveBeenCalled();
});

it('says what was touched, and somebody near it may look up', () => {
  pressRaised(atlasWith({}), wall);
  expect(emit).toHaveBeenCalledWith('interact', { kind: 'stands', of: 'gate', lng: 1, lat: 2 });
  expect(felt).toHaveBeenCalledTimes(1);
  pressRaised(atlasWith({}), { ...wall, of: 'hedge' });
  expect(felt).toHaveBeenCalledTimes(1);
});

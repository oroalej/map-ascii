import { afterEach, expect, it, vi } from 'vitest';
import type { FestiveTapKind, MainsTap } from '../festive/types';
import { tapFestive } from './events';
import type { AtlasState } from './state';

const at = [123.18, 13.62] as const;
const [lng, lat] = at;
const outage = { lamp: at };
/** A map on which a click did that to something of the season's, and what came of it. */
const clicked = (did: FestiveTapKind | MainsTap | undefined, power = {}) => {
  const emit = vi.fn();
  const mains = { whole: true, trip: vi.fn(), wake: () => true, crowd: () => 3, outage, revived: outage, ...power }; // prettier-ignore
  const atlas = {
    emit,
    events: { festive: { tap: () => did } },
    mains: { power: mains },
    people: {},
    layers: {},
    tileCache: { tilesToDraw: () => [] },
    cells: { windowTiles: {} },
  } as unknown as AtlasState;
  return { of: tapFestive(atlas, { at }), told: emit.mock.calls.map(([, event]) => event as unknown), trip: mains.trip }; // prettier-ignore
};
vi.mock('./state', async (original) => ({ ...(await original<object>()), lifeActive: () => true }));
vi.mock('./answers', async (original) => ({ ...(await original<object>()), feelAt: vi.fn() }));
afterEach(() => vi.clearAllMocks());

it('tells of a click on something of the season, and of none where nothing is', () => {
  expect(clicked('parol').told).toEqual([{ kind: 'festive', of: 'parol', lng, lat }]);
  expect(clicked(undefined)).toMatchObject({ of: undefined, told: [] });
});

it('has a parol go out with the click of a switch, and take its block with it once the fuse blows', () => {
  expect(clicked('light-off').told).toEqual([{ kind: 'lamp', on: false, lng, lat }]);
  const { told, trip } = clicked('light-fuse');
  expect(trip).toHaveBeenCalledOnce();
  expect(told).toEqual([{ kind: 'outage', on: true, crowd: 3, lng, lat }]);
  // While a storm has cut the power elsewhere it is only one more switch.
  const other = clicked('light-fuse', { whole: false });
  expect(other.trip).not.toHaveBeenCalled();
  expect(other.told).toEqual([{ kind: 'lamp', on: true, lng, lat }]);
});

it('brings the light back at a click on a parol without power, unless that is too soon', () => {
  expect(clicked('light-dark').told).toEqual([{ kind: 'outage', on: false, crowd: 3, lng, lat }]);
  expect(clicked('light-dark', { wake: () => false })).toMatchObject({ of: 'light-dark', told: [] }); // prettier-ignore
});

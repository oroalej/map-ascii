import { epochDay, type CityGatherings } from '@atlas/shared';
import { beforeEach, expect, it, vi } from 'vitest';
import { skyAnchor } from '../life/sky';
import { GatheringsState, gatheringNow, venuesNow } from './gatherings';
import type { AtlasState } from './state';

const view = vi.hoisted(() => ({ bounds: [0, 0, 0.01, 0.01] }));
vi.mock('./view', () => ({ viewBounds: () => view.bounds }));
const draw = vi.hoisted(() => vi.fn());
vi.mock('../gatherings', () => ({ Venues: class { draw = draw } })); // prettier-ignore

const yard = (lng: number, lat: number) => ({ school: `${lng}`, at: [lng, lat], size: [30, 20], faces: 0, pole: [0, -9], doors: [[0, -12]] }); // prettier-ignore
const file = {
  version: 1,
  calendar: { terms: [{ from: { month: 6, day: 8 }, to: { month: 12, day: 18 } }], holidays: [] },
  ceremony: { weekday: 1, at: 425, flag: 'PH' },
  venues: [{ id: 'oval', track: { center: [0.005, 0.005] }, stand: {}, meets: { starts: [{ month: 9, weekday: 1, nth: 2, offset_days: 0 }], days: 3, hours: [450, 1050] } }], // prettier-ignore
  yards: [yard(0.002, 0.002), yard(0.02, 0.002)],
} as unknown as CityGatherings;
const MONDAY = epochDay(2026, 9, 14);

/** The map at a day and minute, by the clock or at an hour that is only shown. */
const atlasAt = (
  epoch: number,
  minutes: number,
  over: { season?: string; live?: boolean; zoom?: number; era?: number } = {},
) => {
  const { season = 'auto', live = false, zoom = 18, era } = over;
  const gatherings = new GatheringsState();
  gatherings.file = file;
  return {
    gatherings,
    camera: { zoom },
    now: () => new Date((1000 + minutes * 60) * 1000),
    timeline: { era, history: { mapFrom: 2020 }, year: 2026 },
    life: { season },
    day: {
      folkloreDate: { epochDay: epoch },
      cityMinutes: minutes,
      midnight: live ? 1000 : undefined,
      season: season === 'auto' ? undefined : { id: season, gathering: season },
    },
  } as unknown as AtlasState;
};
beforeEach(() => {
  view.bounds = [0, 0, 0.01, 0.01];
});

it('lines up the schools in view on a Monday of the school year, about the time of the flag', () => {
  const at = (day: number, minutes: number, over = {}) => gatheringNow(atlasAt(day, minutes, over));
  expect(at(MONDAY, 425)!.yards).toEqual([file.yards[0]]);
  expect(at(MONDAY, 425)!.venue).toBeUndefined();
  expect([at(MONDAY, 410), at(MONDAY, 440), at(MONDAY + 1, 425)]).toEqual([undefined, undefined, undefined]); // prettier-ignore
  // Christmas break; but whoever picks it sees it on any day.
  const break_ = epochDay(2026, 12, 28);
  expect(at(break_, 425)).toBeUndefined();
  expect(at(break_, 425, { season: 'flag-ceremony' })!.yards).toHaveLength(1);
  expect(at(MONDAY, 425, { zoom: 14 })).toBeUndefined();
  expect(at(MONDAY, 425, { era: 1950 })).toBeUndefined();
});

it('goes by the city’s clock where that runs', () => {
  expect(gatheringNow(atlasAt(MONDAY, 426, { live: true }))).toMatchObject({ since: 60 });
  expect(gatheringNow(atlasAt(MONDAY, 426))!.since).toBeUndefined();
});

it('has a meet on its days and hours, where the complex is in view', () => {
  const at = (day: number, minutes = 900) => gatheringNow(atlasAt(day, minutes))?.venue;
  expect([0, 1, 2, 3].map((day) => !!at(MONDAY + day))).toEqual([true, true, true, false]);
  expect([at(MONDAY, 440), at(MONDAY, 1060)]).toEqual([undefined, undefined]);
  view.bounds = [0.1, 0, 0.11, 0.01];
  expect(at(MONDAY)).toBeUndefined();
});

it('has a meet without a ceremony too, and at the complex whose day it is', () => {
  const atlas = atlasAt(MONDAY, 900, { live: true });
  const { ceremony: _, ...rest } = file;
  const [oval] = file.venues;
  const other = { ...oval!, id: 'other', meets: { ...oval!.meets!, starts: [] } };
  atlas.gatherings.file = { ...rest, venues: [other, oval!] };
  expect(gatheringNow(atlas)).toMatchObject({ venue: { id: 'oval' } });
  expect(gatheringNow(atlas)!.since).toBeUndefined();
});

it('has whoever trains at an oval at their hours, with classes on school days only', () => {
  const trains = { id: 'track', track: { center: [0.004, 0.004] }, practice: { classes: [450, 690], games: [930, 1080] } }; // prettier-ignore
  // Another is at the edge of the view.
  const far = { ...trains, id: 'far', track: { center: [0.0099, 0.0099] } };
  const at = (day: number, minutes: number, over = {}) => {
    const atlas = atlasAt(day, minutes, over);
    atlas.gatherings.file = { ...file, venues: [far, trains, ...file.venues] } as unknown as CityGatherings; // prettier-ignore
    return gatheringNow(atlas);
  };
  expect(at(MONDAY + 3, 500)!.practice).toMatchObject({ venue: { id: 'track' }, school: true });
  expect(at(MONDAY + 5, 500)).toBeUndefined();
  expect(at(MONDAY + 5, 1000)!.practice).toMatchObject({ school: false });
  expect(at(MONDAY + 5, 500, { season: 'sports-meet' })!.practice).toMatchObject({ school: true });
  expect(at(MONDAY + 3, 1000, { era: 1950 })).toBeUndefined();
  // A meet and a game at two ovals next to each other.
  expect(at(MONDAY, 1000)).toMatchObject({ venue: { id: 'oval' }, practice: { venue: { id: 'track' } } }); // prettier-ignore
});

it('has whoever climbs the mountain once some of their trail is in view, with the clock that runs', () => {
  const climb = { trail: [[-0.01, 0.004], [0.004, 0.004]], camp: [0.003, 0.004] }; // prettier-ignore
  const at = (over = {}) => {
    const atlas = atlasAt(MONDAY + 1, 600, over);
    Object.assign(atlas, { sky: skyAnchor([0, 0, 0.01, 0.01]) });
    atlas.gatherings.file = { ...file, climb } as unknown as CityGatherings;
    return gatheringNow(atlas);
  };
  expect(at()!.climb).toMatchObject({ of: climb });
  expect(at()!.climb!.clock).toBeUndefined();
  expect(at({ live: true })!.climb!.clock).toBe(36_000);
  expect(at({ era: 1950 })).toBeUndefined();
  // Close up none of its points need be in view, only the way between them.
  view.bounds = [-0.004, 0.0039, -0.0035, 0.0042];
  expect(at()!.climb).toBeDefined();
  view.bounds = [0.1, 0, 0.11, 0.01];
  expect(at()).toBeUndefined();
});

it('works it out once for a view and a minute', () => {
  const atlas = atlasAt(MONDAY, 900);
  expect(gatheringNow(atlas)).toBe(gatheringNow(atlas));
});

it('fetches the file once, and what draws a complex only near one', async () => {
  const gatherings = vi.fn(() => Promise.resolve(file));
  const atlas = Object.assign(atlasAt(MONDAY, 900), { readyMs: 5, options: { gatherings }, street: {} }); // prettier-ignore
  atlas.gatherings.file = undefined;
  view.bounds = [0.1, 0, 0.11, 0.01];
  for (let i = 0; i < 3; i++) expect(venuesNow(atlas)).toBeUndefined();
  await Promise.resolve();
  expect(gatherings).toHaveBeenCalledTimes(1);
  expect(atlas.gatherings.poles).toHaveLength(2);
  venuesNow(atlas);
  expect(atlas.gatherings.drawAsked).toBe(false);
  view.bounds = [0, 0, 0.01, 0.01];
  venuesNow(atlas);
  await vi.waitFor(() => expect(venuesNow(atlas)).toBeTypeOf('function'));
  // Nothing is drawn of it elsewhere, nor before it was built.
  view.bounds = [0.1, 0, 0.11, 0.01];
  expect(venuesNow(atlas)).toBeUndefined();
  view.bounds = [0, 0, 0.01, 0.01];
  atlas.gatherings.file = { ...file, venues: [{ ...file.venues[0]!, since: 2030 }] };
  expect(venuesNow(atlas)).toBeUndefined();
  const far = Object.assign(atlasAt(MONDAY, 900, { zoom: 12 }), { options: { gatherings } });
  expect(venuesNow(far)).toBeUndefined();
});

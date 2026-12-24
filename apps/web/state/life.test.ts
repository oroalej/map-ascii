import { epochDay } from '@atlas/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  lifeSettings,
  loadLifePrefs,
  pickSeason,
  restoreLife,
  saveLifePrefs,
  setMoment,
  useLifeStore,
  type LifePrefs,
} from './life';

const KEY = 'atlas.life';
const DEFAULTS: LifePrefs = { enabled: true, time: 'live', wind: 'live', season: 'auto' };

describe('life preferences', () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('defaults to on, the live clock, and the season wind', () => {
    expect(loadLifePrefs('city')).toEqual(DEFAULTS);
  });

  it('remembers what was saved', () => {
    saveLifePrefs('city', { enabled: false, time: 'night', wind: 'breeze' });
    expect(loadLifePrefs('city')).toEqual({
      enabled: false,
      time: 'night',
      wind: 'breeze',
      season: 'auto',
    });
  });

  it('shows a month without remembering it, so that whoever comes back sees today', () => {
    expect(lifeSettings({ ...DEFAULTS, month: 5 }).month).toBe(5);
    expect(lifeSettings(DEFAULTS).month).toBeUndefined();
    saveLifePrefs('city', { ...DEFAULTS, month: 5 });
    expect(window.localStorage.getItem(KEY)).not.toContain('month');
    expect(loadLifePrefs('city').month).toBeUndefined();
  });

  it('remembers an hour of a season, and takes only a minute of the day for one', () => {
    saveLifePrefs('city', { ...DEFAULTS, time: 1430 });
    expect(loadLifePrefs('city').time).toBe(1430);
    expect(lifeSettings({ ...DEFAULTS, time: 1430 }).time).toBe(1430);
    for (const [saved, time] of [
      ['1320', 'night'],
      ['1440', 'live'],
      ['-1', 'live'],
      ['9.5', 'live'],
    ]) {
      window.localStorage.setItem(KEY, `{"time":${saved}}`);
      expect(loadLifePrefs('city').time).toBe(time);
    }
  });

  it('gives a remembered season its month, unless the URL has one, and lets go of it all', () => {
    const window = { from: { month: 12, day: 1 }, to: { month: 1, day: 6 } };
    const seasons = [{ id: 'winter', window, moment: { day: -13, at: 1140 } }];
    const april = epochDay(2027, 4, 10);
    const open = (month?: number) => {
      restoreLife('city', seasons, april, month);
      return useLifeStore.getState();
    };
    expect([open().month, open().picked]).toEqual([undefined, undefined]);
    saveLifePrefs('city', { ...DEFAULTS, season: 'winter', time: 1140 });
    expect(open()).toMatchObject({ season: 'winter', time: 1140, month: 12 });
    // Nobody knows what there was before; most likely the city now.
    const back = { season: 'auto', time: 'live', month: undefined };
    expect(pickSeason(open(), undefined, april)).toMatchObject(back);
    expect(open(4).month).toBe(4);
    expect(pickSeason(open(4), undefined, april)).toMatchObject({ ...back, month: 4 });
    useLifeStore.setState({ ...DEFAULTS, month: undefined, picked: undefined });
  });

  it('leaves what a season has set out of the years before today’s map', () => {
    const before = { time: 'noon', month: undefined } as const;
    const prefs: LifePrefs = { ...DEFAULTS, season: 'winter', time: 1430, month: 12, picked: { time: 1430, month: 12, before } }; // prettier-ignore
    expect(lifeSettings(prefs)).toMatchObject({ time: 1430, month: 12 });
    expect(lifeSettings(prefs, true)).toMatchObject({ time: 720, month: undefined });
    expect(lifeSettings({ ...prefs, time: 'dusk' }, true)).toMatchObject({ time: 1080 });
    // A month that is picked there shows, also the one that the season has.
    const picked = { ...prefs, ...setMoment(prefs, true, { month: 12 }) };
    expect(lifeSettings(picked, true)).toMatchObject({ time: 720, month: 12 });
    expect(setMoment(prefs, false, { month: 3 })).toEqual({ month: 3 });
  });

  it('moves a time of day saved as daylight to an hour', () => {
    window.localStorage.setItem(KEY, '{"enabled":true,"time":"day"}');
    expect(loadLifePrefs('city').time).toBe('noon');
  });
  it('validates preview ids against the current city and preserves old preferences', () => {
    saveLifePrefs('city', { enabled: true, time: 'night', wind: 'breeze', season: 'winter' });
    expect(loadLifePrefs('city', [{ id: 'winter' }]).season).toBe('winter');
    expect(loadLifePrefs('city', [{ id: 'feast' }]).season).toBe('auto');
    expect(loadLifePrefs('city').season).toBe('auto');
  });

  it('ignores unknown or malformed values', () => {
    window.localStorage.setItem(KEY, '{"enabled":"yes","time":"teatime","wind":"gale"}');
    expect(loadLifePrefs('city')).toEqual(DEFAULTS);
    window.localStorage.setItem(KEY, 'not json');
    expect(loadLifePrefs('city')).toEqual(DEFAULTS);
  });

  it('falls back to the defaults when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() =>
      saveLifePrefs('city', { enabled: false, time: 'noon', wind: 'live' }),
    ).not.toThrow();
    expect(loadLifePrefs('city')).toEqual(DEFAULTS);
  });
  it('isolates previews while sharing general preferences, including seasonless cities', () => {
    saveLifePrefs('a', { ...DEFAULTS, season: 'winter', time: 'night' });
    saveLifePrefs('b', { ...loadLifePrefs('b'), enabled: false });
    expect(loadLifePrefs('a', [{ id: 'winter' }])).toEqual({
      ...DEFAULTS,
      enabled: false,
      time: 'night',
      season: 'winter',
    });
    expect(loadLifePrefs('b', [{ id: 'winter' }]).season).toBe('auto');
    saveLifePrefs('b', { ...DEFAULTS, season: 'feast' });
    expect(loadLifePrefs('a', [{ id: 'winter' }]).season).toBe('winter');
    expect(loadLifePrefs('b', [{ id: 'feast' }]).season).toBe('feast');
  });
  it('retains a legacy preview through a seasonless city and migrates it once to a matching pack', () => {
    window.localStorage.setItem(KEY, JSON.stringify({ ...DEFAULTS, season: 'winter' }));
    const other = loadLifePrefs('other');
    saveLifePrefs('other', { ...other, enabled: false });
    expect(JSON.parse(window.localStorage.getItem(KEY)!)).toHaveProperty('season', 'winter');
    expect(loadLifePrefs('a', [{ id: 'winter' }]).season).toBe('winter');
    expect(JSON.parse(window.localStorage.getItem(KEY)!)).not.toHaveProperty('season');
    expect(loadLifePrefs('b', [{ id: 'winter' }]).season).toBe('auto');
    expect(loadLifePrefs('a', [{ id: 'winter' }]).season).toBe('winter');
  });
  it('applies a valid legacy choice even when migration writes are blocked', () => {
    window.localStorage.setItem(KEY, JSON.stringify({ season: 'winter' }));
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(loadLifePrefs('a', [{ id: 'winter' }]).season).toBe('winter');
  });
});

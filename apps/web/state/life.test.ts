import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  lifeSettings,
  loadLifePrefs,
  saveLifePrefs,
  TIME_CHOICES,
  TIME_MINUTES,
  type LifePrefs,
} from './life';

const KEY = 'atlas.life';
const DEFAULTS: LifePrefs = {
  enabled: true,
  time: 'live',
  wind: 'live',
  rain: 'live',
  season: 'auto',
};

describe('life preferences', () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('defaults to on, the live clock, and the season wind', () => {
    expect(loadLifePrefs('city')).toEqual(DEFAULTS);
  });

  it('remembers what was saved', () => {
    saveLifePrefs('city', { enabled: false, time: 'night', wind: 'breeze', rain: 'drizzle' });
    expect(loadLifePrefs('city')).toEqual({
      enabled: false,
      time: 'night',
      wind: 'breeze',
      rain: 'drizzle',
      season: 'auto',
    });
  });

  it('offers the hours of a day in their order, and remembers each', () => {
    const [live, ...fixed] = TIME_CHOICES.map((time) => {
      saveLifePrefs('city', { ...DEFAULTS, time });
      return lifeSettings(loadLifePrefs('city')).time;
    });
    expect(live).toBe('live');
    expect(fixed).toEqual([360, 'sunrise', 480, 720, 900, 'sunset', 1080, 1320]);
    // What only asks about when it is gets the hours in that order too.
    const hours = TIME_CHOICES.slice(1).map(
      (time) => TIME_MINUTES[time as keyof typeof TIME_MINUTES],
    );
    expect(hours).toEqual([...hours].sort((a, b) => a - b));
  });

  it('shows a month without remembering it, so that whoever comes back sees today', () => {
    expect(lifeSettings({ ...DEFAULTS, month: 5 }).month).toBe(5);
    expect(lifeSettings(DEFAULTS).month).toBeUndefined();
    saveLifePrefs('city', { ...DEFAULTS, month: 5 });
    expect(window.localStorage.getItem(KEY)).not.toContain('month');
    expect(loadLifePrefs('city').month).toBeUndefined();
  });

  it('remembers a sunrise or sunset, but not that it was just picked, and has no hour for it', () => {
    for (const time of ['sunrise', 'sunset'] as const) {
      saveLifePrefs('city', { ...DEFAULTS, time, picked: 3 });
      expect(loadLifePrefs('city')).toEqual({ ...DEFAULTS, time });
      expect(lifeSettings({ ...DEFAULTS, time, picked: 3 })).toMatchObject({ time, picked: 3 });
    }
    expect(lifeSettings({ ...DEFAULTS, time: 'night' }).time).toBe(22 * 60);
    expect(lifeSettings(DEFAULTS).time).toBe('live');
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
    window.localStorage.setItem(
      KEY,
      '{"enabled":"yes","time":"teatime","wind":"gale","rain":"fish"}',
    );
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

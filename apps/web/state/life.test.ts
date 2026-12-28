import { epochDay } from '@atlas/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  lifeSettings,
  loadLifePrefs,
  pickSeason,
  restoreLife,
  saveLifePrefs,
  seasonChoice,
  seasonInUrl,
  setMoment,
  TIME_CHOICES,
  TIME_MINUTES,
  useLifeStore,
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
    expect(fixed).toEqual([120, 360, 'sunrise', 480, 720, 900, 'sunset', 1080, 1320]);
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

  it('remembers an hour of a season, and takes only a minute of the day for one', () => {
    saveLifePrefs('city', { ...DEFAULTS, time: 1430 });
    expect(loadLifePrefs('city').time).toBe(1430);
    expect(lifeSettings({ ...DEFAULTS, time: 1430 }).time).toBe(1430);
    for (const [saved, time] of [
      ['1320', 'night'],
      ['1440', 'live'],
      ['-1', 'live'],
      ['9.5', 'live'],
      // A season's 17:30 is that hour, and plays no sunset.
      ['1050', 1050],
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
    expect([open().month, open().fromSeason]).toEqual([undefined, undefined]);
    saveLifePrefs('city', { ...DEFAULTS, season: 'winter', time: 1140 });
    expect(open()).toMatchObject({ season: 'winter', time: 1140, month: 12 });
    // Nobody knows what there was before; most likely the city now.
    const back = { season: 'auto', time: 'live', month: undefined };
    expect(pickSeason(open(), undefined, april)).toMatchObject(back);
    expect(open(4).month).toBe(4);
    // A link's month that is none of its own shows without it, and Today is today's month.
    expect(open(4)).toMatchObject({ season: 'auto', time: 'live' });
    expect(pickSeason(open(4), undefined, april)).toMatchObject(back);
    useLifeStore.setState({ ...DEFAULTS, month: undefined, fromSeason: undefined });
  });

  it('shows the season of a link as if it were picked, and does not remember it', () => {
    const window = { from: { month: 2, day: 9 }, to: { month: 2, day: 11 } };
    const seasons = [
      { id: 'games', window, moment: { day: 1, at: 560 } },
      { id: 'feast', window },
    ];
    const april = epochDay(2027, 4, 10);
    const open = (linked?: string, month?: number) => {
      restoreLife('city', seasons, april, month, linked);
      return useLifeStore.getState();
    };
    saveLifePrefs('city', { ...DEFAULTS, season: 'feast', time: 'dusk' });
    expect(open('games')).toMatchObject({ season: 'games', time: 560, month: 2, linked: true });
    expect(open('games', 5).month).toBe(5);
    expect(open('unheard-of')).toMatchObject({ season: 'feast', time: 'dusk' });
    saveLifePrefs('city', open('games'));
    expect(loadLifePrefs('city', seasons)).toMatchObject({ season: 'feast', time: 'dusk' });
    // Whoever picks one after that has it remembered.
    const picked = { ...open('games'), ...pickSeason(open('games'), seasons[0], april) };
    saveLifePrefs('city', picked);
    expect(loadLifePrefs('city', seasons)).toMatchObject({ season: 'games', time: 560 });
    useLifeStore.setState({ ...DEFAULTS, month: undefined, fromSeason: undefined, linked: undefined }); // prettier-ignore
  });

  it('leaves the hour of a remembered season with that one when a link shows another', () => {
    const window = { from: { month: 2, day: 9 }, to: { month: 2, day: 11 } };
    const seasons = [{ id: 'games', window, moment: { day: 1, at: 900 } }, { id: 'winter', window, moment: { day: 0, at: 1140 } }]; // prettier-ignore
    const april = epochDay(2027, 4, 10);
    const open = (linked?: string) => {
      restoreLife('city', seasons, april, undefined, linked);
      return useLifeStore.getState();
    };
    saveLifePrefs('city', { ...DEFAULTS, season: 'winter', time: 1140 });
    expect(pickSeason(open('games'), undefined, april)).toMatchObject({ season: 'auto', time: 'live' }); // prettier-ignore
    saveLifePrefs('city', open('games'));
    expect(open()).toMatchObject({ season: 'winter', time: 1140, linked: undefined });
    // The same one at another hour is shown at its own by a link, and not kept there.
    saveLifePrefs('city', { ...DEFAULTS, season: 'games', time: 'live' });
    expect(open('games')).toMatchObject({ time: 'afternoon', month: 2 });
    saveLifePrefs('city', open('games'));
    expect(open()).toMatchObject({ season: 'games', time: 'live' });
    useLifeStore.setState({ ...DEFAULTS, month: undefined, fromSeason: undefined, linked: undefined }); // prettier-ignore
  });

  it('tells of a season in the link while its own hour shows', () => {
    const before = { time: 'noon', month: undefined } as const;
    const prefs: LifePrefs = { ...DEFAULTS, season: 'games', time: 560, month: 2, fromSeason: { time: 560, month: 2, before } }; // prettier-ignore
    expect(seasonInUrl(prefs, false)).toBe('games');
    expect(seasonInUrl(prefs, true)).toBeUndefined();
    expect(seasonInUrl({ ...prefs, time: 'night' }, false)).toBeUndefined();
    expect(seasonInUrl(DEFAULTS, false)).toBeUndefined();
  });

  it('chooses the season of a picked month, and lets go of one picked by hand with it', () => {
    const yule = { from: { month: 12, day: 1 }, to: { month: 1, day: 6 } };
    const games = { from: { month: 2, day: 9 }, to: { month: 2, day: 11 } };
    const seasons = [
      { id: 'winter', window: yule, moment: { day: -13, at: 1140 } },
      { id: 'games', window: games, moment: { day: 1, at: 900 } },
    ];
    const choice = (prefs: LifePrefs) => seasonChoice(prefs.season, prefs.month, seasons);
    const today: LifePrefs = { ...DEFAULTS, time: 'noon', seasons };
    const april = epochDay(2027, 4, 10);
    expect(choice(today)).toBe('auto');
    for (const [month, id] of [
      [12, 'winter'],
      [1, 'winter'],
      [2, 'games'],
      [4, 'none'],
    ] as const) {
      const next = { ...today, ...setMoment(today, false, { month }) };
      expect(choice(next)).toBe(id);
      expect(next).toMatchObject({ season: 'auto', time: 'noon' });
      expect(lifeSettings(next).season).toBe(id);
    }
    // One picked by hand stays while the month is one of its, and its hour with it.
    const picked = { ...today, ...pickSeason(today, seasons[0], april) };
    expect(picked).toMatchObject({ season: 'winter', time: 1140, month: 12 });
    expect({ ...picked, ...setMoment(picked, false, { month: 1 }) }).toMatchObject({
      season: 'winter',
      time: 1140,
    });
    for (const month of [4, undefined]) {
      const left = { ...picked, ...setMoment(picked, false, { month }) };
      expect(left).toMatchObject({ season: 'auto', time: 'noon', fromSeason: undefined });
      expect(left.month).toBe(month);
    }
    // Another time set by hand is no reason to let go of it.
    expect(setMoment(picked, false, { time: 'dusk' })).not.toHaveProperty('season');
    // And Today is today's month too.
    const later = { ...today, ...setMoment(today, false, { month: 4 }) };
    const feast = { ...later, ...pickSeason(later, seasons[0], april) };
    expect({ ...feast, ...pickSeason(feast, undefined, april) }).toMatchObject({
      season: 'auto',
      time: 'noon',
      month: undefined,
    });
  });

  it('shows a link’s month with its own season, and keeps the remembered one', () => {
    const window = { from: { month: 2, day: 9 }, to: { month: 2, day: 11 } };
    const seasons = [{ id: 'games', window, moment: { day: 1, at: 560 } }];
    const april = epochDay(2027, 4, 10);
    const open = (month?: number) => {
      restoreLife('city', seasons, april, month);
      return useLifeStore.getState();
    };
    saveLifePrefs('city', { ...DEFAULTS, season: 'games', time: 560 });
    expect(open(4)).toMatchObject({ season: 'auto', time: 'live', month: 4 });
    expect(lifeSettings(open(4)).season).toBe('none');
    saveLifePrefs('city', open(4));
    expect(open()).toMatchObject({ season: 'games', time: 560, month: 2 });
    expect(open(2)).toMatchObject({ season: 'games', month: 2 });
    useLifeStore.setState({ ...DEFAULTS, month: undefined, fromSeason: undefined, linked: undefined, seasons: undefined }); // prettier-ignore
  });

  it('leaves what a season has set out of the years before today’s map', () => {
    const before = { time: 'noon', month: undefined } as const;
    const prefs: LifePrefs = { ...DEFAULTS, season: 'winter', time: 1430, month: 12, fromSeason: { time: 1430, month: 12, before } }; // prettier-ignore
    expect(lifeSettings(prefs)).toMatchObject({ time: 1430, month: 12 });
    expect(lifeSettings(prefs, true)).toMatchObject({ time: 720, month: undefined });
    expect(lifeSettings({ ...prefs, time: 'dusk' }, true)).toMatchObject({ time: 1080 });
    // A month that is fromSeason there shows, also the one that the season has.
    const fromSeason = { ...prefs, ...setMoment(prefs, true, { month: 12 }) };
    expect(lifeSettings(fromSeason, true)).toMatchObject({ time: 720, month: 12 });
    expect(setMoment(prefs, false, { month: 3 })).toEqual({ month: 3 });
  });

  it('keeps the hour that a click has set off in another month, but not at another hour', () => {
    const jumped = {
      ...DEFAULTS,
      time: 'night' as const,
      jump: { minutes: 990, day: 20_822, month: 1 },
    };
    const april = { ...jumped, ...setMoment(jumped, false, { month: 4 }) };
    expect(lifeSettings(april)).toMatchObject({ time: 990, month: 4 });
    expect(lifeSettings({ ...jumped, ...setMoment(jumped, false, { time: 'noon' }) })).toMatchObject({ time: 720, month: undefined }); // prettier-ignore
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

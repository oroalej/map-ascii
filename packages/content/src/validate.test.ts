import { fileURLToPath } from 'node:url';
import * as fs from 'node:fs/promises';
import {
  EMOJI_MOODS,
  EMOJI_SUBJECTS,
  MOUNTAIN_RAIN,
  TRAITS,
  VEHICLE_TYPES,
  type EmojiMood,
  type EmojiSubject,
  type VehicleType,
} from '@atlas/shared';
import { DialogueClouds, DialogueConditions, GreetingPeriod } from '@atlas/shared/schemas';
import { describe, expect, it, vi } from 'vitest';
import { contentRoot, loadCityPacks } from './validate';

const eventRoot = fileURLToPath(new URL('./__fixtures__/event-references', import.meta.url));
import.meta.glob('./__fixtures__/event-references/**/*.json');
const badRoot = fileURLToPath(new URL('./__fixtures__/bad', import.meta.url));
import.meta.glob('./__fixtures__/bad/**/*.json');
// loadCityPacks reads the packs from disk; this lets targeted runs select the test on pack edits.
import.meta.glob('../cities/**/*.json');
vi.mock('node:fs/promises', async (load) => {
  const actual = await load<typeof fs>();
  return { ...actual, readFile: vi.fn(actual.readFile) };
});

describe('loadCityPacks', () => {
  it.each(['declared', 'unknown', 'missing', 'ungrouped'] as const)(
    'checks the %s tour group against its city declaration',
    async (kind) => {
      const original = (await vi.importActual<typeof fs>('node:fs/promises')).readFile;
      vi.mocked(fs.readFile).mockImplementation(async (...args: Parameters<typeof fs.readFile>) => {
        const text = await original(...args);
        if (typeof args[0] !== 'string') return text;
        const path = args[0].replaceAll('\\', '/');
        if (!path.includes('/cities/naga/')) return text;
        const value = JSON.parse(String(text)) as Record<string, unknown>;
        if (path.endsWith('/city.json')) {
          if (kind === 'ungrouped') delete value.tour_groups;
          else value.tour_groups = [{ id: 'food', label: { en: 'Food' } }];
        } else if (path.includes('/cities/naga/tours/')) {
          if (kind === 'ungrouped') delete value.group;
          else value.group = 'food';
          if (path.endsWith('/heritage-centro-walk.json')) {
            if (kind === 'missing') delete value.group;
            if (kind === 'unknown') value.group = 'unknown';
          }
        } else return text;
        return JSON.stringify(value);
      });
      try {
        const { packs, errors } = await loadCityPacks(contentRoot, { only: 'naga' });
        if (kind === 'declared' || kind === 'ungrouped') {
          expect(errors).toEqual([]);
          expect(packs).toHaveLength(1);
        } else {
          expect(packs).toEqual([]);
          expect(errors).toEqual([
            {
              file: 'cities/naga/tours/heritage-centro-walk.json',
              message:
                kind === 'unknown'
                  ? 'group: no tour group "unknown" in this city'
                  : 'group: required when the city declares tour_groups',
            },
          ]);
        }
      } finally {
        vi.mocked(fs.readFile).mockImplementation(original);
      }
    },
  );
  it('reports walls of a building that the map does not have', async () => {
    const original = (await vi.importActual<typeof fs>('node:fs/promises')).readFile;
    vi.mocked(fs.readFile).mockImplementation(async (...args: Parameters<typeof fs.readFile>) => {
      const text = await original(...args);
      if (
        typeof args[0] !== 'string' ||
        !args[0].replaceAll('\\', '/').endsWith('/cities/naga/city.json')
      )
        return text;
      const city = JSON.parse(String(text)) as { facades: object[] };
      const [facade] = city.facades;
      const facades = ['osm:way/23671921', 'landmark/nowhere'].map((building) => ({
        ...facade,
        building,
      }));
      return JSON.stringify({ ...city, facades });
    });
    try {
      const { errors } = await loadCityPacks(contentRoot, { only: 'naga' });
      expect(errors.map(({ message }) => message)).toEqual([
        'facades.0.building: the map has "landmark/socorro-abella-building" in the place of "osm:way/23671921"',
        'facades.1.building: there is no "landmark/nowhere"',
      ]);
    } finally {
      vi.mocked(fs.readFile).mockImplementation(original);
    }
  });

  it('reports what the demo names and the city does not have', async () => {
    const original = (await vi.importActual<typeof fs>('node:fs/promises')).readFile;
    vi.mocked(fs.readFile).mockImplementation(async (...args: Parameters<typeof fs.readFile>) => {
      const text = await original(...args);
      if (
        typeof args[0] !== 'string' ||
        !args[0].replaceAll('\\', '/').endsWith('/cities/naga/city.json')
      )
        return text;
      const demo = { landmark: 'osm:way/1', season: 'winter', tour: 'tour/nowhere' };
      return JSON.stringify({ ...JSON.parse(String(text)), demo });
    });
    try {
      const { errors } = await loadCityPacks(contentRoot, { only: 'naga' });
      expect(errors).toEqual(
        [
          'demo.landmark: no landmark "osm:way/1" in this city',
          'demo.season: no season "winter" in this city',
          'demo.tour: no tour "tour/nowhere" in this city',
        ].map((message) => ({ file: 'cities/naga/city.json', message })),
      );
    } finally {
      vi.mocked(fs.readFile).mockImplementation(original);
    }
  });
  it('reports a name shown first, or ground kept clear, that is no landmark of the city', async () => {
    const original = (await vi.importActual<typeof fs>('node:fs/promises')).readFile;
    vi.mocked(fs.readFile).mockImplementation(async (...args: Parameters<typeof fs.readFile>) => {
      const text = await original(...args);
      if (
        typeof args[0] !== 'string' ||
        !args[0].replaceAll('\\', '/').endsWith('/cities/naga/city.json')
      )
        return text;
      const names = {
        first: ['landmark/plaza-rizal', 'landmark/nowhere'],
        clear: [{ landmark: 'landmark/no-plaza', area: [0, 0, 1, 1] }],
      };
      return JSON.stringify({ ...JSON.parse(String(text)), names });
    });
    try {
      const { errors } = await loadCityPacks(contentRoot, { only: 'naga' });
      expect(errors).toEqual(
        ['landmark/nowhere', 'landmark/no-plaza'].map((id) => ({
          file: 'cities/naga/city.json',
          message: `names: no landmark "${id}" in this city`,
        })),
      );
    } finally {
      vi.mocked(fs.readFile).mockImplementation(original);
    }
  });
  it('reports estates newer than any map in a city that has no archive for them', async () => {
    const original = (await vi.importActual<typeof fs>('node:fs/promises')).readFile;
    vi.mocked(fs.readFile).mockImplementation(async (...args: Parameters<typeof fs.readFile>) => {
      const text = await original(...args);
      if (
        typeof args[0] !== 'string' ||
        !args[0].replaceAll('\\', '/').endsWith('/cities/naga/city.json')
      )
        return text;
      const city = JSON.parse(String(text)) as object;
      return JSON.stringify({ ...city, seen_houses: undefined, row_houses: undefined });
    });
    try {
      const { errors } = await loadCityPacks(contentRoot, { only: 'naga' });
      expect(errors).toContainEqual({
        file: 'cities/naga/grounds/san-felipe-hall.json',
        message: 'estate and overgrown ground need seen_houses: they ship with those houses',
      });
    } finally {
      vi.mocked(fs.readFile).mockImplementation(original);
    }
  });

  it('takes no line about the clouds, or about rain up there, in a city without a mountain', async () => {
    const original = (await vi.importActual<typeof fs>('node:fs/promises')).readFile;
    vi.mocked(fs.readFile).mockImplementation(async (...args: Parameters<typeof fs.readFile>) => {
      const text = await original(...args);
      if (
        typeof args[0] !== 'string' ||
        !args[0].replaceAll('\\', '/').endsWith('/cities/naga/city.json')
      )
        return text;
      const city = JSON.parse(String(text)) as { climate: { mountain?: unknown } };
      delete city.climate.mountain;
      return JSON.stringify(city);
    });
    try {
      const { errors } = await loadCityPacks(contentRoot, { only: 'naga' });
      expect(errors).toContainEqual({
        file: 'cities/naga/dialogue.json',
        message: 'weather-clouds-coming: clouds need a mountain (climate.mountain) in this city',
      });
      expect(errors).toContainEqual({
        file: 'cities/naga/dialogue.json',
        message:
          'weather-mountain-rain-dark: mountainRain needs rain on a mountain (climate.mountain.rain) in this city',
      });
    } finally {
      vi.mocked(fs.readFile).mockImplementation(original);
    }
  });
  it('reports an unknown city-local dish at the referring landmark file', async () => {
    const original = (await vi.importActual<typeof fs>('node:fs/promises')).readFile;
    vi.mocked(fs.readFile).mockImplementation(async (...args: Parameters<typeof fs.readFile>) => {
      const text = await original(...args);
      if (
        typeof args[0] !== 'string' ||
        !args[0].replaceAll('\\', '/').endsWith('/landmarks/naga-garden.json')
      )
        return text;
      return JSON.stringify({ ...JSON.parse(String(text)), known_for: ['dish/not-in-this-city'] });
    });
    try {
      const { errors } = await loadCityPacks(contentRoot, { only: 'naga' });
      expect(errors).toContainEqual({
        file: 'cities/naga/landmarks/naga-garden.json',
        message: 'known_for.0: no dish "dish/not-in-this-city" in this city',
      });
    } finally {
      vi.mocked(fs.readFile).mockImplementation(original);
    }
  });
  it('reports an invalid predecessor without a cascading missing-reference error', async () => {
    const original = (await vi.importActual<typeof fs>('node:fs/promises')).readFile;
    vi.mocked(fs.readFile).mockImplementation(async (...args: Parameters<typeof fs.readFile>) => {
      const text = await original(...args);
      if (
        typeof args[0] !== 'string' ||
        !args[0].replaceAll('\\', '/').endsWith('/processions/street.json')
      )
        return text;
      const value = JSON.parse(String(text)) as { schedule: Record<string, unknown> };
      value.schedule = { ...value.schedule, start: '25:00' };
      return JSON.stringify(value);
    });
    try {
      const { packs, errors } = await loadCityPacks(eventRoot, { only: 'fixture' });
      expect(packs).toEqual([]);
      expect(errors.some((error) => error.file.endsWith('/processions/street.json'))).toBe(true);
      expect(errors.some((error) => /missing predecessor/.test(error.message))).toBe(false);
    } finally {
      vi.mocked(fs.readFile).mockImplementation(original);
    }
  });
  it('reports inherited schedule overflow at the dependent event file', async () => {
    const original = (await vi.importActual<typeof fs>('node:fs/promises')).readFile;
    vi.mocked(fs.readFile).mockImplementation(async (...args: Parameters<typeof fs.readFile>) => {
      const text = await original(...args);
      if (
        typeof args[0] !== 'string' ||
        !args[0].replaceAll('\\', '/').endsWith('/processions/street.json')
      )
        return text;
      const value = JSON.parse(String(text)) as { schedule: Record<string, unknown> };
      value.schedule = { ...value.schedule, offset_days: 31, start: '23:30', duration_min: 90 };
      return JSON.stringify(value);
    });
    try {
      const { packs, errors } = await loadCityPacks(eventRoot, { only: 'fixture' });
      expect(packs).toEqual([]);
      expect(errors).toContainEqual({
        file: 'cities/fixture/processions/arrival.json',
        message: expect.stringContaining('resolved offset 32') as string,
      });
    } finally {
      vi.mocked(fs.readFile).mockImplementation(original);
    }
  });
  it.each(['season', 'missing', 'self', 'cycle'] as const)(
    'reports an invalid %s reference at its procession file',
    async (kind) => {
      const original = (await vi.importActual<typeof fs>('node:fs/promises')).readFile;
      vi.mocked(fs.readFile).mockImplementation(async (...args: Parameters<typeof fs.readFile>) => {
        const text = await original(...args);
        if (typeof args[0] !== 'string') return text;
        const path = args[0].replaceAll('\\', '/');
        if (
          !path.endsWith('/processions/arrival.json') &&
          !(kind === 'cycle' && path.endsWith('/processions/street.json'))
        )
          return text;
        const value = JSON.parse(String(text)) as {
          id: string;
          season?: string;
          schedule: unknown;
        };
        if (kind === 'season') value.season = 'missing-season';
        else
          value.schedule = {
            follows:
              kind === 'missing'
                ? 'procession/missing'
                : kind === 'self'
                  ? value.id
                  : value.id === 'procession/street'
                    ? 'procession/arrival'
                    : 'procession/street',
            duration_min: 90,
          };
        return JSON.stringify(value);
      });
      try {
        const { errors } = await loadCityPacks(eventRoot, { only: 'fixture' });
        expect(errors).toContainEqual({
          file: 'cities/fixture/processions/arrival.json',
          message: expect.stringMatching(
            kind === 'season'
              ? /unknown season/
              : kind === 'missing'
                ? /missing predecessor/
                : /cyclic follows/,
          ) as string,
        });
      } finally {
        vi.mocked(fs.readFile).mockImplementation(original);
      }
    },
  );
  it('passes on the repository city packs', async () => {
    const { packs, errors } = await loadCityPacks(contentRoot);
    expect(errors).toEqual([]);
    expect(packs.length).toBeGreaterThan(0);
  });

  it('reports every error with its file path', async () => {
    const { packs, errors } = await loadCityPacks(badRoot);
    expect(packs).toEqual([]);
    expect(errors).toEqual([
      {
        file: 'cities/fixture/landmarks/no-sources.json',
        message: expect.stringMatching(/^sources: /) as string,
      },
      {
        file: 'cities/fixture/landmarks/undeclared-language.json',
        message: expect.stringMatching(/^name\.de: language "de" is not declared/) as string,
      },
      {
        file: 'cities/fixture/tours/verified-placeholder.json',
        message: 'steps.0.narration: a verified tour cannot contain TODO(verify)',
      },
      {
        file: 'cities/fixture/tours/unknown-group.json',
        message: 'group: the city does not declare tour_groups',
      },
      {
        file: 'cities/fixture/city.json',
        message: 'life.seasons.0.congregations.landmarks: no landmark "landmark/missing-church"',
      },
      {
        file: 'cities/fixture/city.json',
        message:
          'life.seasons.0.congregations.landmarks: landmark "landmark/fixture-school" is not a church',
      },
      {
        file: 'cities/fixture/city.json',
        message: 'life.sounds.bells.places: no church landmark at "osm:way/404"',
      },
      {
        file: 'cities/fixture/city.json',
        message: 'life.sounds.market.places: no market landmark at "osm:way/405"',
      },
      {
        file: 'cities/fixture/tiles.lock.json',
        message: 'files.fixture.pmtiles: expected a hex sha256',
      },
      { file: 'cities/no-config/city.json', message: 'missing' },
    ]);
  });

  it('loads a single city with `only`', async () => {
    const { errors } = await loadCityPacks(badRoot, { only: 'no-config' });
    expect(errors).toEqual([{ file: 'cities/no-config/city.json', message: 'missing' }]);
    const missing = await loadCityPacks(badRoot, { only: 'atlantis' });
    expect(missing.errors).toEqual([{ file: 'cities/atlantis', message: 'no such city pack' }]);
  });
});

describe('what the people of Naga say', async () => {
  const { packs } = await loadCityPacks(contentRoot);
  const naga = packs.find((pack) => pack.city.slug === 'naga')!;
  const { native, translations, exchanges } = naga.dialogue!;
  const codes = [native, ...translations].map((language) => language.code);
  const words = naga.moodWords?.words ?? [];
  type Exchange = (typeof exchanges)[number];
  /** The words alone, without case or punctuation. */
  const plain = (text: string) =>
    text
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  const turns = (e: Exchange) => e.lines.map((line, i) => [line, ...(e.also?.[i] ?? [])]);
  /** How many ways these conversations open: what someone walking by hears first. */
  const openings = (of: (e: Exchange) => boolean) =>
    new Set(
      exchanges
        .filter(of)
        .flatMap((e) => turns(e)[0]!)
        .map((line) => plain(line.bcl!)),
    ).size;

  it('is in Bikol, with every wording in every language', () => {
    expect(codes).toEqual(['bcl', 'en', 'fil']);
    for (const e of exchanges)
      for (const line of turns(e).flat())
        for (const code of codes) expect(line[code], e.id).toMatch(/\p{L}/u);
  });
  it('has no two alike, in the city or among the wordings of a turn', () => {
    const scripts = new Set<string>();
    for (const e of exchanges) {
      const script = e.lines.map((line) => plain(line.bcl!)).join('|');
      expect(scripts.has(script), e.id).toBe(false);
      scripts.add(script);
      for (const wordings of turns(e)) {
        // "Uy!" and "Uy..." are two ways to say it.
        const texts = wordings.map((line) => line.bcl!.toLowerCase());
        expect(new Set(texts).size, `${e.id}: ${texts.join(' / ')}`).toBe(texts.length);
      }
      expect(e.speakers).toHaveLength(e.lines.length);
      expect(e.lines.length === 1).toBe(e.delivery === 'utterance');
    }
  });
  it('has enough to say on every occasion that it is slow to come round again', () => {
    for (const profile of [
      'reunion',
      'farewell',
      'directions',
      'courtesy',
      'food',
      'school',
      'daily-plans',
      'vendor-order',
      'vendor-thanks',
      'transit',
      'companion',
      'play',
      'place-reaction',
      'noticed',
      'chat',
      'times',
      'character',
    ])
      expect(
        openings((e) => e.profile === profile),
        profile,
      ).toBeGreaterThanOrEqual(20);
    // At a parking lot somebody says one of these a few times a minute at most.
    for (const profile of ['parking-full', 'parking-guide', 'parking-in', 'parking-out'])
      expect(
        openings((e) => e.profile === profile),
        profile,
      ).toBeGreaterThanOrEqual(5);
    for (const period of GreetingPeriod.options)
      expect(
        openings((e) => e.profile === 'greeting' && e.period === period),
        period,
      ).toBeGreaterThanOrEqual(20);
    for (const weather of DialogueConditions.shape.weather.unwrap().options)
      expect(
        openings((e) => e.profile === 'weather' && e.conditions?.weather === weather),
        weather,
      ).toBeGreaterThanOrEqual(4);
    for (const clouds of DialogueClouds.options) {
      const about = (e: Exchange) => !!e.conditions?.clouds?.includes(clouds);
      expect(openings(about), clouds).toBeGreaterThanOrEqual(4);
      // Something for one, and something for two.
      expect(
        openings((e) => about(e) && e.lines.length === 1),
        clouds,
      ).toBeGreaterThan(0);
      expect(
        openings((e) => about(e) && e.lines.length > 1),
        clouds,
      ).toBeGreaterThan(0);
    }
    for (const now of MOUNTAIN_RAIN)
      for (const river of [false, true]) {
        // The river has nothing to show for it yet.
        if (river && (now === 'darkening' || now === 'raining')) continue;
        for (const alone of [true, false])
          expect(
            openings(
              ({ conditions: when, lines }) =>
                !!when?.mountainRain?.includes(now) &&
                (when.anchor === 'river') === river &&
                (lines.length === 1) === alone,
            ),
            `${now} ${river ? 'by the river' : ''} ${alone ? 'one' : 'two'}`,
          ).toBeGreaterThanOrEqual(2);
      }
  });
  it('has something to call out for whoever is at it in a storm, in more than one way', () => {
    const storm = exchanges.filter((e) => ['heave', 'rescue', 'power'].includes(e.profile!));
    expect(storm.map((e) => [e.profile, e.conditions?.act, e.delivery])).toEqual([
      ['heave', 'push', 'utterance'],
      ['heave', 'pull', 'utterance'],
      ['rescue', 'call', 'utterance'],
      ['rescue', 'thanks', 'utterance'],
      ['power', undefined, 'utterance'],
    ]);
    for (const e of storm) expect(turns(e)[0]!.length, e.id).toBeGreaterThan(2);
  });
  it('has enough to say for whoever directs the traffic, who says it at every turn', () => {
    const junction = exchanges.filter((e) => e.profile === 'junction');
    expect(junction.map((e) => e.conditions?.act)).toEqual(['stop', 'go']);
    for (const e of junction) expect(turns(e)[0]!.length, e.id).toBeGreaterThan(5);
  });
  it('gives every peddler calls of their own, and none that sells to the one who buys', () => {
    const calls = exchanges.filter((e) => e.profile === 'peddler-call');
    const goods = naga.city.life!.peddlers!.map((peddler) => peddler.id);
    for (const one of goods)
      expect(
        openings(
          ({ profile, conditions: when }) =>
            profile === 'peddler-call' &&
            !!when?.goods?.includes(one) &&
            !when.weather &&
            !when.event,
        ),
        one,
      ).toBeGreaterThanOrEqual(3);
    for (const { id, conditions } of calls) {
      for (const one of conditions?.goods ?? []) expect(goods, id).toContain(one);
      // The bottle and newspaper collector buys, so shares no line with those who sell.
      if (conditions?.goods?.includes('bote-dyaryo'))
        expect(conditions.goods, id).toEqual(['bote-dyaryo']);
    }
    // A line for no goods in particular is also the collector's.
    for (const e of calls.filter((call) => !call.conditions?.goods))
      for (const line of turns(e).flat()) expect(line.bcl, e.id).not.toMatch(/\b(bili|bakal)/i);
  });

  const wordsFor = (
    mood: EmojiMood,
    subject: EmojiSubject,
    who: { figure?: 'adult' | 'child'; ride?: VehicleType } = {},
  ) =>
    words
      .filter(
        (set) =>
          !set.to &&
          !set.traits &&
          !set.bound &&
          set.moods.includes(mood) &&
          set.subjects.includes(subject) &&
          (!set.figure || set.figure === who.figure) &&
          (!set.rides || (!!who.ride && set.rides.includes(who.ride))),
      )
      .flatMap((set) => set.lines);
  it('puts a mood into words in more than one way, whoever has it', () => {
    expect(words.length).toBeGreaterThan(0);
    const people = [{ figure: 'adult' }, { figure: 'child' }] as const;
    const rides = VEHICLE_TYPES.map((ride) => ({ ride }));
    for (const subject of EMOJI_SUBJECTS)
      for (const who of subject === 'person' ? people : subject === 'driver' ? rides : [{}])
        for (const mood of EMOJI_MOODS) {
          const lines = wordsFor(mood, subject, who).map((line) => line.bcl!.toLowerCase());
          const name = `${subject} ${JSON.stringify(who)} ${mood}: ${lines.join(' / ')}`;
          expect(new Set(lines).size, name).toBe(lines.length);
          if (lines.length) expect(lines.length, name).toBeGreaterThanOrEqual(3);
        }
  });
  it('has words for whoever is clicked, and for every horn and every ride that calls', () => {
    for (const mood of ['wave', 'sideeye', 'angry', 'furious'] as const)
      expect(wordsFor(mood, 'person', { figure: 'adult' }), mood).not.toEqual([]);
    for (const ride of VEHICLE_TYPES)
      for (const mood of ['honk', 'impatient', 'angry', 'furious'] as const)
        expect(wordsFor(mood, 'driver', { ride }), `${ride} ${mood}`).not.toEqual([]);
    for (const ride of ['jeepney', 'tricycle', 'pedicab', 'bus'] as const)
      expect(wordsFor('calling', 'driver', { ride }), ride).not.toEqual([]);
    // Fog, headlights and the streetlights at dusk show these over whoever is there.
    for (const figure of ['adult', 'child'] as const)
      for (const mood of ['foggy', 'lit', 'dazzled', 'bigscreen'] as const)
        expect(wordsFor(mood, 'person', { figure }), `${figure} ${mood}`).not.toEqual([]);
    for (const ride of VEHICLE_TYPES)
      for (const mood of ['foggy', 'rained'] as const)
        expect(wordsFor(mood, 'driver', { ride }), `${ride} ${mood}`).not.toEqual([]);
    for (const subject of ['dog', 'cat'] as const)
      for (const mood of ['happy', 'love', 'scared', 'angry'] as const)
        expect(wordsFor(mood, subject), `${subject} ${mood}`).not.toEqual([]);
    expect(wordsFor('scared', 'bird')).not.toEqual([]);
    for (const figure of ['adult', 'child'] as const)
      for (const mood of ['cloudy', 'chilly', 'flooding'] as const)
        expect(wordsFor(mood, 'person', { figure }).length, mood).toBeGreaterThanOrEqual(6);
    for (const mood of ['cloudy', 'raining'] as const)
      expect(wordsFor(mood, 'cloud').length, mood).toBeGreaterThanOrEqual(6);
  });
  it('has calls for every end of a route, by whatever goes there, and none for anywhere else', () => {
    const { ends, lines } = naga.city.life!.routes!;
    const called = words.filter((set) => set.bound);
    for (const { ends: both, modes } of lines)
      for (const end of both)
        for (const mode of modes) {
          const calls = called.filter((set) => set.bound === end && set.rides?.includes(mode));
          expect(calls.flatMap((set) => set.lines).length, `${mode} ${end}`).toBeGreaterThan(2);
        }
    const known = new Set(ends.map((end) => end.id));
    for (const { bound } of called) expect(known).toContain(bound);
  });
  it('has something for everybody to say, for every kind of character and in every place', () => {
    for (const trait of TRAITS) {
      expect(
        openings((e) => e.conditions?.trait === trait && e.lines.length === 1),
      ).toBeGreaterThan(5);
      expect(words.some((set) => set.traits?.includes(trait))).toBe(true);
    }
    for (const anchor of ['market', 'worship', 'school', 'river'] as const)
      for (const kind of ['look', 'talk'] as const)
        expect(
          openings((e) => e.kind === kind && e.conditions?.anchor === anchor),
          `${kind} ${anchor}`,
        ).toBeGreaterThan(3);
  });
});

describe('spots.json', () => {
  it.each([
    ['a repeated id', { spots: [0, 1].map(() => spotAt('plaza')) }, 'spots: duplicate id'],
    ['no spots', { spots: [] }, 'spots:'],
  ])('rejects %s', async (_, value, message) => {
    const original = (await vi.importActual<typeof fs>('node:fs/promises')).readFile;
    vi.mocked(fs.readFile).mockImplementation(async (...args: Parameters<typeof fs.readFile>) =>
      typeof args[0] === 'string' && args[0].replaceAll('\\', '/').endsWith('/naga/spots.json')
        ? JSON.stringify(value)
        : original(...args),
    );
    try {
      const { errors } = await loadCityPacks(contentRoot, { only: 'naga' });
      expect(errors).toHaveLength(1);
      expect(errors[0]!.file).toBe('cities/naga/spots.json');
      expect(errors[0]!.message).toContain(message);
    } finally {
      vi.mocked(fs.readFile).mockImplementation(original);
    }
  });
});

const spotAt = (id: string) => ({ id, shows: 'A place', camera: { lat: 13, lng: 123, zoom: 18 } });

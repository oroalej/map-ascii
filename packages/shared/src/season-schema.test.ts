import { describe, expect, it } from 'vitest';
import { City, CityLife, Season } from './schemas';
import { FIREWORK_VARIANTS } from './seasons';

const season = {
  id: 'winter',
  title: { en: 'Winter' },
  window: { from: { month: 12, day: 1 }, to: { month: 1, day: 6 } },
  lanterns: { label: 'Lanterns', shape: 'star' },
  sources: [{ title: 'Calendar', url: 'https://example.org/' }],
};
describe('season content validation', () => {
  it('takes shows with a source each, and grounds for a concert only', () => {
    const path = [
      [123.18, 13.62],
      [123.181, 13.62],
    ];
    const ring = [...path, [123.181, 13.621], path[0]];
    const band = { id: 'band', kind: 'band', label: 'A band', path, hours: [390, 690] };
    const shown = { ...band, sources: season.sources };
    const takes = (...shows: object[]) => Season.safeParse({ ...season, shows }).success;
    expect(takes(shown, { ...shown, id: 'late', days: [-1, 0], count: 12 })).toBe(true);
    expect(takes({ ...shown, id: 'stage', kind: 'concert', grounds: [ring] })).toBe(true);
    for (const wrong of [
      ...[band, { ...shown, hours: [690, 390] }, { ...shown, path: path.slice(1) }],
      ...[
        { ...shown, kind: 'concert' },
        { ...shown, grounds: [ring] },
        { ...shown, kind: 'duel' },
      ],
    ])
      expect(takes(wrong)).toBe(false);
    expect(takes(shown, shown)).toBe(false);
  });
  it('validates optional pipeline-only tree crown clipping on light strings', () => {
    const installation = {
      id: 'yard',
      anchor: 'osm:way/1',
      kind: 'light-string' as const,
      layout: 'perimeter' as const,
      label: 'Lights',
      sources: season.sources,
      spacing_m: 3,
    };
    for (const exclude_tree_crowns of [undefined, false, true])
      expect(
        Season.safeParse({ ...season, installations: [{ ...installation, exclude_tree_crowns }] })
          .success,
      ).toBe(true);
    expect(
      Season.safeParse({
        ...season,
        installations: [{ ...installation, exclude_tree_crowns: 'yes' }],
      }).success,
    ).toBe(false);
    expect(
      Season.safeParse({
        ...season,
        installations: [{ ...installation, kind: 'decorated-canopy', exclude_tree_crowns: true }],
      }).success,
    ).toBe(false);
  });
  it('accepts center-inside and overlapping crown selection only for decorated canopies', () => {
    const canopy = {
      id: 'lights',
      kind: 'decorated-canopy',
      anchor: 'osm:way/1',
      label: 'Lights',
      sources: season.sources,
    };
    for (const trees of [undefined, 'inside', 'overlapping'])
      expect(Season.safeParse({ ...season, installations: [{ ...canopy, trees }] }).success).toBe(
        true,
      );
    expect(
      Season.safeParse({ ...season, installations: [{ ...canopy, trees: 'all' }] }).success,
    ).toBe(false);
    expect(
      Season.safeParse({
        ...season,
        installations: [{ ...canopy, kind: 'christmas-tree', radius_m: 3, trees: 'overlapping' }],
      }).success,
    ).toBe(false);
  });
  it('requires sourced, bounded access routes in matching grounds', () => {
    const grounds = {
      id: 'lot',
      anchor: 'osm:way/1',
      sources: season.sources,
      ring: [
        [0, 0],
        [0.001, 0],
        [0.001, 0.001],
        [0, 0.001],
        [0, 0],
      ],
    };
    const access = {
      id: 'walk',
      kind: 'access-path',
      anchor: grounds.anchor,
      grounds: grounds.id,
      label: 'Access',
      sources: season.sources,
      style: 'walkway',
      width_m: 1.8,
      points: [
        [0.0001, 0.0001],
        [0.0009, 0.0009],
      ],
    };
    const config = { ...season, grounds: [grounds], installations: [access] };
    expect(Season.safeParse(config).success).toBe(true);
    expect(
      Season.safeParse({ ...config, installations: [{ ...access, style: 'parking', width_m: 6 }] })
        .success,
    ).toBe(true);
    expect(
      Season.safeParse({
        ...config,
        installations: [{ ...access, style: 'parking', width_m: 5.49 }],
      }).success,
    ).toBe(false);
    for (const change of [
      { grounds: 'missing' },
      { sources: [] },
      { width_m: 0.99 },
      { width_m: 12.01 },
      { points: [access.points[0]] },
      { points: [access.points[0], access.points[0]] },
      { style: 'road' },
      {
        points: [
          [0, 90],
          [0.001, 90],
        ],
      },
      { mount: 'canopy' },
    ])
      expect(
        Season.safeParse({ ...config, installations: [{ ...access, ...change }] }).success,
      ).toBe(false);
  });
  it('accepts fireworks-only calendars and rejects unknown, empty or duplicate variants', () => {
    const only = {
      ...season,
      lanterns: undefined,
      fireworks: { label: 'Fireworks and smoke', variants: [...FIREWORK_VARIANTS] },
    };
    expect(Season.safeParse(only).success).toBe(true);
    for (const fireworks of [
      { ...only.fireworks, variants: [] },
      { ...only.fireworks, variants: ['peony', 'peony'] },
      { ...only.fireworks, variants: ['unknown'] },
      { ...only.fireworks, label: ' ' },
      { ...only.fireworks, density: 100000 },
    ])
      expect(Season.safeParse({ ...only, fireworks }).success).toBe(false);
    expect(
      Season.safeParse({ ...only, fireworks: { label: 'Ring', variants: ['ring'] } }).success,
    ).toBe(true);
  });
  it("takes the hours of an eve and its vigils only on the season's own days", () => {
    const eve = { month: 12, day: 31 };
    const revels = { label: 'Eve', eve, hours: [[0, 1], [2, 0]] }; // prettier-ignore
    const vigils = [{ eve, until_min: 120, share: 0.2 }];
    const only = { ...season, lanterns: undefined, revels, vigils };
    expect(Season.safeParse(only).success).toBe(true);
    const never = { month: 7, day: 14 };
    for (const wrong of [
      { revels: { ...revels, eve: never } },
      { vigils: [{ ...vigils[0], eve: never }] },
      { vigils: [{ ...vigils[0], share: 2 }] },
      { revels: { ...revels, gathers: [{ at: [123.18, 13.62], radius_m: 900 }] } },
    ])
      expect(Season.safeParse({ ...only, ...wrong }).success).toBe(false);
  });

  it("takes a moment on one of the season's own days, at a minute of it", () => {
    const sources = [{ title: 'Calendar', url: 'https://example.com/calendar' }];
    const takes = (window: object, moment: object) =>
      Season.safeParse({
        ...{ id: 'feast', title: { en: 'Feast' }, sources, window, moment },
        lanterns: { label: 'Stars', shape: 'star' },
      }).success;
    const winter = { from: { month: 12, day: 1 }, to: { month: 1, day: 6 } };
    const feast = { anchor: { month: 9, weekday: 0, nth: 3, offset_days: 0 }, days_before: 9, days_after: 2 }; // prettier-ignore
    expect([-36, 0, -37, 1].map((day) => takes(winter, { day, at: 0 }))).toEqual([true, true, false, false]); // prettier-ignore
    expect([-9, 2, -10, 3].map((day) => takes(feast, { day, at: 1439 }))).toEqual([true, true, false, false]); // prettier-ignore
    for (const at of [-1, 1440, 9.5]) expect(takes(winter, { day: 0, at })).toBe(false);
  });
  it("takes a Christmas and shows only on the season's own days", () => {
    const [mass, landmarks] = [[240, 300], ['landmark/church']];
    const day = (month: number, day: number) => ({ month, day });
    const takes = (over: object) => Season.safeParse({ ...season, ...over }).success;
    const dawn = (from: object, to: object) => takes({ christmas: { dawn: { from, to, mass, landmarks } } }); // prettier-ignore
    const feast = (eve: object) => takes({ christmas: { feast: { eve, hours: [1320, 90] } } });
    expect([dawn(day(12, 16), day(12, 24)), feast(day(12, 24))]).toEqual([true, true]);
    expect([dawn(day(11, 16), day(12, 24)), dawn(day(12, 16), day(1, 9)), feast(day(11, 24))]).toEqual([false, false, false]); // prettier-ignore
    // They end after they begin.
    expect(dawn(day(12, 24), day(12, 16))).toBe(false);
    const { sources } = season;
    const shown = (...days: number[]) => ({ shows: [{ id: 'dancers', kind: 'dance', label: 'Dancers', path: [[123, 13]], hours: [600, 900], days, sources }] }); // prettier-ignore
    // From the first of December to the sixth of January.
    expect([takes(shown(-36, 0)), takes(shown(-37)), takes(shown(1))]).toEqual([true, false, false]); // prettier-ignore
    const window = { anchor: { month: 9, weekday: 0, nth: 3, offset_days: 0 }, days_before: 9, days_after: 1 }; // prettier-ignore
    expect([takes({ window, ...shown(-9, 1) }), takes({ window, ...shown(-10) }), takes({ window, ...shown(2) })]).toEqual([true, false, false]); // prettier-ignore
  });

  it('requires simple sourced property grounds and matching installation references', () => {
    const grounds = {
      id: 'forecourt',
      anchor: 'osm:way/1',
      sources: season.sources,
      ring: [
        [0, 0],
        [0.001, 0],
        [0.001, 0.001],
        [0, 0.001],
        [0, 0],
      ],
    };
    const tree = {
      id: 'tree',
      anchor: grounds.anchor,
      grounds: grounds.id,
      label: 'Tree',
      sources: season.sources,
      kind: 'christmas-tree',
      radius_m: 3,
    };
    const only = { ...season, lanterns: undefined, grounds: [grounds], installations: [tree] };
    expect(Season.safeParse(only).success).toBe(true);
    const roofLights = {
      ...tree,
      kind: 'light-string',
      radius_m: undefined,
      layout: 'building-perimeter',
      spacing_m: 3,
    };
    // Strict definitions: tree-only fields and property grounds must not leak into roof lights.
    const { radius_m: _radius, grounds: _grounds, ...mounted } = roofLights;
    expect(Season.safeParse({ ...only, installations: [mounted] }).success).toBe(true);
    expect(
      Season.safeParse({ ...only, installations: [{ ...mounted, mount: 'canopy' }] }).success,
    ).toBe(false);
    expect(
      Season.safeParse({ ...only, installations: [{ ...mounted, grounds: grounds.id }] }).success,
    ).toBe(false);
    for (const change of [
      { sources: [] },
      { anchor: 'osm:node/1' },
      { ring: grounds.ring.slice(0, -1) },
      {
        ring: [
          [0, 0],
          [0.001, 0.001],
          [0.001, 0],
          [0, 0.001],
          [0, 0],
        ],
      },
      {
        ring: [
          [0, 0],
          [0, 0],
          [0.001, 0],
          [0, 0],
        ],
      },
      {
        ring: [
          [0, 0],
          [0.001, 0],
          [0.002, 0],
          [0, 0],
        ],
      },
      {
        ring: [
          [181, 0],
          [0.001, 0],
          [0.001, 0.001],
          [0, 0.001],
          [181, 0],
        ],
      },
    ])
      expect(Season.safeParse({ ...only, grounds: [{ ...grounds, ...change }] }).success).toBe(
        false,
      );
    expect(Season.safeParse({ ...only, grounds: [grounds, grounds] }).success).toBe(false);
    expect(Season.safeParse({ ...only, grounds: undefined }).success).toBe(false);
    expect(
      Season.safeParse({ ...only, installations: [{ ...tree, anchor: 'osm:way/2' }] }).success,
    ).toBe(false);
    expect(
      Season.safeParse({ ...only, installations: [{ ...tree, grounds: 'unknown' }] }).success,
    ).toBe(false);
  });
  it('requires sourced, bounded and unique installation definitions and admits installation-only seasons', () => {
    const tree = {
      id: 'tree',
      anchor: 'osm:way/1',
      label: 'Tree',
      kind: 'christmas-tree',
      radius_m: 4,
      sources: season.sources,
    };
    const only = { ...season, lanterns: undefined, installations: [tree] };
    expect(Season.safeParse(only).success).toBe(true);
    for (const installations of [
      [{ ...tree, sources: [] }],
      [{ ...tree, radius_m: 0 }],
      [{ ...tree, anchor: 'unmapped' }],
      [tree, tree],
      [{ ...tree, layout: 'paths' }],
      [],
    ])
      expect(Season.safeParse({ ...only, installations }).success).toBe(false);
  });
  it('requires sources, decorations, and a nonreserved id', () => {
    expect(Season.safeParse(season).success).toBe(true);
    for (const change of [{ sources: [] }, { lanterns: undefined }, { id: 'auto' }])
      expect(Season.safeParse({ ...season, ...change }).success).toBe(false);
  });
  it('accepts one-level includes and rejects unknown, self, duplicate, and nested references', () => {
    const next = { ...season, id: 'new-year', includes: ['winter'] };
    const parse = (seasons: unknown[]) => CityLife.safeParse({ source: 'Calendar', seasons });
    expect(parse([next, season]).success).toBe(true);
    for (const includes of [['missing'], ['new-year'], ['winter', 'winter'], [], ['auto']])
      expect(parse([{ ...next, includes }, season]).success).toBe(false);
    expect(
      parse([next, { ...season, includes: ['feast'] }, { ...season, id: 'feast' }]).success,
    ).toBe(false);
    expect(parse([next, { ...season, includes: ['new-year'] }]).success).toBe(false);
  });
  describe('composed installations', () => {
    const tree = (id: string) => ({
      id,
      anchor: 'osm:way/1',
      label: 'Tree',
      kind: 'christmas-tree',
      radius_m: 4,
      sources: season.sources,
    });
    const parse = (seasons: unknown[]) => CityLife.safeParse({ source: 'Calendar', seasons });

    it.each(['own', 'sibling'])('rejects installation ids shared with %s content', (origin) => {
      const base = { ...season, installations: [tree('shared')] };
      const next = {
        ...season,
        id: 'new-year',
        includes: origin === 'own' ? ['winter'] : ['winter', 'feast'],
        installations: origin === 'own' ? [tree('shared')] : undefined,
      };
      const sibling = { ...base, id: 'feast' };
      for (const authored of [base, next, sibling])
        expect(Season.safeParse(authored).success).toBe(true);
      expect(parse([next, base, ...(origin === 'sibling' ? [sibling] : [])]).success).toBe(false);
    });

    it.each([32, 33])('bounds the composed list with %s installations', (count) => {
      const base = {
        ...season,
        installations: Array.from({ length: count - 1 }, (_, i) => tree(`tree-${i}`)),
      };
      const next = {
        ...season,
        id: 'new-year',
        includes: ['winter'],
        installations: [tree('own-tree')],
      };
      expect(Season.safeParse(base).success).toBe(true);
      expect(Season.safeParse(next).success).toBe(true);
      expect(parse([next, base]).success).toBe(count === 32);
    });

    it('allows installation id reuse between unrelated seasons', () => {
      const base = { ...season, installations: [tree('shared')] };
      expect(parse([base, { ...base, id: 'feast' }]).success).toBe(true);
    });
  });
  it('rejects unknown keys, impossible dates, duplicate IDs, and incomplete placement filters', () => {
    expect(Season.safeParse({ ...season, extra: true }).success).toBe(false);
    expect(
      Season.safeParse({ ...season, lanterns: { ...season.lanterns, extra: true } }).success,
    ).toBe(false);
    expect(
      Season.safeParse({
        ...season,
        window: { from: { month: 2, day: 30 }, to: { month: 3, day: 1 } },
      }).success,
    ).toBe(false);
    expect(CityLife.safeParse({ source: 'Calendar', seasons: [season, season] }).success).toBe(
      false,
    );
    expect(
      Season.safeParse({ ...season, lanterns: { ...season.lanterns, near: ['worship'] } }).success,
    ).toBe(false);
    expect(
      Season.safeParse({ ...season, lanterns: { ...season.lanterns, near: [], radius_m: 300 } })
        .success,
    ).toBe(false);
  });
  it('admits cemetery anchors and crowd-only or candle-only calendars', () => {
    const { lanterns: _lanterns, ...bare } = season;
    const hours = [
      [6, 0.2],
      [18, 1],
    ];
    const visitors = {
      label: 'Families',
      share: 0.3,
      per_grave_family: [2, 5],
      max_per_tile: 80,
      hours,
    };
    const congregations = {
      label: 'Mass-goers',
      landmarks: ['landmark/cathedral'],
      extra: 40,
      hours,
    };
    const stalls = { label: 'Candles', near: ['cemetery'], radius_m: 120, per_tile: 8 };
    expect(Season.safeParse({ ...bare, stalls }).success).toBe(true);
    expect(Season.safeParse({ ...bare, candles: { label: 'Candles', share: 0.7 } }).success).toBe(
      true,
    );
    expect(Season.safeParse({ ...bare, visitors }).success).toBe(true);
    expect(Season.safeParse({ ...bare, congregations }).success).toBe(true);
    expect(Season.safeParse(bare).success).toBe(false);
    for (const change of [
      { candles: { label: 'Candles', share: 0 } },
      { candles: { label: 'Candles', share: 1.1 } },
      { visitors: { ...visitors, per_grave_family: [5, 2] } },
      { visitors: { ...visitors, max_per_tile: 151 } },
      {
        visitors: {
          ...visitors,
          hours: [
            [18, 1],
            [6, 0.2],
          ],
        },
      },
      { congregations: { ...congregations, landmarks: [] } },
      { congregations: { ...congregations, landmarks: ['cathedral'] } },
      {
        congregations: {
          ...congregations,
          landmarks: ['landmark/cathedral', 'landmark/cathedral'],
        },
      },
      { stalls: { ...stalls, near: ['graveyard'] } },
    ])
      expect(Season.safeParse({ ...bare, ...change }).success, JSON.stringify(change)).toBe(false);
  });
  it('checks season title languages against the city', () => {
    const city = {
      slug: 'test',
      name: { en: 'Test' },
      country: 'PH',
      boundary: { name: 'Test', admin_level: 6 },
      detail_buffer_km: 0,
      region: { bbox: [1, 1, 2, 2] },
      subdivision: { admin_level: 10, label: { en: 'District' } },
      languages: ['fil'],
      smoke_landmark: 'Test',
      life: { source: 'Calendar', seasons: [season] },
    };
    expect(City.safeParse(city).success).toBe(true);
    expect(
      City.safeParse({
        ...city,
        life: { ...city.life, seasons: [{ ...season, title: { en: 'Winter', ja: 'Winter' } }] },
      }).success,
    ).toBe(false);
  });
});

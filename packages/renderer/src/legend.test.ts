import { describe, expect, it } from 'vitest';
import { legendEntries, legendGroup } from './legend';
import { FAR, inked, LINES, RAMPS, Stuff, STUFFS } from './characters';
import { classId, type RenderClass } from './classes';
import { normalizeFocus } from './focus';
import { LETTERS } from './shaders/ascii';
import { themes } from './theme';
import { MOOD_GLYPHS } from '@atlas/shared';

const labels = (zoom: number) => legendEntries('dark', zoom).map((e) => e.label);
const css = (stuff: number, hex: number) => `#${inked(stuff, hex).toString(16).padStart(6, '0')}`;

it.each(['dark', 'light'] as const)(
  'keeps separate Heritage and Landmark identities with overlapping membership in %s',
  (theme) => {
    for (const zoom of [7, 12, 15, 17, 21]) {
      for (const present of [
        ['marker_heritage'],
        ['marker_landmark', 'marker_heritage'],
      ] as const) {
        const entries = legendEntries(theme, zoom, present);
        const heritage = entries.find((entry) => entry.id === 'class:marker_heritage')!;
        const landmark = entries.find((entry) => entry.id === 'class:marker_landmark')!;
        expect(heritage).toMatchObject({
          label: 'Heritage',
          classes: ['marker_heritage'],
        });
        expect(landmark).toMatchObject({ label: 'Landmark', classes: [...present] });
        expect(new Set(entries.map((entry) => entry.id)).size).toBe(entries.length);
        const contains = (entry: typeof heritage, cls: string) => {
          const { mask } = normalizeFocus(entry.focus!);
          const id = classId(cls);
          return (mask[id >>> 5]! >>> (id & 31)) & 1;
        };
        expect(contains(heritage, 'marker_heritage')).toBe(1);
        expect(contains(heritage, 'marker_landmark')).toBe(0);
        expect(contains(landmark, 'marker_heritage')).toBe(1);
        expect(contains(landmark, 'marker_landmark')).toBe(Number(present.length === 2));
        for (const cls of ['building', 'marker_school', 'marker_religious']) {
          expect(contains(heritage, cls)).toBe(0);
          expect(contains(landmark, cls)).toBe(0);
        }
      }
      const generic = legendEntries(theme, zoom, ['marker_landmark']);
      expect(generic.some((entry) => entry.id === 'class:marker_heritage')).toBe(false);
      expect(generic.find((entry) => entry.id === 'class:marker_landmark')!.classes).toEqual([
        'marker_landmark',
      ]);
      expect(
        legendEntries(theme, zoom, []).some((entry) => /Landmark|Heritage/.test(entry.label)),
      ).toBe(false);
    }
    expect(themes[theme].styles.marker_heritage).toEqual(themes[theme].styles.marker_landmark);
  },
);
it('keeps seasonal hardware in Map and seasonal crowds and atmospheric events in Simulated', () => {
  const entries = legendEntries('dark', 19, ['path', 'park'], {
    life: true,
    season: {
      id: 'feast',
      title: 'Feast',
      labels: {
        lanterns: 'Lanterns',
        bunting: 'Bunting',
        installations: 'Installations',
        visitors: 'Visitors',
        congregations: 'Congregations',
        stalls: 'Stalls',
        fireworks: 'Fireworks',
      },
    },
    fixtures: {
      streetlights: true,
      trafficSignals: true,
      seasonal: { lanterns: true, bunting: true, installations: true },
    },
  }).filter((entry) => entry.id.startsWith('info:season-'));
  expect(entries.filter((entry) => legendGroup(entry) === 'Map').map((entry) => entry.id)).toEqual([
    'info:season-lanterns',
    'info:season-installations',
    'info:season-bunting',
  ]);
  expect(
    entries.filter((entry) => legendGroup(entry) === 'Simulated').map((entry) => entry.id),
  ).toEqual([
    'info:season-visitors',
    'info:season-congregations',
    'info:season-fireworks',
    'info:season-stalls',
  ]);
  expect(
    entries.every(
      (entry) => legendGroup({ ...entry, label: 'Translated label' }) === legendGroup(entry),
    ),
  ).toBe(true);
});
it('discloses configured illustrative rice stages while retaining farmland identity and focus', () => {
  const regular = legendEntries('dark', 18, ['farmland']).find((e) => e.id === 'class:farmland')!;
  const draft = legendEntries('dark', 18, ['farmland'], { riceCalendar: true }).find(
    (e) => e.id === regular.id,
  )!;
  expect(regular.label).toBe('Farmland');
  expect(draft).toEqual({ ...regular, label: 'Farmland (illustrative rice stages)' });
});
it.each(['dark', 'light'] as const)(
  'places folklore with simulated rows in its own color in the %s theme',
  (name) => {
    const entries = legendEntries(name, 19, ['path'], { life: true, emoji: true, folklore: true }),
      index = entries.findIndex((e) => e.id === 'info:folklore');
    expect(index).toBeGreaterThan(0);
    expect(entries[index - 1]!.id).toMatch(/^(life:|info:(emoji|fish))/);
    expect(entries[index]).toMatchObject({
      color: css(Stuff.thing, themes[name].folkloreLegend),
      focus: { classes: [], life: [], folklore: true },
    });
    for (const entry of entries.filter((e) => e.id.startsWith('info:') && e.id !== 'info:folklore'))
      expect(entry.focus).toBeUndefined();
  },
);
it('shows an informational emoji line next to pets only while its display is eligible', () => {
  for (const theme of ['dark', 'light'] as const) {
    const entries = legendEntries(theme, 19, [], { life: true, emoji: true });
    const at = entries.findIndex((e) => e.id === 'info:emoji');
    expect(entries[at - 1]!.id).toBe('life:pets');
    expect(entries[at]).toMatchObject({
      label: 'Moods (simulated)',
      glyphs: `${MOOD_GLYPHS.happy} ${MOOD_GLYPHS.sleeping}`,
      classes: [],
    });
    expect(entries[at]!.focus).toBeUndefined();
    for (const options of [
      { life: false, emoji: true },
      { life: true, emoji: false },
    ])
      expect(legendEntries(theme, 19, [], options).some((e) => e.id === 'info:emoji')).toBe(false);
    expect(
      legendEntries(theme, 17, [], { life: true, emoji: true }).some((e) => e.id === 'info:emoji'),
    ).toBe(false);
  }
});
it('labels atmospheric fireworks independently of Life and removes them below their zoom or in another season', () => {
  const season = {
    id: 'new-year',
    title: 'New Year',
    labels: { fireworks: 'Fireworks and smoke' },
  };
  for (const theme of ['dark', 'light'] as const) {
    const entry = legendEntries(theme, 7, [], { life: false, season }).find(
      (e) => e.id === 'info:season-fireworks',
    );
    expect(entry).toMatchObject({ classes: [], label: 'Fireworks and smoke (illustrative)' });
    for (const zoom of [7, 16, 19.99, 20, 20.999])
      expect(
        legendEntries(theme, zoom, [], { season }).some((e) => e.id === 'info:season-fireworks'),
      ).toBe(true);
    for (const zoom of [6, 21])
      expect(
        legendEntries(theme, zoom, [], { season }).some((e) => e.id === 'info:season-fireworks'),
      ).toBe(false);
    expect(
      legendEntries(theme, 19, [], { season: null }).some((e) => e.id === 'info:season-fireworks'),
    ).toBe(false);
  }
});
it('names visible installations with Life off and drops the entry after leaving the site or season', () => {
  const season = {
    id: 'winter',
    title: 'Winter',
    labels: { installations: 'Christmas trees and lights' },
  };
  const fixtures = {
    streetlights: false,
    trafficSignals: false,
    seasonal: { lanterns: false, bunting: false, installations: true },
  };
  for (const theme of ['dark', 'light'] as const)
    expect(
      legendEntries(theme, 20, ['park'], { season, fixtures, life: false }).find(
        (e) => e.id === 'info:season-installations',
      )?.label,
    ).toBe('Christmas trees and lights (illustrative)');
  expect(
    legendEntries('dark', 20, ['park'], {
      season,
      fixtures: { ...fixtures, seasonal: { ...fixtures.seasonal, installations: false } },
    }).some((e) => e.id === 'info:season-installations'),
  ).toBe(false);
  expect(
    legendEntries('dark', 20, ['park'], { fixtures }).some(
      (e) => e.id === 'info:season-installations',
    ),
  ).toBe(false);
});
it('reports seasonal hardware with Life off and temporary vendors only where paths can support them', () => {
  const season = {
    id: 'winter',
    title: 'Winter',
    labels: { lanterns: 'Parols', bunting: 'Pennants', stalls: 'Fair carts' },
  };
  const fixtures = {
    streetlights: false,
    trafficSignals: false,
    seasonal: { lanterns: true, bunting: true },
  };
  const entries = legendEntries('dark', 20, ['path'], { season, fixtures, life: false });
  expect(entries.filter((e) => e.id.startsWith('info:season-')).map((e) => e.id)).toEqual([
    'info:season-lanterns',
    'info:season-bunting',
  ]);
  expect(new Set(entries.map((e) => e.id)).size).toBe(entries.length);
  for (const entry of entries.filter((e) => e.id.startsWith('info:season-')))
    expect(entry.focus).toBeUndefined();
  expect(
    entries.filter((e) => e.id.startsWith('info:season-')).every((e) => e.classes.length === 0),
  ).toBe(true);
  expect(
    legendEntries('light', 20, ['path'], { season, fixtures, life: true }).find(
      (e) => e.id === 'info:season-stalls',
    )?.label,
  ).toBe('Fair carts (simulated)');
  expect(
    legendEntries('dark', 20, ['water_river'], { season, life: true }).some(
      (e) => e.id === 'info:season-stalls',
    ),
  ).toBe(false);
  expect(
    legendEntries('dark', 16, ['path'], { season, life: true }).some(
      (e) => e.id === 'info:season-stalls',
    ),
  ).toBe(false);
  expect(
    legendEntries('dark', 20, ['path'], {
      season,
      fixtures: { ...fixtures, seasonal: { lanterns: false, bunting: false } },
    }).some((e) => e.id.startsWith('info:season-')),
  ).toBe(false);
});

it('merges visible hospital roofs and markers into a distinct, focusable category in both themes', () => {
  for (const theme of ['dark', 'light'] as const) {
    for (const present of [
      ['building_hospital'],
      ['marker_hospital'],
      ['building_hospital', 'marker_hospital'],
    ] as const) {
      const entries = legendEntries(theme, 19, ['building', ...present]);
      const hospital = entries.find((e) => e.id === 'class:building_hospital')!;
      expect(hospital.label).toBe('Hospital');
      expect(hospital.classes).toEqual([...present]);
      const { mask } = normalizeFocus(hospital.focus!);
      for (const cls of present) {
        const id = classId(cls);
        expect((mask[id >>> 5]! >>> (id & 31)) & 1).toBe(1);
      }
      const generic = classId('building');
      expect((mask[generic >>> 5]! >>> (generic & 31)) & 1).toBe(0);
      expect(hospital.color).not.toBe(entries.find((e) => e.id === 'class:building')!.color);
    }
    expect(themes[theme].styles.marker_hospital!.color).toBe(
      themes[theme].styles.building_hospital!.color,
    );
    expect(legendEntries(theme, 19, ['building']).some((e) => e.label === 'Hospital')).toBe(false);
    expect(legendEntries(theme, 12, ['marker_hospital']).some((e) => e.label === 'Hospital')).toBe(
      false,
    );
  }
});

it('keeps category identity through themes, class membership and changing explanatory wording', () => {
  for (const theme of ['dark', 'light'] as const) {
    for (const classes of [
      ['marker_school'],
      ['building_school'],
      ['building_school', 'marker_school'],
    ] as const) {
      const school = legendEntries(theme, 19, classes).find(
        (e) => e.id === 'class:building_school',
      );
      expect(school?.label).toBe('School');
      expect(school?.classes).toEqual([...classes]);
    }
    for (const sidewalksDerived of [true, false]) {
      const entries = legendEntries(theme, 20, undefined, {
        life: true,
        sidewalksDerived,
        fixtures: {
          streetlights: true,
          trafficSignals: true,
          utilities: true,
        },
      });
      expect(entries.find((e) => e.id === 'info:sidewalks')?.label).toBe(
        sidewalksDerived ? 'Sidewalks (partly derived)' : 'Sidewalks (mapped)',
      );
      expect(new Set(entries.map((e) => e.id)).size).toBe(entries.length);
      expect(entries.find((e) => e.id === 'class:tree')?.classes).toEqual(
        expect.arrayContaining(['tree', 'tree_crown']),
      );
      expect(entries.find((e) => e.id === 'class:building_market')?.label).toBe('Market or shop');
      expect(entries.find((e) => e.id === 'class:marker_market')?.label).toBe('Market');
    }
  }
});

it('describes utilities with Life off, only when reported', () => {
  const entry = (zoom: number, utilities?: boolean) =>
    legendEntries('light', zoom, [], {
      life: false,
      lights: false,
      fixtures: { streetlights: false, trafficSignals: false, utilities },
    }).find((e) => e.label === 'Utility poles and wires (illustrative)');
  expect(entry(18.5, true)).toBeDefined();
  expect(entry(20, false)).toBeUndefined();
  expect(entry(20)).toBeUndefined();
});

/** Everything the legend can list at once. */
const everything = (theme: 'dark' | 'light', zoom: number, lights = false) =>
  legendEntries(theme, zoom, undefined, {
    life: true,
    folklore: true,
    lights,
    fixtures: {
      streetlights: true,
      trafficSignals: true,
      pedestrianSignals: true,
      utilities: true,
      palay: true,
      seasonal: { lanterns: true, bunting: true, installations: true, candles: true },
    },
    season: {
      id: 'feast',
      title: 'Feast',
      labels: Object.fromEntries(
        [
          'lanterns',
          'bunting',
          'installations',
          'candles',
          'visitors',
          'congregations',
          'stalls',
          'fireworks',
        ].map((kind) => [kind, kind]),
      ),
    },
  });

describe("the map's characters", () => {
  const glyphs = (id: string, zoom: number, lat = 0) =>
    legendEntries('dark', zoom, undefined, { life: true, lat }).find((e) => e.id === id)!.glyphs;

  it('shows a few characters for every entry, all of which the map can print', () => {
    for (const zoom of [7, 12, 15, 17, 18, 20])
      for (const lights of [false, true])
        for (const { label, glyphs } of everything('dark', zoom, lights)) {
          expect(glyphs.trim(), label).not.toBe('');
          expect(glyphs.length, label).toBeLessThanOrEqual(5);
          for (const glyph of glyphs) expect(LETTERS, label).toContain(glyph);
        }
  });

  it("takes a roof's and a tree's from its material, and draws a street between its kerbs", () => {
    const entries = legendEntries('dark', 20);
    for (const { id, glyphs } of entries.filter((e) => e.id.startsWith('class:'))) {
      const stuff = STUFFS[id.slice('class:'.length) as RenderClass] ?? Stuff.earth;
      if (id.startsWith('class:road_')) expect(glyphs, id).toMatch(/^\|[.|]+\|$/);
      if (stuff !== Stuff.roof && stuff !== Stuff.tree) continue;
      expect(new Set(glyphs).size, id).toBe(glyphs.length);
      for (const glyph of glyphs) expect(RAMPS[stuff], id).toContain(glyph);
    }
    // A wider street has more of them between its borders.
    const across = ['road_major', 'road_mid', 'road_minor'].map(
      (cls) => entries.find((e) => e.id === `class:${cls}`)!.glyphs.length,
    );
    expect(across).toEqual([5, 4, 3]);
  });

  it('follows the map from afar: roofs are blocks, streets lines, and what moves one mark', () => {
    expect(new Set(glyphs('class:building', 16))).toEqual(new Set(FAR.roof));
    expect(glyphs('class:building', 19)).not.toContain(FAR.roof);
    expect(new Set(glyphs('class:road_major', 16))).toEqual(new Set([LINES.under, LINES.rising]));
    expect(glyphs('life:traffic', 16).replaceAll(' ', '')).toMatch(/^o+$/);
    expect(glyphs('life:traffic', 19)).not.toContain(FAR.agent);
    // A character covers less ground away from the equator, so houses open up sooner there.
    expect(glyphs('class:building', 17)).toBe(glyphs('class:building', 16));
    expect(glyphs('class:building', 17, 60)).toBe(glyphs('class:building', 19));
  });

  it('wears the colors of the map: its hues lean as they do there, in either theme', () => {
    const channels = (color: string) =>
      [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
    for (const theme of ['dark', 'light'] as const) {
      const entries = everything(theme, 20);
      const of = (id: string) => channels(entries.find((e) => e.id === id)!.color);
      const [red, , blue] = of('class:road_major');
      expect(blue).toBeGreaterThan(red!);
      const grass = of('class:grass');
      expect(Math.max(...grass)).toBe(grass[1]);
      expect(entries.find((e) => e.id === 'class:building_school')!.color).toBe(
        css(Stuff.roof, themes[theme].styles.building_school!.color),
      );
      // Its panel is dark whatever the theme.
      for (const { label, color } of entries)
        expect(Math.max(...channels(color)), label).toBeGreaterThan(110);
    }
  });
});

describe('legendEntries', () => {
  it('lists only what the map shows at the zoom', () => {
    expect(labels(7)).toContain('Terrain (by elevation)');
    expect(labels(7)).toContain('Sea');
    expect(labels(7)).not.toContain('Building');
    expect(labels(16)).toContain('Building');
    expect(labels(16)).not.toContain('Terrain (by elevation)');
    expect(labels(16)).not.toContain('Street furniture, transit stop, or shelter');
    expect(labels(18.5)).toContain('Street furniture, transit stop, or shelter');
  });

  it('counts classes that are fading in', () => {
    expect(labels(12.75)).toContain('Building');
  });

  it('merges a marker with the buildings it marks, and never lists place labels', () => {
    const school = legendEntries('dark', 16).find((e) => e.label === 'School')!;
    expect(school.classes).toEqual(expect.arrayContaining(['building_school', 'marker_school']));
    expect(labels(16)).not.toContain('Place');
  });

  it('with the classes on screen, lists only those', () => {
    const entries = legendEntries('dark', 16, ['building', 'road_major', 'marker_school']);
    const onScreen = entries.map((e) => e.label);
    expect(onScreen).toContain('Building');
    expect(onScreen).toContain('Major road');
    expect(onScreen).not.toContain('River');
    // A marker on screen brings its entry, without the buildings it marks.
    const school = entries.find((e) => e.label === 'School')!;
    expect(school.classes).toEqual(['marker_school']);
  });

  it('still hides what the zoom hides, even if reported on screen', () => {
    expect(legendEntries('dark', 7, ['building']).map((e) => e.label)).not.toContain('Building');
  });
});

describe('legendEntries life', () => {
  const life = (zoom: number, on: boolean) =>
    legendEntries('dark', zoom, undefined, { life: on }).map((e) => e.label);

  it('lists the simulated agents only while the layer is on, from their zooms', () => {
    expect(life(18, false)).not.toContain('Traffic (simulated)');
    expect(life(14, true)).toContain('Birds (simulated)');
    expect(life(14, true)).not.toContain('Traffic (simulated)');
    expect(life(16, true)).toContain('Traffic (simulated)');
    expect(life(16, true)).not.toContain('People (simulated)');
    expect(life(18, true)).toContain('People (simulated)');
  });

  it('lists street vendors right after people', () => {
    const entries = legendEntries('dark', 18, undefined, { life: true });
    const people = entries.findIndex((e) => e.label === 'People (simulated)');
    const vendors = entries[people + 1]!;
    expect(vendors.label).toBe('Street vendors (simulated)');
    expect(vendors.classes).toEqual([]);
    expect(entries.filter((entry) => entry.id === 'life:vendors')).toHaveLength(1);
    // Only where people show: the layer on, from their zoom.
    expect(life(18, false)).not.toContain('Street vendors (simulated)');
    expect(life(16, true)).not.toContain('Street vendors (simulated)');
  });

  it('lists them whatever the class buffer reports, since they are never cells', () => {
    expect(legendEntries('dark', 16, ['road_major'], { life: true }).map((e) => e.label)).toContain(
      'Traffic (simulated)',
    );
  });

  it('lists no traffic where no road is on screen', () => {
    const labels = legendEntries('dark', 16, ['path'], { life: true }).map((e) => e.label);
    expect(labels).not.toContain('Traffic (simulated)');
    expect(labels).toContain('Birds (simulated)');
  });

  it('lists streetlights while they are lit, where the roads they line are on screen', () => {
    const lit = (present: readonly string[] | undefined, lights: boolean) =>
      legendEntries('dark', 17, present as never, { lights }).map((e) => e.label);
    expect(lit(['road_mid'], true)).toContain('Streetlights');
    expect(lit(undefined, true)).toContain('Streetlights');
    expect(lit(['road_mid'], false)).not.toContain('Streetlights');
    expect(lit(['road_minor', 'building'], true)).not.toContain('Streetlights');
  });
});

it('lists visible hardware during daytime with Life off and honors explicit absence', () => {
  const fixtures = { streetlights: true, trafficSignals: true };
  const entries = legendEntries('dark', 20, ['road_mid'], { life: false, lights: false, fixtures });
  expect(entries.map((e) => e.label)).toEqual(
    expect.arrayContaining(['Streetlights', 'Traffic signals (simulated phases)']),
  );
  const absent = legendEntries('dark', 20, ['road_mid'], {
    life: true,
    lights: true,
    fixtures: { streetlights: false, trafficSignals: false },
  });
  expect(absent.map((e) => e.label)).not.toContain('Streetlights');
  expect(absent.map((e) => e.label)).not.toContain('Traffic signals (simulated phases)');
});

it('lists static street details at strip zoom with the city sidewalk policy', () => {
  const details = (zoom: number, roads: boolean, sidewalksDerived: boolean) =>
    legendEntries('dark', zoom, roads ? ['road_mid'] : ['building'], {
      life: false,
      sidewalksDerived,
    }).map((e) => e.label);
  expect(details(18, true, false)).toEqual(
    expect.arrayContaining(['Sidewalks (mapped)', 'Stop lines', 'One-way']),
  );
  expect(details(18, true, true)).toContain('Sidewalks (partly derived)');
  for (const entries of [details(16, true, false), details(18, false, false)]) {
    expect(entries).not.toContain('Sidewalks (mapped)');
    expect(entries).not.toContain('Stop lines');
    expect(entries).not.toContain('One-way');
  }
});
it('describes memorial candles with Life off and gates informational seasonal crowds by person zoom', () => {
  const season = {
    id: 'memorial',
    title: 'Memorial',
    labels: { candles: 'Candles', visitors: 'Families', congregations: 'Mass-goers' },
  };
  const fixtures = {
    streetlights: false,
    trafficSignals: false,
    seasonal: { lanterns: false, bunting: false, candles: true },
  };
  const candles = legendEntries('dark', 19, [], { season, fixtures, life: false }).filter((e) =>
    e.id.startsWith('info:season-'),
  );
  expect(candles.map((e) => e.id)).toEqual(['info:season-candles']);
  const people = legendEntries('light', 19, [], { season, life: true }).filter((e) =>
    e.id.startsWith('info:season-'),
  );
  expect(people.map((e) => e.label)).toEqual(['Families (simulated)', 'Mass-goers (simulated)']);
  expect(people.every((e) => !e.focus)).toBe(true);
  expect(
    legendEntries('dark', 16, [], { season, life: true }).some((e) =>
      e.id.startsWith('info:season-'),
    ),
  ).toBe(false);
  expect(
    legendEntries('dark', 19, [], { life: true }).some((e) => e.id.startsWith('info:season-')),
  ).toBe(false);
});
it('shows eligible folklore at neighborhood zoom only while Life and viewport visibility are active', () => {
  for (const zoom of [15, 16, 17, 18])
    for (const life of [false, true])
      for (const folklore of [false, true]) {
        expect(
          legendEntries('dark', zoom, [], { life, folklore }).some((e) => e.id === 'info:folklore'),
        ).toBe(life && folklore);
      }
});

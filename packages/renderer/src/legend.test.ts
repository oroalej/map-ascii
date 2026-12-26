import { describe, expect, it } from 'vitest';
import type { InView, Seen } from './in-view';
import { legendEntries, legendGroup, type LegendEntryId } from './legend';
import { BAND, FAR, inked, LINES, RAMPS, SERVED, Stuff, STUFFS } from './characters';
import { classId, type RenderClass } from './classes';
import { FIRE_CREW } from './drawings/works';
import { normalizeFocus } from './focus';
import { LETTERS } from './shaders/ascii';
import { themes } from './theme';
import { FIREFLY } from './touch/fireflies';
import { ATLAS_CLASSES, MOOD_GLYPHS } from '@atlas/shared';

const labels = (zoom: number) => legendEntries('dark', zoom).map((e) => e.label);
/** What the renderer looked around and saw. */
const looking = (...seen: Seen[]): InView => ({ seen, installations: [] });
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
    expect(entries[index - 1]!.id).toMatch(/^(life:|info:emoji)/);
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
it('reports seasonal hardware with Life off and temporary vendors only where they stand', () => {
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
    legendEntries('dark', 20, ['path', 'park'], { season, life: true, inView: looking() }).some(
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
        'Sidewalks and shoulders (partly derived)',
      );
      expect(new Set(entries.map((e) => e.id)).size).toBe(entries.length);
      expect(entries.find((e) => e.id === 'class:tree')?.classes).toEqual(
        expect.arrayContaining(['tree', 'tree_crown']),
      );
      expect(entries.find((e) => e.id === 'class:building_market')?.label).toBe('Market or shop');
      // One market is one entry, its mark included.
      expect(entries.find((e) => e.id === 'class:building_market')?.classes).toContain(
        'marker_market',
      );
      expect(entries.some((e) => e.id === 'class:marker_market')).toBe(false);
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

  it("takes a tree's from its material, and draws a roof and a street as they are up close", () => {
    const entries = legendEntries('dark', 20);
    for (const { id, glyphs } of entries.filter((e) => e.id.startsWith('class:'))) {
      const stuff = STUFFS[id.slice('class:'.length) as RenderClass] ?? Stuff.earth;
      if (id.startsWith('class:road_')) expect(glyphs, id).toMatch(/^\|[.|]+\|$/);
      if (stuff === Stuff.roof) expect(glyphs, id).toBe('=-|#');
      if (stuff !== Stuff.tree) continue;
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
    expect(new Set(glyphs('class:building', 19)).size).toBeGreaterThan(1);
    expect(new Set(glyphs('class:road_major', 16))).toEqual(new Set([LINES.under, LINES.rising]));
    expect(new Set(glyphs('class:water_river', 16))).toEqual(new Set([BAND.still, BAND.moves]));
    expect(glyphs('class:water_river', 17)).not.toBe(glyphs('class:water_river', 16));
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
  it('knows a kind of building by the mark on it where roofs have colors of their own', () => {
    const of = (id: string, zoom: number, roofColors: boolean) => {
      const { glyphs, color } = legendEntries('dark', zoom, undefined, { roofColors }).find((e) => e.id === `class:${id}`)!; // prettier-ignore
      return { glyphs, color };
    };
    const marks = { building_religious: '-+-', building_school: '#>', building_hospital: '[+]', building_market: '[$]' }; // prettier-ignore
    for (const [id, glyphs] of Object.entries(marks)) {
      expect(of(id, 19, true).glyphs).toBe(glyphs);
      expect(of(id, 19, false).glyphs).not.toBe(glyphs);
      // From too far for marks they are houses like others.
      expect(of(id, 15, true)).toEqual(of('building', 15, true));
    }
  });
  it('shows and names the grass as dry as it is', () => {
    const grass = (dry: number | undefined, id = 'class:grass') => {
      const inView = { seen: [], installations: [], ...(dry && { dry }) };
      const { label, color } = legendEntries('dark', 18, undefined, { inView }).find((e) => e.id === id)!; // prettier-ignore
      const [red, green] = [1, 3].map((at) => parseInt(color.slice(at, at + 2), 16));
      return { label, straw: red! > green! };
    };
    expect(grass(undefined)).toEqual({ label: 'Grass', straw: false });
    expect(grass(0.1)).toEqual({ label: 'Grass', straw: false });
    expect(grass(0.5)).toEqual({ label: 'Grass, partly dry', straw: true });
    // Woods have nothing to dry.
    expect(grass(0.5, 'class:trees')).toEqual(grass(0, 'class:trees'));
  });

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

  it('lists no one who is not on screen, whatever the ground could support', () => {
    // A park by a river, with only someone and a dog in it.
    const ground = ['park', 'tree', 'path', 'road_mid', 'rail', 'water_river'] as const;
    const simulated = (zoom: number, ...seen: Seen[]) =>
      legendEntries('dark', zoom, ground, {
        life: true,
        emoji: true,
        season: { id: 'fair', title: 'Fair', labels: { stalls: 'Fair carts', visitors: 'Crowds' } },
        inView: looking('details', ...seen),
      })
        .filter((e) => legendGroup(e) === 'Simulated')
        .map((e) => e.id);
    expect(simulated(21, 'people', 'pets')).toEqual(['life:people', 'life:pets']);
    expect(simulated(21)).toEqual([]);
    expect(simulated(21, 'boats')).toEqual(['life:boats']);
    // Someone selling is not one of the people passing by, nor is a cart of the season's an ordinary one.
    expect(simulated(21, 'vendors')).toEqual(['life:vendors']);
    expect(simulated(21, 'stalls')).toEqual(['info:season-stalls']);
    expect(simulated(21, 'people', 'visitors', 'vendors', 'traffic', 'moods')).toEqual([
      'life:traffic',
      'life:people',
      'life:vendors',
      'info:emoji',
      'info:season-visitors',
    ]);
    // Nobody's zoom has come, however many there are.
    expect(simulated(16, 'people', 'pets', 'vendors', 'stalls', 'moods')).toEqual([]);
  });

  it('lists fish, frogs, puddles and rainwater once there are some, never for the water or the street alone', () => {
    const of = (life: boolean, ...seen: Seen[]) =>
      legendEntries('dark', 20, ['water_river', 'road_mid'], { life, inView: looking(...seen) })
        .filter((e) => legendGroup(e) === 'Simulated')
        .map(({ id, label, focus }) => ({ id, label, focus }));
    const fish = { id: 'info:fish', label: 'Fish (simulated)', focus: undefined };
    const frogs = { id: 'info:frogs', label: 'Frogs (simulated)', focus: undefined };
    const puddles = { id: 'info:puddles', label: 'Puddles (simulated)', focus: undefined };
    const runoff = {
      id: 'info:runoff',
      label: 'Rainwater in the streets (simulated)',
      focus: undefined,
    };
    expect(of(true)).toEqual([]);
    expect(of(true, 'fish', 'frogs', 'puddles')).toEqual([fish, frogs, puddles]);
    // It rains with Life off as well.
    expect(of(false, 'fish', 'frogs', 'puddles', 'runoff')).toEqual([puddles, runoff]);
    // Before anything has looked, they are not promised.
    const ids = legendEntries('dark', 20, ['water_river'], { life: true }).map((e) => e.id);
    expect(ids).not.toContain('info:fish');
    expect(ids).not.toContain('info:puddles');
    expect(ids).not.toContain('info:runoff');
  });

  it('lists the banks, the rapids and the mud of a creek only where they are drawn', () => {
    const of = (...seen: Seen[]) =>
      legendEntries('dark', 20, ['water_river'], { inView: looking(...seen) })
        .filter(({ id }) => /banks|rapids|creek/.test(id))
        .map((entry) => [entry.label, legendGroup(entry)]);
    expect(of()).toEqual([]);
    expect(of('banks', 'rapids', 'creek-mouths')).toEqual([
      ['River banks (illustrative)', 'Map'],
      ['Rapids (illustrative)', 'Map'],
      ['Mud from a creek (simulated)', 'Simulated'],
    ]);
    for (const { glyphs, colors } of legendEntries('dark', 20, [], {
      inView: looking('banks', 'rapids'),
    }))
      // prettier-ignore
      if (colors) expect(colors).toHaveLength(glyphs.length);
  });

  it('shows the pale front of a wave among the silt of the rainwater', () => {
    const [entry] = legendEntries('dark', 13, [], { inView: looking('runoff') }).filter(
      ({ id }) => id === 'info:runoff',
    );
    const colors = entry!.colors!;
    expect(colors).toHaveLength(entry!.glyphs.length);
    expect(colors[entry!.glyphs.indexOf('/')]).not.toBe(entry!.color);
    expect(colors[0]).toBe(entry!.color);
  });

  it('lists flooded streets near and from afar, with Life on or off, once there are some', () => {
    const of = (zoom: number, life: boolean, ...seen: Seen[]) =>
      legendEntries('dark', zoom, ['road_mid'], { life, inView: looking(...seen) }).find(
        ({ id }) => id === 'info:flood',
      );
    const flood = { label: 'Flooded streets (simulated)', classes: [] };
    for (const zoom of [20, 16]) {
      expect(of(zoom, true, 'flood')).toMatchObject(flood);
      expect(of(zoom, false, 'flood')).toMatchObject(flood);
      expect(of(zoom, true, 'puddles')).toBeUndefined();
    }
    expect(legendGroup(of(20, true, 'flood')!)).toBe('Simulated');
  });
  it('lists the mud after a flood while some is on the screen', () => {
    const of = (...seen: Seen[]) =>
      legendEntries('dark', 20, ['road_mid'], { life: false, inView: looking(...seen) }).find(
        ({ id }) => id === 'info:mud',
      );
    expect(of('mud')).toMatchObject({ label: 'Mud after the flood (simulated)', classes: [] });
    expect(legendGroup(of('mud')!)).toBe('Simulated');
    expect(of('flood')).toBeUndefined();
  });

  it('lists kites while one is in the air, which light up with their strings', () => {
    const of = (life: boolean, ...seen: Seen[]) =>
      legendEntries('dark', 18, [], { life, inView: looking(...seen) }).find(
        ({ id }) => id === 'life:kites',
      );
    expect(of(true, 'kites')).toMatchObject({
      label: 'Kites (simulated)',
      focus: { classes: [], life: ['kites'] },
    });
    expect(of(true, 'birds', 'people')).toBeUndefined();
    expect(of(false, 'kites')).toBeUndefined();
    // Before anything has looked, none are promised.
    const ids = legendEntries('dark', 18, undefined, { life: true }).map((e) => e.id);
    expect(ids).not.toContain('life:kites');
  });

  it('lists fallen branches while one is in view, and lights them up', () => {
    const of = (life: boolean, ...seen: Seen[]) =>
      legendEntries('dark', 19, [], { life, inView: looking(...seen) }).find(
        ({ id }) => id === 'life:branches',
      );
    expect(of(true, 'branches')).toMatchObject({
      label: 'Fallen branches (simulated)',
      focus: { classes: [], life: ['branches'] },
    });
    expect(of(true, 'traffic', 'people')).toBeUndefined();
    expect(of(false, 'branches')).toBeUndefined();
    const ids = legendEntries('dark', 19, undefined, { life: true }).map((e) => e.id);
    expect(ids).not.toContain('life:branches');
  });

  it('lists fireflies while some are out, and only with Life on', () => {
    const of = (life: boolean, ...seen: Seen[]) =>
      legendEntries('dark', 18, ['trees'], { life, inView: looking(...seen) }).find(
        ({ id }) => id === 'info:fireflies',
      );
    const entry = of(true, 'fireflies')!;
    expect(entry).toMatchObject({ label: 'Fireflies (simulated)', color: '#e2f56a' });
    expect(legendGroup(entry)).toBe('Simulated');
    expect(Number.parseInt(entry.color.slice(1), 16)).toBe(FIREFLY);
    expect(of(true)).toBeUndefined();
    expect(of(false, 'fireflies')).toBeUndefined();
    expect(legendEntries('dark', 18, ['trees'], { life: true }).map(({ id }) => id)).not.toContain(
      'info:fireflies',
    );
  });

  it('lists chickens once there are some, with Life on', () => {
    const of = (life: boolean, ...seen: Seen[]) =>
      legendEntries('dark', 20, ['road_mid'], { life, inView: looking(...seen) })
        .filter((e) => legendGroup(e) === 'Simulated')
        .map(({ label, focus }) => ({ label, focus }));
    const chickens = { classes: [], life: ['chickens'] };
    expect(of(true, 'chickens')).toEqual([{ label: 'Chickens (illustrative)', focus: chickens }]);
    expect(of(true)).toEqual([]);
    expect(of(false, 'chickens')).toEqual([]);
    // Before anything has looked, they are not promised.
    const ids = legendEntries('dark', 20, ['road_mid'], { life: true }).map((e) => e.id);
    expect(ids).not.toContain('life:chickens');
  });

  it('lists road works, construction, an enforcer and firefighters with a color for each character, once some are in view', () => {
    for (const [name, label] of [
      ['works', 'Road works (simulated)'],
      ['construction', 'Construction site (simulated)'],
      ['enforcers', 'Traffic enforcer (simulated)'],
      ['firefighters', 'Fire truck and firefighters (simulated)'],
    ] as const) {
      const of = (life: boolean, ...seen: Seen[]) =>
        legendEntries('dark', 20, ['road_mid'], { life, inView: looking(...seen) }).find(
          ({ id }) => id === `life:${name}`,
        );
      const entry = of(true, name)!;
      expect(entry.label).toBe(label);
      expect(entry.focus).toEqual({ classes: [], life: [name] });
      expect(new Set(entry.colors).size).toBe(entry.glyphs.length);
      expect(legendGroup(entry)).toBe('Simulated');
      expect(of(true, 'traffic')).toBeUndefined();
      expect(of(false, name)).toBeUndefined();
      // A helmet as yellow as it is drawn.
      if (name === 'firefighters')
        expect(entry.colors!.at(-1)).toBe(css(Stuff.thing, FIRE_CREW.helmet));
    }
  });

  it('lists potholes by themselves while there is one in view, as rim and water', () => {
    const of = (life: boolean, ...seen: Seen[]) =>
      legendEntries('dark', 20, ['road_mid'], { life, inView: looking(...seen) })
        .filter(({ id }) => id === 'life:potholes' || id === 'life:works')
        .map(({ label, focus, glyphs, colors }) => ({ label, focus, glyphs, colors }));
    const [entry, ...others] = of(true, 'potholes');
    expect(others).toEqual([]);
    expect(entry).toMatchObject({
      label: 'Potholes (simulated)',
      focus: { classes: [], life: ['potholes'] },
    });
    const [left, water, right] = entry!.colors!;
    expect(entry!.colors).toHaveLength(entry!.glyphs.length);
    expect([left === right, left === water]).toEqual([true, false]);
    expect(of(true, 'works').map(({ label }) => label)).toEqual(['Road works (simulated)']);
    expect(of(false, 'potholes')).toEqual([]);
  });

  it('lists what people have from a vendor with its own characters, once someone has it', () => {
    const of = (life: boolean, ...seen: Seen[]) =>
      legendEntries('dark', 20, [], { life, inView: looking('people', ...seen) }).filter(
        ({ id }) => id === 'info:servings',
      );
    const hex = (...colors: number[]) => colors.map((color) => `#${color.toString(16)}`);
    const { cup, cone, stick, egg } = SERVED;
    expect(of(true)).toEqual([]);
    expect(of(true, 'egg')).toMatchObject([{ glyphs: '0', colors: hex(egg[1]!) }]);
    // Ice cream comes in three colors.
    const [entry] = of(true, 'stick', 'cone', 'cup');
    expect(entry).toMatchObject({ glyphs: 'O%%%/', color: hex(cup[1]!)[0] });
    expect(entry!.colors).toEqual(hex(...[cup, cone, stick].flatMap(([, ...all]) => all)));
    expect(new Set(entry!.colors).size).toBe(5);
    expect(legendGroup(entry!)).toBe('Simulated');
    expect(of(false, 'cup')).toEqual([]);
    expect(legendEntries('dark', 20, [], { life: true }).map(({ id }) => id)).not.toContain('info:servings'); // prettier-ignore
  });

  it('lists who bathes, fishes and drifts by on the river while they are there, among the simulated', () => {
    const of = (life: boolean, ...seen: Seen[]) =>
      legendEntries('dark', 20, ['water_river'], { life, inView: looking(...seen) })
        .filter((e) => legendGroup(e) === 'Simulated')
        .map(({ label }) => label);
    expect(of(true, 'bathers', 'net-fishing', 'lamp-fishing', 'hyacinths')).toEqual([
      'Bathing carabaos (simulated)',
      'Net fishing (simulated)',
      'Lamp fishing (simulated)',
      'Water hyacinths (simulated)',
    ]);
    expect(of(true, 'termites')).toEqual(['Winged termites (simulated)']);
    expect(of(true, 'fluff')).toEqual(['Kapok fluff in the air (simulated)']);
    expect(of(true, 'hot-springs', 'soakers')).toEqual([
      'Steam off the hot springs (simulated)',
      'Bathers at the hot springs (simulated)',
    ]);
    expect(of(true, 'roost')).toEqual(['Birds at their sleeping tree (simulated)']);
    expect(of(true)).toEqual([]);
    expect(of(false, 'hyacinths')).toEqual([]);
  });

  it('lists an accident, the police and the tow truck while they are there, among the simulated', () => {
    const of = (life: boolean, ...seen: Seen[]) =>
      legendEntries('dark', 20, ['road_mid'], { life, inView: looking(...seen) }).filter(
        (entry) => legendGroup(entry) === 'Simulated',
      );
    const all = of(true, 'accident', 'officer', 'towtruck', 'checkpoint');
    expect(all.map(({ label }) => label)).toEqual([
      'Road accident (simulated)',
      'Police officers (simulated)',
      'Police checkpoint (simulated)',
      'Tow truck (simulated)',
    ]);
    expect(new Set(all.map(({ color }) => color)).size).toBe(4);
    expect(of(true)).toEqual([]);
    expect(of(false, 'accident', 'towtruck')).toEqual([]);
  });

  it('lists what is out in the fields, and what grows there beside the rice with Life or without', () => {
    const of = (life: boolean, ...seen: Seen[]) =>
      legendEntries('dark', 20, ['farmland'], { life, inView: looking(...seen) })
        .map((entry) => [legendGroup(entry), entry.label])
        .slice(1);
    const [corn, cane] = [
      ['Map', 'Corn (illustrative)'],
      ['Map', 'Sugarcane (illustrative)'],
    ];
    expect(of(true, 'scarecrows', 'straw-fires', 'corn', 'sugarcane')).toEqual([
      corn,
      cane,
      ['Simulated', 'Scarecrows (simulated)'],
      ['Simulated', 'Straw fires (simulated)'],
    ]);
    expect(of(false, 'scarecrows', 'straw-fires', 'corn', 'sugarcane')).toEqual([corn, cane]);
    expect(of(true)).toEqual([]);
  });

  it('lists the mist while it lies on the water, with Life or without', () => {
    const of = (life: boolean, inView?: InView) =>
      legendEntries('dark', 19, ['water_river'], { life, ...(inView && { inView }) }).find(
        ({ id }) => id === 'info:mist',
      );
    expect(of(false, looking('mist'))).toMatchObject({ label: 'Mist (simulated)' });
    expect(legendGroup(of(true, looking('mist'))!)).toBe('Simulated');
    expect(of(true, looking())).toBeUndefined();
    expect(of(true)).toBeUndefined();
  });

  it("lists the clouds' shadows while one is in view, also from afar", () => {
    const of = (zoom: number, ...seen: Seen[]) =>
      legendEntries('dark', zoom, ['road_mid'], { life: false, inView: looking(...seen) }).find(
        ({ id }) => id === 'info:clouds',
      );
    for (const zoom of [16, 19])
      expect(of(zoom, 'clouds')).toMatchObject({ label: 'Cloud shadows (simulated)' });
    expect(legendGroup(of(19, 'clouds')!)).toBe('Simulated');
    expect(of(19)).toBeUndefined();
  });

  it('lists the clouds on the mountain beside those shadows, with Life or without', () => {
    const of = (zoom: number, life: boolean, ...seen: Seen[]) =>
      legendEntries('dark', zoom, ['park'], { life, inView: looking(...seen) })
        .filter((entry) => legendGroup(entry) === 'Simulated')
        .map(({ label }) => label);
    for (const zoom of [15, 19])
      for (const life of [true, false])
        expect(of(zoom, life, 'clouds', 'mountain-clouds')).toEqual([
          'Cloud shadows (simulated)',
          'Mountain clouds (simulated)',
        ]);
    expect(of(15, true, 'clouds')).toEqual(['Cloud shadows (simulated)']);
  });

  it("lists the mountain's shadow and the fog down its valleys while they are in view", () => {
    const of = (...seen: Seen[]) =>
      legendEntries('dark', 15, ['park'], { life: false, inView: looking(...seen) })
        .filter((entry) => legendGroup(entry) === 'Simulated')
        .map(({ id }) => id);
    expect(of('valley-fog', 'mountain-shade')).toEqual(['info:mist', 'info:mountain-shade']);
    expect(of('mist', 'valley-fog')).toEqual(['info:mist']);
    expect(of()).toEqual([]);
  });

  it('keeps whoever is in focus while they are off the screen', () => {
    const ids = (focused: LegendEntryId | null) =>
      legendEntries('dark', 19, [], { life: true, inView: looking('people'), focused }).map(
        (e) => e.id,
      );
    expect(ids(null)).toEqual(['life:people']);
    expect(ids('life:pets')).toEqual(['life:people', 'life:pets']);
    expect(ids('life:boats')).toEqual(['life:people', 'life:boats']);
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

it('lists street details where they are painted, and sidewalks by the city policy', () => {
  const details = (
    zoom: number,
    present: readonly RenderClass[],
    { sidewalksDerived = false, inView }: { sidewalksDerived?: boolean; inView?: InView } = {},
  ) =>
    legendEntries('dark', zoom, present, { life: false, sidewalksDerived, inView })
      .filter((e) => e.id.startsWith('info:'))
      .map((e) => e.label);
  const all = looking('crosswalks', 'verges', 'stop-lines', 'one-way');
  expect(details(19.5, ['road_mid'], { inView: all })).toEqual([
    'Crosswalks (mapped or simulated)',
    'Sidewalks and shoulders (partly derived)',
    'Stop lines',
    'One-way',
  ]);
  // A street has no sidewalk, nor has a path beside it, unless one is seen; and which decides its name.
  expect(details(19.5, ['road_mid', 'path'], { inView: looking() })).toEqual([]);
  expect(details(19.5, ['road_mid', 'path'], { inView: looking('sidewalks') })).toEqual([
    'Sidewalks (mapped)',
  ]);
  expect(details(19.5, ['road_mid'], { inView: looking('sidewalks', 'verges') })).toEqual([
    'Sidewalks and shoulders (partly derived)',
  ]);
  // With nothing reported, the ones there may be: before the streets have room for one of their
  // own, only the mapped.
  expect(details(18, ['road_mid'])).not.toContain('Sidewalks (mapped)');
  expect(details(18, ['road_mid', 'path'])).toContain('Sidewalks (mapped)');
  expect(details(18, ['road_mid', 'path'], { sidewalksDerived: true })).toContain(
    'Sidewalks (partly derived)',
  );
  // There is no room for an arrow yet, nor for any of it from afar.
  expect(details(18, ['road_mid'])).not.toContain('One-way');
  expect(details(16, ['road_mid'], { inView: all })).toEqual([]);
});

it('lists bridges and driveways only where they are seen, and not from afar', () => {
  const details = (zoom: number, inView?: InView) =>
    legendEntries('dark', zoom, ['road_mid'], { life: false, inView })
      .map((e) => e.id)
      .filter((id) => id === 'info:bridges' || id === 'info:driveways');
  const both = looking('bridges', 'driveways');
  expect(details(19.5, both)).toEqual(['info:driveways', 'info:bridges']);
  expect(details(19.5, looking('bridges'))).toEqual(['info:bridges']);
  expect(details(19.5, looking())).toEqual([]);
  expect(details(19.5)).toEqual([]);
  expect(details(15, both)).toEqual([]);
});

it('lists speed humps and the age of the asphalt only where they are seen', () => {
  const details = (zoom: number, inView?: InView) =>
    legendEntries('dark', zoom, ['road_mid'], { life: false, inView })
      .map((e) => e.label)
      .filter((label) => /asphalt|hump/i.test(label));
  const asphalt = 'Asphalt, black when new, cracked when old (illustrative)';
  expect(details(19.5, looking('humps', 'asphalt'))).toEqual([
    asphalt,
    'Speed humps (illustrative)',
  ]);
  // In another year the streets don't show their age, and most have no hump.
  expect(details(19.5, looking())).toEqual([]);
  expect(details(19.5)).toEqual([]);
  // From afar neither has any room.
  expect(details(16, looking('humps', 'asphalt'))).toEqual([]);
});

it('lists what has a drawing at this zoom, and not what is lost in it', () => {
  const ids = (zoom: number, inView?: InView) =>
    legendEntries('dark', zoom, ATLAS_CLASSES, { inView }).map((e) => e.id);
  // Tracks, statues and benches are left out of a street that is a line; the city's edge shows there.
  for (const id of ['class:rail', 'class:monument'] as const) {
    expect(ids(17)).not.toContain(id);
    expect(ids(19.5)).toContain(id);
  }
  for (const id of ['class:entrance', 'class:furniture'] as const) {
    expect(ids(18)).not.toContain(id);
    expect(ids(19.5)).toContain(id);
  }
  expect(ids(16)).toContain('class:admin_city');
  expect(ids(19)).not.toContain('class:admin_city');
});

it('tells shops by their awnings, furniture by its drawing, and names what grows by itself', () => {
  const ids = (...seen: Seen[]) =>
    legendEntries('dark', 20, ['furniture', 'park'], { inView: looking(...seen) }).map((e) => e.id);
  // A shop is mapped as furniture too, where there is nothing to see.
  expect(ids()).toEqual(['class:park']);
  expect(ids('furniture')).toContain('class:furniture');
  expect(ids('shops')).toEqual(['class:park', 'info:shops']);
  expect(ids('plants')).toEqual(['class:park', 'info:plants']);
  const plants = legendEntries('dark', 20, ['park'], { inView: looking('plants') }).at(-1)!;
  expect(plants.label).toBe('Flowers and shrubs (illustrative)');
  expect(legendGroup(plants)).toBe('Map');
  expect(plants.focus).toBeUndefined();
});

it('lists the dry weeds of open ground, which has no class of its own', () => {
  const of = (...seen: Seen[]) =>
    legendEntries('dark', 15, ['building'], { inView: looking(...seen) });
  expect(of().map(({ id }) => id)).toEqual(['class:building']);
  const line = of('weeds').at(-1)!;
  expect(line).toMatchObject({
    id: 'info:weeds',
    label: 'Dry weeds on open ground (illustrative)',
  });
  expect(legendGroup(line)).toBe('Map');
  const [red, green, blue] = [1, 3, 5].map((i) => parseInt(line.color.slice(i, i + 2), 16));
  expect(red).toBeGreaterThan(green!);
  expect(green).toBeGreaterThan(blue!);
});

it('lists fallen leaves with what lies on the map, in brown', () => {
  const of = (...seen: Seen[]) =>
    legendEntries('dark', 20, ['road_mid'], { inView: looking(...seen) }).find(({ id }) => id === 'info:drifts'); // prettier-ignore
  expect(of()).toBeUndefined();
  const line = of('drifts')!;
  expect(line).toMatchObject({ label: 'Fallen leaves (illustrative)', glyphs: '%&*;' });
  expect(legendGroup(line)).toBe('Map');
  const [red, green, blue] = [1, 3, 5].map((i) => parseInt(line.color.slice(i, i + 2), 16));
  expect(red).toBeGreaterThan(green!);
  expect(green).toBeGreaterThan(blue!);
});

it('lists streets of concrete after the other streets, only where there are some', () => {
  const ids = (...seen: Seen[]) =>
    legendEntries('dark', 18, ['road_minor', 'building'], { inView: looking(...seen) }).map(({ id }) => id); // prettier-ignore
  expect(ids()).not.toContain('info:concrete-streets');
  const all = ids('concrete-streets', 'dirt-roads');
  expect(all[all.indexOf('info:concrete-streets') - 1]).toBe('class:road_minor');
  expect(all).toContain('info:dirt-roads');
});

it('lists the tracks of muddy tires while there are some, with what lies on the map', () => {
  const of = (...seen: Seen[]) =>
    legendEntries('dark', 20, ['road_mid'], { inView: looking(...seen) }).find(({ id }) => id === 'info:treads'); // prettier-ignore
  expect(of('dirt-roads')).toBeUndefined();
  expect(of('treads')).toMatchObject({ label: 'Muddy tracks (simulated)', classes: [] });
  expect(legendGroup(of('treads')!)).toBe('Map');
});

it('names the kinds of tree in flower in one line, in the color of the first', () => {
  const inView = { ...looking(), blooms: [{ name: 'Fire tree', color: 0xff4a1f }, { name: 'Narra', color: 0xffd21f }] }; // prettier-ignore
  const of = (zoom: number) => legendEntries('dark', zoom, ['tree'], { inView });
  for (const zoom of [16.5, 20]) {
    const line = of(zoom).find(({ id }) => id === 'info:blooms')!;
    expect(line.label).toBe('In flower: Fire tree, Narra (illustrative)');
    expect(legendGroup(line)).toBe('Map');
    expect(line.focus).toBeUndefined();
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(line.color.slice(i, i + 2), 16));
    expect(r).toBeGreaterThan(2 * Math.max(g!, b!));
  }
  const without = legendEntries('dark', 20, ['tree'], { inView: looking() }).map(({ id }) => id);
  expect(without).not.toContain('info:blooms');
  // And those with new leaves in another.
  const sprouts = [{ name: 'Acacia', color: 0x74ff24 }];
  const young = legendEntries('dark', 20, ['tree'], { inView: { ...looking(), sprouts } }).find(
    ({ id }) => id === 'info:sprouts',
  )!;
  expect(young.label).toBe('New leaves: Acacia (illustrative)');
  // The fluff of open pods is no flower, and has a line of its own.
  const pods = { name: 'Old kapok', color: 0xf6f3e6, fluff: true };
  const both = { ...inView, blooms: [...inView.blooms, pods] };
  const lines = legendEntries('dark', 20, ['tree'], { inView: both });
  const labelOf = (id: string) => lines.find((line) => line.id === id)!.label;
  expect(labelOf('info:blooms')).toBe('In flower: Fire tree, Narra (illustrative)');
  expect(labelOf('info:pods')).toBe('Open pods: Old kapok (illustrative)');
  expect(without).not.toContain('info:sprouts');
});

it('calls a river mapped from bank to bank more than a lake, in one entry with its middle', () => {
  const water = (...present: RenderClass[]) =>
    legendEntries('dark', 19, present).map(({ id, label, classes }) => ({ id, label, classes }));
  const id = 'class:water_river';
  expect(water('water_river')).toEqual([{ id, label: 'River', classes: ['water_river'] }]);
  for (const classes of [['water_area'], ['water_river', 'water_area']] as RenderClass[][])
    expect(water(...classes)).toEqual([{ id, label: 'River, lake or pond', classes }]);
});

it('lists the bed of a river only while some of it is dry', () => {
  const labels = (...present: RenderClass[]) =>
    legendEntries('dark', 17, present).map(({ label }) => label);
  expect(labels('water_area')).not.toContain('River bed');
  expect(labels('water_area', 'river_bed')).toContain('River bed');
});

it('names only the installations in view, and lists a requested shell past their zoom', () => {
  const season = {
    id: 'winter',
    title: 'Winter',
    labels: { installations: 'Trees, Lights and Rides', fireworks: 'Fireworks' },
  };
  const fixtures = {
    streetlights: false,
    trafficSignals: false,
    seasonal: { lanterns: false, bunting: false, installations: true },
  };
  const names = (inView: InView) =>
    legendEntries('dark', 21, [], { season, fixtures, inView }).map((e) => e.label);
  expect(names({ seen: [], installations: ['Lights', 'Rides'] })).toEqual([
    'Lights, Rides (illustrative)',
  ]);
  expect(names(looking())).toEqual([]);
  expect(names(looking('fireworks'))).toEqual(['Fireworks (illustrative)']);
});

it('lists what stands in the street only where it is drawn, but the light of a lamp from afar', () => {
  const fixtures = {
    streetlights: true,
    trafficSignals: true,
    pedestrianSignals: true,
    utilities: true,
    palay: true,
    seasonal: { lanterns: true, bunting: true, installations: false, candles: true },
  };
  const season = {
    id: 'winter',
    title: 'Winter',
    labels: { lanterns: 'Parols', bunting: 'Pennants', candles: 'Candles' },
  };
  const ids = (zoom: number, lights: boolean, inView?: InView) =>
    legendEntries('dark', zoom, [], { fixtures, season, lights, inView }).map((e) => e.id);
  expect(ids(17, false)).toEqual([]);
  expect(ids(17, true)).toEqual(['info:streetlights']);
  // A low tier has only what the map's cells make of it.
  const cells = [
    'info:streetlights',
    'info:traffic-signals',
    'info:palay',
    'info:season-candles',
  ] as const;
  expect(ids(20, false, looking())).toEqual(cells);
  // With drawings a broken lamp has none, though its cell is on screen.
  expect(ids(18, false, looking('details'))).toEqual([...cells.slice(1), 'info:season-lanterns']);
  expect(ids(18, false, looking('details', 'lamps'))).toEqual([...cells, 'info:season-lanterns']);
  expect(ids(18, true, looking('details'))).not.toContain('info:streetlights');
  expect(ids(17, true, looking())).toEqual(['info:streetlights']);
  const hung = 'info:season-bunting';
  const near = [...cells.slice(0, 2), 'info:pedestrian-signals', 'info:utilities', 'info:palay'];
  expect(ids(19, false, looking('details', 'lamps', 'standing'))).toEqual(
    expect.arrayContaining(near) as string[],
  );
  expect(ids(19, false, looking('details', 'standing'))).not.toContain(hung);
  expect(ids(19, false, looking('details', 'standing', 'kerbs'))).toContain(hung);
});

it('lists a statue and an entrance while there is room for them, or a cell shows them', () => {
  const ids = (...seen: Seen[]) =>
    legendEntries('dark', 18, ['monument', 'entrance'], { inView: looking(...seen) }).map(
      (e) => e.id,
    );
  expect(ids('details')).toEqual([]);
  expect(ids('standing')).toEqual(['class:monument', 'class:entrance']);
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

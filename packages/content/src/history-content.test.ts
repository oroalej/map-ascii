import { describe, expect, it } from 'vitest';
import { pointInPolygon } from '@atlas/shared';
import { historyMoments, HistoryScenes, historyTimeline } from '@atlas/shared/schemas';

const file = Object.values(
  import.meta.glob('../cities/naga/history/timeline.json', { eager: true, import: 'default' }),
)[0];
const timeline = historyTimeline(['fil', 'bcl']).parse(file);
const { stops, features, settlements } = timeline;
const { moments } = historyMoments(['fil', 'bcl']).parse(
  Object.values(
    import.meta.glob('../cities/naga/history/moments.json', { eager: true, import: 'default' }),
  )[0],
);

const { scenes, life = {} } = HistoryScenes.parse(
  Object.values(
    import.meta.glob('../cities/naga/history/scenes.json', { eager: true, import: 'default' }),
  )[0],
);

/** The city's camera bounds (docs/cities/naga.md §1). */
const [WEST, SOUTH, EAST, NORTH] = [123.1695, 13.602, 123.3764733, 13.6743613];

type Point = [number, number];
type Polygon = Point[][];
const polygonsOf = (geometry: (typeof features)[number]['geometry']): Polygon[] =>
  geometry.type === 'Polygon'
    ? [geometry.coordinates]
    : geometry.type === 'MultiPolygon'
      ? geometry.coordinates
      : [];
const edges = (polygon: Polygon) =>
  polygon.flatMap((ring) => ring.slice(1).map((end, i) => [ring[i]!, end] as const));
const turn = (a: Point, b: Point, c: Point) =>
  Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
/** Two areas share ground: an edge of one crosses the other, or one lies inside the other. */
function overlap(a: Polygon, b: Polygon): boolean {
  if (pointInPolygon(a[0]![0]!, b) || pointInPolygon(b[0]![0]!, a)) return true;
  const others = edges(b);
  return edges(a).some(([p, q]) =>
    others.some(([r, s]) => turn(p, q, r) * turn(p, q, s) < 0 && turn(r, s, p) * turn(r, s, q) < 0),
  );
}
const shownIn = (record: { start_year: number; end_year?: number | undefined }, year: number) =>
  record.start_year <= year && year < (record.end_year ?? Infinity);
const oldYears = stops.map((stop) => stop.year).filter((year) => year < timeline.map_from);

describe('the Naga year timeline', () => {
  it('runs from 1573 to the present map in year order', () => {
    const years = stops.map((stop) => stop.year);
    expect(years).toEqual([...years].sort((a, b) => a - b));
    expect(years[0]).toBe(1573);
    expect(years).toContain(timeline.map_from);
  });

  it('gives every stop, feature and settlement a source to open', () => {
    const unsourced = [
      ...stops.map((stop) => ({ id: String(stop.year), sources: stop.sources })),
      ...features,
      ...settlements,
    ].filter((record) => !record.sources.some((source) => source.url));
    expect(unsourced.map((record) => record.id)).toEqual([]);
  });

  it('hands every past feature over to the present map', () => {
    const late = [...features, ...settlements].filter(
      (record) =>
        record.start_year < timeline.map_from && (record.end_year ?? Infinity) > timeline.map_from,
    );
    expect(late.map((record) => record.id)).toEqual([]);
  });

  it('says in the note when an old year is estimated or illustrated', () => {
    for (const year of oldYears) {
      const stop = stops.find((s) => s.year === year)!;
      expect(stop.approximate, `${year}`).toBe(true);
      expect(stop.note.en, `${year}`).toMatch(/illustrated|estimates/);
    }
  });

  it.each(oldYears)(
    'keeps the houses of %i off each other, the river, churches and plazas',
    (year) => {
      const areas = settlements.filter((s) => shownIn(s, year));
      expect(areas.length).toBeGreaterThan(0);
      const clashes: string[] = [];
      areas.forEach((area, i) => {
        for (const other of areas.slice(i + 1))
          if (overlap(area.geometry.coordinates, other.geometry.coordinates))
            clashes.push(`${area.id} / ${other.id}`);
        for (const feature of features)
          if (
            shownIn(feature, year) &&
            // The renderer keeps houses off whatever is mapped; later outlines rely on that.
            (year <= 1887 || feature.class.startsWith('water')) &&
            area.houses !== 'today' &&
            polygonsOf(feature.geometry).some((p) => overlap(area.geometry.coordinates, p))
          )
            clashes.push(`${area.id} / ${feature.id}`);
      });
      expect(clashes).toEqual([]);
    },
  );

  it("draws the buildings that a year's note names", () => {
    const named = [
      [/cathedral/i, 'cathedral-'],
      [/palace/, 'episcopal-palace-'],
      [/seminary/, 'seminary-'],
      [/Capitol/, 'provincial-capitol'],
      [/Government House/, 'casa-de-gobierno'],
      [/Santa Isabel|girls' school/, 'colegio-santa-isabel'],
      [/hospital/, 'provincial-hospital'],
      [/tribunal/, 'casa-tribunal'],
      [/theatre/, 'bichara-theatre'],
      [/Peñafrancia (Church|shrine)/, 'penafrancia-church'],
    ] as const;
    const missing = oldYears.flatMap((year) => {
      const note = stops.find((stop) => stop.year === year)!.note.en;
      return named
        .filter(([words]) => words.test(note))
        .filter(
          ([, id]) => !features.some((f) => f.id.startsWith(`history/${id}`) && shownIn(f, year)),
        )
        .map(([, id]) => `${year} ${id}`);
    });
    expect(missing).toEqual([]);
  });

  it('draws more houses at each stop until the war, then what the raids left', () => {
    const houses = oldYears
      .filter((year) => year <= 1945)
      .map((year) =>
        settlements
          .filter((s) => shownIn(s, year))
          .reduce((sum, { houses }) => sum + (houses === 'today' ? 0 : houses), 0),
      );
    const left = houses.pop()!;
    houses.slice(1).forEach((count, i) => expect(count).toBeGreaterThan(houses[i]!));
    expect(left).toBeLessThan(houses.at(-1)! / 2);
  });

  it('speaks for each present-day building or street with one record at a time', () => {
    for (const year of oldYears) {
      const spoken = features.filter((f) => shownIn(f, year)).flatMap((f) => f.replaces ?? []);
      expect(new Set(spoken).size, `${year}`).toBe(spoken.length);
    }
  });

  it('says how wide a street along one of today is, or it would change by class alone', () => {
    const unsaid = features.filter(
      (f) => f.class.startsWith('road_') && f.placement === 'mapped' && !f.width,
    );
    expect(unsaid.map((f) => f.id)).toEqual([]);
  });

  it('stays inside the city region', () => {
    const outside = [...features, ...settlements].filter((record) =>
      (record.geometry.coordinates.flat(Infinity) as number[]).some((value, i) =>
        i % 2 ? value < SOUTH || value > NORTH : value < WEST || value > EAST,
      ),
    );
    expect(outside.map((record) => record.id)).toEqual([]);
  });

  it('shows the old river bend only until the cut, approved in 1834 and paid for by 1840', () => {
    const bend = features.find((f) => f.id === 'history/naga-river-old-bend')!;
    expect(bend.end_year).toBe(1839);
    expect([bend.certainty, bend.placement]).toEqual(['circa', 'approximate']);
    expect(bend.replaces).toEqual(['osm:way/168706218']);
  });
});

describe('the everyday life of the old years', () => {
  /** From when on there was such a thing in the streets, or on the rails. */
  const SINCE: Record<string, number> = {
    'horse-cart': 1800,
    bicycle: 1900,
    car: 1910,
    bus: 1920,
    motorcycle: 1920,
    train: 1920,
    jeepney: 1946,
    tricycle: 1950,
  };

  it('has nothing before its time, and no trains in the year they stood still', () => {
    const wrong = Object.entries(life).flatMap(([year, { acts }]) =>
      acts
        .map((act) => (act.kind === 'drive' ? act.craft : act.kind))
        .filter((what) => +year < (SINCE[what] ?? 0) || (what === 'train' && year === '1945'))
        .map((what) => `${year} ${what}`),
    );
    expect(wrong).toEqual([]);
  });

  it('stays inside the map', () => {
    const outside = Object.entries(life).flatMap(([year, { acts }]) =>
      acts
        .flatMap((act) => ('path' in act && act.path) || ('at' in act && act.at ? [act.at] : []))
        .filter(([lng, lat]) => lng < WEST || lng > EAST || lat < SOUTH || lat > NORTH)
        .map((at) => `${year} ${at.join()}`),
    );
    expect(outside).toEqual([]);
  });
});

describe('the moments the Naga timeline visits', () => {
  it('tells something at every stop of the old town', () => {
    const told = new Set(moments.map((moment) => moment.stop));
    expect(oldYears.filter((year) => !told.has(year))).toEqual([]);
  });

  it('keeps each story short, sourced and inside the map', () => {
    for (const { id, title, text, at, sources } of moments) {
      expect(title.en.length, id).toBeLessThanOrEqual(40);
      expect(text.en.length, id).toBeLessThanOrEqual(400);
      expect(at[0] > WEST && at[0] < EAST && at[1] > SOUTH && at[1] < NORTH, id).toBe(true);
      expect(
        sources.some((source) => source.url),
        id,
      ).toBe(true);
    }
  });

  it('plays a scene for every story one could have seen, and keeps Play at none for long', () => {
    // What a letter says of a whole region, and two new names: there the year's everyday life goes on.
    const unseen = [
      'a-friar-protests',
      'igualdad-street-renamed',
      'naga-again',
      'naga-becomes-a-city',
    ];
    const played = moments.map(({ id }) => id).filter((id) => !unseen.includes(id.slice(7)));
    expect(Object.keys(scenes).sort()).toEqual(played.sort());
    // Play stays 3 s past `still`, the time by which a scene has shown what it is about.
    for (const [id, { still }] of Object.entries(scenes)) expect(still, id).toBeLessThanOrEqual(20);
  });

  it('points the camera at the place a story is about', () => {
    const far = moments.flatMap(({ id, feature, at, zoom }) => {
      const place = features.find((f) => f.id === feature);
      if (!place) return [];
      const points = (
        place.geometry.type === 'Point'
          ? [place.geometry.coordinates]
          : place.geometry.type === 'LineString'
            ? place.geometry.coordinates
            : polygonsOf(place.geometry).flat(2)
      ) as Point[];
      const nearest = Math.min(
        ...points.map(([lng, lat]) => Math.hypot((lng - at[0]) * 0.972, lat - at[1]) * 111_320),
      );
      const inside = polygonsOf(place.geometry).some((polygon) => pointInPolygon(at, polygon));
      // Within 120 m, or near enough to be in a picture as wide as this: 300 px from its middle.
      const near = Math.max(120, (300 * 0.972 * 111_320 * 360) / (512 * 2 ** zoom));
      return inside || nearest < near ? [] : [`${id}: ${Math.round(nearest)} m from ${feature}`];
    });
    expect(far).toEqual([]);
  });
});

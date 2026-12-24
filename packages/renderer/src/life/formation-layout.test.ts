import { expect, it } from 'vitest';
import { localMetricProjection, PROCESSION_GEOMETRY, type StreetRoute } from '@atlas/shared';
import { ProcessionGlyph } from './procession-glyphs';
import { eventActor } from './event-actors';
import { formationLayout } from './formation-layout';
import { formationPlaces } from './formation-places';
import { GroundProcessionScene } from './procession-street';
const street: StreetRoute = {
  id: 'test',
  kind: 'procession',
  title: { en: 'Test' },
  status: 'draft',
  schedule: {
    month: 9,
    weekday: 6,
    nth: 3,
    offset_days: 0,
    start: '12:00',
    duration_min: 10,
    timezone: 'Asia/Manila',
  },
  route: [
    [0, 0],
    [0.05, 0],
  ],
  length_m: 5566,
  segments: [{ id: 'osm:way/1', width_m: 5, clear_m: 5, sidewalk_m: 0 }],
  blocked: [],
  formation: { images: 2, bearers: 40, ranks: 20, columns: 6, marshals: 16 },
};
it('keeps both large image groups clear on a two-column road without dropping actors', () => {
  const route: StreetRoute = {
    ...street,
    segments: [{ ...street.segments[0]!, width_m: 3.5, clear_m: 3.5 }],
    formation: { images: 2, bearers: 64, ranks: 20, columns: 6, marshals: 16 },
  };
  const layout = formationLayout(route),
    scene = new GroundProcessionScene(route);
  expect(layout.columns).toBe(2);
  expect(layout.actors).toHaveLength(266);
  const images = layout.actors.filter((a) => a.glyph === ProcessionGlyph.andas);
  expect(images).toHaveLength(2);
  for (const image of images)
    for (const actor of layout.actors) {
      if (actor === image) continue;
      const size =
        actor.glyph === ProcessionGlyph.andas
          ? PROCESSION_GEOMETRY.andas
          : PROCESSION_GEOMETRY.person;
      expect(Math.abs(actor.back - image.back)).toBeGreaterThan(
        (size.length + PROCESSION_GEOMETRY.andas.length) / 2,
      );
    }
  for (const progress of [0.3, 0.5, 0.7]) expect(scene.agents(progress, 0)).toHaveLength(266);
  const ids = (p: number) => scene.agents(p, 0).map(eventActor);
  expect(new Set(ids(0.3)).size).toBe(266);
  expect(ids(0.3).every(Boolean)).toBe(true);
  expect(ids(0.3)).toEqual(ids(0.7));
});
it('keeps all members clear before a wide-to-constrained transition and through a bend', () => {
  const f = localMetricProjection([0, 0]),
    q = (x: number, y: number) => f.from([x, y]);
  const box = (w: number, s: number, e: number, n: number) => [
    q(w, s),
    q(e, s),
    q(e, n),
    q(w, n),
    q(w, s),
  ];
  const route: StreetRoute = {
    ...street,
    route: [q(-2000, 0), q(0, 0), q(0, 2000)],
    length_m: 4000,
    segments: [
      { id: 'osm:way/1', width_m: 8, clear_m: 8, sidewalk_m: 0 },
      { id: 'osm:way/2', width_m: 8, clear_m: 4.5, sidewalk_m: 0 },
    ],
    blocked: [box(2.5, 50, 10, 1200)],
  };
  const layout = formationLayout(route),
    scene = new GroundProcessionScene(route);
  expect(layout.columns).toBe(4);
  expect(layout.actors).toHaveLength(218);
  for (const head of [1950, 1990, 2000, 2010, 2050]) {
    let lo = 0,
      hi = 1;
    for (let i = 0; i < 32; i++) {
      const p = (lo + hi) / 2;
      if (layout.head(p) < head) lo = p;
      else hi = p;
    }
    expect(scene.agents((lo + hi) / 2, 0)).toHaveLength(218);
  }
});
it('keeps every physical member when narrowing and times the complete stream', () => {
  const layout = formationLayout(street),
    scene = new GroundProcessionScene(street);
  expect(layout.actors).toHaveLength(218);
  expect(layout.columns).toBe(4);
  expect(Math.max(...layout.actors.map((a) => Math.abs(a.off)))).toBeLessThan(2);
  expect(scene.agents(0.5, 0)).toHaveLength(218);
  expect(scene.agents(0, 0)).toHaveLength(0);
  expect(scene.agents(1, 0)).toHaveLength(0);
  expect(layout.head(1) - layout.tail).toBeCloseTo(street.length_m);
});
it('puts officers, a band and two platoons into each of 72 contingents, and simulates six of the bands', () => {
  const event: StreetRoute = {
    ...street,
    kind: 'parade',
    formation: {
      contingents: 72,
      ranks: 8,
      columns: 6,
      bands: 6,
      band: 24,
      color_guard: 8,
      vehicles: [],
    },
  };
  const layout = formationLayout(event);
  expect(layout.actors).toHaveLength(152);
  expect(layout.contingents).toHaveLength(72);
  expect(layout.bands.filter(({ simulated }) => simulated)).toHaveLength(6);
  expect(layout.blocks.every((b) => b.count === 24 && b.columns === 4 && b.length === 12)).toBe(
    true,
  );
  layout.contingents.forEach(({ back, length }, index) => {
    const [men, women, ...more] = layout.blocks.filter((block) => block.contingent === index);
    expect([men!.women, women!.women, more.length]).toEqual([false, true, 0]);
    const band = layout.bands[index]!;
    // From its officers to its last rank, one after the other.
    const order = [back, band.back, band.back + band.length, men!.back, men!.back + men!.length, women!.back]; // prettier-ignore
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(band.back).toBeGreaterThan(back);
    expect(women!.back + women!.length).toBe(back + length);
  });
  for (let i = 1; i < layout.blocks.length; i++)
    expect(layout.blocks[i]!.back).toBeGreaterThan(
      layout.blocks[i - 1]!.back + layout.blocks[i - 1]!.length,
    );
  expect(layout.tail).toBeGreaterThan(layout.blocks.at(-1)!.back + layout.blocks.at(-1)!.length);
});

it('places those who are drawn but not simulated along the formation, for sound', () => {
  const devotees = formationPlaces(street, 0.5);
  expect(devotees.length).toBeGreaterThan(1);
  expect(devotees[0]!.lng).toBeGreaterThan(devotees.at(-1)!.lng);
  const parade: StreetRoute = {
    ...street,
    kind: 'parade',
    formation: {
      columns: 6,
      bands: 2,
      contingents: 6,
      ranks: 20,
      band: 20,
      color_guard: 6,
      vehicles: [],
    },
  };
  const marchers = formationPlaces(parade, 0.5);
  expect(marchers.reduce((sum, { people }) => sum + people, 0)).toBeCloseTo(6 * 20 * 6);
  // Nobody is on the route before it starts.
  expect(formationPlaces(parade, 0)).toEqual([]);
});

import type { FluvialRoute, MassRoute, ProcessionRoute, StreetRoute } from '@atlas/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import type { VisibleAgent } from '../life/simulate';
import { ProcessionGlyph } from '../life/procession-glyphs';
import { throng } from '../life/throng';
import { On } from '../scenes/stage';
import { drawn, frameOf, place, viewOf } from './stage.test-utils';
import { street } from './street';
import { altarOf } from './street/mass';
import { imagesOf, wayOf } from './street/way';
import type { FestiveEvent, FestiveFrame, LngLat } from './types';
import { DRY } from './weather';

type Ring = [number, number][];
const at = (east: number, south: number) => [...place(east, south)] as [number, number];
const box = (w: number, n: number, e: number, s: number): Ring => [at(w, n), at(e, n), at(e, s), at(w, s), at(w, n)]; // prettier-ignore
const common = {
  id: 'way',
  title: { en: 'Way' },
  status: 'draft' as const,
  schedule: { ...{ month: 9, weekday: 6, nth: 3, offset_days: 0, start: '12:00' }, duration_min: 10, timezone: 'Asia/Manila' }, // prettier-ignore
};
/** East along a street 10 m broad with 3 m beside it, to a church at the end of it. */
const procession: StreetRoute = {
  ...common,
  ...{ kind: 'procession', route: [at(0, 50), at(400, 50)], length_m: 400 },
  segments: [{ id: 'osm:way/1', width_m: 10, clear_m: 10, sidewalk_m: 0, verge_m: { left: 3, right: 3 } }], // prettier-ignore
  blocked: [],
  formation: { columns: 6, images: 2, bearers: 40, ranks: 20, marshals: 16 },
} as unknown as StreetRoute;
/** Before a church in the north, on a square 60 m deep. */
const mass = {
  ...common,
  ...{ id: 'mass', kind: 'mass' },
  site: {
    ...{ id: 'osm:way/2', location: at(50, 5), anchor: at(50, 60), radius_m: 90 },
    ...{ grounds: [box(5, 20, 95, 95)], blocked: [], approaches: [], roads: [] },
  },
} as unknown as MassRoute;
/** The same, of a city whose pack puts an altar outside. */
const outside = { ...mass, site: { ...mass.site, altar: { at: at(50, 24), radius_m: 6, images: 1 } } } as unknown as MassRoute; // prettier-ignore
const river = {
  ...common,
  ...{ id: 'river', kind: 'fluvial', route: [at(0, 50), at(100, 50)], length_m: 100 },
  crowd_ground: { grounds: [box(0, 60, 100, 70)], blocked: [], water: [box(0, 40, 100, 65)], bridges: [] }, // prettier-ignore
} as unknown as FluvialRoute;

/** The whole of a crowd's ground is worked out while the simulation lays it out. */
const prepare = (route: ProcessionRoute) => {
  const cell = 2 / 111_320;
  const placement = {
    grid: { originCol: 0, originRow: 0, shiftX: 0, shiftY: 0 },
    toCell: (lng: number, lat: number) => [lng / cell, -lat / cell],
    fromCell: (col: number, row: number) => [col * cell, -row * cell],
    tileMatrix: () => [],
  };
  throng(route, 0.5, placement as never, 200, 50, 18, 1, undefined, Infinity);
};
beforeAll(() => [procession, mass, outside, river].forEach(prepare));

/** How far the procession has got once its last image is so far along the street, m. */
const until = (along: number) => {
  for (let progress = 0; progress < 1; progress += 0.001)
    if ((imagesOf(procession, progress).at(-1)?.s ?? 0) >= along) return progress;
  throw new Error(`no image gets as far as ${along} m`);
};
const event = (route: ProcessionRoute, progress: number): FestiveEvent => ({ route, progress, replay: false }); // prettier-ignore
/** The share of a piece of the picture that has a character on it. */
const filled = (lines: readonly string[], [col0, row0, col1, row1]: readonly number[]) => {
  const part = lines.slice(row0, row1).map((line) => line.slice(col0, col1));
  const all = part.join('');
  return all.replaceAll(' ', '').length / all.length;
};

describe('the streets on the day of a procession', () => {
  const now = () => frameOf({ time: 20, event: event(procession, until(60)) });

  it('are packed from house to house, and nobody stands anywhere else', () => {
    const { lines, stage } = drawn(street(), now());
    // The street and what is beside it: from 42 to 58 m, two to a row.
    expect(filled(lines, [0, 22, 100, 28])).toBeGreaterThan(0.85);
    expect(filled(lines, [0, 0, 100, 18])).toBeLessThan(0.02);
    expect(filled(lines, [0, 32, 100, 50])).toBeLessThan(0.02);
    // On the ground alone, so never on a roof or on water, which the map draws over them.
    const rules = new Set(stage.rules.filter((_, i) => stage.marks[i * 4 + 3]));
    expect([...rules].filter((rule) => !(rule & (On.land | On.lit)))).toEqual([]);
  });

  it('are there from where on the crowd takes clicks', () => {
    const { event } = now();
    expect([14.9, 15].map((zoom) => street().on(frameOf({ zoom, event })))).toEqual([false, true]);
  });

  it('never stand still, nor as a grid', () => {
    const part = street();
    const first = drawn(part, now());
    const later = drawn(part, { ...now(), time: 21.5 });
    expect(later.lines).not.toEqual(first.lines);
    const rows = first.lines.slice(22, 28);
    expect(new Set(rows).size).toBe(rows.length);
  });

  it('show the image itself, and not the marks the simulation has for it', () => {
    const part = street();
    const { lines } = drawn(part, now());
    const [x, y] = [60, 25];
    expect(lines.slice(y - 3, y + 3).map((line) => line.slice(x - 8, x + 8)).join('')).toContain('@'); // prettier-ignore
    const [andas, sampler, player] = [{ kind: 'person', glyph: ProcessionGlyph.andas }, { kind: 'person' }, { kind: 'person', glyph: ProcessionGlyph.drum }]; // prettier-ignore
    expect([andas, sampler, player].map((one) => part.draws!(one as VisibleAgent, now()))).toEqual([true, true, false]); // prettier-ignore
  });

  it('are full of groups in one shirt each, in yellow, white and orange', () => {
    const { stage } = drawn(street(), now());
    const hues = { yellow: 0, white: 0, orange: 0, red: 0 };
    for (let i = 0; i < stage.marks.length; i += 4) {
      const [red, green, blue, glyph] = stage.marks.subarray(i, i + 4) as unknown as [number, number, number, number]; // prettier-ignore
      if (!glyph || red < 150) continue;
      if (blue > green * 0.85) hues.white++;
      else if (green > red * 0.72) hues.yellow++;
      else if (green > red * 0.45) hues.orange++;
      else hues.red++;
    }
    expect(Math.min(hues.yellow, hues.white, hues.orange)).toBeGreaterThan(20);
    expect(hues.red).toBeLessThan(20);
  });

  it('answer a click on the image, on the crowd and on a roof beside them', () => {
    const part = street();
    const frame = now();
    drawn(part, frame);
    const image = imagesOf(procession, frame.event!.progress).at(-1)!.at;
    const roof = { ground: 'building' as const };
    expect(part.tap!({ at: image, crowd: true }, frame)).toBe('street-viva');
    expect(part.tap!({ at: place(20, 50), crowd: true }, frame)).toBe('street-wave');
    expect(part.tap!({ at: place(30, 70), ...roof }, frame)).toBe('street-petals');
    expect(part.tap!({ at: place(30, 95), ...roof }, frame)).toBeUndefined();
    expect(part.tap!({ at: place(30, 70), ground: 'grass' }, frame)).toBeUndefined();
    // Handkerchiefs run outward from where it was.
    const white = (time: number) =>
      drawn(part, { ...frame, time: frame.time + time }).lines.slice(22, 28).map((line) => line.slice(12, 28)).join('').replace(/[^%&*"]/g, '').length; // prettier-ignore
    expect(white(1)).toBeGreaterThan(25);
  });

  it('are heard as the handkerchiefs go up round the last image', () => {
    const progress = until(60);
    const near = (time: number) =>
      drawn(street(), frameOf({ time, event: event(procession, progress) })).lines.slice(20, 30).map((line) => line.slice(44, 76)).join('').replace(/[^%&*"]/g, '').length; // prettier-ignore
    const age = (time: number) =>
      street().sounds!(frameOf({ time, event: event(procession, progress) })).find(({ of }) => of === 'street-kerchiefs')!.age!; // prettier-ignore
    const starts = Array.from({ length: 90 }, (_, i) => 20 + i / 10).find((time) => age(time) < 0.1)!; // prettier-ignore
    const counts = Array.from({ length: 9 }, (_, late) => near(starts + 0.8 + late));
    expect(counts.indexOf(Math.max(...counts)), counts.join()).toBeLessThan(3);
  });

  it('are heard: the band behind the image, and the bells once the church is near', () => {
    const heard = (along: number) =>
      street().sounds!(frameOf({ event: event(procession, until(along)) })).map(({ of }) => of);
    expect(heard(40)).toEqual(['street-hymn', 'street-kerchiefs']);
    expect(heard(300)).toEqual(['street-hymn', 'street-kerchiefs', 'street-peal']);
  });

  it('tell the legend of what is on the screen, and of nothing once it is over', () => {
    const part = street();
    drawn(part, now());
    expect(part.seen!(now())).toEqual(expect.arrayContaining(['street-crowd', 'street-image']));
    drawn(part, frameOf({ time: 20, event: event(procession, until(300)) }));
    expect(part.seen!(now())).not.toContain('street-image');
    expect(part.on(frameOf())).toBe(false);
    part.clear!();
    expect(part.seen!(now())).toEqual([]);
  });
});

describe('a way', () => {
  it('knows what is nearest on it, and on which side', () => {
    const way = wayOf(procession);
    const { s, off } = way.nearest(place(120, 58));
    expect(s).toBeCloseTo(120, 0);
    expect(off).toBeCloseTo(8, 0);
    expect(way.nearest(place(120, 42)).off).toBeCloseTo(-8, 0);
    expect(way.after(s, off).at[1]).toBeCloseTo(place(120, 58)[1], 6);
  });
});

describe('an open-air Mass', () => {
  const frame = (progress: number, night = 1) => frameOf({ time: 20, night, event: event(mass, progress) }); // prettier-ignore
  const heard = (progress: number) => street().sounds!(frame(progress)).map(({ of }) => of);
  expect([0.3, 0.485, 0.495, 0.505, 0.525, 0.56].map((at) => heard(at).includes('street-altar'))).toEqual([false, true, false, true, true, false]); // prettier-ignore

  it('has an altar outside only where the pack does', () => {
    const part = street();
    const front = (route: MassRoute) =>
      drawn(part, { ...frame(0.4), event: event(route, 0.4) })
        .lines.slice(10, 14)
        .join('');
    expect(front(mass)).not.toContain('===');
    expect(part.seen!(frame(0.4))).not.toContain('street-altar');
    expect(front(outside)).toContain('===');
    expect(part.seen!(frame(0.4))).toContain('street-altar');
  });

  it('has its front at the doors of the church, and aisles to it', () => {
    const [lng, lat] = altarOf(mass).at;
    const south = -lat * 111_320;
    expect(lng * 111_320).toBeCloseTo(50, 0);
    expect(south).toBeGreaterThan(20);
    expect(south).toBeLessThan(28);
    const { lines } = drawn(street(), frame(0.4));
    expect(filled(lines, [10, 22, 90, 46])).toBeGreaterThan(0.7);
    expect(filled(lines, [10, 22, 90, 46])).toBeLessThan(0.97);
    expect(filled(lines, [0, 0, 100, 9])).toBe(0);
  });

  it('is lit by candles after dark alone, and by more of them after a click', () => {
    const part = street();
    const flames = (night: number, time = 20) =>
      drawn(part, { ...frame(0.4, night), time }).lines.slice(20, 46).join('').replace(/[^*']/g, '').length; // prettier-ignore
    const [noon, evening] = [flames(0), flames(1)];
    expect(evening).toBeGreaterThan(noon + 100);
    const click: LngLat = place(30, 70);
    expect(part.tap!({ at: click, crowd: true }, frame(0.4))).toBe('street-candles');
    expect(flames(1, 26)).toBeGreaterThan(evening * 1.25);
    expect(part.tap!({ at: click, crowd: true }, frame(0.4, 0))).toBe('street-wave');
  });

  it('empties from the outside in at the end', () => {
    const rows = (progress: number) => filled(drawn(street(), frame(progress, 0)).lines, [0, 10, 100, 48]); // prettier-ignore
    expect(rows(0.95)).toBeLessThan(rows(0.4) / 2);
    // Not all at once: most of them are there yet when the first are gone.
    expect(rows(0.78)).toBeGreaterThan(rows(0.4) / 2);
    expect(rows(0.85)).toBeGreaterThan(rows(0.95));
    expect(rows(0.85)).toBeLessThan(rows(0.78));
  });

  it('shows those who walk home, whom the crowd has no more', () => {
    const part = street();
    const [near, far] = [at(50, 30), at(50, 90)].map(([lng, lat]) => ({ kind: 'person', lng, lat }) as VisibleAgent); // prettier-ignore
    const drawnBy = (progress: number) => [near!, far!].map((one) => part.draws!(one, frame(progress))); // prettier-ignore
    expect(drawnBy(0.6)).toEqual([true, true]);
    expect(drawnBy(0.85)).toEqual([true, false]);
  });
});

it('keeps those on the banks of a river out of the water', () => {
  const frame = frameOf({ event: event(river, 0.5) });
  const { lines } = drawn(street(), frame, viewOf());
  expect(filled(lines, [2, 33, 98, 35])).toBeGreaterThan(0.75);
  expect(filled(lines, [0, 0, 100, 32])).toBe(0);
});

it('sets the images down at their church, where they wait for the Mass', () => {
  const images = imagesOf(procession, 1);
  expect(images).toHaveLength(2);
  for (const { at, past } of images) {
    expect(at[0]).toBeCloseTo(place(400, 50)[0], 6);
    expect(past).toBeGreaterThan(0);
  }
  expect(Math.abs(images[0]!.at[1] - images[1]!.at[1]) * 111_320).toBeCloseTo(9, 0);
});

it('has those who are clicked call out, and somebody of the crowd now and then', () => {
  const part = street();
  const crowd = { cells: [{ agent: { lng: 0.0005, lat: -0.0004 } }], cap: 1 } as unknown as FestiveFrame['crowd']; // prettier-ignore
  const frame = (time: number, over = {}) => frameOf({ time, crowd, event: event(procession, until(60)), ...over }); // prettier-ignore
  const said = (time: number) => part.bubbles!(frame(time));
  // By themselves, for a few seconds of every eight.
  expect(said(8.1)).toEqual([{ id: 'street-by-1', at: [0.0005, -0.0004], topic: 'procession', turn: 1, own: true }]); // prettier-ignore
  expect(said(12)).toEqual([]);
  part.tap!({ at: imagesOf(procession, until(60)).at(-1)!.at, crowd: true }, frame(12));
  expect(said(12.1)).toMatchObject([{ topic: 'procession' }]);
  expect(said(13.6)).toHaveLength(3);
  expect(said(15.9)).toHaveLength(2);
  // Nobody whose words would cover the image itself.
  const [lng, lat] = imagesOf(procession, until(60)).at(-1)!.at;
  const before = { cells: [{ agent: { lng, lat: lat - 0.00005 } }], cap: 1 };
  expect(part.bubbles!(frame(24.1, { crowd: before }))).toEqual([]);
  part.clear!();
  part.tap!({ at: place(30, 70), crowd: true }, frame(20, { night: 1, event: event(mass, 0.4) }));
  expect(part.bubbles!(frame(20.1, { event: event(mass, 0.4) }))).toMatchObject([{ mood: 'candle' }]); // prettier-ignore
});

describe('in the rain', () => {
  const rain = { rain: 0.6, wet: 1, storm: false, cover: 1, gale: 0 };
  const storm = { rain: 1, wet: 1, storm: true, cover: 1, gale: 1 };
  /** Whole umbrellas, as they are from here. */
  const rounds = (lines: readonly string[]) => lines.join('\n').split('(@)').length - 1;
  const service = (weather = DRY, route = mass, night = 0) =>
    drawn(street(), frameOf({ time: 20, night, weather, event: event(route, 0.4) }));

  it('a Mass is a sea of umbrellas, and opens them one by one', () => {
    const [dry, begins, wet, blows] = [DRY, { ...rain, cover: 0.3 }, rain, storm].map((now) => rounds(service(now).lines)); // prettier-ignore
    expect(dry).toBe(0);
    expect(begins).toBeGreaterThan(20);
    expect(wet).toBeGreaterThan(begins! * 2);
    expect(blows).toBeLessThan(wet!);
    expect(blows).toBeGreaterThan(begins!);
  });

  it('those at the back come closer, and candles burn on under umbrellas', () => {
    const tight = { ...mass, site: { ...mass.site, radius_m: 80 } } as MassRoute;
    prepare(tight);
    const far = (weather = DRY) => filled(service(weather, tight).lines, [0, 36, 100, 48]);
    expect(far(rain)).toBeLessThan(far() * 0.8);
    /** Umbrellas with a warm light under them. */
    const warm = ({ stage: { marks } }: ReturnType<typeof service>) => {
      let some = 0;
      for (let i = 0; i < marks.length; i += 4) some += +(marks[i]! > 200 && marks[i + 2]! < 130);
      return some;
    };
    expect(warm(service(storm, mass, 1))).toBeGreaterThan(30);
  });

  it('the altar gets canvas over it, for the legend too', () => {
    const part = street();
    const frame = (weather = DRY) => frameOf({ time: 20, weather, event: event(outside, 0.4) });
    drawn(part, frame());
    expect(part.seen!(frame())).not.toContain('tents');
    drawn(part, frame(rain));
    expect(part.seen!(frame(rain))).toEqual(expect.arrayContaining(['tents', 'umbrellas']));
  });

  it('nobody opens an umbrella beside the image, which has clear plastic over it', () => {
    const progress = until(60);
    const of = (weather = DRY) => drawn(street(), frameOf({ time: 20, weather, event: event(procession, progress) })); // prettier-ignore
    const [dry, wet] = [of(), of(rain)].map(({ lines }) => lines.slice(22, 28).map((line) => line.slice(55, 66))); // prettier-ignore
    expect(rounds(wet!)).toBe(0);
    expect(wet!.join('').split('=').length).toBeGreaterThan(dry!.join('').split('=').length + 3);
    expect(rounds(of(rain).lines)).toBeGreaterThan(8);
  });

  it('the band plays on, but softer', () => {
    const level = (weather = DRY) =>
      street().sounds!(frameOf({ weather, event: event(procession, until(60)) })).filter(({ of }) => of !== 'street-peal').map(({ level = 1 }) => level); // prettier-ignore
    const [dry, wet, gale] = [level(), level(rain), level(storm)];
    dry.forEach((loud, i) => expect(wet[i]).toBeLessThan(loud));
    expect(gale[0]).toBeLessThan(wet[0]!);
  });
});

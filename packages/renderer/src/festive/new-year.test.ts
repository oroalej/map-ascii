import { describe, expect, it } from 'vitest';
import type { LifeGeometry } from '../life/geometry';
import type { LifeTile, VisibleAgent } from '../life/simulate';
import type { FeatureInfo } from '../raster/geometry';
import { Stage } from '../scenes/stage';
import { newYear } from './new-year';
import { Festive } from '../festive';
import type { StreetFixture } from '../life/fixtures';
import { christmas } from './christmas';
import { doingsOf } from './new-year/clock';
import { isLit } from './new-year/bursts';
import { groundOf, placeOf } from './new-year/ground';
import { sitesOf } from './new-year/sites';
import { Sky } from './new-year/sky';
import { tellBubbles } from './bubbles';
import { Flashes } from './flashes.test-utils';
import { drawn, frameOf, place, seasonOf, viewOf } from './stage.test-utils';
import type { FestiveClick } from './types';
import { DRY } from './weather';

const season = seasonOf('new-year', {
  fireworks: { label: 'Fireworks', variants: ['peony', 'ring'] },
  revels: {
    label: 'Eve',
    eve: { month: 12, day: 31 },
    hours: [[0, 1], [1, 0.4], [2, 0], [18, 0], [20, 0.2], [23.9, 1]], // prettier-ignore
    gathers: [{ at: place(60, 98), radius_m: 12 }],
  },
});

/** A tile of 611 m a side at zero degrees: a street from west to east, and houses north of it. */
const UNIT = 4096 / 611.5;
const ring = (left: number, top: number, right: number, bottom: number) => [
  [[left, top], [right, top], [right, bottom], [left, bottom], [left, top]].map(([x, y]) => ({ x: x! * UNIT, y: y! * UNIT })), // prettier-ignore
];
const tile: LifeTile = {
  key: '16/32768/32768',
  tile: { z: 16, x: 32768, y: 32768 },
  life: {
    ...{ coords: Float32Array.from([0, 50, 200, 50].map((at) => at * UNIT)), starts: [0, 2] },
    ...{ kinds: [2], widths: [6], places: Float32Array.of(80 * UNIT, 20 * UNIT, 0, 5, 1) },
    areas: [
      { kind: 'carriageway', rings: ring(0, 47, 200, 53) },
      ...[0, 40, 80, 120, 160].map((x) => ({ kind: 'blocked', rings: ring(x, 25, x + 30, 37) })),
      { kind: 'blocked', rings: ring(0, 56, 200, 70), water: true },
    ],
  } as unknown as LifeGeometry,
};
const at = (hours: number, minutes = 0, over: object = {}) => {
  const eve = hours >= 12;
  return frameOf({
    ...{ season, tiles: [tile], night: hours > 18 || hours < 5 ? 1 : 0, time: 40 },
    ...{ minutes: hours * 60 + minutes, month: eve ? 12 : 1, day: eve ? 31 : 1 },
    ...over,
  });
};
const click = (east: number, south: number, over: Partial<FestiveClick> = {}): FestiveClick => ({
  at: place(east, south),
  ...over,
});
const view = viewOf(140, 70, 1, 1.65);

describe("new year's eve", () => {
  it('goes by the clock of that night', () => {
    expect(doingsOf(at(20))!.sky).toBeCloseTo(0.2);
    expect(doingsOf(at(0, 5))!.sky).toBeGreaterThan(0.9);
    expect(doingsOf(at(0, 0))!.midnight).toBe(0);
    expect(doingsOf(at(23, 59.5))!.midnight).toBeCloseTo(-30);
    const morning = doingsOf(at(7, 30))!;
    expect(morning).toMatchObject({ sky: 0, crowd: 0 });
    expect(morning.scraps).toBeGreaterThan(0.9);
    expect(morning.swept).toBeGreaterThan(0.1);
    expect(doingsOf(at(12, 0, { day: 30 }))).toBeUndefined();
    expect(doingsOf(at(0, 5, { day: 2 }))).toBeUndefined();
    // Whoever only looks at the season always finds it at its best.
    expect(doingsOf(frameOf({ season, night: 1, preview: true, day: 4 }))!.sky).toBe(1);
    expect(newYear().on(frameOf({ season: seasonOf('christmas') }))).toBe(false);
  });

  it('keeps families beside the street, on open ground near a house', () => {
    const sites = sitesOf(tile, Infinity);
    expect(sites.length).toBeGreaterThan(3);
    // Water is south of the street, so all of them are north of it, between it and the houses.
    const [[, walls], [, kerb]] = [placeOf(place(0, 37)), placeOf(place(0, 47))];
    for (const { y } of sites) {
      expect(y).toBeGreaterThan(walls);
      expect(y).toBeLessThan(kerb);
    }
  });

  it('fills the sky and the streets at midnight, and leaves red paper behind', () => {
    const still = drawn(newYear(), at(15), view).count('*');
    const early = drawn(newYear(), at(20), view).count('*+');
    const midnight = drawn(newYear(), at(0, 1), view);
    expect(still).toBe(0);
    expect(midnight.count('*+')).toBeGreaterThan(40);
    expect(midnight.count('*+')).toBeGreaterThan(early);
    // The crowd: heads, and arms that are up.
    expect(midnight.count('@')).toBeGreaterThan(40);
    expect(midnight.count('\\')).toBeGreaterThan(5);
    expect(Math.max(...midnight.stage.light.filter((_, i) => i % 4 === 0))).toBeGreaterThan(60);
    const morning = drawn(newYear(), at(6), view);
    expect(morning.count('+')).toBeLessThan(10);
    expect(morning.count(',\'"%~;')).toBeGreaterThan(30);
  });

  it('has some fireworks up at midnight and fewer later, each of them whole and in a state of its own', () => {
    // From far up, and from among the people.
    for (const [wide, zoom, midnight, least, most] of [
      [6.5, 16, 60, 4, 6],
      [6.5, 16, 900, 2, 3],
      [1, 19, 60, 1, 1],
    ] as const) {
      const [sky, stage] = [new Sky(), { wide, cols: 200, rows: 100 }];
      const [east, south] = place(200 * wide, 100 * 1.65 * wide);
      const bounds = [0, south, east, 0] as const;
      const counts: number[] = [];
      for (let time = 40; time < 70; time += 0.25) {
        const frame = at(0, 1, { time, zoom, bounds });
        const { meters } = groundOf(frame);
        const up = sky.shots(frame, { sky: 1, midnight }, groundOf(frame), stage).filter((shot) => isLit(shot) && !shot.hidden); // prettier-ignore
        counts.push(up.length);
        for (const [i, one] of up.entries())
          for (const other of up.slice(i + 1)) {
            expect(Math.hypot(one.x - other.x, one.y - other.y) * meters).toBeGreaterThan(one.radius + other.radius); // prettier-ignore
            expect(Math.abs(one.age - other.age)).toBeGreaterThan(0.5);
          }
      }
      expect(Math.max(...counts)).toBeLessThanOrEqual(most);
      expect(counts.sort((a, b) => a - b)[60]).toBeGreaterThanOrEqual(least);
    }
  });

  const storm = { rain: 1, wet: 1, storm: true, cover: 1, gale: 1 };
  const gale = { from: 45, dir: [-0.7, 0.7], strength: 1.6 } as const;
  /** So many s each side of midnight, with what a visitor lights in between; `ground`: only the light on it. */
  const watch = (zoom: number, wide: number, each: number, over: object = {}, first = 60) => {
    const [cols, rows] = [110, 64];
    const [east, south] = place(cols * wide, rows * wide * 1.65);
    const bounds = [0, south, east, 0] as const;
    const [part, stage] = [newYear(), new Stage()];
    const [flashes, light] = [new Flashes(cols * rows), new Flashes(cols * rows, false)];
    let lit = 0;
    for (let n = 0; n < 2 * each * 12; n++) {
      const [time, since] = [n / 12, n / 12 - each];
      const frame = at(since < 0 ? 23 : 0, since < 0 ? 60 + since / 60 : since / 60, { time, zoom, bounds, ...over }); // prettier-ignore
      if (n % 12 === 0 && n >= first && lit < 4) part.tap!(click(24 + 13 * lit++, 78), frame);
      stage.open(viewOf(cols, rows, wide, 1.65 * wide), time, 1);
      part.draw(stage, frame);
      flashes.look(stage, time);
      if (first < 60) light.look(stage, time);
    }
    return { flashes, light };
  };

  it.each([
    [16, 6.5],
    [17, 3.5],
    [18, 1.86],
    [19, 1],
  ])('lights up no place more than twice a second at z%s', (zoom, wide) => {
    const { flashes } = watch(zoom, wide, 30);
    expect(flashes.rises).toBeGreaterThan(500);
    expect(flashes.found).toEqual([]);
  });

  // The storm has lightning of its own, so its few rockets hardly light the ground (flashes.test-utils.ts).
  it.each([
    [17, 3.5],
    [19, 1],
  ])(
    'flashes no more in a storm, and leaves the light on the ground to the lightning, at z%s',
    (zoom, wide) => {
      const { flashes, light } = watch(zoom, wide, 20, { weather: storm, wind: gale }, 24);
      expect(flashes.rises).toBeGreaterThan(20);
      expect(flashes.found).toEqual([]);
      // Dry, it is ten times that.
      expect(light.rises).toBeLessThan(2500);
    },
  );

  it('goes on in the rain with umbrellas, tarps and noise, and hardly any light', () => {
    const rain = { ...storm, storm: false, gale: 0 };
    const look = (hours: number, weather: object, minutes = 0.4) => {
      const [part, frame] = [newYear(), at(hours, minutes, weather)];
      const picture = drawn(part, frame, view);
      return {
        ...picture,
        seen: part.seen!(frame),
        sounds: part.sounds!(frame).map(({ of }) => of),
      };
    };
    const [dry, wet, blown] = [{}, { weather: rain }, { weather: storm, wind: gale }].map((weather) => look(0, weather)); // prettier-ignore
    // Umbrellas are round: a row that opens, and one that closes.
    const umbrellas = ({ lines }: { lines: string[] }) =>
      lines.join().match(/\/(##|@@)\\/g)?.length ?? 0;
    expect(umbrellas(dry!)).toBe(0);
    expect(umbrellas(wet!)).toBeGreaterThan(8);
    expect(umbrellas(blown!)).toBeGreaterThan(5);
    expect(dry!.seen).not.toContain('umbrellas');
    expect(blown!.seen).toContain('umbrellas');
    // Midnight is still counted in, cheered and rung.
    expect(blown!.sounds).toEqual(expect.arrayContaining(['new-year-bell', 'new-year-booms']));
    const [clear, soaked] = [{}, { weather: storm }].map((weather) => doingsOf(at(0, 5, weather))!);
    expect(clear!.sky).toBeGreaterThan(0.9);
    expect(soaked!.sky).toBe(0);
    expect(doingsOf(at(0, 5, wet && { weather: rain }))!.sky).toBeCloseTo(clear!.sky * 0.38);

    // Stalls have canvas over them, and nobody sweeps wet paper.
    expect(look(15, { weather: rain }).seen).toEqual(expect.arrayContaining(['new-year-stalls', 'tents'])); // prettier-ignore
    const [swept, left] = [{}, { weather: rain }].map((weather) => look(7, weather, 30));
    expect(swept!.seen).toContain('new-year-sweepers');
    expect(left!.seen).not.toContain('new-year-sweepers');
    expect(left!.count('%#;')).toBeGreaterThan(swept!.count('%#;'));
  });

  it('puts some of what is lit out in the rain, and still sends up a rocket for whoever clicks', () => {
    const wet = { weather: storm, wind: gale };
    const [part, frame] = [newYear(), at(21, 0, wet)];
    drawn(part, frame, view);
    const lit = Array.from({ length: 24 }, (_, i) => part.tap!(click(20 + 3 * i, 78), at(21, 0, { ...wet, time: 40 + i / 100 }))); // prettier-ignore
    expect(new Set(lit).size).toBe(4);
    // Of the last three rockets some open and some only puff, which they are sorry about.
    const told = (time: number) => {
      const later = at(21, 0, { ...wet, time });
      const picture = drawn(part, later, view);
      const moods = part.bubbles!(later).flatMap((bubble) =>
        'mood' in bubble ? [bubble.mood] : [],
      );
      const fizz = part.sounds!(later).filter(({ of }) => of === 'new-year-fizz').length;
      return { picture, moods, fizz };
    };
    const [early, late] = [told(42), told(50)];
    expect(early.moods).toEqual(expect.arrayContaining(['fireworks', 'sorry']));
    expect(late.fizz).toBeLessThan(early.fizz);
  });

  it('leaves what is burnt out as it is when the rain begins', () => {
    const heard = (weather: typeof storm, from = weather) => {
      const part = newYear();
      drawn(part, at(21, 0), view);
      for (let i = 0; i < 24; i++) part.tap!(click(20 + 3 * i, 78), at(21, 0, { time: 40 + i / 100, weather: from })); // prettier-ignore
      return part.sounds!(at(21, 0, { time: 50, weather })).filter(({ of, lat }) => /fizz|string/.test(of) && Math.abs(lat - place(0, 78)[1]) < 1e-9); // prettier-ignore
    };
    expect(heard(storm, DRY)).toEqual(heard(DRY));
    expect(heard(storm).length).toBeLessThan(heard(DRY).length);
  });

  it('lights one thing after another where the visitor clicks, and all of them at once', () => {
    const part = newYear();
    const frame = at(21);
    drawn(part, frame, view);
    const before = drawn(part, frame, view).count('*+#@');
    const lit = [20, 45, 70, 95].map((east) => part.tap!(click(east, 78), frame));
    expect(lit).toEqual(['fountain', 'wheel', 'rocket', 'string'].map((of) => `new-year-${of}`));
    const later = at(21, 0, { time: 43 });
    expect(drawn(part, later, view).count('*+#@')).toBeGreaterThan(before + 10);
    expect(part.sounds!(later).map(({ of }) => of)).toEqual(expect.arrayContaining(['new-year-fizz', 'new-year-string'])); // prettier-ignore
    part.clear!();
    expect(part.sounds!(at(15)).map(({ of }) => of)).not.toContain('new-year-fizz');
  });

  it('leaves a click to whatever else is there, and a lamp its switch', () => {
    const record = { kind: 'christmas-tree', id: 'tree', at: place(100, 78), radius_m: 4, seed: 7 };
    const fixtures = [{ kind: 'season-installation', record }] as unknown as StreetFixture[];
    const both = { ...season, christmas: {} };
    const festive = new Festive([christmas, newYear]);
    festive.update(at(21, 0, { season: both, fixtures }));
    festive.compose(view);
    expect(festive.tap(click(100, 78))).toBe('christmas-tree');
    expect(festive.tap(click(20, 78))).toBe('new-year-fountain');
    expect(festive.tap(click(20, 78, { lamp: true }))).toBeUndefined();
  });

  it('has people blow horns and homes beat pots, and leaves churches and chickens alone', () => {
    const part = newYear();
    const frame = at(21);
    drawn(part, frame, view);
    const feature = (kind: string) => ({ id: '', class: 'building', kind }) as FeatureInfo;
    const agent = { kind: 'person', lng: 0, lat: 0 } as VisibleAgent;
    expect(part.tap!(click(50, 78, { agent }), frame)).toBe('new-year-horns');
    // Somebody of the crowd on the plaza, and what is in its middle.
    expect(part.tap!(click(51, 98), frame)).toBe('new-year-horns');
    expect(part.tap!(click(60, 98), frame)).toBe('new-year-fountain');
    const home = click(50, 30, { ground: 'building', feature: feature('building=house') });
    expect(part.tap!(home, frame)).toBe('new-year-pots');
    const church = click(50, 30, { ground: 'building', feature: feature('building=church') });
    expect(part.tap!(church, frame)).toBeUndefined();
    expect(part.tap!(click(50, 90, { ground: 'grass' }), at(9))).toBeUndefined();
    expect(part.tap!(click(50, 90, { agent: { ...agent, kind: 'vehicle' } }), frame)).toBeUndefined(); // prettier-ignore
  });

  it('has them answer a click, count together, greet each other, and speak up now and then', () => {
    const part = newYear();
    const told = (frame: ReturnType<typeof at>) => {
      drawn(part, frame, view);
      return part.bubbles!(frame);
    };
    told(at(21));
    part.tap!(click(50, 98), at(21));
    const [first] = told(at(21, 0, { time: 40.5 }));
    expect(first).toMatchObject({ topic: 'new-year' });
    expect(first!.at[0]).toBeCloseTo(place(50, 98)[0], 7);
    // Then somebody near blows theirs, and later all of it is over.
    const [, by] = told(at(21, 0, { time: 41.5 }));
    expect(by).toMatchObject({ mood: 'music' });
    const later = [46, 47, 48, 49, 50, 51, 52, 53, 54, 55].map((time) => told(at(21, 0, { time })));
    const alone = later.flat().map(({ id }) => id);
    expect(alone).not.toContain(first!.id);
    expect(new Set(alone).size).toBeGreaterThan(0);
    expect(Math.max(...later.map(({ length }) => length))).toBe(1);

    expect(told(at(23, 59 + 58 / 60))).toEqual([expect.objectContaining({ topic: 'midnight', turn: 0 })]); // prettier-ignore
    expect(told(at(0, 2 / 60))).toEqual(expect.arrayContaining([expect.objectContaining({ topic: 'midnight', turn: 1 })])); // prettier-ignore
    // Whatever others have to say then waits.
    const others = { id: 'christmas', at: place(50, 60), mood: 'star' as const };
    const all = tellBubbles(
      [others, ...told(at(23, 59 + 58 / 60))],
      new Map([['midnight', ['line']]]),
      [-1, -1, 1, 1],
    );
    expect(all.map(({ id }) => id)).toEqual(['new-year/count']);
    // Nobody is out in the small hours.
    expect([90, 92, 94, 96, 98].flatMap((time) => told(at(4, 30, { time })))).toEqual([]);
  });

  it('counts down, cheers and rings, and tells the legend what is there', () => {
    const part = newYear();
    const of = (frame: ReturnType<typeof at>) => {
      drawn(part, frame, view);
      return part.sounds!(frame).map((sound) => sound.of);
    };
    expect(of(at(23, 59 + 55.2 / 60))).toContain('new-year-count');
    expect(of(at(0, 2.6 / 60))).toContain('new-year-cheer');
    expect(of(at(0, 0.2 / 60))).toEqual(expect.arrayContaining(['new-year-roar', 'new-year-bell', 'new-year-booms'])); // prettier-ignore
    expect(part.seen!(at(0, 1))).toEqual(expect.arrayContaining(['new-year-fires', 'new-year-horns'])); // prettier-ignore
    expect(part.seen!(at(7, 30))).toContain('new-year-sweepers');
    // Once all is swept there is no paper left to tell of.
    expect(part.seen!(at(7, 30))).toContain('new-year-string');
    expect(doingsOf(at(14, 0, { month: 1, day: 1 }))).toMatchObject({ swept: 1 });
    expect(part.seen!(at(14, 0, { month: 1, day: 1 }))).not.toContain('new-year-string');
    expect(part.seen!(at(0, 1, { zoom: 15 }))).toEqual([]);
    expect(of(at(12, 0, { day: 30 }))).toEqual([]);
  });
});

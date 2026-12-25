import { localMetricProjection } from '@atlas/shared';
import { expect, it } from 'vitest';
import { letter } from '../shaders/drawings';
import { hutGround, knock } from './building';
import { groundFrom, marksAt, pictureAt, sceneOf } from './testing';
import type { Touch, TouchScene } from './touches';

const HOME = { kind: 'building=house' };
/** A house 9 m wide on open ground; its wall to the south is 5 m from the click. */
const house = (feature = {}, wide = 9, deep = 9) =>
  groundFrom(
    Array.from({ length: 41 }, (_, y) =>
      Array.from({ length: 41 }, (_, x) =>
        Math.abs(x - 20) <= wide / 2 && Math.abs(y - 20) <= deep / 2 ? '#' : '.',
      ).join(''),
    ),
    { ...HOME, ...feature },
  );
const NIGHT: Partial<TouchScene> = { night: 1, minutes: 23 * 60 };
const click = (more: Partial<TouchScene> = {}, ground = house()) => knock(ground, sceneOf(more))!;
/** The window among what a knock draws, and where it is, m east and south of the click. */
const windowIn = (touches: readonly Touch[]) => touches.find(({ key }) => key);
const placeOf = (touch: Touch | undefined, { at } = house()) => {
  const [east, north] = localMetricProjection(at).to([...touch!.at]);
  return [east, -north] as const;
};
const all = (touches: readonly Touch[]) =>
  Array.from({ length: 80 }, (_, i) => marksAt(touches, i / 10)).flat();

it('puts the window in the wall below the click, or on the edge of the roof from afar', () => {
  for (const [zoom, from, to] of [
    [18, 2.5, 4.6],
    [19, 4.5, 6.2],
    [20, 4.5, 5.5],
    [21, 4.5, 5.5],
  ] as const) {
    const [east, south] = placeOf(windowIn(click({ zoom }).touches));
    expect(east).toBeCloseTo(0, 0);
    expect(south).toBeGreaterThan(from);
    expect(south).toBeLessThan(to);
  }
});

it('takes another wall when a house stands against it, and the roof when none is near', () => {
  // The next house begins right below the western half.
  const joined = groundFrom(
    Array.from({ length: 21 }, (_, y) =>
      Array.from({ length: 21 }, (_, x) => (y > 4 && y < 14 && x > 2 && x < 18 ? '#' : '.')).join(
        '',
      ),
    ),
    HOME,
  );
  const ground = {
    ...joined,
    kindAt: (east: number, south: number) =>
      south >= 3 && east < 2 ? 'building' : joined.kindAt(east, south),
  };
  const [east, south] = placeOf(windowIn(click({}, ground).touches), ground);
  expect(east).toBeGreaterThanOrEqual(2);
  expect(south).toBeGreaterThan(3);
  const mall = house({}, 39, 39);
  expect(windowIn(click({}, mall).touches)!.at).toEqual(mall.at);
  // Where the picture ends, no wall does.
  const cut = { ...house(), readAt: (_: number, down: number) => down < 4 };
  expect(windowIn(click({}, cut).touches)!.at).toEqual(cut.at);
});

it('lights up at night, and someone looks about in it', () => {
  const { touches, reply } = click({ ...NIGHT, chance: () => 0.1 });
  expect(reply).toMatchObject({ kind: 'knock', visitor: { mood: 'sleepy', temper: 0 } });
  const window = windowIn(touches)!;
  expect(pictureAt([window], 0.6, [4, 2]).trim()).toBe('');
  expect(pictureAt(touches, 2.3, [4, 2]).split('\n')).toEqual([
    '',
    '  .___.',
    ' /[o::]\\',
    "  '---'",
    '  .:":.',
  ]);
  expect(window.bubble).toMatchObject({ mood: 'sleepy', up: 2 });
  expect(marksAt([window], 2.3).every(({ glyph, glows }) => glows || glyph === ' ')).toBe(true);
  expect(pictureAt([window], 5, [4, 2])).not.toContain('o');
  expect(marksAt([window], 5.8).some(({ glows }) => glows)).toBe(false);
  // The lamp is full in the empty window, and behind someone it is not their color.
  const colorAt = (age: number, glyph: string) => marksAt([window], age).find((mark) => mark.glyph === glyph)!.color; // prettier-ignore
  expect(colorAt(1, ':')).not.toBe(colorAt(2.3, ':'));
  expect(colorAt(2.3, 'o')).not.toBe(colorAt(2.3, ':'));
  // Its light lies on the ground, under whoever walks by, for as long as it is open.
  const ground = touches.filter(({ layer }) => layer === 'ground');
  expect([0.9, 1, 5.1, 5.3].map((age) => marksAt(ground, age).length > 0)).toEqual([
    false,
    true,
    true,
    false,
  ]);
  // By day it is dark inside.
  const noon = click({ chance: () => 0.1 });
  const day = windowIn(noon.touches)!;
  expect(marksAt([day], 2.3).some(({ glows }) => glows)).toBe(false);
  expect(click({ chance: () => 0.1 }).touches.every(({ layer }) => layer === 'over')).toBe(true);
  expect(pictureAt([day], 1.3, [4, 2])).toContain('/[o  ]\\');
  expect(day.bubble!.mood).toBe('gossip');
  expect(noon.reply).toMatchObject({ visitor: { mood: 'gossip', temper: 0 } });
  expect(windowIn(click({ minutes: 17 * 60 }).touches)!.bubble!.mood).toBe('happy');
});

it('has only a candle in a brownout, which lights no street', () => {
  const colors = (dark: boolean, more: Partial<TouchScene> = NIGHT) => {
    const { touches } = click({ ...more, dark, chance: () => 0.1 });
    expect(touches.some(({ layer }) => layer === 'ground')).toBe(!dark && more === NIGHT);
    // The empty window, whoever looks out of it, and the one character of it from afar.
    const window = windowIn(touches)!;
    const far = marksAt([window], 1, { wide: 1.86, tall: 3.07 });
    return [...marksAt([window], 1), ...marksAt([window], 2.3), ...far].filter(
      ({ glows }) => glows,
    );
  };
  const [lamp, candle] = [colors(false), colors(true)];
  expect(candle.map(({ glyph }) => glyph)).toEqual(lamp.map(({ glyph }) => glyph));
  const shades = new Set(lamp.map(({ color }) => color));
  expect(candle.filter(({ glyph, color }) => glyph !== ' ' && shades.has(color))).toEqual([]);
  expect(colors(true, {})).toEqual([]);
});

it('is one character from afar', () => {
  const window = windowIn(click({ ...NIGHT, zoom: 18 }).touches)!;
  const far = { wide: 1.86, tall: 3.07 };
  expect([0.8, 1.2, 5.4].map((age) => pictureAt([window], age, [2, 1], far).trim())).toEqual([
    '"',
    'o',
    '"',
  ]);
  // It is somebody's head however they look out, never an arm alone.
  for (const scene of [NIGHT, {}, { minutes: 18 * 60 }])
    for (const again of [0, 1, 2])
      for (const roll of [0.1, 0.9]) {
        const window = windowIn(click({ ...scene, again, zoom: 18, chance: () => roll }).touches)!;
        const { from, to } = window.bubble!;
        const looks = Array.from({ length: 30 }, (_, i) =>
          pictureAt([window], from + 0.01 + ((to - from) * i) / 30, [2, 1], far).trim(),
        );
        expect(looks).toContain('o');
        expect(looks.join('')).toMatch(again > 1 ? /^[o!]+$/ : /^[oO]+$/);
      }
});

it('stays open when it is knocked on again, until they are back', () => {
  for (const again of [1, 2])
    for (const [scene, inside] of [
      [NIGHT, ':::'],
      [{}, '   '],
    ] as const) {
      const window = windowIn(click({ ...scene, again, chance: () => 0.1 }).touches)!;
      for (const age of [0, 0.1, 0.2])
        expect(pictureAt([window], age, [4, 2])).toContain(`/[${inside}]\\`);
      expect(pictureAt([window], 0.5, [4, 2])).toMatch(/o/);
    }
});

it('is taken worse each time, until nobody comes', () => {
  for (const [scene, second] of [
    [NIGHT, 'impatient'],
    [{}, 'sideeye'],
  ] as const) {
    const visits = [0, 1, 2, 3, 4].map((again) => click({ ...scene, again, chance: () => 0.1 }));
    const visitors = visits.map(({ reply }) => (reply.kind === 'knock' ? reply.visitor : null));
    expect(visitors.map((visitor) => visitor?.temper)).toEqual([0, 1, 3, undefined, undefined]);
    const windows = visits.map(({ touches }) => windowIn(touches));
    // What is heard of them goes by the same time as their bubble.
    for (const i of [0, 1, 2]) {
      const { mood, from } = windows[i]!.bubble!;
      expect(visitors[i]).toMatchObject({ mood, comes: from });
    }
    expect(windows[1]!.bubble!.mood).toBe(second);
    expect(windows[2]!.bubble!.mood).toBe('furious');
    // The last to answer only shuts it again.
    expect(windows[3]!.bubble).toBeUndefined();
    expect(pictureAt([windows[3]!], 0.2, [4, 2])).toMatch(/\/\[(:::| {3})\]\\/);
    expect(windows[4]).toBeUndefined();
    expect(new Set(windows.slice(0, 4).map((window) => window!.key)).size).toBe(1);
  }
  const angry = click({ ...NIGHT, again: 1, chance: () => 0.9 });
  expect(angry.reply).toMatchObject({ visitor: { temper: 2 } });
  expect(windowIn(angry.touches)!.bubble!.mood).toBe('angry');
});

it('finds nobody in some houses, the same ones when knocked again', () => {
  const answered = (scene: Partial<TouchScene>) =>
    Array.from({ length: 300 }, (_, i) => {
      const { touches, reply } = click(scene, house({ id: `osm:way/${i}` }));
      const home = !!windowIn(touches);
      expect(reply.kind === 'knock' && !!reply.visitor).toBe(home);
      // The knock itself is always seen.
      expect(marksAt(touches, 0.1)).not.toEqual([]);
      return home;
    });
  const share = (home: boolean[]) => home.filter(Boolean).length / home.length;
  const night = answered(NIGHT);
  expect(share(night)).toBeCloseTo(5 / 6, 1);
  expect(answered({ ...NIGHT, again: 1 })).toEqual(night);
  expect(share(answered({}))).toBeCloseTo(2 / 3, 1);
});

it('knows who is where at what hour', () => {
  const answers = (feature: object, scene = {}) => 'visitor' in click(scene, house(feature)).reply;
  for (const feature of [
    { class: 'building_school', kind: 'amenity=school' },
    { class: 'building_religious', kind: 'amenity=place_of_worship' },
    { kind: 'building=office' },
    { kind: 'building=warehouse' },
    { kind: 'shop=supermarket' },
  ]) {
    expect(answers(feature)).toBe(true);
    expect(answers(feature, NIGHT)).toBe(false);
  }
  for (const kind of ['building=shed', 'building=garage', 'building=roof', 'building=carport'])
    expect(answers({ kind }) || answers({ kind }, NIGHT)).toBe(false);
});

it('has whoever works at the pumps of a gas station come out, and no window in its roof', () => {
  const pumps = house({ kind: 'amenity=fuel' });
  const { touches, reply } = click({}, pumps);
  expect(reply).toMatchObject({ kind: 'knock', visitor: { mood: 'refuel', temper: 0 } });
  expect(pictureAt(touches, 2)).toMatch(/o[/-]/);
  expect(pictureAt(touches, 2)).not.toContain('[');
  expect(touches.find(({ bubble }) => bubble)!.bubble!.mood).toBe('refuel');
  // Its concrete is a part of it, and that is where they stand: before the roof, not beyond it all.
  const [, stands] = placeOf(
    touches.find(({ bubble }) => bubble),
    pumps,
  );
  const paved = { ...pumps, sameAt: () => true };
  const there = placeOf(
    click({}, paved).touches.find(({ bubble }) => bubble),
    paved,
  );
  expect(there[1]).toBeCloseTo(stands);
  expect(stands).toBeGreaterThan(3);
  // Also in the evening, but not in the middle of the night, and crosser with every click.
  expect(click({ ...NIGHT, minutes: 20 * 60 }, pumps).reply).toHaveProperty('visitor');
  expect(click({ ...NIGHT, minutes: 2 * 60 }, pumps).reply).not.toHaveProperty('visitor');
  expect(click({ again: 2 }, pumps).reply).toMatchObject({ visitor: { mood: 'furious' } });
});

it('finds a school at its books', () => {
  const school = house({ class: 'building_school', kind: 'building=school' });
  expect(click({}, school).reply).toMatchObject({ visitor: { mood: 'study' } });
  // A plain wing in a school's grounds too, but not the house next door.
  const beside = (sides: (east: number) => boolean) => {
    const wing = house();
    return { ...wing, classAt: (east: number, south: number) => (wing.kindAt(east, south) === 'building' ? 'building' : sides(east) ? 'building_school' : undefined) } as const; // prettier-ignore
  };
  expect(
    click(
      {},
      beside(() => true),
    ).reply,
  ).toMatchObject({ visitor: { mood: 'study' } });
  expect(
    click(
      NIGHT,
      beside(() => true),
    ).reply,
  ).not.toHaveProperty('visitor');
  expect(click({}, beside((east) => east > 9)).reply).not.toMatchObject({ visitor: { mood: 'study' } }); // prettier-ignore
});

it('rings the bell of a listed church, and leaves the rest to their facts', () => {
  const church = house({ id: 'osm:way/7', class: 'building_religious', kind: 'building=church' });
  const listed = { rings: () => true, factual: () => true };
  const { touches, reply } = click(listed, church);
  expect(reply).toEqual({ kind: 'bell', feature: church.feature });
  // From above: on its side to the left and then to the right of its beam, round under it between.
  const [out, down, back] = [0.1, 0.55, 1].map((age) => pictureAt(touches, age));
  expect(out).toContain('o|    #');
  expect(down).toContain('| |#| |');
  expect(back).toContain('#    |o');
  expect(down).toMatch(/\( +\| \|#\| \| +\)/);
  expect(touches[0]!.bubble).toMatchObject({ mood: 'bell', from: 0.1 });
  // It has room as long as a church is larger than it, and is one character from further away.
  expect(pictureAt(touches, 0.55, [12, 6], { wide: 2.46, tall: 4.1 })).toContain('| |#| |');
  expect(pictureAt(touches, 0.55, [12, 6], { wide: 3.48, tall: 5.8 })).toMatch(/\( +O +\)/);
  // The roof is cleared all round it.
  for (const age of [0.1, 0.55, 1]) {
    const marks = marksAt(touches, age);
    const drawn = new Set(marks.map(({ across, down }) => `${across} ${down}`));
    for (const { glyph, across, down } of marks)
      if (glyph !== ' ' && Math.abs(across) < 5 && Math.abs(down) < 2)
        for (const dx of [-1, 0, 1])
          for (const dy of [-1, 0, 1]) expect(drawn).toContain(`${across + dx} ${down + dy}`);
  }
  // Rung again, it is one bell still.
  expect(click({ ...listed, again: 1 }, church).touches.map(({ key }) => key)).toEqual(
    touches.map(({ key }) => key),
  );
  expect(knock(church, sceneOf({ factual: () => true }))).toBeUndefined();
  expect(knock(church, sceneOf({ ...listed, past: true }))).toBeUndefined();
  expect(click({}, church).reply).toMatchObject({ kind: 'knock', visitor: { temper: 0 } });
});

it('is over in time, in characters the map has', () => {
  const glyphs = new Set<string>();
  for (const zoom of [17, 18, 19, 20, 21])
    for (const scene of [{}, NIGHT, { rings: () => true }])
      for (const again of [0, 1, 2, 3, 4])
        for (const chance of [0.1, 0.9]) {
          const { touches } = click({ ...scene, zoom, again, chance: () => chance });
          for (const { glyph } of all(touches)) glyphs.add(glyph);
          for (const touch of touches) {
            expect(touch.seconds).toBeLessThanOrEqual(6);
            expect(touch.bubble?.to ?? 0).toBeLessThan(touch.seconds);
            // Nobody and no light is left to vanish with it, and no sound.
            const last = marksAt([touch], touch.seconds - 0.05);
            expect(last.some(({ glyph }) => /[()]/.test(glyph))).toBe(false);
            if (!('rings' in scene)) expect(last.some(({ glows }) => glows)).toBe(false);
          }
        }
  for (const glyph of glyphs) expect(() => letter(glyph)).not.toThrow();
});

it('knocks on a farm hut as on any house, though no feature of the map', () => {
  const at = [123.2, 13.62] as const;
  const huts = Array.from({ length: 60 }, (_, i) => hutGround({ at, id: `hut/${i}` }));
  const answers = huts.map((hut) => click(NIGHT, hut));
  for (const { reply } of answers) expect(reply.kind).toBe('knock');
  const windows = answers.map(({ touches }) => windowIn(touches)).filter((window) => !!window);
  expect(windows.length).toBeGreaterThan(40);
  // On the edge of its small roof.
  for (const window of windows) {
    const [east, south] = placeOf(window, huts[0]);
    expect(Math.abs(east)).toBeLessThan(2);
    expect(Math.abs(south)).toBeLessThan(3.5);
  }
  expect(new Set(windows.map(({ key }) => key)).size).toBe(windows.length);
});

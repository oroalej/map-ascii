import type { SeasonChristmas } from '@atlas/shared';
import { expect, it } from 'vitest';
import { christmas } from './christmas';
import { churchesIn } from './christmas/churches';
import { hoursOf } from './christmas/hours';
import { gatesOf } from './christmas/places';
import { Festive } from '../festive';
import type { StreetFixture } from '../life/fixtures';
import { LifeBuilder, LifeLine } from '../life/geometry';
import type { LifeTile } from '../life/simulate';
import { EXTENT, lngLatToTile, metersPerUnit } from '../raster/tile-space';
import type { StageView } from '../scenes/stage';
import { drawn, frameOf, place, seasonOf, viewOf } from './stage.test-utils';
import type { FestiveFrame, FestiveClick } from './types';

const CHURCH = 'landmark/church';
const customs: SeasonChristmas = {
  carolers: { hours: [18 * 60, 21 * 60] },
  pastoras: { hours: [16 * 60, 21 * 60] },
  dawn: { from: { month: 12, day: 16 }, to: { month: 12, day: 24 }, mass: [240, 300], bells: [225], landmarks: [CHURCH] }, // prettier-ignore
  feast: { eve: { month: 12, day: 24 }, hours: [22 * 60, 90] },
};
const season = seasonOf('christmas', { christmas: customs });

/** Two small streets 40 m apart, and a church north of the first: so many m from the corner of a tile. */
const origin = lngLatToTile({ z: 16, x: 0, y: 0 }, ...place(0, 0));
const tile = { z: 16, x: Math.floor(origin.x / EXTENT), y: Math.floor(origin.y / EXTENT) };
const at = (east: number, south: number) => lngLatToTile(tile, ...place(east, south));
const box = (east: number, south: number, wide: number, deep: number) =>
  [[0, 0], [wide, 0], [wide, deep], [0, deep]].map(([x, y]) => at(east + x!, south + y!)); // prettier-ignore
const town = (): LifeTile => {
  const life = new LifeBuilder();
  for (const south of [30, 70]) life.line([at(2, south), at(198, south)], LifeLine.roadMinor, 6);
  life.place(at(60, 8), 'worship', 6 / metersPerUnit(tile), true, NaN, CHURCH);
  // Its front is the end of it that is on the street; one place where a stall could be is built over.
  life.roof('church', [box(54, 2, 12, 16)], at(60, 10));
  life.roof('shed', [box(53, 36, 4, 4)], at(55, 38));
  return { key: 'a', tile, life: life.finish() };
};
const tiles = [town()];
const night = (over: Partial<FestiveFrame> = {}) =>
  frameOf({ time: 40, night: 1, minutes: 19 * 60, month: 12, day: 24, season, tiles, ...over });
const wide = viewOf(200, 50, 1, 2);
const click = (east: number, south: number, over: Partial<FestiveClick> = {}): FestiveClick => ({
  at: place(east, south),
  ...over,
});

it('finds gates on both sides of a street, at the same places from any tile zoom', () => {
  const gates = gatesOf(tiles[0]!);
  expect(gates.count).toBeGreaterThan(50);
  expect(gates.count % 2).toBe(0);
  for (let i = 0; i < gates.count; i += 2) {
    expect([gates.right[i], gates.right[i + 1]]).toEqual([0, 1]);
    expect(gates.row[i]).toBe(gates.row[i + 1]);
    expect(gates.ny[i]!).toBeCloseTo(-gates.ny[i + 1]!);
  }
  // The end of one street doesn't go on into the next.
  expect(gates.goes.filter((goes) => !goes)).toHaveLength(4);
  expect(gatesOf(tiles[0]!)).toBe(gates);
});

it('knows at which hours of which days each custom is kept', () => {
  const on = (minutes: number, day: number, over = {}) => hoursOf(night({ minutes, day, ...over }), customs); // prettier-ignore
  expect(on(19 * 60, 10)).toMatchObject({ carols: true, dawn: undefined, feast: false });
  expect(on(22 * 60, 10)).toMatchObject({ carols: false, feast: false });
  expect(on(220, 16).dawn).toMatchObject({ part: 'comes' });
  expect(on(250, 24).dawn).toMatchObject({ part: 'prays' });
  expect(on(310, 20).dawn).toMatchObject({ part: 'leaves' });
  expect(on(220, 25).dawn).toBeUndefined();
  expect(on(23 * 60, 24).feast).toBe(true);
  expect(on(30, 25).feast).toBe(true);
  expect(on(30, 24).feast).toBe(false);
  // Whoever picks the season on another day sees all of it at its hour.
  expect(on(23 * 60, 3, { preview: true, month: 6 }).feast).toBe(true);
  expect(on(250, 3, { preview: true, month: 6 }).dawn).toBeDefined();
  // But not in a season that only has these customs from another, on other days.
  const eve = { from: { month: 12, day: 31 }, to: { month: 1, day: 1 } };
  const window = { from: { month: 12, day: 1 }, to: { month: 1, day: 6 } };
  for (const [days, has] of [
    [eve, false],
    [window, true],
  ] as const) {
    // prettier-ignore
    const picked = { preview: true, month: 6, season: seasonOf('picked', { window: days }) };
    expect(on(23 * 60, 3, picked)).toMatchObject({ feast: has });
    expect(!!on(250, 3, picked).dawn).toBe(has);
    expect(on(19 * 60, 3, picked).carols).toBe(true);
  }
});

it('hangs lanterns that shine by night, and only their paper by day', () => {
  const dark = drawn(christmas(), night(), wide);
  expect(dark.count('*o@<>')).toBeGreaterThan(20);
  // Yet most of the streets is left to be seen.
  expect(dark.count('*o@<>=.')).toBeLessThan(400);
  expect(Math.max(...dark.stage.light.filter((_, i) => i % 4 === 0))).toBeGreaterThan(80);
  const day = drawn(christmas(), night({ night: 0, minutes: 720 }), wide);
  expect(day.count('*<>')).toBeGreaterThan(5);
  expect(Math.max(...day.stage.light.filter((_, i) => i % 4 === 0))).toBe(0);
  // Without power none of them shines along the far street, where there is no fire either.
  const out = drawn(christmas(), night({ dark: () => true, minutes: 23 * 60, day: 10 }), wide);
  const far = out.stage.light.slice(30 * 200 * 4).filter((_, i) => i % 4 === 0);
  expect(Math.max(...far)).toBe(0);
});

it('has bulbs round the roofs of some houses, by night and with power', () => {
  const life = new LifeBuilder();
  for (let i = 0; i < 36; i++) {
    const [east, south] = [10 + (i % 12) * 15, 10 + Math.floor(i / 12) * 15];
    life.roof(`house/${i}`, [box(east, south, 8, 8)], at(east + 4, south + 4));
  }
  const houses = [{ key: 'h', tile, life: life.finish() }];
  const lit = drawn(christmas(), night({ tiles: houses }), wide).count('*o');
  // Each has a bulb at every other of some 24 characters round it.
  expect(lit).toBeGreaterThan(2 * 11);
  expect(lit).toBeLessThan(12 * 14);
  expect(drawn(christmas(), night({ tiles: houses, night: 0 }), wide).count('*o')).toBe(0);
  expect(drawn(christmas(), night({ tiles: houses, dark: () => true }), wide).count('*o')).toBe(0);
});

it('puts the bulbs inside a tree aside with its leaves, but not those at its rim', () => {
  const record = { kind: 'decorated-canopy', at: place(100, 50), radius_m: 12, seed: 5 };
  const tree = { kind: 'season-installation', record } as unknown as StreetFixture;
  const bulbs = (...parted: NonNullable<FestiveFrame['parted']>) =>
    drawn(christmas(), night({ tiles: [], fixtures: [tree], parted }), wide).count('*+o.');
  const all = bulbs();
  const half = bulbs({ at: place(100, 50), share: 0.5 });
  const rim = bulbs({ at: place(100, 50), share: 1 });
  expect([all > half, half > rim, rim > 0]).toEqual([true, true, true]);
  // The tree beside it is another one.
  expect(bulbs({ at: place(104, 50), share: 1 })).toBe(all);
});

it('keeps those bulbs on roofs that lean', () => {
  const life = new LifeBuilder();
  for (let i = 0; i < 24; i++) life.roof(`house/${i}`, [box(96, 60, 8, 8)], at(100 + i / 9, 64), 6);
  const frame = night({ tiles: [{ key: 'h', tile, life: life.finish() }] });
  const middle = (tilt?: StageView['tilt']) => {
    const { lines } = drawn(christmas(), frame, { ...wide, tilt });
    const rows = lines.flatMap((line, row) => (/[*o]/.test(line) ? [row] : []));
    return ((rows[0]! + rows.at(-1)! + 1) / 2) * wide.tall;
  };
  expect(middle()).toBeCloseTo(64, -0.5);
  // The middle of the screen is to its north: the roof is seen farther south.
  expect(middle({ middle: [100, 20], each: 0.01 })).toBeGreaterThan(middle() + 5);
});

it('is off without the custom in the pack, and from afar', () => {
  const part = christmas();
  expect(part.on(night())).toBe(true);
  expect(part.on(night({ season: seasonOf('undas') }))).toBe(false);
  expect(part.on(night({ zoom: 14 }))).toBe(false);
  expect(part.sounds!(night({ zoom: 14 }))).toEqual([]);
});

const tree = (id = 'tree') =>
  ({
    kind: 'season-installation',
    record: { kind: 'christmas-tree', id, at: place(100, 50), radius_m: 5, seed: 7 },
  }) as unknown as StreetFixture;

it('runs the light up a tree that is clicked, and lets sparks fly from its star', () => {
  const part = christmas();
  const frame = (time: number) => night({ time, fixtures: [tree()] });
  const around = (time: number) => {
    const { light } = drawn(part, frame(time), wide).stage;
    return light.reduce((all, value, i) => (i % 4 ? all : all + value), 0);
  };
  around(40);
  expect(part.seen!(frame(40))).toContain('christmas-tree');
  expect(part.tap!(click(101, 51), frame(40))).toBe('christmas-tree');
  expect(around(42.2)).toBeGreaterThan(around(60) * 1.05);
});

it('has pastoras dance round a large tree, who answer a click on their ring', () => {
  const part = christmas();
  const large = tree();
  (large as unknown as { record: { radius_m: number } }).record.radius_m = 5;
  const at = (minutes: number, time = 40) => night({ time, minutes, fixtures: [large] });
  drawn(part, at(23 * 60), wide);
  expect(part.seen!(at(23 * 60))).not.toContain('pastoras');
  const calm = drawn(part, at(19 * 60), wide);
  expect(part.seen!(at(19 * 60))).toContain('pastoras');
  expect(part.sounds!(at(19 * 60)).map(({ of }) => of)).toContain('pastoras');
  // Each has a hat, and an arch of flowers.
  expect(calm.count('@O')).toBeGreaterThan(11);
  expect(part.tap!(click(101, 51), at(19 * 60))).toBe('christmas-tree');
  expect(part.tap!(click(108.8, 50), at(19 * 60))).toBe('pastoras');
  drawn(part, at(19 * 60, 40.2), wide);
  expect(part.bubbles!(at(19 * 60, 40.2)).some((b) => 'topic' in b && b.topic === 'pastoras')).toBe(true); // prettier-ignore
});

it('sends light through the street from a lantern that is clicked, one after the other', () => {
  const part = christmas();
  const lantern = { kind: 'season-lantern', lamp: { forward: place(20, 60), seed: 4 } } as unknown as StreetFixture; // prettier-ignore
  const frame = (time: number) => night({ time, minutes: 22 * 60, day: 10, fixtures: [lantern] });
  const lit = (time: number, from: number) => {
    const { stage } = drawn(part, frame(time), wide);
    let all = 0;
    for (let i = 0; i < stage.light.length; i += 4) if ((i / 4) % 200 >= from && (i / 4) % 200 < from + 40) all += stage.light[i]!; // prettier-ignore
    return all;
  };
  const before = [lit(40, 0), lit(40, 80)] as const;
  // It goes out alone, and has the others answer once it is on again.
  expect(part.tap!(click(20, 60), frame(40))).toBe('light-off');
  expect(lit(40, 0)).toBeLessThan(before[0]);
  expect(lit(40, 80)).toBe(before[1]);
  expect(part.tap!(click(20, 60), frame(40))).toBe('parol');
  expect(lit(40.8, 0)).toBeGreaterThan(before[0] * 1.1);
  expect(lit(40.8, 80)).toBeLessThan(before[1] * 1.15);
  expect(lit(44.5, 80)).toBeGreaterThan(before[1] * 1.1);
});

it('blows the fuse at the fifth quick click on a lantern, and has nothing to switch without power', () => {
  const part = christmas();
  const lamp = { forward: place(20, 60), seed: 4 };
  const other = { forward: place(60, 60), seed: 4 };
  const fixtures = [lamp, other].map((lamp) => ({ kind: 'season-lantern', lamp })) as unknown as StreetFixture[]; // prettier-ignore
  const does = (time: number, over: Partial<FestiveFrame> = {}, east = 20, lampToo = false) => {
    const frame = night({ time, minutes: 22 * 60, day: 10, fixtures, ...over });
    drawn(part, frame, wide);
    return part.tap!(click(east, 60, { lamp: lampToo }), frame);
  };
  expect([40, 41, 42, 43, 44].map((time) => does(time))).toEqual(['light-off', 'parol', 'light-off', 'parol', 'light-fuse']); // prettier-ignore
  expect(does(45, { dark: () => true })).toBe('light-dark');
  expect(does(45, { dark: () => true }, 20, true)).toBeUndefined();
  // Slowly it is only ever a switch, and each has its own.
  expect([60, 63, 66, 69, 72, 75].map((time) => does(time))).not.toContain('light-fuse');
  expect(does(75.5, {}, 60)).toBe('light-off');
  // By day there is no light to switch.
  expect([80, 81, 82].map((time) => does(time, { night: 0 }))).toEqual(['parol', 'parol', 'parol']);
});

it('has a lamp keep its switch where no lantern hangs beside it', () => {
  const part = christmas();
  drawn(part, night(), wide);
  expect(part.tap!(click(100, 50, { lamp: true }), night())).toBeUndefined();
});

it('lights a house where somebody knocks, and calls carolers to its gate', () => {
  const part = christmas();
  const frame = (time: number) => night({ time, minutes: 23 * 60, day: 10 });
  drawn(part, frame(40), wide);
  expect(part.seen!(frame(40))).not.toContain('carolers');
  // The knock itself answers too.
  expect(part.tap!(click(100, 20, { ground: 'building' }), frame(40))).toBeUndefined();
  expect(part.sounds!(frame(40.2)).filter(({ of }) => of === 'house-parol')).toHaveLength(1);
  drawn(part, frame(48), wide);
  expect(part.seen!(frame(48))).toContain('carolers');
  expect(part.sounds!(frame(48)).map(({ of }) => of)).not.toContain('house-parol');
  drawn(part, frame(80), wide);
  expect(part.seen!(frame(80))).not.toContain('carolers');
});

it('finds the front of a church at the street, and room before it', () => {
  const [church] = churchesIn(tiles, [CHURCH]);
  const [lng, lat] = place(60, 18);
  expect(church!.at[0]).toBeCloseTo(lng, 5);
  expect(church!.at[1]).toBeCloseTo(lat, 5);
  expect([church!.fx, church!.fy]).toEqual([expect.closeTo(0, 2), expect.closeTo(1, 2)]);
  // Along its front to the west is where the shed is.
  expect(church!.stalls).toHaveLength(4);
  expect(church!.stalls).not.toContainEqual([19, 5]);
  expect(church!.stalls).toContainEqual([19, -5]);
});

it('rings for a dawn Mass at the pack’s times only', () => {
  const part = christmas();
  const rings = (minutes: number) => {
    const frame = night({ minutes, day: 20 });
    drawn(part, frame, wide);
    return part.sounds!(frame).some(({ of }) => of === 'dawn-bell');
  };
  expect([215, 225, 235, 250].map(rings)).toEqual([false, true, false, false]);
});

it('has the faithful come with lights before dawn, and stalls with steam that a click stirs up', () => {
  const part = christmas();
  const dawn = (time: number) => night({ time, minutes: 235, day: 20 });
  const steam = (time: number) => drawn(part, dawn(time), wide).count("~'");
  const calm = steam(40);
  const seen = part.seen!(dawn(40));
  expect(seen).toEqual(expect.arrayContaining(['dawn-mass', 'rice-cakes', 'crib']));
  const stalls: number[] = [];
  for (let east = 40; east < 80; east += 1) if (part.tap!(click(east, 37), dawn(40)) === 'rice-cakes') stalls.push(east); // prettier-ignore
  expect(stalls.length).toBeGreaterThan(3);
  expect(steam(41)).toBeGreaterThan(calm + 4);
  // Who sells there calls out the second line of the pack, and the faithful never do.
  const lines = part.bubbles!(dawn(41)).filter(
    (said) => 'topic' in said && said.topic === 'dawn-mass',
  );
  expect(lines.length).toBeGreaterThan(0);
  for (const line of lines) expect(line).toMatchObject({ turn: 1 });
});

it("lays the families' tables on Christmas Eve", () => {
  const part = christmas();
  drawn(part, night({ minutes: 23 * 60 }), wide);
  expect(part.seen!(night())).toContain('christmas-feast');
  drawn(part, night({ minutes: 23 * 60, day: 23 }), wide);
  expect(part.seen!(night())).not.toContain('christmas-feast');
});

it('has whoever is clicked say something, and now and then somebody by himself', () => {
  const part = christmas();
  const lone = (time: number) => {
    const frame = night({ time });
    drawn(part, frame, wide);
    return part.bubbles!(frame);
  };
  // Carolers sing somewhere along these streets, and one of them speaks up for a few seconds.
  const own = lone(40);
  expect(own).toHaveLength(1);
  expect(lone(41)).toEqual(own);
  expect(lone(44)).toEqual([]);
  expect(lone(48.1)[0]!.id).not.toBe(own[0]!.id);
  // Whoever knocks at a house has carolers call at its gate a few seconds later, and thank for coins.
  const knock = night({ time: 60, tiles: [], fixtures: [] });
  part.clear!();
  drawn(part, night({ time: 60 }), wide);
  part.tap!(click(40, 40, { ground: 'building' }), { ...knock, tiles });
  expect(lone(64)).toEqual([]);
  expect(lone(65.2)).toMatchObject([{ topic: 'carols', turn: 0 }]);
  expect(lone(74)).toMatchObject([{ mood: 'gift' }]);
  expect(lone(75.2)).toMatchObject([{ topic: 'carols', turn: 1 }, { mood: 'gift' }]);
});

it("leaves New Year's night to the fireworks but for the trees and a glitter", () => {
  const year = seasonOf('new-year', {
    christmas: customs,
    revels: { eve: { month: 12, day: 31 }, hours: [[0, 1], [2, 0], [19, 0], [21, 1], [24, 1]] },
  }); // prettier-ignore
  const inks = (day: number) => {
    const part = christmas();
    const frame = night({ day, minutes: 21 * 60 - 15, season: year, fixtures: [tree()] });
    const count = drawn(part, frame, wide).count('*o@<>=.');
    return { count, seen: part.seen!(frame) };
  };
  const [before, revels] = [inks(30), inks(31)];
  expect(before.seen).toEqual(expect.arrayContaining(['christmas-tree', 'carolers', 'pastoras']));
  expect(revels.seen).toContain('christmas-tree');
  expect(revels.seen).not.toContain('carolers');
  expect(revels.seen).not.toContain('pastoras');
  expect(revels.count).toBeLessThan(before.count / 3);
});

it('leaves to the map only what it has not hung up itself', () => {
  const festive = new Festive([christmas]);
  const lamp = { kind: 'streetlight' } as unknown as StreetFixture;
  const fixtures = [lamp, tree()];
  // Nothing is on the stage yet.
  festive.update(night({ fixtures }));
  expect(festive.others(fixtures)).toBe(fixtures);
  festive.compose(wide);
  const others = festive.others(fixtures);
  expect(others).toEqual([lamp]);
  festive.update(night({ fixtures, time: 41 }));
  expect(festive.others(fixtures)).toBe(others);
  festive.update(undefined);
  expect(festive.others(fixtures)).toBe(fixtures);
});

it('looks for a church once for the same tiles, though their list is a new one', () => {
  const names = [CHURCH];
  const first = churchesIn(tiles, names);
  expect(churchesIn([...tiles], names)).toBe(first);
  expect(churchesIn([town()], names)).not.toBe(first);
});

it('has no crib where all is built over, also by what only the next tile knows', () => {
  const life = new LifeBuilder();
  // All round the church's front, but for its own roof.
  life.roof('mall', [box(20, 20, 80, 25)], at(60, 30));
  const next = { key: 'b', tile, life: life.finish() };
  const [church] = churchesIn([tiles[0]!, next], [CHURCH]);
  expect(church).toMatchObject({ crib: undefined, stalls: [] });
  const part = christmas();
  const frame = night({ tiles: [tiles[0]!, next] });
  drawn(part, frame, wide);
  expect(part.seen!(frame)).not.toContain('crib');
  expect(part.sounds!(frame).map(({ of }) => of)).not.toContain('rice-cakes');
});

/** In a shower that has gone on for a while, and in a storm. */
const RAIN = { rain: 0.8, wet: 1, storm: false, cover: 1, gale: 0 };
const STORM = { rain: 1, wet: 1, storm: true, cover: 1, gale: 1 };
const GALE = { wind: { from: 45, dir: [-0.7, 0.7] as [number, number], strength: 1.5 } };

it('has carolers and those at the dawn Mass under umbrellas, and no child out in a storm', () => {
  const seen = (over: Partial<FestiveFrame>) => {
    const part = christmas();
    drawn(part, night(over), wide);
    return part.seen!(night(over));
  };
  expect(seen({ weather: RAIN })).toEqual(expect.arrayContaining(['carolers', 'umbrellas']));
  expect(seen({ weather: STORM, ...GALE })).not.toContain('carolers');
  const dawn = { minutes: 250, day: 20 };
  expect(seen(dawn)).not.toContain('umbrellas');
  for (const weather of [RAIN, STORM])
    expect(seen({ ...dawn, weather })).toEqual(
      expect.arrayContaining(['dawn-mass', 'umbrellas', 'tents', 'rice-cakes']),
    );
});

it('carries the tables of Christmas Eve in one by one, and leaves some under canvas', () => {
  const tables = (weather: FestiveFrame['weather']) => {
    const part = christmas();
    const frame = night({ minutes: 23 * 60, weather });
    // Whoever sits at one answers a click there.
    drawn(part, frame, wide);
    let found = 0;
    for (const south of [25.5, 34.5, 65.5, 74.5]) for (let east = 0; east < 200; east += 6) found += Number(part.tap!(click(east, south), frame) === 'christmas-feast'); // prettier-ignore
    return { found, tents: part.seen!(frame).includes('tents') };
  };
  const [dry, half, wet] = [{ ...RAIN, rain: 0, wet: 0, cover: 0 }, { ...RAIN, cover: 0.5 }, RAIN].map(tables); // prettier-ignore
  expect(dry!.tents).toBe(false);
  expect(half!.found).toBeLessThan(dry!.found);
  expect(wet!.found).toBeLessThan(half!.found);
  expect(wet!.tents).toBe(true);
});

it('swings the strings in a storm, which puts some of them out and leaves the others lit', () => {
  const at = (over: Partial<FestiveFrame>) =>
    drawn(christmas(), night({ minutes: 22 * 60, day: 10, ...over }), wide);
  const lit = (over: Partial<FestiveFrame>) => at(over).stage.light.reduce((all, v, i) => (i % 4 ? all : all + v), 0); // prettier-ignore
  const [dry, storm] = [lit({}), lit({ weather: STORM, ...GALE })];
  expect(storm).toBeLessThan(0.9 * dry);
  expect(storm).toBeGreaterThan(0.2 * dry);
  expect(at({ weather: RAIN }).stage.marks.join()).not.toBe(at({}).stage.marks.join());
});

it('has the pastoras wait under canvas in the rain, dance for a click, and stay home from a storm', () => {
  const part = christmas();
  const at = (time: number, weather = RAIN) => night({ time, weather, fixtures: [tree()] });
  drawn(part, at(40), wide);
  expect(part.seen!(at(40))).toEqual(expect.arrayContaining(['pastoras', 'tents']));
  expect(part.sounds!(at(40)).map(({ of }) => of)).not.toContain('pastoras');
  expect(part.tap!(click(108.8, 50), at(40))).toBe('pastoras');
  drawn(part, at(42), wide);
  expect(part.seen!(at(42))).toContain('umbrellas');
  expect(part.sounds!(at(42)).map(({ of }) => of)).toContain('pastoras');
  drawn(part, at(60, STORM), wide);
  expect(part.seen!(at(60, STORM))).not.toContain('pastoras');
  expect(part.seen!(at(60, STORM))).toContain('christmas-tree');
});

it('has whoever is at home speak of the storm to somebody who knocks, and no carolers come', () => {
  const part = christmas();
  const frame = (time: number) => night({ time, minutes: 23 * 60, day: 10, weather: STORM });
  drawn(part, frame(40), wide);
  part.tap!(click(100, 20, { ground: 'building' }), frame(40));
  drawn(part, frame(48), wide);
  expect(part.seen!(frame(48))).not.toContain('carolers');
  expect(part.bubbles!(frame(41))).toContainEqual(expect.objectContaining({ topic: 'gale' }));
});

it('has a parol count each quick click by the clicks’ own clock, and light up no more than once a second', () => {
  const part = christmas();
  const lamp = { forward: place(20, 60), seed: 4 };
  const fixtures = [{ kind: 'season-lantern', lamp }] as unknown as StreetFixture[];
  const at = (time: number) => night({ time, minutes: 22 * 60, day: 10, fixtures });
  drawn(part, at(40), wide);
  expect(part.under!(place(20, 60))).toBeTypeOf('number');
  expect(part.under!(place(100, 50))).toBeUndefined();
  const light = (time: number) => {
    const { stage } = drawn(part, at(time), wide);
    let all = 0;
    for (let i = 0; i < stage.light.length; i += 4) if ((i / 4) % 200 < 40) all += stage.light[i]!;
    return all;
  };
  const [full, rises] = [light(40), [] as number[]];
  // Seven clicks a second and more, too few of them for the fuse.
  const clicks = [40, 40.15, 40.3, 40.45];
  for (let time = 40, was = full; time < 44; time += 0.05) {
    if (clicks[0]! <= time) part.tap!(click(20, 60, { clicked: 1000 * clicks.shift()! }), at(time));
    const now = light(time);
    if (was < 0.5 * full && now >= 0.5 * full) rises.push(time);
    was = now;
  }
  expect(rises.length).toBeGreaterThan(0);
  rises.slice(1).forEach((time, i) => expect(time - rises[i]!).toBeGreaterThan(0.89));
  // One that comes late was made in time: they are five within five seconds.
  const does = [60, 60.7, 61.4, 62.1, 66].map((time, i) => part.tap!(click(20, 60, { clicked: 60_000 + 700 * i }), at(time))); // prettier-ignore
  expect(does.at(-1)).toBe('light-fuse');
});

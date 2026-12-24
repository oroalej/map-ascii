import { expect, it } from 'vitest';
import { localMetricProjection } from '@atlas/shared';
import type { StreetFixture } from '../life/fixtures';
import { LampState } from '../life/lights';
import { letter } from '../shaders/drawings';
import {
  Fireflies,
  firefliesOut,
  FIREFLY,
  fireflyTrees,
  type FireflyScene,
  type FireflyTile,
} from './fireflies';
import { characterMeters, faded } from './ink';
import { marksAt } from './testing';
import type { LiveTouch } from './touches';

const TILE = { z: 16, x: 55194, y: 30237 };
const tileOf = (...records: number[][]): FireflyTile => ({
  tile: TILE,
  mesh: { shoreTrees: Float32Array.from(records.flat()) },
});
/** A bank with a tree every ten meters or so on it, 9 m from the water to the south of them. */
const BANK = tileOf(...Array.from({ length: 160 }, (_, i) => [20 + 25 * i, 2000, 4.5, 0, 9]));
/** One tree alone, in the middle of a patch that has some. */
const ALONE = tileOf([2000, 2000, 4.5, 0, 9]);
const lampAt = (tip: readonly [number, number], more = {}) =>
  ({ kind: 'streetlight', tip, base: tip, state: LampState.working, ...more }) as StreetFixture;

const sceneOf = (more: Partial<FireflyScene> = {}): FireflyScene => ({
  zoom: 20,
  bounds: [100, 0, 150, 60],
  tiles: [ALONE],
  fixtures: [],
  minutes: 20 * 60,
  night: 1,
  rain: 0,
  wind: 0.7,
  ...more,
});
/** Runs them from one second to another at 20 frames a second, and gives what each frame shows. */
function film(flies: Fireflies, from: number, to: number, more: Partial<FireflyScene> = {}) {
  const scene = sceneOf(more);
  const [wide, tall] = characterMeters({ at: [123.19, 13.62] }, scene);
  const frames = [];
  for (let i = Math.round(from * 20); i < to * 20; i++) {
    const live = flies.drawn(i * 50, scene);
    const of = (layer: LiveTouch['layer']) =>
      marksAt(live.filter((touch) => touch.layer === layer), i / 20, { wide, tall, night: 1 }); // prettier-ignore
    frames.push({ at: i / 20, over: of('over'), water: of('water') });
  }
  return frames;
}
/** All of them out, which takes a moment. */
const settled = (more: Partial<FireflyScene> = {}) => {
  const flies = new Fireflies();
  film(flies, 0, 6, more);
  return flies;
};
const lit = (frames: ReturnType<typeof film>) => frames.map(({ over }) => over.length);

it('has them in some of the trees, by neighbors, always the same ones', () => {
  const trees = fireflyTrees([BANK], []);
  expect(trees.length).toBeGreaterThan(10);
  expect(trees.length).toBeLessThan(0.4 * 160);
  const again = fireflyTrees(
    [{ ...BANK, mesh: { shoreTrees: BANK.mesh.shoreTrees!.slice() } }],
    [],
  );
  expect(again).toEqual(trees);
  // Others in between have none.
  const lngs = trees.map(({ at }) => at[0]).sort();
  const gaps = lngs.slice(1).map((lng, i) => (lng - lngs[i]!) * 108_000);
  expect(Math.max(...gaps)).toBeGreaterThan(50);
  expect(gaps.filter((gap) => gap < 35).length).toBeGreaterThan(5);
});

it('has none by a streetlight that burns', () => {
  const { at } = fireflyTrees([ALONE], [])[0]!;
  const away = (m: number) => localMetricProjection(at).from([m, 0]);
  const by = (...lamps: StreetFixture[]) => fireflyTrees([ALONE], lamps).length;
  expect(by(lampAt(away(18)))).toBe(0);
  expect(by(lampAt(away(22)))).toBe(1);
  // Switched off, without power or broken it leaves the tree dark.
  expect(by(lampAt(away(5), { out: true }), lampAt(away(5), { state: LampState.dead }))).toBe(1);
});

it('follows the hours of the evening, the rain and the wind', () => {
  const at = (hour: number, more = {}) =>
    firefliesOut({ minutes: (hour % 24) * 60, night: 1, rain: 0, wind: 0.7, ...more });
  for (const hour of [18.5, 20, 22.9]) expect(at(hour)).toBe(1);
  for (const hour of [25, 25.9]) {
    expect(at(hour)).toBeGreaterThan(0);
    expect(at(hour)).toBeLessThan(0.5);
  }
  for (const hour of [2, 5, 12, 17.7]) expect(at(hour)).toBe(0);
  // The menu's 18:00.
  expect(at(18)).toBeCloseTo(0.5);
  expect(at(20, { night: 0.4 })).toBe(0);
  expect(at(20, { rain: 1 })).toBe(0);
  const wet = at(20, { rain: 0.5 });
  expect(wet).toBeGreaterThan(0.3);
  expect(wet).toBeLessThan(0.7);
  expect(at(20, { wind: 0.25 })).toBe(1);
  const gusty = at(20, { wind: 1.4 });
  expect(gusty).toBeGreaterThan(0.1);
  expect(gusty).toBeLessThan(0.5);
});

it('blinks nearly in step, with a stray one between two beats at most', () => {
  const counts = lit(film(settled(), 6, 36));
  const most = Math.max(...counts);
  expect(most).toBeGreaterThanOrEqual(6);
  expect(most).toBeLessThanOrEqual(26);
  const few = counts.filter((count) => count <= 1).length / counts.length;
  expect(few).toBeGreaterThan(0.35);
  expect(few).toBeLessThan(0.65);
  // How often most of them come on: a beat takes 1.5 to 3 s.
  const beats = counts.filter((count, i) => count > most / 2 && counts[i - 1]! <= most / 2).length;
  expect(30 / beats).toBeGreaterThan(1.4);
  expect(30 / beats).toBeLessThan(3.2);
});

it('comes and goes by its character and color, over the crown, and shines by itself', () => {
  const frames = film(settled(), 6, 16);
  const marks = frames.flatMap(({ over }) => over);
  expect(new Set(marks.map(({ glyph }) => glyph))).toEqual(new Set(['.', ':', '*']));
  for (const { glyph, color, glows, across, down } of marks) {
    expect(glows).toBe(true);
    expect(color).toBe(faded(FIREFLY, '*:.'.indexOf(glyph)));
    // 4.5 m of crown, and a little more.
    expect(Math.abs(across)).toBeLessThan(15);
    expect(Math.abs(down)).toBeLessThan(9);
  }
  for (const { glyph } of frames.flatMap(({ water }) => water))
    expect(() => letter(glyph)).not.toThrow();
});

it('shows them dimmer in the water, over the bank from their tree', () => {
  const water = film(settled(), 6, 16).flatMap((frame) => frame.water);
  expect(water.length).toBeGreaterThan(20);
  for (const { down, color } of water) {
    expect(down).toBeGreaterThan(9);
    expect([faded(FIREFLY, 1), faded(FIREFLY, 2)]).toContain(color);
  }
  const inland = tileOf([2000, 2000, 4.5, 0, 20]);
  expect(film(settled({ tiles: [inland] }), 6, 16, { tiles: [inland] }).flatMap((f) => f.water)).toEqual([]); // prettier-ignore
});

it('comes one by one, and goes so when the hour or a lamp says so', () => {
  const flies = new Fireflies();
  const most = (from: number, more = {}) => Math.max(...lit(film(flies, from, from + 3, more)));
  expect(film(flies, 0, 0.2).every(({ over }) => !over.length)).toBe(true);
  film(flies, 0.2, 6);
  const full = most(6);
  const fixtures = [lampAt(flies.shown(6000)[0]!)];
  const leaving = most(9, { fixtures });
  expect(leaving).toBeGreaterThan(0);
  expect(leaving).toBeLessThanOrEqual(full);
  most(12, { fixtures });
  expect(most(15, { fixtures })).toBe(0);
  film(flies, 18, 24);
  expect(most(24)).toBeGreaterThan(full / 2);
  expect(flies.idle(1, 20)).toBe(false);
  film(flies, 27, 34, { rain: 1 });
  expect(flies.shown(34_000)).toEqual([]);
  film(flies, 34, 40);
  expect(flies.shown(40_000)).toHaveLength(1);
  film(flies, 40, 47, { minutes: 12 * 60, night: 0 });
  expect(flies.shown(47_000)).toEqual([]);
  // By day nothing of it is even asked for.
  expect(flies.idle(0, 20)).toBe(true);
  expect(flies.idle(1, 17)).toBe(true);
});

it('has no more than twelve trees in view, which stay the same as the map moves', () => {
  const flies = new Fireflies();
  const tiles = [BANK];
  const trees = fireflyTrees(tiles, []).map(({ at }) => at);
  const west = Math.min(...trees.map(([lng]) => lng)) - 0.0001;
  const see = (by: number, zoom = 18) => {
    const scene = sceneOf({ tiles, zoom, bounds: [west + by, 0, west + by + 0.004, 60] });
    const over = flies.drawn(0, scene).filter(({ layer }) => layer === 'over');
    return over.map(({ at }) => at[0]);
  };
  const first = see(0);
  expect(first).toHaveLength(12);
  const moved = see(0.002);
  expect(moved).toHaveLength(12);
  const [gone, still] = [first.filter((lng) => lng < west + 0.0018), first.filter((lng) => lng > west + 0.002)]; // prettier-ignore
  expect(gone.length * still.length).toBeGreaterThan(0);
  for (const lng of still) expect(moved).toContain(lng);
  for (const lng of gone) expect(moved).not.toContain(lng);
  // From further out they are not drawn.
  expect(see(0, 17.4)).toEqual([]);
  expect(see(0, 17.5)).toHaveLength(12);
});

/** Everyone's distance from the trunk, m. */
const far = (marks: { across: number; down: number }[]) => {
  const [wide, tall] = characterMeters({ at: [123.19, 13.62] }, { zoom: 20 });
  return marks.map(({ across, down }) => Math.hypot(across * wide, down * tall));
};

it('scatters from a click, dark at once and off, and comes home one by one', () => {
  const flies = settled();
  const at = flies.shown(6000)[0]!;
  const full = Math.max(...lit(film(flies, 6, 9)));
  flies.scatter({ at, radius: 2 }, 9000);
  expect(
    film(flies, 9, 9.35)
      .at(-1)!
      .over.map(({ glyph }) => glyph),
  ).toEqual([]);
  const fleeing = film(flies, 9.35, 11.3);
  expect(Math.max(...lit(fleeing))).toBeGreaterThan(full / 4);
  const reach = (from: number, to: number) =>
    Math.max(...far(film(flies, from, to).flatMap(({ over }) => over)), 0);
  expect(Math.max(...far(fleeing.flatMap(({ over }) => over)))).toBeGreaterThan(9);
  expect(flies.shown(12_000)).toEqual([]);
  expect(reach(11.3, 17)).toBe(0);
  const returning = lit(film(flies, 17, 21));
  const most = Math.max(...returning);
  expect(most).toBeGreaterThan(0);
  expect(most).toBeLessThan(full);
  expect(Math.max(...lit(film(flies, 27, 31)))).toBeGreaterThan(0.7 * full);
});

it('flees out of a light, away from its middle, and stays away while it is there', () => {
  const flies = settled();
  const tree = flies.shown(6000)[0]!;
  const { from } = localMetricProjection(tree);
  // To the west of the tree, whose rim it only just touches.
  const light = { at: from([-10, 0]), radius: 8 };
  expect(film(flies, 6, 6.05, { light: { at: from([-20, 0]), radius: 8 } })).toHaveLength(1);
  expect(flies.shown(9000)).toHaveLength(1);
  const fleeing = film(flies, 9, 11.5, { light }).filter(({ at }) => at > 10);
  const [wide] = characterMeters({ at: [123.19, 13.62] }, { zoom: 20 });
  const easts = fleeing.flatMap(({ over }) => over.map(({ across }) => across * wide));
  expect(easts.length).toBeGreaterThan(10);
  expect(easts.reduce((sum, x) => sum + x, 0) / easts.length).toBeGreaterThan(4);
  expect(Math.min(...easts)).toBeGreaterThan(-7);
  // It rests there for a minute, and nobody is back before it has been gone for 8 s.
  expect(Math.max(...lit(film(flies, 11.5, 70, { light })))).toBe(0);
  expect(Math.max(...lit(film(flies, 70, 77.9)))).toBe(0);
  expect(Math.max(...lit(film(flies, 78, 82)))).toBeGreaterThan(0);
  expect(Math.max(...lit(film(flies, 86, 90)))).toBeGreaterThanOrEqual(6);
});

it('is taken along by a gust, and does not start again for the ones already gone', () => {
  const flies = settled();
  const at = flies.shown(6000)[0]!;
  const gust = { lngLat: at, radiusM: 12, dir: [0, 1] as const };
  const [, tall] = characterMeters({ at: [123.19, 13.62] }, { zoom: 20 });
  const blown = film(flies, 9, 11.5, { gust }).filter(({ at }) => at > 10);
  const souths = blown.flatMap(({ over }) => over.map(({ down }) => down * tall));
  expect(souths.reduce((sum, y) => sum + y, 0) / souths.length).toBeGreaterThan(6);
  // A click on the tree a few seconds later finds it empty, and keeps them off for longer.
  flies.scatter({ at, radius: 2 }, 16_000);
  expect(Math.max(...lit(film(flies, 16, 23.9)))).toBe(0);
  expect(Math.max(...lit(film(flies, 31, 35)))).toBeGreaterThanOrEqual(6);
});

it('comes to a mouse that rests in the dark, circles it, and goes home from a fast move', () => {
  const flies = settled();
  const tree = flies.shown(6000)[0]!;
  const { from, to } = localMetricProjection(tree);
  const perPx = characterMeters({ at: [123.19, 13.62] }, { zoom: 20 })[0] / 7.2;
  /** Those who have come, m east and south of the tree; the mouse is so far east of it, by the time. */
  const guests = (start: number, end: number, east: (t: number) => number | undefined) => {
    const scene = sceneOf();
    const [wide, tall] = characterMeters({ at: [123.19, 13.62] }, scene);
    const frames = [];
    for (let i = Math.round(start * 20); i < end * 20; i++) {
      const x = east(i / 20);
      const mouse = x === undefined ? undefined : from([x, 0]);
      const live = flies.drawn(i * 50, { ...scene, mouse });
      const come = live.filter(({ id, layer }) => layer === 'over' && id < -1000);
      frames.push(
        come.flatMap((touch) => {
          const [east, north] = to(touch.at);
          const marks = marksAt([touch], i / 20, { wide, tall, night: 1 });
          return marks.map(({ across, down }) => [east + across * wide, down * tall - north]);
        }),
      );
    }
    return frames;
  };
  const off = (marks: number[][], x: number) => marks.map(([e, s]) => Math.hypot(e! - x, s!));
  expect(to(from([25, 0]))[0]).toBeCloseTo(25);
  // Not before it has rested, nor from too far away.
  expect(guests(6, 7.9, () => 25).flat()).toEqual([]);
  const coming = guests(7.9, 15, () => 25);
  expect(Math.min(...off(coming.slice(4, 12).flat(), 25))).toBeGreaterThan(12);
  const round = guests(15, 25, () => 25);
  const most = Math.max(...round.map(({ length }) => length));
  expect(most).toBeGreaterThanOrEqual(3);
  expect(most).toBeLessThanOrEqual(6);
  const apart = off(round.flat(), 25);
  expect(Math.max(...apart)).toBeLessThan(5);
  expect(apart.reduce((sum, d) => sum + d, 0) / apart.length).toBeGreaterThan(0.8);
  // They keep up with a slow one: 60 px a second.
  const slow = (t: number) => 25 - (t - 25) * 60 * perPx;
  expect(Math.max(...off(guests(25, 27, slow).at(-1)!, slow(27)))).toBeLessThan(6);
  const end = slow(27);
  // Dark for a moment, then off it and home.
  const quick = (t: number) => Math.min(end + 14, end + (t - 27) * 1500 * perPx);
  const fled = guests(27, 29, quick);
  expect(fled.slice(3, 6).flat()).toEqual([]);
  const home = guests(29, 34, () => undefined);
  expect(home.at(-1)).toEqual([]);
  expect(guests(34, 40, () => 60).flat()).toEqual([]);
  // With the light on the mouse is nowhere, and they leave it too.
  expect(guests(40, 50, () => 25).at(-1)!.length + guests(50, 51, () => 25).flat().length).toBeGreaterThan(0); // prettier-ignore
  expect(guests(51, 57, () => undefined).at(-1)).toEqual([]);
});

it('has them circle the mouse itself however a pen is rounded, far from their tree too', () => {
  const flies = settled();
  const { from, to } = localMetricProjection(flies.shown(6000)[0]!);
  const [mouse, scene] = [from([30, 0]), sceneOf({ zoom: 21 })];
  const [wide, tall] = characterMeters({ at: mouse }, scene);
  // drawings/agents.ts places a touch exactly, and what it draws by the size of its pen.
  const off: [number, number][] = [];
  for (let i = 120; i < 600; i++)
    for (const touch of flies.drawn(i * 50, { ...scene, mouse })) {
      if (touch.id > -1000 || i < 300) continue;
      const [east, north] = to(touch.at);
      const pen = { wide: wide * 1.029, tall: tall * 1.029, night: 1 };
      for (const { across, down } of marksAt([touch], i / 20, pen))
        off.push([(east - 30) / wide + across, -north / tall + down]);
    }
  expect(off.length).toBeGreaterThan(300);
  for (const axis of [0, 1] as const)
    expect(Math.abs(off.reduce((sum, at) => sum + at[axis], 0) / off.length)).toBeLessThan(1);
});

import { expect, it } from 'vitest';
import { LampState } from '../life/lights';
import type { LampFixture } from '../power/lamps';
import type { Pen } from '../touch/touches';
import { HERE, metersTo, placeAt, sceneOn } from './frog-testing';
import { Wildlife } from './index';
import type { WildScene } from './scene';
import { flightEvening, flightNow, Termites, TERMITES } from './termites';

/** A streetlight so many m east and south of `HERE`. */
const lampAt = (east: number, south: number, over: Partial<LampFixture> = {}): LampFixture => {
  const at = placeAt(east, south);
  return {
    ...{ kind: 'streetlight', base: at, tip: at, roadCenter: at, forward: at, right: at, seed: 0 },
    state: LampState.working,
    ...over,
  };
};
const LAMP = lampAt(0, 0);
const START = 1_790_000_000;
const MAY = { months: Array<number>(12).fill(1), month: 5, chosen: false, day: 1, seed: 1 };
const VIEW = sceneOn(() => 'paving', {
  ...{ zoom: 20, wide: 0.5, lit: true, sunAltitude: -9, minutes: 18 * 60, size: [300, 200] },
  ...{ fixtures: [LAMP], flights: MAY, burns: ({ out }) => !out },
});
/** An evening of theirs, `at` s in. */
const dusk = (at: number, over: Partial<WildScene> = {}): WildScene => ({
  ...VIEW,
  ...{ clock: at, time: START + at },
  ...over,
});
/** A view that is so large, and so many m further east. */
const boundsOf = (size: [number, number], east = 0) =>
  sceneOn(() => 'paving', { size, middle: [east, 0] }).bounds;
const NOON: Partial<WildScene> = { sunAltitude: 60, minutes: 12 * 60, lit: false };

type Mark = { glyph: string; x: number; y: number; color: number };
/** What is drawn of them, m from `HERE`: over everything, or on the ground. */
function drawn(termites: Termites | Wildlife, scene: WildScene, layer = 'over'): Mark[] {
  const touches = (termites.update(scene) as { touches?: Wildlife['touches'] }).touches;
  return marksOf(touches ?? (termites as Wildlife).touches ?? [], scene, layer);
}
function marksOf(touches: Wildlife['touches'], { wide, tall }: WildScene, layer = 'over'): Mark[] {
  return touches.flatMap(({ layer: on, at, age, draw }) => {
    const marks: Mark[] = [];
    const [east, south] = metersTo(at);
    const mark: Pen['mark'] = (glyph, x, y, color) =>
      marks.push({ glyph, x: east + x * wide, y: south + y * tall, color });
    if (on === layer) draw?.({ age, wide, tall, night: 1, mark } as Pen);
    return marks;
  });
}
const near = (marks: readonly Mark[], [x, y]: readonly [number, number], m: number) =>
  marks.filter((mark) => Math.hypot(mark.x - x, mark.y - y) < m).length;
/** Plays it on from one second to another, some frames a second. */
function play(
  termites: Termites,
  [from, to]: readonly [number, number],
  scene: (at: number) => WildScene,
  fps = 20,
) {
  for (let i = 1; i <= (to - from) * fps; i++) termites.update(scene(from + i / fps));
}

it('flies as many evenings a month as its share, the same ones for everybody', () => {
  const months = [0, 0, 0.05, 0.2, 0.6, 0.7, 0.5, 0.3, 0.2, 0.1, 0.05, 0];
  const on = (month: number, seed = 7) =>
    Array.from({ length: 2000 }, (_, day) =>
      flightEvening({ months, month, chosen: false, day: 20_000 + day, seed }),
    );
  for (const month of [1, 4, 6, 10])
    expect(on(month).filter(Boolean).length / 2000).toBeCloseTo(months[month - 1]!, 1);
  expect(on(6)).toEqual(on(6));
  expect(on(6)).not.toEqual(on(6, 8));
  // A month that is picked by hand shows what it is picked for, unless they hardly ever fly in it.
  const picked = (month: number) =>
    Array.from({ length: 50 }, (_, day) =>
      flightEvening({ months, month, chosen: true, day, seed: 7 }),
    );
  expect(picked(6).every(Boolean)).toBe(true);
  expect(picked(10).every(Boolean)).toBe(false);
  expect(picked(1).some(Boolean)).toBe(false);
  expect(flightEvening({ month: 6, chosen: true, day: 1, seed: 7 })).toBe(false);
});

it('comes with the dusk for some two hours, and not in the rain', () => {
  const out = (sunAltitude: number, over = {}) =>
    flightNow({ evening: true, sunAltitude, minutes: 18 * 60, rain: 0, ...over });
  expect([0, -2, -3, -4, -9.3, -22, -25, -28, -40].map((sun) => out(sun))).toEqual([0, 0, 0.5, 1, 1, 1, 0.5, 0, 0]); // prettier-ignore
  expect(out(-9, { minutes: 5 * 60 })).toBe(0);
  expect(out(-9, { evening: false })).toBe(0);
  expect([0.1, 0.3, 0.4, 1].map((rain) => out(-9, { rain }))).toEqual([1, expect.closeTo(0.5), 0, 0]); // prettier-ignore
});

it('is only round lamps that burn', () => {
  const dead = lampAt(-60, 0, { state: LampState.dead });
  const flickers = lampAt(60, 0, { state: LampState.flicker });
  const late = lampAt(0, 60, { seed: 31 });
  const fixtures = [LAMP, dead, flickers, late, lampAt(0, -60, { out: true })];
  const burns = ({ out, seed }: LampFixture) => !out && seed < 31;
  const termites = new Termites();
  const marks = drawn(termites, dusk(0, { fixtures, burns }));
  const at = (x: number, y: number) => near(marks, [x, y], 15);
  expect([at(0, 0), at(60, 0)].every((count) => count > 5)).toBe(true);
  expect(at(0, 0) + at(60, 0)).toBe(marks.length);
  expect(termites.swarms.map(({ at }) => at)).toEqual([LAMP.tip, flickers.tip]);
  // Nor where the map shows no lamps, in a month without them, or from high up.
  for (const none of [{ lit: false }, { flights: { ...MAY, months: undefined } }, { zoom: 16.5 }])
    expect(drawn(new Termites(), dusk(0, none))).toEqual([]);
});

it('has as many as there is room for: a clump from afar, and a cloud from close by', () => {
  const street = Array.from({ length: 60 }, (_, i) => lampAt(30 * (i % 10) - 135, 30 * Math.floor(i / 10) - 75)); // prettier-ignore
  const bounds = boundsOf([330, 220]);
  const at = (zoom: number, wide: number) => {
    const scene = dusk(0, { zoom, wide, tall: 1.65 * wide, fixtures: street, bounds });
    const termites = new Termites();
    const { touches = [], seen } = termites.update(scene);
    expect(seen).toEqual(['termites']);
    expect(termites.swarms).toHaveLength(TERMITES.lamps);
    const swarms = touches
      .filter(({ layer }) => layer === 'over')
      .map((touch) => marksOf([touch], scene).length);
    return { swarms, all: swarms.reduce((a, b) => a + b) };
  };
  const far = at(17, 3.5);
  expect(Math.max(...far.swarms)).toBeGreaterThanOrEqual(4);
  expect(Math.max(...far.swarms)).toBeLessThanOrEqual(9);
  const one = marksOf(new Termites().update(dusk(0)).touches!, dusk(0)).length;
  expect(one).toBeGreaterThan(10);
  expect(one).toBeLessThanOrEqual(TERMITES.count);
  // However many lamps are in view, only so many marks are.
  for (const [zoom, wide] of [[18, 1.8], [19, 0.95], [20, 0.48], [21, 0.25]] as const) expect(at(zoom, wide).all).toBeLessThanOrEqual(TERMITES.marks.air); // prettier-ignore
  // Some lamps have only a few.
  const { swarms } = at(19.5, 0.7);
  expect(Math.min(...swarms)).toBeLessThan(0.5 * Math.max(...swarms));
});

it('keeps off the lamp itself, is thickest close to it, and dims into the dark', () => {
  const termites = new Termites();
  const all = [0, 7, 14, 21, 28].flatMap((at) => {
    termites.update(dusk(at));
    return drawn(termites, dusk(at));
  });
  const off = ({ x, y }: Mark) => Math.hypot(x, y);
  expect(Math.min(...all.map(off))).toBeGreaterThan(0.7);
  expect(all.filter((mark) => off(mark) < 3).length).toBeGreaterThan(0.4 * all.length);
  expect(all.filter((mark) => off(mark) > 7).length).toBeLessThan(0.15 * all.length);
  expect(Math.max(...all.map(off))).toBeLessThan(14);
  const red = (from: number, to: number) => {
    const some = all.filter((mark) => off(mark) >= from && off(mark) < to);
    return some.reduce((sum, { color }) => sum + (color >> 16), 0) / some.length;
  };
  expect(red(0, 2.5)).toBeGreaterThan(red(5, 9) + 20);
});

it('gathers when the evening comes, and is gone soon after it', () => {
  const termites = new Termites();
  play(termites, [-2, 0], (at) => dusk(at, NOON), 5);
  const count = (at: number, over = {}) => drawn(termites, dusk(at, over)).length;
  expect(count(0.05)).toBeLessThan(3);
  play(termites, [0.05, 3], dusk);
  const some = count(3);
  play(termites, [3, 10], dusk);
  const all = count(10);
  expect(some).toBeGreaterThan(0);
  expect(some).toBeLessThan(0.7 * all);
  // From an earlier frame's list to the next nothing has changed.
  const { swarms } = termites;
  expect(swarms).toMatchObject([{ key: LAMP.tip.join(), at: LAMP.tip }]);
  play(termites, [10, 12], dusk);
  expect(termites.swarms).toBe(swarms);
  play(termites, [12, 15.2], (at) => dusk(at, { rain: 1 }));
  expect(count(15.2, { rain: 1 })).toBe(0);
  expect(termites.swarms).toEqual([]);
  play(termites, [15.2, 30], (at) => dusk(at, { rain: 1 }));
  expect(termites.update(dusk(30, { rain: 1 }))).toEqual({});
});

it('is there already at a lamp that comes into view, and stays with it as the map moves', () => {
  const [left, right] = [lampAt(-100, 0), lampAt(100, 0)];
  const fixtures = [left, right];
  const look = (at: number, x: number) => dusk(at, { fixtures, bounds: boundsOf([120, 80], x) });
  const termites = new Termites();
  expect(near(drawn(termites, look(0, -80)), [-100, 0], 15)).toBeGreaterThan(5);
  expect(termites.swarms).toHaveLength(1);
  const more = drawn(termites, look(0.05, 80));
  expect(near(more, [100, 0], 15)).toBe(more.length);
  expect(more.length).toBeGreaterThan(5);
});

it('moves to the next lamp when its own goes out, and comes back to it', () => {
  const next = lampAt(35, 0);
  const lamps = (out?: true) => [{ ...LAMP, ...(out && { out }) }, next, lampAt(90, 0)];
  const [lit, dark] = [lamps(), lamps(true)];
  const termites = new Termites();
  const on = (at: number) => dusk(at, { fixtures: lit });
  const off = (at: number) => dusk(at, { fixtures: dark });
  play(termites, [0, 1], on);
  const before = drawn(termites, on(1));
  const [home, there] = [near(before, [0, 0], 14), near(before, [35, 0], 14)];
  expect(home).toBeGreaterThan(5);
  // On their way, over the street between the two.
  let between = 0;
  for (let at = 1.05; at < 5.2; at += 0.05) {
    const marks = drawn(termites, off(at));
    between = Math.max(between, near(marks, [17.5, 0], 6));
    if (at < 4) expect(marks.length).toBeGreaterThan(0.8 * before.length);
  }
  expect(between).toBeGreaterThan(home / 4);
  const moved = drawn(termites, off(5.25));
  expect(near(moved, [0, 0], 14)).toBe(0);
  expect(near(moved, [35, 0], 14)).toBeGreaterThan(there);
  play(termites, [5.25, 20], off);
  expect(termites.swarms.map(({ at }) => at)).not.toContainEqual(LAMP.tip);
  play(termites, [20, 30], on);
  expect(near(drawn(termites, on(30)), [0, 0], 14)).toBeGreaterThan(0.7 * home);
});

it('scatters into the dark when no other lamp is near', () => {
  const [lit, dark] = [[LAMP, lampAt(80, 0)], [{ ...LAMP, out: true as const }, lampAt(80, 0)]]; // prettier-ignore
  const termites = new Termites();
  play(termites, [0, 1], (at) => dusk(at, { fixtures: lit }));
  play(termites, [1, 4.2], (at) => dusk(at, { fixtures: dark }));
  const marks = drawn(termites, dusk(4.2, { fixtures: dark }));
  expect(near(marks, [0, 0], 40)).toBe(0);
  expect(near(marks, [80, 0], 14)).toBeGreaterThan(5);
});

it('bursts apart where the visitor clicks, and closes in again', () => {
  const spread = (marks: Mark[]) =>
    marks.reduce((sum, { x, y }) => sum + Math.hypot(x, y), 0) / marks.length;
  const [calm, poked] = [new Termites(), new Termites()];
  for (const one of [calm, poked]) play(one, [0, 1], dusk);
  poked.poke(placeAt(0.5, 0.5));
  for (const one of [calm, poked]) play(one, [1, 1.4], dusk);
  expect(spread(drawn(poked, dusk(1.4)))).toBeGreaterThan(spread(drawn(calm, dusk(1.4))) + 2);
  for (const one of [calm, poked]) play(one, [1.4, 4.4], dusk);
  expect(spread(drawn(poked, dusk(4.4)))).toBeCloseTo(spread(drawn(calm, dusk(4.4))), 0);
  // One far away is nothing to them.
  poked.poke(placeAt(30, 0));
  for (const one of [calm, poked]) play(one, [4.4, 4.7], dusk);
  expect(spread(drawn(poked, dusk(4.7)))).toBeCloseTo(spread(drawn(calm, dusk(4.7))), 0);
});

it('never changes all at once, nor any of them more than some six times a second', () => {
  const termites = new Termites();
  const fps = 30;
  let was = drawn(termites, dusk(0));
  const changes = was.map(() => 0);
  let most = 0,
    farthest = 0;
  for (let i = 1; i <= 2 * fps; i++) {
    const is = drawn(termites, dusk(i / fps));
    // One that comes or goes shifts the list, which says nothing of the others.
    if (is.length === was.length) {
      const turned = is.map(({ glyph }, k) => glyph !== was[k]!.glyph);
      turned.forEach((yes, k) => (changes[k]! += +yes));
      most = Math.max(most, turned.filter(Boolean).length / is.length);
      const jumps = is.map(({ x, y }, k) => Math.hypot(x - was[k]!.x, y - was[k]!.y)).sort((a, b) => a - b); // prettier-ignore
      farthest = Math.max(farthest, jumps[Math.floor(0.9 * jumps.length)]!);
    }
    was = is;
  }
  expect(Math.max(...changes)).toBeLessThanOrEqual(2 * 6 + 1);
  expect(most).toBeLessThan(0.5);
  // They fly from place to place, and do not hop.
  expect(farthest).toBeLessThan(0.5);
});

it('leaves more and more wings on the ground, up to a point, and pairs that walk off', () => {
  const termites = new Termites();
  play(termites, [-1, 0], (at) => dusk(at, NOON), 5);
  /** What lies there, and the two pairs, which are drawn last. */
  const ground = (at: number) => {
    const all = drawn(termites, dusk(at), 'ground');
    return { wings: all.slice(0, -4), pairs: all.slice(-4) };
  };
  play(termites, [0, 60], dusk, 10);
  const few = ground(60).wings.length;
  play(termites, [60, 300], dusk, 10);
  const { wings, pairs } = ground(300);
  expect(few).toBeGreaterThan(0);
  expect(wings.length).toBeGreaterThan(2 * few);
  expect(wings.length).toBeLessThanOrEqual(TERMITES.wings.count);
  expect([...wings, ...pairs].every(({ x, y }) => Math.hypot(x, y) < 7)).toBe(true);
  play(termites, [300, 320], dusk, 10);
  const later = ground(320);
  // A few of them more than before would be no surprise, but none has moved.
  expect(later.wings.slice(0, wings.length)).toEqual(wings);
  // The pairs have gone on, each right behind the other.
  later.pairs.forEach(({ x, y }, i) => {
    const gone = Math.hypot(x - pairs[i]!.x, y - pairs[i]!.y);
    expect(gone).toBeGreaterThan(0.3);
    expect(gone).toBeLessThan(5);
  });
  const [first, second] = later.pairs as [Mark, Mark];
  expect(Math.hypot(first.x - second.x, first.y - second.y)).toBeLessThan(1);
  // From farther off there is nothing to see of them.
  expect(drawn(termites, dusk(320.1, { wide: 1.2, tall: 2 }), 'ground')).toEqual([]);
});

it('adds nobody to the agents, and says which lamps have some', () => {
  const agents = [{ kind: 'person', lng: HERE[0], lat: HERE[1], flap: 0 } as const];
  const wild = new Wildlife();
  const scene = dusk(0, { agents });
  expect(wild.update(scene)).toBe(agents);
  expect(wild.seen).toContain('termites');
  expect(wild.lampSwarms).toHaveLength(1);
  const { strength } = wild.lampSwarms[0]!;
  expect(strength).toBeGreaterThan(0);
  expect(strength).toBeLessThanOrEqual(1);
  wild.update({ ...scene, past: true });
  const { lampSwarms } = wild;
  expect(lampSwarms).toEqual([]);
  wild.update(dusk(1, { agents, quiet: true }));
  expect(wild.lampSwarms).toBe(lampSwarms);
});

import { expect, it } from 'vitest';
import { PLACE_CODES } from '../life/geometry';
import type { LngLatBounds } from '../life/procession';
import type { VisibleAgent } from '../life/simulate';
import { marksAt } from '../touch/testing';
import { Wildlife } from './index';
import { riverOn } from './fishing-testing';
import { metersTo, placeAt, sceneOn } from './frog-testing';
import type { Wild, WildCue, WildScene } from './scene';
import { Wallow } from './wallow';
import { Step } from './wallow-habits';
import { WallowSites, type Site } from './wallow-sites';

const FPS = 30;
/** A river among fields, with herds in the water and in the mud, one with an egret, all out of each other's view. */
const river = riverOn({ degrees: 146 });
river.tile.life.places = Float32Array.of(2000, 2000, PLACE_CODES.indexOf('farm'), 9000, 0);
const whole = sceneOn(river.land, { size: [360, 360], tiles: [river.tile], wide: 0.5 });
const sites = (() => {
  const all = new WallowSites();
  all.update([river.tile]);
  return all.within(whole.bounds, Infinity)!;
})();
const placeOf = ({ lng, lat }: { lng: number; lat: number }) => [lng, lat] as const;
const siteWith = (is: (site: Site) => boolean) => metersTo(placeOf(sites.find(is)!));
const WET = siteWith(({ pool, egret, bathers }) => !pool && egret === undefined && bathers.length > 1); // prettier-ignore
const MUD = siteWith(({ pool }) => !!pool);
const BIRD = siteWith(({ pool, egret }) => !pool && egret !== undefined);
const viewOf = (middle: readonly [number, number], more: Parameters<typeof sceneOn>[1] = {}) =>
  sceneOn(river.land, { size: [60, 40], middle: [...middle], tiles: [river.tile], wide: 0.5, minutes: 13 * 60, ...more }); // prettier-ignore

/** What is in view so many meters round a place: two thirds as much up and down. */
const boundsOf = ([x, y]: readonly [number, number], size: number): LngLatBounds => [
  ...placeAt(x - size / 2, y + size / 3),
  ...placeAt(x + size / 2, y - size / 3),
];
/** The first frames of a view, in which it is gone through bit by bit. */
function settled(wallow: Wallow, scene: WildScene): Wild {
  for (let i = 0; i < 60; i++) wallow.update(scene);
  return wallow.update(scene);
}
/** Someone who watches: `play` takes the scene on by so many seconds, and hands out each frame. */
function watch(middle: readonly [number, number], over: Partial<WildScene> = {}) {
  const wallow = new Wallow();
  let scene: WildScene = { ...viewOf(middle), clock: 100, ...over };
  let wild = settled(wallow, scene);
  const play = (
    seconds: number,
    more: Partial<WildScene> = {},
    each: (wild: Wild, scene: WildScene) => void = () => {},
  ): Wild => {
    scene = { ...scene, ...more };
    for (let i = 0; i < Math.max(1, Math.round(seconds * FPS)); i++) {
      scene = { ...scene, clock: scene.clock + 1 / FPS };
      wild = wallow.update(scene);
      each(wild, scene);
    }
    return wild;
  };
  return { wallow, play, first: wild };
}
const bathersOf = ({ added = [] }: Wild) => added.filter(({ bathes }) => bathes !== undefined);
const birdsOf = ({ added = [] }: Wild) => added.filter(({ kind }) => kind === 'bird');
const apart = (a: VisibleAgent, b: VisibleAgent) => {
  const [[ax, ay], [bx, by]] = [metersTo(placeOf(a)), metersTo(placeOf(b))];
  return Math.hypot(ax - bx, ay - by);
};
/** Which way one looks, radians from east to south. */
const wayOf = (agent: VisibleAgent) => {
  const [[x, y], [u, v]] = [metersTo(placeOf(agent)), metersTo(agent.ahead!)];
  return Math.atan2(v - y, u - x);
};
const turned = (from: number, to: number) => Math.abs(Math.atan2(Math.sin(to - from), Math.cos(to - from))); // prettier-ignore

it('is there on hot afternoons only, and not in the rain', () => {
  const count = (more: Partial<WildScene>) => bathersOf(watch(WET, more).first).length;
  expect(count({ minutes: 13 * 60 })).toBeGreaterThan(1);
  expect(count({ minutes: 16 * 60, sunAltitude: 22 })).toBeGreaterThan(1);
  for (const none of [
    { minutes: 9 * 60 },
    { minutes: 17 * 60, sunAltitude: 9 },
    { minutes: 13 * 60, sunAltitude: 8 },
    { minutes: 20 * 60, sunAltitude: -30 },
    { minutes: 13 * 60, rain: 0.5 },
    { minutes: 13 * 60, rush: 1 },
    { minutes: 13 * 60, wide: 2.4 },
    { minutes: 13 * 60, tiles: [] },
  ])
    expect(count(none)).toBe(0);
});

it('lies in the same place for every visitor, a few at most however much is in view', () => {
  const [mine, yours] = [watch(WET), watch(WET, { clock: 4000 })].map(({ first }) => bathersOf(first)); // prettier-ignore
  expect(mine!.map(({ drawSeed }) => drawSeed)).toEqual(yours!.map(({ drawSeed }) => drawSeed));
  mine!.forEach((one, i) => expect(apart(one, yours![i]!)).toBeLessThan(0.4));
  const all = bathersOf(settled(new Wallow(), { ...whole, minutes: 13 * 60, wide: 1.6 }));
  expect(sites.length).toBeGreaterThan(2);
  expect(all.length).toBeGreaterThan(1);
  expect(all.length).toBeLessThanOrEqual(6);
  for (const { fieldLabel, known, inspectionId, drawSeed } of all) {
    expect(fieldLabel).toContain('(simulated)');
    expect(known).toBe('bathers');
    expect(inspectionId).toBeUndefined();
    expect(drawSeed).toBeLessThan(0);
  }
});

it('neither comes nor goes in view as the map is moved along the river', () => {
  const wallow = new Wallow();
  const view = viewOf(river.at(0, 0));
  settled(wallow, { ...view, bounds: boundsOf(river.at(30, 0), 60), clock: 100 });
  let last = new Map<number, VisibleAgent>();
  let came = 0;
  for (let i = 0; i <= 1200; i++) {
    const down = 30 + (i / 1200) * 230;
    const scene = { ...view, bounds: boundsOf(river.at(down, 0), 60), clock: 100 + i / FPS };
    const now = new Map(bathersOf(wallow.update(scene)).map((one) => [one.drawSeed!, one]));
    const [west, south, east, north] = scene.bounds;
    const seen = ({ lng, lat }: VisibleAgent) => lng > west && lng < east && lat > south && lat < north; // prettier-ignore
    for (const [id, one] of now)
      if (last.has(id)) expect(apart(one, last.get(id)!)).toBeLessThan(0.02);
      else if (i) {
        came++;
        expect(seen(one)).toBe(false);
      }
    for (const [id, one] of last) if (!now.has(id)) expect(seen(one)).toBe(false);
    last = now;
  }
  expect(came).toBeGreaterThan(2);
});

it('keeps whoever is in view as the map zooms, until they would be a speck', () => {
  const { play, first } = watch(WET);
  const ids = bathersOf(first).map(({ drawSeed }) => drawSeed);
  for (let size = 60, wide = 0.5; wide < 2; size *= 1.05, wide *= 1.05) {
    const bounds = boundsOf(WET, size);
    const now = bathersOf(play(1 / FPS, { bounds, wide }));
    expect(now.map(({ drawSeed }) => drawSeed)).toEqual(expect.arrayContaining(ids));
  }
  expect(play(1 / FPS, { wide: 2.1 })).toEqual({});
});

it('neither comes nor goes in view with the hour or the rain, not even as it gets dark', () => {
  const early = watch(WET, { minutes: 11 * 60 });
  expect(early.play(2, { minutes: 11 * 60 + 3 }).added).toBeUndefined();
  for (let minutes = 11 * 60 + 3; minutes < 12 * 60; minutes += 3)
    expect(early.play(0.1, { minutes }).added).toBeUndefined();

  const late = watch(WET, { minutes: 16 * 60 + 10, sunAltitude: 20 });
  const count = bathersOf(late.first).length;
  for (let minutes = 16 * 60 + 10; minutes < 20 * 60; minutes += 3)
    expect(
      bathersOf(late.play(0.1, { minutes, sunAltitude: (17 * 60 - minutes) / 4, rain: 1 })),
    ).toHaveLength(count);
  // Whoever looks away finds nobody there after that.
  late.play(0.1, { bounds: boundsOf(river.at(400, 0), 60) });
  expect(late.play(1, { bounds: boundsOf(WET, 60) })).toEqual({});
});

it('follows whoever turns the time, and whoever comes back to the page', () => {
  const { play, wallow } = watch(WET, { minutes: 9 * 60 });
  expect(bathersOf(play(1))).toHaveLength(0);
  const there = bathersOf(play(0.1, { minutes: 14 * 60 }));
  expect(there.length).toBeGreaterThan(1);
  expect(bathersOf(play(0.1, { minutes: 21 * 60, sunAltitude: -35 }))).toHaveLength(0);
  expect(bathersOf(play(0.1, { minutes: 14 * 60, sunAltitude: 40 }))).toHaveLength(there.length);
  // A clock that stood still, went back or jumped ahead leaves nothing of a splash behind.
  for (const clock of [50, 50, 5000]) {
    wallow.poke(placeOf(there[0]!));
    play(0.5);
    const wild = wallow.update({ ...viewOf(WET), clock });
    expect(bathersOf(wild)).toHaveLength(there.length);
    expect(wild.touches!.some(({ layer }) => layer === 'over')).toBe(false);
  }
});

it('dozes: it hardly moves, breathes, flicks an ear, looks round, and heaves itself about now and then', () => {
  const { play, first } = watch(WET);
  const [was] = bathersOf(first);
  const steps = new Set<number>();
  const cues: WildCue[] = [];
  let last = was!;
  play(90, {}, (wild) => {
    const [one] = bathersOf(wild);
    for (const { bathes } of bathersOf(wild)) steps.add(bathes!);
    expect(apart(one!, last)).toBeLessThan(0.02);
    expect(apart(one!, was!)).toBeLessThan(0.4);
    expect(turned(wayOf(one!), wayOf(was!))).toBeLessThan(1e-3);
    cues.push(...(wild.cues ?? []));
    last = one!;
  });
  expect(steps).toEqual(new Set(Object.values(Step)));
  // The heave is heard, and answers nobody.
  expect(cues.length).toBeGreaterThan(2);
  for (const { kind, asked } of cues) expect([kind, asked]).toEqual(['flop', undefined]);
});

it('hardly stirs the water at rest, and splashes when it is clicked', () => {
  const { play, wallow, first } = watch(WET);
  const drawn = (wild: Wild) =>
    marksAt(wild.touches!, 0, { wide: 0.5, tall: 0.83 }).filter(({ glyph }) => glyph !== ' ');
  const calm: number[] = [];
  // Between the times it heaves about by itself.
  play(60, {}, (wild) => {
    if (!wild.touches!.some(({ layer }) => layer === 'over')) calm.push(drawn(wild).length);
  });
  calm.sort((a, b) => a - b);
  expect(calm[calm.length >> 1]).toBeLessThan(20);

  const herd = bathersOf(first);
  const cues: (WildCue & { after: number })[] = [];
  let most = 0;
  let after = 0;
  wallow.poke(placeOf(herd[0]!));
  const now = play(1 / FPS, {}, (wild) => cues.push(...(wild.cues ?? []).map((cue) => ({ ...cue, after })))); // prettier-ignore
  expect(bathersOf(now)[0]!.bathes).toBe(Step.heaves);
  play(3, {}, (wild) => {
    after += 1 / FPS;
    most = Math.max(most, drawn(wild).length);
    cues.push(...(wild.cues ?? []).map((cue) => ({ ...cue, after })));
    // Drops are in the air, over everybody, for no longer than it takes them to fall.
    if (wild.touches!.some(({ layer }) => layer === 'over')) expect(after).toBeLessThan(1.4);
  });
  expect(most).toBeGreaterThan(70);
  const asked = cues.filter(({ id }) => id === herd[0]!.drawSeed);
  expect(asked.map(({ kind, asked }) => [kind, asked])).toEqual([['flop', true], ['snort', true]]); // prettier-ignore
  expect(asked[0]!.after).toBe(0);
  expect(asked[1]!.after).toBeGreaterThan(0.3);
  for (const { id, asked } of cues) if (id !== herd[0]!.drawSeed) expect(asked).toBeUndefined();
});

it('answers only a click on its back, once each, and rolls right over at the next', () => {
  const { play, wallow, first } = watch(WET);
  const [one] = bathersOf(first);
  const [east, south] = metersTo(placeOf(one!));
  const flops = (seconds: number) => {
    let count = 0;
    play(seconds, {}, ({ cues = [] }) => {
      count += cues.filter(({ kind, asked }) => kind === 'flop' && asked).length;
    });
    return count;
  };
  wallow.poke(placeAt(east + 9, south - 9));
  expect(flops(1)).toBe(0);
  wallow.poke(placeOf(one!));
  expect(flops(0.1)).toBe(1);
  // The second half of a double click.
  wallow.poke(placeOf(one!));
  expect(flops(0.9)).toBe(0);
  wallow.poke(placeOf(one!));
  let last = wayOf(one!);
  play(2.5, {}, (wild) => {
    const way = wayOf(bathersOf(wild)[0]!);
    expect(turned(last, way)).toBeLessThan(0.15);
    last = way;
  });
  expect(turned(last, wayOf(one!))).toBeCloseTo(Math.PI, 2);
});

it('asks for more frames only for a splash that is in the view', () => {
  const [x, y] = metersTo(placeOf(bathersOf(watch(WET).first)[0]!));
  for (const [out, seen] of [
    [5, true],
    [12, false],
  ] as const) {
    const { play, wallow } = watch([x + 30 + out, y]);
    wallow.poke(placeAt(x, y));
    const { fastest = 0, added } = play(0.1);
    expect(added!.length).toBeGreaterThan(0);
    expect(fastest > 0).toBe(seen);
  }
});

it('turns its head to the cursor beside it', () => {
  const { play, first } = watch(WET);
  const [one] = bathersOf(first);
  const [[x, y], way] = [metersTo(placeOf(one!)), wayOf(one!)];
  const beside = (side: number) => placeAt(x - Math.sin(way) * 3 * side, y + Math.cos(way) * 3 * side); // prettier-ignore
  for (const [side, step] of [
    [1, Step.right],
    [-1, Step.left],
  ] as const) {
    play(2.5, { cursor: beside(side) });
    const seen: number[] = [];
    play(1, {}, (wild) => seen.push(bathersOf(wild)[0]!.bathes!));
    expect(seen).toContain(step);
  }
});

it('scares the egret off its back, which flies out of the view without leaving its place in the list', () => {
  const { play, wallow, first } = watch(BIRD);
  const carrier = bathersOf(first).findIndex(({ rider }) => rider);
  expect(carrier).toBeGreaterThanOrEqual(0);
  expect(birdsOf(first)).toHaveLength(0);
  wallow.poke(placeOf(bathersOf(first)[carrier]!));
  let [last, frames] = [bathersOf(first)[carrier]!, 0];
  play(16, {}, (wild) => {
    const bathers = bathersOf(wild);
    expect(bathers.some(({ rider }) => rider)).toBe(false);
    expect(wild.added!.slice(0, bathers.length)).toEqual(bathers);
    const [bird] = birdsOf(wild);
    if (!bird) return;
    expect(bird.bird!.species).toBe('egret');
    expect(wild.fastest).toBeGreaterThan(5);
    expect(apart(bird, last)).toBeLessThan(frames++ ? 0.25 : 0.7);
    last = bird;
  });
  expect(frames).toBeGreaterThan(3 * FPS);
  // It is out of the view before it is gone.
  const [east, south] = metersTo(placeOf(last));
  expect(Math.max(Math.abs(east - BIRD[0]) - 30, Math.abs(south - BIRD[1]) - 20)).toBeGreaterThan(5); // prettier-ignore
  expect(birdsOf(play(0.1))).toHaveLength(0);
});

it('keeps the egret in the air as the map is moved on after it, away from the herd', () => {
  const { play, wallow, first } = watch(BIRD);
  wallow.poke(placeOf(bathersOf(first).find(({ rider }) => rider)!));
  let [x, y] = metersTo(placeOf(birdsOf(play(3))[0]!));
  for (let i = 0; i < 8 * FPS; i++) {
    const [bird] = birdsOf(play(1 / FPS, { bounds: boundsOf([x, y], 60) }));
    expect(bird).toBeDefined();
    [x, y] = metersTo(placeOf(bird!));
  }
  expect(Math.hypot(x - BIRD[0], y - BIRD[1])).toBeGreaterThan(48);
});

it('keeps its splash in the mud, in a pool that lies under it', () => {
  const { play, wallow, first } = watch(MUD);
  const [one] = bathersOf(first);
  expect(one!.kind).toBe('person');
  expect(one!.fieldLabel).toContain('mud');
  wallow.poke(placeOf(one!));
  play(3, {}, ({ touches, added }) => {
    expect(added!.length).toBeGreaterThan(0);
    for (const { layer, under } of touches!) expect(under ? layer === 'ground' : layer === 'over').toBe(true); // prettier-ignore
    // No light on water in it.
    for (const { color } of marksAt(touches!, 0, { wide: 0.5, tall: 0.83 }))
      expect((color >> 16) & 255).toBeGreaterThan(color & 255);
  });
});

it('comes after everyone else in the list, and leaves the list alone where there is none', () => {
  const agents: VisibleAgent[] = [{ kind: 'person', lng: 123.2, lat: 13.62, flap: 0 }];
  const wild = new Wildlife([new Wallow()]);
  const list = Array.from({ length: 30 }, () => wild.update(viewOf(WET, { agents }))).at(-1)!;
  expect(list[0]).toBe(agents[0]);
  expect(list.length).toBeGreaterThan(2);
  expect(wild.update(viewOf(WET, { agents, wide: 3 }))).toBe(agents);
  expect(wild.update(viewOf(WET, { agents, past: true }))).toBe(agents);
});

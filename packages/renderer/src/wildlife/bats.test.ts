import { localMetricProjection, metersPerUnit, TILE_EXTENT } from '@atlas/shared';
import { expect, it } from 'vitest';
import { packAreas } from '../life/areas';
import { Habitat } from '../life/birds';
import { tileFixtures, type LegacyStreetFixture } from '../life/fixtures';
import { LampState } from '../life/lights';
import type { LifeTile } from '../life/simulate';
import { buildTileGeometry, createIdRegistry } from '../raster/geometry';
import { Bats, BATS, hauntsOf, HUNTER_LABEL, hunting, leaving, STREAM_LABEL } from './bats';
import { ROOST, roostsIn } from './roost-trees';
import type { LngLat, WildScene } from './scene';

const MIDDLE = TILE_EXTENT / 2;
type Tree = readonly [east: number, south: number, crown: number];
/** A tile with trees and a street of lamps, m from its middle; every sixth lamp is dead. */
function town(
  trees: readonly Tree[],
  { x = 55_194, street = true }: { x?: number; street?: boolean } = {},
): LifeTile {
  const tile = { z: 16, x, y: 30_268 };
  const perMeter = 1 / metersPerUnit(tile);
  const features = trees.map(([east, south, crown], i) => ({
    type: 1 as const,
    properties: { id: `osm:node/${i}`, class: 'tree', height: 10, crown },
    loadGeometry: () => [[{ x: MIDDLE + east * perMeter, y: MIDDLE + south * perMeter }]],
  }));
  const poi = {
    extent: TILE_EXTENT,
    length: features.length,
    feature: (i: number) => features[i]!,
  };
  const { life } = buildTileGeometry({ poi }, createIdRegistry(), tile);
  if (street)
    life.lamps = Float32Array.from(
      Array.from({ length: 48 }, (_, i) => {
        const [x0, y0] = [MIDDLE + (i * 12 - 280) * perMeter, MIDDLE + 90 * perMeter];
        const state = i % 6 ? LampState.working : LampState.dead;
        return [x0, y0, state, i & 31, x0, y0 + 3 * perMeter, x0, y0 + 4 * perMeter];
      }).flat(),
    );
  packAreas(life);
  return { key: `${x}`, tile, life };
}
const TOWN = town([[20, -30, 18], [60, 10, 5], [-90, 40, 6]]); // prettier-ignore
const FIXTURES = tileFixtures(TOWN.tile, TOWN.life);
const EVERYWHERE = [123, 13, 124, 14] as [number, number, number, number];
const { roost } = roostsIn([TOWN], EVERYWHERE)![0]!;
const { to, from } = localMetricProjection(roost.at);
const START = 1_790_000_000;

/** Dusk over the town, `at` s in, without its lamps. */
const scene = (at: number, over: Partial<WildScene> = {}): WildScene => ({
  clock: at,
  time: START + at,
  zoom: 19,
  bounds: EVERYWHERE,
  wide: 1,
  tall: 1.6,
  agents: [],
  tiles: [TOWN],
  fixtures: FIXTURES,
  lit: false,
  sunAltitude: -3,
  minutes: 18 * 60,
  rain: 0,
  wet: 0,
  crowd: 1,
  ...over,
});
const atNight = (at: number, over: Partial<WildScene> = {}) =>
  scene(at, { lit: true, sunAltitude: -30, minutes: 20 * 60, ...over });

type Seen = Map<number, { x: number; y: number; flees: boolean }>;
/** The bats of a frame, m from the roost. */
const seen = (bats: Bats, now: WildScene): Seen =>
  new Map(
    (bats.update(now).added ?? []).map(({ drawSeed, lng, lat, bird }) => {
      const [x, y] = to([lng, lat]);
      return [drawSeed!, { x, y, flees: !!bird!.flees }];
    }),
  );
/** Plays it on from one time to another, and calls `frame` with every two frames that follow. */
function play(
  bats: Bats,
  [first, last]: readonly [number, number],
  now: (at: number) => WildScene,
  frame: (is: Seen, was: Seen, at: number) => void,
  fps = 30,
) {
  let was = seen(bats, now(first));
  for (let i = 1; i <= (last - first) * fps; i++) {
    const at = first + i / fps;
    const is = seen(bats, now(at));
    frame(is, was, at);
    was = is;
  }
  return was;
}

it('makes the biggest tree near the middle of a tile the roost, and heads for the lamps', () => {
  expect(roost.crown).toBeGreaterThan(9);
  const { way, length, wheel, reach } = roost;
  expect(length - wheel).toBeGreaterThan(ROOST.flight[0]);
  expect(length).toBeLessThanOrEqual(300);
  expect(Math.hypot(way[0]!, way[1]!)).toBeLessThan(roost.crown / 2);
  // The street is south of the tree.
  expect(way.at(-1)).toBeLessThan(-50);
  for (let i = 2; i < way.length; i += 2) {
    expect(Math.hypot(way[i]! - way[i - 2]!, way[i + 1]! - way[i - 1]!)).toBeLessThan(2.01);
    expect(Math.hypot(way[i]!, way[i + 1]!)).toBeLessThanOrEqual(reach);
  }
  expect(roostsIn([town([[20, -30, 5]])], EVERYWHERE)).toEqual([]);
});

it('has bats leave only one of two trees that are close together', () => {
  // Either side of the edge between two tiles.
  const pair = [town([[250, 0, 18]]), town([[-250, 0, 18]], { x: 55_195 })];
  const roosts = roostsIn(pair, EVERYWHERE)!;
  expect(roosts.map(({ shut }) => shut)).toEqual([false, true]);
  // Every tile is looked through before any of them opens, a few in each frame.
  const four = [0, 1, 2, 3].map((i) => town([[0, 0, 18]], { x: 55_200 + i }));
  expect(roostsIn(four, EVERYWHERE)).toBeUndefined();
  expect(roostsIn(four, EVERYWHERE)!.every(({ shut }) => !shut)).toBe(true);
});

it('heads for open water where no lamp stands yet', () => {
  const dark = town([[0, 0, 18]], { x: 55_210, street: false });
  const perMeter = 1 / metersPerUnit(dark.tile);
  dark.life.roosts = Float32Array.of(MIDDLE - 200 * perMeter, MIDDLE);
  dark.life.roostHabitats = Uint8Array.of(Habitat.water);
  const { way } = roostsIn([dark], EVERYWHERE)![0]!.roost;
  expect(way.at(-2)).toBeLessThan(-80);
});

it('lets them out as the sun goes down, and only then', () => {
  expect([20, 4, -3, -11, -40].map(leaving)).toEqual([0, 0, 1, 0, 0]);
  // The menu's 18:00 is well after sunset in one season, and just before it in another.
  expect(leaving(-8.5)).toBeGreaterThan(0.4);
  expect(leaving(2.5)).toBeGreaterThan(0.2);
  expect(seen(new Bats(), scene(0)).size).toBeGreaterThan(18);
  for (const over of [{ minutes: 6 * 60 }, { rain: 0.6 }, { zoom: 16.9 }, { sunAltitude: 30 }])
    expect(seen(new Bats(), scene(0, over)).size).toBe(0);
});

it('streams out of the crown at a fixed hour, and nobody jumps, or is lost halfway', () => {
  const bats = new Bats();
  let [born, gone, most] = [0, 0, 0];
  play(bats, [0, 45], scene, (is, was) => {
    most = Math.max(most, is.size);
    for (const [bat, { x, y }] of is) {
      const before = was.get(bat);
      if (before) expect(Math.hypot(x - before.x, y - before.y) * 30).toBeLessThan(17);
      else {
        born++;
        expect(Math.hypot(x, y)).toBeLessThan(roost.crown / 2);
      }
    }
    for (const [bat, { x, y }] of was)
      if (!is.has(bat)) {
        gone++;
        expect(Math.hypot(x, y)).toBeGreaterThan(40);
      }
  });
  expect(most).toBeLessThanOrEqual(BATS.stream);
  expect(Math.min(born, gone)).toBeGreaterThan(15);
});

it('shows every visitor the same ones, whenever they come', () => {
  const early = new Bats();
  const last = play(early, [0, 20], scene, () => {});
  expect(seen(new Bats(), scene(20))).toEqual(last);
  // After minutes away, and on a frame without any time in it.
  const back = seen(early, scene(600));
  expect(back).toEqual(seen(new Bats(), scene(600)));
  expect(seen(early, scene(600))).toEqual(back);
});

it('lets those in the air fly on when no more leave', () => {
  const bats = new Bats();
  const now = (at: number) => scene(at, { rain: at > 1 ? 1 : 0 });
  let left = 0;
  play(bats, [0, 45], now, (is, was, at) => {
    if (at > 1.1) for (const bat of is.keys()) expect(was.has(bat)).toBe(true);
    for (const [bat, { x, y }] of was)
      if (!is.has(bat)) expect(Math.hypot(x, y)).toBeGreaterThan(40);
    left = is.size;
  });
  expect(left).toBe(0);
});

it('stands still while Life is held, and catches up without a jump', () => {
  const bats = new Bats();
  const before = play(bats, [0, 2], scene, () => {});
  const held = play(bats, [2, 4], (at) => scene(at, { clock: 2 }), () => {}); // prettier-ignore
  expect(held).toEqual(before);
  play(bats, [4, 8], (at) => scene(at, { clock: at - 2 }), (is, was) => {
    for (const [bat, { x, y }] of is) {
      const at = was.get(bat);
      if (at) expect(Math.hypot(x - at.x, y - at.y) * 30).toBeLessThan(22);
    }
  }); // prettier-ignore
});

it('swerves round the cursor and back on its way', () => {
  // Right on the line they take after their round.
  const i = Math.round((roost.wheel + 50) / ROOST.step) * 2;
  const at = [roost.way[i]!, roost.way[i + 1]!] as const;
  const near = (cursor?: LngLat) => {
    let [close, fled, still] = [0, 0, 0];
    play(new Bats(), [0, 30], (t) => scene(t, { cursor }), (is, was, t) => {
      for (const [bat, { x, y, flees }] of is) {
        const before = was.get(bat);
        if (before) expect(Math.hypot(x - before.x, y - before.y) * 30).toBeLessThan(30);
        const far = Math.hypot(x - at[0], y - at[1]);
        if (far < 2.5) close++;
        if (flees) fled++;
        if (flees && (far > 25 || t > 2)) still++;
      }
    }); // prettier-ignore
    return { close, fled, still };
  };
  const [calm, shy] = [near(), near(from(at))];
  expect(calm.close).toBeGreaterThan(40);
  expect(calm.fled).toBe(0);
  expect(shy.close).toBeLessThan(calm.close / 4);
  expect(shy.fled).toBeGreaterThan(40);
  // Once it lies still they only keep clear of it.
  expect(shy.still).toBe(0);
});

it('is not shooed by a click from before it was cleared', () => {
  const [calm, poked] = [new Bats(), new Bats()];
  const [bat] = seen(calm, scene(12)).values();
  poked.poke(from([bat!.x, bat!.y]));
  for (const bats of [calm, poked]) bats.clear();
  for (let at = 12; at < 13; at += 1 / 30)
    expect(seen(poked, scene(at))).toEqual(seen(calm, scene(at)));
});

it('is shooed by a wave however quick it is, and by a click', () => {
  const i = Math.round((roost.wheel + 50) / ROOST.step) * 2;
  const [x, y] = [roost.way[i]!, roost.way[i + 1]!];
  const [dx, dy] = [roost.way[i + 2]! - x, roost.way[i + 3]! - y];
  const long = Math.hypot(dx, dy);
  /** Across their way, so many m to its left. */
  const across = (left: number) => from([x - (dy / long) * left, y + (dx / long) * left]);
  const wave = (cursorAt: (at: number) => LngLat | undefined, taps = false) => {
    const bats = new Bats();
    let [aside, fled] = [0, 0];
    const calm = new Bats();
    play(bats, [10, 14], (at) => {
      if (taps && at % 0.5 < 0.02) bats.poke(from([x, y]));
      return scene(at, { cursor: cursorAt(at) });
    }, (is, was, at) => {
      const undisturbed = seen(calm, scene(at));
      for (const [bat, place] of is) {
        const [before, there] = [was.get(bat), undisturbed.get(bat)];
        if (before) expect(Math.hypot(place.x - before.x, place.y - before.y) * 30).toBeLessThan(30);
        if (there) aside = Math.max(aside, Math.hypot(place.x - there.x, place.y - there.y));
        if (place.flees) fled++;
      }
    }); // prettier-ignore
    return { aside, fled };
  };
  expect(wave(() => undefined)).toEqual({ aside: 0, fled: 0 });
  // Past them within a frame, and never near them in one: 60 m, there and back every second.
  const quick = wave((at) => across(Math.floor(at * 2) % 2 ? 30 : -30));
  expect(quick.aside).toBeGreaterThan(1.5);
  // Long enough for two looks of whoever plays the sounds.
  expect(quick.fled).toBeGreaterThan(18);
  // A finger is there only as it taps.
  const tapped = wave(() => undefined, true);
  expect(tapped.aside).toBeGreaterThan(1.5);
  expect(tapped.fled).toBeGreaterThan(18);
});

const HAUNTS = hauntsOf(FIXTURES);
it('gives a few lamps bats, well apart and none of them dead', () => {
  expect(HAUNTS.length).toBeGreaterThan(1);
  const places = HAUNTS.map(({ lamp }) => to(lamp.base));
  places.forEach(([x, y], i) =>
    places.slice(i + 1).forEach(
      (other) =>
      expect(Math.hypot(other[0] - x, other[1] - y)).toBeGreaterThanOrEqual(BATS.apart), // prettier-ignore
    ),
  );
  expect(HAUNTS.every(({ lamp }) => lamp.state !== LampState.dead)).toBe(true);
});

/** How far a bat is from the nearest lamp that has any, m. */
const offLamp = ({ x, y }: { x: number; y: number }) =>
  Math.min(
    ...HAUNTS.map(({ lamp }) => Math.hypot(...to(lamp.tip).map((at, i) => at - [x, y][i]!))),
  );

it('circles the lamps, close by for the most part', () => {
  const offs: number[] = [];
  const last = play(new Bats(), [0, 30], atNight, (is, was) => {
    for (const [bat, at] of is) {
      offs.push(offLamp(at));
      const before = was.get(bat)!;
      expect(Math.hypot(at.x - before.x, at.y - before.y) * 30).toBeLessThan(17);
    }
  });
  expect(last.size).toBeGreaterThan(1);
  expect(last.size).toBeLessThanOrEqual(BATS.hunters);
  offs.sort((a, b) => a - b);
  expect(offs[offs.length >> 1]).toBeLessThan(5);
  expect(offs.at(-1)).toBeLessThan(15);
});

it('keeps off a cursor at its lamp without a jump, whichever way it turns', () => {
  const [{ lamp }] = HAUNTS as [(typeof HAUNTS)[number]];
  const [x, y] = to(lamp.tip);
  const near = (cursorAt: (at: number) => LngLat | undefined) => {
    let [close, fled] = [0, 0];
    play(new Bats(), [0, 20], (at) => atNight(at, { cursor: cursorAt(at) }), (is, was) => {
      for (const [bat, at] of is) {
        const before = was.get(bat);
        if (before) expect(Math.hypot(at.x - before.x, at.y - before.y) * 30).toBeLessThan(35);
        if (Math.hypot(at.x - x, at.y - y) < 3) close++;
        if (at.flees) fled++;
      }
    }); // prettier-ignore
    return { close, fled };
  };
  const [calm, shy] = [near(() => undefined), near(() => from([x, y]))];
  expect(calm.close).toBeGreaterThan(40);
  expect(shy.close).toBeLessThan(calm.close / 4);
  // One that is waved about there shoos them, and one that lies still doesn't for long.
  const waved = near((at) => from([x + 3 * Math.sin(5 * at), y]));
  expect(waved.fled).toBeGreaterThan(200);
  expect(shy.fled).toBeLessThan(waved.fled / 4);
});

it('leaves a lamp that goes out, and comes back once it is lit', () => {
  const dark = FIXTURES.map((lamp): LegacyStreetFixture =>
    lamp.kind === 'streetlight' ? { ...lamp, out: true } : lamp,
  );
  const bats = new Bats();
  const counts: number[] = [];
  play(bats, [0, 14], (at) => atNight(at, { fixtures: at > 1 && at < 5 ? dark : FIXTURES }), (is, was, at) => {
    counts[Math.floor(at)] = is.size;
    // None of them comes or goes in the light.
    for (const [a, b] of [[is, was], [was, is]] as const)
      for (const [bat, place] of a) if (!b.has(bat)) expect(offLamp(place)).toBeGreaterThan(6);
  }); // prettier-ignore
  expect(counts[4]).toBe(0);
  expect(counts[13]).toBe(counts[0]);
  for (const over of [{ rain: 0.6 }, { lit: false }, { zoom: 17.7 }])
    expect(seen(new Bats(), atNight(0, over)).size).toBe(0);
});

it('hunts till late, and is home before it dawns', () => {
  expect(hunting(20 * 60, -30)).toBe(1);
  expect(hunting(2 * 60, -40)).toBeCloseTo(BATS.lateLamps);
  expect(hunting(5 * 60, -8)).toBe(0);
});

it('has them come to the lamps after those go on', () => {
  const bats = new Bats();
  const now = (at: number) => atNight(at, { lit: at > 1 });
  const counts: number[] = [];
  play(bats, [0, 12], now, (is, _, at) => (counts[Math.floor(at)] = is.size));
  expect(counts[0]).toBe(0);
  expect(counts[11]).toBeGreaterThan(1);
});

it('says what each of them is, and costs nothing by day', () => {
  const labels = (now: WildScene) =>
    new Set((new Bats().update(now).added ?? []).map(({ fieldLabel }) => fieldLabel));
  expect(labels(scene(0))).toEqual(new Set([STREAM_LABEL]));
  expect(labels(atNight(0))).toEqual(new Set([HUNTER_LABEL]));
  const noon = scene(0, { sunAltitude: 60, minutes: 12 * 60 });
  Object.defineProperty(noon, 'tiles', { get: () => expect.unreachable() });
  Object.defineProperty(noon, 'fixtures', { get: () => expect.unreachable() });
  expect(new Bats().update(noon)).toEqual({});
});

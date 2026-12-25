import { localMetricProjection, metersPerUnit, TILE_EXTENT } from '@atlas/shared';
import { expect, it } from 'vitest';
import { asciiBox } from '../ascii';
import { hide, type Mover } from '../drawings/glide';
import { artStamp } from '../drawings/stamps';
import { packAreas } from '../life/areas';
import { Habitat } from '../life/birds';
import type { LifeTile } from '../life/simulate';
import { solarPosition } from '../life/sun';
import { buildTileGeometry, createIdRegistry } from '../raster/geometry';
import { FLOCK, FLOCK_LABEL, Swallows, gathered, markOf } from './swallows';
import { HOME, homesIn, placesOf, SHAPE, spotOn, WAY, wayOf, type Spot } from './swallows-way';
import type { LngLat, WildScene } from './scene';

const MIDDLE = TILE_EXTENT / 2;
/** A patch of roosts in a tile, m from its middle, 20 m apart. */
type Patch = readonly [habitat: Habitat, east: number, south: number, size: number];
function land(
  patches: readonly Patch[],
  { z = 16, x = 55_194, y = 30_268, houses = [] as readonly (readonly [number, number])[] } = {},
): LifeTile {
  const tile = { z, x, y };
  const perMeter = 1 / metersPerUnit(tile);
  const { life } = buildTileGeometry({}, createIdRegistry(), tile);
  const roosts: number[] = [],
    habitats: Habitat[] = [];
  for (const [habitat, east, south, size] of patches)
    for (let dx = -size / 2; dx <= size / 2; dx += 20)
      for (let dy = -size / 2; dy <= size / 2; dy += 20) {
        roosts.push(MIDDLE + (east + dx) * perMeter, MIDDLE + (south + dy) * perMeter);
        habitats.push(habitat);
      }
  life.roosts = Float32Array.from(roosts);
  life.roostHabitats = Uint8Array.from(habitats);
  // Each is a square of 8 m.
  life.obstacles = Float32Array.from(
    houses.flatMap(([east, south]) =>
      [[0, 0], [8, 0], [8, 8], [0, 8]].flatMap(([dx, dy]) => [
        MIDDLE + (east + dx!) * perMeter,
        MIDDLE + (south + dy!) * perMeter,
      ]),
    ),
  ); // prettier-ignore
  life.obstacleStarts = Uint32Array.from({ length: houses.length + 1 }, (_, i) => 4 * i);
  life.obstacleClosed = new Uint8Array(houses.length).fill(1);
  packAreas(life);
  return { key: `${z}/${x}/${y}`, tile, life };
}
const FIELDS = land([[Habitat.field, 40, -30, 160]]);
const EVERYWHERE = [123, 13, 124, 14] as [number, number, number, number];
const homes = (...tiles: LifeTile[]) => {
  for (let i = 0; i < tiles.length; i++) homesIn(tiles, EVERYWHERE, 0);
  return homesIn(tiles, EVERYWHERE, 0)!;
};
const [HERE] = homes(FIELDS) as [ReturnType<typeof homes>[number]];
const { to, from } = localMetricProjection(HERE.at);
const START = 1_790_000_100;

/** Sunset over the fields, `at` s in. */
const scene = (at: number, over: Partial<WildScene> = {}): WildScene => ({
  clock: at,
  time: START + at,
  zoom: 18.5,
  bounds: EVERYWHERE,
  wide: 1.44,
  tall: 2.26,
  agents: [],
  tiles: [FIELDS],
  fixtures: [],
  lit: false,
  sunAltitude: 2,
  minutes: 17.5 * 60,
  rain: 0,
  wet: 0,
  crowd: 1,
  ...over,
});

type Seen = Map<number, { x: number; y: number; flees: boolean; glyph: string }>;
/** The birds of a frame, m from the middle of their round. */
const seen = (flocks: Swallows, now: WildScene): Seen =>
  new Map(
    (flocks.update(now).added ?? []).map(({ drawSeed, lng, lat, bird }) => {
      const [x, y] = to([lng, lat]);
      return [drawSeed!, { x, y, flees: !!bird!.flees, glyph: bird!.mark!.glyph }];
    }),
  );
const FPS = 30;
/** Plays it on from one time to another, and calls `frame` with every two frames that follow. */
function play(
  flocks: Swallows,
  [first, last]: readonly [number, number],
  now: (at: number) => WildScene,
  frame: (is: Seen, was: Seen, at: number) => void = () => {},
) {
  let was = seen(flocks, now(first));
  for (let i = 1; i <= (last - first) * FPS; i++) {
    const is = seen(flocks, now(first + i / FPS));
    frame(is, was, first + i / FPS);
    was = is;
  }
  return was;
}
/** The fastest of those in both frames, m/s. */
const fastest = (is: Seen, was: Seen) => {
  let most = 0;
  for (const [bird, { x, y }] of is) {
    const before = was.get(bird);
    if (before) most = Math.max(most, Math.hypot(x - before.x, y - before.y) * FPS);
  }
  return most;
};
const middle = (birds: Seen) => {
  let [x, y] = [0, 0];
  for (const bird of birds.values()) [x, y] = [x + bird.x / birds.size, y + bird.y / birds.size];
  return { x, y };
};
/** How many are within so many meters of a place. */
const near = (birds: Seen, at: { x: number; y: number }, within: number) =>
  [...birds.values()].filter(({ x, y }) => Math.hypot(x - at.x, y - at.y) < within).length;

it('comes with the low sun and is gone by night', () => {
  expect([30, 9, 5, 0, -7, -12.5, -40].map(gathered)).toEqual([0, 0, 1, 1, 1, 0, 0]);
  expect(gathered(-11)).toBeGreaterThan(0.3);
  for (let sun = 9; sun > -13; sun -= 0.1)
    expect(Math.abs(gathered(sun) - gathered(sun - 0.1))).toBeLessThan(0.05);
});

it("is there at the menu's 18:00 in every month", () => {
  // Naga's clocks are 8 hours ahead.
  for (let month = 0; month < 12; month++)
    for (const day of [1, 11, 21]) {
      const { altitude } = solarPosition(new Date(Date.UTC(2027, month, day, 10)), 123.19, 13.62);
      const now = scene(0, { sunAltitude: altitude, minutes: 18 * 60, lit: altitude < 0 });
      expect(seen(new Swallows(), now).size, `${month + 1}/${day}: ${altitude}`).toBeGreaterThan(
        100,
      );
    }
});

it('is hundreds of birds, and as large as a field', () => {
  const sizes: number[] = [];
  for (let at = 0; at < 200; at += 7) {
    const birds = seen(new Swallows(), scene(at));
    expect(birds.size).toBe(SHAPE.birds);
    const { x, y } = middle(birds);
    const offs = [...birds.values()].map((bird) => Math.hypot(bird.x - x, bird.y - y));
    offs.sort((a, b) => a - b);
    // Nine in ten of them are in a circle so wide, m.
    sizes.push(2 * offs[Math.floor(0.9 * offs.length)]!);
  }
  sizes.sort((a, b) => a - b);
  expect(sizes[0]).toBeGreaterThan(35);
  expect(sizes[sizes.length >> 1]).toBeGreaterThan(55);
  expect(sizes.at(-1)).toBeLessThan(110);
});

it('stays away in the morning, in hard rain and from afar', () => {
  for (const over of [{ minutes: 6 * 60 }, { rain: 0.6 }, { zoom: 15.9 }, { sunAltitude: 12 }])
    expect(seen(new Swallows(), scene(0, over)).size).toBe(0);
  // From further away there is room for fewer, and they are dots.
  const far = seen(new Swallows(), scene(0, { zoom: 16.5, wide: 4.9, tall: 8.2 }));
  expect(far.size).toBeGreaterThan(20);
  expect(far.size).toBeLessThan(60);
  for (const { glyph } of far.values()) expect(".':").toContain(glyph);
  // Slow machines have fewer too.
  expect(seen(new Swallows(), scene(0, { crowd: 0.4 })).size).toBe(Math.round(0.4 * SHAPE.birds));
});

it('goes over a field, or the water where there is none, but not into town', () => {
  const offField = (east: number, south: number, tile: LifeTile) => {
    const [home] = homes(tile);
    const flat = localMetricProjection(HERE.at);
    const [x, y] = flat.to(home!.at);
    // `HERE` itself is somewhere in the field in the middle.
    const [x0, y0] = flat.to(homes(land([[Habitat.water, 0, 0, 0]]))[0]!.at);
    return Math.hypot(x - x0 - east, y - y0 + south);
  };
  expect(offField(40, -30, FIELDS)).toBeLessThan(115);
  const both = land([[Habitat.water, 150, 0, 40], [Habitat.field, -150, 0, 100]], { x: 55_194 }); // prettier-ignore
  expect(offField(-150, 0, both)).toBeLessThan(75);
  expect(offField(150, 0, land([[Habitat.park, 150, 0, 0]]))).toBeLessThan(1);
  // A field between houses is none, and has none in the park next to it.
  const houses = Array.from(
    { length: 60 },
    (_, i) => [-200 + (i % 10) * 12, 14 * (i % 6)] as const,
  );
  const town = land([[Habitat.field, -150, 0, 60], [Habitat.park, 150, 0, 0]], { houses }); // prettier-ignore
  expect(homes(town)).toEqual([]);
  expect(homes(land([[Habitat.trees, 0, 0, 200]]))).toEqual([]);
  const river = houses.map(([east, south]) => [east + 150, south - 40] as const);
  expect(homes(land([[Habitat.water, 0, 0, 0]], { houses: river }))).toEqual([]);
});

it('has one flock where two would be close together, and never more than two', () => {
  const row = Array.from({ length: 6 }, (_, i) =>
    land([[Habitat.field, 0, 0, 160]], { x: 55_194 + i }),
  );
  const all = homes(...row);
  expect(all.length).toBeGreaterThan(2);
  all.forEach(({ at }, i) =>
    all.slice(i + 1).forEach((other) => {
      expect(Math.hypot(...localMetricProjection(at).to(other.at))).toBeGreaterThan(HOME.apart);
    }),
  );
  const flocks = new Swallows();
  play(flocks, [0, 0.2], (at) => scene(at, { tiles: row }));
  expect(seen(flocks, scene(0.3, { tiles: row })).size).toBe(FLOCK.flocks * SHAPE.birds);
  // Nobody has to come down because a better field comes into view.
  const last = all.at(-1)!;
  const known = homesIn(row, EVERYWHERE, 0, (seed) => seed === last.seed)!;
  expect(known[0]!.seed).toBe(last.seed);
});

it('has none over a tile that stands in for those that are still loading', () => {
  const large = land([[Habitat.field, 0, 0, 800]], { z: 15, x: 27_597, y: 15_134 });
  const parts = [0, 1, 2, 3].map((i) =>
    land([[Habitat.field, 0, 0, 160]], { x: 55_194 + (i & 1), y: 30_268 + (i >> 1) }),
  );
  expect(homes(large)).toEqual([]);
  const flocks = new Swallows();
  // They come one after the other, and it is gone with the last.
  const tilesAt = (at: number) => {
    const here = parts.slice(0, Math.max(0, Math.floor(at)));
    return here.length < 4 ? [large, ...here] : here;
  };
  play(flocks, [0, 4], (at) => scene(at, { tiles: tilesAt(at) }), (is, was, at) => {
    if (at < 1) expect(is.size).toBe(0);
  }); // prettier-ignore
  const last = play(flocks, [4, 7], (at) => scene(at, { tiles: parts }));
  expect([...last.keys()]).toEqual([...seen(new Swallows(), scene(7, { tiles: parts })).keys()]);
  expect(last.size).toBeGreaterThan(0);
});

it('has the same flocks whichever tile came first', () => {
  const row = () =>
    Array.from({ length: 5 }, (_, i) => land([[Habitat.field, 0, 0, 160]], { x: 55_194 + i }));
  const comes = (order: readonly number[]) => {
    const flocks = new Swallows();
    const tiles = row();
    const birds = play(flocks, [0, 4], (at) =>
      scene(at, { tiles: order.slice(0, 1 + Math.floor(at * 3)).map((i) => tiles[i]!) }),
    );
    return [...birds.keys()].sort((a, b) => a - b);
  };
  const forth = comes([0, 1, 2, 3, 4]);
  expect(forth).toHaveLength(FLOCK.flocks * SHAPE.birds);
  expect(comes([4, 3, 2, 1, 0])).toEqual(forth);
  expect(comes([2, 1, 3, 0, 4])).toEqual(forth);
});

it('flies a round without an end, in straight runs with quick turns between them', () => {
  const [is, was] = [{} as Spot, {} as Spot];
  for (let seed = 1; seed <= 12; seed++) {
    const way = wayOf(seed * 7919);
    let [straight, turning] = [0, 0];
    spotOn(way, -1, was);
    for (let along = 0; along < way.length; along++) {
      spotOn(way, along, is);
      expect(Math.hypot(is.x - was.x, is.y - was.y)).toBeLessThan(1.3);
      expect(Math.abs(is.x)).toBeLessThan(WAY.reach[0] * 1.05);
      expect(Math.abs(is.y)).toBeLessThan(WAY.reach[1] * 1.05);
      if (is.turns) turning++;
      else straight++;
      Object.assign(was, is);
    }
    expect(straight).toBeGreaterThan(turning);
  }
});

it('turns as a wave that runs through it, and nobody jumps', () => {
  let [waves, together] = [0, 0];
  play(new Swallows(), [0, 24], scene, (is, was) => {
    expect(is.size).toBe(was.size);
    expect(fastest(is, was)).toBeLessThan(36);
    let banked = 0;
    for (const { glyph } of is.values()) if ('-|/\\'.includes(glyph)) banked++;
    if (banked > 0.1 * is.size && banked < 0.7 * is.size) waves++;
    if (banked > 0.85 * is.size) together++;
  });
  expect(waves).toBeGreaterThan(3 * FPS);
  expect(together).toBeLessThan(FPS);
});

it('never has a bird blink, and seldom one on top of another', () => {
  for (const zoom of [17, 17.5, 18.5, 19.5]) {
    const box = asciiBox(zoom, 1);
    const perPx = (40_075_017 * Math.cos((HERE.at[1] * Math.PI) / 180)) / (512 * 2 ** zoom);
    const [wide, tall] = box.map((px) => px * perPx) as [number, number];
    const flocks = new Swallows();
    let [all, gone, close] = [0, 0, 0];
    for (let i = 0; i < 4 * 60; i++) {
      const birds = [...seen(flocks, scene(i / 60, { zoom, wide, tall })).values()];
      // Where they are drawn (drawings/agents.ts), those in front first.
      const movers = birds.map(({ x, y, glyph }): Mover => {
        const [px, py] = [Math.round(1500 + x / perPx), Math.round(1500 - y / perPx)];
        return { stamp: artStamp([[glyph, 'G']]), x: px, y: py, solid: false, bare: true, open: false, stands: false, whole: false }; // prettier-ignore
      });
      const starts: number[] = [];
      hide(movers, box, [500, 300], starts);
      gone += starts.filter((start) => start >= 0).length;
      all += birds.length;
      if (i % 10) continue;
      for (const [k, { x, y }] of movers.entries())
        if (movers.slice(0, k).some((other) => Math.abs(other.x - x) < 0.4 * box[0] && Math.abs(other.y - y) < 0.4 * box[1])) close += 10; // prettier-ignore
    }
    expect(gone).toBe(0);
    // From afar they are dots.
    expect(close / all).toBeLessThan(zoom < 18 ? 0.1 : 0.04);
    if (zoom > 18) expect(all / 240).toBeGreaterThan(250);
  }
});

it('is no grid and no clump: they keep apart, and fewer of them make the same flock', () => {
  const places = placesOf();
  for (const birds of [40, SHAPE.birds]) {
    let [close, left] = [0, 0];
    for (let i = 0; i < birds; i++) {
      if (places[2 * i]! < 0) left++;
      for (let k = 0; k < i; k++)
        if (Math.hypot(places[2 * i]! - places[2 * k]!, places[2 * i + 1]! - places[2 * k + 1]!) < 0.6 / Math.sqrt(birds)) close++; // prettier-ignore
    }
    expect(close).toBe(0);
    expect(left / birds).toBeGreaterThan(0.35);
    expect(left / birds).toBeLessThan(0.65);
  }
});

it('looks the same to all who watch it, whenever they come', () => {
  const early = new Swallows();
  const last = play(early, [0, 20], scene);
  const late = seen(new Swallows(), scene(20));
  expect(late.size).toBe(last.size);
  for (const [bird, { x, y }] of late) {
    expect(last.get(bird)!.x).toBeCloseTo(x);
    expect(last.get(bird)!.y).toBeCloseTo(y);
  }
  // After minutes away, and on a frame without any time in it.
  const back = seen(early, scene(600));
  expect(back).toEqual(seen(new Swallows(), scene(600)));
  expect(seen(early, scene(600))).toEqual(back);
});

/** Where the middle of the flock is `at` s in. */
const middleAt = (at: number) => middle(seen(new Swallows(), scene(at)));
/** How far each is from where it would be without a cursor, m east and north. */
const aside = (flocks: Swallows, now: WildScene) => {
  const calm = seen(new Swallows(), { ...now, cursor: undefined });
  return [...seen(flocks, now)].map(([bird, { x, y }]) => {
    const other = calm.get(bird)!;
    return [x - other.x, y - other.y] as const;
  });
};
const further = (offs: ReturnType<typeof aside>, than: number) =>
  offs.filter((off) => Math.hypot(...off) > than).length;

it('parts round a cursor that comes into it, and closes again once it has left', () => {
  const at = 10;
  const { x, y } = middleAt(at);
  const cursor = from([x, y]);
  const now = (t: number) => scene(t, t >= at && t < at + 1.5 ? { cursor } : {});
  const flocks = new Swallows();
  let fled = 0;
  play(flocks, [at - 1, at + 1.5], now, (is, was, t) => {
    expect(is.size).toBe(SHAPE.birds);
    expect(fastest(is, was)).toBeLessThan(45);
    for (const bird of is.values())
      if (bird.flees) {
        fled++;
        // Only those near it are frightened, not all that see them swerve.
        expect(Math.hypot(bird.x - x, bird.y - y)).toBeLessThan(3 * FLOCK.shy);
      }
    if (t < at) expect(fled).toBe(0);
  });
  expect(fled).toBeGreaterThan(30);
  // The two halves fly beside each other for a while, with nobody between them.
  expect(further(aside(flocks, now(at + 1.6)), 6)).toBeGreaterThan(0.8 * SHAPE.birds);
  play(flocks, [at + 1.6, at + 14], now, (is, was) => {
    expect(fastest(is, was)).toBeLessThan(45);
  });
  expect(further(aside(flocks, now(at + 14)), 1)).toBe(0);
});

it('parts for a wave however quick it is, and for a tap', () => {
  const at = 10;
  const { x, y } = middleAt(at);
  const heard = (over: (t: number) => Partial<WildScene>, tap?: LngLat) => {
    const flocks = new Swallows();
    let fled = 0;
    play(flocks, [at - 0.5, at + 1.6], (t) => {
      if (tap && t === at) flocks.poke(tap);
      return scene(t, over(t));
    }, (is, was) => {
      expect(fastest(is, was)).toBeLessThan(45);
      for (const { flees } of is.values()) if (flees) fled++;
    }); // prettier-ignore
    return { fled, offs: aside(flocks, scene(at + 1.7)) };
  };
  const calm = heard(() => ({}));
  expect([calm.fled, further(calm.offs, 0)]).toEqual([0, 0]);
  // Right across the flock within a frame, and never close to it in one.
  const wave = heard((t) => ({ cursor: from([x, y + (t < at ? 90 : -90)]) }));
  const tap = heard(() => ({}), from([x, y]));
  for (const { fled, offs } of [wave, tap]) {
    // Long enough for two looks of whoever plays the sounds.
    expect(fled).toBeGreaterThan(18 * FLOCK.hit);
    expect(further(offs, 6)).toBeGreaterThan(0.8 * SHAPE.birds);
  }
  // It came from the north, and cut them along its way.
  const sideways = wave.offs.filter(([east, north]) => Math.abs(east) > 2 * Math.abs(north));
  expect(sideways.length).toBeGreaterThan(0.8 * SHAPE.birds);
  expect(sideways.filter(([east]) => east > 0).length).toBeGreaterThan(0.2 * SHAPE.birds);
  expect(sideways.filter(([east]) => east < 0).length).toBeGreaterThan(0.2 * SHAPE.birds);
});

it('goes round a cursor that stays, on both sides of it', () => {
  // Somewhere on their round, for as long as it takes.
  const { x, y } = middleAt(27);
  const count = (cursor?: LngLat) => {
    let close = 0;
    play(new Swallows(), [22, 34], (at) => scene(at, { cursor }), (is, was, at) => {
      expect(fastest(is, was)).toBeLessThan(45);
      close += near(is, { x, y }, 5);
      // It lies still, so nobody is frightened.
      if (at > 24) for (const { flees } of is.values()) expect(flees).toBe(false);
    }); // prettier-ignore
    return close;
  };
  expect(count(from([x, y]))).toBeLessThan(count() / 5);
});

it('never jumps, however wildly the cursor does', () => {
  const now = (at: number) => {
    const { x, y } = JUMPS[Math.floor(at * 4) % JUMPS.length]!;
    return scene(at, Math.floor(at) % 3 === 2 ? {} : { cursor: from([x, y]) });
  };
  const JUMPS = [0, 5, 10, 15].map(middleAt);
  play(new Swallows(), [0, 20], now, (is, was) => expect(fastest(is, was)).toBeLessThan(47));
});

it('tells the sound where it is, how hard it turns, and once when it is split', () => {
  const at = 10;
  const { x, y } = middleAt(at);
  /** Each frame's swarm, with a cursor that comes and goes. */
  const told = (cursor: (t: number) => LngLat | undefined) => {
    const flocks = new Swallows();
    return Array.from({ length: 6 * FPS }, (_, i) => {
      const t = at - 1 + i / FPS;
      const birds = seen(flocks, scene(t, { cursor: cursor(t) }));
      return { birds, swarm: flocks.swarms[0]! };
    });
  };
  const calm = told(() => undefined);
  for (const { birds, swarm } of calm) {
    const [east, north] = to([swarm.lng, swarm.lat]);
    expect(Math.hypot(east - middle(birds).x, north - middle(birds).y)).toBeLessThan(0.1);
    expect(swarm.birds).toBe(SHAPE.birds);
    expect(swarm.split).toBeUndefined();
  }
  const turns = calm.map(({ swarm }) => swarm.turns);
  expect(Math.min(...turns)).toBeLessThan(0.05);
  expect(Math.max(...turns)).toBeGreaterThan(0.3);
  const splits = (cursor: (t: number) => LngLat | undefined) =>
    told(cursor).flatMap(({ swarm }) => swarm.split ?? []);
  const waved = splits((t) => (t < at + 1 ? from([x, y + (t < at ? 90 : -90)]) : undefined));
  expect(new Set(waved.map((split) => split.at)).size).toBe(1);
  expect(Math.hypot(...to([waved[0]!.lng, waved[0]!.lat]).map((v, i) => v - [x, y][i]!))).toBeLessThan(25); // prettier-ignore
  // For as long as the halves keep apart.
  expect(waved.length).toBeLessThan(4 * FPS);
  expect(waved.length).toBeGreaterThan(2 * FPS);
  // They only fly round one that has lain still since before they came.
  const ahead = middleAt(at + 4.5);
  expect(told(() => from([ahead.x, ahead.y])).at(-1)!.birds).not.toEqual(calm.at(-1)!.birds);
  expect(splits(() => from([ahead.x, ahead.y]))).toEqual([]);
});

it('adds nobody while all of it is off the screen, but the sound still hears it', () => {
  const flocks = new Swallows();
  const { x, y } = middleAt(1);
  /** A view of 80 by 50 m, so far from the middle of the flock, on the side its field is on. */
  const view = (at: number, off: number) => {
    const middle = x - Math.sign(x) * off;
    const [west, south] = from([middle - 40, y - 25]),
      [east, north] = from([middle + 40, y + 25]);
    return scene(at, { bounds: [west, south, east, north] });
  };
  expect(flocks.update(view(1, 130))).toEqual({});
  expect(flocks.swarms).toMatchObject([{ birds: SHAPE.birds }]);
  // All of them, as soon as some are in it: the cells are packed anew when one comes or goes.
  expect(seen(flocks, view(1, 60)).size).toBe(SHAPE.birds);
  expect(flocks.update(view(1, 0)).fastest).toBeGreaterThan(FLOCK.speed);
});

it('tells the sound of nobody who is not in the air', () => {
  const flocks = new Swallows();
  expect(flocks.swarms).toEqual([]);
  play(flocks, [0, 1], scene);
  expect(flocks.swarms).toHaveLength(1);
  flocks.update(scene(1.1, { zoom: 15.9 }));
  expect(flocks.swarms).toEqual([]);
  // Down for the rain.
  play(flocks, [2, 20], (at) => scene(at, { rain: 1 }));
  expect(flocks.swarms).toEqual([]);
});

it('comes down bird by bird as the light goes or the rain comes, and up again after it', () => {
  const flocks = new Swallows();
  const now = (at: number) => scene(at, { rain: at > 1 && at < 25 ? 1 : 0 });
  const counts: number[] = [];
  play(flocks, [0, 45], now, (is, was, at) => {
    counts[Math.floor(at)] = is.size;
    expect(Math.abs(is.size - was.size)).toBeLessThan(12);
    expect(fastest(is, was)).toBeLessThan(36);
    // On the ground they are a dot before they are gone, and before they are there.
    for (const [some, others] of [[is, was], [was, is]] as const)
      for (const [bird, { glyph }] of some) if (!others.has(bird)) expect(glyph).toBe('.');
  }); // prettier-ignore
  expect(counts[8]).toBeGreaterThan(30);
  expect(counts[24]).toBe(0);
  expect(counts[44]).toBe(SHAPE.birds);
});

it('stands still while Life is held, and catches up without a jump', () => {
  const flocks = new Swallows();
  const before = play(flocks, [0, 2], scene);
  expect(play(flocks, [2, 4], (at) => scene(at, { clock: 2 }))).toEqual(before);
  play(flocks, [4, 14], (at) => scene(at, { clock: at - 2 }), (is, was) =>
    expect(fastest(is, was)).toBeLessThan(44),
  ); // prettier-ignore
  const now = seen(new Swallows(), scene(14));
  for (const [bird, { x, y }] of seen(flocks, scene(14, { clock: 12 })))
    expect(Math.hypot(now.get(bird)!.x - x, now.get(bird)!.y - y)).toBeLessThan(0.5);
});

it('has arrow heads that point the way they go, and lines across it', () => {
  const marks = (banks: boolean) =>
    [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]].map(([east, north]) =>
      markOf(east!, north!, banks),
    ); // prettier-ignore
  expect(marks(true)).toEqual(['|', '\\', '-', '/', '|', '\\', '-', '/']);
  expect(marks(false).filter((_, i) => i % 2 === 0)).toEqual(['>', '^', '<', 'v']);
});

it('says what it is, keeps its order, and costs nothing by day', () => {
  const flocks = new Swallows();
  const { added = [], fastest: speed } = flocks.update(scene(0));
  expect(new Set(added.map(({ fieldLabel }) => fieldLabel))).toEqual(new Set([FLOCK_LABEL]));
  expect(speed).toBeGreaterThan(FLOCK.speed);
  // Everybody would be put on the grid again whenever it changed (wildlife/index.ts).
  const seeds = added.map(({ drawSeed }) => drawSeed);
  expect(new Set(seeds).size).toBe(seeds.length);
  const later = flocks.update(scene(3)).added!;
  expect(later.map(({ drawSeed }) => drawSeed)).toEqual(seeds);
  const noon = scene(0, { sunAltitude: 60, minutes: 12 * 60 });
  Object.defineProperty(noon, 'tiles', { get: () => expect.unreachable() });
  expect(new Swallows().update(noon)).toEqual({});
});

it('makes off to the town for the night where there is one, instead of coming down', () => {
  // The town's center is 1 km to the east.
  const [west, north] = from([800, 400]),
    [east, south] = from([1200, -400]);
  const quarters = { bounds: [west, south, east, north], rows: Array<string>(20).fill('c'.repeat(10)) } satisfies NonNullable<WildScene['quarters']>; // prettier-ignore
  const flocks = new Swallows();
  const town = { quarters, swallows: 1 };
  const up = play(flocks, [0, 2], (at) => scene(at, town));
  let most = 0;
  const gone = play(
    flocks,
    [2 + 1 / FPS, 26],
    (at) => scene(at, { ...town, sunAltitude: -12.4 }),
    (is, was) => (most = Math.max(most, fastest(is, was))),
  );
  expect(gone.size).toBeGreaterThan(0.8 * up.size);
  expect(middle(gone).x).toBeGreaterThan(middle(up).x + 90);
  expect(most).toBeLessThan(40);
  // Out of season they come down as ever.
  const others = new Swallows();
  play(others, [0, 2], (at) => scene(at, { quarters, swallows: 0 }));
  const down = play(others, [2 + 1 / FPS, 26], (at) => scene(at, { quarters, swallows: 0, sunAltitude: -12.4 })); // prettier-ignore
  expect(down.size).toBeLessThan(0.1 * up.size);
});

/**
 * Fireflies in dark trees by the water (SPEC.md §4 "Fireflies"). Nothing simulates them: where each
 * is and how bright follows from the time, its tree and a hash, and they are drawn like what answers
 * a click (touches.ts). Which trees could have them the tile worker says (raster/shore-trees.ts).
 */
import { localMetricProjection, METERS_PER_DEGREE } from '@atlas/shared';
import { cellHash } from '../glyphs/select';
import { sample } from '../life/exhaust';
import type { StreetFixture } from '../life/fixtures';
import { LampState } from '../life/lights';
import type { LngLatBounds } from '../life/procession';
import { SHORE_STRIDE } from '../raster/shore-trees';
import { EXTENT, tileToLngLat } from '../raster/tile-space';
import type { TileId } from '../tiles';
import { Guests } from './firefly-guests';
import { between, easeOut, faded } from './ink';
import type { LiveTouch, Pen } from './touches';

type LngLat = readonly [number, number];
type Meters = readonly [east: number, south: number];

/** Darker than this, 0-1, fireflies are out. */
export const DUSK = 0.5;
export const FIREFLY = 0xe2f56a;
/** A firefly as bright as `light`, 0-1: its character, and how many steps dimmer than at its best. */
export const glow = (light: number): readonly [string, number] =>
  light < 0.34 ? ['.', 2] : light < 0.67 ? [':', 1] : ['*', 0];

/** From where they show, how many trees have them at most in one view, and how near to it, m. */
const VIEW = { zoom: 17.5, trees: 12, spare: 15 } as const;
/**
 * Neighbors share them: so many patches of ground have some, each a tile of `level`, some 37 m
 * large, in at most so many of its trees. None is so near to a burning streetlight, m.
 */
const TREES = { level: 20, share: 0.8, most: 3, lamp: 20 } as const;
/** How many of them are out by the hour: none before the first and after the last of these. */
const HOURS = [
  [17.75, 0],
  [18.25, 1],
  [23, 1],
  [24, 0.4],
  [25.5, 0.3],
  [26, 0],
] as const;
/** The wind up to which all are out, and from which on only so many of them, 0-1, still are. */
const CALM = { all: 0.9, few: 1.4, left: 0.25 } as const;
/** The same for the rain: a shower leaves some under the leaves, a downpour none. */
const DRY = { few: 0.6, left: 0.4, none: 0.9 } as const;
/** How long until all have come or gone, s, when the hour, the rain or a streetlight says so. */
const COMES = 5;

const SWARM = {
  /** How many a tree has, and what share of the characters they are over they take at most. */
  count: [12, 26],
  room: 0.55,
  /** How far out they are, in radii of the crown, and at least so many characters across and down. */
  reach: 1.25,
  least: [2.4, 1.5],
  /** How far each strays, m and characters, whichever is more. */
  drift: [0.7, 0.8],
} as const;
/** A tree's beat, s. All else are shares: of a beat, or of the times that something happens. */
const BEAT = {
  seconds: [1.5, 3],
  /** How long a flash is, and how far the last one is behind the first. */
  lit: 0.46,
  lag: 0.1,
  misses: 0.15,
  /** When the stray flash between two beats is, and how often there is one. */
  stray: [0.58, 0.93],
  strays: 0.85,
} as const;
/**
 * How far from its bank a tree still shows in the water, m, how much of that way into it, and how far
 * from a firefly its glint is at least, characters.
 */
const MIRROR = { bank: 16, deep: 0.5, apart: 2.5 } as const;
/** How they take fright. */
const FLIGHT = {
  /** How soon all are dark, and how long they flee then, s. */
  dark: 0.3,
  seconds: [1, 1.9],
  /** How far past the edge of it, and in all at most, m, and how far off the straight way, rad. */
  past: [3, 9],
  most: 45,
  turns: 0.45,
  /** How often they flash meanwhile, a second. */
  rate: [2.2, 3],
  /** How long after it has left the first comes home and the last, how long that takes, s, and from how far, m. */
  back: [8, 15],
  homing: 2.5,
  from: 6,
} as const;

/** Light, a gust, or whatever else they flee: a circle on the ground. */
export type Fright = { at: LngLat; radius: number };
type Gust = Fright & { dir?: Meters | undefined };
type Scare = {
  /** Its middle, m from the trunk, how far it reaches, and the way it blows. */
  from: Meters;
  radius: number;
  dir: Meters | undefined;
  /** When it came and when it left, s. */
  since: number;
  left: number | undefined;
  /** A bit for each that was not home yet from the last one. */
  away: number;
};

export type FireflyTree = {
  key: string;
  at: LngLat;
  radius: number;
  /** The nearest water, m from the trunk. */
  water: Meters;
  seed: number;
};
/** Trees of a patch of ground, the first to have some first, and its own place among the patches. */
type Patch = { rank: number; most: number; trees: FireflyTree[] };
export type FireflyTile = { tile: TileId; mesh: { shoreTrees?: Float32Array } };

const known = new WeakMap<Float32Array, Patch[]>();
/** The patches of a tile that have fireflies, once for each. */
function patchesOf({ tile, mesh: { shoreTrees } }: FireflyTile): readonly Patch[] {
  if (!shoreTrees) return [];
  let patches = known.get(shoreTrees);
  if (patches) return patches;
  const found = new Map<string, Patch>();
  const across = 2 ** (TREES.level - tile.z);
  for (let i = 0; i < shoreTrees.length; i += SHORE_STRIDE) {
    const [x = 0, y = 0, radius = 0, east = 0, south = 0] = shoreTrees.subarray(i);
    const [col, row] = [
      Math.floor((tile.x + x / EXTENT) * across),
      Math.floor((tile.y + y / EXTENT) * across),
    ];
    const dice = (k: number) => sample(cellHash(col, row), 0, k);
    if (dice(0) >= TREES.share) continue;
    const key = `${col}/${row}`;
    let patch = found.get(key);
    if (!patch) {
      patch = { rank: dice(1), most: 1 + Math.floor(dice(2) * TREES.most), trees: [] };
      found.set(key, patch);
    }
    const seed = cellHash(tile.x * EXTENT + Math.round(x), tile.y * EXTENT + Math.round(y));
    const at = tileToLngLat(tile, { x, y });
    patch.trees.push({ key: at.join(), at, radius, water: [east, south], seed });
  }
  patches = [...found.values()];
  for (const { trees } of patches) trees.sort((a, b) => a.seed - b.seed);
  known.set(shoreTrees, patches);
  return patches;
}

/** The trees with fireflies in them, the likeliest first, less those a streetlight shines on. */
export function fireflyTrees(
  tiles: readonly FireflyTile[],
  fixtures: readonly StreetFixture[],
): FireflyTree[] {
  const patches = tiles.flatMap(patchesOf).sort((a, b) => a.rank - b.rank);
  if (!patches.length) return [];
  const lamps = fixtures.flatMap((fixture) =>
    fixture.kind === 'streetlight' && !fixture.out && fixture.state !== LampState.dead
      ? [fixture.tip]
      : [],
  );
  return patches.flatMap(({ trees, most }) =>
    trees
      .filter(({ at }) => {
        const { to } = localMetricProjection(at);
        const off = TREES.lamp / METERS_PER_DEGREE;
        return lamps.every(
          (lamp) => Math.abs(lamp[1] - at[1]) > off || Math.hypot(...to(lamp)) > TREES.lamp,
        );
      })
      .slice(0, most),
  );
}

/** How many of them are out, 0-1, whatever tree they are in. */
export function firefliesOut({
  minutes,
  night,
  rain,
  wind,
}: Pick<FireflyScene, 'minutes' | 'night' | 'rain' | 'wind'>): number {
  const hour = minutes / 60 + (minutes < 12 * 60 ? 24 : 0);
  const next = HOURS.findIndex(([from]) => hour < from);
  if (rain >= DRY.none || night <= DUSK || next < 1) return 0;
  const [[from, few], [to, many]] = [HOURS[next - 1]!, HOURS[next]!];
  const calm = Math.max(0, Math.min(1, (CALM.few - wind) / (CALM.few - CALM.all)));
  return (
    between([few, many], (hour - from) / (to - from)) *
    Math.min(1, (night - DUSK) / 0.2) *
    between([CALM.left, 1], calm) *
    between([1, DRY.left], Math.min(1, rain / DRY.few))
  );
}

/** What of a flash there is so far into it, 0-1: it comes, stays a while and goes. */
const flash = (t: number) => (t <= 0 || t >= 1 ? 0 : Math.min(1, 1.7 * (1 - Math.abs(2 * t - 1))));

/** One as bright as `light`, so many m from its tree. */
function shine(pen: Pen, [x, y]: Meters, light: number) {
  const [glyph, dimmer] = glow(light);
  pen.mark(glyph, x / pen.wide, y / pen.tall, faded(FIREFLY, dimmer), true);
}

/** One of a tree's: where over it, how it strays, how far behind the beat, and how it takes fright. */
function fly(seed: number, i: number) {
  const dice = (k: number) => sample(seed, i, k);
  const [turn, out] = [2 * Math.PI * dice(1), Math.sqrt(dice(2))];
  return {
    x: Math.cos(turn) * out,
    y: Math.sin(turn) * out,
    paces: [0.35 + 0.4 * dice(3), 0.3 + 0.4 * dice(4)] as const,
    starts: [7 * dice(5), 7 * dice(6)] as const,
    lag: BEAT.lag * dice(7),
    turns: FLIGHT.turns * (2 * dice(8) - 1),
    past: between(FLIGHT.past, dice(9)),
    flees: between(FLIGHT.seconds, dice(10)),
    rate: between(FLIGHT.rate, dice(11)),
    back: between(FLIGHT.back, dice(12)),
  };
}
type Fly = ReturnType<typeof fly>;
type Room = Pick<Pen, 'wide' | 'tall'>;

/** Those of one tree. */
class Swarm {
  /** How many of them are out, 0-1. */
  out = 0;
  /** There is no place for them here any more. */
  leaves = false;
  readonly touches: LiveTouch[];
  private readonly flies: Fly[];
  private readonly beat: number;
  private readonly to: (at: LngLat) => Meters;
  private scare: Scare | undefined;

  constructor(
    readonly tree: FireflyTree,
    id: number,
  ) {
    const { at, seed, water } = tree;
    const count = Math.round(between(SWARM.count, sample(seed, 0, 21)));
    this.flies = Array.from({ length: count }, (_, i) => fly(seed, i));
    this.beat = between(BEAT.seconds, sample(seed, 0, 22));
    const { to } = localMetricProjection(at);
    this.to = (place) => {
      const [east, north] = to(place);
      return [east, -north];
    };
    const touch = { id, at, age: 0, seconds: Infinity };
    this.touches = [{ ...touch, layer: 'over', draw: (pen) => this.draw(pen) }];
    const bank = Math.hypot(...water);
    if (bank > 0 && bank < MIRROR.bank)
      this.touches.push({ ...touch, layer: 'water', draw: (pen) => this.mirror(pen, bank) });
  }

  /** Whether any of them can be seen. */
  shows(now: number) {
    const { scare } = this;
    if (this.out * this.flies.length < 1) return false;
    if (!scare || now - scare.since < FLIGHT.dark + FLIGHT.seconds[0]) return true;
    return scare.left !== undefined && now >= scare.left + FLIGHT.back[0];
  }

  /** What of all that they flee has come to their tree, or that it has gone. */
  meet(now: number, ...frights: (Gust | undefined)[]) {
    const { scare, tree } = this;
    const near = frights.find(
      (one) => one && Math.hypot(...this.to(one.at)) < one.radius + 0.7 * tree.radius,
    );
    if (!near) {
      if (scare && now > (scare.left ??= now) + FLIGHT.back[1] + FLIGHT.homing)
        this.scare = undefined;
      return;
    }
    if (scare) {
      if (scare.left === undefined) return;
      // Here again before they were off.
      if (now - scare.since < FLIGHT.dark + FLIGHT.seconds[1]) {
        scare.left = undefined;
        return;
      }
    }
    const { radius, dir } = near;
    const away = this.flies.reduce(
      (bits, { back }, i) => (scare && now < scare.left! + back ? bits | (1 << i) : bits),
      0,
    );
    this.scare = { from: this.to(near.at), radius, dir, since: now, left: undefined, away };
  }

  /** How bright one of the first `count` is by the beat of its tree. */
  private light(i: number, now: number, count: number): number {
    const { seed } = this.tree;
    const beats = now / this.beat + sample(seed, 0, 23) - this.flies[i]!.lag;
    const beat = Math.floor(beats),
      t = beats - beat;
    if (t < BEAT.lit) return sample(seed, i, 100 + beat) < BEAT.misses ? 0 : flash(t / BEAT.lit);
    const [from, to] = BEAT.stray;
    if (t < from || t > to || sample(seed, 99, beat) >= BEAT.strays) return 0;
    const stray = Math.floor(sample(seed, 98, beat) * count);
    return stray === i ? flash((t - from) / (to - from)) : 0;
  }
  /** How far from the trunk they are, across and down, m: from far off a few characters. */
  private reach({ wide, tall }: Room): Meters {
    const crown = SWARM.reach * this.tree.radius;
    return [Math.max(crown, SWARM.least[0] * wide), Math.max(crown, SWARM.least[1] * tall)];
  }
  /** Where one is over its tree, m. */
  private place({ x, y, paces, starts }: Fly, now: number, room: Room): Meters {
    const [across, down] = this.reach(room);
    const drift = Math.max(SWARM.drift[0], SWARM.drift[1] * room.wide);
    return [
      x * across + drift * Math.sin(now * paces[0] + starts[0]),
      y * down + drift * Math.sin(now * paces[1] + starts[1]),
    ];
  }
  /** The way it flees and how far, m: out of what frightened it, or with the wind. */
  private escape(one: Fly, { from, radius, dir, since }: Scare, room: Room): Meters {
    const [x, y] = this.place(one, since, room);
    const [east, south] = [x - from[0], y - from[1]];
    const off = Math.hypot(east, south);
    const aside = 0.6 / (off || 1);
    const way = dir ? [dir[0] + east * aside, dir[1] + south * aside] : [east, south];
    const turn = Math.atan2(way[1]!, way[0]!) + one.turns;
    const far = Math.min(FLIGHT.most, Math.max(0, radius - off * Math.cos(one.turns)) + one.past);
    return [Math.cos(turn) * far, Math.sin(turn) * far];
  }

  /** All that can be seen now, each where it is, m from the trunk, and how bright. */
  private *lit(now: number, room: Room): Generator<readonly [Meters, number]> {
    const { scare, flies } = this;
    const [across, down] = this.reach(room);
    const characters = (Math.PI * across * down) / (room.wide * room.tall);
    const most = Math.min(flies.length, Math.ceil(SWARM.room * characters));
    const count = Math.floor(most * this.out);
    for (let i = 0; i < count; i++) {
      const one = flies[i]!;
      const back = scare && scare.left !== undefined ? scare.left + one.back : Infinity;
      if (!scare || now >= back) {
        const light = this.light(i, now, count);
        if (!light) continue;
        const at = this.place(one, now, room);
        const homing = scare ? 1 - easeOut((now - back) / FLIGHT.homing) : 0;
        if (!homing) yield [at, light];
        else {
          const [x, y] = this.escape(one, scare!, room);
          const from = (homing * FLIGHT.from) / Math.hypot(x, y);
          yield [[at[0] + x * from, at[1] + y * from], light];
        }
        continue;
      }
      const age = now - scare.since;
      if ((scare.away >> i) & 1 || age >= FLIGHT.dark + one.flees) continue;
      if (age < FLIGHT.dark) {
        const light = this.light(i, now, count) * (1 - age / FLIGHT.dark);
        if (light) yield [this.place(one, now, room), light];
        continue;
      }
      const t = (age - FLIGHT.dark) / one.flees;
      // Each stays dark a moment longer before its first.
      const light = flash(
        2 * (((age - FLIGHT.dark) * one.rate + 0.5 + (0.5 * one.lag) / BEAT.lag) % 1),
      );
      if (!light) continue;
      const [[x, y], [dx, dy]] = [this.place(one, now, room), this.escape(one, scare, room)];
      const gone = easeOut(t, 1.5);
      yield [[x + dx * gone, y + dy * gone], light * (1 - 0.6 * t)];
    }
  }

  private draw(pen: Pen) {
    for (const [at, light] of this.lit(pen.age, pen)) shine(pen, at, light);
  }
  /** As they show in the water below their tree, over the bank from it. */
  private mirror(pen: Pen, bank: number) {
    const [east, south] = this.tree.water.map((m) => m / bank) as [number, number];
    for (const [[x, y], light] of this.lit(pen.age, pen)) {
      if (light < 0.34) continue;
      const over = Math.max(
        MIRROR.apart * pen.wide,
        (1 + MIRROR.deep) * (bank - x * east - y * south),
      );
      const sways = 0.5 * Math.sin(2 * pen.age + x);
      pen.mark(
        light < 0.67 ? "'" : '+',
        (x + over * east) / pen.wide + sways,
        (y + over * south) / pen.tall,
        faded(FIREFLY, light < 0.67 ? 2 : 1),
        true,
      );
    }
  }
}

export type FireflyScene = {
  zoom: number;
  bounds: LngLatBounds;
  tiles: readonly FireflyTile[];
  /** The street hardware as it stands now, with what is dark marked `out` (power.ts). */
  fixtures: readonly StreetFixture[];
  /** The city's local time, minutes past midnight; and 0 by day, 1 in the dark. */
  minutes: number;
  night: number;
  /** How hard it rains, and the wind without its gusts (life/wind.ts `windStrength`). */
  rain: number;
  wind: number;
  /** Light that the visitor shines on the ground, which they flee. */
  light?: Fright | undefined;
  /** Where the mouse is on the ground while it carries no light: some come to it (firefly-guests.ts). */
  mouse?: LngLat | undefined;
  /** The gust of a quick drag (touch/gust.ts), which takes them along. */
  gust?: { lngLat: LngLat; radiusM: number; dir: Meters } | undefined;
};

const NONE: readonly LiveTouch[] = [];

/** All fireflies in view. */
export class Fireflies {
  private serial = 0;
  private swarms = new Map<string, Swarm>();
  private live: readonly LiveTouch[] = NONE;
  /** The trees that have some, and what of. */
  private trees: readonly FireflyTree[] = [];
  private of: Pick<FireflyScene, 'tiles' | 'fixtures'> | undefined;
  private within: LngLatBounds | undefined;
  /** When they were last drawn, s. */
  private last = Infinity;
  private guests = new Guests((pen, at, t) => {
    const light = flash(t);
    if (light) shine(pen, at, light);
  });

  /** Whether there is nothing to draw, nor will be soon: all that is asked by day. */
  idle(night: number, zoom: number) {
    return !this.swarms.size && (night <= DUSK || zoom < VIEW.zoom);
  }

  /** Those out at `now`, ms, as touches; the same ones from frame to frame. */
  drawn(now: number, scene: FireflyScene): readonly LiveTouch[] {
    const out = scene.zoom < VIEW.zoom ? 0 : firefliesOut(scene);
    if (!out && (!this.swarms.size || scene.zoom < VIEW.zoom)) {
      if (this.swarms.size) this.clear();
      return NONE;
    }
    this.settle(scene, out > 0);
    const at = now / 1000;
    const step = Math.min(0.25, Math.max(0, at - this.last)) / COMES;
    this.last = at;
    const { light, gust } = scene;
    const blows = gust && { at: gust.lngLat, radius: gust.radiusM, dir: gust.dir };
    for (const [key, swarm] of this.swarms) {
      const most = swarm.leaves ? 0 : out;
      const more = most - swarm.out;
      swarm.out = Math.abs(more) <= step ? most : swarm.out + Math.sign(more) * step;
      if (!swarm.out && !most) {
        this.swarms.delete(key);
        this.live = [...this.swarms.values()].flatMap(({ touches }) => touches);
        continue;
      }
      swarm.meet(at, light, blows);
      for (const touch of swarm.touches) touch.age = at;
    }
    const home = [...this.swarms.values()].flatMap((swarm) =>
      swarm.shows(at) ? [swarm.tree] : [],
    );
    const guests = this.guests.drawn(at, home, blows ? undefined : scene.mouse, scene.zoom);
    return guests ? [...this.live, guests] : this.live;
  }

  /** Finds their trees again if the map has moved, or anything about them has changed. */
  private settle({ tiles, fixtures, bounds }: FireflyScene, more: boolean) {
    const { of } = this;
    const same =
      of?.fixtures === fixtures &&
      of.tiles.length === tiles.length &&
      tiles.every(({ mesh }, i) => mesh === of.tiles[i]!.mesh);
    if (same && more && bounds === this.within) return;
    if (!same) {
      this.of = { tiles, fixtures };
      this.trees = fireflyTrees(tiles, fixtures);
      const trees = new Set(this.trees.map(({ key }) => key));
      for (const [key, swarm] of this.swarms) swarm.leaves = !trees.has(key);
    }
    this.within = more ? bounds : undefined;
    const [west, south, east, north] = bounds;
    const [lng, lat] = localMetricProjection([west, south]).from([VIEW.spare, VIEW.spare]);
    const [dx, dy] = [lng - west, lat - south];
    const seen = ({ at: [x, y] }: FireflyTree) =>
      x > west - dx && x < east + dx && y > south - dy && y < north + dy;
    let staying = 0;
    for (const [key, swarm] of this.swarms)
      if (!seen(swarm.tree)) this.swarms.delete(key);
      else if (!swarm.leaves) staying++;
    // Whoever is here stays, so that a pan does not move them from tree to tree.
    for (const tree of more ? this.trees : []) {
      if (staying >= VIEW.trees) break;
      if (this.swarms.has(tree.key) || !seen(tree)) continue;
      this.swarms.set(tree.key, new Swarm(tree, --this.serial));
      staying++;
    }
    this.live = [...this.swarms.values()].flatMap(({ touches }) => touches);
  }

  /** Something frightened them only for a moment: a click on their tree. */
  scatter(fright: Fright, now: number) {
    for (const swarm of this.swarms.values()) {
      swarm.meet(now / 1000, fright);
      swarm.meet(now / 1000);
    }
  }

  /** Where some can be seen, for the legend. */
  shown(now: number): LngLat[] {
    return [...this.swarms.values()].flatMap((swarm) =>
      swarm.shows(now / 1000) ? [swarm.tree.at] : [],
    );
  }

  clear() {
    this.swarms.clear();
    this.live = NONE;
    this.guests.clear();
    this.of = this.within = undefined;
  }
}

/**
 * Where carabaos lie in the heat (wildlife/wallow.ts): a lattice over the whole world, each cell of
 * it with one place at most, in the water by an open bank or in a pool of mud close to it, and always
 * the same animals there. Places are found on the mapped shapes, not on screen, so they are known
 * before they come into view and are the same at every zoom. And each is found on the shapes of one
 * tile alone: if it hung on those of the next one, it would only come to be when that is loaded, and
 * that is when the map has been moved that far and the place has long been in view.
 */
import { localMetricProjection } from '@atlas/shared';
import { project, unproject } from '../camera';
import { cellHash } from '../glyphs/select';
import { sample } from '../life/exhaust';
import type { LifeGeometry } from '../life/geometry';
import type { LngLatBounds } from '../life/procession';
import type { LifeTile } from '../life/simulate';
import { between } from '../touch/ink';
import type { LngLat } from './scene';
import { Shore } from './shore';
import { landKnown, landOf, type BankLand, type Room } from './wallow-ground';

export const SITES = {
  /** A px of the map at this zoom is a cell of the lattice, about 74 m a side in the tropics. */
  zoom: 10,
  /**
   * The zoom of the most detailed tiles (docs/DATA.md §2), which are so many cells wide. Others are only
   * shown until these are there, and know the land less well.
   */
  tiles: 16,
  across: 8,
  /** How many places in its cell a herd looks at, and how far they keep from the cell's rim. */
  tries: 9,
  rim: 0.12,
  /** The share of the cells with a place that have a herd: with a field `near` it, m, and with none. */
  share: { farm: 0.6, other: 0.2 },
  near: 90,
  /**
   * How many cells are gone through in a frame at least, and in a second: a slow one has fewer frames.
   * Of the tiles that are new, it is one in a frame.
   */
  atOnce: [10, 600],
  /** Two herds closer than this, m, are one too many: the one that comes less often gives way. */
  apart: 50,
} as const;
/**
 * The bank, m: how far off it is looked for, how wide the water has to be and how long, which leaves
 * out brooks and swimming pools, and how far from it they lie.
 */
const BANK = { far: 26, wide: 8, long: 28, off: [1.8, 3.4] } as const;
/** How many of each, 1 to 3 to a herd; and how far apart they lie along the bank, m. */
const HERD = { alone: 0.32, two: 0.76, gap: [4.2, 6.2], apart: 3.2 } as const;
/**
 * How far an animal's way is from that of the bank, radians, and how often and how far it lies
 * turned to the open water; and its length ahead of its middle and behind it, and the water it takes
 * to its sides, m.
 */
const LIES = {
  slant: 0.45,
  turned: 0.25,
  out: [0.7, 1.2],
  nose: 1.8,
  tail: 1.5,
  side: 1.4,
} as const;
/** What they keep away from, m. The bank itself may be a field, and a pool is never in one. */
const CLEAR: Room = { built: 12, field: 0, trees: 1.5 };
/** And how far from a bridge, or from a footpath to a pool. */
const PATH = { bridge: 12, pool: 5.5 } as const;
/**
 * Pools of mud: the share of the herds that lie in one if there is room, half as long and as wide as
 * they are, m, for one animal and for two, and how often it is two; how far from the water's edge its
 * middle is, m, and along it; and how many ways and shapes there are, so that few are drawn.
 */
const MUD = {
  share: 0.3,
  size: [
    [3.7, 2.6],
    [4.6, 3.4],
  ],
  two: 0.35,
  inland: [5, 21],
  along: 9,
  tries: 7,
  ways: 4,
  shapes: 2,
} as const;
/** The share of the herds with an egret on one of the backs. */
const EGRET = 0.34;
/** An animal's place, and its way, radians from east to north. */
export type Bather = { seed: number; lng: number; lat: number; way: number };
/** Half as long and as wide as it is, m, and which way it is long: `turn` of `MUD.ways` in half a turn. */
export type Pool = {
  lng: number;
  lat: number;
  long: number;
  wide: number;
  turn: number;
  shape: number;
};
export type Site = {
  /** Its cell of the lattice. */
  key: number;
  seed: number;
  lng: number;
  lat: number;
  /** It comes where more than this share of a crowd is shown, 0-1. */
  late: number;
  bathers: readonly Bather[];
  /** The mud they lie in; without it they are in the water. */
  pool?: Pool;
  /** Which of them has an egret on its back. */
  egret?: number;
};

type Spot = readonly [east: number, north: number];
const toward = ([x, y]: Spot, way: number, far: number): Spot => [
  x + Math.cos(way) * far,
  y + Math.sin(way) * far,
];
/** Eight ways around. */
const AROUND = Array.from({ length: 8 }, (_, i) => (i * Math.PI) / 4);

/** Where the bank is that is closest to a place on the water, by meters from there. */
type Bank = {
  spot: Spot;
  /** Radians from east to north: straight out of the water. */
  out: number;
};

/**
 * A tile, and what is known of it: its water; its land, once somebody asks; and by cell who lies there,
 * `null` for nobody. It is kept for as long as the tile is.
 */
type Ground = {
  tile: LifeTile;
  shore: Shore;
  land?: BankLand;
  sites: Map<number, Site | null>;
};
const grounds = new WeakMap<LifeGeometry, Ground>();
function groundOf(tile: LifeTile, river: number): Ground {
  let ground = grounds.get(tile.life);
  if (!ground) grounds.set(tile.life, (ground = { tile, shore: new Shore(), sites: new Map() }));
  // Where the water ends elsewhere, they lie elsewhere.
  if (ground.shore.update([ground.tile], river)) ground.sites.clear();
  return ground;
}

export class WallowSites {
  private tiles: readonly LifeTile[] = [];
  private grounds: readonly Ground[] = [];
  private river = 0;
  /** How many more cells may be gone through now. */
  private left = Infinity;

  /** Whether the tiles are others than the last ones, or how high the rivers stand (`WildScene.river`). */
  update(tiles: readonly LifeTile[], river = 0): boolean {
    const turned = river !== this.river;
    if (tiles === this.tiles && !turned) return false;
    this.tiles = tiles;
    this.river = river;
    const last = this.grounds;
    this.grounds = tiles
      .filter(({ tile }) => tile.z === SITES.tiles)
      .map((tile) => groundOf(tile, river));
    return (
      turned ||
      this.grounds.length !== last.length ||
      this.grounds.some((one, i) => one !== last[i])
    );
  }

  /**
   * Those in a view, whoever comes most often first. No more than `atOnce` cells are gone through at a
   * time: until all of the view's are, it is undefined, or it would depend on where one came from.
   */
  within([west, south, east, north]: LngLatBounds, atOnce: number): Site[] | undefined {
    const [x0, y0] = project(west, north, SITES.zoom),
      [x1, y1] = project(east, south, SITES.zoom);
    const all: Site[] = [];
    this.left = atOnce;
    // A herd may lie a little beyond its own cell.
    for (let row = Math.floor(y0) - 1; row <= Math.floor(y1) + 1; row++)
      for (let col = Math.floor(x0) - 1; col <= Math.floor(x1) + 1; col++) {
        const site = this.at(col, row);
        if (site === undefined) return undefined;
        if (!site) continue;
        const { lng, lat } = site;
        if (lng >= west && lng <= east && lat >= south && lat <= north) all.push(site);
      }
    this.left = Infinity;
    return all.filter((site) => !this.yields(site)).sort((a, b) => a.late - b.late);
  }
  /** Whether one of them has a place within `far` m of there, hot or not: undefined as `within` is. */
  isBy(at: LngLat, far: number, atOnce: number): boolean | undefined {
    const { to, from } = localMetricProjection([...at]);
    // The middle of a herd is not that far from any of it.
    const reach = far + 2 * HERD.gap[1];
    const near = this.within([...from([-reach, -reach]), ...from([reach, reach])], atOnce);
    return near?.some(({ bathers }) =>
      bathers.some(({ lng, lat }) => Math.hypot(...to([lng, lat])) < far),
    );
  }
  /** Whether another herd of the same tile that comes more often is right beside it. */
  private yields({ key, lng, lat, late }: Site): boolean {
    const [col, row] = [key % 2 ** 23, Math.floor(key / 2 ** 23)];
    const own = this.groundAt(col, row);
    const { to } = localMetricProjection([lng, lat]);
    for (let i = 0; i < 9; i++) {
      const [x, y] = [col - 1 + (i % 3), row - 1 + Math.floor(i / 3)];
      const other = i !== 4 && this.groundAt(x, y) === own && this.at(x, y);
      if (!other || other.late >= late) continue;
      if (Math.hypot(...to([other.lng, other.lat])) < SITES.apart) return true;
    }
    return false;
  }

  private groundAt(col: number, row: number): Ground | undefined {
    const [x, y] = [col, row].map((at) => Math.floor(at / SITES.across));
    return this.grounds.find(({ tile: { tile } }) => tile.x === x && tile.y === y);
  }
  /** The one of a cell, if it has any: undefined while that has to wait for the next frame. */
  private at(col: number, row: number): Site | null | undefined {
    const ground = this.groundAt(col, row);
    if (!ground) return null;
    const key = row * 2 ** 23 + col;
    let site = ground.sites.get(key);
    if (site !== undefined) return site;
    const seed = cellHash(col, row);
    const rank = sample(seed, 0, 230);
    if (rank >= SITES.share.farm) site = null;
    else if (this.left < 1) return undefined;
    else {
      this.left--;
      site = this.find(ground, col, row, seed, rank);
      if (site === undefined) return undefined;
    }
    ground.sites.set(key, site);
    return site;
  }
  private find(
    ground: Ground,
    col: number,
    row: number,
    seed: number,
    rank: number,
  ): Site | null | undefined {
    const { tile, shore } = ground;
    const dice = (tag: number, range: readonly [number, number] = [0, 1]) =>
      between(range, sample(seed, 0, tag));
    for (let i = 0; i < SITES.tries; i++) {
      const [x, y] = [col, row].map(
        (at, k) => at + SITES.rim + (1 - 2 * SITES.rim) * sample(seed, i, 231 + k),
      ) as [number, number];
      const start = unproject(x, y, SITES.zoom);
      // Most of the world is dry, and there nobody has to know the land.
      if (!shore.wet(start)) continue;
      if (!ground.land) {
        const known = landKnown(tile);
        ground.land = landOf(tile);
        // That was enough for one frame.
        if (!known && this.left < Infinity) {
          this.left = 0;
          return undefined;
        }
      }
      const by: Place = { shore, land: ground.land, ...localMetricProjection(start) };
      const share = SITES.share[by.land.farmed(start, SITES.near) ? 'farm' : 'other'];
      const bank = rank < share && bankBy(start, by);
      if (!bank) continue;
      const lies = (dice(233) < MUD.share && inMud(seed, bank, by)) || inWater(seed, bank, by);
      if (!lies) continue;
      const { bathers } = lies;
      const site: Site = {
        ...{ key: row * 2 ** 23 + col, seed, late: rank / share, ...lies },
        lng: bathers.reduce((sum, { lng }) => sum + lng, 0) / bathers.length,
        lat: bathers.reduce((sum, { lat }) => sum + lat, 0) / bathers.length,
      };
      if (dice(234) < EGRET) site.egret = Math.floor(dice(235) * bathers.length);
      return site;
    }
    return null;
  }
}

/** What there is to go by round a place, and that place as the middle of its meters. */
type Place = { shore: Shore; land: BankLand } & ReturnType<typeof localMetricProjection>;
/** Whether the tile knows of all there is within so many m of a spot. */
const knows = ({ shore, from }: Place, [x, y]: Spot, far: number) =>
  [-far, far].every((dx) => [-far, far].every((dy) => shore.knows(from([x + dx, y + dy]))));

/** `null` on land, in the middle of a lake, in a pool and at the edge of the tile. */
function bankBy(start: LngLat, by: Place): Bank | null {
  const { shore, land, to, from } = by;
  const { far } = BANK;
  const edge = knows(by, [0, 0], far) && land.bank(start, far);
  if (!edge) return null;
  const spot = to([...edge]);
  const out = Math.atan2(spot[1], spot[0]);
  if (shore.wet(from([...toward(spot, out, 0.7)]))) return null;
  // Across the water, and along it.
  const [wide, long] = [out, out + Math.PI / 2].map((way) => {
    const [behind, ahead] = shore.reach(start, toward([0, 0], way, 1), far) ?? [0, 0];
    return ahead - behind;
  }) as [number, number];
  return wide < BANK.wide || Math.max(wide, long) < BANK.long ? null : { spot, out };
}

function inWater(seed: number, { spot, out }: Bank, by: Place) {
  const { shore, land } = by;
  const from = (spot: Spot): LngLat => by.from([...spot]);
  const size = sample(seed, 0, 236);
  const count = size < HERD.alone ? 1 : size < HERD.two ? 2 : 3;
  const spots: Spot[] = [];
  const bathers: Bather[] = [];
  // The first is at the bank that was found, and the others to its sides.
  const flip = sample(seed, 0, 237) < 0.5 ? 1 : -1;
  for (let i = 0; i < count; i++) {
    const along = i && flip * (i % 2 ? 1 : -1) * between(HERD.gap, sample(seed, i, 238));
    const beside = toward(spot, out + Math.PI / 2, along);
    // When the river is low, its edge is out there somewhere.
    let off = 5;
    while (off < BANK.far && shore.bare(from(toward(beside, out, -off)))) off++;
    const before = toward(beside, out, -off);
    const [, ahead] = shore.reach(from(before), toward([0, 0], out, 1), 12) ?? [0, 12];
    if (ahead >= 12) continue;
    const edge = from(toward(before, out, ahead + 0.6));
    const place = toward(before, out, ahead - between(BANK.off, sample(seed, i, 239)));
    const turned = sample(seed, i, 240) < LIES.turned;
    // Along the bank, up it or down it; or with its nose to the open water.
    const up = sample(seed, i, 241) < 0.5 ? 1 : -1;
    const way =
      out +
      up * (Math.PI / 2) +
      (turned
        ? up * between(LIES.out, sample(seed, i, 242))
        : between([-LIES.slant, LIES.slant], sample(seed, i, 242)));
    const at = from(place);
    const wet = (spot: Spot) => shore.wet(from(spot));
    if (
      !AROUND.every((round) => wet(toward(place, round, LIES.side))) ||
      !wet(toward(place, way, LIES.nose)) ||
      !wet(toward(place, way, -LIES.tail)) ||
      spots.some(([x, y]) => Math.hypot(x - place[0], y - place[1]) < HERD.apart) ||
      !land.open(edge, { ...CLEAR, trees: 0 }) ||
      !land.open(at, CLEAR) ||
      !knows(by, place, CLEAR.built) ||
      shore.bridged(at, PATH.bridge)
    )
      continue;
    spots.push(place);
    bathers.push({
      seed: Math.floor(sample(seed, i, 243) * 2 ** 32),
      lng: at[0],
      lat: at[1],
      way,
    });
  }
  return bathers.length ? { bathers } : undefined;
}

function inMud(seed: number, { spot, out }: Bank, by: Place) {
  const { shore, land } = by;
  const from = (spot: Spot): LngLat => by.from([...spot]);
  const count = sample(seed, 0, 244) < MUD.two ? 2 : 1;
  const turn = Math.floor(sample(seed, 0, 245) * MUD.ways);
  const along = (turn * Math.PI) / MUD.ways;
  for (let i = 0; i < MUD.tries; i++) {
    // Where there is no room for two there may be for one.
    const many = i < 4 ? count : 1;
    const [long, wide] = MUD.size[many - 1]!;
    const beside = between([-MUD.along, MUD.along], sample(seed, i, 246));
    const inland = between(MUD.inland, sample(seed, i, 247));
    const middle = toward(toward(spot, out + Math.PI / 2, beside), out, inland);
    const at = from(middle);
    if (!knows(by, middle, CLEAR.built)) continue;
    const rim = AROUND.map((way) => from(toward(middle, way, long + 1)));
    if (rim.some((at) => shore.wet(at) || shore.floods(at))) continue;
    const room = { built: CLEAR.built, field: long + 1.5, trees: long + CLEAR.trees };
    if (!land.open(at, room) || land.passed(at, PATH.pool)) continue;
    const bathers = Array.from({ length: many }, (_, k): Bather => {
      // Two lie beside each other, one a little further on.
      const side = many > 1 ? (k ? 1 : -1) : 0;
      const [lng, lat] = from(
        toward(toward(middle, along, side * 0.75), along + Math.PI / 2, side * 1.5),
      );
      const back = sample(seed, k, 249) < 0.5 ? Math.PI : 0;
      const way = along + back + between([-0.3, 0.3], sample(seed, k, 248));
      return { seed: Math.floor(sample(seed, k, 243) * 2 ** 32), lng, lat, way };
    });
    const shape = Math.floor(sample(seed, 0, 250) * MUD.shapes);
    return { bathers, pool: { lng: at[0], lat: at[1], long, wide, turn, shape } };
  }
  return undefined;
}

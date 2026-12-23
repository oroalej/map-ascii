/**
 * Where carabaos lie in the heat (wildlife/wallow.ts): a lattice over the whole world, each cell of
 * it with one place at most, in the water by an open bank or in a pool of mud close to it, and always
 * the same animals there. Places are found on the mapped shapes, not on screen, so they are known
 * before they come into view and are the same at every zoom.
 */
import { localMetricProjection } from '@atlas/shared';
import { project, unproject } from '../camera';
import { cellHash } from '../glyphs/select';
import { sample } from '../life/exhaust';
import type { LngLatBounds } from '../life/procession';
import type { LifeTile } from '../life/simulate';
import { between } from '../touch/ink';
import type { LngLat } from './scene';
import { Shore } from './shore';
import { BankLand, type Room } from './wallow-ground';

export const SITES = {
  /** A px of the map at this zoom is a cell of the lattice, about 62 m a side in the tropics. */
  zoom: 10.25,
  /** How many places in its cell a herd looks at, and how far they keep from the cell's rim. */
  tries: 9,
  rim: 0.12,
  /** The share of the cells with a place that have a herd: with a field `near` it, m, and with none. */
  share: { farm: 0.6, other: 0.2 },
  near: 90,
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
    [2.9, 2.05],
    [3.5, 2.5],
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
/** So many cells are remembered at most. */
const KNOWN = 3000;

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

export class WallowSites {
  private readonly shore = new Shore();
  private readonly land = new BankLand();
  /** By cell; `null` where there is none. */
  private known = new Map<number, Site | null>();

  /** Whether the tiles are others than the last ones. */
  update(tiles: readonly LifeTile[]): boolean {
    if (!this.shore.update(tiles)) return false;
    this.land.update(tiles);
    return true;
  }

  /** Those in a view, whoever comes most often first. */
  within([west, south, east, north]: LngLatBounds): Site[] {
    const [x0, y0] = project(west, north, SITES.zoom),
      [x1, y1] = project(east, south, SITES.zoom);
    if (this.known.size > KNOWN) this.known.clear();
    const all: Site[] = [];
    // A herd may lie a little beyond its own cell.
    for (let row = Math.floor(y0) - 1; row <= Math.floor(y1) + 1; row++)
      for (let col = Math.floor(x0) - 1; col <= Math.floor(x1) + 1; col++) {
        const site = this.at(col, row);
        if (!site) continue;
        const { lng, lat } = site;
        if (lng < west || lng > east || lat < south || lat > north) continue;
        if (!this.yields(site, col, row)) all.push(site);
      }
    return all.sort((a, b) => a.late - b.late);
  }
  /** Whether another herd that comes more often is right beside it. */
  private yields({ lng, lat, late }: Site, col: number, row: number): boolean {
    const { to } = localMetricProjection([lng, lat]);
    for (let i = 0; i < 9; i++) {
      const other = i !== 4 && this.at(col - 1 + (i % 3), row - 1 + Math.floor(i / 3));
      if (!other || other.late >= late) continue;
      if (Math.hypot(...to([other.lng, other.lat])) < SITES.apart) return true;
    }
    return false;
  }

  /** The one of a cell, if it has any: undefined while the tiles there have not come yet. */
  private at(col: number, row: number): Site | null | undefined {
    const key = row * 2 ** 23 + col;
    let site = this.known.get(key);
    if (site !== undefined) return site;
    const seed = cellHash(col, row);
    const rank = sample(seed, 0, 230);
    site = rank < SITES.share.farm ? this.find(col, row, seed, rank) : null;
    if (site !== undefined) this.known.set(key, site);
    return site;
  }
  private find(col: number, row: number, seed: number, rank: number): Site | null | undefined {
    const key = row * 2 ** 23 + col;
    const dice = (tag: number, range: readonly [number, number] = [0, 1]) =>
      between(range, sample(seed, 0, tag));
    for (let i = 0; i < SITES.tries; i++) {
      const [x, y] = [col, row].map(
        (at, k) => at + SITES.rim + (1 - 2 * SITES.rim) * sample(seed, i, 231 + k),
      ) as [number, number];
      const start = unproject(x, y, SITES.zoom);
      if (!this.shore.knows(start)) return undefined;
      const share = SITES.share[this.land.farmed(start, SITES.near) ? 'farm' : 'other'];
      if (rank >= share) continue;
      const metric = localMetricProjection(start);
      const from = (spot: Spot): LngLat => metric.from([...spot]);
      const bank = this.bankBy(start, metric);
      if (bank === undefined) return undefined;
      if (!bank) continue;
      const lies =
        (dice(233) < MUD.share && this.inMud(seed, bank, from)) || this.inWater(seed, bank, from);
      if (!lies) continue;
      const { bathers } = lies;
      const site: Site = {
        ...{ key, seed, late: rank / share, ...lies },
        lng: bathers.reduce((sum, { lng }) => sum + lng, 0) / bathers.length,
        lat: bathers.reduce((sum, { lat }) => sum + lat, 0) / bathers.length,
      };
      if (dice(234) < EGRET) site.egret = Math.floor(dice(235) * bathers.length);
      return site;
    }
    return null;
  }

  /** `null` on land, in the middle of a lake and in a pool; undefined where the next tile is missing. */
  private bankBy(
    start: LngLat,
    { to, from }: ReturnType<typeof localMetricProjection>,
  ): Bank | null | undefined {
    const { shore, land } = this;
    if (!shore.wet(start)) return null;
    const far = BANK.far;
    if ([-far, far].some((x) => [-far, far].some((y) => !shore.knows(from([x, y])))))
      return undefined;
    const edge = land.bank(start, far);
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

  private inWater(seed: number, { spot, out }: Bank, from: (spot: Spot) => LngLat) {
    const { shore, land } = this;
    const size = sample(seed, 0, 236);
    const count = size < HERD.alone ? 1 : size < HERD.two ? 2 : 3;
    const spots: Spot[] = [];
    const bathers: Bather[] = [];
    // The first is at the bank that was found, and the others to its sides.
    const flip = sample(seed, 0, 237) < 0.5 ? 1 : -1;
    for (let i = 0; i < count; i++) {
      const along = i && flip * (i % 2 ? 1 : -1) * between(HERD.gap, sample(seed, i, 238));
      const before = toward(toward(spot, out + Math.PI / 2, along), out, -5);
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

  private inMud(seed: number, { spot, out }: Bank, from: (spot: Spot) => LngLat) {
    const { shore, land } = this;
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
      if (!shore.knows(at)) continue;
      if (AROUND.some((way) => shore.wet(from(toward(middle, way, long + 1))))) continue;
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
}

/**
 * What the tiles know of a city's cemeteries, in meters: the graves and the way their rows run, and
 * once someone is near enough to see people there, the way in from the street and through between them.
 * Tiles too coarse for graves have the grounds, which get plots of the same density.
 */
import { MERCATOR_METERS } from '@atlas/shared';
import { unproject } from '../../camera';
import { LifeLine, type LifeGeometry } from '../../life/geometry';
import { sample } from '../../life/random';
import type { LifeTile } from '../../life/simulate';
import { EXTENT, hashString } from '../../raster/tile-space';
import type { TileId } from '../../tiles';
import type { LngLat } from '../types';

/** What a grave with the ground round it takes, m²: how many plots an unmapped cemetery gets. */
const ROOM = 5.5;
/** How far apart those are, m: from close by, and where a character covers many of them. */
const PLOTS = { near: 3.4, far: 7 };
/** Candles stand thicker here and thinner there, in patches so large, m. */
const PATCHES = [34, 13] as const;
/** One family in each square of so many m, so that rows of graves are left to be seen. */
const SITES = 8.5;

export type Place = readonly [east: number, south: number];
export type Yard = {
  id: string;
  own: number;
  /** Where its meters count from. */
  at: LngLat;
  /** Each grave's middle, and which way its row runs. */
  graves: { x: number; y: number; dx: number; dy: number; own: number; warm: number }[];
  /** How many graves each of those stands for. */
  each: number;
  /** How far they reach from there. */
  east: number;
  south: number;
  /** The graves with a family, as numbers of `graves`, none close to another. */
  sites: number[];
  /** The graves closest to one of them, itself among them. */
  near: (grave: number) => number[];
  rings: Place[][];
  /** The middle of the streets round it, as pairs of ends. */
  streets: readonly (readonly [Place, Place])[];
};

/**
 * Meters of the equator from where the world's map begins, which patterns are counted in: how many a
 * tile's unit is, and how far on the tile starts.
 */
function worldOf({ z, x, y }: TileId) {
  const unit = MERCATOR_METERS / 2 ** z / EXTENT;
  return (at: number, down: number): Place => [(x * EXTENT + at) * unit, (y * EXTENT + down) * unit]; // prettier-ignore
}

/** 0-1, in hills about so many m across. */
function hills(x: number, y: number, size: number, tag: number) {
  const px = x / size,
    py = y / size;
  const cx = Math.floor(px),
    cy = Math.floor(py);
  const u = eased(px - cx),
    v = eased(py - cy);
  const at = (i: number, j: number) => sample((cx + i) & 0xffffff, (cy + j) & 0xffff, tag);
  const top = at(0, 0) * (1 - u) + at(1, 0) * u;
  return top * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v;
}
const eased = (v: number) => v * v * (3 - 2 * v);

/** Written out, for there are thousands of graves to ask it of. */
export function inside(at: Place, ring: readonly Place[]) {
  const x = at[0],
    y = at[1];
  let within = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!,
      b = ring[j]!;
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) within = !within; // prettier-ignore
  }
  return within;
}

/** In meters of the equator. */
type Piece = {
  id: string;
  tile: TileId;
  life: LifeGeometry;
  graves: { at: Place; own: number }[];
  rings: Place[][];
  /** Its graves are not in the tile. */
  bare: boolean;
};
const pieces = new WeakMap<LifeGeometry, Piece[]>();

/** What one tile has of each cemetery. */
function piecesOf({ tile, life }: LifeTile): Piece[] {
  let found = pieces.get(life);
  if (found) return found;
  const place = worldOf(tile);
  const grounds = [
    ...(life.cemeteryAreas ?? []),
    ...(life.graveyards ?? []).map((yard) => ({ ...yard, hasBurials: false })),
  ];
  // A tile may have a cemetery in several parts.
  found = [...new Set(grounds.map(({ id }) => id))].map((id) => {
    const parts = grounds.filter((one) => one.id === id);
    return {
      ...{ id, tile, life, graves: [], bare: parts.every((part) => !part.hasBurials) },
      rings: parts.map(({ rings }) => (rings[0] ?? []).map(({ x, y }) => place(x, y))),
    };
  });
  const { graves = [] } = life;
  const buried = found.filter(({ bare }) => !bare);
  for (let i = 0; i < graves.length; i += 3) {
    const at = place(graves[i]!, graves[i + 1]!);
    // One on the very edge is the first's; some have no ground on the map.
    let of = buried.find(({ rings }) => rings.some((ring) => inside(at, ring))) ?? buried[0];
    if (!of) {
      of = { ...{ id: `graves/${tile.x}/${tile.y}`, tile, life, graves: [], rings: [] }, bare: false }; // prettier-ignore
      buried.push(of);
      found.push(of);
    }
    of.graves.push({ at, own: graves[i + 2]! });
  }
  pieces.set(life, found);
  return found;
}

/** Plots for a ground whose graves are not on the map, or not yet. */
function plotted({ rings, id }: Piece, apart: number) {
  const out: Piece['graves'] = [];
  const own = hashString(id);
  for (const ring of rings) {
    const xs = ring.map(([x]) => x),
      ys = ring.map(([, y]) => y);
    for (let row = Math.ceil(Math.min(...ys) / apart); row * apart < Math.max(...ys); row++)
      for (let col = Math.ceil(Math.min(...xs) / apart); col * apart < Math.max(...xs); col++) {
        const seed = Math.floor(sample((col ^ own) & 0xffffff, row & 0xffff, 611) * 0x1000000);
        const off = (sample(seed, 1, 612) - 0.5) * 0.5 * apart;
        const at: Place = [col * apart + off, row * apart];
        if (inside(at, ring)) out.push({ at, own: seed });
      }
  }
  return out;
}

/** Who lies within a few steps of whom, asked once for each. */
function neighbors(graves: Yard['graves']) {
  const known = new Map<number, number[]>();
  return (n: number) => {
    let near = known.get(n);
    if (!near) {
      const { x, y } = graves[n]!;
      near = graves.flatMap((grave, i) => (Math.hypot(grave.x - x, (grave.y - y) * 1.3) < 5 ? [i] : [])); // prettier-ignore
      known.set(n, near);
    }
    return near;
  };
}

/** The way each grave's row runs: to whoever lies closest to it. */
function rows(graves: Yard['graves']) {
  const size = 4;
  const cells = new Map<number, number[]>();
  const key = (x: number, y: number) => Math.floor(x / size) * 4096 + Math.floor(y / size);
  graves.forEach(({ x, y }, i) => {
    const list = cells.get(key(x, y));
    if (list) list.push(i);
    else cells.set(key(x, y), [i]);
  });
  const least = new Float64Array(graves.length).fill(size * size);
  const closer = (i: number, dx: number, dy: number, far: number) => {
    if (far >= least[i]!) return;
    least[i] = far;
    const long = Math.sqrt(far) * (dx < 0 ? -1 : 1);
    graves[i]!.dx = dx / long;
    graves[i]!.dy = dy / long;
  };
  // Each two of them once: in one square, and with those to the right and below.
  for (const [at, list] of cells)
    for (const next of [0, 1, 4095, 4096, 4097]) {
      const others = next ? cells.get(at + next) : list;
      if (!others) continue;
      for (const i of list)
        for (const j of others) {
          if (!next && j <= i) continue;
          const dx = graves[j]!.x - graves[i]!.x,
            dy = graves[j]!.y - graves[i]!.y;
          const far = dx * dx + dy * dy;
          if (far < 0.01) continue;
          closer(i, dx, dy, far);
          closer(j, dx, dy, far);
        }
    }
}

const made = new Map<string, { of: readonly Piece[]; yard: Yard | undefined }>();
/** The cemeteries in some tiles, each whole as far as they have it. */
export function yardsOf(tiles: readonly LifeTile[]): Yard[] {
  const finest = Math.max(...tiles.map(({ tile }) => tile.z));
  const all = new Map<string, Piece[]>();
  for (const one of [...tiles].sort((a, b) => b.tile.z - a.tile.z || (a.key < b.key ? -1 : 1)))
    for (const piece of piecesOf(one)) {
      const known = all.get(piece.id);
      if (!known) all.set(piece.id, [piece]);
      // A coarser tile stands in for one that is still loading: then there are two of the same.
      else if (one.tile.z === finest) known.push(piece);
    }
  return [...all].flatMap(([id, of]) => {
    const known = made.get(id);
    if (known && known.of.length === of.length && known.of.every((piece, i) => piece === of[i])) return known.yard ?? []; // prettier-ignore
    const yard = yardOf(id, of);
    if (made.size > 40) made.clear();
    made.set(id, { of, yard });
    return yard ?? [];
  });
}

function yardOf(id: string, parts: readonly Piece[]): Yard | undefined {
  const bare = parts.every((part) => part.bare);
  const apart = parts[0]!.tile.z >= 16 ? PLOTS.near : PLOTS.far;
  const lie = parts.flatMap((part) => (bare ? plotted(part, apart) : part.graves));
  if (!lie.length) return undefined;
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { at } of lie) {
    x0 = Math.min(x0, at[0]);
    x1 = Math.max(x1, at[0]);
    y0 = Math.min(y0, at[1]);
    y1 = Math.max(y1, at[1]);
  }
  const scale = 512 / MERCATOR_METERS;
  const at = unproject(x0 * scale, y0 * scale, 0) as LngLat;
  const cos = Math.cos((at[1] * Math.PI) / 180);
  const from = ([x, y]: Place): Place => [(x - x0) * cos, (y - y0) * cos];
  const graves = lie.map(({ at, own }) => ({
    x: (at[0] - x0) * cos,
    y: (at[1] - y0) * cos,
    dx: 1,
    dy: 0,
    own,
    warm: 0.6 * hills(at[0], at[1], PATCHES[0], 621) + 0.4 * hills(at[0], at[1], PATCHES[1], 622),
  }));
  if (!bare) rows(graves);
  // The first of each square, by its number, has the family.
  const squares = new Map<number, number>();
  lie.forEach(({ at, own }, i) => {
    const key = Math.floor(at[0] / SITES) * 2 ** 24 + Math.floor(at[1] / SITES);
    const now = squares.get(key);
    if (now === undefined || own < graves[now]!.own) squares.set(key, i);
  });
  return {
    ...{ id, own: hashString(id) & 0xffffff, at, graves },
    each: bare ? (apart * apart) / ROOM : 1,
    east: (x1 - x0) * cos,
    south: (y1 - y0) * cos,
    sites: [...squares.values()],
    near: neighbors(graves),
    rings: parts.flatMap((part) => part.rings.map((ring) => ring.map(from))),
    streets: parts.flatMap((part) => streetsOf(part, [x0, y0, x1, y1], from)),
  };
}

/** Streets as close as this to the graves, m, are those one comes in from. */
const BESIDE = 30;
/** What there is of streets in a tile beside graves that reach from one corner to another. */
function streetsOf(
  { tile, life }: Piece,
  [x0, y0, x1, y1]: readonly number[],
  from: (at: Place) => Place,
) {
  const out: (readonly [Place, Place])[] = [];
  const place = worldOf(tile);
  const near = (at: Place) => at[0] > x0! - BESIDE && at[0] < x1! + BESIDE && at[1] > y0! - BESIDE && at[1] < y1! + BESIDE; // prettier-ignore
  for (let line = 0; line < life.kinds.length; line++) {
    if (life.kinds[line]! > LifeLine.path) continue;
    let last: Place | undefined;
    for (let v = life.starts[line]!; v < life.starts[line + 1]!; v++) {
      const at = place(life.coords[v * 2]!, life.coords[v * 2 + 1]!);
      if (last && (near(last) || near(at))) out.push([from(last), from(at)]);
      last = at;
    }
  }
  return out;
}

/**
 * The curbs that fallen leaves lie at (life/drifts.ts), as whoever stirs them up asks for them
 * (leaf-wakes.ts): how far it is to the curb on either side of a vehicle, and how many leaves the
 * trees about there have dropped. A tile's streets and trees are sorted by patches of ground once, so
 * that nobody has to go through all of them for a place.
 */
import { DEFAULT_ROAD_WIDTH_M } from '@atlas/shared';
import { DRIFTS, driftLee, driftSeason, driftThins, driftUnder } from '../life/drifts';
import { LifeLine, type LifeGeometry } from '../life/geometry';
import type { LifeTile } from '../life/simulate';
import { EXTENT, lngLatToTile, metersPerUnit, tileToLngLat } from '../raster/tile-space';
import { TREE_STRIDE } from '../raster/tree-records';
import { BARE, treeLook, treeNow } from '../species';
import type { TileId } from '../tiles';
import type { LngLat, WildScene } from './scene';

/** m east and south. */
export type Meters = readonly [east: number, south: number];

const CURB = {
  /** How large a patch is, m, and how far beyond its tile there are some, for what that repeats of the next. */
  patch: 40,
  beyond: 40,
  /** A vehicle is on a street that runs its way, give or take so much (the cosine of 35 degrees). */
  along: 0.82,
  /** So far inside another street, m, a curb is none: there the two meet. */
  meets: 0.4,
} as const;
/** How far beyond its crown a tree's leaves lie at most, m. */
const BEYOND = DRIFTS.spill + DRIFTS.blown;

/** What of a tile is where: for each patch of ground a list of numbers. */
class Patches {
  private readonly side: number;
  private readonly head: Int32Array;
  private readonly next: number[] = [];
  private readonly what: number[] = [];
  constructor(tile: TileId) {
    this.side = Math.ceil((EXTENT * metersPerUnit(tile) + 2 * CURB.beyond) / CURB.patch);
    this.head = new Int32Array(this.side ** 2).fill(-1);
  }
  private at(meters: number) {
    const patch = Math.floor((meters + CURB.beyond) / CURB.patch);
    return Math.max(0, Math.min(this.side - 1, patch));
  }
  add(what: number, west: number, north: number, east: number, south: number) {
    for (let row = this.at(north); row <= this.at(south); row++)
      for (let col = this.at(west); col <= this.at(east); col++) {
        this.what.push(what);
        this.next.push(this.head[row * this.side + col]!);
        this.head[row * this.side + col] = this.what.length - 1;
      }
  }
  /** Those that may be within `far` of a place; one that is large may come more than once. */
  each(x: number, y: number, far: number, see: (what: number) => void) {
    for (let row = this.at(y - far); row <= this.at(y + far); row++)
      for (let col = this.at(x - far); col <= this.at(x + far); col++)
        for (let i = this.head[row * this.side + col]!; i >= 0; i = this.next[i]!)
          see(this.what[i]!);
  }
}

/** The straight pieces of a tile's streets, from x, y to x, y and half their width, m from its corner. */
type Streets = { patches: Patches; pieces: Float32Array };
const PIECE = 5;
const knownStreets = new WeakMap<LifeGeometry, Streets>();
function streetsOf({ tile, life }: LifeTile): Streets {
  let known = knownStreets.get(life);
  if (known) return known;
  const scale = metersPerUnit(tile),
    patches = new Patches(tile),
    pieces: number[] = [];
  life.kinds.forEach((kind, line) => {
    if (kind > LifeLine.roadMinor) return;
    const half = (life.widths[line] || DEFAULT_ROAD_WIDTH_M) / 2;
    for (let v = life.starts[line]! + 1; v < life.starts[line + 1]!; v++) {
      const [ax, ay, bx, by] = [v * 2 - 2, v * 2 - 1, v * 2, v * 2 + 1].map(
        (i) => life.coords[i]! * scale,
      ) as [number, number, number, number];
      patches.add(
        pieces.length / PIECE,
        Math.min(ax, bx) - half,
        Math.min(ay, by) - half,
        Math.max(ax, bx) + half,
        Math.max(ay, by) + half,
      );
      pieces.push(ax, ay, bx, by, half);
    }
  });
  knownStreets.set(life, (known = { patches, pieces: Float32Array.from(pieces) }));
  return known;
}

/** A tile's trees by where their trunks stand, and how far the widest crown reaches, m. */
type Trees = { patches: Patches; widest: number };
const knownTrees = new WeakMap<Float32Array, Trees>();
function treesOf(tile: TileId, records: Float32Array): Trees {
  let known = knownTrees.get(records);
  if (known) return known;
  const scale = metersPerUnit(tile),
    patches = new Patches(tile);
  let widest = 0;
  for (let i = 0; i < records.length; i += TREE_STRIDE) {
    const [x, y] = [records[i]! * scale, records[i + 1]! * scale];
    patches.add(i, x, y, x, y);
    widest = Math.max(widest, records[i + 2]! * scale);
  }
  knownTrees.set(records, (known = { patches, widest }));
  return known;
}

export type Curb = {
  at: LngLat;
  /** The way to it from the street, and how far it is from the middle of the vehicle, m. */
  out: Meters;
  off: number;
};

/**
 * The curbs to the left and right of a place on a street where someone goes `way`, no further off than
 * `most` m: none where another street comes in.
 */
export function curbsBy(
  tiles: readonly LifeTile[],
  place: LngLat,
  way: Meters,
  most: number,
): Curb[] {
  for (const one of tiles) {
    const { tile } = one;
    const { x: ux, y: uy } = lngLatToTile(tile, ...place);
    if (ux < 0 || uy < 0 || ux >= EXTENT || uy >= EXTENT) continue;
    const scale = metersPerUnit(tile),
      [x, y] = [ux * scale, uy * scale];
    const { patches, pieces } = streetsOf(one);
    // Where it is on the street it follows: how far right of its middle, and how wide that is.
    let nearest = 1,
      half = 0,
      right = 0,
      along: Meters = way;
    patches.each(x, y, 0, (piece) => {
      const at = piece * PIECE;
      const [ax, ay, wide] = [pieces[at]!, pieces[at + 1]!, pieces[at + 4]!];
      const [dx, dy] = [pieces[at + 2]! - ax, pieces[at + 3]! - ay];
      const long = Math.sqrt(dx * dx + dy * dy);
      if (!long) return;
      const cos = (dx * way[0] + dy * way[1]) / long;
      if (Math.abs(cos) < CURB.along) return;
      const share = apartFrom(pieces, at, x, y) / wide;
      if (share >= nearest) return;
      const turn = cos < 0 ? -1 : 1;
      along = [(turn * dx) / long, (turn * dy) / long];
      right = (y - ay) * along[0] - (x - ax) * along[1];
      [nearest, half] = [share, wide];
    });
    if (!half) return [];
    const curbs: Curb[] = [];
    for (const side of [1, -1] as const) {
      const off = half - side * right;
      if (off <= 0 || off > most) continue;
      const out: Meters = [-along[1] * side, along[0] * side];
      const [cx, cy] = [x + out[0] * off, y + out[1] * off];
      let meets = false;
      patches.each(cx, cy, 0, (piece) => {
        const at = piece * PIECE;
        meets ||= apartFrom(pieces, at, cx, cy) < pieces[at + 4]! - CURB.meets;
      });
      if (!meets)
        curbs.push({ at: tileToLngLat(tile, { x: cx / scale, y: cy / scale }), out, off });
    }
    return curbs;
  }
  return [];
}
/** How far a place is from a straight piece. */
function apartFrom(pieces: Float32Array, at: number, x: number, y: number): number {
  const [ax, ay] = [pieces[at]!, pieces[at + 1]!];
  const [dx, dy] = [pieces[at + 2]! - ax, pieces[at + 3]! - ay];
  const on = Math.max(
    0,
    Math.min(1, ((x - ax) * dx + (y - ay) * dy) / Math.max(dx * dx + dy * dy, 1e-6)),
  );
  return Math.sqrt((x - ax - dx * on) ** 2 + (y - ay - dy * on) ** 2);
}

/** What lies at a curb. */
export type Litter = {
  /** How many leaves, 0-1. */
  lies: number;
  /** How many of them have turned, 0-1, and what color, if its kind of tree has one. */
  turned: number;
  turning: number | undefined;
  /** A crown is over it, so that nobody sees them. */
  hidden: boolean;
};
type Season = Pick<WildScene, 'trees' | 'species' | 'year' | 'lay'>;

/** What lies at a curb that is `out` from its street, as the shader has it (shaders/drawings/drifts.ts). */
export function litterAt(
  { trees = [], species, year, lay }: Season,
  place: LngLat,
  out: Meters,
): Litter {
  const best: Litter = { lies: 0, turned: 0, turning: undefined, hidden: false };
  const season = year ? driftSeason(year) : 0;
  if (!season || !lay || !species?.kinds.length) return best;
  const lee = driftLee(out[0] * lay[0] + out[1] * lay[1]);
  for (const { tile, mesh } of trees) {
    const records = mesh.trees?.records;
    if (!records?.length) continue;
    const { x: ux, y: uy } = lngLatToTile(tile, ...place);
    const scale = metersPerUnit(tile),
      [x, y, side] = [ux * scale, uy * scale, EXTENT * scale];
    if (Math.min(x, y) < -CURB.beyond || Math.max(x, y) > side + CURB.beyond) continue;
    const { patches, widest } = treesOf(tile, records);
    patches.each(x, y, widest + BEYOND, (i) => {
      const [dx, dy] = [x - records[i]! * scale, y - records[i + 1]! * scale];
      const radius = records[i + 2]! * scale;
      if (dx * dx + dy * dy > (radius + BEYOND) ** 2) return;
      const seed = records[i + 4]!;
      const { kind } = treeLook(species, seed, records[i + 5]!);
      const now = treeNow(year!, kind, seed);
      const fluff = species.kinds[kind]?.fluff;
      if (
        Math.max(now.leaves, fluff ? 0 : now.flowers) >= BARE &&
        dx * dx + dy * dy < radius * radius
      )
        best.hidden = true;
      const shed = driftUnder(season, now.leaves, fluff);
      if (shed <= DRIFTS.least) return;
      // How far past its crown, or past where the wind has carried them from there.
      const blown = Math.max(0, Math.min(DRIFTS.blown, dx * lay[0] + dy * lay[1]));
      const past = Math.sqrt((dx - lay[0] * blown) ** 2 + (dy - lay[1] * blown) ** 2) - radius;
      const lies = shed * lee * driftThins(past);
      if (lies > best.lies)
        Object.assign(best, { lies, turned: now.turning, turning: species.kinds[kind]?.turning });
    });
  }
  return best;
}

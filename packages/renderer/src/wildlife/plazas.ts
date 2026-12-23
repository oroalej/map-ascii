/**
 * Where people feed pigeons (wildlife/pigeons.ts): an open round of paving, park or lawn near a
 * monument or a fountain. What the tiles know of the ground picks a few (plaza-ground.ts), the map at
 * hand or not; what is on screen then rules out those that are not what they seemed, as in a year that
 * had a house there. The best is taken, but one that the visitor sees before one just out of view.
 */
import { localMetricProjection } from '@atlas/shared';
import { classId, type RenderClass } from '../classes';
import type { ClassRead } from '../in-view';
import { inTile, PLACE_CODES, PLACE_STRIDE, type LifeGeometry } from '../life/geometry';
import type { LifeTile } from '../life/simulate';
import { cellHash } from '../glyphs/select';
import {
  EXTENT,
  lngLatToTile,
  metersPerUnit,
  tileToLngLat,
  type TilePoint,
} from '../raster/tile-space';
import { ROUND, roundsOf } from './plaza-ground';
import type { LngLat } from './scene';

const PLAZA = {
  /** Monuments this close to each other, m, stand in one plaza. */
  apart: 60,
  /**
   * So much of what is seen of a round has to be paving, park or lawn, and not just bare ground; and
   * so much of it may be anything else: the rim of a crown, or a post.
   */
  laid: 0.6,
  else: 0.12,
} as const;
const KINDS: ReadonlySet<number> = new Set(
  (['monument', 'fountain'] as const).map((kind) => PLACE_CODES.indexOf(kind)),
);

const idsOf = (names: readonly RenderClass[]): ReadonlySet<number> => new Set(names.map(classId));
const LAID = idsOf(['paving', 'park', 'grass']);
/** What may be among it: a path, a bench, or the line of a boundary, which says nothing of its ground. */
const AMONG: ReadonlySet<number> = new Set([
  0,
  ...idsOf(['terrain', 'path', 'furniture', 'admin_city', 'admin_subdivision']),
]);
/** Where a round is looked at, m east and south of its middle: denser towards its rim. */
const SPOTS: readonly (readonly [number, number])[] = [
  [0, 0],
  ...[
    [1.5, 5],
    [3, 8],
    [ROUND.radius, 12],
  ].flatMap(([far, count]) =>
    Array.from({ length: count! }, (_, i) => {
      const way = (2 * Math.PI * i) / count!;
      return [Math.cos(way) * far!, Math.sin(way) * far!] as const;
    }),
  ),
];

/** A monument or a fountain, always known by the same number. */
type Place = { seed: number; at: LngLat };
const places = new WeakMap<LifeGeometry, readonly Place[]>();
function placesOf({ tile, life }: LifeTile): readonly Place[] {
  let found = places.get(life);
  if (found) return found;
  const all: Place[] = [];
  for (let i = 0; i < life.places.length; i += PLACE_STRIDE) {
    const at: TilePoint = { x: life.places[i]!, y: life.places[i + 1]! };
    if (!KINDS.has(life.places[i + 2]!) || !inTile(at)) continue;
    const [x, y] = [tile.x * EXTENT + at.x, tile.y * EXTENT + at.y].map(Math.round);
    all.push({ seed: cellHash(x!, y!), at: tileToLngLat(tile, at) });
  }
  places.set(life, (found = all));
  return found;
}

export type Plaza = Place & {
  /** All its monuments, itself first. */
  among: readonly LngLat[];
  /** The rounds that are open by what the tiles know, the best first; and from which tiles. */
  rounds: readonly LngLat[] | undefined;
  tiles: string;
  search: ReturnType<typeof roundsOf> | undefined;
  /** Those of them that were not what they should be when they were last on screen. */
  out: Set<LngLat>;
};

const apart = (a: LngLat, b: LngLat) => Math.hypot(...localMetricProjection([...a]).to(b));

/** Whether what is on screen of a round is what it should be, if enough of it is there to tell. */
function judged(at: LngLat, read: ClassRead | undefined): boolean | undefined {
  if (!read) return undefined;
  const { texels, left, top, width, height } = read;
  const [col, row] = read.toCell(...at);
  const [right, down] = read.toCell(...localMetricProjection([...at]).from([100, -100]));
  let [seen, laid, other] = [0, 0, 0];
  for (const [east, south] of SPOTS) {
    const x = Math.floor(col + (east * (right - col)) / 100) - left,
      y = Math.floor(row + (south * (down - row)) / 100) - top;
    if (x < 0 || y < 0 || x >= width || y >= height) continue;
    const cls = texels[4 * (y * width + x)]!;
    if (LAID.has(cls)) laid++;
    else if (!AMONG.has(cls)) other++;
    seen++;
  }
  if (seen < SPOTS.length / 3) return undefined;
  return laid >= PLAZA.laid * seen && other <= PLAZA.else * seen;
}
/** Whether nothing on screen speaks against a round: it is good as long as nobody can tell. */
export const suits = (at: LngLat, read: ClassRead | undefined) => judged(at, read) !== false;

/** The plazas of the tiles on screen, and where in each of them somebody feeds pigeons. */
export class Plazas {
  private tiles: readonly LifeTile[] | undefined;
  private readonly known = new Map<number, Plaza>();
  all: readonly Plaza[] = [];

  update(tiles: readonly LifeTile[]) {
    if (tiles === this.tiles) return;
    this.tiles = tiles;
    // What was ruled out may have been another year's house.
    for (const plaza of this.known.values()) plaza.out.clear();
    const every = tiles.flatMap(placesOf);
    this.all = every.flatMap((place) => {
      const { seed, at } = place;
      const others = every.filter((other) => other !== place && apart(at, other.at) < PLAZA.apart);
      // Of those that stand together one speaks for all.
      if (others.some((other) => other.seed < seed)) return [];
      const among = [at, ...others.map((other) => other.at)];
      const known = this.known.get(seed);
      if (known?.among.length === among.length) return [known];
      const plaza: Plaza = {
        ...{ ...place, among, tiles: '', out: new Set<LngLat>() },
        ...{ rounds: undefined, search: undefined },
      };
      this.known.set(seed, plaza);
      return [plaza];
    });
  }

  /** The tiles that know of its ground, and which these are. */
  private round(plaza: Plaza) {
    const near = (this.tiles ?? []).filter(({ tile }) => {
      const { x, y } = lngLatToTile(tile, ...plaza.at);
      const reach = (PLAZA.apart + ROUND.off[1] + ROUND.room) / metersPerUnit(tile);
      return x > -reach && y > -reach && x < EXTENT + reach && y < EXTENT + reach;
    });
    return { near, tiles: near.map(({ key }) => key).join() };
  }
  /**
   * Takes one step to find its rounds, unless they are known from just these tiles: whether there was
   * one to take. Until after the last it has none.
   */
  survey(plaza: Plaza): boolean {
    const { near, tiles } = this.round(plaza);
    if (plaza.tiles !== tiles) {
      plaza.tiles = tiles;
      plaza.rounds = undefined;
      plaza.search = roundsOf(plaza.seed, plaza.among, near);
    }
    const found = plaza.search?.next();
    if (!found) return false;
    if (found.done) {
      plaza.search = undefined;
      plaza.rounds = found.value;
      plaza.out.clear();
    }
    return true;
  }
  /**
   * The middle of its round, if it has one: the best that nothing on screen speaks against, of those
   * that are where they are wanted, first of all, or else second, and so on. Where it is taken for
   * good, somebody has to remember it: a look at more of the ground may tell otherwise.
   */
  roundOf(
    { rounds = [], out }: Plaza,
    read: ClassRead | undefined,
    ...wanted: readonly ((at: LngLat) => boolean)[]
  ): LngLat | undefined {
    for (const at of rounds) {
      const good = judged(at, read);
      if (good) out.delete(at);
      else if (good === false) out.add(at);
    }
    const open = rounds.filter((at) => !out.has(at));
    if (!wanted.length) return open[0];
    for (const isWanted of wanted) {
      const at = open.find(isWanted);
      if (at) return at;
    }
    return undefined;
  }
}

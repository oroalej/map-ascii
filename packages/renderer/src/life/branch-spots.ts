/**
 * Where a branch that breaks off comes to lie on the street, and where it can be dragged to, for each
 * tree beside one (raster/road-trees.ts). Places are in meters of the tile.
 */
import { between as lerp } from '../math';
import { ROAD_TREE_STRIDE } from '../raster/road-trees';
import { tileToLngLat } from '../raster/tile-space';
import { LifeLine, type LifeGeometry } from './geometry';
import { nearTracks } from './lifting';
import { bodiesOverlap, type Body, type Point } from './occupancy';
import { sample } from './random';
import { narrowFits } from './narrows';
import type { TileLife } from './simulate';

export const SPOT = {
  /** How long a branch is, m: that much of its crown's radius, in between these. */
  length: [5.2, 7],
  share: [1.2, 1.5],
  /** How wide its leaves are, as a share of its length, and in between these, m. */
  leafy: 0.45,
  width: [2.3, 3],
  /** How far it is turned out of the way of the street, rad. */
  slant: [0.2, 0.6],
  /** So much of the street stays free beside it, and so much of it is in the way, m. */
  free: 2.6,
  covers: 1,
  /** The narrowest street, half its width, m: there one could not even walk round it. */
  half: 2.2,
  /** How far along the street from its tree it lands, m, down the wind first. */
  along: [1, 2.5, 0, 4, -1.5, 5.5, -3, 7, 9, 11, 13],
  /** How far it keeps from junctions, crossings and the like, m. */
  clear: 9,
  /** Its twigs give way, so it lies wherever this share of its width has room. */
  firm: 0.6,
  /** So much of its length is out from under the crowns. */
  bare: 0.6,
  /** Against the wind none gets further than so many m from under its crown, and with it than so many. */
  upwind: 2,
  flies: 8,
  /** And at most so much further so that those who come for it are to be seen, m. */
  further: 2.5,
  /** How far beside the street it is laid, from the curb to its leaves, and how far on along it, m. */
  beside: [0.7, 1.4, 0.2, 2.2],
  on: [7, 8.5, 10, 6, 11.5, 13],
  /** Those who drag it have so much room between them and its middle, besides half of its length, m. */
  arm: 0.8,
} as const;

/** A tree beside a street, and the street there, which has the tree on its right. */
export type RoadTree = {
  at: Point;
  /** The radius of its crown, m. */
  radius: number;
  seed: number;
  street: Point;
  heading: Point;
  /** Half the width of the street, m. */
  half: number;
};
export function roadTreeOf(trees: Float32Array, index: number, perMeter: number): RoadTree {
  const [x, y, radius, seed, sx, sy, hx, hy, half] = trees.subarray(index * ROAD_TREE_STRIDE);
  return {
    at: { x: x! / perMeter, y: y! / perMeter },
    radius: radius!,
    seed: seed!,
    street: { x: sx! / perMeter, y: sy! / perMeter },
    heading: { x: hx!, y: hy! },
    half: half!,
  };
}

/** How something lies: its middle, and which way its twigs point (a unit vector). */
export type Lying = { x: number; y: number; hx: number; hy: number };
export type Spot = {
  length: number;
  width: number;
  /** On the street, and beside it in the end. */
  land: Lying;
  rest: Lying;
  /** Which way those who drag it walk: to the roadside first, and then on along it. */
  way: readonly [Point, Point];
  /** What of the street it is in the way of: its middle, and from where to where across, m. */
  street: Point;
  heading: Point;
  half: number;
  across: readonly [number, number];
  along: number;
};

/** What there is about a place (life/simulate.ts). */
export type SpotGround = {
  /** Whether a stretch of street is there, clear of junctions and the like for so many m. */
  quiet(at: Point, heading: Point, clear: number): boolean;
  /** Whether the traffic gets past what is in its way there, so long and from where to where across. */
  passes(at: Point, heading: Point, length: number, across: readonly [number, number]): boolean;
  /** Whether something can lie there and be seen: on the street, or `beside` it. */
  lies(body: Body, beside: boolean): boolean;
  /** The same beside the street, where a crown may hide it. */
  fits(body: Body): boolean;
  /** Whether nothing is built between two places. */
  open(from: Point, to: Point): boolean;
  /** Whether someone can walk there, on the street or off it. */
  walks(at: Point): boolean;
};

const clamp = (n: number, [least, most]: readonly [number, number]) =>
  Math.min(most, Math.max(least, n));
/** `along` a way and `right` of it from a place, m. */
const beside = (from: Point, way: Point, along: number, right: number): Point => ({
  x: from.x + way.x * along - way.y * right,
  y: from.y + way.y * along + way.x * right,
});

/** Half of what a branch takes up across a street that it lies at a `slant` to, without its tips, m. */
export const reachAcross = (length: number, width: number, slant: number) =>
  0.9 * ((length / 2) * Math.abs(Math.sin(slant)) + (width / 2) * Math.abs(Math.cos(slant)));

/** Where a tree's branch comes to lie, or nothing if there is no room for one; `wind` blows that way. */
export function spotFor(tree: RoadTree, wind: Point, ground: SpotGround): Spot | undefined {
  const { heading, half, seed } = tree;
  if (half < SPOT.half) return;
  // The street has the tree on its right, so a wind to its left blows over it.
  const over = wind.x * heading.y - wind.y * heading.x;
  const away = Math.hypot(tree.at.x - tree.street.x, tree.at.y - tree.street.y);
  if (over < -0.2 && away - tree.radius - half > SPOT.upwind) return;
  const down = wind.x * heading.x + wind.y * heading.y < 0 ? -1 : 1;
  const length = clamp(tree.radius * lerp(SPOT.share, sample(seed, 0, 131)), SPOT.length);
  const width = clamp(length * SPOT.leafy, SPOT.width);
  const slant = lerp(SPOT.slant, sample(seed, 0, 132));
  // Its twigs are down the wind, over the street, and its butt is toward the tree.
  const way = { x: heading.x * down, y: heading.y * down };
  const [cos, sin] = [Math.cos(slant), Math.sin(slant) * down];
  const twigs = { x: way.x * cos + way.y * sin, y: way.y * cos - way.x * sin };
  const reach = reachAcross(length, width, slant);
  const least = SPOT.free - half + reach,
    most = half - SPOT.covers + reach;
  if (least > most) return;
  const near = clamp(half - 1.4, [least, most]);
  const takes = length * cos + width * Math.abs(sin) + 0.6;
  let spare: Spot | undefined,
    flies = Infinity;
  for (const along of SPOT.along) {
    const street = beside(tree.street, way, along, 0);
    if (!ground.quiet(street, heading, SPOT.clear)) continue;
    // Rather by the curb, and out in the lane where crowns hang over that.
    for (const right of [near, (near + most) / 2, most, (near + least) / 2, least]) {
      const land = { ...beside(street, heading, 0, right), hx: twigs.x, hy: twigs.y };
      // It comes down beside the crown: only the wind carries it on from there, and never the other way.
      const far = Math.hypot(land.x - tree.at.x, land.y - tree.at.y);
      const blown = (land.x - tree.at.x) * wind.x + (land.y - tree.at.y) * wind.y;
      if (blown < 0 || far - tree.radius > Math.min(length / 2 + blown, SPOT.flies)) continue;
      if (!ground.lies({ ...land, length, width: width * SPOT.firm }, false)) continue;
      // It cannot fall through the house the tree is behind.
      const out = Math.min(1, tree.radius / far);
      const edge = {
        x: tree.at.x + out * (land.x - tree.at.x),
        y: tree.at.y + out * (land.y - tree.at.y),
      };
      if (!ground.open(edge, land)) continue;
      const spot = { length, width, land, street, heading, half };
      const across = [right - reach, Math.min(half + 0.5, right + reach)] as const;
      if (!ground.passes(street, heading, takes, across)) continue;
      const laid = besideRoad(spot, way, down, ground);
      if (!laid) continue;
      const found = { ...spot, ...laid, across, along: takes };
      // Rather where those who take hold of it, side by side, are not under a crown.
      const pair = { ...handsOf(spot), hx: -land.hy, hy: land.hx, length: 2, width: 0.7 };
      if (far < flies + SPOT.further && ground.lies(pair, false)) return found;
      if (!spare) [spare, flies] = [found, far];
    }
  }
  return spare;
}
/** Where those stand who take hold of a branch where it fell. */
export const handsOf = ({ land, length }: Pick<Spot, 'land' | 'length'>): Point => {
  const arm = length / 2 + SPOT.arm;
  return { x: land.x - land.hx * arm, y: land.y - land.hy * arm };
};

/** Where it can lie beside the street, and the way there: back toward its butt, and over the curb. */
function besideRoad(
  { length, width, street, heading, half }: Omit<Spot, 'rest' | 'way' | 'across' | 'along'>,
  way: Point,
  down: number,
  ground: SpotGround,
): Pick<Spot, 'rest' | 'way'> | undefined {
  const arm = length / 2 + SPOT.arm;
  const firm = width * SPOT.firm;
  for (const gap of SPOT.beside)
    for (const on of SPOT.on) {
      const right = half + gap + firm / 2;
      // Seen the way its twigs point, the roadside is on the other hand if they point back.
      const place = (along: number) => beside(street, way, -along, right * down);
      const rest = { ...place(on), hx: way.x, hy: way.y };
      if (!ground.quiet(beside(street, way, -on, 0), heading, 0)) continue;
      if (!ground.lies({ ...rest, length, width: firm }, true)) continue;
      const [over, end] = [arm + 2, on + arm];
      let free = true;
      for (let along = over; free && along < end; along++) free = ground.walks(place(along));
      if (free && ground.walks(place(end))) return { rest, way: [place(over), place(end)] };
    }
}

/** The nearest street to a place in tile units: its line, how far along it that is, and how far off. */
export function streetAt(
  { coords, starts, kinds }: Pick<LifeGeometry, 'coords' | 'starts' | 'kinds'>,
  { x, y }: Point,
): { line: number; along: number; off: number; heading: Point } | undefined {
  let best: ReturnType<typeof streetAt>;
  for (let line = 0; line < kinds.length; line++) {
    if (kinds[line]! > LifeLine.roadMinor) continue;
    let along = 0;
    for (let v = starts[line]!; v < starts[line + 1]! - 1; v++) {
      const [ax, ay] = [coords[v * 2]!, coords[v * 2 + 1]!];
      const [dx, dy] = [coords[v * 2 + 2]! - ax, coords[v * 2 + 3]! - ay];
      const long = Math.hypot(dx, dy);
      if (!long) continue;
      const t = clamp(((x - ax) * dx + (y - ay) * dy) / long, [0, long]);
      const heading = { x: dx / long, y: dy / long };
      const off = Math.hypot(x - ax - heading.x * t, y - ay - heading.y * t);
      if (off < (best?.off ?? Infinity)) best = { line, along: along + t, off, heading };
      along += long;
    }
  }
  return best;
}

type Hits = { hits(bodies: readonly Body[]): boolean };
/** What there is on the ground of the tiles, each with its own frame in it (life/simulate.ts). */
type Terrain = {
  origins: ReadonlyMap<TileLife, { x: number; y: number; scale: number }>;
  blocked: Hits;
  water: Hits;
  seasonal: Hits;
  trees: Hits;
  roadAccess: { roads: Hits };
};
/** The ground of a tile, where the `fixed` stand about: parked cars and stalls. */
export function groundFor(
  life: TileLife,
  terrain: Terrain | undefined,
  fixed: readonly Body[],
): SpotGround {
  const frame = terrain?.origins.get(life);
  const no = () => false;
  if (!terrain || !frame) return { quiet: no, passes: no, lies: no, fits: no, open: no, walks: no };
  const { blocked, water, seasonal, trees, roadAccess } = terrain;
  const clear = (body: Body, of: readonly Hits[]) => {
    const { x, y, scale } = frame;
    const there = {
      ...{ x: x + body.x * scale, y: y + body.y * scale, hx: body.hx, hy: body.hy },
      ...{ length: body.length * scale, width: body.width * scale },
    };
    return !of.some((index) => index.hits([there])) && !nearTracks(life, body);
  };
  const walls = [blocked, water, seasonal];
  const { perMeter } = life;
  const crowns: { x: number; y: number; radius: number }[] = [];
  const of = life.geo.roadTrees ?? [];
  for (let i = 0; i < of.length; i += ROAD_TREE_STRIDE)
    crowns.push({ x: of[i]! / perMeter, y: of[i + 1]! / perMeter, radius: of[i + 2]! });
  // What the ground knows of a tree is as far as it could ever sway, and of a wood its outline.
  const shaded = (at: Point) => {
    let sways = false;
    for (const { x, y, radius } of crowns) {
      const far = Math.hypot(at.x - x, at.y - y);
      if (far < radius * 1.05 + 0.2) return true;
      sways ||= far < radius * 1.8;
    }
    return !sways && !clear({ ...at, hx: 1, hy: 0, length: 0.1, width: 0.1 }, [trees]);
  };
  const fits = (body: Body, beside = true) =>
    clear(body, [...walls, ...(beside ? [roadAccess.roads] : [])]) &&
    !fixed.some((other) => bodiesOverlap(body, other, 0.4));
  return {
    quiet({ x, y }, heading, room) {
      const street = streetAt(life.geo, { x: x * perMeter, y: y * perMeter });
      return (
        !!street &&
        street.off < perMeter &&
        Math.abs(street.heading.x * heading.x + street.heading.y * heading.y) > 0.97 &&
        life.quietStreet(street.line, street.along, room)
      );
    },
    passes: ({ x, y }, { x: hx, y: hy }, length, across) =>
      narrowFits(life, {
        ...{ at: tileToLngLat(life.tile, { x: x * perMeter, y: y * perMeter }), heading: [hx, hy] },
        ...{ length, across },
      }),
    // Under a crown nobody would see it; a few of its twigs may be.
    lies: (body, beside) =>
      fits(body, beside) &&
      [-1, 0, 1].every((end) => {
        const far = (end * SPOT.bare * body.length) / 2;
        return !shaded({ x: body.x + body.hx * far, y: body.y + body.hy * far });
      }),
    fits,
    open(from, { x, y }) {
      const length = Math.hypot(x - from.x, y - from.y);
      if (length < 0.5) return true;
      const [hx, hy] = [(x - from.x) / length, (y - from.y) / length];
      const between = { x: (x + from.x) / 2, y: (y + from.y) / 2, hx, hy, length, width: 1 };
      return clear(between, [blocked]);
    },
    walks: (at) => clear({ ...at, hx: 1, hy: 0, length: 0.7, width: 0.7 }, walls),
  };
}

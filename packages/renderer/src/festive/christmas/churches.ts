/**
 * Where the dawn Masses are: each church's front, the streets that lead to it, and the room before it.
 * The map knows a church by its roof, so its front is taken to be at the end of that which is nearer to
 * a street.
 */
import { unpackFootprints } from '../../life/geometry';
import type { LifeTile } from '../../life/simulate';
import { insidePolygon, lngLatToTile, metersPerUnit, tileToLngLat, type TilePoint } from '../../raster/tile-space'; // prettier-ignore
import type { LngLat } from '../types';
import { gatesOf, placeOf } from './places';

export type Church = {
  id: string;
  /** The middle of its front, where the doors are. */
  at: LngLat;
  /** Unit vector out of the doors: east and south. */
  fx: number;
  fy: number;
  /** Where people walk to it: places on the streets, each with the way it runs to the church. */
  ways: readonly { at: LngLat; ux: number; uy: number; half: number; row: number; far: number }[];
  /** Where there is room for a stall, and for the crib if any: m out of the doors, and along the front. */
  stalls: readonly Spot[];
  crib: Spot | undefined;
};
export type Spot = readonly [out: number, along: number];

/** How far from a church its streets are full of those who come, m. */
const COMES_FROM = 170;
/** The stalls stand in two rows on the way to the doors, or on both sides of those who wait before them. */
const STALLS: readonly Spot[] = [
  ...[-5, 5].flatMap((along) => [19, 24.5].map((out) => [out, along] as const)),
  ...[-21, 21, -26.5, 26.5].map((along) => [10, along] as const),
  ...[-21, 21].map((along) => [4, along] as const),
];
const STANDS = 4;
/** The crib is beside the doors, or farther out. */
const CRIBS: readonly Spot[] = [[5, 13], [5, -13], [5, 18], [5, -18], [13, 14], [13, -14]]; // prettier-ignore
/** How much room each needs to each side, m, and how far from the doors all of them are at most. */
const ROOM = 2,
  WITHIN = 32;

let kept: { tiles: readonly LifeTile[]; names: readonly string[]; churches: Church[] } | undefined;
/** The churches among these tiles, by the names the pack has for them. */
export function churchesIn(tiles: readonly LifeTile[], names: readonly string[]): Church[] {
  // The list may be a new one of the same tiles.
  if (kept?.names === names && kept.tiles.length === tiles.length && tiles.every(({ life }, i) => life === kept!.tiles[i]!.life)) return kept.churches; // prettier-ignore
  const found = new Map<string, readonly [LifeTile, TilePoint]>();
  for (const tile of tiles)
    for (const [place, id] of tile.life.placeLandmarks ?? [])
      if (names.includes(id))
        found.set(id, [tile, { x: tile.life.places[place * 5]!, y: tile.life.places[place * 5 + 1]! }]); // prettier-ignore
  const churches = [...found].flatMap(([id, [tile, at]]) => churchAt(id, tile, at, tiles) ?? []);
  kept = { tiles, names, churches };
  return churches;
}

function churchAt(
  id: string,
  tile: LifeTile,
  middle: TilePoint,
  tiles: readonly LifeTile[],
): Church | undefined {
  // prettier-ignore
  const per = metersPerUnit(tile.tile);
  const own = unpackFootprints(tile.life.roofs).find(({ rings }) => insidePolygon(rings, middle));
  /** The street nearest to a place of the tile, and how far off that is, m. */
  const nearest = ({ x, y }: TilePoint) => {
    let far = Infinity,
      at: TilePoint | undefined;
    for (const other of tiles) {
      const gates = gatesOf(other);
      const here = lngLatToTile(other.tile, ...tileToLngLat(tile.tile, { x, y }));
      for (let i = 1; i < gates.count; i += 2) {
        const off = Math.hypot(gates.x[i]! - here.x, gates.y[i]! - here.y) * per;
        if (off < far) [far, at] = [off, { x: x + gates.x[i]! - here.x, y: y + gates.y[i]! - here.y }]; // prettier-ignore
      }
    }
    return { far, at };
  };
  let door: TilePoint, fx: number, fy: number;
  if (own) {
    const [first, last] = endsOf(own.rings[0]!);
    const [one, other] = [nearest(first).far, nearest(last).far];
    if (!Number.isFinite(one)) return undefined;
    door = one < other ? first : last;
    const from = one < other ? last : first;
    const long = Math.hypot(door.x - from.x, door.y - from.y) || 1;
    [fx, fy] = [(door.x - from.x) / long, (door.y - from.y) / long];
  } else {
    // Without its roof: towards the street, about where a front would be.
    const { at } = nearest(middle);
    if (!at) return undefined;
    const long = Math.hypot(at.x - middle.x, at.y - middle.y) || 1;
    [fx, fy] = [(at.x - middle.x) / long, (at.y - middle.y) / long];
    door = { x: middle.x + (fx * 6) / per, y: middle.y + (fy * 6) / per };
  }
  const at = tileToLngLat(tile.tile, door);
  const roofs = tiles.flatMap((other) => roofsNear(at, other));
  /** Whether so much round a spot is under the open sky. */
  const open = ([out, along]: Spot) =>
    [-ROOM, 0, ROOM].every((dx) =>
      [-ROOM, 0, ROOM].every((dy) => {
        const p = { x: fx * out - fy * along + dx, y: fy * out + fx * along + dy };
        return !roofs.some((rings) => insidePolygon(rings, p));
      }),
    );
  const stalls = STALLS.filter(open).slice(0, STANDS);
  return { id, at, fx, fy, ways: waysTo(at, tiles), stalls, crib: CRIBS.find(open) };
}

/** The roofs of a tile that reach near a church's doors, in m from there. */
function roofsNear(doors: LngLat, { tile, life }: LifeTile): TilePoint[][][] {
  const per = metersPerUnit(tile);
  const { x, y } = lngLatToTile(tile, ...doors);
  return unpackFootprints(life.roofs).flatMap(({ rings }) => {
    const from = rings.map((ring) => ring.map((p) => ({ x: (p.x - x) * per, y: (p.y - y) * per })));
    const [xs, ys] = [from[0]!.map((p) => p.x), from[0]!.map((p) => p.y)];
    const near = Math.min(...xs) < WITHIN && Math.max(...xs) > -WITHIN && Math.min(...ys) < WITHIN && Math.max(...ys) > -WITHIN; // prettier-ignore
    return near ? [from] : [];
  });
}

/** The middles of the two short ends of a roof: where the axis that it is longest along leaves it. */
function endsOf(ring: readonly TilePoint[]): readonly [TilePoint, TilePoint] {
  let x = 0,
    y = 0,
    all = 0;
  const walls = ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const long = Math.hypot(b.x - a.x, b.y - a.y);
    const wall = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, long };
    x += wall.x * long;
    y += wall.y * long;
    all += long;
    return wall;
  });
  x /= all || 1;
  y /= all || 1;
  let [xx, xy, yy] = [0, 0, 0];
  for (const wall of walls) {
    xx += (wall.x - x) ** 2 * wall.long;
    xy += (wall.x - x) * (wall.y - y) * wall.long;
    yy += (wall.y - y) ** 2 * wall.long;
  }
  const turn = Math.atan2(2 * xy, xx - yy) / 2;
  const [ux, uy] = [Math.cos(turn), Math.sin(turn)];
  const along = ring.map((p) => (p.x - x) * ux + (p.y - y) * uy);
  const [least, most] = [Math.min(...along), Math.max(...along)];
  return [
    { x: x + ux * most, y: y + uy * most },
    { x: x + ux * least, y: y + uy * least },
  ];
}

function waysTo(door: LngLat, tiles: readonly LifeTile[]): Church['ways'] {
  const ways: Church['ways'][number][] = [];
  for (const tile of tiles) {
    const per = metersPerUnit(tile.tile);
    const { x, y } = lngLatToTile(tile.tile, ...door);
    const gates = gatesOf(tile);
    // Each place on a street once: the gates to its right.
    for (let i = 1; i < gates.count; i += 2) {
      const [dx, dy] = [(x - gates.x[i]!) * per, (y - gates.y[i]!) * per];
      const far = Math.hypot(dx, dy);
      if (far > COMES_FROM) continue;
      const [sx, sy] = [gates.ny[i]!, -gates.nx[i]!];
      const to = sx * dx + sy * dy < 0 ? -1 : 1;
      // Its number goes up along the axis that the street runs along.
      const up = (Math.abs(sx) >= Math.abs(sy) ? sx : sy) * to < 0 ? -1 : 1;
      ways.push({ at: placeOf(tile, gates, i), ux: sx * to, uy: sy * to, half: gates.half[i]!, row: gates.row[i]! * up, far }); // prettier-ignore
    }
  }
  return ways;
}

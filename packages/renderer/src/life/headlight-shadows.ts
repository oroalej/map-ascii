/**
 * Whom a vehicle's headlights throw long shadows of by night (drawings/headlight-shadows.ts): people,
 * animals and vehicles, the trunks of trees and all that stands in the street on a post. Lamps so low
 * throw them right along the ground, as far as the light goes, and they swing as it passes.
 */
import { EXTENT, lngLatToTile, metersPerUnit, tileToLngLat } from '../raster/tile-space';
import { TREE_STRIDE } from '../raster/tree-records';
import type { TreeTile } from '../species';
import type { TileId } from '../tiles';
import type { StreetFixture } from './fixtures';
import type { Headlights, Stander } from './headlights';
import { ramp } from './sky';

export const SHADE = {
  /** So many of those nearest to a vehicle throw one; a multiple of 4. */
  casters: 12,
  /**
   * How much farther than its beam a vehicle's light still throws them, and how much of that aside; from
   * where to where the light aside turns into that ahead, and at which angle it ends, as cosines.
   */
  ahead: 1.4,
  aside: 0.5,
  turn: [0.77, 0.96],
  round: [0.3, 0.62],
  /** The nearer a shadow's caster, the faster it widens, but no more than this, m a m each way. */
  widest: 0.2,
  /** Half how wide it is at least, characters: a post's would hardly show. */
  thin: 0.75,
  /** From how dark on it is drawn in heavier characters. */
  deep: 0.45,
  /** From how much daylight on they fade, and where they are gone. */
  day: [0.15, 0.5],
  /** Half how wide a post and a trunk are, m; a trunk by the height of its tree. */
  post: 0.16,
  trunk: { least: 0.18, most: 0.5, tall: 0.035 },
  /** Shrubs have none, m. */
  shrub: 2,
} as const;

/** What stands where it is and throws one: where, in the units of a tile, and half how wide it is, m. */
export type Still = { x: number; y: number; half: number };

/** The posts and trunks there are, each once; `posts` are those of billboards and LED screens. */
export function stillCasters(
  fixtures: readonly StreetFixture[],
  tiles: readonly TreeTile[],
  on: TileId,
  posts: readonly (readonly [number, number])[] = [],
): Still[] {
  const out: Still[] = [];
  const unit = metersPerUnit(on);
  // A lamp and a signal may share a pole.
  const taken = new Set<string>();
  const add = (at: readonly [number, number], half: number, apart: number) => {
    const { x, y } = lngLatToTile(on, ...at);
    const key = [x, y].map((n) => Math.round((n * unit) / apart)).join();
    if (taken.has(key)) return;
    taken.add(key);
    out.push({ x, y, half });
  };
  for (const fixture of fixtures) {
    if (fixture.kind === 'utility-pole') add(fixture.pole.at, SHADE.post, 1);
    else if ('base' in fixture && 'tip' in fixture) add(fixture.base, SHADE.post, 1);
  }
  for (const at of posts) add(at, SHADE.post, 1);
  const { least, most, tall } = SHADE.trunk;
  for (const { tile, mesh } of tiles) {
    const records = mesh.trees?.records ?? [];
    for (let i = 0; i < records.length; i += TREE_STRIDE) {
      if (records[i + 3]! < SHADE.shrub) continue;
      const half = Math.min(most, Math.max(least, tall * records[i + 3]!));
      add(tileToLngLat(tile, { x: records[i]!, y: records[i + 1]! }), half, 0.5);
    }
  }
  return out;
}

/** The tile of zoom 16 that a place is in. */
export function tileAt(lng: number, lat: number): TileId {
  const { x, y } = lngLatToTile({ z: 16, x: 0, y: 0 }, lng, lat);
  return { z: 16, x: Math.floor(x / EXTENT), y: Math.floor(y / EXTENT) };
}

/** Someone in the light: the way there, how far off their shadow starts and half how wide they are, m. */
export type Shaded = readonly [x: number, y: number, from: number, half: number];

/** How far the lamps throw them ahead, and aside, m: less where fog swallows the light. */
export const lightOn = ({ reach }: Pick<Headlights, 'reach'>) =>
  [reach * SHADE.ahead, reach * SHADE.ahead * SHADE.aside] as const;

/** Those nearest to lamps at `x`, `y` that shine `way`, of who moves and of what stands, at m. */
export function shadesOf(
  { x, y, way: [fx, fy], light }: Pick<Stander, 'x' | 'y' | 'way'> & { light: Pick<Headlights, 'reach'> }, // prettier-ignore
  moving: readonly Stander[],
  still: readonly { x: number; y: number; half: number }[],
): Shaded[] {
  const [reach, aside] = lightOn(light);
  const found: Shaded[] = [];
  const add = (other: { x: number; y: number }, half: number, deep: number) => {
    const [dx, dy] = [other.x - x, other.y - y];
    const ahead = dx * fx + dy * fy;
    if (ahead < 0.1 || ahead > reach) return;
    const far = Math.hypot(dx, dy);
    const turn = ahead / far;
    if (turn < SHADE.round[0] || far > aside + (reach - aside) * ramp(turn, ...SHADE.turn)) return;
    const next: Shaded = [dx / far, dy / far, far + deep, half];
    let at = found.length;
    while (at && found[at - 1]![2] > next[2]) at--;
    if (at < SHADE.casters) found.splice(at, 0, next);
    if (found.length > SHADE.casters) found.pop();
  };
  for (const other of moving) {
    const [dx, dy] = [other.x - x, other.y - y];
    // Most are nowhere near.
    if (Math.abs(dx) > reach || Math.abs(dy) > reach) continue;
    const far = Math.hypot(dx, dy) || 1;
    const along = Math.abs((other.way[0] * dx + other.way[1] * dy) / far);
    const across = Math.abs((other.way[0] * dy - other.way[1] * dx) / far);
    const [long, wide] = other.half;
    add(other, along * wide + across * long, 0.6 * (along * long + across * wide));
  }
  for (const other of still)
    if (Math.abs(other.x - x) <= reach && Math.abs(other.y - y) <= reach) add(other, other.half, other.half); // prettier-ignore
  return found;
}

/**
 * What stands in the streets and throws a shadow by night (drawings/standing.ts): the trunks of trees up to
 * where their leaves begin, and all that is on a post, each as high and as thick as it is.
 */
import { EXTENT, lngLatToTile, metersPerUnit, tileToLngLat } from '../raster/tile-space';
import { TREE_STRIDE } from '../raster/tree-records';
import type { TreeTile } from '../species';
import type { TileId } from '../tiles';
import { LONE_LAMP } from './config';
import type { StreetFixture } from './fixtures';
import { POLE } from './pole-heights';

/** Half how wide a post of steel is, m, and one of concrete that carries wires. */
const POST = { steel: 0.09, concrete: 0.16 } as const;
/** And a trunk, by the height of its tree. Shrubs, so low, have none. */
const TRUNK = { least: 0.18, most: 0.5, tall: 0.035, shrub: 2 } as const;
/** How high the leaves of a tree begin, of how tall it is: its trunk is so long (drawings/leaf-shadows.ts). A guess. */
export const CROWN_FROM = 1 / 3;
/** All those of a palm are at its top. */
export const PALM_FROM = 0.85;

/** What stands where it is and throws one: where, in the units of a tile, half how wide it is and how high, m. */
export type Still = { x: number; y: number; half: number; to: number };

/** Where the post of a fixture stands and how high it is, m, if it has one. */
function postOf(fixture: StreetFixture): { at: readonly [number, number]; to: number } | undefined {
  switch (fixture.kind) {
    case 'utility-pole':
      return { at: fixture.pole.at, to: POLE.top };
    case 'streetlight': {
      const high = { lantern: POLE.lantern, bulb: LONE_LAMP.high, streetlight: POLE.post };
      return { at: fixture.base, to: high[fixture.style ?? 'streetlight'] };
    }
    case 'signal':
      return { at: fixture.base, to: POLE.signal };
    case 'pedestrian-signal':
      return { at: fixture.base, to: POLE.walker };
    case 'flagpole':
      return { at: fixture.base, to: POLE.flag };
    default:
      return undefined;
  }
}

/** Takes each place once, to `apart` m: a lamp and a signal may share a pole, and two tiles a tree. */
function once(on: TileId, apart: number) {
  const out: Still[] = [];
  const unit = metersPerUnit(on);
  const taken = new Set<string>();
  const add = (at: readonly [number, number], still: Omit<Still, 'x' | 'y'>) => {
    const { x, y } = lngLatToTile(on, ...at);
    const key = `${Math.round((x * unit) / apart)},${Math.round((y * unit) / apart)}`;
    if (taken.has(key)) return;
    taken.add(key);
    out.push({ x, y, ...still });
  };
  return { out, add };
}

/** The posts there are. */
export function postsOf(fixtures: readonly StreetFixture[], on: TileId): readonly Still[] {
  const { out, add } = once(on, 1);
  for (const fixture of fixtures) {
    const post = postOf(fixture);
    const half = fixture.kind === 'utility-pole' ? POST.concrete : POST.steel;
    if (post) add(post.at, { half, to: post.to });
  }
  return out;
}

/** And the trunks. */
export function trunksOf(
  tiles: readonly TreeTile[],
  on: TileId,
  /** Whether a tree of such a seed and kind is a palm. */
  palm: (seed: number, kind: number) => boolean,
): readonly Still[] {
  const { out, add } = once(on, 0.5);
  for (const { tile, mesh } of tiles) {
    const records = mesh.trees?.records ?? [];
    for (let i = 0; i < records.length; i += TREE_STRIDE) {
      const tall = records[i + 3]!;
      if (tall < TRUNK.shrub) continue;
      const half = Math.min(TRUNK.most, Math.max(TRUNK.least, TRUNK.tall * tall));
      const at = tileToLngLat(tile, { x: records[i]!, y: records[i + 1]! });
      const to = tall * (palm(records[i + 4]!, records[i + 5]!) ? PALM_FROM : CROWN_FROM);
      add(at, { half, to });
    }
  }
  return out;
}

/** The tile of zoom 16 that a place is in. */
export function tileAt(lng: number, lat: number): TileId {
  const { x, y } = lngLatToTile({ z: 16, x: 0, y: 0 }, lng, lat);
  return { z: 16, x: Math.floor(x / EXTENT), y: Math.floor(y / EXTENT) };
}

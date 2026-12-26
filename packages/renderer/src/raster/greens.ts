/**
 * The woods, grass and fields that no map has (`<city>.greens.pmtiles`, DATA.md): an archive of its
 * own, no finer than z14, read beside the city's. The tile worker cuts each map tile's part out of it and
 * adds it to the tile as one more layer, whose features are `wild`, unless somebody `traced` them: they
 * lie under all that is mapped (shaders/cell.ts), so nothing has to be cut out of them for a lawn, a plaza or a car park.
 */
import type { TileAddress } from '@atlas/shared';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { PMTiles } from 'pmtiles';
import { clipRing } from '../history/era';
import { archiveSource } from '../range-cache';
import type { TileLayerLike } from './geometry';
import { EXTENT, signedArea, type TilePoint } from './tile-space';

/** The layer they are in, in the archive and in a map tile. */
export const GREENS = 'greens';
/** No tile waits for them longer than this, ms, once. */
const WAIT = 4000;
/** So many of the archive's tiles are kept, more than are ever in view. */
const KEPT = 12;

type Area = {
  rings: TilePoint[][];
  properties: Record<string, string | number | boolean>;
  /** Its outer edges, in units of its own tile. */
  box: [number, number, number, number];
};
export type GreensSource = (tile: TileAddress) => Promise<TileLayerLike | undefined>;

function areasOf(layer: TileLayerLike): Area[] {
  const scale = EXTENT / layer.extent;
  return Array.from({ length: layer.length }, (_, i) => {
    const feature = layer.feature(i);
    // Closed: the last point is the first again, which clipping adds itself.
    const rings = feature.loadGeometry().map((ring) => ring.map(({ x, y }) => ({ x: x * scale, y: y * scale }))); // prettier-ignore
    const box: Area['box'] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const ring of rings)
      for (const { x, y } of ring) {
        box[0] = Math.min(box[0], x);
        box[1] = Math.min(box[1], y);
        box[2] = Math.max(box[2], x);
        box[3] = Math.max(box[3], y);
      }
    // What somebody has traced is mapped, though not in the city's archive.
    const wild = feature.properties.traced !== true;
    return { rings, properties: { ...feature.properties, ...(wild && { wild }) }, box };
  });
}

/** What of the areas lies in a map tile `steps` zooms further in, whose corner is `x`, `y` such tiles in. */
export function cutGreens(
  areas: readonly Area[],
  steps: number,
  x: number,
  y: number,
): TileLayerLike | undefined {
  const by = 2 ** steps;
  const [west, north] = [(x * EXTENT) / by, (y * EXTENT) / by];
  const [east, south] = [west + EXTENT / by, north + EXTENT / by];
  const features = areas.flatMap(({ rings, properties, box }) => {
    if (box[0] > east || box[1] > south || box[2] < west || box[3] < north) return [];
    const cut = rings
      .map((ring, i) =>
        // A hole ends a little before the area that it is in, or their edges along the cut would be one,
        // and the hole would be filled in.
        clipRing(
          ring.slice(0, -1).map((p) => ({ x: (p.x - west) * by, y: (p.y - north) * by })),
          i && Math.sign(signedArea(ring)) !== Math.sign(signedArea(rings[0]!)) ? 1 : 0,
        ),
      )
      .filter((ring) => ring.length > 3);
    return cut.length ? [{ type: 3 as const, properties, loadGeometry: () => cut }] : [];
  });
  return features.length
    ? { extent: EXTENT, length: features.length, feature: (i) => features[i]! }
    : undefined;
}

/**
 * Nothing where the archive has none, and in a tile less fine than any of its own: none shows from
 * there. If it is late, one tile waits for it `WAIT` at most, and the next ones not at all until it
 * answers: they are bare, as in a city without greens.
 */
export function createGreens(url: string): GreensSource {
  const open = () => new PMTiles(archiveSource(url));
  let archive = open(),
    late = false;
  const known = new Map<string, Promise<Area[]>>();
  const read = async (z: number, x: number, y: number): Promise<Area[]> => {
    const response = await archive.getZxy(z, x, y);
    const layer = response && new VectorTile(new PbfReader(new Uint8Array(response.data))).layers[GREENS]; // prettier-ignore
    return layer ? areasOf(layer) : [];
  };
  const look = async ({ z, x, y }: TileAddress): Promise<TileLayerLike | undefined> => {
    const asked = archive;
    const { minZoom, maxZoom } = await asked.getHeader().catch((error: unknown) => {
      // An archive keeps to its first answer, so the next tile asks a new one.
      if (archive === asked) archive = open();
      throw error;
    });
    if (z < minZoom) return undefined;
    const from = Math.min(z, maxZoom),
      steps = z - from;
    const [px, py] = [x >> steps, y >> steps];
    const key = `${from}/${px}/${py}`;
    let areas = known.get(key);
    if (!areas) {
      areas = read(from, px, py);
      // One that failed is asked for again with the next tile.
      areas.catch(() => known.delete(key));
      known.set(key, areas);
      if (known.size > KEPT) known.delete(known.keys().next().value!);
    }
    const found = await areas;
    late = false;
    return cutGreens(found, steps, x - (px << steps), y - (py << steps));
  };
  return (tile) =>
    new Promise((done) => {
      const timer = setTimeout(
        () => {
          late = true;
          done(undefined);
        },
        late ? 0 : WAIT,
      );
      const answer = (layer?: TileLayerLike) => {
        clearTimeout(timer);
        done(layer);
      };
      look(tile).then(answer, () => answer());
    });
}

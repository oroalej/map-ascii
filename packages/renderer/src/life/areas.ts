/**
 * A tile's ground areas as buffers. They are most of what its Life geometry weighs: thousands of
 * small rings, which as objects are copied point by point on every hop (tile worker, main thread,
 * Life worker) and hold the main thread up twice per tile. Packed, they only pass through it.
 */
import { flattenPolygons, unflattenPolygons, type FlatPolygons } from './flat-polygons';
import type { LifeArea, LifeGeometry } from './geometry';

const KINDS: readonly LifeArea['kind'][] = [
  'parking',
  'blocked',
  'vehicle-blocked',
  'carriageway',
  'crossing',
  'parking-exclusion',
  'peddler-exclusion',
];
/** An area's water field, and which of its optional ones it has. */
const Flag = { water: 1, seating: 2, stripes: 4 } as const;

export type PackedAreas = {
  /** Per area: its index in `KINDS`, and its `Flag` bits. */
  kinds: Uint8Array;
  flags: Uint8Array;
  rings: FlatPolygons;
  /** The stripes of the areas that have them, in order. */
  stripes: FlatPolygons;
};

/** Replace a built tile's areas by their packed form (the tile worker, before it posts them). */
export function packAreas(geo: LifeGeometry): void {
  const { areas } = geo;
  if (!areas) return;
  geo.packedAreas = {
    kinds: Uint8Array.from(areas, (a) => KINDS.indexOf(a.kind)),
    flags: Uint8Array.from(
      areas,
      (a) =>
        (a.water ? Flag.water : 0) |
        (a.seating ? Flag.seating : 0) |
        (a.crossingStripes ? Flag.stripes : 0),
    ),
    rings: flattenPolygons(areas.map((a) => a.rings)),
    stripes: flattenPolygons(areas.flatMap((a) => (a.crossingStripes ? [a.crossingStripes] : []))),
  };
  delete geo.areas;
}

function unpack(packed: PackedAreas): LifeArea[] {
  const rings = unflattenPolygons(packed.rings) as LifeArea['rings'][],
    stripes = unflattenPolygons(packed.stripes) as LifeArea['rings'][];
  let next = 0;
  return rings.map((ring, i) => {
    const flags = packed.flags[i]!;
    return {
      kind: KINDS[packed.kinds[i]!]!,
      rings: ring,
      water: (flags & Flag.water) !== 0,
      ...(flags & Flag.seating ? { seating: true } : {}),
      ...(flags & Flag.stripes ? { crossingStripes: stripes[next++]! } : {}),
    };
  });
}

/** Give a tile its areas back, for the thread that simulates it. */
export function restoreAreas(geo: LifeGeometry): LifeGeometry {
  if (geo.packedAreas && !geo.areas) {
    geo.areas = unpack(geo.packedAreas);
    delete geo.packedAreas;
  }
  return geo;
}

/** The areas, packed or not, for a one-time read: it leaves the tile as it is. */
export function areasOf(geo: LifeGeometry): readonly LifeArea[] | undefined {
  return geo.areas ?? (geo.packedAreas && unpack(geo.packedAreas));
}

/** The rings of a tile's water alone, packed or not: the thousands of others stay as they are. */
export function waterOf({ areas, packedAreas }: LifeGeometry): readonly LifeArea['rings'][] {
  if (areas || !packedAreas) return (areas ?? []).flatMap((a) => (a.water ? [a.rings] : []));
  const { flags, rings } = packedAreas;
  const { coords, rings: starts, polys } = rings;
  const out: LifeArea['rings'][] = [];
  flags.forEach((flag, area) => {
    if (!(flag & Flag.water)) return;
    const all: LifeArea['rings'] = [];
    for (let ring = polys[area]!; ring < polys[area + 1]!; ring++)
      all.push(
        Array.from({ length: starts[ring + 1]! - starts[ring]! }, (_, i) => {
          const at = 2 * (starts[ring]! + i);
          return { x: coords[at]!, y: coords[at + 1]! };
        }),
      );
    out.push(all);
  });
  return out;
}

/** A tile's areas as flat buffers, packed or not, with the kind of each and whether it is water. */
export function flatAreasOf({ areas, packedAreas }: LifeGeometry): {
  kinds: readonly LifeArea['kind'][];
  wet: readonly boolean[];
  rings: FlatPolygons;
} {
  if (areas || !packedAreas)
    return {
      kinds: (areas ?? []).map((a) => a.kind),
      wet: (areas ?? []).map((a) => !!a.water),
      rings: flattenPolygons((areas ?? []).map((a) => a.rings)),
    };
  return {
    kinds: Array.from(packedAreas.kinds, (kind) => KINDS[kind]!),
    wet: Array.from(packedAreas.flags, (flag) => !!(flag & Flag.water)),
    rings: packedAreas.rings,
  };
}

export const areaTransferables = ({ kinds, flags, rings, stripes }: PackedAreas): ArrayBuffer[] =>
  [kinds, flags, ...[rings, stripes].flatMap((p) => [p.coords, p.rings, p.polys])].map(
    (array) => array.buffer as ArrayBuffer,
  );

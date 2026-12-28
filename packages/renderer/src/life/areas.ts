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
  'grove',
  'field',
];
/** An area's water field, and which of its optional ones it has. */
const Flag = { water: 1, seating: 2, stripes: 4, mall: 8 } as const;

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
        (a.mall ? Flag.mall : 0) |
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
      ...(flags & Flag.mall ? { mall: true } : {}),
      ...(flags & Flag.stripes ? { crossingStripes: stripes[next++]! } : {}),
    };
  });
}

/** Give a tile its areas back, for the thread that simulates it. */
export function restoreAreas(geo: LifeGeometry): LifeGeometry {
  if (geo.packedAreas && !geo.areas) {
    geo.areas = unpack(geo.packedAreas);
    geo.packedAreas = undefined;
  }
  return geo;
}

/**
 * Every part a tile can have. The engine is slow to read objects that hold different keys, and the
 * simulation reads its tiles' streets some hundred thousand times a step (docs/ARCHITECTURE.md "One shape").
 */
const PARTS: Record<keyof LifeGeometry, undefined> = {
  hospitals: undefined,
  worshipIds: undefined,
  fields: undefined,
  lawns: undefined,
  roofs: undefined,
  seasonalPayload: undefined,
  seasonalTrees: undefined,
  seasonalRides: undefined,
  commerce: undefined,
  signals: undefined,
  signalLayouts: undefined,
  signalSeeds: undefined,
  signalStops: undefined,
  controlledCrossings: undefined,
  lineIds: undefined,
  drying: undefined,
  humps: undefined,
  joints: undefined,
  lots: undefined,
  roadTrees: undefined,
  yards: undefined,
  banks: undefined,
  creeks: undefined,
  peddlerStreetIds: undefined,
  serviceStreetIds: undefined,
  beds: undefined,
  vendorRestrictedLineIds: undefined,
  dirtLineIds: undefined,
  concreteLineIds: undefined,
  openLineIds: undefined,
  spawnGroups: undefined,
  navigationOnly: undefined,
  areas: undefined,
  packedAreas: undefined,
  sites: undefined,
  obstacles: undefined,
  obstacleStarts: undefined,
  obstacleClosed: undefined,
  coords: undefined,
  starts: undefined,
  kinds: undefined,
  widths: undefined,
  oneway: undefined,
  roosts: undefined,
  roostHabitats: undefined,
  perches: undefined,
  spots: undefined,
  trucks: undefined,
  stations: undefined,
  markets: undefined,
  lamps: undefined,
  lampSites: undefined,
  lampStyles: undefined,
  lampStreets: undefined,
  flagpoles: undefined,
  floods: undefined,
  shops: undefined,
  places: undefined,
  seatBearings: undefined,
  graves: undefined,
  cemeteries: undefined,
  cemeteryAreas: undefined,
  graveyards: undefined,
  memorialSites: undefined,
  memorialFragments: undefined,
  placeLandmarks: undefined,
};

/** A tile for the simulation, with its areas, as an object like all others there. */
export const simulated = (geo: LifeGeometry): LifeGeometry => ({ ...PARTS, ...restoreAreas(geo) });

/** The rings of every area of these kinds, packed or not, for a one-time read: it leaves the tile as it is. */
export function* ringsOf(
  { areas, packedAreas }: Pick<LifeGeometry, 'areas' | 'packedAreas'>,
  kinds: readonly LifeArea['kind'][],
): Generator<LifeArea['rings'], void> {
  if (areas || !packedAreas) {
    for (const { kind, rings } of areas ?? []) if (kinds.includes(kind)) yield rings;
    return;
  }
  const { polys } = packedAreas.rings;
  for (const [i, kind] of packedAreas.kinds.entries())
    if (kinds.includes(KINDS[kind]!))
      yield* unflattenPolygons({ ...packedAreas.rings, polys: polys.subarray(i, i + 2) }) as LifeArea['rings'][]; // prettier-ignore
}

/** The areas, packed or not, for a one-time read: it leaves the tile as it is. */
export function areasOf(
  geo: Pick<LifeGeometry, 'areas' | 'packedAreas'>,
): readonly LifeArea[] | undefined {
  return geo.areas ?? (geo.packedAreas && unpack(geo.packedAreas));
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

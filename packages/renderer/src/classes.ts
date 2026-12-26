import {
  ATLAS_CLASSES,
  bandVisibility,
  CLASS_ZOOM,
  isRoofBuilding,
  ROOF_BUILDING_CLASSES,
  RoofShape,
  type AtlasClass,
  OLD_TREE_LOOKS,
} from '@atlas/shared';

/** Point markers the renderer adds on top of features (SPEC.md §4). */
export const markerClasses = [
  'marker_religious',
  'marker_school',
  'marker_market',
  'marker_station',
  'marker_landmark',
  'marker_hospital',
  'marker_heritage',
] as const;
export type MarkerClass = (typeof markerClasses)[number];

/**
 * Parts of a feature the renderer draws in their own class: a tree's crown (raster/geometry.ts),
 * around the `tree` point that marks its trunk, a `building` used by day (`DAYTIME_KINDS`), which
 * differs from `building` only in its window hours, and the bed a river leaves dry when it is low
 * (raster/banks.ts). Each shows when its feature's class does.
 */
export const partClasses = ['tree_crown', 'building_daytime', 'river_bed'] as const;
export type PartClass = (typeof partClasses)[number];
export const partOf: Readonly<Record<PartClass, AtlasClass>> = {
  tree_crown: 'tree',
  building_daytime: 'building',
  river_bed: 'water_area',
};

/** OSM kinds of a pipeline `building` that empties in the evening: their windows go dark. */
export const DAYTIME_KINDS: ReadonlySet<unknown> = new Set([
  'building=school',
  'building=college',
  'building=university',
  'building=commercial',
  'building=retail',
  'building=office',
  'building=public',
  'building=industrial',
]);

/** Everything with roofs and windows, in render classes: the pipeline's and `building_daytime`. */
export const roofClasses: readonly (AtlasClass | PartClass)[] = [
  ...ROOF_BUILDING_CLASSES,
  'building_daytime',
];

/** Classes whose roofs vary in paint; the rest are colored by what they are. */
export const PAINTED_CLASSES: ReadonlySet<string> = new Set(['building', 'building_daytime']);
/** Roof paints a theme has (theme.ts `roofPaints`). */
export const ROOF_PAINT_COUNT = 12;
/** Of those, from the first, as many as a roof may get by dice alone: white and cobalt are too loud for a guess. */
export const GUESSED_PAINTS = 10;
/**
 * The paints of roofs before the present-day map: dry palm thatch, clay tile or rusting iron, and
 * the bare stone of a building in ruins.
 */
export const OLD_ROOF_PAINTS = {
  thatch: [2, 3, 4, 3],
  old: [1, 1, 10, 6],
  broken: [5],
} as const;
/**
 * In a building's paint byte, over the paint (`PAINT_MASK`): it stood before the present-day map
 * (history/), and its place or shape is a guess.
 */
export const PAINT_MASK = 15;
export const PastBit = { past: 16, guess: 32 } as const;
/**
 * And over those, what a roof of today is made of (raster/roof-looks.ts): patched with whatever
 * sheets there were, a hall's in long even runs, or a gas station's flat canopy. A school's
 * wing is a hall that says `rooms`, the bit that is a guess's in the past, which has no such roofs.
 */
export const RoofMake = { patched: 64, hall: 128, canopy: 192, rooms: 32 } as const;

/** The class a feature's cells draw in; everything but its drawing keeps the pipeline class. */
export const cellClassName = (className: string, kind: unknown): string =>
  className === 'building' && DAYTIME_KINDS.has(kind) ? 'building_daytime' : className;

/**
 * The life layer's simulated agents (life/simulate.ts). They are drawn over the map from their
 * own texture, never into cells, so they can't be picked and never reach the class buffer.
 */
export const lifeClasses = [
  'life_vehicle',
  'life_person',
  'life_boat',
  'life_bird',
  'life_train',
] as const;
export type LifeClass = (typeof lifeClasses)[number];

/**
 * Everything the renderer draws with a class color: the pipeline's classes, markers, feature
 * parts, and the life layer's agents.
 */
export type RenderClass = AtlasClass | MarkerClass | PartClass | LifeClass;

/**
 * Id 0 means "empty cell"; classes are numbered from 1 in this order. Markers and the road
 * and detail classes used by the select shader keep ids within its 32-bit class masks
 * (glyphs/select.ts `classBit`). The heritage marker reuses the building-part slot below.
 * Building parts, feature parts and life classes use per-class arrays rather than that mask.
 */
export const renderClasses: readonly RenderClass[] = [
  ...markerClasses.filter((cls) => cls !== 'marker_heritage'),
  // Heritage needs a see-through mask bit. Building parts use per-class arrays instead;
  // reuse their slot so every other geographic cell class retains its numeric id.
  ...ATLAS_CLASSES.map((cls) => (cls === 'building_part' ? 'marker_heritage' : cls)),
  'building_part',
  'tree_crown',
  ...lifeClasses,
  // Last, so every other class keeps the id it had.
  'building_daytime',
  'river_bed',
];

/**
 * Size of the per-class uniform arrays and the glyph table's class axis. The table's last five
 * rows hold sextant, roof-ridge, and wall glyphs (glyphs/select.ts).
 */
export const MAX_CLASSES = 58;
if (renderClasses.length >= MAX_CLASSES - 5) throw new Error('too many render classes');

const ids = new Map<string, number>(renderClasses.map((c, i) => [c, i + 1]));

/** The cell-buffer id of a class, or 0 if the name is unknown. */
export const classId = (name: string): number => ids.get(name) ?? 0;

/** Cells per class id in a read of the class buffer (RGBA bytes, class id in red). */
export function classTally(texels: Uint8Array): Uint32Array {
  const tally = new Uint32Array(256);
  for (let i = 0; i < texels.length; i += 4) tally[texels[i]!]!++;
  return tally;
}

/** The classes in a tally, in id order. Empty cells (id 0) and unknown ids are skipped. */
export function classesIn(tally: Uint32Array): RenderClass[] {
  const out: RenderClass[] = [];
  for (let id = 1; id <= renderClasses.length; id++)
    if (tally[id]) out.push(renderClasses[id - 1]!);
  return out;
}

/** The marker drawn at a feature's center for its class, if any. */
export const markerFor: Partial<Record<AtlasClass, MarkerClass>> = {
  building_religious: 'marker_religious',
  building_school: 'marker_school',
  building_hospital: 'marker_hospital',
  building_market: 'marker_market',
  building_station: 'marker_station',
};

/**
 * Draw priority tiers, highest first (ARCHITECTURE.md §4: landmark > road > building > water >
 * area > terrain). Within a tier, taller wins: buildings sit on top of the height-less school,
 * church, and market grounds that share their classes, and higher terrain bands (the height
 * byte holds the band) on top of the lower bands they nest in. Admin boundaries run over
 * buildings and under paths. Classes not listed (place labels, drawn as text) are never cells.
 */
export const priority: readonly (readonly RenderClass[])[] = [
  ['marker_landmark', 'marker_heritage'],
  [
    'marker_religious',
    'marker_school',
    'marker_market',
    'marker_station',
    'marker_hospital',
    'monument',
  ],
  ['tree', 'furniture', 'entrance'],
  ['road_major'],
  ['road_mid'],
  ['road_minor'],
  // Under the roads, so a level crossing keeps the road's glyph.
  ['path', 'barrier', 'rail'],
  ['admin_city', 'admin_subdivision'],
  [
    'building',
    'building_daytime',
    'building_religious',
    'building_school',
    'building_hospital',
    'building_market',
    'building_station',
    'building_part',
    'building_woodwork',
  ],
  ['water_river', 'water_stream'],
  // Under the middle line, so that a low river still runs through.
  ['river_bed'],
  ['coastline'],
  ['water_area', 'water_sea'],
  // Baseline crown depth. The crown pass overrides it over roads and lower roofs.
  ['tree_crown'],
  ['seating'],
  ['shrubs'],
  ['planting'],
  ['park', 'trees', 'farmland', 'parking', 'pitch'],
  // Under the parks, woods, and fields drawn on it.
  ['grass'],
  ['paving'],
  ['terrain'],
];

/**
 * Classes whose features without a height are grounds (a campus, a church's grounds) rather
 * than buildings. Grounds are drawn under everything on them but terrain (`groundDepth`), so a
 * lawn, garden, or pond inside a campus shows.
 */
export const groundClasses: readonly RenderClass[] = roofClasses;

/** Per-class ground admission, including building ids outside 32-bit masks. */
export function groundFlags(): Int32Array {
  const flags = new Int32Array(MAX_CLASSES);
  for (const cls of groundClasses) flags[classId(cls)] = 1;
  return flags;
}

/** Surfaces crowns may cover: roads (1), or roofs only when the crown is taller (2). */
export function crownSurfaces(): Int32Array {
  const surfaces = new Int32Array(MAX_CLASSES);
  for (const cls of ['road_major', 'road_mid', 'road_minor']) surfaces[classId(cls)] = 1;
  for (const cls of [...groundClasses, 'building_part', 'building_woodwork'])
    surfaces[classId(cls)] = 2;
  return surfaces;
}

/** Clip-space depth between tiers. */
export const TIER_STEP = 2 / (priority.length + 1);

/**
 * Depth per class id for the cell pass, in clip space (-1 nearest). Earlier tiers get smaller
 * depths and win the depth test; the cell shader subtracts up to 0.9 × TIER_STEP by height.
 * Undrawn classes get 2, which clips them.
 */
export function classDepths(): Float32Array {
  const depths = new Float32Array(MAX_CLASSES).fill(2);
  priority.forEach((tier, rank) => {
    for (const cls of tier) depths[classId(cls)] = -1 + (rank + 1) * TIER_STEP;
  });
  return depths;
}

/** The cell pass's depth for grounds: under grass, above terrain. */
export function groundDepth(): number {
  const depths = classDepths();
  return (depths[classId('paving')]! + depths[classId('terrain')]!) / 2;
}

/** And for what grows where the map has nothing: under those too. */
export function wildDepth(): number {
  const depths = classDepths();
  return (groundDepth() + depths[classId('terrain')]!) / 2;
}

/** Opt-in paving above coarse ground fills, below planted islands and higher surfaces. */
export const PavingVariant = { terrace: 1, override: 2, /** Not laid but poured. */ concrete: 3 } as const; // prettier-ignore
/** A walk's: a sidewalk that nothing maps but the pipeline has put beside a large street, and what is beside the street on a bridge. */
export const WalkVariant = { derived: 1, deck: 2 } as const;
export function pavingOverrideDepth(): number {
  const depths = classDepths();
  return (depths[classId('park')]! + depths[classId('planting')]!) / 2;
}
export const pavingOverrideBase: readonly RenderClass[] = (() => {
  const depths = classDepths();
  const cutoff = pavingOverrideDepth();
  return priority.flat().filter((cls) => depths[classId(cls)]! > cutoff);
})();

/**
 * How much of each class shows at `zoom`, 0–1, from the shared `CLASS_ZOOM` table (SPEC.md §2
 * levels): classes fade in and out over half a zoom level instead of popping. The cell pass
 * turns a fraction into a dither (that share of cells, chosen by a fixed per-cell hash), so a
 * layer dissolves into what lies under it. Markers follow their features, so they are always 1;
 * parts follow their feature's class.
 */
export function classVisibility(zoom: number): Float32Array {
  const visibility = new Float32Array(MAX_CLASSES).fill(1);
  for (const cls of ATLAS_CLASSES) {
    visibility[classId(cls)] = bandVisibility(CLASS_ZOOM[cls], zoom);
  }
  for (const part of partClasses) visibility[classId(part)] = visibility[classId(partOf[part])]!;
  return visibility;
}

/** Per-feature flag bits, stored in the cell pass's attribute buffer. */
export const Flags = {
  landmark: 1,
  /** A road drawn as a strip of its real width (Place level), not as a 1-cell line. */
  corridor: 2,
  crossing: 4,
  /** The same bit on a building: its roof is on columns, and has no walls under it (raised/). */
  open: 4,
  /** A paved sidewalk band outside the carriageway; reuses the path class. */
  sidewalk: 128,
  frontage: 8,
  /** The same bit on woods, grass and fields: no map has them (raster/greens.ts), and all that is mapped goes over them. */
  wild: 8,
  frontageLow: 16,
  frontageHigh: 64,
  /** A pitched roof: the vertex carries its signed distance to the ridge, and the ridge angle. */
  ridged: 32,
} as const;

export const Marking = { crosswalk: 0, stop: 1, arrow: 2 } as const;
/** Kind in the high two bits; clockwise bearing from north in 64 steps. */
export function markingByte(kind: number, bearingDeg: number): number {
  const bearing = ((bearingDeg % 360) + 360) % 360;
  let bin = Math.round((bearing / 360) * 64) & 63;
  if (kind === Marking.crosswalk) {
    // Retain the old stripe orientation at its 8-bit boundaries. Moving to the adjacent
    // bin avoids changing a crosswalk's glyph while keeping error below one bearing step.
    const axis = bearing % 180;
    const old = Math.round((axis / 180) * 255);
    const vertical = old < 64 || old >= 191;
    const q = bin & 31;
    if (vertical !== (q < 8 || q >= 24)) bin = (bin + (vertical === axis >= 90 ? 1 : -1)) & 63;
  }
  return (kind << 6) | bin;
}
export const markingOf = (byte: number) => ({
  kind: byte >> 6,
  bearingDeg: (byte & 63) * (360 / 64),
});

/** Tree kinds by variant byte (the pipeline's `variant`); 0 is unknown. */
export const TREE_KINDS = [
  'palm',
  'needleleaved',
  'broadleaved',
  // What the tile worker plants (raster/bank-trees.ts), and what it lets grow old (raster/old-trees.ts).
  'bamboo',
  ...OLD_TREE_LOOKS,
] as const;

/**
 * The variant byte of a wood that is only a band and has no clearings, along a creek
 * (raster/creek-trees.ts), and of one that somebody planted as a wall between fields (`variant=wall`).
 */
export const TREE_BAND = 64;
export const TREE_WALL = 65;
/** What the class texture's green has for each, by which shaders know them; more than half is a band. */
export const BANDS = { band: 1, wall: 0.8 } as const;

/**
 * The per-vertex variant byte from the pipeline's `variant` property: which furniture glyph to
 * draw, a tree's or wood's kind (`TREE_KINDS` + 1), a building's roof (1 = flat,
 * 2 = gabled, 3 = hipped, 4 = pyramidal), or a siding (1: a track's `siding`, `spur`, or `yard`). 0 is unknown.
 */
export function variantCode(className: string, variant: unknown): number {
  if (isRoofBuilding(className)) {
    if (variant === undefined || variant === null || variant === '') return RoofShape.hipped;
    if (variant === 'flat') return RoofShape.flat;
    if (variant === 'hipped') return RoofShape.hipped;
    if (variant === 'pyramidal') return RoofShape.pyramidal;
    return RoofShape.gabled;
  }
  if (typeof variant !== 'string') return 0;
  if (className === 'paving')
    return variant === 'terrace_override'
      ? PavingVariant.override
      : variant === 'terrace'
        ? PavingVariant.terrace
        : variant === 'concrete'
          ? PavingVariant.concrete
          : 0;
  if (className === 'furniture')
    return (
      [
        'bench',
        'fountain',
        'flagpole',
        'stop',
        'terminal',
        'shelter',
        'crossing',
        'signals',
        'shop_food',
        'shop_retail',
        'shop_service',
        'stop_line',
        'oneway_arrow',
        'lamp',
      ].indexOf(variant) + 1
    );
  if (className === 'tree' || className === 'trees') {
    if (variant === 'wall') return TREE_WALL;
    return (TREE_KINDS as readonly string[]).indexOf(variant) + 1;
  }
  if (className.startsWith('building'))
    return variant === 'flat' ? RoofShape.flat : RoofShape.gabled;
  // A siding, spur, or yard track, where trains stand by.
  if (className === 'rail') return 1;
  return 0;
}

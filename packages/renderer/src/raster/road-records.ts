/**
 * What a road record is: the layout the tile worker writes (raster/roads.ts) and the road layer
 * reads (roads.ts, lines.ts). Apart from the builder, so the map's own bundle never carries that.
 */
/** Zoom from which roads are drawn as smooth ribbons, so coarser tiles carry none. */
export const ROAD_RIBBON_ZOOM = 15;

/** What a record is; the low three bits of its code. */
export const RoadShape = {
  carriageway: 0,
  /** The rounded corner between two streets. */
  corner: 1,
  crosswalk: 2,
  stop: 3,
  arrow: 4,
  /** A railway's track; the rest are drawn as lines (lines.ts), not into the strips. */
  rail: 5,
  /** A utility span's cable, and a coil of it by a pole (life/utilities.ts). */
  cable: 6,
  tangle: 7,
} as const;

/** How streets outrank each other: what a junction interrupts, and how bright they are. */
export const RoadRank = { service: 0, minor: 1, mid: 2, major: 3 } as const;
export type RoadRank = (typeof RoadRank)[keyof typeof RoadRank];

/** Paint down the middle of a carriageway. */
export const RoadLine = {
  none: 0,
  /** White dashes. */
  dashed: 1,
  /** A yellow line, with white lane dashes beside it on a wide road. */
  solid: 2,
  /** White dashes between a one-way road's lanes, three of them. */
  lanes: 3,
} as const;

/** Bits of a record's code: `shape | rank << 3 | line << 5 | edged << 7`. */
export const ROAD_CODE = { rank: 3, line: 5, edged: 7 } as const;
export const roadCode = (shape: number, rank = 0, line = 0, edged = false) =>
  shape | (rank << ROAD_CODE.rank) | (line << ROAD_CODE.line) | (Number(edged) << ROAD_CODE.edged);

/**
 * Floats per record: from x, y, to x, y (tile units); half width at each end (m) and code;
 * distance along the street at its start, and where its middle paint starts and stops (m along
 * the record).
 *
 * A track keeps the tangent of half its bend at each end where a street keeps its half widths. A
 * cable keeps how far its middle hangs to the side (m), then the draw that says at which zoom it
 * shows and whether it is one of the traces seen from close to; a coil, its radius.
 */
export const ROAD_STRIDE = 10;

export type RoadMesh = {
  /** The streets' and their paint's, then the tracks'. */
  records: Float32Array;
  /** How many of the records are tracks. */
  rails: number;
  /** Ground meters in a tile unit. */
  unitMeters: number;
};

export const ROAD_DESIGN = {
  /** Corner radii by the lesser street's rank, m. */
  corner: [1.5, 2.5, 4, 5],
  /** A corner is left square past this angle between its streets, and inside the other. */
  cornerAngle: [0.35, 2.7],
  /** How far past a crossing street's own edge the middle paint stays away, m. */
  clearance: 2.5,
  /** The same either side of a crosswalk's middle and an arrow's, by shape. */
  clear: { [RoadShape.crosswalk]: 2.6, [RoadShape.arrow]: 3 } as Record<number, number>,
  /** A crosswalk's depth along the street, a stop line's, and an arrow's length and width, m. */
  crosswalk: 3,
  stop: 0.4,
  arrow: [3.4, 1.1],
  /** A street widens to the next one's width over this far, m. */
  taper: 9,
  /** Shorter stretches of middle paint than this are left out, m. */
  stretch: 4,
  /** Edge lines and lane paint need a road at least this wide, m. */
  edgedWidth: 8,
  lanesWidth: 9,
} as const;

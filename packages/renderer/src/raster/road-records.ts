/**
 * What a road record is: the layout the tile worker writes (raster/roads.ts) and the streets'
 * passes read (roads.ts, drawings/streets.ts). Apart from the builder, so the map's own bundle never carries that.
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
  /** A railway's track. */
  rail: 5,
  /** A speed hump, across the street (life/hump-sites.ts). */
  hump: 6,
  /** New asphalt that a crew has laid, or what they are due to dig up (life/crew-asphalt.ts). */
  patch: 7,
} as const;

/** How streets outrank each other: what a junction interrupts, and how bright they are. */
export const RoadRank = { service: 0, minor: 1, mid: 2, major: 3 } as const;
export type RoadRank = (typeof RoadRank)[keyof typeof RoadRank];

/** The smallest streets there is room for from afar, where a character covers so many m. */
export const leastRank = (meters: number): RoadRank =>
  meters < 10 ? RoadRank.service : meters < 20 ? RoadRank.minor : RoadRank.mid;

/** Paint down the middle of a carriageway. */
export const RoadLine = {
  none: 0,
  /** White dashes between all of its lanes: down the middle where there is one each way. */
  dashed: 1,
  /** A yellow line, with white dashes between the lanes of either way beside it. */
  solid: 2,
  /** None, on bare earth: a dirt road (the pack's `streets.unpaved`), whose strip says so. */
  dirt: 3,
} as const;

/** Bits of a record's code: `shape | rank << 3 | line << 5 | edged << 7 | (lanes - 1) << 8`. */
export const ROAD_CODE = { rank: 3, line: 5, edged: 7, lanes: 8 } as const;
/** `lanes` is how many its paint divides it into: all of it, or each way beside a solid line. */
export const roadCode = (shape: number, rank = 0, line = 0, edged = false, lanes = 1) =>
  shape |
  (rank << ROAD_CODE.rank) |
  (line << ROAD_CODE.line) |
  (Number(edged) << ROAD_CODE.edged) |
  ((Math.min(lanes, 8) - 1) << ROAD_CODE.lanes);

/**
 * Floats per record: from x, y, to x, y (tile units); half width at each end (m) and code;
 * distance along the street at its start, and where its middle paint starts and stops (m along
 * the record).
 *
 * A track keeps the tangent of half its bend at each end where a street keeps its half widths.
 */
export const ROAD_STRIDE = 10;

/** The code of a drive's record: a mark's, over a road's shapes (shaders/drawings/streets.ts `Mark.drive`). */
export const DRIVE_CODE = 16 << 8;

export type RoadMesh = {
  /** The streets' and their paint's, then the tracks'. */
  records: Float32Array;
  /** How many of the records are tracks. */
  rails: number;
  /** Which street each of the others is of (pavement.ts `paveKey`), or 0. */
  keys?: Uint32Array;
  /** 1 for each of them that is of concrete, where any is. */
  concrete?: Uint8Array;
  /** Its bridges, each as long as a record (raster/deck-records.ts). */
  bridges?: Float32Array;
  /** The drives from the houses to them (raster/driveways.ts). */
  drives?: Float32Array;
  /** The empty lots along them (raster/empty-lots.ts). */
  lots?: Float32Array;
  /** Ground meters in a tile unit. */
  unitMeters: number;
};

export const ROAD_DESIGN = {
  /**
   * Corner radii by the lesser street's rank, m. Where no building is in the way none is under
   * `wideCorner`, a little over what vehicles turn round (`FILLET.kerbM`, life/config.ts), and the
   * inside of a gentle turn may be as round as `gentleCorner`.
   */
  corner: [1.5, 2.5, 4, 5],
  wideCorner: 3,
  gentleCorner: 20,
  /** A corner is left square past this angle between its streets, and inside the other. */
  cornerAngle: [0.35, 2.9],
  /** How far past a crossing street's own edge the middle paint stays away, m. */
  clearance: 2.5,
  /** The same either side of the middle of a crosswalk, an arrow and a hump, by shape. */
  clear: {
    [RoadShape.crosswalk]: 2.6,
    [RoadShape.arrow]: 3,
    [RoadShape.hump]: 3,
  } as Record<number, number>,
  /** A crosswalk's depth along the street, a stop line's, and an arrow's length and width, m. */
  crosswalk: 3,
  stop: 0.4,
  arrow: [3.4, 1.1],
  /** A hump's, from where a vehicle starts to rise to where it is down again, m. */
  hump: 3.6,
  /** A street widens to the next one's width over this far, m. */
  taper: 9,
  /** Shorter stretches of middle paint than this are left out, m. */
  stretch: 4,
  /** Edge lines need a road at least this wide, m, and so does a yellow line on a lesser one. */
  edgedWidth: 8,
  solidWidth: 9,
} as const;

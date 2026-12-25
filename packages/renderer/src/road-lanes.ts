/**
 * How many lanes a street has: what is painted on it (raster/roads.ts) and what the traffic drives
 * in (life/config.ts) both ask here, so nobody drives on top of a line. The exception is a street
 * with vehicles parked along its curbs: they stand on the outer lanes, and the traffic has what is
 * left, while the paint stays that of the whole street.
 */
/** A lane's width, m (the pipeline's, for roads tagged with lanes but no width). */
export const LANE_WIDTH_M = 3.2;
/** What a lane may lack of that and still be one, as a share of it: the narrowest are 2.5 m. */
export const NARROWER = 0.45;

/** The lanes one way of a street, by its width for driving, m: of all of it where it is one-way. */
export function roadLanes(width: number, oneway: boolean): number {
  const span = oneway ? width : width / 2;
  return Math.max(1, Math.floor(span / LANE_WIDTH_M + NARROWER));
}

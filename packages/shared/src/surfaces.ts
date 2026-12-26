import type { Source } from './schemas';

/**
 * What a city's roads are made of (the pack's `streets.unpaved` and `streets.concrete`), by their
 * OpenStreetMap ways.
 */
export type SurfaceStreets = { ways: string[]; source: string };

const WAY = 'osm:way/';

/**
 * The same for the page, which has little room: their numbers in order, each as how far it is past
 * the one before, in base 36. Ways that were mapped together are only a character or two apart.
 */
export function runtimeWays({ ways }: Pick<SurfaceStreets, 'ways'>): string {
  let last = 0;
  return ways
    .map((way) => Number(way.slice(WAY.length)))
    .sort((a, b) => a - b)
    .map((way) => {
      const past = way - last;
      last = way;
      return past.toString(36);
    })
    .join();
}

/** The feature ids that `runtimeWays` wrote down. */
export function waysOf(runtime: string): Set<string> {
  let last = 0;
  return new Set(
    runtime.split(',').flatMap((past) => {
      if (!past) return [];
      last += parseInt(past, 36);
      return `${WAY}${last}`;
    }),
  );
}

/** A street by the water where people walk in the evening, with a row of lanterns along both curbs. */
export type PromenadeConfig = {
  id: string;
  roads: string[];
  /** From one pair of lanterns to the next, m. */
  lanterns_m: number;
  source: Source | Source[];
};
/** The same for the page: how far apart the lanterns of each of its ways are, m. */
export type Promenades = Readonly<Record<string, number>>;
export const runtimePromenades = (streets: readonly PromenadeConfig[]): Promenades =>
  Object.fromEntries(
    streets.flatMap(({ roads, lanterns_m }) => roads.map((id) => [id, lanterns_m])),
  );

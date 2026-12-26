/**
 * What a city's small public rides look like by the area they belong to (SPEC.md §4 "Rides by area"):
 * tricycles painted for their zone, and pedicabs of the association of a neighborhood, which stay in
 * its streets. A city without it has tricycles of any color and no pedicabs.
 */
export type RidesConfig = {
  /** The colors that the rest names, each "#rrggbb". */
  colors: Record<string, string>;
  tricycles?: {
    /** Names of subdivisions, as in `<city>.subdivisions.json`. */
    areas: string[];
    /** How many of those there have which color, one to another. */
    colors: Record<string, number>;
    source: string;
  }[];
  pedicabs?: {
    /** What the city calls them. */
    label: string;
    /** How many of the tricycles in its side streets are pedicabs instead, 0 to 1. */
    share: number;
    areas: {
      name: string;
      at: [lng: number, lat: number];
      reach_m: number;
      /** The color of the roof and that of its stripes; left out where none is known. */
      colors?: string[] | undefined;
      source: string;
    }[];
    source: string;
  };
};

/** The color of a vehicle and the one that goes with it, 0xRRGGBB. */
export type Livery = readonly [main: number, second?: number];
/** The part that a map in the browser goes by. */
export type RuntimeRides = {
  /** Each livery with the share from 0 to 1 up to which it is that one. */
  tricycles?: { areas: readonly string[]; liveries: readonly (readonly [Livery, number])[] }[];
  pedicabs?: {
    label: string;
    share: number;
    areas: { at: readonly [number, number]; reach: number; livery?: Livery }[];
  };
};

const colorOf = (hex: string) => parseInt(hex.slice(1), 16);

export function runtimeRides({ colors, tricycles, pedicabs }: RidesConfig): RuntimeRides {
  const named = (name: string) => colorOf(colors[name]!);
  return {
    ...(tricycles && {
      tricycles: tricycles.map(({ areas, colors: shares }) => {
        const all = Object.values(shares).reduce((sum, share) => sum + share, 0);
        let upTo = 0;
        return {
          areas,
          liveries: Object.entries(shares).map(
            ([name, share]) => [[named(name)], (upTo += share / all)] as const,
          ),
        };
      }),
    }),
    ...(pedicabs && {
      pedicabs: {
        ...{ label: pedicabs.label, share: pedicabs.share },
        areas: pedicabs.areas.map(({ at, reach_m, colors: own }) => ({
          ...{ at, reach: reach_m },
          ...(own && { livery: own.map(named) as unknown as Livery }),
        })),
      },
    }),
  };
}

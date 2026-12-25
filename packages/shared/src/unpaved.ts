/** Which of a city's roads are dirt (the pack's `streets.unpaved`), by their OpenStreetMap ways. */
export type UnpavedStreets = { ways: string[]; source: string };

const WAY = 'osm:way/';

/**
 * The same for the page, which has little room: their numbers in order, each as how far it is past
 * the one before, in base 36. Ways that were mapped together are only a character or two apart.
 */
export function runtimeUnpaved({ ways }: Pick<UnpavedStreets, 'ways'>): string {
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

/** The feature ids that `runtimeUnpaved` wrote down. */
export function unpavedWays(runtime: string): Set<string> {
  let last = 0;
  return new Set(
    runtime.split(',').flatMap((past) => {
      if (!past) return [];
      last += parseInt(past, 36);
      return `${WAY}${last}`;
    }),
  );
}

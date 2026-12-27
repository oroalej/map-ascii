/**
 * How high some buildings really are, where the city's tiles have them too low for the floors that
 * somebody counted (`facades` in its pack). The tiles' own come mostly from a satellite's guess.
 */
import type { Layers } from './overlay';

/** By the building's id, in meters. */
export type Heights = Readonly<Record<string, number>>;

/** The layers of a tile as it was read, whose features are made anew each time that one is asked for. */
export const withHeights = (layers: Layers, heights: ReadonlyMap<string, number>): Layers =>
  Object.fromEntries(
    Object.entries(layers).map(([name, layer]) => [
      name,
      {
        extent: layer.extent,
        length: layer.length,
        feature: (i: number) => {
          const feature = layer.feature(i);
          const height = heights.get(String(feature.properties.id));
          if (height !== undefined) feature.properties.height = height;
          return feature;
        },
      },
    ]),
  );

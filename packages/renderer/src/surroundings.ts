import { renderClasses, type RenderClass } from './classes';
import type { LngLatBounds } from './life/procession';
import type { VisibleAgent } from './life/simulate';

/** What is in and around the view now, for sound (`Atlas.getSurroundings`). */
export type Surroundings = {
  zoom: number;
  /** [west, south, east, north] of the view. */
  bounds: LngLatBounds;
  /** Someone can see the map; it stands still otherwise. */
  watched: boolean;
  /** The local time the map shows, in minutes past midnight, and its weekday (0 = Sunday). */
  minutes: number;
  weekday: number;
  /** Degrees above the horizon. */
  sunAltitude: number;
  /** How hard it rains, 0-1, and the wind's strength, both 0 with reduced motion. */
  rain: number;
  wind: number;
  /** The agents last drawn; none with Life off. */
  agents: readonly SoundingAgent[];
  /** The share (0-1) of the view's cells each class covers. */
  cover: Readonly<Partial<Record<RenderClass, number>>>;
};
export type SoundingAgent = Pick<
  VisibleAgent,
  'kind' | 'lng' | 'lat' | 'vehicle' | 'parked' | 'wake' | 'bird' | 'people' | 'prop' | 'event'
>;

/** Each class's share of a tally (classes.ts `classTally`), empty cells counting in the total. */
export function classCover(tally: Uint32Array): Surroundings['cover'] {
  let total = 0;
  for (const count of tally) total += count;
  const cover: Partial<Record<RenderClass, number>> = {};
  for (const [i, cls] of renderClasses.entries()) {
    const count = tally[i + 1]!;
    if (count) cover[cls] = count / total;
  }
  return cover;
}

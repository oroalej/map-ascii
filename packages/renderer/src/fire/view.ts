import type { Meters } from '../life/sky';

/** How the map looks at a fire in this frame. */
export type View = {
  /** Life's clock, s: everything that moves goes by it. */
  time: number;
  zoom: number;
  /** 0 by day, 1 in the dark. */
  night: number;
  /** The way the wind blows over the house, east and south, and as long as it is strong: 1 is a gust. */
  lean: Meters;
};
/** The wind at a place, m/s east and south, its gusts with it. */
export type Blow = (at: Meters) => Meters;

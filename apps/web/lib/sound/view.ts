import type { Surroundings } from '@atlas/renderer';

export const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
export const ramp = (from: number, to: number, x: number) => clamp((x - from) / (to - from));

/** How close to the ground the view is: silent streets from far up, all there at z19. */
export const nearness = (zoom: number) => ramp(13.5, 19, zoom);

/** A place in half-views from the center: x and y run -1 to 1 across the view. */
export function offset(bounds: Surroundings['bounds'], lng: number, lat: number): [number, number] {
  const [west, south, east, north] = bounds;
  return [(2 * (lng - west)) / (east - west) - 1, (2 * (lat - south)) / (north - south) - 1];
}

type RenderClass = keyof Surroundings['cover'];

/** The share of the view these classes cover, and which side of it they lie on, -1 to 1. */
export function spread({ cover, side }: Surroundings, classes: readonly RenderClass[]) {
  let share = 0;
  let pan = 0;
  for (const cls of classes) {
    share += cover[cls] ?? 0;
    pan += (cover[cls] ?? 0) * (side[cls] ?? 0);
  }
  return { share, pan: share && pan / share };
}
export const share = (s: Surroundings, classes: readonly RenderClass[]) => spread(s, classes).share;

/** 1 inside `from` to `to`, easing in and out over `ease` around it. */
export const around = (x: number, from: number, to: number, ease = 1) =>
  Math.min(ramp(from - ease, from, x), ramp(to + ease, to, x));

export const inHours = ({ from, to }: { from: number; to: number }, hour: number) =>
  from <= to ? hour >= from && hour < to : hour >= from || hour < to;

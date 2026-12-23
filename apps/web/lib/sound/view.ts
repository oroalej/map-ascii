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

/** The same in a turned view, which is a part of the square that goes all round it. */
function turnedOffset(
  [x, y]: [number, number],
  { bearing, width, height }: NonNullable<Surroundings['turned']>,
): [number, number] {
  const [cos, sin] = [Math.cos(bearing), Math.sin(bearing)];
  return [(x * cos - y * sin) / width, (x * sin + y * cos) / height];
}

const METERS_PER_DEGREE = 111_200;

/** A place as the visitor hears it, who stands in the middle of the view. */
export type Heard = {
  meters: number;
  /** -1 (left) to 1 (right). */
  pan: number;
  /** 1 on the screen, fading to 0 past its edge, but not for what is still close by. */
  seen: number;
};
export function hearFrom(
  { bounds, turned }: Pick<Surroundings, 'bounds' | 'turned'>,
  { lng, lat }: { lng: number; lat: number },
): Heard {
  const [west, south, east, north] = bounds;
  const [x, y] = offset(bounds, lng, lat);
  const across = Math.cos((((south + north) / 2) * Math.PI) / 180) * METERS_PER_DEGREE;
  const meters = Math.hypot(
    (x * (east - west) * across) / 2,
    (y * (north - south) * METERS_PER_DEGREE) / 2,
  );
  const [right, up] = turned ? turnedOffset([x, y], turned) : [x, y];
  const edge = ramp(1.25, 1, Math.max(Math.abs(right), Math.abs(up)));
  return { meters, pan: clamp(right, -1, 1), seen: Math.max(edge, ramp(170, 90, meters)) };
}

/** How near something is that carries `reach` meters: 1 right here, 0 out of earshot. */
export const closeness = ({ meters, seen }: Heard, reach: number) =>
  seen * clamp(1 - meters / reach);

/** Whatever the visitor points at or has a hand in is heard as if it were at least this close. */
const AT_HAND = 0.65;
/** `closeness` for that: off to the side of the view it is still heard. */
export const atHand = ({ meters, seen }: Heard, reach: number) =>
  seen * clamp(1 - meters / reach, AT_HAND);

/** How loud something is by its closeness: half way out it is down to a quarter. */
export const fade = (near: number) => near ** 2;

type RenderClass = keyof Surroundings['cover'];

/** The share of the ground within earshot these classes cover, and on which side, -1 to 1. */
export function spread({ nearby }: Surroundings, classes: readonly RenderClass[]) {
  let share = 0;
  let pan = 0;
  for (const cls of classes) {
    const at = nearby[cls];
    if (!at) continue;
    share += at.share;
    pan += at.share * at.side;
  }
  return { share, pan: share && pan / share };
}
export const share = (s: Surroundings, classes: readonly RenderClass[]) => spread(s, classes).share;

/** 1 inside `from` to `to`, easing in and out over `ease` around it. */
export const around = (x: number, from: number, to: number, ease = 1) =>
  Math.min(ramp(from - ease, from, x), ramp(to + ease, to, x));

export const inHours = ({ from, to }: { from: number; to: number }, hour: number) =>
  from <= to ? hour >= from && hour < to : hour >= from || hour < to;

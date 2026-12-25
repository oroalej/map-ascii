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

const METERS_PER_DEGREE = 111_200;
type Place = { lng: number; lat: number };
export const metersBetween = (a: Place, b: Place) =>
  METERS_PER_DEGREE *
  Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180));

/** Thick fog swallows sound, which carries half as far: this much is added to how far off it is. */
const FOG = 1;
export const thicken = (meters: number, fog: number) => meters * (1 + FOG * fog);
/**
 * Buildings in between take this much off how near something sounds, half of it with so many meters
 * of them. From farther up it is heard over the roofs: from none of it at the first zoom to all.
 */
const WALLS = { most: 0.6, half: 8, zooms: [16, 18] } as const;

/** A place as the visitor hears it, who stands in the middle of the view. */
export type Heard = {
  meters: number;
  /** -1 (left) to 1 (right). */
  pan: number;
  /** 1 on the screen, fading to 0 past its edge, but not for what is still close by. */
  seen: number;
  /** What the fog makes of its distance, m. */
  heavy: number;
  /** How much of it comes round the buildings in between, 0-1; looked up once it matters. */
  through: () => number;
};
/** `aloft`: up in the air, where no building is in the way. */
export function hearFrom(
  s: Pick<Surroundings, 'bounds' | 'zoom' | 'fog' | 'wallsTo'>,
  { lng, lat }: Place,
  aloft = false,
): Heard {
  const { bounds } = s;
  const [west, south, east, north] = bounds;
  const [x, y] = offset(bounds, lng, lat);
  const across = Math.cos((((south + north) / 2) * Math.PI) / 180) * METERS_PER_DEGREE;
  const meters = Math.hypot(
    (x * (east - west) * across) / 2,
    (y * (north - south) * METERS_PER_DEGREE) / 2,
  );
  const edge = ramp(1.25, 1, Math.max(Math.abs(x), Math.abs(y)));
  let through = aloft ? 1 : undefined;
  return {
    meters,
    pan: clamp(x, -1, 1),
    seen: Math.max(edge, ramp(170, 90, meters)),
    heavy: thicken(meters, s.fog),
    through: () => (through ??= throughWalls(s, { lng, lat })),
  };
}
function throughWalls({ zoom, wallsTo }: Pick<Surroundings, 'zoom' | 'wallsTo'>, at: Place) {
  const low = ramp(...WALLS.zooms, zoom);
  const walls = low && wallsTo(at.lng, at.lat);
  return 1 - (WALLS.most * low * walls) / (walls + WALLS.half);
}

/**
 * How near something is that carries `reach` meters: 1 right here, 0 out of earshot. Fog and the
 * buildings in between make it sound farther off.
 */
export function closeness({ heavy, seen, through }: Heard, reach: number) {
  const near = seen * clamp(1 - heavy / reach);
  return near && near * through();
}

/** Whatever the visitor points at or has a hand in is heard as if it were at least this close. */
const AT_HAND = 0.65;
/** `closeness` for that: off to the side of the view it is still heard. */
export const atHand = ({ meters, seen }: Heard, reach: number) =>
  seen * clamp(1 - meters / reach, AT_HAND);

/** How loud something is by its closeness: half way out it is down to a quarter. */
export const fade = (near: number) => near ** 2;

type RenderClass = keyof Surroundings['cover'];

/** The share of the ground within earshot these classes cover, and on which side, -1 to 1. */
export function spread({ nearby }: Pick<Surroundings, 'nearby'>, classes: readonly RenderClass[]) {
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

/**
 * The small math that everything draws and moves with. Look here before writing a helper, and add
 * one here as soon as a second file needs it. Nothing in it knows about the map.
 */
export type Point = { x: number; y: number };

export const clamp = (value: number, least = 0, most = 1) => Math.min(most, Math.max(least, value));

/** What lies `share` of the way from one number to another. */
export const lerp = (from: number, to: number, share: number) => from + (to - from) * share;

/** The same in a range, as most settings give them. */
export const between = ([from, to]: readonly [number, number], share: number) =>
  from + (to - from) * share;

/** 0 to 1 with a soft start and a soft end, from a share that may be out of that. */
export const smooth = (share: number) => {
  const k = clamp(share);
  return k * k * (3 - 2 * k);
};

/** How far a value is on the way from one to another, with a soft start and a soft end. */
export const smoothstep = (from: number, to: number, value: number) =>
  smooth((value - from) / (to - from));

/** The rest of a division, never below 0. */
export const mod = (value: number, by: number) => ((value % by) + by) % by;

/** How far apart two places are. */
export const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** The same for places that are pairs. */
export const apart = (a: readonly [number, number], b: readonly [number, number]) =>
  Math.hypot(a[0] - b[0], a[1] - b[1]);

/** The shortest turn from one heading to another, radians. */
export const turnFrom = (from: number, to: number) =>
  Math.atan2(Math.sin(to - from), Math.cos(to - from));

/**
 * What goes to its target little by little, most of the way in so many `seconds`: told where to and the
 * time, it says how far it is. It starts there, and may be asked again for the same moment.
 */
export function easing(seconds: number): (target: number, time: number) => number {
  let at: number | undefined;
  let last = -Infinity;
  return (target, time) => {
    const passed = Math.max(0, time - last);
    last = Math.max(last, time);
    at = at === undefined ? target : target + (at - target) * Math.exp(-passed / seconds);
    if (Math.abs(at - target) < 0.005) at = target;
    return at;
  };
}

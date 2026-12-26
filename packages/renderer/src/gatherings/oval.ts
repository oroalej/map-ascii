/**
 * The oval of a sports complex in meters of its own (DATA.md `gatherings`): `x` across it and `y`
 * along its straights, from its middle. The ground (ground.ts) and whoever runs on it (festive/meet)
 * both go by it.
 */
import type { RuntimeVenue, VenueTrack } from '@atlas/shared';

export type Local = readonly [x: number, y: number];

/** From meters of the venue to meters on the stage and back: turned by its bearing, round a place. */
export type Frame = {
  /** Where on the stage a place of the venue is. */
  out(x: number, y: number): [number, number];
  /** Which place of the venue is there. */
  back(x: number, y: number): [number, number];
  /** An angle of the venue on the stage: radians clockwise from facing right. */
  readonly turn: number;
};
export function frameAt([cx, cy]: readonly [number, number], bearing: number): Frame {
  const turn = (bearing * Math.PI) / 180;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  return {
    out: (x, y) => [cx + x * cos - y * sin, cy + x * sin + y * cos],
    back: (px, py) => {
      const [x, y] = [px - cx, py - cy];
      return [x * cos + y * sin, y * cos - x * sin];
    },
    turn,
  };
}

/** Half its straights, and how far its outer edge is from the line between the ends of those, m. */
export type Oval = { half: number; radius: number; ring: number; lanes: number; lane: number };
export const ovalOf = ({ length_m, width_m, lanes, lane_m }: VenueTrack): Oval => ({
  half: Math.max(0, length_m - width_m) / 2,
  radius: width_m / 2,
  ring: lanes * lane_m,
  lanes,
  lane: lane_m,
});

/** How far a place is from the line in the middle of the oval, m: its lanes all keep the same distance to it. */
export function outOf({ half }: Oval, x: number, y: number) {
  const past = Math.max(0, Math.abs(y) - half);
  return past ? Math.hypot(x, past) : Math.abs(x);
}

/** How far out the middle of a lane is, m; the first is the innermost, and they can be fractions. */
export const laneOut = ({ radius, ring, lane }: Oval, n: number) =>
  radius - ring + (n + 0.5) * lane;
/** Once round in a lane, m. */
export const lapOf = (oval: Oval, out: number) => 4 * oval.half + 2 * Math.PI * out;

/**
 * Where somebody is `gone` m after the finish line, which is at the end of the straight at
 * negative x, and which way they face. They run counterclockwise, as everywhere.
 */
export function onTrack(
  oval: Oval,
  out: number,
  gone: number,
): { x: number; y: number; angle: number } {
  const { half } = oval;
  const bend = Math.PI * out;
  const lap = 4 * half + 2 * bend;
  let left = ((gone % lap) + lap) % lap;
  if (left < bend) {
    const a = left / out;
    return { x: -out * Math.cos(a), y: half + out * Math.sin(a), angle: Math.PI / 2 - a };
  }
  left -= bend;
  if (left < 2 * half) return { x: out, y: half - left, angle: -Math.PI / 2 };
  left -= 2 * half;
  if (left < bend) {
    const a = left / out;
    return { x: out * Math.cos(a), y: -half - out * Math.sin(a), angle: -Math.PI / 2 - a };
  }
  left -= bend;
  return { x: -out, y: -half + left, angle: Math.PI / 2 };
}

/** The same on an oval whose stand is on that side (`standSide`): turned round if it is at positive x. */
export function runs(oval: Oval, side: 1 | -1, out: number, gone: number) {
  const at = onTrack(oval, out, gone);
  if (side > 0) Object.assign(at, { x: -at.x, y: -at.y, angle: at.angle + Math.PI });
  return at;
}

/** On which side of the track its stand is: 1 at positive x, and without one. The finish line is where people sit. */
export const standSide = (venue: RuntimeVenue): 1 | -1 => {
  if (!venue.stand) return 1;
  const [lng, lat] = venue.track.center;
  const frame = frameAt([0, 0], venue.track.bearing);
  const east = (venue.stand.center[0] - lng) * Math.cos((lat * Math.PI) / 180);
  return frame.back(east, lat - venue.stand.center[1])[0] > 0 ? 1 : -1;
};

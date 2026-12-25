/**
 * A burning roof cut up into characters: where each of them is, when the fire gets there, and which
 * of its beams lies under it. Its flames (fire/flames.ts) and what they leave (fire/ashes.ts) go by it.
 */
import { sample } from '../life/exhaust';
import type { Meters } from '../life/sky';
import { noise } from '../scenes/noise';
import type { Blaze } from './blaze';

export const ROOF = {
  /** How far flames lick out over the walls, m. */
  over: 1.5,
  /** From afar the flames are drawn larger than the house: so many characters wide and high at least. */
  least: [5.4, 3.2],
  /** How far apart its rafters are, m, or so many characters at least. */
  rafters: [1.5, 3],
  /** How much sooner a hard wind takes the fire to its far side, as a share of the way. */
  fans: 0.5,
} as const;

/** A character of it. */
export type Spot = {
  col: number;
  row: number;
  /** Where that is, m east and south of the middle of the house, as large as it is drawn. */
  x: number;
  y: number;
  /** How far that is from where the fire began, m. */
  off: number;
  /** How far inside its walls, m; below 0 it is beside them. */
  inside: number;
  /** How much of the roof is gone when the fire gets there, 0-1: a far corner comes last. */
  turn: number;
  /** The beam across it there, if any: the way it runs; and whether a wall stands there. */
  beam: string;
  wall: boolean;
  /** Left to chance, 0-1, and always the same there. */
  dice: number;
};
type Laid = { wide: number; tall: number; spots: Spot[] };
const kept = new WeakMap<Blaze, Laid[]>();

/** All of them, with what flames can reach beside it: as large as it is, or `grown` to be seen from afar. They only change with the zoom. */
export function spotsOf(blaze: Blaze, wide: number, tall: number, grown = false) {
  let laid = kept.get(blaze);
  if (!laid) kept.set(blaze, (laid = []));
  const known = laid[+grown];
  if (known?.wide === wide && known.tall === tall) return known.spots;
  const spots = lay(blaze, wide, tall, grown);
  laid[+grown] = { wide, tall, spots };
  return spots;
}

/** How many times larger than it is it is drawn, across and down. */
export function growthOf({ house: { ring } }: Blaze, wide: number, tall: number): Meters {
  const [across, down] = spanOf(ring);
  return [
    Math.max(1, (ROOF.least[0] * wide) / 2 / across),
    Math.max(1, (ROOF.least[1] * tall) / 2 / down),
  ];
}
/** How far it reaches from its middle, m, across and down. */
const spanOf = (ring: readonly Meters[]) =>
  [0, 1].map((axis) => Math.max(...ring.map((at) => Math.abs(at[axis]!)))) as [number, number];

function lay(blaze: Blaze, wide: number, tall: number, grown: boolean): Spot[] {
  const { seed, seat, house, fanned = [0, 0] } = blaze;
  const { ring } = house;
  const [gx, gy] = grown ? growthOf(blaze, wide, tall) : [1, 1];
  const [w, h] = [wide / gx, tall / gy];
  const span = spanOf(ring);
  const cols = Math.ceil((span[0] + ROOF.over) / w);
  const rows = Math.ceil((span[1] + ROOF.over) / h);
  /** How far the fire has to go to a place: the wind takes it one way, and it has to eat against it the other. */
  const goes = (x: number, y: number) =>
    Math.hypot(x - seat[0], y - seat[1]) -
    ROOF.fans * ((x - seat[0]) * fanned[0] + (y - seat[1]) * fanned[1]);
  const far = Math.max(...ring.map(([x, y]) => goes(x, y)));
  const beamAt = beams(ring, seed, w, h);
  const spots: Spot[] = [];
  for (let row = -rows; row <= rows; row++)
    for (let col = -cols; col <= cols; col++) {
      const [x, y] = [col * w, row * h];
      const inside = depthIn(ring, x, y);
      if (inside < -ROOF.over) continue;
      const off = Math.hypot(x - seat[0], y - seat[1]);
      const away = Math.max(0, goes(x, y)) / far;
      // It eats its way in fits and starts.
      const ragged = 0.6 * (noise(x * 0.6 + 40, y * 0.6 + 40, seed & 63) - 0.5) * Math.min(1, 2 * away); // prettier-ignore
      const turn = Math.min(1, Math.max(0, away ** 1.4 + ragged * (1.15 - away)));
      const dice = sample(seed, (row + 512) * 1024 + col + 512, 31);
      const wall = inside >= 0 && inside < 0.45 * Math.hypot(w, h);
      spots.push({ col, row, x, y, off, inside, turn, beam: beamAt(x, y), wall, dice });
    }
  return spots;
}

/** The character that leans the way (`dx`, `dy`) runs, m east and south. */
export function leanOf(dx: number, dy: number) {
  const long = Math.hypot(dx, dy);
  if (Math.abs(dy) < 0.4 * long) return '-';
  if (Math.abs(dx) < 0.3 * long) return '|';
  return dx * dy < 0 ? '/' : '\\';
}

/** Its ridge beam along its longest wall, and the rafters across that; some of them have come down. */
function beams(ring: readonly Meters[], seed: number, w: number, h: number) {
  let [ax, ay, long] = [1, 0, 0];
  ring.forEach(([x, y], i) => {
    const [bx, by] = ring[(i + 1) % ring.length]!;
    const [ex, ey] = [bx - x, by - y];
    const length = Math.hypot(ex, ey);
    if (length > long) [ax, ay, long] = [ex / length, ey / length, length];
  });
  const apart = Math.max(ROOF.rafters[0], ROOF.rafters[1] * (Math.abs(ax) * w + Math.abs(ay) * h));
  /** How a line that runs `dx`, `dy` looks in a character it passes `off` m beside the middle of, if it goes through it. */
  const line = (off: number, dx: number, dy: number) => {
    const steep = Math.abs(dy) / h > Math.abs(dx) / w;
    if (Math.abs(off) > (steep ? w * Math.abs(dy) : h * Math.abs(dx)) / 2) return '';
    return leanOf(dx, dy).replace('-', '=');
  };
  return (x: number, y: number) => {
    const [along, across] = [x * ax + y * ay, y * ax - x * ay];
    const n = Math.round(along / apart);
    const own = sample(seed, 2 * n + 200 + (across > 0 ? 1 : 0), 37);
    const rafter = own > 0.15 && line(along - n * apart, -ay, ax);
    return rafter || line(across, ax, ay);
  };
}

/** How far a place is from the walls round it, m, below 0 outside. */
function depthIn(ring: readonly Meters[], x: number, y: number) {
  let [near, within] = [Infinity, false];
  ring.forEach(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length]!;
    const [ex, ey] = [bx - ax, by - ay];
    const along = Math.min(1, Math.max(0, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey)));
    near = Math.min(near, Math.hypot(x - ax - along * ex, y - ay - along * ey));
    if (ay > y !== by > y && x < ax + (ex * (y - ay)) / ey) within = !within;
  });
  return within ? near : -near;
}

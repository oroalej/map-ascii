/**
 * Which roof a storm can take a sheet of, and where that may come down (storm/roofs.ts), from the ground
 * that was read back (storm/below.ts).
 */
import type { Meters } from '../life/sky';
import type { Lie } from './below';
import { patchSize, type Size } from './sheet';

export const PLACES = {
  /** How much of the view at each edge is left out, for the house and for where the sheet comes down. */
  edges: [0.24, 0.1],
  /** How far apart the places on a roof are that are tried, m, and at most how many in a view. */
  apart: 1.3,
  most: 8000,
  /** How high the house may be, m, and how wide its roof up to the eave somebody climbs up at. */
  high: [2, 8],
  widest: 14,
  /** How far the sheet flies, m; how far to either side of the wind, radians; and best of all. */
  far: [15, 35],
  aside: [0, 0.15, -0.15, 0.3, -0.3, 0.45, -0.45],
  best: 24,
  /** How much room it needs where it comes down, m; and how much worse the street is, and a roof. */
  room: 2,
  street: 1,
  roof: 3,
} as const;

export type House = {
  /** The middle of what tears off, m from the sky's anchor. */
  at: Meters;
  /** To which side the eave is nearer, left or right, and how far off, m. */
  way: -1 | 1;
  edge: number;
  /** How high the house is, m. */
  height: number;
};
type Eave = Pick<House, 'way' | 'edge'>;
/** Which way it flies, how far, m, and whether it ends up on a roof. */
export type Landing = { dir: Meters; distance: number; onRoof: boolean };

/** `share` of a view that goes so far each way from its middle left out at each edge. */
const inner = ([x, y]: Meters, share: number): Meters => [x * (1 - 2 * share), y * (1 - 2 * share)];

/**
 * The houses that could lose a sheet: small ones under iron, with room for the hole on one of their
 * slopes. `slabs` are the paints that are bare concrete, a bit each (drawings/roofs.ts).
 */
export function housesIn({ patch, at, reach }: Lie, size: Size, slabs: number): House[] {
  const { cols, rows } = patchSize(size);
  const [w, h] = [(cols / 2) * size[0], (rows / 2) * size[1]];
  const houses: House[] = [];
  const [right, down] = inner(reach, PLACES.edges[0]);
  const apart = Math.max(PLACES.apart, Math.sqrt((4 * right * down) / PLACES.most));
  for (let y = -down; y <= down; y += apart)
    for (let x = -right; x <= right; x += apart) {
      const slope = patch.slopeAt?.(x, y);
      if (!slope || (slabs >> slope.paint) & 1) continue;
      const house = patch.featureAt(x, y);
      // Nobody's in particular: not one that the map has a name or a story for, nor a wing of such a one.
      if (house?.class !== 'building' || house.parentId) continue;
      if (house.name || house.landmarkId || house.notable) continue;
      const { height = 0, id } = house;
      if (height < PLACES.high[0] || height > PLACES.high[1]) continue;
      const own = (dx: number, dy: number) => patch.featureAt(x + dx, y + dy)?.id === id;
      const whole = [-1, 0, 1].every((sx) =>
        [-1, 0, 1].every(
          (sy) =>
            own(sx * w, sy * h) &&
            (patch.slopeAt!(x + sx * w, y + sy * h)?.across ?? 0) * slope.across > 0,
        ),
      );
      if (!whole) continue;
      const [left, other] = ([-1, 1] as const).map((way) => {
        let edge = w;
        while (edge < PLACES.widest && own(way * (edge + 0.4), 0)) edge += 0.4;
        return { way, edge };
      }) as [Eave, Eave];
      const { way, edge } = left.edge <= other.edge ? left : other;
      // Up from the ground, not off the neighbors' roof.
      if (patch.kindAt(x + way * (edge + 1), y) === 'building') continue;
      houses.push({ at: [at[0] + x, at[1] + y], way, edge, height });
    }
  return houses;
}

const ROUND = Array.from({ length: 8 }, (_, i) => {
  const turn = (i * Math.PI) / 4;
  return [PLACES.room * Math.cos(turn), PLACES.room * Math.sin(turn)] as const;
});

/**
 * Where a sheet `from` there may come down in a wind that blows along `dir`: on open ground with some
 * room, beside the carriageway rather than on it, or if there is none, flat on somebody else's low roof.
 * `taken` says where on the ground somebody or water is.
 */
export function landingFor(
  { patch, at: middle, reach }: Lie,
  from: Meters,
  dir: Meters,
  taken: (at: Meters) => boolean,
): Landing | undefined {
  let best: (Landing & { cost: number }) | undefined;
  const [right, down] = inner(reach, PLACES.edges[1]);
  const own = patch.featureAt(from[0] - middle[0], from[1] - middle[1])?.id;
  const open = (x: number, y: number) => {
    const kind = patch.kindAt(x, y);
    return (!kind || kind === 'grass') && !!patch.classAt(x, y);
  };
  const roofed = (x: number, y: number) => {
    const house = patch.kindAt(x, y) === 'building' ? patch.featureAt(x, y) : undefined;
    return !!house && house.id !== own && (house.height ?? 0) <= PLACES.high[1];
  };
  for (const aside of PLACES.aside) {
    const [cos, sin] = [Math.cos(aside), Math.sin(aside)];
    const way: Meters = [dir[0] * cos - dir[1] * sin, dir[0] * sin + dir[1] * cos];
    for (let distance: number = PLACES.far[0]; distance <= PLACES.far[1]; distance += 1.5) {
      const at: Meters = [from[0] + way[0] * distance, from[1] + way[1] * distance];
      const [x, y] = [at[0] - middle[0], at[1] - middle[1]];
      if (Math.abs(x) > right || Math.abs(y) > down) break;
      const onRoof = roofed(x, y);
      const fits = onRoof ? roofed : open;
      if (!fits(x, y) || !ROUND.every(([dx, dy]) => fits(x + dx, y + dy))) continue;
      if (!onRoof && taken(at)) continue;
      const street = patch.classAt(x, y)?.startsWith('road');
      const worse = onRoof ? PLACES.roof : street ? PLACES.street : 0;
      const cost = worse + Math.abs(aside) + Math.abs(distance - PLACES.best) / PLACES.best;
      if (!best || cost < best.cost) best = { dir: way, distance, onRoof, cost };
    }
  }
  return best && { dir: best.dir, distance: best.distance, onRoof: best.onRoof };
}

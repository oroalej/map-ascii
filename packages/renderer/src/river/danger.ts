/**
 * Who is too close to water in flood (SPEC.md §4 "Storms"): on the bank of a creek that has risen, or
 * of a river that runs wild. They back away, and one of them warns the others (life/bystander.ts).
 */
import { METERS_PER_DEGREE } from '@atlas/shared';
import type { LngLatBounds } from '../life/procession';
import type { VisibleAgent } from '../life/simulate';
import { inside } from '../wildlife/plane';
import type { LngLat } from '../wildlife/scene';
import type { Creeks } from './creeks';
import { WAYS, type Step, type Way } from './ways';

export const DANGER = {
  /** It is looked for this often, s. */
  every: 1.5,
  /** From how wild a river on they mind it, 0-1, and how far from its bank, m. */
  wild: 0.3,
  near: 9,
  /** Whoever stands farther in than this is on a bridge, well above it, or in a boat, m. */
  over: 3,
  /** From how much ground a character covers down the screen, m, nobody is to be seen who would. */
  far: 5,
} as const;

type Scene = {
  agents: readonly VisibleAgent[];
  bounds: LngLatBounds;
  creeks: Pick<Creeks, 'beside'>;
  ways: readonly Way[];
  wild: number;
};

/**
 * The water by somebody's feet: the next one's with each `turn`, so that it isn't always the same. It
 * is given as a place right beside that one, toward the water, or somebody on the bridge would be nearer.
 */
export function dangerAt({ agents, bounds, creeks, ways, wild }: Scene, turn: number) {
  const banks =
    wild > DANGER.wild
      ? ways.flatMap(({ steps }) => steps.filter(({ at }) => inside(bounds, at, WAYS.far)))
      : [];
  for (let i = 0; i < agents.length; i++) {
    const { kind, vehicle, aboard, lng, lat } = agents[(turn * 17 + i) % agents.length]!;
    const place = [lng, lat] as const;
    if (kind !== 'person' || vehicle || aboard || !inside(bounds, place)) continue;
    const water = creeks.beside(place)?.at ?? bankBy(banks, place);
    if (water) return toward(place, water);
  }
  return undefined;
}

/** One meter from a place to another. */
function toward([lng, lat]: LngLat, to: LngLat): LngLat {
  const [x, y] = [to[0] - lng, to[1] - lat];
  const far = METERS_PER_DEGREE * Math.hypot(x * Math.cos((lat * Math.PI) / 180), y);
  const t = 1 / Math.max(1, far);
  return [lng + x * t, lat + y * t];
}

/** The middle of the river by whose bank a place is, if it is by any. */
function bankBy(banks: readonly Step[], [lng, lat]: LngLat): LngLat | undefined {
  const wide = METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180);
  for (const { at, east, south, left, right } of banks) {
    const [x, y] = [(lng - at[0]) * wide, (at[1] - lat) * METERS_PER_DEGREE];
    if (Math.abs(x * east + y * south) > 5) continue;
    const off = y * east - x * south;
    const ashore = off > 0 ? off - right : -off - left;
    if (ashore > -DANGER.over && ashore < DANGER.near) return at;
  }
  return undefined;
}

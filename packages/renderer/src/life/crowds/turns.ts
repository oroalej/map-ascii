/**
 * When those on foot set off over a street: all who wait there at once, so that they cross as one group
 * and leave the rest of the time to whoever drives. One after another all the while, they would keep
 * everybody who wants to turn there from ever going.
 */
import type { CrossingController } from '@atlas/shared';
import { dist, type Point } from '../../math';

import { hashString } from '../random';
import { walkState, type SignalOffsets } from '../signals';
import type { Plan, StreetTile } from './streets';
import type { Crossing } from './trails';

export const TURNS = {
  /** They set off no later than so many s after the light turned. Whoever comes later waits. */
  opens: 4,
  /** Without a light they do so every so many s. */
  every: 14,
  /** A light no farther than this from where they cross is theirs, m. */
  near: 9,
} as const;

export type Lights = { clock: number; offsets?: SignalOffsets | undefined };

/** Whether the light has only just turned for those on foot. */
export function justTurned(
  { seed, midBlock, walk }: CrossingController,
  { clock, offsets }: Lights,
): boolean {
  const at = (when: number) => walkState(seed, when, midBlock, walk, offsets);
  return at(clock) === 'walk' && at(clock - TURNS.opens) !== 'walk';
}

/** The lights by the crossings of the ways that crowds take, each looked for once. */
export class Turns {
  private readonly known = new WeakMap<Crossing, CrossingController | 'none'>();

  constructor(private readonly tiles: () => Iterable<StreetTile>) {}

  private lightBy(crossing: Crossing, at: Point, plan: Plan) {
    let light = this.known.get(crossing);
    if (light) return light;
    let least: number = TURNS.near;
    light = 'none';
    for (const { tile, geo } of this.tiles())
      for (const { anchor, controller } of geo.controlledCrossings ?? []) {
        const far = dist(plan.from(tile, anchor), at);
        if (far < least) [least, light] = [far, controller];
      }
    this.known.set(crossing, light);
    return light;
  }

  /** Whether those who wait at a crossing, whose middle is `at`, may set off now. */
  lets(crossing: Crossing, at: Point, plan: Plan, lights: Lights): boolean {
    const light = this.lightBy(crossing, at, plan);
    if (light !== 'none') {
      const { seed, midBlock, walk } = light;
      if (walkState(seed, lights.clock, midBlock, walk, lights.offsets) !== 'dark')
        return justTurned(light, lights);
    }
    // From both sides of a street at the same time, and at another one a little later.
    const later = hashString(`${Math.round(at.x / 12)}/${Math.round(at.y / 12)}`) % TURNS.every;
    return (lights.clock + later) % TURNS.every < TURNS.opens;
  }
}

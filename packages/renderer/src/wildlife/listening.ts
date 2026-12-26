/**
 * What bangs near the view (SPEC.md §4 "Noise"): thunder as it gets here, shells and rockets that burst,
 * and the horns of trains and of heavy vehicles. Each is told once, to whoever is startled by it.
 */
import type { TrainHorn } from '../life/train-horns';
import type { VisibleAgent } from '../life/simulate';
import { LIGHTNING, type Strike } from '../life/lightning';
import type { Noise } from '../life/noise';
import type { LngLatBounds } from '../life/procession';
import { METERS_PER_DEGREE } from '@atlas/shared';
import { placed } from './plane';
import type { LngLat } from './scene';

/** How far each still frightens somebody, m, and how much, 0-1. */
export const NOISES = {
  thunder: { reach: 1500, loud: 1 },
  /** A shell high over the roofs, and a rocket in the street. */
  shell: { reach: 200, loud: 0.9 },
  rocket: { reach: 60, loud: 0.8 },
  train: { reach: 130, loud: 0.95 },
  heavy: { reach: 42, loud: 0.75 },
} as const;
const HEAVY = new Set<VisibleAgent['vehicle']>([
  'bus',
  'truck',
  'firetruck',
  'garbagetruck',
  'dumptruck',
  'grader',
  'container',
]);

export type Sounding = {
  bounds: LngLatBounds;
  /** The strike whose thunder can be heard now, if any (`rollingIn`). */
  strike?: Strike | undefined;
  /** What bursts, each with a number of its own for as long as it is told of. */
  shells: readonly { id: number; at: LngLat }[];
  rockets: readonly { id: number; at: LngLat }[];
  trains: readonly TrainHorn[];
  agents: readonly VisibleAgent[];
};

/** Which of those that are told of again and again are new. */
class Fresh {
  private known = new Set<number | string>();
  private now = new Set<number | string>();
  isNew(id: number | string): boolean {
    const first = !this.known.has(id) && !this.now.has(id);
    this.now.add(id);
    return first;
  }
  /** The end of a frame: whoever is told of no more is forgotten. */
  turn() {
    [this.known, this.now] = [this.now, this.known];
    this.now.clear();
  }
}
const SILENCE: readonly Noise[] = [];

export class Listening {
  private struck: number | undefined;
  private readonly fresh = new Fresh();

  /** What has just begun to be heard; the same empty list when nothing has. */
  hear({ bounds, strike, shells, rockets, trains, agents }: Sounding): readonly Noise[] {
    let found: Noise[] | undefined;
    const tell = (kind: Noise['kind'], [lng, lat]: LngLat, of: keyof typeof NOISES, passed = 0) =>
      (found ??= []).push({ kind, lng, lat, ...NOISES[of], passed });
    if (strike && strike.id !== this.struck) {
      const [west, south, east, north] = bounds;
      const middle: LngLat = [(west + east) / 2, (south + north) / 2];
      const far = LIGHTNING.nearest + (LIGHTNING.farthest - LIGHTNING.nearest) * strike.far;
      // Its side is known, and whether it struck to the north or the south makes no difference.
      const down = Math.sqrt(1 - strike.side ** 2) * (strike.id % 2 ? 1 : -1);
      const half = (Math.max(north - south, (east - west) / 1.03) * METERS_PER_DEGREE) / 2;
      const at = strike.at ?? placed(middle, [far * strike.side, far * down]);
      tell('thunder', at, 'thunder', Math.max(0, far - half));
    }
    this.struck = strike?.id ?? this.struck;
    for (const { id, at } of shells) if (this.fresh.isNew(`s${id}`)) tell('burst', at, 'shell');
    for (const { id, at } of rockets) if (this.fresh.isNew(`r${id}`)) tell('burst', at, 'rocket');
    for (const { id, lng, lat } of trains)
      if (this.fresh.isNew(`t${id}`)) tell('horn', [lng, lat], 'train');
    for (const { emoji, vehicle, lng, lat } of agents)
      if (emoji?.mood === 'honk' && HEAVY.has(vehicle) && this.fresh.isNew(`h${emoji.id}`))
        tell('horn', [lng, lat], 'heavy');
    this.fresh.turn();
    return found ?? SILENCE;
  }
}

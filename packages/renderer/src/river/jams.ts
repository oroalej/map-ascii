/**
 * Water hyacinths that pile up against the posts of the bridges (SPEC.md §4 "Water"). What drifts down the
 * river stays there, first at each post and then from bank to bank, until the water is gone under it. Then
 * a crew comes by boat and clears it away from one bank to the other (wildlife/clearers.ts), the river is
 * open for a while, and it begins anew. A month in which little comes down has low piles, or none.
 *
 * It did so in Cotabato: 200 tons on the columns of one bridge, 2014
 * (https://philstar.com/nation/2014/11/04/1387979/200-tons-water-hyacinths-removed-bridge).
 */
import { localMetricProjection, METERS_PER_DEGREE } from '@atlas/shared';
import { sample } from '../life/random';
import type { LngLat } from '../wildlife/scene';
import type { Bridge } from './ways';

export const JAMS = {
  /** The share of the bridges with one, over water at least so wide, m. */
  share: 0.7,
  least: 12,
  /** From nothing until all is covered; how long that stays; the crew's work; and until it begins anew, s. */
  grows: 260,
  stays: 50,
  clears: 80,
  open: 45,
  /** Less than this in a month is nothing, and only from here on it covers the river, and a crew comes. */
  from: 0.15,
  full: 0.75,
  /** How far up the river it reaches from the bridge at the most, m. */
  long: 19,
  /** How soon it follows another month, 1 / s. */
  turns: 0.6,
} as const;
const TAG = 823;

export type Jam = {
  bridge: Bridge;
  /** How high it is, 0-1; and how much of it the crew has cleared, 0-1: more than 0 only while they do. */
  up: number;
  cleared: number;
};
type Kept = Jam & { waits: number };

export class Jams {
  private readonly kept = new Map<number, Kept>();
  private bridges: readonly Bridge[] = [];
  /** Those there are something of. */
  all: readonly Jam[] = [];

  /**
   * `passed` s later. `most` is how high they get in this month, 0-1. The crew only comes while it `works`:
   * by day, with the river calm.
   */
  update(bridges: readonly Bridge[], passed: number, most: number, works: boolean) {
    if (most < JAMS.from) {
      this.kept.clear();
      this.all = [];
      return;
    }
    const changed = bridges !== this.bridges;
    this.bridges = bridges;
    if (this.kept.size > 64) this.kept.clear();
    const all: Jam[] = [];
    for (const bridge of bridges) {
      const { seed, from, to } = bridge;
      if (sample(seed, 0, TAG) >= JAMS.share || to - from < JAMS.least) continue;
      let jam = this.kept.get(seed);
      if (!jam) this.kept.set(seed, (jam = begun(bridge, most)));
      else if (changed) jam.bridge = bridge;
      step(jam, passed, most, works);
      if (jam.up > 0) all.push(jam);
    }
    this.all = all;
  }
}

/** Whoever comes finds it at any height, but never with the crew halfway. */
function begun(bridge: Bridge, most: number): Kept {
  const up = Math.min(most, 0.25 + 0.95 * sample(bridge.seed, 1, TAG));
  return { bridge, up, cleared: 0, waits: JAMS.stays * sample(bridge.seed, 2, TAG) };
}

function step(jam: Kept, passed: number, most: number, works: boolean) {
  if (jam.cleared > 0) {
    // They finish what they have begun, unless the river sends them home.
    if (works) jam.cleared += passed / JAMS.clears;
    if (jam.cleared < 1) return;
    [jam.up, jam.cleared, jam.waits] = [0, 0, JAMS.open];
    return;
  }
  if (jam.up > most) jam.up = Math.max(most, jam.up - JAMS.turns * passed);
  else if (jam.up === 0 && jam.waits > 0) jam.waits -= passed;
  else if (jam.up < most) {
    jam.up = Math.min(most, jam.up + passed / JAMS.grows);
    if (jam.up === most) jam.waits = JAMS.stays;
  } else if (most >= JAMS.full && works) {
    jam.waits -= passed;
    if (jam.waits <= 0) jam.cleared = 1e-3;
  }
}

/**
 * Where a place is as a pile has it (mats.ts `mat_`): how far up the river from the middle of the bridge,
 * and how far from the left bank as the river flows, m; and how wide that is there.
 */
export function atBridge({ at, east, south, along, from, to }: Bridge, place: LngLat) {
  const [x, y] = localMetricProjection([...at]).to([...place]);
  // Along the bridge from the left bank to the right one: how much of that is across the river.
  const right = along[0] * -south - along[1] * east;
  const across = Math.abs(right);
  const off = x * -south - y * east;
  return {
    up: y * south - x * east,
    left: off + (right < 0 ? to : -from) * across,
    wide: (to - from) * across,
  };
}
/** Whether hyacinths lie there at a bridge. */
export const piledAt = (jams: readonly Jam[], place: LngLat): boolean =>
  jams.some(({ bridge, up: high, cleared }) => {
    if (high < 0.1 || Math.abs(place[1] - bridge.at[1]) * METERS_PER_DEGREE > 80) return false;
    const { up, left, wide } = atBridge(bridge, place);
    // Under the bridge itself nobody sees them; and what the crew has opened is open.
    if (up < 0 || left < 0 || left > wide || (cleared && left < cleared * wide)) return false;
    return up < bridge.deck + deepOf(high);
  });
/** How far up the river one reaches in the middle between two posts, m, about: farther before each. */
export const deepOf = (up: number) => Math.max(1.5, (JAMS.long * 0.8 * (up - 0.55)) / 0.45);

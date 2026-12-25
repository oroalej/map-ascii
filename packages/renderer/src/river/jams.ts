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
  /** How soon it follows another month or is torn away by a flood, 1 / s; and what counts as another month. */
  turns: 0.16,
  turned: 0.03,
} as const;
const TAG = 823;

export type Jam = {
  bridge: Bridge;
  /** How high it is, 0-1; and how much of it the crew has cleared, 0-1: more than 0 only while they do. */
  up: number;
  cleared: number;
  /** Whether a crew keeps its boats there: in the months that have the river covered. */
  crewed: boolean;
};
/** `goal`: how high it is to be soon, in a month that has just been picked. */
type Kept = Jam & { waits: number; goal: number };
/** What the river lets them do: how much of a pile it leaves, 0-1, and whether anybody works on it. */
type Water = { leaves: number; works: boolean };

export class Jams {
  private readonly kept = new Map<number, Kept>();
  private bridges: readonly Bridge[] = [];
  private most = 0;
  private lies = 0;
  /** Those there are something of, or a crew. */
  all: readonly Jam[] = [];

  /**
   * `passed` s later. `most` is how high they get in this month, 0-1. The crew only comes by day, with the
   * river calm; a wild one tears all of it away, and so does an event that needs the water. While nothing
   * moves (`still`) they are at once as they would be.
   */
  update(
    bridges: readonly Bridge[],
    passed: number,
    most: number,
    { leaves, works }: Water,
    still = false,
  ) {
    const lies = most * leaves;
    const picked = still ? lies !== this.lies : most - this.most > JAMS.turned * passed;
    [this.most, this.lies] = [most, lies];
    if (still && picked) this.kept.clear();
    if (most < JAMS.from && !this.all.length) {
      this.kept.clear();
      return;
    }
    if (bridges !== this.bridges) {
      this.bridges = bridges;
      if (this.kept.size > 64) {
        const here = new Set(bridges.map(({ seed }) => seed));
        for (const seed of this.kept.keys()) if (!here.has(seed)) this.kept.delete(seed);
      }
    }
    const crewed = most >= JAMS.full;
    const all: Jam[] = [];
    for (const bridge of bridges) {
      const { seed, from, to } = bridge;
      if (sample(seed, 0, TAG) >= JAMS.share || to - from < JAMS.least) continue;
      let jam = this.kept.get(seed);
      if (!jam) this.kept.set(seed, (jam = begun(bridge, lies)));
      else if (picked && jam.cleared === 0) jam.goal = begun(bridge, lies).up;
      jam.bridge = bridge;
      jam.crewed = crewed;
      step(jam, passed, lies, works);
      if (jam.up > 0 || crewed) all.push(jam);
    }
    this.all = all;
  }
}

/** Whoever comes finds it at any height, but never with the crew halfway. */
function begun(bridge: Bridge, most: number): Kept {
  const up = most < JAMS.from ? 0 : Math.min(most, 0.25 + 0.95 * sample(bridge.seed, 1, TAG));
  const waits = JAMS.stays * sample(bridge.seed, 2, TAG);
  return { bridge, up, cleared: 0, crewed: false, waits, goal: 0 };
}

function step(jam: Kept, passed: number, most: number, works: boolean) {
  // Whatever a flood or a lean month has no place for goes, also what they are at work on.
  if (jam.up > most && (jam.cleared === 0 || most < JAMS.from)) {
    jam.up = Math.max(most < JAMS.from ? 0 : most, jam.up - JAMS.turns * passed);
    if (jam.up === 0) [jam.cleared, jam.waits] = [0, 0];
    jam.goal = 0;
    return;
  }
  if (jam.cleared > 0) {
    // They finish what they have begun, unless the river sends them home.
    if (works) jam.cleared += passed / JAMS.clears;
    if (jam.cleared >= 1) [jam.up, jam.cleared, jam.waits] = [0, 0, JAMS.open];
    return;
  }
  if (most < JAMS.from) return;
  if (jam.goal > jam.up) jam.up = Math.min(jam.goal, jam.up + JAMS.turns * passed);
  else if (jam.up === 0 && jam.waits > 0) jam.waits -= passed;
  else if (jam.up < most) {
    jam.up = Math.min(most, jam.up + passed / JAMS.grows);
    if (jam.up === most) jam.waits = JAMS.stays;
  } else if (jam.crewed && most >= JAMS.full && works) {
    jam.waits -= passed;
    if (jam.waits <= 0) jam.cleared = 1e-3;
  }
}

/**
 * Where a place is as a pile has it (mats.ts `mat_`): how far up the river from the line of the bridge,
 * which may cross it askew, and how far from the left bank as the river flows, m; and how wide that is.
 */
export function atBridge({ at, east, south, along, from, to }: Bridge, place: LngLat) {
  const [x, y] = localMetricProjection([...at]).to([...place]);
  // Along the bridge from the left bank to the right one: how much of that is across the river.
  const right = along[0] * -south - along[1] * east;
  const across = Math.abs(right);
  const off = x * -south - y * east;
  return {
    up: y * south - x * east - off * skewOf({ along, east, south }),
    left: off + (right < 0 ? to : -from) * across,
    wide: (to - from) * across,
  };
}
/** How much farther up the river a bridge's line is with each m to the right. */
export const skewOf = ({ along, east, south }: Pick<Bridge, 'along' | 'east' | 'south'>) =>
  (along[1] * south - along[0] * east) / (along[0] * -south - along[1] * east);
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

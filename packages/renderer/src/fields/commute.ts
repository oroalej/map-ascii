/**
 * How whoever works on a farm gets there and home again: nobody appears or vanishes in plain view.
 * When a farm's day is over, or a storm starts, all of them go off to the nearest edge of the view,
 * and they come back in from there. Whoever comes along finds them where they are.
 */
import { walkFlap } from '../life/people';
import { middleOf, type Farm } from './farms';
import type { Box, FarmShape, Spot } from './land';

/** m/s: at the end of the day, in the morning, and from a storm or right after one. */
const PACE = { home: 1.25, back: 1.5, runs: 2.7 } as const;
/** From far up the way out of the view is long: then they are quicker, to be gone after so long, s. */
const TAKES = { home: 90, back: 45, runs: 40 } as const;
/** How far a farm reaches from its middle, and so far past the edge nobody sees them, m. */
const REACH = 66;
/** Within how many m of their work they turn from it to their way, or from their way to it. */
const TURNS = 1.6;
/** After more than this between two frames, s, or on the city's clock, minutes, nobody asks how they got there. */
const GAP = { seconds: 2, minutes: 3 } as const;

/** Where the people of a farm are on their way, in its own coordinates. */
export type Trip = {
  /** How far off their work they all are, m, and which way they go. */
  off: Spot;
  way: Spot;
  /** How far they have turned to that way, 0-1. */
  turned: number;
  /** m, for their steps. */
  walked: number;
};
type Known = {
  /** How far off they are, m: 0 at work, Infinity at home. */
  gone: number;
  /** Towards the edge they go to, on the land. */
  out: Spot;
  home: boolean;
  farm: Farm;
};

export class Commute {
  private known = new Map<number, Known>();
  private clock = NaN;
  private minutes = NaN;

  /** `works` says whose day it is, `view` is what is seen of the land. */
  step(
    farms: readonly Farm[],
    works: (farm: Farm) => boolean,
    { view, clock, minutes, runs }: { view: Box; clock: number; minutes: number; runs: boolean },
  ) {
    const seconds = clock - this.clock;
    const jumps = !(seconds >= 0 && seconds <= GAP.seconds && Math.abs(minutes - this.minutes) <= GAP.minutes); // prettier-ignore
    Object.assign(this, { clock, minutes });
    const last = this.known;
    this.known = new Map();
    for (const farm of farms) {
      const home = !works(farm);
      const was = jumps ? undefined : last.get(farm.key);
      const now: Known = was ?? { gone: home ? Infinity : 0, out: [0, 0], home, farm };
      this.known.set(farm.key, now);
      now.farm = farm;
      now.home = home;
      if (now.gone === (home ? Infinity : 0)) continue;
      if (now.gone === 0 || now.gone === Infinity) now.out = nearestEdge(middleOf(farm), view);
      const all = farAlong(middleOf(farm), now.out, view) + REACH;
      const why = runs ? 'runs' : home ? 'home' : 'back';
      const by = Math.max(PACE[why], all / TAKES[why]) * seconds;
      now.gone = home ? now.gone + by : Math.max(0, Math.min(now.gone, all) - by);
      if (now.gone > all) now.gone = Infinity;
    }
  }
  /** Whether anybody of a farm is about, be it on their way. */
  about({ key }: Farm): boolean {
    return (this.known.get(key)?.gone ?? Infinity) < Infinity;
  }
  /** Where they are if they are on their way. */
  trip({ key }: Farm): Trip | undefined {
    const known = this.known.get(key);
    if (!known || !known.gone || known.gone === Infinity) return undefined;
    const { gone, out, home, farm } = known;
    const [u, v] = crossed(farm, out);
    const near = Math.min(1, gone / TURNS);
    return {
      off: [u * gone, v * gone],
      way: home ? [u, v] : [-u, -v],
      turned: near * near * (3 - 2 * near),
      walked: gone,
    };
  }
  clear() {
    this.known.clear();
    this.clock = NaN;
  }
}

function nearestEdge([x, y]: Spot, [x0, y0, x1, y1]: Box): Spot {
  const far = [x - x0, x1 - x, y - y0, y1 - y];
  return ([[-1, 0], [1, 0], [0, -1], [0, 1]] as const)[far.indexOf(Math.min(...far))]!; // prettier-ignore
}
/** How far it is that way to the edge, m. */
const farAlong = ([x, y]: Spot, [u, v]: Spot, [x0, y0, x1, y1]: Box) =>
  Math.max(0, u ? (u < 0 ? x - x0 : x1 - x) : v < 0 ? y - y0 : y1 - y);

/** A direction on the land in a farm's own coordinates, or the other way round. */
export const crossed = ({ turned }: FarmShape, [u, v]: Spot): Spot => (turned ? [v, u] : [u, v]);
/** `from` turned `share` of the way to `to`, the short way round. */
export function turned(from: Spot, to: Spot, share: number): Spot {
  const [a, b] = [Math.atan2(from[1], from[0]), Math.atan2(to[1], to[0])];
  const at = a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * share;
  return [Math.cos(at), Math.sin(at)];
}
/** Where somebody is on such a trip who would be `at` a place and look some `way`. */
export const onTrip = (trip: Trip | undefined, at: Spot, way: Spot): { at: Spot; way: Spot } =>
  trip
    ? { at: [at[0] + trip.off[0], at[1] + trip.off[1]], way: turned(way, trip.way, trip.turned) }
    : { at, way };
/** Which step of their stride they are on, everybody on one of their own. */
export const tripFlap = ({ walked }: Trip, own: number, stride: number) =>
  walkFlap(walked + own * 2 * stride, stride);

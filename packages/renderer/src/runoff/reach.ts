/**
 * What of the water in the streets is within reach of the visitor and of whoever is out there: the
 * stream under a point, how it sounds from a place, and who gets their feet wet. The drawing
 * (index.ts) has no answer to that, and the simulation knows nothing of the water.
 */
import { localMetricProjection, type RunoffNetwork } from '@atlas/shared';
import { outInWind } from '../life/blown';
import type { LngLatBounds } from '../life/procession';
import type { Flow } from '../life/runoff';
import type { VisibleAgent } from '../life/simulate';
import { clipUtilityLine } from '../life/utilities';

/** With the rain of less than this, ha, there is nothing to see of it. */
const TRICKLE = 0.02;

/** How full a stream runs that drains so much: of how much ground the rain has come, ha (shader.ts). */
export function fullOf(area: number, { small, large }: Flow): number {
  const t = Math.min(1, Math.max(0, Math.log10(Math.max(area, 0.1)) / 1.5));
  return area * (small + (large - small) * t * t * (3 - 2 * t));
}

const EARSHOT = {
  /** From how far running water is heard, m. */
  reach: 60,
  /** From how much on it is as loud as it gets, ha. */
  most: 20,
  /** The same for how steep its street is, per mille; and how loud it is on a level one, 0-1. */
  steep: 30,
  level: 0.6,
  /** How steep it is where it falls into the river. */
  pours: 60,
} as const;
const REMARKS = {
  /** How long it is quiet after one, ms; and how long until the next look when nobody is there. */
  every: [6000, 14_000],
  looks: 1500,
  /** How far from the street they may stand, m, and how much has to run there, ha. */
  beside: 1.5,
  least: 0.4,
} as const;

/** The stream at a place. */
export type StreamHere = {
  /** How much ground drains through it there, ha, and what of its rain runs by now (`fullOf`). */
  area: number;
  full: number;
  /** How steeply its street falls, per mille. */
  slope: number;
  /** Half the street's width, m, and how far right of its middle the place is, looking downstream. */
  half: number;
  aside: number;
  /** Which way it runs: a unit vector, east and south. */
  way: readonly [east: number, south: number];
};
/** How loud running water is, 0-1, and from which side, -1 (left) to 1 (right). */
export type RunoffHeard = { loud: number; side: number };

/**
 * Of each straight stretch: its first and last point, m east and north, the ground it drains at each,
 * ha, its slope, and half its width. All of a city's are gone over in some 0.1 ms.
 */
const STRIDE = 8;
type Laid = {
  to: (at: readonly number[]) => [number, number];
  stretches: Float32Array;
  /** Half the widest street, m. */
  widest: number;
};

function layOut({ streams, mouths }: Pick<RunoffNetwork, 'streams' | 'mouths'>): Laid {
  const { to } = localMetricProjection(streams[0]?.line[0] ?? [0, 0]);
  const count = streams.reduce((sum, { line }) => sum + line.length - 1, mouths.length);
  const stretches = new Float32Array(count * STRIDE);
  let [end, widest] = [0, 0];
  for (const { line, area, slope, half } of streams) {
    const start = end;
    let gone = 0,
      a = to(line[0]!);
    for (let i = 1; i < line.length; i++) {
      const b = to(line[i]!);
      const from = gone;
      gone += Math.hypot(b[0] - a[0], b[1] - a[1]);
      stretches.set([...a, ...b, from, gone, slope, half], end);
      end += STRIDE;
      a = b;
    }
    // It gathers evenly along its way.
    const each = (area[1] - area[0]) / (gone || 1);
    for (let i = start; i < end; i += STRIDE) {
      stretches[i + 4] = area[0] + each * stretches[i + 4]!;
      stretches[i + 5] = area[0] + each * stretches[i + 5]!;
    }
    widest = Math.max(widest, half);
  }
  // Without a width they are only heard: the river itself answers whoever points at it.
  for (const { into, at, area } of mouths) {
    if (into === 'land') continue;
    stretches.set([...to(at), ...to(at), area, area, EARSHOT.pours, 0], end);
    end += STRIDE;
  }
  return { to, stretches: stretches.subarray(0, end), widest };
}

/**
 * `flow` is how full they run now, and `leastArea` how much ground a stream drains, ha, to be drawn
 * where a character covers so many meters. Nothing is within reach while they are dry.
 */
export class Reach {
  private held: Laid | undefined;
  private quietUntil = -Infinity;
  private last: number | undefined;

  constructor(
    private network: Pick<RunoffNetwork, 'streams' | 'mouths'> | undefined,
    private readonly flow: () => Flow | undefined,
    private readonly leastArea: (meters: number) => number,
    private readonly random: () => number = Math.random,
  ) {}

  /** Laid out with the first question, not while the file arrives. */
  private get laid(): Laid {
    if (this.network) this.held = layOut(this.network);
    this.network = undefined;
    return this.held!;
  }
  private running() {
    const flow = this.flow();
    return flow && flow.small + flow.large > 0 ? flow : undefined;
  }

  /**
   * The stream under a point, within half its street's width and `beside` meters more: the fullest,
   * where streets cross. `meters` is how much of the ground a character covers: from far up the small
   * ones aren't drawn.
   */
  at(lng: number, lat: number, meters = 0, beside = 0): StreamHere | undefined {
    const { stretches, widest } = this.laid;
    const least = this.leastArea(meters);
    let best: StreamHere | undefined;
    this.around(lng, lat, widest + beside, (i, area, full, east, north) => {
      const half = stretches[i + 7]!;
      if (!half || stretches[i + 5]! < least || Math.hypot(east, north) > half + beside) return;
      if (full <= TRICKLE || full <= (best?.full ?? 0)) return;
      const [x, y] = [stretches[i + 2]! - stretches[i]!, stretches[i + 1]! - stretches[i + 3]!];
      const span = Math.hypot(x, y) || 1;
      const way = [x / span, y / span] as const;
      const aside = way[1] * east + way[0] * north;
      best = { area, full, slope: stretches[i + 6]!, half, aside, way };
    });
    return best;
  }

  /**
   * Which way the water of a flood goes there, wherever the rain has stopped by then: that of the
   * nearest street that has a way down, `beside` it or on it, and how steeply it falls, per mille.
   */
  down(
    lng: number,
    lat: number,
    beside = 0,
  ): Pick<StreamHere, 'way' | 'slope' | 'aside'> | undefined {
    const { to, stretches: s } = this.laid;
    const [x, y] = to([lng, lat]);
    let best: Pick<StreamHere, 'way' | 'slope' | 'aside'> | undefined;
    let least = Infinity;
    for (let i = 0; i < s.length; i += STRIDE) {
      const half = s[i + 7]!,
        reach = half + beside;
      const ax = s[i]! - x,
        ay = s[i + 1]! - y,
        bx = s[i + 2]! - x,
        by = s[i + 3]! - y;
      if (!half || (ax > reach && bx > reach) || (ax < -reach && bx < -reach)) continue;
      if ((ay > reach && by > reach) || (ay < -reach && by < -reach)) continue;
      const [dx, dy] = [bx - ax, by - ay];
      const span = Math.hypot(dx, dy) || 1;
      const t = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / span ** 2));
      const [east, north] = [ax + dx * t, ay + dy * t];
      const off = Math.hypot(east, north) - half;
      if (off > beside || off >= least) continue;
      least = off;
      const way = [dx / span, -dy / span] as const;
      best = { way, slope: s[i + 6]!, aside: way[1] * east + way[0] * north };
    }
    return best;
  }

  /** How the water in the streets sounds from a place: the loudest of it, never all of it together. */
  heard(lng: number, lat: number): RunoffHeard | undefined {
    const { stretches } = this.laid;
    let [loud, sides, weights] = [0, 0, 0];
    this.around(lng, lat, EARSHOT.reach, (i, _area, full, east, north) => {
      const much = Math.min(1, full / EARSHOT.most) ** 0.375;
      const steep = Math.min(1, Math.sqrt(stretches[i + 6]! / EARSHOT.steep));
      const near = (1 - Math.hypot(east, north) / EARSHOT.reach) ** 2;
      const here = near * much * (EARSHOT.level + (1 - EARSHOT.level) * steep);
      loud = Math.max(loud, here);
      weights += here ** 2;
      sides += (here ** 2 * east) / EARSHOT.reach;
    });
    return loud > 0 ? { loud, side: sides / weights } : undefined;
  }

  /** Whether any of it is drawn there, a character covering so many meters. */
  shows([west, south, east, north]: LngLatBounds, meters = 0): boolean {
    const flow = this.running();
    if (!flow) return false;
    const { to, stretches } = this.laid;
    const [left, top] = to([west, north]);
    const [right, bottom] = to([east, south]);
    const [wide, tall] = [right - left, top - bottom];
    const least = this.leastArea(meters);
    for (let i = 0; i < stretches.length; i += STRIDE) {
      const until = stretches[i + 5]!;
      if (until < least || !stretches[i + 7]) continue;
      const ax = stretches[i]! - left,
        ay = top - stretches[i + 1]!,
        bx = stretches[i + 2]! - left,
        by = top - stretches[i + 3]!;
      // Most are in another part of town.
      if ((ax < 0 && bx < 0) || (ax > wide && bx > wide)) continue;
      if ((ay < 0 && by < 0) || (ay > tall && by > tall)) continue;
      if (fullOf(until, flow) > TRICKLE && clipUtilityLine([ax, ay], [bx, by], wide, tall))
        return true;
    }
    return false;
  }

  /**
   * Who in the view is to say something about it, if anyone: now and then someone on foot who is in
   * it or right beside it, without an umbrella, and not the same one twice in a row.
   */
  remark(
    agents: readonly VisibleAgent[],
    [west, south, east, north]: LngLatBounds,
    now: number,
  ): VisibleAgent | undefined {
    if (now < this.quietUntil || !this.running()) return;
    const wet = agents.filter((agent) => {
      const { lng, lat } = agent;
      if (lng < west || lng > east || lat < south || lat > north) return false;
      if (!outInWind(agent) || (this.last !== undefined && agent.inspectionId === this.last))
        return false;
      const stream = this.at(lng, lat, 0, REMARKS.beside);
      return !!stream && stream.full >= REMARKS.least;
    });
    const one = wet[Math.floor(this.random() * wet.length)];
    const [least, most] = REMARKS.every;
    this.quietUntil = now + (one ? least + (most - least) * this.random() : REMARKS.looks);
    if (one) this.last = one.inspectionId;
    return one;
  }

  /**
   * Goes over the stretches within `reach` m: which, how much ground it drains and how much of its
   * rain runs where it is nearest, ha, and how far off that is, m. None while they are dry.
   */
  private around(
    lng: number,
    lat: number,
    reach: number,
    each: (stretch: number, area: number, full: number, east: number, north: number) => void,
  ) {
    const flow = this.running();
    if (!flow) return;
    const { to, stretches: s } = this.laid;
    const [x, y] = to([lng, lat]);
    for (let i = 0; i < s.length; i += STRIDE) {
      // One by one: this runs for every stretch, and a list of them made it several times slower.
      const ax = s[i]! - x,
        ay = s[i + 1]! - y,
        bx = s[i + 2]! - x,
        by = s[i + 3]! - y;
      if ((ax > reach && bx > reach) || (ax < -reach && bx < -reach)) continue;
      if ((ay > reach && by > reach) || (ay < -reach && by < -reach)) continue;
      const [dx, dy] = [bx - ax, by - ay];
      const t = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
      const [east, north] = [ax + dx * t, ay + dy * t];
      if (Math.hypot(east, north) >= reach) continue;
      const area = s[i + 4]! + (s[i + 5]! - s[i + 4]!) * t;
      each(i, area, fullOf(area, flow), east, north);
    }
  }
}

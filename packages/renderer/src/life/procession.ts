/**
 * The course of a procession, on the river or in the streets: its sizes, how it moves along its
 * route, and `liveProgress()`, whether one is under way at a moment. The page needs these; the boats
 * and crowds themselves are the simulation's (procession-scene.ts, procession-street.ts).
 */
import {
  nthWeekdayDay,
  PROCESSION_DEFAULTS,
  PROCESSION_LIMITS,
  type ProcessionSchedule,
} from '@atlas/shared';
import { localTime } from './clock';
import { random } from './random';

export const PROCESSION = {
  /**
   * A played procession is a time-lapse of the real one: at this speed along its route (m/s),
   * taking at least `playSeconds`.
   */
  playSpeed: 10,
  eventActors: PROCESSION_LIMITS.actors,
  throng: {
    streamLength: 300,
    stream: 0.9,
    tail: 0.6,
    verge: 0.7,
    /** Procession spectators far ahead, and those left once it has passed by `gather` m. */
    waiting: 0.35,
    passed: 0.15,
    gather: 300,
    mass: 0.95,
    bank: 0.9,
  },
  mass: { queueSpread: 0.15, arrivalEnd: 0.25, disperseStart: 0.75 },
  street: {
    crowdTail: 500,
    leading: 3,
    andasGap: 4,
    imageGap: 8,
    marshalGap: 8,
    devoteeGap: 8,
    guardGap: 8,
    /** From one rank of flags to the next, and how long the flag is that goes behind them, m. */
    guardRank: 5,
    flag: 12,
    /** What majorettes need ahead of a band, m from one rank of its players to the next, m. */
    bandLead: 12,
    bandRank: 3,
    /** What a contingent's cadet officers and its flag take up ahead of the others, m. */
    officers: 7,
    /** Before each platoon, with its leader in it, and between contingents. */
    platoonGap: 4,
    contingentGap: 10,
    vehicleGap: 6,
    tailPadding: 10,
  },
  playSeconds: 180,
  /**
   * A river procession shows its whole formation on the water from the start and holds it
   * this long, s of a replay, before moving off; at the landing it holds as long again.
   */
  holdSeconds: 5,
  columns: PROCESSION_DEFAULTS.fluvial.columns,
  ranks: PROCESSION_DEFAULTS.fluvial.ranks,
  /** Escorts ahead of the formation, and small boats following the pagoda. */
  escorts: PROCESSION_DEFAULTS.fluvial.escorts,
  /** Tow ropes are this much longer than the gap they span at rest, m, so they sag at halts. */
  ropeSlack: 1.5,
  /** Poles along the pagoda's sides, leaning out: how many, and how long seen from above, m. */
  poles: 10,
  poleLength: 4.5,
  followers: PROCESSION_DEFAULTS.fluvial.followers,
  /** Between ranks and between columns of voyadores, m (columns close up where it's narrow). */
  rankGap: 19,
  columnGap: 5,
  /** Boats keep this far from the banks, m. */
  bankMargin: 1,
  /** Banks, m to either side, where a route has none measured. */
  defaultBank: 8,
  /** Halts: one per this many meters of route (at least 2), each this share of the run. */
  haltEvery: 350,
  haltShare: [0.03, 0.06] as const,
  /** How much the speed surges and slackens between halts (±). */
  surge: 0.35,
  /** How far behind the rank ahead of it each rank moves, as a share of the run. */
  rankLag: 0.0015,
  /** People per meter of each bank, and how far back from the water they stand, m. */
  crowdPerMeter: 0.35,
  crowdDepth: [1, 30] as const,
  /** Everyone within this far of the pagoda, the start, or the landing is out; elsewhere, a share. */
  crowdNear: 150,
  crowdShare: 0.25,
  /** The share of people holding candles (lit at dusk and night). */
  candles: 0.6,
  /** Crowds show from this zoom (boats from the boats' zoom band). */
  crowdZoom: 16,
  /**
   * Voyadores' paddlers (life/people.ts `rower`): `pairs` of them seated down each voyador,
   * `beside` m either side of its center line, all pulling in time at `strokeRate` strokes a
   * second. They show from `crewZoom`, where the hull is a few cells wide.
   */
  crew: { pairs: 10, beside: 0.45, strokeRate: 1.2 },
  crewZoom: 19.5,
} as const;

type Point = [number, number];

/** A view's bounds, [west, south, east, north] in degrees. */
export type LngLatBounds = readonly [number, number, number, number];

export const between = (rng: () => number, lo: number, hi: number) => lo + (hi - lo) * rng();

/** Samples of the motion profile. */
const PROFILE_SAMPLES = 512;

/**
 * How far along a procession is at each moment of its run: a table of distance (0–1) by time
 * (0–1) that holds still at halts and surges and slackens between them. Seeded, so every
 * visitor sees the same run.
 */
export function motionProfile(seed: number, length: number): Float64Array {
  const rng = random(seed);
  const count = Math.max(2, Math.round(length / PROCESSION.haltEvery));
  const halts: [number, number][] = [];
  for (let k = 0; k < count; k++) {
    const center = 0.1 + (0.8 * (k + 0.5 + (rng() - 0.5) * 0.4)) / count;
    const half = between(rng, ...PROCESSION.haltShare) / 2;
    halts.push([center - half, center + half]);
  }
  const [f1, f2] = [between(rng, 3, 5), between(rng, 9, 13)];
  const [p1, p2] = [rng() * 6.28, rng() * 6.28];
  const ease = 0.012;
  const speed = (u: number) => {
    let w =
      1 +
      PROCESSION.surge *
        (0.6 * Math.sin(2 * Math.PI * f1 * u + p1) + 0.4 * Math.sin(2 * Math.PI * f2 * u + p2));
    for (const [a, b] of halts) {
      if (u >= a && u <= b) return 0;
      // Slow into a halt and pick up out of it.
      const d = u < a ? a - u : u - b;
      if (d < ease) w *= d / ease;
    }
    return Math.max(0, w);
  };
  const table = new Float64Array(PROFILE_SAMPLES + 1);
  for (let i = 1; i <= PROFILE_SAMPLES; i++) {
    table[i] = table[i - 1]! + speed((i - 0.5) / PROFILE_SAMPLES);
  }
  const total = table[PROFILE_SAMPLES]!;
  for (let i = 0; i <= PROFILE_SAMPLES; i++) table[i] = table[i]! / total;
  return table;
}

/** A motion profile's distance (0–1) at time `u` (clamped to 0–1). */
export function profileAt(table: Float64Array, u: number): number {
  const x = Math.min(1, Math.max(0, u)) * PROFILE_SAMPLES;
  const i = Math.min(PROFILE_SAMPLES - 1, Math.floor(x));
  return table[i]! + (table[i + 1]! - table[i]!) * (x - i);
}

/** Index of the first endpoint at or beyond a distance, clamped to a route segment. */
export function segmentIndex(along: ArrayLike<number>, distance: number): number {
  let lo = 1,
    hi = along.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (along[mid]! < distance) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Shared metric-route sampling. Skip leading zero-length edges; an entirely flat route faces east. */
export function routePolyline(points: readonly Point[]) {
  const along = [0];
  for (let i = 1; i < points.length; i++)
    along.push(
      along[i - 1]! +
        Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]),
    );
  return {
    points,
    along,
    at(distance: number) {
      const s = Math.max(0, Math.min(along.at(-1)!, distance));
      let i = segmentIndex(along, s);
      while (i < points.length - 1 && along[i] === along[i - 1]) i++;
      const a = points[i - 1]!,
        b = points[i]!,
        length = along[i]! - along[i - 1]!,
        t = length ? (s - along[i - 1]!) / length : 0,
        hx = length ? (b[0] - a[0]) / length : 1,
        hy = length ? (b[1] - a[1]) / length : 0;
      return { x: a[0] + hx * t * length, y: a[1] + hy * t * length, hx, hy, index: i - 1, t };
    },
  };
}

/** The day a schedule falls on in `year`, as days since 1970-01-01. */
export function scheduledDay(schedule: ProcessionSchedule, year: number): number {
  return nthWeekdayDay(schedule, year);
}

/**
 * How far through its scheduled run a procession is at `date` (0–1), or undefined when it
 * isn't under way.
 */
export function liveProgress(schedule: ProcessionSchedule, date: Date): number | undefined {
  const local = localTime(date, schedule.timezone);
  const [h, m] = schedule.start.split(':').map(Number) as [number, number];
  const since =
    (local.day - scheduledDay(schedule, local.year)) * 1440 + local.minutes - (h * 60 + m);
  return since >= 0 && since < schedule.duration_min ? since / schedule.duration_min : undefined;
}

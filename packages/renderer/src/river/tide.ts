/**
 * How fast the rivers run, and when they turn round (SPEC.md §4 "Water"). Every river runs down its
 * line, more of it in the wet months and faster while rain from the mountain comes down. In a city that
 * the tide gets to (the pack's `climate.rivers.tide`) the sea holds that up as it rises: the river
 * slows, stops and runs back, until it is high water; then it runs out, faster than before.
 *
 * The moon says when that is, at the moment the map shows, so no table of tides is kept and none is
 * asked for. Whatever floats asks `Currents.at` for the current; nothing else is to know of the tide.
 */
import { METERS_PER_DEGREE, type TideConfig, type TideNow } from '@atlas/shared';
import { moonHourAngle, moonIllumination } from '../life/moon';
import { RUNS } from '../wildlife/river';
import { turnTo } from '../wildlife/plane';
import type { LngLat } from '../wildlife/scene';

const TURN = 2 * Math.PI;
/** Hours from one high water to the next: half a lunar day. */
const CYCLE = 12.42;

export const CURRENT = {
  /** How much more it is than at its mapped banks when it is at its fullest, and less at its lowest. */
  level: 0.35,
  /** How much of it high water takes away. */
  held: 0.35,
  /** What the tide brings in at its fastest, m/s, and the share of that by which it speeds it up again. */
  tide: 0.8,
  ebb: 0.5,
  /** How much of that the rain from the mountain leaves, and the fastest that a river runs back. */
  washed: 0.1,
  back: -0.5,
  /** How much weaker and stronger the tides are than on average, at half moon and at new and full. */
  springs: 0.15,
  /** How long the river takes to turn round once the visitor asks for it, or for another hour, s. */
  turns: 26,
  /** How much higher the water stands at high tide than at low, m. Illustrative: no gauge says so for a river. */
  rises: 0.8,
  /** From this speed on it is said to have turned, m/s. */
  turned: 0.04,
} as const;

/** What of it a tide is: 1 at high water and -1 at low, and how fast it rises, 1 at the most. */
export type Tide = { height: number; rate: number };
/** The river by itself, m/s, and the tide it meets: between them they make every current. */
export type RiverNow = { level?: number; rush?: number; swell?: number; tide?: Tide };

/** How fast a river runs in its middle, m/s, less than 0 up it; `share` is how much of the tide gets there. */
export function speedOf({ level = 0, rush = 0, swell = 0, tide }: RiverNow, share: number): number {
  const own =
    RUNS.river *
    (1 + CURRENT.level * Math.max(-1, Math.min(1, level))) *
    (1 + RUNS.rush * rush + RUNS.swell * swell);
  if (!tide || !share) return own;
  const part = share * (1 - (1 - CURRENT.washed) * Math.max(rush, swell));
  const { height, rate } = tide;
  const held = own * (1 - part * CURRENT.held * (0.5 + 0.5 * height));
  return Math.max(CURRENT.back, held - part * CURRENT.tide * rate * (rate > 0 ? 1 : CURRENT.ebb));
}

/** Where the tide of a moment is on its round, radians: 0 at high water, less than that as it rises. */
export function tidePhase(date: Date, lng: number, lag: number): number {
  const phase = 2 * moonHourAngle(date, lng) - (lag / CYCLE) * TURN;
  return turnTo(0, phase);
}

/** How much of the tide gets to a place, 0-1. */
export function reaching({ reach: { at, full, none } }: TideConfig, [lng, lat]: LngLat): number {
  const east = (lng - at[0]) * METERS_PER_DEGREE * Math.cos((at[1] * Math.PI) / 180);
  const far = Math.hypot(east, (lat - at[1]) * METERS_PER_DEGREE);
  const t = Math.min(1, Math.max(0, (none - far) / (none - full)));
  return t * t * (3 - 2 * t);
}

/** What a scene says of the rivers (wildlife/scene.ts `WildScene`). */
type Said = {
  clock: number;
  moment?: Date | undefined;
  rush?: number | undefined;
  swell?: number | undefined;
  year?: { river: number; own?: number } | undefined;
};

/** The currents of the city's rivers, as they are now. */
export class Currents {
  private now: RiverNow = {};
  /** Where the tide is shown on its round, and how far the visitor has taken it from the moon's. */
  private phase: number | undefined;
  private ahead = 0;
  private moon = 0;
  private strong = 1;
  private asked: Date | undefined;
  private clock = 0;
  /** How wild the rivers are, 0-1: only with the city's own rain on top of that from the mountain. */
  get wild(): number {
    const { rush = 0, swell = 0 } = this.now;
    return rush * swell;
  }
  /** What the tide does, in a city that has one. */
  tide: TideNow | undefined;

  constructor(private readonly config?: TideConfig) {}

  update({ clock, moment, rush = 0, swell = 0, year }: Said, still = false) {
    const passed = Math.min(1, Math.max(0, clock - this.clock));
    this.clock = clock;
    const { config } = this;
    this.now = { rush, swell, level: year?.own ?? year?.river ?? 0 };
    this.tide = undefined;
    if (!config || !moment) return;
    if (moment !== this.asked) this.ask(moment, config);
    const goal = this.moon + this.ahead;
    if (this.phase === undefined || still) this.phase = goal;
    else {
      // The nearer way round, but for a half turn: that is a tide which comes in or goes out.
      const left = turnTo(0, goal - this.phase - 0.2) + 0.2;
      const most = (Math.PI / CURRENT.turns) * passed;
      this.phase += Math.max(-most, Math.min(most, left));
    }
    this.now.tide = this.tideAt(this.phase);
    this.tide = this.said(this.now.tide);
  }
  /** Asks the moon, whenever the map comes to another moment. */
  private ask(moment: Date, config: TideConfig) {
    // Another hour has the moon's own tide again.
    if (this.asked && Math.abs(+moment - +this.asked) > 600_000) this.ahead = 0;
    this.asked = moment;
    this.moon = tidePhase(moment, config.reach.at[0], config.lag);
    const moonlit = 2 * moonIllumination(moment) - 1;
    this.strong = 1 + CURRENT.springs * (2 * moonlit * moonlit - 1);
  }

  /** The visitor turns it: a river that runs down, or is about to, up with the tide at its fastest. */
  turn() {
    const goal = this.moon + this.ahead;
    const back = speedOf({ ...this.now, tide: this.tideAt(goal) }, 1) < 0;
    this.ahead = turnTo(0, (back ? 1 : -1) * (Math.PI / 2) - this.moon);
  }
  private tideAt(phase: number): Tide {
    return { height: this.strong * Math.cos(phase), rate: -this.strong * Math.sin(phase) };
  }

  private said(tide: Tide): TideNow {
    if (speedOf(this.now, 1) < -CURRENT.turned) return 'turned';
    // Rain from the mountain comes down too hard for any tide to turn it.
    if (speedOf({ ...this.now, tide: this.tideAt(-Math.PI / 2) }, 1) >= 0) return 'washed';
    if (Math.abs(tide.rate) < 0.45) return tide.height > 0 ? 'high' : 'low';
    return tide.rate > 0 ? 'rising' : 'falling';
  }
  /** How much of the tide gets to a place, 0-1. */
  readonly share = (at: LngLat): number => (this.config ? reaching(this.config, at) : 0);
  /** How much higher the water stands there than halfway between the tides, m; less than 0 at low tide. */
  readonly stands = (at: LngLat): number =>
    0.5 * (this.now.tide?.height ?? 0) * CURRENT.rises * this.share(at);
  /** How fast the river runs there where that much of it does, m/s, less than 0 up it. */
  readonly speed = (share: number): number => speedOf(this.now, share);
  /** `WildScene.current` */
  readonly at = (at: LngLat): number => this.speed(this.share(at));
}

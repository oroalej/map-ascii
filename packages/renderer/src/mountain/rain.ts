/**
 * Rain on the mountain (SPEC.md §4 "Rain on the mountain"): its clouds darken, it rains on the slopes
 * from the top down, and a while later the river in the city rises over its banks and goes down again.
 * One spell after another, each from its start: one that comes by itself, by the real clock as the
 * showers do, those that the visitor asks for, and a storm, which keeps it up for as long as it lasts.
 */
import { utilitySeed, type MountainRain } from '@atlas/shared';
import { RIVER_STEP } from '../life/river-look';
import { hashed, ramp } from '../life/sky';
import type { Fall } from '../silt/flow';

/** Seconds since the start of a spell. A real one takes hours, which nobody would wait for. */
export const SPELL = {
  /** The clouds are dark, and clear again. */
  dark: [0, 12],
  clears: [185, 250],
  /** It rains, more and more and further down, and stops. */
  falls: [8, 26],
  stops: [170, 205],
  /** The river rises, and goes down again. */
  rises: [45, 105],
  sinks: [230, 410],
  /** What a storm keeps up. */
  held: 120,
  /** One comes by itself in some of the slots that time is cut into. */
  slot: 20 * 60,
} as const;
const LENGTH = SPELL.sinks[1];

/** From which height up it rains as it starts, and at its hardest, m, and over how much more it thickens. */
export const SLOPES = { first: 1250, last: 260, over: 200 } as const;
/** From which height up it rains now, m. */
export const rainFoot = (rain: number) => SLOPES.first + (SLOPES.last - SLOPES.first) * rain;
/** How much of the rain falls on ground so high, m: 0–1. */
export const wetAt = (high: number, rain: number) =>
  rain > 0 ? ramp(high, rainFoot(rain), rainFoot(rain) + SLOPES.over) : 0;

/** How dark the clouds are, how hard it rains on the slopes and how far the river has risen, 0–1. */
export type Pour = { dark: number; rain: number; rise: number; now: MountainRain | undefined };
export const DRY: Pour = { dark: 0, rain: 0, rise: 0, now: undefined };

/** A spell so many seconds after its start. */
export function spellAt(since: number): Pour {
  const { dark, clears, falls, stops, rises, sinks } = SPELL;
  if (since < 0 || since >= LENGTH) return DRY;
  const between = (up: readonly [number, number], down: readonly [number, number]) =>
    Math.min(ramp(since, ...up), 1 - ramp(since, ...down));
  const rise = between(rises, sinks);
  return {
    dark: between(dark, clears),
    rain: between(falls, stops),
    // In steps, as the map draws a river's banks (life/river-look.ts).
    rise: Math.round((rise * rise * (3 - 2 * rise)) / RIVER_STEP) * RIVER_STEP,
    now:
      since < dark[1]
        ? 'darkening'
        : since < rises[0]
          ? 'raining'
          : since < rises[1]
            ? 'rising'
            : since < sinks[0]
              ? 'high'
              : 'sinking',
  };
}

/**
 * When the spell of the slot around a moment starts, in seconds of the real clock, where `chanceAt`
 * gives how likely a slot is to have one. All of it lies within its slot.
 */
export function spellOf(
  seconds: number,
  seed: number,
  chanceAt: (start: Date) => number,
): number | undefined {
  const from = Math.floor(seconds / SPELL.slot) * SPELL.slot;
  const draw = (what: string) =>
    hashed(from / SPELL.slot, utilitySeed(`mountain-rain:${what}`, seed));
  if (draw('comes') >= chanceAt(new Date(from * 1000))) return undefined;
  return from + (SPELL.slot - LENGTH) * draw('start');
}

/** The spells that are under way, by when they started, in seconds of the real clock. */
export class Spells {
  private starts: number[] = [];
  private stormSince: number | undefined;
  /** The start of the last one that has begun by itself. */
  private own: number | undefined;
  /** When it rains, and lately did, for the mud in the rivers (silt/). */
  falls: Fall[] = [];

  /** The visitor asks for one. */
  ask(seconds: number) {
    this.starts.push(seconds);
  }
  /**
   * What they come to now. `storm` is since when it storms, if it does, and `own` the start of the
   * spell that comes by itself.
   */
  at(seconds: number, { storm, own }: { storm: number | undefined; own: number | undefined }) {
    const held = (since: number) => seconds - Math.min(seconds - since, SPELL.held);
    // It ends like any other once the storm is over; one that brought no drop yet leaves nothing.
    const { stormSince } = this;
    if (storm === undefined && stormSince !== undefined && seconds - stormSince > SPELL.falls[0])
      this.starts.push(held(stormSince));
    this.stormSince = storm;
    // One that has begun by itself goes on when none would come any more.
    if (own === undefined && this.own !== undefined) this.starts.push(this.own);
    this.own = own !== undefined && own <= seconds ? own : undefined;
    this.starts = this.starts.filter((start) => seconds - start < LENGTH);
    const known = [...this.starts, own].filter((start) => start !== undefined);
    const { falls, stops } = SPELL;
    this.falls = known.map((start) => ({ from: start + falls[0], until: start + stops[1] }));
    if (storm !== undefined) this.falls.push({ from: storm + falls[0], until: Infinity });
    return [...known, ...(storm === undefined ? [] : [held(storm)])]
      .sort((a, b) => a - b)
      .map((start) => spellAt(seconds - start))
      .reduce(
        (most, { dark, rain, rise, now }): Pour => ({
          dark: Math.max(most.dark, dark),
          rain: Math.max(most.rain, rain),
          rise: Math.max(most.rise, rise),
          // The latest is what goes on.
          now: now ?? most.now,
        }),
        DRY,
      );
  }
}

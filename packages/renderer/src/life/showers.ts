/**
 * Showers that come by themselves while the wind is live (SPEC.md §4). The city pack's sourced days
 * of rain (`climate.showers`) say how often, and the real clock says when: nothing is remembered or
 * drawn at random, so every browser has the same weather at the same moment.
 */
import { utilitySeed, type ShowersConfig } from '@atlas/shared';
import { hashed, ramp } from './sky';

export const SHOWERS = {
  /** Time is cut into slots this long, each with one shower or none, seconds. */
  slot: 12 * 60,
  /** How long one lasts, seconds. */
  shortest: 150,
  longest: 360,
  /** How hard the lightest rains; the heaviest rains at 1. */
  drizzle: 0.5,
  /** The clouds gather this long before the first drops, and clear this long after the last. */
  gather: 60,
  clear: 90,
  /** The gust at its head swells for this long before the first drops, and dies as long after. */
  front: 30,
  /**
   * How likely a slot is to have one, for each shower a day (`showerChance`). Real rain comes a few
   * times on a wet day and can last for hours, so whoever looks for ten minutes would nearly always
   * miss it, or see nothing else. The map's showers are illustrative instead: minutes long, and
   * about 50 times as many (120 slots a day × this). What is real is how the months compare. Ten
   * minutes see one more often than not with 23 wet days a month, and one time in seven with 8.
   */
  often: 0.4,
  /** However wet the month, some slots stay dry. */
  most: 0.85,
} as const;

/** A shower at one moment, from the clouds before it to the clouds after it. */
export type Shower = {
  /** How hard it rains, 0–1: 0 while its clouds gather and clear. */
  rain: number;
  /** How far its clouds have closed the sky, 0–1. */
  clouds: number;
  /** The gust at its head, 0–1. */
  front: number;
};

/**
 * How likely a slot of `month` (1–12) is to have a shower. The pack counts days with rain, however
 * many showers each had. For showers that come at random, `n` a day on average, a day stays dry with
 * a chance of e^−n; so a month whose dry days are the share `dry` had at least −ln(dry) a day.
 */
export function showerChance(showers: ShowersConfig | undefined, month: number): number {
  if (!showers) return 0;
  const days = new Date(Date.UTC(2025, month, 0)).getUTCDate();
  const dry = Math.max(0, 1 - showers.rainyDays[month - 1]! / days);
  return Math.min(SHOWERS.most, -Math.log(dry) * SHOWERS.often);
}

/** When a shower's first drop falls and when its last one does, in seconds of the real clock. */
export type Downpour = { from: number; to: number };

/** The shower of slot `k`, if it has one, and how hard it rains. */
function slotShower(
  k: number,
  seed: number,
  chanceAt: (start: Date) => number,
): (Downpour & { rain: number }) | undefined {
  const { slot, shortest, longest, drizzle, gather, clear } = SHOWERS;
  const draw = (what: string) => hashed(k, utilitySeed(`shower:${what}`, seed));
  if (draw('comes') >= chanceAt(new Date(k * slot * 1000))) return undefined;
  const length = shortest + (longest - shortest) * draw('length');
  const from = k * slot + gather + (slot - gather - length - clear) * draw('start');
  return { from, to: from + length, rain: drizzle + (1 - drizzle) * draw('strength') };
}

/**
 * The shower at `moment`, if one is about, where `chanceAt` gives a slot's chance from its start. All
 * of a shower, clouds included, lies within its slot, so none is cut short where two slots meet.
 */
export function showerAt(
  moment: Date,
  seed: number,
  chanceAt: (start: Date) => number,
): Shower | undefined {
  const { slot, gather, clear, front } = SHOWERS;
  const seconds = moment.getTime() / 1000;
  const shower = slotShower(Math.floor(seconds / slot), seed, chanceAt);
  if (!shower) return undefined;
  const length = shower.to - shower.from;
  /** Seconds since the first drops. */
  const at = seconds - shower.from;
  if (at <= -gather || at >= length + clear) return undefined;
  return {
    rain: at >= 0 && at < length ? shower.rain : 0,
    clouds: Math.min(ramp(at, -gather, 0), 1 - ramp(at, length, length + clear)),
    front: Math.min(ramp(at, -front, 0), 1 - ramp(at, 0, front)),
  };
}

/**
 * The showers of the slots between two moments, seconds of the real clock, in their order: for
 * whoever sees them coming, and whoever goes by when it last rained.
 */
export function showersBetween(
  from: number,
  to: number,
  seed: number,
  chanceAt: (start: Date) => number,
): Downpour[] {
  const out: Downpour[] = [];
  for (let k = Math.floor(from / SHOWERS.slot); k <= Math.floor(to / SHOWERS.slot); k++) {
    const shower = slotShower(k, seed, chanceAt);
    if (shower) out.push({ from: shower.from, to: shower.to });
  }
  return out;
}

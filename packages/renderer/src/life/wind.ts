/**
 * The wind right now (SPEC.md §4): the season's prevailing wind from the city pack's climate
 * (`seasonalWind`), blowing in its season's manner, or the visitor's choice of strength, veering
 * slowly around its direction and breathing around its strength. Grass, trees, and water read it every frame (glyphs/select.ts
 * `windGust` and the rest, through `u_windDir` and `u_wind`).
 */
import {
  seasonalWind,
  type ClimateConfig,
  type PrevailingWind,
  type WindManner,
  type WindStrength,
} from '@atlas/shared';
import { cellHash, windFrom, type WindDir } from '../glyphs/select';
import { easing, smooth } from '../math';
import { RAINS, type Shower } from './showers';

/** How hard each strength blows: it scales every gust (grass bends, crowns swing). */
export const WIND_PRESETS: Readonly<Record<WindStrength, number>> = {
  calm: 0.25,
  breeze: 0.7,
  gusty: 1,
  storm: 1.5,
};

/** The visitor's wind: the season's (`live`), or a strength from the season's direction. */
export type WindChoice = 'live' | WindStrength;

/**
 * How the wind varies: its direction veers up to `veer` degrees either way over about `veerPeriod`
 * seconds, and its strength breathes up to `breathe` (a share) over about `breathePeriod`.
 */
export const WIND_VARIATION = {
  veer: 25,
  veerPeriod: 90,
  breathe: 0.3,
  breathePeriod: 20,
} as const;

/** The hardest that any wind blows, a storm at its breath's fullest: what is drawn has room for that. */
const MOST = WIND_PRESETS.storm * (1 + WIND_VARIATION.breathe);

/**
 * A season's own manner instead (`climate.wind[].manner`): how far it veers and how fast; how much of
 * its strength blows between its surges and at their height; and how long one is about, seconds.
 */
export const WIND_MANNER: Readonly<
  Record<
    WindManner,
    { veer: number; veerPeriod: number; lull: number; surge: number; period: number }
  >
> = {
  // Day and night from the same side, and now and then a long swell of it.
  steady: { veer: 10, veerPeriod: 120, lull: 0.95, surge: 1.35, period: 40 },
  // It drops to a lull, goes about, and comes back all at once.
  squally: { veer: 35, veerPeriod: 60, lull: 0.4, surge: 1.65, period: 12 },
};
/** From where to where on its dice (`drift`) a surge comes up. */
const SURGES = [0, 0.6] as const;

/** Seconds that a wind takes to die down on one side and come up from another. */
export const WIND_TURN = 6;
/** Seconds in which one on the same side has gone most of the way to another strength. */
const WIND_EASES = 1.4;

/** The wind at one moment. */
export type WindNow = {
  /** Where it blows from, in compass degrees. */
  from: number;
  /** Where it blows, as a unit vector in world cells (x east, y south). */
  dir: WindDir;
  /** How hard, scaling the gusts (0 is still: reduced motion). */
  strength: number;
};

/** Smooth noise over time, −1 to 1: hashed values every `period` seconds, eased between. */
function drift(time: number, period: number, seed: number): number {
  const t = time / period;
  const k = Math.floor(t);
  const f = t - k;
  const at = (i: number) => ((cellHash(i, seed) >>> 8) / 16777216) * 2 - 1;
  const s = f * f * (3 - 2 * f);
  return at(k) + (at(k + 1) - at(k)) * s;
}

/** The prevailing wind for the visitor's `choice` in `month` (1–12). */
export function prevailingWind(
  choice: WindChoice,
  climate: ClimateConfig | undefined,
  month: number,
): PrevailingWind {
  const season = seasonalWind(climate, month);
  return choice === 'live' ? season : { from: season.from, strength: choice };
}

/** How hard a wind blows whose strength was changed, by the visitor or a season: else all that it moves would jump. */
export const windForce = () => easing(WIND_EASES);

/**
 * How hard a prevailing wind blows, before it varies. Under a shower's clouds the air stirs, to a
 * breeze at least unless it only drizzles, and a downpour comes in on one gust; neither is ever as
 * strong as a storm.
 */
export const windStrength = (
  base: PrevailingWind,
  shower?: Shower,
  force = WIND_PRESETS[base.strength],
): number =>
  Math.max(
    force,
    WIND_PRESETS.breeze * (shower ? shower.clouds * RAINS[shower.kind].stirs : 0),
    WIND_PRESETS.gusty * (shower?.front ?? 0),
  );

/**
 * The wind at `time` (seconds) around a prevailing wind, with the shower passing if there is one;
 * `blows` as hard as its strength says, unless it is still getting there (`windForce`).
 */
export function windAt(
  time: number,
  base: PrevailingWind,
  shower?: Shower,
  force?: number,
): WindNow {
  const manner = base.manner && WIND_MANNER[base.manner];
  const { veer, veerPeriod } = manner ?? WIND_VARIATION;
  const from = base.from + veer * drift(time, veerPeriod, 7);
  let blows: number;
  if (manner) {
    const [low, high] = SURGES;
    const surge = smooth((drift(time, manner.period, 11) - low) / (high - low));
    blows = manner.lull + (manner.surge - manner.lull) * surge;
  } else blows = 1 + WIND_VARIATION.breathe * drift(time, WIND_VARIATION.breathePeriod, 11);
  const strength = Math.min(MOST, windStrength(base, shower, force) * blows);
  return { from, dir: windFrom(from), strength };
}

/**
 * What the wind blows by when the prevailing one goes to another side, as with a season that ends or a
 * month that is picked: it dies down where it was and comes up from there, never at once. Told the
 * prevailing wind and the time whenever somebody asks, it says which one blows, and how much of it, 0–1.
 */
export const windVane = () => vane<PrevailingWind>((one, other) => one.from === other.from);

/** The same for whatever else fades out before another comes up in its place; `same` tells the two apart. */
export function vane<T>(same: (one: T, other: T) => boolean) {
  let last: T | undefined;
  let old: T | undefined;
  let since = 0;
  return (base: T, time: number): { base: T; share: number } => {
    const far = () => (time - since) / WIND_TURN;
    if (last && !same(last, base)) {
      // One that is still dying down goes on; one that has begun to come up dies down again from there.
      const t = old ? far() : 1;
      if (t >= 0.5) {
        old = last;
        since = time - Math.max(0, 1 - t) * WIND_TURN;
      }
    }
    last = base;
    const t = far();
    if (!old || t >= 1) {
      old = undefined;
      return { base, share: 1 };
    }
    return { base: t < 0.5 ? old : base, share: smooth(Math.abs(2 * t - 1)) };
  };
}

/** A still wind (reduced motion): the direction stays, nothing moves. */
export const stillWind = (base: PrevailingWind): WindNow => ({
  from: base.from,
  dir: windFrom(base.from),
  strength: 0,
});

/**
 * How hard it rains (0–1) for a prevailing wind: in a storm, and as hard as the shower passing if
 * there is one. Never with reduced motion.
 */
export const rainFor = (base: PrevailingWind, reducedMotion: boolean, shower?: Shower): number =>
  reducedMotion ? 0 : base.strength === 'storm' ? 1 : (shower?.rain ?? 0);

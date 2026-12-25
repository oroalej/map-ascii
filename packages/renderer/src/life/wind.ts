/**
 * The wind right now (SPEC.md §4): the season's prevailing wind from the city pack's climate
 * (`seasonalWind`), or the visitor's choice of strength, veering slowly around its direction and
 * breathing around its strength. Grass, trees, and water read it every frame (glyphs/select.ts
 * `windGust` and the rest, through `u_windDir` and `u_wind`).
 */
import {
  seasonalWind,
  type ClimateConfig,
  type PrevailingWind,
  type WindStrength,
} from '@atlas/shared';
import { cellHash, windFrom, type WindDir } from '../glyphs/select';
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

/**
 * How hard a prevailing wind blows, before it varies. Under a shower's clouds the air stirs, to a
 * breeze at least unless it only drizzles, and a downpour comes in on one gust; neither is ever as
 * strong as a storm.
 */
export const windStrength = (base: PrevailingWind, shower?: Shower): number =>
  Math.max(
    WIND_PRESETS[base.strength],
    WIND_PRESETS.breeze * (shower ? shower.clouds * RAINS[shower.kind].stirs : 0),
    WIND_PRESETS.gusty * (shower?.front ?? 0),
  );

/** The wind at `time` (seconds) around a prevailing wind, with the shower passing if there is one. */
export function windAt(time: number, base: PrevailingWind, shower?: Shower): WindNow {
  const { veer, veerPeriod, breathe, breathePeriod } = WIND_VARIATION;
  const from = base.from + veer * drift(time, veerPeriod, 7);
  const strength = windStrength(base, shower) * (1 + breathe * drift(time, breathePeriod, 11));
  return { from, dir: windFrom(from), strength };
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

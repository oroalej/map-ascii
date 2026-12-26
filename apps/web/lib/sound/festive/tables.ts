/** The sounds of today's events and seasons, all parts together: plain tables, which import nothing. */
import type { FestiveSoundKind, FestiveTapKind } from '@atlas/renderer';
import { CHRISTMAS_HEARD, CHRISTMAS_LOOPS, CHRISTMAS_SHOTS, CHRISTMAS_TAPS } from './christmas';
import { FIESTA_HEARD, FIESTA_LOOPS, FIESTA_SHOTS, FIESTA_TAPS } from './fiesta';
import { GATHERINGS_HEARD, GATHERINGS_SHOTS, GATHERINGS_TAPS } from './gatherings';
import { NEW_YEAR_HEARD, NEW_YEAR_LOOPS, NEW_YEAR_SHOTS, NEW_YEAR_TAPS } from './new-year';
import { PARADE_HEARD, PARADE_LOOPS, PARADE_SHOTS, PARADE_TAPS } from './parade';
import { RIVER_HEARD, RIVER_LOOPS, RIVER_SHOTS, RIVER_TAPS } from './river';
import { STREET_HEARD, STREET_LOOPS, STREET_SHOTS, STREET_TAPS } from './street';
import type { FestiveAnswers, FestiveVoices, Sounds } from './types';
import { UNDAS_HEARD, UNDAS_LOOPS, UNDAS_SHOTS, UNDAS_TAPS } from './undas';
import { WEATHER_HEARD, WEATHER_LOOPS } from './weather';

export const FESTIVE_LOOPS = {
  ...CHRISTMAS_LOOPS,
  ...FIESTA_LOOPS,
  ...NEW_YEAR_LOOPS,
  ...PARADE_LOOPS,
  ...RIVER_LOOPS,
  ...STREET_LOOPS,
  ...UNDAS_LOOPS,
  ...WEATHER_LOOPS,
} satisfies Sounds;
export const FESTIVE_SHOTS = {
  ...CHRISTMAS_SHOTS,
  ...FIESTA_SHOTS,
  ...GATHERINGS_SHOTS,
  ...NEW_YEAR_SHOTS,
  ...PARADE_SHOTS,
  ...RIVER_SHOTS,
  ...STREET_SHOTS,
  ...UNDAS_SHOTS,
} satisfies Sounds;
export type FestiveLoop = keyof typeof FESTIVE_LOOPS;
export type FestiveShot = keyof typeof FESTIVE_SHOTS;

/** What each thing to hear is played as. */
export const FESTIVE_HEARD: FestiveVoices<FestiveSoundKind> = {
  ...CHRISTMAS_HEARD,
  ...FIESTA_HEARD,
  ...GATHERINGS_HEARD,
  ...NEW_YEAR_HEARD,
  ...PARADE_HEARD,
  ...RIVER_HEARD,
  ...STREET_HEARD,
  ...UNDAS_HEARD,
  ...WEATHER_HEARD,
};
/** And what answers each click. */
export const FESTIVE_TAPS: FestiveAnswers<FestiveTapKind> = {
  ...CHRISTMAS_TAPS,
  ...FIESTA_TAPS,
  ...GATHERINGS_TAPS,
  ...NEW_YEAR_TAPS,
  ...PARADE_TAPS,
  ...RIVER_TAPS,
  ...STREET_TAPS,
  ...UNDAS_TAPS,
};

type Said = 'gain' | 'carry' | 'takes';
const tell = <Name extends string>(sounds: Readonly<Record<Name, Sounds[string]>>, what: Said) =>
  Object.fromEntries(
    Object.entries<Sounds[string]>(sounds).flatMap(([name, said]) =>
      said[what] === undefined ? [] : [[name, said[what]]],
    ),
  ) as Record<Name, number>;
/** For mix.ts, carry.ts and takes.ts. */
export const FESTIVE_LOOP_GAIN = tell(FESTIVE_LOOPS, 'gain');
export const FESTIVE_SHOT_GAIN = tell(FESTIVE_SHOTS, 'gain');
export const FESTIVE_CARRY = { ...tell(FESTIVE_LOOPS, 'carry'), ...tell(FESTIVE_SHOTS, 'carry') };
export const FESTIVE_TAKES: Partial<Record<FestiveLoop | FestiveShot, number>> = {
  ...tell(FESTIVE_LOOPS, 'takes'),
  ...tell(FESTIVE_SHOTS, 'takes'),
};

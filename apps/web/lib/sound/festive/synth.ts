/** How the sounds of today's events and seasons are made, for the worker. */
import type { Build } from '../dsp';
import type { FestiveLoop, FestiveShot } from './tables';
import { CHRISTMAS_LOOP_BUILDS, CHRISTMAS_SHOT_BUILDS } from './christmas-synth';
import { FIESTA_LOOP_BUILDS, FIESTA_SHOT_BUILDS } from './fiesta-synth';
import { GATHERINGS_SHOT_BUILDS } from './gatherings-synth';
import { NEW_YEAR_LOOP_BUILDS, NEW_YEAR_SHOT_BUILDS } from './new-year-synth';
import { PARADE_LOOP_BUILDS, PARADE_SHOT_BUILDS } from './parade-synth';
import { RIVER_LOOP_BUILDS, RIVER_SHOT_BUILDS } from './river-synth';
import { STREET_LOOP_BUILDS, STREET_SHOT_BUILDS } from './street-synth';
import { UNDAS_LOOP_BUILDS, UNDAS_SHOT_BUILDS } from './undas-synth';
import { WEATHER_LOOP_BUILDS } from './weather-synth';

export const FESTIVE_LOOP_BUILDS: Record<FestiveLoop, Build> = {
  ...CHRISTMAS_LOOP_BUILDS,
  ...FIESTA_LOOP_BUILDS,
  ...NEW_YEAR_LOOP_BUILDS,
  ...PARADE_LOOP_BUILDS,
  ...RIVER_LOOP_BUILDS,
  ...STREET_LOOP_BUILDS,
  ...UNDAS_LOOP_BUILDS,
  ...WEATHER_LOOP_BUILDS,
};
export const FESTIVE_SHOT_BUILDS: Record<FestiveShot, Build> = {
  ...CHRISTMAS_SHOT_BUILDS,
  ...FIESTA_SHOT_BUILDS,
  ...GATHERINGS_SHOT_BUILDS,
  ...NEW_YEAR_SHOT_BUILDS,
  ...PARADE_SHOT_BUILDS,
  ...RIVER_SHOT_BUILDS,
  ...STREET_SHOT_BUILDS,
  ...UNDAS_SHOT_BUILDS,
};

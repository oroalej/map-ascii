import {
  cropDate,
  type CropNow,
  resolveSeason,
  type RuntimeCityLife,
  vigilOf,
  windowShares,
} from '@atlas/shared';
import type { Calendar } from '../fields/farms';
import { clearRequestedFireworks, FIREWORKS } from '../fireworks-layout';
import { cityTime } from '../life/clock';
import { type Activity, activityLevels, windowShareUniform } from '../life/config';
import type { FolkloreCalendar } from '../life/folklore';
import { GOLDEN } from '../life/golden';
import type { MoonCast } from '../life/moon';
import type { LifeEnv, ProcessionRun } from '../life/simulate';
import type { FogLies } from '../life/street-fog';
import type { Sun } from '../life/sun';
import type { CropPass } from '../passes';
import { clearTaps } from './clicks';
import { clearFolklore, eventRun } from './events';
import type { AtlasState } from './state';
import { inPast } from './timeline';
import type { SeasonState } from './types';
import { fogOffset } from './weather';

/** A season as the city's life has it. */
export type Season = NonNullable<RuntimeCityLife['seasons']>[number];

/** The day on the map: its date, season, sun and everyday rhythm. */
export class DayState {
  /**
   * The month (1–12) of the day that the map shows (kept by `updateSun`): today, or the day of the
   * picked season or of the event that plays again.
   */
  cityMonth: number;

  /** The city's month by the real clock, whose showers are those of each slot's own month. */
  realMonth: number;

  /** The month whose wind and showers the map has: the one that is picked, or `cityMonth`. */
  weatherMonth: number;

  /** The real day in the city, as days since 1970-01-01. */
  cityDay: number;
  emojiDate: NonNullable<LifeEnv['date']>;
  folkloreDate: FolkloreCalendar;
  emojiSunAltitude: number | undefined;
  season: Season | undefined;
  seasonSnapshot: SeasonState | null;

  /** The city's local time, minutes past midnight (`updateSun`), for shops' hours. */
  cityMinutes = 12 * 60;

  /** The moment the map shows, by which the moon has its tide (river/tide.ts). */
  moment: Date | undefined;

  /** The city's last midnight in shared seconds, while the map shows the hour that it is there. */
  midnight: number | undefined;
  cityWeekday = 0;
  dismissal: number | null = null;

  // The time of day the map is lit for (life/sun.ts) and how much traffic is out
  // (life/config.ts), worked out again every `SUN_MS`.
  daylight = 1;

  /** How much of it the streetlights and headlights go by: less under a storm (life/lamp-day.ts). */
  lampDay = 1;

  /** How much moonlight falls (life/moon.ts), 0–1. */
  moon = 0;

  /** The moon while things have a shadow under it. */
  moonCast: MoonCast | undefined;
  cover = 0;

  /** How far the sky is closed with no rain about (life/gray-days.ts), 0–1. */
  gray = 0;
  mist = 0;

  /** The fields' fog, and how much there was when it last had the map drawn anew. */
  fog = 0;
  fogDrawn = 0;
  activity: Activity = activityLevels(1);

  /** The same without the rain, which keeps some of a season's visitors at home. */
  fairActivity: Activity;

  /** The sun the map's shadows fall from (none at night). */
  sun: Sun | null = null;

  /** Where it is, day or night. */
  sunAt: Sun | undefined;

  // Real-city crop state is the source for later field-agent behaviour.
  crop: CropNow | undefined;
  cropCalendar: Calendar;
  readonly cropPreview: ReturnType<typeof cropDate> | undefined;
  cropPass: CropPass | null = null;
  lastSun = -Infinity;
  liveOccurrence: string | undefined;
  windowShare: Float32Array<ArrayBufferLike>;
  windowsDrawn: Float32Array<ArrayBufferLike>;
  windowSpell = 0;
  glint = 0;

  /** How long the sunrise or sunset has played, s. */
  sunPlayed: number = GOLDEN.seconds;

  constructor(atlas: AtlasState) {
    this.cityMonth = cityTime(atlas.now(), atlas.zone).month;
    this.realMonth = this.cityMonth;
    this.weatherMonth = atlas.life.month ?? this.cityMonth;
    this.cityDay = cityTime(atlas.now(), atlas.zone).day;
    this.emojiDate = {
      epochDay: cityTime(atlas.now(), atlas.zone).day,
      weekday: cityTime(atlas.now(), atlas.zone).weekday,
      preview: false,
    };
    this.folkloreDate = { epochDay: cityTime(atlas.now(), atlas.zone).day };
    this.season = resolveCurrentSeason(atlas);
    this.seasonSnapshot = seasonState(this.season);
    this.fairActivity = this.activity;
    this.cropCalendar = { crops: atlas.options.climate?.crops, year: 2000, dayOfYear: 0 };
    this.cropPreview =
      atlas.options.cropDate === undefined ? undefined : cropDate(atlas.options.cropDate);
    this.windowShare = windowShareUniform(windowShares(0, atlas.options.cityLife));
    this.windowsDrawn = this.windowShare;
  }
}

/** The season to show; while an event plays again (`run`) the one it is part of, or else of its day. */
export const resolveCurrentSeason = (
  atlas: AtlasState,
  run?: ProcessionRun,
  choice = atlas.life.season,
) => {
  if (inPast(atlas)) return undefined;
  const seasons = atlas.options.cityLife?.seasons;
  const its = run?.time && atlas.events.processions.find(({ id }) => id === run.id)?.season;
  const { day } = atlas.life;
  const shown =
    day === undefined
      ? cityTime(atlas.now(), atlas.zone)
      : { day, year: new Date(day * 86_400_000).getUTCFullYear() };
  return (
    (its && seasons?.find(({ id }) => id === its)) ||
    resolveSeason(seasons, choice, shown.year, run?.time?.day ?? shown.day)
  );
};

const seasonState = (season: Season | undefined): SeasonState | null =>
  season
    ? Object.freeze({
        id: season.id,
        title: season.title.en,
        labels: Object.freeze({
          ...(season.candles && { candles: season.candles.label }),
          ...(season.visitors && { visitors: season.visitors.label }),
          ...(season.congregations && { congregations: season.congregations.label }),
          ...(season.fireworks ? { fireworks: season.fireworks.label } : {}),
          ...(season.lanterns ? { lanterns: season.lanterns.label } : {}),
          ...(season.bunting ? { bunting: season.bunting.label } : {}),
          ...(season.stalls ? { stalls: season.stalls.label } : {}),
          ...(season.installations?.length
            ? {
                installations: [...new Set(season.installations.map((i) => i.label))].join(', '),
              }
            : {}),
        }),
      })
    : null;

/** Real seconds, the same for every visitor. */
export const sharedTime = (atlas: AtlasState) => atlas.now().getTime() / 1000;

/** The same while the last streets still go off (power/wave.ts). */
export const lampsDay = (atlas: AtlasState) =>
  atlas.mains.wave?.day(atlas.day.lampDay) ?? atlas.day.lampDay;

/** Whether the flashlight has half its strength or more by now. */
export const nightCame = (atlas: AtlasState) => atlas.day.daylight < 0.35;

/** Where it lies on the streets now, for the drivers and their headlights: as thick as it is drawn. */
export const fogLies = (atlas: AtlasState): FogLies | undefined =>
  atlas.knobs.clouds && atlas.day.fog > 0
    ? {
        amount: atlas.day.fog,
        point: atlas.sky.point,
        meters: atlas.sky.meters,
        offset: fogOffset(atlas),
      }
    : undefined;

export const updateSeason = (atlas: AtlasState) => {
  const { day, events, picture, people } = atlas;
  const next = resolveCurrentSeason(atlas, eventRun(atlas).run);
  if (next === day.season) return;
  clearTaps(atlas);
  events.carnivalBoosts = undefined;
  events.candleFlare = undefined;
  if (picture.programs?.fireworks) clearRequestedFireworks(picture.programs.fireworks.display);
  clearFolklore(atlas);
  atlas.pointer.lifeHover.clear();
  atlas.mains.power?.end(true);
  day.season = next;
  atlas.source.setFireworksActive(
    !!day.season?.fireworks && atlas.camera.zoom < FIREWORKS.hideZoom,
  );
  day.seasonSnapshot = seasonState(day.season);
  people.host.invalidateFrame();
  people.lifeAgents = [];
  atlas.cellDirty = true;
  atlas.cellsFor = null;
  atlas.emit('seasonchange', day.seasonSnapshot);
};

/** What the clock of the day on the map shows, for what goes by the day and the hour of it. */
export const cityClock = (atlas: AtlasState) => ({
  minutes: atlas.day.cityMinutes,
  month: atlas.day.cityMonth,
  day: new Date(atlas.day.folkloreDate.epochDay * 86_400_000).getUTCDate(),
});

/** The night homes stay up for, if this is one. */
export const vigilNow = (atlas: AtlasState) =>
  vigilOf(atlas.day.season?.vigils, cityClock(atlas), atlas.day.emojiDate.preview);

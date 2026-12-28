/** The time of day the map is lit for, and all that follows from it. */

import {
  CROP_STAGES,
  cropStageAt,
  daysAhead,
  dismissalNow,
  epochDay,
  harvestAt,
  occurrence as dateOccurrence,
  resolveSeason,
  seasonMoment,
  windowShares,
} from '@atlas/shared';
import { cropTint } from '../glyphs/select';
import { atCityMinutes, cityTime } from '../life/clock';
import { activityChanged, activityLevels, rainedOn, windowShareUniform } from '../life/config';
import { GOLDEN, goldenAltitude, goldenMinutes } from '../life/golden';
import { GRAY, grayAt } from '../life/gray-days';
import { lampDayOf } from '../life/lamp-day';
import { moonCast, moonlight } from '../life/moon';
import { liveProgress } from '../life/procession';
import { RAIN_LEVEL, riverWhile } from '../life/river-look';
import { roomSpell } from '../life/rooms';
import { RAINS, SHOWERS, showersBetween, skyUnder } from '../life/showers';
import { cloudCover, FOG, moonThrough, morningMist, nightFog, SKY } from '../life/sky';
import { daylight as daylightAt, solarPosition, sunGlint } from '../life/sun';
import { prevailingWind, windStrength } from '../life/wind';
import { yearAt } from '../life/year';
import { stillDue } from '../pacing';
import { FALL } from '../sunlight';
import { ringBells } from './bells';
import { nightCame, sharedTime, updateSeason, vigilNow } from './day';
import { eventRun } from './events';
import { classesNow } from './gatherings';
import { clearLifePointer } from './pointer';
import { askForHills, rainOverMountain } from './slopes';
import type { AtlasState } from './state';
import { inPast } from './timeline';
import { viewBounds } from './view';
import { falling, passingShower, skyNow, storming } from './weather';
import { daysOn, turnNature, YEAR_MS } from './year';

/** How far back the showers are known to whoever dries palay, s: a day of it. */
const PALAY_DAY = 9 * 60 * 60;

/** How often the sun's position is worked out again. */
const SUN_MS = 1000;

/** The hour of a story, and of a year before the map's own, minutes past midnight. */
const TOLD_AT = { day: 10 * 60, night: 21 * 60 };

/** The moon of another year's nights, 0–1: nobody noted how it stood, and tonight's isn't it. */
const TOLD_MOON = 0.5;

export const updateSun = (atlas: AtlasState, at: number) => {
  const { day, people, timeline, weather, options, sky, year } = atlas;
  const golden =
    atlas.life.time === 'sunrise' || atlas.life.time === 'sunset' ? atlas.life.time : undefined;
  if (atlas.reducedMotion) day.sunPlayed = GOLDEN.seconds;
  const plays = golden && day.sunPlayed < GOLDEN.seconds;
  // While it plays, as often as the ground can be drawn for it.
  if (plays ? !stillDue(at, day.lastSun, atlas.pace.stillCostMs) : at - day.lastSun < SUN_MS)
    return;
  // What nobody saw, in a hidden tab, is still to come.
  day.sunPlayed += Math.min(0.5, (at - day.lastSun) / 1000);
  day.lastSun = at;
  updateSeason(atlas);
  // A procession under way by its schedule, when the map follows the real clock.
  let live: { id: string; progress: number } | undefined;
  let occurrence: string | undefined;
  let duration = 1;
  if (atlas.life.time === 'live' && !inPast(atlas)) {
    for (const route of atlas.events.processions) {
      const date = atlas.now();
      const progress = liveProgress(route.schedule, date);
      if (progress !== undefined) {
        const local = cityTime(date, { ...atlas.zone, timezone: route.schedule.timezone });
        occurrence = `${route.id}/${local.year}`;
        duration = route.schedule.duration_min * 60;
        live = { id: route.id, progress };
        break;
      }
    }
  }
  if (occurrence !== day.liveOccurrence) {
    clearLifePointer(atlas);
    people.livePause.reset();
    day.liveOccurrence = occurrence;
  }
  if (live && occurrence)
    live.progress = people.livePause.progress(
      occurrence,
      live.progress,
      duration,
      people.lifePause.pausedSeconds(at),
    );
  else people.livePause.reset();
  people.host.setLive(live?.id, live?.progress, occurrence);
  // The moment the map shows: now, or today at the fixed time in the city. What the clock says now
  // is nothing to another year: that has its day, and a story the day or the night it was. A season
  // that is picked has its best day, but for what goes on just now, and an event that plays again its own.
  const real = cityTime(atlas.now(), atlas.zone);
  const playedTime = eventRun(atlas).run?.time;
  const told = timeline.playbill.story;
  const pickedDay =
    atlas.life.day && !told && !live && !inPast(atlas)
      ? atlas.life.day
      : day.season && day.season.id === atlas.life.season && !told && !live
        ? seasonMoment(day.season, real.day)
        : undefined;
  const daysAway = pickedDay === undefined ? 0 : pickedDay - real.day;
  const sunDay = atCityMinutes(atlas.now(), atlas.zone, real.minutes, daysAway);
  const goldenAt = (altitude: number) =>
    goldenMinutes(golden!, altitude, sunDay, atlas.zone, atlas.camera.lng, atlas.camera.lat);
  const hour = golden
    ? goldenAt(GOLDEN[golden][1])
    : typeof atlas.life.time === 'number'
      ? atlas.life.time
      : told || inPast(atlas)
        ? TOLD_AT[(told?.night ?? 0) > 0.5 ? 'night' : 'day']
        : undefined;
  const moment = playedTime
    ? new Date(playedTime.instantMs)
    : hour === undefined && !daysAway
      ? atlas.now()
      : atCityMinutes(atlas.now(), atlas.zone, hour ?? real.minutes, daysAway);
  day.moment = moment;
  const local = cityTime(moment, atlas.zone);
  // Only the sun moves as it plays: people, shops and the sky have the hour that it comes to.
  const position = solarPosition(
    plays && !playedTime
      ? atCityMinutes(
          atlas.now(),
          atlas.zone,
          goldenAt(goldenAltitude(golden, day.sunPlayed)),
          daysAway,
        )
      : moment,
    atlas.camera.lng,
    atlas.camera.lat,
  );
  const next = daylightAt(position.altitude);
  day.cityMonth = local.month;
  day.realMonth = real.month;
  // An event that is played has a day of its own.
  day.weatherMonth = playedTime ? day.cityMonth : (atlas.life.month ?? day.cityMonth);
  const storm = storming(atlas);
  weather.stormy = storm;
  weather.stormSince = storm ? (weather.stormSince ?? sharedTime(atlas)) : undefined;
  // A shower keeps to the real clock, whatever hour the map shows, so it always comes and goes.
  // None passes over a story, which has the weather of its own day.
  // Gray days are left out of it: whoever picks a sunrise or a sunset wants to see that.
  const nextGray =
    storm || told
      ? 0
      : atlas.life.rain === 'overcast'
        ? 1
        : atlas.life.rain === 'live' && !golden
          ? grayAt(options.climate, playedTime ? undefined : atlas.life.month, local, sky.seed)
          : 0;
  const sunny = position.altitude > SHOWERS.sun && nextGray < 0.5;
  const passing =
    storm || atlas.reducedMotion || timeline.playbill.story
      ? undefined
      : passingShower(atlas, atlas.now(), sunny);
  const slot = Math.floor(sharedTime(atlas) / SHOWERS.slot);
  if (
    (slot !== weather.downpours?.slot || day.weatherMonth !== weather.downpours.month) &&
    options.climate?.crops?.rice?.harvest
  )
    weather.downpours = {
      slot,
      month: day.weatherMonth,
      showers: showersBetween(
        sharedTime(atlas) - PALAY_DAY,
        sharedTime(atlas) + SHOWERS.slot,
        sky.seed,
        weather.showerChanceAt,
        weather.rainKindAt,
      ),
    };
  const before = skyNow(atlas);
  weather.shower = passing;
  const showery = passing?.clouds ?? 0;
  const gathered = Math.max(showery, nextGray);
  const closed = storm || told?.acts.some(({ kind }) => kind === 'storm');
  const nextCover = closed ? 1 : skyUnder(passing, cloudCover(moment, sky.seed, gathered, next));
  const nextLampDay = lampDayOf(
    next,
    !!closed,
    Math.max(passing ? showery * RAINS[passing.kind].gloom : 0, nextGray * GRAY.gloom),
  );
  const { lng, lat } = atlas.camera;
  const unknown = told || inPast(atlas);
  const nextMoon = (unknown ? TOLD_MOON : moonlight(moment, lng, lat)) * moonThrough(nextCover);
  const nextCast = unknown ? undefined : moonCast(moment, lng, lat, position.altitude, nextCover);
  // The day of what grows: the event's, or today, or in the middle of the month that is asked for.
  const shownDay = atlas.life.month ? { month: atlas.life.month, day: 15 } : day.cropPreview;
  const { year: growingYear } = playedTime ? local : real;
  const growing =
    (playedTime ? local.day : ((shownDay && dateOccurrence(real.year, shownDay)) ?? real.day)) -
    epochDay(growingYear, 1, 1);
  day.cropCalendar = { crops: options.climate?.crops, year: growingYear, dayOfYear: growing };
  day.crop = cropStageAt(day.cropCalendar.crops, growingYear, growing);
  const grown = yearAt(options.climate, growingYear, growing);
  const rush = rainOverMountain(atlas, weather.stormSince, !!told);
  year.monthRiver = riverWhile(grown.river, eventRun(atlas).route?.kind, !!told);
  // As high in the dry months as in the wet ones: it has further to go then.
  const river = year.monthRiver + (RAIN_LEVEL - year.monthRiver) * rush;
  // An event that is played again has a day of its own, and its street works are of that.
  // A season's day that has just gone by is no year ahead.
  const over = daysAway < 0 && atlas.life.month === local.month;
  const ahead =
    atlas.life.month && !playedTime && !over ? daysAhead(atlas.life.month, real.month) : 0;
  year.worksDay = playedTime ? local.day : real.day;
  if (ahead !== year.leap.to) {
    const flies = year.natureSet && !atlas.reducedMotion && !playedTime;
    year.leap = { from: daysOn(atlas, at), to: ahead, at: flies ? at : -Infinity };
  }
  turnNature(atlas, { ...grown, river, rush, own: year.monthRiver }, at);
  const stage = day.crop ? CROP_STAGES.indexOf(day.crop.stage) : -1;
  // A field has no look between two, so it takes the next one halfway to a month that is picked.
  if (
    (!year.turning || at - year.turning.at >= YEAR_MS / 2) &&
    (stage !== (day.cropPass?.stage ?? -1) ||
      Math.abs((day.crop?.progress ?? 0) - (day.cropPass?.progress ?? 0)) > 0.002)
  ) {
    day.cropPass = day.crop ? { stage, progress: day.crop.progress, ...cropTint(stage) } : null;
    atlas.drawDirty = true;
  }
  day.folkloreDate = {
    epochDay: local.day,
    ...(atlas.life.season !== 'auto' &&
    options.cityLife?.seasons?.some((s) => s.id === atlas.life.season) &&
    (!playedTime || day.season?.id === atlas.life.season)
      ? { preview: atlas.life.season }
      : {}),
  };
  const automatic = resolveSeason(options.cityLife?.seasons, 'auto', real.year, real.day);
  day.emojiDate = {
    epochDay: local.day,
    weekday: local.weekday,
    ...(day.weatherMonth !== day.cityMonth && { month: day.weatherMonth }),
    // Its clock stands still at the best hour, so it is looked at, not lived: also on its own days.
    preview:
      !!day.season &&
      atlas.life.season !== 'auto' &&
      atlas.life.season === day.season.id &&
      (day.season.id !== automatic?.id ||
        (pickedDay !== undefined && hour !== undefined && !playedTime)),
  };
  day.emojiSunAltitude = position.altitude;
  day.cityMinutes = local.minutes;
  // None at an hour that the map only shows. In a city that goes by the sun the two seconds don't
  // turn over together: work in the fields would tremble with that.
  const began = Math.floor(atlas.now().getTime() / 1000) - Math.round(real.minutes * 60);
  if (hour !== undefined || playedTime) day.midnight = undefined;
  else if (Math.abs(began - (day.midnight ?? Infinity)) > 1) day.midnight = began;
  day.cityWeekday = local.weekday;
  ringBells(atlas, local, at);
  const classes = classesNow(atlas);
  day.dismissal = dismissalNow({ ...local, classes }, options.cityLife);
  day.cityDay = real.day;
  const nextActivity = activityLevels(
    next,
    {
      minutes: local.minutes,
      weekday: local.weekday,
      classes,
      life: options.cityLife,
      crop: day.crop,
      harvest: harvestAt(
        day.crop,
        options.climate?.crops?.rice?.harvest,
        local.minutes,
        options.climate?.crops?.rice?.stagger,
      ),
    },
    day.season,
  );
  // Shadows follow the sun while it is up.
  const nextSun = position.altitude > 0 ? position : null;
  const moved = activityChanged(nextActivity, day.fairActivity);
  const months = options.climate?.mist?.months;
  const shownAt =
    day.weatherMonth === day.cityMonth ? local : { ...local, month: day.weatherMonth };
  const mistNow = (band?: typeof FOG) =>
    (1 - showery) * morningMist(months, shownAt, position.altitude, sky.seed, storm, band);
  const nextMist = mistNow();
  if (Math.abs(nextMist - day.mist) > SKY.dirtyCover || (nextMist === 0 && day.mist !== 0)) {
    day.mist = nextMist;
    atlas.drawDirty = true;
  }
  const nextGlint = sunGlint(position.altitude);
  if (Math.abs(nextGlint - day.glint) > 0.001) {
    day.glint = nextGlint;
    atlas.drawDirty = true;
  }
  // Always the latest too, so that no two windows on the screen need to go dark at once.
  day.windowShare = windowShareUniform(
    windowShares(local.minutes, options.cityLife, vigilNow(atlas)),
  );
  if (day.windowShare.some((share, i) => Math.abs(share - day.windowsDrawn[i]!) > 0.001)) {
    day.windowsDrawn = day.windowShare;
    atlas.drawDirty = true;
  }
  day.windowSpell = atlas.reducedMotion ? 0 : roomSpell(atlas.now());
  const prevailing = prevailingWind(atlas.life.wind, options.climate, day.cityMonth);
  const slopes = {
    month: day.cityMonth,
    minutes: local.minutes,
    sun: position,
    daylight: next,
    moon: nextMoon,
    gathered: closed ? 1 : gathered,
    river: year.monthRiver,
    seconds: sharedTime(atlas),
    wind: { from: prevailing.from, strength: windStrength(prevailing) },
    foggy: atlas.slopes.mountain ? nightFog(months, shownAt, sky.seed, storm) : 0,
  };
  if (atlas.slopes.mountain?.sky(slopes, atlas.reducedMotion)) atlas.drawDirty = true;
  askForHills(atlas);
  // Always the latest, so that it burns off character by character. What comes down from the
  // mountain by night has gathered there before.
  day.fog = Math.max(mistNow(FOG), atlas.slopes.mountain?.pooled ?? 0);
  if (Math.abs(day.fog - day.fogDrawn) > SKY.dirtyCover || (day.fog === 0 && day.fogDrawn !== 0)) {
    day.fogDrawn = day.fog;
    atlas.drawDirty = true;
  }
  const spoken =
    !told &&
    !atlas.travel.flight &&
    atlas.slopes.mountain?.speaking(viewBounds(atlas), atlas.camera);
  if (spoken) atlas.answers.touches?.add([spoken], at);
  if (
    moved ||
    Math.abs(next - day.daylight) > 0.001 ||
    Math.abs(nextLampDay - day.lampDay) > 0.001 ||
    Math.abs(nextMoon - day.moon) > 0.001 ||
    Math.abs((nextCast?.shade ?? 0) - (day.moonCast?.shade ?? 0)) > SKY.dirtyCover ||
    !nextCast !== !day.moonCast ||
    Math.abs((nextCast?.azimuth ?? 0) - (day.moonCast?.azimuth ?? 0)) > FALL.step ||
    Math.abs((nextCast?.altitude ?? 0) - (day.moonCast?.altitude ?? 0)) > FALL.step ||
    Math.abs(nextGray - day.gray) > SKY.dirtyCover ||
    (nextGray === 0 && day.gray !== 0) ||
    Math.abs(nextCover - day.cover) > SKY.dirtyCover ||
    (nextCover === 1 && day.cover !== 1) ||
    Math.abs((nextSun?.azimuth ?? 0) - (day.sun?.azimuth ?? 0)) > 0.01 ||
    Math.abs((nextSun?.altitude ?? 0) - (day.sun?.altitude ?? 0)) > 0.01 ||
    !nextSun !== !day.sun
  ) {
    const dark = nightCame(atlas);
    day.daylight = next;
    day.lampDay = nextLampDay;
    if (nightCame(atlas) !== dark) atlas.emit('darkchange', !dark);
    day.moon = nextMoon;
    day.moonCast = nextCast;
    day.cover = nextCover;
    day.gray = nextGray;
    day.fairActivity = nextActivity;
    day.activity = rainedOn(day.fairActivity, atlas.lights.soaking);
    day.sun = nextSun;
    day.sunAt = position;
    atlas.drawDirty = true;
  }
  if (skyNow(atlas) !== before) atlas.emit('showerchange', !!falling(atlas));
};

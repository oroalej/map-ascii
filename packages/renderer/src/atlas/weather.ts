import type { RainKind } from '@atlas/shared';
import { isFocused } from '../focus';
import { windFrom } from '../glyphs/select';
import { cityTime } from '../life/clock';
import { type CloudsNow, cloudSeason } from '../life/cloud-looks';
import { dustSeason, stepDust, stepWashed, type Washed } from '../life/dust';
import { LOT, type LotsNow } from '../life/empty-lots';
import { carryGusts } from '../life/gusts';
import { glowOf, isSeen, LIGHTNING, strikeAt, type Strike } from '../life/lightning';
import { type Mud, MUD, openMud, stepMud } from '../life/mud';
import { feltRain, stepWetness, type Wetness } from '../life/rain';
import type { RainFront } from '../life/rain-front';
import { type Flow, stepFlow } from '../life/runoff';
import {
  chosenRain,
  type Downpour,
  gloomOf,
  rainKindOf,
  type Shower,
  showerAt,
  showerChance,
  SHOWERS,
  showersBetween,
} from '../life/showers';
import { creptFog, driftClouds, type Meters, MIST, SAME_CLOUDS, SKY, skyGrid } from '../life/sky';
import {
  prevailingWind,
  rainFor,
  stillWind,
  vane,
  WIND_PRESETS,
  windAt,
  windForce,
  type WindNow,
  windVane,
} from '../life/wind';
import { easing } from '../math';
import type { Weather } from '../passes';
import { fogLies, lampsDay, sharedTime } from './day';
import { soak } from './lights';
import { cursorRipplesEnabled } from './pointer';
import { rainedOn, stepRainFront } from './rain-front';
import { cloudDetail, cloudShadows, fishLeap } from './reads';
import { shadeHere } from './slopes';
import { type AtlasState, lifeRunning } from './state';
import { askForRunoff, floodHere, stepSights, strikeDown, stepWaters } from './storm';
import { inPast } from './timeline';
import { groundAt } from './view';
import { daysOn } from './year';

/** Seconds in which the sky has closed or cleared most of the way. */
const SKY_EASES = 1.5;
const dropVane = () => vane<RainKind>((one, other) => one === other);

/** Wind, showers and storms, and how wet, dusty and muddy they leave the city. */
export class WeatherState {
  cloudOffset: Meters = [0, 0];
  mistOffset: Meters = [0, 0];
  gustOffset: Meters = [0, 0];
  wetness: Wetness | undefined;

  /** How much of the dirt roads' dust the last rain has left, 0-1 (life/dust.ts). */
  dust: number | undefined;

  /** Where the visitor's little clouds have washed it off. */
  washed: readonly Washed[] = [];

  /** How deep its dirt roads are in mud, in a city that has some (life/mud.ts). */
  dirtMud: Mud | undefined;

  /** The shower about now, if any (kept by `updateSun`). */
  shower: Shower | undefined;

  /** The showers since the morning and the next one, for whoever dries palay (`updateSun`). */
  downpours: { slot: number; month: number; showers: readonly Downpour[] } | undefined;
  lastCloudAt = performance.now();

  /** When the rain and the streets last moved on, which they also do while nobody watches. */
  wetAt: number;

  /** How full the streams in the streets run, and since when. */
  flow: Flow | undefined;

  /**
   * The wind at `time` seconds in world axes (x east, y south), which are the grid's (the map is
   * north-up): the season's (or the chosen strength), veering and breathing; still with reduced
   * motion.
   */
  readonly vane = windVane();
  readonly force = windForce();

  /** How far the sky has closed, and how gray it is: the clouds take their time when another weather is picked. */
  readonly cover = easing(SKY_EASES);
  readonly gray = easing(SKY_EASES);

  /** The clouds of the month (life/cloud-looks.ts), as `stepSky` last had them. */
  readonly cloudsIn: ReturnType<typeof cloudSeason>;
  clouds: CloudsNow = { base: SAME_CLOUDS, share: 1 };

  /** `wetness` of the city and of the slopes: whoever flies from one to the other leaves it there. */
  cityWet: Wetness | undefined;
  slopesWet: Wetness | undefined;

  /** The edge of a hard rain while it still sweeps over the view (life/rain-front.ts). */
  front: RainFront | undefined;

  /** The kind of rain that falls in the city, or fell last, until its last drop is down. */
  fell: RainKind | undefined;

  /** The same where the view is: what comes down on the mountain pours. */
  raining: RainKind | undefined;

  /** One kind of drops is gone before those of another come, while it rains on. */
  drops = dropVane();

  /** How bright it was in the last frame, and the last strike that lit the map in the visitor's sight. */
  flash = 0;
  struck: number | undefined;
  stormy = false;

  /** When the storm began, shared seconds: with everybody home the work in the fields stays as it is. */
  stormSince: number | undefined;

  /** `showerChanceAt` for whoever is given it, the same each time. */
  readonly showerChanceAt: (at: Date) => number;

  /** `rainKindAt` for whoever is given it, the same each time. */
  readonly rainKindAt: (at: Date, roll: number) => 'drizzle' | 'steady' | 'downpour' | 'sunshower';

  constructor(atlas: AtlasState) {
    this.wetAt = this.lastCloudAt;
    this.cloudsIn = cloudSeason(atlas.options.climate);
    this.showerChanceAt = (at) => showerChanceAt(atlas, at);
    this.rainKindAt = (at, roll) => rainKindAt(atlas, at, roll);
  }
}

export const worldWind = (atlas: AtlasState, time: number): WindNow => {
  const prevailing = prevailingWind(atlas.life.wind, atlas.options.climate, atlas.day.weatherMonth);
  if (atlas.reducedMotion) return stillWind(prevailing);
  const { base, share } = atlas.weather.vane(prevailing, time);
  const force = atlas.weather.force(WIND_PRESETS[base.strength], time);
  const wind = windAt(time, base, atlas.weather.shower, force);
  return { ...wind, strength: share * wind.strength };
};

/** Which way the season's wind piles fallen leaves up along the curbs of today's streets, if it may. */
export const leavesLie = (atlas: AtlasState) =>
  atlas.knobs.groundWind && !inPast(atlas)
    ? stillWind(prevailingWind(atlas.life.wind, atlas.options.climate, atlas.day.cityMonth)).dir
    : undefined;

export const windNow = (atlas: AtlasState) =>
  worldWind(atlas, (performance.now() - atlas.start) / 1000);

/** How far the fields' fog has crept by now; with reduced motion, by when the day began. */
/** The day the empty lots go by, and which of them were cut before the visitor's eyes lately. */
export const lotsNow = (atlas: AtlasState, now: number): LotsNow | undefined => {
  if (inPast(atlas)) return undefined;
  const day = atlas.day.folkloreDate.epochDay + daysOn(atlas, now);
  const cuts = atlas.wild.wildlife?.lots.cuts.filter((cut) => Math.abs(cut.day - day) <= LOT.lies);
  return { day, cuts: cuts ?? [] };
};

export const fogOffset = (atlas: AtlasState): Meters => {
  const { from } = prevailingWind(atlas.life.wind, atlas.options.climate, atlas.day.weatherMonth);
  return creptFog(
    atlas.reducedMotion ? atlas.day.cityDay * 86400 : atlas.now().getTime() / 1000,
    windFrom(from),
  );
};

/**
 * How hard it should rain on the city now: in a storm (the chosen or the season's) or a passing
 * shower; never with reduced motion.
 */
export const cityRain = (atlas: AtlasState): number =>
  rainFor(
    prevailingWind(atlas.life.wind, atlas.options.climate, atlas.day.weatherMonth),
    atlas.reducedMotion,
    atlas.weather.shower,
  );

/** What kind of rain the passing shower brings now, or the visitor's. */
export const falling = (atlas: AtlasState) =>
  atlas.weather.shower?.rain ? atlas.weather.shower.kind : undefined;

/** The same for whoever tells the visitor, with a dry gray day besides. */
export const skyNow = (atlas: AtlasState) =>
  falling(atlas) ?? (atlas.day.gray > 0.5 && atlas.day.sun ? 'overcast' : undefined);

/** The shower there is at `at`, while the wind is live, or the rain the visitor picked. */
export const passingShower = (atlas: AtlasState, at: Date, sunny = true): Shower | undefined =>
  atlas.life.rain === 'none' || atlas.life.rain === 'overcast'
    ? undefined
    : atlas.life.rain !== 'live'
      ? chosenRain(atlas.life.rain, sunny)
      : atlas.life.wind === 'live'
        ? showerAt(
            at,
            atlas.sky.seed,
            atlas.weather.showerChanceAt,
            atlas.weather.rainKindAt,
            sunny,
          )
        : undefined;

/** The month whose showers a slot has that starts then: the picked one, or its own. */
const showerMonth = (atlas: AtlasState, at: Date) =>
  atlas.day.weatherMonth === atlas.day.realMonth
    ? cityTime(at, atlas.zone).month
    : atlas.day.weatherMonth;

/** How likely it is to have a shower, and what kind. */
export const showerChanceAt = (atlas: AtlasState, at: Date) =>
  showerChance(atlas.options.climate?.showers, showerMonth(atlas, at));

const rainKindAt = (atlas: AtlasState, at: Date, roll: number) =>
  rainKindOf(atlas.options.climate?.showers, showerMonth(atlas, at), roll);

/** The same where the view is: also on the mountain's slopes, once it is close up on them. */
export const currentRain = (atlas: AtlasState): number =>
  Math.max(cityRain(atlas), atlas.slopes.mountain?.rainCloseUp(atlas.camera) ?? 0);

const stepWet = (atlas: AtlasState, seconds: number, wind?: WindNow): Wetness => {
  const { weather, day, slopes } = atlas;
  const rain = cityRain(atlas);
  // Under a little cloud as well, the dry patches stay as the wind had them when it came, until the
  // city's own rain begins.
  const begins = rain > 0 && !weather.cityWet?.wet;
  const blows = atlas.answers.showers.length && !begins ? undefined : wind;
  weather.cityWet = stepWetness(weather.cityWet, rain, seconds, day.daylight, blows);
  weather.slopesWet = stepWetness(
    weather.slopesWet,
    slopes.mountain?.pour.rain ?? 0,
    seconds,
    day.daylight,
    blows,
  );
  if (rain > 0) weather.fell = storming(atlas) ? 'downpour' : falling(atlas);
  else if (!weather.cityWet.rain) weather.fell = undefined;
  const wet = weather.slopesWet.wet * (slopes.mountain?.closeUp(atlas.camera) ?? 0);
  const there = slopes.mountain?.rainCloseUp(atlas.camera) ?? 0;
  weather.raining = there > weather.cityWet.rain ? 'downpour' : weather.fell;
  const { under, fall } = wet > weather.cityWet.wet ? weather.slopesWet : weather.cityWet;
  return {
    rain: Math.max(weather.cityWet.rain, there),
    wet: Math.max(weather.cityWet.wet, wet),
    under,
    fall,
  };
};

/** Whether it storms: the visitor chose it, or it is the season's wind. */
export const storming = (atlas: AtlasState): boolean =>
  prevailingWind(atlas.life.wind, atlas.options.climate, atlas.day.weatherMonth).strength ===
  'storm';

/**
 * The storm's last lightning, by the real clock whatever hour the map shows. None with reduced
 * motion, and none over a story: one of a typhoon has its own (scenes/lightning.ts), and two at
 * once could flash more often than is safe.
 */
export const lightning = (atlas: AtlasState, ahead = 0): Strike | undefined =>
  (!atlas.reducedMotion && atlas.strikes.now(performance.now(), ahead)) ||
  unhidden(atlas, stormStrike(atlas, ahead), performance.now() + ahead);
/** Not one that began while a visitor's was on: it would light up halfway through, and sooner than anything expects. */
const unhidden = ({ strikes }: AtlasState, strike: Strike | undefined, now: number) =>
  strike && !strikes.hides(now - 1000 * strike.since) ? strike : undefined;
/** The same, but none that a visitor has called down (strikes.ts). */
export const stormStrike = (atlas: AtlasState, ahead = 0): Strike | undefined => {
  if (!storming(atlas) || atlas.reducedMotion || atlas.timeline.playbill.story) return undefined;
  const strike = strikeAt(atlas.now().getTime() + ahead, atlas.sky.seed);
  // One that is seen to come down is heard from there.
  const hit = atlas.storm.bolts?.hit;
  return strike && hit?.id === strike.id ? { ...strike, ...hit.heard } : strike;
};

/**
 * Whether the light of a strike is on the map, or about to be: whatever blinks waits that long, for
 * nothing may brighten more than twice in a second.
 */
export const strikesNow = (atlas: AtlasState, ahead: number = STILL): boolean =>
  (lightning(atlas, 1000 * ahead)?.since ?? Infinity) < ahead + LIGHTNING.calm;
/** So long before a strike nothing blinks any more, s. */
const STILL = 0.7;

/** The one whose thunder Sound and the dogs hear: a strike that nobody saw has none. */
export const thundering = (atlas: AtlasState) => {
  const strike = lightning(atlas);
  return strike?.id === atlas.weather.struck ? strike : undefined;
};

/** How hard it rains on what is in view, and how wet that is, 0-1: nothing yet before the edge of a rain is there. */
export const rainIn = (atlas: AtlasState): { rain: number; wet: number } => {
  const now = rainedOn(atlas) ?? atlas.weather.wetness;
  return { rain: now?.rain ?? currentRain(atlas), wet: now?.wet ?? 0 };
};

/** Whether it rains on whoever is out: from the first drops worth an umbrella to the last. */
export const rainOnLife = (atlas: AtlasState): number => feltRain(rainIn(atlas).rain);

const showerSlot = (atlas: AtlasState) => Math.floor(sharedTime(atlas) / SHOWERS.slot);

/** The mud that the last shower has left by the time the map opens. */
const rainedBefore = (atlas: AtlasState): Mud | undefined => {
  if (atlas.weather.wetness?.rain || atlas.life.wind !== 'live') return undefined;
  const at = sharedTime(atlas);
  const from = at - MUD.dries - SHOWERS.slot;
  return openMud(
    showersBetween(
      from,
      at,
      atlas.sky.seed,
      atlas.weather.showerChanceAt,
      atlas.weather.rainKindAt,
    ),
    at,
  );
};

/** Clouds, rain and the water it leaves, lightning, mist and the mountain, up to now. */
export const stepSky = (atlas: AtlasState, now: number, wind: WindNow, misty: boolean) => {
  const { weather, storm, slopes, pointer, travel } = atlas;
  weather.clouds = weather.cloudsIn(atlas.day.weatherMonth, now / 1000, atlas.reducedMotion);
  if (atlas.watch.watched() && !atlas.reducedMotion)
    weather.cloudOffset = driftClouds(
      weather.cloudOffset,
      wind,
      (now - weather.lastCloudAt) / 1000,
      false,
      weather.clouds.base.speed,
    );
  if (atlas.watch.watched() && !atlas.reducedMotion)
    weather.gustOffset = carryGusts(weather.gustOffset, wind, (now - weather.lastCloudAt) / 1000);
  const drying = Math.max(0, now - weather.wetAt) / 1000;
  const rained = weather.cityWet?.rain;
  weather.wetness = stepWet(atlas, drying, wind);
  stepRainFront(atlas, rained, cityRain(atlas), drying, wind);
  soak(atlas);
  const { rain } = rainIn(atlas);
  weather.dust = stepDust(weather.dust, rain, drying);
  weather.washed = stepWashed(weather.washed, atlas.answers.showers, drying);
  if (atlas.options.unpaved)
    weather.dirtMud = stepMud(
      weather.dirtMud ?? rainedBefore(atlas),
      rain,
      drying,
      showerSlot(atlas),
    );
  weather.wetAt = now;
  stepWaters(atlas, drying);
  // Nobody watches it, or the legend's focus has to stay plain to see: no light then.
  // Nor while the edge of the rain runs over the roofs, whose splashes are bright too.
  const strike =
    !weather.front &&
    atlas.watch.watched() &&
    !isFocused(atlas.focus) &&
    !atlas.mains.wave?.striking
      ? lightning(atlas)
      : undefined;
  const { power } = atlas.mains;
  const calm = Math.max(storm.cuts?.calm ?? 0, power?.calm ?? 0);
  const seen = strike && isSeen(strike, now, calm);
  if (!seen) storm.bolts?.clear();
  // One that a visitor called down is there already.
  else if (weather.struck !== strike.id && !strike.at && strike.since < LIGHTNING.over / 2)
    strikeDown(atlas, strike, now);
  weather.flash = seen ? glowOf(strike, atlas.day.daylight, atlas.camera.zoom) : 0;
  if (weather.flash > 0) {
    weather.struck = strike!.id;
    if (power) power.flashed = now;
  }
  stepSights(atlas, now, drying, wind);
  if (atlas.watch.watched() && !atlas.reducedMotion)
    weather.mistOffset = driftClouds(
      weather.mistOffset,
      wind,
      (now - weather.lastCloudAt) / 1000,
      false,
      MIST.speed,
    );
  weather.flow = stepFlow(weather.flow, rain, drying);
  if (storm.runoff) storm.runoff.flow = weather.flow;
  else askForRunoff(atlas, rain);
  if (atlas.watch.watched() && !atlas.reducedMotion && slopes.mountain) {
    slopes.mountain.step((now - weather.lastCloudAt) / 1000, wind, sharedTime(atlas));
    const parts = pointer.mouseAt && !travel.flight && !travel.ride && !isFocused(atlas.focus);
    slopes.mountain.move(parts ? groundAt(atlas, pointer.mouseAt!) : undefined, now, atlas.camera);
  }
  weather.lastCloudAt = now;
  if (misty && !atlas.reducedMotion)
    atlas.wild.mistTrail?.move(
      pointer.mouseAt && !travel.flight && !travel.ride
        ? groundAt(atlas, pointer.mouseAt)
        : undefined,
      now,
      atlas.camera.zoom,
    );
};

/** The weather as this frame shows it; `told` where it is the wind of a story. */
export const weatherNow = (
  atlas: AtlasState,
  now: number,
  wind: WindNow,
  cursor: Weather['cursorWind'],
  misty: boolean,
  told: boolean,
): Weather => {
  const { weather, year, wild, storm, cells, day, sky, picture } = atlas;
  const { rain, wet, under, fall } = weather.wetness!;
  if (!rain || !weather.raining) weather.drops = dropVane();
  const time = (now - atlas.start) / 1000;
  const drops = weather.raining && weather.drops(weather.raining, time);
  // Nothing glitters where a mountain is in the way of the sun.
  const shaded = shadeHere(atlas);
  return {
    rain,
    gloom: gloomOf(weather.raining, rain),
    kind: weather.raining,
    drops,
    wet,
    under,
    fall,
    flood: floodHere(atlas),
    dust: inPast(atlas) ? undefined : (weather.dust ?? 0) * dustSeason(year.nature),
    washed: weather.washed,
    mud: wild.wildlife?.mud,
    bursts: atlas.answers.showers,
    front: weather.front,
    flash: storming(atlas) || weather.flash > 0 ? weather.flash : undefined,
    year: year.nature,
    shed: storm.sights?.shed,
    littered: told && !!storm.sights?.shed,
    wind,
    gustOffset: weather.gustOffset,
    ripples:
      lifeRunning(atlas) && cells.placement
        ? atlas.pointer.cursorEffects.project(cells.placement, now)
        : [],
    cursorWind: cursor,
    detail: cursorRipplesEnabled(atlas),
    fish: fishLeap(atlas),
    cloudCover: atlas.reducedMotion ? day.cover : weather.cover(day.cover, time),
    gray: atlas.reducedMotion ? day.gray : weather.gray(day.gray, time),
    cloudSeed: sky.seed,
    cloudDetail: cloudDetail(atlas),
    cloudShadows: cloudShadows(atlas),
    clouds: weather.clouds.base,
    cloudOffset: weather.cloudOffset,
    shaded,
    ...(cells.placement?.world ? skyGrid(sky, cells.placement.world) : {}),
    // Off wherever clouds are, and without the world grid its patches are anchored to.
    mist: atlas.knobs.clouds && cells.placement?.world ? day.mist : 0,
    mistOffset: weather.mistOffset,
    fog: atlas.knobs.clouds && cells.placement?.world ? day.fog : 0,
    fogOffset: fogOffset(atlas),
    fogLies: fogLies(atlas),
    mistTrail:
      misty && cells.placement && wild.mistTrail
        ? wild.mistTrail.project(cells.placement, now)
        : [],
    lay: leavesLie(atlas),
    ...(cells.placement &&
      wild.wildlife && { leafWakes: wild.wildlife.leaves.project(cells.placement) }),
    lots: lotsNow(atlas, now),
    mistDetail:
      atlas.knobs.clouds &&
      sky.meters / (2 ** atlas.camera.zoom * atlas.dpr) <=
        SKY.wrap / MIST.fineCells / SKY.detailPixels,
    windowShare: day.windowShare,
    windowSpell: day.windowSpell,
    waterFeatures: atlas.knobs.waterDetail && !picture.programs?.lite,
    sunGlint: atlas.knobs.waterDetail && !picture.programs?.lite ? day.glint * (1 - shaded) : 0,
    lampDay: lampsDay(atlas),
  };
};

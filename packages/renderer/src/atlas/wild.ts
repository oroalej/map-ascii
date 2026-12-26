import type { TideNow } from '@atlas/shared';
import { asciiBox } from '../ascii';
import { characterMeters } from '../characters';
import type { Fields } from '../fields';
import { feltSun } from '../life/gray-days';
import { isHeard } from '../life/bystander';
import { eventGroundAllows, groundForRoute } from '../life/ground-events';
import { gustOverMap } from '../life/gusts';
import type { VisibleAgent } from '../life/simulate';
import type { WindNow } from '../life/wind';
import { metersPerCssPx } from '../passes';
import type { River } from '../river';
import { tiltOf } from '../tilt';
import type { MistTrail, Wildlife } from '../wildlife';
import type { WildScene } from '../wildlife/scene';
import { rollingGust, showBubble } from './answers';
import { lampsDay, sharedTime } from './day';
import { eventRun } from './events';
import { GroundsState } from './grounds';
import { listen } from './noises';
import { type AtlasState, lifeActive } from './state';
import { swollen } from './storm';
import { shownFixtures } from './street';
import { inPast } from './timeline';
import { tiltSeen, view, viewBounds } from './view';
import { currentRain, rainIn, leavesLie, lotsNow } from './weather';
import { species } from './year';

/** Wild animals, the rice fields and the river's own water. */
export class WildState {
  /** The wild animals, and the way the cursor cleared through the mist (wildlife/). */
  wildlife: Wildlife | undefined;
  mistTrail: MistTrail | undefined;

  /** The light, the current and the boats' waves on the water (river/), drawn on the city of today. */
  water: River | undefined;

  /** What was last said of its tide (`tidechange`). */
  tideTold: TideNow | null = null;

  /** The rice fields, for a city that has them (fields/). */
  fields: Fields | undefined;

  /** The golf courses and ponds that no map has (grounds/). */
  readonly grounds = new GroundsState();
}

/** When crews are out on the river, minutes past midnight. */
const WORKS = { from: 6 * 60 + 30, to: 17 * 60 } as const;
/** How long the river itself says that it turns round, s. */
const TIDE_SAYS = 3.5;

/** What the wild animals and the rice fields go by, for a cursor there (wildlife/scene.ts). */
const wildScene = (
  atlas: AtlasState,
  agents: VisibleAgent[],
  cursor: readonly [number, number] | undefined,
): WildScene => {
  const { people, year, day, weather } = atlas;
  const perPx = metersPerCssPx(atlas.camera) / atlas.dpr;
  const [wide, tall] = asciiBox(atlas.camera.zoom, atlas.dpr);
  const crowd = people.drawnLife?.throngRun;
  const event = crowd && atlas.events.processions.find(({ id }) => id === crowd.id);
  const ground = event && groundForRoute(event);
  return {
    clock: people.lifePause.time,
    time: sharedTime(atlas),
    drawn: people.glide?.drawnClock ?? people.drawnLife?.signalClock,
    zoom: atlas.camera.zoom,
    tilt: atlas.tilt ? tiltOf(atlas.tilt, view(atlas)) : undefined,
    bounds: viewBounds(atlas),
    wide: wide * perPx,
    tall: tall * perPx,
    agents,
    cursor,
    tiles: people.lifeInputs,
    river: year.restRiver,
    rush: year.nature.rush,
    swell: swollen(atlas),
    moment: day.moment,
    current: watered(atlas)?.current,
    rivers: watered(atlas)?.rivers,
    heaves: watered(atlas)?.heaves,
    read: atlas.reads.classRead,
    fixtures: shownFixtures(atlas),
    lit: atlas.lights.lampsShown,
    burns: (lamp) => !!atlas.mains.power?.burning(lamp, lampsDay(atlas)),
    flights: {
      months: atlas.options.climate?.termites?.months,
      month: atlas.life.month ?? day.cityMonth,
      chosen: !!atlas.life.month,
      day: day.cityDay,
      seed: atlas.sky.seed,
    },
    sunAltitude: feltSun(day.emojiSunAltitude ?? 90, day.gray),
    minutes: day.cityMinutes,
    ...rainIn(atlas),
    mud: weather.dirtMud,
    showers: atlas.answers.showers,
    front: rollingGust(atlas, performance.now()),
    crowded: ground && ((at) => eventGroundAllows(ground, [[...at]])),
    year: year.nature,
    trees: atlas.cells.crownTiles,
    ...(atlas.modules.surfaces && { species: species(atlas) }),
    lay: leavesLie(atlas),
    // Where the streets are not drawn, the lots along them aren't either.
    lotDay: atlas.picture.programs?.roads && lotsNow(atlas, performance.now())?.day,
    roosts: !!atlas.options.climate?.trees?.old?.roosts,
    quarters: atlas.tileCache.source.quarters,
    swallows: year.nature.swallows,
    crowd: atlas.knobs.crowd,
    past: inPast(atlas),
    quiet: !!atlas.timeline.playbill.story?.quiet,
  };
};

/** The frame's agents with those of the fields after them, and then the wild ones. */
export const withWildlife = (
  atlas: AtlasState,
  agents: VisibleAgent[],
  cursor: readonly [number, number] | undefined,
  wind: WindNow,
) => {
  const { weather, wild, people } = atlas;
  let all = agents;
  const gust = gustOverMap({ anchor: atlas.sky, offset: weather.gustOffset }, wind);
  // In the past the farmland has its plain rows, and nobody goes about in a quiet story.
  if (inPast(atlas) || atlas.timeline.playbill.story?.quiet) wild.fields?.clear();
  else if (wild.fields)
    all = wild.fields.update({
      ...wildScene(atlas, all, cursor),
      wind,
      gust,
      storm: weather.stormy,
      leans: !!tiltSeen(atlas),
    });
  // The waves of the boats, before what floats is rocked by them.
  if (watered(atlas)) wild.water!.update(wildScene(atlas, all, cursor));
  else wild.water?.clear();
  // The wild ones know those of the fields as they do everyone else: an egret goes with a plow as well.
  const grounds = wild.grounds.now(atlas);
  // In a storm their work stays as it is (`stormSince`), like that of the rice fields.
  if (grounds)
    all = grounds.update({ ...wildScene(atlas, all, cursor), wind, gust, midnight: atlas.day.midnight, storm: weather.stormy, time: weather.stormSince ?? sharedTime(atlas) }); // prettier-ignore
  else wild.grounds.clear();
  if (wild.wildlife)
    all = wild.wildlife.update({
      ...wildScene(atlas, all, cursor),
      wind,
      gust,
      noises: listen(atlas, agents),
    });
  for (const cues of [wild.fields?.cues, wild.water?.cues, wild.wildlife?.cues, grounds?.cues])
    for (const cue of cues ?? []) {
      atlas.emit('cue', cue);
      if (isHeard(cue) && people.heard.length < 4) people.heard.push(cue);
    }
  return all;
};

export const loadWildlife = (atlas: AtlasState) =>
  void import('../wildlife').then(
    (wild) => {
      atlas.wild.wildlife = new wild.Wildlife();
      atlas.wild.mistTrail = new wild.MistTrail();
    },
    // The map does without.
    () => {},
  );

export const watered = (atlas: AtlasState) =>
  inPast(atlas) || atlas.timeline.playbill.story ? undefined : atlas.wild.water;

/**
 * How low the rivers lie on a map that leans, and who is on them.
 */
export const riverUnder = (atlas: AtlasState) => {
  const now = watered(atlas);
  if (!now) return undefined;
  const { heaves, onRiver, posts } = now;
  return { heaves, onRiver, posts, sunk: now.lies };
};

/** The rivers' current and the tide, also with Life off or reduced motion: then nothing eases. */
export const flowWater = (atlas: AtlasState) => {
  const { wild, people, day, year } = atlas;
  const now = watered(atlas);
  const { rush } = year.nature;
  const clock = people.lifePause.time;
  now?.flow(
    {
      ...{ clock, moment: day.moment, rush, swell: swollen(atlas), year: year.nature },
      wide: characterMeters(atlas.camera),
      // While a procession goes down the river, its boats and the crowd are drawn flat on it (festive/).
      flush: eventRun(atlas).route?.kind === 'fluvial',
      relief: atlas.slopes.heights,
      hills: atlas.slopes.hills,
      pours: atlas.slopes.mountain?.pour.rain,
      mud: atlas.slopes.mud?.runs
        ? (at) => {
            const mud = atlas.slopes.mud!.gauge([...at], 12);
            return () => mud(sharedTime(atlas));
          }
        : undefined,
      works: day.cityMinutes > WORKS.from && day.cityMinutes < WORKS.to && !currentRain(atlas),
      cleared: eventRun(atlas).route?.kind === 'fluvial',
    },
    !lifeActive(atlas),
  );
  const tide = now?.tide ?? null;
  if (tide === wild.tideTold) return;
  // The river has a word for it as it turns round before the visitor's eyes, either way.
  const turns = !!tide && !!wild.tideTold && (tide === 'turned') !== (wild.tideTold === 'turned');
  const at = turns && lifeActive(atlas) ? now?.tidal : undefined;
  if (at)
    showBubble(atlas, {
      ...{ at, key: 'tide', layer: 'over', seconds: TIDE_SAYS },
      bubble: { subject: 'water', mood: 'turning', from: 0, to: TIDE_SAYS, up: 2 },
    });
  wild.tideTold = tide;
  atlas.emit('tidechange', tide);
};

export const loadWater = (atlas: AtlasState) =>
  void import('../river').then(
    (of) => {
      atlas.wild.water = new of.River(atlas.options.climate?.rivers?.tide);
      atlas.drawDirty = true;
    },
    // The water stays as the ground has it.
    () => {},
  );

export const loadFields = (atlas: AtlasState) => {
  const { climate, bounds, lay: fetched } = atlas.options;
  const crops = climate?.crops;
  if (!crops?.rice) return;
  // Without it they lie straight, rather than not at all.
  const lay = fetched?.().catch(() => undefined);
  void Promise.all([import('../fields'), lay])
    .then(([of, file]) => {
      // Nor does one that cannot be read keep them, or the simulation, from going on.
      const found = of.readable(file);
      atlas.wild.fields = new of.Fields(atlas.sky, crops, undefined, found);
      atlas.drawDirty = true;
      return found && file;
    })
    // Farmland keeps its plain rows.
    .catch(() => undefined)
    .then((found) => {
      if (lay) atlas.people.host.setFarmland([crops, bounds, found]);
    });
};

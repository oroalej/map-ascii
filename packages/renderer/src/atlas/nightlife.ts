import { tablesTaken } from '@atlas/shared';
import { asciiBox } from '../ascii';
import type { VisibleAgent } from '../life/simulate';
import type { Nightlife } from '../nightlife';
import { metersPerCssPx } from '../passes';
import { tiltOf } from '../tilt';
import { type AtlasState, lifeActive } from './state';
import { storming } from './weather';
import { view, viewBounds } from './view';
import { currentRain, worldWind } from './weather';

/** The streets where people sit outside in the evening (nightlife/): fetched as the first evening begins. */
export class NightlifeState {
  all: Nightlife | undefined;
  asked = false;
}

/** From this zoom level on, any of it may be seen. */
const FROM_ZOOM = 17;
/** How long a frame may take over the streets of tiles that are new, ms. */
const FRONTS_MS = 2;

/** The frame's agents, with those at the tables after them. */
export const withNightlife = (atlas: AtlasState, agents: VisibleAgent[]): VisibleAgent[] => {
  const { nightlife, options, day, people, camera } = atlas;
  const streets = options.cityLife?.nightlife;
  if (!streets) return agents;
  const clock = { minutes: day.cityMinutes, weekday: day.cityWeekday };
  const { all } = nightlife;
  // Only in today's city, as those who stroll and drive there. Once the evening is over, whoever is
  // still there carries the tables in.
  const on =
    camera.zoom > FROM_ZOOM &&
    lifeActive(atlas) &&
    atlas.timeline.era === undefined &&
    !atlas.timeline.playbill.story?.quiet &&
    (!!all?.agents.length || streets.some((street) => tablesTaken(street, clock) > 0));
  if (!all) {
    if (!on || nightlife.asked) return agents;
    nightlife.asked = true;
    void import('../nightlife').then(
      ({ Nightlife }) => {
        nightlife.all = new Nightlife(streets);
        atlas.drawDirty = true;
      },
      // The street is as quiet as by day.
      () => {},
    );
    return agents;
  }
  if (!on) {
    all.clear();
    return agents;
  }
  const perPx = metersPerCssPx(camera) / atlas.dpr;
  const [wide, tall] = asciiBox(camera.zoom, atlas.dpr);
  const { vehiclePaints } = atlas.theme;
  all.step({
    ...clock,
    time: people.lifePause.time,
    now: performance.now() / 1000,
    bounds: viewBounds(atlas),
    wide: wide * perPx,
    tall: tall * perPx,
    tiles: people.lifeInputs,
    rain: currentRain(atlas),
    gale: storming(atlas),
    wind: worldWind(atlas, (performance.now() - atlas.start) / 1000),
    leans: !!atlas.tilt && !!tiltOf(atlas.tilt, view(atlas)),
    dark: atlas.mains.isDark,
    budget: FRONTS_MS,
    dialogue: people.moments.dialogue,
    paintOf: (paint) => vehiclePaints[paint]!,
  });
  if (!all.agents.length) return agents;
  for (const cue of all.cues) atlas.emit('cue', cue);
  return [...agents, ...all.agents];
};

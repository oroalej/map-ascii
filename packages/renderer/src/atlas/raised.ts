import type { EmojiMood } from '@atlas/shared';
import { characterMeters } from '../characters';
import { isHeard } from '../life/bystander';
import type { VisibleAgent } from '../life/simulate';
import type { RaisedThing, RaisedThings } from '../raised';
import { tiltOf } from '../tilt';
import { feelAt } from './answers';
import { type AtlasState, lifeActive } from './state';
import { inPast } from './timeline';
import { groundAt, view, viewBounds } from './view';

/** Roofs on columns, walls, gates and building sites (raised/): fetched with the first tilt. */
export class RaisedState {
  all: RaisedThings | undefined;
  asked = false;
}

/** What of it stands now, among those `agents` that are out. */
export const stepRaised = (atlas: AtlasState, agents: readonly VisibleAgent[]) => {
  const { raised, cells } = atlas;
  const leans = !inPast(atlas) && !!tiltOf(atlas.tilt, view(atlas));
  if (!raised.all) {
    if (!leans || raised.asked) return;
    raised.asked = true;
    void import('../raised').then(
      ({ RaisedThings }) => {
        raised.all = new RaisedThings();
        atlas.drawDirty = true;
      },
      // Roofs hang there without their columns.
      () => {},
    );
    return;
  }
  raised.all.step(
    leans && cells.roadLayers
      ? {
          time: atlas.people.lifePause.time,
          minutes: atlas.day.cityMinutes,
          camera: atlas.camera,
          bounds: viewBounds(atlas),
          tiles: cells.roadLayers.tiles,
          agents,
          overgrown: atlas.year.nature.overgrown,
          dark: atlas.mains.isDark,
          peopled: lifeActive(atlas) && !atlas.timeline.playbill.story?.quiet,
        }
      : undefined,
  );
};

/** The frame's agents, with those under the roofs and on the floors after them. */
export const withRaised = (atlas: AtlasState, agents: VisibleAgent[]): VisibleAgent[] => {
  stepRaised(atlas, agents);
  const { all } = atlas.raised;
  if (!all?.agents.length) return agents;
  for (const cue of all.cues) {
    atlas.emit('cue', cue);
    if (isHeard(cue) && atlas.people.heard.length < 4) atlas.people.heard.push(cue);
  }
  return [...agents, ...all.agents];
};

/** The one that is seen at a point of the canvas. */
export const raisedAt = (atlas: AtlasState, point: readonly [number, number]) => {
  const { all } = atlas.raised;
  const seen = all && atlas.modules.tiltRead?.at(point);
  if (!seen?.thing || seen.leaves) return undefined;
  return all!.at(groundAt(atlas, seen.foot), 0.8 + characterMeters(atlas.camera));
};

/** What those near it make of a click on one. */
const FELT: Partial<Record<RaisedThing['of'], readonly EmojiMood[]>> = {
  court: ['basketball', 'happy'],
  pumps: ['thumbs', 'wave'],
  gate: ['curious'],
  wall: ['curious'],
};
/** The visitor knocked at a wall or a gate, or touched what stands under a roof. */
export const pressRaised = (atlas: AtlasState, point: readonly [number, number]) => {
  const thing = raisedAt(atlas, point);
  if (!thing) return false;
  const { of, at } = thing;
  atlas.emit('interact', { kind: 'stands', of, lng: at[0], lat: at[1] });
  const moods = FELT[of];
  if (moods) feelAt(atlas, at, moods, 18, 2);
  return true;
};

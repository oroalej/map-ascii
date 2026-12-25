import { asciiBox } from '../ascii';
import type { LocalTime } from '../life/clock';
import { metersPerCssPx } from '../passes';
import { eventRun } from './events';
import { streetsAround } from './mains';
import type { AtlasState } from './state';
import { inPast } from './timeline';
import { viewBounds } from './view';

/** Church bells that ring are drawn from this zoom on: farther out they are smaller than a character. */
const BELLS_FROM = 16;

/** Rings the church bells that are due, by the time the map shows, and swings those in reach. */
export const ringBells = (atlas: AtlasState, local: LocalTime, at: number) => {
  const { bells, touches } = atlas.answers;
  if (!bells) return;
  // An event that plays again passes its hours in seconds.
  const { run, route } = eventRun(atlas);
  bells.step(local, at, inPast(atlas) || (!!route && !run?.live));
  if (!bells.ringing || atlas.reducedMotion || atlas.camera.zoom < BELLS_FROM) return;
  // Whoever comes back finds them swinging.
  if (!atlas.watch.watched()) return;
  const tall = metersPerCssPx(atlas.camera) * asciiBox(atlas.camera.zoom, 1)[1];
  const swings = bells.swings(streetsAround(atlas), viewBounds(atlas), at, tall);
  if (!swings.length) return;
  touches!.add(swings, at);
  atlas.drawDirty = true;
};

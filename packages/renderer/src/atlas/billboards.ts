import type { Billboards } from '../billboards';
import { characterMeters } from '../characters';
import type { WindNow } from '../life/wind';
import { feelAt } from './answers';
import { type AtlasState, lifeActive } from './state';
import { stormsHere } from './storm';
import { groundAt, viewBounds } from './view';
import { storming } from './weather';

type Point = readonly [number, number];

/** The billboards (billboards/): only a map that leans has any, so they are fetched with the first tilt. */
export class BillboardsState {
  all: Billboards | undefined;
  asked = false;
}

/** What they are like now: they are of our own day, and no story is told with them. */
export const stepBillboards = (
  atlas: AtlasState,
  leans: boolean,
  wind: WindNow | null | undefined,
) => {
  const { options, billboards, weather } = atlas;
  if (!options.billboards?.length || (!leans && !billboards.all)) return;
  if (!billboards.all) {
    if (billboards.asked) return;
    billboards.asked = true;
    void import('../billboards').then(
      ({ Billboards }) => {
        billboards.all = new Billboards(options.billboards!, atlas.sky.seed);
        atlas.drawDirty = true;
      },
      // The highways are without.
      () => {},
    );
    return;
  }
  const heard = billboards.all.step(
    leans && stormsHere(atlas)
      ? {
          time: atlas.people.lifePause.time,
          still: atlas.reducedMotion,
          storm: storming(atlas),
          wind,
          gustOffset: weather.gustOffset,
          anchor: atlas.sky,
          agents: atlas.people.lifeAgents,
          zoom: atlas.camera.zoom,
          bounds: viewBounds(atlas),
          dark: atlas.mains.isDark,
        }
      : undefined,
  );
  if (!lifeActive(atlas)) return;
  for (const { did, at } of heard) {
    atlas.emit('interact', { kind: 'billboard', did, lng: at[0], lat: at[1] });
    if (did === 'tears') feelAt(atlas, at, ['scared'], 24, 2);
    if (did === 'lands') feelAt(atlas, at, ['scared'], 18, 3);
  }
};

/** Whether the legend is to name them. */
export const billboardsSeen = (atlas: AtlasState) =>
  !!atlas.billboards.all?.any && atlas.billboards.all.within(viewBounds(atlas));

/** The one under a point of the canvas: seen there, or standing there. */
export const billboardAt = (atlas: AtlasState, point: Point) => {
  const { all } = atlas.billboards;
  if (!all?.any) return undefined;
  const seen = atlas.modules.tiltRead?.at(point);
  if (seen?.built || seen?.leaves) return undefined;
  const foot = seen?.thing ? seen.foot : point;
  return all.at(groundAt(atlas, foot), atlas.sky, characterMeters(atlas.camera));
};

/** The visitor clicked a billboard: its tarp waves, and whoever is near looks up. */
export const pressBillboard = (atlas: AtlasState, point: Point) => {
  const board = billboardAt(atlas, point);
  if (!board) return false;
  // Where time stands still it would wave until it goes on.
  if (lifeActive(atlas)) atlas.billboards.all!.press(board, atlas.people.lifePause.time);
  const [lng, lat] = board.at;
  atlas.emit('interact', { kind: 'billboard', did: 'flaps', lng, lat });
  feelAt(atlas, board.at, ['curious'], 24, 2);
  atlas.drawDirty = true;
  return true;
};

import type { Billboards } from '../billboards';
import { asciiBox } from '../ascii';
import { characterMeters } from '../characters';
import { metersPerCssPx } from '../grid';
import type { WindNow } from '../life/wind';
import { feelAt } from './answers';
import { type AtlasState, lifeActive } from './state';
import { stormsHere } from './storm';
import { groundAt, viewBounds } from './view';
import { storming } from './weather';

type Point = readonly [number, number];

/** From how much ground to a character on there are no billboards, m; before that they are fetched. */
const FAR = 5;

/** The billboards (billboards/), which are fetched once somebody is so near that they are drawn. */
export class BillboardsState {
  all: Billboards | undefined;
  asked = false;
}

/** How wide and tall a character is over the ground, m. */
export const characterOf = ({ camera }: Pick<AtlasState, 'camera'>): [number, number] => {
  const each = metersPerCssPx(camera);
  const [wide, tall] = asciiBox(camera.zoom, 1);
  return [wide * each, tall * each];
};

/** Whether they are drawn, where there are any: they are of our own day, and no story is told with them. */
export const billboardsShow = (atlas: AtlasState) =>
  characterMeters(atlas.camera) < FAR && stormsHere(atlas);

/** What they are like now. */
export const stepBillboards = (atlas: AtlasState, wind: WindNow | null | undefined) => {
  const { options, billboards, weather } = atlas;
  const near = characterMeters(atlas.camera) < FAR;
  if (!options.billboards?.length || (!near && !billboards.all)) return;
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
    near && stormsHere(atlas)
      ? {
          time: atlas.people.lifePause.time,
          still: atlas.reducedMotion,
          storm: storming(atlas),
          wind,
          gustOffset: weather.gustOffset,
          anchor: atlas.sky,
          agents: atlas.people.lifeAgents,
          zoom: atlas.camera.zoom,
          character: characterOf(atlas),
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
  return all.at(
    groundAt(atlas, foot),
    atlas.sky,
    characterMeters(atlas.camera),
    characterOf(atlas),
  );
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

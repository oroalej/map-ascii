import type { CameraState } from '@atlas/shared';
import { asciiBox } from '../ascii';
import { viewportFor } from '../camera';
import { LIFE_TILE_MIN_ZOOM } from '../life/config';
import type { VisibleAgent } from '../life/simulate';
import { metersPerCssPx } from '../passes';
import type { LampFixture, LampWave, Mains, Power, Wish } from '../power';
import { type Outage, outAt } from '../power/outage';
import type { OutageCrowd } from '../power/people';
import type { FeatureInfo } from '../raster/geometry';
import type { LoadedTile } from '../tile-cache';
import type { TileId } from '../tiles';
import { feelAt, showBubble } from './answers';
import { covered } from './cells';
import { factual } from './clicks';
import { lampsDay } from './day';
import { stepFires } from './fire';
import { cellDev } from './picture';
import { type AtlasState, lifeActive, lifeRunning } from './state';
import { stepCuts, stormsHere } from './storm';
import { wokenFixtures } from './street';
import { inPast } from './timeline';
import { flyTo } from './travel';
import type { FlyOptions } from './types';
import { cssSize, groundAt, viewBounds } from './view';
import { rainOnLife } from './weather';

/** How far beside a streetlight a click may still be, m: they stand every 30 m along a street. */
const LAMP_REACH_M = 5;

/** Streetlights that are switched, traffic lights, and brownouts. */
export class MainsState {
  /** The people of the brownout there is, or was until a moment ago. */
  outageCrowd: OutageCrowd | undefined;

  /** The streetlights someone has switched, and the brownout. It comes with them. */
  power: Power | undefined;

  /** How they come on and go off, street by street. */
  wave: LampWave | undefined;

  /** What `outagechange` last told. */
  toldOut = false;

  /** A brownout that is asked for, until it has begun or come to nothing (power/wish.ts). */
  wish: Wish | undefined;

  /** `isDark` for whoever is given it, the same each time. */
  readonly isDark: (at?: readonly [number, number]) => boolean;

  /** `streetsAround` for whoever is given it, the same each time. */
  readonly streetsAround: () => { tile: TileId; life: LoadedTile['life'] }[];

  constructor(atlas: AtlasState) {
    this.isDark = (at) => isDark(atlas, at);
    this.streetsAround = () => streetsAround(atlas);
  }
}

/** The brownout there is, if any. */
export const currentOutage = (atlas: AtlasState): Outage | undefined => atlas.mains.power?.outage;

export const isDark = (
  atlas: AtlasState,
  at: readonly [number, number] = [atlas.camera.lng, atlas.camera.lat],
) => {
  const outage = currentOutage(atlas);
  return !!outage && outAt(outage, at, performance.now());
};

export const inOutage = (
  atlas: AtlasState,
  agents: VisibleAgent[],
  now: number,
): VisibleAgent[] => {
  const { modules, mains, day } = atlas;
  const outage = currentOutage(atlas);
  // From farther out nobody on foot is drawn.
  if (!modules.touch || atlas.camera.zoom < modules.touch.TOUCH_ZOOM) {
    if (mains.outageCrowd?.id !== outage?.id) mains.outageCrowd = undefined;
    else if (mains.outageCrowd) mains.outageCrowd.lights = false;
    return agents;
  }
  if (outage && mains.outageCrowd?.id !== outage.id)
    mains.outageCrowd = new modules.touch.OutageCrowd(outage, atlas.answers.feelAt, (bubble) =>
      showBubble(atlas, bubble),
    );
  const scene = {
    now,
    rain: rainOnLife(atlas),
    daylight: day.daylight,
    minutes: day.cityMinutes,
    tiles: atlas.people.lifeInputs,
  };
  const joined = mains.outageCrowd?.join(agents, outage, scene);
  if (!joined) mains.outageCrowd = undefined;
  return joined ?? agents;
};

/** What keeps the traffic lights from their cycle; on a map at rest nobody told Life of the power. */
export const signalShifts = (atlas: AtlasState) => {
  const shifts = atlas.people.drawnLife?.signalOffsets;
  return lifeActive(atlas) || inPast(atlas) || !atlas.mains.power
    ? shifts
    : atlas.mains.power.shifts(shifts, atlas.street.fixtures);
};

/** The streetlights, the lines a storm brings down and the house fires, a frame later. */
export const stepPower = (atlas: AtlasState, now: number) => {
  const { mains, people, timeline } = atlas;
  const woken = mains.wave?.version;
  mains.wave?.tick(now, {
    day: atlas.day.lampDay,
    lamps: atlas.lights.lamps,
    bounds: viewBounds(atlas),
    center: [atlas.camera.lng, atlas.camera.lat],
    zoom: atlas.camera.zoom,
    people: people.lifeAgents,
    still: !lifeRunning(atlas),
    told: timeline.playbill.story ?? timeline.era,
  });
  if (mains.wave?.version !== woken) atlas.drawDirty = true;
  mains.power?.dawn(lampsDay(atlas));
  stepCuts(atlas, now);
  stepWish(atlas, now);
  stepFires(atlas, now);
  if (mains.power?.busy) {
    const { version } = mains.power;
    if (mains.power.tick(now, !lifeActive(atlas), 1000 * people.lifePause.time))
      reportOutage(atlas, false);
    if (mains.power.version !== version) atlas.drawDirty = true;
  }
  // It may also have ended without a word.
  tellOutage(atlas);
};

/** The streetlight under a point, where it is dark enough for it to burn. */
export const lampAt = (
  atlas: AtlasState,
  point: readonly [number, number],
  pointerType: string,
): LampFixture | undefined => {
  if (
    !atlas.mains.power ||
    !atlas.modules.touch ||
    !atlas.cells.placement ||
    atlas.camera.zoom < atlas.modules.touch.TOUCH_ZOOM
  )
    return;
  if (
    !atlas.picture.targets ||
    atlas.travel.flight ||
    atlas.lost ||
    inPast(atlas) ||
    covered(atlas, point)
  )
    return;
  // As far as its head reaches and a little further: a finger is not as sure as a mouse. From far
  // out that would be most of the street and the houses along it.
  const [wide, tall] = asciiBox(atlas.camera.zoom, atlas.dpr),
    least = (pointerType === 'mouse' ? 12 : 20) * atlas.dpr,
    most = (LAMP_REACH_M / metersPerCssPx(atlas.camera)) * atlas.dpr;
  const reach = [
    Math.min(most, Math.max(2 * wide, least)) / cellDev(atlas).w,
    Math.min(most, Math.max(1.5 * tall, least)) / cellDev(atlas).h,
  ] as const;
  return atlas.mains.power.lampAt(
    wokenFixtures(atlas),
    groundAt(atlas, point),
    atlas.cells.placement.toCell,
    reach,
    atlas.day.lampDay,
  );
};

/** The traffic light a click there is for, unless a streetlight is nearer. */
export const signalAt = (
  atlas: AtlasState,
  point: readonly [number, number],
  pointerType: string,
) => {
  const { modules, picture, view } = atlas;
  if (
    !modules.touch ||
    !atlas.cells.placement ||
    !lifeActive(atlas) ||
    atlas.camera.zoom < modules.touch.TOUCH_ZOOM
  )
    return;
  if (!picture.targets || atlas.travel.flight || atlas.lost || covered(atlas, point)) return;
  const shown = viewportFor(
    view.drawnCamera ?? atlas.camera,
    view.drawnCamera ? view.drawnSize : cssSize(atlas),
  );
  const [wide, tall] = asciiBox(atlas.camera.zoom, atlas.dpr);
  const sight = {
    project: (at: readonly [number, number]) => shown.project([...at]) as [number, number],
    box: [wide / atlas.dpr, tall / atlas.dpr],
    meters: metersPerCssPx(atlas.camera),
    walk: !!picture.programs?.roads,
  } as const;
  return atlas.answers.lights!.under(
    atlas.street.fixtures,
    point,
    sight,
    pointerType !== 'mouse',
    () => lampAt(atlas, point, pointerType),
  );
};

export const powerOut = (atlas: AtlasState) =>
  !!atlas.mains.power?.outage && atlas.mains.power.outage.back === undefined;

const tellOutage = (atlas: AtlasState) => {
  const { mains } = atlas;
  if (powerOut(atlas) === mains.toldOut) return;
  mains.toldOut = !mains.toldOut;
  atlas.emit('outagechange', mains.toldOut);
};

export const reportOutage = (atlas: AtlasState, on: boolean) => {
  const { lamp, fault } = atlas.mains.power!.outage!;
  const [lng, lat] = fault?.at ?? lamp;
  const crowd = atlas.mains.power!.crowd(atlas.people.lifeAgents);
  atlas.emit('interact', { kind: 'outage', on, crowd, ...(fault && { cause: 'storm' }), lng, lat });
  tellOutage(atlas);
};

/** The streets of the whole window: a block may go on past the screen. */
export const streetsAround = (atlas: AtlasState) =>
  atlas.tileCache
    .tilesToDraw(atlas.cells.windowTiles.camera, atlas.cells.windowTiles.size, false)
    .flatMap((tile) => {
      const loaded = tile.z >= LIFE_TILE_MIN_ZOOM && atlas.tileCache.get(tile);
      return loaded ? [{ tile, life: loaded.life }] : [];
    });

export const cutPower = (atlas: AtlasState, from: Mains) => {
  atlas.mains.power!.cut(from, streetsAround(atlas), performance.now(), !lifeActive(atlas));
  atlas.drawDirty = true;
  reportOutage(atlas, true);
};

/** What a hold there takes the power by: a traffic light at any hour, or a streetlight that burns. */
export const mainsAt = (
  atlas: AtlasState,
  point: readonly [number, number],
  pointerType: string,
): Mains | undefined => {
  const { mains } = atlas;
  if (!mains.power?.whole || inPast(atlas)) return;
  const light = signalAt(atlas, point, pointerType);
  if (light) return mains.power.mainsOf(light.signal, atlas.street.fixtures);
  const lamp = lampAt(atlas, point, pointerType);
  return lamp && mains.power.mayCut(lamp) ? lamp : undefined;
};

export const stepWish = (atlas: AtlasState, at: number) => {
  const { mains } = atlas;
  if (!mains.wish) return;
  if (!stormsHere(atlas) || powerOut(atlas)) mains.wish = undefined;
  // While the light is still on its way back there is no other.
  else if (mains.power?.whole && !atlas.travel.flight) {
    const placed = atlas.options.cityLife?.signals?.add?.map(({ position }) => position) ?? [];
    const scene = {
      now: at,
      camera: atlas.camera,
      bounds: viewBounds(atlas),
      fixtures: atlas.street.fixtures,
      placed,
      fly: (target: Partial<CameraState>, opts?: FlyOptions) => flyTo(atlas, target, opts),
    };
    const from = mains.power.beginsAt(mains.wish, scene);
    if (from === undefined) return;
    mains.wish = undefined;
    if (from) cutPower(atlas, from);
  }
};

const switchLamp = (atlas: AtlasState, lamp: LampFixture) => {
  const [lng, lat] = lamp.base;
  const went = atlas.mains.power!.press(lamp, performance.now(), !lifeActive(atlas));
  atlas.drawDirty = true;
  if (went === 'cut') return cutPower(atlas, lamp);
  if (went === 'back') return reportOutage(atlas, false);
  if (!went) return;
  atlas.emit('interact', { kind: 'lamp', on: went === 'on', lng, lat });
  // Now and then someone looks up.
  if (Math.random() < 0.4) feelAt(atlas, [lng, lat], [went === 'on' ? 'happy' : 'confused'], 12, 1);
};

/** Whether a tap is the streetlight's, if there is one: not where what is under it has facts. */
export const lampAnswers = (
  atlas: AtlasState,
  lamp: LampFixture | undefined,
  feature: FeatureInfo | null,
) => {
  if (!lamp || (feature && factual(atlas, feature))) return false;
  if (!atlas.lost && !atlas.destroyed && !inPast(atlas)) switchLamp(atlas, lamp);
  return true;
};

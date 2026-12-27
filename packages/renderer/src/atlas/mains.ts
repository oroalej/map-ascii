import { asciiBox } from '../ascii';
import { viewportFor } from '../camera';
import { LIFE_TILE_MIN_ZOOM } from '../life/config';
import type { LngLat, MainsTap } from '../festive/types';
import type { VisibleAgent } from '../life/simulate';
import { metersPerCssPx } from '../passes';
import type { LampFixture, LampWave, Mains, Power } from '../power';
import type { Outage } from '../power/outage';
import type { OutageCrowd } from '../power/people';
import type { FeatureInfo } from '../raster/geometry';
import type { Sight } from '../street-heads';
import type { LoadedTile } from '../tile-cache';
import { raisedOf, seenAt } from '../tilt';
import type { TileId } from '../tiles';
import { feelAt, showBubble } from './answers';
import { labelOver } from './cells';
import { isPlaceItself } from './claims';
import { lampsDay } from './day';
import { stepFires } from './fire';
import { type AtlasState, lifeActive, lifeRunning } from './state';
import { stepCuts } from './storm';
import { wokenFixtures } from './street';
import { inPast } from './timeline';
import { stepTools } from './tools';
import { cssSize, tiltSeen, viewBounds } from './view';
import { rainOnLife } from './weather';

/** Streetlights that are switched, traffic lights, and brownouts. */
export class MainsState {
  /** The people of each of the brownouts there are, or were until a moment ago. */
  crowds: OutageCrowd[] = [];

  /** The streetlights someone has switched, and the brownout. It comes with them. */
  power: Power | undefined;

  /** How they come on and go off, street by street. */
  wave: LampWave | undefined;

  /** `isDark` for whoever is given it, the same each time. */
  readonly isDark: (at?: readonly [number, number]) => boolean;

  /** `streetsAround` for whoever is given it, the same each time. */
  readonly streetsAround: () => { tile: TileId; life: LoadedTile['life'] }[];

  constructor(atlas: AtlasState) {
    this.isDark = (at) => isDark(atlas, at);
    this.streetsAround = () => streetsAround(atlas);
  }
}

/** The brownout there is, if any; a storm's before those a visitor has clicked. */
export const currentOutage = (atlas: AtlasState): Outage | undefined => atlas.mains.power?.outage;

export const isDark = (
  atlas: AtlasState,
  at: readonly [number, number] = [atlas.camera.lng, atlas.camera.lat],
) => !!atlas.mains.power?.darkAt(at, performance.now());

/** So many brownouts have people of their own at their doors, the latest of them. */
const CROWDS = 3;

export const inOutage = (
  atlas: AtlasState,
  agents: VisibleAgent[],
  now: number,
): VisibleAgent[] => {
  const { modules, mains, day } = atlas;
  const outages = mains.power?.outages ?? [];
  const of = (crowd: OutageCrowd) => outages.find(({ id }) => id === crowd.id);
  // From farther out nobody on foot is drawn.
  if (!modules.touch || atlas.camera.zoom < modules.touch.TOUCH_ZOOM) {
    mains.crowds = mains.crowds.filter(of);
    for (const crowd of mains.crowds) crowd.lights = false;
    return agents;
  }
  // A storm's, or whatever else no click on a block began, and the latest of the others.
  const own = mains.power?.outage;
  const busiest = outages.filter((outage) => outage !== own).slice(1 - CROWDS);
  if (own) busiest.unshift(own);
  mains.crowds = mains.crowds.filter(({ id }) => !outages.some((one) => one.id === id) || busiest.some((one) => one.id === id)); // prettier-ignore
  for (const outage of busiest)
    if (!mains.crowds.some(({ id }) => id === outage.id))
      mains.crowds.push(
        new modules.touch.OutageCrowd(outage, atlas.answers.feelAt, (bubble) =>
          showBubble(atlas, bubble),
        ),
      );
  const scene = {
    now,
    rain: rainOnLife(atlas),
    daylight: day.daylight,
    minutes: day.cityMinutes,
    tiles: atlas.people.lifeInputs,
  };
  let joined = agents;
  mains.crowds = mains.crowds.filter((crowd) => {
    const more = crowd.join(joined, of(crowd), scene);
    if (more) joined = more;
    return !!more;
  });
  return joined;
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
  stepTools(atlas);
  stepCuts(atlas, now);
  stepFires(atlas, now);
  if (mains.power?.busy) {
    const { version } = mains.power;
    const back = mains.power.tick(now, !lifeActive(atlas), 1000 * people.lifePause.time);
    if (back) reportOutage(atlas, false, back);
    if (mains.power.version !== version) atlas.drawDirty = true;
  }
};

/** Whether what stands in the street is drawn up on its posts (drawings/poles.ts). */
export const postsLean = (atlas: AtlasState) =>
  !!atlas.modules.tiltRead?.leans && !!tiltSeen(atlas);

/** How the heads of the lights are seen in the picture on screen, for a pointer at a point of it. */
const sightAt = (atlas: AtlasState, point: readonly [number, number]): Sight => {
  const { view, modules, dpr, camera, picture } = atlas;
  const shown = viewportFor(
    view.drawnCamera ?? camera,
    view.drawnCamera ? view.drawnSize : cssSize(atlas),
  );
  const [wide, tall] = asciiBox(camera.zoom, dpr);
  const leans = postsLean(atlas),
    tilt = leans ? tiltSeen(atlas) : undefined;
  const under = leans ? modules.tiltRead!.at(point) : undefined;
  return {
    seen: (at, high) => seenAt(tilt, shown.project(at), raisedOf(high)),
    box: [wide / dpr, tall / dpr],
    meters: metersPerCssPx(camera),
    leans,
    stands: under && under.thing && !under.leaves,
    hides: leans ? (at) => !!modules.tiltRead!.at(at)?.built : undefined,
    walk: !!picture.programs?.roads,
  };
};

/**
 * A light that a click is for: whether right `on` it, and whether it is `clear` that nothing is in front
 * of it there, on a map that leans, whatever is on the ground under it.
 */
type Pointed = { on: boolean; clear: boolean };
export type PointedLamp = Pointed & { lamp: LampFixture; off: number };

/** The streetlight that a click there is for, where it is dark enough for it to burn. */
export const lampAt = (
  atlas: AtlasState,
  point: readonly [number, number],
  pointerType: string,
): PointedLamp | undefined => {
  const { mains, modules, camera, picture, travel } = atlas;
  if (!mains.power || !modules.touch || camera.zoom < modules.touch.TOUCH_ZOOM) return;
  if (!picture.targets || travel.flight || atlas.lost || inPast(atlas) || labelOver(atlas, point))
    return;
  const sight = sightAt(atlas, point);
  const finger = pointerType !== 'mouse';
  const found = mains.power.lampAt(wokenFixtures(atlas), point, sight, finger, atlas.day.lampDay);
  return found && { ...found, clear: found.on && !!sight.stands };
};

/** The traffic light a click there is for, unless a streetlight is nearer. */
export const signalAt = (
  atlas: AtlasState,
  point: readonly [number, number],
  pointerType: string,
) => {
  const { modules, picture } = atlas;
  if (!modules.touch || !lifeActive(atlas) || atlas.camera.zoom < modules.touch.TOUCH_ZOOM) return;
  if (!picture.targets || atlas.travel.flight || atlas.lost || labelOver(atlas, point)) return;
  const sight = sightAt(atlas, point);
  const found = atlas.answers.lights!.under(
    atlas.street.fixtures,
    point,
    sight,
    pointerType !== 'mouse',
    () => lampAt(atlas, point, pointerType),
  );
  return found && { ...found, clear: found.on && !!sight.stands };
};

/** It went out or came back, for whoever listens. */
export const reportOutage = (atlas: AtlasState, on: boolean, outage: Outage) => {
  const { lamp, fault } = outage;
  const [lng, lat] = fault?.at ?? lamp;
  const crowd = atlas.mains.power!.crowd(atlas.people.lifeAgents, outage);
  atlas.emit('interact', { kind: 'outage', on, crowd, ...(fault && { cause: 'storm' }), lng, lat });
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
  const { power } = atlas.mains;
  power!.cut(from, streetsAround(atlas), performance.now(), !lifeActive(atlas));
  atlas.drawDirty = true;
  reportOutage(atlas, true, power!.outage!);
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
  const lamp = lampAt(atlas, point, pointerType)?.lamp;
  return lamp && mains.power.mayCut(lamp) ? lamp : undefined;
};

/** A light of the season that hangs on the mains was clicked (festive/types.ts `MainsTap`). */
export const tapMains = (atlas: AtlasState, did: MainsTap, at: LngLat) => {
  const { power } = atlas.mains;
  const [now, still] = [performance.now(), !lifeActive(atlas)];
  if (did === 'light-dark') {
    if (power?.wake(at, now, still)) reportOutage(atlas, false, power.revived!);
  } else if (did === 'light-fuse' && power?.whole) {
    power.trip(at, streetsAround(atlas), now, still);
    reportOutage(atlas, true, power.outage!);
  } else switched(atlas, at, did === 'light-fuse');
};

const switched = (atlas: AtlasState, [lng, lat]: LngLat, on: boolean) => {
  atlas.emit('interact', { kind: 'lamp', on, lng, lat });
  // Now and then someone looks up.
  if (Math.random() < 0.4) feelAt(atlas, [lng, lat], [on ? 'happy' : 'confused'], 12, 1);
};

export const switchLamp = (atlas: AtlasState, lamp: LampFixture, clicked?: number) => {
  const went = atlas.mains.power!.press(lamp, performance.now(), !lifeActive(atlas), clicked);
  atlas.drawDirty = true;
  if (went === 'cut') return cutPower(atlas, lamp);
  if (went === 'back') return reportOutage(atlas, false, atlas.mains.power!.revived!);
  if (went) switched(atlas, lamp.base, went === 'on');
};

/**
 * Whether a click on a light, or close to it, is for a building or a statue with facts instead, which is
 * what is there: not right on one that stands in front of it.
 */
export const leftToPlace = (
  atlas: AtlasState,
  light: Pointed,
  feature: FeatureInfo | null,
): boolean => !light.clear && isPlaceItself(atlas, feature);

/** Whether a tap is the streetlight's, if there is one (`leftToPlace`). */
export const lampAnswers = (
  atlas: AtlasState,
  pointed: PointedLamp | undefined,
  feature: FeatureInfo | null,
  clicked?: number,
) => {
  if (!pointed || leftToPlace(atlas, pointed, feature)) return false;
  if (!atlas.lost && !atlas.destroyed && !inPast(atlas)) switchLamp(atlas, pointed.lamp, clicked);
  return true;
};

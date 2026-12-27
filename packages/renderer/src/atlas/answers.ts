import type { EmojiMood } from '@atlas/shared';
import { asciiBox } from '../ascii';
import { viewportFor } from '../camera';
import { isFocused } from '../focus';
import type { Flick } from '../input';
import type { Cloudburst } from '../life/cloudburst';
import { skyMeters } from '../life/sky';
import type { Feel } from '../life/tap';
import { prevailingWind, windStrength } from '../life/wind';
import type { ChurchBells } from '../church-bells';
import type { Breaking } from '../touch/branch';
import type { Strain } from '../touch/strain';
import type { Chickens } from '../touch/chickens';
import type { LittleClouds } from '../touch/cloud';
import type { Fireflies, FireflyScene } from '../touch/fireflies';
import type { Aim, Flashlight } from '../touch/flashlight';
import type { RollingGust } from '../touch/gust';
import type { TrafficLights } from '../touch/signal';
import type { LiveTouch, Touch, Touches } from '../touch/touches';
import { handsOn } from './holds';
import { stepCloud } from './little-cloud';
import { type AtlasState, lifeActive, lifeRunning } from './state';
import { shownFixtures } from './street';
import { inPast } from './timeline';
import { cssSize, groundAt, groundFrame, viewBounds } from './view';
import { rainOnLife } from './weather';

/** What answers the visitor's touch: gusts, clouds, the flashlight, and those who feel it. */
export class AnswersState {
  flashlightOn: boolean;

  /** The trees that lose a branch in a storm. */
  breaking: Breaking | undefined;

  /** How often each tree has been clicked by now. */
  strain: Strain | undefined;

  /** The chickens beside the houses. */
  chickens: Chickens | undefined;

  /** The church bells, where the pack has some. */
  bells: ChurchBells | undefined;
  touches: Touches | undefined;
  touching: LiveTouch[] = [];

  /** The wind a quick drag made, for as long as it blows. */
  gusts: RollingGust | undefined;
  lights: TrafficLights | undefined;

  /** The visitor's little cloud, and where it rains or is wet from it in this frame. */
  clouds: LittleClouds | undefined;

  /** The visitor's flashlight, where it is to shine, and when it last moved. */
  flashlight: Flashlight | undefined;
  lightMovedAt = -Infinity;
  fireflies: Fireflies | undefined;
  showers: readonly Cloudburst[] = [];

  /** Where on the canvas the pointer last led the cloud, and whether the page knows that it is out. */
  cloudPoint: readonly [number, number] | undefined;
  cloudTold = false;
  cloudMovedAt = -Infinity;

  /** `feelAt` for whoever is given it, the same each time. */
  readonly feelAt: (
    at: readonly [number, number],
    moods: readonly EmojiMood[],
    reach: number,
    cap: number,
    says?: Feel['says'],
  ) => void;

  constructor(atlas: AtlasState) {
    this.flashlightOn = atlas.options.flashlight ?? true;
    this.feelAt = (at, moods, reach, cap, says) => feelAt(atlas, at, moods, reach, cap, says);
  }
}

/** Has those near a place, the nearest first, show what they make of what just happened there. */
export const feelAt = (
  atlas: AtlasState,
  at: readonly [number, number],
  moods: readonly EmojiMood[],
  reach: number,
  cap: number,
  says?: Feel['says'],
) => {
  const { generation, tapFrame: frame } = atlas.people.drawnLife ?? {};
  if (!lifeActive(atlas) || generation === undefined || frame === undefined) return;
  const feel = { moods, reach, cap, says };
  atlas.clicks.taps.add({ generation, frame, at, pointer: 'feel', cellMeters: 1, feel });
};

/** It lasts from now, not from when whoever shows it was made. */
export const showBubble = (atlas: AtlasState, bubble: Touch) =>
  atlas.answers.touches!.add([bubble], performance.now());

export const rollingGust = (atlas: AtlasState, now: number) =>
  lifeRunning(atlas) && !atlas.travel.flight ? atlas.answers.gusts?.now(now) : undefined;

/**
 * Nowhere under a legend focus, which is told by what stays bright, nor while clicks cut the power: it
 * would shine on the very block that has just gone dark.
 */
export const shineAt = (atlas: AtlasState): Aim | null =>
  atlas.answers.flashlightOn && !isFocused(atlas.focus) && atlas.tools.on !== 'brownout'
    ? atlas.pointer.mouseAt
    : null;

/** What of the visitor's touches, and of what glows by night, is under way in this frame. */
export const gatherTouches = (
  atlas: AtlasState,
  now: number,
  rolling: ReturnType<typeof rollingGust>,
) => {
  const { answers, holds } = atlas;
  answers.touching = answers.touches?.now(now) ?? [];
  const ring = holds.hold?.ring(now);
  if (ring) answers.touching = [...answers.touching, ring];
  holds.carried = holds.hand?.full
    ? holds.hand.look(now, (at) => viewportFor(atlas.camera, cssSize(atlas)).unproject(at))
    : undefined;
  if (holds.carried) {
    holds.carriedAt = now;
    answers.touching = [
      ...answers.touching,
      atlas.modules.touch!.bubbleOf(holds.carried, atlas.camera.zoom),
    ];
  }
  stepCloud(atlas, now);
  // By the clock, like the rest here: a window without the focus still draws a light that moves.
  const lively = lifeActive(atlas) && !atlas.lost;
  const moths = lively && answers.flashlight?.moths(now, asciiBox(atlas.camera.zoom, atlas.dpr));
  if (moths) answers.touching = [...answers.touching, moths];
  const nests = lively && !atlas.timeline.playbill.story?.quiet && answers.chickens?.around(now);
  if (nests && nests.length) answers.touching = [...answers.touching, ...nests];
  if (
    lively &&
    answers.fireflies &&
    !answers.fireflies.idle(1 - atlas.day.daylight, atlas.camera.zoom)
  )
    answers.touching = [
      ...answers.touching,
      ...answers.fireflies.drawn(now, fireflyScene(atlas, rolling)),
    ];
};

/** A quick drag lets the wind loose along its way, and whatever lies there flies (touch/gust.ts). */
export const blow = (atlas: AtlasState, { from, to, speed }: Flick) => {
  const { modules, picture, answers } = atlas;
  if (!modules.touch || !picture.targets || !atlas.cells.placement || !handsOn(atlas)) return;
  const at = performance.now();
  const { zoom } = atlas.camera;
  const roll = answers.gusts!.blow(groundAt(atlas, from), groundAt(atlas, to), speed, zoom, at);
  if (!roll) return;
  const middle = modules.touch.middleOf(roll);
  modules.touch.readWay(
    atlas.readback,
    roll,
    groundFrame(atlas, middle, picture.targets),
    (patch) => {
      if (!lifeActive(atlas) || atlas.lost) return;
      const { touches: flying, ...heard } = modules.touch!.carry(roll, patch, {
        zoom,
        night: 1 - atlas.day.daylight,
        past: inPast(atlas),
        dry: !rainOnLife(atlas),
        kite: answers.touching.some(({ key }) => key === 'kite'),
        straw: { share: atlas.year.nature.dry, at: skyMeters(atlas.sky, middle) },
      });
      answers.touches!.add(flying, at);
      atlas.drawDirty = true;
      const [lng, lat] = middle;
      atlas.emit('interact', {
        kind: 'gust',
        ...heard,
        again: answers.touches!.press('gust', at),
        lng,
        lat,
      });
    },
  );
};

/** What fireflies go by; `gust` is the visitor's. */
const fireflyScene = (atlas: AtlasState, gust: FireflyScene['gust']): FireflyScene => {
  const { answers, day, pointer } = atlas;
  const light = answers.flashlight?.shines();
  return {
    zoom: atlas.camera.zoom,
    bounds: viewBounds(atlas),
    tiles: atlas.cells.crownTiles,
    fixtures: shownFixtures(atlas),
    minutes: day.cityMinutes,
    night: 1 - day.daylight,
    rain: rainOnLife(atlas),
    wind: windStrength(
      prevailingWind(atlas.life.wind, atlas.options.climate, day.weatherMonth),
      atlas.weather.shower,
    ),
    light: light && { at: light.at, radius: light.radiusM },
    mouse:
      pointer.mouseAt && !answers.flashlightOn && !isFocused(atlas.focus)
        ? groundAt(atlas, pointer.mouseAt)
        : undefined,
    gust,
  };
};

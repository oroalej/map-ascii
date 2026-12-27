/**
 * The big LED screens at the city's main junctions (SPEC.md §4 "LED screens"), and the colored light
 * by night, theirs and the lone lamps'. Loaded by itself after the drawings (index.ts); without it
 * the streets have the lamps' light alone.
 */
import { minutesOf, SCREEN, type ScreenLook } from '@atlas/shared';
import { hashString } from '../life/random';
import type { Drawing } from '../drawings/frame';
import { boxOf, steady, type Character } from '../drawings/board-top';
import { postsOf, type Board } from '../drawings/pole-shadows';
import { drawUprights, tileAround } from '../drawings/upright';
import type { LitScreen } from '../life/streaks';
import type { WildCue } from '../wildlife/scene';
import { drawScreens, LIGHT, LIGHT_AHEAD, lightsNow, SCREENS_AHEAD } from './draw';
import { FACE } from './shaders';
import { columnsAt, restsOn, skipped, slideAt } from './slides';
import { POSTS, screenList, standSteel } from './stand';

type LngLat = readonly [number, number];
type Bounds = readonly [west: number, south: number, east: number, north: number];

const M_PER_DEGREE = 111_320;
/** Where a place is from a screen, m: before it, and to its side. */
const from = ({ at, way }: Pick<LitScreen, 'at' | 'way'>, [lng, lat]: LngLat) => {
  const east = (lng - at[0]) * M_PER_DEGREE * Math.cos((at[1] * Math.PI) / 180);
  const south = (at[1] - lat) * M_PER_DEGREE;
  return { front: east * way[0] + south * way[1], side: east * way[1] - south * way[0] };
};
/** The place so many m before it. */
const before = ({ at, way }: Pick<LitScreen, 'at' | 'way'>, m: number): [number, number] => [
  at[0] + (way[0] * m) / (M_PER_DEGREE * Math.cos((at[1] * Math.PI) / 180)),
  at[1] - (way[1] * m) / M_PER_DEGREE,
];

/** Whether a place is in the view, or at most `by` degrees beside it. */
const inside = ([lng, lat]: LngLat, [west, south, east, north]: Bounds, by = 0) =>
  lng > west - by && lng < east + by && lat > south - by && lat < north + by;
/** So far beside the view their light still reaches into it, degrees. */
const BESIDE = 1e-3;

export type ScreenScene = {
  /** s, and minutes past midnight in the city. */
  time: number;
  minutes: number;
  /** Nothing on the map moves. */
  still: boolean;
  unpowered: (at: LngLat) => boolean;
  /** What is in view. */
  view: Bounds;
};
/** One in so many of the slides comes with its tune, once somebody is near enough to hear it. */
const TUNES = 3;
const NONE: readonly LitScreen[] = [];
const NOTHING: readonly never[] = [];
const SILENT: readonly Tune[] = [];
/** Where nothing moves a click changes the picture at once: not again within so many s, or it flashes. */
const REST = 0.6;

/** The tune of an ad, and where it is seen from. */
export type Tune = { at: [number, number]; cue: WildCue };

type Screen = LitScreen & {
  id: number;
  hours?: readonly [number, number] | undefined;
  /** How far ahead of the clock it is, s: each its own, and more with every click. */
  ahead: number;
  nth?: number;
  /** The slide that rests in `columns`, if one does. */
  rests?: number | undefined;
  /** The slide whose tune came with a click, and when that was, s. */
  heard?: number;
  pressed?: number;
};

const tuneOf = (screen: Screen, nth: number): Tune => {
  const [lng, lat] = screen.at;
  return { at: before(screen, 8), cue: { kind: 'jingle', id: nth, lng, lat } };
};

export class Screens {
  private readonly screens: Screen[];
  /** What they show now. */
  lit = NONE;
  /** Whether one of them is in the view, or just beside it. */
  private near = false;
  private scene: ScreenScene | undefined;
  /** What each of them is for its shadow, and where those on the ground have their posts. */
  private readonly boards: readonly Board[];
  private readonly feet: readonly (readonly [number, number])[];

  constructor(looks: readonly ScreenLook[]) {
    this.screens = looks.map(({ id, at, facing, width, tall, high, foot = 0, hours }) => {
      const way = (facing * Math.PI) / 180;
      const seed = hashString(id);
      return {
        id: seed,
        at,
        way: [Math.sin(way), -Math.cos(way)],
        width: width ?? SCREEN.width,
        tall: tall ?? SCREEN.tall,
        high: high ?? SCREEN.high,
        foot,
        hours: hours && [minutesOf(hours[0]), minutesOf(hours[1])],
        ahead: seed % 997,
        columns: undefined,
      };
    });
    this.boards = this.screens.map(({ at, way, width, tall, high, foot }) => {
      const [half, low, top] = [width / 2, high - tall / 2, high + tall / 2];
      return { at, along: [way[1], -way[0]], half, posts: half * POSTS, foot, low, top };
    });
    this.feet = this.boards.filter(({ foot }) => !foot).flatMap(postsOf);
  }

  /** Those that are there, for what they shade (drawings/pole-shadows.ts), and in headlights. */
  get standing() {
    return this.scene ? this.boards : NOTHING;
  }
  get posts() {
    return this.scene ? this.feet : NOTHING;
  }

  private on({ at, hours }: Screen, { minutes, unpowered }: ScreenScene) {
    if (unpowered(at)) return false;
    if (!hours) return true;
    const [start, end] = hours;
    return start < end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
  }

  /** Whether the city has any. */
  get any() {
    return this.screens.length > 0;
  }

  /** What they show now, and the tunes that start with it; without a scene there are no screens. */
  step(scene: ScreenScene | undefined): readonly Tune[] {
    this.scene = scene;
    this.lit = scene ? this.screens : NONE;
    if (!scene) return SILENT;
    let tunes: Tune[] | undefined;
    this.near = this.screens.some(({ at }) => inside(at, scene.view, BESIDE));
    for (const screen of this.screens) {
      const on = this.on(screen, scene);
      const seconds = scene.time + screen.ahead;
      const { nth } = slideAt(seconds);
      const next = screen.nth !== undefined && nth === screen.nth + 1;
      if (on && next && nth !== screen.heard && nth % TUNES === 0)
        (tunes ??= []).push(tuneOf(screen, nth));
      screen.nth = nth;
      if (!on || !inside(screen.at, scene.view, BESIDE)) {
        screen.columns = screen.rests = undefined;
        continue;
      }
      // One that only stands there keeps its colors until it fades.
      const rests = restsOn(screen.id, seconds);
      if (rests === undefined || rests !== screen.rests)
        screen.columns = columnsAt(screen.id, seconds);
      screen.rests = rests;
    }
    return tunes ?? SILENT;
  }

  /** Whether any of them is in the view, for the legend. */
  within(view: Bounds): boolean {
    return !!this.scene && this.screens.some(({ at }) => inside(at, view));
  }

  /** The one that is on where it is drawn for characters that are so large, or `slack` m beside it. */
  at(place: LngLat, slack: number, character: Character): Screen | undefined {
    const { scene } = this;
    return (
      scene &&
      this.screens.find((screen) => {
        const { front, side } = from(screen, place);
        const { half, deep } = boxOf(screen.width / 2, character);
        const row = character[1];
        const near =
          Math.abs(side) < half + slack &&
          front > -deep - slack &&
          front < deep + 0.5 * row + Math.max(FACE.colors, row) + slack;
        return near && this.on(screen, scene);
      })
    );
  }

  /**
   * The visitor clicked there, `now` s by the clock: it goes on to its next ad. `at` is where that is
   * seen from.
   */
  press(place: LngLat, slack: number, now: number, character: Character): Tune | undefined {
    const { scene } = this;
    const hit = this.at(place, slack, character);
    if (!scene || !hit) return undefined;
    const seconds = scene.time + hit.ahead;
    if (!scene.still || now - (hit.pressed ?? -Infinity) >= REST) {
      hit.pressed = now;
      hit.ahead = skipped(seconds, scene.still) - scene.time;
      // Its own tune comes now, and not again as the slide does.
      hit.heard = slideAt(seconds).nth + 1;
    }
    const { at, cue } = tuneOf(hit, hit.heard ?? 0);
    return { at, cue: { ...cue, asked: true } };
  }

  /** The lights that `draw` draws later in the same frame, for the shadows in them. */
  readonly lights = lightsNow;
  readonly draw = drawScreens;

  /** What of them stands still, and for characters of what size. */
  private readonly steel = screenList();
  private size: Character = [0, 0];
  readonly drawSteel: Drawing = (gl, programs, targets, frame) => {
    const [first] = this.lit;
    // Far off it is not even made ready.
    if (!first || !this.near) return;
    const { box, metersPerPx } = frame;
    if (metersPerPx * box[0] > LIGHT.far[1]) return;
    const character = steady([metersPerPx * box[0], metersPerPx * box[1]]);
    if (character.some((m, i) => m !== this.size[i])) {
      this.size = character;
      this.steel.begin(tileAround({ lng: first.at[0], lat: first.at[1] }));
      for (const screen of this.lit) standSteel(this.steel, screen, character);
    }
    drawUprights(this.steel, !!frame.shown, gl, programs, targets, frame);
  };

  /** Its programs, for `linkAhead`. */
  get ahead() {
    return this.any ? SCREENS_AHEAD : LIGHT_AHEAD;
  }
}

/**
 * The big LED screens at the city's main junctions (SPEC.md §4 "LED screens"), and the colored light
 * by night, theirs and the lone lamps'. Loaded by itself after the drawings (index.ts); without it
 * the streets have the lamps' light alone.
 */
import { minutesOf, SCREEN, type ScreenLook } from '@atlas/shared';
import { hashString } from '../life/random';
import type { LitScreen } from '../life/streaks';
import type { WildCue } from '../wildlife/scene';
import { drawScreens } from './draw';
import { columnsAt, skipped, slideAt } from './slides';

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

const inside = ([lng, lat]: LngLat, [west, south, east, north]: Bounds) =>
  lng > west && lng < east && lat > south && lat < north;

export type ScreenScene = {
  /** s, and minutes past midnight in the city. */
  time: number;
  minutes: number;
  /** Nothing on the map moves. */
  still: boolean;
  unpowered: (at: LngLat) => boolean;
  /** What is in view, and as far around it as their light reaches. */
  view: Bounds;
};
/** One in so many of the slides comes with its tune, once somebody is near enough to hear it. */
const TUNES = 3;
/** Where nothing moves a click changes the picture at once: not again within so many s, or it flashes. */
const REST = 0.6;

type Screen = Omit<LitScreen, 'columns'> & {
  id: number;
  hours?: readonly [number, number] | undefined;
  /** How far ahead of the clock it is, s: each its own, and more with every click. */
  ahead: number;
  nth?: number;
  /** The slide whose tune came with a click, and when that was, s. */
  heard?: number;
  pressed?: number;
};

export class Screens {
  private readonly screens: Screen[];
  /** What they show now. */
  lit: readonly LitScreen[] = [];
  private scene: ScreenScene | undefined;

  constructor(looks: readonly ScreenLook[]) {
    this.screens = looks.map(({ id, at, facing, width, high, hours }) => {
      const way = (facing * Math.PI) / 180;
      const seed = hashString(id);
      return {
        id: seed,
        at,
        way: [Math.sin(way), -Math.cos(way)],
        width: width ?? SCREEN.width,
        high: high ?? SCREEN.high,
        hours: hours && [minutesOf(hours[0]), minutesOf(hours[1])],
        ahead: seed % 997,
      };
    });
  }

  private on({ at, hours }: Screen, { minutes, unpowered }: ScreenScene) {
    if (unpowered(at)) return false;
    if (!hours) return true;
    const [start, end] = hours;
    return start < end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
  }

  /** What they show now, and the tunes that start with it; without a scene there are no screens. */
  step(scene: ScreenScene | undefined): WildCue[] {
    this.scene = scene;
    const cues: WildCue[] = [];
    if (!scene) {
      this.lit = [];
      return cues;
    }
    this.lit = this.screens.map((screen) => {
      const on = this.on(screen, scene);
      const seconds = scene.time + screen.ahead;
      const { nth } = slideAt(seconds);
      const next = screen.nth !== undefined && nth === screen.nth + 1;
      if (on && next && nth !== screen.heard && nth % TUNES === 0)
        cues.push({ kind: 'jingle', id: nth, lng: screen.at[0], lat: screen.at[1] });
      screen.nth = nth;
      return {
        ...screen,
        columns: on && inside(screen.at, scene.view) ? columnsAt(screen.id, seconds) : undefined,
      };
    });
    return cues;
  }

  /** Whether any of them is in the view, for the legend. */
  within(view: Bounds): boolean {
    return !!this.scene && this.screens.some(({ at }) => inside(at, view));
  }

  /** The one that is on there, or `slack` m beside it. */
  at(place: LngLat, slack: number): Screen | undefined {
    const { scene } = this;
    return (
      scene &&
      this.screens.find((screen) => {
        const { front, side } = from(screen, place);
        const near = Math.abs(side) < screen.width / 2 + slack && Math.abs(front) < 1 + slack;
        return near && this.on(screen, scene);
      })
    );
  }

  /**
   * The visitor clicked there, `now` s by the clock: it goes on to its next ad. `at` is where that is
   * seen from.
   */
  press(
    place: LngLat,
    slack: number,
    now: number,
  ): { at: [number, number]; cue: WildCue } | undefined {
    const { scene } = this;
    const hit = this.at(place, slack);
    if (!scene || !hit) return undefined;
    const seconds = scene.time + hit.ahead;
    if (!scene.still || now - (hit.pressed ?? -Infinity) >= REST) {
      hit.pressed = now;
      hit.ahead = skipped(seconds, scene.still) - scene.time;
      // Its own tune comes now, and not again as the slide does.
      hit.heard = slideAt(seconds).nth + 1;
    }
    const [lng, lat] = hit.at;
    return {
      at: before(hit, 8),
      cue: { kind: 'jingle', id: hit.heard ?? 0, lng, lat, asked: true },
    };
  }

  readonly draw = drawScreens;
}

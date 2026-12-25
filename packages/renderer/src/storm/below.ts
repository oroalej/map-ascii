/**
 * The ground in view, for what a storm's wind takes from it and drops on it (storm/litter.ts,
 * storm/roofs.ts), and for the walls that the waves in a flood run up against (storm/swells.ts): read back from the map's own cells, as a click reads the ground round it
 * (touch/ground.ts), once the view has come to rest and now and then after.
 */
import { project, unproject } from '../camera';
import type { Meters } from '../life/sky';
import { readPatch, type Patch } from '../touch/ground';
import type { Sight, SightScene } from './sights';

export const BELOW = {
  /** From how hard a wind on, and from how close, it is worth to look: nothing flies otherwise, but water may stand. */
  wind: 0.9,
  zoom: 17.4,
  /** The view has to be at rest for so long, ms, or have moved on by so much of itself. */
  rest: 350,
  moved: 0.3,
  /** It is read again after so long, as more of the map may have come in; and sooner if the read was dropped, ms. */
  again: 15_000,
  dropped: 3000,
  /** The most samples each way from its middle. */
  most: 420,
} as const;

/** Meters east and south of the sky's anchor, which is what the gusts count in; and back. */
export function metersOf(
  { point, meters }: SightScene['anchor'],
  [lng, lat]: readonly [number, number],
): Meters {
  const [x, y] = project(lng, lat, 0);
  return [(x - point[0]) * meters, (y - point[1]) * meters];
}
export const placeOf = ({ point, meters }: SightScene['anchor'], [east, south]: Meters) =>
  unproject(point[0] + east / meters, point[1] + south / meters, 0);

/** The middle of the view and how far it goes each way from there, m. */
export type Window = { at: Meters; reach: Meters };
function windowOf({ anchor, bounds }: Pick<SightScene, 'anchor' | 'bounds'>): Window {
  const [west, south, east, north] = bounds;
  const [left, top] = metersOf(anchor, [west, north]),
    [right, bottom] = metersOf(anchor, [east, south]);
  return {
    at: [(left + right) / 2, (top + bottom) / 2],
    reach: [(right - left) / 2, (bottom - top) / 2],
  };
}
/** Whether a place is in it, by so many m or more. */
export const inWindow = ({ at, reach }: Window, [x, y]: Meters, inside = 0) =>
  Math.abs(x - at[0]) <= reach[0] - inside && Math.abs(y - at[1]) <= reach[1] - inside;

/** What was read of it: `patch` counts from its middle. */
export type Lie = Window & { patch: Patch; serial: number };

export class Below implements Sight {
  lie: Lie | undefined;
  /** Where the view is in this frame. */
  window: Window = { at: [0, 0], reach: [0, 0] };
  private serial = 0;
  private read: (Window & { camera: SightScene['camera']; since: number }) | undefined;
  /** What it waits for, however long a slow machine takes: every read ends one way or the other (readback.ts). */
  private asked: { since: number; dropped: boolean } | undefined;
  private last: SightScene['camera'] | undefined;
  private rests = 0;

  /** Whether anything flies, in this wind and from here, or streets are under water. */
  static needed = ({ lively, storm, wind, camera, level }: SightScene) =>
    lively &&
    camera.zoom >= BELOW.zoom &&
    (level > 0 || (!!wind && (storm || wind.strength >= BELOW.wind)));

  step(scene: SightScene) {
    const { camera, now, anchor } = scene;
    if (camera !== this.last) this.rests = now;
    this.last = camera;
    this.window = windowOf(scene);
    if (camera.zoom < BELOW.zoom) this.clear();
    if (!Below.needed(scene) || !this.due(camera, now)) return [];
    const ground = scene.ground([camera.lng, camera.lat]);
    if (!ground) return [];
    const { window } = this;
    const asked = { since: now, dropped: false };
    this.asked = asked;
    const done = (patch: Patch | undefined) => {
      if (this.asked !== asked) return;
      asked.dropped = !patch;
      if (!patch) return;
      this.asked = undefined;
      this.read = { ...window, camera, since: now };
      const at = metersOf(anchor, [camera.lng, camera.lat]);
      this.lie = { at, reach: window.reach, patch, serial: ++this.serial };
    };
    const at = [camera.lng, camera.lat] as const;
    readPatch(ground.reads, at, ground.frame, window.reach, done, BELOW.most);
    return [];
  }

  /** Whether the view shows what was not read yet, or not lately. */
  private due(camera: SightScene['camera'], now: number): boolean {
    const { read, asked, window } = this;
    if (asked) return asked.dropped && now - asked.since >= BELOW.dropped;
    if (!read || now - read.since >= BELOW.again) return true;
    if (read.camera === camera) return false;
    return (
      now - this.rests >= BELOW.rest ||
      [0, 1].some(
        (axis) =>
          Math.abs(window.at[axis]! - read.at[axis]!) > BELOW.moved * 2 * window.reach[axis]!,
      )
    );
  }

  clear() {
    this.lie = this.read = this.asked = undefined;
  }
}

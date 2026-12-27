/**
 * The visitor's little rain cloud on the map (SPEC.md §4 "Holds"): a hold brings it, it goes with the
 * pointer whether that is pressed or not, and a click sends it off and does nothing else.
 */
import type { Grip } from '../input';
import { clearHover, clearLifePointer } from './pointer';
import { type AtlasState, lifeActive } from './state';
import { groundAt } from './view';
import { worldWind } from './weather';

const heard = (atlas: AtlasState, comes: boolean, [lng, lat]: readonly [number, number]) =>
  atlas.emit('interact', { kind: 'raincloud', comes, lng, lat });

/** A hold on the ground: a cloud comes; or a finger fetches the one there is, which a mouse has with it. */
export function holdCloud(
  atlas: AtlasState,
  at: readonly [number, number],
  point: readonly [number, number],
  pointerType: string,
): Grip | undefined {
  const { answers } = atlas;
  const { clouds } = answers;
  if (!clouds) return;
  // A slow click is a click.
  if (pointerType === 'mouse' && sendCloudOff(atlas)) return;
  answers.cloudPoint = point;
  if (!clouds.isOut) {
    clouds.start(at, atlas.camera.zoom);
    heard(atlas, true, at);
  }
  return {
    move(to) {
      answers.cloudPoint = to;
    },
    end() {},
  };
}

/** Whether there was one to send off. */
export function sendCloudOff(atlas: AtlasState): boolean {
  const at = atlas.answers.clouds?.dismiss();
  if (!at) return false;
  atlas.drawDirty = true;
  heard(atlas, false, at);
  return true;
}

/** Takes it along for a frame: over the same spot of the screen where nothing points, as after a finger. */
export function stepCloud(atlas: AtlasState, now: number) {
  const { answers, travel, modules } = atlas;
  const { clouds } = answers;
  if (!clouds) return;
  if (clouds.isOut) answers.cloudPoint = atlas.pointer.mouseAt ?? answers.cloudPoint;
  const { cloudPoint: point } = answers;
  clouds.step(now, {
    aim: point && groundAt(atlas, point),
    zoom: atlas.camera.zoom,
    shows: lifeActive(atlas) && !travel.flight && atlas.camera.zoom >= modules.touch!.TOUCH_ZOOM,
    wind: worldWind(atlas, (now - atlas.start) / 1000),
  });
  if (clouds.moving) answers.cloudMovedAt = now;
  answers.showers = clouds.bursts();
  if (clouds.isOut || answers.showers.length)
    answers.touching = [...answers.touching, ...clouds.drawn()];
  if (clouds.shown === answers.cloudTold) return;
  answers.cloudTold = clouds.shown;
  // It may come back under a mouse that rests on something.
  if (clouds.shown) {
    clearLifePointer(atlas);
    clearHover(atlas);
  }
  atlas.emit('cloudchange', clouds.shown);
}

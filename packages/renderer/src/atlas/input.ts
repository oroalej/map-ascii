/** The visitor's hands on the map: mouse, touch and keys. */

import { panBy, zoomAround } from '../camera';
import { stepCell } from '../density';
import { FOLLOW } from '../follow';
import { attachInput, TAP_SLOP } from '../input';
import { blow } from './answers';
import { poking, tapAt, treeThere } from './clicks';
import { dropHold, handsOn } from './holds';
import { festiveUnder } from './events';
import { lampAt, signalAt } from './mains';
import { clearHover, clearLifePointer, cursorRipplesEnabled, lifePointer } from './pointer';
import { billboardAt } from './billboards';
import { raisedAt } from './raised';
import { screenAt } from './screens';
import { cloudAt } from './slopes';
import { sendCloudOff, unparkCloud } from './little-cloud';
import { type AtlasState, lifeRunning } from './state';
import { applyCamera, byUser, endRide } from './travel';
import { useTool } from './tools';
import { cssSize, groundAt } from './view';

/** The visitor's hands on the map: mouse, touch and keys. */
export const listen = (atlas: AtlasState) => {
  const { travel, limits, pointer, clicks, modules, holds } = atlas;
  return attachInput(atlas.canvas, {
    pan: (dx, dy, pinch) => {
      if (travel.ride) {
        if (pinch) return;
        // A tap that slips a little still arrives here first.
        const at = performance.now();
        const more = at - travel.pull.at < FOLLOW.pullMs;
        travel.pull = {
          x: dx + (more ? travel.pull.x : 0),
          y: dy + (more ? travel.pull.y : 0),
          at,
        };
        if (Math.hypot(travel.pull.x, travel.pull.y) < TAP_SLOP) return;
        endRide(atlas);
      }
      byUser(atlas, () => applyCamera(atlas, panBy(atlas.camera, dx, dy), true))();
    },
    zoom: byUser(atlas, (delta: number, anchor: [number, number]) => {
      const zoom = Math.min(limits.maxZoom, Math.max(limits.minZoom, atlas.camera.zoom + delta));
      travel.ride?.keepZoom();
      // Whoever is followed stays in the middle.
      applyCamera(atlas, zoomAround(atlas.camera, zoom, travel.ride ? [0, 0] : anchor), true);
    }),
    mouse: (point) => (pointer.mouseAt = point),
    pointerActivity: (left) => {
      clicks.tapPointer = { revision: clicks.tapPointer.revision + 1, left };
    },
    hover: (point) => {
      // A click only sends the cloud off (little-cloud.ts), so nothing under it says that it can be
      // clicked; but whoever minds the mouse still does.
      const clouded = !!atlas.answers.clouds?.shown;
      if (point && !travel.flight && !travel.ride && lifeRunning(atlas)) {
        pointer.lifeHover.pointer(clouded ? null : point);
        pointer.leash = clouded ? point : null;
        const at = atlas.dpr > 0 ? lifePointer(atlas, cssSize(atlas)) : undefined,
          css = stepCell(atlas.schedule, atlas.picture.step ?? 0);
        if (at)
          pointer.cursorEffects.move(
            point,
            at,
            performance.now(),
            { w: css.width, h: css.height },
            cursorRipplesEnabled(atlas),
          );
      } else clearLifePointer(atlas);
      if (point && travel.ride?.kind === 'dog' && !travel.flight && lifeRunning(atlas))
        pointer.leash = point;
      if (point && !travel.ride && !clouded) {
        pointer.pointerOver = true;
        pointer.picker.hover(point);
      } else clearHover(atlas);
    },
    poking: (point, pointerType) =>
      !!atlas.tools.on ||
      !!atlas.answers.clouds?.isParked(groundAt(atlas, point)) ||
      poking(atlas, point, performance.now()) ||
      cloudAt(atlas, point) ||
      screenAt(atlas, point, pointerType) ||
      !!billboardAt(atlas, point) ||
      !!raisedAt(atlas, point) ||
      (!clicks.tapFactual &&
        !!(
          lampAt(atlas, point, pointerType) ||
          signalAt(atlas, point, pointerType) ||
          festiveUnder(atlas, point, pointerType) ||
          treeThere(atlas, point)
        )),
    flick: ({ from, to, speed }) => {
      if (!atlas.tools.on) blow(atlas, { from, to, speed });
    },
    press: (point, pointerType) => {
      dropHold(atlas);
      // Nothing is petted or lifted while a click is to set something off.
      if (atlas.tools.on || !modules.touch || !handsOn(atlas)) return;
      if (cloudAt(atlas, point) && !atlas.answers.clouds?.shown) return;
      holds.holdGeneration = atlas.people.drawnLife?.generation;
      return (holds.hold = new modules.touch.Hold(point, pointerType, holds.holdMap));
    },
    tap: (point, pointerType, clicked) =>
      sendCloudOff(atlas) ||
      (!atlas.tools.on && unparkCloud(atlas, groundAt(atlas, point))) ||
      tapAt(atlas, point, pointerType, clicked),
    enter: () => {
      if (!atlas.tools.on) return false;
      const { width, height } = cssSize(atlas);
      useTool(atlas, [width / 2, height / 2], 'mouse');
      return true;
    },
  });
};

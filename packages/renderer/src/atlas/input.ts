/** The visitor's hands on the map: mouse, touch and keys. */

import { panBy, zoomAround } from '../camera';
import { stepCell } from '../density';
import { FOLLOW } from '../follow';
import { attachInput, TAP_SLOP } from '../input';
import { blow } from './answers';
import { poking, tapAt } from './clicks';
import { dropHold, handsOn } from './holds';
import { lampAt, signalAt } from './mains';
import { clearHover, clearLifePointer, cursorRipplesEnabled, lifePointer } from './pointer';
import { billboardAt } from './billboards';
import { raisedAt } from './raised';
import { screenAt } from './screens';
import { cloudAt } from './slopes';
import { type AtlasState, lifeRunning } from './state';
import { applyCamera, byUser, endRide } from './travel';
import { useTool } from './tools';
import { cssSize } from './view';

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
      if (point && !travel.flight && !travel.ride && lifeRunning(atlas)) {
        pointer.lifeHover.pointer(point);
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
      if (point && !travel.ride) {
        pointer.pointerOver = true;
        pointer.picker.hover(point);
      } else clearHover(atlas);
    },
    poking: (point, pointerType) =>
      !!atlas.tools.on ||
      poking(atlas, point, performance.now()) ||
      cloudAt(atlas, point) ||
      screenAt(atlas, point, pointerType) ||
      !!billboardAt(atlas, point) ||
      !!raisedAt(atlas, point) ||
      (!clicks.tapFactual &&
        !!(lampAt(atlas, point, pointerType) || signalAt(atlas, point, pointerType))),
    flick: ({ from, to, speed }) => {
      if (!atlas.tools.on) blow(atlas, { from, to, speed });
    },
    press: (point, pointerType) => {
      dropHold(atlas);
      // Nothing is petted or lifted while a click is to set something off.
      if (atlas.tools.on || !modules.touch || !handsOn(atlas) || cloudAt(atlas, point)) return;
      holds.holdGeneration = atlas.people.drawnLife?.generation;
      return (holds.hold = new modules.touch.Hold(point, pointerType, holds.holdMap));
    },
    tap: (point, pointerType) => tapAt(atlas, point, pointerType),
    enter: () => {
      if (!atlas.tools.on) return false;
      const { width, height } = cssSize(atlas);
      useTool(atlas, [width / 2, height / 2], 'mouse');
      return true;
    },
  });
};

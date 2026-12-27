import type { CameraState } from '@atlas/shared';
import { viewportFor } from '../camera';
import { characterMeters } from '../characters';
import { focusHighlights } from '../focus';
import { CursorEffects } from '../life/cursor-effects';
import { LifeHoverController } from '../life/hover';
import { labelsCoverPoint, type lifeRaster } from '../passes';
import { MAX_HIGHLIGHT, Picker, type PickResult } from '../picking';
import { handsOn } from './holds';
import { signalAt } from './mains';
import { cellDev } from './picture';
import { cloudAt } from './slopes';
import { type AtlasState, lifeActive } from './state';
import { waterInReach, waterNamed } from './storm';
import { TOOL_CURSOR } from './tools';
import { drawingReach, footOf, groundAt, view } from './view';

const EMPTY_OWNERS = new Uint32Array(0);

const EMPTY_LIFE_CELLS = new Uint8Array(0);

/** Where the mouse is and what it is on, and what is lit up for it. */
export class PointerState {
  readonly cursorEffects = new CursorEffects();
  cursorCrownDirty = false;
  cursorCrownActive = false;

  /**
   * Where the mouse is while a dog is followed, which goes after it, or the little cloud is out: nothing
   * is hovered then.
   */
  leash: readonly [number, number] | null = null;

  /** What the mouse is on, with facts or without, once that is known. */
  mouseIndex: number | undefined;
  readonly lifeHover: LifeHoverController;

  /** Keep a geographic mouse point while its input, camera and CSS size stay unchanged. */
  pointerProjection: {
    point: readonly [number, number];
    camera: CameraState;
    width: number;
    height: number;
    at: readonly [number, number];
  } | null = null;

  // Selection and highlights, by feature id; resolved to id-buffer indices each frame, since a
  // feature's index is only known once a tile containing it has loaded.
  selectedId: string | null = null;
  highlightedIds: readonly string[] = [];
  hoverIndex = 0;
  readonly highlightIndices = new Uint32Array(MAX_HIGHLIGHT);

  // Picking: at most one id-buffer read per frame, after drawing (ARCHITECTURE.md §3 step 7).
  /** Whether the mouse is over the canvas; a hover answered after it left is dropped. */
  pointerOver = false;

  /** The cursor over what it is on: something with facts, a traffic light or a cloud. */
  hoverCursor = '';
  readonly picker: Picker;

  /** Where the mouse is over the canvas, CSS px, pressed or not, whether or not Life follows it. */
  mouseAt: readonly [number, number] | null = null;

  constructor(atlas: AtlasState) {
    this.lifeHover = new LifeHoverController(
      atlas.readback,
      atlas.gl.COLOR_ATTACHMENT0,
      (hover) => atlas.emit('lifehover', hover),
      (active) => {
        if (!atlas.people.itemInspection) {
          if (active) atlas.people.lifePause.pause(atlas.people.drawnLife, performance.now());
          else atlas.people.lifePause.resume(performance.now());
        }
        atlas.drawDirty = true;
      },
      (agent) => {
        if (!atlas.people.itemInspection) return;
        atlas.people.inspected =
          agent?.inspectionId === undefined
            ? undefined
            : { id: agent.inspectionId, generation: atlas.people.drawnLife?.generation };
        atlas.people.inspectionRevision++;
        atlas.drawDirty = true;
      },
    );
    this.picker = new Picker(
      atlas.readback,
      () => atlas.picture.targetsGeneration,
      ({ point, foot, click, index: hit, camera: at, size }: PickResult) => {
        // A feature that isn't interactive counts as a miss: no highlight, and no feature reported.
        const picked = click && atlas.clicks.tapFollowed ? undefined : atlas.source.feature(hit);
        const found = picked?.parentId ? atlas.source.featureById(picked.parentId) : picked;
        const feature = found && atlas.interactive(found) ? found : null;
        const featureId = feature?.id ?? null;
        const index = feature ? atlas.source.indexOf(feature.id) : 0;
        if (!click && atlas.pointer.pointerOver) atlas.pointer.mouseIndex = hit;
        if (click) {
          atlas.clicks.tapFactual = !!feature;
          const [lng, lat] = viewportFor(at, size).unproject(foot);
          atlas.emit('click', { featureId, feature, point, lngLat: [lng, lat] });
        } else if (atlas.pointer.pointerOver && index !== atlas.pointer.hoverIndex) {
          atlas.pointer.hoverIndex = index;
          atlas.drawDirty = true;
          atlas.emit('hover', { featureId, feature, point });
        }
        if (click || !atlas.pointer.pointerOver) return;
        const cursor = atlas.tools.on
          ? TOOL_CURSOR
          : feature || signalAt(atlas, point, 'mouse') || cloudAt(atlas, point)
            ? 'pointer'
            : '';
        if (cursor !== atlas.pointer.hoverCursor)
          atlas.canvas.style.cursor = atlas.pointer.hoverCursor = cursor;
      },
    );
  }
}

export const cursorRipplesEnabled = (atlas: AtlasState) =>
  atlas.camera.zoom >= 18 && atlas.knobs.waterDetail;

export function clearLifePointer(atlas: AtlasState) {
  const { pointer } = atlas;
  pointer.cursorCrownDirty ||= pointer.cursorCrownActive;
  pointer.leash = null;
  pointer.mouseIndex = undefined;
  pointer.lifeHover.pointer(null);
  pointer.cursorEffects.clear();
  pointer.pointerProjection = null;
}

export const lifePointer = (atlas: AtlasState, size: { width: number; height: number }) => {
  const { pointer } = atlas;
  const point = pointer.lifeHover.pointerPoint ?? pointer.leash;
  if (!point) {
    pointer.pointerProjection = null;
    return undefined;
  }
  if (
    pointer.pointerProjection?.point !== point ||
    pointer.pointerProjection.camera !== atlas.camera ||
    pointer.pointerProjection.width !== size.width ||
    pointer.pointerProjection.height !== size.height
  ) {
    const at = viewportFor(atlas.camera, size).unproject(point);
    pointer.pointerProjection = {
      point,
      camera: atlas.camera,
      width: size.width,
      height: size.height,
      at: [at[0], at[1]],
    };
  }
  return pointer.pointerProjection.at;
};

export const selectedIndex = (atlas: AtlasState) =>
  atlas.pointer.selectedId ? atlas.source.indexOf(atlas.pointer.selectedId) : 0;

export const highlights = (atlas: AtlasState) => {
  const { source, pointer } = atlas;
  let highlightCount = 0;
  // While a legend entry is focused, highlighted cells are its members (the glyph pass lights
  // them like a focused class), so tour highlights step aside.
  const members = focusHighlights(atlas.focus, source);
  if (members) {
    for (const index of members)
      if (highlightCount < MAX_HIGHLIGHT) pointer.highlightIndices[highlightCount++] = index;
  } else {
    for (const id of pointer.highlightedIds) {
      const index = source.indexOf(id);
      if (index > 0 && highlightCount < MAX_HIGHLIGHT)
        pointer.highlightIndices[highlightCount++] = index;
    }
  }
  return {
    hover: pointer.hoverIndex,
    selected: selectedIndex(atlas),
    highlight: pointer.highlightIndices,
    highlightCount,
  };
};

export const clearHover = (atlas: AtlasState) => {
  const { pointer } = atlas;
  pointer.pointerOver = false;
  atlas.canvas.style.cursor = pointer.hoverCursor = '';
  pointer.picker.cancelHover();
  if (pointer.hoverIndex === 0) return;
  pointer.hoverIndex = 0;
  atlas.drawDirty = true;
  atlas.emit('hover', { featureId: null, feature: null, point: null });
};

/** Who or what the mouse is on. */
export const pointLife = (atlas: AtlasState, raster: ReturnType<typeof lifeRaster>) => {
  const { picture, pointer, people, events, cells, modules } = atlas;
  if (!picture.targets || !picture.programs) return;
  pointer.lifeHover.update(
    pointer.lifeHover.hasPointer &&
      !picture.programs.boot &&
      (people.lifeShown || events.folkloreQuads.length > 0 || waterInReach(atlas)) &&
      lifeActive(atlas) &&
      !atlas.timeline.playbill.story?.quiet &&
      !atlas.travel.flight &&
      atlas.watch.watched()
      ? {
          targets: picture.targets,
          generation: people.drawnLife?.generation,
          grid: {
            shiftX: cells.grid.shiftX,
            shiftY: cells.grid.shiftY,
            cellWidth: cellDev(atlas).w,
            cellHeight: cellDev(atlas).h,
          },
          dpr: atlas.dpr,
          reach: drawingReach(atlas),
          geometry: `${picture.targetsGeneration}/${cells.speechGeometry}/${(atlas.view.drawnCamera ?? atlas.camera).lng}/${(atlas.view.drawnCamera ?? atlas.camera).lat}/${(atlas.view.drawnCamera ?? atlas.camera).zoom}/${cells.grid.originCol}/${cells.grid.originRow}/${cells.grid.shiftX}/${cells.grid.shiftY}/${atlas.dpr}/${cellDev(atlas).w}/${cellDev(atlas).h}`,
          revision: raster?.revision ?? 0,
          owners: raster?.owners ?? EMPTY_OWNERS,
          life: raster?.life ?? EMPTY_LIFE_CELLS,
          agents: people.lifeAgents,
          conceals: events.festive?.conceals,
          holds: handsOn(atlas),
          folklore: events.folkloreQuads,
          hidden: modules.tiltRead?.hidden,
          river: modules.tiltRead?.river,
          // Nothing on the ground is to be pointed at where a building leans over it.
          thing: (point) =>
            atlas.fire.fires?.labelAt(
              groundAt(atlas, footOf(atlas, point)),
              characterMeters(atlas.camera),
            ) ??
            (modules.tiltRead?.at(point)?.built
              ? undefined
              : (atlas.storm.sights?.labelAt(
                  groundAt(atlas, point),
                  characterMeters(atlas.camera),
                ) ?? waterNamed(atlas, point))),
          labelsCover: (point) =>
            labelsCoverPoint(picture.targets!, point, atlas.dpr, {
              shiftX: cells.labelGrid.shiftX,
              shiftY: cells.labelGrid.shiftY,
              cellWidth: view(atlas).labelDev.w,
              cellHeight: view(atlas).labelDev.h,
            }),
        }
      : null,
    performance.now(),
  );
};

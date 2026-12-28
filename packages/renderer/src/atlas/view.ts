import type { CameraState } from '@atlas/shared';
import { skyMeters } from '../life/sky';
import { asciiBox } from '../ascii';
import { viewportFor } from '../camera';
import { cellStep, detailZoom, stepCell } from '../density';
import type { LngLatBounds } from '../life/procession';
import { metersPerCssPx, type View } from '../passes';
import { seenAt, tiltOf } from '../tilt';
import type { GroundFrame } from '../touch/ground';
import { cellDev } from './picture';
import type { AtlasState } from './state';
import { flooding } from './storm';

export const sameCamera = (a: CameraState, b: CameraState) =>
  a.lat === b.lat && a.lng === b.lng && a.zoom === b.zoom;

/** Where the camera looks: from places to the screen and back. */
export class ViewState {
  /** The camera and CSS size of the last completed draw: picks and surface reads use them. */
  drawnCamera: CameraState | undefined;
  drawnSize = { width: 1, height: 1 };

  /** The view's ground bounds, [west, south, east, north], kept while the camera and size stay. */
  bounds: { camera: CameraState; width: number; height: number; at: LngLatBounds } | null = null;

  /** `footOf` for whoever is given it, the same each time. */
  readonly footOf: (point: readonly [number, number]) => readonly [number, number];

  constructor(atlas: AtlasState) {
    this.footOf = (point) => footOf(atlas, point);
  }
}

export const lifeCell = (atlas: AtlasState) =>
  stepCell(atlas.lifeSchedule, cellStep(atlas.lifeSchedule, atlas.camera.zoom));

/** The canvas in CSS pixels. Until the first frame sizes it (`resize`), its place on the page. */
export const cssSize = (atlas: AtlasState) => {
  const { canvas } = atlas;
  return atlas.dpr > 0
    ? { width: canvas.width / atlas.dpr, height: canvas.height / atlas.dpr }
    : { width: Math.max(1, canvas.clientWidth), height: Math.max(1, canvas.clientHeight) };
};

export const view = (atlas: AtlasState): View => ({
  camera: atlas.camera,
  dpr: atlas.dpr,
  cellDev: cellDev(atlas),
  labelDev: atlas.picture.themeRes?.label.cellDev ?? { w: 1, h: 1 },
  detailZoom: detailZoom(
    atlas.camera.zoom,
    stepCell(atlas.schedule, atlas.picture.step ?? 0).width,
  ),
  width: atlas.canvas.width,
  height: atlas.canvas.height,
});

/** The view's own tiles, for Life (never the window's margin), without asking for any. */
export const viewTiles = (atlas: AtlasState) =>
  atlas.tileCache.tilesToDraw(atlas.camera, cssSize(atlas), false);

/** Where a place, or what counts as so high over it (tilt.ts `raisedOf`), is seen in the picture on screen, CSS px. */
export const onScreen = (atlas: AtlasState, at: readonly [number, number], high?: number) => {
  const { camera, ...size } = pictureOf(atlas);
  return seenAt(tiltSeen(atlas), viewportFor(camera, size).project(at), high);
};

/** How the picture on screen leans, in CSS px. */
export const tiltSeen = (atlas: AtlasState) => tiltOf(atlas.tilt, { ...pictureOf(atlas), dpr: 1 });

export const pictureOf = (atlas: AtlasState) => {
  const { drawnCamera, drawnSize } = atlas.view;
  return drawnCamera
    ? { camera: drawnCamera, ...drawnSize }
    : { camera: atlas.camera, ...cssSize(atlas) };
};

export const viewBounds = (atlas: AtlasState): LngLatBounds => {
  const { view } = atlas;
  const { width, height } = cssSize(atlas);
  if (
    view.bounds?.camera !== atlas.camera ||
    view.bounds.width !== width ||
    view.bounds.height !== height
  ) {
    const [[west, south], [east, north]] = viewportFor(atlas.camera, {
      width,
      height,
    }).getBounds();
    view.bounds = { camera: atlas.camera, width, height, at: [west, south, east, north] };
  }
  return view.bounds.at;
};

/** Where what is seen at a point of the canvas stands: with nothing that leans, there. */
export const footOf = (atlas: AtlasState, point: readonly [number, number]) =>
  atlas.modules.tiltRead?.at(point)?.foot ?? point;

/** How far beside its cells a person's drawing reaches (drawings/agents.ts), in cells. */
export const drawingReach = (atlas: AtlasState): [number, number] => {
  const [wide, tall] = asciiBox(atlas.camera.zoom, atlas.dpr);
  return [(1.5 * wide) / cellDev(atlas).w, tall / cellDev(atlas).h];
};

/** Where a point on the canvas is on the ground, by the picture on screen. */
export const groundAt = (atlas: AtlasState, point: readonly [number, number]) =>
  viewportFor(
    atlas.view.drawnCamera ?? atlas.camera,
    atlas.view.drawnCamera ? atlas.view.drawnSize : cssSize(atlas),
  ).unproject(point);

/** The picture round a place, to be read back from these cells (touch/ground.ts). */
export const groundFrame = (
  atlas: AtlasState,
  at: readonly [number, number],
  cells: GroundFrame['targets'],
): GroundFrame => {
  const perPx = metersPerCssPx(atlas.camera) / atlas.dpr;
  return {
    targets: cells,
    cell: atlas.cells.placement!.toCell(...at),
    cellMeters: [cellDev(atlas).w * perPx, cellDev(atlas).h * perPx],
    attachments: [atlas.gl.COLOR_ATTACHMENT0, atlas.gl.COLOR_ATTACHMENT2],
    featureAt: (index) => atlas.source.feature(index) ?? null,
    meters: skyMeters(atlas.sky, at),
    flooded: flooding(atlas) ? atlas.storm.waters!.depth(...at) : 0,
  };
};

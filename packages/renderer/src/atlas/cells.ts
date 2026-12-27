import type { CameraState } from '@atlas/shared';
import { FIREWORKS } from '../fireworks-layout';
import type { CellTargets } from '../gpu';
import { asciiBox } from '../ascii';
import { holdGrid, type HeldGrid } from '../hold';
import { gridContains, screenArea, shiftGrid, windowMargin } from '../grid';
import { AtlasLabels, type LabelSource } from '../label-controller';
import { billboardPlaces, screenPlaces, signAreas } from '../label-boards';
import { nameRules } from '../label-names';
import { LabelRank } from '../labels';
import { LIFE_TILE_MIN_ZOOM } from '../life/config';
import {
  cellPass,
  type Grid,
  type GridPlacement,
  labelsCoverPoint,
  placeGrid,
  type TileDraw,
  type View,
} from '../passes';
import type { TileLabel } from '../raster/geometry';
import type * as RoadsModule from '../roads';
import { type TileId, tileKey } from '../tiles';
import { tiltOf } from '../tilt';
import { billboardsShow, characterOf } from './billboards';
import { syncLamps } from './lights';
import { syncLife } from './people';
import { selectedIndex } from './pointer';
import { screensShow } from './screens';
import type { AtlasState } from './state';
import { syncFixtures, syncResidentialSites } from './street';
import type { LabelInView } from './types';
import { view, viewTiles } from './view';

/** While the camera keeps moving, side work for unchanged tiles runs at most this often. */
const SIDE_MS = 100;

/** What keeps its name while a scene plays. */
const STREET_RANKS: ReadonlySet<LabelRank> = new Set([
  LabelRank.roadMajor,
  LabelRank.street,
  LabelRank.streetMinor,
]);

/** The map in cells: where its window lies, the cell pass, and the names on it. */
export class CellsState {
  cellsTargets: CellTargets | undefined;
  grid: Grid = { originCol: 0, originRow: 0, shiftX: 0, shiftY: 0 };
  /** Where the grids are held while the camera zooms (hold.ts): of the cells, the names, and the characters. */
  held: { cells: HeldGrid; labels: HeldGrid; letters: HeldGrid } | undefined;
  labelGrid: Grid;
  placement: GridPlacement | undefined;

  /** The tiles the last cell pass drew, whose tree crowns the crown pass draws over it. */
  crownTiles: TileDraw[] = [];

  /** What the last cell pass drew, for the road layer's strips. */
  roadLayers: RoadsModule.RoadLayers | undefined;

  // Label-only redraws also invalidate speech and hover visibility evidence.
  speechGeometry = 0;
  readonly names: AtlasLabels;
  labelsForReport: TileLabel[] | undefined;
  labelVisibilityDirty = false;
  labelWindow: GridPlacement | undefined;

  /** The camera and CSS size the window's tiles were asked for, kept while it stays frozen. */
  windowTiles: { camera: CameraState; size: { width: number; height: number } };

  /** The Life tiles the view held when Life was last synchronized. */
  lifeMembership = '';

  /**
   * Side work that follows the view's tiles (Life membership and preparation focus, firework
   * sites). While the camera keeps moving it runs at most every `SIDE_MS` for the same tiles,
   * and once more `SETTLE_MS` after the camera stops; changed tiles, settings or tile arrivals
   * run it at once. Life's bounds travel with every frame request regardless.
   */
  sideAt = -Infinity;
  sideTiles = '';
  sideSettle = false;

  /** The last camera move that left side work pending (a zoom or an in-margin pan). */
  movedAt = -Infinity;
  drawnZoom: number | undefined;

  /** Compare the whole visible-label payload, including changed names and source anchors. */
  reportedLabels: LabelInView[] | undefined;

  /** Of `roadLayers`, the tiles on screen: the same object for as long as nothing has moved. */
  shownLayers: { of: unknown[]; layers: RoadsModule.RoadLayers | undefined } | undefined;

  constructor(atlas: AtlasState) {
    this.labelGrid = this.grid;
    const { names, billboards, screens } = atlas.options;
    const places = [billboardPlaces(billboards), screenPlaces(screens)] as const;
    this.names = new AtlasLabels(
      (v) =>
        atlas.modules.tiltRead?.nameLift(tiltOf(atlas.tilt, v), (id) => atlas.source.feature(id)),
      names && nameRules(names, (id) => atlas.source.feature(id)?.landmarkId),
      (v, placement) =>
        signAreas(
          [...(billboardsShow(atlas) ? places[0] : []), ...(screensShow(atlas) ? places[1] : [])],
          v,
          placement,
          characterOf(atlas),
          atlas.modules.tiltRead && tiltOf(atlas.tilt, v),
        ),
    );
    this.windowTiles = { camera: atlas.camera, size: { width: 1, height: 1 } };
  }
}

/**
 * The frozen window the cells were drawn for (grid.ts `PAN_MARGIN`): its zoom, pixel ratio and
 * cell sizes, with the label window placed beside it. A pan that stays inside both windows
 * only moves their offsets (`shiftCells`); anything else places and draws them again.
 */
const windowKey = (v: View) =>
  `${v.camera.zoom} ${v.dpr} ${v.cellDev.w} ${v.cellDev.h} ${v.labelDev.w} ${v.labelDev.h}`;

const holdGrids = (cells: CellsState, v: View) =>
  (cells.held = {
    cells: holdGrid(v, [v.cellDev.w, v.cellDev.h], cells.held?.cells),
    labels: holdGrid(v, [v.labelDev.w, v.labelDev.h], cells.held?.labels),
    letters: holdGrid(v, asciiBox(v.camera.zoom, v.dpr), cells.held?.letters),
  });

const sameArea = (a: ReturnType<typeof screenArea>, b: ReturnType<typeof screenArea>) =>
  a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom;

const lifeMembershipOf = (atlas: AtlasState, tiles: readonly TileId[]) =>
  tiles
    .filter((tile) => tile.z >= LIFE_TILE_MIN_ZOOM && atlas.tileCache.get(tile))
    .map(tileKey)
    .join(',');

export const syncView = (atlas: AtlasState, tiles: readonly TileId[], at: number) => {
  const { cells } = atlas;
  syncLife(atlas, tiles);
  syncResidentialSites(atlas, tiles);
  cells.lifeMembership = lifeMembershipOf(atlas, tiles);
  cells.sideAt = at;
  cells.sideSettle = false;
};

/**
 * Move the cells for a pan inside the frozen window, if that is all it takes; whether it was.
 * Labels, visible classes and fixture visibility follow the new offset from what is already
 * drawn; Life hears of the view's tiles when they change.
 */
export const shiftCells = (atlas: AtlasState, now: number): boolean => {
  const { picture, cells, tileCache } = atlas;
  if (
    !picture.targets ||
    !cells.placement ||
    !cells.labelWindow ||
    atlas.cellsFor === null ||
    cells.cellsTargets !== picture.targets
  )
    return false;
  const v = view(atlas);
  if (windowKey(v) !== atlas.cellsFor) return false;
  const next = shiftGrid(v, v.cellDev, cells.placement.grid);
  const nextLabels = shiftGrid(v, v.labelDev, cells.labelWindow.grid);
  if (
    !gridContains(next, v.cellDev, v, picture.targets.cols, picture.targets.rows) ||
    !gridContains(nextLabels, v.labelDev, v, picture.targets.labelCols, picture.targets.labelRows)
  )
    return false;
  const moved =
    !sameArea(screenArea(v, next), screenArea(v, cells.grid)) ||
    !sameArea(screenArea(v, nextLabels, v.labelDev), screenArea(v, cells.labelGrid, v.labelDev));
  // The window's projection (toCell, tile matrices) stays; only the offset in it changes.
  cells.placement = { ...cells.placement, grid: next };
  cells.labelWindow = { ...cells.labelWindow, grid: nextLabels };
  holdGrids(cells, v);
  cells.grid = next;
  cells.labelGrid = nextLabels;
  cells.labelVisibilityDirty = true;
  // Coarse coverage can arrive and draw while the detailed window still loads; keep asking
  // for the window's tiles (one that arrives draws the cells again).
  tileCache.regionTilesForView(cells.windowTiles.camera, cells.windowTiles.size);
  tileCache.tilesToDraw(cells.windowTiles.camera, cells.windowTiles.size);
  cells.movedAt = now;
  if (moved) {
    // Whole cells came onto or left the screen: what it shows and names is worked out again.
    atlas.reads.classesStale = true;
    if (
      picture.themeRes &&
      picture.programs &&
      atlas.timed('labels', () => cells.names.readmit(picture.targets!, v, cells.labelWindow!))
    ) {
      cells.labelsForReport = atlas.timed('labels', () =>
        cells.names.draw(
          atlas.gl,
          picture.targets!,
          picture.themeRes!,
          v,
          cells.labelWindow!,
          picture.programs!,
          selectedIndex(atlas),
          atlas.pointer.hoverIndex,
        ),
      );
      cells.speechGeometry++;
    }
    const tiles = atlas.timed('sideWork', () => viewTiles(atlas));
    if (lifeMembershipOf(atlas, tiles) !== cells.lifeMembership || now - cells.sideAt >= SIDE_MS)
      atlas.timed('sideWork', () => syncView(atlas, tiles, now));
    else cells.sideSettle = true;
  } else cells.sideSettle = true;
  return true;
};

/** The cell pass where the window is, and of the tiles it was placed for. */
export const drawMap = (atlas: AtlasState, v: View) => {
  const { picture, cells, year } = atlas;
  atlas.timed('cellPass', () =>
    cellPass(
      atlas.gl,
      picture.programs!,
      picture.targets!,
      v,
      cells.placement!,
      cells.roadLayers!,
      year.nature.river,
    ),
  );
  year.cellRiver = year.nature.river;
  year.riverDirty = false;
  atlas.reads.classesStale = true;
};

/** Place the windows at the camera and draw them: the cell pass, labels, and their inputs. */
export const drawCells = (atlas: AtlasState, now: number) => {
  const { picture, cells, tileCache, timeline } = atlas;
  if (!picture.targets || !picture.programs || !picture.themeRes) return;
  const v = view(atlas);
  const invalidated = atlas.cellsFor === null;
  const held = holdGrids(cells, v);
  cells.placement = placeGrid(
    v,
    v.cellDev,
    picture.targets.cols,
    picture.targets.rows,
    windowMargin(v, v.cellDev),
    held.cells.slip,
  );
  cells.placement.grid.letters = held.letters.slip;
  cells.grid = cells.placement.grid;
  cells.labelWindow = placeGrid(
    v,
    v.labelDev,
    picture.targets.labelCols,
    picture.targets.labelRows,
    windowMargin(v, v.labelDev),
    held.labels.slip,
  );
  cells.labelGrid = cells.labelWindow.grid;
  atlas.cellsFor = windowKey(v);
  cells.cellsTargets = picture.targets;
  // The window's tiles: as many CSS pixels as either target spans, around the camera.
  cells.windowTiles = {
    camera: atlas.camera,
    size: {
      width:
        Math.max(picture.targets.cols * v.cellDev.w, picture.targets.labelCols * v.labelDev.w) /
        atlas.dpr,
      height:
        Math.max(picture.targets.rows * v.cellDev.h, picture.targets.labelRows * v.labelDev.h) /
        atlas.dpr,
    },
  };
  atlas.source.setFireworksActive(
    !!atlas.day.season?.fireworks && atlas.camera.zoom < FIREWORKS.hideZoom,
  );
  const regionTiles = tileCache.regionTilesForView(
    cells.windowTiles.camera,
    cells.windowTiles.size,
  );
  const tiles = tileCache.tilesToDraw(cells.windowTiles.camera, cells.windowTiles.size);
  const inView = viewTiles(atlas);
  const zooming = cells.drawnZoom !== undefined && cells.drawnZoom !== atlas.camera.zoom;
  cells.drawnZoom = atlas.camera.zoom;
  if (zooming) cells.movedAt = now;
  const membership = `${tiles.map(tileKey).join(',')}|${lifeMembershipOf(atlas, inView)}`;
  if (invalidated || !zooming || membership !== cells.sideTiles || now - cells.sideAt >= SIDE_MS) {
    cells.sideTiles = membership;
    atlas.timed('sideWork', () => syncView(atlas, inView, now));
  } else cells.sideSettle = true;
  atlas.timed('sideWork', () => {
    syncLamps(atlas, tiles);
    syncFixtures(atlas, tiles);
  });
  const labels: LabelSource[] = [];
  // The names of places would stand on what plays there.
  const named = timeline.playbill.story ? timeline.playbill.story.names : true;
  const layer = (ids: readonly TileId[]): TileDraw[] => {
    const out: TileDraw[] = [];
    for (const tile of ids) {
      const loaded = tileCache.get(tile);
      if (!loaded) continue;
      labels.push({
        labels: named
          ? loaded.labels
          : named === false
            ? []
            : loaded.labels.filter(({ rank }) => STREET_RANKS.has(rank)),
        zoom: tile.z,
      });
      out.push({ tile, mesh: loaded.mesh });
    }
    return out;
  };
  // The region's own features first, from their coarser tiles (DATA.md §2 step 05).
  const region = layer(regionTiles);
  cells.crownTiles = layer(tiles);
  cells.roadLayers = { region, tiles: cells.crownTiles };
  atlas.drawableBuffers = region.length > 0 || cells.crownTiles.length > 0;
  drawMap(atlas, v);
  atlas.timed('labels', () => {
    cells.names.collect(picture.targets!, v, cells.labelWindow!, labels);
    cells.labelsForReport = cells.names.draw(
      atlas.gl,
      picture.targets!,
      picture.themeRes!,
      v,
      cells.labelWindow!,
      picture.programs!,
      selectedIndex(atlas),
      atlas.pointer.hoverIndex,
    );
  });
  cells.speechGeometry++;
};

export const reportLabels = (atlas: AtlasState, placed: readonly TileLabel[]) => {
  const { cells } = atlas;
  let changed: LabelInView[] | undefined;
  let count = 0;
  for (const label of placed) {
    const kind =
      label.rank === LabelRank.landmark
        ? 'landmark'
        : label.rank === LabelRank.monument
          ? 'monument'
          : label.rank === LabelRank.street ||
              label.rank === LabelRank.streetMinor ||
              label.rank === LabelRank.roadMajor
            ? null
            : 'place';
    if (!kind) continue;
    const featureId = atlas.source.feature(label.id)?.id;
    if (!featureId) continue;
    const old = cells.reportedLabels?.[count];
    if (
      !changed &&
      (!old ||
        old.featureId !== featureId ||
        old.name !== label.text ||
        old.kind !== kind ||
        old.lngLat[0] !== label.lng ||
        old.lngLat[1] !== label.lat)
    ) {
      changed = cells.reportedLabels?.slice(0, count) ?? [];
    }
    if (changed)
      changed.push({ featureId, name: label.text, kind, lngLat: [label.lng, label.lat] });
    count++;
  }
  if (!changed && cells.reportedLabels && count === cells.reportedLabels.length) return;
  cells.reportedLabels = changed ?? cells.reportedLabels?.slice(0, count) ?? [];
  // Event consumers may mutate the public payload; retain an independent comparison snapshot.
  atlas.emit(
    'labelschange',
    cells.reportedLabels.map((label) => ({ ...label, lngLat: [...label.lngLat] })),
  );
};

/** Names move with their roofs, and are placed with the cells. */
export const placeNames = (atlas: AtlasState) => {
  atlas.cellsFor = null;
  atlas.cellDirty = atlas.drawDirty = true;
};

export const layersShown = (atlas: AtlasState) => {
  const { cells, modules } = atlas;
  const of = [cells.roadLayers, cells.placement, atlas.camera, modules.roads];
  if (!cells.shownLayers || of.some((part, i) => part !== cells.shownLayers!.of[i]))
    cells.shownLayers = {
      of,
      layers:
        cells.roadLayers && cells.placement && modules.roads
          ? modules.roads.layersInView(
              cells.roadLayers,
              cells.placement,
              atlas.picture.targets!,
              view(atlas),
              cells.grid,
            )
          : cells.roadLayers,
    };
  return cells.shownLayers.layers;
};

/** Where the names' own cells lie on the screen. */
export const labelPicking = (atlas: AtlasState) => ({
  shiftX: atlas.cells.labelGrid.shiftX,
  shiftY: atlas.cells.labelGrid.shiftY,
  cellWidth: view(atlas).labelDev.w,
  cellHeight: view(atlas).labelDev.h,
});

export const labelOver = (atlas: AtlasState, point: readonly [number, number]) =>
  labelsCoverPoint(atlas.picture.targets!, point, atlas.dpr, labelPicking(atlas));

/** Whether a name is over what stands in the street at a point, or a building that leans. */
export const covered = (atlas: AtlasState, point: readonly [number, number]) =>
  labelOver(atlas, point) || atlas.modules.tiltRead?.at(point)?.built;

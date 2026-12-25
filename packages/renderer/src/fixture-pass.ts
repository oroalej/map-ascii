/**
 * Packs what stands along the streets into the cells and uploads it. Only the full shaders draw any of
 * it, so it comes with them (late.ts).
 */
import { SEASON_ZOOM, ZOOM_FADE } from '@atlas/shared';
import { project } from './camera';
import { characterWidth } from './characters';
import { fixturesOf } from './fixture-cache';
import { type CellTargets, type GL, uploadFixtures, uploadSignalLights } from './gpu';
import type { ThemeResources } from './gpu-context';
import { type GridPlacement, metersPerCssPx, screenArea, type View } from './grid';
import {
  createFixturePackingScratch,
  cullFixtures,
  FixtureSight,
  type FixtureVisibility,
  packFixtures,
  packSignalLights,
  type PalayState,
  SIGNAL_POOL,
  type StreetFixture,
  updateFixtureSignals,
} from './life/fixtures';
import type { SignalOffsets } from './life/signals';

/** Fixture visibility for `viewport`, from the sight bits recorded while packing. */
function updateFixtureSight(
  visibility: FixtureVisibility,
  sight: Uint16Array,
  cols: number,
  rows: number,
  viewport: ReturnType<typeof screenArea>,
) {
  let bits = 0;
  for (let r = Math.max(0, viewport.top); r <= Math.min(rows - 1, viewport.bottom); r++)
    for (let c = Math.max(0, viewport.left); c <= Math.min(cols - 1, viewport.right); c++)
      bits |= sight[r * cols + c]!;
  visibility.streetlights = (bits & FixtureSight.streetlights) !== 0;
  visibility.trafficSignals = (bits & FixtureSight.trafficSignals) !== 0;
  visibility.utilities = (bits & FixtureSight.utilities) !== 0;
  if (bits & FixtureSight.pedestrianSignals) visibility.pedestrianSignals = true;
  else delete visibility.pedestrianSignals;
  if ('palay' in visibility) visibility.palay = (bits & FixtureSight.palay) !== 0;
  const seasonal = visibility.seasonal;
  if (seasonal)
    for (const key of ['lanterns', 'bunting', 'installations', 'candles'] as const)
      if (key in seasonal) seasonal[key] = (bits & FixtureSight[key]) !== 0;
}

/** `SIGNAL_POOL` (life/fixtures.ts) in this view's px. */
export function signalPool({ camera, dpr }: View): [radius: number, ahead: number] {
  const perMeter = dpr / metersPerCssPx(camera);
  const least = SIGNAL_POOL.characters * characterWidth(camera.zoom) * dpr;
  return [Math.max(least, SIGNAL_POOL.radius * perMeter), SIGNAL_POOL.ahead * perMeter];
}

/** Reproject hardware only when geometry/grid changes; upload phase changes independently. */
export function fixturePass(
  gl: GL,
  targets: CellTargets,
  resources: ThemeResources,
  view: View,
  placement: GridPlacement,
  fixtures: readonly StreetFixture[],
  clock: number,
  repack: boolean,
  signalOffsets?: SignalOffsets,
  /** The palay along the roads; absent with Life off, and in a city without any. */
  palay?: PalayState,
): FixtureVisibility {
  let cache = fixturesOf.get(targets);
  const viewport = screenArea(view, placement.grid, view.cellDev);
  // Only a step of its state packs again, not every frame.
  const palayKey = palay ? `palay ${palay.key}` : '';
  if (
    repack ||
    !cache ||
    cache.palayKey !== palayKey ||
    cache.cols !== targets.cols ||
    cache.rows !== targets.rows ||
    cache.fixtures !== fixtures ||
    cache.atlas !== resources.map.atlas ||
    cache.zoom !== view.camera.zoom ||
    cache.dpr !== view.dpr ||
    cache.cellWidth !== view.cellDev.w ||
    cache.cellHeight !== view.cellDev.h
  ) {
    const area = viewport;
    const scratch = cache?.scratch ?? createFixturePackingScratch();
    const cells = targets.cols * targets.rows;
    const sight = cache?.sight.length === cells ? cache.sight.fill(0) : new Uint16Array(cells);
    const cols = targets.cols;
    // Only what can reach the window is projected (life/fixtures.ts `cullFixtures`).
    const a = placement.fromCell?.(0, 0),
      b = placement.fromCell?.(targets.cols, targets.rows);
    const packing =
      a && b
        ? cullFixtures(fixtures, [
            Math.min(a[0], b[0]),
            Math.min(a[1], b[1]),
            Math.max(a[0], b[0]),
            Math.max(a[1], b[1]),
          ])
        : fixtures;
    const packed = packFixtures(
      cache?.packed.texels.length === targets.cols * targets.rows * 4
        ? cache.packed.texels
        : new Uint8Array(targets.cols * targets.rows * 4),
      {
        cols: targets.cols,
        rows: targets.rows,
        cellWidth: view.cellDev.w,
        cellHeight: view.cellDev.h,
        toCell: placement.toCell,
        buntingProjection: {
          scale: `${view.camera.zoom}/${view.dpr}/${view.cellDev.w}/${view.cellDev.h}`,
          base: {
            key: `${view.dpr}/${view.cellDev.w}/${view.cellDev.h}`,
            scale: 2 ** (view.camera.zoom - (SEASON_ZOOM.bunting.min - ZOOM_FADE)),
            toCell: (lng, lat) => {
              const [x, y] = project(lng, lat, SEASON_ZOOM.bunting.min - ZOOM_FADE);
              return [(x * view.dpr) / view.cellDev.w, (y * view.dpr) / view.cellDev.h];
            },
          },
          toCell: (lng, lat) => {
            const [x, y] = project(lng, lat, view.camera.zoom);
            return [(x * view.dpr) / view.cellDev.w, (y * view.dpr) / view.cellDev.h];
          },
        },
        visible: (c, r, seen) => {
          if (seen) sight[r * cols + c]! |= seen;
          return c >= area.left && c <= area.right && r >= area.top && r <= area.bottom;
        },
      },
      packing,
      view.camera.zoom,
      (glyph) => resources.map.atlas.index(glyph),
      clock,
      scratch,
      signalOffsets,
      palay,
    );
    cache = {
      cols: targets.cols,
      rows: targets.rows,
      palayKey,
      packed,
      fixtures,
      atlas: resources.map.atlas,
      zoom: view.camera.zoom,
      dpr: view.dpr,
      cellWidth: view.cellDev.w,
      cellHeight: view.cellDev.h,
      lightTexels:
        cache?.lightTexels.length === targets.cols * targets.rows * 4
          ? cache.lightTexels
          : new Uint8Array(targets.cols * targets.rows * 4),
      lightScores:
        cache?.lightScores.length === targets.cols * targets.rows
          ? cache.lightScores
          : new Float32Array(targets.cols * targets.rows),
      scratch,
      seasonal: (packed.seasonalCells ?? 0) > 0,
      palay: (packed.palayCells ?? 0) > 0,
      viewport,
      sight,
    };
    fixturesOf.set(targets, cache);
    packSignalLights(
      cache.lightTexels,
      cache.packed,
      {
        cols: targets.cols,
        rows: targets.rows,
        cellWidth: view.cellDev.w,
        cellHeight: view.cellDev.h,
        dpr: view.dpr,
        pool: signalPool(view),
      },
      cache.lightScores,
    );
    uploadFixtures(gl, targets, cache.packed.texels);
    uploadSignalLights(gl, targets, cache.lightTexels);
  } else if (updateFixtureSignals(cache.packed, clock, signalOffsets))
    uploadFixtures(gl, targets, cache.packed.texels);
  if (
    viewport.left !== cache.viewport.left ||
    viewport.right !== cache.viewport.right ||
    viewport.top !== cache.viewport.top ||
    viewport.bottom !== cache.viewport.bottom
  ) {
    // An in-margin pan moves the viewport over the packed window without packing it again.
    updateFixtureSight(cache.packed.visibility, cache.sight, targets.cols, targets.rows, viewport);
    cache.viewport = viewport;
  }
  return cache.packed.visibility;
}

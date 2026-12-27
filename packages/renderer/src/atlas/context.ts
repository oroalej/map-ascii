/** When the browser takes the WebGL context away, and gives it back. */

import { createPrograms, deletePrograms } from '../gpu-context';
import { reportLabels } from './cells';
import { clearTaps } from './clicks';
import { clearFolklore } from './events';
import { createGpuTimer, readGpuRenderer, resetQualitySamples } from './pace';
import { cancelHostTurn } from './people';
import { dropGlyphs } from './picture';
import { clearLifePointer } from './pointer';
import { type AtlasState, lifeRunning } from './state';
import { endRide } from './travel';
import { TOOL_CURSOR } from './tools';

// A lost context (GPU reset, too many contexts, a backgrounded mobile tab) takes every GPU
// handle with it. Ask for it back, then rebuild everything; the tiles are fetched again.
export const onContextLost = (atlas: AtlasState, event: Event) => {
  const { picture, modules, people, bubbles, pointer, pace, street } = atlas;
  event.preventDefault();
  if (atlas.lost) return;
  atlas.lost = true;
  endRide(atlas, 'lost');
  clearTaps(atlas);
  atlas.readyMs = null;
  atlas.detailReadyMs = null;
  atlas.drawableBuffers = false;
  // Their handles went with the context.
  picture.morph = undefined;
  picture.bloomTarget = undefined;
  picture.lastGlyphPass = undefined;
  modules.tiltRead = undefined;
  cancelHostTurn(atlas);
  if (!people.host.started) people.host.clearTiles();
  atlas.weather.lastCloudAt = performance.now();
  clearFolklore(atlas);
  people.host.invalidateFrame();
  atlas.cells.names.clear();
  reportLabels(atlas, []);
  clearLifePointer(atlas);
  people.lifePause.tick(performance.now(), false);
  bubbles.speech.clear();
  bubbles.emoji.clear();
  atlas.canvas.style.cursor = pointer.hoverCursor = atlas.tools.on ? TOOL_CURSOR : '';
  pointer.hoverIndex = 0;
  pointer.hoverPlace = undefined;
  atlas.emit('hover', { featureId: null, feature: null, point: null });
  cancelAnimationFrame(atlas.raf);
  if (picture.programs) deletePrograms(atlas.gl, picture.programs);
  picture.programs = undefined;
  modules.surfacesSince = undefined;
  pace.stillPending = false;
  pace.stillCostMs = 0;
  modules.roadsSince = undefined;
  modules.shadowsSince = undefined;
  dropGlyphs(atlas, false);
  picture.targets = undefined;
  picture.targetsGeneration++;
  atlas.readback.reset(true);
  pace.gpuTimer.reset(true);
  resetQualitySamples(atlas);
  atlas.profiler?.reset();
  atlas.tileCache.suspend();
  street.fixtures = [];
  street.fixtureInputs = [];
  street.cachedUtilities?.([]);
  street.fixturesKey = '';
  atlas.emit('fixtureschange', { streetlights: false, trafficSignals: false, utilities: false });
  atlas.emit('contextlost', undefined);
};

export const onContextRestored = (atlas: AtlasState) => {
  if (!atlas.lost || atlas.destroyed) return;
  atlas.lost = false;
  atlas.weather.lastCloudAt = performance.now();
  atlas.people.lifePause.tick(performance.now(), lifeRunning(atlas));
  resetQualitySamples(atlas);
  atlas.pace.gpuRenderer = readGpuRenderer(atlas);
  atlas.picture.programs = createPrograms(
    atlas.gl,
    atlas.options.fullUniforms,
    atlas.options.holdBootShaders,
  );
  atlas.pace.gpuTimer = createGpuTimer(atlas);
  atlas.tileCache.resume();
  // `resize` rebuilds the theme resources and render targets.
  atlas.sizeDirty = true;
  atlas.cellDirty = true;
  atlas.raf = requestAnimationFrame(atlas.frame);
  atlas.emit('contextrestored', undefined);
};

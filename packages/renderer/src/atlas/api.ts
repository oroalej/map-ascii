/** What the page can ask of a map (`Atlas`). */

import { type CameraState, eventOccurrence, settledShare } from '@atlas/shared';
import { viewportFor } from '../camera';
import { characterWidth } from '../characters';
import { openAt } from '../festive/open';
import { normalizeFocus } from '../focus';
import { deleteCellTargets } from '../gpu';
import { deletePrograms } from '../gpu-context';
import { gustOverMap } from '../life/gusts';
import { labelObstacles, metersPerCssPx } from '../passes';
import { MAX_HIGHLIGHT } from '../picking';
import {
  density,
  fireworkBursts,
  fixturePlaces,
  housesAround,
  SETTLED_M,
  soundingActs,
  tallAround,
} from '../surroundings';
import { themes } from '../theme';
import { themeUniforms } from '../theme-uniforms';
import { placeNames } from './cells';
import { clearTaps } from './clicks';
import { fogLies, nightCame, resolveCurrentSeason, updateSeason } from './day';
import { clearFolklore, endOtherReplay, eventNow, reportProcession } from './events';
import { classesNow } from './gatherings';
import { dropHold } from './holds';
import { isDark, streetsAround } from './mains';
import { agentsShown, cancelHostTurn } from './people';
import { frontHeard } from './rain-front';
import { dropGlyphs, endBloom, endMorph } from './picture';
import { clearLifePointer } from './pointer';
import { canRainOnMountain, loadMountain, loadMud, rainOnMountain } from './slopes';
import { type AtlasState, lifeActive, lifeRunning } from './state';
import { flooding, waterInReach, watersHere } from './storm';
import { shownFixtures } from './street';
import { chooseEra, inPast, loadScenes, settleEveryday } from './timeline';
import { setTool } from './tools';
import { applyCamera, endRide, flyTo } from './travel';
import type { Atlas, FlyOptions, LifeSettings } from './types';
import { groundAt, viewBounds } from './view';
import { rainIn, skyNow, thundering, windNow } from './weather';
import { watered } from './wild';

export const publicApi = (atlas: AtlasState): Atlas => {
  const {
    bubbles,
    answers,
    modules,
    day,
    pointer,
    picture,
    cells,
    quality,
    travel,
    canvas,
    weather,
    people,
    source,
    pace,
    tileCache,
    gl,
    storm,
    slopes,
    timeline,
    events,
    mains,
    fire,
    reads,
    lights,
    wild,
  } = atlas;
  return {
    setFocus(input) {
      const next = normalizeFocus(input);
      if (next.key === atlas.focus.key) return;
      atlas.focus = next;
      atlas.drawDirty = true;
    },
    setSpeech(enabled) {
      if (bubbles.speechEnabled === enabled) return;
      bubbles.speechEnabled = enabled;
      if (!enabled) bubbles.speech.clear();
      atlas.drawDirty = true;
    },
    setEmoji(enabled) {
      if (bubbles.emojiEnabled === enabled) return;
      bubbles.emojiEnabled = enabled;
      if (!enabled) bubbles.emoji.clear();
      atlas.drawDirty = true;
    },
    setFlashlight(on) {
      if (answers.flashlightOn === on) return;
      answers.flashlightOn = on;
      if (atlas.lost || !modules.touch?.mightOf(atlas.camera.zoom, day.daylight)) return;
      const [lng, lat] = pointer.mouseAt
        ? groundAt(atlas, pointer.mouseAt)
        : [atlas.camera.lng, atlas.camera.lat];
      atlas.emit('interact', { kind: 'flashlight', on, lng, lat });
    },
    getLabelObstacles: () =>
      !atlas.lost && picture.themeRes
        ? labelObstacles(
            picture.targets,
            cells.labelGrid,
            picture.themeRes.label.cellDev,
            atlas.dpr,
          )
        : [],
    setQuality(choice) {
      quality.setChoice(choice);
    },
    getQuality: () => quality.choice,
    setTilt(choice) {
      if (atlas.tilt === choice) return;
      atlas.tilt = choice;
      placeNames(atlas);
    },
    setCamera(partial, opts) {
      if (opts?.animate) {
        flyTo(atlas, partial, opts);
        return;
      }
      travel.flight = null;
      endRide(atlas);
      dropHold(atlas);
      applyCamera(atlas, { ...atlas.camera, ...partial });
    },
    stopFollowing: () => endRide(atlas),
    flyTo: (target: Partial<CameraState>, opts?: FlyOptions) => flyTo(atlas, target, opts),
    getCamera: () => ({ ...atlas.camera }),
    project: (lngLat) =>
      viewportFor(atlas.camera, {
        width: Math.max(1, canvas.clientWidth),
        height: Math.max(1, canvas.clientHeight),
      }).project(lngLat),
    setReducedMotion(enabled) {
      bubbles.speech.clear();
      bubbles.emoji.clear();
      if (atlas.reducedMotion === enabled) return;
      atlas.reducedMotion = enabled;
      // A still picture has no rain to end, and with motion again the map opens as it would be.
      weather.wetness = weather.cityWet = weather.slopesWet = undefined;
      weather.flow = undefined;
      weather.dust = weather.dirtMud = undefined;
      if (enabled) endRide(atlas);
      clearTaps(atlas);
      if (!enabled && atlas.life.enabled) people.host.start();
      else cancelHostTurn(atlas);
      weather.lastCloudAt = performance.now();
      clearFolklore(atlas);
      people.host.invalidateFrame();
      clearLifePointer(atlas);
      people.lifePause.tick(performance.now(), lifeRunning(atlas));
      if (enabled) {
        people.host.stop();
        people.host.clearTiles();
        reportProcession(atlas);
      }
      day.lastSun = -Infinity;
      atlas.cellDirty = true;
      atlas.cellsFor = null;
      atlas.drawDirty = true;
      if (enabled && travel.flight) {
        const destination = travel.flight.path.at(1);
        travel.flight = null;
        travel.cameraMoved = false;
        applyCamera(atlas, destination);
        atlas.emit('flyend', { ...atlas.camera });
      }
    },
    setSelected(featureId) {
      pointer.selectedId = featureId;
      atlas.drawDirty = true;
    },
    setHighlighted(featureIds) {
      pointer.highlightedIds = featureIds.slice(0, MAX_HIGHLIGHT);
      atlas.drawDirty = true;
    },
    getFeature: (featureId) => source.featureById(featureId),
    getStats: () => ({
      readyMs: atlas.readyMs,
      detailReadyMs: atlas.detailReadyMs,
      hasDrawnTileFrame: atlas.readyMs !== null,
      quality: quality.state,
      fps: pace.drawTimes.length,
      frameMs: pace.frameMs,
      gpuFrameMs: pace.gpuTimer.milliseconds,
      cellPassMs: pace.cellPassMs,
      crownPassMs: pace.crownPassMs,
      lifeMs: pace.lifeMs,
      tilesLoaded: tileCache.size,
      tilesPending: source.pendingCount,
      decodeMs: source.decodeMsAverage,
      agents: people.agentsDrawn,
      shaders: picture.programs?.timings ?? [],
      extensions: {
        parallelCompile: !!gl.getExtension('KHR_parallel_shader_compile'),
        timerQuery: !!gl.getExtension('EXT_disjoint_timer_query_webgl2'),
      },
    }),
    getSurroundings: () => ({
      zoom: atlas.camera.zoom,
      bounds: viewBounds(atlas),
      watched: atlas.watch.watched() && !atlas.lost,
      minutes: day.cityMinutes,
      weekday: day.cityWeekday,
      classes: classesNow(atlas),
      month: day.cityMonth,
      sunAltitude: day.emojiSunAltitude ?? 90,
      ...rainIn(atlas),
      ...frontHeard(atlas),
      rainKind: weather.raining,
      fog: Math.max(
        modules.drawings?.fogAround(fogLies(atlas), [atlas.camera.lng, atlas.camera.lat]) ?? 0,
        atlas.slopes.mountain?.fogAround(viewBounds(atlas)) ?? 0,
      ),
      flooded: (lng, lat) => (flooding(atlas) ? storm.waters!.depth(lng, lat) : 0),
      muddy: (...at) => !!watersHere(atlas)?.muddy(...at),
      // With its surges and lulls; still with reduced motion.
      wind: windNow(atlas).strength,
      gust: atlas.reducedMotion
        ? 0
        : gustOverMap(
            { anchor: atlas.sky, offset: weather.gustOffset },
            { dir: windNow(atlas).dir, strength: 1 },
          )(atlas.camera.lng, atlas.camera.lat),
      gray: day.gray * day.daylight,
      cloud: slopes.mountain?.around(viewBounds(atlas), atlas.camera) ?? 0,
      mountainRain: {
        ...(slopes.mountain?.rainIn(viewBounds(atlas)) ?? { dark: 0, rain: 0 }),
        rise: slopes.mountain?.pour.rise ?? 0,
      },
      falls: slopes.mountain?.fallsIn(viewBounds(atlas), atlas.camera) ?? { near: 0, flow: 0 },
      strike: thundering(atlas),
      showers: answers.showers.flatMap(({ at: [lng, lat], rain }) =>
        rain > 0 ? [{ lng, lat, rain }] : [],
      ),
      runoff: waterInReach(atlas)?.heard(atlas.camera.lng, atlas.camera.lat),
      agents: lifeActive(atlas) ? agentsShown(atlas) : [],
      ...eventNow(atlas),
      bursts:
        picture.programs?.fireworks && day.season?.fireworks && !atlas.reducedMotion
          ? fireworkBursts(
              picture.programs.fireworks.shells,
              picture.programs.fireworks.display.flights,
              canvas.width,
              canvas.height,
            )
          : [],
      faults:
        lifeActive(atlas) && answers.lights && people.drawnLife?.signalOffsets
          ? answers.lights.faults(
              atlas.street.fixtures,
              people.drawnLife.signalOffsets,
              people.drawnLife.signalClock,
              viewBounds(atlas),
            )
          : [],
      scene:
        timeline.playbill.shown && !atlas.reducedMotion
          ? soundingActs(
              timeline.playbill.shown,
              [atlas.camera.lng, atlas.camera.lat],
              metersPerCssPx(atlas.camera) * characterWidth(atlas.camera.zoom),
            )
          : [],
      festive: events.festive?.sounds ?? [],
      places: [
        ...fixturePlaces(shownFixtures(atlas), (installation) => openAt(atlas.day.season, installation, day.cityMinutes) > 0), // prettier-ignore
        ...events.folklorePacket.sprites
          .filter((sprite) => sprite.kind === 'ghost' && sprite.alpha > 0.2)
          .map(({ lng, lat }) => ({ kind: 'ghost' as const, lng, lat })),
        ...(mains.power?.running() ?? []),
        ...(storm.sights?.places ?? []),
        // The water runs with Life's clock.
        ...((lifeActive(atlas) && watered(atlas)?.places) || []),
        ...(fire.fires?.sounding ?? []),
        ...(wild.fields?.fires ?? []).map(({ at: [lng, lat], strength }) => ({ kind: 'stubble' as const, lng, lat, force: strength })), // prettier-ignore
        ...(wild.fields?.places ?? []),
        ...(wild.grounds.now(atlas)?.places ?? []),
        ...(atlas.nightlife.all?.places ?? []),
      ],
      cover: reads.classShares,
      ...reads.classesAround(),
      underfoot: reads.underfoot,
      wallsTo: reads.wallsTo,
      tall: () => tallAround(streetsAround(atlas), atlas.camera.lng, atlas.camera.lat),
      settled: () => {
        const { quarters } = atlas.tileCache.source;
        const { lng, lat } = atlas.camera;
        return quarters ? settledShare(quarters, lng, lat, SETTLED_M) : 0;
      },
      houses: () => housesAround(streetsAround(atlas), atlas.camera.lng, atlas.camera.lat),
      ringing: answers.bells?.ringing,
      trainHorns:
        (lifeActive(atlas) && !timeline.playbill.story?.quiet && people.drawnLife?.horns) || [],
      dogs: (lifeActive(atlas) && !timeline.playbill.story?.quiet && people.drawnLife?.dogs) || [],
      past: inPast(atlas),
      dark: isDark(atlas),
      shops: density(
        viewBounds(atlas),
        lights.shops.map(({ lamp }) => lamp),
      ),
      frogs: wild.wildlife?.chorus ?? { calls: [], hops: [], hush: 0, count: 0 },
      swarms: wild.wildlife?.swarms ?? [],
      lampSwarms: wild.wildlife?.lampSwarms,
      televisions: inPast(atlas)
        ? undefined
        : lights.homes?.televisions.filter((at) => !isDark(atlas, at)),
    }),
    getProfile: () => atlas.profiler?.snapshot(pace.gpuRenderer) ?? null,
    resetProfile: () => atlas.profiler?.reset(),
    setLife(settings) {
      const next = { ...atlas.life, ...settings };
      // Another month changes what grows, how high the rivers stand and how far the street works are
      // (`updateSun`), and nobody else on the map, as long as its season is the one already shown.
      const monthOnly =
        next.month !== atlas.life.month &&
        (Object.keys(next) as (keyof LifeSettings)[]).every(
          (key) =>
            key === 'month' ||
            next[key] === atlas.life[key] ||
            (key === 'season' &&
              resolveCurrentSeason(atlas, undefined, next.season) === day.season),
        );
      if (monthOnly) {
        atlas.life = next;
        day.lastSun = -Infinity;
        atlas.cellDirty = true;
        atlas.cellsFor = null;
        return;
      }
      clearTaps(atlas);
      clearFolklore(atlas);
      people.host.invalidateFolklore();
      clearLifePointer(atlas);
      if (next.picked !== atlas.life.picked) day.sunPlayed = 0;
      if (settings.time !== undefined && settings.time !== atlas.life.time) {
        people.livePause.reset();
        mains.power?.end(true);
      }
      const wasEnabled = atlas.life.enabled;
      const repicked = next.season !== atlas.life.season;
      atlas.life = next;
      if (!atlas.life.enabled) endRide(atlas);
      if (!wasEnabled && atlas.life.enabled) people.host.start();
      if (!atlas.life.enabled) cancelHostTurn(atlas);
      settleEveryday(atlas);
      if (repicked) endOtherReplay(atlas);
      updateSeason(atlas);
      people.lifePause.tick(performance.now(), lifeRunning(atlas));
      bubbles.speech.clear();
      bubbles.emoji.clear();
      if (!lifeActive(atlas)) {
        people.host.stop();
        people.host.clearTiles();
        reportProcession(atlas);
      }
      day.lastSun = -Infinity;
      // Spawn or drop agents for the tiles on screen.
      atlas.cellDirty = true;
      atlas.cellsFor = null;
    },
    getLife: () => ({ ...atlas.life }),
    getSeason: () => day.seasonSnapshot,
    setTool: (tool) => setTool(atlas, tool),
    getTool: () => atlas.tools.on,
    getRain: () => skyNow(atlas),
    rainOnMountain: () => void rainOnMountain(atlas),
    canRainOnMountain: () => canRainOnMountain(atlas),
    getMountainRain: () => slopes.mountain?.pour.now ?? null,
    getTide: () => wild.tideTold,
    turnTide() {
      watered(atlas)?.turnTide();
      atlas.drawDirty = true;
    },
    isDark: () => nightCame(atlas),
    setEmergency(data) {
      people.emergency = data;
      if (inPast(atlas)) return;
      people.host.setEmergency(data);
      people.lifeAgents = [];
      atlas.cellDirty = true;
      atlas.cellsFor = null;
      atlas.drawDirty = true;
    },
    setAreas(areas) {
      if (atlas.options.cityLife?.rides?.tricycles) people.host.setAreas(areas);
    },
    setSilt(silt) {
      slopes.mud = undefined;
      slopes.rivers = silt;
      atlas.drawDirty = true;
      if (silt) loadMud(atlas, silt);
    },
    setRelief(relief) {
      slopes.mountain = undefined;
      slopes.heights = relief;
      slopes.hills = undefined;
      if (relief) loadMountain(atlas, relief);
      else atlas.drawDirty = true;
    },
    setProcessions(routes) {
      clearFolklore(atlas);
      events.processions = routes;
      events.played = undefined;
      people.host.setProcessions(routes);
      pointer.lifeHover.clear();
      people.livePause.reset();
      day.liveOccurrence = undefined;
      people.lifeAgents = [];
      day.lastSun = -Infinity;
      atlas.cellDirty = true;
      atlas.cellsFor = null;
      reportProcession(atlas);
      atlas.drawDirty = true;
    },
    playProcession(id) {
      const route = events.processions.find((p) => p.id === id);
      if (
        !route ||
        inPast(atlas) ||
        !lifeActive(atlas) ||
        !people.host.play(id, eventOccurrence(route.schedule, atlas.now()))
      )
        return false;
      events.played = id;
      clearLifePointer(atlas);
      day.lastSun = -Infinity;
      reportProcession(atlas);
      atlas.drawDirty = true;
      return true;
    },
    stopProcession() {
      events.played = undefined;
      clearLifePointer(atlas);
      day.lastSun = -Infinity;
      people.host.stop();
      reportProcession(atlas);
      atlas.drawDirty = true;
    },
    setHistory(next) {
      if (timeline.history || !next) return;
      timeline.history = next;
      source.setHistory(next);
      chooseEra(atlas, false);
    },
    setYear(next, opts) {
      timeline.year = next;
      chooseEra(atlas, opts?.animate === true);
    },
    setScene(next) {
      if (!timeline.playbill.open(next ?? undefined)) return;
      day.lastSun = -Infinity;
      atlas.drawDirty = true;
      // Names come and go with it.
      atlas.cellsFor = null;
      loadScenes(atlas);
    },
    setTheme(name) {
      clearLifePointer(atlas);
      atlas.theme = themes[name];
      picture.uniforms = themeUniforms(atlas.theme);
      // `resize` builds the new theme's glyphs (on restore, while the context is lost).
      dropGlyphs(atlas, !atlas.lost);
      atlas.sizeDirty = true;
      atlas.drawDirty = true;
    },
    on(event, handler) {
      const set = atlas.listeners.get(event) ?? new Set();
      set.add(handler);
      atlas.listeners.set(event, set);
      return () => {
        set.delete(handler);
      };
    },
    destroy() {
      dropHold(atlas);
      endMorph(atlas);
      endBloom(atlas);
      people.crowdPool?.destroy();
      cells.names.clear();
      clearLifePointer(atlas);
      bubbles.speech.clear();
      bubbles.emoji.clear();
      cancelHostTurn(atlas);
      people.host.dispose();
      clearFolklore(atlas);
      atlas.destroyed = true;
      canvas.style.cursor = '';
      cancelAnimationFrame(atlas.raf);
      atlas.observer.disconnect();
      canvas.removeEventListener('webglcontextlost', atlas.onContextLost);
      canvas.removeEventListener('webglcontextrestored', atlas.onContextRestored);
      atlas.watch.detach();
      atlas.detachInput();
      tileCache.destroy();
      atlas.readback.reset(atlas.lost);
      pace.gpuTimer.reset(atlas.lost);
      atlas.profiler?.reset();
      if (!atlas.lost) {
        if (picture.targets) deleteCellTargets(gl, picture.targets);
        dropGlyphs(atlas, true);
        if (picture.programs) deletePrograms(gl, picture.programs);
      }
      atlas.listeners.clear();
    },
  };
};

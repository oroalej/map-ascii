/** One frame, from the camera to the last bubble. */

import { bandVisibility, CLASS_ZOOM } from '@atlas/shared';
import { asciiPass } from '../ascii';
import { cellStep, stepCell } from '../density';
import { FIREWORKS } from '../fireworks-layout';
import { isFocused } from '../focus';
import type { BootStage } from '../gpu-context';
import type { VisibleAgent } from '../life/visible-agent';
import { lateLife } from '../late-loader';
import { cursorWindOf } from '../life/cursor-effects';
import { moonShown } from '../life/moon';
import { ramp } from '../life/sky';
import {
  ACTIVE_MS,
  animationDue,
  cameraDue,
  frameInterval,
  LIVELY_FRAME_MS,
  nextAnchor,
  outpacesIdle,
  smooth,
  STILL_FRAME_MS,
  stillCost,
  stillDue,
} from '../pacing';
import {
  crownPass,
  hasCrowns,
  lifeRaster,
  metersPerCssPx,
  streetTextPass,
  type View,
  type Weather,
} from '../passes';
import { tiltOf } from '../tilt';
import { gatherTouches, rollingGust, shineAt } from './answers';
import { reportCues, reportFestiveBubbles, reportTouchMoods } from './bubbles';
import {
  drawCells,
  drawMap,
  layersShown,
  placeNames,
  reportLabels,
  shiftCells,
  syncView,
} from './cells';
import { lampsDay, sharedTime, vigilNow } from './day';
import { stepFestive } from './events';
import { drawLights, lampShow, tellHomes } from './lights';
import { currentOutage, signalShifts, stepPower } from './mains';
import { facadesOf, mapSettled, standOf } from './modules';
import { chooseTier } from './pace';
import { agentsShown, posed, scheduleHost } from './people';
import { stepParting } from './parting';
import { beginMorph, cellDev, prebuildGlyphs, resize, stepShaders } from './picture';
import { cursorRipplesEnabled, lifePointer, pointLife, selectedIndex } from './pointer';
import { lookInView, readClasses } from './reads';
import { type AtlasState, lifeActive, lifeRunning } from './state';
import { drawStill } from './still';
import { stepBillboards } from './billboards';
import { venuesNow } from './gatherings';
import { stepRaised } from './raised';
import { stepScreens } from './screens';
import { flooding, stormsHere } from './storm';
import { gatherPalay, shownFixtures } from './street';
import { updateSun } from './sun';
import { inPast, sceneNow, showEra } from './timeline';
import { advanceFlight, advanceRide } from './travel';
import { cssSize, view, viewBounds, viewTiles } from './view';
import { stepSky, storming, weatherNow, worldWind } from './weather';
import { flowWater, riverUnder, watered } from './wild';
import { advanceNature, species } from './year';

/** After a zoom stops this long, its throttled side work runs once more. */
const SETTLE_MS = 150;
/** How long a frame may take over fields that are new in the view, ms. */
const FIELDS_MS = 3;

/** Everybody who is drawn, with those who walk in a scene of the timeline or at an event. */
const withStaged = (
  atlas: AtlasState,
  playing: ReturnType<typeof sceneNow>,
): readonly VisibleAgent[] => {
  const agents = agentsShown(atlas);
  const staged = [
    ...(atlas.events.festive?.walking ?? []),
    ...((playing && atlas.timeline.scenes?.walking(playing.of)) || []),
  ];
  return staged.length ? [...agents, ...staged] : agents;
};

/** All that the drawings go by in this frame, once they have come. */
const drawnNow = (
  atlas: AtlasState,
  now: number,
  v: View,
  time: number,
  weather: Weather,
  playing: ReturnType<typeof sceneNow>,
  told: boolean,
  fresh: boolean,
) => {
  const {
    picture,
    modules,
    cells,
    events,
    people,
    wild,
    storm,
    fire,
    answers,
    day,
    options,
    source,
  } = atlas;
  const outage = currentOutage(atlas);
  const { lighting, shadows } = picture.still!;
  const grounds = wild.grounds.now(atlas);
  const tilt = tiltOf(atlas.tilt, v);
  return (
    modules.drawings &&
    cells.placement &&
    cells.roadLayers &&
    picture.themeRes && {
      view: v,
      grid: cells.grid,
      placement: cells.placement,
      layers: layersShown(atlas)!,
      agents: withStaged(atlas, playing),
      // Known before anything is drawn: whoever is left out has no shadow either.
      staged: events.festive?.draws,
      followed: atlas.travel.ride?.find(people.lifeAgents)?.agent,
      puffs: lifeActive(atlas) && !playing?.of.quiet ? people.drawnLife?.puffs : undefined,
      touches:
        wild.fields?.touches.length ||
        wild.wildlife?.touches.length ||
        grounds?.touches.length ||
        storm.sights?.touches.length ||
        watered(atlas)?.touches.length ||
        atlas.nightlife.all?.touches.length ||
        fire.fireTouches.length
          ? [
              ...(atlas.nightlife.all?.touches ?? []),
              ...(storm.sights?.touches ?? []),
              ...(watered(atlas)?.touches ?? []),
              ...(wild.fields?.touches ?? []),
              ...answers.touching,
              ...(wild.wildlife?.touches ?? []),
              ...(grounds?.touches ?? []),
              ...fire.fireTouches,
            ]
          : answers.touching,
      billboards: atlas.billboards.all?.draw,
      screenSteel: atlas.screens.all?.drawSteel,
      venues: venuesNow(atlas),
      raised: inPast(atlas) ? undefined : atlas.raised.all,
      boards: [...(atlas.billboards.all?.standing ?? []), ...(atlas.screens.all?.standing ?? [])],
      boardLights: atlas.billboards.all?.glow,
      paddies: inPast(atlas) ? undefined : wild.fields?.draw,
      grounds: grounds?.draw,
      lawns: grounds?.lawns,
      byways: grounds?.byways,
      studs: grounds?.studs.draw,
      steel: grounds?.stand,
      hills: atlas.slopes.mountain?.drawSlopes,
      runoff: stormsHere(atlas) ? storm.runoff : undefined,
      brooks: watered(atlas)?.drawBrooks,
      streams: watered(atlas)?.streams,
      rivers: !!atlas.options.climate?.rivers,
      waterLit: watered(atlas)?.lit({ view: v, weather, focused: isFocused(atlas.focus) }),
      parted: atlas.parting.trees?.all,
      light: answers.flashlight?.beam,
      carried: atlas.holds.carried,
      // Without those the festive stage has livelier ones of.
      fixtures: events.festive?.others(shownFixtures(atlas)) ?? shownFixtures(atlas),
      clock: {
        at: people.drawnLife?.signalClock ?? 0,
        runs: !!people.drawnLife && lifeActive(atlas),
        offsets: signalShifts(atlas),
        drawn: people.glide?.drawnClock,
      },
      cut: !!outage,
      decked: events.festive?.decks,
      beams: atlas.knobs.beams,
      // Asked for along with whatever may begin one, so that it is there with the first.
      blackout: outage ? true : told || atlas.weather.shower || atlas.tools.on ? false : undefined,
      veiled: !!atlas.mains.power?.veiled,
      storms: storming(atlas),
      struck: atlas.weather.flash > 0 ? storm.bolts?.hit?.heard.at : undefined,
      fires: fire.shining,
      fieldFires: wild.fields?.fires,
      beacon: outage?.beacon,
      nightLights: atlas.nightlife.all?.lights,
      screens: atlas.screens.all?.lit,
      lamps: atlas.lights.lampsShown ? atlas.lights.lit.all : undefined,
      colored: atlas.screens.all?.lights,
      festal: atlas.events.festive?.light,
      unpowered: atlas.mains.isDark,
      slapping: atlas.tilt ? storm.sights?.slapping : undefined,
      theme: picture.themeRes,
      lighting,
      weather,
      sun: day.sun,
      sunAt: day.sunAt,
      moonCast: day.moonCast,
      shadows,
      daylight: day.daylight,
      moon: day.moon,
      awake:
        fresh && !isFocused(atlas.focus)
          ? modules.drawings.awakeRoofs(
              day.daylight,
              day.cityMinutes,
              options.cityLife,
              vigilNow(atlas),
            )
          : undefined,
      homes: tellHomes(atlas, now),
      glow: {
        tiles: cells.roadLayers.tiles,
        minutes: day.cityMinutes,
        now,
        life: options.cityLife,
        past: inPast(atlas),
        still: atlas.reducedMotion,
        figures: events.folkloreQuads,
      },
      species: species(atlas),
      quarters: source.quarters,
      past: inPast(atlas),
      tilt,
      stand: tilt && standOf(atlas),
      ...(tilt && riverUnder(atlas)),
      facades: tilt && facadesOf(atlas),
      indexOf: source.indexOf.bind(source),
      time: atlas.reducedMotion ? 0 : time,
      flooded: flooding(atlas) && storm.waters!.depth,
      focused: isFocused(atlas.focus),
      held: atlas.focus.mask,
      heldLife: atlas.focus.life,
    }
  );
};

/** Draw whoever moves, the rain and the names over the still picture, in characters. */
const drawOver = (
  atlas: AtlasState,
  now: number,
  v: View,
  time: number,
  weather: Weather,
  playing: ReturnType<typeof sceneNow>,
  told: boolean,
  fresh: boolean,
) => {
  const { picture, gl, cells, day, modules, slopes, timeline } = atlas;
  if (!picture.targets || !picture.programs || !picture.themeRes) return;
  const { scene, crowned, lined } = picture.still!;
  stepScreens(atlas, time);
  // They are drawn with what stands still, and change no more often.
  if (fresh && !lifeActive(atlas)) stepRaised(atlas, []);
  if (fresh) stepBillboards(atlas, weather.wind);
  const drawn = drawnNow(atlas, now, v, time, weather, playing, told, fresh);
  let printVehicles: (() => void) | undefined;
  asciiPass(gl, picture.programs, scene, picture.targets, {
    view: v,
    grid: cells.grid,
    labelGrid: cells.labelGrid,
    label: picture.themeRes.label,
    labelColor: picture.themeRes.uniforms.label,
    rainColor: picture.themeRes.uniforms.rain,
    crowned,
    lined,
    creeks: !!(atlas.options.climate?.trees?.creeks || atlas.options.greensUrl),
    fresh,
    weather,
    placement: cells.placement,
    tilt: drawn ? drawn.tilt : undefined,
    moonlight: moonShown(day.moon, day.daylight),
    time,
    daylight: day.daylight,
    light: atlas.answers.flashlight?.beam,
    flash: atlas.weather.flash,
    dark: [
      ramp(1 - day.daylight, 0.45, 0.85),
      lampShow(atlas) * ramp(1 - lampsDay(atlas), 0.25, 0.8),
    ],
    beams: modules.drawings?.beamUniforms,
    focused: isFocused(atlas.focus),
    accent: picture.themeRes.uniforms.accent,
    ...(drawn && {
      awake: drawn.awake,
      keepGround: () =>
        modules.drawings!.keepGround(
          gl,
          picture.programs!,
          v,
          lined,
          time,
          atlas.reducedMotion || !atlas.knobs.morph || !atlas.watch.watched(),
        ),
      drawMud: (at) => {
        const [programs, all] = [picture.programs!, { ...drawn, ...at }];
        const mud = slopes.mud?.draw(gl, programs, all, sharedTime(atlas));
        return watered(atlas)?.drawMud(gl, programs, all, mud) ?? mud;
      },
      drawGround: (at) => {
        modules.drawings!.drawGround(gl, picture.programs!, picture.targets!, { ...drawn, ...at });
        if (drawn.tilt) modules.tiltRead ??= new modules.drawings!.TiltRead();
        const before = modules.tiltRead?.leans;
        const { leaning, lowOf } = modules.drawings!;
        const low = drawn.tilt && lowOf(leaning(picture.programs!, { ...drawn, ...at }));
        // The trees that open and close change what is seen as well.
        const changes = cells.speechGeometry + atlas.parting.changes;
        modules.tiltRead?.drew(picture.programs!, at, v, drawn.tilt, changes, low);
        // Names move once their roofs have.
        if (modules.tiltRead?.leans !== before) placeNames(atlas);
      },
      shadeGround: (at, ground, shake) =>
        modules.drawings!.shadeGround(
          gl,
          picture.programs!,
          picture.targets!,
          { ...drawn, ...at },
          ground,
          shake,
        ),
      drawWet: (at) =>
        modules.drawings!.drawWet(gl, picture.programs!, picture.targets!, { ...drawn, ...at }),
      ...(drawn.waterLit !== undefined && {
        drawRiver: (at) =>
          atlas.wild.water!.draw(gl, picture.programs!, picture.targets!, { ...drawn, ...at }),
      }),
      drawMoving: (at) => {
        const all = modules.drawings!.leaning(picture.programs!, { ...drawn, ...at });
        if (slopes.mountain) slopes.mountain.parted = atlas.events.festive?.parted ?? [];
        slopes.mountain?.drawUnder(gl, picture.programs!, picture.targets!, all, now);
        // Over the wisps of cloud too, as everybody else is: a camp may lie among them.
        atlas.events.festive?.draw(gl, picture.programs!, picture.targets!, all);
        modules.drawings!.drawMoving(gl, picture.programs!, picture.targets!, all);
        atlas.screens.all?.draw(gl, picture.programs!, picture.targets!, all);
        modules.drawings!.tellSplashes(atlas.people.lifeAgents, now, {
          cue: (cue) => atlas.emit('cue', cue),
          feel: atlas.answers.feelAt,
        });
        modules.drawings!.tellGlare(atlas.answers.feelAt);
        if (playing)
          timeline.scenes!.drawScene(
            gl,
            picture.programs!,
            picture.targets!,
            all,
            playing,
            atlas.reducedMotion,
          );
        slopes.mountain?.drawTops(gl, picture.programs!, picture.targets!, all, now);
      },
      ...(playing &&
        !atlas.reducedMotion && { shake: timeline.scenes!.shakeOf(playing.of, playing.time) }),
      printMoving: (at, given) => {
        const print = (over: boolean) =>
          modules.drawings!.printMoving(gl, picture.programs!, { ...drawn, ...at }, given, over);
        print(false);
        printVehicles = () => print(true);
      },
    }),
    font: atlas.font,
  });
  if (modules.drawings?.handingOver(picture.programs) || atlas.wild.fields?.late)
    atlas.drawDirty = true;
  atlas.pace.stillPending = fresh;
  streetTextPass(gl, picture.programs, picture.themeRes, atlas.theme, v, cells.labelGrid);
  // Names lie on the ground, under the wheels.
  printVehicles?.();
};

/** The first pictures: `ready` and `detailready`. */
const tellReady = (atlas: AtlasState, now: number) => {
  const { picture } = atlas;
  if (!picture.programs) return;
  if (atlas.readyMs === null && atlas.drawableBuffers && !atlas.destroyed && !atlas.lost) {
    atlas.readyMs = performance.now() - atlas.createdAt;
    if (typeof performance.mark === 'function') performance.mark('atlas:ready');
    atlas.readyAt = now;
    atlas.emit('ready', { firstTileFrame: atlas.readyMs });
  }
  if (atlas.drawableBuffers) picture.programs.boot?.drewTiles();
  if (
    atlas.detailReadyMs === null &&
    atlas.readyMs !== null &&
    !picture.programs.boot &&
    (!picture.programs.lite || picture.programs.weak || !atlas.knobs.shadows) &&
    !atlas.destroyed &&
    !atlas.lost
  ) {
    atlas.detailReadyMs = performance.now() - atlas.createdAt;
    if (typeof performance.mark === 'function') performance.mark('atlas:detail');
    atlas.emit('detailready', { firstDetailFrame: atlas.detailReadyMs });
  }
};

/**
 * Draw a frame: what stands still at its own rate, and whoever moves over it. `lightOnly` where only
 * the visitor's flashlight has moved.
 */
const drawFrame = (
  atlas: AtlasState,
  now: number,
  bootStage: BootStage | undefined,
  animating: boolean,
  lightOnly: boolean | undefined,
  rolling: ReturnType<typeof rollingGust>,
  cursor: Weather['cursorWind'],
) => {
  const { picture, pace, year, day, events, answers, wild, cells, gl, pointer, people } = atlas;
  if (!picture.targets || !picture.programs || !picture.themeRes) return;
  atlas.drawNow = false;
  atlas.cameraPending = false;
  const time = (now - atlas.start) / 1000;
  const frameStart = performance.now();
  pace.gpuTimer.begin(now);
  let cellsDrawn = false;
  if (atlas.cellDirty) {
    atlas.cellDirty = false;
    if (!shiftCells(atlas, now)) {
      drawCells(atlas, now);
      cellsDrawn = true;
      pace.cellPassMs = smooth(pace.cellPassMs, performance.now() - frameStart);
    }
  }
  const v = view(atlas);
  // Only the rivers have moved in them: labels, Life and whoever is clicked stay as they are.
  const risen = year.riverDirty;
  if (risen) drawMap(atlas, v);
  gatherTouches(atlas, now, rolling);
  const misty = day.mist > 0 || day.fog > 0;
  // Between two pictures of what stands still, only whoever moves is drawn again.
  const fresh =
    !picture.still ||
    atlas.drawDirty ||
    cellsDrawn ||
    risen ||
    !!picture.morph ||
    !!events.requestedFireworks ||
    atlas.view.drawnCamera !== atlas.camera ||
    !picture.programs.ascii ||
    (!lightOnly &&
      stillDue(
        now,
        picture.still.at,
        pace.stillCostMs,
        events.folkloreQuads.length ||
          rolling ||
          atlas.billboards.all?.lively ||
          (day.season?.fireworks && atlas.camera.zoom < FIREWORKS.hideZoom) ||
          answers.touching.some(({ shake }) => shake) ||
          atlas.parting.trees?.moves ||
          answers.clouds?.moving ||
          (misty && atlas.reads.mistShows && wild.mistTrail?.lively(now))
          ? LIVELY_FRAME_MS
          : STILL_FRAME_MS,
      ));
  if (!cellsDrawn) {
    const relabeled = cells.names.relabel(
      gl,
      picture.targets,
      picture.themeRes,
      v,
      picture.programs,
      selectedIndex(atlas),
      pointer.hoverIndex,
      cells.labelGrid,
    );
    if (relabeled !== undefined) {
      cells.labelsForReport = relabeled;
      cells.speechGeometry++;
    }
  }
  // Publish only the final overlay for this frame, including sub-cell visibility changes.
  if (cells.labelsForReport || cells.labelVisibilityDirty) {
    reportLabels(
      atlas,
      cells.labelsForReport ?? cells.names.inView(picture.targets, v, cells.labelGrid),
    );
    cells.labelsForReport = undefined;
    cells.labelVisibilityDirty = false;
  }
  const playing = sceneNow(atlas, now);
  const stormy =
    playing && !atlas.reducedMotion && atlas.timeline.scenes!.windOf(playing.of, playing.time);
  const wind = stormy || worldWind(atlas, time);
  stepSky(atlas, now, wind, misty);
  // Tree crowns go over the cells, and sway every frame while the wind blows through them. Once
  // trees draw themselves, these only say what is under one: they stand still over their trunks.
  const hidden = picture.still?.crowned === false;
  const swaying =
    !hidden &&
    atlas.knobs.crownSway &&
    !atlas.reducedMotion &&
    (wind.strength > 0 || !!cursor) &&
    hasCrowns(cells.crownTiles) &&
    bandVisibility(CLASS_ZOOM.tree, atlas.camera.zoom) > 0;
  if (
    fresh &&
    cells.placement &&
    (cellsDrawn || risen || pointer.cursorCrownDirty || (swaying && animating))
  ) {
    const crownStart = performance.now();
    atlas.timed('crowns', () =>
      crownPass(
        gl,
        picture.programs!,
        picture.targets!,
        v,
        cells.placement!,
        cells.crownTiles,
        time,
        hidden ? { ...wind, strength: 0 } : wind,
        atlas.knobs.crownSway && !hidden ? cursor : undefined,
        atlas.modules.surfaces?.bareTrees(species(atlas), year.nature),
        atlas.parting.trees?.crowns,
      ),
    );
    pace.crownPassMs = smooth(pace.crownPassMs, performance.now() - crownStart);
  }
  if (fresh) {
    pointer.cursorCrownActive = !!cursor && atlas.knobs.crownSway;
    pointer.cursorCrownDirty = false;
  }
  wild.grounds.now(atlas)?.goesBy({
    day: day.cropCalendar.dayOfYear,
    wet: atlas.weather.wetness?.wet,
    flow: atlas.weather.flow,
    clock: {
      time: atlas.weather.stormSince ?? sharedTime(atlas),
      minutes: day.cityMinutes,
      ...(day.midnight !== undefined && { midnight: day.midnight }),
    },
  });
  wild.fields?.look({
    bounds: viewBounds(atlas),
    tiles: people.landTiles,
    calendar: day.cropCalendar,
    time: lifeActive(atlas) ? (atlas.weather.stormSince ?? sharedTime(atlas)) : undefined,
    minutes: day.cityMinutes,
    midnight: day.midnight,
    nature: year.nature,
    taken: wild.grounds.now(atlas)?.taken,
    budget: FIELDS_MS,
  });
  wild.water?.settle(people.landTiles, year.restRiver, viewBounds(atlas));
  flowWater(atlas);
  gatherPalay(atlas);
  // Life, then its lights and candle clocks, before select: grass ink follows this frame's
  // lamps (passes.ts frameLighting). Neither reads the select pass's output.
  const lifeStart = performance.now();
  atlas.timed('lifePass', () => lateLife()?.drawLife(atlas, now, wind));
  pace.lifeMs = smooth(pace.lifeMs, performance.now() - lifeStart);
  stepFestive(atlas, wind);
  if (fresh) atlas.timed('lights', () => drawLights(atlas, cellsDrawn));
  const weather = weatherNow(atlas, now, wind, cursor, misty, !!stormy);
  const flare =
    cells.placement && events.candleFlare
      ? events.candleFlare.uniforms(time, cells.placement.toCell)
      : undefined;
  if (bootStage === 'grace') {
    // Tiles and cells keep coming; the screen waits for the full shaders or the grace to end.
    atlas.drawDirty = true;
  } else {
    if (fresh) {
      drawStill(atlas, now, v, time, weather, wind, cursor, flare, hidden, cellsDrawn);
    }
    drawOver(atlas, now, v, time, weather, playing, !!stormy, fresh);
    tellReady(atlas, now);
  }
  pace.gpuTimer.end();
  if (picture.programs.demandWaitMs) {
    atlas.profiler?.add('shaderWait', picture.programs.demandWaitMs);
    picture.programs.demandWaitMs = 0;
  }
  const drewWhole = fresh && atlas.view.drawnCamera === atlas.camera && !cellsDrawn && !risen;
  const previousDrawAt = pace.lastDraw;
  pace.lastDraw = now;
  pace.frameAnchor = nextAnchor(
    now,
    pace.frameAnchor,
    frameInterval(now, atlas.lastInput, pace.framesLight),
  );
  atlas.view.drawnCamera = atlas.camera;
  atlas.view.drawnSize = cssSize(atlas);
  pace.frameMs = smooth(pace.frameMs, performance.now() - frameStart);
  const lightRun = pace.framesLight && animating && !cellsDrawn;
  const light = pace.lightPace.drew(now, {
    // What stands still is drawn again as often at either rate, so it doesn't count.
    cpuMs: drewWhole ? undefined : performance.now() - frameStart,
    gpuMs: pace.gpuTimer.milliseconds,
    // The first light frame follows an idle-rate gap, which says nothing.
    gapMs: lightRun && pace.lightRan ? now - previousDrawAt : undefined,
    stillMs: pace.stillCostMs,
  });
  pace.lightRan = lightRun;
  pace.framesLight =
    light &&
    (now - atlas.travel.rideMovedAt < ACTIVE_MS ||
      // Moths and fireflies, which stay, are slow.
      answers.touching.some(({ draw, seconds }) => draw && seconds < Infinity) ||
      atlas.weather.wetness!.rain > 0 ||
      outpacesIdle(
        Math.max(
          posed(atlas).fastest,
          wild.wildlife?.fastest ?? 0,
          wild.fields?.fastest ?? 0,
          wild.grounds.fastest,
        ),
        metersPerCssPx(atlas.camera) / atlas.dpr,
      ));
  // Only whole pictures say what the tier costs: the rest are only whoever moves.
  if (!pace.qualityWarmupDraw && fresh)
    pace.previousDraw = { at: now, cpuMs: performance.now() - frameStart };
  pace.qualityWarmupDraw = false;
  atlas.profiler?.draw(performance.now() - frameStart, people.agentsDrawn);
  pace.drawTimes.push(now);
};

export const frame = (atlas: AtlasState, now: number) => {
  const { pace, people, picture, travel, timeline, cells, pointer, answers, gl, view, readback } =
    atlas;
  if (atlas.destroyed || atlas.lost) return;
  if (pace.stillPending) {
    pace.stillPending = false;
    pace.stillCostMs = smooth(pace.stillCostMs, stillCost(now, pace.lastDraw));
  }
  people.lifePause.tick(now, lifeRunning(atlas));
  atlas.profiler?.begin(now);
  atlas.raf = requestAnimationFrame(atlas.frame);
  pace.gpuTimer.poll();
  if (pace.previousDraw && atlas.watch.watched() && !picture.programs?.boot) {
    atlas.quality.sample({
      at: now,
      intervalMs: now - pace.previousDraw.at,
      cpuMs: pace.previousDraw.cpuMs,
      gpuMs: pace.gpuTimer.milliseconds,
    });
  }
  pace.previousDraw = undefined;
  // Zooming across a cell size step rebuilds the grid at the new size (density.ts).
  if (
    picture.step !== undefined &&
    cellStep(atlas.schedule, atlas.camera.zoom, picture.step) !== picture.step
  ) {
    // A resize or new pixel ratio at the same moment gets no dissolve.
    if (!atlas.sizeDirty) beginMorph(atlas, now);
    atlas.sizeDirty = true;
  }
  if (atlas.sizeDirty) {
    atlas.sizeDirty = false;
    resize(atlas);
  }
  advanceFlight(atlas, now);
  advanceRide(atlas, now);
  chooseTier(atlas, now);
  if (travel.cameraMoved) {
    travel.cameraMoved = false;
    atlas.emit('camerachange', { ...atlas.camera });
  }
  updateSun(atlas, now);
  advanceNature(atlas, now);
  if (
    timeline.nextEra &&
    picture.targets &&
    picture.programs &&
    atlas.tileCache.prepare(timeline.nextEra.era, atlas.camera, cssSize(atlas))
  )
    showEra(atlas, now, timeline.nextEra);
  if (cells.sideSettle && now - cells.movedAt >= SETTLE_MS && !atlas.cellDirty)
    syncView(atlas, viewTiles(atlas), now);
  if (!picture.targets || !picture.programs || !picture.themeRes) {
    atlas.profiler?.end();
    return;
  }
  const bootStage = stepShaders(atlas, now);
  if (bootStage === 'wait') {
    atlas.profiler?.end();
    return;
  }
  stepPower(atlas, now);
  const lightMoved =
    (pointer.mouseAt || answers.flashlight?.beam) &&
    answers.flashlight?.update(now, shineAt(atlas), {
      camera: atlas.camera,
      size: cssSize(atlas),
      dpr: atlas.dpr,
      daylight: atlas.day.daylight,
      lively: lifeRunning(atlas),
      reducedMotion: atlas.reducedMotion,
    });
  if (lightMoved) answers.lightMovedAt = now;
  // Where nothing else moves, the light alone is drawn again, over the picture as it is.
  const lightOnly = lightMoved && (atlas.reducedMotion || !atlas.watch.watched());
  const animating = animationDue(
    now,
    pace.frameAnchor,
    Math.max(atlas.lastInput, atlas.holds.carriedAt, answers.lightMovedAt, answers.cloudMovedAt),
    {
      reducedMotion: atlas.reducedMotion,
      watched: atlas.watch.watched(),
      light: pace.framesLight,
    },
  );
  const cursorPoint =
    lifeRunning(atlas) && !travel.flight ? lifePointer(atlas, cssSize(atlas)) : undefined;
  if (cursorPoint && pointer.lifeHover.pointerPoint) {
    const cell = stepCell(atlas.schedule, picture.step ?? 0);
    pointer.cursorEffects.move(
      pointer.lifeHover.pointerPoint,
      cursorPoint,
      now,
      { w: cell.width, h: cell.height },
      cursorRipplesEnabled(atlas),
    );
  }
  const rolling = rollingGust(atlas, now);
  const aspect = cellDev(atlas).h / cellDev(atlas).w;
  const cursor =
    cells.placement && lifeRunning(atlas) && !travel.flight
      ? rolling
        ? cursorWindOf(
            rolling,
            cells.placement,
            aspect,
            (metersPerCssPx(atlas.camera) * cellDev(atlas).w) / atlas.dpr,
          )
        : pointer.cursorEffects.wind(cells.placement, now, aspect)
      : undefined;
  pointer.cursorCrownDirty ||= pointer.cursorCrownActive && !cursor;
  stepParting(atlas, now, atlas.reducedMotion || !atlas.watch.watched());
  // A moved camera waits for its interactive slot; discrete changes draw at once.
  const paced =
    atlas.cameraPending &&
    !atlas.drawNow &&
    !cameraDue(now, pace.frameAnchor, {
      reducedMotion: atlas.reducedMotion,
      watched: atlas.watch.watched(),
    });
  if (
    atlas.drawNow ||
    atlas.drawDirty ||
    lightOnly ||
    (!paced && (atlas.cellDirty || animating || pointer.cursorCrownDirty))
  ) {
    drawFrame(atlas, now, bootStage, animating, lightOnly, rolling, cursor);
  }
  while (pace.drawTimes.length > 0 && pace.drawTimes[0]! <= now - 1000) pace.drawTimes.shift();
  // The cell targets keep the last drawn frame, so a pick doesn't need a redraw.
  pointer.picker.issue({
    fbo: picture.targets.cellFbo,
    attachment: gl.COLOR_ATTACHMENT2,
    cols: picture.targets.cols,
    rows: picture.targets.rows,
    dpr: atlas.dpr,
    grid: {
      shiftX: cells.grid.shiftX,
      shiftY: cells.grid.shiftY,
      cellWidth: cellDev(atlas).w,
      cellHeight: cellDev(atlas).h,
    },
    footOf: view.footOf,
    camera: { ...(view.drawnCamera ?? atlas.camera) },
    size: view.drawnCamera ? view.drawnSize : cssSize(atlas),
    generation: picture.targetsGeneration,
  });
  if (atlas.readyMs !== null && !people.host.started && mapSettled(atlas, now)) scheduleHost(atlas);
  readClasses(atlas, now);
  atlas.modules.tiltRead?.read(gl, picture.programs, readback, now);
  lookInView(atlas, now);
  // Deliver reads after drawing and issuing prioritized picks/class queries so a slow
  // frame cannot consume freshly confirmed speech before it is published.
  readback.poll();
  const raster = lifeRaster(picture.targets);
  if (pace.lastDraw !== -Infinity && !picture.programs.boot) prebuildGlyphs(atlas);
  pointLife(atlas, raster);
  reportCues(atlas, 'speech', performance.now());
  reportCues(atlas, 'emoji', performance.now());
  reportTouchMoods(atlas);
  reportFestiveBubbles(atlas, performance.now());
  atlas.profiler?.end();
};

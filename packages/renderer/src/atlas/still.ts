/** The picture of what stands still, which whoever moves is drawn over. */

import { fireworksPass } from '../fireworks-pass';
import { isFocused } from '../focus';
import { folklorePass } from '../folklore-pass';
import type { WindNow } from '../life/wind';
import { morphFragment, morphPass } from '../morph';
import { optionalProgram } from '../optional-programs';
import { frameLighting, selectPass, type View, type Weather } from '../passes';
import { coarseView, sceneGrid, sceneTarget, sceneView } from '../scene';
import { fullscreenVertex } from '../shaders/fullscreen';
import { themes } from '../theme';
import { layersShown } from './cells';
import { shellShare } from './events';
import { lampShow } from './lights';
import { surfacesShow } from './modules';
import { bloomFrame, drawGlyphPass, endMorph, type GlyphPassInput } from './picture';
import { highlights } from './pointer';
import type { AtlasState } from './state';
import { drawFixtures } from './street';
import { inPast } from './timeline';
import { daysOn, species } from './year';

/** Draw the picture of what stands still: the ground, streets, shadows and lights (`still`). */
export const drawStill = (
  atlas: AtlasState,
  now: number,
  v: View,
  time: number,
  weather: Weather,
  wind: WindNow,
  cursor: Weather['cursorWind'],
  flare: GlyphPassInput['flare'],
  hidden: boolean,
  cellsDrawn: boolean,
) => {
  const { picture, cells, day, people, events, modules, gl } = atlas;
  if (!picture.targets || !picture.programs || !picture.themeRes) return;
  const lighting = frameLighting(
    picture.programs,
    picture.targets,
    v,
    cells.grid,
    atlas.reducedMotion,
    day.daylight,
    weather,
    lampShow(atlas),
    people.lifePause.time,
    events.folklorePacket,
    flare,
  );
  const shown = surfacesShow(atlas, v);
  if (shown) modules.surfacesSince ??= now;
  // The streets' own shapes and light (roads.ts).
  const roadInfo =
    shown && modules.roads && cells.roadLayers && modules.roads.roadProgram(gl, picture.programs);
  if (roadInfo) modules.roadsSince ??= now;
  // Once trees are drawn as characters, nothing else draws their crowns (drawings/trees.ts).
  const crowns = !(
    cells.placement &&
    cells.roadLayers &&
    modules.drawings?.treesReady(gl, picture.programs, atlas.camera)
  );
  // Shadows in their own shapes (shadows.ts), as far as they have taken over from the cells'.
  const shadowInfo =
    roadInfo && atlas.knobs.shadows && modules.roads!.shadowPrograms(gl, picture.programs);
  if (shadowInfo) modules.shadowsSince ??= now;
  const shadowsIn = shadowInfo
    ? modules.roads!.shadowStrength(atlas.camera.zoom) *
      (atlas.reducedMotion ? 1 : modules.surfaces!.surfaceArrival(now - modules.shadowsSince!))
    : 0;
  atlas.timed('select', () =>
    selectPass(
      gl,
      picture.programs!,
      picture.targets!,
      picture.themeRes!,
      v,
      cells.grid,
      atlas.reducedMotion ? 0 : time,
      highlights(atlas),
      atlas.knobs.groundWind ? wind : { ...wind, strength: 0 },
      day.sun,
      atlas.knobs.shadows,
      day.cropPass,
      atlas.knobs.groundWind ? cursor : undefined,
      lighting,
      atlas.knobs.waterDetail,
      1 - shadowsIn,
    ),
  );
  const surfacesIn = shown
    ? modules.surfaces!.surfaceStrength(atlas.camera.zoom) *
      (atlas.reducedMotion ? 1 : modules.surfaces!.surfaceArrival(now - modules.surfacesSince!))
    : 0;
  atlas.timed('fixtures', () => drawFixtures(atlas, cellsDrawn));
  const glyphStart = atlas.profiler?.time();
  const cellBits = shown && modules.surfaces!.surfaceCellBits(day.cropPass?.stage ?? -1);
  const roadsIn = !roadInfo
    ? 0
    : atlas.reducedMotion
      ? 1
      : modules.surfaces!.surfaceArrival(now - modules.roadsSince!);
  const scene = sceneTarget(gl, picture.programs, v);
  const whole = coarseView(v, scene);
  const half = sceneView(v, scene),
    halfGrid = sceneGrid(cells.grid);
  picture.lastGlyphPass = {
    view: whole,
    grid: cells.grid,
    time,
    weather,
    lampShow: lampShow(atlas),
    lifeTime: people.lifePause.time,
    folklore: events.folklorePacket,
    carnival:
      cells.placement && events.carnivalBoosts
        ? events.carnivalBoosts.uniforms(time, cells.placement.toCell)
        : undefined,
    flare,
    lighting,
    cover: cellBits
      ? {
          strength: surfacesIn,
          cellBits: roadInfo ? modules.roads!.roadCellBits(cellBits) : cellBits,
          ...(roadInfo &&
            modules.roads!.streetFills(
              picture.themeRes.map.tables,
              atlas.theme.background,
              modules.roads!.roadStrength(atlas.camera.zoom) * roadsIn,
            )),
        }
      : undefined,
  };
  drawGlyphPass(atlas, picture.lastGlyphPass);
  if (glyphStart !== undefined) atlas.profiler!.add('glyph', atlas.profiler!.time() - glyphStart);
  atlas.drawDirty = false;
  if (picture.morph) {
    const program = optionalProgram(gl, picture.programs, 'morph', fullscreenVertex, morphFragment);
    if (
      program &&
      !atlas.reducedMotion &&
      atlas.watch.watched() &&
      morphPass(gl, picture.programs, program, picture.morph, half, halfGrid, now)
    ) {
      // Keep drawing until it has gone, at every display frame.
      atlas.drawDirty = true;
    } else endMorph(atlas);
  }
  // The characters read the strips also while the legend has something in focus, but not in
  // a tier without them: then the ground has the streets' own.
  if (!atlas.knobs.surfaces && picture.programs.roads) {
    modules.roads!.releaseRoads(gl, picture.programs.roads);
    picture.programs.roads = undefined;
  }
  const stripInfo =
    roadInfo ||
    (atlas.knobs.surfaces &&
      !picture.programs.boot &&
      modules.surfaces &&
      modules.surfaces.surfaceStrength(atlas.camera.zoom) > 0 &&
      modules.roads!.roadProgram(gl, picture.programs));
  if (stripInfo && cells.placement && cells.roadLayers) {
    if (roadsIn < 1 && roadInfo) atlas.drawDirty = true;
    modules.roads!.roadStripPass(
      gl,
      picture.programs,
      stripInfo,
      picture.targets,
      half,
      halfGrid,
      cells.placement,
      layersShown(atlas)!,
      // How old the asphalt was in an earlier year nobody knows.
      inPast(atlas)
        ? undefined
        : { day: day.folkloreDate.epochDay + daysOn(atlas, now), crews: people.drawnLife?.asphalt },
    );
  }
  if (shown) {
    // Keep drawing until they have come in, whatever else stands still.
    if (!atlas.reducedMotion && modules.surfaces!.surfaceArrival(now - modules.surfacesSince!) < 1)
      atlas.drawDirty = true;
  }
  let drawShadows: (() => void) | undefined;
  // Trees shade the characters in every tier (drawings/clouds.ts), whatever the scene has.
  let shadows = shadowsIn;
  const shades =
    !atlas.knobs.shadows &&
    modules.drawings &&
    cells.roadLayers &&
    modules.drawings.sunShade(atlas.camera, {
      sun: day.sun,
      daylight: day.daylight,
      weather,
      focused: isFocused(atlas.focus),
    }) > 0;
  if ((shadowInfo || shades) && cells.placement) {
    if (
      shadowInfo &&
      !atlas.reducedMotion &&
      modules.surfaces!.surfaceArrival(now - modules.shadowsSince!) < 1
    )
      atlas.drawDirty = true;
    const shadowFrame = {
      view: half,
      grid: halfGrid,
      placement: cells.placement,
      layers: layersShown(atlas)!,
      species: species(atlas),
      sun: day.sun,
      moon: day.moonCast,
      time: atlas.reducedMotion ? 0 : time,
      weather,
      lighting,
      touches: atlas.answers.touching,
      onDark: atlas.theme === themes.dark,
      trees: !crowns,
      strength: shadowsIn,
    };
    drawShadows = shadowInfo
      ? () =>
          modules.roads!.shadowPass(
            gl,
            picture.programs!,
            shadowInfo,
            picture.targets!,
            shadowFrame,
          )
      : () => {
          shadows = +modules.roads!.treeShadows(
            gl,
            picture.programs!,
            picture.targets!,
            shadowFrame,
          );
        };
  }
  // The ground first, and then the shadows on it: also the ones under the crowns.
  if (!crowns)
    modules.surfaces!.clearCrowns(gl, picture.programs, picture.targets, {
      view: half,
      grid: halfGrid,
      placement: cells.placement!,
      layers: layersShown(atlas)!,
      theme: picture.themeRes,
      background: atlas.theme.background,
      species: species(atlas),
      moon: day.moon,
      lighting,
      streets: !!roadInfo,
      focused: isFocused(atlas.focus),
    });
  drawShadows?.();
  // The boot shaders stand in for everything that needs a full program.
  if (!picture.programs.boot) {
    const glow = bloomFrame(atlas, whole, picture.targets, weather.rain, lighting, time);
    fireworksPass(
      gl,
      picture.programs,
      picture.themeRes,
      whole,
      cells.grid,
      day.season?.fireworks,
      time,
      atlas.reducedMotion,
      wind,
      day.daylight,
      atlas.street.fireworkSites,
      events.requestedFireworks,
      glow && {
        framebuffer: glow.target.lit.framebuffer,
        viewport: glow.bloom.sparkViewport(glow.target, whole, cells.grid),
        rows: glow.target.rows,
      },
      shellShare(atlas),
    );
    events.requestedFireworks = undefined;
    if (glow)
      glow.bloom.bloomCompositePass(
        gl,
        picture.programs,
        glow.programs,
        glow.target,
        half,
        halfGrid,
        glow.strength,
      );
    folklorePass(
      gl,
      picture.programs,
      picture.themeRes,
      whole,
      events.folkloreQuads,
      atlas.focus,
      time,
      atlas.reducedMotion,
    );
  }
  // Straighten the cells' crowns, which have swayed until now.
  if (!crowns && !hidden) atlas.pointer.cursorCrownDirty = true;
  picture.still = {
    at: now,
    scene,
    lighting,
    crowned: crowns,
    shadows,
    lined: !!(
      cells.placement &&
      cells.roadLayers &&
      modules.drawings?.streetsLined(gl, picture.programs, atlas.camera)
    ),
  };
};

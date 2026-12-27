/**
 * The ASCII drawings: streets, roofs, whoever moves, and trees, each drawn in characters of its own
 * over the ones the ground was given (ascii.ts). They write into the same picks, one texel a
 * character, so even a large screen is a few ten thousand fragments. Loaded with the surfaces
 * (surfaces.ts), after the first frame; until a drawing's program has linked, the ground's
 * characters stand for what it draws.
 */
import type { CameraState } from '@atlas/shared';
import { isFar } from './characters';
import { drawMoving as drawMovers, layMoving, linkAgents } from './drawings/agents';
import { drawBlackout } from './drawings/blackout';
import { drawBlocks } from './drawings/blocks';
import { linkBlocks, linkCalm } from './drawings/calm';
import { linkClouds, shadeGround as shadeCharacters } from './drawings/clouds';
import { drawDrifts, linkDrifts } from './drawings/drifts';
import { drawFirelight } from './drawings/firelight';
import { drawFog } from './drawings/fog';
import { drawLots, linkLots } from './drawings/lots';
import { drawLow, lowUniforms, sink, sunkShown } from './drawings/low';
import { drawMud } from './drawings/mud';
import { grounded, Marked, type Drawing, type DrawingFrame } from './drawings/frame';
import { drawHandover, linkHandover } from './drawings/handover';
import { linkGlide } from './drawings/glide';
import { linkBridges } from './drawings/bridges';
import { drawDrips } from './drawings/drips';
import { linkShore, linkShoreTrees } from './drawings/shore';
import { drawGlow, linkGlow } from './drawings/glow';
import { drawGold } from './drawings/gold';
import { drawHeadlights, linkBeams, linkLit } from './drawings/headlights';
import { drawLampShadows, LAMP_SHADOWS_AHEAD } from './drawings/lamp-shadows';
import { drawLeafShadows, LEAF_SHADOWS_AHEAD } from './drawings/leaf-shadows';
import { lightField, moonLight, nextField } from './drawings/light-field';
import {
  drawRoofs,
  linkRoofs,
  linkTiltedRoofs,
  linkTiltedWalls,
  linkFacades,
  linkWalls,
  looksOf,
} from './drawings/roofs';
import { drawRoofLeaves } from './drawings/roof-leaves';
import { drawRoofThings } from './drawings/roof-things';
import { linkShade } from './drawings/shade';
import { drawSheen } from './drawings/sheen';
import { drawSplashLine } from './drawings/splash-line';
import { drawSteam } from './drawings/steam';
import { drawStreaks } from './drawings/streaks';
import {
  drawFarStreets,
  drawFurniture,
  drawStreets,
  linkFoul,
  linkGround,
  linkLines,
  linkMarks,
} from './drawings/streets';
import {
  AHEAD as TREES_AHEAD,
  drawBeds,
  drawFarPetals,
  drawLeaves,
  drawTrees,
  linkBeds,
  linkLeaves,
  linkTrees,
} from './drawings/trees';
import { drawSunshine } from './drawings/sunshine';
import { castPosts } from './drawings/pole-shadows';
import { linkUprights } from './drawings/upright';
import { findShown, linkLeans, linkTilt, markLeans, shownOf } from './drawings/tilt';
import { drawWallWeather } from './drawings/wall-weather';
import type { GL } from './gpu';
import type { Programs } from './gpu-context';
import { compilerFull, type AheadLink } from './optional-programs';
import { roadProgram } from './roads';
import { SHADOWS_AHEAD } from './shadows';

export { printMoving } from './drawings/agents';
export { handingOver, keepGround } from './drawings/handover';
export { Homes } from './drawings/homes';
export { awakeRoofs } from './drawings/roofs';
export { streetsLined } from './drawings/streets';
export { createLookout } from './in-view';
export { fogAround } from './life/street-fog';
export { sunShade } from './drawings/shade';
export { beamUniforms, tellGlare } from './drawings/headlights';
export { tellSplashes } from './drawings/spray';
export { treesReady } from './drawings/trees';
export { TiltRead } from './tilt-read';
export { lowOf } from './drawings/low';

/** One of those that come after the roofs and yet lie on the ground, or fall there. */
const under =
  (draw: Drawing): Drawing =>
  (gl, programs, targets, frame) =>
    grounded(gl, frame, () => draw(gl, programs, targets, frame));

/** In the order they lie over each other. */
const GROUND: readonly Drawing[] = [
  drawStreets,
  drawLow,
  drawLots,
  (gl, programs, targets, frame) => frame.runoff?.near(gl, programs, targets, frame),
  drawBeds,
  (gl, programs, targets, frame) =>
    !frame.focused &&
    !isFar(frame.view.camera) &&
    frame.streams?.near(gl, programs, targets, frame),
  drawMud,
  drawDrifts,
  (gl, programs, targets, frame) => frame.paddies?.(gl, programs, targets, frame),
  (gl, programs, targets, frame) => frame.grounds?.(gl, programs, targets, frame),
  drawSunshine,
  (gl, programs, targets, frame) => frame.lawns?.(gl, programs, targets, frame),
  drawFog,
  drawRoofs,
  drawWallWeather,
  drawRoofLeaves,
  drawRoofThings,
  (gl, programs, targets, frame) => frame.venues?.(gl, programs, targets, frame),
  drawBlocks,
  drawFarStreets,
  (gl, programs, targets, frame) => frame.byways?.(gl, programs, targets, frame),
  (gl, programs, targets, frame) => frame.runoff?.far(gl, programs, targets, frame),
  drawFarPetals,
  under(drawLeafShadows),
  drawFurniture,
  (gl, programs, targets, frame) => frame.shown && frame.billboards?.(gl, programs, targets, frame),
  (gl, programs, targets, frame) => frame.shown && frame.screenSteel?.(gl, programs, targets, frame), // prettier-ignore
  (gl, programs, targets, frame) => frame.shown && frame.raised?.draw(gl, programs, targets, frame),
  (gl, programs, targets, frame) => frame.shown && frame.steel?.(gl, programs, targets, frame),
  under(drawDrips),
  drawLeaves,
];

/** The frame of a map whose buildings lean, once all that takes has linked. What stands on the roofs comes after it. */
const tilted = (...[gl, programs, targets, frame]: Parameters<Drawing>): DrawingFrame => {
  const ready =
    frame.tilt &&
    [linkTilt, linkLeans, linkTiltedRoofs, linkTiltedWalls, linkFacades, linkUprights].every(
      (link) => link(gl, programs),
    );
  // Nor does a river lie under streets that do not lean.
  const all = {
    ...frame,
    sunk: sink(gl, programs, targets, ready ? frame : { ...frame, sunk: 0 }),
  };
  if (!ready) return all;
  const looks = looksOf(frame.theme.map.tables.colors);
  const low = lowUniforms(programs, targets, all);
  return { ...all, shown: findShown(gl, programs, targets, all, looks, low) };
};

/**
 * All that stands where it is. The trees are over whoever moves, who is drawn after them and more
 * often (ascii.ts): they mark their characters in the stencil, and the rest keep off those.
 */
export const drawGround: Drawing = (gl, programs, targets, shown) => {
  // What has set still says which side of a roof is the bright one (sunlight.ts `sunward`).
  const frame = tilted(gl, programs, targets, { ...shown, sun: shown.sunAt ?? shown.sun });
  markLeans(gl, programs, targets, frame);
  for (const draw of GROUND) draw(gl, programs, targets, frame);
  gl.enable(gl.STENCIL_TEST);
  gl.stencilFunc(gl.ALWAYS, Marked.trees, Marked.trees);
  gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
  drawTrees(gl, programs, targets, frame);
  gl.disable(gl.STENCIL_TEST);
  // From right above, steel and its wires go over the trees; where the map leans those mind it by themselves.
  if (!frame.shown) {
    frame.steel?.(gl, programs, targets, frame);
    frame.billboards?.(gl, programs, targets, frame);
    frame.screenSteel?.(gl, programs, targets, frame);
  }
  frame.hills?.(gl, programs, targets, frame);
  if (!frame.focused && frame.streams) under(frame.streams.far)(gl, programs, targets, frame);
  drawGold(gl, programs, targets, frame);
  drawGlow(gl, programs, targets, frame);
  drawBlackout(gl, programs, targets, frame);
  drawFirelight(gl, programs, targets, frame);
  frame.studs?.(gl, programs, targets, frame);
  drawHandover(gl, programs, targets, frame);
};

/**
 * The frame with what the ground last drawn shows, which may be an earlier frame's (ascii.ts), for
 * `drawMoving` and the scenes.
 */
export const leaning = (programs: Programs, frame: DrawingFrame): DrawingFrame => ({
  ...frame,
  shown: frame.tilt && shownOf(programs)?.texture,
  sunk: frame.tilt && sunkShown(programs),
});

/** The shadows on it, also of whoever moves, who are laid out for them first (drawings/clouds.ts). */
export const shadeGround: typeof shadeCharacters = (gl, programs, targets, given, ...rest) => {
  const frame = leaning(programs, given);
  layMoving(gl, programs, targets, frame);
  castPosts(frame);
  // Where a lamp shines the moon's shadows are the fainter for it.
  if (!programs.lite && moonLight(frame) > 0) {
    lightField(gl, programs, targets, frame);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame.framebuffer);
  }
  return shadeCharacters(gl, programs, targets, frame, ...rest);
};

/** The shadows in the lights of the night, and what wet ground shows, in every frame. */
export const drawWet: Drawing = (gl, programs, targets, frame) => {
  drawLampShadows(gl, programs, targets, leaning(programs, frame));
  drawStreaks(gl, programs, targets, frame);
  drawSteam(gl, programs, targets, frame);
  if (frame.weather.front) drawSplashLine(gl, programs, targets, leaning(programs, frame));
};

/** Lightning on what is wet, whoever moves, and then their headlights, on all that is there by now. */
export const drawMoving: Drawing = (gl, programs, targets, frame) => {
  drawSheen(gl, programs, targets, frame);
  drawMovers(gl, programs, targets, frame);
  drawHeadlights(gl, programs, targets, frame);
  nextField(programs);
};

/**
 * What there is to link, in the order it should come onto the map. Loose leaves ask for theirs once
 * there is wind enough for them, the fog on a morning that has some, and headlights in the dark.
 */
const FAR = [linkLines, linkBlocks, linkTrees, linkRoofs, linkHandover];
const NEAR = [
  linkTrees,
  linkRoofs,
  linkAgents,
  linkGlide,
  linkClouds,
  linkShade,
  linkWalls,
  linkMarks,
  linkBeds,
  linkBlocks,
  linkHandover,
];
const STREETS = [roadProgram, linkGround, linkFoul];
export { WEATHER_AHEAD } from './drawings/streets';
/** What other views than the one on the screen take, in the order in which a zoom would miss them. */
export const AHEAD: readonly AheadLink[] = [
  roadProgram,
  linkGround,
  ...TREES_AHEAD,
  linkRoofs,
  linkWalls,
  ...SHADOWS_AHEAD,
  linkAgents,
  linkGlide,
  linkShade,
  linkClouds,
  linkMarks,
  linkBeds,
  linkHandover,
  linkCalm,
  linkLines,
  linkShore,
  linkShoreTrees,
  linkBridges,
  linkLeaves,
  linkDrifts,
  linkLots,
  linkUprights,
  // By night.
  linkGlow,
  linkBeams,
  linkLit,
  ...LEAF_SHADOWS_AHEAD,
  ...LAMP_SHADOWS_AHEAD,
];

/**
 * Asks for what this view is drawn with: before anything else does, since few programs compile at a
 * time, and between the map's own frames, which wait for the compiler. Returns how far it has got.
 * One that fails holds up none after it.
 */
export function linkDrawings(
  gl: GL,
  programs: Programs,
  camera: CameraState,
  streets: boolean,
): number {
  const near = !isFar(camera);
  let linked = 0;
  for (const link of [...(near && streets ? STREETS : []), ...(near ? NEAR : FAR)]) {
    if (link(gl, programs, camera)) linked++;
    else if (compilerFull(programs)) break;
  }
  return linked;
}

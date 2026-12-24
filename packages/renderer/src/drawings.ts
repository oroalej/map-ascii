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
import { linkClouds, shadeGround as shadeCharacters } from './drawings/clouds';
import { drawFog } from './drawings/fog';
import { Marked, type Drawing } from './drawings/frame';
import { linkGlide } from './drawings/glide';
import { drawDrips } from './drawings/drips';
import { drawGlow } from './drawings/glow';
import { drawGold } from './drawings/gold';
import { drawHeadlightShadows } from './drawings/headlight-shadows';
import { drawHeadlights } from './drawings/headlights';
import { drawLeafShadows } from './drawings/leaf-shadows';
import { drawRoofs, linkRoofs, linkWalls } from './drawings/roofs';
import { linkShade } from './drawings/shade';
import { drawSteam } from './drawings/steam';
import { drawStreaks } from './drawings/streaks';
import {
  drawFarStreets,
  drawFurniture,
  drawStreets,
  linkGround,
  linkLines,
  linkMarks,
} from './drawings/streets';
import {
  drawBeds,
  drawFarPetals,
  drawLeaves,
  drawTrees,
  linkBeds,
  linkTrees,
} from './drawings/trees';
import type { GL } from './gpu';
import type { Programs } from './gpu-context';
import { linking } from './optional-programs';
import { roadProgram } from './roads';

export { printMoving } from './drawings/agents';
export { Homes } from './drawings/homes';
export { awakeRoofs } from './drawings/roofs';
export { streetsLined } from './drawings/streets';
export { createLookout } from './in-view';
export { fogAround } from './life/street-fog';
export { sunShade } from './drawings/shade';
export { beamUniforms, tellGlare } from './drawings/headlights';
export { tellSplashes } from './drawings/spray';
export { treesReady } from './drawings/trees';

/** In the order they lie over each other. */
const GROUND: readonly Drawing[] = [
  drawStreets,
  (gl, programs, targets, frame) => frame.runoff?.near(gl, programs, targets, frame),
  drawBeds,
  (gl, programs, targets, frame) => frame.paddies?.(gl, programs, targets, frame),
  drawFog,
  drawRoofs,
  drawFarStreets,
  (gl, programs, targets, frame) => frame.runoff?.far(gl, programs, targets, frame),
  drawFarPetals,
  drawLeafShadows,
  drawFurniture,
  drawDrips,
  drawLeaves,
];

/**
 * All that stands where it is. The trees are over whoever moves, who is drawn after them and more
 * often (ascii.ts): they mark their characters in the stencil, and the rest keep off those.
 */
export const drawGround: Drawing = (gl, programs, targets, shown) => {
  // What has set still says which side of a roof is the bright one (sunlight.ts `sunward`).
  const frame = { ...shown, sun: shown.sunAt ?? shown.sun };
  for (const draw of GROUND) draw(gl, programs, targets, frame);
  gl.enable(gl.STENCIL_TEST);
  gl.stencilFunc(gl.ALWAYS, Marked.trees, Marked.trees);
  gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
  drawTrees(gl, programs, targets, frame);
  gl.disable(gl.STENCIL_TEST);
  drawGold(gl, programs, targets, frame);
  drawGlow(gl, programs, targets, frame);
  drawBlackout(gl, programs, targets, frame);
};

/** The shadows on it, also of whoever moves, who are laid out for them first (drawings/clouds.ts). */
export const shadeGround: typeof shadeCharacters = (gl, programs, targets, frame, ...rest) => {
  layMoving(gl, programs, targets, frame);
  return shadeCharacters(gl, programs, targets, frame, ...rest);
};

/** What wet ground shows, in every frame. */
export const drawWet: Drawing = (gl, programs, targets, frame) => {
  drawStreaks(gl, programs, targets, frame);
  drawSteam(gl, programs, targets, frame);
};

/** Whoever moves, and then their headlights, on all that is there by now, and who shades those. */
export const drawMoving: Drawing = (gl, programs, targets, frame) => {
  drawMovers(gl, programs, targets, frame);
  drawHeadlights(gl, programs, targets, frame);
  drawHeadlightShadows(gl, programs, targets, frame);
};

/**
 * What there is to link, in the order it should come onto the map. Loose leaves ask for theirs once
 * there is wind enough for them, the fog on a morning that has some, and headlights in the dark.
 */
const FAR = [linkLines, linkTrees, linkRoofs];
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
];
const STREETS = [roadProgram, linkGround];

/**
 * Asks for what this view is drawn with: before anything else does, since one program compiles at a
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
    else if (linking(programs)) break;
  }
  return linked;
}

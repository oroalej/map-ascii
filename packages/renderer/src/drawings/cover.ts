/** What covers whoever moves, for those who draw them and what they shade (shaders/drawings/shown.ts). */
import { MAX_CLASSES, renderClasses } from '../classes';
import type { CellTargets } from '../gpu';
import { CellBit } from '../life/config';
import { LIFE_OCCLUDERS } from '../life/surface-visibility';
import { lifeCellBits } from '../passes';
import { COVER } from '../shaders/drawings/shown';
import type { DrawingFrame } from './frame';
import { tiltUniforms } from './tilt';

/** The kinds of ground each class is (config.ts `CellBit`); trees and roofs hide who is under them. */
export const groundBits = Int32Array.from({ length: MAX_CLASSES }, (_, id) => {
  if ((LIFE_OCCLUDERS as readonly number[]).includes(id)) return COVER;
  const roof = renderClasses[id - 1]?.startsWith('building');
  const bits = (lifeCellBits[id] ?? 0) & (COVER - 1);
  return bits | (roof || bits & CellBit.grounds ? COVER : 0);
});

/** What `shownGlsl` asks for, besides `drawingUniforms`. */
export const coverUniforms = (targets: CellTargets, frame: DrawingFrame) => ({
  ...tiltUniforms(targets, frame),
  u_subAttr: (frame.crowned ? targets.sub : targets.subBase).attrTex,
  u_crowns: targets.sub.classTex,
  u_bits: groundBits,
});

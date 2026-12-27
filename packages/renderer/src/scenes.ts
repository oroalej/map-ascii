/**
 * The scenes of the timeline (SPEC.md §7): what happened at a moment, played on the map in
 * characters while its story is open. `scenes/` works out the characters of a picture on the CPU,
 * and stage-pass.ts lays them over the map's. An old year's everyday life is played the same way.
 * Loaded when something is first to play.
 */
import type { DrawingFrame } from './drawings/frame';
import type { CellTargets, GL } from './gpu';
import type { Programs } from './gpu-context';
import type { Playing } from './playbill';
import { BEHIND, play, playLife } from './scenes/play';
import { Stage } from './scenes/stage';
import { Walkers } from './scenes/walkers';
import type { VisibleAgent } from './life/visible-agent';
import { glidesIn, layStage, stageReady, stageView } from './stage-pass';

export { shakeOf, windOf } from './scenes/play';

const stage = new Stage();
const walkers = new Walkers();
let last: Playing['of'] | undefined;
/** Whoever walks in the last picture of what plays, for the map to draw with all who move. */
export const walking = (of: Playing['of']): readonly VisibleAgent[] =>
  of === last ? walkers.agents(Infinity) : [];

/** Whether a scene can be drawn yet: its clock waits for that. */
export const sceneReady = stageReady;

/** Draws what plays into the picks, which are bound: over everything but the trees, and what is in the air over those too. */
export function drawScene(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  frame: DrawingFrame,
  { of, time, everyday }: Playing,
  still: boolean,
): void {
  if (!stageReady(gl, programs)) return;
  const shown = stageView(frame);
  last = of;
  stage.walkers = !still && glidesIn(programs) ? walkers : undefined;
  if (still) walkers.clear();
  if (!everyday) play(stage, shown, of, time, still);
  // Nobody about: nothing for the GPU to do.
  else if (!playLife(stage, shown, of, time, still)) return;
  walkers.close(stage, everyday ? 1 - BEHIND : 1);
  layStage(gl, programs, targets, frame, stage);
}

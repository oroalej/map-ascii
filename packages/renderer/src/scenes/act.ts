import type { SceneActKind, SceneActOf } from '@atlas/shared';
import type { Stage } from './stage';

/**
 * How one kind of act is drawn, `time` s after it began: always the same picture for the same time,
 * wherever the map has been panned to. Reduced motion shows one picture (`stage.still`).
 */
export type Act<K extends SceneActKind> = (
  stage: Stage,
  act: SceneActOf<K>,
  time: number,
  /** Its place among the scene's acts: a seed of its own. */
  seed: number,
) => void;

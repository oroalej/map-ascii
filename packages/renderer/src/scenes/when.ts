/**
 * When the acts of a scene are on, and which of a year's everyday life can be told apart from so far
 * up. Apart from what draws them, for sound needs it too, and is there before they load.
 */
import type { SceneAct, SceneActKind } from '@atlas/shared';

/** How long ago an act began, `time` s after the scene did; undefined while it isn't on. */
export function since({ from = 0, to = Infinity, again = Infinity }: SceneAct, time: number) {
  if (time < from) return undefined;
  const at = again < Infinity ? (time - from) % again : time - from;
  return at < to - from ? at : undefined;
}

/** From so many m a character on, people would be giants, or dots between the houses. */
const PEOPLE = 3.6;
/** What is large enough to be told apart from anywhere, be it as a few characters. */
const LARGE: ReadonlySet<SceneActKind> = new Set(['boats', 'drive', 'train']);
const FLIES: ReadonlySet<string> = new Set(['egret', 'bird']);
/** Smoke goes up from a town, and birds cross it, whichever way one looks at it. */
export const inSky = (act: SceneAct) =>
  act.kind === 'smoke' || (act.kind === 'animals' && !!act.path && FLIES.has(act.of));

/** Whether one sees an act of a year's everyday life at so many m a character. */
export const isShown = (act: SceneAct, wide: number) =>
  LARGE.has(act.kind) || inSky(act) || wide < PEOPLE;

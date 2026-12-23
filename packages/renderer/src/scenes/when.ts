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
/** From so many on, a boat drawn as in a story would be as long as the river is wide. */
export const CRAFTS = 2.3;
/** What is large enough to be seen from anywhere: from there on as a few characters (distant.ts). */
const LARGE: Partial<Record<SceneActKind, number>> = {
  boats: CRAFTS,
  drive: PEOPLE,
  train: CRAFTS,
  bells: PEOPLE,
};
const FLIES: ReadonlySet<string> = new Set(['egret', 'bird']);
/** Smoke goes up from a town, and birds cross it, whichever way one looks at it. */
const inSky = (act: SceneAct) =>
  act.kind === 'smoke' || (act.kind === 'animals' && !!act.path && FLIES.has(act.of));

/** Whether a year's everyday life has an act as a story would, seen at so many m a character. */
export const isNear = (act: SceneAct, wide: number) =>
  inSky(act) || wide < (LARGE[act.kind] ?? PEOPLE);
/** And whether it has it at all. */
export const isShown = (act: SceneAct, wide: number) => act.kind in LARGE || isNear(act, wide);

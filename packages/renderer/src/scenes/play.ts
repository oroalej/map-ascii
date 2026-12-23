/** Plays a scene on its stage (stage.ts): what it looks like at a second of it. */
import type { HistoryScene, SceneAct } from '@atlas/shared';
import { windFrom } from '../glyphs/select';
import type { WindNow } from '../life/wind';
import type { Act } from './act';
import { ACTS } from './acts';
import type { Stage, StageView } from './stage';
import { tremor } from './tremor';

export function play(
  stage: Stage,
  view: StageView,
  scene: HistoryScene,
  time: number,
  still = false,
) {
  stage.open(view, time, scene.night, still);
  scene.acts.forEach((act, i) => {
    const { kind, from = 0, to = Infinity } = act;
    if (time < from || time >= to) return;
    (ACTS[kind] as Act<SceneAct['kind']>)(stage, act, time - from, i);
  });
}

/** How far the map itself is off its place while it shakes, in whole characters. */
export function shakeOf({ acts }: HistoryScene, time: number): readonly [number, number] {
  let hard = 0;
  for (const act of acts)
    if (act.kind === 'quake' && time >= (act.from ?? 0) && time < (act.to ?? Infinity))
      hard = Math.max(hard, tremor(time - (act.from ?? 0), act));
  if (hard < 0.08) return [0, 0];
  const swing = (rate: number, most: number) =>
    Math.round(Math.sin(time * rate) * Math.sin(time * rate * 0.37 + 1) * most * hard);
  return [swing(41, 2.4), swing(53, 1.4)];
}

/** The wind of a scene's storm, which the map's own trees and grass bend in; none without one. */
export function windOf({ acts }: HistoryScene, time: number): WindNow | undefined {
  for (const act of acts)
    if (act.kind === 'storm' && time >= (act.from ?? 0) && time < (act.to ?? Infinity)) {
      const from = (act.toward + 180) % 360;
      return { from, dir: windFrom(from), strength: 0.6 + 1.6 * act.strength };
    }
  return undefined;
}

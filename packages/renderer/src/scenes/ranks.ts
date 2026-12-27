/** People in uniform for the parade and the games, and what somebody holds before them, from above. */
import { ARTS } from '../drawings/stamps';
import { facingOf, isGone, isMark, roomOf, stepsOf, type Shoulders } from './people';
import { dimmed, mix, scaleOf, type Ink, type Stage } from './stage';

/** What somebody wears: coat, legs or skirt, and cap. */
export type Uniform = readonly [coat: Ink, legs: Ink, cap: Ink];

/** One of them, drawn as the map draws people, `step` 0-3 through a stride; else they stand. `bare`: with no ground kept clear round them. */
export function uniformed(
  stage: Stage,
  [paint, accent, crown]: Uniform,
  x: number,
  y: number,
  angle: number,
  step?: number,
  bare = false,
) {
  if (isGone(stage) || !stage.sees(x, y, stage.wide * 5)) return;
  if (isMark(stage)) return stage.mark(x, y, 'o', paint);
  const scale = scaleOf(stage);
  const [facing, turn] = facingOf(angle);
  const name = step === undefined ? 'idle' : 'adult';
  const drawings = ARTS[name];
  const steps = stepsOf(drawings[scale] ?? drawings.at(-1)!, facing);
  const at = (step ?? 0) % steps.length;
  stage.whole(
    x,
    y,
    () =>
    stage.art(`${name}${scale}/${facing}/${at}`, steps[at]!, x, y, { paint, accent, crown }, { turn, bare }), // prettier-ignore
  );
}

/** What each takes of the ground who marches shoulder to shoulder, m across the screen and down. */
export const closeOf = (stage: Stage): readonly [number, number] => [
  (isMark(stage) ? 2 : 3) * stage.wide,
  stage.tall,
];
/** Their shoulders through a stride. */
const SWINGS = ['##', '/#', '##', '#\\'];
/** One of many shoulder to shoulder, `step` 0-3 through a stride or as they hold their arms: all one sees is a cap, and the coat to both sides of it. */
export function shouldered(
  stage: Stage,
  [coat, , cap]: Uniform,
  x: number,
  y: number,
  step: number | Shoulders = 0,
  on = 0,
) {
  if (isGone(stage) || !stage.sees(x, y, stage.wide * 2)) return;
  if (isMark(stage)) return stage.mark(x, y, 'o', coat, on);
  const [left, right] = typeof step === 'number' ? SWINGS[step]! : step;
  stage.whole(x, y, () => {
    stage.mark(x - stage.wide, y, left === '#' ? '8' : left!, mix(coat, 0xffffff, 0.12), on);
    stage.mark(x, y, '@', cap, on);
    stage.mark(x + stage.wide, y, right === '#' ? '8' : right!, dimmed(coat, 0.22), on);
  });
}

/** The place right before somebody who faces `angle`, where they hold a thing; `far` times that. */
export function handsOf(
  stage: Stage,
  x: number,
  y: number,
  angle: number,
  far = 1,
): [x: number, y: number] {
  // The character next to theirs, once they are a single one.
  if (isMark(stage)) return [x + Math.round(Math.cos(angle)) * stage.wide, y + Math.round(Math.sin(angle)) * stage.tall]; // prettier-ignore
  const [wide, tall] = roomOf(stage);
  return [x + Math.cos(angle) * wide * 0.5 * far, y + Math.sin(angle) * tall * 0.55 * far];
}

/** People in uniform for the parade and the games, and what somebody holds before them, from above. */
import { ARTS } from '../drawings/stamps';
import { FLAP_PASSING } from '../life/people';
import { alongside, facingOf, glides, isGone, isMark, roomOf, SKIN, stepsOf, type Shoulders } from './people'; // prettier-ignore
import { dimmed, mix, scaleOf, type Ink, type Stage } from './stage';

/** What somebody wears: coat, legs or skirt, and cap. */
export type Uniform = readonly [coat: Ink, legs: Ink, cap: Ink];

/**
 * One of them, drawn as the map draws people, `step` 0-3 through a stride; else they stand. `bare`: with
 * no ground kept clear round them. `who` stays the same for as long as they walk.
 */
export function uniformed(
  stage: Stage,
  [paint, accent, crown]: Uniform,
  x: number,
  y: number,
  angle: number,
  step?: number,
  bare = false,
  who = `${paint}/${accent}`,
) {
  if (isGone(stage) || !stage.sees(x, y, stage.wide * 5)) return;
  if (isMark(stage)) return alongside(stage, step === undefined ? step : who, x, y, 'o', paint);
  const scale = scaleOf(stage);
  const [facing, turn] = facingOf(angle);
  const name = step === undefined ? 'idle' : 'adult';
  const drawings = ARTS[name];
  const steps = stepsOf(drawings[scale] ?? drawings.at(-1)!, facing);
  /** The map draws whoever walks between its characters, if it can. */
  const slides = step !== undefined && !!stage.walkers?.takes;
  const at = (slides ? FLAP_PASSING : (step ?? 0)) % steps.length;
  if (slides) stage.walkers!.add(who, { x, y, angle, figure: WALKS, colors: [paint, accent, crown], high: true }); // prettier-ignore
  stage.whole(
    x,
    y,
    () =>
    stage.art(`${name}${scale}/${facing}/${at}`, steps[at]!, x, y, { paint, accent, crown }, { turn, bare, blank: slides }), // prettier-ignore
  );
}

const WALKS = { key: 'adult', sizes: ARTS.adult, walks: true };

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
  step: number | Shoulders = '##',
  on = 0,
  who = `${coat}`,
) {
  if (isGone(stage) || !stage.sees(x, y, stage.wide * 2)) return;
  const walks = typeof step === 'number';
  if (isMark(stage)) return alongside(stage, walks ? who : undefined, x, y, 'o', coat, on);
  const slides =
    walks && glides(stage, who, x, y, [['8@8', 'lcd']], { paint: coat, crown: cap }, on);
  if (slides) return;
  const lit = mix(coat, 0xffffff, 0.12),
    dark = dimmed(coat, 0.22);
  const { wide, tall } = stage;
  stage.whole(x, y, () => {
    stage.mark(x - wide, y, '8', lit, on);
    stage.mark(x, y, '@', cap, on);
    stage.mark(x + wide, y, '8', dark, on);
  });
  // An arm goes on from its shoulder: up ahead of them, or down at their side.
  const [left, right] = walks ? SWINGS[step]! : step;
  if (left === '\\') beside(stage, x - wide, y - tall, left, lit, on);
  if (left === '/') beside(stage, x - wide, y + tall, left, lit, on);
  if (right === '/') beside(stage, x + wide, y - tall, right, dark, on);
  if (right === '\\') beside(stage, x + wide, y + tall, right, dark, on);
}

/** An arm or a hand of theirs, where it hides nobody. */
function beside(stage: Stage, x: number, y: number, glyph: string, ink: Ink, on: number) {
  const [col, row] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
  if (stage.isFree(col, row)) stage.set(col, row, glyph, ink, on);
}

/** The hands of one of them who faces `angle`, held before their chest. */
export function clasped(stage: Stage, x: number, y: number, angle: number, on = 0) {
  if (isGone(stage) || isMark(stage)) return;
  const [aside, down] = [Math.round(Math.cos(angle)), Math.round(Math.sin(angle))];
  beside(stage, x + 2 * aside * stage.wide, y + down * stage.tall, 'o', SKIN, on);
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

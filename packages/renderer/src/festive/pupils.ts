/** Pupils who stand together, in the yard (assembly.ts) or on the field (practice/lesson.ts). */
import { isMark } from '../scenes/people';
import { clasped, shouldered, type Uniform } from '../scenes/ranks';
import { On, type Ink, type Stage } from '../scenes/stage';

export const PUPIL_HAIR: readonly Ink[] = [0x8a6a5c, 0x745448, 0x9a7458];
/** How they hold their arms, or 0-3 through a stride. */
export type Arms = Exclude<Parameters<typeof shouldered>[4], undefined>;

/** Leaves it dark to both sides of somebody seen from above, who is lost on sunlit ground otherwise. */
export function apart(stage: Stage, x: number, y: number) {
  const [col, row] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
  const beside = isMark(stage) ? 1 : 2;
  stage.whole(x, y, () => {
    for (const next of [col - beside, col + beside])
      if (stage.isFree(next, row)) stage.clear(next, row, On.land);
  });
}

/** One of them at a place on the stage, m: from above, or standing. `small`: a child; `grass`: among blades of it, which would hide them. */
export function pupil(
  stage: Stage,
  [coat, legs, hair]: Uniform,
  x: number,
  y: number,
  angle: number,
  arms: Arms,
  { small = true, grass = false }: { small?: boolean; grass?: boolean } = {},
) {
  if (!stage.stand) {
    shouldered(stage, [coat, legs, hair], x, y, arms, On.land);
    if (arms === '()' || arms === '#)') clasped(stage, x, y, angle, On.land);
    apart(stage, x, y);
    return;
  }
  const { relief, figure, SKIN } = stage.stand;
  relief.at(x, y);
  if (grass) relief.trace();
  const seen = relief.faces(Math.cos(angle), Math.sin(angle)) > 0.2;
  const lifted = typeof arms === 'string' && arms !== '##' && arms !== '#)';
  const step = typeof arms === 'number' ? 1 + (arms >> 1) : 0;
  figure(relief, { coat, legs, hair, face: seen ? SKIN : undefined, arms: lifted ? (arms === '\\/' ? 'up' : arms === '\\#' ? 'left' : 'right') : 'down', step, on: On.land, goes: step ? [`goes${coat}`, x, y] : undefined }, 0, small ? 1.35 : 1.65); // prettier-ignore
  if (grass) relief.rim(On.land);
}

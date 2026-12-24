/**
 * The people of New Year as one sees them from above, in the quiet colors of any crowd (../crowd.ts):
 * dark heads between shoulders, and only what they raise is bright.
 */
import { person } from '../../scenes/people';
import { mix, On, type Ink, type Stage } from '../../scenes/stage';

const CLOTHES: readonly Ink[] = [
  ...[0xd8d0c0, 0xc9bda6, 0xd0c8ba, 0xb8a88e],
  ...[0x8ea2bd, 0x7b8fac, 0xb08a88, 0xa67f86],
  ...[0x98a68c, 0xb3a27c, 0x84868f, 0x75808f],
];
const HAIR: readonly Ink[] = [0x9a7460, 0x8c6a5a, 0xa67e6c, 0x92705c];
const RAISED: Ink = 0xffd9a8;
/** Up to so many m a character they have shoulders; from nearer than the other, a body. */
const BUSTS = 1.25,
  BODIES = 0.34;
/** How much room one takes across, m. */
export const roomFor = ({ wide }: Pick<Stage, 'wide'>) => (wide > BUSTS ? 1.6 * wide : Math.max(1.6, 3 * wide)); // prettier-ignore

/** Whether one who jumps is in the air, `time` s after all began to: some 1.4 times a second. */
const HOPS = 1.4;
export const isUp = (time: number, late: number) =>
  time > 0 && (((time * HOPS + 0.4 * late) % 1) + 1) % 1 > 0.45;

/** One of them, whose arms may be up. */
export function one(
  stage: Stage,
  own: number,
  x: number,
  y: number,
  angle: number,
  up: boolean,
  child = false,
  /** Whoever has no umbrella in the rain has a raincoat on, hood and all. */
  coat?: Ink,
) {
  const { wide, tall } = stage;
  if (!stage.sees(x, y, 3)) return;
  // Wet sleeves shine less in the light of a fire.
  const arms = coat === undefined ? RAISED : mix(coat, RAISED, 0.3);
  if (wide < BODIES && coat === undefined) return person(stage, child ? 'child' : 'townsfolk', own, x, y, angle, { stands: stage.beat(0.5, stage.dice(own, 354)) % 3, on: On.land }); // prettier-ignore
  const [col, row] = [Math.floor(x / wide), Math.floor(y / tall)];
  const shirt = coat ?? CLOTHES[own % CLOTHES.length]!;
  // So small they hardly get brighter as they jump, or one under a burst would flash.
  if (wide > BUSTS) return stage.set(col, row, up ? 'Y' : 'o', up ? mix(shirt, RAISED, 0.2) : shirt, On.land | On.lit); // prettier-ignore
  stage.whole(x, y, () => {
    // Their own fire lights them (street.ts): one sees people, not shades.
    const on = On.land | On.lit;
    stage.set(col - 1, row, up ? '\\' : child ? '(' : '#', up ? arms : mix(shirt, 0xffe6c0, 0.2), on); // prettier-ignore
    stage.set(col + 1, row, up ? '/' : child ? ')' : '#', up ? arms : mix(shirt, 0, 0.15), on);
    stage.set(
      col,
      row,
      child ? 'o' : '@',
      coat === undefined ? HAIR[(own >> 2) % HAIR.length]! : mix(coat, 0x506070, 0.3),
      on,
    );
  });
}

/** Leaves the ground dark `radius` m round a place, but for what stands there already. */
export function blank(stage: Stage, x: number, y: number, radius: number, from = 0) {
  const { wide, tall } = stage;
  const [least, most] = [from * from, radius * radius];
  for (let row = Math.floor((y - radius) / tall); row <= (y + radius) / tall; row++) {
    const down = ((row + 0.5) * tall - y) ** 2;
    for (let col = Math.floor((x - radius) / wide); col <= (x + radius) / wide; col++) {
      const off = ((col + 0.5) * wide - x) ** 2 + down;
      if (off < most && off >= least && stage.isFree(col, row)) stage.clear(col, row, On.land);
    }
  }
}

/**
 * Pastoras, Bicol's own dance of Christmas: shepherds and shepherdesses on their way to Bethlehem, six
 * pairs in a ring round the plaza's tree. From above each is a wide hat under an arch of flowers, the
 * girls' red skirts round them, and beside them two who play and two who sing.
 */
import { person } from '../../scenes/people';
import { clamp, dimmed, ease, mix, On, type Ink, type Stage } from '../../scenes/stage';
import { GOLD, GREEN, RED, shine, WARM, WHITE } from './light';
import type { Tree } from './tree';

const DANCERS = 12;
/** From what radius on a tree has room for them, m, and how far from its branches they dance. */
export const ROOMY = 4;
const OFF = 3.8;
/** How long one round of all their figures takes, s: round, in and out, back round, in and out. */
const ROUND = 28;
/** How fast the ring turns, radians a second, and how far in and out they go, m. */
const TURNS = 0.2,
  SWAYS = 1.7;
/** How long an arch of flowers is, m, and how broad a skirt. */
const ARCH = 2,
  SKIRT = 1.3;
/** How long they dance with all their might for a click, s. */
export const DANCES = 7;
const FLOWERS: readonly Ink[] = [RED, WHITE, 0xff7ab8, GOLD];
const HAT: Ink = 0xf0cf7a;
const TURN = 2 * Math.PI;

/** How far the ring has turned, and how far in from its line they are, 0-1. */
export function figureAt(time: number): { turned: number; near: number } {
  const at = time % ROUND;
  const half = ROUND / 2,
    goes = 9;
  const back = at >= half;
  const into = back ? at - half : at;
  // Halfway round and back again, so each round ends where the next begins.
  const turned = TURNS * (back ? goes - Math.min(into, goes) : Math.min(into, goes));
  const near = into < goes ? 0 : Math.sin(((into - goes) / (half - goes)) * TURN) ** 2;
  return { turned, near };
}

/** Where a tree's ring of them is, m from its middle. */
export const ringOf = (radius: number) => radius + OFF;

export function pastoras(stage: Stage, tree: Tree, night: number, since: number | undefined) {
  const { x, y, radius, own } = tree;
  const { wide, tall, time } = stage;
  const ring = ringOf(radius);
  if (wide > 2.6 || !stage.sees(x, y, ring + 6)) return;
  const cheer = since === undefined ? 0 : 1 - ease(DANCES - 1.5, DANCES, since);
  // For a click they go all the way round once more, and come out where they would have been.
  const extra = since === undefined ? 0 : TURN * ease(0, DANCES, since);
  const { turned, near } = figureAt(time);
  const on = night > 0.3 ? On.lit : 0;
  for (let i = 0; i < DANCERS; i++) {
    const turn = (i / DANCERS) * TURN + turned + extra;
    // One of each pair goes in while the other goes out.
    const far = ring + (i & 1 ? 0.55 : -1) * SWAYS * near;
    const [px, py] = [x + Math.cos(turn) * far, y + Math.sin(turn) * far];
    if (night > 0.3) shine(stage, px, py, 3.5, i & 1 ? WARM : RED, (0.45 + 0.4 * cheer) * night);
    dancer(stage, px, py, turn, own * 16 + i, !(i & 1), on);
  }
  if (cheer) petals(stage, x, y, ring, since!);
  if (wide > 1.3) return;
  // Violin and guitar, and two women who sing, where nobody dances over them.
  for (let i = 0; i < 4; i++) {
    const turn = 0.6 + i * Math.max(0.2, (2.6 * wide) / (ring + 3.4));
    const [px, py] = [x + Math.cos(turn) * (ring + 3.4 + tall), y + Math.sin(turn) * (ring + 3.4 + tall)]; // prettier-ignore
    person(stage, i < 2 ? 'musician' : 'townsfolk', own * 16 + 12 + i, px, py, turn + Math.PI, i < 2 ? { stands: stage.beat(3, i / 2) & 1 ? 8 : 0 } : { stands: stage.beat(1.2, i / 4) & 1 ? 0 : 6 }); // prettier-ignore
  }
}

/** One of them, who looks at the tree: `turn` is the way from it. */
function dancer(
  stage: Stage,
  x: number,
  y: number,
  turn: number,
  own: number,
  girl: boolean,
  on: number,
) {
  // prettier-ignore
  const { wide, tall } = stage;
  const [col, row] = [Math.floor(x / wide), Math.floor(y / tall)];
  const hop = stage.beat(3) & 1;
  // Dark round each, or they would run into the lights.
  for (let down = -1; down <= 1; down++)
    for (let along = -3; along <= 3; along++) stage.clear(col + along, row + down);
  if (wide > 1.3) {
    stage.set(col, row, hop ? '*' : 'o', FLOWERS[own & 3]!, on);
    return;
  }
  // The skirt swings out on every other step.
  if (wide < 0.9) {
    const half = (girl ? SKIRT + (hop ? 0.3 : 0) : 0.8) / 2;
    const rows = Math.max(0, Math.round(half / tall)),
      cols = Math.max(1, Math.round(half / wide));
    for (let down = -rows; down <= rows; down++)
      for (let along = -cols; along <= cols; along++) {
        if (rows && Math.hypot(along / (cols + 0.3), down / (rows + 0.3)) > 1) continue;
        stage.set(col + along, row + down, '#', girl ? (along + down) & 1 ? RED : dimmed(RED, 0.25) : 0xf4f6fa, on); // prettier-ignore
      }
  }
  // The arch goes over them from hand to hand, across the way they look.
  const [ux, uy] = [-Math.sin(turn), Math.cos(turn)];
  const steps = Math.max(2, Math.round(ARCH / Math.max(Math.abs(ux) * wide, Math.abs(uy) * tall)));
  const sway = 0.25 * (hop ? 1 : -1);
  for (let i = 0; i <= steps; i++) {
    const along = ARCH * (i / steps - 0.5) + sway;
    const [c, r] = [Math.floor((x + ux * along) / wide), Math.floor((y + uy * along) / tall)];
    const leaf = wide < 0.6 && i % 3 === 1;
    stage.set(c, r, leaf ? '=' : (i + hop) & 1 ? '*' : 'o', leaf ? GREEN : FLOWERS[(i + own) & 3]!, on); // prettier-ignore
  }
  // A hat of palm leaf with red ruffles.
  if (wide < 0.45) {
    stage.set(col - 1, row, '(', RED, on);
    stage.set(col + 1, row, ')', RED, on);
  }
  stage.set(col, row, girl ? '@' : 'O', HAT, on);
}

/** Petals that fly off the arches, outward and round with the ring. */
function petals(stage: Stage, x: number, y: number, ring: number, since: number) {
  for (let i = 0; i < 72; i++) {
    const at = since / 2.6 - 1.4 * stage.dice(i, 111);
    if (at <= 0 || at >= 1) continue;
    const turn = stage.dice(i, 112) * TURN + 0.8 * at;
    const far = ring + 7 * (1 - (1 - at) ** 2) * (0.3 + 0.7 * stage.dice(i, 113));
    const [col, row] = [Math.floor((x + Math.cos(turn) * far) / stage.wide), Math.floor((y + Math.sin(turn) * far) / stage.tall)]; // prettier-ignore
    const ink = mix(FLOWERS[i & 3]!, 0x000000, clamp(at - 0.4));
    if (stage.isFree(col, row)) stage.set(col, row, at < 0.5 ? '*' : "'", ink, On.lit);
  }
}

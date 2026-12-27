/**
 * Pastoras, Bicol's own dance of Christmas: shepherds and shepherdesses on their way to Bethlehem, six
 * pairs in a ring round the plaza's tree. From above each is a wide hat under an arch of flowers, the
 * girls' red skirts round them, and beside them two who play and two who sing.
 */
import type { Art } from '../../drawings/stamps';
import { alongside, glides, person } from '../../scenes/people';
import { clamp, ease, mix, On, type Ink, type Stage } from '../../scenes/stage';
import { brolly, sheet, TARPS } from '../shelter';
import { GLIMMERS, GOLD, GREEN, RED, shine, WARM, WHITE } from './light';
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
/** How long an arch of flowers is, m. */
const ARCH = 2;
/** How long they dance with all their might for a click, s. */
export const DANCES = 7;
const FLOWERS: readonly Ink[] = [RED, WHITE, 0xff7ab8, GOLD];
const HAT: Ink = 0xf0cf7a;
/**
 * One of them from above, as everybody is: a hat between two shoulders, and round a girl the hem of her
 * skirt, which swings out on every other step. From farther up, only the shoulders.
 */
const GIRL: readonly Art[] = [
    [[' .-. ', ' aaa '], ['(8@8)', 'alcda'], [" '-' ", ' aaa ']], // prettier-ignore
    [[' /-. ', ' aaa '], ['(8@8)', 'alcda'], [" '-/ ", ' aaa ']], // prettier-ignore
  ],
  BOY: Art = [[' 8 ', ' l '], ['8@8', 'lcd'], [' 8 ', ' d ']], // prettier-ignore
  SMALL: Art = [['(@)', 'lcd']];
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

/** In the rain they wait under canvas at the edge of their ring: how large that is to each side, m. */
const CANVAS = [7.2, 2.1] as const;
/** How far a dancer has got to it, 0-1, as `far` of them take cover: one after the other. */
const sheltered = (stage: Stage, n: number, far: number) => {
  const from = 0.75 * stage.dice(n & 0xffff, 144);
  return ease(from, from + 0.25, far);
};

/** What of theirs is seen that the rain brought: the canvas, and the umbrellas they dance under for a click. */
export function pastoras(
  stage: Stage,
  tree: Tree,
  night: number,
  since: number | undefined,
): 'tents' | 'umbrellas' | undefined {
  const { x, y, radius, own, sky } = tree;
  const { cover, gale } = sky.weather;
  const { wide, tall, time } = stage;
  const ring = ringOf(radius);
  // Nobody dances in a storm.
  if (wide > 2.6 || gale >= 1 || !stage.sees(x, y, ring + 6)) return undefined;
  const cheer = since === undefined ? 0 : 1 - ease(DANCES - 1.5, DANCES, since);
  // For a click they go all the way round once more, and come out where they would have been.
  const extra = since === undefined ? 0 : TURN * ease(0, DANCES, since);
  const { turned, near } = figureAt(time);
  const on = night > 0.3 ? On.lit : 0;
  // South of the ring, where nobody they dance for stands before it.
  const [tentX, tentY] = [x, y + ring + CANVAS[1] + 1.6];
  const comes = since === undefined ? 0 : ease(0, 0.9, since) * (1 - ease(DANCES - 1.2, DANCES, since)); // prettier-ignore
  const tent = cover > 0.1;
  if (tent) {
    if (night > 0.3) stage.glow(tentX, tentY, 11, WARM, 0.6 * night, 2.6);
    sheet(stage, { x: tentX, y: tentY, cos: 1, sin: 0 }, CANVAS, 0, sky, { ink: TARPS[0]!, lamp: 0xffd890 }); // prettier-ignore
  }
  for (let i = 0; i < DANCERS; i++) {
    if (gale > stage.dice(own * 16 + i, 145)) continue;
    const turn = (i / DANCERS) * TURN + turned + extra;
    // One of each pair goes in while the other goes out.
    const far = ring + (i & 1 ? 0.55 : -1) * SWAYS * near;
    let [px, py] = [x + Math.cos(turn) * far, y + Math.sin(turn) * far];
    if (tent) {
      const under = sheltered(stage, own * 16 + i, cover) * (1 - comes);
      // Side by side along its front, with the others behind them.
      if (under > 0.98 && i % 2) continue;
      const [ux, uy] = [tentX + ((i - 5) / 12) * 2 * CANVAS[0], tentY - CANVAS[1] - 0.4 * tall];
      px += (ux - px) * under;
      py += (uy - py) * under;
      if (under > 0.5) {
        if (wide > 1.3) stage.mark(px, py, 'o', FLOWERS[i & 3]!, on);
        else person(stage, 'townsfolk', own * 16 + i, px, py, -Math.PI / 2, { coat: i & 2 ? RED : 0xf4f6fa, bare: true, on }); // prettier-ignore
        continue;
      }
      if (comes) {
        if (night > 0.3) shine(stage, px, py, 3.5, WARM, GLIMMERS.held * night);
        brolly(stage, own * 16 + i, px, py, night, on);
        continue;
      }
    }
    if (night > 0.3)
      shine(stage, px, py, 3.5, i & 1 ? WARM : RED, GLIMMERS.held * (1 + 0.6 * cheer) * night);
    dancer(stage, px, py, turn, own * 16 + i, !(i & 1), on);
  }
  if (cheer) petals(stage, x, y, ring, since!);
  const shows = comes > 0.1 && tent ? 'umbrellas' : tent ? 'tents' : undefined;
  // Those who play don't let their strings get wet.
  if (wide > 1.3 || cover > 0.5) return shows;
  // Violin and guitar, and two women who sing, where nobody dances over them.
  for (let i = 0; i < 4; i++) {
    const turn = 0.6 + i * Math.max(0.2, (2.6 * wide) / (ring + 3.4));
    const [px, py] = [x + Math.cos(turn) * (ring + 3.4 + tall), y + Math.sin(turn) * (ring + 3.4 + tall)]; // prettier-ignore
    person(stage, i < 2 ? 'musician' : 'townsfolk', own * 16 + 12 + i, px, py, turn + Math.PI, i < 2 ? { stands: stage.beat(3, i / 2) & 1 ? 8 : 0 } : { stands: stage.beat(1.2, i / 4) & 1 ? 0 : 6 }); // prettier-ignore
  }
  return shows;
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
  const who = `pastora${own}`;
  if (wide > 1.3) return alongside(stage, who, x, y, 'o', FLOWERS[own & 3]!, on);
  const coat = girl ? RED : 0xf4f6fa;
  const paints = { paint: coat, accent: mix(RED, 0xffffff, 0.3), crown: HAT };
  const drawing = wide > 0.6 ? SMALL : girl ? GIRL[hop]! : BOY;
  // They go round evenly, or from character to character where the map can't draw them between those.
  if (!glides(stage, who, x, y, drawing, paints, on))
    stage.art(`pastora${girl}/${hop}/${wide > 0.6}`, drawing, x, y, paints, { on, bare: true });
  // They hold an arch of flowers up before them, from hand to hand across the way they look.
  const [ux, uy] = [-Math.sin(turn), Math.cos(turn)];
  const before = wide > 0.6 ? tall : 2.2 * Math.max(Math.abs(Math.cos(turn)) * wide * 1.4, Math.abs(Math.sin(turn)) * tall); // prettier-ignore
  const [ax, ay] = [x - Math.cos(turn) * before, y - Math.sin(turn) * before];
  const steps = Math.max(2, Math.round(ARCH / Math.max(Math.abs(ux) * wide, Math.abs(uy) * tall)));
  const sway = 0.25 * (hop ? 1 : -1);
  for (let i = 0; i <= steps; i++) {
    const out = ARCH * (i / steps - 0.5) + sway;
    const leaf = wide < 0.6 && i % 3 === 1;
    alongside(stage, `${who}/${i}`, ax + ux * out, ay + uy * out, leaf ? '=' : (i + hop) & 1 ? '*' : 'o', leaf ? GREEN : FLOWERS[(i + own) & 3]!, on); // prettier-ignore
  }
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

/**
 * The night before Christmas: families at a table before their house, in warm light, with a white
 * cloth and dishes on it, and children who run about with sparkling sticks.
 */
import type { LifeTile } from '../../life/simulate';
import { isGone, isMark, person, roomOf } from '../../scenes/people';
import { On, type Ink, type Stage } from '../../scenes/stage';
import { shine, WARM } from './light';
import { gatesOf, ontoStage } from './places';

/** One in so many gates has one before it. */
const RARE = 3;
const LONG = 3.2,
  BROAD = 1.3;
/** On the white cloth: rice cakes, a ham, noodles, fruit, a red ball of cheese. */
const DISHES: readonly (readonly [string, Ink])[] = [
  ['o', 0xffb060],
  ['@', 0xe8604a],
  ['%', 0xffe08a],
  ['o', 0x9fe070],
  ['0', 0xff5040],
  ['=', 0xf0e8d8],
];

/** `seat` is told where each of them is, m. */
export function feast(
  stage: Stage,
  tiles: readonly LifeTile[],
  night: number,
  seat: (x: number, y: number) => void,
) {
  for (const tile of tiles) {
    const gates = gatesOf(tile);
    const onto = ontoStage(stage, tile);
    for (let i = 0; i < gates.count; i++) {
      const own = gates.own[i]!;
      if ((own >> 2) % RARE || gates.large[i]) continue;
      const out = gates.half[i]! + 1.5;
      const x = onto.x + gates.x[i]! * onto.by + gates.nx[i]! * out,
        y = onto.y + gates.y[i]! * onto.down + gates.ny[i]! * out;
      if (!stage.sees(x, y, 8)) continue;
      table(stage, x, y, -gates.ny[i]!, gates.nx[i]!, own, night);
      seat(x, y);
    }
  }
}

function table(
  stage: Stage,
  x: number,
  y: number,
  ux: number,
  uy: number,
  own: number,
  night: number,
) {
  // prettier-ignore
  const { wide, tall } = stage;
  const breath = 0.94 + 0.06 * Math.sin(stage.time * 2.3 + own);
  if (night > 0.3) shine(stage, x, y, 6.5, WARM, 0.75 * night * breath);
  if (isGone(stage)) {
    stage.mark(x, y, 'o', WARM, On.lit | On.land);
    return;
  }
  // It lies the way that is closer to the street's, as rows and columns do.
  const level = Math.abs(ux) * 1.4 > Math.abs(uy);
  const [across, down] = level ? [LONG, BROAD] : [BROAD, LONG];
  const cols = Math.max(level ? 2 : 1, Math.round(across / wide)),
    rows = Math.max(1, Math.round(down / tall));
  const [left, top] = [Math.round(x / wide - cols / 2), Math.round(y / tall - rows / 2)];
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const at = Math.floor(stage.dice(own * 16 + row * 8 + col, 81) * DISHES.length);
      const plate = (row + col) % 2 === 0;
      const [glyph, ink] = plate ? DISHES[at]! : (['#', 0xf4efe2] as const);
      stage.set(left + col, top + row, glyph, ink, On.lit | On.land);
    }
  if (isMark(stage) && wide > 1.6) return;
  const [roomX, roomY] = roomOf(stage);
  const seats = isMark(stage) ? 4 : 6;
  const [cx, cy] = [(left + cols / 2) * wide, (top + rows / 2) * tall];
  for (let i = 0; i < seats; i++) {
    const side = i & 1 ? 1 : -1;
    const along = ((i >> 1) - (seats / 2 - 1) / 2) * Math.max(level ? roomX * 0.8 : roomY * 0.9, 0.9); // prettier-ignore
    const off = side * ((level ? rows * tall : cols * wide) / 2 + (level ? roomY : roomX) * 0.5);
    const [px, py] = level ? [cx + along, cy + off] : [cx + off, cy + along];
    const who = own * 8 + i;
    const eats = stage.dice(who + stage.beat(0.5, stage.dice(who, 82)) * 31, 83) < 0.5;
    person(stage, stage.dice(who, 84) < 0.3 ? 'child' : 'townsfolk', who, px, py, Math.atan2(cy - py, cx - px), { stands: eats ? 8 : 0, on: On.land, bare: true }); // prettier-ignore
  }
  // Two of the children chase each other round it.
  if (own % 2) return;
  for (let i = 0; i < 2; i++) {
    const turn = stage.time * 1.1 + own + i * 0.7;
    const [rx, ry] = [across / 2 + 1.6 + roomX * 0.5, down / 2 + 1.2 + roomY * 0.6];
    const [px, py] = [cx + Math.cos(turn) * rx, cy + Math.sin(turn) * ry];
    person(stage, 'child', own * 8 + 6 + i, px, py, turn + Math.PI / 2, { walks: stage.beat(5, i / 2) & 3, on: On.land }); // prettier-ignore
    if (night < 0.3) continue;
    // A stick that sparkles, in the hand of the first.
    if (!i) stage.mark(px + Math.cos(turn) * (0.6 + wide), py + Math.sin(turn) * (0.5 + tall * 0.6), stage.beat(5) & 1 ? '*' : '+', 0xfff2c0, On.lit); // prettier-ignore
  }
}

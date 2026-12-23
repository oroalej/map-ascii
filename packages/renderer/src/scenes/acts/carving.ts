import type { Act } from '../act';
import { person } from '../people';
import { clamp, mix, type Ink, type Stage } from '../stage';

/**
 * A figure in a long gown with a child on its arm, as it comes out of the wood: `v` its veil, `f` a
 * face, `m` its mantle, `e` the hem of that, `i` the gown inside, and `b` what it stands on. What is
 * blank here is cut away.
 */
const FIGURE = [
  ['     ,==,      ', '     vvvv      '],
  ['    /(@@)\\     ', '    vvffvv     '],
  ['    %\\##/%     ', '    vviivv     '],
  ['   /##\\/,@,\\   ', '   mmmeefffm   '],
  ['   ##%\\{(#)}   ', '   mmmeiiiim   '],
  ['  /##%#|%"%#\\  ', '  mmmmmeiiimm  '],
  ['  ####%|%%###  ', '  mmmmmeiimmm  '],
  [' /##%##|%%###\\ ', ' mmmmmmeiimmmm '],
  [' ###%##|%%%### ', ' mmmmmmeiiimmm '],
  ['/###%##|%%%###\\', 'mmmmmmmeiiimmmm'],
  ['\'"="="="="="="\'', 'eeeeeeeeeeeeeee'],
  ['[=============]', 'bbbbbbbbbbbbbbb'],
] as const;
const [COLS, ROWS] = [FIGURE[0][0].length, FIGURE.length];
/** The log it is carved from is so many columns narrower on each side. */
const BARK = 1;
const INKS: Readonly<Record<string, Ink>> = {
  v: 0xf0c888,
  f: 0xffe2b0,
  m: 0xc8904e,
  e: 0xffd898,
  i: 0xe4b474,
  b: 0x9a6a3c,
};
const LOG: readonly Ink[] = [0xa87444, 0x8a5c34, 0xb98450],
  CHIP: Ink = 0xffdca0,
  BLADE: Ink = 0xe8eef8;
/** How often a blow falls, a second. */
const BLOWS = 2.4;

/** Somebody carves a statue out of a log, from its head down, and the chips fly. */
export const carving: Act<'carving'> = (stage, { at, seconds }, time, seed) => {
  const [x, y] = stage.spot(at);
  const { wide, tall } = stage;
  if (!stage.sees(x, y, wide * COLS)) return;
  const [left, top] = [Math.round(x / wide - COLS / 2), Math.round(y / tall - ROWS / 2)];
  const done = clamp(time / seconds);
  /** How far down it has been carved, in rows; it is rough for two more. */
  const front = done * (ROWS + 1);
  for (let row = 0; row < ROWS; row++)
    for (let col = 0; col < COLS; col++) {
      const [glyph, part] = [FIGURE[row]![0][col]!, FIGURE[row]![1][col]!];
      const own = seed * 256 + row * 16 + col;
      const ready = front - row - 0.8 * stage.dice(own, 1);
      if (ready >= 1 || row === ROWS - 1) {
        if (part !== ' ') stage.set(left + col, top + row, glyph, INKS[part]!);
        else if (nextTo(row, col)) stage.clear(left + col, top + row);
      } else if (col >= BARK && col < COLS - BARK) {
        // The log: bark at its sides, the grain of the wood, and where he is at work bright wood.
        const edge = col === BARK || col === COLS - BARK - 1;
        const raw = ready > 0;
        const grain = row === 0 ? '=' : edge ? '|' : '#%8'[Math.floor(stage.dice(own, 2) * 3)]!;
        stage.set(left + col, top + row, grain, raw ? CHIP : LOG[Math.floor(stage.dice(own, 3) * LOG.length)]!); // prettier-ignore
      }
    }
  carver(stage, left, top, front, done, seed);
};

const nextTo = (row: number, col: number) =>
  [-1, 1].some((step) => (FIGURE[row]![1][col + step] ?? ' ') !== ' ');

/** He stands beside it and strikes, with what flies off; at last he steps back and looks at it. */
function carver(
  stage: Stage,
  left: number,
  top: number,
  front: number,
  done: number,
  seed: number,
) {
  const { wide, tall } = stage;
  const row = Math.min(ROWS - 2.5, 1.5 + front * 0.75);
  if (done >= 1) {
    person(stage, 'worker', seed * 256, (left - 6) * wide, (top + ROWS - 2) * tall, -0.2);
    return;
  }
  person(stage, 'worker', seed * 256, (left - 3.5) * wide, (top + row) * tall, 0, {
    does: 'bears',
  });
  const blow = stage.time * BLOWS;
  const strikes = blow % 1 < 0.35;
  const at = Math.round(top + Math.min(ROWS - 2, front));
  stage.set(left - (strikes ? 0 : 1), at, strikes ? '>' : '-', BLADE);
  stage.set(left - (strikes ? 1 : 2), at, strikes ? '=' : 'T', strikes ? 0xd8a868 : BLADE);
  // Chips of the last blows, each on its way down.
  for (let n = 0; n < 12; n++) {
    const age = ((blow + n / 3) % 4) / 4;
    const own = Math.floor((blow + n / 3) / 4) * 13 + n;
    const [out, lift] = [stage.dice(own, 4) - 0.65, 2 + 3 * stage.dice(own, 5)];
    const col = left + 1 + out * 22 * age;
    const down = at - Math.sin(age * Math.PI * 0.8) * lift + age * age * 6;
    stage.set(Math.floor(col), Math.floor(down), "%*'."[Math.floor(age * 4)]!, mix(CHIP, LOG[1]!, age * 0.7)); // prettier-ignore
  }
}

import type { SceneActOf } from '@atlas/shared';
import type { Act } from '../act';
import { person } from '../people';
import { clamp, dimmed, mix, On, type Ink, type Stage } from '../stage';

/**
 * A bed from above, whoever lies in it asleep, and awake with a bowl: `w` the frame, `p` the pillow,
 * `f` a face, `h` hair, `b` the blanket, `e` its edge, `s` a shirt, `d` the bowl.
 */
const ASLEEP = {
  glyphs: ['.-----.', '|(~@~)|', '|=====|', '|#%##%|', "'-----'"],
  parts: ['wwwwwww', 'wpphppw', 'weeeeew', 'wbbbbbw', 'wwwwwww'],
};
const AWAKE = {
  glyphs: ['.-----.', '| ,@, |', '|/#(_)|', '|=====|', "'-----'"],
  parts: ['wwwwwww', 'w_shs_w', 'wssdddw', 'weeeeew', 'wwwwwww'],
};
const [BED_COLS, BED_ROWS] = [7, 5];
/** Columns from one bed to the next, rows of the aisle, and columns of roof left at each end. */
const EACH = 14,
  AISLE = 6,
  ROOF = 9;
/** Rows of the house: a wall, beds, the aisle, beds, a wall. */
const HIGH = 2 * (BED_ROWS + 1) + AISLE;

const INKS: Readonly<Record<string, Ink>> = {
  w: 0xb08850,
  p: 0xf4eee0,
  h: 0x9a7458,
  e: 0xf0e6cc,
  d: 0xf2c878,
};
const BLANKETS: readonly Ink[] = [0xa8584a, 0x5c7fa8, 0x8a9a58, 0xb88a4a, 0x7a68a0, 0x5a9088];
const SHIRTS: readonly Ink[] = [0xe4d8c0, 0xd8c8a0, 0xc8d0d8];
const WALL: Ink = 0xd8b06a,
  POST: Ink = 0xf0cc88,
  THATCH: Ink = 0xb08a4c,
  LAMP: Ink = 0xffc860,
  STEAM: Ink = 0xd8dce4;
/** How much of a turn at a bed is the way there. */
const WALKS = 0.45;

/** Which bed somebody is at on their `turn`: along the row, and back again. */
const bedAt = (turn: number, count: number) => {
  const lap = Math.max(1, 2 * (count - 1));
  const at = turn % lap;
  return at < count ? at : lap - at;
};

/**
 * A long house for the sick, seen without most of its roof: two rows of beds in the dark, and
 * somebody who goes from bed to bed in each row with something warm to eat. A lamp stays lit where
 * they have been, so it is brighter by the bed.
 */
export const ward: Act<'ward'> = (stage, act, time, seed) => {
  const { at, beds, seconds } = act;
  const [x, y] = stage.spot(at);
  const row = Math.ceil(beds / 2);
  const cols = row * EACH + 2 * ROOF;
  const { wide, tall } = stage;
  if (!stage.sees(x, y, cols * wide)) return;
  const [left, top] = [Math.round(x / wide - cols / 2), Math.round(y / tall - HIGH / 2)];
  const each = seconds / row;
  house(stage, left, top, cols, seed);
  /** From when on whoever lies there has been seen to. */
  const since = (bed: number, side: number) =>
    time - (side ? row - 1 - bed : bed) * each - each * (WALKS + 0.15);
  for (const side of [0, 1])
    for (let bed = 0; bed < (side ? beds - row : row); bed++)
      drawBed(stage, left + ROOF + bed * EACH + 2, top + 1 + side * (BED_ROWS + AISLE), since(bed, side), seed * 64 + bed * 2 + side); // prettier-ignore
  for (const side of [0, 1]) carer(stage, act, side, left, top, row, each, time, seed);
};

function drawBed(stage: Stage, left: number, top: number, since: number, own: number) {
  const woken = since > 0;
  const { glyphs, parts } = woken ? AWAKE : ASLEEP;
  // Who sleeps breathes, and who eats lifts the spoon.
  const breath = stage.beat(0.45, stage.dice(own, 1)) & 1;
  for (let row = 0; row < BED_ROWS; row++)
    for (let col = 0; col < BED_COLS; col++) {
      const part = parts[row]![col]!;
      let glyph = glyphs[row]![col]!;
      if (part === 'b' && glyph === (breath ? '%' : '#') && stage.dice(own * 8 + col, 2) < 0.5) glyph = '='; // prettier-ignore
      const ink = part === 'b' ? BLANKETS[own % BLANKETS.length]! : part === 's' ? SHIRTS[own % SHIRTS.length]! : INKS[part]; // prettier-ignore
      stage.set(left + col, top + row, ink === undefined ? ' ' : glyph, ink ?? 0);
    }
  // The lamp on a stool beside it.
  const [lx, ly] = [left + BED_COLS + 1, top + 1];
  stage.set(lx, ly + 1, 'H', dimmed(INKS.w!, 0.2));
  if (!woken) return stage.set(lx, ly, 'o', 0x7a6a50);
  const lick = stage.beat(5, stage.dice(own, 3)) & 1;
  stage.set(lx, ly, lick ? '*' : '^', LAMP, On.lit);
  const on = stage.still ? 1 : clamp(since / 0.8);
  stage.glow((left + 4.5) * stage.wide, (top + 2) * stage.tall, 13 * stage.wide, 0xffa040, on * (0.62 + 0.04 * Math.sin(stage.time * 7 + own))); // prettier-ignore
  for (let n = 0; n < 2; n++) {
    const up = (stage.time * 0.5 + stage.dice(own, 4) + n / 2) % 1;
    stage.set(left + 4 + Math.round(Math.sin(up * 5 + own)), Math.round(top + 1.5 - up * 2.4), up < 0.5 ? '~' : "'", mix(STEAM, 0x707684, up)); // prettier-ignore
  }
}

/** Bamboo walls with a door at each end of the aisle, a floor of slats, and what is left of the roof. */
function house(stage: Stage, left: number, top: number, cols: number, seed: number) {
  for (let row = 0; row < HIGH; row++)
    for (let col = 0; col < cols; col++) {
      const wall = row === 0 || row === HIGH - 1;
      const own = seed * 4096 + row * 128 + col;
      if (wall) stage.set(left + col, top + row, col % 6 ? '=' : '#', col % 6 ? WALL : POST);
      else if (stage.dice(own, 5) < 0.16)
        stage.set(left + col, top + row, row % 2 ? '-' : '.', 0x5a4a34); // prettier-ignore
      else stage.clear(left + col, top + row);
    }
  // The thatch over both ends, ragged where one looks in, its ridge along the middle.
  for (let row = -1; row <= HIGH; row++) {
    const middle = Math.abs(row - (HIGH - 1) / 2);
    const ends = row === -1 || row === HIGH;
    for (const side of [0, 1]) {
      const reach = Math.round(ROOF - 2.5 + stage.dice(seed * 64 + row + side * 32, 6) * 3) + (ends ? -1 : 0); // prettier-ignore
      for (let k = -1; k < reach; k++) {
        const col = side ? cols - 1 - k : k;
        const own = seed * 4096 + (row + 1) * 128 + col;
        const light = 0.55 + 0.3 * stage.dice(own, 7) - (middle / HIGH) * 0.5 + (row < HIGH / 2 ? 0.15 : 0); // prettier-ignore
        const glyph = middle < 1 ? '=' : ends ? (row < 0 ? ',' : "'") : k === -1 ? (side ? ')' : '(') : k === reach - 1 ? (side ? '/' : '\\') : '#%#='[Math.floor(stage.dice(own, 8) * 4)]!; // prettier-ignore
        stage.set(left + col, top + row, glyph, mix(dimmed(THATCH, 0.6), 0xf0d090, clamp(light)));
      }
    }
  }
}

/** Whoever looks after one of the rows, on their way to a bed with a bowl, or at one. */
function carer(
  stage: Stage,
  { beds, who }: SceneActOf<'ward'>,
  side: number,
  left: number,
  top: number,
  row: number,
  each: number,
  time: number,
  seed: number,
) {
  const count = side ? beds - row : row;
  if (!count) return;
  const turn = Math.floor(time / each);
  const share = clamp((time / each - turn) / WALKS);
  /** The one below begins at the other end. */
  const place = (at: number) => {
    const bed = at < 0 ? -0.6 : bedAt(at, count);
    return ROOF + (side ? count - 1 - bed : bed) * EACH + 6;
  };
  const [from, to] = [place(turn - 1), place(turn)];
  const col = left + from + (to - from) * share;
  const line = top + BED_ROWS + 1 + (side ? AISLE - 1.5 : 1.5);
  const own = seed * 256 + side;
  const walks = share < 1;
  const angle = walks ? (to < from ? Math.PI : 0) : side ? Math.PI / 2 : -Math.PI / 2;
  person(stage, who, own, col * stage.wide, line * stage.tall, angle, walks ? { walks: stage.beat(3.2, stage.dice(own, 9)) & 3 } : { does: 'bears' }); // prettier-ignore
  if (!walks) return;
  const ahead = to < from ? -5 : 3;
  [...'(~)'].forEach((glyph, i) => stage.set(Math.floor(col) + ahead + i, Math.floor(line), glyph, i === 1 ? STEAM : INKS.d!)); // prettier-ignore
}

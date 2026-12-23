import type { Act } from '../act';
import { fitted } from '../fit';
import { lowLetters } from '../font';
import { sprite } from '../sprite';
import { clamp, dimmed, ease, mix, On, type Ink, type Plan, type Stage } from '../stage';

/** How broad the hall is at most, how much of a narrow screen it leaves, and its rows. */
const BROAD = 104,
  LEAVES = 2,
  ROWS = 21;
/** How broad the board is, so that it holds all it will say. */
const BOARD = 63;
/** The least room between two in the line, characters: they keep their distance. */
const APART = 11;
/** Each has their turn for so many s, of which this share goes by until all have moved up. */
const TURN = 3.2,
  MOVES = 0.38;
/** How long before the next count begins the last one is seen, s. */
const HOLDS = 1.6;

const SKIN: Ink = 0xe2a274,
  MASK: Ink = 0xa8dcf4,
  FRAME: Ink = 0xc8d4dc,
  STEEL: Ink = 0xa8b4c0,
  CHAIR: Ink = 0x4f9ac8,
  PLASTER: Ink = 0xfff0c0,
  MARK: Ink = 0xf0c040;
const HAIR: readonly Ink[] = [0x8a6a5a, 0x6e564c, 0xa07c58, 0x7a6a68];
/** What they wear at work: scrubs of all colors, and white coats. */
const SCRUBS: readonly Ink[] = [
  0x58b8a8, 0x6a9cf0, 0xf4f6fa, 0xe88aa8, 0x8ac86a, 0xb08ae0, 0xf4f6fa, 0x48a0c8,
];
/** `h` hair, `s` skin, `m` a mask, `c` clothes, `l` legs, `k` a chair, `p` a plaster. */
const STANDS = [
  '  %%%  ',
  ' (o.o) ',
  ' (###) ',
  ' /###\\ ',
  '/|###|\\',
  'o|###|o',
  '  | |  ',
  '  ^ ^  ',
];
const STOOD = [
  '  hhh  ',
  ' sssss ',
  ' mmmmm ',
  ' ccccc ',
  'ccccccc',
  'scccccs',
  '  l l  ',
  '  l l  ',
];
const STRIDES = [
  ['  | |  ', '  ^ ^  '],
  ['  / \\  ', ' ^   ^ '],
];
const SITS = [
  '  %%%  ',
  ' (o.o) ',
  ' (###) ',
  ' /###\\ ',
  '|o###o|',
  '|_\\_/_|',
  '||   ||',
  '||^ ^||',
];
const SAT = [
  '  hhh  ',
  ' sssss ',
  ' mmmmm ',
  ' ccccc ',
  'kscccsk',
  'kklllkk',
  'kk   kk',
  'kkl lkk',
];
const [HIGH, WIDE] = [STANDS.length, 7];

const dressOf = (stage: Stage, own: number) => {
  const pick = (list: readonly Ink[], tag: number) => list[Math.floor(stage.dice(own, tag) * list.length)]!; // prettier-ignore
  return { hair: pick(HAIR, 151), cloth: pick(SCRUBS, 152) };
};
const planOf = (
  glyphs: readonly string[],
  parts: readonly string[],
  { hair, cloth }: { hair: Ink; cloth: Ink },
): Plan => ({
  glyphs: [...glyphs],
  parts: [...parts],
  inks: { h: hair, s: SKIN, m: MASK, c: cloth, l: dimmed(cloth, 0.3), k: CHAIR, p: PLASTER },
});

/** Someone of the staff with a mask on, who stands or walks. */
function stands(stage: Stage, own: number, left: number, foot: number, walks: boolean) {
  const legs = walks ? STRIDES[stage.beat(4, stage.dice(own, 153)) & 1]! : STRIDES[0]!;
  sprite(stage, planOf([...STANDS.slice(0, HIGH - 2), ...legs], [...STOOD.slice(0, HIGH - 2), 'lllllll', 'lllllll'], dressOf(stage, own)), left, foot - HIGH + 1); // prettier-ignore
}
/** The same on a chair; `done`, with a plaster on the arm. */
function sits(stage: Stage, own: number, left: number, foot: number, done: boolean) {
  sprite(stage, planOf(SITS, SAT, dressOf(stage, own)), left, foot - HIGH + 1);
  if (done) stage.set(left + 1, foot - 3, '+', PLASTER, On.lit);
}

/**
 * The hall of a hospital seen without its front wall: its staff in masks move up in a line with
 * room between them, get their shot from a nurse, and rest on a chair. A board counts them, from one
 * day that is told of to the next: the nights between go by in the windows.
 */
export const clinic: Act<'clinic'> = (stage, act, time, seed) => {
  const { at, days, seconds } = act;
  const [x, y] = stage.spot(at);
  const cols = Math.min(BROAD, stage.cols - LEAVES);
  if (!stage.sees(x, y, cols * stage.wide)) return;
  const [left, top] = fitted(stage, x, y, cols, ROWS);
  const foot = top + ROWS - 3;

  // Which day is being counted, and how far.
  const each = seconds / days.length;
  const n = Math.min(days.length - 1, Math.floor(time / each));
  const share = clamp((time - n * each) / (each - HOLDS));
  const before = n ? days[n - 1]! : undefined;
  const { day, count } = days[n]!;
  const nights = before ? day - before.day : 0;
  const dark = nights && share < 1 ? Math.sin(Math.PI * share * nights) ** 2 : 0;
  const start = before?.count ?? 0;
  const counted = Math.round(start + (count - start) * share);

  room(stage, left, top, cols, dark, seed);
  // A day is only named once it is there.
  board(
    stage,
    left + cols / 2,
    top + 1,
    cols,
    !before || share === 1 ? `DAY ${day}` : '',
    `${counted}`,
  );

  // The line, the one chair where it is given, and the chairs to rest on, as many as there is room for.
  const seat = Math.round(cols * 0.5) - 6;
  const line = Math.floor((seat - 3) / APART);
  const rests = Math.max(1, Math.floor((cols - seat - 27) / (WIDE + 3)));
  const placeOf = (step: number) => (step === line ? seat : seat - (line - step) * APART - 1);
  const restOf = (chair: number) => seat + 27 + chair * (WIDE + 3);
  for (let step = 0; step < line; step++) mark(stage, left + placeOf(step) + 1, foot + 1);
  for (let n = 0; n < rests; n++) chair(stage, left + restOf(n), foot);
  chair(stage, left + seat, foot);
  table(stage, left + seat + 17, foot);

  const turn = Math.floor(time / TURN);
  const goes = ease(0, MOVES, time / TURN - turn);
  // With each turn everyone moves up a place, and who has rested longest leaves.
  for (let step = line + rests + 1; step >= 0; step--) {
    const who = turn - step;
    const own = seed * 512 + (who & 255);
    // The chairs are taken in turn.
    const rest = restOf(((who % rests) + rests) % rests);
    const from = step > line + 1 ? rest : placeOf(step - 1);
    const to = step <= line ? placeOf(step) : step <= line + rests ? rest : cols;
    const walks = goes < 1 && from !== to;
    const col = left + Math.round(from + (to - from) * goes);
    if (col <= left || col + WIDE >= left + cols) continue;
    if (walks || step < line) stands(stage, own, col, foot, walks);
    else sits(stage, own, col, foot, step > line);
  }
  nurse(stage, left + seat + 9, foot, goes >= 1 ? (time / TURN - turn - MOVES) / (1 - MOVES) : -1);
};

/** A nurse in a gown with a dab of cotton, who leans over to the arm when somebody sits there. */
function nurse(stage: Stage, left: number, foot: number, share: number) {
  const plan = planOf(STANDS, STOOD, { hair: 0xf4f8fc, cloth: 0xbfe4f4 });
  sprite(stage, plan, left, foot - HIGH + 1);
  const helps = share > 0.15 && share < 0.75;
  const arm = helps ? 3 : 1;
  for (let i = 0; i < arm; i++) stage.set(left - i, foot - 4, '-', 0xbfe4f4, On.lit);
  stage.set(left - arm, foot - 4, helps ? 'o' : '.', helps ? 0xffffff : SKIN, On.lit);
}

/** What is laid out: swabs and small bottles on a tray, and the cool box under the table. */
function table(stage: Stage, left: number, foot: number) {
  const plan: Plan = {
    glyphs: ['  8 8 8', '[_____]', '=======', '|[***]|', '|[___]|'],
    parts: ['  g g g', 'ttttttt', 'wwwwwww', 'wbssbbw', 'wbbbbbw'],
    inks: { g: 0x9fe0f0, t: 0xf0f4f8, w: STEEL, b: 0x5a90e0, s: 0xf4fcff },
  };
  sprite(stage, plan, left, foot - plan.glyphs.length + 1);
}

/** An empty chair. */
function chair(stage: Stage, left: number, foot: number) {
  ['|     |', '|_____|', '||   ||', '||   ||'].forEach((line, i) => [...line].forEach((glyph, k) => glyph !== ' ' && stage.set(left + k, foot - 3 + i, glyph, dimmed(CHAIR, 0.25), On.lit))); // prettier-ignore
}

/** Where to stand in the line. */
function mark(stage: Stage, left: number, row: number) {
  [...'(_x_)'].forEach((glyph, i) => stage.set(left + i, row, glyph, MARK, On.lit));
}

/** The board that counts: the day, and how many so far. */
function board(
  stage: Stage,
  middle: number,
  top: number,
  most: number,
  day: string,
  count: string,
) {
  const text = day ? `${day} ${count}` : count;
  const broad = Math.min(BOARD, most);
  // On a phone the words stand closer.
  const letters = lowLetters(text).map((rows, n) => broad < BOARD && text[n] === ' ' ? rows.map(() => '.') : rows); // prettier-ignore
  const wide = letters.reduce((sum, rows) => sum + rows[0]!.length + 1, -1);
  const left = Math.round(middle - broad / 2);
  for (let row = 0; row < 7; row++)
    for (let col = 0; col < broad; col++) {
      const side = col === 0 || col === broad - 1;
      const level = row === 0 || row === 6;
      if (side || level)
        stage.set(left + col, top + row, side && level ? '+' : side ? '|' : '-', FRAME, On.lit); // prettier-ignore
      else stage.clear(left + col, top + row);
    }
  // The number keeps to the right, where the last one was.
  let at = left + broad - 2 - wide;
  letters.forEach((rows, n) => {
    const ink = n < day.length ? 0xe8f0f4 : 0xffd860;
    rows.forEach((line, row) => [...line].forEach((glyph, k) => glyph === '#' && stage.set(at + k, top + 1 + row, '#', ink, On.lit))); // prettier-ignore
    at += rows[0]!.length + 1;
  });
}

/** Its walls, its floor, and the windows with the sky of day or night. */
function room(stage: Stage, left: number, top: number, cols: number, dark: number, seed: number) {
  const night = dimmed(0xffffff, 0.35 * dark);
  const tone = (ink: Ink) => mix(ink, 0x0c1424, 1 - (night & 255) / 255);
  for (let row = 0; row < ROWS; row++)
    for (let col = 0; col < cols; col++) {
      const floor = row >= ROWS - 2;
      const side = col === 0 || col === cols - 1;
      // It is open on both sides, where they come in and go.
      const door = side && row > ROWS - 13 && !floor;
      if (row === 0 || row === ROWS - 1) stage.set(left + col, top + row, '=', tone(FRAME), On.lit);
      else if (side && !door) stage.set(left + col, top + row, '|', tone(FRAME), On.lit);
      else if (floor)
        stage.set(left + col, top + row, (col + row) % 6 ? '_' : '/', tone(0x6a7884), On.lit); // prettier-ignore
      else if (row === ROWS - 3 - HIGH && !door)
        stage.set(left + col, top + row, '-', tone(0x3c5058), On.lit); // prettier-ignore
      else stage.clear(left + col, top + row);
    }
  // Beside the board, if there is any room left.
  const wide = Math.floor((cols - BOARD - 2) / 2) - 3;
  if (wide < 9) return;
  const sky = mix(0x7cc4f4, 0x1c2a5c, dark);
  for (const at of [left + 2, left + cols - 2 - wide])
    for (let row = 0; row < 7; row++)
      for (let col = 0; col < wide; col++) {
        const own = seed * 512 + row * 32 + col;
        const frame = row === 0 || row === 6 || col === 0 || col === wide - 1 || col === wide >> 1;
        const star = dark > 0.5 && stage.dice(own, 154) < 0.12;
        const glyph = frame ? (row === 0 || row === 6 ? '-' : '|') : star ? '.' : dark > 0.5 ? ' ' : stage.dice(own, 155) < 0.4 ? '~' : ' '; // prettier-ignore
        stage.set(at + col, top + 1 + row, glyph, frame ? tone(FRAME) : star ? 0xf4f0d0 : sky, On.lit); // prettier-ignore
      }
}

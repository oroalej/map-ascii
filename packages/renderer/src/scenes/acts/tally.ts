import type { Act } from '../act';
import { fitted } from '../fit';
import { folk } from '../folk';
import { lowLetters } from '../font';
import { sprite } from '../sprite';
import { clamp, dimmed, ease, mix, On, type Ink, type Plan, type Stage } from '../stage';

/** The longest bar and its letters, rows of each result with the one below, and a bar's rows. */
const BROAD = 62,
  EACH = 8,
  THICK = 2;
/** `e` its edges, `p` its sides, `l` letters on it, `i` what is seen inside, `s` the slot. */
const BOX: Plan = {
  glyphs: [
    '  _______________________  ',
    ' /     [=============]   /|',
    '/_______________________/ |',
    '|                       | |',
    '|                       | |',
    '|                       | |',
    '|                       | /',
    '|_______________________|/ ',
  ],
  parts: [
    '  eeeeeeeeeeeeeeeeeeeeeee  ',
    ' e_____sssssssssssssss___ee',
    'eeeeeeeeeeeeeeeeeeeeeeeee_e',
    'e_______________________e_e',
    'e_______________________e_e',
    'e_______________________e_e',
    'e_______________________e_e',
    'eeeeeeeeeeeeeeeeeeeeeeeeee ',
  ],
  inks: { e: 0xd8e4ec, s: 0xffe9a0 },
};
const [BOX_COLS, BOX_ROWS] = [BOX.glyphs[0]!.length, BOX.glyphs.length];
/** Rows of it that fill with ballots, and the first of them. */
const DEEP = 4,
  INSIDE = 3;
/** How fast voters walk, characters a second, and how far apart they come. */
const PACE = 8,
  APART = 7.5;
/** How long a ballot is in the air, s, and how high it goes, rows. */
const FLIES = 0.8,
  ARCS = 2.4;
/** How many stay to see the count on each side of the box, and how far apart. */
const STAY = 3,
  ROOM = 5;
/** Every so many s light runs along the bars. */
const GLINTS = 4.5;

const PAPER: Ink = 0xf6f2e4,
  LINES: Ink = 0xa8a898,
  WOOD: Ink = 0xb88850;
/** One color for each result, neither of them anybody's. */
const TONES: readonly Ink[] = [0xf2d890, 0xa8cce8, 0xc8e0a8];

/**
 * A vote: people put their ballots into a glass box, one after another. At `opens` it is opened, and
 * the ballots fly out into a bar for each result, as long as its share of them. The numbers beside
 * them count along until the last one is in after `seconds`.
 */
export const tally: Act<'tally'> = (stage, act, time, seed) => {
  const { at, results, opens, seconds } = act;
  const [x, y] = stage.spot(at);
  if (!stage.sees(x, y, BROAD * stage.wide)) return;
  const rows = results.length * EACH + 1 + BOX_ROWS + 1;
  const [left, top] = fitted(stage, x, y, BROAD, rows);
  const foot = top + rows - 2;
  const box = left + Math.round((BROAD - BOX_COLS) / 2);
  const lid = foot - BOX_ROWS + 2;
  const counts = seconds - opens;
  const counted = ease(0, 1, (time - opens) / counts);

  board(stage, left, top - 1, results.length * EACH + 1);
  floor(stage, left, foot);
  voters(stage, left, foot, box, lid, time, opens, seed);
  if (time > opens) watchers(stage, left, foot, box, time - opens, seed);
  drawBox(stage, box, foot - BOX_ROWS + 1, clamp(time / opens) * (1 - counted), time > opens, seed);
  const most = Math.max(...results.map(({ count }) => count));
  const bars = results.map(({ name, count }, n) => {
    const row = top + n * EACH;
    const long = Math.round((BROAD * count) / most);
    /** When the piece in a column is there. */
    const lands = (col: number) => FLIES + ((counts - FLIES) * (col + 1)) / long;
    bar(stage, left, row, long, lands, time - opens, counts, TONES[n % TONES.length]!);
    words(stage, left, row + THICK, name, Math.round(count * counted), TONES[n % TONES.length]!);
    return { row, long, lands };
  });
  // Over all of it, those on their way there.
  for (const { row, long, lands } of bars)
    for (let col = 0; col < long; col++) {
      const share = (time - opens - lands(col)) / FLIES + 1;
      if (share <= 0 || share >= 1) continue;
      const out = box + BOX_COLS / 2;
      ballot(stage, Math.round(out + (left + col - out) * share), Math.round(lid + (row - lid) * share - Math.sin(share * Math.PI) * ARCS)); // prettier-ignore
    }
};

/** They come from the left, put in their ballot, and go on behind the box to the right. */
function voters(
  stage: Stage,
  left: number,
  foot: number,
  box: number,
  lid: number,
  time: number,
  opens: number,
  seed: number,
) {
  const every = APART / PACE;
  const puts = box - 2 - left;
  for (let n = Math.floor(time / every) + 1; n >= time / every - BROAD / APART - 1; n--) {
    const gone = (time - n * every) * PACE;
    // The last ones are through when it is opened.
    if (gone < 0 || gone > BROAD || n * every + (puts + 5) / PACE > opens) continue;
    const own = seed * 512 + (n & 255);
    const col = left + Math.round(gone);
    const shade = stage.dice(own, 161) < 0.4 && gone < puts;
    folk(stage, own, col, foot, { does: 'walks', step: stage.beat(5, stage.dice(own, 162)), has: shade ? 'umbrella' : undefined }); // prettier-ignore
    const air = (gone - puts) / PACE / 0.55;
    if (air < -0.9) ballot(stage, col + 2, foot - 1);
    else if (air < 1) {
      const share = Math.max(0, air);
      ballot(stage, Math.round(left + puts + 2 + share * (BOX_COLS / 2 - 1)), Math.round(foot - 1 + (lid - foot) * share - Math.sin(share * Math.PI) * 3)); // prettier-ignore
    }
  }
}

/** Some come back to see it, and stand at both sides. */
function watchers(
  stage: Stage,
  left: number,
  foot: number,
  box: number,
  since: number,
  seed: number,
) {
  for (const side of [-1, 1])
    for (let n = 0; n < STAY; n++) {
      const own = seed * 512 + 300 + n * 2 + (side > 0 ? 1 : 0);
      const place = side < 0 ? box - 3 - n * ROOM : box + BOX_COLS + 2 + n * ROOM;
      const from = side < 0 ? left - 6 : left + BROAD + 6;
      const goes = clamp((since * PACE - n * 3) / Math.abs(place - from));
      if (goes <= 0) continue;
      const col = Math.round(from + (place - from) * goes);
      folk(stage, own, col, foot, { does: goes < 1 ? 'walks' : 'stands', step: stage.beat(5, stage.dice(own, 163)) }); // prettier-ignore
    }
}

const ballot = (stage: Stage, col: number, row: number) =>
  [...'[=]'].forEach((glyph, i) => stage.set(col - 1 + i, row, glyph, i === 1 ? LINES : PAPER, On.lit)); // prettier-ignore

/** The box, and how full it is: 0-1. Its lid is off once it is open. */
function drawBox(
  stage: Stage,
  left: number,
  top: number,
  full: number,
  open: boolean,
  seed: number,
) {
  sprite(stage, BOX, left, top);
  if (open) {
    for (let i = 0; i < BOX_COLS - 6; i++) stage.set(left + 3 + i, top + 1, '.', 0x50606c, On.lit);
    for (let i = 0; i < 6; i++) stage.set(left + BOX_COLS + (i >> 1), top + i, '\\', 0xd8e4ec, On.lit); // prettier-ignore
  }
  for (let up = 0; up < DEEP; up++)
    for (let i = 0; i < BOX_COLS - 4; i++) {
      const own = seed * 256 + up * 32 + i;
      // They lie as they fell, higher in the middle.
      const heap = full * (DEEP + 0.6) - 0.5 * Math.abs(i / (BOX_COLS - 5) - 0.5) - stage.dice(own, 164) * 0.5; // prettier-ignore
      if (up >= heap) continue;
      const glyph = '=[]/=\\=_'[Math.floor(stage.dice(own, 165) * 8)]!;
      stage.set(left + 1 + i, top + INSIDE + DEEP - 1 - up, glyph, mix(PAPER, 0x787c80, 0.75 * stage.dice(own, 166)), On.lit); // prettier-ignore
    }
}

/** The bar of one result, as far as it has come. */
function bar(
  stage: Stage,
  left: number,
  top: number,
  long: number,
  lands: (col: number) => number,
  since: number,
  counts: number,
  ink: Ink,
) {
  const glint = ((since % GLINTS) / GLINTS) * BROAD * 2.5;
  for (let col = 0; col < long && since >= lands(col); col++) {
    const shine = since > counts && Math.abs(col - glint) < 2 ? 0.6 : 0;
    for (let row = 0; row < THICK; row++)
      stage.set(left + col, top + row, row ? '=' : '#', mix(dimmed(ink, row * 0.18), 0xffffff, shine), On.lit); // prettier-ignore
  }
}

/** What it is at the left, and how many so far at the right. */
function words(stage: Stage, left: number, top: number, name: string, count: number, tone: Ink) {
  const write = (text: string, end: boolean, ink: Ink) => {
    const letters = lowLetters(text);
    let at = end ? left + BROAD - letters.reduce((sum, rows) => sum + rows[0]!.length + 1, -1) : left; // prettier-ignore
    for (const rows of letters) {
      rows.forEach((line, row) => [...line].forEach((glyph, k) => glyph === '#' && stage.set(at + k, top + row, '#', ink, On.lit))); // prettier-ignore
      at += rows[0]!.length + 1;
    }
  };
  write(name, false, tone);
  write(count.toLocaleString('en'), true, 0xf4f8fc);
}

/** The blackboard it is written on, in a wooden frame. */
function board(stage: Stage, left: number, top: number, rows: number) {
  for (let row = 0; row <= rows; row++)
    for (let col = -2; col < BROAD + 2; col++) {
      const side = col === -2 || col === BROAD + 1;
      const level = row === 0 || row === rows;
      if (side || level) stage.set(left + col, top + row, level ? '=' : '|', WOOD, On.lit);
      // Chalk that was wiped off.
      else if (stage.dice(row * 128 + col, 167) < 0.05)
        stage.set(left + col, top + row, '.', 0x3c5048, On.lit); // prettier-ignore
      else stage.clear(left + col, top + row);
    }
}

/** What the box and everybody stand on. */
function floor(stage: Stage, left: number, foot: number) {
  for (let col = -2; col < BROAD + 2; col++) {
    for (let up = 0; up < 5; up++) stage.clear(left + col, foot - up);
    stage.set(left + col, foot + 1, col % 7 ? '=' : '+', 0x8a7c68, On.lit);
  }
}

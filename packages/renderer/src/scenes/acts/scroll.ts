import type { Act } from '../act';
import { fitted } from '../fit';
import { drawQuill } from '../quill';
import { sprite } from '../sprite';
import { clamp, ease, mix, On, type Ink, type Plan, type Stage } from '../stage';

/** How wide the sheet is in characters, and rows between two lines of writing. */
const WIDE = 38;
const LEADING = 2;
/** Rows above and below the writing, with the curls. */
const ABOVE = 4;
const BELOW = 4;
/** Room for a seal below the writing. */
const SEALED = 5;
/** Seconds the sheet takes to unroll, and the pen for all its lines, at most. */
const UNROLLS = 0.9;
const WRITES = 8;
const LINE = 1.5;
/** Seconds the seal takes to come down, and until it is let go. */
const PRESSES = 0.7;

const PAPER: Ink = 0xe6cf9c;
const PALE: Ink = 0xfff1c9;
const SHADED: Ink = 0x8c6a3a;
const GRAINY: Ink = 0x57462a;
const INK: Ink = 0xf0e2bd;
const WET: Ink = 0x8fc4ff;

/** The strokes of a hand that nobody can read: low ones, and now and then one that reaches up. */
const LOW = 'uwnmvuwn~mu';
const TALL = 'lfhjl';

/** What stands in each column of a line: words of a few strokes, with gaps between them. */
function writing(stage: Stage, line: number, long: number, seed: number) {
  let text = '';
  for (let word = 0; text.length < long; word++) {
    const own = seed * 256 + line * 24 + word;
    const letters = 3 + Math.floor(stage.dice(own, 1) * 6);
    for (let i = 0; i < letters; i++) {
      const dice = stage.dice(own * 16 + i, 2);
      const from = dice > 0.82 ? TALL : LOW;
      text += from[Math.floor(stage.dice(own * 16 + i, 3) * from.length)]!;
    }
    text += ' ';
  }
  return text.slice(0, long);
}

const SEAL: Plan = {
  glyphs: [
    '   ,@#####@,   ',
    ' ,@###%%%###@, ',
    '@###%#####%###@',
    '@##%##@@@##%##@',
    '@##%##@@@##%##@',
    '@###%#####%###@',
    " '@###%%%###@' ",
    "   '@#####@'   ",
  ],
  parts: [
    '  _hhhhrrrr_   ',
    '_hhhrddddrrrs_ ',
    'hhrrdrrrrrdrrss',
    'hrrdrrhhhrrdrss',
    'hrrdrrhhrrrdrss',
    'hrrrdrrrrrdrsss',
    '_hrrrddddrsss_ ',
    '  _rrrrssss_   ',
  ],
  inks: { h: 0xff8a66, r: 0xe8341f, s: 0xa81c14, d: 0x6e0c0c },
};

export const scroll: Act<'scroll'> = (
  stage,
  { at, lines, seal, from = 0, to = Infinity },
  time,
  seed,
) => {
  const [x, y] = stage.spot(at);
  const high = ABOVE + lines * LEADING + (seal ? SEALED : 0) + BELOW;
  if (!stage.sees(x, y, WIDE * stage.wide)) return;
  const [left, top] = fitted(stage, x, y, WIDE, high);
  const right = left + WIDE - 1;
  // It unrolls from the top: the lower curl comes down. When its time is up it rolls up again.
  const open = Math.min(
    stage.still ? 1 : ease(0, UNROLLS, time),
    ease(0, UNROLLS, to - from - time),
  );
  const foot = top + 3 + Math.round((high - 4) * open);
  stage.glow(x, y, WIDE * 0.85 * stage.wide, PAPER, 0.16);

  /** A curl of the sheet: a roll of paper that is lit along its upper side. */
  const curl = (row: number) => {
    for (let col = left - 2; col <= right + 2; col++) {
      const end = col < left || col > right;
      const near = Math.min(col - left, right - col);
      const grain = stage.dice(col - left + 2, 12);
      if (!end) stage.set(col, row, grain > 0.6 ? '%' : '#', mix(PALE, PAPER, grain), On.lit);
      else stage.set(col, row, '#', SHADED, On.lit);
      if (Math.abs(col - (left + right) / 2) < WIDE / 2 + 1.6)
        stage.set(col, row + 1, near < 0 ? '@' : grain > 0.5 ? '#' : '%', mix(PAPER, SHADED, 0.35 + 0.4 * grain), On.lit); // prettier-ignore
    }
  };
  for (let row = top + 2; row < foot; row++) {
    for (let col = left; col <= right; col++) {
      const edge = Math.min(col - left, right - col);
      const grain = stage.dice((row - top) * WIDE + col - left, 11);
      if (edge < 2) {
        // Its edges are worn: a tooth missing here and there.
        if (edge === 0 && grain > 0.82) stage.clear(col, row, On.lit);
        else stage.set(col, row, grain > 0.7 ? '%' : '#', mix(PAPER, SHADED, (col < left + 2 ? 0 : 0.35) + 0.25 * grain), On.lit); // prettier-ignore
      } else if (edge === 2 && grain > 0.4) stage.set(col, row, ':', SHADED, On.lit);
      else if (grain > 0.88) stage.set(col, row, '.', GRAINY, On.lit);
      else stage.clear(col, row, On.lit);
    }
    stage.clear(right + 1, row, On.lit);
  }
  curl(top);
  curl(foot);

  // The pen goes along line by line, and lifts between two words.
  const each = Math.min(LINE, WRITES / lines);
  const long = WIDE - 10;
  const written = (time - UNROLLS) / each;
  let pen: (() => void) | undefined;
  for (let line = 0; line < lines; line++) {
    const row = top + ABOVE + line * LEADING;
    if (row >= foot) break;
    const share = clamp((written - line) / 0.92);
    if (written < line) break;
    const text = writing(stage, line, line === lines - 1 ? Math.round(long * 0.6) : long, seed);
    const done = Math.floor(text.length * share);
    for (let i = 0; i < done; i++) {
      if (text[i] === ' ') continue;
      const wet = share < 1 ? clamp((i - done + 7) / 7) : 0;
      stage.set(left + 5 + i, row, text[i]!, mix(INK, WET, wet), On.lit);
    }
    if (written < line + 1) {
      const lift = text[done] === ' ' || share >= 1 ? 1 : 0;
      const wag = stage.beat(9) & 1;
      pen = () => drawQuill(stage, left + 5 + done, row - (lift ? 0 : wag), lift);
    }
  }
  const sealAt = UNROLLS + lines * each + 0.3;
  if (seal && time > sealAt && open === 1) {
    const since = time - sealAt;
    const press = clamp(since / PRESSES);
    const [col, row] = [right - 19, foot - SEAL.glyphs.length + 1];
    // It comes down out of the air, and lies there glowing for a while.
    sprite(stage, SEAL, col, Math.round(row - (1 - press) ** 2 * 9));
    const warmth = clamp(1 - (since - PRESSES) / 2);
    if (press === 1 && warmth > 0)
      stage.glow((col + 7) * stage.wide, (row + 4) * stage.tall, 14 * stage.wide, 0xff5a3c, 0.6 * warmth); // prettier-ignore
  }
  pen?.();
};

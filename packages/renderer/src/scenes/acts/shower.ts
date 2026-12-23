/**
 * Small things that come down over a place, seen from above: each drifts across with the wind and
 * gets smaller and dimmer as it sinks, until it lies there, or it is gone.
 */
import type { SceneActOf } from '@atlas/shared';
import type { Act } from '../act';
import { PETALS } from '../blossoms';
import { sprite } from '../sprite';
import { clamp, dimmed, mix, On, type Ink, type Plan, type Stage } from '../stage';

type Kind = SceneActOf<'shower'>['of'];
type Way = {
  /** One of them for how many characters of the ground, and at most how many. */
  each: number;
  most: number;
  /** Seconds in the air, and seconds it lies there. */
  falls: number;
  lies: number;
  /** Columns it goes with the wind on its way, and how far it sways. */
  drifts: number;
  sways: number;
  /** What it looks like as it turns over: near, further down, and on the ground. */
  turns: readonly [string, string, string];
  inks: readonly Ink[];
};

const WAYS: Readonly<Record<Exclude<Kind, 'caps'>, Way>> = {
  confetti: {
    each: 11,
    most: 480,
    falls: 4.4,
    lies: 1.2,
    drifts: 7,
    sways: 2.4,
    turns: ['#%@/#\\', '*%+x', '.'],
    inks: [0xff5470, 0xffd23f, 0x3ddc97, 0x4cc9f0, 0xb388ff, 0xff9f43, 0xffffff],
  },
  petals: {
    each: 22,
    most: 260,
    falls: 7,
    lies: 5,
    drifts: 15,
    sways: 3,
    turns: ['@o*%', '*o"', '*'],
    inks: PETALS,
  },
  papers: {
    each: 90,
    most: 70,
    falls: 6,
    lies: 0,
    drifts: 40,
    sways: 6,
    turns: ['', '#=/', '-'],
    inks: [0xf4eedd, 0xe4d9bd, 0xffffff],
  },
  ash: {
    each: 30,
    most: 220,
    falls: 9,
    lies: 3,
    drifts: 8,
    sways: 2,
    turns: ['%*#', "*+'", '.'],
    inks: [0x9a9a9e, 0x77777c, 0xb9b5ae],
  },
  leaves: {
    each: 40,
    most: 180,
    falls: 2.6,
    lies: 0,
    drifts: 46,
    sways: 3,
    turns: ['%&@', '*%~', "'"],
    inks: [0x6fb04a, 0x4f8f3c, 0xa8803c, 0x8a5a2c, 0x93b84f],
  },
};
/** The way the wind blows when nothing is said, degrees from north. */
const TOWARD = 105;
const EMBER: Ink = 0xff7a2a;

/** A sheet of paper as it whirls: flat, on its edge, and on its corner. */
const SHEET: readonly Pick<Plan, 'glyphs' | 'parts'>[] = [
  { glyphs: ['####', '#==#', '####'], parts: ['pppp', 'pllp', 'pppp'] },
  { glyphs: [' /#', '/#/', '#/ '], parts: [' pp', 'plp', 'pp '] },
  { glyphs: ['=##='], parts: ['pppp'] },
  { glyphs: ['#\\ ', '\\#\\', ' \\#'], parts: ['pp ', 'plp', ' pp'] },
];

/** How bright a fire burns behind a character: the light on it is much redder than it is blue. */
function burns(stage: Stage, col: number, row: number) {
  if (col < 0 || row < 0 || col >= stage.cols || row >= stage.rows) return 0;
  const i = (row * stage.cols + col) * 4;
  return clamp((stage.light[i]! - stage.light[i + 2]! * 2 - 40) / 120);
}

/**
 * A graduate's square cap as it turns over in the air: the right way up, from above, on its head,
 * and on its edge. `b` is the board, in the light and out of it, `c` what sits on the head, and `t`
 * the tassel.
 */
const CAP: readonly Pick<Plan, 'glyphs' | 'parts'>[] = [
  {
    glyphs: ['    ,##,    ', ' ,###**###, ', " '########'*", '   %####% * ', '    "##"    '],
    parts: ['   _BBBB_   ', '_BBBBttbbbb_', '_BBBBbbbbbbt', ' __ccccdd_t_', '  __cddd__  '],
  },
  {
    glyphs: ['    /##\\    ', '  /##@@##\\  ', '  \\##*###/  ', '    \\#*/    ', '      *     '],
    parts: ['  __BBBb__  ', ' _BBBttbbb_ ', ' _BBbtbbbb_ ', '  __bbtb__  ', '    __t__   '],
  },
  {
    glyphs: ['    ,##,    ', '   %####%   ', ' ,########, ', " '########'*", '    "##"  * '],
    parts: ['   _cccc_   ', '  _ccccdd_  ', '_BBBBbbbbbb_', '_Bbbbbbbbbbt', '  _bbbbbb_t_'],
  },
  {
    glyphs: ['            ', '  *  ,##,   ', '  *########=', '   %%####   ', '            '],
    parts: ['            ', ' _t__BBBB__ ', '__tBBBBBbbbb', '  _ccccdd_  ', '            '],
  },
];
const CAP_INKS = { B: 0xd4e2ff, b: 0x7f9ff0, c: 0x4a66c0, d: 0x334a96, t: 0xffd04a };
/** One that is still low, or down again. */
const LOW_CAP: Plan = { glyphs: ['<##>', " '*'"], parts: ['BBbb', ' ctd'], inks: CAP_INKS };

/** Seconds from one throw of the caps to the next, and in the air. */
const THROW = 5.4;
const FLIES = 3.4;
/** How many characters of the ground one of them takes, and how many there are at most. */
const CAP_ROOM = 170;
const CAPS = 22;

function caps(stage: Stage, x: number, y: number, radius: number, time: number, seed: number) {
  const { wide, tall } = stage;
  const count = Math.min(CAPS, Math.ceil((Math.PI * radius ** 2) / (wide * tall) / CAP_ROOM));
  const round = Math.floor(time / THROW);
  for (let n = 0; n < count; n++) {
    const own = seed * 512 + n;
    const since = time - round * THROW - 0.8 * stage.dice(own, 1);
    const share = since / (FLIES * (0.85 + 0.3 * stage.dice(own, 2)));
    // On the ground they are out of sight: whoever threw one has it on again.
    if (share < 0 || share > 1) continue;
    const up = Math.sin(Math.PI * share);
    // They spread as they fly, by the golden angle so that they keep apart.
    const turn = n * 2.399963 + round;
    const out = Math.sqrt((n + 0.5) / count) * radius * (0.45 + 0.55 * share);
    const col = Math.round((x + Math.cos(turn) * out) / wide),
      row = Math.round((y + Math.sin(turn) * out) / tall - up * 6);
    if (up < 0.35) sprite(stage, LOW_CAP, col - 2, row);
    else {
      const side = (stage.beat(3.4, stage.dice(own, 4)) + n) % CAP.length;
      sprite(stage, { ...CAP[side]!, inks: CAP_INKS }, col - 6, row - 2);
    }
  }
}

export const shower: Act<'shower'> = (stage, { at, radius, of, toward = TOWARD }, time, seed) => {
  const [x, y] = stage.spot(at);
  const { wide, tall } = stage;
  if (!stage.sees(x, y, radius + 50 * wide)) return;
  if (of === 'caps') {
    caps(stage, x, y, radius, time, seed);
    return;
  }
  const { each, most, falls, lies, drifts, sways, turns, inks } = WAYS[of];
  const count = Math.min(most, Math.ceil((Math.PI * radius ** 2) / (wide * tall) / each));
  const wind = ((toward - 90) * Math.PI) / 180;
  for (let n = 0; n < count; n++) {
    const own = seed * 1024 + n;
    const whole = falls * (0.8 + 0.4 * stage.dice(own, 1)) + lies;
    // Most of them are in the air soon after the beginning, and then there are always some.
    const clock = time - whole * 0.8 * stage.dice(own, 2) ** 1.6;
    if (clock < 0) continue;
    const turn = Math.floor(clock / whole);
    const since = clock - turn * whole;
    const pick = own + turn * 131;
    const share = clamp(since / (whole - lies));
    const angle = stage.dice(pick, 3) * 2 * Math.PI;
    const out = Math.sqrt(stage.dice(pick, 4)) * radius;
    const gone = (share - 0.6) * drifts;
    const sway = Math.sin(share * 11 + own) * sways * (1 - share);
    const col = Math.round((x + Math.cos(angle) * out) / wide + Math.cos(wind) * gone - Math.sin(wind) * sway); // prettier-ignore
    const row = Math.round((y + Math.sin(angle) * out) / tall + ((Math.sin(wind) * gone + Math.cos(wind) * sway) * wide) / tall); // prettier-ignore
    if (col < -4 || row < -4 || col > stage.cols + 4 || row > stage.rows + 4) continue;
    const ink = inks[Math.floor(stage.dice(pick, 5) * inks.length)]!;
    const heat = of === 'papers' || of === 'ash' ? burns(stage, col, row) : 0;
    if (of === 'papers') {
      // They whirl up and away: larger, then lost in the distance.
      const near = Math.sin(Math.PI * share);
      const color = mix(dimmed(ink, 0.6 * (1 - near)), EMBER, heat * 0.6);
      if (near > 0.45) {
        const sheet = SHEET[(stage.beat(5, stage.dice(own, 6)) + n) % SHEET.length]!;
        const inksOf = { p: color, l: dimmed(color, heat > 0.2 ? 0.8 : 0.45) };
        sprite(stage, { ...sheet, inks: inksOf }, col - 1, row - 1, 0);
      } else if (near > 0.1) stage.set(col, row, near > 0.25 ? '#' : '*', color);
      continue;
    }
    const lying = since > whole - lies;
    const step = share < 0.45 ? turns[0] : lying ? turns[2] : turns[1];
    const glyph = step[(stage.beat(6, stage.dice(own, 6)) + n) % step.length]!;
    // Bright up here, dim down there; what lies there fades.
    const fades = lying ? 0.45 + 0.5 * clamp((since - whole + lies) / lies) : 0.36 * share;
    const color = mix(dimmed(ink, fades), EMBER, heat * 0.7);
    const on = of === 'confetti' ? On.lit : 0;
    // Strips of paper near to us show their broad side as they tumble.
    if (of === 'confetti' && share < 0.5) {
      for (let side = -1; side <= 2; side++) stage.clear(col + side, row, on);
      if (glyph === '#') stage.set(col + 1, row, glyph, color, on);
    }
    stage.set(col, row, glyph, color, on);
  }
};

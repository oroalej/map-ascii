/**
 * What people carry between them, drawn much larger than life because everyone is there for it: the
 * crowned statue on its andas, seen from the front so that it can be recognised, and a coffin under
 * its flag, seen from above.
 */
import { person } from './people';
import { sprite } from './sprite';
import { clamp, ease, mix, On, type Ink, type Plan, type Stage } from './stage';

/** Rows of characters, and beside each what its characters are (`INKS`). */
type Picture = readonly (readonly [string, string])[];
/** By how many meters a character covers at most. */
const STATUES: readonly (readonly [number, Picture])[] = [
  [
    2.6,
    [
      ['      \\  |  /      ', '      r  r  r      '],
      ["   '   .WMW.   '   ", '   r   ccccc   r   '],
      ['  --  (%"""%)  --  ', '  rr  hhssshh  rr  '],
      ['   .  %{@@@}%  .   ', '   r  hsfffsh  r   '],
      ['      %#\\@/#%      ', '      hmefemh      '],
      ['     /##%=%o#\\     ', '     mmmeiefmm     '],
      ['    /###%=%###\\    ', '    mmmmeiemmmm    '],
      ['   /###%===%###\\   ', '   mmmmeiiiemmmm   '],
      ['  /####%===%####\\  ', '  mmmmmeiiiemmmmm  '],
      [' {&*%&*%&*%&*%&*%} ', ' bgwpgwpgwpgwpgwpb '],
      ['[=#=#=#=#=#=#=#=#=]', 'bababababababababab'],
      [' |%"%"%"%"%"%"%"%| ', ' bdadadadadadadadb '],
    ],
  ],
  [
    3.6,
    [
      ['    \\  |  /    ', '    r  r  r    '],
      ["  '  .WMW.  '  ", '  r  ccccc  r  '],
      [' -- (%@@@%) -- ', ' rr hhfffhh rr '],
      ['    /#\\@/#\\    ', '    mmefemm    '],
      ['   /##%=%o#\\   ', '   mmmeiefmm   '],
      ['  /###%=%###\\  ', '  mmmmeiemmmm  '],
      [' {&*%&*%*&%*&} ', ' bgwpgwpwgpwgb '],
      ['[=#=#=#=#=#=#=]', 'bababababababab'],
    ],
  ],
  [
    6,
    [
      ['  \\ | /  ', '  r r r  '],
      [' -(WMW)- ', ' rhccchr '],
      ['  (@@@)  ', '  hfffh  '],
      ['  /%=%\\  ', '  meiem  '],
      [' /#%=%#\\ ', ' mmeiemm '],
      ['{&*%*%*&}', 'bgwpwpwgb'],
    ],
  ],
  [
    Infinity,
    [
      ['\\|/', 'rrr'],
      ['(@)', 'hfh'],
      ['/#\\', 'mem'],
    ],
  ],
];
const INKS: Readonly<Record<string, Ink>> = {
  // Its crown, the ring of light round its head and the rays; its veil and its face.
  c: 0xfff0a0,
  h: 0xffd24a,
  r: 0xe8b040,
  s: 0xfff6e0,
  f: 0xf0b898,
  // Its mantle, the hem of that, and the gown inside.
  m: 0xe8a838,
  e: 0xfff0b8,
  i: 0xf4e6d0,
  // White and pink flowers and their leaves, and the gilded platform with its cloth.
  w: 0xffffff,
  p: 0xff8fb4,
  g: 0x6fc07a,
  b: 0xe0a030,
  a: 0xffe08a,
  d: 0xc05040,
  // The hair and beard of a painted face.
  k: 0xb07848,
};
const statueOf = (stage: Stage) => STATUES.find(([most]) => stage.wide <= most)![1];

/** How large the statue is with what it stands on, m across the screen and down. */
export function statueSize(stage: Stage): readonly [number, number] {
  const picture = statueOf(stage);
  return [picture[0]![0].length * stage.wide, picture.length * stage.tall];
}

/**
 * The statue with its middle at a place; it wears no crown while `bare`. What stands behind it is
 * kept clear of its outline.
 */
export function statue(stage: Stage, x: number, y: number, { bare = false, shine = 1 } = {}) {
  const [wide, tall] = statueSize(stage);
  if (!stage.sees(x, y, wide)) return;
  stage.glow(x, y - tall * 0.2, wide * 1.3, 0xffc860, (0.16 + 0.34 * stage.night) * shine);
  const picture = statueOf(stage);
  const rows = picture.length,
    cols = picture[0]![0].length;
  const left = Math.round(x / stage.wide - cols / 2),
    top = Math.round(y / stage.tall - rows / 2);
  const at = (col: number, row: number) => picture[row]?.[1][col] ?? ' ';
  const solid = (part: string) => part !== ' ' && part !== 'r' && !(bare && part === 'c');
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const part = at(col, row);
      const own = stage.dice(row * 64 + col, 5);
      if (part === ' ' || (bare && (part === 'c' || part === 'r'))) {
        if (solid(at(col - 1, row)) || solid(at(col + 1, row)) || solid(at(col, row - 1)))
          stage.clear(left + col, top + row);
        continue;
      }
      let ink = INKS[part]!;
      // The gold glints, a thread of it at a time, and the rays come and go.
      if (part === 'e' || part === 'h' || part === 'c' || part === 'a')
        ink = mix(ink, 0xffffff, stage.dice(stage.beat(1.6, own), 6 + row) < 0.2 ? 0.8 : 0);
      if (part === 'r') ink = mix(ink, 0, 0.35 + 0.35 * Math.sin(stage.time * 2 + own * 6));
      stage.set(left + col, top + row, picture[row]![0][col]!, ink, On.lit);
    }
}

/** White cloth and stone steps under the statue, and tall candles to both sides. */
function altar(stage: Stage, x: number, top: number, broad: number) {
  const { wide, tall } = stage;
  const half = Math.round(broad / wide / 2);
  const [col, row] = [Math.floor(x / wide), Math.round(top / tall)];
  ['#', '='].forEach((glyph, step) => {
    const out = half + 2 + step * 2;
    for (let i = -out; i <= out; i++) {
      const edge = i === -out ? '/' : i === out ? '\\' : glyph;
      stage.set(col + i, row + step, edge, step ? 0xb8b0a4 : i % 4 ? 0xf4efe2 : 0xffd878);
    }
  });
  for (const side of [-1, 1])
    for (const out of [half + 2, half + 4]) {
      const at = col + side * out;
      for (let up = 1; up <= 3; up++) stage.set(at, row - up, '|', 0xf4efe2);
      const lick = stage.beat(5, stage.dice(at & 63, 3)) & 1;
      stage.set(at, row - 4, lick ? '*' : '^', lick ? 0xffd070 : 0xffb040, On.lit);
    }
}

/** A framed picture of a bearded face among flowers, on the same platform; smaller from afar. */
const PICTURES: readonly (readonly [number, Picture])[] = [
  [
    2.6,
    [
      ['#=============#', 'bababababababab'],
      ['#   ,#####,   #', 'b___kkkkkkk___b'],
      ['#  ,##~~~##,  #', 'b__kkkfffkkk__b'],
      ['#  ## - - ##  #', 'b__kk_k_k_kk__b'],
      ['#  ##  |  ##  #', 'b__kk__f__kk__b'],
      ['#  ##%%%%%##  #', 'b__kkkkkkkkk__b'],
      ['#   \\#%%%#/   #', 'b___kkkkkkk___b'],
      ['#=====\\#/=====#', 'babababkbababab'],
      ['{&*%&*%*%&*%*&}', 'bgwpgwpwpgwpwgb'],
      ['[=#=#=#=#=#=#=]', 'bababababababab'],
    ],
  ],
  [
    Infinity,
    [
      ['#=======#', 'babababab'],
      ['# ,###, #', 'b_kkkkk_b'],
      ['# #~~~# #', 'b_kfffk_b'],
      ['# \\%%%/ #', 'b_kkkkk_b'],
      ['#=======#', 'babababab'],
      ['{&*%*%*&}', 'bgwpwpwgb'],
    ],
  ],
];
const pictureOf = (stage: Stage) => PICTURES.find(([most]) => stage.wide <= most)![1];
/** How large the picture is with what it stands on, m across the screen and down. */
export function portraitSize(stage: Stage): readonly [number, number] {
  const picture = pictureOf(stage);
  return [picture[0]![0].length * stage.wide, picture.length * stage.tall];
}
export function portrait(stage: Stage, x: number, y: number) {
  const [wide, tall] = portraitSize(stage);
  if (!stage.sees(x, y, wide)) return;
  stage.glow(x, y, wide * 1.4, 0xffc860, 0.14 + 0.3 * stage.night);
  const picture = pictureOf(stage);
  const plan = { glyphs: picture.map(([line]) => line), parts: picture.map(([, parts]) => parts), inks: INKS }; // prettier-ignore
  sprite(stage, plan, Math.round((x - wide / 2) / stage.wide), Math.round((y - tall / 2) / stage.tall)); // prettier-ignore
}

/** How long a bishop takes to raise the crown to its head, and how long it flashes, s. */
const RAISES = 3.4,
  FLASHES = 2.6;
/**
 * The statue is crowned at `time` 0: a bishop beside it lifts the crown to its head, and light goes
 * out from it.
 */
export function crowning(stage: Stage, x: number, y: number, time: number) {
  const { wide, tall } = stage;
  const [broad, high] = statueSize(stage);
  const on = stage.still || time >= 0;
  altar(stage, x, y + high / 2, broad);
  statue(stage, x, y, { bare: !on, shine: on ? 1 + 2.5 * clamp(1 - time / FLASHES) : 0.7 });
  const head = y - high / 2 + 1.5 * tall;
  const side = x - broad / 2 - 8 * wide;
  const stands = y + high / 2 - 2 * tall;
  person(stage, 'bishop', 0, side, stands, -Math.PI / 2, { does: on ? undefined : 'bears' });
  if (!on) {
    const up = ease(-RAISES, 0, time);
    const [cx, cy] = [
      side + (x - side) * up,
      stands - 3 * tall + (head - stands + 3 * tall) * Math.sin((up * Math.PI) / 2) - Math.sin(up * Math.PI) * tall, // prettier-ignore
    ];
    [...'.WMW.'].forEach((glyph, i) =>
      stage.mark(cx + (i - 2) * wide, cy, glyph, i & 1 ? 0xffffff : INKS.c!, On.lit),
    );
    stage.glow(cx, cy, wide * 7, 0xffd878, 0.5);
    return;
  }
  // A ring of light that opens once, and is gone.
  const share = time / FLASHES;
  if (share >= 1 || stage.still) return;
  const reach = broad * (0.6 + 1.3 * share);
  for (let i = 0; i < 56; i++) {
    const angle = (i / 56) * Math.PI * 2;
    const own = reach * (0.92 + 0.16 * stage.dice(i, 7));
    const ink = mix(0xfff4c8, 0x6a5020, share);
    stage.mark(x + Math.cos(angle) * own, head + Math.sin(angle) * own, i % 3 ? "'" : '*', ink, On.lit); // prettier-ignore
  }
}

/** From above, its foot behind: a flag lies over it, blue and red with white and gold at its head. */
const COFFIN: Plan = {
  glyphs: ['/#######\\', '[=====#*#]', '\\#######/'],
  parts: ['bbbbbbbbw', 'bbrbrwgww', 'rrrrrrrrw'],
  inks: { b: 0x4f7fe8, r: 0xe04a4a, w: 0xffffff, g: 0xffd24a },
};
/** A coffin's length and width as it is drawn, m. */
export const coffinSize = (stage: Stage): readonly [number, number] => [
  Math.max(9 * stage.wide, 6),
  3 * stage.tall,
];
export function coffin(stage: Stage, x: number, y: number, angle: number) {
  const [long, broad] = coffinSize(stage);
  // On whole characters, or its outline would tremble as it goes.
  const snap = (value: number, unit: number) => (Math.floor(value / unit) + 0.5) * unit;
  stage.plan(COFFIN, snap(x, stage.wide), snap(y, stage.tall), [long, broad], angle);
}

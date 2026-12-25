/**
 * A traffic enforcer from straight above (life/enforcers.ts), in a dark cap, a yellow vest with white
 * bands and white gloves, larger than life: what their hands say has to be read from afar. They halt a
 * street with a palm held out to it, and wave one on with a whole arm: out along the street, and in
 * over the chest to the chin. At night a lit wand is in the hand that does the talking, across the
 * street they hold, or as an arm that is longer.
 */
import type { VisibleAgent } from '../life/simulate';
import type { StreetWork } from '../life/street-works';
import { artsOf, layered, type Art, type Figure } from './stamps';

export const SIGNS = {
  /** From how many m a character on one is all there is room for: an arm would lie over a street. */
  far: 2.4,
  /** How long their shadow is from hand to hand, in rows, for each of `BODY`, whatever the hands do. */
  spans: [5, 3.5, 2.5],
} as const;

/** Their body: facing right, up, and up and to the right, for the closest two of the `SIZES` and the rest. */
const { body: BODY } = artsOf<'body'>(String.raw`
$ body
=#  : hp 
#@) : pcc
=#  : hp 
-
 _  :  c 
#@# : pcp
=#= : hph
-
##\ : ppc
=@# : hcp
 =# :  hp
=
=#  : hp 
#@  : pc 
=#  : hp 
-
    :    
#@# : pcp
=#= : hph
-
##  : pp 
=@# : hcp
 =# :  hp
=
#   : p  
#@  : pc 
#   : p  
-
    :    
#@# : pcp
### : ppp
-
    :    
#@  : pc 
##  : pp 
`);

/** What an arm does: reaches out, comes round in three, and holds up its palm; or hangs down. */
const Arm = { out: 0, opens: 1, bends: 2, chin: 3, palm: 4, drawn: 5, down: 6 } as const;
type Arm = (typeof Arm)[keyof typeof Arm];
/**
 * Their right arm for each size and facing of `BODY`, in the order of `Arm`: so many columns and rows
 * from their head, and the character there, the wand's after a `+`. The left one is the same in a
 * mirror, but on a slant, where characters have none.
 */
type Reach = readonly (readonly string[])[];
const RIGHT: readonly Reach[] = [
  [
    ['0,2| 0,3O + 0,4| 0,5|', '0,2\\ 1,2- 2,2O + 3,2= 4,2=', '0,2\\ 1,2/ 2,1O + 3,0/ 4,-1/', "0,2' 1,1/ 1,0O + 1,-1| 1,-2|", '1,1- 2,1- 3,1O 4,1] + 4,0| 4,1| 4,2|', '1,1- 2,1O 3,1] + 3,0| 3,1| 3,2|', '0,2o'], // prettier-ignore
    ['2,0- 3,0- 4,0O + 5,0= 6,0=', '2,0- 3,0/ 4,-1O + 5,-2/ 6,-3/', '2,0- 3,0\\ 2,-1O + 1,-2\\ 0,-3\\', '2,0- 1,-1\\ 0,-1O + -1,-1= -2,-1=', '1,-1| 1,-2O 1,-3_ + 0,-3= 1,-3= 2,-3=', '1,-1O 1,-2_ + 0,-2= 1,-2= 2,-2=', '2,0o'], // prettier-ignore
    ['2,1\\ 3,2O + 4,3\\ 5,4\\', '2,1- 3,1- 4,1O + 5,1= 6,1=', '2,1/ 3,0O + 4,-1/ 5,-2/', "2,1' 2,0\\ 1,-1O + 0,-2\\ -1,-3\\", '2,0/ 3,-1O 4,-1\\ + 3,-2\\ 4,-1\\ 5,0\\', '2,0O 3,0\\ + 2,-1\\ 3,0\\ 4,1\\', '2,1o'], // prettier-ignore
  ],
  [
    ['0,2O + 0,3|', '1,2O + 2,2= 3,2=', '1,1O + 2,0/', '1,0O 1,1/ + 1,-1|', '1,1- 2,1O 3,1] + 3,0| 3,1| 3,2|', '1,1O 2,1] + 2,0| 2,1| 2,2|', ''], // prettier-ignore
    ['2,0- 3,0O + 4,0= 5,0=', '2,0- 3,-1O + 4,-2/', '2,0/ 2,-1O + 1,-2\\', '1,-1\\ 0,-1O + -1,-1= -2,-1=', '1,-1O 1,-2_ + 0,-2= 1,-2= 2,-2=', '1,-1O + 0,-2= 1,-2= 2,-2=', ''], // prettier-ignore
    ['2,1\\ 3,2O + 4,3\\', '2,1- 3,1O + 4,1= 5,1=', '2,1/ 2,0O + 3,-1/', '2,0\\ 1,-1O + 0,-2\\', '2,0/ 3,-1O 4,-1\\ + 3,-2\\ 4,-1\\ 5,0\\', '2,0O 3,0\\ + 2,-1\\ 3,0\\ 4,1\\', ''], // prettier-ignore
  ],
  [
    ['0,1O + 0,2|', '1,1O + 2,1=', '2,0O + 3,-1/', '1,0o + 1,-1|', '1,0- 2,0O + 3,-1| 3,0| 3,1|', '1,0O + 2,-1| 2,0| 2,1|', ''], // prettier-ignore
    ['2,0O + 3,0=', '2,-1O + 3,-2/', '1,-1O + 0,-2\\', '0,-1o + -1,-1=', '0,-1O + -1,-2= 0,-2= 1,-2=', '0,-1o + -1,-2= 0,-2= 1,-2=', ''], // prettier-ignore
    ['1,1O + 2,2\\', '2,0O + 3,0=', '2,-1O + 3,-2/', '1,-1o + 0,-2\\', '1,-1O + 1,-2\\ 2,-1\\ 3,0\\', '1,-1o + 1,-2\\ 2,-1\\ 3,0\\', ''], // prettier-ignore
  ],
];
/** Their left arm on a slant. */
const SLANTED: Reach = [
  ['-2,-1\\ -3,-2O + -4,-3\\ -5,-4\\', '-1,-2| -1,-3O + -1,-4| -1,-5|', '-1,-2/ 0,-3O + 1,-4/ 2,-5/', '-1,-2. 0,-2\\ 1,-1O + 2,0\\ 3,1\\', '0,-2/ 1,-3O 2,-3\\ + 1,-4\\ 2,-3\\ 3,-2\\', '0,-2O 1,-2\\ + 0,-3\\ 1,-2\\ 2,-1\\', '-2,-1o'], // prettier-ignore
  ['-2,-1\\ -3,-2O + -4,-3\\', '-1,-2O + -1,-3|', '-1,-2/ 0,-2O + 1,-3/', '0,-2\\ 1,-1O + 2,0\\', '0,-2/ 1,-3O 2,-3\\ + 1,-4\\ 2,-3\\ 3,-2\\', '0,-2O 1,-2\\ + 0,-3\\ 1,-2\\ 2,-1\\', ''], // prettier-ignore
  ['-1,-1O + -2,-2\\', '0,-1O + 0,-2|', '1,-2O + 2,-3/', '1,-1o + 2,0\\', '1,-1O + 1,-2\\ 2,-1\\ 3,0\\', '1,-1o + 1,-2\\ 2,-1\\ 3,0\\', ''], // prettier-ignore
];

type Side = 'left' | 'right';
const MIRROR: Readonly<Record<string, string>> = { '/': '\\', '\\': '/' };
const UPSIDE: Readonly<Record<string, string>> = { ...MIRROR, "'": '.', _: '"' };
/** One arm, with the wand in its hand or without. */
function armArt(side: Side, size: number, facing: number, arm: Arm, wand: boolean): Art {
  const slanted = side === 'left' && facing === 2;
  const marks = (slanted ? SLANTED[size]! : RIGHT[size]![facing]!)[arm]!;
  return drawingOf(marks, side === 'right' || slanted ? [1, 1] : facing ? [-1, 1] : [1, -1], wand);
}
/** Such marks as a drawing round their head, mirrored where `across` or `down` is -1. */
function drawingOf(
  text: string,
  [across, down]: readonly [across: number, down: number],
  wand: boolean,
): Art {
  const [hand, lit] = text.split(' + ');
  const marks = [hand, wand ? lit : ''].flatMap((text, i) => {
    // Up to the glove it is a sleeve.
    let role = i ? 'A' : 'a';
    return [...(text ?? '').matchAll(/(-?\d+),(-?\d+)(\S)/g)].map(([, col, row, glyph = '']) => {
      if (/o/i.test(glyph)) role = 'h';
      const seen = (across < 0 ? MIRROR : down < 0 ? UPSIDE : {})[glyph] ?? glyph;
      return { col: Number(col) * across, row: Number(row) * down, glyph: seen, role };
    });
  });
  const [cols, rows] = [
    1 + 2 * Math.max(1, ...marks.map(({ col }) => Math.abs(col))),
    1 + 2 * Math.max(1, ...marks.map(({ row }) => Math.abs(row))),
  ];
  const art = Array.from({ length: rows }, () => [0, 1].map(() => Array<string>(cols).fill(' ')));
  for (const { col, row, glyph, role } of marks) {
    const line = art[row + (rows >> 1)]!;
    line[0]![col + (cols >> 1)] = glyph;
    line[1]![col + (cols >> 1)] = role;
  }
  return art.map(([glyphs, roles]) => [glyphs!.join(''), roles!.join('')]);
}

const poses = new Map<string, Figure>();
/** Them with their arms so, and the wand in one hand if they have it. */
function poseOf(right: Arm, left: Arm, wand: Side | undefined): Figure {
  const key = `enforcer:${right}${left}${wand ?? ''}`;
  let pose = poses.get(key);
  if (!pose) {
    const sizes = BODY.map((bodies, size) =>
      bodies.map((body, facing) =>
        layered([
          body,
          armArt('left', size, facing, left, wand === 'left'),
          armArt('right', size, facing, right, wand === 'right'),
        ]),
      ),
    );
    poses.set(key, (pose = { key, sizes }));
  }
  return pose;
}

export const isEnforcer = ({ people }: VisibleAgent) => people?.[0]?.kind === 'enforcer';
/** The wand as they walk with it in their right hand, facing right, up, and up and to the right. */
export const LIT_WAND: Figure = {
  key: 'wand',
  sizes: [
    ['3,1= 2,1=', '2,-1/', '2,0/'],
    ['2,1=', '1,-1|', '2,0/'],
    ['1,1-', '1,-1|', '1,0/'],
  ].map((ways) => ways.map((marks) => drawingOf(` + ${marks}`, [1, 1], true))),
};
/** Whoever halts a street or waves one on, which has poses of its own. */
export type Directing = Extract<StreetWork, 'halt' | 'beckon' | 'beckon-both'>;
export const isDirecting = (work: StreetWork | undefined): work is Directing =>
  work === 'halt' || work === 'beckon' || work === 'beckon-both';

/** Steps a second. A stroke takes five of them, a turn three strokes, and then the arm rests. */
const RATE = 5;
const STROKE = [Arm.out, Arm.out, Arm.opens, Arm.bends, Arm.chin];
const WAVES: readonly Arm[] = [...STROKE, ...STROKE, ...STROKE];
const rests = (steps: number): Arm[] => Array<Arm>(steps).fill(Arm.out);
/** A palm that is held out is pressed forward now and then, or it would be a signpost's. */
const HOLDS: readonly Arm[] = [...Array<Arm>(16).fill(Arm.palm), Arm.drawn, Arm.drawn];
type Beat = readonly [right: Arm, left: Arm, signals: Side];
/** What both arms do step by step; the first is also how they stand where nothing moves. */
const ACTS: Readonly<Record<Directing, readonly Beat[]>> = {
  halt: HOLDS.map((arm) => [arm, Arm.out, 'right']),
  beckon: [...WAVES, ...rests(8)].map((arm) => [arm, Arm.down, 'right']),
  'beckon-both': [
    ...[...WAVES, ...rests(3)].map((arm): Beat => [arm, Arm.out, 'right']),
    ...[...WAVES, ...rests(5)].map((arm): Beat => [Arm.out, arm, 'left']),
  ],
};

/**
 * How they are drawn `seconds` after they began: 0 where nothing moves. A drawing that is `mirrored`
 * for the way they face has the other arm do it, so that it is the right one again.
 */
export function directingFigure(
  work: Directing,
  seconds: number,
  mirrored: boolean,
  wand: boolean,
): Figure {
  const acts = ACTS[work];
  const [right, left, signals] = acts[Math.floor(seconds * RATE) % acts.length]!;
  const other = signals === 'left' ? 'right' : 'left';
  return mirrored
    ? poseOf(left, right, wand ? other : undefined)
    : poseOf(right, left, wand ? signals : undefined);
}

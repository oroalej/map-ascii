/**
 * Tables with their guests and a grill, from above: how drawings are written is told in
 * drawings/stamps.ts. A table is one drawing with whoever sits at it, as heads this close together would
 * only cover each other. Its guests wear the first and the second color, and its top is the third.
 */
import { type Art, artsOf, type Figure, type Sizes } from '../drawings/stamps';

/** Who sits at it: to its left, its right, above and below it on the screen. */
export const Sits = { left: 1, right: 2, above: 4, below: 8 } as const;
/** What they are at: they sit, one reaches for a glass, all of them raise theirs, or one throws up both arms. */
export const Pose = { sits: 0, drinks: 1, cheers: 2, laughs: 3 } as const;
export type Pose = (typeof Pose)[keyof typeof Pose];
/** What is on it: nothing, bottles and plates, or what is left of those. */
export const Top = { bare: 0, set: 1, left: 2 } as const;
export type Top = (typeof Top)[keyof typeof Top];

type Row = [glyphs: string, roles: string];
const TOPS: Readonly<Record<Top, readonly [close: Row, near: Row, far: string]>> = {
  [Top.bare]: [['   ', 'ccc'], [' ', 'c'], '='],
  [Top.set]: [['i%o', 'bhh'], ['%', 'b'], '%'],
  [Top.left]: [['o,.', 'hhh'], ['.', 'h'], '='],
};
const CHEERS: readonly [close: Row, near: Row] = [
  ['ii*', 'bbL'],
  ['*', 'L'],
];

function closest(who: number, pose: Pose, top: Top): Art {
  const has = (side: number) => (who & side) > 0;
  const [on, as] = pose === Pose.cheers ? CHEERS[0] : TOPS[top][0];
  const side = (at: number, role: string): Row => [has(at) ? '8' : ' ', has(at) ? role : ' '];
  const [l, r] = [side(Sits.left, 'p'), side(Sits.right, 'a')];
  const laughs = pose === Pose.laughs;
  // Whoever drinks has an arm on the table.
  const [reach, held] = has(Sits.left) && pose === Pose.drinks ? ['-', 's'] : ['|', 'c'];
  const head = (at: number) => (has(at) ? '@' : ' ');
  return [
    has(Sits.above)
      ? [laughs ? '\\8@8/' : ' 8@8 ', laughs ? 'sasas' : ' asa ']
      : ['     ', '     '],
    [`${l[0]}.---.${r[0]}`.slice(0, 7), `${l[1]}ccccc${r[1]}`],
    [`${head(Sits.left)}${reach}${on}|${head(Sits.right)}`, `${has(Sits.left) ? 's' : ' '}${held}${as}c${has(Sits.right) ? 's' : ' '}`], // prettier-ignore
    [`${l[0]}'---'${r[0]}`, `${l[1]}ccccc${r[1]}`],
    has(Sits.below) ? [' 8@8 ', ' psp '] : ['     ', '     '],
  ].map(
    ([glyphs, roles]) => [glyphs!.padStart(6).padEnd(7), roles!.padStart(6).padEnd(7)] as const,
  );
}

function smaller(who: number, pose: Pose, top: Top): Art {
  const has = (side: number) => (who & side) > 0;
  const [on, as] = pose === Pose.cheers ? CHEERS[1] : TOPS[top][1];
  const row = (at: number, role: string): Row =>
    has(at)
      ? [
          pose === Pose.laughs ? ' \\8@8/ ' : '  8@8  ',
          pose === Pose.laughs ? ` s${role}s${role}s ` : `  ${role}s${role}  `,
        ]
      : ['       ', '       '];
  return [
    row(Sits.above, 'a'),
    // Behind those at its ends there is room for a shoulder, and beside them for the next ones.
    [
      `${has(Sits.left) ? '8@' : '  '}[${on}]${has(Sits.right) ? '@8' : '  '}`,
      `${has(Sits.left) ? 'ps' : '  '}c${as}c${has(Sits.right) ? 'sa' : '  '}`,
    ],
    row(Sits.below, 'p'),
  ];
}

/** Two heads and what is between them; where more sit there each is an `8`, as two are from far above. */
function small(who: number, pose: Pose, top: Top, one: string): Art {
  const count = (a: number, b: number) => +((who & a) > 0) + +((who & b) > 0);
  const head = (n: number) => (n > 1 ? '8' : n ? one : ' ');
  const [left, right] = [count(Sits.left, Sits.above), count(Sits.right, Sits.below)];
  const on = pose === Pose.cheers ? '*' : TOPS[top][2];
  return [[`${head(left)}${on}${head(right)}`, `p${pose === Pose.cheers ? 'L' : 'c'}a`]];
}

const made = new Map<number, Figure>();
/** A table with those people at it, who are at that. */
export function tableOf(who: number, pose: Pose, top: Top): Figure {
  const key = who * 16 + pose * 4 + top;
  let figure = made.get(key);
  if (!figure) {
    const sizes: Sizes = [
      [closest(who, pose, top)],
      [smaller(who, pose, top)],
      [small(who, pose, top, '@')],
      [small(who, pose, top, 'o')],
    ];
    made.set(key, (figure = { key: `night-table:${key}`, sizes }));
  }
  return figure;
}

/** A charcoal grill with skewers on it, that burns or is cold: the same from every side. */
const GRILLS = artsOf<'burns' | 'cold'>(String.raw`
$ burns
.-----. : ttttttt
|=%=%=| : tcLcLct
'*-*-*' : LtLtLtL
=
[%=%] : tcLct
=
[%*] : tcLt
=
%* : cL
$ cold
.-----. : ttttttt
|=-=-=| : ttttttt
'-----' : ttttttt
=
[=-=] : ttttt
=
[=] : ttt
=
= : t
`);
export const GRILL: Readonly<Record<'burns' | 'cold', Figure>> = {
  burns: { key: 'night-grill:burns', sizes: GRILLS.burns },
  cold: { key: 'night-grill:cold', sizes: GRILLS.cold },
};

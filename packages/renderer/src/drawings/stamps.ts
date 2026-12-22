/**
 * What moves, in characters: each vehicle, person and animal as a small drawing of whole characters,
 * its stamp. A vehicle or a boat is drawn from its plan (life/vehicles.ts), seen from above, at its
 * real size and turned the way it heads: its outline runs along its sides, and inside are its roof,
 * its glass and its load. Motorcycles, people, animals and stalls are too small for that, so they
 * are drawn by hand below, from above as well: a person is a head between two shoulders, which lie
 * across the way they walk.
 */
import { isEmergencyCraft } from '../life/emergency';
import type { PersonFigure } from '../life/people';
import { VEHICLES, type CraftType } from '../life/vehicles';

/** What a character of a stamp is, which picks its color (shaders/drawings/agents.ts). */
export const Role = {
  /** Not part of it. */
  none: 0,
  /** Nothing drawn, but the ground is kept clear of it, so it stands apart. */
  clear: 1,
  /** In its paint: a body, a shirt, a coat, feathers. */
  paint: 2,
  roof: 3,
  glass: 4,
  /** Racks, loads, booms: its paint, greyed. */
  trim: 5,
  /** Its second color: a jeepney's stripes, an awning's. */
  accent: 6,
  wheel: 7,
  skin: 8,
  /** Small or low: its paint, dimmed. */
  faint: 9,
  /** Horns, foam, an umbrella's ribs. */
  pale: 10,
  /** A beak, a candle's flame. */
  beak: 11,
  /** Lamps on its left; those on its right are one more. */
  head: 12,
  tail: 14,
  beacon: 16,
} as const;
export type Role = number;

export type Stamp = {
  cols: number;
  rows: number;
  /** A character code and a role for each, row by row. */
  cells: Uint8Array;
};

/** The letters of a plan (life/vehicles.ts `planLetters`): what each is, and what draws it. */
const PARTS: Readonly<Record<string, readonly [Role, string]>> = {
  B: [Role.paint, '='],
  R: [Role.roof, '#'],
  G: [Role.glass, ':'],
  H: [Role.head, '*'],
  T: [Role.paint, '='],
  D: [Role.trim, '+'],
  L: [Role.trim, '+'],
  A: [Role.accent, '='],
  W: [Role.wheel, 'o'],
};

/** `at` drawn with a margin of cleared ground round it, a character wide. */
function framed(
  cols: number,
  rows: number,
  at: (col: number, row: number) => readonly [Role, string] | undefined,
): Stamp {
  const wide = cols + 2;
  const cells = new Uint8Array(wide * (rows + 2) * 2);
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const [role, glyph] = at(col, row) ?? [Role.none, ''];
      if (role === Role.none) continue;
      const here = ((row + 1) * wide + col + 1) * 2;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const near = here + (dy * wide + dx) * 2;
          if (cells[near + 1]) continue;
          cells[near] = 32;
          cells[near + 1] = Role.clear;
        }
      cells[here] = glyph.charCodeAt(0);
      cells[here + 1] = role;
    }
  return { cols: wide, rows: rows + 2, cells };
}

/** How far to its sides a hull reaches `u` of the way along it, stern to bow, as a share of its width. */
const hull = (u: number) => 1 - Math.abs(2 * u - 1) ** 2.4;
/** Boats' hulls as a share of their width; a banca's is slender, between its outriggers. */
const HULLS: Partial<Record<CraftType, number>> = {
  rowboat: 1,
  motorboat: 1,
  voyador: 1,
  baroto: 1,
  sailboat: 1,
  banca: 0.36,
};
const TURNED: Readonly<Record<string, string>> = { '-': '|', '|': '-', '/': '\\', '\\': '/' };

/**
 * A craft from its plan, `angle` radians clockwise from facing right, a character covering `wide` by
 * `tall` m. `look` picks one of its close-up plans, and `foam` trails behind a boat under way.
 */
export function craftStamp(
  craft: CraftType,
  look: number,
  angle: number,
  [wide, tall]: readonly [number, number],
  foam = false,
): Stamp {
  const { length, width, fine, plan: coarse } = VEHICLES[craft];
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [ax, ay] = [Math.abs(cos), Math.abs(sin)];
  // A character across it, and along it, m.
  const across = ax * tall + ay * wide,
    along = ax * wide + ay * tall;
  // One that is only a character or two leaves none to be seen.
  const wake = foam && length > along * 3;
  const beam = HULLS[craft],
    lit = isEmergencyCraft(craft);
  // Three characters across have room for an outline; less, and it is all one body.
  const outlined = (width * (beam ?? 1)) / across >= 2.7;
  const plan = (outlined && fine?.[look % fine.length]) || coarse;
  // A small one takes every character it covers a good part of.
  const more = outlined ? 0 : wide * 0.4;
  // A slender one is still a character across, or it would have gaps.
  const broad = Math.max(width + more, across * 0.95);
  const [spanX, spanY] = wake ? [length * 2.2, width * 1.6] : [length, width];
  const cols = Math.max(1, Math.round((ax * spanX + ay * spanY) / wide));
  const rows = Math.max(1, Math.round((ay * spanX + ax * spanY) / tall));
  // Which way its sides lean on the screen.
  const lean = ay < 0.35 ? '-' : ax < 0.25 ? '|' : cos * sin < 0 ? '/' : '\\';

  const partAt = (col: number, row: number): readonly [Role, string] | undefined => {
    const x = (col + 0.5 - cols / 2) * wide,
      y = (row + 0.5 - rows / 2) * tall;
    const u = (x * cos + y * sin) / (length + more) + 0.5;
    const v = (y * cos - x * sin) / broad + 0.5;
    if (wake && u < 0) {
      const spread = Math.abs(v - 0.5) * width - (0.2 - u * 0.5) * width * (beam ?? 1);
      return Math.abs(spread) < across / 2 && u > -0.55 ? [Role.pale, '~'] : undefined;
    }
    if (u < 0 || v < 0 || u >= 1 || v >= 1) return undefined;
    if (beam) {
      if (Math.abs(2 * v - 1) > hull(u) * beam + (beam < 1 ? 0 : 0.1)) {
        if (beam === 1) return undefined;
        // An outrigger down each side, on two booms.
        const boom = Math.abs(Math.abs(u - 0.5) - 0.18) * length < along / 2;
        const side =
          Math.abs(Math.abs(2 * v - 1) - 0.86) * width < across * 0.55 && u > 0.12 && u < 0.88;
        return side
          ? [Role.trim, lean === '-' ? '=' : lean]
          : boom
            ? [Role.trim, TURNED[lean]!]
            : undefined;
      }
    }
    const strip = plan[Math.floor(v * plan.length)]!;
    const letter = strip[Math.floor(u * strip.length)]!;
    if (letter === 'L' && lit && (!outlined || craft === 'police' || u > 0.65))
      return [Role.beacon + (v > 0.5 ? 1 : 0), '*'];
    // The cross on its roof.
    if (craft === 'ambulance' && Math.abs(x) <= wide / 2 && Math.abs(y) <= tall / 2)
      return [Role.accent, '+'];
    return PARTS[letter] ?? (beam ? PARTS.B : undefined);
  };

  const parts = Array.from({ length: cols * rows }, (_, i) =>
    partAt(i % cols, Math.floor(i / cols)),
  );
  const has = (col: number, row: number) =>
    col >= 0 && row >= 0 && col < cols && row < rows && !!parts[row * cols + col];
  // One lamp at each corner, whichever character is nearest to it.
  const lamps = new Map<number, Role>();
  // At a character or two its paint is all there is to see.
  if (coarse[0]!.startsWith('T') && length > along * 2.2)
    for (const [end, role] of [
      [1, Role.head],
      [-1, Role.tail],
    ] as const)
      for (const side of [-1, 1]) {
        const u = (end * (length - along)) / 2,
          v = (side * (width - across)) / 2;
        const col = Math.round((u * cos - v * sin) / wide + cols / 2 - 0.5),
          row = Math.round((u * sin + v * cos) / tall + rows / 2 - 0.5);
        // A tiny one shows only which end is its front.
        if (length / along > 6 || end > 0) lamps.set(row * cols + col, role + (side > 0 ? 1 : 0));
      }
  return framed(cols, rows, (col, row) => {
    const part = parts[row * cols + col];
    if (!part || part[0] === Role.pale) return part;
    const lamp = lamps.get(row * cols + col);
    if (lamp && outlined) return [lamp, '*'];
    const [left, right, up, down] = [
      !has(col - 1, row),
      !has(col + 1, row),
      !has(col, row - 1),
      !has(col, row + 1),
    ];
    let [role, glyph] = part;
    if (role === Role.wheel && !outlined) [role, glyph] = PARTS.B!;
    if (glyph === '*' && !outlined) glyph = '=';
    if ((role === Role.trim && beam && beam < 1) || role >= Role.beacon) return part;
    // From far away there is no more to it than where it is.
    if (cols * rows === 1) return [role, 'o'];
    const side = left !== right;
    if (left && right) glyph = up ? '^' : down ? 'v' : glyph;
    else if (side && up && down) glyph = beam ? (left ? '<' : '>') : left ? '[' : ']';
    else if (side && (up || down)) glyph = up === left ? '/' : '\\';
    else if (side) glyph = lean === '-' ? '|' : lean;
    else if (outlined && (up || down) && role !== Role.wheel) glyph = up ? '-' : '_';
    // Its outline is all its paint, which is what tells a small one apart.
    if (role === (outlined ? Role.roof : Role.glass) && (side || up || down)) role = Role.paint;
    return [lamp ?? role, glyph];
  });
}

/** What each character of a drawing by hand is, by the letter on its right. */
const ROLES: Readonly<Record<string, Role>> = {
  ' ': Role.none,
  p: Role.paint,
  r: Role.roof,
  g: Role.glass,
  t: Role.trim,
  a: Role.accent,
  w: Role.wheel,
  s: Role.skin,
  f: Role.faint,
  h: Role.pale,
  b: Role.beak,
  H: Role.head,
};
const swaps = (pairs: string): Readonly<Record<string, string>> =>
  Object.fromEntries([...pairs].map((glyph, i) => [glyph, pairs[i ^ 1]!]));
/** What a character turns into when it is seen from the other side. */
const LEFT_RIGHT = swaps('/\\()<>[]');
const UP_DOWN: typeof LEFT_RIGHT = { ...swaps(`/\\',_"^v`), '.': "'" };

/** A drawing, and beside it what its characters are (`ROLES`). */
export type Art = readonly (readonly [string, string])[];
export type FigureName =
  | PersonFigure
  | 'gesture'
  | 'candle'
  | 'dog'
  | 'cat'
  | 'carabao'
  | 'hand-tractor'
  | 'cart'
  | 'peddled'
  | 'parasol'
  | 'bird'
  | 'perched'
  | 'andas'
  | 'flag'
  | 'music'
  | 'tricycle'
  | 'motorcycle'
  | 'ball';

/**
 * Drawn by hand, from above. Each has its closest drawings first, then (after each `=`) smaller ones
 * and marks of a character or two; `-` parts the steps it takes. Three or more of a size turn the
 * way it heads (`FACINGS`): first those facing right, then as many up the screen, and between.
 * A character's place in its box tells how near the head it is: `_` and `.` in the row above hug it,
 * and so do `"` and `'` in the row below.
 */
const DRAWN = String.raw`
$ adult
 _. :  ps
(@  : ps 
'"  : sp 
-
._  : sp 
(@  : ps 
 "' :  ps
-
.   : s  
(@) : psp
 "' :  ps
-
  . :   s
(@) : psp
'"  : sp 
-
 .  :  s 
/@/ : psp
 '  :  s 
-
  . :   s
/@/ : psp
'   : s  
=
 _. :  ps
(o  : ps 
 "  :  p 
-
 _  :  p 
(o  : ps 
 "' :  ps
-
.   : s  
(o) : psp
 "  :  p 
-
  . :   s
(o) : psp
 "  :  p 
-
 .  :  s 
/o/ : psp
    :    
-
  . :   s
/o/ : psp
    :    
=
o : p
$ gesture
 _   :  p  
(@   : ps  
 "-- :  pss
-
  | :   s
(@) : psp
 "  :  p 
-
   / :    s
 /@/ :  psp
     :     
=
 _  :  p 
(o  : ps 
 "- :  ps
-
  | :   s
(o) : psp
 "  :  p 
-
   / :    s
 /o/ :  psp
     :     
=
o : p
$ candle
 _  :  p 
(@* : psb
 "  :  p 
-
 *  :  b 
(@) : psp
 "  :  p 
-
  * :   b
/@/ : psp
    :    
=
 _  :  p 
(o* : psb
 "  :  p 
-
 *  :  b 
(o) : psp
 "  :  p 
-
  * :   b
/o/ : psp
    :    
=
o : p
$ child
 _. :  ps
(o  : ps 
 "  :  p 
-
 _  :  p 
(o  : ps 
 "' :  ps
-
.   : s  
(o) : psp
 "  :  p 
-
  . :   s
(o) : psp
 "  :  p 
-
 .  :  s 
/o/ : psp
    :    
-
  . :   s
/o/ : psp
    :    
=
. : p
o : s
' : p
-
,o, : psp
-
'o, : psp
=
. : p
$ seated
"_. : fpf
(@  : ps 
 "' :  pf
-
. . : f f
(@) : psp
""  : fp 
-
 .. :  ff
/@/ : psp
"   : f  
=
 _ :  p
(o : ps
 " :  p
-
(o) : psp
 "  :  p 
-
/o/ : psp
=
o : f
$ rower
 _   :  p  
 @   :  s  
 "\  :  pt 
   \ :    t
-
  _  :   p 
  @  :   s 
 /"  :  tp 
/    : t   
-
    / :     t
(@)/  : pspt 
      :      
-
      :      
(@)\  : pspt 
    \ :     t
-
   /- :    tt
/@/   : psp  
-
/@/  : psp 
  |  :   t 
  |  :   t 
=
_ : p
o : s
| : t
-
(o)- : pspt
-
/o_ : pst
=
o : s
$ umbrella
 .-.  :  ppp 
(-*-) : pthtp
 '-'  :  ppp 
=
{*} : php
=
o : p
$ pole-buckets
O : t
_ : p
@ : s
" : p
O : t
-
O-(@)-O : ttpsptt
-
O      : t     
 \     :  t    
 /@/   :  psp  
    \  :     t 
     O :      t
=
O : t
o : s
O : t
-
O(o)O : tpspt
-
O     : t    
 /o/  :  psp 
    O :     t
=
o : p
$ basket
 _  :  p 
(@  : ps 
 "O :  pt
-
.    : s   
(@)O : pspt
 "   :  p  
-
 /@/ :  psp
   O :    t
=
 _  :  p 
(o  : ps 
 "O :  pt
-
(o)O : pspt
 "   :  p  
-
/o/  : psp 
  O  :   t 
=
o : p
$ head-tray
 _  :  p 
[%] : ttt
 "  :  p 
-
([%]) : ptttp
-
/[%]/ : ptttp
=
_ : p
% : t
" : p
-
(%) : ptp
-
/%/ : ptp
=
o : p
$ chest-tray
 _   :  p  
(@[] : pstt
 "   :  p  
-
[=] : ttt
(@) : psp
 "  :  p 
-
  [] :   tt
/@/  : psp 
=
 _  :  p 
(o] : pst
 "  :  p 
-
 =  :  t 
(o) : psp
 "  :  p 
-
  = :   t
/o/ : psp
=
o : p
$ dog
~(=)o : ppppp
-
-(=)o : ppppp
-
o : p
# : p
| : p
-
o : p
# : p
' : p
-
  o :   p
 #  :  p 
'   : p  
-
  o :   p
 #  :  p 
"   : p  
=
~=o : ppp
-
o : p
" : p
-
 o :  p
/  : p 
=
, : p
$ cat
~=o : ppp
-
-=o : ppp
-
o : p
" : p
' : p
-
o : p
" : p
, : p
-
 o :  p
"  : p 
-
 o :  p
'  : p 
=
~o : pp
-
o : p
' : p
-
 o :  p
'  : p 
=
, : p
$ carabao
  _____\  :   ppppph 
~(#####)@ : ppppppppp
  """""/  :   ppppph 
-
 /@\  :  hph 
(###) : ppppp
(###) : ppppp
(###) : ppppp
  '   :   p  
-
   -@  :    hp 
 /##|  :  ppph 
/###/  : ppppp 
(#/    : ppp   
=
~(##)> : ppppph
-
 ^  :  h 
(#) : ppp
(#) : ppp
-
  _/ :   hh
/#/  : ppp 
"/   : pp  
=
# : p
$ hand-tractor
  ==  :   ww 
--##] : ttppp
  ==  :   ww 
-
|##| : wppw
|##| : wppw
 ||  :  tt 
-
  /##/ :   wppw
 /##/  :  wppw 
//     : tt    
=
-[#] : tppp
-
|#| : wpw
 "  :  t 
-
 /#/ :  wpw
/    : t   
=
# : p
$ cart
.-----. : ppppppp
|#=#=#| : ppapapp
|#=#=#| : ppapapp
'-----' : ppppppp
=
[#=#] : ppapp
[#=#] : ppapp
=
[#] : pap
=
# : p
$ peddled
 .--. :  pppp
=|%%| : wpttp
 '--' :  pppp
-
.--.  : pppp 
|%%|  : pttp 
'=='  : pwwp 
-
  .-. :   ppp
 /%%/ :  pttp
/'-'  : wppp 
=
=[#] : wptp
-
[#] : ptp
 "  :  w 
-
 [#] :  ptp
'    : w   
=
# : p
$ parasol
 .---.  :  papap 
(#=*=#) : papapap
 '---'  :  papap 
=
(#=#) : papap
=
% : p
$ bird
\v/ : ppp
-
-v- : ppp
=
v : p
-
- : p
=
v : p
-
- : p
$ perched
~o> : ppb
=
o> : pb
=
. : p
$ andas
+=====+ : rrrrrrr
|*(@)*| : rhabahr
+=====+ : rrrrrrr
=
+===+ : rrrrr
|*@*| : rhbhr
+===+ : rrrrr
=
[@] : rbr
=
@ : b
$ flag
    _ :     t
~=~=@ : pppps
    " :     t
-
(@)  : tst 
 )   :  p  
 (   :  p  
 )   :  p  
-
  /@/ :   tst
 #    :  p   
#     : p    
=
   _ :    t
=~=o : ppps
   " :    t
-
(o) : tst
 )  :  p 
 (  :  p 
-
 /o/ :  tst
#    : p   
=
# : p
$ music
 _  :  p 
(@O : psa
 "  :  p 
-
 O  :  a 
(@) : psp
 "  :  p 
-
  O :   a
/@/ : psp
=
 _  :  p 
(oO : psa
 "  :  p 
-
 O  :  a 
(o) : psp
 "  :  p 
-
  O :   a
/o/ : psp
=
o : p
$ tricycle
 o=@==o* :  wpsppwH
/#####:\ : prrrrrgp
\#####:/ : prrrrrgp
-
 *  /\  :  H  pp 
 o /::\ :  w pggp
 @ |##| :  s prrp
 = |##| :  p prrp
 o \##/ :  w prrp
-
    *o __  :     Hw pp 
   @ /::/  :    s pggp 
  = /##/   :   p prrp  
 o /##/    :  w prrp   
=
o@=o* : wspwH
[##:] : prrgp
-
*/\  : Hpp 
@|:| : spgp
o\/  : wpp 
-
 */\ :  Hpp
@/#/ : sprp
o\/  : wpp 
=
@#] : spp
-
@# : sp
-
@# : sp
$ motorcycle
o=(@)=o : wpppppw
-
 o  :  w 
(@) : psp
 =  :  p 
 o  :  w 
-
   ,o :    pw
 (@)  :  psp 
o'    : wp   
=
o@=o : wspw
-
o : w
@ : s
o : w
-
 @o :  sw
o'  : wp 
=
o@o : wpw
-
@ : p
o : w
-
 @ :  p
o' : wp
=
o : p
$ ball
o : p
`;
/** The ways a drawing by hand faces, when it has any: the rest are these, turned (`artStamp`). */
export const FACINGS = 3;
/** By name and by size, each a list. */
export const ARTS = Object.fromEntries(
  DRAWN.trimEnd()
    .split('\n$ ')
    .slice(1)
    .map((text) => {
      const [name] = text.split('\n', 1) as [string];
      const sizes = text.slice(name.length + 1).split('\n=\n');
      return [
        name,
        sizes.map((arts) =>
          arts.split('\n-\n').map((art) => art.split('\n').map((line) => line.split(' : '))),
        ),
      ];
    }),
) as unknown as Record<FigureName, readonly (readonly Art[])[]>;

/**
 * A drawing by hand; `turn` 1 mirrors it, 2 turns it half round, 3 stands it on its head (which is
 * how what heads up and to the right heads down and to the right), and 4 more takes its rider off.
 */
export function artStamp(drawing: Art, turn = 0): Stamp {
  const cols = Math.max(...drawing.map(([glyphs]) => glyphs.length));
  const leftRight = (turn + 1) & 2,
    upDown = turn & 2;
  return framed(cols, drawing.length, (col, row) => {
    const [glyphs, roles] = drawing[upDown ? drawing.length - 1 - row : row]!;
    const at = leftRight ? cols - 1 - col : col;
    let glyph = glyphs[at] ?? ' ';
    if (leftRight) glyph = LEFT_RIGHT[glyph] ?? glyph;
    if (upDown) glyph = UP_DOWN[glyph] ?? glyph;
    const role = ROLES[roles[at] ?? ' '];
    if (role === undefined) throw new Error(`No role "${roles[at]}"`);
    // Without its rider it is its seat, or from afar its other wheel.
    if (turn > 3 && glyph === '@') return [Role.paint, role === Role.skin ? '=' : 'o'];
    return [role, glyph];
  });
}

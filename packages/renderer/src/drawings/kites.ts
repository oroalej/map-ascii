/**
 * What a kite and its string look like in characters (life/kites.ts): agents.ts puts them down over
 * everything on the ground, and a gust that picks up a loose one flies the same (touch/flying.ts).
 */
import { ASCII } from '../characters';
import { figuresOf } from './stamps';

type Point = readonly [number, number];
export type Mark = { glyph: string; col: number; row: number };

/**
 * Each kind for each of the `SIZES` it is seen from (characters.ts), up close first, and last as it is
 * in someone's hand. How they are written: drawings/stamps.ts. A delta has its nose in the wind: it is
 * drawn facing right, up, and up and to the right. The others look the same from all around.
 */
export const KITE_FORMS = figuresOf<KiteForm>(
  'kite',
  String.raw`
$ diamond
  .^.   :   ppp  
 /#|#\  :  ppapp 
<--+--> : paaaaap
 \#|#/  :  ppapp 
  'v'   :   ppp  
=
 /^\  :  ppp 
<-+-> : paaap
 \v/  :  ppp 
=
/^\ : ppp
<+> : pap
\v/ : ppp
=
<> : pp
$ delta
|\_     : ppp    
 \=\__  :  pappp 
 .\###> :  pppppp
 /=/""  :  pappp 
|/"     : ppp    
-
    ^     :     p    
  _/#\_   :   ppppp  
./=###=\. : ppapppapp
|/"" ""\| : pppp pppp
-
.-----.^ : pppppppp
 "\=##// :  ppapppp
   "\##| :    ppppp
     \=| :      pap
      '| :       pp
=
\=_   : pap  
 \##> :  pppp
/="   : pap  
-
  ^   :   p  
_/#\_ : ppppp
\="=/ : papap
-
.=##^ : pappp
 "\#| :  pppp
   =| :    ap
=
\=.  : pap 
 ##> :  ppp
/='  : pap 
-
 .^.  :  ppp 
/=#=\ : papap
'   ' : p   p
-
=##^ : appp
 \#| :  ppp
   = :    a
=
/\ : pp
$ round
 .###.  :  ppppp 
/#.-.#\ : ppaaapp
##(O)## : ppaaapp
\#'-'#/ : ppaaapp
 '###'  :  ppppp 
=
/###\ : ppppp
#(O)# : paaap
\###/ : ppppp
=
/#\ : ppp
#O# : pap
\#/ : ppp
=
() : pp
$ sheet
.-----. : ppppppp
|=====| : paaaaap
|=====| : paaaaap
|=====| : paaaaap
'-----' : ppppppp
=
.---. : ppppp
|===| : paaap
'---' : ppppp
=
[=] : pap
[=] : pap
=
[] : pp
`,
);
export type KiteForm = 'diamond' | 'delta' | 'round' | 'sheet';

/** A character each from the kite on, the end last; how many at each size, and how it wags. */
const TAIL = {
  marks: "~~'~'~'.",
  counts: [8, 6, 4, 4],
  /** Columns and rows of the kites, which it begins at the edge of. */
  from: [[7, 5], [5, 3], [3, 3], [2, 1]], // prettier-ignore
  wags: 0.9,
  rate: 5,
  lag: 0.9,
} as const;
/**
 * Its tail trails from it (`along`, in characters), wagging from side to side the more the further from
 * it, and turning by `bend` radians from each character to the next: marks beside the middle of a kite
 * of a `size`, in characters.
 */
export function kiteTail(size: number, along: Point, time: number, bend = 0): Mark[] {
  const [cols, rows] = TAIL.from[size]!;
  const count = TAIL.counts[size]!;
  let [col, row] = [0, 0];
  return Array.from({ length: count }, (_, k) => {
    const [cos, sin] = [Math.cos(bend * k), Math.sin(bend * k)];
    // As evenly as if characters were not taller than wide.
    const [dx, dy] = [along[0], along[1] * ASCII.tall];
    const [across, down] = [dx * cos - dy * sin, (dx * sin + dy * cos) / ASCII.tall];
    const most = Math.max(Math.abs(across), Math.abs(down)) || 1;
    const [x, y] = [across / most, down / most];
    // First to where the way out of the drawing ends.
    const by = k ? 1 : 0.5 + Math.min(cols / 2 / Math.abs(x || 1e-6), rows / 2 / Math.abs(y || 1e-6)); // prettier-ignore
    [col, row] = [col + x * by, row + y * by];
    const wag = TAIL.wags * Math.min(1, (k + 1) / 3) * Math.sin(time * TAIL.rate - k * TAIL.lag);
    const glyph = k === count - 1 ? TAIL.marks.at(-1)! : TAIL.marks[k]!;
    return { glyph, col: col - y * wag, row: row + x * wag };
  });
}

/** A thin line through `points`, in characters: whole ones, each once, from the first on. */
export function stringMarks(points: readonly Point[]): Mark[] {
  const marks: Mark[] = [];
  for (let i = 1; i < points.length; i++) {
    const [[ax, ay], [bx, by]] = [points[i - 1]!, points[i]!];
    const [dx, dy] = [bx - ax, by - ay];
    const flat = Math.abs(dx) >= Math.abs(dy);
    const [from, to, way] = flat ? [ax, bx, Math.sign(dx)] : [ay, by, Math.sign(dy)];
    const [first, last] = [Math.floor(from), Math.floor(to)];
    for (let n = 0; n <= Math.abs(last - first); n++) {
      const at = first + n * way;
      // Where it crosses the middle of that column or row, as far as this stretch goes.
      const t = from === to ? 0 : Math.min(1, Math.max(0, (at + 0.5 - from) / (to - from)));
      const [col, row] = flat ? [at, Math.floor(ay + dy * t)] : [Math.floor(ax + dx * t), at];
      const before = marks.at(-1);
      if (before?.col === col && before.row === row) continue;
      let glyph = dx * dy < 0 ? '/' : '\\';
      if (Math.abs(dx) < Math.abs(dy) * 0.45) glyph = '|';
      else if (Math.abs(dy) < Math.abs(dx) * 0.45) {
        // Nearly level, it shows how high in its character it is.
        const down = ay + dy * t - row;
        glyph = down < 0.33 ? "'" : down < 0.67 ? '-' : '.';
      }
      marks.push({ glyph, col, row });
    }
  }
  return marks;
}

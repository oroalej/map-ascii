import type { Act } from '../act';
import { artsOf } from '../../drawings/stamps';
import { clamp, ease, mix, On, type Ink, type Paints, type Stage } from '../stage';

/**
 * A dog as in a picture book: large, and from its side. It swims with its back at the surface,
 * trots with its head and its back in the same place, and sits.
 */
const DRAWN = String.raw`
$ swims
                    .--._     :                     lllll    
                   /###o#\__  :                    lllphplll 
                   \\##%###@) :                    ccppppppfl
 ,                 ,\#%#==-'  :  p                 pcppdssd  
 \\   ,,#####%%####%##%##%'   :  pp   llllllllllllllppppd    
~-'#%#%##%#######%##%%=~-~    : aapppppppppppppppppppdaaaa   
 ~~=-~=#%=-~=##=~=~%=~-~ ~    :  aaaaaddaaaaaddaaaadaaaa a   
-
                    .--._     :                     lllll    
                   /###o#\__  :                    lllphplll 
                   \\##%###@) :                    ccppppppfl
 .                 ,\#%#==-'  :  p                 pcppdssd  
 \\_  ,,%####%#####%#%##%'    :  ppp  llllllllllllllppppd    
-~'#%##%##%######%##%%~=-~~   : aapppppppppppppppppppdaaaaa  
  ~=~-~##=~-=#%=~-~=%~=-~ ~   :   aaaaaddaaaaddaaaaadaaaaa a 
$ trots
                    .--._     :                     lllll    
 _                 /###o#\__  :  l                 lllphplll 
 \\                \\##%###@) :  pp                ccppppppfl
  \\,________,,,,,,,\#%#==-'  :   pplllllllllllllllpcppdssd  
   '#%%###########%##%##'     :    llpppppppppppppppppppd    
    ##%##########%##%##'      :     ppppppppppppppppppdd     
    %##%#""'"""""##%#%#       :     ppppdddddddddppppdd      
   /#/ \#\       |#| \#\      :    ppp ddd       ppp ddd     
   ""   ""       ""   ""      :    pp   dd       pp   dd     
-
                    .--._     :                     lllll    
                   /###o#\__  :                    lllphplll 
,_                 \\##%###@) : ll                 ccppppppfl
 \\\,________,,,,,,,\#%#==-'  :  ppplllllllllllllllpcppdssd  
   '#%%###########%##%##'     :    llpppppppppppppppppppd    
    ##%##########%##%##'      :     ppppppppppppppppppdd     
    %##%#""'"""""##%#%#       :     ppppdddddddddppppdd      
     |#/#|        \#|#/       :      pppdd        dpppd      
     "" ""         """        :      pp dd         ppd       
$ sits
                    .--._     :                     lllll    
                   /###o#\__  :                    lllphplll 
                   \\##%###@) :                    ccppppppfl
                   ,\#%#==-'  :                    pcppdssd  
                ,#%##%##'     :                 llpppppd     
              ,##%####%#      :               llpppppppd     
            ,###%####%##      :             lllppppppppd     
  _,       /####%##|#%##      :   ll       llppppppdpppd     
   \\=%%###%#####%#|#||#|     :    ppppppppppppppppdppdpp    
    '"""""""""""""""""""      :     dddddddddddddddddddd     
-
                    .--._     :                     lllll    
                   /###o#\__  :                    lllphplll 
                   \\##%###@) :                    ccppppppfl
                   ,\#%#=-'   :                    pcppddd   
 .              ,#%##%##'     :  l              llpppppd     
 \\           ,##%####%#      :  pp           llpppppppd     
  \\        ,###%####%##      :   pp        lllppppppppd     
   \\      /####%##|#%##      :    pp      llppppppdpppd     
    '\%%###%#####%#|#||#|     :     pppppppppppppppdppdpp    
      '"""""""""""""""""      :       dddddddddddddddddd     
`;
const ARTS = artsOf<'swims' | 'trots' | 'sits'>(DRAWN.slice(0, -1));

const WATER: Ink = 0x5aa8e4,
  FOAM: Ink = 0xe4f4ff,
  WONDER: Ink = 0xffe9a8;
const COAT: Paints = { paint: 0xe0a860, accent: WATER, crown: 0x9a6238 };

/** How fast it swims and wades, m/s. */
const SPEED = 7.4;
/** Seconds in which it comes up, shakes itself, and stands before it sits down. */
const RISES = 1.8,
  SHAKES = 1.5,
  STANDS = 0.5;
/** For so long before it is there it has ground under its feet, s. */
const WADES = 1.8;
/** Rows of the drawing that are above the water when it swims. */
const ABOVE = 5;
/** How far the light round it goes, m. */
const SHINE = 26;

/**
 * A dog that comes up out of the water where its path begins, in rings of light, swims along it,
 * climbs out, shakes itself, and sits down at its end to look back.
 */
export const dog: Act<'dog'> = (stage, { path }, time, seed) => {
  const route = stage.route(path);
  const up = stage.still ? 1 : clamp(time / RISES);
  const arrives = RISES * 0.6 + route.length / SPEED;
  const gone = Math.min(route.length, Math.max(0, time - RISES * 0.6) * SPEED);
  const { x, y } = route.after(gone);
  if (!stage.sees(x, y, stage.wide * 40)) return;
  const left = route.after(route.length).x < route.after(0).x;
  const turn = left ? 1 : 0;

  rings(stage, route.after(0), time);
  stage.glow(x, y - stage.tall * 2, SHINE, WONDER, 0.35 * up);
  const show = (name: keyof typeof ARTS, step: number, dx = 0) =>
    draw(stage, x + dx, y, name, step, turn);
  if (time < arrives) {
    if (up < 1) return surfaces(stage, x, y, up, turn);
    wake(stage, x, y, left, gone, seed);
    if (time > arrives - WADES) wades(stage, x, y, turn);
    else swims(stage, x, y, turn);
    return;
  }
  const since = time - arrives;
  if (since < SHAKES) {
    show('trots', 0, (stage.beat(14) & 1 ? 1 : -1) * stage.wide);
    drops(stage, x, y, since / SHAKES, seed);
  } else if (since < SHAKES + STANDS) show('trots', 0);
  // It looks back the way it came, and wags its tail, but for a rest now and then.
  else
    draw(
      stage,
      x,
      y,
      'sits',
      stage.dice(stage.beat(0.4), 1) < 0.75 ? stage.beat(3.2) & 1 : 0,
      1 - turn,
    );
};

/** One of its drawings, the water at the same height in each, or the `rows` of it from the top. */
function draw(
  stage: Stage,
  x: number,
  y: number,
  name: keyof typeof ARTS,
  step: number,
  turn: number,
  [from, to]: readonly [number, number] = [0, Infinity],
  on = 0,
  bare = on > 0,
) {
  const drawing = ARTS[name][0]![step]!.slice(from, to);
  const middle = from + drawing.length / 2 - ABOVE;
  stage.art(`dog-${name}/${step}/${from}-${to}`, drawing, x, y + middle * stage.tall, COAT, { turn, on, bare }); // prettier-ignore
}

/** Its back at the surface, in ripples. */
function swims(stage: Stage, x: number, y: number, turn: number) {
  const step = stage.beat(3) & 1;
  draw(stage, x, y, 'swims', step, turn, [ABOVE + 1, Infinity], On.water);
  draw(stage, x, y, 'swims', step, turn, [0, ABOVE + 1], 0, true);
}

/** Out of the water: its legs show where it has reached the land. */
function wades(stage: Stage, x: number, y: number, turn: number) {
  const step = stage.beat(5) & 1;
  draw(stage, x, y, 'trots', step, turn, [ABOVE, Infinity], On.land);
  draw(stage, x, y, 'trots', step, turn, [0, ABOVE], 0, true);
}

/** Only its head at first, then its back: what is still under water isn't drawn. */
function surfaces(stage: Stage, x: number, y: number, up: number, turn: number) {
  const rows = Math.max(1, Math.round(ease(0, 1, up) * ARTS.swims[0]![0]!.length));
  const under = Math.max(0, ABOVE + 1 - rows) * stage.tall;
  draw(stage, x, y + under, 'swims', stage.beat(3) & 1, turn, [0, rows], On.water);
}

/** Rings that go out over the water from where it came up, golden at first. */
function rings(stage: Stage, { x, y }: { x: number; y: number }, time: number) {
  const { wide, tall } = stage;
  for (let k = 0; k < 4; k++) {
    const age = (time - k * 0.7) / 3.6;
    if (age <= 0 || age >= 1) continue;
    const reach = (4 + 34 * age) * wide;
    const steps = Math.ceil((reach / wide) * 5);
    for (let i = 0; i < steps; i++) {
      const turn = (i / steps) * Math.PI * 2;
      const [col, row] = [Math.floor((x + Math.cos(turn) * reach) / wide), Math.floor((y + Math.sin(turn) * reach * 0.55) / tall + 1)]; // prettier-ignore
      if (stage.grain(col, row, 85) < age * 0.8) continue;
      const flat = Math.abs(Math.sin(turn)) > 0.55;
      const glyph = flat ? '=' : Math.cos(turn) * Math.sin(turn) > 0 ? '/' : '\\';
      stage.set(col, row, glyph, mix(mix(WONDER, FOAM, age), WATER, age * 0.7), On.water);
    }
  }
}

/** The water parts behind it in two lines, and is ruffled in between. */
function wake(stage: Stage, x: number, y: number, left: boolean, gone: number, seed: number) {
  const { wide, tall } = stage;
  const back = left ? 1 : -1;
  const long = Math.min(34, gone / wide);
  for (let i = 6; i < long + 6; i++) {
    const age = i / 40;
    for (const side of [-1, 1]) {
      const [col, row] = [Math.floor(x / wide + back * (i + 5)), Math.floor(y / tall + 1 + side * (0.6 + i * 0.13))]; // prettier-ignore
      if (stage.dice(i * 2 + side + stage.beat(4) * 3 + seed, 7) < age) continue;
      stage.set(col, row, i % 3 ? '~' : '=', mix(FOAM, WATER, age), On.water);
    }
  }
}

/** What it shakes off flies to all sides. */
function drops(stage: Stage, x: number, y: number, share: number, seed: number) {
  for (let n = 0; n < 34; n++) {
    const age = share * 1.6 - stage.dice(seed * 64 + n, 8) * 0.6;
    if (age <= 0 || age >= 1) continue;
    const turn = stage.dice(seed * 64 + n, 9) * Math.PI * 2;
    const far = (8 + 13 * age) * stage.wide;
    const falls = Math.sin(age * Math.PI) * 3 * stage.tall;
    stage.mark(x + Math.cos(turn) * far, y + Math.sin(turn) * far * 0.6 - falls, "*o'."[Math.floor(age * 4)]!, mix(FOAM, WATER, age)); // prettier-ignore
  }
}

/**
 * The animals of the scenes: drawn by hand from above, as large as those of the map and the people
 * of a scene (people.ts), and at last a mark each. Written as in drawings/stamps.ts: a size after each `=`,
 * a step after each `-`, as many facing right as up the screen, and as up and to the right. Dogs
 * and birds are the map's own.
 */
import type { SceneAnimal } from '@atlas/shared';
import { ARTS, artsOf, type Art } from '../drawings/stamps';
import { facingOf, isGone, stepsOf } from './people';
import { clamp, mix, On, scaleOf, type Ink, type Paints, type Stage } from './stage';

/**
 * The steps of each: standing, one foot ahead, the other one, with its head down to eat, and for a
 * chicken with its wings out. A carabao's horns sweep back from its head like a new moon.
 */
const DRAWN = String.raw`
$ carabao
        ,==.   :         hhhh  
 ,#%##%##  \\  :  lllllllp  hh 
~###8#####%#@) : ulllppppppplcp
 '%##%##%  //  :  dddddddd  hh 
        '=="   :         hhhh  
-
        ,==.   :         hhhh  
 ,#%##%## '\\  :  lllllllp uhh 
-###8#####%#@) : ulllppppppplcp
 '%##%##%  //  :  dddddddd  hh 
  "     '=="   :   u     hhhh  
-
  _     ,==.   :   u     hhhh  
 ,#%##%##  \\  :  lllllllp  hh 
~###8#####%#@) : ulllppppppplcp
 '%##%##% ,//  :  dddddddd uhh 
        '=="   :         hhhh  
-
          ,==. :           hhhh
 ,#%##%##%  \\ :  lllllllpp  hh
~###8######%%0 : ulllppppppppdd
 '%##%##%%  // :  ddddddddd  hh
          '==" :           hhhh
-
    _@_     :     pcp    
 .=="#"==.  :  hhhplphhh 
 \\  #  //  :  hh  p  hh 
  " ,#, "   :   h lpd h  
   ##%##    :    llpdd   
   #8###    :    lpppd   
   ##%##    :    llpdd   
   '###'    :    lppdd   
     ;      :      u     
-
    _@_     :     pcp    
 .=="#"==.  :  hhhplphhh 
 \\  #  //  :  hh  p  hh 
  " ,#, "   :   h lpd h  
   ##%##.   :    llpddu  
   #8###    :    lpppd   
   ##%##    :    llpdd   
  ''###'    :   ulppdd   
     |      :      u     
-
    _@_     :     pcp    
 .=="#"==.  :  hhhplphhh 
 \\  #  //  :  hh  p  hh 
  " ,#, "   :   h lpd h  
  .##%##    :   ullpdd   
   #8###    :    lpppd   
   ##%##    :    llpdd   
   '###''   :    lppddu  
     ;      :      u     
-
     0      :      d     
 .==%#%==.  :  hhhppdhhh 
 \\  #  //  :  hh  p  hh 
  " ,#, "   :   h lpd h  
   ##%##    :    llpdd   
   #8###    :    lpppd   
   ##%##    :    llpdd   
   '###'    :    lppdd   
     ;      :      u     
-
      ,==._    :       hhhhp   
      ' \#@)   :       h pplp  
    ,####%'\\  :     llllpd hh 
   ##%###%  )) :    lllpppd  hh
  ##8###%' //  :   llpppppd hh 
  %###%#'  "   :   lppppdd  h  
  '%#%"        :   dddd        
 /             :  u            
-
      ,==._    :       hhhhp   
      ' \#@)   :       h pplp  
   .,####%'\\  :    ullllpd hh 
   ##%###%  )) :    lllpppd  hh
  ##8###%' //  :   llpppppd hh 
  %###%#'  "   :   lppppdd  h  
  '%#%" '      :   dddd  u     
 '             :  u            
-
      ,==._    :       hhhhp   
      ' \#@)   :       h pplp  
    ,####%'\\  :     llllpd hh 
   ##%###%. )) :    lllpppdu hh
 .##8###%' //  :  ullpppppd hh 
  %###%#'  "   :   lppppdd  h  
  '%#%"        :   dddd        
 /             :  u            
-
      ,==._    :       hhhhp   
      ' \%#0   :       h pppd  
    ,####%'\\  :     llllpd hh 
   ##%###%  )) :    lllpppd  hh
  ##8###%' //  :   llpppppd hh 
  %###%#'  "   :   lppppdd  h  
  '%#%"        :   dddd        
 /             :  u            
$ horse
  ,#%##,'   :   lllllpu  
~=%####=#%) : ccppppppcpp
  '%##%#'   :   dddddpu  
-
  ,#%##, '  :   lllllp u 
-=%####=#%) : ccpppppcppp
  "%##%#'   :   udddddu  
-
  "#%##,'   :   ulllllu  
~=%####=#%) : ccpppppcppp
  '%##%# '  :   ddddd u  
-
  ,#%##, '  :   lllllp u 
~=%####=%%0 : ccpppppcddd
  '%##%# '  :   ddddd  u 
-
  ^   :   l  
 '#'  :  cpc 
 ,=,  :  lcd 
 ###  :  lpd 
 ##%  :  lpd 
 '#'  :  lpd 
  ;   :   c  
-
  ^   :   l  
 '#'  :  cpc 
 ,=,  :  lcd 
"###  : ulpd 
 ##%" :  lpdu
 '#'  :  lpd 
  |   :   c  
-
  ^   :   l  
 '#'  :  cpc 
 ,=,  :  lcd 
 ###" :  lpdu
"##%  : ulpd 
 '#'  :  lpd 
  ;   :   c  
-
  0   :   d  
 '%'  :  cpc 
 ,=,  :  lcd 
 ###  :  lpd 
 ##%  :  lpd 
 '#'  :  lpd 
  ;   :   c  
-
      ,/  :       pl 
   , =%'  :    l cpd 
  ###%'   :   llpcd  
 ##%#'    :  lppdd   
/'"       : cdd      
-
      ,/  :       pl 
  ., =%'  :   ul cpd 
  ###%'   :   llpcd  
 ##%#'"   :  lppddu  
"'        : cd       
-
      ,/  :       pl 
   , =%'" :    l cpdu
 .###%'   :  ullpcd  
 ##%#'    :  lppdd   
/'"       : cdd      
-
      %0  :       pd 
   , =%'  :    l cpd 
  ###%'   :   llpcd  
 ##%#'    :  lppdd   
/'"       : cdd      
=
~###=#> : clppcpl
 '""'   :  dddd  
-
-###=#> : clppcpl
 "'"'   :  dddd  
-
 ^  :  l 
 =  :  c 
### : lpd
##% : lpd
 ;  :  c 
-
 ^  :  l 
 =  :  c 
### : lpd
%## : lpd
 |  :  c 
-
   =/ :    cl
 ##%  :  lpd 
/#'   : cpd  
-
   =/ :    cl
 #%#  :  lpd 
'#'   : cpd  
=
~##=> : clpcl
-
^ : l
# : p
# : p
-
 =/ :  cl
/#  : cp 
=
% : p
$ goat
 ,##,==  :  llllhh 
"#%###@' : upppppps
 '##'==  :  ddddhh 
-
 ,##,==  :  llllhh 
~#%###@' : upppppps
 "##'=="  :  uddddhhu
-
 ,##"==  :  lllluhh
"#%###@' : upppppps
 '##'==  :  ddddhh 
-
 ,##, == :  llll hh
"#%###%o : upppppps
 '##' == :  dddd hh
-
  @   :   p  
 "#"  :  hph 
 ,#,  :  lpd 
 ##%  :  lpd 
 '#'  :  ppd 
  "   :   u  
-
  @   :   p  
 "#"  :  hph 
",#,  : ulpd 
 ##%  :  lpd 
 '#'" :  ppdu
  '   :   u  
-
  @   :   p  
 "#"  :  hph 
 ,#," :  lpdu
 ##%  :  lpd 
"'#'  : uppd 
  "   :   u  
-
  o   :   s  
 "%"  :  hph 
 ,#,  :  lpd 
 ##%  :  lpd 
 '#'  :  ppd 
  "   :   u  
-
    =@ :     hp
  ,##" :   llph
 ###'  :  lppd 
 "#'   :  pdd  
'      : u     
-
    =@ :     hp
  ,##" :   llph
 ###'" :  lppdu
 "#'   :  pdd  
'      : u     
-
    =@ :     hp
 ",##" :  ullph
 ###'  :  lppd 
 "#'   :  pdd  
'      : u     
-
    =o :     hs
  ,##" :   llph
 ###'  :  lppd 
 "#'   :  pdd  
'      : u     
=
~##@ : uppl
-
"##@ : uppl
-
@ : l
# : p
" : u
-
@ : l
# : p
' : u
-
 @ :  l
#  : p 
-
 @ :  l
%  : p 
=
##= : lph
-
= : h
# : p
-
 = :  h
#  : p 
=
, : p
$ pig
 ,##%,"  :  llllpu 
~####8%o : uppppppp
 '%#%'"  :  ddddpu 
-
 ,##%,"  :  llllpu 
-####8%o : uppppppp
 "%#%'"  :  udddpu 
-
 "##%,"  :  ulllpu 
~####8%o : uppppppp
 '%#%'"  :  ddddpu 
-
 ,##%, " :  llll  u
~####8%. : uppppppp
 '%#%' " :  dddd  u
-
  o   :   p  
 "%"  :  upu 
 ,#,  :  lpd 
 ##%  :  lpd 
 '#'  :  ppd 
  ;   :   u  
-
  o   :   p  
 "%"  :  upu 
 ,#," :  lpdu
 ##%  :  lpd 
 '#'  :  ppd 
  |   :   u  
-
  o   :   p  
 "%"  :  upu 
",#,  : ulpd 
 ##%  :  lpd 
 '#'  :  ppd 
  ;   :   u  
-
  .   :   p  
 "%"  :  upu 
 ,#,  :  lpd 
 ##%  :  lpd 
 '#'  :  ppd 
  ;   :   u  
-
    "o :     up
  ,##" :   llpu
 ###'  :  lppd 
 "#'   :  pdd  
'      : u     
-
    "o :     up
  ,##" :   llpu
 ###'" :  lppdu
 "#'   :  pdd  
,      : u     
-
    "o :     up
 ",##" :  ullpu
 ###'  :  lppd 
 "#'   :  pdd  
'      : u     
-
    ". :     up
  ,##" :   llpu
 ###'  :  lppd 
 "#'   :  pdd  
'      : u     
=
~##o : uppl
-
-##o : uppl
-
o : l
# : p
; : u
-
o : l
# : p
| : u
-
 o :  l
#  : p 
-
 o :  l
%  : p 
=
##o : lpp
-
o : p
# : p
-
 o :  p
#  : p 
=
, : p
$ chicken
%#o : dpb
-
=#o : dpb
-
%@o : dpb
-
%#. : dpb
-
 '  :  l 
=#o : lpb
 '  :  l 
-
o : b
# : p
-
o : b
% : p
-
o : b
@ : p
-
. : b
# : p
-
 o  :  b 
=#= : lpl
 "  :  d 
-
 o :  b
#  : p 
-
 o :  b
%  : p 
-
 o :  b
@  : p 
-
 . :  b
#  : p 
-
\o :  lb
/#\ : lpl
=
#' : pb
-
' : b
# : p
-
#' : pb
=
' : p
=
. : p
$ wades
        ,==.   :         hhhh  
 ,=%###%=  \\  :  aappplaa hh 
~=%#####%=%#@) : aapppppppplcp
 '=%###%=  //  :  aadddddaa hh 
        '=="   :         hhhh  
-
          ,==. :           hhhh
 ,=%###%=~  \\ :  aappplaaa hh
~=%#####%=~%@) : aapppppppaplcp
 '=%###%=~  // :  aadddddaaa hh
          '==" :           hhhh
=
~=___\   : aalllh  
~=####)@ : aapppppl
  """/   :   aaah  
=
~##)> : appdh
=
# : p
`;

/** What flies, and what walks on the ground. */
export type Flier = 'egret' | 'bird';
export type Walker = Exclude<SceneAnimal, Flier>;

/** By name and by size, each a list, like `ARTS`; `wades` is a carabao in water. */
const BEASTS = artsOf<Exclude<Walker, 'dog'> | 'wades'>(DRAWN.slice(0, -1));

const BODIES: Readonly<Record<Walker, readonly (readonly Art[])[]>> = {
  carabao: [...BEASTS.carabao, ...ARTS.carabao.slice(1)],
  horse: BEASTS.horse,
  goat: BEASTS.goat,
  pig: BEASTS.pig,
  dog: ARTS.dog,
  chicken: BEASTS.chicken,
};
/** Their coats: the body, and then the legs; a horse's mane and tail last. */
const COATS: Readonly<Record<Walker, readonly Paints[]>> = {
  carabao: [
    { paint: 0x8f98aa, accent: 0x5a6070, crown: 0xc6ccd8 },
    { paint: 0x9a9aa4, accent: 0x60606c, crown: 0xd0ccc8 },
    { paint: 0x868ea2, accent: 0x565c6c, crown: 0xbcc4d4 },
  ],
  horse: [
    { paint: 0xb87644, accent: 0x7a5238, crown: 0x7a5236 },
    { paint: 0xd8cfc0, accent: 0x8a8478, crown: 0x9a9488 },
    { paint: 0x96603c, accent: 0x6a4630, crown: 0x5e4634 },
  ],
  goat: [
    { paint: 0xece6d8, accent: 0xa89880 },
    { paint: 0xb88a5c, accent: 0x8a6848 },
  ],
  pig: [
    { paint: 0x968a96, accent: 0x786c78 },
    { paint: 0xb09a90, accent: 0x786c78 },
  ],
  dog: [
    { paint: 0xd09a5a, crown: 0xb07a42 },
    { paint: 0xe8dcc4, crown: 0xb07a42 },
    { paint: 0xa07858, crown: 0x8a6248 },
  ],
  chicken: [{ paint: 0xd0783c }, { paint: 0xf4f0e4 }, { paint: 0xb05a34 }, { paint: 0x9aa0ac }],
};
/** Which of its drawings an animal gets: 0 is the closest, 3 a mark. */
const sizeOf = (stage: Stage) => Math.min(3, scaleOf(stage));
/** How long each is, m. */
const LONG: Readonly<Record<Walker, number>> = {
  carabao: 2.8,
  horse: 2.4,
  goat: 1.3,
  pig: 1.4,
  dog: 1,
  chicken: 0.4,
};
/** How long one is as it is drawn from so far, m: at least as long as it is. */
export const longOf = (stage: Stage, of: Walker) =>
  BODIES[of][sizeOf(stage)]![0]!.reduce(
    (most, [glyphs]) => Math.max(most, glyphs.length * stage.wide),
    LONG[of],
  );

/** What one is doing. */
export type Pose = 'stands' | 'eats' | 'flaps' | 'sits' | 'lies' | 0 | 1 | 2 | 3;
const POSES = { stands: 0, eats: 3, flaps: 4, sits: 0, lies: 0 } as const;
/** Four beats of a gait: one foot, all of them, the other foot, all of them. */
const GAIT = [1, 0, 2, 0];

const coatOf = (stage: Stage, of: Walker, n: number) =>
  COATS[of][Math.floor(stage.dice(n, 81) * COATS[of].length)]!;

/** The `n`th of the walkers, its middle at a place in m, facing `angle`. */
export function beast(
  stage: Stage,
  of: Walker,
  n: number,
  x: number,
  y: number,
  angle: number,
  pose: Pose,
  on = 0,
) {
  if (isGone(stage) || !stage.sees(x, y, longOf(stage, of))) return;
  const size = sizeOf(stage);
  const paints = coatOf(stage, of, n);
  if (pose === 'sits' || pose === 'lies') {
    // Only a dog does, and it wags its tail.
    const arts = ARTS[pose === 'sits' ? 'dog-sit' : 'dog-lie'];
    const steps = arts[size] ?? arts.at(-1)!;
    const step = stage.dice(stage.beat(1.2, stage.dice(n, 82)), 83) < 0.25 ? 1 : 0;
    const drawn = steps[step % steps.length]!;
    const turn = Math.cos(angle) < 0 ? 1 : 0;
    stage.whole(x, y, () => stage.art(`${pose}${size}/${step}`, drawn, x, y, paints, { turn, on }));
    return;
  }
  const [facing, turn] = facingOf(angle);
  const steps = stepsOf(BODIES[of][size]!, facing);
  // A dog has only its nose to the ground when it eats.
  const wants = typeof pose === 'number' ? GAIT[pose]! : of === 'dog' ? 1 : POSES[pose];
  const step = wants % steps.length;
  stage.whole(x, y, () =>
    stage.art(`${of}${size}/${facing}${step}`, steps[step]!, x, y, paints, { turn, on }),
  );
}

const WATER: Ink = 0x4f9ad8,
  FOAM: Ink = 0xd8efff;
/** Rings on the water round one that lies in it: how far they start and how far they go, m. */
const RINGS = { from: 2.1, on: 1.8, every: 4.2 };
/** A carabao in water up to its back, looking to the left or the right, and the rings round it. */
export function wader(stage: Stage, n: number, x: number, y: number, left: boolean, on: number) {
  const { wide, tall } = stage;
  if (isGone(stage) || !stage.sees(x, y, 6)) return;
  // Rings go out from it, each wearing off as it widens.
  for (let k = 0; k < 2; k++) {
    const age = (stage.time / RINGS.every + stage.dice(n, 84) + k / 2) % 1;
    const reach = RINGS.from + RINGS.on * age;
    const steps = Math.ceil((reach / wide) * 8);
    for (let i = 0; i < steps; i++) {
      const turn = (i / steps) * Math.PI * 2;
      const [dx, dy] = [Math.cos(turn) * reach, Math.sin(turn) * reach * 0.75];
      const [col, row] = [Math.floor((x + dx) / wide), Math.floor((y + dy) / tall)];
      if (stage.grain(col, row, 85) < 0.25 + 0.6 * age) continue;
      stage.set(col, row, Math.abs(dx) > reach * 0.8 ? '~' : '=', mix(FOAM, WATER, 0.35 + 0.65 * age), on); // prettier-ignore
    }
  }
  const size = sizeOf(stage);
  const steps = BEASTS.wades[size]!;
  const step = (stage.dice(n * 31 + stage.beat(0.3, stage.dice(n, 86)), 87) < 0.3 ? 1 : 0) % steps.length; // prettier-ignore
  const paints = { ...coatOf(stage, 'carabao', n), accent: WATER };
  stage.whole(
    x,
    y,
    () =>
    stage.art(`wades${size}/${step}`, steps[step]!, x, y, paints, { turn: left ? 1 : 0, bare: true }), // prettier-ignore
  );
}

/**
 * A dog that swims, seen from above: its head and a wet back, its paws that dip by turns, and the
 * water it pushes aside.
 */
export function swimmer(stage: Stage, n: number, x: number, y: number, angle: number) {
  if (isGone(stage) || !stage.sees(x, y, 6)) return;
  const { paint, crown = paint } = coatOf(stage, 'dog', n);
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  /** What is so many characters behind its nose, and beside that. */
  const put = (back: number, aside: number, glyph: string, ink: Ink) =>
    stage.mark(x - cos * back * stage.wide * 1.05 - sin * aside * stage.wide, y - sin * back * stage.tall * 0.95 + cos * aside * stage.tall, glyph, ink, On.water); // prettier-ignore
  const stroke = stage.beat(4, 0) & 1;
  for (const side of [-1, 1]) {
    put(0.4, side, side > 0 === !!stroke ? 'o' : '~', FOAM);
    put(2, side, side > 0 === !!stroke ? '~' : 'o', mix(FOAM, WATER, 0.3));
  }
  put(4, 0, '~', mix(crown, WATER, 0.6));
  put(3, 0, '%', mix(crown, WATER, 0.35));
  put(2, 0, '#', mix(paint, WATER, 0.15));
  put(1, 0, '#', paint);
  put(0, 0, '@', mix(paint, 0xffffff, 0.35));
}

/** One that stands and shakes the water off, `time` s after it came out: drops fly all round it. */
export function shaken(stage: Stage, n: number, x: number, y: number, angle: number, time: number) {
  const hard = clamp(1.2 - time / SHAKES);
  const wags = Math.round(Math.sin(time * 26)) * 0.8 * hard;
  beast(stage, 'dog', n, x, y, angle + wags, hard > 0 ? ((stage.beat(9) & 3) as 0) : 'stands');
  for (let i = 0; i < 26 && hard > 0; i++) {
    const born = (time * 2.2 + stage.dice(i, 91)) % 1;
    const turn = stage.dice(i + (stage.beat(2.2, stage.dice(i, 91)) & 255), 92) * 2 * Math.PI;
    const out = 0.7 + born * 2.4;
    stage.mark(x + Math.cos(turn) * out, y + Math.sin(turn) * out, born < 0.4 ? 'o' : born < 0.75 ? '*' : '.', mix(FOAM, WATER, born * 0.7)); // prettier-ignore
  }
}
/** For so long, s. */
export const SHAKES = 2.6;

const PLUMAGE: Readonly<Record<Flier, Paints>> = {
  egret: { paint: 0xffffff, accent: 0xffd070 },
  bird: { paint: 0xc8d2e4, accent: 0xffe0a0 },
};
/** Wing beats: up, level, down, level. */
const WINGS = [0, 1, 2, 1];

/** A bird on the ground: it looks about, and pecks. */
export function perched(
  stage: Stage,
  of: Flier,
  n: number,
  x: number,
  y: number,
  angle: number,
  smaller = 0,
) {
  if (isGone(stage)) return;
  const arts = ARTS[of === 'egret' ? 'egret-sits' : 'maya-sits'];
  const size = Math.min(arts.length - 1, sizeOf(stage) + smaller);
  const [facing, turn] = facingOf(angle);
  const steps = stepsOf(arts[size]!, facing);
  const mood = stage.dice(n * 13 + stage.beat(of === 'egret' ? 0.7 : 1.6, stage.dice(n, 88)), 89);
  const step = (mood < 0.6 ? 0 : mood < 0.75 ? 1 : mood < 0.9 ? 2 : 3) % steps.length;
  const bare = smaller > 0;
  stage.whole(x, y, () =>
    stage.art(`${of}-sits${size}/${facing}${step}`, steps[step]!, x, y, PLUMAGE[of], {
      turn,
      bare,
    }),
  );
}

/** One in the air, over the crowns of trees. */
export function flying(stage: Stage, of: Flier, n: number, x: number, y: number, angle: number) {
  if (isGone(stage) || !stage.sees(x, y, stage.wide * 4)) return;
  const arts = ARTS[of === 'egret' ? 'egret' : 'maya'];
  const size = Math.min(arts.length - 1, sizeOf(stage));
  const [facing, turn] = facingOf(angle);
  // The map's birds are drawn heading up the screen first, and then to the right.
  const steps = stepsOf(arts[size]!, facing < 2 ? 1 - facing : 2);
  const beats = stage.beat(of === 'egret' ? 6 : 10, stage.dice(n, 90)) & 3;
  const step = WINGS[beats]! % steps.length;
  stage.art(`${of}${size}/${facing}${step}`, steps[step]!, x, y, PLUMAGE[of], { turn, on: On.over, bare: true }); // prettier-ignore
}

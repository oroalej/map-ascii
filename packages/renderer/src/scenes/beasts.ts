/**
 * The animals of the scenes: drawn by hand from above, as large next to the people of a scene
 * (people.ts) as they are next to anyone. Written as in drawings/stamps.ts: a size after each `=`,
 * a step after each `-`, as many facing right as up the screen, and as up and to the right. Dogs
 * and birds are the map's own.
 */
import type { SceneAnimal } from '@atlas/shared';
import { ARTS, artsOf, type Art } from '../drawings/stamps';
import { facingOf, stepsOf } from './people';
import { clamp, mix, type Ink, type Paints, type Route, type Stage } from './stage';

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
=
      ,=.  :       hhh 
~%####%@)  : ulppppppl 
 '""""'="  :  dddddhhh 
-
      ,=.  :       hhh 
-%####%@)  : ulppppppl 
 ""'"'"="  :  uddddhhh 
-
 .=@=. :  hhphh
 " # " :  h p h
  ##%  :   lpd 
  ###  :   lpd 
   ;   :    u  
-
 .=@=. :  hhphh
 " # " :  h p h
  ##%  :   lpd 
  ###  :   lpd 
   |   :    u  
-
   .=@  :    hhl 
  ##%") :   lpdhh
 ##%'   :  lppd  
'""     : uddd   
-
   .=@  :    hhl 
  ##%") :   lpdhh
 ##%'   :  lppd  
,""     : uddd   
$ horse
                :                
  ,###%%#, "    :   llllllp u    
~=%#######=#%)  : ccpppppppcpppl 
  '%##%%#' "    :   dddddddd u   
                :                
-
                :                
  ,###%%#, "    :   llllllp u    
-=%#######=#%)  : ccpppppppcpppl 
  '%##%%#' "    :   dddddddd u   
   "            :    u           
-
   "            :    u           
  ,###%%#, "    :   llllllp u    
~=%#######=#%)  : ccpppppppcpppl 
  '%##%%#' "    :   dddddddd u   
                :                
-
                :                
  ,###%%#,  "   :   llllllp  u   
~=%#######=%%0  : ccpppppppcpddd 
  '%##%%#'  "   :   dddddddd  u  
                :                
-
   ^    :    l   
   %    :    p   
  '#'   :   cpc  
  ,=,   :   lcd  
  ###   :   lpd  
  ###   :   lpd  
  %#%   :   lpd  
  '#'   :   lpd  
   =    :    c   
   ;    :    c   
-
   ^    :    l   
   %    :    p   
  '#'   :   cpc  
  ,=,   :   lcd  
 "###   :  ulpd  
  ###   :   lpd  
  %#%"  :   lpdu 
  '#'   :   lpd  
   =    :    c   
   |    :    c   
-
   ^    :    l   
   %    :    p   
  '#'   :   cpc  
  ,=,   :   lcd  
  ###"  :   lpdu 
  ###   :   lpd  
 "%#%   :  ulpd  
  '#'   :   lpd  
   =    :    c   
   ;    :    c   
-
   0    :    d   
  %%%   :   dpd  
  '#'   :   cpc  
  ,=,   :   lcd  
  ###   :   lpd  
  ###   :   lpd  
  %#%   :   lpd  
  '#'   :   lpd  
   =    :    c   
   ;    :    c   
-
         ,/  :          pl 
      , =%'  :       l cpd 
    ,##%%'   :     lllpcd  
   ####%'    :    llppd    
   %##%'     :    ppdd     
  /'"        :   cdd       
 /           :  c          
-
         ,/  :          pl 
      , =%'  :       l cpd 
   .,##%%'   :    ulllpcd  
   ####%'    :    llppd    
   %##%'"    :    ppdd u   
  /'"        :   cdd       
 '           :  c          
-
         ,/  :          pl 
      , =%'  :       l cpd 
    ,##%%'"  :     lllpcd u
  .####%'    :   ullppd    
   %##%'     :    ppdd     
  /'"        :   cdd       
 /           :  c          
-
         %0  :          pd 
      , =%'  :       l cpd 
    ,##%%'   :     lllpcd  
   ####%'    :    llppd    
   %##%'     :    ppdd     
  /'"        :   cdd       
 /           :  c          
=
~####=#> : clpppcpl
 '""'    :  dddd   
-
-####=#> : clpppcpl
 "''"    :  dddd   
-
  ^  :   l  
  =  :   c  
 ### :  lpd 
 ##% :  lpd 
  ;  :   c  
-
  ^  :   l  
  =  :   c  
 ### :  lpd 
 ##% :  lpd 
  |  :   c  
-
    =/ :     cl
  ##%' :   lpd 
 ##%   :  lpd  
/"     : cd    
-
    =/ :     cl
  ##%' :   lpd 
 ##%   :  lpd  
'"     : cd    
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
      ,=.  :       hhh 
~=%##%#@)  : aappppppl 
 '=""='="  :  aaaaahhh 
`;

/** What flies, and what walks on the ground. */
export type Flier = 'egret' | 'bird';
export type Walker = Exclude<SceneAnimal, Flier | 'snake'>;

/** By name and by size, each a list, like `ARTS`; `wades` is a carabao in water. */
const BEASTS = artsOf<Exclude<Walker, 'dog'> | 'wades'>(DRAWN.slice(0, -1));

const BODIES: Readonly<Record<Walker, readonly (readonly Art[])[]>> = {
  carabao: [...BEASTS.carabao, ...ARTS.carabao.slice(2)],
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
/** From how many meters a character on they are a size smaller, like people. */
const SIZES = [1.8, 2.9, 6];
const sizeOf = (stage: Stage) => SIZES.filter((from) => stage.wide >= from).length;
/** How long each is as drawn from close by, in characters. */
export const LONG: Readonly<Record<Walker, number>> = {
  carabao: 14,
  horse: 14,
  goat: 8,
  pig: 8,
  dog: 8,
  chicken: 3,
};
/** How much shorter that is for each of `SIZES`. */
export const shareOf = (stage: Stage) => [1, 0.7, 0.45, 0.2][sizeOf(stage)]!;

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
  if (!stage.sees(x, y, stage.wide * LONG[of])) return;
  const size = sizeOf(stage);
  const paints = coatOf(stage, of, n);
  if (pose === 'sits' || pose === 'lies') {
    // Only a dog does, and it wags its tail.
    const arts = ARTS[pose === 'sits' ? 'dog-sit' : 'dog-lie'];
    const steps = arts[size] ?? arts.at(-1)!;
    const step = stage.dice(stage.beat(1.2, stage.dice(n, 82)), 83) < 0.25 ? 1 : 0;
    const drawn = steps[step % steps.length]!;
    stage.art(`${pose}${size}/${step}`, drawn, x, y, paints, { turn: Math.cos(angle) < 0 ? 1 : 0, on }); // prettier-ignore
    return;
  }
  const [facing, turn] = facingOf(angle);
  const drawings = BODIES[of][size] ?? BODIES[of].at(-1)!;
  const steps = stepsOf(drawings, facing);
  // A dog has only its nose to the ground when it eats.
  const wants = typeof pose === 'number' ? GAIT[pose]! : of === 'dog' ? 1 : POSES[pose];
  const step = wants % steps.length;
  stage.art(`${of}${size}/${facing}${step}`, steps[step]!, x, y, paints, { turn, on });
}

const WATER: Ink = 0x4f9ad8,
  FOAM: Ink = 0xd8efff;
/** A carabao in water up to its back, looking to the left or the right, and the rings round it. */
export function wader(stage: Stage, n: number, x: number, y: number, left: boolean, on: number) {
  const [wide, tall] = [stage.wide, stage.tall];
  if (!stage.sees(x, y, wide * 16)) return;
  const size = Math.min(1, sizeOf(stage));
  // Rings go out from it, each wearing off as it widens.
  const every = 4.2;
  for (let k = 0; k < 2; k++) {
    const age = (stage.time / every + stage.dice(n, 84) + k / 2) % 1;
    const reach = (7 + 6 * age) * shareOf(stage);
    const steps = Math.ceil(reach * 4);
    for (let i = 0; i < steps; i++) {
      const turn = (i / steps) * Math.PI * 2;
      const [dx, dy] = [Math.cos(turn) * reach * 1.3, Math.sin(turn) * reach * 0.42];
      const [col, row] = [Math.floor(x / wide + dx), Math.floor(y / tall + dy)];
      if (stage.grain(col, row, 85) < 0.25 + 0.6 * age) continue;
      stage.set(col, row, Math.abs(dx) > reach * 1.1 ? '~' : '=', mix(FOAM, WATER, 0.35 + 0.65 * age), on); // prettier-ignore
    }
  }
  const steps = BEASTS.wades[size]!;
  const step = stage.dice(n * 31 + stage.beat(0.3, stage.dice(n, 86)), 87) < 0.3 ? 1 : 0;
  stage.art(
    `wades${size}/${step}`,
    steps[step % steps.length]!,
    x,
    y,
    { ...coatOf(stage, 'carabao', n), accent: WATER },
    { turn: left ? 1 : 0, bare: true },
  );
}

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
  const arts = ARTS[of === 'egret' ? 'egret-sits' : 'maya-sits'];
  const size = Math.min(arts.length - 1, sizeOf(stage) + smaller);
  const [facing, turn] = facingOf(angle);
  const steps = stepsOf(arts[size]!, facing);
  const mood = stage.dice(n * 13 + stage.beat(of === 'egret' ? 0.7 : 1.6, stage.dice(n, 88)), 89);
  const step = (mood < 0.6 ? 0 : mood < 0.75 ? 1 : mood < 0.9 ? 2 : 3) % steps.length;
  stage.art(`${of}-sits${size}/${facing}${step}`, steps[step]!, x, y, PLUMAGE[of], {
    turn,
    bare: smaller > 0,
  });
}

/** One in the air. */
export function flying(stage: Stage, of: Flier, n: number, x: number, y: number, angle: number) {
  if (!stage.sees(x, y, stage.wide * 4)) return;
  const arts = ARTS[of === 'egret' ? 'egret' : 'maya'];
  const size = Math.min(arts.length - 1, sizeOf(stage));
  const [facing, turn] = facingOf(angle);
  // The map's birds are drawn heading up the screen first, and then to the right.
  const steps = stepsOf(arts[size]!, facing < 2 ? 1 - facing : 2);
  const beats = stage.beat(of === 'egret' ? 6 : 10, stage.dice(n, 90)) & 3;
  const step = WINGS[beats]! % steps.length;
  stage.art(`${of}${size}/${facing}${step}`, steps[step]!, x, y, PLUMAGE[of], { turn, bare: true });
}

/** Its scales, from the spine to its sides, and the pattern along its back. */
const SCALES: readonly Ink[] = [0x7fe08a, 0x2f9a5a, 0x1c6a48];
const DIAMOND: Ink = 0xf2d45a;
const TONGUE: Ink = 0xff5a4a;
/**
 * How long a snake is, how far its body and its head reach to each side, how far it is from one
 * bend to the next and how far they swing out, all in characters.
 */
const SNAKE = { long: 58, broad: 2.3, head: 3.4, bend: 21, swings: 5 };

/**
 * A great snake that winds its way along, its head `gone` m from the start: thick in the middle and
 * thin to its tail.
 */
export function snake(stage: Stage, route: Route, gone: number) {
  const { wide } = stage;
  const long = SNAKE.long * wide;
  /** Where its spine is, `back` m behind its head: every part follows the one ahead of it. */
  const spine = (back: number) => {
    const { x, y, angle } = route.after(gone - back);
    const swing =
      Math.sin(((gone - back) / (SNAKE.bend * wide)) * Math.PI * 2) *
      SNAKE.swings *
      wide *
      (0.35 + 0.65 * clamp(back / (long * 0.25)));
    return [x - Math.sin(angle) * swing, y + Math.cos(angle) * swing] as const;
  };
  const step = wide * 0.45;
  for (let back = long; back >= 0; back -= step) {
    const share = back / long;
    const [x, y] = spine(back);
    const [px, py] = spine(back + step);
    const angle = Math.atan2(y - py, x - px);
    // A neck behind the head, and then as broad as it gets.
    const half = SNAKE.broad * wide * (share < 0.07 ? 0.75 : 1) * Math.min(1, (1 - share) * 2.2);
    const count = Math.max(1, Math.round((2 * half) / (wide * 0.8)));
    const band = ((((gone - back) / wide) % 6) + 6) % 6;
    for (let i = 0; i <= count; i++) {
      const v = (i / count - 0.5) * 2;
      const [cx, cy] = [x - Math.sin(angle) * v * half, y + Math.cos(angle) * v * half];
      const off = Math.abs(v);
      const marked = Math.abs(band - 3) < 1.6 - off * 1.6;
      const ink = marked ? DIAMOND : off < 0.5 ? SCALES[0]! : v < 0 ? SCALES[1]! : SCALES[2]!;
      stage.mark(cx, cy, marked ? '8' : off < 0.5 ? '#' : '%', ink);
    }
  }
  // The head, wider than its neck, two eyes, and a tongue that flicks.
  const [x, y] = spine(0);
  const [bx, by] = spine(wide * 2);
  const angle = Math.atan2(y - by, x - bx);
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const at = (u: number, v: number) =>
    [x + (cos * u - sin * v) * wide, y + (sin * u + cos * v) * wide] as const;
  for (let u = -2; u <= 5; u += 0.5) {
    const half = SNAKE.head * Math.sqrt(1 - ((u - 1) / 4.4) ** 2);
    for (let v = -half; v <= half; v += 0.5)
      stage.mark(...at(u, v), '#', v < 0 ? mix(SCALES[0]!, 0xffffff, 0.2) : SCALES[0]!);
  }
  for (const v of [-0.55, 0.55]) stage.mark(...at(2, v * SNAKE.head), '@', 0xffe27a);
  if (stage.dice(stage.beat(2.2), 91) < 0.55) {
    stage.mark(...at(6, 0), '=', TONGUE);
    stage.mark(...at(7, 0), '=', TONGUE);
    for (const v of [-1, 1]) stage.mark(...at(8.2, v), v < 0 ? "'" : ',', TONGUE);
  }
}

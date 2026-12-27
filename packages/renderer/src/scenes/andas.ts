/**
 * What people carry between them on poles or on their shoulders, from above: the platform with the
 * crowned statue among flowers and candles, somebody ill on a litter, and a coffin under its flag.
 * Drawn by hand like whoever walks beside it (drawings/stamps.ts), and as large.
 */
import { artsOf } from '../drawings/stamps';
import { facingOf, isGone, leaves } from './people';
import { scaleOf, type Paints, type Stage } from './stage';

const DRAWN = String.raw`
$ image
----#=#=#=#=#=#---- : uuuuaaaaaaaaaaauuuu
    =*&%###%&*=     :     aLchppphcLa    
    #%&#(@)#&%#     :     ahcpbbbpcha    
    =*%&###&%*=     :     aLhcppphcLa    
----#=#=#=#=#=#---- : uuuuaaaaaaaaaaauuuu
-
|     | : u     u
|     | : u     u
#=#=#=# : aaaaaaa
=*%&%*= : aLhchLa
#&###&# : acpppca
=%(@)%= : ahbbbha
#&###&# : acpppca
=*%&%*= : aLhchLa
#=#=#=# : aaaaaaa
|     | : u     u
|     | : u     u
-
            /     :             u     
          .//     :           auu     
        /=#=      :         aaaa      
       #*%&#\ //  :        aLhcaa uu  
     /=&###%=//   :      aacppphauu   
   /#*%(@)%*#/    :    aaLhbbbhLaa    
  //=%###&=/      :   uuahpppcaa      
 // \#&%*#        :  uu aachLa        
     =#=/         :      aaaa         
    //.           :     uua           
    /             :     u             
=
--#=#=#=#-- : uuaaaaaaauu
  =*(@)*=   :   aLbbbLa  
--#=#=#=#-- : uuaaaaaaauu
-
|   | : u   u
#=#=# : aaaaa
=*%*= : aLhLa
#(@)# : abbba
=*%*= : aLhLa
#=#=# : aaaaa
|   | : u   u
-
       /    :        u   
     /#=//  :      aaauu 
   /=*%#\   :    aaLhaa  
  /#(@)#/   :   aabbbaa  
  \#%*=/    :   aahLaa   
 //=#/      :  uuaaa     
   /        :    u       
=
=#%*%#= : uaLhLau
 #(@)#  :  abbba 
=#%*%#= : uaLhLau
-
|   | : u   u
#%*%# : aLhLa
#(@)# : abbba
#%*%# : aLhLa
|   | : u   u
-
  #%*#/ :   aLhau
 #(@)#  :  abbba 
/#*%#   : uahLa  
=
 #%#  :  aLa 
#%@%# : apbpa
 #%#  :  aLa 
-
#%# : aLa
%@% : pbp
%#% : php
#%# : aLa
-
 #%#  :  aLa 
#%@%# : apbpa
 #%#  :  aLa 
=
@ : b
$ coffin
/###=*\ : pppphbh
\###=*/ : aaaahbh
-
/^\ : hhh
#*# : hbh
##% : ppa
##% : ppa
\#/ : ppa
-
   /=\ :    hhh
  ##*/ :   pphb
 ###/  :  ppaa 
 \#/   :  paa  
=
[#%*] : ppabh
-
/*\ : hbh
##% : ppa
\#/ : ppa
-
 /*\ :  hbh
/##/ : ppaa
\#/  : paa 
=
[#* : ppb
-
* : b
# : p
-
 * :  b
#  : p 
=
# : p
$ litter
=#%%%#@= : tapppast
-
| | : t t
|@| : tst
|#| : tat
|%| : tpt
|%| : tpt
| | : t t
-
   //  :    tt 
  /@/  :   tst 
 /%/   :  tpt  
/%/    : tpt   
//     : tt    
=
=%%@= : tppst
-
|@| : tst
|%| : tpt
|%| : tpt
-
  /@ :   ts
 /%/ :  tpt
/%/  : tpt 
=
=%@= : tpst
-
@ : s
% : p
-
 @ :  s
%  : p 
=
% : p
`;
const ARTS = artsOf<Exclude<Burden, 'icon'>>(DRAWN.slice(0, -1));

/** `icon`: a painted image in a frame, on a platform like the statue's. */
export type Burden = 'image' | 'icon' | 'coffin' | 'litter';
/**
 * How it is painted; how long it is with its poles, and how broad, m; and how far its candles light
 * the ground.
 */
const BURDENS: Readonly<
  Record<Burden, { paints: Paints; long: number; broad: number; light: number }>
> = {
  // A blue mantle and a gilded platform; and pink flowers between white ones.
  image: { paints: { paint: 0x6fa0ff, accent: 0xe0a030, crown: 0xff8fb4 }, long: 5.6, broad: 2.4, light: 5 }, // prettier-ignore
  // A dark painting among white flowers and red ones.
  icon: { paints: { paint: 0xd8604a, accent: 0xe8c060, crown: 0xf4f0e6 }, long: 5.6, broad: 2.4, light: 5 }, // prettier-ignore
  // Somebody ill under a blanket, on a cloth between two poles.
  litter: { paints: { paint: 0xe8dcc0, accent: 0xc8a878 }, long: 2.4, broad: 1, light: 0 },
  coffin: { paints: { paint: 0x4f7fe8, accent: 0xe04a4a }, long: 2.2, broad: 1, light: 0 },
};

/** Draws what they carry with its middle at a place, heading `angle`; `bare`, on the deck of a boat. */
export function burden(
  stage: Stage,
  of: Burden,
  x: number,
  y: number,
  angle: number,
  bare = false,
  /** Who walks with it on their shoulders, if somebody does. */
  who?: string,
) {
  const { paints, light } = BURDENS[of];
  if (!stage.sees(x, y, 6) || (!light && isGone(stage))) return;
  if (light) stage.glow(x, y, light, 0xffc060, 0.22 + 0.4 * stage.night);
  const drawing = of === 'icon' ? 'image' : of;
  const size = Math.min(scaleOf(stage), ARTS[drawing].length - 1);
  const steps = ARTS[drawing][size]!;
  const [facing, turn] = facingOf(angle);
  const at = steps.length > 1 ? facing : 0;
  const turned = steps.length > 1 ? turn : 0;
  const { walkers } = stage;
  if (who !== undefined && walkers?.takes) {
    // The map draws it between its characters, as it does those who carry it.
    const { paint, accent = paint, crown = paint } = paints;
    walkers.add(who, { x, y, angle, figure: { key: drawing, sizes: ARTS[drawing] }, colors: [paint, accent, crown], high: true }); // prettier-ignore
    leaves(stage, `${drawing}${size}/${at}`, steps[at]!, x, y, 0, turned);
    return;
  }
  stage.art(`${drawing}${size}/${at}`, steps[at]!, x, y, paints, { turn: turned, bare }); // prettier-ignore
}

/** What each of those who carry it takes, for each size, in characters: abreast of it, and from one to the next. */
const ABREAST = [
    [5, 3],
    [4, 3],
    [3, 2],
    [1, 1],
  ] as const,
  NEXT = [
    [5, 2],
    [4, 2],
    [3, 2],
    [1, 1],
  ] as const;
const sizeOf = (stage: Stage) => Math.min(3, scaleOf(stage));
/** From one of them to the next along their way, m. */
function pitchOf(stage: Stage, angle: number) {
  const [across, down] = NEXT[sizeOf(stage)]!;
  return Math.hypot(Math.cos(angle) * across * stage.wide, Math.sin(angle) * down * stage.tall);
}

/** How long it is with those who carry it, m. */
export const spanOf = (stage: Stage, of: Burden, count: number, angle: number) =>
  Math.max(BURDENS[of].long, (Math.ceil(count / 2) + 0.5) * pitchOf(stage, angle));

/**
 * Where the `n`th of `count` who carry it walks: half on either side of it, and one left over behind.
 * They are whole characters off its middle, or they would come and go beside it.
 */
export function bearerAt(
  stage: Stage,
  of: Burden,
  [n, count]: readonly [number, number],
  { x, y, angle }: { x: number; y: number; angle: number },
): [number, number] {
  const [across, down] = ABREAST[sizeOf(stage)]!;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const files = count >> 1;
  const last = n >= files * 2;
  const body = Math.hypot(sin * across * stage.wide, cos * down * stage.tall);
  const side = last ? 0 : ((n & 1 ? 1 : -1) * (BURDENS[of].broad + body)) / 2;
  const back = (last ? files : n >> 1) - (files - 1) / 2;
  const along = -back * pitchOf(stage, angle);
  const whole = (off: number, unit: number) => Math.sign(off) * Math.round(Math.abs(off) / unit) * unit; // prettier-ignore
  return [x + whole(cos * along - sin * side, stage.wide), y + whole(sin * along + cos * side, stage.tall)]; // prettier-ignore
}

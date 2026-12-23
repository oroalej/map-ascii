/**
 * What the people of a scene wear, carry and do that the map's own don't: drawn by hand from above,
 * laid over them round the same middle, and written as in drawings/stamps.ts: a size after each
 * `=`, a step after each `-`, first facing right, then up, then up and to the right.
 */
import type { Art } from '../drawings/stamps';

const DRAWN = String.raw`
$ robe
 ##   :  pp  
%#@=  : dpcs 
 ##   :  pp  
-
 ##-  :  pps 
##@   : dpc  
 ##   :  pp  
-
      :      
(#@#) : lpcpl
 %##  :  dpd 
-
      :      
(#@#) : lpcpl
 ##%  :  dpd 
-
 ##/  :  ppl 
 #@#  :  pcp 
%##   : dpp  
-
 ##   :  pp  
 #@#/ :  pcpl
##%   : dpd  
=
  #   :   p  
%#@-  : dpcs 
  #   :   p  
-
  #   :   p  
##@   : dpc  
  #   :   p  
-
    :    
#@# : pcp
%#  : dd 
-
    :    
#@# : pcp
 #% :  dd
-
 #/ :  pl
#@# : pcp
%#  : dp 
-
 #  :  p 
#@# : pcp
#%  : pd 
=
 #  :  p 
#@  : dc 
 #  :  p 
-
    :    
#@# : pcp
 #  :  d 
-
 #  :  p 
#@# : pcp
#   : d  
$ kneels
  #   :   p  
==@-  : uucs 
  #   :   p  
-
      :      
 #@#  :  pcp 
 "="  :  uuu 
-
  #   :   p  
 #@/  :  pcs 
"=    : uu   
=
  #   :   p  
 =@   :  uc  
  #   :   p  
-
    :    
#@# : pcp
 "  :  u 
-
 #  :  p 
#@  : pc 
"   : u  
=
    :    
=@  : uc 
    :    
-
    :    
(@) : pcp
    :    
-
    :    
/@  : pc 
    :    
$ bears
 ##-n :  ppls
=#@   : upc  
 ##-n :  ppls
-
 ##-n :  ppls
 #@=  :  pcu 
 ##-n :  ppls
-
n   n : s   s
\#@#/ : lpcpl
 "    :  u   
-
n   n : s   s
\#@#/ : lpcpl
   "  :    u 
-
  n   :   s  
 ##/n :  ppls
 #@#  :  pcp 
/##   : upp  
      :      
-
  n   :   s  
 ##/n :  ppls
 #@#  :  pcp 
 ##/  :  ppu 
      :      
=
  #-n :   pls
=#@   : upc  
  #-n :   pls
-
  #-n :   pls
 #@=  :  pcu 
  #-n :   pls
-
n   n : s   s
\#@#/ : lpcpl
 "    :  u   
-
n   n : s   s
\#@#/ : lpcpl
   "  :    u 
-
  n   :   s  
 #@#n :  pcps
 "    :  u   
-
  n   :   s  
 #@#n :  pcps
  "   :   u  
=
 #n :  ps
 @  :  c 
 #n :  ps
-
    :    
\@/ : pcp
    :    
-
 #n :  ps
#@  : pc 
    :    
$ kerchief
     ~% :      hh
 ##-n   :  ppls  
 #@     :  pc    
 ##     :  pp    
        :        
-
        :        
 ##-n%~ :  pplshh
 #@     :  pc    
 ##     :  pp    
        :        
-
~%      : hh     
 n      :  s     
 \#@#)  :  lpcpl 
        :        
        :        
-
 %~     :  hh    
 n      :  s     
 \#@#)  :  lpcpl 
        :        
        :        
-
     ~% :      hh
  ##/n  :   ppls 
  #@#   :   pcp  
   ##   :    pp  
        :        
-
     n% :      sh
  ##/ ~ :   ppl h
  #@#   :   pcp  
   ##   :    pp  
        :        
=
     ~% :      hh
   #-n  :    pls 
  #@    :   pc   
   #    :    p   
        :        
-
        :        
   #-%~ :    pshh
  #@    :   pc   
   #    :    p   
        :        
-
~%    : hh   
n     : s    
\#@#  : lpcp 
      :      
      :      
-
%~    : hh   
n     : s    
\#@#  : lpcp 
      :      
      :      
-
     ~% :      hh
   #/n  :    pls 
  #@#   :   pcp  
   #    :    p   
        :        
-
     n% :      sh
   #/ ~ :    pl h
  #@#   :   pcp  
   #    :    p   
        :        
=
  % :   h
 #  :  p 
 @  :  c 
 #  :  p 
    :    
-
    :    
 #~ :  ph
 @  :  c 
 #  :  p 
    :    
-
%   : h  
#@# : pcp
    :    
-
~   : h  
#@# : pcp
    :    
-
  % :   h
#@# : pcp
    :    
-
  ~ :   h
#@# : pcp
    :    
$ cornette
 /#   :  hh  
  #   :   h  
  O   :   h  
  #   :   h  
 \#   :  hh  
-
        :        
<##O##> : hhhhhhh
        :        
-
\#      : hh     
 ##     :  hh    
   O    :    h   
    ##  :     hh 
     #\ :      hh
=
 ^  :  h 
 O  :  h 
 v  :  h 
-
      :      
<#O#> : hhhhh
      :      
-
\#    : hh   
  O   :   h  
   #\ :    hh
=
^ : h
O : h
v : h
-
    :    
<O> : hhh
    :    
-
\   : h  
 O  :  h 
  \ :   h
$ cap
[#] : ccc
=
[#] : ccc
=
H : c
$ tassel
   '  :    b 
      :      
      :      
=
   '  :    b 
      :      
      :      
$ lance
        / :         h
       /  :        h 
      /   :       w  
          :          
          :          
          :          
          :          
-
       |  :        h 
       |  :        h 
       |  :        w 
       |  :        w 
          :          
          :          
          :          
-
        / :         h
       /  :        h 
      /   :       w  
          :          
          :          
          :          
          :          
=
       /  :        h 
      /   :       h  
     /    :      w   
          :          
          :          
          :          
          :          
-
      | :       h
      | :       h
      | :       w
      | :       w
        :        
        :        
        :        
-
       /  :        h 
      /   :       h  
     /    :      w   
          :          
          :          
          :          
          :          
=
    / :     h
   /  :    h 
      :      
      :      
      :      
-
   |  :    h 
   |  :    h 
   |  :    w 
      :      
      :      
-
    / :     h
   /  :    h 
      :      
      :      
      :      
$ rifle
        :        
        :        
-==     : hwt    
-
        :        
        :        
        :        
    H   :     t  
    |   :     h  
-
          :          
          :          
          :          
          :          
          :          
   /      :    t     
  /       :   h      
=
        :        
        :        
-==     : hwt    
-
      :      
      :      
      :      
   H  :    t 
   |  :    h 
-
        :        
        :        
        :        
        :        
        :        
  /     :   t    
 /      :  h     
=
      :      
      :      
-=    : ht   
-
    :    
    :    
  | :   h
-
    :    
    :    
/   : h  
$ loads
(%) : uau
 |  :  t 
    :    
    :    
    :    
 |  :  t 
(%) : uau
-
(%)-   -(%) : uaut   tuau
-
(%)         : uau        
   \        :    t       
            :            
       \    :        t   
        (%) :         uau
=
(%) : uau
    :    
    :    
    :    
(%) : uau
-
(%)   (%) : uau   uau
-
(%)       : uau      
          :          
          :          
          :          
      (%) :       uau
=
% : a
  :  
  :  
  :  
% : a
-
%-   -% : at   ta
-
%     : a    
      :      
    % :     a
$ bundle
      :      
(&%#) : thhht
      :      
=
(%) : tht
=
% : h
$ bucket
          :          
          :          
     [~]  :      tgt 
-
       _  :        t 
      [~] :       tgt
          :          
-
          :          
          :          
      [~] :       tgt
=
        :        
        :        
    []  :     tg 
-
        :        
     [] :      tg
        :        
-
        :        
        :        
     [] :      tg
=
    :    
    :    
  u :   g
-
    :    
    :    
  u :   g
-
    :    
    :    
  u :   g
$ cross
  #   :   b  
##### : bbbbb
  #   :   b  
  #   :   b  
      :      
      :      
      :      
      :      
      :      
      :      
      :      
=
  #   :   b  
##### : bbbbb
  #   :   b  
  #   :   b  
      :      
      :      
      :      
      :      
      :      
=
 #  :  b 
### : bbb
 #  :  b 
    :    
    :    
    :    
    :    
$ crozier
      (?  :       bb 
       |  :        b 
       |  :        b 
          :          
          :          
=
    (?  :     bb 
     |  :      b 
     |  :      b 
        :        
        :        
=
  ? :   b
    :    
    :    
$ flag
          |##=~   :           wppll  
          |%#%=~  :           wapapl 
          |##=~=  :           wppldd 
          |       :           w      
          |       :           w      
                  :                  
                  :                  
                  :                  
                  :                  
                  :                  
                  :                  
-
          |#=~#   :           wplpp  
          |%=~#%  :           walppa 
          |=~##   :           wldpp  
          |       :           w      
          |       :           w      
                  :                  
                  :                  
                  :                  
                  :                  
                  :                  
                  :                  
-
          |=~##=  :           wlpppl 
          |=#%#~  :           wlpapd 
          |~##=   :           wdppl  
          |       :           w      
          |       :           w      
                  :                  
                  :                  
                  :                  
                  :                  
                  :                  
                  :                  
=
        |#=~# :         wplpp
        |#%=~ :         wpapl
        |     :         w    
        |     :         w    
              :              
              :              
              :              
              :              
              :              
-
        |=~## :         wlppp
        |%=~# :         waplp
        |     :         w    
        |     :         w    
              :              
              :              
              :              
              :              
              :              
-
        |~##= :         wpppl
        |=~#% :         wlppa
        |     :         w    
        |     :         w    
              :              
              :              
              :              
              :              
              :              
=
    |#= :     wpl
    |=# :     wlp
    |   :     w  
        :        
        :        
        :        
        :        
-
    |=~ :     wlp
    |~# :     wpp
    |   :     w  
        :        
        :        
        :        
        :        
-
    |~# :     wlp
    |#= :     wpl
    |   :     w  
        :        
        :        
        :        
        :        
$ torch
    ^   :     L  
   (*)  :    LLL 
    |   :     t  
        :        
        :        
        :        
        :        
-
     '  :      L 
   {#}  :    LLL 
    |   :     t  
        :        
        :        
        :        
        :        
-
   ,    :    L   
   (&)  :    LLL 
    |   :     t  
        :        
        :        
        :        
        :        
=
   ^  :    L 
   *  :    L 
   |  :    t 
      :      
      :      
      :      
      :      
-
   '  :    L 
   #  :    L 
   |  :    t 
      :      
      :      
      :      
      :      
-
  ,   :   L  
   &  :    L 
   |  :    t 
      :      
      :      
      :      
      :      
=
  * :   L
    :    
    :    
-
  ^ :   L
    :    
    :    
-
  & :   L
    :    
    :    
`;

/** Whole bodies, and what is laid over them, which turn with whoever it is. */
export type Dress =
  | 'robe'
  | 'kneels'
  | 'bears'
  | 'kerchief'
  | 'cornette'
  | 'cap'
  | 'tassel'
  | 'lance'
  | 'rifle'
  | 'loads'
  | 'bundle'
  | 'bucket';
/** What is held up, and stands upright on the screen whichever way they go. */
export type Held = 'cross' | 'crozier' | 'flag' | 'torch';

/** By name and by size, each a list, like `ARTS`. */
export const DRESS = Object.fromEntries(
  DRAWN.slice(0, -1)
    .split('\n$ ')
    .slice(1)
    .map((text) => {
      const [name, ...lines] = text.split('\n');
      const sizes = lines.join('\n').split('\n=\n');
      return [
        name,
        sizes.map((arts) =>
          arts.split('\n-\n').map((art) => art.split('\n').map((line) => line.split(' : '))),
        ),
      ];
    }),
) as unknown as Record<Dress | Held, readonly (readonly Art[])[]>;

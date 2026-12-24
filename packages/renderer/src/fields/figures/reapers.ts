/**
 * Who harvests, from above (how these are written: drawings/stamps.ts), and what they carry. The head
 * is always in the middle, under a straw hat, so whoever straightens up does it where they stand, and
 * what lies on their back or shoulder can be laid over them.
 */
import { ARTS, figuresOf, layered, type Figure } from '../../drawings/stamps';

/**
 * Three steps each: `reaps` takes a bunch of rice with one hand and has the sickle in the other,
 * draws that through it, and lays it aside; `picks` reaches for an ear to one side and the other, and
 * throws it into the basket behind; `cuts` draws back the bolo, brings it down, and lays the cane
 * across the rows. Two of them side by side are as close as a character, so nothing sticks out.
 */
const TEXT = String.raw`
$ reaps
    --o   :     lls  
 =##O     :  uppc    
    -o)   :     lsh  
-
    -o%   :     lsb  
 =##O-o(  :  uppclsh 
    "     :     l    
-
 *%o-     :  bbsl    
 =##O     :  uppc    
    -o)   :     lsh  
-
        :        
  o o)  :   s sh 
  |O|   :   lcl  
  ###   :   ppp  
   "    :    u   
-
  %     :   b    
  oo(   :   ssh  
  |O"   :   lcl  
  ###   :   ppp  
   "    :    u   
-
        :        
 *  o)  :  b  sh 
 %oO|   :  bscl  
  ###   :   ppp  
   "    :    u   
-
      o   :       s  
     /    :      l   
    O-o)  :     clsh 
  ##      :   pp     
 =        :  u       
-
      %   :       b  
     oo(  :      ssh 
    O-    :     cl   
  ##      :   pp     
 =        :  u       
-
  *       :   b      
  %o-     :   bsl    
    O-o)  :     clsh 
  ##      :   pp     
 =        :  u       
=
    o   :     s  
 =#O-)  :  upclh 
        :        
-
    o%  :     sb 
 =#O(   :  upch  
        :        
-
 %o     :  bs    
 =#O-)  :  upclh 
        :        
-
 o )  :  s h 
 #O#  :  pcp 
  "   :   u  
-
 o(   :  sh  
 #O#  :  pcp 
  "   :   u  
-
   )  :    h 
%#O#  : bpcp 
  "   :   u  
-
   o  :    s 
  O-) :   clh
 #    :  p   
-
   %  :    b 
  O(  :   ch 
 #    :  p   
-
 %    :  b   
  O-) :   clh
 #    :  p   
=
 #O)  :  pch 
-
 #O(  :  pch 
-
 #O,  :  pcb 
-
  ) :   h
 O  :  c 
 #  :  p 
-
 (  :  h 
 O  :  c 
 #  :  p 
-
    :    
%O  : bc 
 #  :  p 
-
    :    
 O) :  ch
#   : p  
-
  ( :   h
 O  :  c 
#   : p  
-
%   : b  
 O  :  c 
#   : p  
=
#O  : pc 
-
  :  
O : c
" : p
-
    :    
 O  :  c 
"   : p  
=
o : p
$ picks
   ##-o   :    ppls  
 (%)O     :  abac    
   ##     :    pp    
-
   ##     :    pp    
 (%)O     :  abac    
   ##-o   :    ppls  
-
   ##-    :    ppl   
 (%)O     :  abac    
 'o##     :  bspp    
-
        :        
 o      :  s     
 ##O##  :  ppcpp 
  (%)   :   aba  
        :        
-
        :        
     o  :      s 
 ##O##  :  ppcpp 
  (%)   :   aba  
        :        
-
        :        
        :        
 ##O##  :  ppcpp 
  (%)o  :   abas 
    '   :     b  
-
          :          
   ##/o   :    ppls  
   #O#    :    pcp   
 (%)##    :  abapp   
          :          
-
          :          
   ##     :    pp    
   #O#-o  :    pcpls 
 (%)##    :  abapp   
          :          
-
          :          
   ##/    :    ppl   
   #O#    :    pcp   
 (%)##    :  abapp   
  'o      :   bs     
=
  #-o   :   pls  
 (%O    :  abc   
  #     :   p    
-
  #     :   p    
 (%O    :  abc   
  #-o   :   pls  
-
  #-    :   pl   
 (%O    :  abc   
 '#     :  bp    
-
 o    :  s   
 #O#  :  pcp 
  %   :   b  
-
   o  :    s 
 #O#  :  pcp 
  %   :   b  
-
      :      
 #O#  :  pcp 
  %'  :   bs 
-
 #-o  :  pls 
 #O#  :  pcp 
 %#   :  bp  
-
 #    :  p   
 #O-o :  pcls
 %#   :  bp  
-
 #-   :  pl  
 #O#  :  pcp 
'%#   : sbp  
=
 %O'  :  bcs 
-
 %O,  :  bcs 
-
 %O   :  bc  
-
'   : s  
 O  :  c 
 %  :  b 
-
  ' :   s
 O  :  c 
 %  :  b 
-
    :    
 O  :  c 
 %  :  b 
-
  ' :   s
 O  :  c 
%   : b  
-
    :    
 O, :  cs
%   : b  
-
    :    
 O  :  c 
%   : b  
=
%O  : bc 
-
  :  
O : c
% : b
-
    :    
 O  :  c 
%   : b  
=
o : p
$ cuts
    --o   :     lls  
 =##O     :  uppc    
  /o-     :   hsl    
-
    --o   :     lls  
 =##O     :  uppc    
    -o--  :     lshh 
-
    -o|   :     lsa  
 =##O |   :  uppc a  
    -o|   :     lsa  
-
        :        
  o     :   s    
  |O    :   lc   
  ###o  :   ppps 
   " \  :    u h 
-
    |   :     h  
  o o   :   s s  
  |O|   :   lcl  
  ###   :   ppp  
   "    :    u   
-
        :        
=o===o= : asaaasa
  |O|   :   lcl  
  ###   :   ppp  
   "    :    u   
-
      o   :       s  
     /    :      l   
    O     :     c    
  ##-o    :   ppls   
 =    \   :  u    h  
-
      o   :       s  
     / /  :      l h 
    O-o   :     cls  
  ##      :   pp     
 =        :  u       
-
    \     :     a    
     o\   :      sa  
    O-o\  :     clsa 
  ##      :   pp     
 =        :  u       
=
    o   :     s  
 =#O    :  upc   
  /     :   h    
-
    o   :     s  
 =#O--  :  upclh 
        :        
-
    o|  :     sa 
 =#O |  :  upc a 
    o|  :     sa 
-
 o    :  s   
 #O#  :  pcp 
  "\  :   uh 
-
 o |  :  s h 
 #O#  :  pcp 
  "   :   u  
-
=o=o= : asasa
 #O#  :  pcp 
  "   :   u  
-
   o  :    s 
  O   :   c  
 # \  :  p h 
-
   o/ :    sh
  O-  :   cl 
 #    :  p   
-
  \   :   a  
  O\  :   ca 
 #  \ :  p  a
=
 #O'  :  pch 
-
 #O-  :  pch 
-
 #O|  :  pca 
-
    :    
 O  :  c 
 #\ :  ph
-
  | :   h
 O  :  c 
 #  :  p 
-
=== : aaa
 O  :  c 
 #  :  p 
-
    :    
 O  :  c 
# \ : p h
-
  / :   h
 O  :  c 
#   : p  
-
 \  :  a 
 O\ :  ca
#   : p  
=
#O  : pc 
-
  :  
O : c
" : p
-
    :    
 O  :  c 
"   : p  
=
o : p
$ gathers
    --o   :     lls  
 =##O     :  uppc    
    --o   :     lls  
-
        :        
  o o   :   s s  
  |O|   :   lcl  
  ###   :   ppp  
   "    :    u   
-
      o   :       s  
     /    :      l   
    O-o   :     cls  
  ##      :   pp     
 =        :  u       
=
    o   :     s  
 =#O    :  upc   
    o   :     s  
-
 o o  :  s s 
 #O#  :  pcp 
  "   :   u  
-
   o  :    s 
  O-o :   cls
 #    :  p   
=
 #O"  :  pcs 
-
" " : s s
 O  :  c 
 #  :  p 
-
  " :   s
 O  :  c 
#   : p  
=
#O  : pc 
-
  :  
O : c
" : p
-
    :    
 O  :  c 
"   : p  
=
o : p
$ stretches
 <#   :  lp  
  O   :   c  
 <#   :  lp  
-
      :      
 #O#  :  pcp 
 v v  :  l l 
-
 ##   :  pp  
 #O#  :  pcp 
 <v#  :  llp 
=
<   : l  
 O  :  c 
<   : l  
-
      :      
 #O#  :  pcp 
  v   :   l  
-
 #    :  p   
  O   :   c  
  v#  :   lp 
=
 #  :  p 
 O  :  c 
 #  :  p 
-
    :    
#O# : pcp
    :    
-
    :    
#O# : pcp
    :    
=
O : c
=
o : p
$ hat
O : c
=
O : c
=
O : c
=
O : c
=
o : p
$ sickle
        :        
        :        
    )   :     p  
-
     )  :      p 
        :        
        :        
-
        :        
        :        
     )  :      p 
=
        :        
        :        
    )   :     p  
-
    ) :     p
      :      
      :      
-
      :      
      :      
    ) :     p
=
  :  
$ bolo
          :          
          :          
    --    :     pp   
-
     |  :      p 
     |  :      p 
        :        
        :        
        :        
-
          :          
       /  :        p 
      /   :       p  
=
        :        
        :        
    -   :     p  
-
    | :     p
      :      
      :      
-
        :        
      / :       p
        :        
=
  :  
$ armful
      *   :       l  
      #   :       a  
      "   :       d  
-
        :        
  "#*   :   dal  
        :        
        :        
        :        
-
    *   :     l  
     \  :      p 
        :        
=
        :        
     %  :      p 
        :        
-
 "*   :  dl  
      :      
      :      
-
   *  :    l 
      :      
      :      
=
  % :   p
-
% : p
  :  
  :  
-
  % :   p
    :    
    :    
=
  :  
$ bundle
  *%      :   lp     
  ##      :   pa     
  ="      :   dp     
-
        :        
        :        
        :        
 "=##*  :  ddapl 
        :        
-
          :          
          :          
  *%      :   lp     
  %#      :   pa     
   ="     :    dp    
=
  *     :   l    
 %#     :  pa    
  "     :   d    
-
      :      
      :      
 "#*  :  dal 
-
      :      
*     : l    
%#"   : pad  
=
#   : p  
-
  :  
  :  
# : p
-
    :    
    :    
#   : p  
=
% : p
$ load
  .*      :   dl     
 *%%      :  lpl     
 %##      :  paa     
 ==%      :  ddp     
  '"      :   dd     
-
          :          
          :          
          :          
 "=%#%%*  :  ddpappl 
  '="*'   :   dddpd  
-
          :          
  *       :   l      
 *%%      :  lpl     
 %##*     :  paal    
  ==%'    :   ddpd   
=
 *%     :  lp    
 %#     :  pa    
 ="     :  dp    
-
      :      
      :      
"=#%* : ddapl
-
        :        
 *%     :  lp    
 %#"    :  pad   
=
*   : l  
#   : p  
=   : d  
-
    :    
    :    
=#* : dpl
-
    :    
*   : l  
##  : pp 
=
% : p
$ basket
 .-       :  pp      
(..)      : pddp     
 '-       :  dd      
-
      :      
      :      
      :      
(...) : pdddp
 '-'  :  ddd 
-
          :          
          :          
 .-       :  pp      
(..)      : pddp     
 '-       :  dd      
=
        :        
(.)     : pdp    
        :        
-
      :      
      :      
 (.)  :  pdp 
-
      :      
      :      
(.)   : pdp  
=
u   : p  
-
  :  
  :  
u : p
-
    :    
    :    
u   : p  
=
  :  
$ ears
 .-       :  pp      
(8o)      : paap     
 '-       :  dd      
-
      :      
      :      
      :      
(o8o) : paaap
 '-'  :  ddd 
-
          :          
          :          
 .-       :  pp      
(o8)      : paap     
 '-       :  dd      
=
        :        
(8)     : pap    
        :        
-
      :      
      :      
 (8)  :  pap 
-
      :      
      :      
(8)   : pap  
=
8   : a  
-
  :  
  :  
8 : a
-
    :    
    :    
8   : a  
=
8 : a
$ canes
            :            
            :            
            :            
=====-===== : pplppdppplp
            :            
-
     || :      pl
     || :      lp
     || :      pd
     || :      pl
     || :      dp
     || :      lp
     || :      pl
-
          / :           p
         /  :          l 
        /   :         p  
       /    :        p   
      /     :       d    
     /      :      p     
    /       :     l      
=
          :          
          :          
====-==== : plppdpplp
-
    | :     p
    | :     l
    | :     p
    | :     d
    | :     p
-
        / :         p
       /  :        l 
      /   :       p  
     /    :      d   
    /     :     p    
=
      :      
      :      
===== : plppp
-
  | :   p
  | :   p
  | :   p
-
    / :     p
   /  :    p 
  /   :   p  
=
- - : p p
-
  | :   p
  | :   l
    :    
-
  / :   p
    :    
    :    
=
- - : p p
-
  | :   p
-
  / :   p
`;

const own = figuresOf<
  | 'reaps'
  | 'picks'
  | 'cuts'
  | 'gathers'
  | 'stretches'
  | 'hat'
  | 'sickle'
  | 'bolo'
  | 'armful'
  | 'bundle'
  | 'load'
  | 'basket'
  | 'ears'
  | 'canes'
>('reaper', TEXT);

/** People of the map's own (drawings/figures/people.ts), in a straw hat. */
const hatted = (name: 'adult' | 'idle' | 'seated'): Figure => ({
  key: `reaper:${name}`,
  sizes: own.hat.sizes.map((hats, size) =>
    (ARTS[name][size] ?? ARTS[name].at(-1)!).map((art) => layered([art, hats[0]!])),
  ),
});
export const REAPER = {
  ...own,
  walks: hatted('adult'),
  stands: hatted('idle'),
  sits: hatted('seated'),
};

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
 =88O     :  uppc    
    -o)   :     lsh  
-
    -o%   :     lsb  
 =88O-o(  :  uppclsh 
    "     :     l    
-
 *%o-     :  bbsl    
 =88O     :  uppc    
    -o)   :     lsh  
-
        :        
  o o)  :   s sh 
  |O|   :   lcl  
  888   :   ppp  
   "    :    u   
-
  %     :   b    
  oo(   :   ssh  
  |O"   :   lcl  
  888   :   ppp  
   "    :    u   
-
        :        
 *  o)  :  b  sh 
 %oO|   :  bscl  
  888   :   ppp  
   "    :    u   
-
      o   :       s  
     /    :      l   
    O-o)  :     clsh 
  88      :   pp     
 =        :  u       
-
      %   :       b  
     oo(  :      ssh 
    O-    :     cl   
  88      :   pp     
 =        :  u       
-
  *       :   b      
  %o-     :   bsl    
    O-o)  :     clsh 
  88      :   pp     
 =        :  u       
=
    o   :     s  
 =8O-)  :  upclh 
        :        
-
    o%  :     sb 
 =8O(   :  upch  
        :        
-
 %o     :  bs    
 =8O-)  :  upclh 
        :        
-
 o )  :  s h 
 8O8  :  pcp 
  "   :   u  
-
 o(   :  sh  
 8O8  :  pcp 
  "   :   u  
-
   )  :    h 
%8O8  : bpcp 
  "   :   u  
-
   o  :    s 
  O-) :   clh
 8    :  p   
-
   %  :    b 
  O(  :   ch 
 8    :  p   
-
 %    :  b   
  O-) :   clh
 8    :  p   
=
 8O)  :  pch 
-
 8O(  :  pch 
-
 8O,  :  pcb 
-
  ) :   h
 O  :  c 
 8  :  p 
-
 (  :  h 
 O  :  c 
 8  :  p 
-
    :    
%O  : bc 
 8  :  p 
-
    :    
 O) :  ch
8   : p  
-
  ( :   h
 O  :  c 
8   : p  
-
%   : b  
 O  :  c 
8   : p  
=
8O  : pc 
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
   88-o   :    ppls  
 (%)O     :  abac    
   88     :    pp    
-
   88     :    pp    
 (%)O     :  abac    
   88-o   :    ppls  
-
   88-    :    ppl   
 (%)O     :  abac    
 'o88     :  bspp    
-
        :        
 o      :  s     
 88O88  :  ppcpp 
  (%)   :   aba  
        :        
-
        :        
     o  :      s 
 88O88  :  ppcpp 
  (%)   :   aba  
        :        
-
        :        
        :        
 88O88  :  ppcpp 
  (%)o  :   abas 
    '   :     b  
-
          :          
   88/o   :    ppls  
   8O8    :    pcp   
 (%)88    :  abapp   
          :          
-
          :          
   88     :    pp    
   8O8-o  :    pcpls 
 (%)88    :  abapp   
          :          
-
          :          
   88/    :    ppl   
   8O8    :    pcp   
 (%)88    :  abapp   
  'o      :   bs     
=
  8-o   :   pls  
 (%O    :  abc   
  8     :   p    
-
  8     :   p    
 (%O    :  abc   
  8-o   :   pls  
-
  8-    :   pl   
 (%O    :  abc   
 '8     :  bp    
-
 o    :  s   
 8O8  :  pcp 
  %   :   b  
-
   o  :    s 
 8O8  :  pcp 
  %   :   b  
-
      :      
 8O8  :  pcp 
  %'  :   bs 
-
 8-o  :  pls 
 8O8  :  pcp 
 %8   :  bp  
-
 8    :  p   
 8O-o :  pcls
 %8   :  bp  
-
 8-   :  pl  
 8O8  :  pcp 
'%8   : sbp  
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
 =88O     :  uppc    
  /o-     :   hsl    
-
    --o   :     lls  
 =88O     :  uppc    
    -o--  :     lshh 
-
    -o|   :     lsa  
 =88O |   :  uppc a  
    -o|   :     lsa  
-
        :        
  o     :   s    
  |O    :   lc   
  888o  :   ppps 
   " \  :    u h 
-
    |   :     h  
  o o   :   s s  
  |O|   :   lcl  
  888   :   ppp  
   "    :    u   
-
        :        
=o===o= : asaaasa
  |O|   :   lcl  
  888   :   ppp  
   "    :    u   
-
      o   :       s  
     /    :      l   
    O     :     c    
  88-o    :   ppls   
 =    \   :  u    h  
-
      o   :       s  
     / /  :      l h 
    O-o   :     cls  
  88      :   pp     
 =        :  u       
-
    \     :     a    
     o\   :      sa  
    O-o\  :     clsa 
  88      :   pp     
 =        :  u       
=
    o   :     s  
 =8O    :  upc   
  /     :   h    
-
    o   :     s  
 =8O--  :  upclh 
        :        
-
    o|  :     sa 
 =8O |  :  upc a 
    o|  :     sa 
-
 o    :  s   
 8O8  :  pcp 
  "\  :   uh 
-
 o |  :  s h 
 8O8  :  pcp 
  "   :   u  
-
=o=o= : asasa
 8O8  :  pcp 
  "   :   u  
-
   o  :    s 
  O   :   c  
 8 \  :  p h 
-
   o/ :    sh
  O-  :   cl 
 8    :  p   
-
  \   :   a  
  O\  :   ca 
 8  \ :  p  a
=
 8O'  :  pch 
-
 8O-  :  pch 
-
 8O|  :  pca 
-
    :    
 O  :  c 
 8\ :  ph
-
  | :   h
 O  :  c 
 8  :  p 
-
=== : aaa
 O  :  c 
 8  :  p 
-
    :    
 O  :  c 
8 \ : p h
-
  / :   h
 O  :  c 
8   : p  
-
 \  :  a 
 O\ :  ca
8   : p  
=
8O  : pc 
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
 =88O     :  uppc    
    --o   :     lls  
-
        :        
  o o   :   s s  
  |O|   :   lcl  
  888   :   ppp  
   "    :    u   
-
      o   :       s  
     /    :      l   
    O-o   :     cls  
  88      :   pp     
 =        :  u       
=
    o   :     s  
 =8O    :  upc   
    o   :     s  
-
 o o  :  s s 
 8O8  :  pcp 
  "   :   u  
-
   o  :    s 
  O-o :   cls
 8    :  p   
=
 8O"  :  pcs 
-
" " : s s
 O  :  c 
 8  :  p 
-
  " :   s
 O  :  c 
8   : p  
=
8O  : pc 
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
 <8   :  lp  
  O   :   c  
 <8   :  lp  
-
      :      
 8O8  :  pcp 
 v v  :  l l 
-
 88   :  pp  
 8O8  :  pcp 
 <v8  :  llp 
=
<   : l  
 O  :  c 
<   : l  
-
      :      
 8O8  :  pcp 
  v   :   l  
-
 8    :  p   
  O   :   c  
  v8  :   lp 
=
 8  :  p 
 O  :  c 
 8  :  p 
-
    :    
8O8 : pcp
    :    
-
    :    
8O8 : pcp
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
  walks: name === 'adult',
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

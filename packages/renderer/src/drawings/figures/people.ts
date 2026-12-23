/**
 * People, from above, facing right, then up, then up and to the right; how they are written:
 * drawings/stamps.ts. Their head is always in the middle, so they keep their place from one step to
 * the next, and what they wear and carry (from `cap` on) can be laid over them.
 */
export const PEOPLE = String.raw`
$ adult
.-_   : slp  
=(@-= : upcuu
  "-' :   pls
-
  _-. :   pls
=(@-= : upcuu
'-"   : slp  
-
 ._   :  sp  
 (@.  :  pcu 
  "'  :   ps 
-
  _.  :   ps 
 (@'  :  pcu 
 '"   :  sp  
-
 n  . :  u  s
/(@)/ : lpcpl
' "n  : s du 
-
.  n  : s  u 
\(@)\ : lpcpl
 n" ' :  ud s
-
   .  :    u 
|(@)| : lpcpl
' " ' : s d s
-
 .    :  u   
|(@)| : lpcpl
' " ' : s d s
-
 _ /  :  l u 
'/@/. : spcps
 / "  :  u l 
-
 _.   :  ls  
-/@/- : upcpu
  '"  :   sl 
-
._ .  : sl u 
 /@/  :  pcp 
   "' :    ls
-
._    : sl   
 /@/, :  pcpu
   "' :    ls
=
 ._   :  sp  
-(@-  : upcu 
  "'  :   ps 
-
  _.  :   ps 
-(@-  : upcu 
 '"   :  sp  
-
 ._   :  sp  
 (@.  :  pcu 
  "   :   p  
-
  _.  :   ps 
 (@'  :  pcu 
  "   :   p  
-
n . : u s
(@) : pcp
' " : s u
-
. n : s u
(@) : pcp
" ' : u s
-
  . :   u
(@) : pcp
'"  : sd 
-
.   : u  
(@) : pcp
 "' :  ds
-
   /  :    u 
'/@/. : spcps
 /    :  u   
-
  .   :   s  
-/@/- : upcpu
  '   :   s  
-
   .  :    u 
 /@/  :  pcp 
      :      
-
      :      
 /@/  :  pcp 
 '    :  u   
=
 _. :  ps
(o  : pc 
'"  : sp 
-
._  : sp 
(o  : pc 
 "' :  ps
-
.   : s  
(o) : pcp
 "' :  ds
-
  . :   s
(o) : pcp
'"  : sd 
-
 .  :  s 
/o/ : pcp
 '  :  s 
-
  . :   s
/o/ : pcp
'   : s  
=
o : p
$ idle
 ._.  :  lps 
 (@   :  pc  
 '"'  :  lps 
-
 ._.  :  lps 
 (@'  :  pcs 
 '"'  :  lps 
-
 ._.  :  lps 
 (@,  :  pcs 
 '"'  :  lps 
-
 ._.  :  lps 
 (@.  :  pcs 
 '"/  :  lpl 
-
  _\  :   pl 
 (@ > :  pc s
  "/  :   pl 
-
  _/' :   pls
 (@   :  pc  
  "\. :   pls
-
  _-. :   pls
 (@   :  pc  
 '"'  :  lps 
-
 ._.  :  lps 
 (@   :  pc  
  "-' :   pls
-
        :        
  ._.   :   lps  
  (@    :   pc   
  '"\   :   lpl  
     '  :      s 
-
        :        
  ._.   :   lps  
  (@    :   pc   
  '"-.  :   lpls 
        :        
-
  _-. :   pls
 (@   :  pc  
  "-' :   pls
-
      :      
((@)) : lpcpl
' " ' : s d s
-
 .    :  s   
((@)) : lpcpl
' " ' : s d s
-
   .  :    s 
((@)) : lpcpl
' " ' : s d s
-
  .-. :   sll
((@)| : lpcpl
' "   : s d  
-
 /^\  :  lsl 
.(@). : lpcpl
  "   :   d  
-
.   . : s   s
\(@)/ : lpcpl
  "   :   d  
-
 .    :  s   
/(@)) : lpcpl
  " ' :   d s
-
   .  :    s 
((@)\ : lpcpl
' "   : s d  
-
      . :       s
     /  :      l 
 ((@))  :  lpcpl 
 ' "    :  s d   
        :        
-
     .  :      s 
     |  :      l 
 ((@))  :  lpcpl 
 ' "    :  s d   
        :        
-
 . .  :  s s 
/(@)\ : lpcpl
  "   :   d  
-
._    : sl   
 /@/  :  pcp 
   "' :    ls
-
._.   : sls  
 /@/  :  pcp 
   "' :    ls
-
._ .  : sl s 
 /@/  :  pcp 
   "' :    ls
-
._ .  : sl s 
 /@/) :  pcpl
   "  :    l 
-
 _--. :  llls
 /@/| :  pcpl
   "  :    l 
-
  .     :   s    
  |     :   l    
  /@/   :   pcp  
    "-. :     lls
        :        
-
 _-.  :  lls 
 /@/  :  pcp 
   "' :    ls
-
._  . : sl  s
 /@/| :  pcpl
   "  :    l 
-
 ._     :  sl    
  /@/   :   pcp  
    "-. :     lls
-
 ._   . :  sl   s
  /@/-  :   pcpl 
    "   :     l  
-
 _-.  :  lls 
 /@/' :  pcps
   "  :    l 
=
  _.  :   ps 
 (@   :  pc  
  "'  :   ps 
-
  _.  :   ps 
 (@'  :  pcs 
  "'  :   ps 
-
  _.  :   ps 
 (@,  :  pcs 
  "'  :   ps 
-
  _.  :   ps 
 (@.  :  pcs 
  "/  :   pl 
-
  _   :   p  
 (@>  :  pcs 
  "   :   p  
-
  _/  :   ps 
 (@   :  pc  
  "\  :   ps 
-
  _-' :   pls
 (@   :  pc  
  "   :   p  
-
  _   :   p  
 (@   :  pc  
  "-. :   pls
-
  _   :   p  
 (@   :  pc  
  "\. :   pls
-
  _   :   p  
 (@   :  pc  
  "-' :   pls
-
  _.  :   ps 
 (@   :  pc  
  "'  :   ps 
-
      :      
 (@)  :  pcp 
 ' '  :  s s 
-
 .    :  s   
 (@)  :  pcp 
 ' '  :  s s 
-
   .  :    s 
 (@)  :  pcp 
 ' '  :  s s 
-
  .\  :   sl 
 (@)  :  pcp 
 '"   :  sd  
-
  ^   :   s  
 (@)  :  pcp 
  "   :   d  
-
 . .  :  s s 
 \@/  :  pcp 
  "   :   d  
-
.     : s    
\(@)  : lpcp 
  "'  :   ds 
-
    . :     s
 (@)/ :  pcpl
 '"   :  sd  
-
    ' :     s
 (@)/ :  pcpl
 '"   :  sd  
-
   .  :    s 
 (@)| :  pcpl
 '"   :  sd  
-
 . .  :  s s 
 (@)  :  pcp 
  "   :   d  
-
 .    :  s   
 /@/  :  pcp 
   '  :    s 
-
 ..   :  ss  
 /@/  :  pcp 
   '  :    s 
-
 . .  :  s s 
 /@/  :  pcp 
   '  :    s 
-
 . ,  :  s s 
 /@/) :  pcpl
      :      
-
   ^  :    s 
 /@/  :  pcp 
      :      
-
 |    :  s   
 /@/  :  pcp 
   "- :    ls
-
  _.  :   ls 
 /@/  :  pcp 
   '  :    s 
-
    . :     s
 /@/| :  pcpl
 '    :  s   
-
 .    :  s   
 /@/  :  pcp 
   "- :    ls
-
 .  ' :  s  s
 /@/- :  pcpl
      :      
-
 _.   :  ls  
 /@/' :  pcps
      :      
=
 _  :  p 
(o  : pc 
 "  :  p 
-
 _  :  p 
(o  : pc 
 "- :  ps
-
    :    
(o) : pcp
 "  :  d 
-
  ' :   s
(o) : pcp
 "  :  d 
-
    :    
/o/ : pcp
    :    
-
  . :   s
/o/ : pcp
    :    
=
o : p
$ child
 ._   :  sp  
-(o-  : upcu 
  "'  :   ps 
-
  _.  :   ps 
-(o-  : upcu 
 '"   :  sp  
-
 ._   :  sp  
 (o.  :  pcu 
  "   :   p  
-
  _.  :   ps 
 (o'  :  pcu 
  "   :   p  
-
n . : u s
(o) : pcp
' " : s u
-
. n : s u
(o) : pcp
" ' : u s
-
  . :   u
(o) : pcp
'"  : sd 
-
.   : u  
(o) : pcp
 "' :  ds
-
   /  :    u 
'/o/. : spcps
 /    :  u   
-
  .   :   s  
-/o/- : upcpu
  '   :   s  
-
   .  :    u 
 /o/  :  pcp 
      :      
-
      :      
 /o/  :  pcp 
 '    :  u   
=
 ._   :  sp  
-(o-  : upcu 
  "'  :   ps 
-
  _.  :   ps 
-(o-  : upcu 
 '"   :  sp  
-
 ._   :  sp  
 (o.  :  pcu 
  "   :   p  
-
  _.  :   ps 
 (o'  :  pcu 
  "   :   p  
-
n . : u s
(o) : pcp
' " : s u
-
. n : s u
(o) : pcp
" ' : u s
-
  . :   u
(o) : pcp
'"  : sd 
-
.   : u  
(o) : pcp
 "' :  ds
-
   /  :    u 
'/o/. : spcps
 /    :  u   
-
  .   :   s  
-/o/- : upcpu
  '   :   s  
-
   .  :    u 
 /o/  :  pcp 
      :      
-
      :      
 /o/  :  pcp 
 '    :  u   
=
 _  :  p 
 o. :  cs
 "  :  p 
-
 _  :  p 
.o  : sc 
 "  :  p 
-
  . :   s
,o, : pcp
    :    
-
.   : s  
,o, : pcp
    :    
-
  . :   s
'o, : pcp
    :    
-
    :    
'o, : pcp
.   : s  
=
. : p
$ child-idle
  _.  :   ps 
 (o   :  pc  
  "'  :   ps 
-
  _.  :   ps 
 (o'  :  pcs 
  "'  :   ps 
-
  _.  :   ps 
 (o,  :  pcs 
  "'  :   ps 
-
  _/  :   ps 
 (o   :  pc  
  "\  :   ps 
-
    :    
(o) : pcp
' ' : s s
-
.   : s  
(o) : pcp
' ' : s s
-
  . :   s
(o) : pcp
' ' : s s
-
. . : s s
\o/ : pcp
    :    
-
 .    :  s   
 /o/  :  pcp 
   '  :    s 
-
 ..   :  ss  
 /o/  :  pcp 
   '  :    s 
-
 . .  :  s s 
 /o/  :  pcp 
   '  :    s 
-
 '    :  s   
 /o/  :  pcp 
   "- :    ps
=
  _.  :   ps 
 (o   :  pc  
  "'  :   ps 
-
  _.  :   ps 
 (o'  :  pcs 
  "'  :   ps 
-
  _.  :   ps 
 (o,  :  pcs 
  "'  :   ps 
-
  _/  :   ps 
 (o   :  pc  
  "\  :   ps 
-
    :    
(o) : pcp
' ' : s s
-
.   : s  
(o) : pcp
' ' : s s
-
  . :   s
(o) : pcp
' ' : s s
-
. . : s s
\o/ : pcp
    :    
-
 .    :  s   
 /o/  :  pcp 
   '  :    s 
-
 ..   :  ss  
 /o/  :  pcp 
   '  :    s 
-
 . .  :  s s 
 /o/  :  pcp 
   '  :    s 
-
 '    :  s   
 /o/  :  pcp 
   "- :    ps
=
_ : p
o : c
" : p
-
,o, : pcp
-
'o, : pcp
=
. : p
$ seated
  ._.__ :   lpsuu
  (@    :   pc   
  '"'"" :   lpsuu
-
  ._._  :   lpsu 
  (@    :   pc   
  '"'"" :   lpsuu
-
  .____ :   lpuuu
  (@.   :   pcs  
  '"'"" :   lpsuu
-
  ._.__ :   lpsuu
  (@ %  :   pc h 
  '"/"" :   lpluu
-
  ._.__ :   lpsuu
  (@    :   pc   
  '"-%" :   lplhu
-
 n n  :  u u 
.| |. : su us
((@)) : lpcpl
 '"'  :  ddd 
      :      
-
 n    :  u   
.| n  : su u 
((@)) : lpcpl
 '"'  :  ddd 
      :      
-
 n n  :  u u 
 |.|. :  usus
/(@)) : lpcpl
 '"'  :  ddd 
      :      
-
 n n  :  u u 
.| |% : su uh
((@)/ : lpcpl
 '"'  :  ddd 
      :      
-
 n n  :  u u 
.|%|  : suhu 
((@)\ : lpcpl
 '"'  :  ddd 
      :      
-
     // :      uu
  _.//  :   lsuu 
  /@/'  :   pcps 
    "   :     l  
        :        
-
      / :       u
  _.//  :   lsuu 
  /@/'  :   pcps 
    "   :     l  
        :        
-
     // :      uu
  _ ./  :   l su 
  /@/'  :   pcps 
    "   :     l  
        :        
-
     // :      uu
  _.//  :   lsuu 
  /@/-% :   pcplh
    "   :     l  
        :        
-
     // :      uu
  _.//  :   lsuu 
  /@/   :   pcp  
    "-% :     llh
        :        
=
  ___ :   puu
 (@   :  pc  
  """ :   puu
-
  __  :   pu 
 (@   :  pc  
  """ :   puu
-
  ___ :   puu
 (@.  :  pcs 
  """ :   puu
-
  ___ :   puu
 (@ % :  pc h
  """ :   puu
-
  ___ :   puu
 (@   :  pc  
  ""% :   puh
-
 n n  :  u u 
 (@)  :  pcp 
  "   :   d  
-
 n ,  :  u u 
 (@)  :  pcp 
  "   :   d  
-
 n.n  :  usu 
 (@)  :  pcp 
  "   :   d  
-
 n n% :  u uh
 (@)/ :  pcpl
  "   :   d  
-
 n%n  :  uhu 
 (@)  :  pcp 
  "   :   d  
-
   // :    uu
 /@/  :  pcp 
      :      
-
   /, :    uu
 /@/  :  pcp 
      :      
-
  .// :   suu
 /@/  :  pcp 
      :      
-
   // :    uu
 /@/% :  pcph
      :      
-
   // :    uu
 /@/  :  pcp 
   -% :    lh
=
 __ :  pu
(o  : pc 
 "" :  pu
-
. . : u u
(o) : pcp
    :    
-
  / :   u
/o/ : pcp
    :    
=
o : f
$ rower
        :        
  ._    :   lp   
  (@.   :   pcs  
  '"-\  :   lpst 
      0 :       t
-
        :        
  ._    :   lp   
  (@.   :   pcs  
  /"'   :   tps  
 0      :  t     
-
      0 :       t
   .-/  :    slt 
 ((@)'  :  lpcps 
  '"'   :   ddd  
        :        
-
        :        
    .   :     s  
 ((@)'  :  lpcps 
  '"'\  :   dddt 
      0 :       t
-
        :        
  _.    :   ls   
  /@/-0 :   pcptt
    "'  :     ls 
        :        
-
        :        
  _.    :   ls   
  /@/   :   pcp  
    |'  :     ts 
    0   :     t  
=
  _   :   p  
 (@.  :  pcs 
  "\  :   pt 
-
  _   :   p  
 (@.  :  pcs 
 /"   :  tp  
-
   ./ :    st
 (@)  :  pcp 
      :      
-
   .  :    s 
 (@)  :  pcp 
    \ :     t
-
  .   :   s  
 /@/- :  pcpt
      :      
-
  .   :   s  
 /@/  :  pcp 
   |  :    t 
=
_ : p
o : c
| : t
-
(o)- : pcpt
-
/o_ : pct
=
o : s
$ umbrella
 .-=-.  :  ppppp 
/#\=/#\ : pdplpdp
(==*==) : pllhllp
\#/=\#/ : pdplpdp
 '-=-'  :  ppppp 
-
 .=-=.  :  ppppp 
/=\#/=\ : plpdplp
(##*##) : pddhddp
\=/#\=/ : plpdplp
 '=-='  :  ppppp 
=
 .-.  :  ppp 
(=*=) : plhlp
 '-'  :  ppp 
-
 .=.  :  ppp 
(#*#) : pdhdp
 '='  :  ppp 
=
{*} : php
=
o : p
$ cap
  ) :   c
-
 _  :  c 
    :    
    :    
-
  , :   c
    :    
    :    
=
  ) :   c
-
 _  :  c 
    :    
    :    
-
  , :   c
    :    
    :    
$ long
=   : c  
-
    :    
    :    
 "  :  c 
-
    :    
    :    
 "  :  c 
=
=   : c  
-
    :    
    :    
 "  :  c 
-
    :    
    :    
 "  :  c 
$ hat
 _  :  c 
(@) : ccc
 "  :  c 
$ backpack
[#    : aa   
-
    :    
    :    
[#] : aaa
-
      :      
      :      
[#]   : aaa  
=
#     : a    
-
    :    
    :    
 #  :  a 
-
    :    
    :    
#   : a  
$ bag
      :      
      :      
[#    : aa   
-
        :        
        :        
     #] :      aa
-
        :        
        :        
     #] :      aa
=
    :    
    :    
#   : a  
-
    :    
    :    
  # :   a
-
    :    
    :    
  # :   a
$ cane
        :        
        :        
      - :       b
-
        :        
        :        
     -  :      b 
-
      / :       b
        :        
        :        
-
        :        
      | :       b
        :        
-
      / :       b
        :        
        :        
-
        :        
      - :       b
        :        
=
      :      
      :      
    - :     b
-
      :      
      :      
   -  :    b 
-
    / :     b
      :      
      :      
-
      :      
    | :     b
      :      
-
    / :     b
      :      
      :      
-
      :      
    - :     b
      :      
$ phone
    # :     g
-
 #  :  g 
    :    
    :    
-
    # :     g
      :      
      :      
=
  # :   g
-
 #  :  g 
    :    
    :    
-
  # :   g
    :    
    :    
$ candle
  * :   L
-
 *  :  L 
    :    
    :    
-
  * :   L
    :    
    :    
=
  * :   L
-
 *  :  L 
    :    
    :    
-
  * :   L
    :    
    :    
=
  * :   L
-
 *  :  L 
    :    
    :    
-
  * :   L
    :    
    :    
$ pole-buckets
[~] : tgt
 |  :  b 
    :    
    :    
    :    
 |  :  b 
[-] : tgt
-
[-] : tgt
 |  :  b 
    :    
    :    
    :    
 |  :  b 
[~] : tgt
-
[~]-   -[-] : tgtb   btgt
-
[-]-   -[~] : tgtb   btgt
-
[~]       : tgt      
  \       :   b      
          :          
      \   :       b  
      [-] :       tgt
-
[-]       : tgt      
  \       :   b      
          :          
      \   :       b  
      [~] :       tgt
=
O : t
  :  
  :  
  :  
O : t
-
O-   -O : tb   bt
-
O     : t    
      :      
    O :     t
=
O : t
  :  
  :  
  :  
O : t
-
O   O : t   t
-
O     : t    
      :      
    O :     t
$ basket
      :      
      :      
      :      
      :      
 (%)  :  tbt 
-
      x   :       x  
      (%) :       tbt
      '"' :       ttt
-
          :          
          :          
      (%) :       tbt
=
    :    
    :    
    :    
    :    
(%) : tbt
-
     %) :      bt
-
        :        
        :        
     %) :      bt
=
  :  
  :  
  :  
  :  
% : b
-
    % :     b
-
      :      
      :      
    % :     b
$ head-tray
.-. : ttt
[%] : tbt
'-' : ttt
=
[%] : tbt
=
% : b
$ chest-tray
 x  .-. :  x  ttt
    |%| :     tbt
 x  '-' :  x  ttt
-
[%%%] : tbbbt
      :      
x   x : x   x
-
    [%] :     tbt
 x      :  x     
   x    :    x   
=
   %] :    bt
-
[%] : tbt
    :    
    :    
-
   %] :    bt
      :      
      :      
=
  ] :   t
-
 =  :  t 
    :    
    :    
-
  = :   t
    :    
    :    
`;

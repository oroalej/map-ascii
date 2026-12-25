/**
 * People, from above, facing right, then up, then up and to the right; how they are written:
 * drawings/stamps.ts. Their head is always in the middle, so they keep their place from one step to
 * the next, and what they wear and carry (from `hat` on) can be laid over them. Only who hangs from
 * the visitor's hand (`hang`), and from further away whoever waves (`wave`, or `wave-one` with one
 * arm), is seen from the front, whichever way they faced.
 */
export const PEOPLE = String.raw`
$ adult
-##   : lpp  
=#@=  : upcu 
 ##-  :  ppl 
-
 ##-  :  ppl 
=#@=  : upcu 
-##   : lpp  
-
 ##   :  pp  
 #@=  :  pcu 
 ##   :  pp  
-
 ##   :  pp  
=#@   : upc  
 ##   :  pp  
-
 n    :  u   
/#@#/ : lpcpl
   |  :    u 
-
   n  :    u 
\#@#\ : lpcpl
 |    :  u   
-
      :      
(#@#) : lpcpl
 "    :  u   
-
      :      
(#@#) : lpcpl
   "  :    u 
-
 ##/  :  ppu 
 #@#  :  pcp 
 /##  :  upp 
-
 ##/  :  ppu 
/#@#/ : lpcpl
 /##  :  upp 
-
 ##/  :  ppu 
 #@#  :  pcp 
  ##  :   pp 
-
 ##   :  pp  
 #@#  :  pcp 
 /##  :  upp 
=
  #   :   p  
 #@=  :  pcu 
  #-  :   pl 
-
  #-  :   pl 
 #@=  :  pcu 
  #   :   p  
-
  #   :   p  
 #@=  :  pcu 
  #   :   p  
-
  #   :   p  
=#@   : upc  
  #   :   p  
-
n   : u  
#@# : pcp
  | :   u
-
  n :   u
#@# : pcp
|   : u  
-
    :    
#@# : pcp
"   : u  
-
    :    
#@# : pcp
  " :   u
-
##/ : ppu
#@# : pcp
/## : upp
-
##| : ppu
#@# : pcp
|## : upp
-
##/ : ppu
#@# : pcp
 ## :  pp
-
##  : pp 
#@# : pcp
/## : upp
=
 #  :  p 
=@  : uc 
 #  :  p 
-
 #  :  p 
 @= :  cu
 #  :  p 
-
|   : u  
#@# : pcp
    :    
-
    :    
#@# : pcp
  | :   u
-
  / :   u
#@# : pcp
    :    
-
    :    
#@# : pcp
/   : u  
=
o : p
$ idle
 ##   :  pp  
 #@   :  pc  
 ##   :  pp  
-
 ##-  :  ppl 
 #@   :  pc  
 ##   :  pp  
-
 ##   :  pp  
 #@   :  pc  
 ##-  :  ppl 
-
 ##   :  pp  
 #@o  :  pcs 
 ##/  :  ppl 
-
 ##\  :  ppl 
 #@ o :  pc s
 ##/  :  ppl 
-
 ##/o :  ppls
 #@   :  pc  
 ##\o :  ppls
-
 ##-o :  ppls
 #@   :  pc  
 ##   :  pp  
-
 ##   :  pp  
 #@   :  pc  
 ##-o :  ppls
-
      :      
 ##   :  pp  
 #@   :  pc  
 ##\  :  ppl 
    o :     s
-
      :      
 ##   :  pp  
 #@   :  pc  
 ##-o :  ppls
      :      
-
 ##-o :  ppls
 #@   :  pc  
 ##-o :  ppls
-
      :      
(#@#) : lpcpl
      :      
-
      :      
/#@#) : lpcpl
      :      
-
      :      
(#@#\ : lpcpl
      :      
-
  o_  :   sl 
(#@#) : lpcpl
      :      
-
 /o\  :  lsl 
(#@#) : lpcpl
      :      
-
o   o : s   s
\#@#/ : lpcpl
      :      
-
o     : s    
\#@#) : lpcpl
      :      
-
    o :     s
(#@#/ : lpcpl
      :      
-
      o :       s
     /  :      l 
 (#@#   :  lpcp  
        :        
        :        
-
     o  :      s 
     |  :      l 
 (#@#   :  lpcp  
        :        
        :        
-
 o o  :  s s 
/#@#\ : lpcpl
      :      
-
 ##   :  pp  
 #@#  :  pcp 
  ##  :   pp 
-
 ##-  :  ppl 
 #@#  :  pcp 
  ##  :   pp 
-
 ##   :  pp  
 #@#/ :  pcpl
  ##  :   pp 
-
 ##o  :  pps 
 #@#) :  pcpl
  ##  :   pp 
-
 ##-o :  ppls
 #@#| :  pcpl
  ##  :   pp 
-
  o     :   s    
  ##    :   pp   
  #@#   :   pcp  
   ##-o :    ppls
        :        
-
 ##-o :  ppls
 #@#  :  pcp 
  ##  :   pp 
-
 ## o :  pp s
 #@#/ :  pcpl
  ##  :   pp 
-
  ##    :   pp   
  #@#   :   pcp  
   ##-o :    ppls
-
  ##  o :   pp  s
  #@#/  :   pcpl 
   ##   :    pp  
-
 ##-o :  ppls
 #@#o :  pcps
  ##  :   pp 
=
  #   :   p  
 #@   :  pc  
  #   :   p  
-
  #-  :   pl 
 #@   :  pc  
  #   :   p  
-
  #   :   p  
 #@   :  pc  
  #-  :   pl 
-
  #   :   p  
 #@o  :  pcs 
  #/  :   pl 
-
  #\  :   pl 
 #@o  :  pcs 
  #/  :   pl 
-
  #/  :   pl 
 #@   :  pc  
  #\  :   pl 
-
  #-o :   pls
 #@   :  pc  
  #   :   p  
-
  #   :   p  
 #@   :  pc  
  #-o :   pls
-
  #   :   p  
 #@   :  pc  
  #\o :   pls
-
  #   :   p  
 #@   :  pc  
  #-o :   pls
-
  #o  :   ps 
 #@   :  pc  
  #o  :   ps 
-
    :    
#@# : pcp
    :    
-
      :      
/#@#  : lpcp 
      :      
-
      :      
 #@#\ :  pcpl
      :      
-
  o   :   s  
 #@#) :  pcpl
      :      
-
  o   :   s  
 #@#  :  pcp 
      :      
-
o   o : s   s
\#@#/ : lpcpl
      :      
-
o     : s    
\#@#  : lpcp 
      :      
-
    o :     s
 #@#/ :  pcpl
      :      
-
    o :     s
 #@#/ :  pcpl
      :      
-
   o  :    s 
 #@#| :  pcpl
      :      
-
 o o  :  s s 
 #@#  :  pcp 
      :      
-
 ##   :  pp  
 #@#  :  pcp 
  ##  :   pp 
-
 ##-  :  ppl 
 #@#  :  pcp 
  ##  :   pp 
-
 ##   :  pp  
 #@#/ :  pcpl
  ##  :   pp 
-
 ##o  :  pps 
 #@#) :  pcpl
  ##  :   pp 
-
 ##o  :  pps 
 #@#  :  pcp 
  ##  :   pp 
-
 ##o  :  pps 
 #@#  :  pcp 
  ##o :   pps
-
 ##o  :  pps 
 #@#  :  pcp 
  ##  :   pp 
-
 ## o :  pp s
 #@#/ :  pcpl
  ##  :   pp 
-
 ##   :  pp  
 #@#  :  pcp 
  ##o :   pps
-
 ## o :  pp s
 #@#/ :  pcpl
  ##  :   pp 
-
 ##o  :  pps 
 #@#o :  pcps
  ##  :   pp 
=
 #  :  p 
 @  :  c 
 #  :  p 
-
 #  :  p 
 @  :  c 
 #- :  pl
-
    :    
#@# : pcp
    :    
-
  / :   l
#@# : pcp
    :    
-
    :    
#@# : pcp
    :    
-
  / :   l
#@# : pcp
    :    
=
o : p
$ haul
-##-o : uppls
 #@   :  pc  
 ##-o :  ppls
-
 ##-o :  ppls
 #@   :  pc  
-##-o : uppls
-
 o o  :  s s 
(#@#) : lpcpl
 "    :  u   
-
 o o  :  s s 
(#@#) : lpcpl
   "  :    u 
-
 ##-o :  ppls
 #@#o :  pcps
 /##  :  upp 
-
 ##-o :  ppls
/#@#o : upcps
  ##  :   pp 
=
 -#-o :  upls
 #@   :  pc  
  #-o :   pls
-
  #-o :   pls
 #@   :  pc  
 -#-o :  upls
-
 o o  :  s s 
 #@#  :  pcp 
 "    :  u   
-
 o o  :  s s 
 #@#  :  pcp 
   "  :    u 
-
 ##o  :  pps 
 #@#o :  pcps
 /##  :  upp 
-
 ##o  :  pps 
/#@#o : upcps
  ##  :   pp 
=
 #  :  p 
 @= :  cs
 #  :  p 
-
 #  :  p 
-@= : ucs
 #  :  p 
-
 n  :  s 
#@# : pcp
    :    
-
 n  :  s 
#@# : pcp
 |  :  u 
-
  / :   s
#@# : pcp
    :    
-
  / :   s
#@# : pcp
/   : u  
=
o : p
$ child
  #   :   p  
 #o=  :  pcu 
  #-  :   pl 
-
  #-  :   pl 
 #o=  :  pcu 
  #   :   p  
-
  #   :   p  
 #o=  :  pcu 
  #   :   p  
-
  #   :   p  
=#o   : upc  
  #   :   p  
-
n   : u  
#o# : pcp
  | :   u
-
  n :   u
#o# : pcp
|   : u  
-
    :    
#o# : pcp
"   : u  
-
    :    
#o# : pcp
  " :   u
-
  / :   u
#o# : pcp
/   : u  
-
  | :   u
#o# : pcp
|   : u  
-
  / :   u
#o# : pcp
    :    
-
    :    
#o# : pcp
/   : u  
=
  #   :   p  
 #o=  :  pcu 
  #-  :   pl 
-
  #-  :   pl 
 #o=  :  pcu 
  #   :   p  
-
  #   :   p  
 #o=  :  pcu 
  #   :   p  
-
  #   :   p  
=#o   : upc  
  #   :   p  
-
n   : u  
#o# : pcp
  | :   u
-
  n :   u
#o# : pcp
|   : u  
-
    :    
#o# : pcp
"   : u  
-
    :    
#o# : pcp
  " :   u
-
  / :   u
#o# : pcp
/   : u  
-
  | :   u
#o# : pcp
|   : u  
-
  / :   u
#o# : pcp
    :    
-
    :    
#o# : pcp
/   : u  
=
 =  :  p 
-o  : uc 
 =  :  p 
-
 =  :  p 
 o- :  cu
 =  :  p 
-
|   : u  
(o) : pcp
    :    
-
    :    
(o) : pcp
  | :   u
-
  / :   u
/o/ : pcp
    :    
-
    :    
/o/ : pcp
/   : u  
=
. : p
$ child-idle
  #   :   p  
 #o   :  pc  
  #   :   p  
-
  #-  :   pl 
 #o   :  pc  
  #   :   p  
-
  #   :   p  
 #o   :  pc  
  #-  :   pl 
-
  #/  :   pl 
 #o   :  pc  
  #\  :   pl 
-
    :    
#o# : pcp
    :    
-
      :      
/#o#  : lpcp 
      :      
-
      :      
 #o#\ :  pcpl
      :      
-
      :      
\#o#/ : lpcpl
      :      
-
      :      
 #o#  :  pcp 
      :      
-
  -   :   l  
 #o#  :  pcp 
      :      
-
      :      
 #o#/ :  pcpl
      :      
-
  -   :   l  
 #o#/ :  pcpl
      :      
=
  #   :   p  
 #o   :  pc  
  #   :   p  
-
  #-  :   pl 
 #o   :  pc  
  #   :   p  
-
  #   :   p  
 #o   :  pc  
  #-  :   pl 
-
  #/  :   pl 
 #o   :  pc  
  #\  :   pl 
-
    :    
#o# : pcp
    :    
-
      :      
/#o#  : lpcp 
      :      
-
      :      
 #o#\ :  pcpl
      :      
-
      :      
\#o#/ : lpcpl
      :      
-
      :      
 #o#  :  pcp 
      :      
-
  -   :   l  
 #o#  :  pcp 
      :      
-
      :      
 #o#/ :  pcpl
      :      
-
  -   :   l  
 #o#/ :  pcpl
      :      
=
= : p
o : c
= : p
-
(o) : pcp
-
/o/ : pcp
=
. : p
$ seated
  ##==  :   ppuu 
  #@    :   pc   
  ##==  :   ppuu 
-
  ##=   :   ppu  
  #@    :   pc   
  ##==  :   ppuu 
-
  ##==  :   ppuu 
  #@o   :   pcs  
  ##==  :   ppuu 
-
  ##==  :   ppuu 
  #@ %  :   pc h 
  ##-=  :   pplu 
-
  ##==  :   ppuu 
  #@    :   pc   
  ##-%  :   pplh 
-
 n n  :  u u 
(#@#) : lpcpl
      :      
-
 | n  :  u u 
(#@#) : lpcpl
      :      
-
 non  :  usu 
/#@#) : lpcpl
      :      
-
 n n% :  u uh
(#@#/ : lpcpl
      :      
-
 n%n  :  uhu 
(#@#) : lpcpl
      :      
-
 ##// :  ppuu
 #@#  :  pcp 
  ##  :   pp 
-
 ##/  :  ppu 
 #@#  :  pcp 
  ##  :   pp 
-
 ##/o :  ppus
 #@#  :  pcp 
  ##  :   pp 
-
 ##// :  ppuu
 #@#% :  pcph
  ##  :   pp 
-
 ##// :  ppuu
 #@#  :  pcp 
  ##% :   pph
=
  #=  :   pu 
 #@   :  pc  
  #=  :   pu 
-
  #   :   p  
 #@   :  pc  
  #=  :   pu 
-
  #=  :   pu 
 #@o  :  pcs 
  #=  :   pu 
-
  #=  :   pu 
 #@ % :  pc h
  #=  :   pu 
-
  #=  :   pu 
 #@   :  pc  
  #%  :   ph 
-
n n : u u
#@# : pcp
    :    
-
| n : u u
#@# : pcp
    :    
-
non : usu
#@# : pcp
    :    
-
 n n% :  u uh
 #@#  :  pcp 
      :      
-
n%n : uhu
#@# : pcp
    :    
-
 ##// :  ppuu
 #@#  :  pcp 
  ##  :   pp 
-
 ##/  :  ppu 
 #@#  :  pcp 
  ##  :   pp 
-
 ##/o :  ppus
 #@#  :  pcp 
  ##  :   pp 
-
 ##// :  ppuu
 #@#% :  pcph
  ##  :   pp 
-
 ##// :  ppuu
 #@#  :  pcp 
  ##% :   pph
=
 #= :  pu
 @  :  c 
 #= :  pu
-
" " : u u
#@# : pcp
    :    
-
 // :  uu
#@# : pcp
    :    
=
o : f
$ rower
      :      
 ##   :  pp  
 #@   :  pc  
 ##\  :  ppt 
    0 :     t
-
      :      
 ##   :  pp  
 #@   :  pc  
 /#   :  tp  
0     : t    
-
      0 :       t
     /  :      t 
 (#@#   :  lpcp  
        :        
        :        
-
        :        
        :        
 (#@#\  :  lpcpt 
      0 :       t
        :        
-
        :        
  ##    :   pp   
  #@#-0 :   pcptt
   ##   :    pp  
        :        
-
        :        
  ##    :   pp   
  #@#   :   pcp  
   ##   :    pp  
    |0  :     tt 
=
      :      
  #   :   p  
  @   :   c  
  #\  :   pt 
    0 :     t
-
      :      
  #   :   p  
  @   :   c  
 /#   :  tp  
0     : t    
-
      0 :       t
     /  :      t 
  #@#   :   pcp  
        :        
        :        
-
        :        
        :        
  #@#   :   pcp  
     \  :      t 
      0 :       t
-
        :        
  #     :   p    
   @ -0 :    c tt
    #   :     p  
        :        
-
        :        
  #     :   p    
   @    :    c   
    #   :     p  
    |0  :     tt 
=
# : p
@ : c
# : p
-
#@#/  : pcpt 
-
#   : p  
 @- :  ct
  # :   p
=
o : s
$ fisher
  ##=%& :   pplhh
  #@ %  :   pc h 
  ##    :   pp   
-
   ##   :    pp  
  #@#   :   pcp  
%&=#    : hhlp   
-
  ##==o :   pplls
  #@    :   pc   
  ##==o :   pplls
-
  ##==o :   pplls
  #@    :   pc   
  ##o   :   pps  
-
  ##o   :   pps  
  #@    :   pc   
  ##==o :   pplls
-
  ##\   :   ppl  
  #@#%& :   pcphh
  ##/   :   ppl  
-
  ##==  :   ppuu 
  #@    :   pc   
  ##-() :   pplhh
-
 %&     :  hh    
 /#@#)  :  lpcpl 
        :        
-
        :        
 (#@#\  :  lpcpl 
     %& :      hh
-
  o o   :   s s  
  | |   :   l l  
 (#@#)  :  lpcpl 
        :        
        :        
-
  o     :   s    
  | o   :   l s  
 (#@#)  :  lpcpl 
        :        
        :        
-
    o   :     s  
  o |   :   s l  
 (#@#)  :  lpcpl 
        :        
        :        
-
  %&%   :   hhh  
 \#@#/  :  lpcpl 
        :        
-
  n n() :   u uhh
 (#@#/  :  lpcpl 
        :        
-
  ##%&  :   pphh 
  #@#%  :   pcph 
   ##   :    pp  
-
  ##/   :   ppl  
  #@#   :   pcp  
 %&##   :  hhpp  
-
     o  :      s 
  ##/   :   ppl  
  #@# o :   pcp s
   ##/  :    ppl 
        :        
-
     o  :      s 
  ##/   :   ppl  
  #@#o  :   pcps 
   ##   :    pp  
        :        
-
        :        
  ##o   :   pps  
  #@# o :   pcp s
   ##/  :    ppl 
        :        
-
  ##-%& :   pplhh
  #@#%& :   pcphh
   ##/  :    ppl 
-
  ##//  :   ppuu 
  #@#   :   pcp  
   ##() :    pphh
=
  #%& :   phh
 #@   :  pc  
  #   :   p  
-
  #   :   p  
 #@   :  pc  
%&#   : hhp  
-
  #-o :   pls
 #@   :  pc  
  #-o :   pls
-
  #-o :   pls
 #@   :  pc  
  #o  :   ps 
-
  #o  :   ps 
 #@   :  pc  
  #-o :   pls
-
  #\  :   pl 
 #@%& :  pchh
  #/  :   pl 
-
  #=  :   pu 
 #@   :  pc  
  #() :   phh
-
%&    : hh   
 #@#  :  pcp 
      :      
-
      :      
 #@#  :  pcp 
   %& :    hh
-
 o o  :  s s 
 #@#  :  pcp 
      :      
-
 o    :  s   
 #@#  :  pcp 
      :      
-
   o  :    s 
 #@#  :  pcp 
      :      
-
 %&%  :  hhh 
 #@#  :  pcp 
      :      
-
 n () :  u hh
 #@#  :  pcp 
      :      
-
  ##%&  :   pphh 
  #@#   :   pcp  
   ##   :    pp  
-
  ##    :   pp   
  #@#   :   pcp  
 %&##   :  hhpp  
-
  ##/o  :   ppls 
  #@#   :   pcp  
   ##-o :    ppls
-
  ##/o  :   ppls 
  #@#   :   pcp  
   ##   :    pp  
-
  ##    :   pp   
  #@#   :   pcp  
   ##-o :    ppls
-
  ##%%  :   pphh 
  #@#&  :   pcph 
   ##   :    pp  
-
  ##/   :   ppu  
  #@#   :   pcp  
   ##() :    pphh
=
 #% :  ph
 @  :  c 
 #  :  p 
-
 #  :  p 
 @  :  c 
%#  : hp 
-
 #- :  pl
 @  :  c 
 #- :  pl
-
 #- :  pl
 @  :  c 
 #  :  p 
-
 #  :  p 
 @  :  c 
 #- :  pl
-
 #  :  p 
 @% :  ch
 #  :  p 
-
 #  :  p 
 @  :  c 
 #) :  ph
-
%   : h  
#@# : pcp
    :    
-
    :    
#@# : pcp
  % :   h
-
| | : l l
#@# : pcp
    :    
-
|   : l  
#@# : pcp
    :    
-
  | :   l
#@# : pcp
    :    
-
 %  :  h 
#@# : pcp
    :    
-
  ) :   h
#@# : pcp
    :    
-
#%  : ph 
 @  :  c 
  # :   p
-
#   : p  
 @  :  c 
% # : h p
-
#/  : pl 
 @/ :  cl
  # :   p
-
#/  : pl 
 @  :  c 
  # :   p
-
#   : p  
 @/ :  cl
  # :   p
-
# % : p h
 @  :  c 
  # :   p
-
#   : p  
 @) :  ch
  # :   p
=
@ : c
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
$ wave
 ##/o :  ppls
 #@   :  pc  
 ##\o :  ppls
-
  o   :   s  
 ##   :  pp  
 #@   :  pc  
 ##   :  pp  
  o   :   s  
-
o   o : s   s
\#@#/ : lpcpl
      :      
-
        :        
o-#@#-o : slpcpls
        :        
-
  o   :   s  
 ##   :  pp  
 #@#o :  pcps
  ##  :   pp 
      :      
-
o     : s    
 ##   :  pp  
 #@#  :  pcp 
  ##  :   pp 
    o :     s
=
  #/  :   pl 
 #@   :  pc  
  #\  :   pl 
-
  #-o :   pls
 #@   :  pc  
  #-o :   pls
-
o   o : s   s
\#@#/ : lpcpl
      :      
-
      :      
-#@#- : lpcpl
      :      
-
  /   :   l  
 #@#/ :  pcpl
      :      
-
\     : l    
 #@#  :  pcp 
    \ :     l
=
\@/ : pcp
-
-@- : pcp
=
\o/ : ppp
-
-o- : ppp
=
Y : p
-
o : p
$ wave-one
 ##/o :  ppls
 #@   :  pc  
 ##   :  pp  
-
  o   :   s  
 ##   :  pp  
 #@   :  pc  
 ##   :  pp  
      :      
-
    o :     s
 #@#/ :  pcpl
      :      
-
        :        
  #@#-o :   pcpls
        :        
-
      :      
 ##   :  pp  
 #@#o :  pcps
  ##  :   pp 
      :      
-
      :      
 ##   :  pp  
 #@#  :  pcp 
  ##  :   pp 
    o :     s
=
  #/  :   pl 
 #@   :  pc  
  #   :   p  
-
  #-o :   pls
 #@   :  pc  
  #   :   p  
-
    o :     s
 #@#/ :  pcpl
      :      
-
      :      
 #@#- :  pcpl
      :      
-
      :      
 #@#/ :  pcpl
      :      
-
      :      
 #@#  :  pcp 
    \ :     l
=
 @/ :  cp
-
 @- :  cp
=
 o/ :  pp
-
 o- :  pp
=
Y : p
-
o : p
$ hang
\ @ / : s c s
 ###  :  ppp 
 ###  :  ppp 
 / |  :  u u 
-
\ @ / : s c s
 ###  :  ppp 
 ###  :  ppp 
 | \  :  u u 
=
\@/ : scs
 #  :  p 
/ | : u u
-
\@/ : scs
 #  :  p 
| \ : u u
=
\@/ : scs
 |  :  u 
-
\@/ : scs
 "  :  u 
=
o : p
$ hat
O : c
=
O : c
$ bands
 =    :  a   
      :      
 =    :  a   
-
      :      
 = =  :  a a 
      :      
-
 =    :  a   
      :      
   =  :    a 
=
      :      
 =    :  a   
      :      
-
      :      
      :      
  =   :   a  
-
      :      
 =    :  a   
      :      
=
    :    
=   : a  
    :    
-
    :    
    :    
 =  :  a 
-
    :    
    :    
=   : a  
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
 #    :  a   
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
&     : a    
-
      :      
      :      
    & :     a
-
      :      
      :      
    & :     a
=
    :    
    :    
&   : a  
-
    & :     a
-
      :      
      :      
    & :     a
$ cane
        :        
        :        
     -  :      b 
-
        :        
        :        
    -   :     b  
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
$ sack
      :      
      :      
      :      
      :      
  (&) :   www
-
          :          
          :          
      (&) :       www
-
        :        
        :        
        :        
        :        
    (&) :     www
=
    :    
    :    
    :    
    :    
  & :   w
-
      :      
    & :     w
      :      
-
      :      
      :      
    & :     w
=
    :    
    :    
  & :   w
-
      :      
    & :     w
      :      
-
    :    
    :    
  & :   w
$ buckets
      [~] :       tgt
          :          
          :          
          :          
      [-] :       tgt
-
[~]   [-] : tgt   tgt
          :          
          :          
          :          
          :          
-
    [~]   :     tgt  
          :          
          :          
      [-] :       tgt
          :          
=
    O :     t
      :      
      :      
      :      
    O :     t
-
O   O : t   t
      :      
      :      
      :      
      :      
-
   O  :    t 
      :      
    O :     t
      :      
      :      
=
    O :     t
      :      
      :      
      :      
    O :     t
-
O   O : t   t
      :      
      :      
      :      
      :      
-
   O  :    t 
      :      
    O :     t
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
[%] : tbt
=
% : b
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

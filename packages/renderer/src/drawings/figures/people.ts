/**
 * People, from above, facing right, then up, then up and to the right; how they are written:
 * drawings/stamps.ts. Their head is always in the middle, so they keep their place from one step to
 * the next, and what they wear and carry (from `hat` on) can be laid over them. Their shoulders are lit
 * at the top left and shaded at the bottom right, and a character of their face is in front of their
 * hair. The first two steps have a foot ahead and the other two are the body alone, which is all that
 * is drawn of whoever glides: their hands and feet go by themselves (movers/gait.ts). Only who hangs from
 * the visitor's hand (`hang`), and from further away whoever waves (`wave`, or `wave-one` with one
 * arm), is seen from the front, whichever way they faced.
 */
export const PEOPLE = String.raw`
$ adult
  88=o  :   llls 
 o8@)o  :  wpcsw 
 o88    :  sdd   
-
 o88    :  sll   
 o8@)o  :  wpcsw 
  88=o  :   ddds 
-
  88    :   ll   
  8@)   :   pcs  
  88    :   dd   
-
  88    :   ll   
  8@)   :   pcs  
  88    :   dd   
-
o _n  : s sw 
(8@8) : lpcpd
 u  o :  w  s
-
 n_ o :  ws s
(8@8) : lpcpd
o  u  : s  w 
-
  _   :   s  
(8@8) : lpcpd
      :      
-
  _   :   s  
(8@8) : lpcpd
      :      
-
 88.o :  llsw
 8@8o :  pcps
o 88  : w dd 
-
 88o  :  lls 
o8@8  : wpcp 
  88o :   dds
-
 88.  :  lls 
 8@8  :  pcp 
  88  :   dd 
-
 88.  :  lls 
 8@8  :  pcp 
  88  :   dd 
=
  8=o :   lls
o8@)o : wpcsw
o 8   : s d  
-
o 8   : s l  
o8@)o : wpcsw
  8=o :   dds
-
  8   :   l  
 8@)  :  pcs 
  8   :   d  
-
  8   :   l  
 8@)  :  pcs 
  8   :   d  
-
o _n  : s sw 
 8@8  :  pcp 
 u  o :  w  s
-
 n_ o :  ws s
 8@8  :  pcp 
o  u  : s  w 
-
  _   :   s  
 8@8  :  pcp 
      :      
-
  _   :   s  
 8@8  :  pcp 
      :      
-
 88.o :  llsw
 8@8o :  pcps
o 88  : w dd 
-
 88o  :  lls 
o8@8  : wpcp 
  88o :   dds
-
 88.  :  lls 
 8@8  :  pcp 
  88  :   dd 
-
 88.  :  lls 
 8@8  :  pcp 
  88  :   dd 
=
 8o :  ls
(@) : pcs
 8  :  d 
-
 8  :  l 
(@) : pcs
 8o :  ds
-
 8  :  l 
(@) : pcs
 8  :  d 
-
 8  :  l 
(@) : pcs
 8  :  d 
-
 _n :  sw
d@b : pcp
u   : w  
-
n_  : ws 
d@b : pcp
  u :   w
-
 _  :  s 
d@b : pcp
    :    
-
 _  :  s 
d@b : pcp
    :    
-
8 . : l s
(@8 : pcp
o   : w  
-
8 . : l s
(@8 : pcp
  o :   s
-
8 . : l s
(@8 : pcp
    :    
-
8 . : l s
(@8 : pcp
    :    
=
o : p
$ idle
 88   :  ll  
 8@)  :  pcs 
 88   :  dd  
-
 88-  :  lll 
 8@)  :  pcs 
 88   :  dd  
-
 88   :  ll  
 8@)  :  pcs 
 88-  :  ddd 
-
 88   :  ll  
 8@o  :  pcs 
 88/  :  ddd 
-
 88\  :  lll 
 8@)o :  pcss
 88/  :  ddd 
-
 88/o :  llls
 8@)  :  pcs 
 88\o :  ddds
-
 88-o :  llls
 8@)  :  pcs 
 88   :  dd  
-
 88   :  ll  
 8@)  :  pcs 
 88-o :  ddds
-
      :      
 88   :  ll  
 8@)  :  pcs 
 88\  :  ddd 
    o :     s
-
      :      
 88   :  ll  
 8@)  :  pcs 
 88-o :  ddds
      :      
-
 88-o :  llls
 8@)  :  pcs 
 88-o :  ddds
-
  _   :   s  
(8@8) : lpcpd
      :      
-
  _   :   s  
/8@8) : lpcpd
      :      
-
  _   :   s  
(8@8\ : lpcpd
      :      
-
  o_  :   sl 
(8@8) : lpcpd
      :      
-
 /o\  :  lsl 
(8@8) : lpcpd
      :      
-
o _ o : s s s
\8@8/ : lpcpd
      :      
-
o _   : s s  
\8@8) : lpcpd
      :      
-
  _ o :   s s
(8@8/ : lpcpd
      :      
-
      o :       s
   _ /  :    s l 
 (8@8   :  lpcp  
        :        
        :        
-
     o  :      s 
   _ |  :    s l 
 (8@8   :  lpcp  
        :        
        :        
-
 o_o  :  sss 
/8@8\ : lpcpd
      :      
-
 88.  :  lls 
 8@8  :  pcp 
  88  :   dd 
-
 88-  :  lll 
 8@8  :  pcp 
  88  :   dd 
-
 88.  :  lls 
 8@8/ :  pcpd
  88  :   dd 
-
 88o  :  lls 
 8@8) :  pcpd
  88  :   dd 
-
 88-o :  llls
 8@8| :  pcpd
  88  :   dd 
-
  o     :   s    
  88.   :   lls  
  8@8   :   pcp  
   88-o :    ddds
        :        
-
 88-o :  llls
 8@8  :  pcp 
  88  :   dd 
-
 88.o :  llss
 8@8/ :  pcpd
  88  :   dd 
-
  88.   :   lls  
  8@8   :   pcp  
   88-o :    ddds
-
  88. o :   lls s
  8@8/  :   pcpd 
   88   :    dd  
-
 88-o :  llls
 8@8o :  pcps
  88  :   dd 
=
  8   :   l  
 8@)  :  pcs 
  8   :   d  
-
  8-  :   ll 
 8@)  :  pcs 
  8   :   d  
-
  8   :   l  
 8@)  :  pcs 
  8-  :   dd 
-
  8   :   l  
 8@o  :  pcs 
  8/  :   dd 
-
  8\  :   ll 
 8@o  :  pcs 
  8/  :   dd 
-
  8/  :   ll 
 8@)  :  pcs 
  8\  :   dd 
-
  8-o :   lls
 8@)  :  pcs 
  8   :   d  
-
  8   :   l  
 8@)  :  pcs 
  8-o :   dds
-
  8   :   l  
 8@)  :  pcs 
  8\o :   dds
-
  8   :   l  
 8@)  :  pcs 
  8-o :   dds
-
  8o  :   ls 
 8@)  :  pcs 
  8o  :   ds 
-
 _  :  s 
8@8 : pcp
    :    
-
  _   :   s  
/8@8  : lpcp 
      :      
-
  _   :   s  
 8@8\ :  pcpd
      :      
-
  o   :   s  
 8@8) :  pcpd
      :      
-
  o   :   s  
 8@8  :  pcp 
      :      
-
o _ o : s s s
\8@8/ : lpcpd
      :      
-
o _   : s s  
\8@8  : lpcp 
      :      
-
  _ o :   s s
 8@8/ :  pcpd
      :      
-
  _ o :   s s
 8@8/ :  pcpd
      :      
-
  _o  :   ss 
 8@8| :  pcpd
      :      
-
 o_o  :  sss 
 8@8  :  pcp 
      :      
-
 88.  :  lls 
 8@8  :  pcp 
  88  :   dd 
-
 88-  :  lll 
 8@8  :  pcp 
  88  :   dd 
-
 88.  :  lls 
 8@8/ :  pcpd
  88  :   dd 
-
 88o  :  lls 
 8@8) :  pcpd
  88  :   dd 
-
 88o  :  lls 
 8@8  :  pcp 
  88  :   dd 
-
 88o  :  lls 
 8@8  :  pcp 
  88o :   dds
-
 88o  :  lls 
 8@8  :  pcp 
  88  :   dd 
-
 88.o :  llss
 8@8/ :  pcpd
  88  :   dd 
-
 88.  :  lls 
 8@8  :  pcp 
  88o :   dds
-
 88.o :  llss
 8@8/ :  pcpd
  88  :   dd 
-
 88o  :  lls 
 8@8o :  pcps
  88  :   dd 
=
 8  :  l 
(@) : pcs
 8  :  d 
-
 8  :  l 
(@) : pcs
 8- :  dd
-
 _  :  s 
d@b : pcp
    :    
-
 _/ :  sl
d@b : pcp
    :    
-
8 . : l s
(@8 : pcp
    :    
-
8 / : l l
(@8 : pcp
    :    
=
o : p
$ haul
o88-o : wllls
 8@)  :  pcs 
 88-o :  ddds
-
 88-o :  llls
 8@)  :  pcs 
o88-o : wddds
-
 88-o :  llls
 8@)  :  pcs 
 88-o :  ddds
-
 88-o :  llls
 8@)  :  pcs 
 88-o :  ddds
-
 o_o  :  sss 
(8@8) : lpcpd
 o    :  w   
-
 o_o  :  sss 
(8@8) : lpcpd
   o  :    w 
-
 o_o  :  sss 
(8@8) : lpcpd
      :      
-
 o_o  :  sss 
(8@8) : lpcpd
      :      
-
 88-o :  llls
 8@8o :  pcps
 o88  :  wdd 
-
 88-o :  llls
o8@8o : wpcps
  88  :   dd 
-
 88-o :  llls
 8@8o :  pcps
  88  :   dd 
-
 88-o :  llls
 8@8o :  pcps
  88  :   dd 
=
 o8-o :  wlls
 8@)  :  pcs 
  8-o :   dds
-
  8-o :   lls
 8@)  :  pcs 
 o8-o :  wdds
-
  8-o :   lls
 8@)  :  pcs 
  8-o :   dds
-
  8-o :   lls
 8@)  :  pcs 
  8-o :   dds
-
 o_o  :  sss 
 8@8  :  pcp 
 o    :  w   
-
 o_o  :  sss 
 8@8  :  pcp 
   o  :    w 
-
 o_o  :  sss 
 8@8  :  pcp 
      :      
-
 o_o  :  sss 
 8@8  :  pcp 
      :      
-
 88o  :  lls 
 8@8o :  pcps
 o88  :  wdd 
-
 88o  :  lls 
o8@8o : wpcps
  88  :   dd 
-
 88o  :  lls 
 8@8o :  pcps
  88  :   dd 
-
 88o  :  lls 
 8@8o :  pcps
  88  :   dd 
=
 8  :  l 
(@= : pcs
 8  :  d 
-
 8  :  l 
o@= : wcs
 8  :  d 
-
 8  :  l 
(@= : pcs
 8  :  d 
-
 8  :  l 
(@= : pcs
 8  :  d 
-
 n  :  s 
d@b : pcp
    :    
-
 n  :  s 
d@b : pcp
 o  :  w 
-
 n  :  s 
d@b : pcp
    :    
-
 n  :  s 
d@b : pcp
    :    
-
8 / : l s
(@8 : pcp
    :    
-
8 / : l s
(@8 : pcp
o   : w  
-
8 / : l s
(@8 : pcp
    :    
-
8 / : l s
(@8 : pcp
    :    
=
o : p
$ child
  8o  :   ls 
o(@)o : wpcsw
 o8   :  sd  
-
 o8   :  sl  
o(@)o : wpcsw
  8o  :   ds 
-
  8   :   l  
 (@)  :  pcs 
  8   :   d  
-
  8   :   l  
 (@)  :  pcs 
  8   :   d  
-
o _n  : s sw 
 d@b  :  pcp 
 u  o :  w  s
-
 n_ o :  ws s
 d@b  :  pcp 
o  u  : s  w 
-
  _   :   s  
 d@b  :  pcp 
      :      
-
  _   :   s  
 d@b  :  pcp 
      :      
-
 8 .o :  l sw
 (@8  :  pcp 
o     : w    
-
 8 .  :  l s 
o(@8  : wpcp 
   o  :    s 
-
 8 .  :  l s 
 (@8  :  pcp 
      :      
-
 8 .  :  l s 
 (@8  :  pcp 
      :      
=
  8o  :   ls 
o(@)o : wpcsw
 o8   :  sd  
-
 o8   :  sl  
o(@)o : wpcsw
  8o  :   ds 
-
  8   :   l  
 (@)  :  pcs 
  8   :   d  
-
  8   :   l  
 (@)  :  pcs 
  8   :   d  
-
o _n  : s sw 
 d@b  :  pcp 
 u  o :  w  s
-
 n_ o :  ws s
 d@b  :  pcp 
o  u  : s  w 
-
  _   :   s  
 d@b  :  pcp 
      :      
-
  _   :   s  
 d@b  :  pcp 
      :      
-
 8 .o :  l sw
 (@8  :  pcp 
o     : w    
-
 8 .  :  l s 
o(@8  : wpcp 
   o  :    s 
-
 8 .  :  l s 
 (@8  :  pcp 
      :      
-
 8 .  :  l s 
 (@8  :  pcp 
      :      
=
(o) : pcs
-
(o) : pcp
-
(o) : pcp
=
. : p
$ child-idle
  8   :   l  
 (@)  :  pcs 
  8   :   d  
-
  8-  :   ll 
 (@)  :  pcs 
  8   :   d  
-
  8   :   l  
 (@)  :  pcs 
  8-  :   dd 
-
  8/  :   ll 
 (@)  :  pcs 
  8\  :   dd 
-
 _  :  s 
d@b : pcp
    :    
-
  _   :   s  
/d@b  : lpcp 
      :      
-
  _   :   s  
 d@b\ :  pcpd
      :      
-
  _   :   s  
\d@b/ : lpcpd
      :      
-
 8 .  :  l s 
 (@8  :  pcp 
      :      
-
 8-.  :  lls 
 (@8  :  pcp 
      :      
-
 8 .  :  l s 
 (@8/ :  pcpd
      :      
-
 8-.  :  lls 
 (@8/ :  pcpd
      :      
=
  8   :   l  
 (@)  :  pcs 
  8   :   d  
-
  8-  :   ll 
 (@)  :  pcs 
  8   :   d  
-
  8   :   l  
 (@)  :  pcs 
  8-  :   dd 
-
  8/  :   ll 
 (@)  :  pcs 
  8\  :   dd 
-
 _  :  s 
d@b : pcp
    :    
-
  _   :   s  
/d@b  : lpcp 
      :      
-
  _   :   s  
 d@b\ :  pcpd
      :      
-
  _   :   s  
\d@b/ : lpcpd
      :      
-
 8 .  :  l s 
 (@8  :  pcp 
      :      
-
 8-.  :  lls 
 (@8  :  pcp 
      :      
-
 8 .  :  l s 
 (@8/ :  pcpd
      :      
-
 8-.  :  lls 
 (@8/ :  pcpd
      :      
=
(o) : pcs
-
(o) : pcp
-
(o) : pcp
=
. : p
$ seated
  88==  :   lluu 
  8@)   :   pcs  
  88==  :   dduu 
-
  88=   :   llu  
  8@)   :   pcs  
  88==  :   dduu 
-
  88==  :   lluu 
  8@o   :   pcs  
  88==  :   dduu 
-
  88==  :   lluu 
  8@)%  :   pcsh 
  88-=  :   dddu 
-
  88==  :   lluu 
  8@)   :   pcs  
  88-%  :   dddh 
-
 n_n  :  usu 
(8@8) : lpcpd
      :      
-
 |_n  :  usu 
(8@8) : lpcpd
      :      
-
 non  :  usu 
/8@8) : lpcpd
      :      
-
 n_n% :  usuh
(8@8/ : lpcpd
      :      
-
 n%n  :  uhu 
(8@8) : lpcpd
      :      
-
 88// :  lluu
 8@8  :  pcp 
  88  :   dd 
-
 88/  :  llu 
 8@8  :  pcp 
  88  :   dd 
-
 88/o :  llus
 8@8  :  pcp 
  88  :   dd 
-
 88// :  lluu
 8@8% :  pcph
  88  :   dd 
-
 88// :  lluu
 8@8  :  pcp 
  88% :   ddh
=
  8=  :   lu 
 8@)  :  pcs 
  8=  :   du 
-
  8   :   l  
 8@)  :  pcs 
  8=  :   du 
-
  8=  :   lu 
 8@o  :  pcs 
  8=  :   du 
-
  8=  :   lu 
 8@)% :  pcsh
  8=  :   du 
-
  8=  :   lu 
 8@)  :  pcs 
  8%  :   dh 
-
n_n : usu
8@8 : pcp
    :    
-
|_n : usu
8@8 : pcp
    :    
-
non : usu
8@8 : pcp
    :    
-
 n_n% :  usuh
 8@8  :  pcp 
      :      
-
n%n : uhu
8@8 : pcp
    :    
-
 88// :  lluu
 8@8  :  pcp 
  88  :   dd 
-
 88/  :  llu 
 8@8  :  pcp 
  88  :   dd 
-
 88/o :  llus
 8@8  :  pcp 
  88  :   dd 
-
 88// :  lluu
 8@8% :  pcph
  88  :   dd 
-
 88// :  lluu
 8@8  :  pcp 
  88% :   ddh
=
 8= :  lu
(@) : pcs
 8= :  du
-
n_n : usu
d@b : pcp
    :    
-
8// : luu
(@8 : pcp
    :    
=
o : f
$ rower
      :      
 88   :  ll  
 8@)  :  pcs 
 88\  :  ddt 
    0 :     t
-
      :      
 88   :  ll  
 8@)  :  pcs 
 /8   :  td  
0     : t    
-
      0 :       t
   _ /  :    s t 
 (8@8   :  lpcp  
        :        
        :        
-
        :        
   _    :    s   
 (8@8\  :  lpcpt 
      0 :       t
        :        
-
        :        
  88.   :   lls  
  8@8-0 :   pcptt
   88   :    dd  
        :        
-
        :        
  88.   :   lls  
  8@8   :   pcp  
   88   :    dd  
    |0  :     tt 
=
      :      
  8   :   l  
  @)  :   cs 
  8\  :   dt 
    0 :     t
-
      :      
  8   :   l  
  @)  :   cs 
 /8   :  td  
0     : t    
-
      0 :       t
   _ /  :    s t 
  8@8   :   pcp  
        :        
        :        
-
        :        
   _    :    s   
  8@8   :   pcp  
     \  :      t 
      0 :       t
-
        :        
  8 .   :   l s  
   @ -0 :    c tt
    8   :     d  
        :        
-
        :        
  8 .   :   l s  
   @    :    c   
    8   :     d  
    |0  :     tt 
=
8 : l
@ : c
8 : d
-
d@b/  : pcpt 
-
8 . : l s
 @- :  ct
  8 :   d
=
o : s
$ fisher
  88=%& :   lllhh
  8@)%  :   pcsh 
  88    :   dd   
-
   88   :    ll  
  8@8   :   pcp  
%&=8    : hhdd   
-
  88==o :   lllls
  8@)   :   pcs  
  88==o :   dddds
-
  88==o :   lllls
  8@)   :   pcs  
  88o   :   dds  
-
  88o   :   lls  
  8@)   :   pcs  
  88==o :   dddds
-
  88\   :   lll  
  8@8%& :   pcphh
  88/   :   ddd  
-
  88==  :   lluu 
  8@)   :   pcs  
  88-() :   dddhh
-
 %&_    :  hhs   
 /8@8)  :  lpcpd 
        :        
-
   _    :    s   
 (8@8\  :  lpcpd 
     %& :      hh
-
  o o   :   s s  
  |_|   :   lsl  
 (8@8)  :  lpcpd 
        :        
        :        
-
  o     :   s    
  |_o   :   lss  
 (8@8)  :  lpcpd 
        :        
        :        
-
    o   :     s  
  o_|   :   ssl  
 (8@8)  :  lpcpd 
        :        
        :        
-
  %&%   :   hhh  
 \8@8/  :  lpcpd 
        :        
-
  n_n() :   usuhh
 (8@8/  :  lpcpd 
        :        
-
  88%&  :   llhh 
  8@8%  :   pcph 
   88   :    dd  
-
  88/   :   lll  
  8@8   :   pcp  
 %&88   :  hhdd  
-
     o  :      s 
  88/   :   lll  
  8@8 o :   pcp s
   88/  :    ddd 
        :        
-
     o  :      s 
  88/   :   lll  
  8@8o  :   pcps 
   88   :    dd  
        :        
-
        :        
  88o   :   lls  
  8@8 o :   pcp s
   88/  :    ddd 
        :        
-
  88-%& :   lllhh
  8@8%& :   pcphh
   88/  :    ddd 
-
  88//  :   lluu 
  8@8   :   pcp  
   88() :    ddhh
=
  8%& :   lhh
 8@)  :  pcs 
  8   :   d  
-
  8   :   l  
 8@)  :  pcs 
%&8   : hhd  
-
  8-o :   lls
 8@)  :  pcs 
  8-o :   dds
-
  8-o :   lls
 8@)  :  pcs 
  8o  :   ds 
-
  8o  :   ls 
 8@)  :  pcs 
  8-o :   dds
-
  8\  :   ll 
 8@%& :  pchh
  8/  :   dd 
-
  8=  :   lu 
 8@)  :  pcs 
  8() :   dhh
-
%&_   : hhs  
 8@8  :  pcp 
      :      
-
  _   :   s  
 8@8  :  pcp 
   %& :    hh
-
 o_o  :  sss 
 8@8  :  pcp 
      :      
-
 o_   :  ss  
 8@8  :  pcp 
      :      
-
  _o  :   ss 
 8@8  :  pcp 
      :      
-
 %&%  :  hhh 
 8@8  :  pcp 
      :      
-
 n_() :  ushh
 8@8  :  pcp 
      :      
-
  88%&  :   llhh 
  8@8   :   pcp  
   88   :    dd  
-
  88.   :   lls  
  8@8   :   pcp  
 %&88   :  hhdd  
-
  88/o  :   llls 
  8@8   :   pcp  
   88-o :    ddds
-
  88/o  :   llls 
  8@8   :   pcp  
   88   :    dd  
-
  88.   :   lls  
  8@8   :   pcp  
   88-o :    ddds
-
  88%%  :   llhh 
  8@8&  :   pcph 
   88   :    dd  
-
  88/   :   llu  
  8@8   :   pcp  
   88() :    ddhh
=
 8% :  lh
(@) : pcs
 8  :  d 
-
 8  :  l 
(@) : pcs
%8  : hd 
-
 8- :  ll
(@) : pcs
 8- :  dd
-
 8- :  ll
(@) : pcs
 8  :  d 
-
 8  :  l 
(@) : pcs
 8- :  dd
-
 8  :  l 
(@% : pch
 8  :  d 
-
 8  :  l 
(@) : pcs
 8) :  dh
-
%_  : hs 
d@b : pcp
    :    
-
 _  :  s 
d@b : pcp
  % :   h
-
|_| : lsl
d@b : pcp
    :    
-
|_  : ls 
d@b : pcp
    :    
-
 _| :  sl
d@b : pcp
    :    
-
 %  :  h 
d@b : pcp
    :    
-
 _) :  sh
d@b : pcp
    :    
-
8%. : lhs
 @  :  c 
  8 :   d
-
8 . : l s
 @  :  c 
% 8 : h d
-
8/. : lls
 @/ :  cd
  8 :   d
-
8/. : lls
 @  :  c 
  8 :   d
-
8 . : l s
 @/ :  cd
  8 :   d
-
8 % : l h
 @  :  c 
  8 :   d
-
8 . : l s
 @) :  ch
  8 :   d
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
 88/o :  llls
 8@)  :  pcs 
 88\o :  ddds
-
  o   :   s  
 88   :  ll  
 8@)  :  pcs 
 88   :  dd  
  o   :   s  
-
o _ o : s s s
\8@8/ : lpcpd
      :      
-
   _    :    s   
o-8@8-o : slpcpds
        :        
-
  o   :   s  
 88.  :  lls 
 8@8o :  pcps
  88  :   dd 
      :      
-
o     : s    
 88.  :  lls 
 8@8  :  pcp 
  88  :   dd 
    o :     s
=
  8/  :   ll 
 8@)  :  pcs 
  8\  :   dd 
-
  8-o :   lls
 8@)  :  pcs 
  8-o :   dds
-
o _ o : s s s
\8@8/ : lpcpd
      :      
-
  _   :   s  
-8@8- : lpcpd
      :      
-
  /.  :   ls 
 8@8/ :  pcpd
      :      
-
\  .  : l  s 
 8@8  :  pcp 
    \ :     d
=
\ / : l d
8@8 : pcp
    :    
-
. . : l d
8@8 : pcp
    :    
=
\o/ : ppp
-
-o- : ppp
=
Y : p
-
o : p
$ wave-one
 88/o :  llls
 8@)  :  pcs 
 88   :  dd  
-
  o   :   s  
 88   :  ll  
 8@)  :  pcs 
 88   :  dd  
      :      
-
  _ o :   s s
 8@8/ :  pcpd
      :      
-
   _    :    s   
  8@8-o :   pcpds
        :        
-
      :      
 88.  :  lls 
 8@8o :  pcps
  88  :   dd 
      :      
-
      :      
 88.  :  lls 
 8@8  :  pcp 
  88  :   dd 
    o :     s
=
  8/  :   ll 
 8@)  :  pcs 
  8   :   d  
-
  8-o :   lls
 8@)  :  pcs 
  8   :   d  
-
  _ o :   s s
 8@8/ :  pcpd
      :      
-
  _   :   s  
 8@8- :  pcpd
      :      
-
   .  :    s 
 8@8/ :  pcpd
      :      
-
   .  :    s 
 8@8  :  pcp 
    \ :     d
=
  / :   d
8@8 : pcp
    :    
-
  . :   d
8@8 : pcp
    :    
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
 888  :  ppp 
 888  :  ppp 
 / |  :  u u 
-
\ @ / : s c s
 888  :  ppp 
 888  :  ppp 
 | \  :  u u 
=
\@/ : scs
888 : lpd
/ | : u u
-
\@/ : scs
888 : lpd
| \ : u u
=
\@/ : scs
 8  :  p 
-
\@/ : scs
 H  :  p 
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

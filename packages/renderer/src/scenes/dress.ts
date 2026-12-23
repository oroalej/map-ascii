/**
 * What the people of a scene wear, carry and do that the map's own don't: drawn by hand from above,
 * laid over them round the same middle, and written as in drawings/stamps.ts: a size after each
 * `=`, a step after each `-`, first facing right, then up, then up and to the right.
 */
import { artsOf } from '../drawings/stamps';

const DRAWN = String.raw`
$ robe
 ##.  :  llp 
(#@#) : lpcpd
 ##'  :  pdd 
-
 .##  :  llp 
(#@#) : lpcpd
 '##  :  pdd 
-
 .#.  :  llp 
(#@#) : lpcpd
 ##'  :  pdd 
-
 .#.  :  llp 
(#@#) : lpcpd
 '##  :  pdd 
-
 .##  :  llp 
(#@#) : lpcpd
 ##'  :  pdd 
-
 ###  :  llp 
(#@#) : lpcpd
 '#'  :  pdd 
=
._. : lll
(@) : pcd
""' : pdd
-
._. : lll
(@) : pcd
'"" : pdd
=
(@) : pcd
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
#@# : pcp
    :    
-
    :    
#@~ : pch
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
$ pennant
      ~%# :       hhh
      %#~ :       hhh
     /    :      t   
          :          
          :          
          :          
          :          
-
      %#~ :       hhh
      #~% :       hhh
     /    :      t   
          :          
          :          
          :          
          :          
=
     ~% :      hh
    /   :     t  
        :        
        :        
        :        
-
     %~ :      hh
    /   :     t  
        :        
        :        
        :        
=
   ~% :    hh
      :      
      :      
-
   %~ :    hh
      :      
      :      
$ cornette
/#  : hh 
 O  :  h 
\#  : hh 
-
<#O#> : hhhhh
-
\#    : hh   
  O   :   h  
   #\ :    hh
=
^ : h
O : h
v : h
-
<O> : hhh
-
\   : h  
 O  :  h 
  \ :   h
=
<O> : hhh
$ brim
(O) : ccc
=
O : c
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
           #  :            b 
        --### :         ttbbb
           #  :            b 
-
 #  :  b 
### : bbb
 #  :  b 
    :    
    :    
    :    
    :    
    :    
    :    
-
         #  :          b 
        ### :         bbb
         #  :          b 
            :            
            :            
            :            
            :            
            :            
            :            
=
        -+- :         bbb
-
-+- : bbb
    :    
    :    
    :    
    :    
-
      -+- :       bbb
          :          
          :          
          :          
          :          
=
    + :     b
-
+ : b
  :  
  :  
-
  + :   b
    :    
    :    
$ crozier
        :        
        :        
     -? :      bb
-
    ? :     b
    | :     b
      :      
      :      
      :      
-
      ? :       b
     /  :      b 
        :        
=
    ? :     b
-
    ? :     b
      :      
      :      
-
    ? :     b
      :      
      :      
=
    ? :     b
-
  ? :   b
    :    
    :    
-
  ? :   b
    :    
    :    
$ flag
          ##=~# :           hhbbh
          #=~## :           hhbbh
         /      :          t     
                :                
                :                
                :                
                :                
-
          #=~## :           hhbbh
          =~##= :           hhbbh
         /      :          t     
                :                
                :                
                :                
                :                
-
          =~##= :           hhbbh
          ~##=~ :           hhbbh
         /      :          t     
                :                
                :                
                :                
                :                
-
      ##=~# :       hhbbh
      #=~## :       hhbbh
     |      :      t     
            :            
            :            
            :            
            :            
            :            
            :            
-
      #=~## :       hhbbh
      =~##= :       hhbbh
     |      :      t     
            :            
            :            
            :            
            :            
            :            
            :            
-
      =~##= :       hhbbh
      ~##=~ :       hhbbh
     |      :      t     
            :            
            :            
            :            
            :            
            :            
            :            
-
          ##=~# :           hhbbh
          #=~## :           hhbbh
         /      :          t     
                :                
                :                
                :                
                :                
                :                
                :                
-
          #=~## :           hhbbh
          =~##= :           hhbbh
         /      :          t     
                :                
                :                
                :                
                :                
                :                
                :                
-
          =~##= :           hhbbh
          ~##=~ :           hhbbh
         /      :          t     
                :                
                :                
                :                
                :                
                :                
                :                
=
        #=~ :         hbh
       /    :        t   
            :            
            :            
            :            
-
        =~# :         hbh
       /    :        t   
            :            
            :            
            :            
-
        ~#= :         hbh
       /    :        t   
            :            
            :            
            :            
-
      #=~ :       hbh
     |    :      t   
          :          
          :          
          :          
-
      =~# :       hbh
     |    :      t   
          :          
          :          
          :          
-
      ~#= :       hbh
     |    :      t   
          :          
          :          
          :          
-
        #=~ :         hbh
       /    :        t   
            :            
            :            
            :            
-
        =~# :         hbh
       /    :        t   
            :            
            :            
            :            
-
        ~#= :         hbh
       /    :        t   
            :            
            :            
            :            
=
   #~ :    hb
      :      
      :      
-
   =# :    hb
      :      
      :      
-
   ~= :    hb
      :      
      :      
-
 #~ :  hb
    :    
    :    
-
 =# :  hb
    :    
    :    
-
 ~= :  hb
    :    
    :    
-
   #~ :    hb
      :      
      :      
-
   =# :    hb
      :      
      :      
-
   ~= :    hb
      :      
      :      
$ torch
        (*) :         LLL
-
        {&} :         LLL
-
        (#) :         LLL
-
(*) : LLL
    :    
    :    
    :    
    :    
-
{&} : LLL
    :    
    :    
    :    
    :    
-
(#) : LLL
    :    
    :    
    :    
    :    
-
      (*) :       LLL
          :          
          :          
          :          
          :          
-
      {&} :       LLL
          :          
          :          
          :          
          :          
-
      (#) :       LLL
          :          
          :          
          :          
          :          
=
    * :     L
-
    & :     L
-
    ^ :     L
-
  * :   L
    :    
    :    
-
  & :   L
    :    
    :    
-
  ^ :   L
    :    
    :    
-
    * :     L
      :      
      :      
-
    & :     L
      :      
      :      
-
    ^ :     L
      :      
      :      
=
    * :     L
-
    & :     L
-
    ^ :     L
-
  * :   L
    :    
    :    
-
  & :   L
    :    
    :    
-
  ^ :   L
    :    
    :    
-
  * :   L
    :    
    :    
-
  & :   L
    :    
    :    
-
  ^ :   L
    :    
    :    
$ books
     =] :      hg
-
[=] : ghg
    :    
    :    
-
     =] :      hg
        :        
        :        
=
  = :   h
-
= : h
  :  
  :  
-
  = :   h
    :    
    :    
=
  = :   h
-
= : h
  :  
  :  
-
  = :   h
    :    
    :    
$ flowers
     %* :      hb
     *% :      bh
        :        
-
%*% : hbh
    :    
    :    
-
     %* :      hb
     %  :      h 
        :        
=
     %* :      hb
-
 %* :  hb
    :    
    :    
-
     %* :      hb
        :        
        :        
=
  * :   h
-
* : h
  :  
  :  
-
  * :   h
    :    
    :    
$ desk
[#] : sss
=
[#] : sss
=
# : s
$ hammer
    T :     h
-
      T :       h
-
        ' :         L
       T* :        hL
          :          
-
T : h
  :  
  :  
  :  
  :  
-
T : h
  :  
  :  
  :  
  :  
  :  
  :  
-
 T* :  hL
    :    
    :    
    :    
    :    
    :    
    :    
-
    T :     h
      :      
      :      
      :      
      :      
-
      T :       h
        :        
        :        
        :        
        :        
-
       T* :        hL
          :          
          :          
          :          
          :          
=
    T :     h
-
      T :       h
-
       T* :        hL
-
T : h
  :  
  :  
  :  
  :  
-
T : h
  :  
  :  
  :  
  :  
-
 T* :  hL
    :    
    :    
    :    
    :    
-
    T :     h
      :      
      :      
      :      
      :      
-
    T :     h
      :      
      :      
      :      
      :      
-
     T* :      hL
        :        
        :        
        :        
        :        
=
  t :   h
    :    
    :    
-
  t :   h
-
    ' :     L
   t  :    h 
      :      
-
t : h
  :  
  :  
-
t : h
  :  
  :  
-
 t' :  hL
    :    
    :    
-
  t :   h
    :    
    :    
-
  t :   h
    :    
    :    
-
   t' :    hL
      :      
      :      
`;

/** Whole bodies, and what is worn, carried or held, which is laid over them and turns along. */
export type Dress =
  | 'robe'
  | 'kneels'
  | 'kerchief'
  | 'pennant'
  | 'cornette'
  | 'brim'
  | 'lance'
  | 'rifle'
  | 'loads'
  | 'bundle'
  | 'bucket'
  | 'cross'
  | 'crozier'
  | 'flag'
  | 'torch'
  | 'books'
  | 'flowers'
  | 'desk'
  | 'hammer';

/** By name and by size, each a list, like `ARTS`; from where people are a mark each there is none. */
export const DRESS = artsOf<Dress>(DRAWN.slice(0, -1));

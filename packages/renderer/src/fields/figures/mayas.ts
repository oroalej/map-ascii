/**
 * What keeps the birds off the ripe rice, and does not, from straight above (drawings/stamps.ts says
 * how drawings are written). A scarecrow is a shirt on a crossbar: two arms straight out to its sides
 * and between them an old round hat with the tip of the stick through it. The paint is the shirt's,
 * the accent the wood's and the crown the straw's. The torn ends of the shirt are a drawing of their
 * own, laid over it: hanging, blown behind it two ways, and ahead of it.
 *
 * A maya is a small brown body (paint) with a dark head (accent) when it sits; on the wing the body
 * is the crown, between two wings.
 */
import { figuresOf } from '../../drawings/stamps';

const TEXT = String.raw`
$ scarecrow
  |   :   a  
  #   :   d  
 /#\  :  lpl 
      :      
 \#/  :  lpl 
  #   :   d  
  |   :   a  
-
    / :     a
   #  :    d 
  #   :   p  
      :      
  #   :   p  
 #    :  d   
/     : a    
-
\     : a    
 #    :  d   
  #   :   p  
      :      
  #   :   p  
   #  :    d 
    \ :     a
-
            :            
-=##   ##=- : adpp   ppda
            :            
-
-=#_        : adpp       
   #   #    :    p   p   
       "#=- :        ppda
-
       _#=- :        ppda
   #   #    :    p   p   
-=#"        : adpp       
-
\_        : ad       
 '#_      :  dpp     
          :          
     "#.  :      ppd 
       '\ :        da
-
          :          
-=#_      : adpp     
          :          
     "#=- :      ppda
          :          
-
  |       :   a      
   #      :    p     
          :          
     #    :      p   
      |   :       a  
=
  |   :   a  
 /#\  :  lpl 
      :      
 \#/  :  lpl 
  |   :   a  
-
   /  :    a 
  #   :   p  
      :      
  #   :   p  
 /    :  a   
-
 \    :  a   
  #   :   p  
      :      
  #   :   p  
   \  :    a 
-
        :        
-#   #- : ap   pa
        :        
-
-=_     : app    
        :        
    "=- :     ppa
-
    _=- :     ppa
        :        
-="     : app    
-
\#_     : app    
        :        
    "#\ :     ppa
-
        :        
-#   #- : ap   pa
        :        
-
 \_     :  ap    
        :        
    "\  :     pa 
=
# : p
  :  
# : p
-
-# #- : ap pa
-
\   : p  
    :    
  \ :   p
=
+ : p
$ old-hat
(+) : cac
-
 _  :  c 
(+) : cac
 "  :  c 
-
 _  :  c 
(+) : cac
 "  :  c 
=
(+) : cac
=
O : c
$ tatters
        :        
  '     :   l    
        :        
        :        
        :        
  .     :   l    
        :        
-
        :        
  -     :   l    
  ~     :   l    
        :        
  -     :   l    
  ~     :   l    
        :        
-
        :        
 ~-     :  ll    
  ~     :   l    
        :        
  ~     :   l    
 -~     :  ll    
        :        
-
        :        
    -   :     l  
    ~   :     l  
        :        
    -   :     l  
    ~   :     l  
        :        
-
        :        
    -~  :     ll 
    ~   :     l  
        :        
    ~   :     l  
    ~-  :     ll 
        :        
-
            :            
            :            
            :            
  '     '   :   l     l  
            :            
-
            :            
            :            
            :            
 ' "   ; '  :  l l   l l 
            :            
-
            :            
            :            
            :            
 ; '   " ;  :  l l   l l 
  '     ,   :   l     l  
-
            :            
 , .   ; ,  :  l l   l l 
            :            
            :            
            :            
-
  .     ,   :   l     l  
 ; ,   . ;  :  l l   l l 
            :            
            :            
            :            
-
          :          
          :          
 '        :  l       
          :          
          :          
-
          :          
          :          
 ;        :  l       
          :          
     '    :      l   
-
          :          
          :          
/;        : ll       
          :          
    /"    :     ll   
-
   ,      :    l     
          :          
       ,  :        l 
          :          
          :          
-
   ;/     :    ll    
          :          
      ;/  :       ll 
          :          
          :          
=
      :      
 '    :  l   
      :      
      :      
      :      
-
      :      
 -    :  l   
      :      
 '    :  l   
      :      
-
      :      
 ~    :  l   
      :      
 -    :  l   
      :      
-
      :      
   -  :    l 
      :      
   '  :    l 
      :      
-
      :      
   ~  :    l 
      :      
   -  :    l 
      :      
-
        :        
        :        
 '   '  :  l   l 
-
        :        
        :        
 ;   '  :  l   l 
-
        :        
        :        
 "   ;  :  l   l 
-
 ,   .  :  l   l 
        :        
        :        
-
 ;   ,  :  l   l 
        :        
        :        
-
        :        
 '      :  l     
        :        
-
        :        
 ;      :  l     
        :        
-
        :        
/"      : ll     
        :        
-
        :        
     ,  :      l 
        :        
-
        :        
     ;/ :      ll
        :        
$ maya-flies
 |  :  p 
-o  : dc 
 |  :  p 
-
\   : p  
-o  : dc 
/   : p  
-
 .  :  p 
-o  : dc 
 '  :  p 
-
    :    
-o- : pcp
 '  :  d 
-
    :    
/o\ : pcp
 '  :  d 
-
    :    
.o. : pcp
 '  :  d 
-
\   : p  
 o  :  c 
/ \ : d p
-
    :    
-o  : pc 
/|  : dp 
-
    :    
.o  : pc 
/'  : dp 
=
=o : pc
-
-o : pc
-
-o- : pcp
-
'o' : pcp
-
\o : pc
-
-o : pc
=
> : p
-
- : p
-
^ : p
-
- : p
-
> : p
-
- : p
$ maya-feeds
-o> : dpa
-
-o- : dpa
-
-o' : dpa
-
 .  :  a 
 o  :  p 
 '  :  d 
-
 ,  :  a 
 o  :  p 
 '  :  d 
-
.   : a  
 o  :  p 
 '  :  d 
-
  . :   a
 o  :  p 
/   : d  
-
  , :   a
 o  :  p 
/   : d  
-
 .  :  a 
 o  :  p 
/   : d  
=
o' : pa
-
o, : pa
-
o : p
-
o : p
-
o' : pa
-
o, : pa
=
o : p
-
, : p
=
, : p
`;

export const FIGURES = figuresOf<'scarecrow' | 'old-hat' | 'tatters' | 'maya-flies' | 'maya-feeds'>(
  'fields',
  TEXT,
);

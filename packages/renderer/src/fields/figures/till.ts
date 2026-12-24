/**
 * What the farmers at the gates and behind the plow have in their hands, and the plow itself, all
 * from above. How drawings are written: drawings/stamps.ts. All but the plow and its rope are laid
 * over whoever wears them, so their middle is that person's, and `x` clears an arm that is elsewhere.
 */
import { figuresOf } from '../../drawings/stamps';

const TEXT = String.raw`
$ lifts
        :        
 x##-o  :  xppls 
 =##O   :  uppc  
 x##-o  :  xppls 
        :        
-
 o o  :  s s 
 |O|  :  lcl 
x###x : xpppx
 " "  :  u u 
      :      
-
     o  :      s 
   #O|  :    pcl 
  ##/-o :   pplls
  "##   :   upp  
        :        
=
  #-  :   pl 
 =#O  :  upc 
  #-  :   pl 
-
 'O'  :  lcl 
x###x : xpppx
      :      
-
   O' :    cl
 x##- :  xppl
  '   :   u  
$ leans
        :        
        :        
     o  :      s 
    =+  :     lh 
     o  :      s 
        :        
        :        
-
      :      
 o+o  :  shs 
x   x : x   x
      :      
      :      
-
        :        
    o+  :     sh 
     o  :      s 
        :        
        :        
=
      :      
   +  :    h 
      :      
-
  +   :   h  
      :      
      :      
-
   +  :    h 
      :      
      :      
$ shovel
            :            
            :            
(%------    : hhbbbbbb   
-
    |   :     b  
    |   :     b  
    |   :     b  
    |   :     b  
    |   :     b  
    %   :     h  
    "   :     h  
-
            :            
       /    :        b   
      /     :       b    
     /      :      b     
   %'       :    hb      
=
        :        
        :        
 %----  :  hbbbb 
-
   |  :    b 
   |  :    b 
   |  :    b 
   |  :    b 
   %  :    h 
-
        :        
     /  :      b 
    /   :     b  
   /    :    b   
  %     :   h    
$ holds
 x  -o  :  x  ls 
        :        
 x  -o  :  x  ls 
-
 o o  :  s s 
 | |  :  l l 
x   x : x   x
 x x  :  x x 
      :      
-
    o   :     s  
    /   :     l  
      o :       s
  x     :   x    
        :        
=
   -  :    l 
      :      
   -  :    l 
-
 ' '  :  l l 
      :      
      :      
-
   '  :    l 
    - :     l
      :      
$ plow
   \    :    p   
=-(#>-- : uupplaa
   /    :    p   
-
  |   :   a  
  ^   :   l  
 /#\  :  ppp 
  H   :   u  
  "   :   u  
-
      / :       a
   -/   :    pl  
   #|   :    pp  
  /     :   u    
 "      :  u     
=
-=>-- : uupaa
-
 |  :  a 
 ^  :  p 
 |  :  u 
-
   /  :    a 
  #   :   p  
 /    :  u   
=
->  : up 
-
    :    
 ^  :  p 
 "  :  u 
-
    :    
 /  :  p 
'   : u  
=
- : p
-
| : p
-
/ : p
$ rope
- : p
-
| : p
-
/ : p
$ speck
o : p
`;

export const FIGURES = figuresOf<
  'lifts' | 'leans' | 'shovel' | 'holds' | 'plow' | 'rope' | 'speck'
>('fields', TEXT);

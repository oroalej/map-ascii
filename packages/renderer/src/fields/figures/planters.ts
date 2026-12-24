/**
 * Who plants rice, from above (how these are written: drawings/stamps.ts). Bent over, their back lies
 * behind a straw hat, and their feet are in the middle, so they straighten up where they stand.
 */
import { ARTS, figuresOf, layered, type Figure } from '../../drawings/stamps';

/**
 * `plants` has a hand set a seedling in the water (0), come back without it (1) and take the next one
 * off the bundle in the other hand (2); then they look up from it, their face under the brim (3), and
 * are half way up or down (4). `stretches` holds the small of the back. `face` and `waves` go over
 * whoever is on their feet or sits, and `sheaf` is a bundle of seedlings that waits in the water.
 */
const TEXT = String.raw`
$ plants
       *  :        a 
   (##O-, :    dppcsa
          :          
-
       *  :        a 
   (##O-  :    dppcs 
          :          
-
      -*  :       sa 
   (##O   :    dppc  
          :          
-
       *  :        a 
   (##O)  :    dppcs 
          :          
-
     *    :      a   
    #O    :     pc   
          :          
-
* , : a a
\O/ : lcl
(#) : dpd
    :    
    :    
-
* . : a s
\O/ : lcl
(#) : dpd
    :    
    :    
-
*.  : as 
\O) : lcl
(#) : dpd
    :    
    :    
-
*_  : as 
\O/ : lcl
(#) : dpd
    :    
    :    
-
    :    
*   : a  
(O) : pcp
    :    
    :    
-
    *   :     a  
    O-, :     csa
  (#    :   dp   
        :        
        :        
-
    *   :     a  
    O-  :     cs 
  (#    :   dp   
        :        
        :        
-
    *'  :     as 
    O   :     c  
  (#    :   dp   
        :        
        :        
-
    *   :     a  
    O)  :     cs 
  (#    :   dp   
        :        
        :        
-
        :        
   *    :    a   
  #O    :   pc   
        :        
        :        
=
  #O, :   pca
-
  #O- :   pcs
-
  #O* :   pca
-
  #O) :   pcs
-
  O*  :   ca 
-
 '  :  a 
*O  : ac 
 #  :  p 
    :    
    :    
-
 |  :  s 
*O  : ac 
 #  :  p 
    :    
    :    
-
    :    
*O  : ac 
 #  :  p 
    :    
    :    
-
 _  :  s 
*O  : ac 
 #  :  p 
    :    
    :    
-
    :    
*   : a  
 O  :  c 
    :    
    :    
-
    , :     a
   O  :    c 
  #   :   p  
      :      
      :      
-
    - :     s
   O  :    c 
  #   :   p  
      :      
      :      
-
  *   :   a  
   O  :    c 
  #   :   p  
      :      
      :      
-
      :      
   O) :    cs
  #   :   p  
      :      
      :      
-
      :      
   *  :    a 
  O   :   c  
      :      
      :      
=
  #O' :   pca
-
  #O  :   pc 
-
  #O  :   pc 
-
  #O  :   pc 
-
  O   :   c  
-
 '  :  a 
 O  :  c 
 #  :  p 
    :    
    :    
-
    :    
 O  :  c 
 #  :  p 
    :    
    :    
-
    :    
 O  :  c 
 #  :  p 
    :    
    :    
-
    :    
 O  :  c 
 #  :  p 
    :    
    :    
-
    :    
    :    
 O  :  c 
    :    
    :    
-
   O' :    ca
  #   :   p  
      :      
-
   O  :    c 
  #   :   p  
      :      
-
   O  :    c 
  #   :   p  
      :      
-
   O  :    c 
  #   :   p  
      :      
-
      :      
  O   :   c  
      :      
=
O : c
=
o : c
$ stretches
 <#   :  pp  
  O)  :   cp 
 <#   :  pp  
-
  _   :   p  
 #O#  :  pcp 
 v v  :  p p 
-
 ##)  :  ppp 
 #O#  :  pcp 
 <##  :  ppp 
=
 <O)  :  pcp 
-
 _  :  p 
 O  :  c 
 v  :  p 
-
  '   :   p  
  O   :   c  
 ,    :  p   
=
O : c
=
O : c
=
o : c
$ hat
O : c
=
O : c
=
O : c
=
O : c
=
o : c
$ face
   )  :    s 
-
 _  :  s 
    :    
    :    
-
   '  :    s 
      :      
      :      
=
   )  :    s 
-
 _  :  s 
    :    
    :    
-
   '  :    s 
      :      
      :      
=
  :  
$ waves
      :      
      :      
      :      
      :      
  o   :   s  
-
      :      
      :      
      :      
      :      
   o  :    s 
-
        :        
      o :       s
        :        
-
      o :       s
        :        
        :        
-
        :        
        :        
     o  :      s 
-
        :        
        :        
      o :       s
=
      :      
      :      
   o  :    s 
-
      :      
      :      
    o :     s
-
      :      
    o :     s
      :      
-
    o :     s
      :      
      :      
-
      :      
      :      
    o :     s
-
      :      
    o :     s
      :      
=
  :  
$ sheaf
*% : aa
=
% : a
=
* : a
`;

const own = figuresOf<'plants' | 'stretches' | 'hat' | 'face' | 'waves' | 'sheaf'>('planter', TEXT);

/** People of the map's own (drawings/figures/people.ts), in the hat of those who plant. */
const hatted = (name: 'adult' | 'idle' | 'seated'): Figure => ({
  key: `planter:${name}`,
  sizes: own.hat.sizes.map((hats, size) =>
    (ARTS[name][size] ?? ARTS[name].at(-1)!).map((art) => layered([art, hats[0]!])),
  ),
});
export const PLANTER = {
  ...own,
  walks: hatted('adult'),
  stands: hatted('idle'),
  sits: hatted('seated'),
};

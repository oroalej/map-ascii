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
   (88O-, :    dppcsa
          :          
-
       *  :        a 
   (88O-  :    dppcs 
          :          
-
      -*  :       sa 
   (88O   :    dppc  
          :          
-
       *  :        a 
   (88O)  :    dppcs 
          :          
-
     *    :      a   
    8O    :     pc   
          :          
-
* , : a a
\O/ : lcl
(8) : dpd
    :    
    :    
-
* . : a s
\O/ : lcl
(8) : dpd
    :    
    :    
-
*.  : as 
\O) : lcl
(8) : dpd
    :    
    :    
-
*_  : as 
\O/ : lcl
(8) : dpd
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
  (8    :   dp   
        :        
        :        
-
    *   :     a  
    O-  :     cs 
  (8    :   dp   
        :        
        :        
-
    *'  :     as 
    O   :     c  
  (8    :   dp   
        :        
        :        
-
    *   :     a  
    O)  :     cs 
  (8    :   dp   
        :        
        :        
-
        :        
   *    :    a   
  8O    :   pc   
        :        
        :        
=
  8O, :   pca
-
  8O- :   pcs
-
  8O* :   pca
-
  8O) :   pcs
-
  O*  :   ca 
-
 '  :  a 
*O  : ac 
 8  :  p 
    :    
    :    
-
 |  :  s 
*O  : ac 
 8  :  p 
    :    
    :    
-
    :    
*O  : ac 
 8  :  p 
    :    
    :    
-
 _  :  s 
*O  : ac 
 8  :  p 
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
  8   :   p  
      :      
      :      
-
    - :     s
   O  :    c 
  8   :   p  
      :      
      :      
-
  *   :   a  
   O  :    c 
  8   :   p  
      :      
      :      
-
      :      
   O) :    cs
  8   :   p  
      :      
      :      
-
      :      
   *  :    a 
  O   :   c  
      :      
      :      
=
  8O' :   pca
-
  8O  :   pc 
-
  8O  :   pc 
-
  8O  :   pc 
-
  O   :   c  
-
 '  :  a 
 O  :  c 
 8  :  p 
    :    
    :    
-
    :    
 O  :  c 
 8  :  p 
    :    
    :    
-
    :    
 O  :  c 
 8  :  p 
    :    
    :    
-
    :    
 O  :  c 
 8  :  p 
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
  8   :   p  
      :      
-
   O  :    c 
  8   :   p  
      :      
-
   O  :    c 
  8   :   p  
      :      
-
   O  :    c 
  8   :   p  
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
 <8   :  pp  
  O)  :   cp 
 <8   :  pp  
-
  _   :   p  
 8O8  :  pcp 
 v v  :  p p 
-
 88)  :  ppp 
 8O8  :  pcp 
 <88  :  ppp 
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
  walks: name === 'adult',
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

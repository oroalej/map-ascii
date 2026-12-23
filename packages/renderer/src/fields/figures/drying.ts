/**
 * What people have in their hands on the palay along the roads, from above: it goes over whoever
 * walks there (life/people.ts `PersonLook.wears`), so it is written round their middle. How drawings
 * are written: drawings/stamps.ts.
 *
 * `rake` is the broad wooden one, pulled along behind; `push` the same turned round, to push the
 * grain together, and `broom` of palm ribs, which goes from side to side; `hem` is the edge of the
 * tarp that somebody pulls after them.
 */
import { figuresOf } from '../../drawings/stamps';

const TEXT = String.raw`
$ rake
|           : h          
|--         : hbb        
|           : h          
-
      :      
      :      
      :      
      :      
  |   :   b  
  |   :   b  
----- : hhhhh
-
            :            
            :            
            :            
            :            
\  /        : h  b       
 \/         :  hb        
  \         :   h        
=
.       : h      
|-      : hb     
'       : h      
-
    :    
    :    
    :    
 |  :  b 
--- : hhh
-
        :        
        :        
        :        
\/      : hb     
 \      :  h     
=
|     : h    
-
    :    
    :    
 -  :  h 
-
      :      
      :      
\     : h    
$ push
          | :           h
        --| :         bbh
          | :           h
-
        | :         h
       -| :        bh
        | :         h
-
----- : hhhhh
  |   :   b  
      :      
      :      
      :      
      :      
      :      
-
===== : hhhhh
      :      
      :      
      :      
      :      
-
        \   :         h  
        /\  :         bh 
          \ :           h
            :            
            :            
            :            
            :            
-
      \   :       h  
       \  :        h 
        \ :         h
          :          
          :          
          :          
          :          
=
      . :       h
     -| :      bh
      ' :       h
-
    . :     h
    | :     h
    ' :     h
-
--- : hhh
    :    
    :    
    :    
    :    
-
___ : hhh
    :    
    :    
    :    
    :    
-
     \  :      h 
      \ :       h
        :        
        :        
        :        
-
   \  :    h 
    \ :     h
      :      
      :      
      :      
=
    | :     h
-
    [ :     h
-
 -  :  h 
    :    
    :    
-
 _  :  h 
    :    
    :    
-
    \ :     h
      :      
      :      
-
    ' :     h
      :      
      :      
$ broom
        :        
        :        
     -< :      bh
-
     -< :      bh
        :        
        :        
-
  V :   h
  | :   b
    :    
    :    
    :    
    :    
    :    
-
V   : h  
|   : b  
    :    
    :    
    :    
    :    
    :    
-
    V :     h
   /  :    b 
      :      
      :      
      :      
      :      
      :      
-
       -< :        bh
=
      :      
      :      
    < :     h
-
    < :     h
      :      
      :      
-
  V :   h
    :    
    :    
    :    
    :    
-
V   : h  
    :    
    :    
    :    
    :    
-
  V :   h
    :    
    :    
    :    
    :    
-
    < :     h
=
    < :     h
-
    - :     h
-
 V  :  h 
    :    
    :    
-
 v  :  h 
    :    
    :    
-
    < :     h
      :      
      :      
-
    V :     h
      :      
      :      
$ hem
==        : gg       
-
    :    
    :    
    :    
 H  :  g 
 H  :  g 
-
        :        
        :        
        :        
 /      :  g     
/       : g      
=
=     : g    
-
    :    
    :    
    :    
    :    
 "  :  g 
-
      :      
      :      
/     : g    
`;

export const FIGURES = figuresOf<'rake' | 'push' | 'broom' | 'hem'>('drying', TEXT);

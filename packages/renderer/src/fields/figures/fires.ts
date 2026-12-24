/**
 * A heap of rice straw that burns from within, and the stick of whoever tends it, from above; how
 * they are written: drawings/stamps.ts. A heap is straw round a ring of ash, no two lying quite
 * alike: what would be the ways it faces are three heaps. Its embers are laid over it in two parts,
 * which flicker each for themselves: those in its middle, and a few along the edge of the ash.
 */
import { figuresOf } from '../../drawings/stamps';

const FIRES = String.raw`
$ embers
  ^   :   G  
 +*^  :  GGG 
  "   :   G  
-
  *   :   G  
 ^+*  :  GGG 
  '   :   G  
=
^*+ : GGG
-
+^* : GGG
=
* : G
-
^ : G
=
* : G
-
+ : G
=
* : G
-
^ : G
$ coals
  . '   :   G G  
+     . : G     G
  ' *   :   G G  
-
  + .   :   G G  
.     * : G     G
  . '   :   G G  
=
  * ' :   G G
      :      
 '    :  G   
-
  '   :   G  
      :      
 * +  :  G G 
=
+   : G  
-
  * :   G
=
  :  
-
  :  
$ pokes
        ---   :         hhh  
-
        ----  :         hhhh 
-
    :    
 |  :  h 
 |  :  h 
    :    
    :    
    :    
    :    
-
 |  :  h 
 |  :  h 
 |  :  h 
    :    
    :    
    :    
    :    
-
          :          
       /  :        h 
      /   :       h  
          :          
          :          
          :          
          :          
-
        / :         h
       /  :        h 
      /   :       h  
          :          
          :          
          :          
          :          
=
      -   :       h  
-
      --  :       hh 
-
    :    
 |  :  h 
    :    
    :    
    :    
-
 |  :  h 
 |  :  h 
    :    
    :    
    :    
-
        :        
     /  :      h 
        :        
        :        
        :        
-
      / :       h
     /  :      h 
        :        
        :        
        :        
=
   -  :    h 
-
   -- :    hh
-
' : h
  :  
  :  
-
| : h
  :  
  :  
-
   '  :    h 
      :      
      :      
-
   /  :    h 
      :      
      :      
=
    :    
-
  - :   h
-
  :  
  :  
  :  
-
' : h
  :  
  :  
-
    :    
    :    
    :    
-
  ' :   h
    :    
    :    
$ stick
          :          
          :          
      --- :       hhh
-
      | :       h
      | :       h
        :        
        :        
        :        
-
          :          
       /  :        h 
      /   :       h  
          :          
          :          
=
      :      
      :      
   -- :    hh
-
    | :     h
    | :     h
      :      
-
    / :     h
   /  :    h 
      :      
=
    :    
    :    
  - :   h
-
      :      
    | :     h
      :      
-
      :      
    / :     h
      :      
$ heap
   ~'-,~    :    plpfp   
 '~%#:#%~.  :  fpaucuapf 
,~%#   #%-' : fpau   uapf
 .-%#:#%~'  :  fpaucuapf 
   ',-~'    :    fpplf   
-
  , ~-'~    :   f pplp   
 .-%##:%~'  :  fpauucapf 
'~%:   #%~  : fpac   uap 
 ~-%#:##%-, :  ppaucuuapf
   '~-~.    :    fppfp   
-
   .-~~' .  :    fpplp f 
 -~%:##%-'  :  ppacuuapf 
 ~%#   :%~, :  pau   capf
'.~%#:#%~-  : ffpaucuapp 
   ~-'~,    :    pplpf   
=
 -%#%~  :  pauap 
~%   #- : pa   up
 ~#%%'  :  puaaf 
-
 ~#%%-  :  puaap 
'#   %~ : fu   ap
 -%%#~  :  paaup 
-
 '%%#~  :  faaup 
-%   %~ : pa   ap
 ~#%#-  :  puaup 
=
 ~#-  :  pap 
%# #% : pa ap
 -#~  :  pap 
-
 -%~  :  pap 
~# %- : pa ap
 ~#'  :  paf 
-
 '#-  :  fap 
-% #~ : pa ap
 ~%-  :  pap 
=
% % : a a
=
% : a
`;
export const { heap, embers, coals, pokes, stick } = figuresOf<
  'heap' | 'embers' | 'coals' | 'pokes' | 'stick'
>('fields', FIRES);

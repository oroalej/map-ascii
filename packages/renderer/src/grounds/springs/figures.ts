/**
 * Whoever is in a pool, from straight above: their head and shoulders, and the ring that the water makes
 * round them (how these are written: drawings/stamps.ts).
 *
 * `soaks` lies still (0), has both arms out on the water (1) or moves them (2), and wades with the last
 * two by turns. `kid` stands in the water (0) and splashes with one hand and the other (1, 2).
 */
import { figuresOf } from '../../drawings/stamps';

const TEXT = String.raw`
$ soaks
 #  :  p 
 @) :  ch
 #  :  p 
-
o#  : sp 
 @) :  ch
o#  : sp 
-
 #- :  ps
 @) :  ch
-#  : sp 
-
 ~  :  h 
#@# : pcp
    :    
-
 ~  :  h 
#@# : pcp
o o : s s
-
|~  : sh 
#@# : pcp
  | :   s
-
#   : p  
 @) :  ch
  # :   p
-
#   : p  
o@) : sch
 o# :  sp
-
#/  : ps 
 @) :  ch
 /# :  sp
=
 #  :  p 
 @) :  ch
 #  :  p 
-
 #  :  p 
-@) : sch
 #  :  p 
-
 #- :  ps
 @) :  ch
 #  :  p 
-
#@# : pcp
-
#@# : pcp
o o : s s
-
|   : s  
#@# : pcp
    :    
-
#   : p  
 @) :  ch
  # :   p
-
#   : p  
 @) :  ch
  # :   p
-
#/  : ps 
 @) :  ch
  # :   p
=
@) : ph
-
@- : ps
-
@~ : ph
-
(@) : hph
-
-@- : sps
-
(@) : hph
-
@) : ph
-
@- : ps
-
@~ : ph
=
o : p
$ kid
#o) : pch
-
 '* :  FF
#o  : pc 
  . :   F
-
  . :   F
#o  : pc 
 '* :  FF
-
 ~  :  h 
#o# : pcp
    :    
-
' * : F F
#o# : pcp
    :    
-
* ' : F F
#o# : pcp
    :    
-
#   : p  
 o) :  ch
-
# * : p F
 o' :  cF
-
#'. : pFF
 o  :  c 
=
o) : ph
-
o' : pF
-
o* : pF
-
o : p
-
'o* : FpF
-
*o' : FpF
-
o) : ph
-
o' : pF
-
o* : pF
=
o : p
`;

export const POOL_FIGURES = figuresOf<'soaks' | 'kid'>('springs', TEXT);

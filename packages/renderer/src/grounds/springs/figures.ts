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
 8  :  l 
 @) :  ch
 8  :  d 
-
o8  : sl 
 @) :  ch
o8  : sd 
-
 8- :  ls
 @) :  ch
-8  : sd 
-
 ~  :  h 
8@8 : pcp
    :    
-
 ~  :  h 
8@8 : pcp
o o : s s
-
|~  : sh 
8@8 : pcp
  | :   s
-
8 . : l s
 @) :  ch
  8 :   d
-
8 . : l s
o@) : sch
 o8 :  sd
-
8/. : lss
 @) :  ch
 /8 :  sd
=
 8  :  l 
 @) :  ch
 8  :  d 
-
 8  :  l 
-@) : sch
 8  :  d 
-
 8- :  ls
 @) :  ch
 8  :  d 
-
8@8 : pcp
-
8@8 : pcp
o o : s s
-
|_  : ss 
8@8 : pcp
    :    
-
8 . : l s
 @) :  ch
  8 :   d
-
8 . : l s
 @) :  ch
  8 :   d
-
8/. : lss
 @) :  ch
  8 :   d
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
(@) : pch
-
 '* :  FF
(@) : pcs
  . :   F
-
  . :   F
(@) : pcs
 '* :  FF
-
 ~  :  h 
d@b : pcp
    :    
-
'_* : FsF
d@b : pcp
    :    
-
*_' : FsF
d@b : pcp
    :    
-
8 . : l s
 @) :  ch
-
8 * : l F
 @' :  cF
-
8'. : lFF
 @  :  c 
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

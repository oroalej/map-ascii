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
 8  :  l 
 @) :  ch
 8  :  d 
-
 8- :  ls
 @) :  ch
 8  :  d 
-
 8  :  l 
 @~ :  ch
 8  :  d 
-
8@8 : pcp
-
-8@8- : spcps
-
8@8 : pcp
-
8 . : l s
 @) :  ch
  8 :   d
-
8 . : l s
 @- :  cs
  8 :   d
-
8 . : l s
 @~ :  ch
  8 :   d
=
o : p
$ kid
 8  :  l 
(@) : pch
 8  :  d 
-
 8* :  lF
(@) : pcs
 8. :  dF
-
 8. :  lF
(@) : pcs
 8* :  dF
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
  8 :   d
-
8 * : l F
 @' :  cF
  8 :   d
-
8'. : lFF
 @  :  c 
  8 :   d
=
(o) : pch
-
(o' : pcF
-
(o* : pcF
-
(o) : pcp
-
'(o)* : FpcpF
-
*(o)' : FpcpF
-
(o) : pch
-
(o' : pcF
-
(o* : pcF
=
o : p
`;

export const POOL_FIGURES = figuresOf<'soaks' | 'kid'>('springs', TEXT);

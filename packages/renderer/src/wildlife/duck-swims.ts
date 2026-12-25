/**
 * A duck on the water from straight above: no feet show, only the round body, its tail, and the head with
 * the bill ahead of it. One at rest has its bill in the feathers of its back. Written as those that waddle
 * (fields/figures/ducks.ts).
 */
import { figuresOf } from '../drawings/stamps';

const TEXT = String.raw`
$ duck-swims
-(#)o= : pdpdac
-
~(#)o= : pdpdac
-
 "  :  c 
 o  :  a 
(#) : dpd
 '  :  p 
-
 "  :  c 
 o  :  a 
(#) : dpd
 ,  :  p 
-
   o' :    ac
 (#)  :  dpd 
 '    :  p   
-
   o' :    ac
 (#)  :  dpd 
 ,    :  p   
=
#o- : pac
-
%o- : pac
-
o : a
# : p
-
o : a
% : p
-
 o' :  ac
#   : p  
-
 o' :  ac
%   : p  
=
Oo : pa
-
o : a
O : p
-
O' : pa
=
O : p
$ duck-tucks
-(%@) : pdpap
-
~(%@) : pdpap
-
(@) : dad
(%) : dpd
 '  :  p 
-
(@) : dad
(%) : dpd
 ,  :  p 
-
 (@) :  dad
(%)  : dpd 
-
 (@) :  dad
(#)  : dpd 
=
%@ : pa
-
#@ : pa
-
@ : a
% : p
-
@ : a
# : p
=
O : p
`;

export const SWIMMING = figuresOf<'duck-swims' | 'duck-tucks'>('river', TEXT);

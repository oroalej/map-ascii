/**
 * Ducks from straight above: a round body with a bit of tail, and ahead of it the head and the broad
 * bill. As they waddle the tail goes from side to side. How drawings are written: drawings/stamps.ts;
 * the paint is the body's, the accent the head's and the crown the bill's.
 */
import { figuresOf } from '../../drawings/stamps';

const TEXT = String.raw`
$ duck-walks
,(#)o= : pdpdac
-
'(#)o= : pdpdac
-
 "  :  c 
 o  :  a 
(#) : dpd
'   : p  
-
 "  :  c 
 o  :  a 
(#) : dpd
  ' :   p
-
   o' :    ac
 (#)  :  dpd 
 '    :  p   
-
   o' :    ac
 (#)  :  dpd 
,     : p     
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
#o : pa
-
8 : p
-
&' : pa
=
& : p
$ duck-dips
,(#)=  : pdpdc 
-
'(#)~  : pdpdF 
-
    :    
 "  :  c 
(#) : dpd
'   : p  
-
    :    
 ~  :  F 
(#) : dpd
  ' :   p
-
   .  :    c  
 (#)  :  dpd 
 '    :  p   
-
   ~  :    F  
 (#)  :  dpd 
,     : p     
=
#-  : pc 
-
%~  : pF 
-
, : c
# : p
-
~ : F
% : p
-
 .  :  c 
#   : p  
-
 ~  :  F 
%   : p  
=
#. : pc
-
o : p
-
#' : pc
=
& : p
-
% : p
$ duck-flaps
 \\    :  ll   
,(#)o= : pdpdac
 //    :  ll   
-
  |    :   l   
'(#)o= : pdpdac
  |    :   l   
-
  "   :   c  
  o   :   a  
/(#)\ : ldpdl
  '   :   p  
-
  "   :   c  
  o   :   a  
-(#)- : ldpdl
  .   :   p  
-
  \ o' :   l ac
  (#)  :   dpd 
 ' \   :  p l  
-
  - o' :   l ac
  (#)| :   dpdl
 '     :  p    
=
\   : l  
#o- : pac
/   : l  
-
|   : l  
#o- : pac
|   : l  
-
 o  :  a 
/#\ : lpl
-
 o  :  a 
-#- : lpl
-
\o' : lac
#\  : pl 
-
-o' : lac
#|  : pl 
=
* : l
`;

export const DUCKS = figuresOf<'duck-walks' | 'duck-dips' | 'duck-flaps'>('fields', TEXT);

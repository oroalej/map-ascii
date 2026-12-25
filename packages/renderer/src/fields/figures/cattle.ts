/**
 * Cattle from straight above: a broad back with patches, the head low in the grass ahead of it, one
 * ear to each side, and the tail behind. They graze to the left and to the right, look up, and lie with
 * their legs under them. How drawings are written: drawings/stamps.ts; the paint is the hide's, the
 * accent the patches', the muzzle's and the hooves'.
 */
import { figuresOf } from '../../drawings/stamps';

/** Which drawing is which. */
export const Cow = { left: 0, right: 1, looks: 2, lies: 3 } as const;

const TEXT = String.raw`
$ cow
  ,____,_ ,   :   ulllll p   
 (%%%##%)\@o  :  lllaallppa  
~(=#%=====)'  : upaappppppu  
 (%%%%%%)/    :  dddddddd    
  '""""'"     :   uddddu     
-
  ,____,_     :   ulllll     
 (%%%##%)\    :  lllaallp    
~(=#%=====).  : upaappppppu  
 (%%%%%%)/@o  :  ddddddddpa  
  '""""'" '   :   uddddu p   
-
  ,____,_ '   :   ulllll p   
 (%%%##%)\|   :  lllaallpl   
~(=#%=====)%o : upaappppppppa
 (%%%%%%)/|   :  dddddddddp  
  '""""'" .   :   uddddu p   
-
  .-----. ,   :   lllllll p  
 (%%%##%%)|   :  lllaalllp   
 (=#%=====)@o :  paappppppppa
 (%%%%%%%)|   :  ddddddddp   
  '-----' '   :   ddddddd p  
-
 o     : a     
'@\    : ppl   
 (%=%) :  lpapd
 (%#%) :  laapd
 (#=%) :  lappd
 (%=%) :  lppdd
  '|'  :   uud 
-
     o :      a
   /@' :    lpp
(%=%)  : lpapd 
(%#%)  : laapd 
(#=%)  : lappd 
(%=%)  : lppdd 
 '|'   :  uud  
-
   o   :    a  
 '-%-' :  pplpp
 (%=%) :  lpapd
 (%#%) :  laapd
 (#=%) :  lappd
 (%=%) :  lppdd
  '|'  :   uud 
-
   o   :    a  
 '-@-' :  pplpp
 (%=%) :  lpapd
 (%#%) :  laapd
 (#=%) :  lappd
 (%=%) :  lppdd
  '-'  :   ddd 
-
     ,@o  :      ppa 
   ,/%=/  :    ulppp 
  /%##/'  :   llaapd 
 (=#%/.   :  lpappdu 
!"-'      : uddd     
-
      _    :       l   
   ,/%=\   :    ulppp  
  /%##/'@  :   llaapdp 
 (=#%/. 'o :  lpapdu pa
!"-'       : uddd      
-
      '%o :       lpa
   ,/%=/, :    ulpppp
  /%##/'  :   llaapd 
 (=#%/.   :  lpappdu 
!"-'      : uddd     
-
      '@o :       lpa
   .-%=/, :    llpppp
  /%##%)  :   llaappd
 (=#%=/   :  lpapppd 
  '--'    :   dddd   
=
 ____ ,o :  llll pa
(%#%%)/  : lpapppp 
 """""   :  ddddd  
-
 ____    :  llll   
(%#%%)\  : lpapppp 
 """""'o :  dddddpa
-
 ____ '  :  llll p 
(%#%%)%o : lpappppa
 """"".  :  dddddp 
-
 .--. '  :  llll p 
(%#%%)@o : lpappppa
 '--' .  :  dddd p 
-
o'  : ap 
(%) : lpd
(#) : lad
 '  :  u 
-
 'o :  pa
(%) : lpd
(#) : lad
 '  :  u 
-
'o' : pap
(%) : lpd
(#) : lad
 '  :  u 
-
'o' : pap
(%) : lpd
(#) : lad
 -  :  d 
-
  @o :   pa
/#/  : lap 
(%/  : lpd 
-
  -  :   p 
/#/@ : lapp
(%/' : lpda
-
  'o :   pa
/#/| : lapp
(%/  : lpd 
-
  'o :   pa
/#%) : lapp
(%%' : lpdd
=
(#%)' : lapdp
-
(#%), : lapdp
-
(#%)@ : lapdp
-
(#%)@ : lapdp
-
'   : p  
(#) : lad
(%) : lpd
-
  ' :   p
(#) : lad
(%) : lpd
-
 @  :  p 
(#) : lad
(%) : lpd
-
 @  :  p 
(#) : lad
(%) : lpd
-
 '  :  p 
/#/ : lad
-
  , :   p
/#/ : lad
-
  @ :   p
/#/ : lad
-
  @ :   p
(#) : lad
=
%# : pa
-
%# : pa
-
%@ : pa
-
%@ : pa
-
# : a
% : p
-
# : a
% : p
-
@ : a
% : p
-
@ : a
% : p
-
 # :  a
%  : p 
-
 # :  a
%  : p 
-
 @ :  a
%  : p 
-
 @ :  a
%  : p 
=
% : p
`;

export const CATTLE = figuresOf<'cow'>('fields', TEXT);

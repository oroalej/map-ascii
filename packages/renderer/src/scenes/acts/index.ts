/** Every kind of act (packages/shared `SceneActs`), and what draws it. */
import type { SceneActKind } from '@atlas/shared';
import type { Act } from '../act';
import { animals } from './animals';
import { band } from './band';
import { banner } from './banner';
import { bells } from './bells';
import { boats } from './boats';
import { bridge } from './bridge';
import { building } from './building';
import { bunting } from './bunting';
import { candlelight } from './candlelight';
import { carving } from './carving';
import { cinema } from './cinema';
import { clinic } from './clinic';
import { coach } from './coach';
import { crowd } from './crowd';
import { dig } from './dig';
import { dog } from './dog';
import { doves } from './doves';
import { drive } from './drive';
import { everyday } from './everyday';
import { fire } from './fire';
import { flood } from './flood';
import { footbridge } from './footbridge';
import { games } from './games';
import { guards } from './guards';
import { gunboat } from './gunboat';
import { headcount } from './headcount';
import { homes } from './homes';
import { hose } from './hose';
import { letters } from './letters';
import { lights } from './lights';
import { monument } from './monument';
import { muster } from './muster';
import { onlookers } from './onlookers';
import { pagoda } from './pagoda';
import { parade } from './parade';
import { pillars } from './pillars';
import { planes } from './planes';
import { quake } from './quake';
import { rays } from './rays';
import { ribbon } from './ribbon';
import { rockets } from './rockets';
import { scroll } from './scroll';
import { shelter } from './shelter';
import { shops } from './shops';
import { shots } from './shots';
import { shower } from './shower';
import { smoke } from './smoke';
import { stalls } from './stalls';
import { storm } from './storm';
import { strollers } from './strollers';
import { tally } from './tally';
import { tow } from './tow';
import { train } from './train';
import { trees } from './trees';
import { wagons } from './wagons';
import { walk } from './walk';
import { ward } from './ward';

export const ACTS: { readonly [K in SceneActKind]: Act<K> } = {
  fire,
  hose,
  storm,
  flood,
  building,
  ward,
  carving,
  bunting,
  ribbon,
  banner,
  quake,
  bridge,
  footbridge,
  planes,
  wagons,
  shots,
  walk,
  guards,
  band,
  parade,
  crowd,
  muster,
  headcount,
  pillars,
  cinema,
  monument,
  animals,
  dog,
  smoke,
  strollers,
  everyday,
  homes,
  onlookers,
  stalls,
  shops,
  doves,
  boats,
  tow,
  candlelight,
  pagoda,
  shelter,
  games,
  clinic,
  tally,
  gunboat,
  rockets,
  train,
  trees,
  drive,
  coach,
  dig,
  bells,
  rays,
  shower,
  letters,
  scroll,
  lights,
};

/** Every kind of act (packages/shared `SceneActs`), and what draws it. */
import type { SceneActKind } from '@atlas/shared';
import type { Act } from '../act';
import { animals } from './animals';
import { band } from './band';
import { boats } from './boats';
import { bridge } from './bridge';
import { building } from './building';
import { bunting } from './bunting';
import { candlelight } from './candlelight';
import { crowd } from './crowd';
import { dig } from './dig';
import { doves } from './doves';
import { drive } from './drive';
import { everyday } from './everyday';
import { fire } from './fire';
import { flood } from './flood';
import { footbridge } from './footbridge';
import { games } from './games';
import { guards } from './guards';
import { gunboat } from './gunboat';
import { hose } from './hose';
import { lights } from './lights';
import { parade } from './parade';
import { planes } from './planes';
import { props } from './props';
import { quake } from './quake';
import { rockets } from './rockets';
import { shops } from './shops';
import { shots } from './shots';
import { shower } from './shower';
import { smoke } from './smoke';
import { stalls } from './stalls';
import { storm } from './storm';
import { strollers } from './strollers';
import { tow } from './tow';
import { train } from './train';
import { trees } from './trees';
import { unroofing } from './unroofing';
import { wagons } from './wagons';
import { walk } from './walk';

export const ACTS: { readonly [K in SceneActKind]: Act<K> } = {
  fire,
  hose,
  storm,
  unroofing,
  flood,
  building,
  bunting,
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
  animals,
  smoke,
  strollers,
  everyday,
  stalls,
  shops,
  doves,
  boats,
  tow,
  candlelight,
  games,
  gunboat,
  rockets,
  train,
  trees,
  drive,
  dig,
  shower,
  lights,
  props,
};

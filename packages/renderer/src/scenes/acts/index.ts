/** Every kind of act (packages/shared `SceneActs`), and what draws it. */
import type { SceneActKind } from '@atlas/shared';
import type { Act } from '../act';
import { bells } from './bells';
import { boats } from './boats';
import { bridge } from './bridge';
import { building } from './building';
import { crowd } from './crowd';
import { dig } from './dig';
import { doves } from './doves';
import { drive } from './drive';
import { fire } from './fire';
import { flood } from './flood';
import { hose } from './hose';
import { letters } from './letters';
import { lights } from './lights';
import { planes } from './planes';
import { quake } from './quake';
import { rays } from './rays';
import { scroll } from './scroll';
import { shots } from './shots';
import { shower } from './shower';
import { stalls } from './stalls';
import { storm } from './storm';
import { train } from './train';
import { walk } from './walk';

export const ACTS: { readonly [K in SceneActKind]: Act<K> } = {
  fire,
  hose,
  storm,
  flood,
  building,
  quake,
  bridge,
  planes,
  shots,
  walk,
  crowd,
  stalls,
  doves,
  boats,
  train,
  drive,
  dig,
  bells,
  rays,
  shower,
  letters,
  scroll,
  lights,
};

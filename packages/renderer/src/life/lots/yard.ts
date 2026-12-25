import type { EmojiMood } from '@atlas/shared';
import type { Mover, TileLife } from '../simulate';
import type { LotDrivers } from './drivers';
import type { Errand } from './errand';
import type { Going } from './going';
import type { LotPeople } from './people';
import type { LotRoutes } from './routes';
import type { Seeking } from './seeking';
import type { LotStreets } from './streets';
import type { LotCar, LotWorld } from './types';

/** What an errand (errand.ts) has to do with at the lots of its tile (tile-lots.ts). */
export type Yard = {
  readonly life: TileLife;
  readonly world: LotWorld;
  readonly people: LotPeople;
  /** Simulated seconds. */
  readonly clock: number;
  /** Who else is there and has to stop, where streets lead, and who takes to them. */
  readonly streets: LotStreets;
  readonly routes: LotRoutes;
  readonly drivers: LotDrivers;
  /** Somebody waits for the bay of one who leaves, if anybody can. */
  offer(going: Going): Going['taker'];
  begin(errand: Errand): void;
  /** One that goes round is on the next tile now, where the lot may go on. */
  crosses(seeking: Seeking): void;
  /** Whoever it is about goes on as another object. */
  rekey(errand: Errand, from: object, to: object): void;
  /** Its doors open and shut. */
  doors(car: LotCar): void;
  feels(m: Mover, mood: EmojiMood): void;
};

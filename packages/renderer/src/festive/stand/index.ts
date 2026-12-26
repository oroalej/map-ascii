import type * as Stand from '.';
import type { Relief } from './relief';

/** What gives the events their height on a map that leans, fetched with the first of them that does. */
export { andas } from './andas';
export { crew, shade } from './crews';
export { figure, overhead, SKIN } from './figure';
export { band, colors, officers, platoon, tribune } from './march';
export { pagoda } from './pagoda';
export { Relief } from './relief';
export { cloth, stick } from './solid';

/** What a part finds on its stage (scenes/stage.ts `Stage.stand`): how to draw what stands, and on what. */
export type FestiveStand = typeof Stand & { relief: Relief };

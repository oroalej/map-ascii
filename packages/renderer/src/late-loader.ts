/** Fetches late.ts and then late-life.ts, once for the page and beside the first tiles. */
import type * as Parts from './late';
import type * as LifeParts from './late-life';

export type Late = typeof Parts;

let parts: Late | undefined;
let life: typeof LifeParts | undefined;
let asked: Promise<void> | undefined;

/** Undefined until it is here, which it always is once the full shaders draw. */
export const late = (): Late | undefined => parts;
/** The same of whoever moves: always here once the simulation has started (atlas/people.ts). */
export const lateLife = (): typeof LifeParts | undefined => life;

/** Never rejects: offline or after a stale deploy, the boot shaders' plain map stays. */
export const loadLate = (): Promise<void> =>
  (asked ??= import('./late')
    .then((module) => {
      parts = module;
      return import('./late-life');
    })
    .then(
      (module) => {
        life = module;
      },
      () => {},
    ));

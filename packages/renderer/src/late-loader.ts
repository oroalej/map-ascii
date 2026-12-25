/** Fetches late.ts, once for the page and beside the first tiles. */
import type * as Parts from './late';

export type Late = typeof Parts;

let parts: Late | undefined;
let asked: Promise<void> | undefined;

/** Undefined until it is here, which it always is once the full shaders draw. */
export const late = (): Late | undefined => parts;

/** Never rejects: offline or after a stale deploy, the boot shaders' plain map stays. */
export const loadLate = (): Promise<void> =>
  (asked ??= import('./late').then(
    (module) => {
      parts = module;
    },
    () => {},
  ));

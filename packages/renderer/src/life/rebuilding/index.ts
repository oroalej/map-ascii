/** The streets that are rebuilt (plan.ts), for the traffic: which of their blocks is closed at the sides today. */
import type { RebuiltStreet } from '@atlas/shared';
import type { LifeEnv } from '../simulate';
import type { Closure } from './closures';
import { blocksOf, lengthOf, REBUILD, worksOn, type Block } from './plan';

export class Rebuilding {
  private readonly streets: readonly { street: RebuiltStreet; blocks: readonly Block[] }[];
  private day?: number | undefined;
  /** The day it was in the step before: while months fly by, it is another one in each. */
  private seen?: number | undefined;
  private closed = '';

  constructor(
    streets: readonly RebuiltStreet[],
    private readonly close: (closed: readonly Closure[]) => void,
  ) {
    this.streets = streets.map((street) => ({ street, blocks: blocksOf(street, lengthOf(street)) })); // prettier-ignore
  }

  /**
   * Nothing is closed on no day at all, as in an earlier year. While the days fly by to a month that was
   * picked it stays as it was, as streets start over with each block (world/tiles.ts `closeLanes`).
   */
  step(day: number | undefined) {
    const flies = this.day !== undefined && day !== this.seen;
    this.seen = day;
    if (day === this.day || flies) return;
    this.day = day;
    const closed = day === undefined ? [] : this.streets.flatMap(({ street, blocks }): Closure[] => {
      const { block } = worksOn(street, blocks, day) ?? {};
      const { id, line, wide } = street;
      return block ? [{ id, line, ...block, wide: wide - 2 * REBUILD.lane }] : [];
    }); // prettier-ignore
    const key = closed.map(({ id, from }) => `${id}/${from}`).join();
    if (key === this.closed) return;
    this.closed = key;
    this.close(closed);
  }
}

/** The day it is for them: that of a month that was picked, too. */
export const worksDay = ({ today, ahead = 0 }: Pick<LifeEnv, 'today' | 'ahead'>) =>
  today === undefined ? undefined : today + ahead;

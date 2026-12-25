import type { Movement } from './junctions';
import { sample } from './random';
import type { Mover, TileLife } from './simulate';
import { onCall } from './wade';

export const SECOND_THOUGHTS = {
  /** How long a driver stands at a corner for a street that has no room for it, s: from, to. */
  after: [7, 14],
  /** And for how long it then leaves that street alone, s. */
  shuns: 45,
  /** Whoever hasn't been held up for so long, s, starts waiting anew. */
  lapse: 0.5,
} as const;

/**
 * Drivers who take another way. Whoever wants into a street that is full, or that somebody keeps
 * coming out of, may stand in the way of just those it waits for. After a while it goes somewhere
 * else instead, if there is anywhere else to go.
 */
export class SecondThoughts {
  private readonly waits = new WeakMap<Mover, { exit: number; since: number; seen: number }>();
  constructor(private readonly life: TileLife) {}

  /** The exits left to one that has given up on some of them. */
  open(m: Mover, exits: readonly number[]): readonly number[] {
    const { shunned } = m;
    if (!shunned) return exits;
    const { time } = this.life,
      open = exits.filter((code) => (shunned.get(code) ?? -Infinity) <= time);
    return open.length ? open : exits;
  }

  /** It stands before a junction, as there is no getting into its exit: whether it gives that up. */
  shut(m: Mover, { line, dir, exit }: Movement): boolean {
    const { life } = this,
      { time } = life,
      code = exit.line * 2 + (exit.out === 1 ? 0 : 1);
    if (m.emergency || m.service || onCall(m)) return false;
    let wait = this.waits.get(m);
    if (wait?.exit !== code || time - wait.seen > SECOND_THOUGHTS.lapse)
      this.waits.set(m, (wait = { exit: code, since: time, seen: time }));
    wait.seen = time;
    const [from, to] = SECOND_THOUGHTS.after,
      patience = from + (to - from) * sample(Math.floor(m.rank * 2 ** 32), code, 0x7d);
    if (time - wait.since < patience) return false;
    this.waits.delete(m);
    m.shunned = new Map(m.shunned).set(code, time + SECOND_THOUGHTS.shuns);
    const { starts } = life.geo,
      end = dir === 1 ? starts[line + 1]! - 1 : starts[line]!;
    return !this.open(m, life.exitOptions({ kind: 'vehicle', line, dir }, end)).includes(code);
  }
}

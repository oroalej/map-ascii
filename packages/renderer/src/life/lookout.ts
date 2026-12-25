/**
 * How the street works get to know the tiles that come in (road-repair.ts, concreting.ts): they look
 * round one at a time, a little each step; but at once in one that comes in where the visitor looks,
 * so that a crew is there before its street is. From then on any day is settled in no time, however
 * fast they fly by.
 */
import { tileInView, type LifeViewContext } from './births';
import { complete } from './cooperate';
import { NARROWS } from './narrows';
import type { TileLife } from './simulate';

const LOOKOUT = {
  /** In so many tiles a step at once, if nobody has seen their streets yet; and else so many breaths. */
  atOnce: 2,
  breaths: 8,
} as const;

export class Lookout {
  /** The tile it looks round now. */
  private at?: { life: TileLife; steps: Generator<void, unknown, void> } | undefined;

  constructor(
    private readonly look: (life: TileLife) => Generator<void, unknown, void>,
    private readonly knows: (life: TileLife) => void,
  ) {}

  /** On with those that are `unknown`: `first` says which of those just coming in come before others. */
  step(
    unknown: readonly TileLife[],
    view: LifeViewContext | undefined,
    first: (life: TileLife) => boolean = () => true,
  ) {
    if (!unknown.length) return this.stop();
    const unseen = unknown.filter((l) => l.present < NARROWS.unseen && tileInView(l, view));
    const fresh = [...unseen.filter(first), ...unseen.filter((life) => !first(life))];
    for (const life of fresh.slice(0, LOOKOUT.atOnce)) {
      complete(this.look(life));
      this.knows(life);
    }
    if (fresh.length) return;
    if (!this.at || !unknown.includes(this.at.life)) {
      const life = unknown.find((l) => tileInView(l, view)) ?? unknown[0]!;
      this.at = { life, steps: this.look(life) };
    }
    const { life, steps } = this.at;
    for (let i = 0; i < LOOKOUT.breaths; i++) {
      if (!steps.next().done) continue;
      this.stop();
      return this.knows(life);
    }
  }
  stop() {
    this.at = undefined;
  }
}

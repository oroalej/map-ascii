/**
 * What drivers think of the asphalt (SPEC.md §4 "Aging asphalt"): some are glad of a street that was
 * just laid, and others groan at one that is cracked all over. It looks at one vehicle of each tile a
 * step, and draws from no random stream, so the traffic is the same whether anybody says so or not.
 */
import type { EmojiMood } from '@atlas/shared';
import { paveKey, paveStreet, pavingOf, slabWear, wearOn, type CrewAsphalt } from '../pavement';
import { EMOJI } from './emoji';
import { LifeLine } from './geometry';
import { sample } from './random';
import type { Mover, TileLife } from './simulate';

export const ROAD_TALK = {
  /** Up to how worn it counts as new, and from where on as cracked, 0-1. */
  fresh: 0.1,
  worn: 0.85,
  /** How many of those who drive there say so. */
  share: { newroad: 0.3, badroad: 0.15 },
  /** Only somebody who drives, m/s. */
  drives: 2,
} as const;

const TAG = 773;

export class RoadTalk {
  private steps = 0;
  /** The street each was asked about last. */
  private readonly asked = new WeakMap<Mover, number>();
  /** The streets of the crews, whose asphalt goes by their visits. */
  private crews: { of?: CrewAsphalt | undefined; streets: ReadonlySet<number> } = {
    streets: new Set(),
  };

  /** `day` is the one that is shown: none in an earlier year, when nobody knows. */
  step(
    tiles: Iterable<TileLife>,
    { day, crews, clock }: { day?: number | undefined; crews?: CrewAsphalt | undefined; clock: number }, // prettier-ignore
  ) {
    if (day === undefined) return;
    if (this.crews.of !== crews)
      this.crews = { of: crews, streets: new Set(crews?.streets.map(paveStreet)) };
    const at = this.steps++;
    for (const life of tiles) {
      const m = life.movers[at % Math.max(1, life.movers.length)];
      const mood = m && this.moodOf(life, m, day);
      if (mood) life.requestEmoji(m, 'driver', mood, clock, EMOJI.duration);
    }
  }

  private moodOf(life: TileLife, m: Mover, day: number): EmojiMood | undefined {
    const id = life.geo.lineIds?.[m.line];
    if (!id || m.kind !== 'vehicle' || m.train || m.offRoad || this.asked.get(m) === id) return;
    if ((m.v ?? m.speed) < ROAD_TALK.drives * life.perMeter) return;
    this.asked.set(m, id);
    const kind = life.geo.kinds[m.line]!;
    if (kind > LifeLine.roadMinor || life.geo.dirtLineIds?.includes(id)) return;
    const key = paveKey(id, kind !== LifeLine.roadMinor);
    if (this.crews.streets.has(paveStreet(key))) return;
    const wear = life.geo.concreteLineIds?.includes(id)
      ? slabWear(key, day)
      : wearOn(pavingOf(key), day);
    const mood =
      wear <= ROAD_TALK.fresh ? 'newroad' : wear >= ROAD_TALK.worn ? 'badroad' : undefined;
    if (mood && sample(Math.floor(m.rank * 2 ** 32), id, TAG) < ROAD_TALK.share[mood]) return mood;
    return;
  }
}

/**
 * What people make of the water they wade through (SPEC.md §4 "Storms"): every few seconds one of them
 * says so, or shows it, and a child has fun in it. Where it only stands over a clogged drain
 * (storm/drains.ts), so does whoever comes by. Only while there is any water, and no random stream is
 * drawn from for it.
 */
import type { EmojiMood } from '@atlas/shared';
import { lngLatToTile } from '../raster/tile-space';
import { share } from './driving';
import type { LngLatBounds } from './procession';
import { sample } from './random';
import type { LifeEnv, Mover, TileLife } from './simulate';

export const WADERS = {
  /** How deep they have to stand in it, m. */
  deep: 0.08,
  /** When the first of them has something to say, the next one, and the same one again, s. */
  first: [2, 5],
  every: [6, 12],
  again: 90,
  /** How far from the water over a clogged drain somebody still minds it, m. */
  beside: 3,
  /** While nobody is in it, it is looked for this often, s. */
  looks: 1,
  /** How many of them have words for it. */
  says: 0.6,
  /** Seen from farther out there are no bubbles. */
  zoom: 18,
} as const;
const MOODS: readonly EmojiMood[] = ['sideeye', 'tired', 'scared', 'confused'];
/** What a driver makes of it who has to turn round at the water; every fourth or so nothing. */
const TURNED: readonly (EmojiMood | undefined)[] = ['sideeye', 'confused', 'impatient', undefined];
export const turnedBy = (m: Mover) => TURNED[Math.floor(share(m, [0, TURNED.length], 2917.713))];

const between = ([from, to]: readonly [number, number], share: number) =>
  from + (to - from) * share;

/** What it asks of the world. */
export type WadersWorld = {
  tiles(): Iterable<TileLife>;
  /** Whether somebody is there to be seen, on their own way, and has nobody's hand on them. */
  free(life: TileLife, m: Mover): boolean;
  /** What bubbles go by, s. */
  clock(): number;
};

export class Waders {
  private next: number | undefined;
  private turn = 0;
  private told = new WeakMap<Mover, number>();

  constructor(private readonly world: WadersWorld) {}

  step(
    { flood, minutes }: Pick<LifeEnv, 'flood' | 'minutes'>,
    zoom = Infinity,
    bounds?: LngLatBounds,
  ) {
    if (!flood || zoom < WADERS.zoom) {
      this.next = undefined;
      return;
    }
    const now = this.world.clock();
    this.next ??= now + between(WADERS.first, sample(this.turn, 0, 171));
    if (now < this.next) return;
    const turn = ++this.turn;
    const all = this.wading(now, bounds);
    const one = all[Math.floor(all.length * sample(turn, 0, 172))];
    this.next = now + (one ? between(WADERS.every, sample(turn, 0, 173)) : WADERS.looks);
    if (!one) return;
    const { life, m } = one;
    this.told.set(m, now);
    const { sceneHost } = life.momentHost;
    const drain = !flood.level;
    const lasts = () => (drain ? !!life.wading?.besidePond(m) : (life.wading?.afoot(m) ?? 0) > 0);
    if (
      sample(turn, 0, 174) < WADERS.says &&
      sceneHost.request(m, now, minutes ?? 720, drain ? 'drain' : 'flood', { lasts })
    )
      return;
    const child = m.group![0]!.figure === 'child';
    const mood = child ? 'playful' : MOODS[Math.floor(MOODS.length * sample(turn, 0, 175))]!;
    life.requestEmoji(m, 'person', mood, now, undefined, 0, 5, true);
  }

  /** Those in the water who can be seen and haven't said so lately. */
  private wading(now: number, bounds?: LngLatBounds) {
    const all: { life: TileLife; m: Mover }[] = [];
    for (const life of this.world.tiles()) {
      const { wading } = life;
      if (!wading) continue;
      const [from, to] = bounds
        ? [
            lngLatToTile(life.tile, bounds[0], bounds[3]),
            lngLatToTile(life.tile, bounds[2], bounds[1]),
          ]
        : [undefined, undefined];
      for (const m of life.movers) {
        if (m.kind !== 'person' || !m.group?.length) continue;
        if (from && (m.x < from.x || m.x > to.x || m.y < from.y || m.y > to.y)) continue;
        if (now - (this.told.get(m) ?? -Infinity) < WADERS.again) continue;
        if (
          (wading.afoot(m) > WADERS.deep || wading.besidePond(m, WADERS.beside)) &&
          this.world.free(life, m)
        )
          all.push({ life, m });
      }
    }
    return all;
  }
}

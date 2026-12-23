/**
 * Whom the visitor's flashlight falls on (SPEC.md §4 "Flashlight"): a cat starts and stares into it,
 * and someone who has had it on them for a while minds. Dogs only look (drawings/agents.ts).
 * Simulate.ts knows who they are, and keeps those that stare where they stand.
 */
import { EXTENT, lngLatToTile } from '../raster/tile-space';
import type { Mover, TileLife } from './simulate';

/** What the simulation is told with a step, while the light shines (touch/flashlight.ts). */
export type LifeLight = {
  /** [lng, lat] */
  at: readonly [number, number];
  radiusM: number;
  /** It goes fast just now. */
  quick?: true;
};

export const DAZZLE = {
  /**
   * A cat jumps for a moment, and stands still so long at least; it stares for so long at most, or
   * until the light has been gone for a while. Then it minds none for some time. All in s.
   */
  cat: { hop: 0.25, stands: 0.6, stares: 6, after: 0.8, calm: 20 },
  /**
   * People mind after so long in it, one of them at most every so many seconds. They shade their eyes
   * so long, s, where there is so much room to stand, m.
   */
  person: { after: 2, apart: 8, shades: 1.8, roomM: 1.5 },
  /** Those as far out as this, in light's reaches, feel a quick one pass. */
  near: 1.3,
  /** At these hours people are sleepy rather than annoyed, minutes past midnight. */
  late: [22 * 60, 5 * 60],
} as const;

type Now = {
  clock: number;
  emojiClock: number;
  minutes: number;
  /** Whether a cat or a person is there to be seen, and at nothing the light would break off. */
  free: (life: TileLife, m: Mover) => boolean;
};
type Lit = { life: TileLife; since: number; seen: number };

export class Dazzle {
  /** Cats that stare into it, and people it is on: since when, and when it last was. */
  readonly staring = new Map<Mover, Lit>();
  private readonly lit = new Map<Mover, Lit>();
  /** Until when these cats mind no light. */
  private readonly calm = new Map<Mover, number>();
  private shading: { person: Mover; until: number } | undefined;
  private minded = -Infinity;

  /** How a cat holds itself in the light, if it minds. */
  look(cat: Mover, clock: number): 'hop' | 'stare' | undefined {
    const stare = this.staring.get(cat);
    return stare && (clock - stare.since < DAZZLE.cat.hop ? 'hop' : 'stare');
  }
  shades(person: Mover, clock: number) {
    return this.shading?.person === person && clock < this.shading.until;
  }
  /** Nothing of it is left. */
  over(clock: number) {
    return !this.staring.size && !this.calm.size && clock - this.minded >= DAZZLE.person.apart;
  }

  step(light: LifeLight | undefined, tiles: Iterable<TileLife>, now: Now) {
    const { clock, free } = now;
    for (const [cat, until] of this.calm) if (until <= clock) this.calm.delete(cat);
    for (const [cat, stare] of this.staring) {
      const { life, since } = stare;
      const away = light && farFrom(life, light, cat);
      if (away !== undefined && away < 1) stare.seen = clock;
      const { stands, stares, after } = DAZZLE.cat;
      const startled = !!light?.quick && away! < DAZZLE.near && clock - since >= stands;
      if (!startled && free(life, cat) && clock - since < stares && clock - stare.seen < after)
        continue;
      this.staring.delete(cat);
      this.calm.set(cat, clock + DAZZLE.cat.calm);
      if (startled && free(life, cat)) life.bolt(cat, lngLatToTile(life.tile, ...light.at));
    }
    if (light) for (const life of tiles) this.fall(life, light, now);
    this.mind(now);
  }

  /** Finds those it falls on. */
  private fall(life: TileLife, light: LifeLight, { clock, emojiClock, free }: Now) {
    const { x, y } = lngLatToTile(life.tile, ...light.at);
    const reach = light.radiusM * life.perMeter;
    if (Math.max(-x, -y, x - EXTENT, y - EXTENT) > reach) return;
    for (const m of life.movers) {
      const cat = m.kind === 'cat';
      if ((!cat && m.kind !== 'person') || Math.hypot(m.x - x, m.y - y) >= reach) continue;
      if (!free(life, m)) continue;
      if (!cat) {
        const lit = this.lit.get(m);
        if (lit) lit.seen = clock;
        else this.lit.set(m, { life, since: clock, seen: clock });
      } else if (!this.staring.has(m) && !this.calm.has(m) && life.canIdle(m)) {
        this.staring.set(m, { life, since: clock, seen: clock });
        life.pokeEmoji(m, 'cat', 'scared', emojiClock);
      }
    }
  }

  /** Now and then the one who has had it on them the longest minds. */
  private mind({ clock, emojiClock, minutes }: Now) {
    let first: Mover | undefined;
    for (const [person, { since, seen }] of this.lit)
      if (seen < clock) this.lit.delete(person);
      else if (!first || since < this.lit.get(first)!.since) first = person;
    if (!first || clock - this.minded < DAZZLE.person.apart) return;
    const one = this.lit.get(first)!;
    if (clock - one.since < DAZZLE.person.after) return;
    this.minded = one.since = clock;
    const { shades, roomM } = DAZZLE.person;
    if (one.life.canIdle(first, roomM)) {
      first.pause = Math.max(first.pause, shades);
      this.shading = { person: first, until: clock + shades };
    }
    const [from, to] = DAZZLE.late;
    const mood = minutes >= from || minutes < to ? 'sleepy' : 'sideeye';
    one.life.requestEmoji(first, 'person', mood, emojiClock);
  }
}

/** How far out someone is, in the light's own reaches. */
function farFrom(life: TileLife, { at, radiusM }: LifeLight, { x, y }: { x: number; y: number }) {
  const light = lngLatToTile(life.tile, ...at);
  return Math.hypot(x - light.x, y - light.y) / (radiusM * life.perMeter);
}

/**
 * The fireworks over a city. Where and when one could go up is by the ground and the time alone, only
 * over homes (`FestiveFrame.homes`), as many as the hour has (clock.ts); of those a few are let in, each
 * where there is room for all of it.
 */
import type { FireworkVariant } from '@atlas/shared';
import { cellHash } from '../../glyphs/select';
import { random, sample } from '../../life/random';
import type { Stage } from '../../scenes/stage';
import type { FestiveFrame } from '../types';
import type { Doings } from './clock';
import { burst, haze, HUES, isLit, shadeOf, shineOf, SMOKE, type Shot } from './bursts';
import { placeOf, type Ground } from './ground';
import type { Light } from './wash';
import { soaked } from './wet';

type Size = {
  /** A square of the ground this many m wide has so many places, each with one every so many s. */
  apart: number;
  places: number;
  every: number;
  /** From the smallest to the largest: how far their sparks fly, m. */
  radius: readonly [number, number];
  /** From how near to how far up they are seen, m a character. */
  from: number;
  to: number;
  tag: number;
};
/**
 * The large ones are for whoever looks from afar; the nearer one is, the smaller, or none would fit.
 * There are many more than are let in, so that the sky is never empty for long.
 */
const SIZES: readonly Size[] = [
  { apart: 340, places: 14, every: 6, radius: [48, 140], from: 2.4, to: Infinity, tag: 1 },
  { apart: 200, places: 5, every: 7, radius: [36, 58], from: 1.4, to: 2.4, tag: 2 },
  { apart: 110, places: 4, every: 7, radius: [17, 27], from: 0, to: 1.4, tag: 3 },
];
/** Nearer than this one stands among people: one of them is up, the others are but light on the roofs. */
export const AMONG = 1.4;
const NEAR = 2.4;
/** From so far up, m a character, only those are seen that are at least so large, m; nearer than that, at most. */
const AFAR = 9,
  LARGE = 90,
  CLOSER = 4.5,
  SMALLER = 80;
/**
 * How many are up at once over a town: at midnight, s before and after it, and in the hours round it;
 * and one more where the view is so many characters large.
 */
const VOLLEY = 5,
  LASTS = [-10, 300] as const,
  FEW = 3,
  LARGER = 26000,
  HIDDEN = 2;
/** So long after another goes up, s, that each of them is in another state, and none flash together. */
const AFTER = 0.55;
/** How large one is that leaves smoke, m. */
const SMOKES = 100;
/** How far apart they stay, in how far both their sparks fly, and in the room each has of the view. */
const CLEAR = 1.12,
  SPREAD = 0.55;
/** How far their light reaches, in how far they fly themselves, and how strong it is. */
const SHINES = 2.2,
  STRONG = 1.25;
/** One is let in until so long after it was fired, s; into a view that has just been moved, a while longer. */
const SOON = 0.7,
  LATE = 4;
/** Whoever chooses a home may choose any. */
const NOBODY: ReadonlySet<number> = new Set();
/** Places over homes that are remembered. */
const KNOWN = 6000;

export class Sky {
  /** Where each goes off, or that there is no home there. */
  private spots = new Map<number, readonly [number, number] | undefined>();
  private homes: FestiveFrame['homes'];
  /** Those that are up, or only light, by their number: whoever is let in stays until it is over. */
  private up = new Map<number, Shot>();
  private refused = new Set<number>();
  private view = '';
  private time = 0;

  /**
   * What is in the air: a few at a time, each on its own, so that every one of them can be seen whole.
   * `more` go up from the streets, and take their turn first; `own` are a visitor's, and always do.
   */
  shots(
    frame: FestiveFrame,
    { sky: level, midnight }: Pick<Doings, 'sky' | 'midnight'>,
    ground: Ground,
    stage: Pick<Stage, 'wide' | 'cols' | 'rows'>,
    more: readonly Shot[] = [],
    own: readonly Shot[] = [],
  ): Shot[] {
    const { homes, season, time, weather } = frame;
    const { wide, cols, rows } = stage;
    const variants = season?.fireworks?.variants;
    if (this.homes !== homes || this.spots.size > KNOWN) this.spots.clear();
    this.homes = homes;
    const view = [ground.left, ground.top, wide, cols].join();
    // It is another view, or time was turned: whatever is under way there is let in.
    const fresh = view !== this.view || time < this.time || time - this.time > 1;
    if (wide > 0 && this.view && fresh) for (const [id, shot] of this.up) if (time < this.time || !sized(shot, wide)) this.up.delete(id); // prettier-ignore
    if (fresh) this.refused.clear();
    const gone = time - this.time;
    this.view = view;
    this.time = time;
    for (const [id, shot] of this.up) {
      shot.age += gone;
      if (!isLit(shot) && shot.age > shot.rise + SMOKE[0] + SMOKE[1]) this.up.delete(id);
    }
    for (const shot of own) this.up.set(shot.id, { ...soaked(shot, weather) });

    if (level <= 0 || !variants?.length) return [...this.up.values()];
    const over =
      midnight > LASTS[0] && midnight < LASTS[1] ? VOLLEY + (cols * rows > LARGER ? 1 : 0) : FEW;
    const most = Math.max(1, Math.round(Math.sqrt(level) * (wide < AMONG ? 1 : wide < NEAR ? 2 : over))); // prettier-ignore
    const waiting: Shot[] = [];
    for (const size of SIZES) if (wide >= size.from && wide < size.to) this.gather(waiting, fitted(size, wide), frame, level, ground, variants); // prettier-ignore
    // By chance, or the first in line would always be those at the top of the view.
    waiting.sort((one, other) => one.id - other.id);
    waiting.unshift(...more);
    const crowds = wide < NEAR ? (season?.revels?.gathers ?? []).map(({ at, radius_m }) => ({ at: placeOf(at), radius_m })) : []; // prettier-ignore
    for (const shot of waiting) {
      // None hides a crowd one can make out.
      const hides = crowds.some(({ at: [x, y], radius_m }) => Math.hypot(x - shot.x, y - shot.y) * ground.meters < radius_m + shot.radius); // prettier-ignore
      this.let(shot, weather, ground, hides ? 0 : most, wide < AMONG, fresh ? LATE : SOON);
    }
    return [...this.up.values()];
  }

  /** Lets one in if there is room for all of it. */
  private let(
    raw: Shot,
    weather: FestiveFrame['weather'],
    { left, top, right, bottom, meters }: Ground,
    most: number,
    among: boolean,
    soon: number,
  ) {
    const { id, x, y, age } = raw;
    if (age > soon || this.up.has(id) || this.refused.has(id)) return;
    const shot = soaked(raw, weather);
    const { radius } = shot;
    if (this.refused.size > KNOWN) this.refused.clear();
    this.refused.add(id);
    // Most of it is on the screen.
    const inside = (0.55 * radius) / meters;
    const seen = x > left + inside && x < right - inside && y > top + inside && y < bottom - inside;
    const room = SPREAD * Math.sqrt(((right - left) * (bottom - top)) / Math.max(1, most)) * meters;
    let [others, lights] = [0, 0];
    let free = seen;
    for (const other of this.up.values()) {
      if (!isLit(other)) continue;
      if (other.hidden) {
        lights++;
        continue;
      }
      others++;
      if (Math.abs(other.age - age) < AFTER) free = false;
      if (Math.hypot(other.x - x, other.y - y) * meters < Math.max(room, (other.radius + radius) * CLEAR)) free = false; // prettier-ignore
    }
    if (free && others < most) this.up.set(id, { ...shot });
    else if (among && lights < HIDDEN && radius > SIZES[2]!.radius[0]) this.up.set(id, { ...shot, radius: radius * 2.2, hidden: true }); // prettier-ignore
  }

  /** Those that are up, as old as they are by now, for whoever hears them; none if nobody looks. */
  heard(time: number): Shot[] {
    const since = time - this.time;
    if (since < 0 || since > 1) return [];
    return [...this.up.values()].map((shot) => ({ ...shot, age: shot.age + since }));
  }

  clear() {
    this.up.clear();
    this.refused.clear();
  }

  private gather(
    out: Shot[],
    { apart, places, every, radius: [least, most], tag }: Size,
    { time, homes }: FestiveFrame,
    level: number,
    { left, top, right, bottom, meters }: Ground,
    variants: readonly FireworkVariant[],
  ) {
    const cell = apart / meters;
    for (let row = Math.floor(top / cell); row <= bottom / cell; row++)
      for (let col = Math.floor(left / cell); col <= right / cell; col++)
        for (let place = 0; place < places; place++) {
          const own = cellHash(col * 16 + place, row * 8 + tag) & 0xfffffff;
          const turns = time / every + sample(own, 0, 301);
          const n = Math.floor(turns);
          const id = cellHash(own, n) & 0xfffffff;
          const age = (turns - n) * every;
          if (age > LATE || this.up.has(id) || this.refused.has(id)) continue;
          if (sample(id, 0, 303) >= Math.sqrt(level)) continue;
          const at = this.spotOf(id, homes, col * cell, row * cell, cell);
          if (!at) continue;
          const radius = least + (most - least) * sample(id, 0, 304);
          const kind = variants[Math.floor(sample(id, 0, 305) * variants.length)]!;
          const hue = kind === 'willow' ? HUES[0]! : HUES[Math.floor(sample(id, 0, 306) * HUES.length)]!; // prettier-ignore
          out.push({ id, x: at[0], y: at[1], radius, kind, hue, age, rise: 0.8 + radius * 0.006 });
        }
  }

  private spotOf(
    id: number,
    homes: FestiveFrame['homes'],
    left: number,
    top: number,
    cell: number,
  ) {
    if (this.spots.has(id)) return this.spots.get(id);
    const rng = random(id);
    const home = homes?.({ left, top, right: left + cell, bottom: top + cell }, rng, NOBODY);
    const at = homes ? home && ([home.x, home.y] as const) : ([left + rng() * cell, top + rng() * cell] as const); // prettier-ignore
    this.spots.set(id, at);
    return at;
  }
}

/** Those of a size that suit the view: from far up only large ones, and nearer none that fill it. */
const fitted = (size: Size, wide: number): Size => {
  if (wide > AFAR) return { ...size, radius: [LARGE, size.radius[1]] };
  return wide < CLOSER
    ? { ...size, radius: [size.radius[0], Math.min(SMALLER, size.radius[1])] }
    : size;
};

/** Whether one belongs to the view from as far up. */
const sized = ({ radius }: Shot, wide: number) => radius > wide * 6 && radius < wide * 60;

/** One in the air, where it is on the stage. */
export type Flying = { shot: Shot; x: number; y: number };

/** The light of all of them on everything round them, and the dark behind those that are seen. */
export const lightsOf = (stage: Stage, flying: readonly Flying[]): Light[] =>
  flying.flatMap(({ shot, x, y }) => {
    const { radius, hue, hidden } = shot;
    const [shine, dark] = [shineOf(shot), shadeOf(shot)];
    const reach = radius * SHINES;
    if ((shine <= 0 && dark <= 0) || !stage.sees(x, y, reach)) return [];
    // Down among people the ground is still to be seen through it.
    const shade = hidden ? 0 : dark * (stage.wide < AMONG ? 0.55 : 0.88);
    return [{ x, y, radius, reach, color: hue, strength: STRONG * shine, shade }];
  });

/** Draws them over everything, and their smoke where there is nothing else. */
export function drawFlying(
  stage: Stage,
  flying: readonly Flying[],
  { dir, strength }: FestiveFrame['wind'],
) {
  const wind = [dir[0] * strength, dir[1] * strength] as const;
  stage.aloft = true;
  for (const { shot, x, y } of flying)
    if (!shot.hidden && isLit(shot) && stage.sees(x, y, shot.radius * 1.1)) burst(stage, shot, x, y, wind); // prettier-ignore
  if (stage.wide > NEAR) for (const { shot, x, y } of flying) if (shot.radius > SMOKES) haze(stage, shot, x, y, wind); // prettier-ignore
  stage.aloft = false;
}

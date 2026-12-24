/**
 * The fireworks over a city, in turns that go by the ground and the time alone: a view that is moved
 * finds the same ones in the air, and the farther off it is the more of them. Only over homes
 * (`FestiveFrame.homes`), as many as the hour has (clock.ts).
 */
import type { FireworkVariant } from '@atlas/shared';
import { cellHash } from '../../glyphs/select';
import { random, sample } from '../../life/random';
import { ease, type Stage } from '../../scenes/stage';
import type { FestiveFrame } from '../types';
import { burst, haze, HUES, isLit, shineOf, SMOKE, type Shot } from './bursts';
import { groundOf, ontoStage, type Ground } from './ground';
import type { Wash } from './wash';

type Size = {
  /** A square of the ground this many m wide has so many places, each with one every so many s. */
  apart: number;
  places: number;
  every: number;
  /** From the smallest to the largest: how far their sparks fly, m; most of them are small. */
  radius: readonly [number, number];
  /** Not from farther up than this, m a character: they would be dots among the lights of houses. */
  to: number;
  smokes?: true;
  tag: number;
};
const SIZES: readonly Size[] = [
  { apart: 340, places: 4, every: 9, radius: [55, 135], to: Infinity, smokes: true, tag: 1 },
  { apart: 190, places: 2, every: 7.5, radius: [18, 34], to: 9, tag: 2 },
  { apart: 80, places: 2, every: 6.5, radius: [8, 16], to: 3, tag: 3 },
];
/** How large one is that leaves smoke, m. */
const SMOKES = 78;
/** The longest that sparks fly, with their climb, s. */
const FLIES = 6.4;
/** How far their light reaches, in how far they fly themselves, and how strong it is. */
const SHINES = 2.1,
  STRONG = 0.95;
/** However much goes off, the light on the ground stays this far under full, 0-255. */
export const MOST = 170;
/** Whoever chooses a home may choose any. */
const NOBODY: ReadonlySet<number> = new Set();
/** Places over homes that are remembered. */
const KNOWN = 6000;

export class Sky {
  /** Where each goes off, or that there is no home there. */
  private spots = new Map<number, readonly [number, number] | undefined>();
  private homes: FestiveFrame['homes'];

  /** What is in the air, or has left smoke there: the oldest first. */
  shots(frame: FestiveFrame, level: number, ground: Ground, wide: number): Shot[] {
    const { homes, season } = frame;
    const variants = season?.fireworks?.variants;
    if (!variants?.length || level <= 0) return [];
    if (this.homes !== homes || this.spots.size > KNOWN) this.spots.clear();
    this.homes = homes;
    const out: Shot[] = [];
    for (const size of SIZES) if (wide <= size.to) this.gather(out, size, frame, level, ground, variants); // prettier-ignore
    return out.sort((a, b) => b.age - a.age);
  }

  private gather(
    out: Shot[],
    { apart, places, every, radius: [least, most], smokes, tag }: Size,
    { time, homes }: FestiveFrame,
    level: number,
    { left, top, right, bottom, meters }: Ground,
    variants: readonly FireworkVariant[],
  ) {
    const cell = apart / meters;
    const reach = (most * SHINES) / meters;
    const lasts = smokes ? SMOKE[0] + SMOKE[1] + 2 : FLIES;
    for (let row = Math.floor((top - reach) / cell); row <= (bottom + reach) / cell; row++)
      for (let col = Math.floor((left - reach) / cell); col <= (right + reach) / cell; col++)
        for (let place = 0; place < places; place++) {
          const own = cellHash(col * 8 + place, row * 8 + tag) & 0xfffffff;
          const turns = time / every + sample(own, 0, 301);
          for (let n = Math.floor(turns); (turns - n) * every < lasts + every; n--) {
            const id = cellHash(own, n) & 0xfffffff;
            // No two come evenly one after the other.
            const age = (turns - n - 0.8 * sample(id, 0, 302)) * every;
            if (age < 0 || age > lasts || sample(id, 0, 303) >= level) continue;
            const radius = least + (most - least) * sample(id, 0, 304) ** 1.3;
            const rise = 0.9 + radius * 0.008;
            const at = this.spotOf(id, homes, col * cell, row * cell, cell);
            if (!at) continue;
            const kind = variants[Math.floor(sample(id, 0, 305) * variants.length)]!;
            const hues = HUES[Math.floor(sample(id, 0, 306) * HUES.length)]!;
            out.push({ id, x: at[0], y: at[1], radius, kind, hues, age, rise });
          }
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

  draw(stage: Stage, frame: FestiveFrame, level: number, wash: Wash) {
    const ground = groundOf(frame);
    const onto = ontoStage(stage, frame, ground);
    const { dir, strength } = frame.wind;
    const wind = [dir[0] * strength, dir[1] * strength] as const;
    const shots = this.shots(frame, level, ground, stage.wide);
    for (const shot of shots) {
      const [x, y] = onto(shot.x, shot.y);
      if (isLit(shot) && stage.sees(x, y, shot.radius * SHINES))
        show(stage, shot, x, y, wind, wash);
    }
    for (const shot of shots) if (shot.radius >= SMOKES) haze(stage, shot, ...onto(shot.x, shot.y), wind); // prettier-ignore
  }
}

/** One with its light on everything round it. */
export function show(
  stage: Stage,
  shot: Shot,
  x: number,
  y: number,
  wind: readonly [number, number],
  wash: Wash,
) {
  if (stage.sees(x, y, shot.radius * 1.1)) burst(stage, shot, x, y, wind);
  const shine = shineOf(shot);
  if (shine <= 0) return;
  // From far up it is no larger than the flower itself; close by it goes down every street.
  const reach = Math.max(shot.radius * SHINES, stage.wide * 6);
  wash.add(stage, x, y, reach, shot.kind === 'willow' ? 0xffb050 : shot.hues[0], STRONG * shine * ease(10, 60, shot.radius)); // prettier-ignore
}

/**
 * What drips off whoever a pothole has splashed (life/soaked.ts): each drop falls beside them and
 * then lies on the ground for a moment, so whoever walks on leaves a trail of them behind.
 */
import { sample } from '../life/random';

export const DRIPS = {
  /** How many drops a second fall off someone soaked through, from near and from afar. */
  rate: [7, 7, 6, 4, 3],
  /** How long one lies there, s, how much of that it still falls, and what it looks like by then. */
  lasts: 1.3,
  falls: 0.12,
  drops: ["'", ',', '.'],
  /** Its color as it falls, and when it is nearly dry. */
  colors: [0xb9d8ee, 0x4d6377],
  /** What water does to the color of their clothes or their coat, and how much of it, 0-1. */
  wet: 0x3d6fa6,
  dark: 0.55,
} as const;

type Drop = { lng: number; lat: number; since: number };
type Trail = { beat: number; time: number; drops: Drop[] };
const trails = new Map<number, Trail>();
/** Trails of whom nobody has drawn for so long, s, are forgotten. */
const FORGET = 5;

/** What there is of someone's drops now. */
export type Dripped = { lng: number; lat: number; glyph: string; age: number; falling: boolean };

/**
 * The drops of `id`, who is at a place and `soaked` 0-1. They fall round the edge of a box that reaches
 * `wide` and `tall` degrees from there. To be asked once a picture: what has fallen stays where it fell.
 */
export function dripsOf(
  id: number,
  soaked: number,
  [lng, lat]: readonly [number, number],
  [wide, tall]: readonly [number, number],
  time: number,
  size: number,
): Dripped[] {
  const beat = Math.floor(time * DRIPS.rate[size]!);
  let trail = trails.get(id);
  // Someone new, or a clock that was set back.
  if (!trail || time < trail.time || time - trail.time > DRIPS.lasts) {
    for (const [one, { time: at }] of trails)
      if (time < at || time - at > FORGET) trails.delete(one);
    trails.set(id, (trail = { beat: beat - 1, time, drops: [] }));
  }
  trail.time = time;
  if (beat !== trail.beat) {
    trail.beat = beat;
    // Fewer the drier they are.
    if (sample(id, beat, 71) < 0.15 + soaked) {
      const turn = 2 * Math.PI * sample(id, beat, 72);
      const [x, y] = [Math.cos(turn), Math.sin(turn)];
      const out = 1 / Math.max(Math.abs(x), Math.abs(y));
      trail.drops.push({ lng: lng + x * out * wide, lat: lat + y * out * tall, since: time });
    }
  }
  trail.drops = trail.drops.filter(({ since }) => time - since < DRIPS.lasts);
  return trail.drops.map(({ since, ...at }) => {
    const age = (time - since) / DRIPS.lasts;
    const falling = age < DRIPS.falls;
    return { ...at, age, falling, glyph: DRIPS.drops[falling ? 0 : age < 0.4 ? 1 : 2] };
  });
}

/**
 * What people get under in the rain, and what the wind does to all that hangs, for the parts that draw
 * their people one by one: an umbrella or a raincoat each, a sheet of canvas over a stall or a table,
 * and how far a string of lamps swings. A dense crowd has its own (weather.ts `canopyAt`).
 */
import type { ScenePerson } from '@atlas/shared';
import { sample } from '../life/exhaust';
import { person, type Doing } from '../scenes/people';
import { clamp, dimmed, mix, On, scaleOf, type Ink, type Stage } from '../scenes/stage';
import { fill, outOf, type Mark, type Place } from './fiesta/place';
import type { FestiveFrame } from './types';
import { RAINCOATS, raincoatsOf, umbrella, UMBRELLAS, umbrellasOf } from './weather';

type Sky = Pick<FestiveFrame, 'weather' | 'night' | 'wind'>;

/** Whether the `n`th of something has given way to the weather by now: all of them once it is at its full. */
export const yields = (n: number, tag: number, far: number) =>
  far > 0 && sample(n & 0xffff, tag, 41) < far;

/** From where on a character is as broad as two people, and an umbrella only one, m. */
const DOT = 1.6;
/** Drawn by hand where the map's own is too small to be round (weather.ts has the same for a crowd). */
const ROUND = ['/##\\', '\\##/'];
/**
 * One umbrella, `n` for its color, with its middle at a place, m: under a storm's sky they are the brightest
 * of all. `lamp`: the color of a light carried under it, which comes through it by night.
 */
export function brolly(
  stage: Stage,
  n: number,
  x: number,
  y: number,
  night: number,
  on = 0,
  lamp = 0,
) {
  const scale = scaleOf(stage);
  const rule = on | On.lit;
  if (scale < 2) return umbrella(stage, n, x, y, scale, night < 0.3 ? rule : on);
  const own = dimmed(UMBRELLAS[Math.floor(stage.dice(n, 26) * 8)]!, night < 0.3 ? 0 : 0.12);
  const paint = lamp && night > 0.3 ? mix(own, lamp, 0.55) : own;
  const [col, row] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
  stage.whole(x, y, () => {
    if (stage.wide >= DOT) stage.set(col, row, 'O', paint, rule);
    else if (scale > 2) {
      // As a crowd's are at this size (weather.ts), its tip the brightest of it.
      const tip = lamp && night > 0.3 ? mix(lamp, 0xffffff, 0.35) : mix(paint, 0xffffff, 0.3);
      stage.set(col - 1, row, '(', paint, rule);
      stage.set(col, row, '@', tip, rule);
      stage.set(col + 1, row, ')', mix(paint, 0, 0.15), rule);
    } else
      ROUND.forEach((glyphs, down) => {
        const ink = mix(paint, down ? 0 : 0xffffff, down ? 0.24 : 0.16);
        for (let i = 0; i < 4; i++) stage.set(col + i - 1, row + down, glyphs[i]!, ink, rule);
      });
  });
}

/**
 * Somebody out in this weather, the `n`th: under an umbrella, in a raincoat, or as they are. `share`:
 * how many of them have an umbrella. Whether it is one that is seen.
 */
export function goer(
  stage: Stage,
  who: ScenePerson,
  n: number,
  x: number,
  y: number,
  angle: number,
  doing: Doing,
  { weather, night }: Sky,
  share = 0.75,
): boolean {
  if (weather.cover > 0) {
    const dice = stage.dice(n & 0xffff, 131);
    if (dice < umbrellasOf(share, weather)) {
      if (stage.sees(x, y)) brolly(stage, n, x, y, night, doing.on);
      return true;
    }
    if (dice > 1 - raincoatsOf(weather)) {
      const coat = RAINCOATS[n & 3]!;
      person(stage, who, n, x, y, angle, { ...doing, coat });
      return false;
    }
  }
  person(stage, who, n, x, y, angle, doing);
  return false;
}

/** Blue as nearly all of them are, and an orange one now and then. */
export const TARPS: readonly Ink[] = [0x4a86dc, 0x4a86dc, 0xd8854a, 0x4a86dc, 0x5fa088];
/** How long a ripple in it is, m, and how fast they run in a breeze. */
const RIPPLE = 2.6,
  RUNS = 2.2;
/**
 * A sheet of canvas tied over something: ripples go through it with the wind, a storm lifts its edges, and by
 * night whatever lamp is under it shines through its middle.
 */
export function sheet(
  stage: Stage,
  place: Place,
  half: readonly [number, number],
  n: number,
  { weather, night, wind }: Sky,
  { ink = TARPS[n % TARPS.length]!, lamp = 0 }: { ink?: Ink; lamp?: Ink } = {},
) {
  const { wide, tall, time } = stage;
  const { gale } = weather;
  const blows = clamp(0.25 + 0.5 * wind.strength + 0.5 * gale, 0, 1.4);
  const [wx, wy] = wind.dir;
  const runs = time * RUNS * (0.6 + blows) + n * 1.7;
  const own = dimmed(ink, night < 0.3 ? 0 : 0.4);
  // At least a few characters of it, or it would be nothing.
  const [a, b] = [Math.max(half[0], 1.4 * wide), Math.max(half[1], 0.8 * tall)];
  fill(stage, place, [a, b], (u, v, col, row): Mark | undefined => {
    const wave = Math.sin(((col * wide * wx + row * tall * wy) * 2 * Math.PI) / RIPPLE - runs + 0.6 * Math.sin(u + n)); // prettier-ignore
    const rim = Math.min(a - Math.abs(u) - 0.5 * wide, b - Math.abs(v) - 0.5 * tall) < 0;
    // A gust lifts it from one end of its edge to the other.
    if (rim && gale > 0.5 && wave > 0.72) return undefined;
    const lit = lamp && night > 0.3 ? 0.5 * night * clamp(1.15 - Math.hypot(u / a, v / b)) : 0;
    const base = mix(own, rim ? 0 : 0xffffff, rim ? 0.22 : 0.3 * Math.max(0, wave) * blows);
    const glyph = wave > 0.55 ? '=' : wave < -0.75 && blows > 0.8 ? '~' : '#';
    return [glyph, lit ? mix(base, lamp, lit) : base, On.lit];
  });
  if (wide > 0.8) return;
  // What it is tied down with.
  for (const [i, u] of [-1, 1].entries())
    for (const v of [-1, 1]) {
      const [x, y] = outOf(place, u * (a + 0.7), v * (b + 0.7 * tall));
      const [cx, cy] = [Math.floor(x / wide), Math.floor(y / tall)];
      if (stage.isFree(cx, cy)) stage.set(cx, cy, (i ? 1 : -1) * v > 0 ? '\\' : '/', 0x9a968a);
    }
}

/** How far whatever hangs is swung just now, m east and south; `most` in a storm. Nothing of it in the dry. */
export function swung(
  { weather: { cover, gale }, wind }: Sky,
  time: number,
  own: number,
  most: number,
): readonly [number, number] {
  const blows = (gale + 0.2 * cover * (1 - gale)) * Math.min(1.3, wind.strength / 1.5);
  if (!blows) return STILL;
  // It hangs away from the wind, and further in a gust.
  const far = most * blows * (0.4 + 0.6 * Math.sin(time * 2.3 + own * 1.7) + 0.25 * Math.sin(time * 5.1 + own)); // prettier-ignore
  return [wind.dir[0] * far, wind.dir[1] * far];
}
const STILL = [0, 0] as const;

/** What runs off canvas or a row of flags when somebody clicks it: `age` s ago. */
export const SHEDS = 1.8;
export function shed(
  stage: Stage,
  place: Place,
  [a, b]: readonly [number, number],
  age: number,
  [wx, wy]: readonly [number, number],
) {
  if (age < 0 || age > SHEDS) return;
  const share = age / SHEDS;
  const count = Math.min(90, Math.round((8 * (a + b)) / Math.max(stage.wide, 0.7)));
  for (let i = 0; i < count; i++) {
    if (stage.dice(i, 146) < share) continue;
    // Out from somewhere along its edge.
    const at = ((i + stage.dice(i, 147)) / count) * 4;
    const along = 2 * (at % 1) - 1;
    const side = Math.floor(at);
    const out = 1 + (0.4 + 3 * stage.dice(i, 148)) * Math.sqrt(share);
    const [u, v] = side < 2 ? [along * a, (side ? 1 : -1) * (b + out)] : [(side > 2 ? 1 : -1) * (a + out), along * b]; // prettier-ignore
    const [x, y] = outOf(place, u, v);
    stage.mark(x + wx * share * 1.5, y + wy * share * 1.5, share < 0.4 ? 'o' : share < 0.7 ? "'" : '.', mix(0xdcefff, 0x5a7898, share), On.lit); // prettier-ignore
  }
}

/** The clocks of what stands still in a storm, and goes on after it from where it stood. */
export class Halts {
  private readonly of = new Map<string, { time: number; lost: number }>();
  /** What its own clock says at `time`, if it has run at `pace`, 0-1, since it was last asked. */
  time(key: string, time: number, pace: number) {
    const was = this.of.get(key);
    const lost = was ? was.lost + Math.max(0, time - was.time) * (1 - pace) : 0;
    this.of.set(key, { time, lost });
    return time - lost;
  }
  clear() {
    this.of.clear();
  }
}

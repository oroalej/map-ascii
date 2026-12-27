/**
 * Which way whoever moves throws a shadow by night, and how dark it is (drawings/lamp-shadows.ts):
 * away from every light near them, longer the farther off they are from it, and only as dark as that
 * light is among all there are. All of it is in m from the canvas's corner.
 */
import { ramp, smoothstep } from './sky';

export const LAMP_SHADE = {
  /**
   * How high up lights count as, m: lower than they hang, as a true shadow under one would hardly come
   * out from under whoever casts it.
   */
  high: { lamp: 4, low: 2.4 },
  /** At most so long, m, for each m of whoever casts it, and in all. */
  ratio: 2.6,
  longest: 7.5,
  /** So near under the top of a caster, m, a light throws them no farther. */
  over: 0.6,
  /** Each throws at most so many: of the brightest lights there. */
  each: 3,
  /** By how much the last of them has to outshine the next, or it fades: else one would jump to where the other is. */
  ahead: 0.3,
  /** The dark of the one that a full moon throws, where no lamp outshines it. */
  moon: 0.75,
  /** Whoever stands nearer than this to a light that moves with them, m, carries it. */
  own: 1.1,
  /** What is up so high, m, is over the lights: a kite, or a bird. */
  aloft: 2.5,
} as const;

/**
 * The one rule for all shadows by night (`shadeGlsl` says the same): a place in one has lost the light
 * of one lamp and keeps that of all others, so how dark it is goes by the share of its light that is
 * gone.
 */
export const RULE = {
  /** The light there is everywhere: a lamp much fainter than this gives no shadow. */
  around: 0.06,
  /** From what share on a shadow shows, to where it is all there; between two equal lamps it is half as dark. */
  share: [0.06, 0.62],
  /** From how much light on there is one, to where it is all there. */
  from: [0.03, 0.14],
  /** How much of a floodlight's light counts: it is bright, but nobody sees where it comes from. */
  soft: 0.3,
  /** A full moon's are gone from where there is so much lamplight. */
  moon: [0.02, 0.25],
  /**
   * How steeply the light of a lamp falls off, or of anything that shines all round, and that of a beam
   * or a screen: so much steeper that the nearest lamp of a row outshines all the others.
   */
  falls: { round: 2.2, beam: 1 },
} as const;
/** How dark a shadow is where `own` of the light is kept off and `all` of it, with that, would be there. */
export const darkOf = (own: number, all: number): number =>
  smoothstep(...RULE.share, own / (all + RULE.around)) * smoothstep(...RULE.from, own);

/**
 * How far a lamp's light still throws shadows and thins those of others, to the radius of the pool that
 * is seen of it: some light goes on past that. Lanterns hang low and are dimmer.
 */
export const TAIL = { lamp: 2.1, low: 1.6 } as const;

/** A light on the ground. */
export type Light = {
  x: number;
  y: number;
  /** The way it shines, 1 long, or 0 and 0: all round. */
  wayX: number;
  wayY: number;
  /** Half how wide it is, how far it reaches and how high up it is. */
  half: number;
  reach: number;
  high: number;
  /** How high up it really is, m, for the houses that are in its way. */
  up: number;
  bright: number;
  /** A beam widens so much, m a m. */
  widens: number;
  /** It shines to both sides of its way. */
  both: boolean;
  /** Its light is colored, and put on the characters after whoever moves (screens/draw.ts). */
  wash: boolean;
  /** It comes out of a building all round, whose own walls don't stop it. */
  inside: boolean;
  /** Whoever stands right at it carries it. */
  carried: boolean;
  /** It has no place of its own, and nothing has a shadow of it: that of floodlights. */
  soft: boolean;
};

/** How much of a light comes to a place, 0-1 and more, and from where, if any does. */
export type Ray = { light: number; fromX: number; fromY: number; far: number };
const NONE: Ray = { light: 0, fromX: 0, fromY: 0, far: 0 };

/** The same sums as `lightFieldFragment` (shaders/drawings/light-field.ts). */
export function rayTo(light: Light, x: number, y: number, ray: Ray): Ray {
  ray.light = 0;
  const [dx, dy] = [x - light.x, y - light.y];
  const wide = light.reach + light.half;
  if (Math.abs(dx) > wide || Math.abs(dy) > wide) return ray;
  const { wayX, wayY, half, reach } = light;
  const round = !wayX && !wayY;
  let front = dx * wayX + dy * wayY;
  if (light.both) front = Math.abs(front);
  if (!round && front <= 0) return ray;
  // From the nearest part of a wide one.
  const side = dx * wayY - dy * wayX;
  const part = round ? 0 : Math.max(-half, Math.min(half, side));
  ray.fromX = light.x + wayY * part;
  ray.fromY = light.y - wayX * part;
  ray.far = Math.hypot(x - ray.fromX, y - ray.fromY);
  const left = Math.max(0, 1 - ray.far / reach);
  ray.light = light.bright * left ** (round ? RULE.falls.round : RULE.falls.beam);
  if (light.widens) {
    const across = side / (Math.max(half, 0.3) + light.widens * front);
    ray.light *= Math.max(0, 1 - across * across) ** 2;
  } else if (!round) ray.light *= smoothstep(0, 0.6, front / Math.max(ray.far, 0.001));
  return ray;
}

/** How far a shadow falls for each m of whoever casts it, `far` from a light so `high`; `tall`: their top. */
export function fallOf(far: number, high: number, tall: number): number {
  const { ratio, over, longest } = LAMP_SHADE;
  return Math.min(far / Math.max(high - tall, over), ratio, longest / Math.max(tall, 0.1));
}

/**
 * One shadow of somebody: how far it falls east and south to a m of height, how much of it there is, 0-1,
 * and the light it is of, with what comes of that to their feet, or none for the moon's. How dark it is
 * goes by the light of each place that it falls on (`darkOf`).
 */
export type TellShade = (
  east: number,
  south: number,
  there: number,
  of: Light | undefined,
  ray: Ray,
  /** The how manieth of theirs it is, from 0 on. */
  rank: number,
) => void;

const rays: Ray[] = Array.from({ length: LAMP_SHADE.each }, () => ({ ...NONE }));
const lights: (Light | undefined)[] = [];
let spare: Ray = { ...NONE };

/**
 * Tells `each` shadow of somebody at `x`, `y` whose top is so `tall`: those of the brightest lights
 * there, and the moon's as far as they leave it.
 */
export function shadesOf(
  x: number,
  y: number,
  tall: number,
  all: readonly Light[],
  count: number,
  moon: { east: number; south: number; dark: number } | undefined,
  each: TellShade,
) {
  // `next`: the brightest one that has no shadow for all the others.
  let [sum, found, next, rank] = [0, 0, 0, 0];
  for (let i = 0; i < count; i++) {
    const light = all[i]!;
    const ray = rayTo(light, x, y, spare);
    if (ray.light <= 0 || (light.carried && ray.far < LAMP_SHADE.own)) continue;
    sum += ray.light;
    if (light.soft) continue;
    let at = Math.min(found, LAMP_SHADE.each);
    while (at && rays[at - 1]!.light < ray.light) at--;
    if (at === LAMP_SHADE.each) {
      next = Math.max(next, ray.light);
      continue;
    }
    if (found === LAMP_SHADE.each) next = Math.max(next, rays[found - 1]!.light);
    // The last one makes room, and is the next to be filled.
    spare = rays.pop()!;
    rays.splice(at, 0, ray);
    lights.splice(at, 0, light);
    found = Math.min(found + 1, LAMP_SHADE.each);
    lights.length = found;
  }
  for (let i = 0; i < found; i++) {
    const ray = rays[i]!;
    const { light, fromX, fromY, far } = ray;
    const there = next && i === found - 1 ? ramp(1 - next / light, 0, LAMP_SHADE.ahead) : 1;
    // It may fall to where the others shine less than here.
    if (far < 0.05 || there * darkOf(light, light + (sum - light) / 2) < 0.1) continue;
    const of = lights[i]!;
    const falls = fallOf(far, of.high, tall) / far;
    each((x - fromX) * falls, (y - fromY) * falls, there, of, ray, rank++);
  }
  lights.length = 0;
  if (moon && moon.dark > 0.1) each(moon.east, moon.south, moon.dark, undefined, NONE, rank);
}

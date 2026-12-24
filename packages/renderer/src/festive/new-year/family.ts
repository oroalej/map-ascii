/**
 * Families out in front of their houses at New Year, from straight above: half a ring of people round
 * what they have lit, some with a torotot, some with pots, who all jump at midnight; and the table
 * with twelve round fruits for the twelve months to come.
 */
import { noise } from '../../scenes/noise';
import { bust, isGone, person } from '../../scenes/people';
import { clamp, dimmed, ease, leanOf, mix, On, type Ink, type Stage } from '../../scenes/stage';
import { gleam } from './sparks';

/** How long they jump after midnight, s, and how many times a second. */
export const JUMPS = 50;
const HOPS = 1.7;
const HORNS: readonly Ink[] = [0xffd23c, 0xff5a4c, 0x5cd0ff, 0xff7ac8, 0x7ae86a];

/** Which way a cone opens on the screen that is blown toward an angle. */
const coneOf = (angle: number) => {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  if (Math.abs(cos) > Math.abs(sin) * 0.9) return cos > 0 ? '<' : '>';
  return sin > 0 ? '^' : 'v';
};
/** A piece of a ring at an angle from its middle. */
const arcOf = (angle: number) => {
  const cos = Math.cos(angle);
  if (Math.abs(cos) > 0.8) return cos > 0 ? ')' : '(';
  return leanOf(-Math.sin(angle), cos);
};

/** Sound that goes out as a ring, or only `spread` to each side of the way it is blown. */
export function ring(
  stage: Stage,
  x: number,
  y: number,
  radius: number,
  color: Ink,
  angle = 0,
  spread = Math.PI,
) {
  if (radius < stage.wide * 0.9 || !stage.sees(x, y, radius)) return;
  const step = Math.min(0.7, (stage.wide * 1.2) / radius);
  for (let at = -spread; at < spread - 1e-3; at += step)
    stage.mark(x + Math.cos(angle + at) * radius, y + Math.sin(angle + at) * radius, arcOf(angle + at), color, On.lit); // prettier-ignore
}

/** How far the sound of a whole group goes, m, and in how many rings, so many a second. */
const FAR = 6.5,
  RINGS = 3,
  RUNS = 0.85;
/** Rings that go out from a group, one after another. */
export function rings(
  stage: Stage,
  x: number,
  y: number,
  time: number,
  loud: number,
  color = 0xffd23c,
) {
  for (let n = 0; n < RINGS; n++) {
    const out = (time * RUNS + n / RINGS) % 1;
    ring(stage, x, y, 1.6 + out * FAR, dimmed(color, 1 - loud * (1 - 0.7 * out)));
  }
}

/** Someone with a torotot at their mouth, blowing `loud` of it, 0-1: rings one after another. */
export function torotot(
  stage: Stage,
  own: number,
  x: number,
  y: number,
  angle: number,
  loud: number,
) {
  const ink = HORNS[own % HORNS.length]!;
  const { wide, tall } = stage;
  if (wide > 1.3) return;
  const reach = 0.5 + Math.hypot(Math.cos(angle) * wide, Math.sin(angle) * tall);
  stage.mark(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach, coneOf(angle), ink);
  if (loud <= 0) return;
  const rings = wide > 0.8 ? 1 : 2;
  for (let n = 0; n < rings; n++) {
    const out = (stage.time * 1.6 + n / 2 + own * 0.37) % 1;
    ring(
      stage,
      x,
      y,
      reach + 0.7 + out * 2,
      dimmed(mix(ink, 0xffffff, 0.3), 0.55 * out),
      angle,
      0.5,
    );
  }
}

/** Someone who beats a pot with a ladle: it flashes at each blow. */
export function pots(stage: Stage, own: number, x: number, y: number, angle: number) {
  if (stage.wide > 1.3) return;
  const reach = 0.5 + Math.hypot(Math.cos(angle) * stage.wide, Math.sin(angle) * stage.tall);
  const [px, py] = [x + Math.cos(angle) * reach, y + Math.sin(angle) * reach];
  const hit = stage.beat(5, stage.dice(own, 461)) % 2 === 0;
  stage.mark(px, py, hit ? '0' : 'O', hit ? 0xf4f6fa : 0xa8b0bc);
  if (!hit) return;
  stage.mark(px - stage.wide, py, '(', 0xc8d0dc);
  stage.mark(px + stage.wide, py, ')', 0xc8d0dc);
}

export type Mood = {
  /** How many of them blow their horns and beat their pots, 0-1. */
  loud: number;
  /** Whether all of them jump. */
  jumps: boolean;
};
export type Member = { x: number; y: number; angle: number; own: number; child: boolean };

/** Where the `count` of them stand round a place, on the side `away`, `far` m from its middle. */
export function gathered(
  own: number,
  count: number,
  x: number,
  y: number,
  away: number,
  far: number,
  spread: number,
): Member[] {
  return Array.from({ length: count }, (_, i) => {
    const mine = (own * 13 + i * 29) & 0xffff;
    const jitter = noise(mine * 1.7, 5.5, 3);
    const angle = away + ((i + 0.5) / count - 0.5) * 2 * spread + 0.2 * (jitter - 0.5);
    // Children are in front.
    const child = i % 3 === 1;
    const out = far + (child ? -0.5 : 0.35) + 0.5 * jitter;
    return { x: x + Math.cos(angle) * out, y: y + Math.sin(angle) * out, angle: angle + Math.PI, own: mine, child }; // prettier-ignore
  });
}

/** One of them, on their feet or in the air. */
export function member(stage: Stage, { x, y, angle, own, child }: Member, { loud, jumps }: Mood) {
  if (isGone(stage) || !stage.sees(x, y, 4)) return;
  const who = child ? 'child' : 'townsfolk';
  if (jumps && (stage.time * HOPS + stage.dice(own, 471)) % 1 < 0.55) {
    bust(stage, who, own, Math.floor(x / stage.wide), Math.floor(y / stage.tall), '\\/', On.land);
    return;
  }
  // They shift from foot to foot, and turn to each other.
  const turn = angle + 0.7 * (noise(stage.time * 0.25, own * 0.61, 5) - 0.5);
  person(stage, who, own, x, y, turn, { stands: stage.beat(0.6, stage.dice(own, 472)) % 3, on: On.land }); // prettier-ignore
  const has = stage.dice(own, 473);
  if (has < 0.45) {
    const blows = noise(stage.time * 0.45, own * 0.37, 6) < 0.2 + 0.25 * loud;
    torotot(stage, own, x, y, turn, blows ? loud : 0);
  } else if (has < 0.6 && loud > 0.35) pots(stage, own, x, y, turn);
}

const FRUITS: readonly Ink[] = [0xff9a30, 0x7ed04a, 0xffd84a, 0xd05ad0, 0xff5a48, 0xc8e86a];
/** A table of `length` by 1.3 m with twelve round fruits on it, and a lamp over it. */
export function fruitTable(
  stage: Stage,
  own: number,
  x: number,
  y: number,
  angle: number,
  length: number,
) {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const { wide, tall } = stage;
  gleam(stage, x, y, 4.5, 0xffc070, 0.42);
  if (wide > 2.6) return;
  const broad = Math.max(1.3, tall * Math.abs(cos) + wide * Math.abs(sin));
  const reach = Math.hypot(length, broad) / 2;
  let n = own;
  for (let row = Math.floor((y - reach) / tall); row <= (y + reach) / tall; row++)
    for (let col = Math.floor((x - reach) / wide); col <= (x + reach) / wide; col++) {
      const [dx, dy] = [(col + 0.5) * wide - x, (row + 0.5) * tall - y];
      if (Math.abs(dx * cos + dy * sin) > length / 2 || Math.abs(dy * cos - dx * sin) > broad / 2) continue; // prettier-ignore
      const fruit = (col + row * 2 + own) % 3 !== 0;
      stage.set(col, row, fruit ? 'Oo0'[n % 3]! : '=', fruit ? FRUITS[n++ % FRUITS.length]! : 0xe8dcc0, On.land); // prettier-ignore
    }
}

/** How far all have got jumping, 0-1, so many s past midnight. */
export const joyOf = (midnight: number) => ease(-0.4, 0.2, midnight) * (1 - ease(JUMPS - 8, JUMPS, midnight)); // prettier-ignore
export const brighter = (color: Ink, share: number) => mix(color, 0xffffff, clamp(share));

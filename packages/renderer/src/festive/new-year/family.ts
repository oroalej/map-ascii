/**
 * Families out in front of their houses at New Year, from straight above: half a ring of people round
 * what they have lit, some with a torotot, some with pots, who all jump at midnight; and the table
 * with twelve round fruits for the twelve months to come.
 */
import { noise } from '../../scenes/noise';
import { dimmed, ease, leanOf, mix, On, type Ink, type Stage } from '../../scenes/stage';
import { isUp, one } from './people';
import { gleam } from './sparks';
import { brolly, coatOf, isUnder, rimOf, type Weather } from './wet';

/** How long they jump after midnight, s. */
export const JUMPS = 50;
const HORNS: readonly Ink[] = [0xffd23c, 0xff8a6c];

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

/** A cheer of a group whose nearest are `from` m from a place: one ring after another, past all of them. */
export function cheer(
  stage: Stage,
  x: number,
  y: number,
  /** How many there have been, and how far the last has got. */
  turns: number,
  from: number,
  far: number,
  joy: number,
) {
  const { wide, tall } = stage;
  if (wide > 2) return;
  const out = turns % 1;
  const radius = from + (far - from) * out;
  if (!stage.sees(x, y, radius)) return;
  const [least, most] = [Math.max(0, radius - tall) ** 2, (radius + tall) ** 2];
  // Bright round them, and so dim farther out that no place blinks where two of them meet.
  const ink = dimmed(0xffd23c, 1 - joy * Math.max(0.62 * (1 - out * 0.4), 1 - 1.3 * out));
  for (let row = Math.floor((y - radius) / tall); row <= (y + radius) / tall; row++)
    for (let col = Math.floor((x - radius) / wide); col <= (x + radius) / wide; col++) {
      const [dx, dy] = [(col + 0.5) * wide - x, (row + 0.5) * tall - y];
      const square = dx * dx + dy * dy;
      if (square < least || square > most) continue;
      const away = Math.sqrt(square) || 1;
      // Each character has it once as it goes by, and only where nothing else is.
      const thick = (Math.abs(dx) * wide + Math.abs(dy) * tall) / away / 2;
      if (Math.abs(away - radius) < thick && stage.isFree(col, row)) stage.set(col, row, arcOf(Math.atan2(dy, dx)), ink, On.lit); // prettier-ignore
    }
}
/** How many a second. */
export const CHEERS = 0.4;

/** How far the sound of a whole group goes, m, and in how many rings, so many a second. */
const FAR = 6.5,
  RINGS = 2,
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
  // Farther up the sound of it would only be more dots.
  if (loud <= 0 || wide > 0.6) return;
  const out = (stage.time * 1.6 + own * 0.37) % 1;
  ring(stage, x, y, reach + 0.7 + out * 2, dimmed(mix(ink, 0xffffff, 0.3), 0.55 * out), angle, 0.5); // prettier-ignore
}

/** Someone who beats a pot with a ladle: it flashes at each blow. */
export function pots(stage: Stage, own: number, x: number, y: number, angle: number) {
  if (stage.wide > 1.3) return;
  const reach = 0.5 + Math.hypot(Math.cos(angle) * stage.wide, Math.sin(angle) * stage.tall);
  const [px, py] = [x + Math.cos(angle) * reach, y + Math.sin(angle) * reach];
  const hit = stage.beat(2.8, stage.dice(own, 461)) % 2 === 0;
  stage.mark(px, py, hit ? '0' : 'O', hit ? 0xf4f6fa : 0xa8b0bc);
  if (!hit) return;
  stage.mark(px - stage.wide, py, '(', 0xc8d0dc);
  stage.mark(px + stage.wide, py, ')', 0xc8d0dc);
}

/** For how long one who has heard a horn blows their own, s, and how loud, 0-1. */
export const ANSWERS = 6;
export const loudOf = (heard: number) => ease(0, 0.2, heard) * (1 - ease(5, ANSWERS, heard));

/** They come down from the first jump so long after midnight, s. */
export const LANDS = 0.3;
/** So long after they hear a horn they begin to jump, and stop, s. */
const READY = 0.45,
  CALLED = 5.4;
/** For how long all have been jumping, s, or less than 0: into the new year, or as a horn calls them. */
export function jumpsFor(midnight: number, heard: number) {
  if (midnight > 0 && joyOf(midnight) > 0.5) return midnight - LANDS;
  return heard > 0 && heard < CALLED ? heard - READY : -1;
}

export type Mood = {
  /** How many of them blow their horns and beat their pots, 0-1. */
  loud: number;
  /** For how long all of them have been jumping, s, or less than 0. */
  jumps: number;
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

/** One of them, on their feet or in the air; the first has a horn, the second a pot. */
export function member(
  stage: Stage,
  { x, y, angle, own, child }: Member,
  i: number,
  { loud, jumps }: Mood,
  weather: Weather,
) {
  // prettier-ignore
  const up = isUp(jumps, stage.dice(own, 471));
  const under = isUnder(own, weather);
  if (under) brolly(stage, own, x, y, up, weather);
  else one(stage, own, x, y, angle, up, child, coatOf(own, weather));
  // Under an umbrella one can blow or jump.
  if (up || (under && jumps > 0)) return;
  // What they hold is seen beside their umbrella.
  const [hx, hy] = under ? [x + Math.cos(angle) * rimOf(stage), y + Math.sin(angle) * 0.8 * stage.tall] : [x, y]; // prettier-ignore
  if (i === 0 && noise(stage.time * 0.45, own * 0.37, 6) < 0.3 + 0.3 * loud)
    torotot(stage, own, hx, hy, angle, loud); // prettier-ignore
  else if (i === 2 && loud > 0.6) pots(stage, own, hx, hy, angle);
}

const FRUITS: readonly Ink[] = [0xf0a04c, 0xa8bc6c, 0xf0d060, 0xd8705c];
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
  gleam(stage, x, y, 4.5, 0xffc070, 0.42, 2.4);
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

/**
 * How the boats, trains and vehicles of the scenes are drawn and move. They are seen from above, as
 * large as they are, and worked out for every character they cover: a craft says what is so many
 * meters ahead of its middle and to its right, so it can lie any way. From where one is only a few
 * characters long, it is a trail of those (`trail`).
 */
import type { CraftType } from '../life/vehicles';
import { craftStamp, SHOULDERS } from '../drawings/stamps';
import { clamp, dimmed, leanOf, mix, type Ink, type Paints, type Route, type Stage } from './stage';

/** Where something is, and which way it heads. */
export type Pose = { x: number; y: number; angle: number };
/** A character and its color. */
export type Dot = readonly [glyph: string, ink: Ink];
/** How long and how broad something is, m. */
export type Size = readonly [length: number, width: number];

/** From fewer characters than this on, there is no more to a craft than a trail of them. */
const WHOLE = 4;
/** Whether something `length` m long is so small from here. */
export const isFar = ({ wide }: Stage, length: number) => length < WHOLE * wide;

/** The place `u` m ahead of something's middle and `v` m to its right. */
export function placeOn({ x, y, angle }: Pose, u: number, v: number): [number, number] {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return [x + u * cos - v * sin, y + u * sin + v * cos];
}

/** So many ways a craft can lie: a bend in its way doesn't change what it looks like all the time. */
const WAYS = 32;
/** Something `length` m long on its way: it bends along with it, so it never swings at a corner. */
export function poseOn(route: Route, gone: number, length: number): Pose {
  const [back, front] = [route.after(gone - length / 2), route.after(gone + length / 2)];
  const turn = (2 * Math.PI) / WAYS;
  return {
    x: (back.x + front.x) / 2,
    y: (back.y + front.y) / 2,
    angle: Math.round(Math.atan2(front.y - back.y, front.x - back.x) / turn) * turn,
  };
}

/** How far a character reaches along the way something heads, and across it, m. */
function reachOf({ wide, tall }: Stage, angle: number) {
  const [across, down] = [Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle))];
  return [across * wide + down * tall, across * tall + down * wide] as const;
}
/** How long and broad something is drawn: as it is, but never thinner than a character. */
function shown(stage: Stage, angle: number, [length, width]: Size): Size {
  const [along, across] = reachOf(stage, angle);
  return [Math.max(length, along * 0.95), Math.max(width, across * 0.95)];
}
/**
 * The same place moved by less than a character, so that something of this size covers whole ones:
 * it keeps its shape as it goes, and its parts stay together.
 */
export function seated<At extends Pose>(stage: Stage, pose: At, size: Size): At {
  const { wide, tall } = stage;
  const [length, width] = shown(stage, pose.angle, size);
  const [across, down] = [Math.abs(Math.cos(pose.angle)), Math.abs(Math.sin(pose.angle))];
  const seat = (at: number, long: number, each: number) => {
    const count = Math.max(1, Math.round(long / each));
    return (Math.round(at / each - count / 2) + count / 2) * each;
  };
  return {
    ...pose,
    x: seat(pose.x, across * length + down * width, wide),
    y: seat(pose.y, down * length + across * width, tall),
  };
}

/** How far one has gone who slows down over the last `brakes` m and halts at `end`. */
export function haltAt(gone: number, end: number, brakes: number) {
  const past = gone - (end - brakes);
  if (past <= 0) return gone;
  const share = clamp(past / (2 * brakes));
  return end - brakes + brakes * share * (2 - share);
}

type Convoy = { count: number; speed: number; ahead?: number; stops?: boolean };
/** One of several on the same way: how far it is, how fast, 0-1 of its full speed, and which. */
type Rider = { gone: number; pace: number; n: number };
/** One that halts at the end of its route may be this far past it, m. */
const ROUNDING = 1e-3;

/**
 * Where those are who follow each other `gap` m apart, `time` s after they set out, the last one
 * first. They come round again once all have gone by, or halt one behind the other.
 */
export function convoy(
  route: Route,
  { count, speed, ahead = 0, stops }: Convoy,
  gap: number,
  brakes: number,
  time: number,
): Rider[] {
  const lap = route.length + count * gap;
  return Array.from({ length: count }, (_, i) => {
    const n = count - 1 - i;
    const wants = ahead + time * speed - n * gap;
    if (!stops) return { gone: wants < 0 ? wants : wants % lap, pace: 1, n };
    const end = route.length - n * gap;
    const pace = clamp(1 - (wants - end + brakes) / (2 * brakes));
    return { gone: haltAt(wants, end, brakes), pace, n };
  }).filter(({ gone }) => gone >= 0 && gone <= route.length + ROUNDING);
}

/**
 * Fills in something `length` by `width` m: `at` says what is `u` m ahead of its middle and `v` m to
 * its right. The light comes from the upper left unless it is `flat`. With `rim`, lines run along its
 * outline, where there is room for more than that.
 */
export function carve(
  stage: Stage,
  { x, y, angle }: Pose,
  size: Size,
  at: (u: number, v: number) => Dot | undefined,
  { rim = false, flat = false, on = 0 } = {},
) {
  const { wide, tall } = stage;
  const [length, width] = shown(stage, angle, size);
  if (!stage.sees(x, y, Math.hypot(length, width) / 2)) return;
  // What is thinner than a character still has its middle there and its edges.
  const [shrinksU, shrinksV] = [size[0] / length, size[1] / width];
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [across, down] = [Math.abs(cos), Math.abs(sin)];
  const [half, high] = [(across * length + down * width) / 2, (down * length + across * width) / 2];
  const [left, top] = [Math.floor((x - half) / wide), Math.floor((y - high) / tall)];
  const cols = Math.ceil((x + half) / wide) - left + 1,
    rows = Math.ceil((y + high) / tall) - top + 1;
  const dots: (Dot | undefined)[] = [];
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const dx = (left + col + 0.5) * wide - x,
        dy = (top + row + 0.5) * tall - y;
      const [u, v] = [dx * cos + dy * sin, dy * cos - dx * sin];
      const out = Math.abs(u) > length / 2 + SLIP || Math.abs(v) > width / 2 + SLIP;
      dots.push(out ? undefined : at(u * shrinksU, v * shrinksV));
    }
  const has = (col: number, row: number) =>
    col >= 0 && row >= 0 && col < cols && row < rows && dots[row * cols + col] !== undefined;
  const lean = leanOf(cos, sin);
  const lined = rim && size[1] > reachOf(stage, angle)[1] * RIMMED;
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const dot = dots[row * cols + col];
      if (!dot) continue;
      let [glyph, ink] = dot;
      const [l, r, u, d] = [!has(col - 1, row), !has(col + 1, row), !has(col, row - 1), !has(col, row + 1)]; // prettier-ignore
      const light = flat ? 0 : +l + +u - +r - +d;
      ink = light > 0 ? mix(ink, 0xffffff, 0.22) : light < 0 ? dimmed(ink, 0.3) : ink;
      if (lined && (l || r || u || d)) {
        if (l && r) glyph = u ? '^' : d ? 'v' : glyph;
        else if (l !== r && u && d) glyph = l ? '<' : '>';
        else if (l !== r && u !== d) glyph = u === l ? '/' : '\\';
        else if (l !== r) glyph = lean === '-' ? '|' : lean;
        else glyph = '=';
      }
      stage.set(left + col, top + row, glyph, ink, on);
    }
}
/** A character whose middle lies on the very edge is part of it, m. */
const SLIP = 1e-6;
/** So many characters across, something has room for an outline. */
const RIMMED = 2.2;

/** One of the map's own crafts, seen from above as large as it is there; `look` picks one of its plans. */
export function craft(
  stage: Stage,
  type: CraftType,
  { x, y, angle }: Pose,
  paints: Paints,
  { look = 0, stroke = 0, on = 0 } = {},
) {
  const { wide, tall } = stage;
  const stamp = stage.stampOf(`${type}${look}/${stroke}/${angle.toFixed(3)}/${wide}/${tall}`, () =>
    craftStamp(type, look, angle, [wide, tall], false, stroke),
  );
  stage.stamp(stamp, x, y, paints, { on });
}

/**
 * Someone who sits in a craft, from above: a head, and shoulders to both sides of it where a
 * character is no broader than those.
 */
export function crew(
  stage: Stage,
  pose: Pose,
  u: number,
  v: number,
  shirt: Ink,
  head: Ink,
  on = 0,
) {
  const [x, y] = placeOn(pose, u, v);
  const [col, row] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
  if (hasShoulders(stage)) {
    stage.set(col - 1, row, '8', mix(shirt, 0xffffff, 0.12), on);
    stage.set(col + 1, row, '8', mix(shirt, 0, 0.22), on);
  }
  stage.set(col, row, '@', head, on);
}
/** Whether one sees more of those who sit in a craft than their heads. */
export const hasShoulders = (stage: Stage) => stage.wide < SHOULDERS;

/**
 * Something too small for a drawing: characters one behind the other along its way, the first of
 * them `gone` m along that and as many as it is long. `at` says which one the `n`th is, and its
 * color; it can have more of them for what it leaves behind, until there are none.
 */
export function trail(
  stage: Stage,
  route: Route,
  gone: number,
  length: number,
  at: (n: number, count: number, angle: number) => Dot | undefined,
  on = 0,
) {
  const { wide, tall } = stage;
  const first = route.after(gone);
  if (!stage.sees(first.x, first.y, length + wide * 8)) return;
  const count = Math.max(1, Math.round(length / reachOf(stage, first.angle)[0]));
  let last = '';
  // Bends and slants may take more than one step to the next character.
  for (let n = 0, back = 0; ; back += wide / 2) {
    const { x, y, angle } = route.after(gone - back);
    const here = `${Math.floor(x / wide)}/${Math.floor(y / tall)}`;
    if (here === last) continue;
    last = here;
    const dot = at(n++, count, angle);
    if (!dot) return;
    stage.mark(x, y, ...dot, on);
  }
}

/**
 * Something thin that lies the way `angle` goes, `long` m of it, a character at least: `glyphs` from
 * one end of it to the other, a `-` leaning along with it.
 */
export function strip(
  stage: Stage,
  [x, y]: readonly [number, number],
  angle: number,
  long: number,
  glyphs: string,
  ink: Ink,
  on = 0,
) {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const count = Math.max(1, Math.round(long / Math.hypot(cos * stage.wide, sin * stage.tall)));
  for (let i = 0; i < count; i++) {
    const share = (i + 0.5) / count;
    const glyph = glyphs[Math.floor(share * glyphs.length)]!;
    stage.mark(x + cos * (share - 0.5) * long, y + sin * (share - 0.5) * long, glyph === '-' ? leanOf(cos, sin) : glyph, ink, on); // prettier-ignore
  }
}

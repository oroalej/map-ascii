/**
 * How the boats, trains and vehicles of the scenes are drawn and move. They are seen from above and
 * worked out for every character they cover: a craft says what is so many meters ahead of its middle
 * and to its right, so it can lie any way, and be any size. They are larger than life where they
 * would be a dot.
 */
import { clamp, dimmed, leanOf, mix, type Ink, type Route, type Stage } from './stage';

/** Where something is, which way it heads, and how many times as large as life it is drawn. */
export type Pose = { x: number; y: number; angle: number; size: number };
/** A character and its color. */
export type Dot = readonly [glyph: string, ink: Ink];

/** How large to draw what is `length` m long, so it takes at least `least` characters. */
export const sizeOf = (stage: Stage, length: number, least: number) =>
  Math.max(1, (least * stage.wide) / length);

/** The place `u` m ahead of something's middle and `v` m to its right. */
export function placeOn({ x, y, angle, size }: Pose, u: number, v: number): [number, number] {
  const [cos, sin] = [Math.cos(angle) * size, Math.sin(angle) * size];
  return [x + u * cos - v * sin, y + u * sin + v * cos];
}

/** Something `length` m long on its way: it bends along with it, so it never swings at a corner. */
export function poseOn(route: Route, gone: number, length: number, size: number): Pose {
  const half = (length * size) / 2;
  const [back, front] = [route.after(gone - half), route.after(gone + half)];
  return {
    x: (back.x + front.x) / 2,
    y: (back.y + front.y) / 2,
    angle: Math.atan2(front.y - back.y, front.x - back.x),
    size,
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
 * outline.
 */
export function carve(
  stage: Stage,
  pose: Pose,
  [length, width]: readonly [number, number],
  at: (u: number, v: number) => Dot | undefined,
  { rim = false, flat = false, on = 0 } = {},
) {
  const { x, y, angle, size } = pose;
  const { wide, tall } = stage;
  const reach = (Math.hypot(length, width) / 2) * size;
  if (!stage.sees(x, y, reach)) return;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [across, down] = [Math.abs(cos), Math.abs(sin)];
  const [half, high] = [
    ((across * length + down * width) * size) / 2,
    ((down * length + across * width) * size) / 2,
  ];
  const [left, top] = [Math.floor((x - half) / wide), Math.floor((y - high) / tall)];
  const cols = Math.ceil((x + half) / wide) - left + 1,
    rows = Math.ceil((y + high) / tall) - top + 1;
  const dots: (Dot | undefined)[] = [];
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const dx = ((left + col + 0.5) * wide - x) / size,
        dy = ((top + row + 0.5) * tall - y) / size;
      const [u, v] = [dx * cos + dy * sin, dy * cos - dx * sin];
      dots.push(Math.abs(u) > length / 2 || Math.abs(v) > width / 2 ? undefined : at(u, v));
    }
  const has = (col: number, row: number) =>
    col >= 0 && row >= 0 && col < cols && row < rows && dots[row * cols + col] !== undefined;
  const lean = leanOf(cos, sin);
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const dot = dots[row * cols + col];
      if (!dot) continue;
      let [glyph, ink] = dot;
      const [l, r, u, d] = [!has(col - 1, row), !has(col + 1, row), !has(col, row - 1), !has(col, row + 1)]; // prettier-ignore
      const light = flat ? 0 : +l + +u - +r - +d;
      ink = light > 0 ? mix(ink, 0xffffff, 0.22) : light < 0 ? dimmed(ink, 0.3) : ink;
      if (rim && (l || r || u || d)) {
        if (l && r) glyph = u ? '^' : d ? 'v' : glyph;
        else if (l !== r && u && d) glyph = l ? '<' : '>';
        else if (l !== r && u !== d) glyph = u === l ? '/' : '\\';
        else if (l !== r) glyph = lean === '-' ? '|' : lean;
        else glyph = '=';
      }
      stage.set(left + col, top + row, glyph, ink, on);
    }
}

/** Someone from above: a head between two shoulders. */
export function crew(stage: Stage, pose: Pose, u: number, v: number, shirt: Ink, head: Ink) {
  const [x, y] = placeOn(pose, u, v);
  const [col, row] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
  stage.set(col - 1, row, '(', shirt);
  stage.set(col + 1, row, ')', shirt);
  stage.set(col, row, '@', head);
}

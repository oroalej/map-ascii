/** A thing's own ground on the stage: meters to its right and down from its middle, however it is turned. */
import type { Ink, Stage } from '../../scenes/stage';
import type { LngLat } from '../types';

export type Place = { x: number; y: number; cos: number; sin: number };
/** A character, its color, and where it shows (scenes/stage.ts `On`). */
export type Mark = readonly [glyph: string, ink: Ink, on?: number];

/** Where something is that stands turned so many degrees counterclockwise from east. */
export function placed(stage: Stage, [lng, lat]: LngLat, degrees = 0): Place {
  const [x, y] = stage.spot([lng, lat]);
  const turn = (-degrees * Math.PI) / 180;
  return { x, y, cos: Math.cos(turn), sin: Math.sin(turn) };
}
/** Of `u` m to its right and `v` m down: where that is on the stage. */
export const outOf = ({ x, y, cos, sin }: Place, u: number, v: number): [number, number] => [
  x + u * cos - v * sin,
  y + u * sin + v * cos,
];

export function put(stage: Stage, place: Place, u: number, v: number, [glyph, ink, on]: Mark) {
  stage.mark(...outOf(place, u, v), glyph, ink, on);
}
/** Every character of it whose middle is no farther from its own than so much: what `of` says there. */
export function fill(
  stage: Stage,
  place: Place,
  [half, tall]: readonly [number, number],
  of: (u: number, v: number, col: number, row: number) => Mark | undefined,
) {
  const { x, y, cos, sin } = place;
  const across = Math.abs(half * cos) + Math.abs(tall * sin),
    down = Math.abs(half * sin) + Math.abs(tall * cos);
  if (x + across < 0 || y + down < 0 || x - across > stage.width || y - down > stage.height) return;
  const from = Math.max(0, Math.floor((x - across) / stage.wide)),
    to = Math.min(stage.cols - 1, Math.ceil((x + across) / stage.wide));
  const top = Math.max(0, Math.floor((y - down) / stage.tall)),
    bottom = Math.min(stage.rows - 1, Math.ceil((y + down) / stage.tall));
  for (let row = top; row <= bottom; row++) {
    const dy = (row + 0.5) * stage.tall - y;
    for (let col = from; col <= to; col++) {
      const dx = (col + 0.5) * stage.wide - x;
      const u = dx * cos + dy * sin,
        v = dy * cos - dx * sin;
      if (u > half || u < -half || v > tall || v < -tall) continue;
      const mark = of(u, v, col, row);
      if (mark) stage.set(col, row, mark[0], mark[1], mark[2]);
    }
  }
}
/** Something round of so many m: one character at least, wherever it is. */
export function disc(stage: Stage, place: Place, u: number, v: number, radius: number, mark: Mark) {
  const [x, y] = outOf(place, u, v);
  fill(stage, { x, y, cos: 1, sin: 0 }, [radius, radius], (a, b) =>
    a * a + b * b <= radius * radius ? mark : undefined,
  );
  stage.mark(x, y, ...mark);
}
/** A line between two of its places. */
export const lineOf = (
  stage: Stage,
  place: Place,
  from: readonly [number, number],
  to: readonly [number, number],
  ink: Ink,
  options?: { glyph?: string; on?: number },
) => stage.line(outOf(place, ...from), outOf(place, ...to), ink, options);

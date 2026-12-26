/**
 * How a school lines up: each class in two files, side by side with the next, all of them facing the
 * flag, with their teacher ahead of them. How many there are is as many as the yard has room for in
 * characters; who they are is illustrative. Each comes from a door on their own and goes to their place
 * from behind, so those in front are there first; after it, class after class goes in, the last row first.
 */
import type { SchoolYard } from '@atlas/shared';
import { isMark } from '../../scenes/people';
import { clamp, type Stage } from '../../scenes/stage';
import { sample } from '../../life/random';
import { poleAt, spanOf, wayOf, type Meters } from '../../yards';
import type { Course } from './hours';

/** How far apart they stand in a file, the files, and how much farther two classes are, m. */
const APART = { file: 1.1, side: 1.15, class: 2 } as const;
/** From the pole to the teachers, m, and how many rows and classes there are at most. */
const FRONT = 3.6;
const MOST = { rows: 11, classes: 9 } as const;

/** One of them: where they stand, m from the yard's middle, and the place behind their file. */
export type Pupil = {
  own: number;
  /** Which class, and how far back; the teacher is before row 0. */
  of: number;
  row: number;
  at: Meters;
  behind: Meters;
};
export type Rows = {
  pupils: readonly Pupil[];
  classes: number;
  rows: number;
  /** From one row to the next, m. */
  pitch: number;
};

/** So many whole characters as `meters` takes, and at least `least`, m. */
const whole = (meters: number, each: number, least: number) =>
  Math.max(least, Math.round(meters / each)) * each;

/** Where all of them stand, at the scale of a stage. */
export function rowsOf({ wide, tall, stand }: Pick<Stage, 'wide' | 'tall' | 'stand'>, yard: SchoolYard): Rows { // prettier-ignore
  const [deep, broad] = spanOf(yard);
  const [fx, fy] = wayOf(yard);
  const across = isMark({ wide } as Stage) ? 2 : 4;
  // A file goes along the way they face: over the screen or down it.
  const [along, abreast] = fx ? [wide, tall] : [tall, wide];
  // Whoever stands up hides who is right behind them.
  const down = stand ? 2 : 1;
  const pitch = whole(APART.file, along, fx ? across : down);
  const side = whole(APART.side, abreast, fx ? down : across);
  const gap = whole(APART.class, abreast, fx ? 1 : 2);
  const front = deep / 2 - 1 - FRONT;
  const rows = clamp(Math.floor((front - pitch + deep / 2) / pitch) + 1, 2, MOST.rows);
  const classes = clamp(Math.floor((broad + gap) / (2 * side + gap)), 1, MOST.classes);
  const out: Pupil[] = [];
  /** So far ahead of the middle and so far to the right of who looks that way. */
  const place = (ahead: number, right: number): Meters => [fx * ahead - fy * right, fy * ahead + fx * right]; // prettier-ignore
  const seed = Math.round(yard.at[0] * 1e5) & 0xffff;
  // Whole characters from the outermost file on, or two of them would now and then share a line.
  const start = Math.round((((classes - 1) * (2 * side + gap) + side) * -0.5) / abreast) * abreast;
  for (let of = 0; of < classes; of++) {
    const first = start + of * (2 * side + gap);
    for (let row = -1; row < rows; row++)
      for (let file = 0; file < (row < 0 ? 1 : 2); file++) {
        const right = first + file * side;
        const ahead = front - (row + 1) * pitch;
        out.push({
          own: (seed + of * 64 + (row + 1) * 2 + file) & 0xffff,
          ...{ of, row, at: place(ahead, right) },
          behind: place(front - (rows + 1) * pitch - 1.5, right),
        });
      }
  }
  return { pupils: out, classes, rows, pitch };
}

export type Spot = {
  x: number;
  y: number;
  /** The way they go while they walk. */
  angle: number;
  walks: boolean;
};
const spot: Spot = { x: 0, y: 0, angle: 0, walks: false };

/** `gone` m on the way from a door to behind a file, and up it. */
function along(from: Meters, over: Meters, to: Meters, gone: number): Spot {
  const first = Math.hypot(over[0] - from[0], over[1] - from[1]);
  const [a, b, on] = gone < first ? [from, over, gone] : [over, to, gone - first];
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const share = clamp(on / (Math.hypot(dx, dy) || 1));
  spot.x = a[0] + dx * share;
  spot.y = a[1] + dy * share;
  spot.angle = Math.atan2(dy, dx);
  spot.walks = true;
  return spot;
}
const wayLong = (from: Meters, over: Meters, to: Meters) =>
  Math.hypot(over[0] - from[0], over[1] - from[1]) + Math.hypot(to[0] - over[0], to[1] - over[1]);

/** Where one of them is `at` s into it, m from the yard's middle; the same object each time, or none while they are inside. */
export function whereIs(
  yard: SchoolYard,
  { rows, classes, pitch }: Rows,
  pupil: Pupil,
  course: Course,
  at: number,
): Spot | undefined {
  const { doors } = yard;
  const { own, of, row } = pupil;
  if (at < course.streams) {
    const door = doors[Math.floor(sample(own, 1, 691) * doors.length)] ?? pupil.behind;
    const long = wayLong(door, pupil.behind, pupil.at);
    // Teachers are there first, and then the front rows.
    const due = course.hushes * (0.26 + 0.64 * ((row + 1) / rows) + 0.08 * sample(own, 2, 691));
    const pace = Math.max(course.pace * (0.9 + 0.3 * sample(own, 3, 691)), long / (0.9 * due));
    const left = (due - at) * pace;
    if (left > long) return undefined;
    if (left > 0) return along(door, pupil.behind, pupil.at, long - left);
    [spot.x, spot.y] = pupil.at;
    spot.walks = false;
    return spot;
  }
  const lasts = course.over - course.streams;
  const door = doors[of % (doors.length || 1)] ?? pupil.behind;
  const long = wayLong(door, pupil.behind, pupil.at);
  const pace = Math.max(course.pace, (long + rows * pitch) / (0.42 * lasts));
  // Whoever is behind has to go first; their teacher is the last.
  const from = course.streams + (of / classes) * 0.55 * lasts + ((rows - 1 - row) * pitch) / pace;
  const gone = (at - from) * pace;
  if (gone >= long) return undefined;
  if (gone > 0) return along(pupil.at, pupil.behind, door, gone);
  [spot.x, spot.y] = pupil.at;
  spot.walks = false;
  return spot;
}

/** How far whoever leads the ceremony, and the two who raise the flag, are from the pole, m ahead and aside. */
export function atPole(yard: SchoolYard): { leader: Meters; hands: readonly [Meters, Meters] } {
  const [px, py] = poleAt(yard);
  const [fx, fy] = wayOf(yard);
  const place = (ahead: number, right: number): Meters => [px + fx * ahead - fy * right, py + fy * ahead + fx * right]; // prettier-ignore
  return { leader: place(-1.7, 3.4), hands: [place(-0.2, -1.5), place(-0.2, 1.5)] };
}

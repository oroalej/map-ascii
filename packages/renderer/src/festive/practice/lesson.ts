/**
 * Lessons in physical education on a school's field: one class exercises in rows after its teacher
 * and then runs a lap together, another plays patintero, the game of a tagger on every line whom one
 * has to get past. Worked out from the time alone.
 */
import { lapOf, laneOut, onTrack, type Frame, type Oval } from '../../gatherings/oval';
import { sample } from '../../life/random';
import { isMark } from '../../scenes/people';
import type { Uniform } from '../../scenes/ranks';
import { clamp, On, type Ink, type Stage } from '../../scenes/stage';
import { drawOne } from '../meet/field';
import { PUPIL_HAIR, pupil, type Arms } from '../pupils';

/** How long they exercise, and how long each exercise is, s; how fast they run, and jog over to the track and back, m/s. */
const LESSON = { drills: 48, each: 8, pace: 2.7, over: 2.2 } as const;
/** How many stand side by side, and one behind the other; how far apart, m; on the track, two and two so far behind the last. */
const BLOCK = { files: 6, rows: 4, apart: 2.4, behind: 1.9 } as const;
/** Shirts of a class for sports, and its shorts. */
const SPORTS: readonly (readonly [Ink, Ink])[] = [
  [0xffe066, 0x5f86d0],
  [0x86d8ff, 0xd8dce6],
];
const TEACHER: Uniform = [0xff7a5a, 0x5a6076, 0x5a4a44];
/** What they do with their arms by turns, two beats each, and how many beats a second that has. */
const DRILLS: readonly (readonly [Arms, Arms, beats: number])[] = [
  ['\\/', '##', 2.4],
  ['/#', '#\\', 1.4],
  ['()', '\\/', 1.2],
  ['\\#', '#/', 1.8],
];

/** What a class runs at an oval: once round, m, from where on it, m, and how long the way there from their rows is, s. */
export type Lap = { out: number; long: number; from: number; goes: number };
/** The lap that begins at the straight beside their rows, which are so far along the oval from its middle, m. */
export function lapFrom(oval: Oval, rows: number): Lap {
  const out = laneOut(oval, 1);
  // Down the straight at positive x (`onTrack`).
  const from = Math.PI * out + oval.half - clamp(rows, -oval.half, oval.half);
  const { x, y } = onTrack(oval, out, from);
  return { out, long: lapOf(oval, out), from, goes: Math.hypot(x, y - rows) / LESSON.over };
}

export type Lesson = {
  /** Which it is of all, and how far on, s. */
  n: number;
  at: number;
  /** Where they are between their rows, 0, and the track, 1. */
  out: number;
  /** How far they have run, m, and whether they do. */
  gone: number;
  runs: boolean;
  /** Which exercise, and since when, s; none while they run or go there. */
  drill?: { n: number; age: number };
};
/** The lesson at a time. */
export function lessonAt({ long, goes }: Lap, time: number): Lesson {
  const { drills, each, pace } = LESSON;
  const run = long / pace;
  const all = drills + goes + run + goes;
  const n = Math.floor(time / all);
  const at = time - n * all;
  const ran = clamp((at - drills - goes) / run);
  const [there, back] = [clamp((at - drills) / goes), clamp((at - all + goes) / goes)];
  return {
    ...{ n, at, out: there - back, gone: ran * long, runs: ran > 0 && ran < 1 },
    ...(at < drills && { drill: { n: Math.floor(at / each), age: at % each } }),
  };
}

/** Where the `pair`th two of them are, m of the oval, while the class is not in its rows, and which way the track runs there. */
export function pairAt(oval: Oval, lap: Lap, { gone }: Lesson, pair: number) {
  return onTrack(oval, lap.out, lap.from + gone - pair * BLOCK.behind);
}
/** Whether some of the class are near a place, m of the oval; its rows are so far along that. */
export function isClassAt(
  oval: Oval,
  lap: Lap,
  lesson: Lesson,
  rows: number,
  x: number,
  y: number,
  near: number,
): boolean {
  // prettier-ignore
  if (!lesson.out) return Math.hypot(x, y - rows) < near + BLOCK.apart * (BLOCK.files / 2);
  for (let pair = 0; pair < (BLOCK.files * BLOCK.rows) / 2; pair++) {
    const at = pairAt(oval, lap, lesson, pair);
    if (Math.hypot(at.x * lesson.out - x, rows + (at.y - rows) * lesson.out - y) < near) return true; // prettier-ignore
  }
  return false;
}
/** How long after the exercises it is, s; before that, less than nothing. */
export const sinceDrills = ({ at }: Lesson) => at - LESSON.drills;

/** Where a class has its rows, m on the stage; `jumps`: somebody has clicked on them. */
export function drawLesson(
  stage: Stage,
  local: Frame,
  oval: Oval,
  lap: Lap,
  [mx, my]: readonly [number, number],
  { time, jumps, stays }: { time: number; jumps: boolean; stays: number },
): boolean {
  const { wide, tall } = stage;
  const small = oval.radius < 30;
  const [files, rows] = small ? [5, 3] : [BLOCK.files, BLOCK.rows];
  // Rows of whole characters, or they would look uneven; with room for raised arms.
  const across = Math.max(isMark(stage) ? 2 : 5, Math.round(BLOCK.apart / wide)) * wide;
  const down = Math.max(stage.stand ? 3 : 2, Math.round(BLOCK.apart / tall)) * tall;
  const lesson = lessonAt(lap, time);
  const [shirt, shorts] = SPORTS[0]!;
  const drill = lesson.drill && DRILLS[(lesson.drill.n + lesson.n) % DRILLS.length]!;
  const beat = drill ? Math.floor(time * drill[2]) & 1 : 0;
  let seen = false;
  for (let row = 0; row < rows; row++)
    for (let file = 0; file < files; file++) {
      const own = row * files + file;
      // Some sit out in the rain, or are ill.
      if (sample(own, 1, 761) < 0.06 + stays) continue;
      const x = mx + (file - (files - 1) / 2) * across;
      const y = my + (row - (rows - 1) / 2) * down;
      const wears: Uniform = [shirt, shorts, PUPIL_HAIR[own % 3]!];
      if (!lesson.out) {
        const late = sample(own, 2, 761) < 0.12 ? 1 : 0;
        const arms: Arms = jumps ? (stage.beat(4, sample(own, 3, 761)) & 1 ? '\\/' : '##') : drill ? (drill[beat ^ late] as Arms) : '##'; // prettier-ignore
        if (!stage.sees(x, y, 3)) continue;
        seen = true;
        pupil(stage, wears, x, y, -Math.PI / 2, arms, { small: false, grass: true });
        continue;
      }
      const pair = own >> 1;
      const at = pairAt(oval, lap, lesson, pair);
      const aside = own & 1 ? 0.7 : -0.7;
      const [tx, ty] = local.out(at.x - Math.sin(at.angle) * aside, at.y + Math.cos(at.angle) * aside); // prettier-ignore
      const [px, py] = [x + (tx - x) * lesson.out, y + (ty - y) * lesson.out];
      if (!stage.sees(px, py, 3)) continue;
      seen = true;
      const heads = lesson.at < LESSON.drills + lap.goes ? Math.atan2(ty - y, tx - x) : Math.atan2(y - ty, x - tx); // prettier-ignore
      const angle = lesson.runs ? at.angle + local.turn : heads;
      drawOne(stage, wears, px, py, angle, {
        step: (Math.floor(time * 3) + own) & 3,
        up: jumps && !!(stage.beat(4, sample(own, 3, 761)) & 1),
        grass: !lesson.runs,
      });
    }
  // The teacher stands before them, and counts with an arm up.
  const [tx, ty] = [mx, my - ((rows - 1) / 2) * down - Math.max(2 * tall, 3)];
  if (stage.sees(tx, ty, 3))
    drawOne(stage, TEACHER, tx, ty, Math.PI / 2, { up: !!drill && !beat, grass: true });
  return seen;
}

/** A court of patintero: how wide, and how far apart its lines are, m; so many of them. */
const COURT = { wide: 7, each: 4.5, lines: 4 } as const;
const CHALK: Ink = 0xe6dcc4;
/** Where on their line a tagger is, -1 to 1, by its number: they rush after whoever tries to get through. */
const tagger = (line: number, time: number) =>
  0.85 * Math.sin(time * (1.5 + 0.23 * line) + line * 2.1);
/** Where a runner is, -1 to 1 across the court and in lines along it: they dodge behind one, and dash. */
export function runnerAt(n: number, time: number) {
  const steps = COURT.lines;
  const pace = 2.6 + 1.3 * sample(n, 1, 767);
  const t = time / pace + 9 * sample(n, 2, 767);
  const [step, part] = [Math.floor(t), t - Math.floor(t)];
  // There, and back again.
  const place = (k: number) => {
    const at = ((k % (2 * steps)) + 2 * steps) % (2 * steps);
    return (at > steps ? 2 * steps - at : at) - 0.5;
  };
  const dash = clamp((part - 0.72) / 0.28);
  const [from, to] = [place(step), place(step + 1)];
  const along = from + (to - from) * dash;
  // On whichever side the tagger of the next line is not, and until they are there on their way from the last.
  const clear = (a: number, b: number) => -0.8 * tagger(Math.max(a, b) - 0.5, time);
  const over = clamp(part / 0.6);
  const [was, is] = [clear(place(step - 1), from), clear(from, to)];
  const x = was + (is - was) * over * over * (3 - 2 * over);
  return { x, along, runs: dash > 0, back: to < from };
}
/** The court, with a team on its lines and one that runs. */
export function drawPatintero(
  stage: Stage,
  [mx, my]: readonly [number, number],
  { time, jumps }: { time: number; jumps: boolean },
): boolean {
  if (!stage.sees(mx, my, 16)) return false;
  const { wide, tall } = stage;
  // Its lines run as characters do, on whole ones.
  const half = Math.max(3, Math.round(COURT.wide / 2 / wide)) * wide;
  const each = Math.max(2, Math.round(COURT.each / tall)) * tall;
  const top = my - ((COURT.lines - 1) / 2) * each;
  if (wide < 1.7) {
    const bottom = top + (COURT.lines - 1) * each;
    for (const x of [mx - half, mx, mx + half]) stage.line([x, top], [x, bottom], CHALK, { glyph: '|', on: On.land }); // prettier-ignore
    for (let line = 0; line < COURT.lines; line++) stage.line([mx - half, top + line * each], [mx + half, top + line * each], CHALK, { glyph: '-', on: On.land }); // prettier-ignore
  }
  const step = stage.beat(5);
  const [[yellow, blue], [sky, white]] = SPORTS as [readonly [Ink, Ink], readonly [Ink, Ink]];
  for (let line = 0; line < COURT.lines; line++) {
    const x = mx + half * tagger(line, time);
    const turns = tagger(line, time + 0.1) > tagger(line, time);
    drawOne(stage, [sky, white, PUPIL_HAIR[line % 3]!], x, top + line * each, turns ? 0 : Math.PI, { step: (step + line) & 3, up: true, grass: true }); // prettier-ignore
  }
  for (let n = 0; n < 5; n++) {
    const { x, along, runs, back } = runnerAt(n, time);
    const y = top + along * each;
    const hops = jumps && stage.beat(4, sample(n, 3, 767)) & 1;
    drawOne(stage, [yellow, blue, PUPIL_HAIR[n % 3]!], mx + half * x + (n - 2) * 0.35, y, back ? -Math.PI / 2 : Math.PI / 2, { step: runs ? (step + n) & 3 : (step >> 1) & 3, up: !!hops, grass: true }); // prettier-ignore
  }
  return true;
}

/** A golf course (`Grounds.courses`) in the ground's own meters, and how it is mown, as it is drawn. */
import type { GolfCourse } from '@atlas/shared';
import type { Drawing } from '../drawings/frame';
import type { Ground, Spot } from '../fields/land';
import { GOLF_LOOK, golfFragment, golfVertex } from '../shaders/grounds/golf';
import { drawSheets, type Laid } from './drawing';
import { around, Sheet, type OvalAt } from './sheet';

/** How much ground a texel is, m. */
const GRAIN = 1.25;
/** From where on a hole its fairway is mown, m from the tee: a short one has none, only its green. */
const MOWN = { from: 45, short: 3 } as const;
/** Half as long and as wide as a tee is, m. */
const TEE = [4.5, 3] as const;

export type Hole = {
  par: number;
  line: readonly Spot[];
  green: OvalAt;
};
export type Course = {
  id: string;
  outline: readonly Spot[];
  holes: readonly Hole[];
  wide: number;
  bunkers: readonly OvalAt[];
  range?: { ring: readonly Spot[]; mats: readonly [Spot, Spot] } | undefined;
};

export function courseOf({ id, outline, holes, wide, bunkers, range }: GolfCourse, ground: Ground): Course {
  const all = (places: readonly Spot[]) => places.map((at) => ground.meters(at));
  const oval = ([lng, lat, ...rest]: GolfCourse['bunkers'][number]): OvalAt => [...ground.meters([lng, lat]), ...rest]; // prettier-ignore
  return {
    id,
    wide,
    outline: all(outline),
    holes: holes.map(({ par, line, green }) => ({ par, line: all(line), green: oval(green) })),
    bunkers: bunkers.map(oval),
    range: range && { ring: all(range.ring), mats: [ground.meters(range.mats[0]), ground.meters(range.mats[1])] },
  };
} // prettier-ignore

/** A line from so many m past its start on. */
export function lineFrom(line: readonly Spot[], from: number): Spot[] {
  let left = from;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (long > left) {
      const t = left / long;
      return [[a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], ...line.slice(i)];
    }
    left -= long;
  }
  return line.slice(-1);
}

function sheetOf(course: Course): Sheet {
  const { outline, holes, wide, bunkers, range } = course;
  const sheet = new Sheet(around(outline, 4), GRAIN);
  for (const { par, line, green } of holes) {
    if (par > MOWN.short) sheet.line(0, lineFrom(line, MOWN.from), wide / 2);
    sheet.oval(1, green);
    const [[x, y], [u, v]] = line as [Spot, Spot];
    sheet.oval(3, [x, y, ...TEE, Math.atan2(v - y, u - x)]);
  }
  for (const bunker of bunkers) sheet.oval(2, bunker);
  if (range) sheet.ring(3, range.ring);
  return sheet;
}

const MOWING: Laid = {
  name: 'ink-golf',
  vertex: golfVertex,
  fragment: golfFragment,
  far: 8,
};

export class Mowing {
  private sheets: { sheet: Sheet; uniforms: NonNullable<Laid['uniforms']> }[] | undefined;
  constructor(
    private readonly courses: readonly Course[],
    private readonly ground: Ground,
  ) {}

  draw: Drawing = (...given) => {
    if (!this.courses.length) return;
    this.sheets ??= this.courses.map((course) => {
      const [x0, y0, x1, y1] = course.range ? around(course.range.ring) : [0, 0, 0, 0];
      return {
        sheet: sheetOf(course),
        uniforms: {
          u_wide: course.wide,
          u_range: [(x0 + x1) / 2, (y0 + y1) / 2, Math.hypot(x1 - x0, y1 - y0) / 2],
          u_mats: course.range?.mats.flat() ?? [0, 0, 1, 0],
        },
      };
    });
    drawSheets(MOWING, this.ground, this.sheets, ...given);
  };
}

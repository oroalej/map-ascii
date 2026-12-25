/**
 * What a fire is put together in before it is drawn: one character to a place, so that flames, smoke
 * and water never lie over each other in one box. Places are characters from the middle of the house.
 */
import { between } from '../touch/ink';
import type { Meters } from '../life/sky';
import type { Pen } from '../touch/touches';

/** So much of the way from one color to another, 0xRRGGBB. */
export const mixed = (from: number, to: number, share: number) =>
  [16, 8, 0].reduce(
    (all, by) => all * 256 + Math.round(between([(from >> by) & 255, (to >> by) & 255], share)),
    0,
  );

/** Which of two goes over the other. `pall`: the smoke over the far side of the house, flames and all. */
export const Over = { ash: 0, ember: 1, smoke: 2, flame: 3, pall: 4, steam: 5, water: 6, spark: 7 } as const; // prettier-ignore

export type Mark = {
  col: number;
  row: number;
  glyph: string;
  color: number;
  glows: boolean;
  /** One of `Over`, and up to 1 more of what lies over others of its kind. */
  over: number;
};

export class Cells {
  private marks = new Map<number, Mark>();
  /** How many characters its middle is from that of what it is `beside`. */
  private off: readonly [cols: number, rows: number] = [0, 0];
  /** `sees`: whether a place is on the screen, with a little to spare. */
  constructor(
    readonly wide: number,
    readonly tall: number,
    readonly sees: (col: number, row: number) => boolean = () => true,
  ) {}

  /** Puts a character there, `glows` if it shines by itself in the dark, unless something lies over it. */
  set(here: number, there: number, glyph: string, color: number, over: number, glows = false) {
    if (!this.sees(here, there)) return;
    const [col, row] = [here + this.off[0], there + this.off[1]];
    const key = (row + 4096) * 8192 + col + 4096;
    if ((this.marks.get(key)?.over ?? -1) > over) return;
    this.marks.set(key, { col, row, glyph, color, glows, over });
  }
  at(col: number, row: number): Readonly<Mark> | undefined {
    const [cols, rows] = this.off;
    return this.marks.get((row + rows + 4096) * 8192 + col + cols + 4096);
  }
  /**
   * The same characters for one of the houses, counted from its middle, so many m east and south, and
   * covering less ground each where it is seen so many times larger.
   */
  beside([east, south]: Meters, larger = 1): Cells {
    const off = [Math.round(east / this.wide), Math.round(south / this.tall)] as const;
    const sees = (col: number, row: number) => this.sees(col + off[0], row + off[1]);
    const [wide, tall] = [this.wide / larger, this.tall / larger];
    return Object.assign(new Cells(wide, tall, sees), { marks: this.marks, off });
  }
  get size() {
    return this.marks.size;
  }
  /** `calm` keeps it from flashing, at Life's `time`, s, together with what was drawn `under` it. */
  draw({ mark, night }: Pick<Pen, 'mark' | 'night'>, calm?: Calm, time = 0, under?: Cells) {
    calm?.next(this.wide);
    const show = (put: Mark, key: number) => {
      const kept = calm ? calm.keep(key, put, time, night) : put;
      if (!kept || kept.glyph === ' ' || kept === under?.marks.get(key)) return;
      const { col, row, glyph, color, glows } = kept;
      mark(glyph, col, row, color, glows);
    };
    this.marks.forEach(show);
    under?.marks.forEach((put, key) => this.marks.has(key) || show(put, key));
  }
}

/** How much brighter counts as a flash, of all there is; and how bright the city is on average. */
const RISE = 0.1,
  GROUND = 0.05;
/** How bright each amount of a color is to the eye, 0-1. */
const LIGHT = Array.from({ length: 256 }, (_, i) =>
  i <= 10 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4,
);
/** What has no light of its own is as dark as the night. */
const lightOf = ({ glyph, color, glows }: Mark, night: number) =>
  glyph === ' '
    ? 0
    : (0.2126 * LIGHT[(color >> 16) & 255]! +
        0.7152 * LIGHT[(color >> 8) & 255]! +
        0.0722 * LIGHT[color & 255]!) *
      (glows ? 1 : 1 - 0.5 * night);

/** What is known of a place: what it shows, in which frame, and since its last turn how bright or dark it got. */
type Place = { put: Mark; frame: number; up: boolean; edge: number; rises: [number, number] };

/**
 * Sees to it that no place gets brighter more than twice within a second (WCAG 2.3.1), whatever flames,
 * smoke and water do there together. Where one would, it stays as it was for that long.
 */
export class Calm {
  private readonly places = new Map<number, Place>();
  private frame = 0;
  private wide = 1;

  /** The next frame, with characters so wide, m: the places are others when that changes. */
  next(wide: number) {
    if (Math.abs(wide / this.wide - 1) > 0.01) {
      this.places.clear();
      this.wide = wide;
    }
    this.frame++;
  }
  /** What a place may show instead of `put`. */
  keep(key: number, put: Mark, time: number, night: number) {
    let place = this.places.get(key);
    if (!place) {
      place = { put, frame: 0, up: false, edge: 0, rises: [-1, -1] };
      this.places.set(key, place);
    }
    const there = place.frame === this.frame - 1;
    // In between there was only the ground, which nobody can keep from showing.
    if (!there) turns(place, GROUND, time, true);
    const calm = turns(place, lightOf(put, night), time);
    if (calm) place.put = put;
    if (calm || there) place.frame = this.frame;
    return calm || there ? place.put : undefined;
  }
}
/** A place gets so bright; but not if it did so twice within the last second already, unless it `must`. */
function turns(place: Place, bright: number, time: number, must = false): boolean {
  const { up, edge, rises } = place;
  if (up ? bright < edge - RISE : bright <= edge + RISE) {
    place.edge = up ? bright : Math.min(edge, bright);
    place.up = false;
  } else if (up) place.edge = Math.max(edge, bright);
  else {
    if (!must && time - rises[0] <= 1.02) return false;
    Object.assign(place, { up: true, edge: bright, rises: [rises[1], time] });
  }
  return true;
}

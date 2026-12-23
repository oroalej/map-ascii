/**
 * The rivers as what floats on them feels it (wildlife/hyacinth-drift.ts): which way they flow, how
 * far the banks are, and where one comes into the view. Meters are east and south of where the view
 * was at first, so whatever drifts keeps its place however the map is moved.
 */
import { localMetricProjection } from '@atlas/shared';
import { classId } from '../classes';
import type { ClassRead } from '../in-view';
import type { LngLatBounds } from '../life/procession';
import type { LifeTile } from '../life/simulate';
import { Underfoot, type Ground } from './frog-sites';
import { Rivers } from './river';
import type { LngLat, WildScene } from './scene';

export const BED = {
  /** How far from its middle line a river still flows, m. */
  far: 60,
  /** How closely the banks are looked for, and how far off, m: past that it is open water. */
  step: 1.5,
  open: 40,
  /** How wide a bridge is at most, across which the bank is not, m. */
  bridge: 16,
  /** How wide a river is taken to be on either side of its middle line where nobody has seen it, m. */
  half: 9,
  /** How far along it one looks for a place where its banks are on screen, and how closely, m. */
  along: 84,
  stride: 12,
  /** How closely the edge of the view is searched for rivers that come in, m. */
  edge: 3,
} as const;
const SEA = classId('water_sea');

export type Spot = { x: number; y: number };
/** West, north, east and south, m. */
export type Box = readonly [number, number, number, number];
/** A river's flow, as a step of one meter, and how far to the right of its middle line that is, m. */
export type Course = Spot & { aside: number };
/** How far the bank is on the left and on the right of a place, m; undefined off the screen. */
export type Banks = readonly [left: number | undefined, right: number | undefined];
/** Somewhere at the edge that a river flows in: how much of it, and the room to its left and right. */
export type Mouth = { at: Spot; course: Course; inflow: number; room: readonly [number, number] };

/** So far to the right of a place as one goes with the flow. */
export const rightOf = ({ x, y }: Spot, flow: Spot, far: number): Spot => ({
  x: x - flow.y * far,
  y: y + flow.x * far,
});
export const within = ({ x, y }: Spot, [west, north, east, south]: Box, off = 0) =>
  x >= west - off && x <= east + off && y >= north - off && y <= south + off;

export class Waters {
  private readonly rivers = new Rivers();
  private read: ClassRead | undefined;
  private tiles: readonly LifeTile[] | undefined;
  private under: Underfoot | undefined;
  private middle: Spot = { x: 0, y: 0 };
  private readonly metric: ReturnType<typeof localMetricProjection>;
  /** What `halves` found, by the patch of ground it was asked for: undefined where it found nothing. */
  private halvesAt = new Map<number, readonly [number, number] | undefined>();
  /** Where the view was when it was last tried again where nothing had been found. */
  private sought: Spot = { x: 0, y: 0 };
  /** Whether there are tiles that came after the last read, which can't know of them. */
  private unread = false;

  constructor([west, south, east, north]: LngLatBounds) {
    this.metric = localMetricProjection([(west + east) / 2, (south + north) / 2]);
  }
  to(at: readonly number[]): Spot {
    const [x, y] = this.metric.to(at);
    return { x, y: -y };
  }
  from({ x, y }: Spot): [number, number] {
    return this.metric.from([x, -y]);
  }
  boxOf([west, south, east, north]: LngLatBounds): Box {
    const [a, b] = [this.to([west, north]), this.to([east, south])];
    return [a.x, a.y, b.x, b.y];
  }

  /** What the frame knows of the ground. Returns whether the rivers are to be measured afresh. */
  update({ tiles, read, bounds: [west, south, east, north] }: WildScene): boolean {
    if (tiles === this.tiles && read === this.read) return false;
    const middle: LngLat = [(west + east) / 2, (south + north) / 2];
    const { x, y } = this.to(middle);
    const more = tiles !== this.tiles;
    const fresh = more || (this.unread && read !== this.read);
    this.unread = more || !read;
    if (fresh) this.halvesAt.clear();
    else if (Math.hypot(x - this.sought.x, y - this.sought.y) > BED.stride) {
      // The river stays as wide as it is, but more of it may be seen by now.
      this.sought = { x, y };
      for (const [key, halves] of this.halvesAt) if (!halves) this.halvesAt.delete(key);
    }
    this.rivers.update((this.tiles = tiles));
    if (read === this.read) return fresh;
    this.read = read;
    this.middle = { x, y };
    this.under = read && new Underfoot(read, middle);
    return fresh;
  }

  /** Undefined off the screen. */
  ground({ x, y }: Spot): Ground | undefined {
    return this.under?.at(x - this.middle.x, y - this.middle.y);
  }
  course(at: Spot): Course | undefined {
    const flow = this.rivers.flowAt(this.from(at), BED.far);
    return flow && { x: flow.east, y: flow.south, aside: flow.aside };
  }
  /** Whether the sea is there, which carries nothing on. */
  sea(at: Spot): boolean {
    if (!this.read) return false;
    const { texels, left, top, width, height, toCell } = this.read;
    const [x, y] = toCell(...this.from(at));
    const [col, row] = [Math.floor(x) - left, Math.floor(y) - top];
    if (col < 0 || row < 0 || col >= width || row >= height) return false;
    return texels[4 * (row * width + col)] === SEA;
  }

  banks(at: Spot, flow: Spot): Banks {
    const [left, right] = [-1, 1].map((side) => {
      let bank: number | undefined;
      for (let off = BED.step; off < BED.open; off += BED.step) {
        const ground = this.ground(rightOf(at, flow, side * off));
        if (ground === undefined) return bank;
        if (ground === 'water') {
          bank = undefined;
          continue;
        }
        bank ??= off - BED.step / 2;
        // A road that is no wider than a bridge may be one, with the river going on behind it.
        if (ground === 'soft' || ground === 'field' || off - bank > BED.bridge) return bank;
      }
      return bank ?? BED.open;
    });
    return [left, right];
  }

  /**
   * Whether what is there is the river's own water, not a pond beside it or the sea; where nothing is
   * known, by how wide the river is close by.
   */
  floats(at: Spot, course: Course): boolean {
    const { aside } = course;
    const ground = this.ground(at);
    if (Math.abs(aside) > BED.open) return false;
    if (ground === undefined) {
      const [left, right] = this.halves(at, course);
      return aside > -left && aside < right;
    }
    if (ground !== 'water' || this.sea(at)) return false;
    const pieces = Math.ceil(Math.abs(aside) / 2);
    let hidden = 0;
    for (let i = 1; i <= pieces; i++) {
      const next = this.ground(rightOf(at, course, (-aside * i) / pieces));
      if (next === undefined || next === 'water') hidden = 0;
      // The line of a boundary may run down the river: it hides no more than a character or two.
      else if (next !== 'none' || ++hidden > 2) return false;
    }
    return true;
  }

  /** How far the banks are from the middle line, where both of them are on screen nearest to a place. */
  halves(at: Spot, course: Course): readonly [number, number] {
    const key = Math.round(at.x / 15) * 0x10000 + Math.round(at.y / 15);
    if (!this.halvesAt.has(key)) this.halvesAt.set(key, this.findHalves(at, course));
    return this.halvesAt.get(key) ?? [BED.half, BED.half];
  }
  private findHalves(at: Spot, course: Course): readonly [number, number] | undefined {
    const start = rightOf(at, course, -course.aside);
    // Down the river and up it at the same time.
    const walk = (way: number): { way: number; at: Spot; course?: Course } => ({
      way,
      at: start,
      course,
    });
    const ends = [walk(1), walk(-1)];
    for (let far = 0; far <= BED.along; far += BED.stride)
      for (const end of ends) {
        if (!end.course) continue;
        // The river has ended there.
        if (this.sea(end.at)) return [0, 0];
        if (this.ground(end.at) === 'water') {
          const [left, right] = this.banks(end.at, end.course);
          if (left !== undefined && right !== undefined) return [left, right];
        }
        const { x, y } = end.course;
        const next = {
          x: end.at.x + x * end.way * BED.stride,
          y: end.at.y + y * end.way * BED.stride,
        };
        end.course = this.course(next);
        if (end.course) end.at = rightOf(next, end.course, -end.course.aside);
      }
    return undefined;
  }

  /** Everywhere along the edges of a box that a river comes in. */
  mouths([west, north, east, south]: Box): Mouth[] {
    const found: Mouth[] = [];
    const [wide, high] = [east - west, south - north];
    // Each side from its start, clockwise, and the way in from it.
    const sides: readonly (readonly [Spot, Spot, number])[] = [
      [{ x: west, y: north }, { x: 1, y: 0 }, wide],
      [{ x: east, y: north }, { x: 0, y: 1 }, high],
      [{ x: east, y: south }, { x: -1, y: 0 }, wide],
      [{ x: west, y: south }, { x: 0, y: -1 }, high],
    ];
    for (const [start, way, long] of sides)
      for (let along = BED.edge / 2; along < long;) {
        const at = { x: start.x + way.x * along, y: start.y + way.y * along };
        const course = this.course(at);
        if (!course) {
          // The next river is further off than that.
          along += BED.far - BED.open + BED.edge;
          continue;
        }
        // Clockwise, the box is on the right.
        const inflow = course.y * way.x - course.x * way.y;
        const { aside } = course;
        if (inflow > 0.05 && Math.abs(aside) < BED.open) {
          const [left, right] = this.halves(at, course);
          const ground = this.ground(at);
          if (aside > -left && aside < right && (ground ?? 'water') === 'water')
            found.push({ at, course, inflow, room: [left + aside, right - aside] });
        }
        along += Math.max(BED.edge, Math.abs(aside) - BED.open);
      }
    return found;
  }
}

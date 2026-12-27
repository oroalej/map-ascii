/**
 * Those on a stage who are on their way. Up close the map draws them between its characters, as it does
 * everybody else who walks (drawings/movers/gait.ts): their body goes on evenly, and their hands and
 * feet by themselves. A stage has its picture made anew only so many times a second, so they go
 * evenly from where they were in the picture before to where they are in the last one.
 */
import type { Figure } from '../drawings/stamps';
import type { VisibleAgent } from '../life/visible-agent';
import { clamp } from '../math';
import { type Ink, NUMBERS, type Stage, type StageView } from './stage';

export const WALKERS = {
  /** At most so many of them: the rest step from character to character, as all do without this. */
  most: 500,
  /**
   * Whoever went farther than both of these between two pictures was put there: m, and m/s, faster than
   * a replay goes that is a time-lapse of a parade (life/procession.ts).
   */
  leaps: [1.5, 60],
  /** Pictures so far apart, s, have nothing to do with each other. */
  apart: 1,
  /** What the map knows them by goes on from here, far from anybody's own (life/). */
  ids: 0x40000000,
} as const;

/** Where somebody is, m from the top left, which way they head, and what they look like. */
export type Walking = {
  x: number;
  y: number;
  /** Radians clockwise from facing right. */
  angle: number;
  figure: Figure;
  colors: readonly [paint: Ink, accent: Ink, crown: Ink];
  /** Seen over roofs too. */
  high: boolean;
  /** They have their own light, so that of the stage changes nothing about them. */
  lit?: boolean;
  /** By how many rows from there whatever covers them does (`close`). */
  rise?: number;
};
type LngLat = readonly [lng: number, lat: number];
type Known = {
  picture: number;
  was: LngLat;
  now: LngLat;
  agent: VisibleAgent;
  colors: Walking['colors'];
  lit: boolean;
  /** The character of the stage they are at. */
  at: readonly [col: number, row: number];
};

const BLANK = NUMBERS[' '.charCodeAt(0)]!;

export class Walkers {
  private readonly known = new Map<string, Known[]>();
  private readonly there: Known[] = [];
  private view: StageView | undefined;
  /** When the last picture was made, s, and how long after the one before. */
  private time = -Infinity;
  private since = 0;
  /** Whether time has gone on since that: it may be only the view that has moved. */
  private goes = false;
  private picture = 0;
  private ids: number = WALKERS.ids;

  /** Starts another picture. */
  open(view: StageView, time: number) {
    this.goes = time !== this.time;
    if (this.goes) {
      const since = time - this.time;
      this.since = since > 0 && since < WALKERS.apart ? since : 0;
      if (!this.since) this.known.clear();
    }
    this.view = view;
    this.time = time;
    this.picture++;
    this.there.length = 0;
  }

  /** Whether there is room for one more. */
  get takes() {
    return !!this.view?.lngLat && this.there.length < WALKERS.most;
  }

  /**
   * Puts somebody there; `who` stays the same from one picture to the next. Of more than one who go by
   * the same, each is whoever of them was nearest in the picture before.
   */
  add(who: string, { x, y, angle, figure, colors, high, lit = false, rise = 0 }: Walking) {
    const { wide, tall, lngLat } = this.view!;
    const at = (px: number, py: number): [number, number] => lngLat!(px / wide, py / tall);
    const now = at(x, y);
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const [ahead, side] = [at(x + cos, y + sin), at(x - sin, y + cos)];
    let all = this.known.get(who);
    if (!all) this.known.set(who, (all = []));
    let one: Known | undefined;
    let best = Infinity;
    for (const other of all) {
      const far = Math.hypot(other.now[0] - now[0], other.now[1] - now[1]);
      if (other.picture !== this.picture && far < best) [one, best] = [other, far];
    }
    const agent: VisibleAgent = {
      kind: 'person',
      lng: now[0],
      lat: now[1],
      ahead,
      side,
      flap: 0,
      drawSeed: one?.agent.drawSeed ?? this.ids++,
      staged: high ? 'high' : 'low',
      drawn: [{ figure, colors, bare: true }],
    };
    if (!one)
      all.push((one = { picture: this.picture, was: now, now, agent, colors, lit, at: [0, 0] }));
    else if (this.goes) {
      const far = Math.max(WALKERS.leaps[0], WALKERS.leaps[1] * this.since);
      const [dx, dy] = [Math.abs(now[0] - one.now[0]), Math.abs(now[1] - one.now[1])];
      const leaps =
        dx > far * Math.hypot(ahead[0] - now[0], side[0] - now[0]) ||
        dy > far * Math.hypot(ahead[1] - now[1], side[1] - now[1]);
      one.was = leaps || one.picture !== this.picture - 1 ? now : one.now;
    }
    Object.assign(one, { picture: this.picture, now, agent, colors, lit, at: [Math.floor(x / wide), Math.floor(y / tall) + rise] }); // prettier-ignore
    this.there.push(one);
  }

  /**
   * The picture is made: whoever something was put over since is under that, and its light falls on
   * all the others (stage.ts `Stage.light`).
   */
  close({ light, marks }: Pick<Stage, 'light' | 'marks'>, dims = 1) {
    const { cols, rows } = this.view!;
    // What goes there between the characters has its own left blank.
    const covered = (col: number, row: number) => {
      const mark = col < 0 || row < 0 || col >= cols || row >= rows ? 0 : marks[(row * cols + col) * 4 + 3]!; // prettier-ignore
      return +(mark > 0 && mark !== BLANK);
    };
    const under = ({ at: [col, row], agent }: Known) => {
      const single = agent.drawn![0]!.figure.sizes[0]![0]![0]![0].length === 1;
      if (!covered(col, row)) return false;
      // A pennant that hangs over somebody hides nobody; a roof does.
      return single || covered(col - 1, row) + covered(col + 1, row) > 1;
    };
    let left = 0;
    for (const one of this.there) if (!under(one)) this.there[left++] = one;
    this.there.length = left;
    for (const { agent, colors, lit: shines, at } of this.there) {
      if (shines) continue;
      const col = Math.min(cols - 1, Math.max(0, at[0])),
        row = Math.min(rows - 1, Math.max(0, at[1]));
      const i = (row * cols + col) * 4;
      const [red, green, blue, left] = [light[i]!, light[i + 1]!, light[i + 2]!, light[i + 3]!];
      if (!red && !green && !blue && left === 255 && dims === 1) continue;
      const by = (0.35 + (0.65 * left) / 255) * dims;
      const part = (ink: Ink, shift: number, add: number) =>
        Math.min(255, Math.round(((ink >> shift) & 255) * (by + add / 255))) << shift;
      const lit = (ink: Ink): Ink => part(ink, 16, red) | part(ink, 8, green) | part(ink, 0, blue);
      agent.drawn = [{ ...agent.drawn![0]!, colors: [lit(colors[0]), lit(colors[1]), lit(colors[2])] }]; // prettier-ignore
    }
  }

  /** All of them as they are at a `time` after the last picture, s. */
  agents(time: number): VisibleAgent[] {
    const share = this.since > 0 ? clamp((time - this.time) / this.since) : 1;
    return this.there.map(({ agent, was, now }) => {
      const lng = was[0] + (now[0] - was[0]) * share,
        lat = was[1] + (now[1] - was[1]) * share;
      const [dx, dy] = [lng - now[0], lat - now[1]];
      const moved = ([x, y]: LngLat): [number, number] => [x + dx, y + dy];
      const { ahead, side } = agent;
      return { ...agent, lng, lat, ahead: moved(ahead!), side: moved(side!) };
    });
  }

  /** Nobody is there any more. */
  clear() {
    this.known.clear();
    this.there.length = 0;
  }
}

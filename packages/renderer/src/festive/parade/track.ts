/**
 * The street a parade goes along, character by character: a slice for each column of the screen it
 * crosses, or each row where it goes up or down. Ranks lie along the slices, so they stay straight in
 * a slanting street, and whoever marches moves on by whole characters and keeps step.
 */
import { localMetricProjection, type StreetRoute } from '@atlas/shared';
import { formationLayout } from '../../life/formation-layout';
import { routePolyline, segmentIndex } from '../../life/procession';
import { On, type Ink, type Stage } from '../../scenes/stage';

export type Layout = ReturnType<typeof formationLayout>;

/** What somebody takes up beside the middle of their file, m. */
const BODY = 0.5;
/** Where the simulation has nobody, the parade shows on the ground and on bridges, never on roofs. */
const GROUND = On.land;

const lines = new WeakMap<StreetRoute, ReturnType<typeof routePolyline>>();
export function lineOf(route: StreetRoute) {
  let line = lines.get(route);
  if (!line) {
    const frame = localMetricProjection(route.route[0]!);
    lines.set(route, (line = routePolyline(route.route.map(frame.to))));
  }
  return line;
}

export class Track {
  /** m along the route of each slice, from its start to its end. */
  readonly s: number[] = [];
  /** Which column a slice is, or which row, on the ground: so a map that pans keeps them (`Stage.corner`). */
  private readonly on: number[] = [];
  /** The route's line in it, in rows or columns. */
  private readonly mid: number[] = [];
  readonly upright: boolean[] = [];
  /** Rows or columns to a meter to the left of the way. */
  readonly out: number[] = [];
  /** Of the way there: clockwise from facing right. */
  readonly angle: number[] = [];
  /** Which segment of the route it belongs to. */
  private readonly of: number[] = [];

  constructor(
    readonly stage: Stage,
    readonly route: StreetRoute,
    readonly layout: Layout,
  ) {
    const { wide, tall } = stage;
    const { along } = lineOf(route);
    const [left, top] = stage.corner;
    const spots = route.route.map((at) => {
      const [x, y] = stage.spot(at);
      return [x + left * wide, y + top * tall] as const;
    });
    for (let i = 1; i < spots.length; i++) {
      const [[ax, ay], [bx, by]] = [spots[i - 1]!, spots[i]!];
      const [dx, dy] = [bx - ax, by - ay];
      const long = Math.hypot(dx, dy);
      if (!long) continue;
      const upright = Math.abs(dy) > Math.abs(dx);
      const [from, to] = upright ? [ay / tall, by / tall] : [ax / wide, bx / wide];
      const way = Math.sign(to - from);
      const [first, last] = way > 0 ? [Math.ceil(from - 0.5), Math.ceil(to - 0.5) - 1] : [Math.floor(from - 0.5), Math.floor(to - 0.5) + 1]; // prettier-ignore
      const out = upright ? dy / long / wide / (dy / long) ** 2 : -dx / long / tall / (dx / long) ** 2; // prettier-ignore
      for (let on = first; (last - on) * way >= 0; on += way) {
        const share = (on + 0.5 - from) / (to - from);
        this.s.push(along[i - 1]! + share * (along[i]! - along[i - 1]!));
        this.on.push(on);
        this.mid.push(upright ? (ax + dx * share) / wide : (ay + dy * share) / tall);
        this.upright.push(upright);
        this.out.push(out);
        this.angle.push(Math.atan2(dy, dx));
        this.of.push(i - 1);
      }
    }
  }

  get length() {
    return this.s.length;
  }
  /** The street there. */
  segment(i: number) {
    return this.route.segments[this.of[i]!]!;
  }

  /**
   * The last slice no farther than `s` m along, or -1. Whoever has come to the end marches on out of
   * sight, as if there were more slices.
   */
  sliceAt(s: number) {
    const last = this.s.length - 1;
    if (last < 0 || s < this.s[0]!) return -1;
    const past = s - this.s[last]!;
    if (past >= 0) return last + Math.floor(past / this.each(last));
    const next = segmentIndex(this.s, s);
    return this.s[next]! > s ? next - 1 : next;
  }

  /** m along the way that a slice takes. */
  each(i: number) {
    const { wide, tall } = this.stage;
    const angle = this.angle[i]!;
    return this.upright[i] ? tall / Math.abs(Math.sin(angle)) : wide / Math.abs(Math.cos(angle));
  }

  /** Its column or row, and the route's line in it, on the stage as it is now. */
  private onOf(i: number) {
    return this.on[i]! - this.stage.corner[this.upright[i] ? 1 : 0];
  }
  private midOf(i: number) {
    return this.mid[i]! - this.stage.corner[this.upright[i] ? 0 : 1];
  }

  /** Whether any of `across` characters round a slice's middle are on the screen. */
  sees(i: number, across = 0) {
    if (i >= this.length) return false;
    const { cols, rows } = this.stage;
    const [on, mid] = [this.onOf(i), this.midOf(i)];
    return this.upright[i]
      ? on >= 0 && on < rows && mid > -across && mid < cols + across
      : on >= 0 && on < cols && mid > -across && mid < rows + across;
  }

  /**
   * The characters of a slice from `right` to `left` m off the route's line, as the first of them and
   * how many: always the same number for the same breadth.
   */
  span(i: number, left: number, right: number, whole = 0): [first: number, count: number] {
    const out = this.out[i]!;
    const count = Math.max(1, Math.round((left - right) * Math.abs(out) + whole));
    return [Math.round(this.midOf(i) + ((left + right) / 2) * out - count / 2), count];
  }
  /** The same for those who march, `off` m left and right of the middle of the ranks. */
  ranks(i: number, off: number) {
    const s = this.s[i]!;
    const { across } = this.layout;
    // From far up they fill every character that they have a good part of, or little is left of them.
    const whole = this.stage.wide > 1.5 ? 0.35 : 0;
    return this.span(i, across(s, off) + BODY, across(s, -off) - BODY, whole);
  }

  /** The column and row of a character of a slice. */
  cell(i: number, k: number): [col: number, row: number] {
    return this.upright[i] ? [k, this.onOf(i)] : [this.onOf(i), k];
  }
  /** Puts one there. */
  put(i: number, k: number, glyph: string, ink: Ink, on: number = GROUND) {
    if (this.upright[i]) this.stage.set(k, this.onOf(i), glyph, ink, on);
    else this.stage.set(this.onOf(i), k, glyph, ink, on);
  }

  /** The place `off` m left of the route's line, `s` m along it, on the stage. */
  place(s: number, off: number): { x: number; y: number; angle: number } | undefined {
    const i = this.sliceAt(s);
    if (i < 0 || i >= this.length) return undefined;
    const { wide, tall } = this.stage;
    // Whoever the map draws between its characters is right there, and not at the slice's middle.
    const past = this.stage.walkers?.takes ? (s - this.s[i]!) / this.each(i) : 0;
    const next = past && this.of[i + 1] === this.of[i] ? this.mid[i + 1]! - this.mid[i]! : 0;
    const way = Math.sign(this.upright[i] ? Math.sin(this.angle[i]!) : Math.cos(this.angle[i]!));
    const [on, mid] = [this.onOf(i) + 0.5 + way * past, this.midOf(i) + next * past + off * this.out[i]!]; // prettier-ignore
    const [x, y] = this.upright[i] ? [mid * wide, on * tall] : [on * wide, mid * tall];
    return { x, y, angle: this.angle[i]! };
  }
}

/** Keeps the track of the last scale: a map that pans has the same slices, elsewhere on the screen. */
export function tracker() {
  let of: readonly number[] = [];
  let track: Track | undefined;
  return (stage: Stage, route: StreetRoute): Track => {
    const { wide, tall } = stage;
    const [x, y] = stage.spot(route.route[0]!);
    const [left, top] = stage.corner;
    // The scale, and where it starts on the ground, in characters.
    const now = [wide * 1000, tall * 1000, x / wide + left, y / tall + top];
    const same = now.every((value, i) => Math.abs(value - of[i]!) < 0.01);
    if (!track || !same || track.stage !== stage || track.route !== route) {
      of = now;
      track = new Track(stage, route, formationLayout(route));
    }
    return track;
  };
}

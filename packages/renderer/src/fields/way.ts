/** Lines that somebody goes along on the ground (crews/till.ts, grounds/), and how they turn round. */
import { apart, mod } from '../math';

import type { Spot } from './land';

export const less = ([a, b]: Spot, [c, d]: Spot): Spot => [a - c, b - d];
export const plus = ([a, b]: Spot, [c, d]: Spot, times = 1): Spot => [a + c * times, b + d * times];
export const unit = ([x, y]: Spot): Spot => {
  const far = Math.hypot(x, y) || 1;
  return [x / far, y / far];
};
/** `way` turned by so much, radians. */
export const turned = ([x, y]: Spot, by: number): Spot => {
  const [cos, sin] = [Math.cos(by), Math.sin(by)];
  return [x * cos - y * sin, x * sin + y * cos];
};

/** Where somebody is in a farm's own coordinates, and which way they face. */
export type Pose = { at: Spot; way: Spot };

/** A line that somebody goes along: its points, and how far along it each is, m. */
export class Way {
  readonly far: number[] = [0];
  constructor(readonly spots: readonly Spot[]) {
    for (let i = 1; i < spots.length; i++)
      this.far.push(this.far[i - 1]! + apart(spots[i - 1]!, spots[i]!));
  }
  get length() {
    return this.far.at(-1)!;
  }
  /** So far along it, or straight on from its ends. */
  spot(along: number): Spot {
    const { far, spots } = this;
    let [low, high] = [0, far.length - 1];
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (far[middle]! <= along) low = middle;
      else high = middle;
    }
    const [from, to] = [spots[low]!, spots[high]!];
    return plus(from, unit(less(to, from)), along - far[low]!);
  }

  /** How far along it the place is that is nearest to a spot. */
  along([x, y]: Spot): number {
    let [best, near] = [0, Infinity];
    for (let i = 1; i < this.spots.length; i++) {
      const [[ax, ay], [bx, by]] = [this.spots[i - 1]!, this.spots[i]!];
      const [dx, dy] = [bx - ax, by - ay];
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))); // prettier-ignore
      const far = Math.hypot(x - ax - t * dx, y - ay - t * dy);
      if (far < near) [best, near] = [this.far[i - 1]! + t * Math.hypot(dx, dy), far];
    }
    return best;
  }
}
/** The ground up to `half` m to both sides of a line. */
export function bandOf(line: readonly Spot[], half: number): Spot[] {
  const side = (off: number) =>
    line.map((at, i) => {
      const [x, y] = unit(less(line[Math.min(line.length - 1, i + 1)]!, line[Math.max(0, i - 1)]!));
      return plus(at, [-y, x], off);
    });
  return [...side(half), ...side(-half).reverse()];
}
/** Whoever is `body` m long either way lies along the line they go. */
export const poseOn = (spot: (along: number) => Spot, along: number, body: number): Pose => ({
  at: spot(along),
  way: unit(less(spot(along + body), spot(along - body))),
});
/**
 * The shortest way from one pose to another for whoever takes a bend of `round` m to turn: round on
 * one side or the other, straight on, and round again until they face as they are to.
 */
export function bend(from: Pose, to: Pose, round: number): Way {
  const angle = ([x, y]: Spot) => Math.atan2(y, x);
  let least = Infinity;
  let spots: Spot[] = [from.at, to.at];
  for (const first of [1, -1])
    for (const last of [1, -1]) {
      const [a, b] = [
        plus(from.at, turned(from.way, (first * Math.PI) / 2), round),
        plus(to.at, turned(to.way, (last * Math.PI) / 2), round),
      ];
      const across = first === last ? 0 : (2 * round) / Math.max(1e-6, apart(a, b));
      if (across > 1) continue;
      const on = angle(less(b, a)) + first * Math.asin(across);
      const turns = [
        mod(first * (on - angle(from.way)), 2 * Math.PI),
        mod(last * (angle(to.way) - on), 2 * Math.PI),
      ] as const;
      const straight = Math.sqrt(Math.max(0, apart(a, b) ** 2 - (across * apart(a, b)) ** 2));
      const length = round * (turns[0] + turns[1]) + straight;
      if (length >= least) continue;
      least = length;
      const arc = (middle: Spot, start: Spot, turn: number) => {
        const steps = Math.ceil(Math.abs(turn) / 0.2);
        const out = less(start, middle);
        return Array.from({ length: steps + 1 }, (_, i) =>
          plus(middle, turned(out, steps && (turn * i) / steps)),
        );
      };
      const heading: Spot = [Math.cos(on), Math.sin(on)];
      const lands = plus(b, turned(heading, (last * Math.PI) / 2), -round);
      spots = [...arc(a, from.at, first * turns[0]), ...arc(b, lands, last * turns[1])];
    }
  return new Way(spots);
}

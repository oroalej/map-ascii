/**
 * A game of football between two teams of pupils, worked out from the time alone: the ball goes from
 * one to another toward a goal, whoever is nearest runs for it, and all others keep their places round
 * it. In meters of the field: x across it, y along it, from its middle.
 */
import { sample } from '../../life/random';
import { clamp } from '../../scenes/stage';

/** How long the ball stays with one of them and takes to the next, s, and for how much of that it is at their feet. */
export const PASS = 2.3;
const HOLDS = 0.38;
/** One attack: passes from the kickoff, a shot, and a moment for whatever came of it. */
const MOVE = { shot: 6, passes: 8 } as const;
const SCORES = 0.55;
/** Half as wide as a goal is, m. */
export const GOAL = 2.6;
type Spot = readonly [x: number, y: number];
/** Who has the ball at a pass, and who of the other team is after it (-1 is nobody). */
type Pair = readonly [has: number, after: number];
export type Pitch = {
  wide: number;
  long: number;
  each: number;
  /** The passes about now, which stay for as long as the ball takes to the next: from which one on, where, and whose. */
  about?: { first: number; spots: readonly Spot[]; pairs: readonly Pair[] };
};
export type Player = {
  /** Its team is the last digit. */
  n: number;
  x: number;
  y: number;
  /** m/s; whoever hardly moves stands. */
  vx: number;
  vy: number;
};

/** How many of each team have room on a field. */
export const pitchOf = ({ width_m, length_m }: { width_m: number; length_m: number }): Pitch => ({
  wide: width_m,
  long: length_m,
  each: clamp(Math.round((width_m * length_m) / 420), 5, 8),
});

const teamOf = (move: number) => move & 1;
/** Toward which end a team plays: 1 at positive y. */
const wayOf = (team: number) => (team ? -1 : 1);
const scoresIn = (move: number) => sample(move, 1, 751) < SCORES;

/** Where the ball is at the `n`th pass. */
function spotOf({ wide, long }: Pitch, n: number): Spot {
  const move = Math.floor(n / MOVE.passes);
  const k = n - move * MOVE.passes;
  const way = wayOf(teamOf(move));
  if (k >= MOVE.shot) {
    const aside = (sample(move, 2, 751) - 0.5) * 1.7 * GOAL;
    return [aside, way * (long / 2 + (scoresIn(move) ? 0.9 : -1.2))];
  }
  // From the middle after a goal, or from where a keeper has caught it.
  if (!k) return scoresIn(move - 1) ? [0, 0] : [0, -way * (long / 2 - 4)];
  const from = scoresIn(move - 1) ? 0 : -0.4;
  const far = from + (0.36 - from) * (k / (MOVE.shot - 1)) + 0.1 * (sample(n, 3, 751) - 0.5);
  return [(sample(n, 4, 751) - 0.5) * 0.76 * wide, way * far * long];
}

/** The ball, and whether it is in the air between two of them. */
export function ballAt(pitch: Pitch, time: number): { x: number; y: number; flies: boolean } {
  const n = Math.floor(time / PASS);
  const part = clamp((time / PASS - n - HOLDS) / (1 - HOLDS));
  const [ax, ay] = spotOf(pitch, n);
  const [bx, by] = spotOf(pitch, n + 1);
  // It is hit hard, and slows on the grass.
  const gone = 1 - (1 - part) ** 1.7;
  return { x: ax + (bx - ax) * gone, y: ay + (by - ay) * gone, flies: part > 0 };
}

/** The last kick: which it was, how long ago, s, and whether that was a goal and for whom. */
export function kickAt(time: number) {
  const n = Math.floor(time / PASS - HOLDS);
  const age = time - (n + HOLDS) * PASS;
  const move = Math.floor(n / MOVE.passes);
  return { n, age, move, isPlayed: n - move * MOVE.passes !== MOVE.shot };
}
/** How long ago the last goal was, s, while its team is still glad, and which that is. */
export function goalAt(time: number): { move: number; team: number; age: number } | undefined {
  const move = Math.floor(time / (PASS * MOVE.passes));
  const age = time - (move * MOVE.passes + MOVE.shot) * PASS;
  return age >= 0 && scoresIn(move) ? { move, team: teamOf(move), age } : undefined;
}

/** How far up the field the game is: it follows the ball, but nobody runs as fast as that. */
function gameAt(pitch: Pitch, time: number): number {
  const n = Math.floor(time / PASS);
  const part = time / PASS - n;
  const [, from] = spotOf(pitch, n);
  return from + (spotOf(pitch, n + 1)[1] - from) * part * part * (3 - 2 * part);
}

/** Where one of them stays when the ball is far, by how far up the field the game is. */
function homeOf({ wide, long, each }: Pitch, n: number, game: number, time: number): Spot {
  const [team, i] = [n & 1, n >> 1];
  const way = wayOf(team);
  if (!i) return [clamp(0.04 * wide * Math.sin(time * 0.7 + team), -2, 2), -way * (long / 2 - 1.2)];
  const row = (i - 1) % 3;
  const [of, at] = [Math.ceil((each - 1 - row) / 3), Math.floor((i - 1) / 3)];
  const x = ((at + 0.5) / of - 0.5) * 0.8 * wide + (row - 1) * 0.07 * wide;
  const y = -way * long * [0.26, 0.06, -0.14][row]! + 0.3 * game;
  const [own, slow] = [sample(n, 5, 751) * 6, 0.35 + 0.2 * sample(n, 6, 751)];
  return [x + 0.05 * wide * Math.sin(time * slow + own), y + 0.03 * long * Math.cos(time * slow * 1.3 + own)]; // prettier-ignore
}
/** How far somebody has come to where the ball is at a pass, 0-1, `t` passes after it. */
const comes = (t: number) => {
  const by = t < 0 ? 1 + t / 1.6 : t < HOLDS ? 1 : 1 - (t - HOLDS) / 1.5;
  const on = clamp(by);
  return on * on * (3 - 2 * on);
};

/** The passes that somebody runs to or comes from about pass `first`, and who does. */
function passesFrom(pitch: Pitch, first: number): NonNullable<Pitch['about']> {
  if (pitch.about?.first === first) return pitch.about;
  const spots: Spot[] = [];
  const pairs: Pair[] = [];
  let was: Pair = [-1, -1];
  // Who is free for a pass depends on who had the last, back to the kickoff.
  for (let n = first - (first % MOVE.passes); n < first + 4; n++) {
    const [x, y] = spotOf(pitch, n);
    const move = Math.floor(n / MOVE.passes);
    const has = teamOf(move);
    const near = (team: number) => {
      let [best, far] = [-1, Infinity];
      for (let who = team + 2; who < 2 * pitch.each; who += 2) {
        if (was.includes(who)) continue;
        const [hx, hy] = homeOf(pitch, who, y, n * PASS);
        const d = Math.hypot(hx - x, hy - y);
        if (d < far) [best, far] = [who, d];
      }
      return best;
    };
    // A shot is for the other team's keeper.
    was = n - move * MOVE.passes >= MOVE.shot ? [1 - has, -1] : [near(has), near(1 - has)];
    if (n >= first) {
      spots.push([x, y]);
      pairs.push(was);
    }
  }
  return (pitch.about = { first, spots, pairs });
}

/** Everybody on the field. */
export function playersAt(pitch: Pitch, time: number): Player[] {
  const first = Math.max(0, Math.floor(time / PASS) - 1);
  const { spots, pairs } = passesFrom(pitch, first);
  const at = (n: number, t: number): Spot => {
    let [x, y] = homeOf(pitch, n, gameAt(pitch, t), t);
    for (let i = 0; i < 4; i++) {
      const [has, after] = pairs[i]!;
      if (n !== has && n !== after) continue;
      const [sx, sy] = spots[i]!;
      const share = comes(t / PASS - first - i);
      const isKeeper = n < 2;
      // Whoever is after the ball stays an arm's length off; a keeper doesn't leave the line.
      const [ox, oy] = isKeeper ? [0, 0] : n === has ? [0, -0.7 * wayOf(n & 1)] : [1.1, 1.3 * wayOf(1 - (n & 1))]; // prettier-ignore
      x += (sx + ox - x) * share;
      if (!isKeeper) y += (sy + oy - y) * share;
    }
    return [x, y];
  };
  return Array.from({ length: 2 * pitch.each }, (_, n) => {
    const [x, y] = at(n, time);
    const [px, py] = at(n, time - 0.1);
    return { n, x, y, vx: (x - px) / 0.1, vy: (y - py) / 0.1 };
  });
}

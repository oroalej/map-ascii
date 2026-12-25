/**
 * Only what is near the view moves (`STEP_MARGIN_M`, world/shapes.ts), so whoever drives out of that
 * part would not be followed by anybody, and the streets of a view that rests would empty within
 * minutes. For each vehicle that drives out another one drives in, on any street that leads in: how
 * often on which one goes by how much traffic such a street has. That is far enough out that nobody
 * sees either of them.
 */
import { spawnRules } from './config';
import type { LifeLine } from './geometry';
import { between, random } from './random';

export const NEWCOMERS = {
  /** One a time may drive in every so many s, trying so many ways in. */
  every: 0.2,
  tries: 6,
  /** Those who find no way in for so long, s, stay away: every way in is full. */
  patience: 30,
  /** Nobody else drives into a jam: only while traffic goes this share of the pace it wants. */
  flows: 0.6,
  /** So much room it needs to any other vehicle, m. */
  room: 9,
} as const;

/** A place on the rim where a street leads into the part that moves. */
export type WayIn<Tile> = {
  life: Tile;
  line: number;
  /** Along the line from its first point, tile units. */
  distance: number;
  dir: 1 | -1;
  /** How much traffic comes this way. */
  weight: number;
};
type Rect = { x0: number; y0: number; x1: number; y1: number };
export type Street = {
  points: ArrayLike<number>;
  /** Its first and last point there. */
  first: number;
  last: number;
  oneway: number;
  kind: LifeLine;
};

/** Where a street crosses into `rect`, and which way in is. All in the same units. */
export function crossings(
  { points, first, last, oneway, kind }: Street,
  rect: Rect,
): Omit<WayIn<never>, 'life' | 'line'>[] {
  const rule = spawnRules[kind].find((r) => r.kind === 'vehicle'),
    found: Omit<WayIn<never>, 'life' | 'line'>[] = [];
  if (!rule) return found;
  const weight = (rule.speed[0] + rule.speed[1]) / 2 / rule.spacing;
  const inside = (x: number, y: number) => x > rect.x0 && x < rect.x1 && y > rect.y0 && y < rect.y1;
  let along = 0;
  for (let v = first; v < last; v++) {
    const ax = points[v * 2]!,
      ay = points[v * 2 + 1]!,
      dx = points[v * 2 + 2]! - ax,
      dy = points[v * 2 + 3]! - ay,
      length = Math.hypot(dx, dy);
    if (length > 0) {
      const at: number[] = [];
      if (dx) at.push((rect.x0 - ax) / dx, (rect.x1 - ax) / dx);
      if (dy) at.push((rect.y0 - ay) / dy, (rect.y1 - ay) / dy);
      const nudge = 1e-3 / length;
      for (const t of at) {
        if (t < 0 || t >= 1) continue;
        const enters = inside(ax + dx * (t + nudge), ay + dy * (t + nudge)),
          leaves = inside(ax + dx * (t - nudge), ay + dy * (t - nudge));
        if (enters === leaves) continue;
        const dir = enters ? 1 : -1;
        if (oneway && oneway !== dir) continue;
        found.push({ distance: along + t * length, dir, weight });
      }
    }
    along += length;
  }
  return found;
}

export type NewcomerWorld<Tile> = {
  /** Which part of the map moves, as something that stays the same while it does. */
  part: string;
  /** How fast traffic goes there, of what it would like to. */
  pace(): number;
  ways(): WayIn<Tile>[];
  /** Puts one there who counts among the same share of the traffic, if there is room. */
  enter(way: WayIn<Tile>, rank: number, rng: () => number): boolean;
};

export class Newcomers<Tile> {
  private due: { rank: number; left: number }[] = [];
  private wait = 0;
  private count = 0;
  private known?: { part: string; ways: WayIn<Tile>[]; total: number };

  /** Somebody of this `rank` left. */
  owe(rank: number): void {
    this.due.push({ rank, left: NEWCOMERS.patience });
  }
  get owed(): number {
    return this.due.length;
  }
  clear(): void {
    this.due.length = 0;
    this.wait = this.count = 0;
    this.known = undefined;
  }

  step(dt: number, world: () => NewcomerWorld<Tile>): void {
    this.wait = Math.max(0, this.wait - dt);
    if (!this.due.length) return;
    for (const one of this.due) one.left -= dt;
    if (this.due[0]!.left <= 0) this.due = this.due.filter((one) => one.left > 0);
    const next = this.due[0];
    if (!next || this.wait > 0) return;
    this.wait = NEWCOMERS.every;
    const at = world();
    if (at.pace() < NEWCOMERS.flows) return;
    if (this.known?.part !== at.part) {
      const ways = at.ways();
      this.known = { part: at.part, ways, total: ways.reduce((sum, w) => sum + w.weight, 0) };
    }
    const { ways, total } = this.known;
    if (!ways.length) return;
    // Its own dice: who drives in must not change anything else that is left to chance.
    const rng = random(0x4e657743 ^ Math.imul(++this.count, 0x9e3779b1));
    for (let i = 0; i < NEWCOMERS.tries; i++) {
      let r = rng() * total;
      const way = ways.find((w) => (r -= w.weight) < 0) ?? ways.at(-1)!;
      if (at.enter(way, next.rank, rng)) {
        this.due.shift();
        return;
      }
    }
  }
}

/** How fast someone new wants to go on such a street, m/s, before what they drive counts. */
export const paceOn = (kind: LifeLine, rng: () => number) =>
  between(rng, spawnRules[kind].find((r) => r.kind === 'vehicle')!.speed);

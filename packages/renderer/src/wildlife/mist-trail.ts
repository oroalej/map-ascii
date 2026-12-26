/**
 * The way the cursor has cleared through the dawn's mist on the water (SPEC.md §4 "Dawn mist"), kept
 * on the ground: it stays where it was made however the map moves. It is a line through a few points,
 * each with the time the cursor was there, which the ground's shader opens and closes again
 * (life/mist.ts `TRAIL`); a click there blows a round clear.
 */
import { localMetricProjection } from '@atlas/shared';
import { characterMeters } from '../characters';
import type { Parted } from '../festive/types';
import type { GridPlacement } from '../grid';
import { TRAIL, type TrailPoint } from '../life/mist';
import type { LngLat } from './scene';

const WAY = {
  /** How far it reaches to either side, m, and how many times as far a click does. */
  reach: 3,
  click: 2,
  /** How many clicks' rounds are kept, of all points. */
  rounds: 5,
  /** How far apart its points are set, in reaches. */
  step: 0.3,
  /**
   * How far it may lie from where the cursor went to do with fewer points, in reaches, where a
   * second too early or too late counts as much as `late`.
   */
  stray: 0.3,
  late: 0.3,
  /** The same once there is no room for more points: it cuts a corner rather than lose its end. */
  corner: 1,
  /** A cursor that was away for so long, ms, or got so many characters on at once, starts anew. */
  awayMs: 500,
  leap: 250,
  /** With more points than this its oldest end closes sooner: so many s a second for each of them. */
  easy: 32,
  rush: 1.5,
  /** As old as a way that is all open, and hardly piled up beside it any more, s. */
  kept: TRAIL.hold + 1.5,
} as const;

type Spot = {
  at: LngLat;
  /** When the cursor came by, or left if it rested there, ms. */
  born: number;
  /** How far the way reaches to either side, m. */
  reach: number;
  /** No way leads here from the spot before. */
  first: boolean;
  /** How far the way to here strays from where the cursor went (`WAY.stray`). */
  stray: number;
};

export class MistTrail {
  private spots: Spot[] = [];
  private rounds: Spot[] = [];
  /** Whether the cursor is at the last spot, and when all this was last looked after. */
  private held = false;
  private seen = 0;

  /** The cursor is over `at` now, ms, or nowhere. */
  move(at: LngLat | undefined, now: number, zoom: number) {
    const away = now - this.seen > WAY.awayMs;
    this.pass(now);
    const last = this.held && !away ? this.spots.at(-1) : undefined;
    this.held = !!at;
    if (!at) return;
    const wide = characterMeters({ lng: at[0], lat: at[1], zoom });
    const reach = Math.max(WAY.reach, TRAIL.least * wide);
    const far = last ? Math.hypot(...localMetricProjection(last.at).to(at)) : Infinity;
    if (last && far < WAY.step * reach) {
      // It opens, and stays so for as long as the cursor is there.
      last.born = Math.max(last.born, now - TRAIL.open * 1000);
      return;
    }
    const spot = { at, born: now, reach, first: far > WAY.leap * wide, stray: 0 };
    if (!spot.first) this.straighten(spot);
    this.spots.push(spot);
    this.fit();
  }
  /** A click there blows a round clear, so many times as wide as the way. */
  clearing(at: LngLat, now: number, zoom: number, wider: number = WAY.click) {
    this.pass(now);
    const wide = characterMeters({ lng: at[0], lat: at[1], zoom });
    const reach = wider * Math.max(WAY.reach, TRAIL.least * wide);
    const { to } = localMetricProjection(at);
    const there = this.rounds.find((round) => Math.hypot(...to(round.at)) < reach / 2);
    if (there) {
      // One that is open already stays open.
      there.born = Math.max(there.born, now - TRAIL.open * 1000);
      return;
    }
    this.rounds.push({ at, born: now, reach, first: true, stray: 0 });
    if (this.rounds.length > WAY.rounds) this.rounds.shift();
    this.fit();
  }
  /** Whether a place lies in a round that a click has cleared, and that has not closed yet. */
  blown(at: LngLat, now: number): boolean {
    const { to } = localMetricProjection(at);
    const shut = (TRAIL.hold + TRAIL.back[1] * (TRAIL.gone - TRAIL.hold)) * 1000;
    return this.rounds.some(
      (round) => now - round.born < shut && Math.hypot(...to(round.at)) < round.reach,
    );
  }
  /** Whether it changes from one frame to the next. */
  lively(now: number): boolean {
    return [...this.rounds, ...this.spots].some(({ born }) => {
      const age = (now - born) / 1000;
      return age < TRAIL.open || (age > TRAIL.hold && age < TRAIL.gone);
    });
  }
  /** What the ground's shader is given; places that something else keeps `parted` come last, as far as there is room. */
  project(grid: GridPlacement, now: number, parted: readonly Parted[] = []): TrailPoint[] {
    this.pass(now);
    const own = [...this.rounds, ...this.spots].map(({ at, born, reach, first }): TrailPoint => {
      const [x, y] = grid.toCell(...at);
      return [x, y, Math.max(0, now - born) / 1000, first ? -reach : reach];
    });
    const kept = parted
      .slice(0, TRAIL.most - own.length)
      .map(({ at, reach, joined }): TrailPoint => {
        const [x, y] = grid.toCell(...at);
        return [x, y, WAY.kept, joined ? reach : -reach];
      });
    return own.concat(kept);
  }

  /** Time goes by: what has closed is forgotten. */
  private pass(now: number) {
    const { spots } = this;
    const gone = (spot: Spot | undefined) => !spot || now - spot.born > TRAIL.gone * 1000;
    // Rather than lose its end at once when it is full, a long way closes there first.
    const hurry = Math.max(0, now - this.seen) * WAY.rush * Math.max(0, spots.length - WAY.easy);
    this.seen = now;
    if (hurry) for (const spot of spots.slice(0, 2)) spot.born -= hurry;
    if (gone(this.rounds[0])) this.rounds = this.rounds.filter((round) => !gone(round));
    // The way from a spot is open while there is some of it at the next.
    while (spots.length && gone(spots[0]) && (gone(spots[1]) || spots[1]!.first)) this.forget();
  }
  private forget() {
    this.spots.shift();
    if (this.spots[0]) this.spots[0].first = true;
  }
  /** Makes room: the spot goes that is missed least, or the oldest if each is a corner. */
  private fit() {
    while (this.spots.length + this.rounds.length > TRAIL.most) {
      const bends = this.spots.map((spot, i) => bend(this.spots[i - 1], spot, this.spots[i + 1]));
      const least = Math.min(...bends);
      if (least < WAY.corner) this.spots.splice(bends.indexOf(least), 1);
      else this.forget();
    }
  }
  /** Leaves out the last spot if the way from the one before it to `next` goes by there anyway. */
  private straighten(next: Spot) {
    const last = this.spots.at(-1)!;
    const stray = last.stray + bend(this.spots.at(-2), last, next);
    if (stray > WAY.stray) return;
    next.stray = stray;
    this.spots.pop();
  }
}

/** How far a way without `spot` would stray from there, in reaches, or no end where it starts or ends. */
function bend(before: Spot | undefined, spot: Spot, after: Spot | undefined): number {
  if (!before || !after || spot.first || after.first) return Infinity;
  const { to } = localMetricProjection(before.at);
  const [x, y] = to(after.at),
    [u, v] = to(spot.at);
  const along = Math.max(0, Math.min(1, (u * x + v * y) / Math.max(x * x + y * y, 1e-6)));
  const late = Math.abs(spot.born - before.born - (after.born - before.born) * along) / 1000;
  return Math.hypot(u - x * along, v - y * along) / spot.reach + late * WAY.late;
}

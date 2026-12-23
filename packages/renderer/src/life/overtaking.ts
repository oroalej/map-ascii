/**
 * How walkers get past each other: they see someone slower or coming their way a few metres ahead,
 * move over to the free side where the path has room, and come back once past; behind someone
 * slower with no room beside them they fall in at that pace. This only suggests a place across the
 * line and a pace: the swept guard still admits every step.
 */
import { OVERTAKE, WALK_LANE } from './config';
import { memberSize } from './occupancy';
import type { Mover } from './simulate';
import { homeOffset } from './walking';

/**
 * Where to keep across the line to get past (as `Mover.avoid`) and on which side, 1 their right; or
 * the pace to follow at, m/s.
 */
export type Pass = Readonly<
  | { offset: number; side: 1 | -1; pace?: undefined }
  | { offset?: undefined; side?: undefined; pace: number }
>;

/** What a company takes up across its line about its leader, m: `lo` left, `hi` right. */
type Span = { lo: number; hi: number };

function span(m: Mover, out: Span) {
  out.lo = Infinity;
  out.hi = -Infinity;
  for (const w of m.group!) {
    const half = memberSize(w.figure).width / 2;
    out.lo = Math.min(out.lo, w.lateral - half);
    out.hi = Math.max(out.hi, w.lateral + half);
  }
}

/** How far to either side a leader may keep with the whole company on the line. */
function keep(m: Mover, width: number, out: Span) {
  let left = 0,
    right = 0;
  for (const w of m.group!) {
    left = Math.min(left, w.lateral);
    right = Math.max(right, w.lateral);
  }
  const room = Math.max(0, width / 2 - WALK_LANE.margin);
  out.lo = -room - left;
  out.hi = room - right;
}
const reachBack = (m: Mover) => {
  let back = 0;
  for (const w of m.group!) back = Math.max(back, w.back);
  return back;
};

export class Overtaking {
  private due = 0;
  /** The walkers of each line as chains through `next`, reused between looks. */
  private readonly heads = new Map<number, number>();
  private readonly next: number[] = [];
  /** Those of them on their way to or waiting at a stop, a stall or cover, off the line's width. */
  private readonly aside = new Set<Mover>();
  private readonly passes = new Map<Mover, { pass: Pass; line: number; dir: 1 | -1 }>();
  private readonly mine: Span = { lo: 0, hi: 0 };
  private readonly theirs: Span = { lo: 0, hi: 0 };
  private readonly room: Span = { lo: 0, hi: 0 };
  /** How far the company being planned for reaches behind its leader, m. */
  private tail = 0;
  private held?: object;

  constructor(private readonly perMeter: number) {}

  /** What was planned for `m`, unless they have since turned round or left the line it was for. */
  of(m: Mover): Pass | undefined {
    const planned = this.passes.get(m);
    return planned && planned.line === m.line && planned.dir === m.dir ? planned.pass : undefined;
  }
  /** Someone set down elsewhere is no longer passing anyone. */
  forget(m: Mover): void {
    this.passes.delete(m);
  }

  /**
   * Look again, every `OVERTAKE.every` s: one pass over the tile's movers, then each walker only at
   * those on its own line. `out` tells who is there, `visiting` who has left the line for a visit,
   * and `want` how fast someone means to go, tile units per second (0 to leave them be). `held` is
   * whoever inspection keeps standing where they are, whatever speed they had.
   */
  step(
    dt: number,
    movers: readonly Mover[],
    widths: ArrayLike<number>,
    out: (m: Mover, index: number) => boolean,
    visiting: (m: Mover) => boolean,
    want: (m: Mover) => number,
    held?: object,
  ) {
    this.due -= dt;
    if (this.due > 0) return;
    this.due = Math.max(0, this.due + OVERTAKE.every);
    this.held = held;
    const { heads, next, passes, aside } = this;
    heads.clear();
    passes.clear();
    aside.clear();
    for (let i = 0; i < movers.length; i++) {
      const m = movers[i]!;
      next[i] = -1;
      if (m.kind !== 'person' || !m.group?.length) continue;
      if (visiting(m)) aside.add(m);
      else if (!out(m, i)) continue;
      next[i] = heads.get(m.line) ?? -1;
      heads.set(m.line, i);
    }
    next.length = movers.length;
    for (const head of heads.values()) {
      if (next[head] === -1) continue;
      for (let i = head; i >= 0; i = next[i]!) {
        const m = movers[i]!;
        if (aside.has(m)) continue;
        const pace = want(m) / this.perMeter;
        if (pace <= OVERTAKE.gain) continue;
        const pass = this.plan(m, pace, movers, head, widths[m.line] || 4);
        if (pass) passes.set(m, { pass, line: m.line, dir: m.dir });
      }
    }
  }

  private plan(
    m: Mover,
    want: number,
    movers: readonly Mover[],
    head: number,
    width: number,
  ): Pass | undefined {
    const { mine, theirs } = this;
    span(m, mine);
    this.tail = reachBack(m);
    const at = m.avoid ?? 0,
      home = homeOffset(m, width);
    // All they would sweep on the way back to their own place.
    const from = Math.min(at, home) + mine.lo - OVERTAKE.least,
      to = Math.max(at, home) + mine.hi + OVERTAKE.least;
    let slower: Mover | undefined, facing: Mover | undefined;
    let toSlower = Infinity,
      toFacing = Infinity;
    for (let i = head; i >= 0; i = this.next[i]!) {
      const other = movers[i]!;
      const v = this.speedAlong(m, other);
      if (want - v < OVERTAKE.gain) continue;
      const oncoming = v < -OVERTAKE.gain;
      const ahead = this.ahead(m, other, oncoming ? OVERTAKE.meet : OVERTAKE.ahead);
      if (ahead >= (oncoming ? toFacing : toSlower)) continue;
      this.across(m, other);
      if (from >= theirs.hi || to <= theirs.lo) continue;
      if (oncoming) {
        facing = other;
        toFacing = ahead;
      } else {
        slower = other;
        toSlower = ahead;
      }
    }
    for (const other of [facing, slower]) {
      if (!other) continue;
      const pass = this.around(m, other, home, want, movers, head, width);
      if (pass) return pass;
    }
    if (!slower) return;
    // Nobody falls in behind people standing about; those they reach and step round.
    const speed = this.speedAlong(m, slower);
    if (toSlower <= 0 || speed < OVERTAKE.crawl) return;
    const gap = toSlower - reachBack(slower) - OVERTAKE.follow;
    return { pace: Math.min(want, Math.max(OVERTAKE.crawl, speed + gap * OVERTAKE.close)) };
  }

  /** Where to keep to get past `other`, if there is room beside them. */
  private around(
    m: Mover,
    other: Mover,
    home: number,
    want: number,
    movers: readonly Mover[],
    head: number,
    width: number,
  ): Pass | undefined {
    const { mine, theirs, room } = this;
    this.across(m, other);
    const { lo, hi } = theirs;
    keep(m, width, room);
    const { lo: least, hi: most } = room;
    // The side they are already nearer. People meeting reckon alike, so each keeps to the same side
    // and may count on the other to make as much room as they have.
    const toRight = (m.avoid ?? 0) + (mine.lo + mine.hi) / 2 >= (lo + hi) / 2;
    let give = 0;
    if (other.dir !== m.dir && !this.aside.has(other)) {
      keep(other, width, room);
      const theirAt = other.avoid ?? 0;
      give = Math.max(0, toRight ? room.hi - theirAt : theirAt - room.lo);
    }
    for (const side of [toRight, !toRight]) {
      const slack = side === toRight ? give : 0;
      const offset = side
        ? Math.min(most, Math.max(home, hi + OVERTAKE.gap - mine.lo))
        : Math.max(least, Math.min(home, lo - OVERTAKE.gap - mine.hi));
      if (offset < least || offset > most) continue;
      const between = side ? offset + mine.lo - hi : lo - offset - mine.hi;
      if (between + slack < OVERTAKE.least) continue;
      if (this.clear(m, other, offset, want, movers, head)) return { offset, side: side ? 1 : -1 };
    }
    return;
  }

  /** Nobody else in the way beside `around` for as long as passing takes. */
  private clear(
    m: Mover,
    around: Mover,
    offset: number,
    want: number,
    movers: readonly Mover[],
    head: number,
  ): boolean {
    const { mine, theirs } = this;
    for (let i = head; i >= 0; i = this.next[i]!) {
      const other = movers[i]!;
      if (other === around) continue;
      const v = this.speedAlong(m, other);
      const ahead = this.ahead(m, other, v < -OVERTAKE.gain ? OVERTAKE.oncoming : OVERTAKE.ahead);
      if (ahead === Infinity || (v >= want && ahead > 0)) continue;
      this.across(m, other);
      if (offset + mine.lo < theirs.hi && offset + mine.hi > theirs.lo) return false;
    }
    return true;
  }

  /** How far on `other` is, m; Infinity out of reach, or past. */
  private ahead(m: Mover, other: Mover, reach: number = OVERTAKE.ahead): number {
    if (other === m) return Infinity;
    const dx = (other.x - m.x) / this.perMeter,
      dy = (other.y - m.y) / this.perMeter;
    if (Math.abs(dx) > reach || Math.abs(dy) > reach) return Infinity;
    const ahead = dx * m.hx + dy * m.hy;
    return ahead < -OVERTAKE.behind - this.tail || ahead > reach ? Infinity : ahead;
  }

  /** `other`'s speed the way `m` goes, m/s. */
  private speedAlong(m: Mover, other: Mover): number {
    if (other === this.held) return 0;
    if (this.aside.has(other))
      return other.pause > 0
        ? 0
        : ((other.hx * m.hx + other.hy * m.hy) * other.speed) / this.perMeter;
    return ((other.dir === m.dir ? 1 : -1) * (other.v ?? other.speed)) / this.perMeter;
  }

  /** Where `other` is across the line as `m` sees it, into `theirs`. */
  private across(m: Mover, other: Mover) {
    const { theirs } = this;
    span(other, theirs);
    let same = other.dir === m.dir,
      at = (same ? 1 : -1) * (other.avoid ?? 0);
    if (this.aside.has(other)) {
      same = other.hx * m.hx + other.hy * m.hy >= 0;
      at = ((other.y - m.y) * m.hx - (other.x - m.x) * m.hy) / this.perMeter;
    }
    const { lo, hi } = theirs;
    theirs.lo = at + (same ? lo : -hi);
    theirs.hi = at + (same ? hi : -lo);
  }
}

/**
 * How someone on foot gets about a parking lot: along their way at a walk, aside for a car that comes
 * along the same aisle, and not on before one that crosses. They never walk into a car, and one that
 * turns over where they stand has them step back. Places are in m of the tile, speeds in m/s.
 */
import type { Body, Point } from '../occupancy';
import { Ground, type LotGround } from './ways';

export const AFOOT = {
  /** Half of someone's width, m, and what they keep from a car's side besides. */
  half: 0.28,
  gap: 0.08,
  /** They squeeze through where the cars in the bays leave them this much to each side, m. */
  slim: 0.12,
  /** How far ahead they look for whatever stands there, m, and in which steps. */
  sees: 3,
  stride: 0.5,
  /** A car takes this many s, and so many m more, of the ground before it. */
  heeds: 2.4,
  before: 1.2,
  /** Slower than this it stands, m/s. */
  stands: 0.25,
  /** They step aside for a car that goes their way or against it, by this cosine; others they let by. */
  along: 0.85,
  /** How far aside they go at most, m, by steps of this, and how fast, m/s. */
  aside: 2.8,
  step: 0.35,
  shifts: 1.1,
  /** Before a car that comes across they wait for so long at least, s. */
  waits: 0.6,
  /** Where one stands in their way they look for another way after so long, s, and where there was
   * none so much later than that. */
  round: 1.2,
  again: 6,
  /** Whoever is stuck between two that wait for them squeezes by after so long, for so long, s. */
  pinned: 20,
  squeezes: 2.5,
  /** Those who are in its way already hurry, and step back at this speed, m/s. */
  hurry: 1.9,
  back: 1.5,
  /** How fast they turn, radians/s, and over how long they go by where they went, s. */
  turns: 6,
  steers: 0.25,
} as const;

/** A car as those on foot see it: its body, and which way it goes. */
export type Passing = Body & { owner: object; vx: number; vy: number };

/** Where someone on foot is: the ground, and the cars that stand in bays. */
type Place = { ground: LotGround; standing: readonly Body[] };
/** And with those that drive there, all that is about them. */
export type About = Place & { cars: readonly Passing[] };

const { half } = AFOOT;
const REACH = 16;

/** How far a place is out of a car's body, m: ahead along the way it goes, and to the side. */
function beside(car: Passing, p: Point) {
  const speed = Math.hypot(car.vx, car.vy);
  const moves = speed > AFOOT.stands;
  const [dx, dy] = moves ? [car.vx / speed, car.vy / speed] : [car.hx, car.hy];
  const x = p.x - car.x,
    y = p.y - car.y;
  return { along: x * dx + y * dy, aside: Math.abs(x * dy - y * dx), speed: moves ? speed : 0 };
}
/** Whether a place is within a car, or closer to it than `gap`, m. */
export function touches(car: Body, p: Point, gap: number = AFOOT.gap): boolean {
  const x = p.x - car.x,
    y = p.y - car.y;
  return (
    Math.abs(x * car.hx + y * car.hy) < car.length / 2 + half + gap &&
    Math.abs(x * car.hy - y * car.hx) < car.width / 2 + half + gap
  );
}
/** Whether a car is about to drive over a place. */
export function endangers(car: Passing, p: Point): boolean {
  const { along, aside, speed } = beside(car, p);
  return (
    speed > 0 &&
    along > 0 &&
    along < car.length / 2 + AFOOT.before + speed * AFOOT.heeds &&
    aside < car.width / 2 + half + AFOOT.gap
  );
}
/** Whether someone fits there: no wall, and no car in a bay. */
export function fits({ ground, standing }: Place, p: Point): boolean {
  const what = ground.at(p);
  if (what === Ground.shut) return false;
  return !standing.some((car) => touches(car, p, AFOOT.slim - half));
}

/** How long a way is, m. */
export const lengthOf = (path: readonly Point[]) =>
  path.reduce((sum, { x, y }, i) => {
    const before = path[i - 1];
    return before ? sum + Math.hypot(x - before.x, y - before.y) : 0;
  }, 0);

export class Stroll {
  x: number;
  y: number;
  /** How far they have walked, m, for their feet; and whether they are at it. */
  walked = 0;
  moves = false;
  private path!: readonly Point[];
  private lengths!: number[];
  /** Which way they faced as they set out. */
  private from!: { dx: number; dy: number };
  /** How far along it they are, m, and which corner is next. */
  private gone = 0;
  private corner = 0;
  /** How far right of it, m, and how far they want to be. */
  private off = 0;
  private wants = 0;
  private waits = 0;
  /** Which way they went of late, m/s. */
  private vx = 0;
  private vy = 0;
  /** For how long they have stood on their way, s: since they last looked for another, and at all. */
  private stands = 0;
  private pinned = 0;
  /** For how long yet they squeeze by the cars that keep them there, s. */
  private squeezes = 0;

  constructor(
    at: Point,
    public hx: number,
    public hy: number,
  ) {
    this.x = at.x;
    this.y = at.y;
    this.goes([]);
  }

  /** Sets out along a way from where they are; without one they stay there. */
  goes(way: readonly Point[]) {
    const path = way.length ? way : [{ x: this.x, y: this.y }];
    this.path = path;
    this.from = { dx: this.hx, dy: this.hy };
    this.lengths = [0];
    for (let i = 1; i < path.length; i++)
      this.lengths.push(
        this.lengths[i - 1]! + Math.hypot(path[i]!.x - path[i - 1]!.x, path[i]!.y - path[i - 1]!.y),
      );
    this.gone = this.off = this.wants = this.corner = 0;
  }
  /** The corners of their way that are left, but for the one they stand at. */
  get ahead(): readonly Point[] {
    return this.path.slice(this.corner + 1);
  }
  /** Turns round, back to where they set out from. */
  turnsBack() {
    const { left } = this;
    this.goes([...this.path].reverse());
    this.gone = left;
  }
  private get length() {
    return this.lengths.at(-1)!;
  }
  /** Round the cars that stand in their way, if any do: to their place, the end of the way there. */
  goesRound({ ground, cars }: About, to: Point, last?: Point) {
    if (this.stands < AFOOT.round) return;
    this.stands = 0;
    const standing = cars.filter(
      (car) =>
        Math.hypot(car.vx, car.vy) <= AFOOT.stands &&
        Math.abs(car.x - this.x) + Math.abs(car.y - this.y) < 2 * REACH,
    );
    if (!standing.length) return;
    const way = ground.route(this, to, standing);
    if (!way) {
      this.stands = -AFOOT.again;
      return;
    }
    // With all they have walked before it, for whoever turns back.
    const walked = [...this.path.slice(0, this.corner + 1), this.beside(this.gone, 0)];
    this.goes([...walked, ...way, ...(last ? [last] : [])]);
    this.corner = walked.length;
    this.gone = this.lengths[this.corner]!;
  }
  /** What is left of their way, m. */
  get left() {
    return this.length - this.gone;
  }
  get there() {
    return this.left <= 0;
  }

  /** The place so far along their way, and the direction it has there. */
  private at(gone: number) {
    const { path, lengths } = this;
    const at = Math.min(this.length, Math.max(0, gone));
    let i = this.corner;
    while (i > 0 && lengths[i]! > at) i--;
    while (i < path.length - 2 && lengths[i + 1]! <= at) i++;
    const a = path[i]!,
      b = path[i + 1] ?? a;
    const far = Math.hypot(b.x - a.x, b.y - a.y);
    if (!far) return { x: a.x, y: a.y, ...this.from, corner: i };
    const [dx, dy] = [(b.x - a.x) / far, (b.y - a.y) / far];
    const on = at - lengths[i]!;
    return { x: a.x + dx * on, y: a.y + dy * on, dx, dy, corner: i };
  }
  /** The same, so far to the right of it. */
  private beside(gone: number, off: number): Point {
    const { x, y, dx, dy } = this.at(gone);
    return { x: x - dy * off, y: y + dx * off };
  }

  /** Whether the ground so far to the right of them is as open as theirs, for two side by side. */
  hasRoom(ground: LotGround, off: number): boolean {
    const here = this.at(this.gone),
      there = this.at(this.gone + 1.5);
    return (
      this.left > 1.5 &&
      this.gone > 2 &&
      here.dx * there.dx + here.dy * there.dy > 0.95 &&
      [0, 0.75, 1.5].every(
        (on) =>
          ground.at(this.beside(this.gone + on, 0)) === Ground.open &&
          ground.at(this.beside(this.gone + on, off)) === Ground.open,
      )
    );
  }

  /** The least far aside from `wish` where nothing stands in their way for a few steps. */
  private clearing(near: readonly Passing[], about: Place, wish: number): number | undefined {
    const { dx, dy } = this.at(this.gone);
    const alongside = near.filter(({ vx, vy }) => {
      const speed = Math.hypot(vx, vy);
      return speed > AFOOT.stands && Math.abs(vx * dx + vy * dy) > AFOOT.along * speed;
    });
    const most = Math.min(AFOOT.sees, Math.max(AFOOT.stride, this.left));
    let best: number | undefined,
      least = Infinity;
    const here = (this.off - wish) / AFOOT.step;
    const caught = near.some((car) => endangers(car, this));
    // To either side of where they are now, but not to the far side of a car or of where it goes.
    for (const side of [1, -1]) {
      let i = side > 0 ? Math.ceil(here) : Math.floor(here);
      for (; Math.abs(i * AFOOT.step) <= AFOOT.aside; i += side) {
        const off = wish + i * AFOOT.step;
        const beside = this.beside(this.gone, off);
        if (near.some((car) => touches(car, beside, 0) || (!caught && endangers(car, beside))))
          break;
        // Nor through one in a bay.
        if (off && !fits(about, beside)) break;
        const cost = Math.abs(off - wish) + 0.6 * Math.abs(off - this.wants);
        if (cost >= least) continue;
        let clear = true;
        for (let on = 0; clear && on <= most; on += AFOOT.stride) {
          const p = this.beside(this.gone + on, off);
          clear =
            !near.some((car) => touches(car, p)) &&
            !alongside.some((car) => endangers(car, p)) &&
            (off === 0 || fits(about, p));
        }
        if (clear) [best, least] = [off, cost];
      }
    }
    return best;
  }

  /** The nearest place out of the way of the cars, for whoever is caught in it. */
  private refuge(near: readonly Passing[], about: Place): Point | undefined {
    for (let far = 0.4; far <= AFOOT.aside; far += 0.4)
      for (let i = 0; i < 16; i++) {
        const turn = (i * Math.PI) / 8;
        const p = { x: this.x + far * Math.cos(turn), y: this.y + far * Math.sin(turn) };
        const middle = { x: (p.x + this.x) / 2, y: (p.y + this.y) / 2 };
        if (near.some((car) => touches(car, p) || endangers(car, p))) continue;
        if (fits(about, p) && fits(about, middle)) return p;
      }
    return;
  }

  /** One step on, at a `pace`, to the right of their way by `wish` if there is room. */
  step(dt: number, pace: number, { ground, standing, cars }: About, wish = 0) {
    const close = ({ x, y }: Point) => Math.abs(x - this.x) + Math.abs(y - this.y) < REACH;
    this.squeezes = this.pinned > AFOOT.pinned ? AFOOT.squeezes : this.squeezes - dt;
    const near = this.squeezes > 0 ? [] : cars.filter(close);
    const about = { ground, standing: near.length || this.off ? standing.filter(close) : [] };
    const before = { x: this.x, y: this.y };
    let speed = this.there && !this.off ? 0 : pace;
    if (!near.length) this.wants = wish;
    else {
      const caught = near.filter((car) => endangers(car, this) || touches(car, this, 0));
      const off = this.clearing(near, about, wish);
      if (off !== undefined) this.wants = off;
      if (caught.length) {
        if (off === undefined || caught.some((car) => touches(car, this, 0))) {
          this.stepsBack(near, about, dt);
          this.turns(before, dt, pace);
          return;
        }
        speed = Math.max(speed, AFOOT.hurry);
      }
      // Not on before one that comes across, nor on into one that stands there.
      const ahead = [0.4, 0.9].map((on) => this.beside(this.gone + on, this.off));
      const stops =
        (!caught.length && ahead.some((p) => near.some((car) => endangers(car, p)))) ||
        ahead.some((p) => near.some((car) => touches(car, p, 0)));
      if (stops) this.waits = AFOOT.waits;
    }
    if (this.waits > 0) {
      this.waits -= dt;
      speed = 0;
    }
    const shift = AFOOT.shifts * dt;
    this.off += Math.max(-shift, Math.min(shift, this.wants - this.off));
    // Whoever is not where their way has them catches up with it first.
    const goal = this.beside(this.gone, this.off);
    if (Math.hypot(goal.x - this.x, goal.y - this.y) < 0.5)
      this.gone = Math.min(this.length, this.gone + speed * dt);
    const { x, y, dx, dy, corner } = this.at(this.gone);
    this.corner = corner;
    let to = this.beside(this.gone, this.off);
    // Round a corner their way itself is clear of the bays, not what is beside it.
    if (this.off && !fits(about, to)) to = { x, y };
    // Where a car keeps them from going they are still where they were.
    if (!this.moveTo(to, Math.max(1.3 * speed, AFOOT.shifts) * dt, near))
      this.off = (this.y - y) * dx - (this.x - x) * dy;
    this.turns(before, dt, pace);
  }

  private stepsBack(near: readonly Passing[], about: Place, dt: number) {
    const to = this.refuge(near, about);
    if (to) this.moveTo(to, AFOOT.back * dt, []);
    this.waits = AFOOT.waits;
  }

  /** So far towards a place at most, and never into a car: then false. */
  private moveTo({ x, y }: Point, most: number, near: readonly Passing[]): boolean {
    const far = Math.hypot(x - this.x, y - this.y);
    if (!far) return true;
    const share = Math.min(1, most / far);
    const p = { x: this.x + (x - this.x) * share, y: this.y + (y - this.y) * share };
    if (near.some((car) => touches(car, p, 0) && !touches(car, this, 0))) return false;
    this.x = p.x;
    this.y = p.y;
    return true;
  }

  /** They come to face the way they went, and their feet follow. */
  private turns({ x, y }: Point, dt: number, pace: number) {
    const far = Math.hypot(this.x - x, this.y - y);
    this.moves = far > 0.2 * pace * dt;
    this.stands = this.moves || this.there ? 0 : this.stands + dt;
    this.pinned = this.moves || this.there ? 0 : this.pinned + dt;
    if (!this.moves) {
      this.vx = this.vy = 0;
      return;
    }
    this.walked += far;
    const share = Math.min(1, dt / AFOOT.steers);
    this.vx += ((this.x - x) / dt - this.vx) * share;
    this.vy += ((this.y - y) / dt - this.vy) * share;
    this.faces(this.vx, this.vy, dt);
  }
  faces(dx: number, dy: number, dt: number) {
    const far = Math.hypot(dx, dy);
    if (!far) return;
    const to = Math.atan2(this.hx * dy - this.hy * dx, this.hx * dx + this.hy * dy);
    const turn = Math.max(-AFOOT.turns * dt, Math.min(AFOOT.turns * dt, to));
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    [this.hx, this.hy] = [this.hx * cos - this.hy * sin, this.hx * sin + this.hy * cos];
  }
}

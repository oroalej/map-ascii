/**
 * Between two answers of the simulation (ARCHITECTURE.md §6 "Gliding"): whoever moves is drawn a
 * little behind it, on the way from where one answer has them to where the next does, so they go
 * evenly however few the answers are and however late one comes.
 */
import type { FrameView } from './host';
import type { PersonLook } from './people';
import type { VisibleAgent } from './simulate';
import { MAX_STEP_S } from './config';

export const GLIDE = {
  /** The furthest behind the simulation, seconds. */
  maxLagS: 0.18,
  /**
   * Out of so many of the last answers, the one waited for longest says how far behind. Enough of
   * them that a hitch every few seconds is counted on, and doesn't hold everybody up again.
   */
  waits: 128,
  /** And this much more, seconds, for one a little later still. */
  spareS: 0.012,
  /** How long the clock takes to get to a new distance, seconds, and how much slower and faster. */
  settleS: 0.4,
  slower: 0.2,
  faster: 0.25,
  /** Steps asked for further apart than this are a stall: a step makes up for `MAX_STEP_S` of it. */
  stallS: 0.25,
  /** Whoever got further than this, meters and meters a second, didn't drive there. */
  hopM: 2,
  hopMps: 40,
} as const;

const METERS_PER_DEGREE = 111_320;
/** Per mover: lng and lat, and how far they go; a meter ahead and to the right; how far it turns. */
const STRIDE = 9;
type Eased = VisibleAgent & { people?: PersonLook[] };
/** Sets what goes from one value to another by itself: a walker's place in a group, a speed. */
type Part = (share: number) => void;

const between = (from: number, to: number, share: number) => from + (to - from) * share;

/**
 * Who shares an identity (the cars of a train) goes by their order. Only a line and a ball are
 * known without one.
 */
const keyOf = ({ inspectionId, drawSeed, line, prop }: VisibleAgent) =>
  inspectionId ?? drawSeed ?? (line ? 'line' : prop === 'ball' ? prop : undefined);

export class Glide {
  /** The answers from the last one reached on, and the clock: seconds of Life, less the stalls. */
  private answers: { view: FrameView; at: number }[] = [];
  private clock = 0;
  private seen = 0;
  private stalled = 0;
  private readonly waits = new Float64Array(GLIDE.waits);
  private waited = 0;
  private lag = 0;

  /** Whom the drawn poses belong to, in the same order as `view.agents`. */
  private shown: VisibleAgent[] = [];
  /** Whether `shown` is on its way to the next answer yet. */
  private paired = false;
  private movers: Eased[] = [];
  private poses = new Float64Array(256 * STRIDE);
  private parts: Part[] = [];
  /** How many degrees north a degree east is worth. */
  private wide = 1;

  /** The answer the picture has reached: as it came, and never changed. */
  get view(): FrameView | undefined {
    return this.answers[0]?.view;
  }

  /**
   * Its agents where they are drawn: the same objects, moved on, until the next answer is reached.
   * After that nobody touches them again.
   */
  get agents(): VisibleAgent[] {
    return this.shown;
  }

  clear() {
    this.answers.length = 0;
    this.show([]);
  }

  /** The host's latest answer, at `now` on Life's own clock (pause.ts `LifePause.time`). */
  accept(view: FrameView | undefined, now: number) {
    if (!view) {
      this.clear();
      return;
    }
    const last = this.answers.at(-1);
    if (last && last.view.agents === view.agents && last.view.at === view.at) {
      // Only what goes with them is new, such as the ground they may be seen on.
      if (last.view.cellGuard !== view.cellGuard) last.view = view;
      return;
    }
    const at = (view.at ?? now) - this.stalled;
    if (
      !last ||
      view.at === undefined ||
      last.view.at === undefined ||
      view.generation !== last.view.generation ||
      at <= last.at
    ) {
      // The first, or another city, season or event: as it is, at once.
      this.answers = [{ view, at }];
      this.clock = at;
      this.seen = now;
      this.show(view.agents);
      return;
    }
    const gap = at - last.at;
    const over = gap > GLIDE.stallS ? gap - MAX_STEP_S : 0;
    this.waits[this.waited++ % GLIDE.waits] = now - this.stalled - last.at - over;
    this.lag = Math.min(GLIDE.maxLagS, Math.max(...this.waits) + GLIDE.spareS);
    this.stalled += over;
    this.answers.push({ view, at: at - over });
  }

  /** Moves everyone on to `now`: never back, and never past the latest answer. */
  advance(now: number) {
    const { answers } = this;
    if (!answers.length) return;
    const dt = Math.max(0, now - this.seen);
    this.seen = now;
    const off = now - this.stalled - this.lag - this.clock - dt;
    const hurry = (off * dt) / GLIDE.settleS;
    const to = this.clock + dt + Math.min(GLIDE.faster * dt, Math.max(-GLIDE.slower * dt, hurry));
    this.clock = Math.max(this.clock, Math.min(answers.at(-1)!.at, to));
    let reached = 0;
    while (reached + 1 < answers.length && answers[reached + 1]!.at <= this.clock) reached++;
    if (reached) {
      answers.splice(0, reached);
      this.show(answers[0]!.view.agents);
    }
    const [from, next] = answers;
    if (!next) return;
    if (!this.paired) this.pair(from!.view.agents, next.view.agents, next.at - from!.at);
    this.move((this.clock - from!.at) / (next.at - from!.at));
  }

  private show(agents: VisibleAgent[]) {
    this.shown = agents;
    this.paired = false;
    this.movers.length = this.parts.length = 0;
  }

  /** Finds everyone in the next answer, `gap` seconds on. Who isn't there stays, and then is gone. */
  private pair(from: readonly VisibleAgent[], to: readonly VisibleAgent[], gap: number) {
    this.paired = true;
    const first = new Map<number | string, number>();
    const same = new Int32Array(to.length);
    for (let i = to.length - 1; i >= 0; i--) {
      const key = keyOf(to[i]!);
      if (key === undefined) continue;
      same[i] = first.get(key) ?? -1;
      first.set(key, i);
    }
    this.wide = Math.cos(((from[0]?.lat ?? 0) * Math.PI) / 180);
    const reach = Math.max(GLIDE.hopM, GLIDE.hopMps * gap) / METERS_PER_DEGREE;
    if (this.poses.length < from.length * STRIDE)
      this.poses = new Float64Array(from.length * STRIDE * 2);
    this.shown = from.slice();
    for (let i = 0; i < from.length; i++) {
      const agent = from[i]!;
      const key = keyOf(agent);
      const at = key === undefined ? undefined : first.get(key);
      if (at === undefined || at < 0) continue;
      first.set(key!, same[at]!);
      const next = to[at]!;
      if (next.kind !== agent.kind || next.vehicle !== agent.vehicle) continue;
      if (Math.hypot((next.lng - agent.lng) * this.wide, next.lat - agent.lat) > reach) continue;
      this.shown[i] = this.set(agent, next) ?? agent;
    }
  }

  /** A copy of `agent` to move towards `next`, if it has anywhere to go. */
  private set(agent: VisibleAgent, next: VisibleAgent): Eased | undefined {
    const { lng, lat, ahead, side } = agent;
    const { wide } = this;
    let turn = 0;
    if (ahead && next.ahead) {
      const [ax, ay] = [(ahead[0] - lng) * wide, ahead[1] - lat];
      const [bx, by] = [(next.ahead[0] - next.lng) * wide, next.ahead[1] - next.lat];
      // The short way round.
      turn = Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
      if (Math.abs(turn) < 1e-6) turn = 0;
    }
    const from = this.parts.length;
    const moved = { ...agent } as Eased;
    this.along(moved, next);
    if (next.lng === lng && next.lat === lat && !turn && this.parts.length === from) return;
    const { poses } = this;
    let at = this.movers.push(moved) * STRIDE - STRIDE;
    poses[at++] = lng;
    poses[at++] = lat;
    poses[at++] = next.lng - lng;
    poses[at++] = next.lat - lat;
    poses[at++] = ahead ? (ahead[0] - lng) * wide : 0;
    poses[at++] = ahead ? ahead[1] - lat : 0;
    poses[at++] = side ? (side[0] - lng) * wide : 0;
    poses[at++] = side ? side[1] - lat : 0;
    poses[at] = turn;
    if (ahead) moved.ahead = [ahead[0], ahead[1]];
    if (side) moved.side = [side[0], side[1]];
    return moved;
  }

  /** What else of `moved` is somewhere: its speed and wake, those who walk in it, a rope's points. */
  private along(moved: Eased, next: VisibleAgent) {
    for (const key of ['speed', 'wake'] as const) {
      const [from, to] = [moved[key], next[key]];
      if (from !== undefined && to !== undefined && from !== to)
        this.parts.push((share) => (moved[key] = between(from, to, share)));
    }
    const { people, line } = moved;
    if (people && next.people?.length === people.length)
      people.forEach(({ lateral, back }, i) => {
        const to = next.people![i]!;
        if (to.lateral === lateral && to.back === back) return;
        // They change places as the group turns, and so stay where they stand.
        if (moved.people === people) moved.people = people.slice();
        const look = (moved.people![i] = { ...people[i]! });
        this.parts.push((share) => {
          look.lateral = between(lateral, to.lateral, share);
          look.back = between(back, to.back, share);
        });
      });
    const to = next.line?.points;
    if (line && to?.length === line.points.length) {
      const points = line.points.map(([lng, lat]): [number, number] => [lng, lat]);
      const from = line.points;
      if (from.every(([lng, lat], i) => lng === to[i]![0] && lat === to[i]![1])) return;
      moved.line = { ...line, points };
      this.parts.push((share) => {
        for (let i = 0; i < points.length; i++) {
          points[i]![0] = between(from[i]![0], to[i]![0], share);
          points[i]![1] = between(from[i]![1], to[i]![1], share);
        }
      });
    }
  }

  /** Puts the movers so far, 0-1, on their way. */
  private move(share: number) {
    const { movers, poses, parts, wide } = this;
    for (let i = 0, at = 0; i < movers.length; i++, at += STRIDE) {
      const agent = movers[i]!;
      const { ahead, side } = agent;
      const lng = (agent.lng = poses[at]! + poses[at + 2]! * share);
      const lat = (agent.lat = poses[at + 1]! + poses[at + 3]! * share);
      const turn = poses[at + 8]! * share;
      const cos = turn ? Math.cos(turn) : 1,
        sin = turn ? Math.sin(turn) : 0;
      if (ahead) {
        const x = poses[at + 4]!,
          y = poses[at + 5]!;
        ahead[0] = lng + (x * cos - y * sin) / wide;
        ahead[1] = lat + x * sin + y * cos;
      }
      if (side) {
        const x = poses[at + 6]!,
          y = poses[at + 7]!;
        side[0] = lng + (x * cos - y * sin) / wide;
        side[1] = lat + x * sin + y * cos;
      }
    }
    for (const part of parts) part(share);
  }
}

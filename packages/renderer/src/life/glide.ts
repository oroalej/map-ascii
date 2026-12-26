/**
 * Between two answers of the simulation (ARCHITECTURE.md §6 "Gliding"): whoever moves is drawn a
 * little behind it, on the way from where one answer has them to where the next does, so they go
 * evenly however few the answers are and however late one comes.
 */
import { lerp } from '../math';
import type { FrameView } from './host';
import type { PersonLook } from './people';
import type { VisibleAgent } from './simulate';
import { MAX_STEP_S } from './config';

export const GLIDE = {
  /** The furthest behind the simulation, seconds. */
  maxLagS: 0.3,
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
  /** How long whoever was held takes to get to where the simulation stopped them, seconds. */
  returnS: 0.8,
} as const;

const METERS_PER_DEGREE = 111_320;
/** Per mover: lng and lat, and how far they go; a meter ahead and to the right; how far it turns. */
const STRIDE = 9;
type Eased = VisibleAgent & { people?: PersonLook[] };
/** Sets what goes from one value to another by itself: a walker's place in a group, a speed. */
type Part = (share: number) => void;

/** Only a line and a ball are known without an identity. */
const keyOf = ({ inspectionId, drawSeed, line, prop }: VisibleAgent) =>
  inspectionId ?? drawSeed ?? (line ? 'line' : prop === 'ball' ? prop : undefined);

/**
 * Who of `to` each of a list is, asked for one after the other. Who shares an identity (the cars of
 * a train) goes by their order.
 */
const finder = (to: readonly VisibleAgent[]) => {
  const first = new Map<number | string, number>();
  const same = new Int32Array(to.length);
  for (let i = to.length - 1; i >= 0; i--) {
    const key = keyOf(to[i]!);
    if (key === undefined) continue;
    same[i] = first.get(key) ?? -1;
    first.set(key, i);
  }
  return (agent: VisibleAgent) => {
    const key = keyOf(agent);
    const at = key === undefined ? undefined : first.get(key);
    if (at === undefined || at < 0) return;
    first.set(key!, same[at]!);
    return to[at]!;
  };
};

type Place = Pick<VisibleAgent, 'lng' | 'lat' | 'ahead' | 'side'>;
/** Whom the pointer holds: where all of that identity were drawn, and since when they are let go. */
type Stay = { id: number; places: Place[]; since?: number };
type Point = [number, number];
const mixed = (from: Point | undefined, to: Point | undefined, share: number): Point | undefined =>
  from && to ? [lerp(from[0], to[0], share), lerp(from[1], to[1], share)] : from;

/** An answer with whom it is about kept there, or part of the way back; none once that is over. */
const keep = (view: FrameView, at: number, { id, places, since = Infinity }: Stay) => {
  const left = Math.min(1, 1 - (at - since) / GLIDE.returnS);
  if (left <= 0) return;
  const share = left * left * (3 - 2 * left);
  let next = 0,
    far = 0;
  const agents = view.agents.map((agent) => {
    const place = agent.inspectionId === id ? places[next++] : undefined;
    if (!place) return agent;
    const { lng, lat, ahead, side } = agent;
    far = Math.max(far, Math.abs(place.lng - lng), Math.abs(place.lat - lat));
    return {
      ...agent,
      lng: lerp(lng, place.lng, share),
      lat: lerp(lat, place.lat, share),
      ahead: mixed(ahead, place.ahead, share),
      side: mixed(side, place.side, share),
      // Nobody blinks in the pointer's hold.
      ...(agent.flash !== undefined && { flash: undefined }),
    };
  });
  // Further than they can have been ahead: the simulation doesn't hold them after all.
  if (far * METERS_PER_DEGREE < GLIDE.hopMps * GLIDE.maxLagS) return { ...view, agents };
};

/** Whether two lists have the same agents, one after the other, wherever they are by now. */
export const sameOrder = (a: readonly VisibleAgent[], b: readonly VisibleAgent[]) =>
  a.length === b.length && a.every((agent, i) => keyOf(agent) === keyOf(b[i]!));

/**
 * The `drawn` list as the cells take it, with whoever joined the answer's agents after them: those are
 * back where the `answer` has them, or they would move on while the cells stay.
 */
export const asAnswered = (drawn: readonly VisibleAgent[], answer: readonly VisibleAgent[]) =>
  drawn.map((agent, i): VisibleAgent => {
    const from = answer[i];
    if (!from) return agent;
    const { lng, lat, ahead, side } = from;
    return { ...agent, lng, lat, ahead, side };
  });

export class Glide {
  /** The answers from the last one reached on, and the clock: seconds of Life, less the stalls. */
  private answers: { view: FrameView; at: number }[] = [];
  private clock = 0;
  private seen = 0;
  private stalled = 0;
  private readonly waits = new Float64Array(GLIDE.waits);
  private waited = 0;
  private lag = 0;
  /** The latest answer as it came. */
  private latest: FrameView | undefined;
  private stays: Stay[] = [];
  private held: number | undefined;

  /** Whom the drawn poses belong to, in the same order as `view.agents`. */
  private shown: VisibleAgent[] = [];
  /** Whether `shown` is on its way to the next answer yet. */
  private paired = false;
  private movers: Eased[] = [];
  private poses = new Float64Array(256 * STRIDE);
  private parts: Part[] = [];
  /** How many degrees north a degree east is worth. */
  private wide = 1;
  private pace = 0;

  /** How fast the fastest of them goes, meters a second. */
  get fastest() {
    return this.pace;
  }

  /** The answer the picture has reached: as it came but for whom `hold` keeps, and never changed. */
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

  /** The simulation's own clock (`FrameView.signalClock`) where they are drawn, between two answers. */
  get drawnClock(): number | undefined {
    const [from, next] = this.answers;
    if (!from || !next) return from?.view.signalClock;
    const share = Math.max(0, (this.clock - from.at) / (next.at - from.at));
    return lerp(from.view.signalClock, next.view.signalClock, share);
  }

  clear() {
    this.answers.length = this.stays.length = 0;
    this.latest = this.held = undefined;
    this.pace = 0;
    this.show([]);
  }

  /** The host's latest answer, at `now` on Life's own clock (pause.ts `LifePause.time`). */
  accept(view: FrameView | undefined, now: number) {
    if (!view) {
      this.clear();
      return;
    }
    const last = this.answers.at(-1),
      { latest } = this;
    this.latest = view;
    if (last && latest?.agents === view.agents && latest.at === view.at) {
      // Only what goes with them is new, such as the ground they may be seen on.
      if (latest.cellGuard !== view.cellGuard) last.view = { ...view, agents: last.view.agents };
      return;
    }
    const known = latest?.generation === view.generation ? latest?.at : undefined;
    if (last && known !== undefined && view.at === known) {
      // A command, or the clock stands: others may be there, and whoever was goes on from where
      // they are drawn.
      const seen = this.stay(view, last.at);
      const drawn = finder(this.shown);
      const signalClock = this.drawnClock ?? seen.signalClock;
      this.answers = [{ view: seen, at: last.at }];
      if (this.clock < last.at)
        this.answers.unshift({
          view: {
            ...{ ...seen, signalClock },
            agents: seen.agents.map((agent) => drawn(agent) ?? agent),
          },
          at: this.clock,
        });
      this.show(this.answers[0]!.view.agents);
      return;
    }
    const at = (view.at ?? now) - this.stalled;
    if (!last || view.at === undefined || known === undefined || at <= last.at) {
      // The first, or another city, season or event: as it is, at once.
      this.stays.length = 0;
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
    this.answers.push({ view: this.stay(view, at - over), at: at - over });
  }

  /**
   * Keeps whoever has this `id` where they are drawn, until it is asked for another or none: the
   * simulation, which is ahead, stops them further on. They go there once they are let go.
   */
  hold(id: number | undefined) {
    const last = this.answers.at(-1);
    // Without a time they are drawn right where the simulation has them.
    if (id === this.held || !last || last.view.at === undefined) return;
    this.held = id;
    for (const stay of this.stays) stay.since ??= last.at;
    if (id === undefined) return;
    const places = this.shown
      .filter(({ inspectionId }) => inspectionId === id)
      .map(({ lng, lat, ahead, side }) => ({
        lng,
        lat,
        ahead: mixed(ahead, ahead, 0),
        side: mixed(side, side, 0),
      }));
    if (!places.length) return;
    const stay = { id, places };
    this.stays = [...this.stays.filter((stay) => stay.id !== id), stay];
    for (const answer of this.answers)
      answer.view = keep(answer.view, answer.at, stay) ?? answer.view;
    this.show(this.answers[0]!.view.agents);
    this.advance(this.seen);
  }

  /** Whoever was picked up doesn't go back to where they were held. */
  forget(id: number) {
    this.stays = this.stays.filter((stay) => stay.id !== id);
  }

  /** An answer with those who are held where they are, or on their way back from there. */
  private stay(view: FrameView, at: number): FrameView {
    this.stays = this.stays.filter((stay) => {
      const kept = keep(view, at, stay);
      if (kept) view = kept;
      return !!kept;
    });
    return view;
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
    const find = finder(to);
    this.wide = Math.cos(((from[0]?.lat ?? 0) * Math.PI) / 180);
    const reach = Math.max(GLIDE.hopM, GLIDE.hopMps * gap) / METERS_PER_DEGREE;
    if (this.poses.length < from.length * STRIDE)
      this.poses = new Float64Array(from.length * STRIDE * 2);
    this.shown = from.slice();
    let most = 0;
    for (let i = 0; i < from.length; i++) {
      const agent = from[i]!;
      const next = find(agent);
      if (!next) continue;
      if (next.kind !== agent.kind || next.vehicle !== agent.vehicle) continue;
      const far = Math.hypot((next.lng - agent.lng) * this.wide, next.lat - agent.lat);
      // A kite that dives in a gust is as fast as that, and stays on its string.
      if (far > reach && !agent.kite) continue;
      most = Math.max(most, far);
      this.shown[i] = this.set(agent, next) ?? agent;
    }
    this.pace = (most * METERS_PER_DEGREE) / gap;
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

  /**
   * What else of `moved` is somewhere: its speed and wake, how far they are with their work, how far
   * its lights are with blinking (they are lit or not by that, never half), a kite's hand, a boom's
   * basket, an excavator's bucket, those who walk in it, a rope's points.
   */
  private along(moved: Eased, next: VisibleAgent) {
    for (const key of ['speed', 'wake', 'worked', 'flash'] as const) {
      const [from, to] = [moved[key], next[key]];
      if (key === 'worked' && moved.work !== next.work) continue;
      if (from !== undefined && to !== undefined && from !== to)
        this.parts.push((share) => (moved[key] = lerp(from, to, share)));
    }
    // What a wheel does to a pothole is known on the way there, and starts right as it gets there.
    const hit = next.works?.hit;
    if (hit && moved.works && !moved.works.hit) {
      moved.works = { ...moved.works, hit };
      this.parts.push(() => {});
    }
    const { people, line, kite, boom } = moved;
    const [near, far] = [kite?.off, next.kite?.off];
    if (near !== undefined && far !== undefined && near !== far) {
      const flown = (moved.kite = { ...kite! });
      this.parts.push((share) => (flown.off = lerp(near, far, share)));
    }
    const [tip, there] = [boom?.to, next.boom?.to];
    if (tip && there && (tip[0] !== there[0] || tip[1] !== there[1])) {
      const swung = (moved.boom = { ...boom! });
      this.parts.push((share) => (swung.to = mixed(tip, there, share)!));
    }
    const { arm } = moved,
      digs = next.arm;
    if (arm && digs && (arm.to[0] !== digs.to[0] || arm.to[1] !== digs.to[1])) {
      const swung = (moved.arm = { ...arm });
      this.parts.push((share) => {
        swung.to = mixed(arm.to, digs.to, share)!;
        swung.high = lerp(arm.high, digs.high, share);
      });
    }
    if (people && next.people?.length === people.length)
      people.forEach(({ lateral, back }, i) => {
        const to = next.people![i]!;
        if (to.lateral === lateral && to.back === back) return;
        // They change places as the group turns, and so stay where they stand.
        if (moved.people === people) moved.people = people.slice();
        const look = (moved.people![i] = { ...people[i]! });
        this.parts.push((share) => {
          look.lateral = lerp(lateral, to.lateral, share);
          look.back = lerp(back, to.back, share);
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
          points[i]![0] = lerp(from[i]![0], to[i]![0], share);
          points[i]![1] = lerp(from[i]![1], to[i]![1], share);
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

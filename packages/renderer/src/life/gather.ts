/**
 * When palay lies out to dry along the roads, and when it is brought in (SPEC.md §4): swept into a
 * heap under a tarp before a shower, raked out again once the ground has dried a little, and the same
 * without a hurry at the end of the day and in the morning. One number says how far a strip has come,
 * for the ground (drawings/streets.ts) and for the people at it (fields/crews/drying.ts).
 *
 * It is a sum over the clock and the showers that are due, so everybody sees the same. Only what the
 * visitor does is remembered: another wind from the menu, and rain out of a little cloud of theirs.
 */
import { ramp } from './sky';
import type { Cloudburst } from './cloudburst';
import type { PalayFixture } from './fixtures';
import { PALAY_SHOW_SHARE } from './config';
import { PALAY_STRIP } from './palay';
import type { Downpour } from './showers';

/** Why they start: rain, or the time of the day. */
export const PACES = {
  rain: {
    /** From the first stroke to the tarp's last stone, and until all is raked out again, s. */
    gather: 30,
    spread: 40,
    /** How long they need to get there before the tarp comes off, s. */
    comes: 13,
    /** So long after another, at most, one strip starts than the next, s. */
    apart: 6,
  },
  day: { gather: 150, spread: 170, comes: 12, apart: 600 },
} as const;
export type Pace = keyof typeof PACES;
export const GATHER = {
  /** They see the clouds come, and start so long before the first drop, s; the first strip does. */
  lead: 21,
  /** How long after the last drop the ground is dry enough, s. */
  dries: 40,
  /** The same after a little cloud of the visitor's own, s. */
  driesLocal: 12,
  /** At the end of the day the first strip is begun so long before the hour, s. */
  early: 600,
  /** Between two showers so close to each other, s, nobody rakes it out. */
  brief: 90,
} as const;

/** A stretch of time in which the palay is not to lie out, shared seconds, and what for. */
export type Spell = { from: number; to: number; starts: Pace; ends: Pace };

/** How a strip lies, and since when. */
export type Gathered = {
  /** 0 spread out to dry, 1 in a heap under its tarp. */
  share: number;
  /** Whether it is brought in, or is in; otherwise it is raked out, or out. */
  inward: boolean;
  /** Since when, shared seconds (-Infinity: for as long as anyone knows), and from which share. */
  since: number;
  base: number;
  pace: Pace;
  /** Some of it stands beside the heap in sacks: the day is over, not only the sun gone. */
  sacks: boolean;
  /** What went on before that; where they only hurry from then on, with what was before it, too. */
  before: Gathered | undefined;
};
const OUT: Gathered = {
  share: 0,
  inward: false,
  since: -Infinity,
  base: 0,
  pace: 'day',
  sacks: false,
  before: undefined,
};
const IN: Gathered = { ...OUT, share: 1, inward: true, base: 1 };

/** How far it has come at a time of what goes on. */
export function shareAt({ inward, since, base, pace }: Gathered, time: number): number {
  const { gather, spread, comes } = PACES[pace];
  if (since === -Infinity) return base;
  return inward
    ? Math.min(1, base + (time - since) / gather)
    : Math.max(0, base - Math.max(0, time - since - comes) / spread);
}
/** When it comes to a share: at once if it is past that already. */
export function whenAt({ inward, since, base, pace }: Gathered, share: number): number {
  const { gather, spread, comes } = PACES[pace];
  return inward
    ? since + Math.max(0, share - base) * gather
    : since + comes + Math.max(0, base - share) * spread;
}

/** Something of a strip's own, 0-1: its slot's hash already says how often it is in use. */
export const ownOf = ({ hash }: Pick<PalayFixture, 'hash'>) => (hash * 977) % 1;

/**
 * How a strip with this of its `own` lies at a `time`. The `spells` are in the order they start; two
 * that meet, or nearly, are one, and rain makes them hurry with what they began at their ease.
 */
export function gatheredAt(spells: readonly Spell[], own: number, time: number): Gathered {
  let now = OUT;
  /** What of them runs together, whether a night is in it, and from when on they hurry. */
  let open: (Spell & { sacks: boolean; hurry: number }) | undefined;
  const turn = (inward: boolean, since: number, pace: Pace, sacks: boolean) => {
    if (since > time) return false;
    const base = since === -Infinity ? +inward : shareAt(now, since);
    // Only what went on right before is of any use to those who are still on their way.
    const before = inward && now.inward ? now : { ...now, before: undefined };
    now = { share: base, inward, since, base, pace, sacks, before };
    return true;
  };
  const close = () => {
    if (!open) return true;
    const { from, to, starts, ends, sacks, hurry } = open;
    if (!turn(true, from, starts, sacks)) return false;
    // Under its tarp there is nothing left to hurry for.
    if (shareAt(now, hurry) < COVERED && !turn(true, hurry, 'rain', sacks)) return false;
    return turn(false, to, ends, sacks);
  };
  for (const { from, to, starts, ends } of spells) {
    const [begins, over] = [from + own * PACES[starts].apart, to + own * PACES[ends].apart];
    const sacks = starts === 'day';
    if (open && begins <= open.to + GATHER.brief) {
      // In the evening each strip has its own time, and the rain may be there before that.
      if (begins < open.from) Object.assign(open, { from: begins, starts });
      else if (starts === 'rain' && open.starts === 'day')
        open.hurry = Math.min(open.hurry, begins);
      // Rain that nobody knows the end of is no reason to pack up before the evening.
      open.sacks ||= sacks && (open.to < Infinity || begins <= time);
      if (over > open.to) Object.assign(open, { to: over, ends });
      continue;
    }
    if (!close()) return { ...now, share: shareAt(now, time) };
    open = { from: begins, to: over, starts, ends, sacks, hurry: Infinity };
  }
  close();
  return { ...now, share: shareAt(now, time) };
}

/** What of all that is done at which share: they run there, sweep, and then pull the tarp over it. */
const STAGES = { sweep: [0.22, 0.74], tarp: [0.79, 0.94] } as const;
export const SWEPT = STAGES.sweep[1],
  COVERED = STAGES.tarp[1];
/** How far the grain is drawn together, 0-1, and how far the tarp is pulled over it. */
export function sweepOf(share: number): number {
  const at = ramp(share, ...STAGES.sweep);
  return at * at * (3 - 2 * at);
}
export const tarpOf = (share: number) => ramp(share, ...STAGES.tarp);

/** The heap in the middle of a strip: half its length as a share of the strip's and at least, m. */
export const HEAP = { share: 0.16, least: 2.4, wide: 1.15, tarp: 0.45 } as const;
export const heapOf = (length: number) => Math.max(HEAP.least, HEAP.share * length);
/** How far from a strip's middle its grain ends, m. */
export const edgeOf = (length: number, share: number) =>
  length / 2 + (heapOf(length) - length / 2) * sweepOf(share);
/** From which end of a strip the tarp is pulled over: -1 where it starts, 1 where it ends. */
export const pulledFrom = (own: number): 1 | -1 => (own < 0.5 ? -1 : 1);

/** Whoever rakes a strip, up it and down it, a lane at a time. */
export const RAKE = {
  /** m/s; and s to step over into the next lane at either end. */
  speed: 0.55,
  turn: 4,
  /** The lanes' middles, m beside the strip's, and how far from its ends they turn. */
  lanes: [-0.95, 0.05, 1],
  inset: 1.2,
  /** How far behind them the rake is, m. */
  behind: 1.5,
} as const;
export type Raked = {
  /** m along the strip and beside its middle, and which way they go. */
  x: number;
  y: number;
  way: 1 | -1;
  /** How far they have stepped over into the next lane at the end of one, 0-1, and to which side. */
  over: number;
  side: 1 | -1;
  /** How far into their round they are, s, which tells the ground how fresh each lane is. */
  at: number;
};
/** Where they are so many seconds after they began. */
export function rakeAt(length: number, seconds: number): Raked {
  const { speed, turn, lanes, inset } = RAKE;
  const run = length - 2 * inset;
  const leg = run / speed + turn;
  // Up on one lane and down on the next: with an odd number of them that is two times round.
  const round = leg * lanes.length * 2;
  const at = ((seconds % round) + round) % round;
  const which = Math.floor(at / leg);
  const since = at - which * leg;
  const way = which & 1 ? -1 : 1;
  const along = Math.min(1, (since * speed) / run);
  const over = ramp(since, run / speed, leg);
  const [from, to] = [lanes[which % lanes.length]!, lanes[(which + 1) % lanes.length]!];
  return {
    x: inset + (way > 0 ? along : 1 - along) * run,
    y: from + (to - from) * over * over * (3 - 2 * over),
    way,
    over,
    side: to > from ? 1 : -1,
    at,
  };
}
/** Where the raking is on a strip that lies out: nowhere while there is still something to spread. */
export function rakedAt(
  { hash, length }: Pick<PalayFixture, 'hash' | 'length'>,
  now: Gathered,
  time: number,
): Raked | undefined {
  if (now.inward || now.share > 0) return undefined;
  // Without a beginning that anyone knows, each strip is at another place.
  return rakeAt(length, now.since === -Infinity ? time + hash * 1e4 : time - whenAt(now, 0));
}

/** A place on a strip on the map: m along it from its start, and m beside it, away from the road. */
export function stripAt(
  { from, to, across, length }: Pick<PalayFixture, 'from' | 'to' | 'across' | 'length'>,
  [x, y]: readonly [number, number],
): [number, number] {
  const place = (axis: 0 | 1) =>
    from[axis] + ((to[axis] - from[axis]) * x) / length + (across[axis] - from[axis]) * y;
  return [place(0), place(1)];
}
/** The other way round. */
export function onStrip(
  { from, to, across, length }: Pick<PalayFixture, 'from' | 'to' | 'across' | 'length'>,
  at: readonly [number, number],
): [number, number] {
  const [ax, ay] = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
  const [bx, by] = [across[0] - from[0], across[1] - from[1]];
  const [px, py] = [at[0] - from[0], at[1] - from[1]];
  const area = ax * by - ay * bx;
  return [(px * by - py * bx) / area, (ax * py - ay * px) / area];
}
/** Whether a little cloud of the visitor's rains on some of a strip. */
const rainedOn = (strip: PalayFixture, bursts: readonly Cloudburst[]) =>
  bursts.some(({ at, radiusM, rain }) => {
    if (rain < 0.05) return false;
    const [x, y] = onStrip(strip, at);
    const past = Math.max(-x, x - strip.length, 0);
    return Math.hypot(past, Math.max(0, Math.abs(y) - PALAY_STRIP.width / 2)) < radiusM;
  });

/** What the strips go by in a frame. */
export type PalaySky = {
  /** The share of the harvest's palay that dries now (`harvestAt`). */
  drying: number;
  /** Shared seconds, or none where nothing may move: then all of it is as it ends up. */
  time: number | undefined;
  weather: 'live' | 'storm' | 'dry';
  /** On a live wind: this day's showers, and the next one. */
  showers: readonly Downpour[];
  /** Whether it is a time of the day for palay to be out. */
  out: boolean;
  /** When that starts and ends, h, and the city's midnight, shared s: while the map shows the real hour. */
  hours: readonly [number, number];
  midnight: number | undefined;
  bursts: readonly Cloudburst[];
};

const DAY = 24 * 60 * 60;
const spell = (from: number, to: number, pace: Pace): Spell => ({
  from,
  to,
  starts: pace,
  ends: pace,
});
/** What brings the palay in under a sky, in the order it does. */
function skySpells({ weather, showers }: PalaySky): Spell[] {
  if (weather === 'storm') return [spell(-Infinity, Infinity, 'rain')];
  if (weather === 'dry') return [];
  return showers.map(({ from, to }) => spell(from - GATHER.lead, to + GATHER.dries, 'rain'));
}
/** The nights round the city's day. */
const nightsOf = (midnight: number, [start, end]: readonly [number, number]): Spell[] =>
  [-1, 0, 1].map((day) => {
    const noon = midnight + day * DAY;
    return spell(noon + end * 3600 - GATHER.early, noon + DAY + start * 3600, 'day');
  });

/** Of what is long over only the last matters, for whoever has raked the palay since then. */
const LATELY = 900;
function lately(spells: readonly Spell[], time: number): Spell[] {
  const over = spells.filter(({ to }) => to <= time - LATELY);
  const last = over.reduce<Spell | undefined>((a, b) => (a && a.to > b.to ? a : b), undefined);
  return spells
    .filter((spell) => spell === last || spell.to > time - LATELY)
    .sort((a, b) => a.from - b.from);
}

/** The strips as they are in each frame (`PalayFixture.now`). */
export class Gathering {
  /** What was before the visitor last changed the weather, and when that was. */
  private past: readonly Spell[] = [];
  private changed = -Infinity;
  private current: readonly Spell[] = [];
  private weather: PalaySky['weather'] | undefined;
  /** What the hours go by: the clock, or an hour somebody chose. */
  private day = '';
  /** The visitor's own rain, by the strips' hashes. */
  private own = new Map<number, Spell[]>();

  /** Those in use have a `now` after this, and the others none. Without a `sky` none are. */
  update(strips: readonly PalayFixture[], sky: PalaySky | undefined): void {
    const share = (sky?.drying ?? 0) * PALAY_SHOW_SHARE;
    const spells = sky && this.spells(sky);
    for (const strip of strips) {
      const { time } = sky ?? {};
      if (!sky || strip.hash >= share) strip.now = undefined;
      else if (!spells || time === undefined)
        strip.now = sky.weather === 'storm' || !sky.out ? { ...IN, sacks: !sky.out } : OUT;
      else strip.now = gatheredAt(this.with(strip, sky.bursts, spells, time), ownOf(strip), time);
      strip.raked = strip.now && time !== undefined ? rakedAt(strip, strip.now, time) : undefined;
    }
  }

  /** All that brings the palay in, or none where nothing goes by time. */
  private spells(sky: PalaySky): Spell[] | undefined {
    const { time, weather, midnight, hours, out } = sky;
    const day = time === undefined ? 'still' : midnight === undefined ? `${out}` : 'clock';
    if (day !== this.day) {
      // At another hour everything is as it is then, as the light is.
      Object.assign(this, { day, past: [], current: [], changed: -Infinity, weather });
      this.own.clear();
    }
    if (time === undefined) return undefined;
    if (weather !== this.weather) {
      const until = time + GATHER.dries;
      this.past = [
        ...this.past,
        ...this.current
          .filter(({ from, to }) => from < time && to > this.changed)
          .map((was) => ({ ...was, from: Math.max(was.from, this.changed), to: Math.min(was.to, until) })), // prettier-ignore
      ].slice(-4);
      this.changed = time;
      this.weather = weather;
    }
    this.current = skySpells(sky);
    const since = this.current
      .filter(({ to }) => to > this.changed)
      .map((now) => (now.from < this.changed ? { ...now, from: this.changed } : now));
    const nights =
      midnight !== undefined
        ? nightsOf(midnight, hours)
        : out
          ? []
          : [spell(-Infinity, Infinity, 'day')];
    return lately([...this.past, ...since, ...nights], time);
  }

  /** The same with the rain of the visitor's little clouds on a strip. */
  private with(
    strip: PalayFixture,
    bursts: readonly Cloudburst[],
    spells: Spell[],
    time: number,
  ): readonly Spell[] {
    let own = this.own.get(strip.hash);
    const last = own?.at(-1);
    if (bursts.length && rainedOn(strip, bursts)) {
      // Their own strip has nobody to wait for.
      const from = time - ownOf(strip) * PACES.rain.apart;
      if (!own) this.own.set(strip.hash, (own = []));
      if (last && last.to >= time) last.to = Infinity;
      else own.push(spell(from, Infinity, 'rain'));
      if (own.length > 3) own.shift();
    } else if (last?.to === Infinity) last.to = time + GATHER.driesLocal;
    return own ? [...spells, ...own].sort((a, b) => a.from - b.from) : spells;
  }
}

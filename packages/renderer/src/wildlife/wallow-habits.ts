/**
 * What a carabao does that lies in the water or the mud (wildlife/wallow.ts): it breathes and dozes,
 * flicks an ear, looks round, and heaves itself about, by itself or because it was clicked. Most of it
 * follows from the clock alone; the rest is kept in here.
 */
import { drawSeedOf, sample } from '../life/exhaust';
import { between } from '../touch/ink';
import type { Lying } from './wallow-look';
import type { Bather } from './wallow-sites';

/**
 * At rest: breaths a second; how far one drifts in the water, m, and how long that takes, s; and
 * every how many s an ear or the tail flicks, and for how long, s.
 */
const RESTS = { breath: 0.32, drift: 0.1, sways: [10, 15], flick: 5.5, flicks: 0.32 } as const;
/** It looks round by itself in some of the spells of so many s, for so long, s. */
const GLANCE = { every: 19, share: 0.55, lasts: [1.6, 3.4] } as const;
/**
 * The cursor: how much further than it has to come it may go again; how far to a side it is before
 * the head turns there, and from where on it is behind, radians; and how fast that turns, 0 straight
 * ahead to 1 all the way, 1/s.
 */
const HEED = { leaves: 1.25, aside: 0.45, behind: 2.8, turns: 1.1 } as const;
/** By itself it heaves every so often, s, for so long, s, and with so much of a splash, 0-1. */
const HEAVE = { every: [20, 45], seconds: 0.9, size: [0.08, 0.22] } as const;
/**
 * A click: how big a splash it is; for how long it heaves, s, and how often it then tosses its head,
 * and how long each takes, s; and after how long it snorts, s. Clicked again within `settles` s, it
 * rolls right over, which takes so long, s, and there is one more splash as it comes `down`, s; but
 * within `same` s it is still the last click.
 */
const POKE = {
  size: 0.78,
  heaves: 0.8,
  tosses: 3,
  toss: 0.34,
  snort: 0.55,
  settles: 3.4,
  rolls: 1.5,
  down: 0.65,
  same: 0.35,
} as const;
/** The others in the herd look at whoever splashes for so long, s. */
const STARE = [1.8, 3.2] as const;
/** For so long the last of a splash is seen, s (wildlife/wallow-look.ts). */
const LASTS = 6;

/** What each step of the drawing is (`VisibleAgent.bathes`). */
export const Step = { rests: 0, laps: 1, flicks: 2, left: 3, right: 4, heaves: 5 } as const;

/** Meters east and north of the middle of the herd. */
export type Spot = readonly [number, number];
/** `lying`: how it lay as it began. One that is `asked` for answers a click. */
type Splash = { since: number; size: number; seed: number; asked: boolean; lying: Lying };
/** What is heard of it, and whether it answers a click. */
export type Heard = (kind: 'flop' | 'snort', asked: boolean) => void;

const TURN = 2 * Math.PI;
/** How far it is to turn from one way to another, -π to π. */
const turnTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export class Habits {
  readonly drawSeed: number;
  splashes: Splash[] = [];
  private readonly seed: number;
  /** Which way it lies, radians from east to north; and since when it rolls over, and to which side. */
  private way: number;
  private rolls: { since: number; side: 1 | -1 } | undefined;
  /** How far its head is turned, -1 to its right, 1 to its left; and whether that is to the cursor. */
  private head = 0;
  private heeds = false;
  /** Something else that it looks at, and until when. */
  private stares: { at: Spot; until: number } | undefined;
  /** When it next heaves by itself, and how many times it has; and when it is to snort. */
  private next: number;
  private heaves = 0;
  private snorts = Infinity;

  /** It is in the middle of its doze. In the water it drifts a little to and fro. */
  constructor(
    { seed, way }: Bather,
    private readonly at: Spot,
    private readonly drifts: boolean,
    clock: number,
  ) {
    this.seed = seed;
    this.drawSeed = drawSeedOf(seed, 0);
    this.way = way;
    this.next = clock + HEAVE.every[1] * sample(seed, 0, 283);
  }

  /** What it is like, which never changes. */
  own(tag: number, range: readonly [number, number] = [0, 1]): number {
    return between(range, sample(this.seed, 0, tag));
  }
  /** For each spell of `every` s: how far into it one is, s, and dice for it. */
  spell(clock: number, every: number, tag: number) {
    const at = clock / every + this.own(tag);
    const turn = Math.floor(at);
    return { into: (at - turn) * every, dice: (i: number) => sample(this.seed, turn, tag + i) };
  }

  /** Slow to start to roll over, and slow to stop. */
  wayAt(clock: number): number {
    if (!this.rolls) return this.way;
    const { since, side } = this.rolls;
    const t = Math.min(1, (clock - since) / POKE.rolls);
    return this.way + side * Math.PI * t * t * (3 - 2 * t);
  }
  placeAt(clock: number): Spot {
    if (!this.drifts) return this.at;
    const sway = TURN * (clock / this.own(280, RESTS.sways) + this.own(281));
    const [x, y] = this.at;
    return [x + RESTS.drift * Math.sin(sway), y + 0.6 * RESTS.drift * Math.sin(0.7 * sway + 1)];
  }
  lyingAt(clock: number): Lying {
    const [x, y] = this.placeAt(clock);
    return { east: x, south: -y, way: -this.wayAt(clock) };
  }
  /** Whether it is done with what a click did to it. */
  settled(clock: number): boolean {
    return !this.splashes.some(({ asked, since }) => asked && clock - since < POKE.settles);
  }

  /**
   * A frame, `dt` s after the last one, with the cursor there, if anywhere, and how close to it that
   * has to be to be looked at, m.
   */
  live(clock: number, dt: number, cursor: Spot | undefined, reach: number, heard: Heard) {
    if (this.rolls && clock - this.rolls.since >= POKE.rolls) {
      this.way = turnTo(0, this.way + Math.PI);
      this.rolls = undefined;
    }
    if (this.splashes.length)
      this.splashes = this.splashes.filter(({ since }) => clock - since < LASTS);
    if (clock >= this.snorts) {
      this.snorts = Infinity;
      heard('snort', true);
    }
    if (clock >= this.next && this.settled(clock)) {
      this.splash(clock, between(HEAVE.size, sample(this.seed, this.heaves, 284)), false);
      heard('flop', false);
    }
    const most = HEED.turns * dt;
    const wants = this.looks(clock, cursor, reach) - this.head;
    this.head += Math.max(-most, Math.min(most, wants));
  }
  /** Where it wants its head: -1 to its right, 1 to its left, 0 straight ahead. */
  private looks(clock: number, cursor: Spot | undefined, reach: number): number {
    const { at, head, stares } = this;
    const near = cursor && Math.hypot(cursor[0] - at[0], cursor[1] - at[1]);
    this.heeds = near !== undefined && near < reach * (this.heeds ? HEED.leaves : 1);
    const goal = this.heeds ? cursor : stares && clock < stares.until ? stares.at : undefined;
    if (goal) {
      const aside = turnTo(this.wayAt(clock), Math.atan2(goal[1] - at[1], goal[0] - at[0]));
      if (Math.abs(aside) < HEED.aside) return 0;
      // What is right behind it, it looks at over the shoulder it was looking over.
      return Math.sign(Math.abs(aside) > HEED.behind && head ? head : aside);
    }
    const { into, dice } = this.spell(clock, GLANCE.every, 285);
    if (dice(1) >= GLANCE.share) return 0;
    const from = dice(2) * (GLANCE.every - GLANCE.lasts[1]);
    if (into < from || into >= from + between(GLANCE.lasts, dice(3))) return 0;
    return dice(4) < 0.5 ? -1 : 1;
  }

  /** What it is seen to do: a `Step`. */
  stepAt(clock: number): number {
    const last = this.splashes.at(-1);
    if (last) {
      const since = clock - last.since - (last.asked ? POKE.heaves : HEAVE.seconds);
      if (since < 0) return Step.heaves;
      // It tosses its head, from one side to the other.
      const toss = Math.floor(since / POKE.toss);
      if (last.asked && toss < POKE.tosses) return (toss + last.seed) & 1 ? Step.left : Step.right;
    }
    if (Math.abs(this.head) > 0.5) return this.head > 0 ? Step.left : Step.right;
    const { into, dice } = this.spell(clock, RESTS.flick, 290);
    const flick = into - dice(1) * (RESTS.flick - 1);
    // Now and then twice.
    const again = dice(2) < 0.35 && flick >= 0.55 && flick < 0.55 + RESTS.flicks;
    if (again || (flick >= 0 && flick < RESTS.flicks)) return Step.flicks;
    return Math.floor((clock * RESTS.breath + this.own(294)) * 2) & 1 ? Step.laps : Step.rests;
  }

  /** It was clicked: false if that was the same click as the last. */
  poke(clock: number, heard: Heard): boolean {
    const last = this.splashes.at(-1);
    if (last?.asked && clock - last.since < POKE.same) return false;
    if (this.settled(clock) || this.rolls) this.splash(clock, POKE.size, true);
    else {
      this.rolls = { since: clock, side: sample(this.seed, this.heaves, 295) < 0.5 ? 1 : -1 };
      this.splash(clock, 1, true);
      this.splash(clock + POKE.down, 1, true);
    }
    this.snorts = clock + POKE.snort;
    heard('flop', true);
    return true;
  }
  /** One beside it was clicked. */
  stare(at: Spot, clock: number) {
    this.stares = { at, until: clock + between(STARE, sample(this.seed, this.heaves, 296)) };
  }
  private splash(since: number, size: number, asked: boolean) {
    const { seed, heaves } = this;
    this.heaves++;
    const lying = this.lyingAt(since);
    const own = Math.floor(sample(seed, heaves, 297) * 2 ** 31);
    this.splashes.push({ since, size, seed: own, asked, lying });
    // Not again right after it.
    this.next = since + between(HEAVE.every, sample(seed, heaves, 298));
  }
}

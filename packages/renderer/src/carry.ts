/**
 * The one in the visitor's hand (SPEC.md §4 "Holds"): picked up, carried along, and set down with a
 * hop. The simulation has taken them out meanwhile, so they are drawn as they were when they were
 * picked up (drawings/agents.ts), and never trail the pointer. Loaded with the touches (touch.ts).
 */
import { localMetricProjection } from '@atlas/shared';
import { asciiBox } from './ascii';
import type { HoldReceipt } from './life/hold';
import type { VisibleAgent } from './life/simulate';
import type { LiveTouch, Touch } from './touch/touches';
import { splash } from './touch/water';

type Place = readonly [number, number];
type Point = readonly [number, number];
export type GroundAt = (point: Point) => Place;

export const CARRY = {
  /** How long it takes up into the hand, and from there straight down, s. */
  rise: 0.15,
  fall: 0.2,
  /** How long the hop is to where they land, s: for itself, for each meter, and at most. */
  hop: { least: 0.35, meter: 0.02, most: 0.8 },
  /** How high the hop goes, in heights of the hand. */
  leap: 0.6,
  /** A finger has them this much higher, CSS px, or it would hide them. */
  finger: 44,
  /** How long they are seen to be scared, s. */
  scared: 2.6,
} as const;

/** Whoever is in the hand, or on the way down from it, as they are drawn. */
export type CarriedLook = {
  /** Them as they were picked up, over where they would land. */
  agent: VisibleAgent;
  id: number;
  /** How far up they are: 0 on the ground, 1 in the hand. */
  up: number;
  /** How much higher still the hand is, CSS px. */
  clear: number;
  /** Seconds since they were picked up. */
  age: number;
};

const mixed = (from: Place, to: Place, share: number): Place => [
  from[0] + (to[0] - from[0]) * share,
  from[1] + (to[1] - from[1]) * share,
];

export class Carry {
  readonly id: number;
  private readonly clear: number;
  /** Where they were let go. */
  private dropped: Place | undefined;
  /** What the simulation made of it, and since when they are on their way down. */
  private down: { since: number; receipt: HoldReceipt } | undefined;

  constructor(
    readonly agent: VisibleAgent,
    private point: Point,
    pointerType: string,
    private readonly born: number,
  ) {
    this.id = agent.inspectionId!;
    this.clear = pointerType === 'mouse' ? 0 : CARRY.finger;
  }

  move(point: Point) {
    this.point = point;
  }
  /** The ground they are over: by the pointer, so it goes along with a zoom too. */
  over(groundAt: GroundAt): Place {
    return this.dropped ?? groundAt(this.point);
  }
  /** Let go: they stay over this place from here on. */
  release(groundAt: GroundAt): Place {
    return (this.dropped ??= groundAt(this.point));
  }
  /** Until then they hang on where they were let go. */
  receipt(receipt: HoldReceipt, now: number) {
    if (receipt.state !== 'held') this.down ??= { since: now, receipt };
  }
  /** They fell on something hard. */
  get thuds() {
    return this.down?.receipt.state === 'over' && this.down.receipt.landed !== 'water';
  }

  /**
   * How they look now, or nothing once they are down. `them`: as the simulation has them again, where
   * they stand until they are `shown` there, as the picture is a little behind (life/glide.ts).
   */
  look(
    now: number,
    groundAt: GroundAt,
    them?: VisibleAgent,
    shown = true,
  ): CarriedLook | undefined {
    const { agent, id, clear, down } = this;
    const age = Math.max(0, now - this.born) / 1000;
    const from: Place = [agent.lng, agent.lat];
    const risen = Math.min(1, age / CARRY.rise);
    let at = mixed(from, this.over(groundAt), risen),
      up = risen;
    if (down) {
      const { state, landed } = down.receipt;
      const wet = landed === 'water';
      const home = state === 'refused' || landed === 'back' || landed === 'gone';
      const to: Place = them ? [them.lng, them.lat] : home ? from : at;
      const { least, meter, most } = CARRY.hop;
      const far = Math.hypot(...localMetricProjection(at).to(to));
      const seconds = state === 'refused' ? CARRY.fall : Math.min(most, least + meter * far);
      // Into the water first, and from there up onto the bank.
      const since = Math.max(0, now - down.since) / 1000 - (wet ? CARRY.fall : 0);
      const t = Math.min(1, Math.max(0, since / seconds));
      if (t === 1 && (shown || !them)) return;
      at = mixed(at, to, t);
      up *= wet ? Math.max(0, -since / CARRY.fall) : 1 - t;
      if (state === 'over') up += CARRY.leap * 4 * t * (1 - t);
    }
    const [lng, lat] = at;
    const along = ([x, y]: Place): [number, number] => [x + lng - from[0], y + lat - from[1]];
    const { ahead, side } = agent;
    return {
      agent: {
        ...agent,
        lng,
        lat,
        // Whoever hangs there hangs upright; a vehicle keeps the way it headed, with its engine off.
        ahead: agent.vehicle && ahead && along(ahead),
        side: agent.vehicle && side && along(side),
        speed: undefined,
        lamps: undefined,
        turnSignal: undefined,
      },
      id,
      up,
      clear,
      age,
    };
  }
}

/** The bubble over the head of whoever is in the hand, as a touch has one (touch/touches.ts). */
export function bubbleOf(
  { agent: { lng, lat, vehicle }, up, clear, age }: CarriedLook,
  zoom: number,
): LiveTouch {
  // The closer, the more characters they are drawn with.
  const tall = Math.min(6, Math.max(2.5, zoom - 15.5)) + +!!vehicle;
  const high = up * (tall + clear / asciiBox(zoom, 1)[1]);
  return {
    id: 0,
    age,
    seconds: CARRY.scared,
    layer: 'over',
    at: [lng, lat],
    bubble: { mood: 'scared', from: CARRY.rise, to: CARRY.scared, up: high },
  };
}

/** What the water does where they fall into it, once they are down there. */
export const plunge = (at: Place, zoom: number): Touch[] =>
  splash({ at, kindAt: () => 'water' }, { zoom, again: 0, chance: Math.random }).touches.map(
    ({ draw, seconds, ...touch }) => ({
      ...touch,
      seconds: seconds + CARRY.fall,
      draw: (pen) => {
        if (pen.age >= CARRY.fall) draw?.({ ...pen, age: pen.age - CARRY.fall });
      },
    }),
  );

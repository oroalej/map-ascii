/**
 * What cars are up to at a parking lot (SPEC.md §4 "Parking lots"): one comes in from the street and
 * turns into a bay (coming.ts), one backs out of its bay and drives off (going.ts), and where all are
 * taken one goes round until somebody leaves (seeking.ts). Each moves only its own car, and sees to it
 * that nobody is in the way.
 */
import { REVERSING } from '../lamps';
import type { MotionLimit } from '../motion';
import type { Mover, VisibleAgent } from '../simulate';
import type { LotState } from './lot-state';
import type { Maneuver } from './maneuver';
import type { LotDeed } from './types';
import type { Yard } from './yard';

/** Speeds in m/s, distances in m, times in s. */
export const PACE = {
  /** Anyone on the streets of a lot, one who looks for a bay, and one who turns into it. */
  lot: 3.6,
  seeks: 2.3,
  turns: 1.4,
  /** Drivers brake this gently for a bay, as a share of how they can. */
  ease: 0.55,
} as const;
const labels = { car: 'Car', motorcycle: 'Motorcycle' } as const;
/** What a car is called while it is at it. */
export const label = (vehicle: Mover['vehicle'], doing: string) =>
  `${labels[vehicle as keyof typeof labels] ?? 'Car'} ${doing} (simulated)`;
const BRAKING = Object.freeze({ kind: 'brake' } as const);

/** What shines behind one in reverse gear; a motorcycle is pushed, and has no such lamp. */
export const reversing = ({ vehicle }: VisibleAgent) =>
  vehicle === 'motorcycle' ? undefined : REVERSING;

/** Slows down to a pace without stepping on the brakes. */
export function easeTo(m: Mover, pace: number, dt: number, brake: number, out: MotionLimit) {
  if (out.target > pace)
    out.target = Math.max(pace, Math.min(out.target, (m.v ?? m.speed) - brake * PACE.ease * dt));
}

export abstract class Errand {
  /** It is over; nobody is to step it again. */
  over = false;
  /** Whether it brings one more car to the lot. */
  readonly comes: boolean = false;
  constructor(
    protected readonly yard: Yard,
    readonly lot: LotState,
  ) {}
  /** Whose lamps, label and place it is about: a street vehicle, or a car in its bay. */
  abstract readonly owner: object;
  /** Whether it stops on the street it is on. */
  get stops(): boolean {
    return false;
  }
  abstract step(dt: number): void;
  limit(_dt: number, _brake: number, _out: MotionLimit): void {}
  abstract dress(agent: VisibleAgent): void;
  /** Ends it here and now, the car where it would have been in a moment. */
  abstract end(): void;

  protected show(agent: VisibleAgent, deed: LotDeed | undefined, name: string) {
    if (deed) agent.parking = deed;
    agent.fieldLabel = name;
  }
  /** Lamps of one that turns in or out: nobody else knows how it moves. */
  protected lamps(agent: VisibleAgent, turn: Maneuver) {
    const lamps = turn.reverses ? reversing(agent) : turn.slows ? BRAKING : undefined;
    if (lamps) agent.lamps = lamps;
    else delete agent.lamps;
  }
}

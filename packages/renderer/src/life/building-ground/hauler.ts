/** A dump truck on ground where somebody builds: loaded, off to where it tips, and back for more. */
import type { Pose } from '../../fields/way';
import { HAUL, roll, type Leg } from '../landfill/truck';
import { VEHICLES } from '../vehicles';
import { LANES, type End, type Lanes } from './lanes';

export const DUMPS = {
  /** m/s. */
  loaded: 4.2,
  empty: 5.4,
  back: 1.5,
  /** How many buckets fill it, and how long its bed is up and comes down again, s. */
  buckets: 5,
  tips: 9,
  shuts: 3,
  /** The one behind stops so far from the one before it, m from middle to middle. */
  behind: 13,
  /** An end is somebody else's again once whoever leaves it has come so far, m. */
  clear: 12,
} as const;
const HALF = VEHICLES.dumptruck.length / 2;

type Part = 'stands' | 'ahead' | 'backs' | 'shuts';

export class Hauler {
  part: Part = 'stands';
  /** The end it is at or on its way to. */
  end: End;
  /** How full it is, 0-1. */
  load: number;
  pose: Pose;
  v = 0;
  /** Along its leg, m. */
  at = 0;
  private leg: Leg | undefined;
  private since = 0;

  constructor(
    readonly seed: number,
    private readonly lanes: Lanes,
    end: End,
    load: number,
    /** On its way there, so much of it behind it, 0-1; else it stands there. */
    share?: number,
  ) {
    this.end = end;
    this.load = load;
    this.pose = lanes.stands(end);
    if (share === undefined) return;
    this.sets();
    const { waits } = lanes.way(end);
    this.at = waits * share;
    roll(this, this.leg!, 0, { until: waits, body: HALF * 0.55 });
  }

  /** It is at that end, or about to be: nobody else may come to it. */
  holds(end: End): boolean {
    if (this.part === 'ahead' && this.end !== end) return this.at < DUMPS.clear;
    return this.end === end && (this.part !== 'ahead' || this.at > this.lanes.way(end).waits + 0.5);
  }
  get tipping() {
    return this.part === 'stands' && this.end === 'tips' && this.load > 0;
  }
  get loading() {
    return this.part === 'stands' && this.end === 'loads' && this.load < 1;
  }
  get backs() {
    return this.part === 'backs';
  }
  private sets() {
    this.part = 'ahead';
    this.at = 0;
    this.leg = {
      way: this.lanes.way(this.end).ahead,
      most: this.load ? DUMPS.loaded : DUMPS.empty,
    };
  }
  private becomes(part: Part) {
    this.part = part;
    this.since = 0;
  }

  /** `free`: nobody is where it goes; `before`: how far along the same way the next one is; `works`: they are at it. */
  step(dt: number, works: boolean, free: boolean, before: number, tip: (much: number) => void) {
    this.since += dt;
    const { end, lanes } = this;
    if (this.part === 'stands') {
      if (end === 'loads') {
        if (!works || this.load < 1 || this.since < HAUL.shifts) return;
      } else if (this.load > 0) {
        if (this.since < 2) return;
        const much = Math.min(this.load, dt / (DUMPS.tips - 2));
        this.load -= much;
        if (this.load < 0.001) this.load = 0;
        tip(much);
        if (!this.load) this.becomes('shuts');
        return;
      }
    }
    if (this.part === 'shuts' && this.since < DUMPS.shuts) return;
    if (this.part === 'stands' || this.part === 'shuts') {
      this.end = end === 'loads' ? 'tips' : 'loads';
      this.sets();
      return;
    }
    if (!this.leg || (this.part === 'backs' && this.since < HAUL.shifts)) return;
    const { ahead, waits, back } = lanes.way(end);
    const { way } = this.leg;
    const until = this.part === 'ahead' ? Math.min(way.length, free || this.at > waits + 0.5 ? way.length : waits, before - DUMPS.behind) : way.length; // prettier-ignore
    roll(this, this.leg, dt, { until: Math.max(this.at, until), body: HALF * 0.55 });
    if (way.length - this.at > 0.02) return;
    this.v = 0;
    if (way === ahead) {
      this.leg = { way: back, back: true, most: DUMPS.back };
      this.at = 0;
      this.becomes('backs');
    } else this.becomes('stands');
  }
}
export { LANES };

/** A truck off the streets, driven along lines on the ground of a landfill, a yard or a building ground (landfill/, depot/, building-ground/). */
import { poseOn, type Pose, type Way } from '../fields/way';

/** m/s and m/s²: straight on, round a bend and backward; and how long it stands before it goes the other way, s. */
export const DRIVE = {
  ahead: 4,
  turns: 2.2,
  back: 1.3,
  picksUp: 0.9,
  slows: 1.1,
  shifts: 1.2,
} as const;

/** `ends`: how fast it goes on from its end, m/s, if it doesn't stop there. */
export type Leg = { way: Way; back?: boolean; most: number; ends?: number };

export class OffRoad {
  v = 0;
  /** How far along its leg it is, m. */
  protected at = 0;
  protected leg: Leg | undefined;

  constructor(
    public pose: Pose,
    /** Half as long as it is, m. */
    private readonly half: number,
  ) {}
  protected sets(leg: Leg) {
    this.leg = leg;
    this.at = 0;
  }
  /** Whether it is at the end of its leg. `until`: it stops there on the way, for now. */
  protected drive({ way, back, most, ends = 0 }: Leg, dt: number, until = way.length): boolean {
    const left = until - this.at;
    const { way: now } = poseOn((far) => way.spot(far), this.at, 1),
      { way: then } = poseOn((far) => way.spot(far), Math.min(way.length - 1, this.at + 6), 1);
    const bends = now[0] * then[0] + now[1] * then[1] < 0.95;
    const target = Math.min(bends ? Math.min(most, DRIVE.turns) : most, Math.max(0.12, Math.sqrt(ends * ends + 2 * DRIVE.slows * left))); // prettier-ignore
    this.v = target >= this.v ? Math.min(target, this.v + DRIVE.picksUp * dt) : Math.max(target, this.v - 2 * DRIVE.slows * dt); // prettier-ignore
    this.at = Math.min(until, this.at + this.v * dt);
    const pose = poseOn((far) => way.spot(far), this.at, this.half * 0.55);
    this.pose = back ? { at: pose.at, way: [-pose.way[0], -pose.way[1]] } : pose;
    if (until - this.at > 0.02) return false;
    if (!ends) this.v = 0;
    return way.length - this.at < 0.02;
  }
}

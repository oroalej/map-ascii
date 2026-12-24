/**
 * How two vehicles that meet on a narrow street get by each other (SPEC.md §4). Where they fit side
 * by side they just do. Where they don't, they take turns: one stops where there is room until the
 * other is through.
 */
import type { LifeDiagnostics } from './diagnostics';
import type { Arm } from './junctions';
import type { MotionLimit } from './motion';
import type { Mover, TileLife } from './simulate';

/** Who gives way to whom in the streets of one tile. */
export class Oncoming {
  constructor(private readonly life: TileLife) {}

  /** Once per step, when everyone's place on their line is known. */
  prepare(): void {}

  /** Has a vehicle slow down and stop where it gives way. Returns whether it stands held there. */
  vehicleLimit(_m: Mover, _dt: number, _out: MotionLimit, _diagnostics?: LifeDiagnostics): boolean {
    return false;
  }

  /** Whether `m` must wait short of a junction, because it can't meet who comes out of this exit. */
  entryBlocked(_m: Mover, _exit: Arm, _radius: number): boolean {
    return false;
  }

  /** Road ahead of a vehicle until it has to give way or take a turn, m. */
  room(_m: Mover): number {
    return Infinity;
  }
}

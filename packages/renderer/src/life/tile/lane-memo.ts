/**
 * What a vehicle's lane and corners were worked out to be, for as long as nothing they follow from
 * has changed. In one step the same are asked for again and again: by the clearances, the junctions,
 * the followers and the drawing.
 */
import type { Corner } from '../curves';
import type { Mover } from './actors';
import type { TileLife } from './tile-life';

/** All that a vehicle's lane follows from, but for how far along its line it is. */
class Asked {
  vehicle: Mover['vehicle'];
  line = -1;
  dir: Mover['dir'] = 1;
  lane = 0;
  laneBefore: number | undefined;
  came: number | undefined;
  next: number | undefined;
  entered: Mover['entered'];
  enteredAt = 0;
  stamp = -1;
  known = false;

  /** Whether it is the same as before; if not, it is from now on. */
  same(life: TileLife, m: Mover, next: number | undefined): boolean {
    const lane = life.supposedLane ?? m.chosenLane ?? m.lane,
      enteredAt = m.entered?.offset ?? 0;
    if (
      this.stamp === life.memos.stamp &&
      this.line === m.line &&
      this.dir === m.dir &&
      this.lane === lane &&
      this.next === next &&
      this.came === m.came &&
      this.entered === m.entered &&
      this.enteredAt === enteredAt &&
      this.laneBefore === m.laneBefore &&
      this.vehicle === m.vehicle
    )
      return true;
    this.stamp = life.memos.stamp;
    this.line = m.line;
    this.dir = m.dir;
    this.lane = lane;
    this.next = next;
    this.came = m.came;
    this.entered = m.entered;
    this.enteredAt = enteredAt;
    this.laneBefore = m.laneBefore;
    this.vehicle = m.vehicle;
    return false;
  }
}

/** The lane at one place on the line. */
class LaneMemo extends Asked {
  from = -1;
  d = 0;
  offset = 0;
  run = 0;
}

/** The corner at one vertex. */
class CornerMemo extends Asked {
  vertex = -1;
  /** How far off its lane it is, between two of them or on the way round something. */
  lat: number | undefined;
  shift: number | undefined;
  /** The shorter curve of a recovery, and the corner that is for. */
  length: number | undefined;
  short: Mover['curveCorner'];
  corner: Corner | undefined;
}

export class LaneMemos {
  /** Goes up with every step, and when something in the street makes lanes run differently. */
  stamp = 0;
  /** By `Mover.rank`, which a vehicle's copies share: they mostly ask for the same. */
  private readonly lanes = new Map<number, LaneMemo>();
  private readonly corners = new Map<number, [CornerMemo, CornerMemo]>();

  /** Lanes may run differently from now on. */
  changed() {
    this.stamp++;
  }

  /** A new step: those who are gone are forgotten once they outnumber the ones here. */
  step(movers: number) {
    this.stamp++;
    if (this.lanes.size > 2 * movers + 64) this.lanes.clear();
    if (this.corners.size > 2 * movers + 64) this.corners.clear();
  }

  /**
   * The lane beside a vehicle where it is now. `known` says whether it is worked out already; if
   * not, whoever asks does it and leaves it here.
   */
  lane(life: TileLife, m: Mover, next: number | undefined): LaneMemo {
    let memo = this.lanes.get(m.rank);
    if (!memo) this.lanes.set(m.rank, (memo = new LaneMemo()));
    memo.known = memo.same(life, m, next) && memo.from === m.from && memo.d === m.d;
    memo.from = m.from;
    memo.d = m.d;
    return memo;
  }

  /** The same for its corner at a vertex. */
  corner(life: TileLife, m: Mover, vertex: number, next: number | undefined): CornerMemo {
    let memos = this.corners.get(m.rank);
    if (!memos) this.corners.set(m.rank, (memos = [new CornerMemo(), new CornerMemo()]));
    // The one behind it and the one ahead are asked for by turns.
    const memo = memos[(vertex & 1) as 0 | 1];
    memo.known =
      memo.same(life, m, next) &&
      memo.vertex === vertex &&
      memo.lat === m.lat &&
      memo.shift === m.roadShift &&
      memo.length === m.curveLengthM &&
      memo.short === m.curveCorner;
    memo.vertex = vertex;
    memo.lat = m.lat;
    memo.shift = m.roadShift;
    memo.length = m.curveLengthM;
    memo.short = m.curveCorner;
    return memo;
  }
}

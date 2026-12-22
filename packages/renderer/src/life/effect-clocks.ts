/** Ordinary time, released-time offsets, and held time share one float token. */
export const ORDINARY_CLOCK = -1;
export const HELD_CLOCK_BASE = -2;
export const heldClock = (time: number) => HELD_CLOCK_BASE - time;

/** Sparse clock tokens: a candle's own time for the cells its pool of light won. */
export class EffectClocks {
  readonly values: Float32Array;
  revision = 0;
  private epoch = 0;
  private stamps: Uint32Array;
  private tokens: Float32Array;
  private current: number[] = [];
  private next: number[] = [];

  constructor(cells: number) {
    this.values = new Float32Array(cells).fill(ORDINARY_CLOCK);
    this.stamps = new Uint32Array(cells);
    this.tokens = new Float32Array(cells);
  }

  get active() {
    return this.current.length > 0;
  }

  begin() {
    this.epoch = (this.epoch + 1) >>> 0;
    if (!this.epoch) {
      this.stamps.fill(0);
      this.epoch = 1;
    }
    this.next.length = 0;
  }

  /** Reused pool writer, invoked only when a pool wins a cell. */
  pool = (cell: number, token: number) => {
    if (this.stamps[cell] !== this.epoch) {
      // An ordinary winner needs no token unless it replaces a token this pass.
      if (token === ORDINARY_CLOCK) return;
      this.stamps[cell] = this.epoch;
      this.next.push(cell);
    }
    this.tokens[cell] = token;
  };

  finish() {
    let changed = false;
    for (const cell of this.current) {
      if (this.stamps[cell] === this.epoch) continue;
      this.values[cell] = ORDINARY_CLOCK;
      changed = true;
    }
    let count = 0;
    for (const cell of this.next) {
      const token = this.tokens[cell]!;
      if (this.values[cell] !== token) {
        this.values[cell] = token;
        changed = true;
      }
      if (token !== ORDINARY_CLOCK) this.next[count++] = cell;
    }
    this.next.length = count;
    [this.current, this.next] = [this.next, this.current];
    if (changed) this.revision++;
  }
}

/**
 * How long a frame may take over what it finds new in the fields. Zoomed out, thousands of farms and
 * hundreds of the lay's squares come into view at once; what there is no time for comes with the next frames.
 */
export class Spare {
  private until = Infinity;
  /** Something was left for later since the frame began. */
  late = false;

  /** A frame begins, and has so many ms. */
  begin(budget = Infinity) {
    this.until = budget < Infinity ? performance.now() + budget : Infinity;
    this.late = false;
  }
  /** Whether there is time for one more. */
  left(): boolean {
    if (this.until === Infinity || performance.now() < this.until) return true;
    this.late = true;
    return false;
  }
}

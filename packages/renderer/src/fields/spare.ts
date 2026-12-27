/**
 * How long a frame may take over what it finds new in the fields. Zoomed out, thousands of farms and
 * hundreds of the lay's squares come into view at once; what there is no time for comes with the next frames.
 */
export class Spare {
  private budget = Infinity;
  /** When the time is up. It runs from the first question: what the frame does before that isn't ours. */
  private until: number | undefined;
  /** Something was left for later since the frame began. */
  late = false;

  /** A frame begins, and has so many ms. */
  begin(budget = Infinity) {
    this.budget = budget;
    this.until = undefined;
    this.late = false;
  }
  /** Whether there is time for one more. There is for the first of a frame, or it would never end. */
  left(): boolean {
    if (this.budget === Infinity) return true;
    if (this.until === undefined) {
      this.until = performance.now() + this.budget;
      return true;
    }
    if (performance.now() < this.until) return true;
    this.late = true;
    return false;
  }
}

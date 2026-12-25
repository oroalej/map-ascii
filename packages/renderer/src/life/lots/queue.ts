/** Those that wait their turn, the least far first. */
export class Queue {
  private readonly at: number[] = [];
  private readonly far: number[] = [];
  get size() {
    return this.at.length;
  }
  add(at: number, far: number) {
    let i = this.at.length;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (this.far[up]! <= far) break;
      this.at[i] = this.at[up]!;
      this.far[i] = this.far[up]!;
      i = up;
    }
    this.at[i] = at;
    this.far[i] = far;
  }
  next(): number {
    const first = this.at[0]!,
      at = this.at.pop()!,
      far = this.far.pop()!;
    const { length } = this.at;
    if (!length) return first;
    let i = 0;
    for (;;) {
      let down = 2 * i + 1;
      if (down >= length) break;
      if (down + 1 < length && this.far[down + 1]! < this.far[down]!) down++;
      if (this.far[down]! >= far) break;
      this.at[i] = this.at[down]!;
      this.far[i] = this.far[down]!;
      i = down;
    }
    this.at[i] = at;
    this.far[i] = far;
    return first;
  }
}

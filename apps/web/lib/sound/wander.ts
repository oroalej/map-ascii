/**
 * Something that is never quite still: it strays from 0 by about `spread`, at most twice as far, and
 * comes back within some `seconds`, as the pitch of an engine or the talk of a crowd does.
 */
export class Wander {
  value = 0;
  private at: number | undefined;

  constructor(
    private readonly spread: number,
    private readonly seconds: number,
  ) {}

  /** Where it has got to at `now` (s). */
  step(now: number): number {
    const kept = Math.exp(-Math.max(0, now - (this.at ?? now)) / this.seconds);
    this.at = now;
    // Three of them together fall off to the sides as chance does.
    const push = 2 * (Math.random() + Math.random() + Math.random()) - 3;
    const most = 2 * this.spread;
    this.value = kept * this.value + Math.sqrt(1 - kept ** 2) * this.spread * push;
    return (this.value = Math.min(most, Math.max(-most, this.value)));
  }
}

/**
 * Picks at random among what has been out of use the longest, so nothing comes round again before
 * most of the rest has had its turn, and never in the same order.
 */
export class Fresh {
  private readonly used = new Map<string, number>();
  private turn = 0;
  constructor(private readonly random: () => number) {}
  /** One of the `options`: any never used yet, or else any of the half that was used the longest ago. */
  pick<T>(options: readonly T[], key: (option: T) => string): T | undefined {
    const ages = options.map((option) => this.used.get(key(option)) ?? 0);
    const oldest = [...ages].sort((a, b) => a - b)[Math.ceil(ages.length / 2) - 1]!;
    const fresh = ages.includes(0) ? 0 : oldest;
    const free = options.filter((_, i) => ages[i]! <= fresh);
    const picked = free[Math.floor(this.random() * free.length)];
    if (picked !== undefined) this.used.set(key(picked), ++this.turn);
    return picked;
  }
}

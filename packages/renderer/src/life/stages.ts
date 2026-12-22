/**
 * How the simulation comes in. The people, traffic and animals of the tiles on screen go first, a
 * tile at a time (preparation.ts); what the city adds to them waits until those are out, and then
 * comes a part at a time, so an old machine is never asked for all of it at once.
 */
export const LIFE_STAGES = {
  /** Between one part and the next, once the tiles in view are ready, simulated s. */
  restS: 0.6,
  /** A part waits no longer than this for tiles that keep coming, as in a long pan, s. */
  waitS: 5,
} as const;

export class LifeStages {
  private since = 0;
  constructor(private readonly parts: (() => void)[]) {}

  get done(): boolean {
    return this.parts.length === 0;
  }

  /** Bring in the next part when it is due. `idle`: no tile is being prepared. */
  step(dt: number, idle: boolean): void {
    if (this.done) return;
    this.since += dt;
    if (this.since < (idle ? LIFE_STAGES.restS : LIFE_STAGES.waitS)) return;
    this.since = 0;
    this.parts.shift()!();
  }
}

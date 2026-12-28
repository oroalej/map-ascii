/** Whoever the visitor holds, pets or carries, as the main thread and the simulation tell each other. */
import type { Heard } from './bystander';
import type { Cloudburst } from './cloudburst';
import type { LifeLight } from './dazzle';
import type { FireCall } from './fire-call';
import type { RepairCall } from './line-repair';
import type { Noise } from './noise';
import type { Order } from './orders';
import type { VisibleAgent } from './simulate';

export type HoldAct = 'pet' | 'lift';

/** Sent with every step from the moment something is held until the simulation says it is over. */
export type LifeHold = {
  /** New for every hold. */
  id: number;
  act: HoldAct;
  /** Their `inspectionId`. */
  who: number;
  /** The ground under them now, [lng, lat]. */
  at: readonly [number, number];
  pointer: string;
  /** Let go here, or put back where they came from. */
  done?: 'down' | 'back';
};

/** What the simulation made of it, with every frame while the hold is sent. */
export type HoldReceipt = {
  id: number;
  /** `refused`: they can't be held just now. `over`: they stand again, or were let go. */
  state: 'held' | 'refused' | 'over';
  /** Where whoever was carried came down: where they were let go, close by, in water, or back. */
  landed?: 'there' | 'near' | 'water' | 'back' | 'gone';
};

/** What the visitor, a storm or a fire does to the simulated city just now, besides clicking (`LifeWorld.step`). */
export type VisitorActs = {
  hold?: LifeHold;
  /** Where the little clouds rain (touch/cloud.ts). */
  showers?: readonly Cloudburst[];
  /** Where their flashlight shines. */
  light?: LifeLight;
  /** Not theirs, but a storm's: a line is down, and somebody has to mend it (storm/). */
  repair?: RepairCall;
  /** Nor these: houses are on fire (fire/), each somewhere else. */
  fires?: readonly FireCall[];
  /** What they set off in the streets with a click, until it is answered (life/orders.ts). */
  orders?: readonly Order[];
  /** And the traffic lights that have no power for that. */
  unlit?: readonly { seed: number; midBlock: boolean }[];
  /** What boats and bamboo let be heard at the banks since the last step (life/bystander.ts). */
  heard?: readonly Heard[];
  /** The bangs that have come to the view since then: thunder, fireworks and loud horns (life/noise.ts). */
  noises?: readonly Noise[];
};

/** The main thread's end of a hold: it is sent with every step until the simulation is done with it. */
export class HoldLine {
  private serial = 0;
  private hold: LifeHold | undefined;
  private generation: number | undefined;
  private state: HoldReceipt['state'] | undefined;

  begin(hold: Omit<LifeHold, 'id' | 'done'>, generation: number | undefined): number {
    this.hold = { ...hold, id: ++this.serial };
    this.generation = generation;
    this.state = undefined;
    return this.serial;
  }
  move(at: LifeHold['at']) {
    if (this.hold && !this.hold.done) this.hold = { ...this.hold, at };
  }
  end(done: NonNullable<LifeHold['done']>) {
    if (this.hold) this.hold = { done, ...this.hold };
  }
  /** What to send with the next step. Another generation of the simulation knows nobody of the last. */
  message(generation: number | undefined): LifeHold | undefined {
    if (generation !== this.generation) this.hold = undefined;
    return this.hold;
  }
  /** Each change in how it stands, once. */
  consume(receipt: HoldReceipt | undefined): HoldReceipt | undefined {
    if (!receipt || receipt.id !== this.hold?.id || receipt.state === this.state) return;
    this.state = receipt.state;
    if (receipt.state !== 'held') this.hold = undefined;
    return receipt;
  }
}

/** Vehicles light enough to pick up. */
export const LIGHT: ReadonlySet<VisibleAgent['vehicle']> = new Set([
  'tricycle',
  'motorcycle',
  'bicycle',
  'pedicab',
]);

/** What holding on to them does: animals are petted, and whoever is light enough is picked up. */
export function holdOf(agent: VisibleAgent): HoldAct | undefined {
  if (agent.inspectionId === undefined) return;
  if (agent.kind === 'cat' || agent.kind === 'dog') return 'pet';
  if (agent.parked || agent.stays || agent.event || agent.eventScenery || agent.aboard) return;
  if (agent.prop || agent.line || agent.consist !== undefined) return;
  // Someone with a cart, a carabao or a tray to sell from stays with it.
  if (agent.kind === 'person' && (agent.vehicle || agent.peddler)) return;
  if (agent.kind === 'vehicle' ? LIGHT.has(agent.vehicle) : agent.kind === 'person') return 'lift';
}

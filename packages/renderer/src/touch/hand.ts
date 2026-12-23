/**
 * Holding on to someone (SPEC.md §4 "Holds"): a pet is stroked where it is, and whoever is light
 * enough is picked up (carry.ts). The simulation is told with every step, and answers.
 */
import { Carry, plunge, type CarriedLook, type GroundAt } from '../carry';
import type { Grip } from '../input';
import { HoldLine, type HoldAct, type HoldReceipt } from '../life/hold';
import type { VisibleAgent } from '../life/simulate';
import type { Interaction } from '../surroundings';
import type { Touch } from './touches';

/** A hand that strokes stays this close to where it began, CSS px: from there on it pans the map. */
const STROKE = 40;

/** What the hand has to know of the map, and whom it tells. */
export type HandMap = {
  /** By the picture on screen. */
  groundAt: GroundAt;
  generation: () => number | undefined;
  zoom: () => number;
  /** Where the simulation has them by its newest answer. */
  find: (id: number) => VisibleAgent | undefined;
  /** Whether the picture has them too, which is a little behind. */
  shown: (id: number) => boolean;
  /** It has nothing to hold any more. */
  drop: () => void;
  stir: (touches: Touch[], now: number) => void;
  heard: (what: Interaction) => void;
};

export class Hand {
  private readonly line = new HoldLine();
  private held: { act: HoldAct; agent: VisibleAgent } | undefined;
  private generation: number | undefined;
  private gripped = false;
  /** The one picked up, until they stand again. */
  private carry: Carry | undefined;

  constructor(private readonly map: HandMap) {}

  take(
    { act, agent }: { act: HoldAct; agent: VisibleAgent },
    from: [number, number],
    pointer: string,
  ): Grip {
    const { groundAt } = this.map;
    const carry = act === 'lift' ? new Carry(agent, from, pointer, performance.now()) : undefined;
    this.carry = carry;
    this.held = { act, agent };
    this.gripped = true;
    this.generation = this.map.generation();
    const at = carry?.over(groundAt) ?? ([agent.lng, agent.lat] as const);
    this.line.begin({ act, who: agent.inspectionId!, at, pointer }, this.generation);
    const end = (how: 'down' | 'back') => {
      this.gripped = false;
      if (carry) this.line.move(carry.release(groundAt));
      this.line.end(how);
    };
    return {
      move: ([x, y]) => {
        if (carry) carry.move([x, y]);
        else if (Math.hypot(x - from[0], y - from[1]) > STROKE) {
          end('down');
          this.map.drop();
        }
      },
      end: (broken) => end(broken ? 'back' : 'down'),
    };
  }

  /** What the simulation is to know with its next step, if anything. */
  message() {
    const generation = this.map.generation();
    // Another simulation than the one they were taken from will never set them down.
    if (generation !== this.generation) this.clear();
    if (this.carry) this.line.move(this.carry.over(this.map.groundAt));
    return this.line.message(generation);
  }

  /** What it made of it: they are held, can't be, or are let go. */
  answer(sent: HoldReceipt | undefined) {
    const receipt = this.line.consume(sent);
    if (!receipt) return;
    const { act, agent } = this.held!;
    if (receipt.state === 'held') {
      this.map.heard({ kind: act, agent, lng: agent.lng, lat: agent.lat });
      return;
    }
    if (this.gripped) this.map.drop();
    if (!this.carry) return;
    const now = performance.now();
    this.carry.receipt(receipt, now);
    if (receipt.landed !== 'water') return;
    const at = this.carry.over(this.map.groundAt);
    this.map.stir(plunge(at, this.map.zoom()), now);
    this.map.heard({ kind: 'land', agent, lng: at[0], lat: at[1], water: true });
  }

  /** Whom it strokes, or who still lies there from that: they stay where they are drawn. */
  get petting(): number | undefined {
    if (this.held?.act !== 'pet') return;
    const id = this.held.agent.inspectionId!;
    return this.gripped || this.map.find(id)?.rest === 'purr' ? id : undefined;
  }

  /** Whether someone is in it, or on their way down. */
  get full() {
    return !!this.carry;
  }

  /** How the one in it looks in a frame, by the ground as that frame shows it. */
  look(now: number, groundAt: GroundAt): CarriedLook | undefined {
    const { carry } = this;
    if (!carry) return;
    const them = this.map.find(carry.id);
    const look = carry.look(now, groundAt, them, this.map.shown(carry.id));
    if (look) return look;
    this.carry = undefined;
    const { agent } = carry;
    const { lng, lat } = them ?? agent;
    if (carry.thuds) this.map.heard({ kind: 'land', agent, lng, lat });
  }

  /** The map shows another time or place: nobody of the last is in it. */
  clear() {
    this.carry = undefined;
  }
}

/**
 * Who and what takes part in a road accident (life/crash.ts): vehicles that drive about on a rail of
 * their own for a while, people who walk from place to place there, and what they say and show.
 */
import type { DialogueWork, EmojiMood } from '@atlas/shared';
import type { Towing, Wreck } from './crash-look';
import type { CrashStreet, Drive, Spot, Stand } from './crash-street';
import { sirenBeacon, type Beacon } from './emergency';
import { LookOut } from './in-the-way';
import { hazard } from './lamps';
import type { PedestrianView } from './pedestrians';
import { walkFlap, type PersonLook, type PersonPose } from './people';
import { drawSeedOf, sample } from './random';
import type { Mover, VisibleAgent } from './simulate';
import type { StreetWork, WorksThing } from './street-works';
import { VEHICLES, type CraftType } from './vehicles';

/** What somebody says, or else shows, and until when, s. */
export type Bubble = { id: string; says?: DialogueWork; mood: EmojiMood; until: number };

/** The lamps on the roof of whoever comes to help: a tow truck has amber ones, which take their time. */
export const beaconOf = (craft: CraftType, seed: number, clock: number): Beacon =>
  craft === 'towtruck'
    ? { colors: [0, 0], half: Math.floor(clock / 0.5 + sample(seed, 0, 11)) % 2 ? 1 : 0 }
    : sirenBeacon(seed, clock);

/** A vehicle that is out of the traffic for as long as it takes part. */
export class Car {
  readonly craft: CraftType;
  readonly long: number;
  readonly wide: number;
  drive?: Drive | undefined;
  /** Its hazard lights blink; its brakes are on; it screeches; it goes backward; it only stands there. */
  hazards = false;
  brakes = false;
  skids = false;
  backs = false;
  off = false;
  /** Whether the light bar on its roof is on. */
  flashes = false;
  /** How fast it was as it came, m/s. */
  comes = 0;
  wreck?: Wreck;
  tow?: Towing;
  label?: string;
  /** Who it looks like, once it has been seen. */
  look?: number;
  /** It is part of what another one carries. */
  carried = false;
  constructor(
    readonly mover: Mover,
    public stand: Stand,
  ) {
    this.craft = mover.vehicle!;
    ({ length: this.long, width: this.wide } = VEHICLES[this.craft]);
  }
  /** The way it faces: along the street as the two drove, or against it. */
  get way(): 1 | -1 {
    return Math.cos(this.stand.turn) < 0 ? -1 : 1;
  }
  get nose() {
    return this.stand.along + (this.way * this.long) / 2;
  }
  get tail() {
    return this.stand.along - (this.way * this.long) / 2;
  }
  /** How far it can go on, m, until somebody is before it. */
  room(dt: number, street: CrashStreet, people: PedestrianView): number {
    const { drive, long, wide } = this;
    if (!drive) return Infinity;
    const { speed, left, ahead } = drive;
    const bumper = (by: number) => street.bumper(drive.stand(long, by), long, ahead);
    return this.looks.room(dt, street.place.life, people, bumper, { long, wide, speed, left });
  }
  private readonly looks = new LookOut();
  step(dt: number, room: number): void {
    const { drive } = this;
    if (!drive) return;
    const was = drive.speed;
    const there = drive.step(dt, room);
    this.stand = drive.stand(this.long);
    this.brakes = there || drive.speed < was - 0.3 * dt;
    if (there) this.drive = undefined;
  }
  agent(street: CrashStreet, clock: number): VisibleAgent {
    const { mover, craft } = this,
      seed = mover.routing?.seed ?? 0;
    const beacon = this.flashes ? beaconOf(craft, seed, clock) : undefined;
    const agent: VisibleAgent = {
      ...{ ...street.pose(this.stand), kind: 'vehicle', vehicle: craft, flap: 0 },
      paint: mover.paint,
      ...(mover.livery && { livery: mover.livery }),
      ...(this.hazards
        ? { lamps: hazard(clock, seed) }
        : this.brakes && !this.off && { lamps: { kind: 'brake' } as const }),
      ...(this.off && { dim: true }),
      // Another one might have to make way for those at the curb, and be left out.
      ...(this.off && (this.wreck || this.tow) && { parked: true }),
      ...(beacon && { beacon }),
      ...(this.skids && { skids: true }),
      ...(this.backs && { backs: true }),
    };
    this.dress(agent);
    return agent;
  }
  /** What has happened to it, and what it carries, which goes with it wherever it drives. */
  dress(agent: VisibleAgent) {
    const { wreck, tow, label } = this;
    if (wreck) agent.wreck = { ...wreck };
    if (tow) agent.tow = { ...tow };
    if (label) agent.fieldLabel = label;
  }
}

/** Someone on foot there, always within what is fenced off, so no driver has to mind them. */
/** How fast they turn round, rad/s. */
const TURNS = 7;
export class Someone {
  /** Where they turn to while they stand, and how far they have turned there by now. */
  faces = 0;
  private turned?: number;
  walked = 0;
  way: Spot[] = [];
  pace = 1.25;
  work?: StreetWork | undefined;
  pose?: PersonPose | undefined;
  constructor(
    private readonly seed: number,
    private readonly look: Pick<PersonLook, 'kind' | 'paint'>,
    private readonly label: string,
    public at: Spot,
  ) {}
  step(dt: number) {
    const turned = (this.turned ??= this.faces);
    this.walks(dt);
    const by = Math.atan2(Math.sin(this.faces - turned), Math.cos(this.faces - turned)),
      most = TURNS * dt;
    this.turned = turned + Math.max(-most, Math.min(most, by));
  }
  private walks(dt: number) {
    let left = this.pace * dt;
    while (left > 0 && this.way.length) {
      const [to] = this.way as [Spot],
        [along, right] = [to.along - this.at.along, to.right - this.at.right],
        far = Math.hypot(along, right);
      if (far > 1e-3) this.faces = Math.atan2(right, along);
      const by = Math.min(left, far);
      this.walked += by;
      left -= by;
      if (by >= far - 1e-6) {
        this.at = to;
        this.way.shift();
        continue;
      }
      this.at = {
        along: this.at.along + (along / far) * by,
        right: this.at.right + (right / far) * by,
      };
    }
  }
  /** Turns to a place there. */
  looksAt({ along, right }: Spot) {
    this.faces = Math.atan2(right - this.at.right, along - this.at.along);
  }
  agent(street: CrashStreet): VisibleAgent {
    const walks = this.way.length > 0;
    const flap = walks ? walkFlap(this.walked, 0.7) : 0;
    const { side: _side, ...place } = street.pose({ ...this.at, turn: this.turned ?? this.faces });
    const look: PersonLook = {
      ...{ figure: 'adult', lateral: 0, back: 0, flap, ...this.look },
      ...(this.pose && !walks && { pose: this.pose }),
    };
    return {
      ...{ ...place, kind: 'person', flap, people: [look], fieldLabel: this.label, stays: true },
      drawSeed: this.seed,
      ...(this.work && !walks && { work: this.work }),
    };
  }
}

/** Something that lies or stands there. */
export type Thing = Stand & {
  kind: Extract<WorksThing['kind'], 'cone' | 'skid' | 'shards'>;
  length: number;
  width: number;
  amount?: number;
};
const THINGS = {
  cone: 'Traffic cone (simulated)',
  skid: 'Skid marks (simulated)',
  shards: 'Broken glass (simulated)',
} as const;
export function thingAgent(
  street: CrashStreet,
  { kind, length, width, amount, ...stand }: Thing,
  seed: number,
  ordinal: number,
): VisibleAgent {
  return {
    ...{ ...street.pose(stand), kind: 'person', flap: 0, prop: 'works', fieldLabel: THINGS[kind] },
    works: { kind, length, width, ...(amount !== undefined && { amount }) },
    drawSeed: drawSeedOf(seed, ordinal),
  };
}

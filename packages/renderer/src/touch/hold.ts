/**
 * A press on the map that stays put (SPEC.md §4 "Holds"): who or what it is on, the ring that fills
 * while it waits, and what then takes hold of it. What each hold does is up to the part that takes it.
 */
import { HOLD, type Grip, type Press } from '../input';
import { holdOf, type HoldAct } from '../life/hold';
import { RINGS, ringPart } from '../life/rings';
import type { VisibleAgent } from '../life/simulate';
import { faded } from './ink';
import type { LiveTouch } from './touches';

type Point = [number, number];
/** What a hold on the ground does: to the power of the block round a lamp, or the weather. */
export type GroundAct = 'rain' | 'brownout';
export type HoldThing =
  { act: HoldAct; agent: VisibleAgent } | { act: GroundAct; at: readonly [number, number] };

/** What a hold has to know of the map, and who takes what it is on. */
export type HoldMap = {
  /**
   * Who is under a point, `reach` times as far away as a click may be: null for nobody, undefined where
   * a name or a spirit is in the way.
   */
  whoAt: (point: Point, reach: number) => VisibleAgent | null | undefined;
  /** Where they are by now. */
  find: (id: number) => VisibleAgent | undefined;
  /** Whether they show there, or are under a crown or a roof: a frame or two later, if at all. */
  seen: (agent: VisibleAgent, done: (seen: boolean) => void) => void;
  groundAt: (point: Point) => Point;
  groundAct: (point: Point, pointerType: string) => GroundAct;
  take: (thing: HoldThing, point: Point, pointerType: string) => Grip | undefined;
};

/** How far round the pointer the ring is, characters: a finger covers a small one. */
const RADIUS = { mouse: 3.6, touch: 6 } as const;
const COLOR: Record<HoldThing['act'], number> = {
  pet: 0xff9ab8,
  lift: 0xffd35c,
  rain: 0x8fc7ff,
  brownout: 0xffb347,
};

export class Hold implements Press {
  private readonly who: number | undefined;
  private thing: HoldThing | undefined;
  /** Since when the ring shows. */
  private since: number | undefined;
  private grip: Grip | undefined;

  constructor(
    private readonly point: Point,
    private readonly pointerType: string,
    private readonly map: HoldMap,
  ) {
    const agent = map.whoAt(point, pointerType === 'mouse' ? 1 : 2);
    if (agent === undefined) return;
    const act = agent && holdOf(agent);
    if (act) {
      this.thing = { act, agent };
      this.who = agent.inspectionId;
    } else this.ground();
  }
  private ground() {
    const { map, point, pointerType } = this;
    this.thing = { act: map.groundAct(point, pointerType), at: map.groundAt(point) };
  }

  waits() {
    if (!this.thing) return;
    this.since = performance.now();
    if (!('agent' in this.thing)) return this.ground();
    const { agent } = this.thing;
    this.map.seen(this.now() ?? agent, (seen) => {
      if (!seen && this.since !== undefined) this.ground();
    });
  }

  holds(): Grip | undefined {
    const { thing, since } = this;
    const agent = this.now();
    this.over();
    if (!thing || since === undefined || ('agent' in thing && !agent)) return;
    const grip = this.map.take(
      'agent' in thing ? { ...thing, agent: agent! } : thing,
      this.point,
      this.pointerType,
    );
    if (!grip) return;
    const holding = () => !!this.grip;
    this.grip = {
      // Gone with the grip, so that the rest of the drag pans the map.
      get move() {
        return holding() ? grip.move : undefined;
      },
      end: (broken) => {
        if (!this.grip) return;
        this.grip = undefined;
        grip.end(broken);
      },
    };
    return this.grip;
  }

  over() {
    this.since = undefined;
  }

  /** The map moved on: another year, a flight, Life off. */
  drop() {
    this.over();
    this.thing = undefined;
    this.grip?.end(true);
  }

  /** While the ring fills, and as long as it leads what it holds: the camera waits. */
  get busy() {
    return this.since !== undefined || !!this.grip?.move;
  }
  /** Whom the simulation keeps still while the ring fills. */
  get still(): number | undefined {
    return this.since !== undefined && this.thing && 'agent' in this.thing ? this.who : undefined;
  }
  private now() {
    return this.who === undefined ? undefined : this.map.find(this.who);
  }

  /** All of it dim at once, then lit clockwise from the top until it takes hold. */
  ring(now: number): LiveTouch | undefined {
    const { thing, since } = this;
    if (!thing || since === undefined) return;
    const { lng, lat } = this.now() ?? {};
    const at = 'at' in thing ? thing.at : lng !== undefined && ([lng, lat!] as const);
    if (!at) return;
    const share = (now - since) / (HOLD.ms - HOLD.showMs);
    const radius = this.pointerType === 'mouse' ? RADIUS.mouse : RADIUS.touch;
    const color = COLOR[thing.act];
    return {
      id: 0,
      age: 0,
      seconds: 1,
      layer: 'over',
      at,
      draw: ({ mark }) => {
        for (let dy = -Math.ceil(radius); dy <= radius; dy++)
          for (let dx = -Math.ceil(radius); dx <= radius; dx++) {
            const part = ringPart(dx, dy, radius);
            if (!part) continue;
            const turn = (Math.atan2(dx, -dy * RINGS.aspect) / (2 * Math.PI) + 1) % 1;
            mark(part, dx, dy, turn <= share ? color : faded(color, 2), true);
          }
      },
    };
  }
}

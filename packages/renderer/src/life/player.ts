/**
 * The visitor among the simulated (SPEC.md §3 "Playing"): the room they take, and who answers when
 * they wave or honk. The world has one only while someone plays on the ground; a bird of theirs
 * takes no room and calls nobody.
 */
import { lngLatToTile, localMetricProjection } from '@atlas/shared';
import { ON_FOOT_M, type PlayerPresence } from '../play/types';
import type { TileId } from '../tiles';
import { BODY_KIND, Occupancy, type Body } from './occupancy';
import { pedestrianView, type PedestrianView } from './pedestrians';
import type { VisibleAgent } from './simulate';
import { VEHICLES } from './vehicles';

export const PLAYER = {
  person: { length: ON_FOOT_M, width: ON_FOOT_M },
  /** Others keep clear of where they will be this soon, s: here they are always a step behind. */
  aheadS: 0.3,
  /**
   * Drivers wait for them as for anyone on foot. Once they have stayed within `stayM` for
   * `patienceS`, they count as fixed ground: drivers within `roundM` steer round them, across the
   * middle of the road too, and after `insistS` creep up to them if there is no other way.
   */
  stayM: 1,
  patienceS: 6,
  insistS: 20,
  creepMps: 1.5,
  roundM: 30,
  /** They first let whoever comes the other way within this time by: going round takes some 15 s. */
  oncomingS: 18,
  /** Whoever queues this close behind someone who has to back out again backs up too. */
  queueM: 60,
  /**
   * What a cell of a cursor's reach (config.ts `POINTER`) is at least for the visitor. Zoomed in on
   * them a cell is much smaller than their own body, so nobody would notice them before they touch.
   */
  cellM: { person: 0.7, car: 1.3, bird: 0 },
  /** Others on foot this close step aside, off a narrow sidewalk if need be. */
  passM: 2,
  /** Who waves back, and how long; each a little (`everyS`) after the last. */
  wave: { reachM: 10, people: 4, seconds: 2.5, delayS: 0.2, everyS: 0.3 },
  /** Who hurries for a horn, theirs or a clicked vehicle's; and the birds that fly up for theirs. */
  horn: { aheadM: 25, sideM: 3, people: 8, birdsM: 12 },
} as const;

/** Someone the last frame showed, and who that is in the simulation. */
type Seen = {
  owner: object;
  agent: Pick<VisibleAgent, 'kind' | 'lng' | 'lat' | 'vehicle' | 'prop' | 'aboard' | 'event'>;
};

/** The visitor in one tile's metres, how far off they are along a lane, and how long they stay. */
export type InTheWay = { body: Body; view: PedestrianView; stayed: number };

export class Player {
  /** Whose room it is, in the ground index: nobody the simulation knows. */
  readonly token: object = {};
  /** Whoever waves back, from when (the emoji clock). */
  private readonly waving = new WeakMap<object, number>();
  /** Where they last stood still, and since how long, s. */
  private spot: PlayerPresence['at'];
  private stayed = 0;

  constructor(private presence: PlayerPresence) {
    this.spot = presence.at;
  }

  get driving() {
    return this.presence.kind === 'car';
  }

  /** Whether they have stayed where they are for so long that others stop waiting for them. */
  get settled() {
    return this.stayed >= PLAYER.patienceS;
  }

  /** Take in where they are now. True when they have waved or honked since the last time. */
  update(next: PlayerPresence, dt: number): boolean {
    const called = next.calls > this.presence.calls;
    this.presence = next;
    if (this.distance(this.spot) > PLAYER.stayM) {
      this.spot = next.at;
      this.stayed = 0;
    } else this.stayed += dt;
    return called;
  }

  /** Metres from them to a place. */
  private distance(at: readonly [number, number]) {
    return Math.hypot(...localMetricProjection([...this.presence.at]).to(at));
  }

  /** The room they take, and are about to within `soon` seconds, in a tile's metres. */
  body({ tile, perMeter }: { tile: TileId; perMeter: number }, soon: number = PLAYER.aheadS): Body {
    const { at, heading, speed } = this.presence;
    const p = lngLatToTile(tile, at[0], at[1]);
    const { length, width } = this.driving ? VEHICLES.car : PLAYER.person;
    const ahead = speed * soon;
    return {
      x: p.x / perMeter + (heading[0] * ahead) / 2,
      y: p.y / perMeter + (heading[1] * ahead) / 2,
      hx: heading[0],
      hy: heading[1],
      length: length + Math.abs(ahead),
      width,
      // Drivers brake for people (pedestrians.ts), so they do for the visitor's car as well.
      kind: this.settled ? BODY_KIND.fixed : BODY_KIND.human,
    };
  }

  /** Them alone in a tile's metres, for its drivers. */
  inTheWay(life: { tile: TileId; perMeter: number }, minimum: number): InTheWay {
    const body = { ...this.body(life), kind: BODY_KIND.human };
    const alone = new Occupancy();
    alone.set(this.token, [body]);
    return { body, view: pedestrianView(alone, minimum), stayed: this.stayed };
  }

  /** Whom of the people in sight their wave or horn reaches, nearest first. */
  reached(seen: readonly (Seen | undefined)[]): object[] {
    const { at, heading } = this.presence;
    const { to } = localMetricProjection([...at]);
    const near = new Map<object, number>();
    for (const target of seen) {
      if (!target || near.has(target.owner)) continue;
      const { kind, vehicle, prop, aboard, event, lng, lat } = target.agent;
      if (kind !== 'person' || vehicle || prop || aboard || event) continue;
      const [x, north] = to([lng, lat]);
      const distance = Math.hypot(x, north);
      if (this.driving) {
        const ahead = x * heading[0] - north * heading[1],
          side = Math.abs(x * heading[1] + north * heading[0]);
        if (ahead < 0 || ahead > PLAYER.horn.aheadM || side > PLAYER.horn.sideM) continue;
      } else if (distance > PLAYER.wave.reachM) continue;
      near.set(target.owner, distance);
    }
    return [...near].sort((a, b) => a[1] - b[1]).map(([owner]) => owner);
  }

  /** Someone lifts an arm to them at `clock`. */
  answer(owner: object, clock: number) {
    const from = this.waving.get(owner);
    // A wave that is due or going on goes on: waving again doesn't put their arm down.
    if (from === undefined || clock >= from + PLAYER.wave.seconds) this.waving.set(owner, clock);
  }

  /** Whether someone has an arm up for them. */
  answered(owner: object, clock: number): boolean {
    const from = this.waving.get(owner);
    return from !== undefined && clock >= from && clock < from + PLAYER.wave.seconds;
  }
}

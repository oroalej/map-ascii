/**
 * Riding along with someone who moves (SPEC.md §3 "Following"): a click on a person or vehicle
 * makes the camera keep them in the middle until the visitor takes over or they go away.
 */
import type { CameraState } from '@atlas/shared';
import { project, unproject } from './camera';
import { describeAgent } from './life/describe';
import type { VisibleAgent } from './life/simulate';

export const FOLLOW = {
  /** A click from further out comes this close, where whoever it was can be made out. */
  zoom: 19,
  /** How long the camera takes to catch up, seconds: it trails this far behind. */
  smoothS: 0.3,
  /** Slower than this, device px a second, the camera rests: the ground would hardly move. */
  restPx: 2,
  /** How long they may be missing (under a new tile, say) before the ride is over, seconds. */
  missingS: 2.5,
  /** A drag shorter than a tap's slop doesn't end it; its parts count together this long, ms. */
  pullMs: 500,
  /** `camerachange` goes out this often during a ride, ms: the page needs no more. */
  reportMs: 500,
  /** A tap holds the camera for its surface read, which needs the picture it was made on, at most, ms. */
  tapHoldMs: 1000,
} as const;

/**
 * A click this soon after the last, ms, and this close to it, CSS px, still means whoever that one was
 * on, if it is on nobody else: they and the camera move in between.
 */
export const POKE = { againMs: 1500, slop: 24 } as const;

/** `lost`: they went away. `stopped`: the visitor or the app ended it. */
export type FollowState =
  { label: string; reason?: undefined } | { label: null; reason: 'stopped' | 'lost' };

/** Whether a click can start a ride: they have a name and an identity, and aren't parked. */
export const followable = (agent: VisibleAgent): boolean =>
  agent.inspectionId !== undefined &&
  !agent.parked &&
  !agent.eventScenery &&
  !agent.prop &&
  describeAgent(agent) !== null;

type Spring = { at: number; v: number };
/**
 * A critically damped spring towards what went `from` one place `to` another meanwhile, exact for any
 * `dt`: a slow frame can't overshoot, and an uneven one keeps whoever goes evenly in the same place.
 */
const ease = (spring: Spring, from: number, to: number, dt: number) => {
  if (dt <= 0) return;
  const rate = 2 / FOLLOW.smoothS;
  const pace = (to - from) / dt,
    behind = (2 * pace) / rate;
  const off = spring.at - from + behind,
    push = (spring.v - pace + rate * off) * dt,
    fade = Math.exp(-rate * dt);
  spring.at = to - behind + (off + push) * fade;
  spring.v = pace + (spring.v - pace - rate * push) * fade;
};

/** One ride. Its places are Mercator pixels at zoom 0. */
export class Ride {
  readonly label: string;
  readonly id: number;
  readonly kind: VisibleAgent['kind'];
  private readonly x: Spring;
  private readonly y: Spring;
  private readonly z: Spring;
  private to: [number, number];
  /** Where that was at the last `step`. */
  private from: [number, number];
  private zoom: number | undefined;
  private missing = 0;

  constructor(
    agent: VisibleAgent,
    readonly generation: number | undefined,
    camera: CameraState,
    maxZoom: number,
  ) {
    this.id = agent.inspectionId!;
    this.kind = agent.kind;
    // What a vehicle is up to is soon over: its name for the whole ride is the plain one.
    this.label = describeAgent(
      agent.kind === 'vehicle' ? { ...agent, fieldLabel: undefined } : agent,
    )!;
    const [x, y] = project(camera.lng, camera.lat, 0);
    this.x = { at: x, v: 0 };
    this.y = { at: y, v: 0 };
    this.z = { at: camera.zoom, v: 0 };
    this.from = this.to = project(agent.lng, agent.lat, 0);
    const zoom = Math.min(maxZoom, FOLLOW.zoom);
    // A flock doesn't outlast a change of tiles, so a bird is watched from where the visitor is.
    if (camera.zoom < zoom && agent.kind !== 'bird') this.zoom = zoom;
  }

  is(agent: VisibleAgent) {
    return agent.inspectionId === this.id;
  }

  /** The visitor zoomed: theirs from here on. */
  keepZoom() {
    this.zoom = undefined;
  }

  /**
   * Finds them among a frame's agents. A train, or a cart and its vendor, share an identity: it
   * stays with the same part of it.
   */
  find(agents: readonly VisibleAgent[]) {
    let nearest: VisibleAgent | undefined,
      at: [number, number] | undefined,
      least = Infinity;
    for (const agent of agents) {
      if (agent.inspectionId !== this.id || agent.line || agent.prop) continue;
      const place = project(agent.lng, agent.lat, 0);
      const off = Math.hypot(place[0] - this.to[0], place[1] - this.to[1]);
      if (off < least) [nearest, at, least] = [agent, place, off];
    }
    return nearest && at && { agent: nearest, at };
  }

  /** Looks where they are now; false once they have been gone too long. */
  see(agents: readonly VisibleAgent[], generation: number | undefined, dt: number): boolean {
    if (generation !== this.generation) return false;
    const found = this.find(agents);
    if (found) {
      this.to = found.at;
      this.missing = 0;
      return true;
    }
    this.missing += dt;
    return this.missing < FOLLOW.missingS;
  }

  /** Where the camera is after `dt` seconds; the same object once it rests under a pixel away. */
  step(camera: CameraState, dt: number, dpr: number): CameraState {
    ease(this.x, this.from[0], this.to[0], dt);
    ease(this.y, this.from[1], this.to[1], dt);
    this.from = this.to;
    let { zoom } = camera;
    if (this.zoom !== undefined) {
      ease(this.z, this.zoom, this.zoom, dt);
      zoom = this.z.at;
      if (Math.abs(zoom - this.zoom) < 0.005) {
        zoom = this.zoom;
        this.zoom = undefined;
      }
    }
    const [x, y] = project(camera.lng, camera.lat, 0);
    const px = 2 ** zoom * dpr;
    if (
      zoom === camera.zoom &&
      Math.abs(this.x.at - x) * px < 1 &&
      Math.abs(this.y.at - y) * px < 1 &&
      Math.hypot(this.x.v, this.y.v) * px < FOLLOW.restPx
    )
      return camera;
    const [lng, lat] = unproject(this.x.at, this.y.at, 0);
    return { ...camera, lng, lat, zoom };
  }
}

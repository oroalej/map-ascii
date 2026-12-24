/**
 * The visitor as someone in the city (SPEC.md §3 "Playing"): moves them by the controls, keeps the
 * camera on them, and says how they look to the drawing and to the simulation. Loads on the first
 * `play()` (index.ts).
 */
import type { BBox, CameraState } from '@atlas/shared';
import type { CameraLimits } from '../camera';
import { ease, FOLLOW, type Spring } from '../follow';
import { metersPerCssPx } from '../grid';
import { BIRD_SPECIES, BirdPose } from '../life/birds';
import { MAX_STEP_S } from '../life/config';
import { animalSize, memberSize, type Body, type Point } from '../life/occupancy';
import { FLAP_PASSING, walkFlap } from '../life/people';
import type { VisibleAgent } from '../life/simulate';
import { SPRAY } from '../life/vehicle-effects';
import { isPeddlerCart, Paint, peddlerCartOffset, VEHICLES } from '../life/vehicles';
import {
  bodyOf,
  circleOf,
  createAvatar,
  isFree,
  perch,
  settle,
  stepAvatar,
  takeOff,
} from './avatar';
import { createPlayFrame, type PlayFrame } from './frame';
import { createPlayGround, type PlayTile } from './ground';
import {
  NO_STEER,
  type Avatar,
  type PlayerPresence,
  type PlayKind,
  type PlayNeighbor,
  type PlayState,
  type PlaySteer,
  type PlayWorld,
} from './types';

export const SESSION = {
  /** A start from further out comes this close: each is a figure from here, not a letter. */
  zoom: { person: 20.2, car: 19.75, bird: 20 },
  /** On a view narrower than `px`, whoever is fast needs to see further than that. */
  narrow: { px: 700, zoom: { person: 20.2, car: 19.35, bird: 19.4 } },
  /** As far out as the visitor may zoom. */
  minZoom: { person: 18, car: 18, bird: 16.5 },
  /** How far ahead of them the camera looks, seconds at their speed. */
  aheadS: { person: 0, car: 0.5, bird: 0.5 },
  /**
   * How far from the middle of the view that and a bird's circle may take them, as a share of its
   * shorter side: close up they would leave it.
   */
  asideShare: 0.25,
  /** A frame later than this moves them on by no more than it, seconds. */
  stallS: 0.3,
  /** How long the camera takes to zoom, seconds: five levels take 1.5 s. */
  zoomS: 0.33,
  /** How long they wait for the ground under them to load, at most, seconds. */
  waitS: 5,
  /** Others further off than this are in nobody's way, m. */
  nearM: 40,
  /** So far may they have gone from their shadow on the map's cells, m (`among`). */
  staleM: 1.5,
  /** While the visitor looks further away than this, the tiles in view aren't theirs, CSS px. */
  awayPx: 100,
  /** How long they wave, and how soon they can wave, honk, land or take off again, seconds. */
  waveS: 1.5,
  againS: 0.3,
  /** At most this many steps a second: whoever runs takes longer ones. */
  stepsPerS: 3.2,
  strideM: 0.7,
} as const;

/** Few wear it or drive it, and no ground or roof has it. */
const PAINT = Paint.pink;
/** Their `drawSeed`, which nobody else gets (life/exhaust.ts `drawSeedOf`): a backpack, a sedan. */
const YOU = -0x1000002;

export type PlayOptions = {
  bounds: BBox;
  maxZoom: number;
  /** How wide and high the view is, CSS px. */
  size: () => { width: number; height: number };
  /** How wet the streets are, 0-1 (life/rain.ts). */
  wet: () => number;
  /** The loaded tiles in view. */
  tiles: () => readonly PlayTile[];
  /** Their bird sat down, or took off. */
  onPerch: () => void;
  /** They waved, honked, or called as they took off. */
  onCall: (agent: VisibleAgent) => void;
};

export class PlaySession {
  /** The visitor looks around: the camera is theirs until they steer again. */
  looking = false;
  /** Them, as drawn; undefined until they have a place. */
  agent: VisibleAgent | undefined;
  /** When the camera last went after them, ms. */
  followedAt: number;

  private avatar: Avatar;
  private steering: PlaySteer = NO_STEER;
  /** The bird sat down while it was steered: it stays until the visitor lets go and steers again. */
  private held = false;
  private readonly frame: PlayFrame;
  private readonly ground: ReturnType<typeof createPlayGround>;
  private readonly neighbors: PlayNeighbor[] = [];
  /** The neighbors made so far, to use again. */
  private readonly pool: PlayNeighbor[] = [];
  private readonly world: PlayWorld;
  private readonly x: Spring = { at: 0, v: 0 };
  private readonly y: Spring = { at: 0, v: 0 };
  private readonly z: Spring;
  /** Where the camera went after last, in play meters. */
  private aim: Point | undefined;
  /** The zoom the camera is on its way to. */
  private zoomTo: number | undefined;
  /** Whether the visitor chose the zoom, so another figure keeps it. */
  private zoomed: boolean;
  /** Whether they have their place on the ground, and how long they have waited for it, seconds. */
  private placed = false;
  private waited = 0;
  /** The ground has changed, or came too late: look again whether they stand in something. */
  private recheck = true;
  private away = false;
  private at: number;
  /** Seconds played. */
  private clock = 0;
  /** Steps gone, for the gait. */
  private steps = 0;
  private wavesUntil = 0;
  private actsFrom = 0;
  private calls = 0;
  /** What `agent` was made from. */
  private readonly seen = { x: NaN, y: NaN, hx: 0, hy: 0, how: 0 };
  private around: { of: VisibleAgent[]; all: VisibleAgent[]; at: Point } | undefined;

  constructor(
    kind: PlayKind,
    camera: CameraState,
    now: number,
    private readonly options: PlayOptions,
  ) {
    this.at = this.followedAt = now;
    this.frame = createPlayFrame(camera.lng, camera.lat);
    this.ground = createPlayGround(this.frame, options.tiles);
    const [west, south, east, north] = options.bounds;
    const from = this.frame.toMeters(west, north),
      to = this.frame.toMeters(east, south);
    this.world = {
      ground: this.ground,
      neighbors: this.neighbors,
      bounds: { x0: from.x, y0: from.y, x1: to.x, y1: to.y },
    };
    this.z = { at: camera.zoom, v: 0 };
    this.zoomed = camera.zoom >= this.zoomOf(kind);
    // Facing up the screen, so the map has nothing to turn for until they do.
    this.avatar = createAvatar(kind, { x: 0, y: 0, hx: 0, hy: -1 });
    this.enter(camera);
  }

  get state(): PlayState {
    return { kind: this.avatar.kind, perched: this.avatar.perched };
  }

  /** For the simulation; undefined until they have a place. */
  get presence(): PlayerPresence | undefined {
    if (!this.agent) return undefined;
    const { kind, hx, hy, speed } = this.avatar;
    const { lng, lat } = this.agent;
    return { kind, at: [lng, lat], heading: [hx, hy], speed, calls: this.calls };
  }

  /**
   * The way they head, radians clockwise from north, which the map turns to have up. None while it is
   * to rest: before they have a place, as the visitor looks around, and under a bird that circles.
   */
  get heading(): number | undefined {
    const { avatar } = this;
    if (!this.agent || this.looking || circleOf(avatar)) return undefined;
    return Math.atan2(avatar.hx, -avatar.hy);
  }

  /** Where dogs come along to and cats run from; none for a bird. */
  get pointer(): [number, number] | undefined {
    return this.agent && this.avatar.kind !== 'bird' ? [this.agent.lng, this.agent.lat] : undefined;
  }

  private zoomOf(kind: PlayKind) {
    const { maxZoom, size } = this.options;
    const { narrow, zoom } = SESSION;
    return Math.min(maxZoom, (size().width < narrow.px ? narrow.zoom : zoom)[kind]);
  }

  /** Someone else from now on, in the same place, with the camera on them. */
  become(kind: PlayKind, camera: CameraState) {
    if (kind === this.avatar.kind) return;
    this.avatar = createAvatar(kind, this.avatar);
    this.comeBack(camera);
    this.enter(camera);
  }

  private enter(camera: CameraState) {
    const zoom = this.zoomOf(this.avatar.kind);
    if (!this.zoomed || camera.zoom < zoom) this.zoomTowards(zoom, camera);
    this.agent = this.around = undefined;
    this.placed = this.held = false;
    this.aim = undefined;
    this.waited = 0;
    this.wavesUntil = 0;
    this.recheck = true;
  }

  private zoomTowards(zoom: number, camera: CameraState) {
    if (this.zoomTo === undefined) Object.assign(this.z, { at: camera.zoom, v: 0 });
    this.zoomTo = zoom;
  }

  /** What the visitor asks for now. True when it brings the camera back from looking around. */
  steer(steer: PlaySteer, camera: CameraState): boolean {
    this.steering = steer;
    const steers = !!(steer.x || steer.y);
    this.held &&= steers;
    return steers && this.comeBack(camera);
  }

  private comeBack(camera: CameraState): boolean {
    if (!this.looking) return false;
    this.looking = false;
    const at = this.frame.toMeters(camera.lng, camera.lat);
    Object.assign(this.x, { at: at.x, v: 0 });
    Object.assign(this.y, { at: at.y, v: 0 });
    Object.assign(this.z, { at: camera.zoom, v: 0 });
    this.aim = undefined;
    return true;
  }

  /** The visitor drags the map away, to look around. */
  look() {
    this.looking = this.away = true;
  }

  /**
   * The zoom after the visitor changes it by `delta`. On its way somewhere, they change where to,
   * and it is what it was.
   */
  zoom(camera: CameraState, delta: number, limits: CameraLimits): number {
    const going = this.looking ? undefined : this.zoomTo;
    const from = going ?? camera.zoom;
    const least = Math.min(from, Math.max(limits.minZoom, SESSION.minZoom[this.avatar.kind]));
    const to = Math.min(limits.maxZoom, Math.max(least, from + delta));
    this.zoomed = true;
    this.zoomTo = going === undefined ? undefined : to;
    return going === undefined ? to : camera.zoom;
  }

  /** Another year is on the map. */
  resettle() {
    this.recheck = true;
  }

  /** Nobody watches, so nothing moves. */
  rest(now: number) {
    this.at = this.followedAt = now;
  }

  /**
   * Move on to `now`, among everyone of `lists`: the simulated agents as they are drawn, where the
   * simulation has them by now, which is a little ahead (life/glide.ts), and those it knows nothing
   * of, who work in the fields or feed the pigeons.
   */
  step(now: number, camera: CameraState, ...lists: readonly (readonly VisibleAgent[])[]) {
    const passed = Math.max(0, now - this.at) / 1000;
    const dt = Math.min(SESSION.stallS, passed);
    this.at = now;
    this.clock += dt;
    const { avatar, world } = this;
    if (avatar.kind === 'bird') this.placed = true;
    else {
      if (this.away && this.offset(camera) < SESSION.awayPx) this.away = false;
      if (!this.away) this.ground.refresh();
      this.neighbors.length = 0;
      lists.forEach((agents, i) => {
        if (lists.indexOf(agents) === i) this.gather(agents);
      });
      this.waited += passed;
      this.settle();
      if (!this.placed) return;
    }
    const { walked, perched } = avatar;
    for (let left = dt; left > 0; left -= MAX_STEP_S)
      stepAvatar(avatar, this.held ? NO_STEER : this.steering, world, Math.min(MAX_STEP_S, left));
    const gone = Math.abs(avatar.walked - walked);
    this.steps += gone / Math.max(SESSION.strideM, Math.abs(avatar.speed) / SESSION.stepsPerS);
    this.see();
    if (avatar.perched !== perched) this.perchChanged();
  }

  /** Give them a place once the ground has loaded, or has been waited for long enough. */
  private settle() {
    const { avatar, world } = this;
    const known = !this.away && this.ground.ready(avatar);
    if (!known) this.recheck = true;
    const ready = known && this.recheck;
    if (!this.placed) {
      if (!ready && this.waited < SESSION.waitS) return;
      settle(avatar, world);
      this.placed = true;
    } else if (ready && !isFree(avatar, world)) settle(avatar, world);
    if (ready) this.recheck = false;
  }

  /** Wave, honk, sit down or take off, but not over and over. */
  act() {
    const { avatar } = this;
    if (!this.placed || this.clock < this.actsFrom) return;
    this.actsFrom = this.clock + SESSION.againS;
    if (avatar.kind === 'bird') {
      if (avatar.perched) takeOff(avatar);
      else perch(avatar);
      this.held = avatar.perched && !!(this.steering.x || this.steering.y);
      this.see();
      this.perchChanged();
      return;
    }
    this.calls++;
    if (avatar.kind === 'person') this.wavesUntil = this.clock + SESSION.waveS;
    this.see();
    this.options.onCall(this.agent!);
  }

  private perchChanged() {
    this.options.onPerch();
    if (!this.avatar.perched) this.options.onCall(this.agent!);
  }

  /** Whether a place is on them, give or take `margin` m. */
  covers([lng, lat]: readonly [number, number], margin: number): boolean {
    if (!this.placed) return false;
    const { x, y, hx, hy, length, width } = bodyOf(this.avatar);
    const at = this.frame.toMeters(lng, lat);
    const dx = at.x - x,
      dy = at.y - y;
    return (
      Math.abs(dx * hx + dy * hy) <= length / 2 + margin &&
      Math.abs(dx * hy - dy * hx) <= width / 2 + margin
    );
  }

  /**
   * A simulated frame's agents with them last, for the cells that shadows and lights fall on. It
   * takes milliseconds to put everyone on those, so until the next such frame it is the same array,
   * unless they have gone far since.
   */
  among(agents: VisibleAgent[]): VisibleAgent[] {
    const { agent, around } = this;
    if (!agent) return agents;
    const { x, y } = this.avatar;
    if (around?.of === agents && Math.hypot(x - around.at.x, y - around.at.y) < SESSION.staleM)
      return around.all;
    const all = [...agents, agent];
    this.around = { of: agents, all, at: { x, y } };
    return all;
  }

  /** The same agents with them as they are by now, for the drawing. */
  shown(all: VisibleAgent[]): VisibleAgent[] {
    const { agent } = this;
    const last = all.at(-1);
    if (!agent || last === agent) return all;
    return [...(last?.you ? all.slice(0, -1) : all), agent];
  }

  /** How far they are from the middle of the view, CSS px. */
  private offset(camera: CameraState): number {
    const at = this.frame.toMeters(camera.lng, camera.lat);
    return Math.hypot(at.x - this.avatar.x, at.y - this.avatar.y) / metersPerCssPx(camera);
  }

  /** Where the camera is at `now`; the same object while that is under a pixel away. */
  follow(now: number, camera: CameraState, dpr: number): CameraState {
    const dt = Math.max(0, now - this.followedAt) / 1000;
    this.followedAt = now;
    if (this.looking) return camera;
    const { avatar, frame, x, y, z } = this;
    const scale = metersPerCssPx(camera);
    const { width, height } = this.options.size();
    const most = SESSION.asideShare * Math.min(width, height) * scale;
    const lead = Math.max(-most, Math.min(most, avatar.speed * SESSION.aheadS[avatar.kind]));
    // The camera trails by `FOLLOW.smoothS` at their speed, so it aims that much ahead of them as well.
    const ahead = avatar.speed * FOLLOW.smoothS + lead;
    const to = { x: avatar.x + avatar.hx * ahead, y: avatar.y + avatar.hy * ahead };
    const circle = circleOf(avatar);
    if (circle) {
      // The map rests under a bird that circles. Close up it goes along, but no more than it has to.
      const dx = avatar.x - circle.x,
        dy = avatar.y - circle.y;
      const along = Math.max(0, 1 - most / (Math.hypot(dx, dy) || 1));
      to.x = circle.x + dx * along;
      to.y = circle.y + dy * along;
    }
    const aim = this.aim ?? to;
    this.aim = to;
    ease(x, aim.x, to.x, dt);
    ease(y, aim.y, to.y, dt);
    let { zoom } = camera;
    if (this.zoomTo !== undefined) {
      ease(z, this.zoomTo, this.zoomTo, dt, SESSION.zoomS);
      zoom = z.at;
      if (Math.abs(zoom - this.zoomTo) < 0.005) {
        zoom = this.zoomTo;
        this.zoomTo = undefined;
      }
    }
    const from = frame.toMeters(camera.lng, camera.lat);
    const px = scale / dpr;
    if (zoom === camera.zoom && Math.abs(x.at - from.x) < px && Math.abs(y.at - from.y) < px)
      return camera;
    const [lng, lat] = frame.toLngLat({ x: x.at, y: y.at });
    return { ...camera, lng, lat, zoom };
  }

  /** Makes `agent` anew, unless they look as they did. */
  private see() {
    const { avatar, frame, seen } = this;
    const { kind, x, y, hx, hy } = avatar;
    const waves = this.clock < this.wavesUntil;
    // Its lamps flash with the horn, for whoever has the sound off.
    const honks = kind === 'car' && this.clock < this.actsFrom;
    const throws = Math.abs(avatar.speed) > SPRAY.from && this.options.wet() > SPRAY.wet;
    const how =
      kind === 'person'
        ? (Math.abs(avatar.speed) < 0.2 ? 0 : walkFlap(this.steps, 1)) + (waves ? 4 : 0)
        : kind === 'car'
          ? +avatar.braking + (honks ? 2 : 0)
          : avatar.perched && !avatar.speed
            ? BirdPose.perched
            : Math.floor(this.clock * BIRD_SPECIES.egret.flap) & 1;
    if (
      this.agent &&
      seen.x === x &&
      seen.y === y &&
      seen.hx === hx &&
      seen.hy === hy &&
      seen.how === how
    )
      return;
    Object.assign(seen, { x, y, hx, hy, how });
    const [lng, lat] = frame.toLngLat(avatar);
    const who = {
      you: true as const,
      drawSeed: YOU,
      lng,
      lat,
      ahead: frame.toLngLat({ x: x + hx, y: y + hy }),
    };
    if (kind === 'person') {
      const flap = how & 3;
      const look = { figure: 'adult' as const, paint: PAINT, lateral: 0, back: 0, flap };
      // On the move the arm is up only between steps: whoever has it up has no legs to walk with.
      const hails = waves && (!avatar.speed || flap & FLAP_PASSING);
      this.agent = { ...who, kind, flap: 0, people: [hails ? { ...look, pose: 'hail' } : look] };
    } else if (kind === 'car') {
      this.agent = {
        ...who,
        kind: 'vehicle',
        vehicle: 'car',
        side: frame.toLngLat({ x: x - hy, y: y + hx }),
        paint: PAINT,
        flap: 0,
        ...(throws && { speed: Math.abs(avatar.speed) }),
        ...(honks
          ? { lamps: { kind: 'hazard', on: true } }
          : avatar.braking && { lamps: { kind: 'brake' } }),
      };
    } else {
      const pose = how as BirdPose;
      this.agent = { ...who, kind, flap: how & 1, bird: { species: 'egret', pose } };
    }
  }

  /** Whoever of `agents` is near them on the ground, as bodies in play meters. */
  private gather(agents: readonly VisibleAgent[]) {
    const { avatar, frame } = this;
    const { x, y } = avatar;
    const [west, north] = frame.toLngLat({ x: x - SESSION.nearM, y: y - SESSION.nearM });
    const [east, south] = frame.toLngLat({ x: x + SESSION.nearM, y: y + SESSION.nearM });
    for (const agent of agents) {
      const { lng, lat } = agent;
      if (lng < west || lng > east || lat < south || lat > north) continue;
      if (agent.kind === 'boat' || agent.kind === 'bird') continue;
      if (agent.aboard || agent.line || agent.prop) continue;
      this.bodiesOf(agent);
    }
  }

  private bodiesOf(agent: VisibleAgent) {
    const { kind, vehicle, people, peddler } = agent;
    const at = this.frame.toMeters(agent.lng, agent.lat);
    let hx = 0,
      hy = -1;
    if (agent.ahead) {
      const to = this.frame.toMeters(...agent.ahead);
      const length = Math.hypot(to.x - at.x, to.y - at.y);
      if (length > 0) [hx, hy] = [(to.x - at.x) / length, (to.y - at.y) / length];
    }
    if (kind === 'dog' || kind === 'cat') {
      this.neighbor('animal', at, hx, hy, animalSize(kind));
      return;
    }
    if (vehicle)
      this.neighbor(vehicle === 'carabao' ? 'animal' : 'vehicle', at, hx, hy, VEHICLES[vehicle]);
    if (kind !== 'person') return;
    if (peddler && isPeddlerCart(peddler.prop))
      this.neighbor('vehicle', at, hx, hy, VEHICLES[peddler.prop], peddlerCartOffset(peddler.prop));
    if (people)
      for (const { figure, lateral, back } of people)
        this.neighbor('person', at, hx, hy, memberSize(figure), -back, lateral);
    else if (!vehicle) this.neighbor('person', at, hx, hy, memberSize('adult'));
  }

  /** Someone `forward` m ahead of `at` and `right` m to its right. */
  private neighbor(
    kind: PlayNeighbor['kind'],
    at: Point,
    hx: number,
    hy: number,
    { length, width }: Pick<Body, 'length' | 'width'>,
    forward = 0,
    right = 0,
  ) {
    const i = this.neighbors.length;
    const one = (this.pool[i] ??= {
      kind,
      body: { x: 0, y: 0, hx: 0, hy: 0, length: 0, width: 0 },
    });
    one.kind = kind;
    const { body } = one;
    body.x = at.x + hx * forward - hy * right;
    body.y = at.y + hy * forward + hx * right;
    body.hx = hx;
    body.hy = hy;
    body.length = length;
    body.width = width;
    this.neighbors.push(one);
  }
}

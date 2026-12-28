import { gathererShare } from './gatherer-share';
import { peopleShare } from './mover-share';
/** Admission adapter: the social controller never writes route cursors or meeting paths. */
import { inTile, PLACE_CODES, PLACE_STRIDE, SITE_STRIDE, LifeLine } from './geometry';
import {
  MOMENTS,
  Moments,
  type MomentActor,
  type MomentAnchor,
  type MomentContext,
} from './moments';
import { SOCIAL_TURN, WALK_PACE } from './config';
import { FIGURE_SIZE_M, figureFit, type PersonPose } from './people';
import { headingTurn } from './walking';
import { walkerKind } from './walker-kinds';
import type { Gatherer, LifeEnv, Mover, Stall, TileLife } from './simulate';
import {
  LIFE_SITE_KINDS,
  traitOf,
  type DialogueAnchor,
  type DialogueChoice,
  type GreetingPeriods,
} from '@atlas/shared';
import { dialogueDay, wetAfterRain, type DialogueMemory } from './dialogue';
import { nearbyAnchors } from './nearby-anchors';
import { SceneSpeechHost } from './scene-speech-host';

type Owner = Mover | Gatherer;
type Guard = (owner: Mover | Gatherer, before?: Mover | Gatherer, reserve?: boolean) => boolean;
type Facing = NonNullable<Owner['momentFacing']>;
/** Someone still slowing down for a moment: they turn once they stand. */
const walking = (owner: Owner) => 'kind' in owner && (owner.v ?? 0) > 0;
/** Where the sky is open before whoever stands there. */
const OUTLOOKS = new Set<DialogueAnchor>(['plaza', 'monument', 'fountain', 'river']);
export type MomentOptions = {
  enabled?: boolean;
  rng?: () => number;
  dialogue?: readonly DialogueChoice[];
  periods?: Readonly<GreetingPeriods>;
  memory?: DialogueMemory;
};
export class MomentHost {
  readonly moments: Moments<Owner>;
  readonly sceneHost: SceneSpeechHost;
  get scenes() {
    return this.sceneHost.speech;
  }
  speaking(owner: object) {
    if (!this.moments.size && !this.scenes.size) return false;
    return this.moments.busy(owner) || this.scenes.busy(owner) || this.scenes.voiceActive(owner);
  }
  get voiceCompletions() {
    return [...this.moments.voiceCompletions, ...this.scenes.voiceCompletions];
  }
  private inspected?: object;
  private heldPoses: (PersonPose | undefined)[] = [];
  /** Hold only the selected person's gesture; exchanges and other participants continue. */
  pose(owner: Owner | Stall, member = 0): PersonPose | undefined {
    if (owner === this.inspected) return this.heldPoses[member];
    return this.livePose(owner, member);
  }
  private livePose(owner: Owner | Stall, member: number): PersonPose | undefined {
    if (member === 0 && 'kind' in owner && this.tile.scenes.waving(owner)) return 'hail';
    const pose = this.moments.pose(owner);
    if (pose && 'kind' in owner && walking(owner)) return;
    // Turning back from a moment, they still stand as they did.
    const turning = this.turns.size > 0 && this.turns.has(owner as Owner);
    return pose ?? (turning ? 'attentive' : this.scenes.pose(owner, member));
  }
  /** Who is still turning: to the way a moment has them face, or (`to` undefined) back to theirs. */
  private readonly turns = new Map<Owner, { to?: Facing; seconds: number }>();
  /** Whether someone stands still for a moment, or to turn back from one. */
  holds(owner: Owner): boolean {
    return this.moments.busy(owner) || this.turns.has(owner);
  }
  private actors = new WeakMap<Owner, MomentActor<Owner>>();
  private readonly candidates: MomentActor<Owner>[] = [];
  private readonly living = new Set<Owner>();
  private readonly poseScratch = { x: 0, y: 0, hx: 0, hy: 0 };
  private readonly anchors: MomentAnchor[] = [];
  private readonly sceneAnchors: MomentAnchor[] = [];
  private readonly stallAnchors = new WeakMap<Stall, MomentAnchor>();
  constructor(
    private readonly tile: TileLife,
    seed: number,
    options: MomentOptions = {},
  ) {
    this.sceneHost = new SceneSpeechHost(tile, seed, options);
    this.moments = new Moments<Owner>(
      seed,
      options.enabled ?? true,
      options.rng,
      options.dialogue,
      options.periods,
      options.memory,
    );
    const places = tile.geo.places;
    for (let i = 0; i < places.length; i += PLACE_STRIDE)
      if (
        ['monument', 'fountain', 'bench'].includes(PLACE_CODES[places[i + 2]!]!) &&
        inTile({ x: places[i]!, y: places[i + 1]! })
      )
        this.anchors.push({
          x: places[i]!,
          y: places[i + 1]!,
          source: i / PLACE_STRIDE,
          kind:
            PLACE_CODES[places[i + 2]!] === 'bench'
              ? 'seat'
              : (PLACE_CODES[places[i + 2]!] as 'monument' | 'fountain'),
        });
    const geo = tile.geo;
    for (let i = 0; i < geo.sites.length; i += SITE_STRIDE) {
      const kind = LIFE_SITE_KINDS[geo.sites[i + 2]!];
      if (
        (kind === 'stop' || kind === 'terminal') &&
        inTile({ x: geo.sites[i]!, y: geo.sites[i + 1]! })
      )
        this.anchors.push({ x: geo.sites[i]!, y: geo.sites[i + 1]!, source: -1 - i, kind: 'stop' });
    }
    for (let i = 0; i < geo.kinds.length; i++)
      if (geo.kinds[i] === LifeLine.plaza) {
        const at = geo.starts[i]! * 2;
        this.anchors.push({
          x: geo.coords[at]!,
          y: geo.coords[at + 1]!,
          source: -10000 - i,
          kind: 'plaza',
        });
      }
    const talkedOf = new Set<DialogueAnchor | undefined>(
      options.dialogue?.map((entry) => entry.conditions?.anchor),
    );
    this.anchors.push(...nearbyAnchors(geo, tile.perMeter, (kind) => talkedOf.has(kind)));
  }
  private refresh(near?: (x: number, y: number) => boolean) {
    const out = this.candidates;
    out.length = 0;
    const update = (owner: Mover | Gatherer) => {
      if (owner === this.inspected || (near && !near(owner.x, owner.y))) return;
      const walker = 'kind' in owner ? owner.group?.[0] : owner.walker;
      if (!walker) return;
      let actor = this.actors.get(owner);
      if (!actor) {
        actor = {
          owner,
          type: 'kind' in owner ? 'walker' : 'gatherer',
          x: 0,
          y: 0,
          hx: 0,
          hy: 0,
          figure: walker.figure,
          trait: traitOf(owner.rank),
          idle: false,
        };
        this.actors.set(owner, actor);
      }
      const pose = 'kind' in owner ? this.tile.pose(owner, this.poseScratch) : owner;
      // Where a walker would come to a stand, so that people who stop for each other keep apart.
      const v = 'kind' in owner ? (owner.v ?? 0) : 0;
      const stop = (v * v) / (2 * WALK_PACE.brake * this.tile.perMeter);
      actor.x = pose.x + owner.hx * stop;
      actor.y = pose.y + owner.hy * stop;
      actor.hx = owner.hx;
      actor.hy = owner.hy;
      actor.idle = owner.pause > 0;
      actor.figure = walker.figure;
      if (!('kind' in owner)) {
        actor.place = owner.place;
        actor.source = this.source(owner);
      }
      out.push(actor);
    };
    for (const m of this.tile.movers)
      if (m.kind === 'person' && m.group?.length === 1 && inTile(m)) update(m);
    for (const g of this.tile.gatherers)
      if (
        !g.seasonal &&
        !g.buys &&
        !g.sent &&
        g.behavior !== 'sit' &&
        g.behavior !== 'work' &&
        inTile(g)
      )
        update(g);
    return out;
  }
  /** Whether somebody there is as near to a plaza, a monument or the river as those who look at it. */
  outlook(at: { x: number; y: number }): boolean {
    const reach = MOMENTS.look.reach * this.tile.perMeter;
    return this.anchors.some(
      ({ kind, x, y }) => OUTLOOKS.has(kind) && Math.hypot(x - at.x, y - at.y) <= reach,
    );
  }
  private source(owner: Gatherer): number | undefined {
    return owner.source;
  }
  clear() {
    this.inspected = undefined;
    this.heldPoses.length = 0;
    this.sceneHost.clear();
    this.moments.clear((actor) => {
      actor.owner.momentFacing = undefined;
    });
    for (const owner of this.tile.movers) owner.momentFacing = undefined;
    for (const owner of this.tile.gatherers) owner.momentFacing = undefined;
    for (const owner of this.turns.keys()) owner.momentFacing = undefined;
    this.turns.clear();
    this.actors = new WeakMap();
    this.candidates.length = 0;
    this.living.clear();
    this.sceneAnchors.length = 0;
  }
  /**
   * Turn back the way they go, by at most `most` radians. What the guard refuses is retried, and
   * at last left to guarded movement: never an unguarded orientation snap.
   */
  release(owner: Owner, guard?: Guard, most = Infinity): boolean {
    return !owner.momentFacing || this.turn(owner, undefined, most, guard);
  }
  /** One guarded step of a turn toward `to`, or back to their own heading; whether it is done. */
  turn(owner: Owner, to: Facing | undefined, most: number, guard?: Guard): boolean {
    const from = this.facing(owner);
    const { hx, hy } = to ?? owner;
    const angle = headingTurn(from.hx, from.hy, hx, hy);
    if (to && owner.momentFacing && Math.abs(angle) < 1e-6) return true;
    if (Math.abs(angle) <= most) return this.tryFacing(owner, to && { hx, hy }, guard);
    const by = Math.sign(angle) * most;
    const c = Math.cos(by),
      s = Math.sin(by);
    this.tryFacing(owner, { hx: from.hx * c - from.hy * s, hy: from.hx * s + from.hy * c }, guard);
    return false;
  }
  private facing(owner: Owner): Facing {
    return (
      owner.momentFacing ?? ('kind' in owner ? this.tile.pose(owner, this.poseScratch) : owner)
    );
  }
  /** Admit a facing that fits now; they come to a stand and turn to it over the next steps. */
  private face(owner: Owner, to: Facing, guard?: Guard): boolean {
    const from = this.facing(owner);
    if (!walking(owner) && Math.abs(headingTurn(from.hx, from.hy, to.hx, to.hy)) < 0.05) {
      this.turns.delete(owner);
      return this.tryFacing(owner, to, guard);
    }
    if (!this.tryFacing(owner, to, guard, false)) return false;
    this.turns.set(owner, { to, seconds: 0 });
    return true;
  }
  /** Someone who left the tile turns back in the one they went to, as they walk on. */
  forget(owner: Owner) {
    this.turns.delete(owner);
  }
  private leave(owner: Owner) {
    if (owner.momentFacing) this.turns.set(owner, { seconds: 0 });
    else this.turns.delete(owner);
  }
  private stepTurns(dt: number, here: (owner: Owner) => boolean, guard?: Guard) {
    const most = SOCIAL_TURN.radPerS * dt;
    for (const [owner, turn] of this.turns) {
      if (owner === this.inspected) continue;
      const { to } = turn;
      // Ordinary guarded movement brings round whoever is out of view or off on a visit.
      if (!to && (!here(owner) || ('kind' in owner && this.tile.scenes.visits.has(owner)))) {
        this.turns.delete(owner);
        continue;
      }
      if (walking(owner)) continue;
      turn.seconds += dt;
      let done = this.turn(owner, to, most, guard);
      if (!to && !done && 'kind' in owner) {
        const facing = owner.momentFacing;
        const left = facing && headingTurn(owner.hx, owner.hy, facing.hx, facing.hy);
        // Something else may have them look ahead again already.
        if (left === undefined) done = true;
        else if (Math.abs(left) <= SOCIAL_TURN.setOff) {
          // The same facing, as what is left of a bend: they walk on and it eases out.
          owner.momentFacing = undefined;
          owner.bend = left;
          owner.roadYaw = undefined;
          done = true;
        }
      }
      if (done || (!to && turn.seconds >= SOCIAL_TURN.patience)) this.turns.delete(owner);
    }
  }
  /** Take a facing if every body fits it, or with `keep` false only find out. */
  private tryFacing(owner: Owner, next: Facing | undefined, guard?: Guard, keep = true) {
    if (owner === this.inspected) return false;
    const before = { ...owner };
    if (next) owner.momentFacing = next;
    else {
      owner.momentFacing = undefined;
      if ('kind' in owner && owner.bend) owner.bend = undefined;
    }
    const fits = this.tile.canIdle(owner) && (!guard || guard(owner, before, keep));
    if (!fits || !keep) {
      if (before.momentFacing) owner.momentFacing = before.momentFacing;
      else owner.momentFacing = undefined;
      if ('kind' in owner && owner.bend === undefined) owner.bend = (before as Mover).bend;
    }
    return fits;
  }
  step(
    dt: number,
    zoom: number,
    env: LifeEnv | undefined,
    near: ((x: number, y: number) => boolean) | undefined,
    guard: Guard | undefined,
    cellWidth: number,
    cellAspect: number,
    inspected?: object,
  ) {
    if (inspected !== this.inspected) {
      this.heldPoses.length = 0;
      if (inspected) {
        const owner = inspected as Owner | Stall;
        const members = 'kind' in owner ? (owner.group?.length ?? 1) : 1;
        for (let member = 0; member < members; member++)
          this.heldPoses.push(this.livePose(owner, member));
      }
      this.inspected = inspected;
    }
    const { tile } = this;
    const anchors = this.sceneAnchors;
    anchors.length = 0;
    for (const anchor of this.anchors) anchors.push(anchor);
    for (let i = 0; i < tile.stalls.length; i++) {
      const stall = tile.stalls[i]!;
      if (stall.open === false) continue;
      let anchor = this.stallAnchors.get(stall);
      if (!anchor) {
        anchor = { x: stall.x, y: stall.y, source: -20000 - i, kind: 'stall' };
        this.stallAnchors.set(stall, anchor);
      }
      anchor.x = stall.x;
      anchor.y = stall.y;
      anchors.push(anchor);
    }
    const sceneChecks = this.sceneHost.step(dt, zoom, env, near, anchors);
    const here = (owner: Owner) =>
      inTile(owner) &&
      (!near || near(owner.x, owner.y)) &&
      ('kind' in owner
        ? !env?.levels || owner.rank < peopleShare(owner, env.levels)
        : owner.rank < gathererShare(owner, env?.levels));
    const eligible = (actor: MomentActor<Owner>) => {
      const owner = actor.owner;
      if (!here(owner) || tile.scenes.underCloud(owner) || tile.wades(owner)) return false;
      if ('kind' in owner) {
        if (
          owner.kind !== 'person' ||
          owner.group?.length !== 1 ||
          this.scenes.busy(owner) ||
          tile.scenes.visits.has(owner) ||
          tile.scenes.cursorHolding(owner) ||
          walkerKind(owner, env?.minutes) === 'hurried'
        )
          return false;
      } else if (owner.seasonal !== undefined || this.source(owner) === undefined) return false;
      return tile.canIdle(owner);
    };
    const living = this.living;
    const c: MomentContext<Owner> = {
      zoom,
      rain: env?.rain ?? 0,
      falls: env?.falls,
      wetStreets: wetAfterRain(env),
      minutes: env?.minutes,
      wind: env?.wind?.strength,
      sunAltitude: env?.sunAltitude,
      cover: env?.cover,
      clock: env?.clock,
      day: dialogueDay(env),
      reserved: this.scenes.foregroundSize,
      sceneChecks,
      perMeter: tile.perMeter,
      anchors,
      actors: () => {
        living.clear();
        for (const owner of tile.movers) living.add(owner);
        for (const owner of tile.gatherers) living.add(owner);
        return this.refresh(near);
      },
      alive: (actor) => living.has(actor.owner),
      eligible,
      clearance: (actor) => {
        // Adults may have a canopy at any daylight setting: include it conservatively.
        const figure = actor.figure === 'adult' ? 'umbrella' : 'child';
        const width = Math.max(0, cellWidth),
          height = width * Math.max(1, cellAspect);
        const diagonal = Math.hypot(width, height);
        const size = FIGURE_SIZE_M[figure];
        const fit = figureFit(figure, width > 0 ? size / width : 0);
        // A one-cell glyph anywhere in the cell, a 2x2 figure, or a rotated square stamp
        // plus the boundary cells. Sum of radii guarantees distinct packed cell footprints.
        return (
          (fit === 'stamp'
            ? size / Math.SQRT2 + diagonal
            : fit === 'big'
              ? 2 * diagonal
              : diagonal) + 0.05
        );
      },
      face: (actor, hx, hy) => this.face(actor.owner, { hx, hy }, guard),
      facing: (actor) => !this.turns.has(actor.owner),
      release: (actor) => this.leave(actor.owner),
    };
    this.moments.step(dt, c);
    if (this.turns.size) this.stepTurns(dt, here, guard);
    this.scenes.reconcile(MOMENTS.capacity - this.moments.size, (owner) =>
      this.moments.busy(owner),
    );
  }
  /** Paused monument visitors face the monument without enrolling in a timed hold. */
  attend(owner: Gatherer, guard?: Guard) {
    if (
      !this.moments.enabled ||
      owner.place !== 'monument' ||
      owner.pause <= 0 ||
      this.moments.busy(owner)
    )
      return;
    const d = Math.hypot(owner.cx - owner.x, owner.cy - owner.y);
    if (d <= 1e-9) return;
    this.tryFacing(owner, { hx: (owner.cx - owner.x) / d, hy: (owner.cy - owner.y) / d }, guard);
  }
}

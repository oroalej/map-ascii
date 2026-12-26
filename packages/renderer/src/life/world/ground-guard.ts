/** Keeps bodies apart across tiles, for a whole step. */
import { bandVisibility } from '@atlas/shared';
import { EXTENT, lngLatToTile, metersPerUnit, tileToLngLat } from '../../raster/tile-space';
import {
  isWalker,
  LANE,
  LIFE_ZOOM,
  MAX_TILE_AGENTS,
  MEET,
  RECOVERY,
  SQUEEZE,
  usableLines,
} from '../config';
import type { ContinuityRejection } from '../diagnostics';
import { emergencyParked } from '../emergency';
import { eventActor, eventBodySize } from '../event-actors';
import { frameBetween } from '../frames';
import { gathererShare } from '../gatherer-share';
import type { LifeLine } from '../geometry';
import { eventBridgeAllows } from '../ground-events';
import { moverShare, peopleShare } from '../mover-share';
import {
  bodiesOverlap,
  type Body,
  BODY_KIND,
  bodyCorners,
  Occupancy,
  segmentBody,
  sweptBodyOverlap,
} from '../occupancy';
import { pedestrianView, type PedestrianView } from '../pedestrians';
import type { LngLatBounds } from '../procession';
import { GroundProcessionScene } from '../procession-street';
import {
  type Gatherer,
  type GroundAgent,
  type Mover,
  type Parked,
  type Stall,
  viewIn,
} from '../tile/actors';
import type { TileLife } from '../tile/tile-life';
import { type CraftType, VEHICLES } from '../vehicles';
import { activityNear } from './emergencies';
import { eventScope, releaseEventActors } from './events';
import { prepareGroundTerrain, revalidateTerrain } from './ground';
import type { LifeWorld } from './life-world';
import { barsVendor } from './peddlers';
import { reconcileSeasonalTerrain, terrainKey } from './seasons';
import type { WorldGroundGuard } from './shapes';
import { narrowIndex } from './works';

/** Bodies as they count while they squeeze past something. */
const squeezed = (bodies: readonly Body[]): Body[] =>
  bodies.map((b) => ({
    ...b,
    width: Math.max(0.4, b.width - SQUEEZE.width),
    length: Math.max(0.4, b.length - SQUEEZE.length),
  }));

/** Whether a body on the ground is that of a parked vehicle. */
const isParked = (owner: object) => !('kind' in owner) && 'vehicle' in owner && 'paint' in owner;

/** Whether it is a vehicle that is parked, or stands just now. */
const stands = (owner: object) => {
  const { kind, v } = owner as Partial<Mover>;
  return isParked(owner) || (kind === 'vehicle' && v !== undefined && Math.abs(v) < 1e-6);
};

/** `LifeWorld.groundGuardSteps`. */
export function* groundGuardSteps(
  world: LifeWorld,
  minimum = 0,
  fresh?: ReadonlySet<TileLife>,
  bounds?: LngLatBounds,
  allBodies = false,
  region?: ReadonlySet<TileLife>,
  cooperative = true,
  admitEvents = false,
  eventBounds?: LngLatBounds,
  shows?: (kind: Mover['kind']) => boolean,
): Generator<void, WorldGroundGuard, void> {
  const buildStart = world.profiler?.time();
  const occupied = new Occupancy();
  const admission = eventBounds ? new Occupancy() : occupied;
  const reservations = new Map<GroundAgent, readonly Body[]>();
  const physicalReservations = new Map<GroundAgent, readonly Body[]>();
  const eventDenials = new WeakSet<object>();
  // Ordinary attendants are visible query bodies, but are not collision reservations.
  let queryOnly: Occupancy | undefined;
  const key = terrainKey(world, [...world.tiles.keys()]);
  const rebuild = world.groundTerrain?.key !== key;
  if (rebuild) world.groundTerrain = yield* prepareGroundTerrain(world, [...world.tiles], true);
  if (world.eventReservations && world.eventReservations.terrain !== world.groundTerrain)
    releaseEventActors(world, false, true);
  const { blocked, vehicleBlocked, water, ref } = world.groundTerrain!;
  const origin = (life: TileLife) => {
    const found = world.groundTerrain!.origins.get(life);
    if (found) return found;
    const scale = 2 ** (ref!.tile.z - life.tile.z);
    const at = {
      x: ((life.tile.x * scale - ref!.tile.x) * EXTENT) / ref!.perMeter,
      y: ((life.tile.y * scale - ref!.tile.y) * EXTENT) / ref!.perMeter,
      scale: (scale * life.perMeter) / ref!.perMeter,
    };
    world.groundTerrain!.origins.set(life, at);
    return at;
  };
  const buffer = (owner: object) => {
    let pair = world.groundBuffers.get(owner);
    if (!pair) world.groundBuffers.set(owner, (pair = { live: [], trial: [] }));
    return pair;
  };
  const toRef = (o: ReturnType<typeof origin>, b: Body): Body => {
    b.x = o.x + b.x * o.scale;
    b.y = o.y + b.y * o.scale;
    b.length *= o.scale;
    b.width *= o.scale;
    return b;
  };
  const owners = new WeakMap<object, TileLife>();
  const physicalShapes = new WeakMap<object, Body[]>();
  const physicalShape = (owner: object, b: Body, i: number): Body => {
    const life = owners.get(owner);
    if (!life) return b; // Parked bodies already use physical dimensions.
    let shapes = physicalShapes.get(owner);
    if (!shapes) {
      shapes = life.groundBodies(owner as GroundAgent).map((p) => toRef(origin(life), p));
      physicalShapes.set(owner, shapes);
    }
    const p = shapes[i] ?? physicalReservations.get(owner as GroundAgent)?.[i - shapes.length];
    if (!p) return b;
    p.x = b.x;
    p.y = b.y;
    p.hx = b.hx;
    p.hy = b.hy;
    return p;
  };
  const bodies = (life: TileLife, owner: GroundAgent, out: Body[], identity = owner) => {
    // A detached preview can be in a destination frame while its actor still
    // belongs to the source. Physical dimensions and yielding use that owner.
    if (!owners.has(identity)) owners.set(identity, life);
    const o = origin(life);
    life.groundBodies(owner, minimum, out, identity);
    for (const b of out) toRef(o, b);
    return out;
  };
  if (rebuild) {
    revalidateTerrain(world);
    for (const life of world.tiles.values()) life.setLaneTerrain(world.laneTerrain(life));
  }
  const closure = world.trafficClosure();
  if (!rebuild)
    for (const life of world.tiles.values())
      if (closure || life.hasSuppressedActors) reconcileSeasonalTerrain(world, life);
  const roadAccess = world.groundTerrain!.roadAccess;
  const levels = world.outLevels;
  const diagnostics = world.profiler?.lifeDiagnostics;
  const diagnoseOccupancy =
    diagnostics &&
    ((owner: GroundAgent, next: readonly Body[], ignore?: object, physicalOnly = false) => {
      const blocker = occupied.firstConflict(
        owner,
        next,
        ignore,
        physicalOnly ? physicalShape : undefined,
      );
      const tags: string[] = [];
      if (blocker && 'kind' in blocker) {
        const m = blocker as Mover;
        if (bandVisibility(LIFE_ZOOM[m.kind], diagnostics.zoom) < 1) tags.push('hiddenAtZoom');
        if (world.lastLevels && m.rank >= moverShare(m, world.lastLevels) * diagnostics.crowd)
          tags.push('hiddenByCrowd');
        if (
          'kind' in owner &&
          owner.kind === 'vehicle' &&
          m.kind === 'vehicle' &&
          owner.hx * m.hx + owner.hy * m.hy < 0
        )
          tags.push('opposingVehicle');
      } else if (blocker && world.lastLevels) {
        const ground = blocker as Gatherer | Stall;
        if (bandVisibility(LIFE_ZOOM.person, diagnostics.zoom) < 1) tags.push('hiddenAtZoom');
        const level =
          'place' in ground
            ? world.lastLevels.places[ground.place]
            : 'shirt' in ground
              ? peopleShare(ground, world.lastLevels)
              : undefined;
        if (level !== undefined && ground.rank >= level * diagnostics.crowd)
          tags.push('hiddenByCrowd');
      }
      diagnostics.reject(owner, 'occupancy', blocker, tags);
    });
  let visited = 0;
  for (const life of world.tiles.values()) {
    if (region && !region.has(life)) continue;
    const o = origin(life);
    const near = bounds && activityNear(world, life, bounds, 100 * life.perMeter);
    const inView = (p: { x: number; y: number }) => !near || near(p.x, p.y);
    const admissionNear = eventBounds && viewIn(life.tile, eventBounds, 100 * life.perMeter);
    const inAdmission = (p: { x: number; y: number }) =>
      !!eventBounds && (!admissionNear || admissionNear(p.x, p.y));
    const standing = (p: Parked | Stall, vehicle: CraftType) => {
      if ((!inView(p) && !inAdmission(p)) || !world.owns(life, p)) return;
      const { length, width } = VEHICLES[vehicle];
      const { perMeter } = life;
      const out = buffer(p).live;
      const b = out[0] ?? (out[0] = { x: 0, y: 0, hx: 0, hy: 0, length: 0, width: 0 });
      b.x = p.x / perMeter;
      b.y = p.y / perMeter;
      b.hx = p.hx;
      b.hy = p.hy;
      b.length = length;
      b.width = width;
      b.kind = vehicle === 'cart' ? BODY_KIND.fixed : BODY_KIND.vehicle;
      out.length = 1;
      toRef(o, b);
      if (inView(p)) occupied.set(p, out);
      if (inAdmission(p)) admission.set(p, out);
    };
    for (const p of life.parked) {
      standing(p, p.vehicle);
      if (cooperative && ++visited % 32 === 0) yield;
    }
    // Closed carts and those above the vendor level aren't drawn (`visible`), so aren't there.
    for (const s of life.seasonalStalls.length ? life.allStalls() : life.stalls) {
      if (cooperative && ++visited % 32 === 0) yield;
      const moving =
        inView(s) &&
        (allBodies ||
          ((!shows || shows('person')) &&
            s.open !== false &&
            (!levels || s.rank < peopleShare(s, levels))));
      const admitting = inAdmission(s);
      if ((!moving && !admitting) || !world.owns(life, s)) continue;
      const out = bodies(life, s, buffer(s).live);
      if (admitting) admission.set(s, out);
      if (moving) {
        if (allBodies || life.seasonalStalls.includes(s)) occupied.set(s, out);
        else {
          // Admission retains the complete inflated cart/attendant pair. Ordinary
          // movement reserves the physical cart without mutating that shared pair.
          occupied.set(s, [
            {
              ...out[0]!,
              length: VEHICLES.cart.length * o.scale,
              width: VEHICLES.cart.width * o.scale,
            },
          ]);
          // One at the end of their stall is no more in the way than that is.
          if (!s.tucked) (queryOnly ??= new Occupancy()).set(s, [out[1]!]);
        }
      }
    }
    if (fresh?.has(life)) continue;
    for (const m of life.movers) {
      if (cooperative && ++visited % 32 === 0) yield;
      if (
        world.owns(life, m) &&
        !life.scenes.hidden(m) &&
        (m.kind === 'vehicle' || isWalker(m.kind)) &&
        ((inView(m) &&
          (allBodies || !shows || shows(m.kind)) &&
          (allBodies || !levels || m.rank < moverShare(m, levels))) ||
          inAdmission(m))
      ) {
        const out = bodies(life, m, buffer(m).live);
        if (
          inView(m) &&
          (allBodies || !shows || shows(m.kind)) &&
          (allBodies || !levels || m.rank < moverShare(m, levels))
        )
          occupied.set(m, out);
        if (inAdmission(m)) admission.set(m, out);
      }
    }
    for (const g of life.gatherers) {
      if (cooperative && ++visited % 32 === 0) yield;
      if (
        world.owns(life, g) &&
        ((inView(g) &&
          (allBodies || !shows || shows('person')) &&
          (allBodies || g.rank < gathererShare(g, levels))) ||
          inAdmission(g))
      ) {
        const out = bodies(life, g, buffer(g).live);
        if (
          inView(g) &&
          (allBodies || !shows || shows('person')) &&
          (allBodies || g.rank < gathererShare(g, levels))
        )
          occupied.set(g, out);
        if (inAdmission(g)) admission.set(g, out);
      }
    }
  }
  if (ref && world.crowds && (!shows || shows('person')))
    for (const [owner, body] of world.crowds.inStreet(ref))
      (queryOnly ??= new Occupancy()).set(owner, [body]);
  const run = world.procession();
  const scene = run && world.scenes.get(run.id);
  if (admitEvents) {
    for (const life of world.tiles.values()) life.eventPopulation = 0;
    world.eventAgents = [];
  }
  if (ref && run && scene instanceof GroundProcessionScene) {
    const scope = eventScope(world, run);
    if (admitEvents) {
      const cached = (world.eventReservations = {
        terrain: world.groundTerrain!,
        scope,
        scene,
        actors: [] as { token: object; body: Body; owner: TileLife }[],
        spans: [] as { token: object; body: Body }[],
      });
      const candidates = scene.agents(run.progress, world.clock, {
        scope,
        inspection: world.inspection,
        owner: (id) => {
          let owner = world.eventOwners.get(id);
          if (!owner) world.eventOwners.set(id, (owner = {}));
          return owner;
        },
      });
      const arrivals = scene.route.kind === 'mass' ? new Occupancy() : undefined;
      const terrain = world.groundTerrain!;
      if (world.eventTileDescriptors?.terrain !== terrain)
        world.eventTileDescriptors = {
          terrain,
          tiles: [...world.tiles.values()]
            .sort((a, b) => b.tile.z - a.tile.z)
            .map((life) => {
              const o = origin(life),
                units = life.perMeter / o.scale;
              return {
                life,
                x: o.x,
                y: o.y,
                endX: o.x + EXTENT / units,
                endY: o.y + EXTENT / units,
                units,
              };
            }),
        };
      const tiles = world.eventTileDescriptors.tiles;
      const at = { x: 0, y: 0 },
        ahead = { x: 0, y: 0 },
        local = { x: 0, y: 0 };
      const toMetric = (q: [number, number], out: { x: number; y: number }) => {
        const at = lngLatToTile(ref.tile, q[0], q[1]);
        out.x = at.x / ref.perMeter;
        out.y = at.y / ref.perMeter;
        return out;
      };
      const bridgeAllows = (body: Body) => {
        const points = bodyCorners(body).map((point) =>
          tileToLngLat(ref.tile, {
            x: point.x * ref.perMeter,
            y: point.y * ref.perMeter,
          }),
        );
        return eventBridgeAllows(scene.ground, points);
      };
      for (const agent of candidates) {
        const projected = lngLatToTile(ref.tile, agent.lng, agent.lat);
        at.x = projected.x / ref.perMeter;
        at.y = projected.y / ref.perMeter;
        let owner: TileLife | undefined;
        for (const descriptor of tiles) {
          if (
            at.x < descriptor.x ||
            at.x >= descriptor.endX ||
            at.y < descriptor.y ||
            at.y >= descriptor.endY
          )
            continue;
          local.x = (at.x - descriptor.x) * descriptor.units;
          local.y = (at.y - descriptor.y) * descriptor.units;
          if (world.owns(descriptor.life, local)) {
            owner = descriptor.life;
            break;
          }
        }
        if (!owner || owner.population >= MAX_TILE_AGENTS) continue;
        toMetric(agent.ahead!, ahead);
        const dx = ahead.x - at.x,
          dy = ahead.y - at.y,
          d = Math.hypot(dx, dy) || 1;
        let token = world.eventOwners.get(eventActor(agent)!);
        if (!token) world.eventOwners.set(eventActor(agent)!, (token = {}));
        const dimensions = eventBodySize(agent);
        const out = buffer(token).live;
        const body = out[0] ?? (out[0] = { x: 0, y: 0, hx: 0, hy: 0, length: 0, width: 0 });
        body.x = at.x;
        body.y = at.y;
        body.hx = dx / d;
        body.hy = dy / d;
        body.length = dimensions.length;
        body.width = dimensions.width;
        body.kind = agent.vehicle ? BODY_KIND.vehicle : BODY_KIND.human;
        out.length = 1;
        if (
          (!agent.eventScenery &&
            (admission.conflicts(token, out) > 0 || arrivals?.conflicts(token, out))) ||
          (agent.eventRole ? world.groundTerrain!.hardBlocked : blocked).hits(out) ||
          (water.hits(out) && !bridgeAllows(body))
        )
          continue;
        if (!agent.eventScenery) cached.actors.push({ token, body, owner });
        if (!agent.eventScenery) arrivals?.set(token, out);
        owner.eventPopulation++;
        world.eventAgents.push(agent);
      }
      for (const span of scene.spans(run.progress)) {
        const a = toMetric(span.a, at),
          b = toMetric(span.b, ahead),
          dx = b.x - a.x,
          dy = b.y - a.y,
          length = Math.hypot(dx, dy);
        if (length)
          cached.spans.push({
            token: span,
            body: {
              ...segmentBody(a, b),
              width: span.width,
              kind: BODY_KIND.human,
            },
          });
      }
    }
    const cached = world.eventReservations;
    if (cached?.scene === scene && cached.scope === scope) {
      // Formations compare against ordinary bodies before reserving their authored spacing.
      // Auxiliary guards replay these metric bodies without admission or owner projection.
      for (const { token, body } of cached.actors) occupied.set(token, [body]);
      for (const { token, body } of cached.spans) occupied.set(token, [body]);
    }
  }
  const boat = world.rescue.body();
  if (boat && (!region || region.has(boat.life)))
    occupied.set(boat.owner, [toRef(origin(boat.life), boat.body)]);
  if (buildStart !== undefined)
    world.profiler!.add('clearanceBuild', world.profiler!.time() - buildStart);
  const physicalSample = (
    life: TileLife,
    owner: GroundAgent,
    sample: readonly Body[],
    cached?: Body[],
  ): Body[] => {
    const physical = cached ?? life.groundBodies(owner).map((b) => toRef(origin(life), b));
    for (let i = 0; i < physical.length; i++) {
      const p = physical[i]!,
        s = sample[i]!;
      p.x = s.x;
      p.y = s.y;
      p.hx = s.hx;
      p.hy = s.hy;
    }
    return physical;
  };
  // This helper is allocated once per guard, and invoked only on rejection.
  // Terrain escape and conflict escape retain their distinct acceptance checks.
  const previousPhysical = (
    life: TileLife,
    owner: GroundAgent,
    previous: readonly Body[],
    identity: GroundAgent,
    ignore?: object,
    cached?: Body[],
    shape = physicalShape,
  ) => {
    const physical = physicalSample(life, owner, previous, cached);
    const score = occupied.conflicts(identity, physical, ignore, shape);
    return { physical, score, before: physical.map((b) => ({ ...b })) };
  };
  /** Vehicles that stand, as they count for whoever squeezes past them. */
  const lean = (owner: object, b: Body): Body => (stands(owner) ? squeezed([b])[0]! : b);
  const leanShape = (owner: object, b: Body): Body => lean(owner, b);
  const leanPhysical = (owner: object, b: Body, i: number): Body =>
    lean(owner, physicalShape(owner, b, i));
  const check = (
    life: TileLife,
    owner: GroundAgent,
    before?: GroundAgent,
    ignore?: object,
    reserve = true,
    identity: GroundAgent = owner,
    reject?: (reason: ContinuityRejection) => void,
    previousLife: TileLife = life,
  ) => {
    eventDenials.delete(identity);
    if (!world.owns(life, owner)) return true;
    const crossingTrial = life.crossingWaits.prepare(owner, before, minimum);
    if (!life.crossingWaits.permits(owner, before, world.clock, minimum, crossingTrial))
      return false;
    const onFoot = !('kind' in owner) || isWalker(owner.kind);
    const squeezes = !onFoot && (life.squeezes.has(identity) || world.seamSqueezes.has(identity));
    const shape = squeezes ? leanShape : undefined,
      physicalOf = squeezes ? leanPhysical : physicalShape;
    const pair = buffer(owner);
    const next = bodies(life, owner, pair.trial);
    // All cart admission paths, including shopfront commerce, share campus exclusion.
    if (
      !('kind' in owner) &&
      !('walker' in owner) &&
      barsVendor(world, world.groundTerrain!, owner, next)
    )
      return false;
    const previous = before ? bodies(previousLife, before, world.groundPrevious, identity) : next;
    let physical: Body[] | undefined;
    const endScore = occupied.conflicts(identity, next, ignore, shape);
    // A clear destination needs no inherited-overlap score. Intermediate
    // poses still compare against the complete previous bodies below.
    const oldScore =
      before && endScore > 0 ? occupied.conflicts(identity, previous, ignore, shape) : 0;
    let physicalOnly = false;
    let oldPhysicalScore = 0;
    let physicalBefore: Body[] | undefined;
    // Existing overlaps at a density change may escape, but never deepen or tunnel through.
    if (endScore > 0 && (oldScore === 0 || endScore >= oldScore - 1e-6)) {
      if (before && minimum > 0) {
        ({
          physical,
          score: oldPhysicalScore,
          before: physicalBefore,
        } = previousPhysical(life, owner, previous, identity, ignore, physical, physicalOf));
        const score = occupied.conflicts(
          identity,
          (physical = physicalSample(life, owner, next, physical)),
          ignore,
          physicalOf,
        );
        physicalOnly = score === 0 || (oldPhysicalScore > 0 && score < oldPhysicalScore - 1e-6);
      }
      if (!physicalOnly) {
        diagnoseOccupancy?.(identity, next, ignore);
        reject?.('occupancy');
        return false;
      }
    }
    let distance = 0,
      turns = 1;
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity,
      radius = 0;
    for (let i = 0; i < next.length; i++) {
      const b = next[i]!,
        a = previous[i]!;
      distance = Math.max(distance, Math.hypot(b.x - a.x, b.y - a.y));
      turns = Math.max(turns, Math.ceil(Math.hypot(b.hx - a.hx, b.hy - a.hy) * 8));
      x0 = Math.min(x0, a.x, b.x);
      y0 = Math.min(y0, a.y, b.y);
      x1 = Math.max(x1, a.x, b.x);
      y1 = Math.max(y1, a.y, b.y);
      radius = Math.max(
        radius,
        Math.hypot(a.length, a.width) / 2,
        Math.hypot(b.length, b.width) / 2,
      );
    }
    // The half-diagonal encloses every intermediate heading along the whole move.
    x0 -= radius;
    y0 -= radius;
    x1 += radius;
    y1 += radius;
    const crossing = 'kind' in owner || 'walker' in owner;
    const blockedNear = blocked.near(x0, y0, x1, y1);
    const closureNear = !onFoot && !!closure?.near(x0, y0, x1, y1);
    const curbNear =
      !onFoot && vehicleBlocked.polygons.length > 0 && vehicleBlocked.near(x0, y0, x1, y1);
    const narrow = onFoot ? undefined : narrowIndex(world);
    // Whoever is in one after all may drive out of it.
    const narrowNear = !!narrow?.near(x0, y0, x1, y1) && !(before && narrow.hits(previous));
    const waterNear = onFoot && water.near(x0, y0, x1, y1);
    const roadNear = onFoot && roadAccess.near(x0, y0, x1, y1, crossing);
    const steps = Math.max(1, Math.ceil(distance / 0.3), turns);
    // Raster spacing is a preference, while physical terrain and swept collision
    // clearance are mandatory. Resolve inflation-only denials on the reject path.
    let escape: ((sample: readonly Body[]) => boolean) | undefined;
    for (let step = 1; step <= steps; step++) {
      const t = step / steps;
      const sample = world.groundSample;
      sample.length = next.length;
      for (let i = 0; i < next.length; i++) {
        const b = next[i]!;
        const a = previous[i]!;
        const hx = a.hx + (b.hx - a.hx) * t,
          hy = a.hy + (b.hy - a.hy) * t;
        const norm = Math.hypot(hx, hy) || 1;
        const s = sample[i] ?? (sample[i] = { x: 0, y: 0, hx: 0, hy: 0, length: 0, width: 0 });
        s.x = a.x + (b.x - a.x) * t;
        s.y = a.y + (b.y - a.y) * t;
        s.hx = hx / norm;
        s.hy = hy / norm;
        if (a.hx * b.hx + a.hy * b.hy < -0.95) {
          const start = Math.atan2(a.hy, a.hx);
          const delta = Math.atan2(a.hx * b.hy - a.hy * b.hx, a.hx * b.hx + a.hy * b.hy);
          s.hx = Math.cos(start + delta * t);
          s.hy = Math.sin(start + delta * t);
        }
        s.length = b.length;
        s.width = b.width;
      }
      if (
        (blockedNear && blocked.hits(squeezes ? squeezed(sample) : sample)) ||
        (closureNear && closure!.hits(sample)) ||
        (curbNear && vehicleBlocked.hits(squeezes ? squeezed(sample) : sample)) ||
        (narrowNear && narrow!.hits(sample)) ||
        (waterNear && water.hits(sample)) ||
        (roadNear && !roadAccess.allows(sample, crossing))
      ) {
        if (before && minimum > 0 && !escape) {
          const terrainPhysical = (physical = physicalSample(life, owner, next, physical));
          if (
            terrainPhysical.some((b, i) => b.length < next[i]!.length || b.width < next[i]!.width)
          ) {
            const physicalLegal = (sample: readonly Body[]) => {
              for (let i = 0; i < sample.length; i++) {
                const p = terrainPhysical[i]!,
                  s = sample[i]!;
                p.x = s.x;
                p.y = s.y;
                p.hx = s.hx;
                p.hy = s.hy;
              }
              return (
                (!blockedNear || !blocked.hits(terrainPhysical)) &&
                (!closureNear || !closure!.hits(terrainPhysical)) &&
                (!curbNear || !vehicleBlocked.hits(terrainPhysical)) &&
                (!narrowNear || !narrow!.hits(terrainPhysical)) &&
                (!waterNear || !water.hits(terrainPhysical)) &&
                (!roadNear || roadAccess.allows(terrainPhysical, crossing))
              );
            };
            const legalBefore = physicalLegal(previous);
            escape = (sample) => legalBefore && physicalLegal(sample);
          } else escape = () => false;
        }
        const mayEscape = escape?.(sample);
        if (!mayEscape) {
          if (
            closureNear &&
            closure!.hits((physical = physicalSample(life, owner, sample, physical)))
          )
            eventDenials.add(identity);
          if (diagnostics) {
            const reason =
              blockedNear && blocked.hits(sample)
                ? 'building'
                : waterNear && water.hits(sample)
                  ? 'water'
                  : 'road';
            diagnostics.reject(identity, reason);
          }
          reject?.('terrain');
          return false;
        }
        if (!physicalOnly) {
          physicalOnly = true;
          ({
            physical,
            score: oldPhysicalScore,
            before: physicalBefore,
          } = previousPhysical(life, owner, previous, identity, ignore, physical, physicalOf));
        }
      }
      // The endpoint's complete inflated bodies were checked above. A clear
      // endpoint also encloses its physical sample; only intermediate poses
      // and endpoints retaining a conflict need another pairwise check.
      let increased =
        step === steps && endScore === 0
          ? 0
          : occupied.conflicts(
              identity,
              physicalOnly ? (physical = physicalSample(life, owner, sample, physical)) : sample,
              ignore,
              physicalOnly ? physicalOf : shape,
              physicalOnly ? physicalBefore : previous,
            );
      if (increased > 0 && !physicalOnly && before && minimum > 0) {
        ({
          physical,
          score: oldPhysicalScore,
          before: physicalBefore,
        } = previousPhysical(life, owner, previous, identity, ignore, physical, physicalOf));
        const end = occupied.conflicts(
          identity,
          (physical = physicalSample(life, owner, next, physical)),
          ignore,
          physicalOf,
        );
        if (end === 0 || (oldPhysicalScore > 0 && end < oldPhysicalScore - 1e-6)) {
          physicalOnly = true;
          increased = occupied.conflicts(
            identity,
            (physical = physicalSample(life, owner, sample, physical)),
            ignore,
            physicalOf,
            physicalBefore,
          );
        }
      }
      if (increased > 0) {
        diagnoseOccupancy?.(identity, sample, ignore);
        reject?.('occupancy');
        return false;
      }
    }
    if (reserve) {
      life.crossingWaits.accept(
        owner,
        before,
        world.clock,
        minimum,
        () => life.movers.indexOf(identity as Mover),
        crossingTrial,
      );
      queryOnly?.delete(identity);
      const reserved = reservations.get(identity);
      occupied.set(identity, reserved ? [...next, ...reserved] : next);
      pair.trial = pair.live;
      pair.live = next;
    }
    return true;
  };
  const remove = (owner: object) => {
    occupied.delete(owner);
    queryOnly?.delete(owner);
    reservations.delete(owner as GroundAgent);
    physicalReservations.delete(owner as GroundAgent);
    owners.delete(owner);
    physicalShapes.delete(owner);
  };
  const reserveSeam = (life: TileLife, preview: Mover, identity: Mover) => {
    const reserved = bodies(life, preview, []).map((b) => ({ ...b }));
    reservations.set(identity, reserved);
    physicalReservations.set(
      identity,
      life.groundBodies(preview).map((b) => toRef(origin(life), b)),
    );
    occupied.set(identity, [...occupied.bodies(identity), ...reserved]);
  };
  const views = new Map<TileLife, PedestrianView>();
  const pedestrians = (life: TileLife) => {
    let view = views.get(life);
    if (!view) views.set(life, (view = pedestrianView(occupied, minimum, origin(life), queryOnly)));
    return view;
  };
  const clearSeam = (
    life: TileLife,
    preview: Mover,
    identity: Mover,
    reject?: (reason: ContinuityRejection) => void,
  ) => {
    const physical = life.groundBodies(preview).map((b) => toRef(origin(life), b));
    // The predicted boundary is future space, so it cannot inherit conflicts
    // from another predicted pose through the ordinary escape exception.
    if (blocked.hits(world.seamSqueezes.has(identity) ? squeezed(physical) : physical)) {
      diagnostics?.reject(identity, 'building');
      reject?.('terrain');
      return false;
    }
    const shape = world.seamSqueezes.has(identity) ? leanPhysical : physicalShape;
    if (occupied.firstConflict(identity, physical, undefined, shape)) {
      diagnoseOccupancy?.(identity, physical, undefined, true);
      reject?.('occupancy');
      return false;
    }
    return true;
  };
  const roadQueue = (life: TileLife, preview: Mover, identity: Mover) => {
    if (identity.kind !== 'vehicle') return false;
    const road = life.geo.lineIds?.[preview.line];
    if (
      road === undefined ||
      !usableLines.vehicle.includes(life.geo.kinds[preview.line]! as LifeLine)
    )
      return false;
    const physical = life.groundBodies(preview).map((b) => toRef(origin(life), b));
    const blocker = occupied.firstConflict(identity, physical, undefined, physicalShape);
    if (!blocker || !('kind' in blocker) || !('speed' in blocker)) return false;
    const other = blocker as Mover,
      otherLife = owners.get(other),
      source = owners.get(identity);
    if (
      !source ||
      !otherLife ||
      other.kind !== 'vehicle' ||
      !other.vehicle ||
      otherLife.geo.lineIds?.[other.line] !== road
    )
      return false;
    const heading = life.pose(preview),
      ahead = otherLife.pose(other);
    if (heading.hx * ahead.hx + heading.hy * ahead.hy < 0.95) return false;
    const at = source.pose(identity),
      frame = frameBetween(source.tile, otherLife.tile);
    return (
      (ahead.x - frame.x - at.x * frame.scale) * heading.hx +
        (ahead.y - frame.y - at.y * frame.scale) * heading.hy >
      0
    );
  };
  const parkedAhead = (life: TileLife, trial: Mover, standing = false) => {
    const physical = life.groundBodies(trial).map((b) => toRef(origin(life), b));
    const blocker = occupied.firstConflict(trial, physical);
    return !!blocker && (standing ? stands(blocker) : isParked(blocker));
  };
  /** The vehicle that stands in the way of that pose, if any. */
  const standsAt = (life: TileLife, trial: Mover, identity = trial) => {
    const physical = life.groundBodies(trial).map((b) => toRef(origin(life), b));
    const m = occupied.firstConflict(identity, physical) as Mover | undefined,
      other = m && owners.get(m);
    return other && m.kind === 'vehicle' && stands(m) ? { m, life: other } : undefined;
  };
  const makeRoomBehind = (life: TileLife, trial: Mover) => {
    const at = standsAt(life, trial);
    if (!at || at.life === life) return;
    if (trial.hx * at.m.hx + trial.hy * at.m.hy > MEET.across) at.life.askBack(at.m);
  };
  const makeWayOut = (life: TileLife, trial: Mover, m: Mover, source: TileLife) => {
    const at = standsAt(life, trial, m);
    if (!at) return;
    const { movers, followLeaders } = at.life,
      behind = movers[followLeaders[movers.indexOf(at.m)]!] === m;
    if (!behind && !world.junctions.waitsFor(at.m, m)) return;
    const tried = at.life.time - (at.life.cornered.get(at.m) ?? -Infinity) < MEET.retry;
    if (tried) source.askBack(m);
    else at.life.askBack(at.m);
  };
  const contact = (life: TileLife, m: Mover, trial = m) => {
    if (world.inspection?.owner === m || m.speed <= 0) return;
    if (world.clock - (world.failedYield.get(m) ?? -Infinity) < RECOVERY.contactRetrySeconds)
      return;
    const physical = life.groundBodies(trial, 0, [], m).map((b) => toRef(origin(life), b));
    const blocker = occupied.firstConflict(m, physical, undefined, physicalShape);
    if (!blocker || !('kind' in blocker) || !('speed' in blocker)) return;
    const other = blocker as Mover,
      otherLife = owners.get(other);
    if (world.clock - (world.failedYield.get(other) ?? -Infinity) < RECOVERY.contactRetrySeconds)
      return;
    if (!otherLife || world.inspection?.owner === other || other.speed <= 0 || other.pause > 0)
      return;
    const visiting = otherLife.scenes.visits.get(other);
    if (visiting && visiting.state !== 'approach' && visiting.state !== 'return') return;
    const ownVisit = life.scenes.visits.get(m);
    if (ownVisit && ownVisit.state !== 'approach' && ownVisit.state !== 'return') return;
    if (otherLife.scenes.held(other) || life.scenes.held(m)) return;
    // At its scene an ambulance stays where it is, and whoever can't get past it goes elsewhere.
    if (emergencyParked(other) || emergencyParked(m)) return;
    // Nobody gets into a junction before whoever is in it has left. One that waits for that
    // junction in the way of that would wait for good, so it backs up. So does one that waits for
    // the one beside it to go round a bend first, whose tail swings into it.
    if (
      m.kind === 'vehicle' &&
      other.kind === 'vehicle' &&
      ((m.guardWait ?? 0) >= LANE.yieldAfter || (m.waiting ?? 0) >= 2 * LANE.yieldAfter) &&
      Math.abs(other.v ?? other.speed) < LANE.rolling * otherLife.perMeter &&
      (world.junctions.waitsFor(other, m) || otherLife.waitsBehind(other, m))
    ) {
      // Where that one can't, whoever is in the junction backs out of it again.
      const tried = otherLife.time - (otherLife.cornered.get(other) ?? -Infinity) < MEET.retry;
      if (tried && (m.guardWait ?? 0) >= MEET.impasse) life.askBack(m);
      else otherLife.askBack(other);
    }
    world.reciprocalBlockers.set(m, { other, at: world.clock });
    const reciprocal = world.reciprocalBlockers.get(other);
    const age = (owner: Mover, tile: TileLife) =>
      Math.max(owner.waiting ?? 0, tile.scenes.visits.get(owner)?.blocked ?? 0);
    const key = (owner: Mover, tile: TileLife) =>
      `${tile.tile.z}/${tile.tile.x}/${tile.tile.y}/${String(tile.movers.indexOf(owner)).padStart(5, '0')}`;
    const order = () =>
      Number(world.junctions.granted(m)) - Number(world.junctions.granted(other)) ||
      age(m, life) - age(other, otherLife) ||
      -key(m, life).localeCompare(key(other, otherLife));
    if (m.kind === 'vehicle' && other.kind === 'vehicle') {
      // Two that are in each other's way for good, as at a corner: one backs up, or the other.
      const mutual =
        reciprocal?.other === m && world.clock - reciprocal.at <= RECOVERY.reciprocalSeconds;
      const waited = mutual
        ? Math.min(m.guardWait ?? 0, other.guardWait ?? 0)
        : // One that stands across the way may not even try to go on.
          Math.abs(other.v ?? other.speed) < MEET.standing * otherLife.perMeter &&
            m.hx * other.hx + m.hy * other.hy < MEET.across
          ? (m.guardWait ?? 0) / 2
          : 0;
      if (waited < MEET.impasse) return;
      const [yielder, back, priority, ahead] =
        !mutual || order() >= 0 ? [other, otherLife, m, life] : [m, life, other, otherLife];
      const cornered = back.time - (back.cornered.get(yielder) ?? -Infinity) < MEET.retry;
      if (cornered) ahead.askBack(priority);
      else back.askBack(yielder);
      return;
    }
    if (
      reciprocal?.other !== m ||
      world.clock - reciprocal.at > RECOVERY.reciprocalSeconds ||
      world.yieldingActors.has(m) ||
      world.yieldingActors.has(other)
    )
      return;
    const first = order();
    const priority = first >= 0 ? m : other,
      yielder = first >= 0 ? other : m;
    // A road vehicle retains its committed route; a walker searches a holding
    // corridor. Two vehicles retain their existing checked recovery controller.
    if (!isWalker(yielder.kind)) return;
    const priorityLife = first >= 0 ? life : otherLife;
    const radius = (actor: Mover, tile: TileLife) => {
      const pose = tile.pose(actor);
      return Math.max(
        ...tile
          .groundBodies(actor)
          .map(
            (body) =>
              Math.hypot(body.x - pose.x / tile.perMeter, body.y - pose.y / tile.perMeter) +
              Math.hypot(body.length, body.width) / 2,
          ),
      );
    };
    const point = priorityLife.pose(priority);
    const at = origin(priorityLife);
    const anchor = occupied
      .bodies(yielder)
      .slice(0, (first >= 0 ? otherLife : life).groundBodies(yielder).length)
      .map((body, i) => {
        const physical = physicalShape(yielder, body, i);
        return {
          ...physical,
          x: (physical.x - at.x) / at.scale,
          y: (physical.y - at.y) / at.scale,
          length: physical.length / at.scale,
          width: physical.width / at.scale,
        };
      });
    world.yieldingActors.set(yielder, {
      priority,
      tile: priorityLife.tile,
      x: point.x,
      y: point.y,
      clearance: 2 * (radius(m, life) + radius(other, otherLife)) + 0.5,
      anchor,
      travelled: 0,
    });
    world.passingActors.set(priority, yielder);
  };
  const yielding = (m: Mover) => {
    const decision = world.yieldingActors.get(m);
    if (!decision) return;
    const life = owners.get(decision.priority);
    if (!life) {
      world.yieldingActors.delete(m);
      return;
    }
    const point = life.pose(decision.priority),
      frame = frameBetween(life.tile, decision.tile);
    const pm = 1 / metersPerUnit(decision.tile);
    const distance =
      Math.hypot(
        frame.x + point.x * frame.scale - decision.x,
        frame.y + point.y * frame.scale - decision.y,
      ) / pm;
    decision.travelled = Math.max(decision.travelled, distance);
    let cleared = distance > decision.clearance;
    if (!cleared && decision.travelled >= 0.5 && decision.anchor.length) {
      // On a short route, the complete rear can pass the original holding
      // anchor before travelling twice both bounding radii. A checked turn
      // away can also clear it. Return movement still uses the swept guard.
      const direction = life.scenes.travelHeading(decision.priority, true),
        scale = (life.perMeter * frame.scale) / pm;
      const extent = (body: Body) =>
        (Math.abs(body.hx * direction.hx + body.hy * direction.hy) * body.length +
          Math.abs(-body.hy * direction.hx + body.hx * direction.hy) * body.width) /
        2;
      const front = Math.max(
        ...decision.anchor.map(
          (body) => body.x * direction.hx + body.y * direction.hy + extent(body),
        ),
      );
      const rear = Math.min(
        ...life.groundBodies(decision.priority).map((body) => {
          const physical = {
            ...body,
            x: frame.x / pm + body.x * scale,
            y: frame.y / pm + body.y * scale,
            length: body.length * scale,
            width: body.width * scale,
          };
          return physical.x * direction.hx + physical.y * direction.hy - extent(physical);
        }),
      );
      cleared = rear > front + 0.15;
    }
    if (cleared) {
      world.yieldingActors.delete(m);
      return;
    }
    return decision.priority;
  };
  const holding = (life: TileLife, m: Mover, changedOnly = false) => {
    const decision = world.yieldingActors.get(m);
    const priorityLife = decision && owners.get(decision.priority);
    if (!decision || !priorityLife) return true;
    const route = priorityLife.scenes.visits.get(decision.priority)?.path;
    if (changedOnly && decision.route === route) return true;
    const waiting = life.groundBodies(m).map((body) => toRef(origin(life), body));
    const moving = priorityLife
      .groundBodies(decision.priority)
      .map((body) => toRef(origin(priorityLife), body));
    const priority = decision.priority,
      o = origin(priorityLife);
    const start = {
      x: o.x + (priority.x / priorityLife.perMeter) * o.scale,
      y: o.y + (priority.y / priorityLife.perMeter) * o.scale,
    };
    const path = priorityLife.scenes.travelPath(priority, true);
    const direction = priorityLife.scenes.travelHeading(priority, true);
    const points = path?.length
      ? path.map((point) => ({
          x: o.x + (point.x / priorityLife.perMeter) * o.scale,
          y: o.y + (point.y / priorityLife.perMeter) * o.scale,
        }))
      : [
          {
            x: start.x + direction.hx * decision.clearance,
            y: start.y + direction.hy * decision.clearance,
          },
        ];
    // Prove the whole retained visit path, including any later return through
    // the holding area. Linear sweeps avoid sampling long routes at each metre.
    let previous = start,
      heading = { hx: moving[0]!.hx, hy: moving[0]!.hy };
    const clear = (point: { x: number; y: number }, hx: number, hy: number) =>
      moving.every((body) => {
        const sample = {
          ...body,
          x: body.x + point.x - start.x,
          y: body.y + point.y - start.y,
          hx,
          hy,
        };
        return waiting.every((other) => !bodiesOverlap(sample, other));
      });
    for (const point of points) {
      const length = Math.hypot(point.x - previous.x, point.y - previous.y);
      if (length < 1e-8) continue;
      const hx = (point.x - previous.x) / length,
        hy = (point.y - previous.y) / length;
      const angle = Math.atan2(
          heading.hx * hy - heading.hy * hx,
          heading.hx * hx + heading.hy * hy,
        ),
        initial = Math.atan2(heading.hy, heading.hx);
      for (let turn = 0; turn <= 8; turn++) {
        const bearing = initial + (angle * turn) / 8;
        if (!clear(previous, Math.cos(bearing), Math.sin(bearing))) return false;
      }
      for (const body of moving) {
        const sample = {
          ...body,
          x: body.x + previous.x - start.x,
          y: body.y + previous.y - start.y,
          hx,
          hy,
        };
        const target = {
          x: body.x + point.x - start.x,
          y: body.y + point.y - start.y,
        };
        if (waiting.some((other) => sweptBodyOverlap(sample, target, other))) return false;
      }
      previous = point;
      heading = { hx, hy };
    }
    decision.route = route;
    return true;
  };
  const holdingCorridor = (life: TileLife, m: Mover, before: Mover) => {
    const previous = life.groundBodies(before, 0, [], m).map((body) => toRef(origin(life), body));
    return life.groundBodies(m).every((body, i) => {
      const next = toRef(origin(life), body),
        old = previous[i]!;
      return (
        Math.hypot(next.hx - old.hx, next.hy - old.hy) < 1e-8 &&
        !blocked.sweptHits(old, next) &&
        !water.sweptHits(old, next) &&
        !roadAccess.forbidden.sweptHits(old, next)
      );
    });
  };
  const passing = (m: Mover) => {
    const other = world.passingActors.get(m);
    return !!other && yielding(other) === m;
  };
  const cancelYield = (m: Mover) => {
    const decision = world.yieldingActors.get(m);
    world.yieldingActors.delete(m);
    world.failedYield.set(m, world.clock);
    if (decision) world.failedYield.set(decision.priority, world.clock);
  };
  const methods = {
    pointerPeople: (at: readonly [number, number], radiusM: number) => {
      const found = new Set<object>();
      if (!ref || radiusM <= 0) return found;
      const p = lngLatToTile(ref.tile, ...at),
        x = p.x / ref.perMeter,
        y = p.y / ref.perMeter;
      const polygon = [
        [
          { x: x - radiusM, y: y - radiusM },
          { x: x + radiusM, y: y - radiusM },
          { x: x + radiusM, y: y + radiusM },
          { x: x - radiusM, y: y + radiusM },
        ],
      ];
      const visit = (owner: object) => {
        const life = owners.get(owner);
        if (!life || !world.owns(life, owner as GroundAgent)) return;
        // Posed group members may lie in another bin or on a neighboring tile.
        if (
          occupied
            .bodies(owner)
            .some(
              (b) =>
                !!((b.kind ?? 0) & BODY_KIND.human) &&
                (b.x - x) ** 2 + (b.y - y) ** 2 <= radiusM ** 2,
            ) ||
          queryOnly?.bodies(owner).some((b) => (b.x - x) ** 2 + (b.y - y) ** 2 <= radiusM ** 2)
        )
          found.add(owner);
      };
      occupied.visitInArea(polygon, BODY_KIND.human, visit);
      queryOnly?.visitInArea(polygon, BODY_KIND.human, visit);
      return found;
    },
    eventDenied: (owner: object) => eventDenials.has(owner),
    parkedAhead,
    remove,
    reserveSeam,
    clearSeam,
    roadQueue,
    contact,
    makeRoomBehind,
    makeWayOut,
    yielding,
    holding,
    holdingCorridor,
    passing,
    cancelYield,
    pedestrians,
  };
  if (!world.profiler) return Object.assign(check, methods);
  return Object.assign((...args: Parameters<typeof check>) => {
    const start = world.profiler!.time();
    world.profiler!.check();
    try {
      return check(...args);
    } finally {
      world.profiler!.add('clearanceChecks', world.profiler!.time() - start);
    }
  }, methods);
}
